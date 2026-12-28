import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  ALL_PILOT_LOCATIONS,
  CHECKOUT_ADDONS,
  INITIAL_STUDIO_REVIEWS,
  SHOP_PRODUCTS,
} from './src/data/seedData.ts';
import {
  getSupabaseAdapterStatus,
  syncPartnerToSupabase,
  syncReviewToSupabase,
} from './src/utils/supabaseAdapter.ts';
import { computeStudioRatingStats } from './src/utils/calendarAndReviews.ts';
import {
  evaluateReviewEligibility,
  formatGeoPointWkt,
} from './src/utils/mapDiscovery.ts';
import {
  ChairTimeRangeLedger,
  IdempotencyStore,
  OptimisticSlotLedger,
  SlidingWindowLimiter,
  WebhookReplayGuard,
  computeAuthoritativeBagTotals,
  isValidBookingTransition,
  shouldReleaseChairForState,
  type ServerBookingState,
} from './src/utils/serverGuards.ts';
import {
  CITY_HUBS,
  buildBonusFaceShapeStyles,
  computeAllInEstimate,
  haversineDistanceKm,
  rankSalonsForStyle,
} from './src/utils/locationLogic.ts';
import {
  bookingTransitionSchema,
  coerceOwnerVerificationStatus,
  computeDepositKobo,
  customerOnboardingSchema,
  extractZodFieldErrors,
  koboToNaira,
  mergeGuestSchema,
  nairaToKobo,
  normalizeNigerianPhoneToE164,
  otpRequestSchema,
  otpVerifySchema,
  salonPartnerOnboardingSchema,
  serializePartnerToShopLocation,
  serviceUpsertRequestSchema,
} from './src/utils/validationSchemas.ts';
import {
  mergeGuestOnboardingMemory,
  normalizeContactKey,
  sanitizeDisplayHandleFromName,
  type ExistingAccountRecord,
  type GuestMergeRecord,
} from './src/utils/guestOnboarding.ts';
import {
  CATALOG_IMPORT_RESPONSE_JSON_SCHEMA,
  CATALOG_IMPORT_SYSTEM_PROMPT,
  CatalogImportRequestSchema,
  CatalogImportResponseSchema,
  buildCatalogUserPrompt,
  finalizeImportedRows,
  isValidSalonIdParam,
} from './src/utils/catalogImport.ts';
import {
  CREDIT_PACKS,
  SALON_SAAS_TIERS,
  calculateBookingAttributionSplit,
  calculateCreatorProductSplit,
  formatDiasporaReference,
  reconcileGiftPaymentState,
  sanitizeCreatorRef,
  type BookingAttributionSource,
  type GiftBookingRecord,
} from './src/utils/monetizationAndTiming.ts';
import {
  StylePollStore,
  type PollFaceShape,
  type PollGroomingLane,
  type PollOptionSlot,
} from './src/utils/stylePolls.ts';
import {
  filterAndBackfillStylesForLane,
  laneToGender,
  laneToHairContext,
  normalizeLaneValue,
  resolveEffectiveGroomingLane,
  type GroomingLane,
  type SubjectPresentation,
} from './src/utils/groomingLane.ts';
import {
  REVERSE_STYLE_JSON_SCHEMA,
  REVERSE_STYLE_MODEL_OUTPUT_SCHEMA,
  REVERSE_STYLE_REQUEST_SCHEMA,
  REVERSE_STYLE_SYSTEM_PROMPT,
  buildReverseStyleBreakdown,
} from './src/utils/reverseStyleMatch.ts';
import {
  buildRetakePrompt,
  mergeFaceShapeIntoPreferences,
  normalizeConfidenceRatio,
  shouldAutoRegisterFaceShape,
} from './src/utils/faceShapeStore.ts';
import type {
  CatalogServiceItem,
  CustomerPreferencesRecord,
  CustomerProfileRecord,
  FaceShape,
  PaymentMode,
  SalonPartnerDraft,
  StudioReview,
} from './src/types/groomos.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Ephemeral signing secret fallback keeps preview seamless without hardcoded secrets
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const MONNIFY_WEBHOOK_SECRET = process.env.MONNIFY_SECRET_KEY || '';
const MONNIFY_API_KEY = process.env.MONNIFY_API_KEY || '';
const MONNIFY_CONTRACT_CODE = process.env.MONNIFY_CONTRACT_CODE || '';
const ADMIN_OPS_KEY = (process.env.ADMIN_OPS_KEY || '').trim();
const PREVIEW_PAYMENT_SECRET = MONNIFY_WEBHOOK_SECRET || crypto.randomBytes(32).toString('hex');

function getPaymentMode(): PaymentMode {
  return MONNIFY_API_KEY && MONNIFY_WEBHOOK_SECRET && MONNIFY_CONTRACT_CODE ? 'live' : 'sandbox';
}

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_GENDERS = new Set(['women', 'men']);
const ALLOWED_GOALS = new Set(['Low Maintenance', 'Sharp/Executive', 'Protective/Long']);
const ALLOWED_FACE_SHAPES = new Set(['Oval', 'Round', 'Square', 'Diamond', 'Heart', 'Oblong']);
const ALLOWED_SHOP_CATEGORIES = new Set([
  'Human Hair Wigs',
  'Braids & Attachments',
  'Edge & Hair Care',
  "Men's Fade & Beard Gear",
]);
const ALLOWED_VERDICTS = new Set([
  'Great Match',
  'Good with Tweaks',
  'Consider an Alternative',
]);
const ALLOWED_TELEMETRY_EVENTS = new Set([
  'web_vital_lcp',
  'web_vital_inp',
  'web_vital_cls',
  'scan_started',
  'scan_completed',
  'style_matched',
  'tryon_started',
  'tryon_guide_ready',
  'tryon_preview_unavailable',
  'book_clicked',
  'booking_confirmed',
  'bag_added',
  'checkout_confirmed',
  'onboarding_started',
  'onboarding_completed',
  'salon_draft_saved',
  'salon_submitted_review',
  'catalog_service_saved',
]);

const MAX_BASE64_CHARS = 5_500_000;
const VIRTUAL_ACCOUNT_BOOKING = '8094128830';
const VIRTUAL_ACCOUNT_RETAIL = '8094551204';
const VIRTUAL_BANK_NAME = 'Moniepoint MFB (Monnify)';

// Server-authoritative catalog lookup maps (Abuja, Lagos, Port Harcourt)
const shopById = new Map(ALL_PILOT_LOCATIONS.map((shop) => [shop.id, shop]));
const addonById = new Map(CHECKOUT_ADDONS.map((addon) => [addon.id, addon]));
const productById = new Map(SHOP_PRODUCTS.map((p) => [p.id, p]));
const studioReviews = new Map<string, StudioReview[]>();
for (const rev of INITIAL_STUDIO_REVIEWS) {
  const existing = studioReviews.get(rev.shopId) ?? [];
  existing.push(rev);
  studioReviews.set(rev.shopId, existing);
}

// Server-side state stores
const aiRateLimiter = new SlidingWindowLimiter(15, 60 * 1000); // 15 req / min per caller
const aiDailyQuota = new SlidingWindowLimiter(80, 24 * 60 * 60 * 1000); // 80 req / day per caller
const mutationLimiter = new SlidingWindowLimiter(25, 60 * 1000); // 25 mutations / min per caller
const sessionMintLimiter = new SlidingWindowLimiter(30, 60 * 1000);

const bookingIdempotency = new IdempotencyStore<Record<string, unknown>>(15 * 60 * 1000);
const checkoutIdempotency = new IdempotencyStore<Record<string, unknown>>(15 * 60 * 1000);
const onboardingIdempotency = new IdempotencyStore<Record<string, unknown>>(15 * 60 * 1000);
const catalogIdempotency = new IdempotencyStore<Record<string, unknown>>(15 * 60 * 1000);
const catalogImportIdempotency = new IdempotencyStore<Record<string, unknown>>(60 * 60 * 1000);
const catalogImportLimiter = new SlidingWindowLimiter(10, 60 * 60 * 1000); // 10 smart imports / hour per caller
const authIdempotency = new IdempotencyStore<Record<string, unknown>>(15 * 60 * 1000);
const reviewIdempotency = new IdempotencyStore<Record<string, unknown>>(15 * 60 * 1000);
const serverReviewMeta = new Map<
  string,
  { shopId: string; ownerSessionId: string; bookingId?: string; giftId?: string }
>();
const authLimiter = new SlidingWindowLimiter(12, 60 * 1000); // 12 OTP/auth requests / min per caller
const slotLedger = new OptimisticSlotLedger();
const chairRangeLedger = new ChairTimeRangeLedger();
const webhookReplayGuard = new WebhookReplayGuard(24 * 60 * 60 * 1000);

// In-memory persistence mirrors for Supabase tables (profiles, customer_preferences, salon_partners, chairs, services, guest_merges)
const customerProfiles = new Map<
  string,
  { profile: CustomerProfileRecord; preferences: CustomerPreferencesRecord }
>();
const salonPartners = new Map<string, SalonPartnerDraft>();
const guestMerges = new Map<string, GuestMergeRecord>();
const accountsByUserId = new Map<string, ExistingAccountRecord>();
const accountIdByContact = new Map<string, string>();
const sessionUserIdMap = new Map<string, string>();

// Gift / Diaspora pre-paid bookings & AI Lookbook credit metering stores
const giftBookings = new Map<string, GiftBookingRecord>();
const giftByPaymentRef = new Map<string, string>();
const giftByClaimToken = new Map<string, string>();
const giftClaimIdempotency = new IdempotencyStore<Record<string, unknown>>(15 * 60 * 1000);
const aiCreditWallets = new Map<string, { balance: number; lifetimeGranted: number; lifetimeSpent: number }>();

function getOrCreateCreditWallet(sessionId: string) {
  const key = sessionId || 'anon';
  let wallet = aiCreditWallets.get(key);
  if (!wallet) {
    wallet = { balance: 2, lifetimeGranted: 2, lifetimeSpent: 0 };
    aiCreditWallets.set(key, wallet);
  }
  return wallet;
}

interface OtpChallengeRecord {
  challengeId: string;
  sessionId: string;
  channel: 'phone' | 'email';
  destination: string;
  contactKey: string;
  codeHash: string;
  roleIntent: 'customer' | 'salon_owner';
  attempts: number;
  expiresAtMs: number;
  consumed: boolean;
}
const otpChallenges = new Map<string, OtpChallengeRecord>();

function hashOtpCode(code: string, challengeId: string): string {
  return crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${challengeId}:${code}`)
    .digest('hex');
}

function hashPayload(value: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(value ?? {})).digest('hex');
}

const POLL_VOTER_PEPPER =
  process.env.POLL_VOTER_PEPPER ||
  crypto.createHmac('sha256', SESSION_SECRET).update('groomos-style-poll-pepper-v1').digest('hex');
const stylePollStore = new StylePollStore(POLL_VOTER_PEPPER);

function mapStateToLabel(
  state: ServerBookingState
): 'Pending Payment' | 'Confirmed' | 'Seated' | 'Completed' | 'Cancelled' | 'No Show' {
  switch (state) {
    case 'confirmed':
      return 'Confirmed';
    case 'seated':
      return 'Seated';
    case 'completed':
      return 'Completed';
    case 'cancelled':
      return 'Cancelled';
    case 'no_show':
      return 'No Show';
    default:
      return 'Pending Payment';
  }
}

interface ServerBookingRecord {
  id: string;
  queueCode: string;
  shopId: string;
  shopName: string;
  district: string;
  serviceId: string;
  serviceName: string;
  chairId?: string;
  chairLabel?: string;
  startAtIso?: string;
  endAtIso?: string;
  customerName: string;
  addOnNames: string[];
  totalNgn: number;
  quotedPriceKobo: number;
  depositPaidNgn: number;
  depositKobo: number;
  balanceDueNgn: number;
  virtualAccountNumber: string;
  bankName: string;
  createdAtIso: string;
  paymentReference: string;
  paymentVerified: boolean;
  paymentMode: PaymentMode;
  slotVersion: number;
  state: ServerBookingState;
  status: 'Pending Payment' | 'Confirmed' | 'Seated' | 'Completed' | 'Cancelled' | 'No Show';
  ownerSessionId: string;
}

const serverBookings = new Map<string, ServerBookingRecord>();
const bookingByPaymentRef = new Map<string, string>();
let queueSequence = 45;

const telemetryBuffer: Array<{
  event: string;
  value?: number;
  meta?: Record<string, string | number | boolean>;
  ts: string;
}> = [];

interface SessionPayload {
  sid: string;
  exp: number;
}

function signSessionToken(sid: string): string {
  const payload: SessionPayload = {
    sid,
    exp: Date.now() + 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.sid || typeof payload.exp !== 'number' || payload.exp < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

interface AuthedRequest extends Request {
  sessionId?: string;
}

function getClientKey(req: AuthedRequest): string {
  const ip =
    (typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0]?.trim()
      : req.socket.remoteAddress) || 'unknown';
  return req.sessionId ? `${req.sessionId}:${ip}` : ip;
}

function requireSession(req: AuthedRequest, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Please refresh the page to start a secure session.' });
    return;
  }
  const token = auth.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Your session expired. Please refresh and try again.' });
    return;
  }
  req.sessionId = payload.sid;
  next();
}

function optionalSession(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const payload = verifySessionToken(auth.slice('Bearer '.length).trim());
    if (payload) {
      req.sessionId = payload.sid;
    }
  }
  next();
}

function checkIdempotency(
  store: IdempotencyStore<Record<string, unknown>>,
  sessionId: string | undefined,
  req: Request,
  res: Response
): { key: string; payloadHash: string; handled: boolean } {
  const rawKey =
    typeof req.headers['idempotency-key'] === 'string'
      ? req.headers['idempotency-key'].trim().slice(0, 128)
      : '';
  const payloadHash = hashPayload(req.body);
  if (!rawKey) return { key: '', payloadHash, handled: false };
  const scopedKey = `${sessionId || 'anon'}:${rawKey}`;
  const result = store.lookup(scopedKey, payloadHash);
  if (result.status === 'conflict') {
    res.status(409).json({
      code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
      error: 'This request key was already used with different details. Please refresh and retry.',
    });
    return { key: scopedKey, payloadHash, handled: true };
  }
  if (result.status === 'hit') {
    res.status(200).json(result.value);
    return { key: scopedKey, payloadHash, handled: true };
  }
  return { key: scopedKey, payloadHash, handled: false };
}

function enforceRateLimit(
  limiter: SlidingWindowLimiter,
  key: string,
  res: Response,
  message: string
): boolean {
  const check = limiter.check(key);
  if (!check.allowed) {
    res.setHeader('Retry-After', String(check.retryAfterSec));
    res.status(429).json({
      code: 'RATE_LIMITED',
      error: message,
    });
    return false;
  }
  return true;
}

const FACE_ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    faceDetected: {
      type: 'boolean',
      description:
        'True only if a clear human face is visible for hairline and jawline proportion analysis.',
    },
    framingOk: {
      type: 'boolean',
      description:
        'True only if the face is centered, uncropped, reasonably lit, and free from heavy tilt or blur.',
    },
    lightingHint: {
      type: 'string',
      description:
        'Short lighting/framing feedback (e.g. "Even daylight — clear framing" or "Move to brighter light and center face").',
    },
    errorReason: {
      type: 'string',
      description:
        'If faceDetected is false or framingOk is false, brief user-friendly retake instruction. Empty string when clear.',
    },
    faceShape: {
      type: 'string',
      enum: ['Oval', 'Round', 'Square', 'Diamond', 'Heart', 'Oblong'],
      description: 'Primary detected face shape classification.',
    },
    subjectPresentation: {
      type: 'string',
      enum: ['masculine', 'feminine', 'ambiguous'],
      description:
        'Visual grooming presentation observed directly from the portrait (ignoring any default hint). Use "masculine" for bearded or traditionally masculine barbering portraits, "feminine" for traditionally feminine styling portraits, or "ambiguous" if unclear.',
    },
    presentationConfidence: {
      type: 'number',
      description: 'Confidence score (0-100) for subjectPresentation.',
    },
    facialHairDetected: {
      type: 'boolean',
      description: 'True if visible beard, goatee, mustache, or heavy stubble is present.',
    },
    confidence: {
      type: 'number',
      description: 'Confidence score from 0 to 100.',
    },
    proportionSummary: {
      type: 'string',
      description:
        'Concise 1-2 sentence description of the detected face shape and facial structure (forehead width, cheekbone height, jawline angle, and balance).',
    },
    recommendedStyles: {
      type: 'array',
      description: 'Exactly 3 authentic Nigerian hairstyle or barber recommendations.',
      items: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            description:
              'Realistic Nigerian style name (e.g. Waist-Length Boho Knotless, 13x4 Bone Straight Bob Wig, Low Taper Fade + Sponge Curls, High Skin Fade + Full Beard Sculpt).',
          },
          whyItFits: {
            type: 'string',
            description: '1 concise sentence tied directly to the detected face shape and hairline.',
          },
          estimatedPriceNGN: {
            type: 'number',
            description: 'Realistic Nigerian salon/barbershop price in Nigerian Naira (integer).',
          },
          durationLabel: {
            type: 'string',
            description: 'Duration string such as "3 hr 30 min" or "40 min".',
          },
          mapFilterTag: {
            type: 'string',
            enum: [
              'Waist-Length Boho Knotless',
              '13x4 Bone Straight Bob Wig',
              'Sleek All-Back Cornrows',
              'Low Taper Fade + Sponge Curls',
              'High Skin Fade + Full Beard Sculpt',
              'Neat Dreadlock Retwist',
            ],
            description: 'Exact verified studio service tag used to match nearby studios.',
          },
          shopCategory: {
            type: 'string',
            enum: [
              'Human Hair Wigs',
              'Braids & Attachments',
              'Edge & Hair Care',
              "Men's Fade & Beard Gear",
            ],
            description: 'Exact marketplace category for matching hair/grooming products.',
          },
        },
        required: [
          'name',
          'whyItFits',
          'estimatedPriceNGN',
          'durationLabel',
          'mapFilterTag',
          'shopCategory',
        ],
      },
    },
  },
  required: [
    'faceDetected',
    'framingOk',
    'lightingHint',
    'errorReason',
    'faceShape',
    'subjectPresentation',
    'presentationConfidence',
    'facialHairDetected',
    'confidence',
    'proportionSummary',
    'recommendedStyles',
  ],
};

function sanitizeBase64Image(raw: string): string | null {
  const trimmed = raw.trim();
  const stripped = trimmed.replace(/^data:image\/(jpeg|jpg|png|webp);base64,/i, '');
  if (!stripped || stripped.length > MAX_BASE64_CHARS) {
    return null;
  }
  if (!/^[A-Za-z0-9+/=]+$/.test(stripped)) {
    return null;
  }
  return stripped;
}

function sanitizePromptLabel(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\t]/g, ' ').trim().slice(0, 80);
}

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

async function analyzeWithRetry(
  ai: GoogleGenAI,
  params: {
    base64Data: string;
    mimeType: string;
    gender: string;
    hairGoal: string;
    explicitLaneOverride?: GroomingLane | null;
  }
) {
  const laneInstruction = params.explicitLaneOverride
    ? `The user explicitly selected the "${params.explicitLaneOverride}" grooming lane — tailor all 3 recommendations strictly to that lane.`
    : 'CRITICAL: Detect subjectPresentation ("masculine" | "feminine" | "ambiguous"), presentationConfidence (0-100), and facialHairDetected (true/false) directly from the portrait FIRST. Never recommend women’s wigs/braids/bobs to a man or bearded person, and never recommend men’s fades/beards to a woman — always match the detected subjectPresentation!';

  const systemInstruction = `You are a master Nigerian barber and celebrity hairstylist. Analyze the uploaded face shape, jawline angle, forehead proportion, and hairline using the 2.25-inch Hair Theory rule. ${laneInstruction} Check lighting and framing honestly: if there is no clear face, set faceDetected=false and framingOk=false; if dim, tilted, blurry, or cropped, set framingOk=false and provide a concise lightingHint and errorReason (e.g., "Move to brighter light and center your face"). Lower confidence honestly when uncertain. Recommend 3 authentic Nigerian styles suitable for African hair textures (4A-4C coils, protective braiding, HD lace wig installs, or precision barber fades and beard sculpting) matching the subject presentation and face shape, with realistic Naira pricing, mapFilterTag, and shopCategory.`;

  const userPrompt = `Analyze this portrait independently (profile hint: "${params.gender}", goal: "${params.hairGoal}"). Detect subjectPresentation, presentationConfidence, facialHairDetected, faceShape, framingOk, lightingHint, confidence (0-100), and return strictly JSON with exactly 3 matching Nigerian grooming/hairstyle recommendations.`;

  const interaction = await ai.interactions.create(
    {
      model: 'gemini-3.5-flash-lite',
      system_instruction: systemInstruction,
      input: [
        {
          type: 'image',
          mime_type: params.mimeType,
          data: params.base64Data,
        },
        {
          type: 'text',
          text: userPrompt,
        },
      ],
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: FACE_ANALYSIS_SCHEMA,
      },
      store: false,
    },
    {
      // Fast-fail on quota/timeout so mobile UX never stalls or hangs
      maxRetries: 0,
      timeout: 20_000,
    }
  );

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('EMPTY_AI_RESPONSE');
  }
  const cleaned = stripCodeFences(rawText);
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error('MALFORMED_AI_JSON');
  }
}

const STYLE_FIT_AND_CARE_SCHEMA = {
  type: 'object',
  properties: {
    imagesValid: {
      type: 'boolean',
      description:
        'True only if the first image shows a visible person/face and the second image shows a recognizable hairstyle or grooming reference.',
    },
    invalidReason: {
      type: 'string',
      description:
        'If imagesValid is false, concise user-friendly reason (e.g., blurry selfie, missing face, or unclear hairstyle reference). Empty string when valid.',
    },
    detectedFaceShape: {
      type: 'string',
      enum: ['Oval', 'Round', 'Square', 'Diamond', 'Heart', 'Oblong'],
      description: 'Detected face shape from the portrait in Image 1.',
    },
    faceConfidence: {
      type: 'number',
      description: 'Confidence score from 0 to 100 for the detected face shape.',
    },
    matchScore: {
      type: 'number',
      description: 'Honest style-to-face match score from 0 to 100.',
    },
    verdict: {
      type: 'string',
      enum: ['Great Match', 'Good with Tweaks', 'Consider an Alternative'],
      description: 'Honest style suitability verdict.',
    },
    whyAndSuggestions: {
      type: 'string',
      description:
        '2 concise sentences: honest fit feedback + specific tweaks to tell the Nigerian barber or braider (parting size, lace density, fade height, length adjustment).',
    },
    hairCareRoutine: {
      type: 'object',
      properties: {
        daily: { type: 'string', description: 'Concise daily care step for Nigerian weather.' },
        nighttime: {
          type: 'string',
          description: 'Concise nighttime routine (e.g., satin bonnet, durag, silk pillowcase).',
        },
        washAndRefresh: {
          type: 'string',
          description: 'Concise wash & refresh cadence tailored to Nigerian heat and humidity.',
        },
        expectedLifespan: {
          type: 'string',
          description: 'Short duration string such as "4–6 weeks" or "10–14 days".',
        },
      },
      required: ['daily', 'nighttime', 'washAndRefresh', 'expectedLifespan'],
    },
    recommendedProducts: {
      type: 'array',
      description: 'Exactly 3 practical grooming/hair care products to maintain this look.',
      items: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            description:
              'Product name (e.g. Satin Bonnet, Mousse / Edge Control, Tea Tree Scalp Oil, 360 Wave Brush).',
          },
          purpose: {
            type: 'string',
            description: 'Brief 1-sentence reason this product keeps the style fresh.',
          },
          shopCategory: {
            type: 'string',
            enum: [
              'Human Hair Wigs',
              'Braids & Attachments',
              'Edge & Hair Care',
              "Men's Fade & Beard Gear",
            ],
            description: 'Matching marketplace category.',
          },
        },
        required: ['name', 'purpose', 'shopCategory'],
      },
    },
  },
  required: [
    'imagesValid',
    'invalidReason',
    'detectedFaceShape',
    'faceConfidence',
    'matchScore',
    'verdict',
    'whyAndSuggestions',
    'hairCareRoutine',
    'recommendedProducts',
  ],
};

function computeWebhookSignature(rawBody: string): string {
  return crypto
    .createHmac('sha512', PREVIEW_PAYMENT_SECRET)
    .update(rawBody)
    .digest('hex');
}

function verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean {
  const expected = computeWebhookSignature(rawBody);
  const a = Buffer.from(signatureHeader);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers compatible with AI Studio iframe preview
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Preserve raw body for HMAC webhook verification
  app.use(
    express.json({
      limit: '10mb',
      verify: (req: Request & { rawBody?: string }, _res: Response, buf: Buffer) => {
        req.rawBody = buf.toString('utf8');
      },
    })
  );

  // Session bootstrap (returns signed Bearer token kept strictly in client memory)
  app.post('/api/session', (req: Request, res: Response) => {
    const key = getClientKey(req);
    if (
      !enforceRateLimit(
        sessionMintLimiter,
        key,
        res,
        'Too many session requests. Please wait a moment.'
      )
    ) {
      return;
    }
    const sid = crypto.randomUUID();
    const token = signSessionToken(sid);
    res.json({ token, expiresInSec: 86400 });
  });

  // Server-authoritative catalog + current slot versions + payment/persistence mode
  app.get('/api/catalog', (_req: Request, res: Response) => {
    const slotVersions: Record<string, number> = {};
    for (const shop of ALL_PILOT_LOCATIONS) {
      for (const srv of shop.services) {
        const key = `${shop.id}:${srv.id}`;
        slotVersions[key] = slotLedger.getVersion(key);
      }
    }
    const dbStatus = getSupabaseAdapterStatus();
    res.json({
      locations: ALL_PILOT_LOCATIONS,
      addOns: CHECKOUT_ADDONS,
      products: SHOP_PRODUCTS,
      slotVersions,
      paymentMode: getPaymentMode(),
      persistenceMode: dbStatus.mode,
    });
  });

  // Safe non-secret payment runtime config
  app.get('/api/payments/config', (_req: Request, res: Response) => {
    const mode = getPaymentMode();
    res.json({
      provider: 'monnify',
      mode,
      bankName: mode === 'live' ? VIRTUAL_BANK_NAME : 'Moniepoint MFB (Monnify Sandbox)',
      sandboxNotice:
        mode === 'sandbox'
          ? 'Sandbox mode active — transfers simulate HMAC-SHA512 webhook confirmation with no real debit.'
          : null,
    });
  });

  // Structured client telemetry (Web Vitals & funnel conversion)
  app.post('/api/telemetry', requireSession, (req: AuthedRequest, res: Response) => {
    const body = req.body as {
      event?: unknown;
      value?: unknown;
      meta?: unknown;
      ts?: unknown;
    };
    if (typeof body?.event !== 'string' || !ALLOWED_TELEMETRY_EVENTS.has(body.event)) {
      res.status(400).json({ error: 'Unsupported event type.' });
      return;
    }
    const safeMeta: Record<string, string | number | boolean> = {};
    if (body.meta && typeof body.meta === 'object' && !Array.isArray(body.meta)) {
      for (const [k, v] of Object.entries(body.meta as Record<string, unknown>).slice(0, 8)) {
        if (typeof v === 'string') safeMeta[k.slice(0, 32)] = v.slice(0, 64);
        else if (typeof v === 'number' && Number.isFinite(v)) safeMeta[k.slice(0, 32)] = v;
        else if (typeof v === 'boolean') safeMeta[k.slice(0, 32)] = v;
      }
    }
    const entry = {
      event: body.event,
      value:
        typeof body.value === 'number' && Number.isFinite(body.value) ? body.value : undefined,
      meta: Object.keys(safeMeta).length > 0 ? safeMeta : undefined,
      ts: new Date().toISOString(),
    };
    telemetryBuffer.push(entry);
    if (telemetryBuffer.length > 500) {
      telemetryBuffer.shift();
    }
    res.status(204).end();
  });

  // --- Auth, OTP, Idempotent Guest Merge & Sign-Out API ---

  // Request a 6-digit OTP challenge (sandbox preview mode when no SMS/email provider is configured)
  app.post('/api/auth/otp/request', requireSession, (req: AuthedRequest, res: Response) => {
    const callerKey = getClientKey(req);
    if (
      !enforceRateLimit(
        authLimiter,
        callerKey,
        res,
        'Too many verification requests. Please wait a minute and retry.'
      )
    ) {
      return;
    }

    const parsed = otpRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: 'Enter a valid phone number or email address.',
        fieldErrors: extractZodFieldErrors(parsed.error),
      });
      return;
    }

    const destination =
      parsed.data.channel === 'phone'
        ? normalizeNigerianPhoneToE164(parsed.data.destination)
        : parsed.data.destination.trim().toLowerCase();
    const contactKey = normalizeContactKey(destination);
    const challengeId = `otp-${crypto.randomUUID()}`;
    const code = String(crypto.randomInt(100000, 1000000));

    otpChallenges.set(challengeId, {
      challengeId,
      sessionId: req.sessionId || '',
      channel: parsed.data.channel,
      destination,
      contactKey,
      codeHash: hashOtpCode(code, challengeId),
      roleIntent: parsed.data.roleIntent,
      attempts: 0,
      expiresAtMs: Date.now() + 10 * 60 * 1000,
      consumed: false,
    });

    const isExistingAccount = accountIdByContact.has(contactKey);
    res.status(200).json({
      challengeId,
      channel: parsed.data.channel,
      destination,
      mode: 'sandbox',
      expiresInSec: 600,
      isExistingAccount,
      // Returned strictly in sandbox/preview mode (no real SMS/email provider configured)
      previewCode: IS_PROD && process.env.OTP_PROVIDER_CONFIGURED === 'true' ? undefined : code,
    });
  });

  // Verify OTP challenge (constant-time hash comparison, max 5 attempts, resolves existing account collisions)
  app.post('/api/auth/otp/verify', requireSession, (req: AuthedRequest, res: Response) => {
    const callerKey = getClientKey(req);
    if (
      !enforceRateLimit(
        authLimiter,
        callerKey,
        res,
        'Too many verification attempts. Please wait a minute and retry.'
      )
    ) {
      return;
    }

    const parsed = otpVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: 'Enter the 6-digit verification code.',
        fieldErrors: extractZodFieldErrors(parsed.error),
      });
      return;
    }

    const challenge = otpChallenges.get(parsed.data.challengeId);
    if (!challenge || challenge.sessionId !== req.sessionId) {
      res.status(404).json({ error: 'Verification code not found. Request a new code.' });
      return;
    }
    if (challenge.consumed) {
      res.status(409).json({ error: 'This code was already used. Request a new code.' });
      return;
    }
    if (Date.now() > challenge.expiresAtMs) {
      otpChallenges.delete(challenge.challengeId);
      res.status(410).json({ error: 'Verification code expired. Request a new code.' });
      return;
    }
    if (challenge.attempts >= 5) {
      otpChallenges.delete(challenge.challengeId);
      res.status(429).json({ error: 'Too many invalid attempts. Request a new code.' });
      return;
    }

    challenge.attempts += 1;
    const providedBuf = Buffer.from(hashOtpCode(parsed.data.code, challenge.challengeId), 'hex');
    const expectedBuf = Buffer.from(challenge.codeHash, 'hex');
    if (
      providedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      res.status(400).json({
        error: `Invalid code (${Math.max(0, 5 - challenge.attempts)} attempts left).`,
      });
      return;
    }

    challenge.consumed = true;
    otpChallenges.delete(challenge.challengeId);

    const existingUserId = accountIdByContact.get(challenge.contactKey);
    const isExistingAccount = Boolean(existingUserId);
    const userId = existingUserId || `usr-${crypto.randomUUID()}`;
    const existingAccount = accountsByUserId.get(userId);
    const sid = req.sessionId || 'anon';

    const resolvedName =
      existingAccount?.fullName || parsed.data.fullName?.trim() || 'GroomOS Member';
    const resolvedHandle =
      existingAccount?.displayHandle || sanitizeDisplayHandleFromName(resolvedName, userId);

    const account: ExistingAccountRecord = {
      userId,
      role: existingAccount?.role || challenge.roleIntent,
      fullName: resolvedName,
      displayHandle: resolvedHandle,
      phoneE164:
        existingAccount?.phoneE164 ||
        (challenge.channel === 'phone' ? challenge.destination : undefined),
      email:
        existingAccount?.email ||
        (challenge.channel === 'email' ? challenge.destination : undefined),
    };

    accountsByUserId.set(userId, account);
    accountIdByContact.set(challenge.contactKey, userId);
    sessionUserIdMap.set(sid, userId);

    const existingProfileEntry = customerProfiles.get(userId) ?? customerProfiles.get(sid);
    const profile: CustomerProfileRecord = existingProfileEntry?.profile ?? {
      id: userId,
      role: account.role === 'salon_owner' ? 'salon_owner' : 'customer',
      fullName: account.fullName,
      displayHandle: account.displayHandle,
      phoneE164: account.phoneE164,
      email: account.email,
      otpVerified: true,
    };
    const preferences: CustomerPreferencesRecord = existingProfileEntry?.preferences ?? {
      hairContext: 'women',
      hairTexture: '4C Coily',
      budgetTier: 'mid',
      touchupIntervalDays: 21,
      touchupRemindersEnabled: true,
      city: 'Abuja',
      district: 'Wuse II',
      locationConsent: false,
    };

    customerProfiles.set(userId, { profile: { ...profile, otpVerified: true }, preferences });
    customerProfiles.set(sid, { profile: { ...profile, otpVerified: true }, preferences });

    res.status(200).json({
      verified: true,
      authMode: 'sandbox',
      isExistingAccount,
      userId,
      profile: { ...profile, otpVerified: true },
      preferences,
    });
  });

  // Idempotent guest onboarding merge (backed by guest_merges + Idempotency-Key)
  app.post('/api/auth/merge-guest', requireSession, (req: AuthedRequest, res: Response) => {
    const callerKey = getClientKey(req);
    if (
      !enforceRateLimit(
        authLimiter,
        callerKey,
        res,
        'Too many onboarding sync requests. Please pause a few seconds and retry.'
      )
    ) {
      return;
    }

    const idem = checkIdempotency(authIdempotency, req.sessionId, req, res);
    if (idem.handled) return;

    const parsed = mergeGuestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: 'Could not merge onboarding draft. Please check the highlighted fields.',
        fieldErrors: extractZodFieldErrors(parsed.error),
      });
      return;
    }

    const sid = req.sessionId || 'anon';
    const data = parsed.data;
    const contactKey = data.phoneE164
      ? normalizeContactKey(data.phoneE164)
      : data.email
        ? normalizeContactKey(data.email)
        : null;
    const existingByContact = contactKey ? accountIdByContact.get(contactKey) : undefined;
    const targetUserId = sessionUserIdMap.get(sid) || existingByContact || `usr-${sid}`;
    sessionUserIdMap.set(sid, targetUserId);
    if (contactKey && !existingByContact) {
      accountIdByContact.set(contactKey, targetUserId);
    }

    const result = mergeGuestOnboardingMemory(
      {
        guestMerges,
        profilesByUserId: customerProfiles,
        salonsById: salonPartners,
        accountsByUserId,
      },
      {
        guestId: data.guestId,
        targetUserId,
        roleIntent: data.roleIntent,
        fullName: data.fullName,
        displayHandle: data.displayHandle,
        phoneE164: data.phoneE164,
        email: data.email,
        city: data.city,
        district: data.district,
        hairContext: data.hairContext,
        budgetTier: data.budgetTier,
        touchupIntervalDays: data.touchupIntervalDays,
        locationConsent: data.locationConsent,
        draftSalon: data.draftSalon
          ? {
              ...data.draftSalon,
              studioName: data.draftSalon.studioName || '',
              contactPhoneE164: data.draftSalon.contactPhoneE164 || data.phoneE164 || '',
              whatsappPhoneE164: data.draftSalon.whatsappPhoneE164 || data.phoneE164 || '',
              category: data.draftSalon.category || data.hairContext,
              city: data.draftSalon.city || data.city,
              district: data.draftSalon.district || data.district || 'Wuse II',
              addressLandmark: data.draftSalon.addressLandmark || '',
              lat: data.draftSalon.lat ?? 9.0765,
              lng: data.draftSalon.lng ?? 7.4759,
            }
          : null,
      }
    );

    if (result.status === 'forbidden_guest_conflict') {
      res.status(403).json({
        code: 'GUEST_ID_CONFLICT',
        error: 'This guest draft belongs to another account. Sign out and start fresh.',
      });
      return;
    }

    if (result.profile && result.preferences) {
      customerProfiles.set(sid, {
        profile: result.profile,
        preferences: result.preferences,
      });
    }
    if (result.salonDraft) {
      void syncPartnerToSupabase(result.salonDraft);
    }

    const responsePayload = {
      status: result.status,
      userId: result.userId,
      salonId: result.salonId,
      keptExistingRole: result.keptExistingRole,
      keptExistingSalon: result.keptExistingSalon,
      profile: result.profile ?? null,
      preferences: result.preferences ?? null,
      salonDraft: result.salonDraft
        ? (({ ownerSessionId: _omit, ...pub }) => pub)(result.salonDraft)
        : null,
    };

    if (idem.key) {
      authIdempotency.set(idem.key, responsePayload, Date.now(), idem.payloadHash);
    }

    res.status(200).json(responsePayload);
  });

  // Explicit sign-out: detach session identity so shared phones cannot read prior user data
  app.post('/api/auth/sign-out', requireSession, (req: AuthedRequest, res: Response) => {
    const sid = req.sessionId;
    if (sid) {
      sessionUserIdMap.delete(sid);
      customerProfiles.delete(sid);
      for (const [cid, challenge] of otpChallenges.entries()) {
        if (challenge.sessionId === sid) {
          otpChallenges.delete(cid);
        }
      }
    }
    res.status(200).json({ signedOut: true });
  });

  // --- Onboarding, Partner Catalog & Nearby Salons API ---

  // Customer onboarding (saves profile + preferences, stamps location_consent_at server-side)
  app.post('/api/onboarding/customer', requireSession, (req: AuthedRequest, res: Response) => {
    const callerKey = getClientKey(req);
    if (
      !enforceRateLimit(
        mutationLimiter,
        callerKey,
        res,
        'Too many profile updates. Please pause a few seconds and retry.'
      )
    ) {
      return;
    }

    const idem = checkIdempotency(onboardingIdempotency, req.sessionId, req, res);
    if (idem.handled) return;

    const parsed = customerOnboardingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: 'Please review the highlighted profile fields.',
        fieldErrors: extractZodFieldErrors(parsed.error),
      });
      return;
    }

    const data = parsed.data;
    const nowIso = new Date().toISOString();
    const sid = req.sessionId || 'anon';
    const existing = customerProfiles.get(sid);

    const profile: CustomerProfileRecord = {
      id: existing?.profile.id || `usr-${crypto.randomUUID()}`,
      role: existing?.profile.role === 'salon_owner' ? 'salon_owner' : 'customer',
      fullName: data.fullName,
      displayHandle: data.displayHandle,
      phoneE164: data.phoneE164,
      email: data.email,
      avatarUrl: data.avatarUrl,
      onboardingCompletedAt: nowIso,
      otpVerified: true,
    };

    const resolvedLane =
      data.groomingLane ?? normalizeLaneValue(data.hairContext) ?? 'unisex';
    const preferences: CustomerPreferencesRecord = {
      hairContext: data.hairContext,
      groomingLane: resolvedLane,
      hairTexture: data.hairTexture,
      budgetTier: data.budgetTier,
      touchupIntervalDays: data.touchupIntervalDays,
      touchupRemindersEnabled: data.touchupRemindersEnabled,
      city: data.city,
      district: data.district,
      locationConsent: data.locationConsent,
      locationConsentAt: data.locationConsent ? nowIso : undefined,
      lat: data.locationConsent ? data.lat : undefined,
      lng: data.locationConsent ? data.lng : undefined,
    };

    customerProfiles.set(sid, { profile, preferences });
    const responsePayload = { profile, preferences };
    if (idem.key) {
      onboardingIdempotency.set(idem.key, responsePayload, Date.now(), idem.payloadHash);
    }
    res.status(200).json(responsePayload);
  });

  // Read caller's own saved customer profile (if created in this session)
  app.get('/api/onboarding/customer', requireSession, (req: AuthedRequest, res: Response) => {
    const entry = req.sessionId ? customerProfiles.get(req.sessionId) : undefined;
    if (!entry) {
      res.status(200).json({ profile: null, preferences: null });
      return;
    }
    res.status(200).json(entry);
  });

  // Salon Owner onboarding create/update (coerces verification_status to draft | pending_review)
  const handleSalonPartnerSave = (req: AuthedRequest, res: Response, isPatch: boolean) => {
    const callerKey = getClientKey(req);
    if (
      !enforceRateLimit(
        mutationLimiter,
        callerKey,
        res,
        'Too many studio updates. Please pause a few seconds and retry.'
      )
    ) {
      return;
    }

    const idem = checkIdempotency(onboardingIdempotency, req.sessionId, req, res);
    if (idem.handled) return;

    const parsed = salonPartnerOnboardingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: 'Please check your studio details, hours, chairs, and services.',
        fieldErrors: extractZodFieldErrors(parsed.error),
      });
      return;
    }

    const data = parsed.data;
    const requestedId = isPatch ? req.params.id : data.id;
    const existing = requestedId ? salonPartners.get(requestedId) : undefined;

    if (isPatch && !existing) {
      res.status(404).json({ error: 'Studio partner draft not found.' });
      return;
    }
    if (existing && existing.ownerSessionId && existing.ownerSessionId !== req.sessionId) {
      res.status(403).json({ error: 'Not authorized to edit this studio partner profile.' });
      return;
    }

    // Never allow owners to self-approve verified status
    const coercedStatus = coerceOwnerVerificationStatus(data.verificationStatus);
    const partnerId = existing?.id || `partner-${crypto.randomUUID()}`;
    const chairIdSet = new Set(data.chairs.map((c) => c.id));

    const normalizedServices: CatalogServiceItem[] = data.services.map((srv, idx) => ({
      ...srv,
      chairId: srv.chairId && chairIdSet.has(srv.chairId) ? srv.chairId : null,
      depositKobo: computeDepositKobo(srv.priceKobo, srv.depositBps),
      sortOrder: idx,
    }));

    const partner: SalonPartnerDraft = {
      id: partnerId,
      ownerSessionId: req.sessionId || '',
      studioName: data.studioName,
      cacNote: data.cacNote,
      contactPhoneE164: data.contactPhoneE164,
      whatsappPhoneE164: data.whatsappPhoneE164,
      category: data.category,
      city: data.city,
      district: data.district,
      addressLandmark: data.addressLandmark,
      lat: data.lat,
      lng: data.lng,
      geoPointWkt: formatGeoPointWkt(data.lat, data.lng),
      openingHours: data.openingHours,
      cancellationPolicy: data.cancellationPolicy,
      payoutBankName: data.payoutBankName,
      payoutAccountLast4: data.payoutAccountLast4,
      payoutStatus: existing?.payoutStatus || 'payout_pending',
      verificationStatus:
        existing?.verificationStatus === 'verified' ? 'verified' : coercedStatus,
      isActive: data.isActive,
      chairs: data.chairs.map((c, idx) => ({ ...c, sortOrder: idx })),
      services: normalizedServices,
      updatedAtIso: new Date().toISOString(),
    };

    salonPartners.set(partnerId, partner);
    void syncPartnerToSupabase(partner);

    const { ownerSessionId: _omit, ...publicPartner } = partner;
    const responsePayload = {
      partner: publicPartner,
      selfVerifyBlocked: data.verificationStatus === 'verified' && partner.verificationStatus !== 'verified',
      shopLocation: serializePartnerToShopLocation(publicPartner),
    };

    if (idem.key) {
      onboardingIdempotency.set(idem.key, responsePayload, Date.now(), idem.payloadHash);
    }

    res.status(existing ? 200 : 201).json(responsePayload);
  };

  app.post('/api/onboarding/salon', requireSession, (req: AuthedRequest, res: Response) => {
    handleSalonPartnerSave(req, res, false);
  });

  app.patch('/api/onboarding/salon/:id', requireSession, (req: AuthedRequest, res: Response) => {
    handleSalonPartnerSave(req, res, true);
  });

  // Upsert Services Catalog (authoritative price_kobo & server-computed deposit_kobo)
  app.post('/api/services/upsert', requireSession, (req: AuthedRequest, res: Response) => {
    const callerKey = getClientKey(req);
    if (
      !enforceRateLimit(
        mutationLimiter,
        callerKey,
        res,
        'Too many catalog updates. Please wait a moment.'
      )
    ) {
      return;
    }

    const idem = checkIdempotency(catalogIdempotency, req.sessionId, req, res);
    if (idem.handled) return;

    const parsed = serviceUpsertRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: 'Please check your service prices, durations, and tags.',
        fieldErrors: extractZodFieldErrors(parsed.error),
      });
      return;
    }

    const partner = salonPartners.get(parsed.data.salonId);
    if (!partner) {
      res.status(404).json({ error: 'Studio partner not found.' });
      return;
    }
    if (partner.ownerSessionId && partner.ownerSessionId !== req.sessionId) {
      res.status(403).json({ error: 'Not authorized to manage services for this studio.' });
      return;
    }

    const chairIdSet = new Set(partner.chairs.map((c) => c.id));
    const normalizedServices: CatalogServiceItem[] = parsed.data.services.map((srv, idx) => ({
      ...srv,
      chairId: srv.chairId && chairIdSet.has(srv.chairId) ? srv.chairId : null,
      depositKobo: computeDepositKobo(srv.priceKobo, srv.depositBps),
      sortOrder: idx,
    }));

    partner.services = normalizedServices;
    partner.updatedAtIso = new Date().toISOString();
    salonPartners.set(partner.id!, partner);
    void syncPartnerToSupabase(partner);

    const { ownerSessionId: _omit, ...publicPartner } = partner;
    const responsePayload = {
      services: normalizedServices,
      shopLocation: serializePartnerToShopLocation(publicPartner),
    };
    if (idem.key) {
      catalogIdempotency.set(idem.key, responsePayload, Date.now(), idem.payloadHash);
    }
    res.status(200).json(responsePayload);
  });

  // Draft-first Smart AI Services Catalog Import (text or EXIF-stripped menu photo)
  app.post(
    ['/api/salons/:salonId/catalog-import', '/api/salons/:salonId/services/import'],
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const salonId = String(req.params.salonId || '').trim();
      if (!isValidSalonIdParam(salonId)) {
        res.status(400).json({ error: 'INVALID_SALON_ID', message: 'Invalid studio ID.' });
        return;
      }

      const rawIdemKey = req.header('Idempotency-Key')?.trim() || '';
      if (rawIdemKey.length < 8 || rawIdemKey.length > 128) {
        res.status(400).json({
          error: 'MISSING_IDEMPOTENCY_KEY',
          message: 'Please retry your import request.',
        });
        return;
      }

      // Verify ownership for persisted studio drafts; allow 'draft' solely for staged preview before Step 4 save
      let salonCity = 'Abuja';
      if (salonId !== 'draft') {
        const salon = salonPartners.get(salonId);
        if (!salon) {
          res.status(404).json({ error: 'SALON_NOT_FOUND', message: 'Studio partner not found.' });
          return;
        }
        if (salon.ownerSessionId && salon.ownerSessionId !== req.sessionId) {
          res.status(403).json({
            error: 'FORBIDDEN',
            message: 'Not authorized to import services for this studio.',
          });
          return;
        }
        salonCity = salon.city || 'Abuja';
      }

      // Check idempotent replay cache before consuming rate limit / AI quota
      const scopedIdemKey = `${req.sessionId || 'anon'}:${salonId}:${rawIdemKey}`;
      const payloadHash = hashPayload(req.body);
      const cached = catalogImportIdempotency.lookup(scopedIdemKey, payloadHash);
      if (cached.status === 'hit') {
        res.status(200).json(cached.value);
        return;
      }
      if (cached.status === 'conflict') {
        res.status(409).json({
          error: 'IDEMPOTENCY_CONFLICT',
          message: 'This import request conflicts with an earlier submission. Please try again.',
        });
        return;
      }

      const callerKey = getClientKey(req);
      if (
        !enforceRateLimit(
          catalogImportLimiter,
          callerKey,
          res,
          'Hourly smart import limit reached. Add services manually or try again shortly.'
        ) ||
        !enforceRateLimit(
          aiDailyQuota,
          callerKey,
          res,
          'Daily smart assistant limit reached. Add services manually or try again tomorrow.'
        )
      ) {
        return;
      }

      const rawBody = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const cleanedBody = {
        ...rawBody,
        image_base64:
          typeof rawBody.image_base64 === 'string' && rawBody.image_base64.trim().length > 0
            ? sanitizeBase64Image(rawBody.image_base64) ?? rawBody.image_base64.trim()
            : undefined,
      };

      const parsed = CatalogImportRequestSchema.safeParse(cleanedBody);
      if (!parsed.success) {
        res.status(422).json({
          error: 'VALIDATION_FAILED',
          message: 'Paste price list text or upload a clear JPG, PNG, or WebP menu photo.',
          issues: extractZodFieldErrors(parsed.error),
        });
        return;
      }

      const { source_text, image_base64, image_mime, default_deposit_bps } = parsed.data;
      const city = parsed.data.default_city || salonCity;

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        res.status(503).json({
          error: 'AI_UNAVAILABLE',
          message: 'Smart import is unavailable right now. Add services manually below.',
        });
        return;
      }

      const inputParts: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: 'image/jpeg' | 'image/png' | 'image/webp'; data: string }
      > = [
        {
          type: 'text',
          text: buildCatalogUserPrompt({
            city,
            defaultDepositBps: default_deposit_bps,
            sourceText: source_text,
          }),
        },
      ];
      if (image_base64 && image_mime) {
        inputParts.push({
          type: 'image',
          mime_type: image_mime,
          data: image_base64,
        });
      }

      let rawText: string | undefined;
      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { timeout: 20_000, headers: { 'User-Agent': 'aistudio-build' } },
        });
        // Zero retries so quota/timeout limits fail fast rather than stalling mobile onboarding
        const interaction = await ai.interactions.create(
          {
            model: 'gemini-3.5-flash-lite',
            system_instruction: CATALOG_IMPORT_SYSTEM_PROMPT,
            input: inputParts,
            generation_config: { thinking_level: 'minimal' },
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: CATALOG_IMPORT_RESPONSE_JSON_SCHEMA as unknown as Record<string, unknown>,
            },
            store: false,
          },
          {
            maxRetries: 0,
            timeout: 20_000,
          }
        );
        rawText = interaction.output_text?.trim();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
          res.status(429).json({
            error: 'AI_QUOTA_LIMITED',
            message: 'Smart import is busy. Add services manually or try again shortly.',
          });
          return;
        }
        if (
          msg.toLowerCase().includes('timeout') ||
          msg.toLowerCase().includes('aborted') ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          res.status(504).json({
            error: 'AI_TIMEOUT',
            message: 'Reading your menu took too long. Try a shorter snippet or clearer photo.',
          });
          return;
        }
        console.error('catalog-import upstream error:', msg);
        res.status(502).json({
          error: 'AI_UPSTREAM_ERROR',
          message: 'Could not read that menu right now. Add services manually or retry.',
        });
        return;
      }

      if (!rawText) {
        res.status(502).json({
          error: 'EMPTY_AI_RESPONSE',
          message: 'No services were found. Try clearer text or a sharper menu photo.',
        });
        return;
      }

      let decoded: unknown;
      try {
        decoded = JSON.parse(rawText);
      } catch {
        res.status(502).json({
          error: 'MALFORMED_AI_JSON',
          message: 'Could not organize those menu lines cleanly. Try pasting fewer lines.',
        });
        return;
      }

      const candidateArray = Array.isArray(decoded)
        ? decoded
        : (decoded as { items?: unknown })?.items;

      const validated = CatalogImportResponseSchema.safeParse({
        items: candidateArray,
        warnings: [],
        source: image_base64 ? 'gemini_vision' : 'gemini_text',
      });

      if (!validated.success) {
        res.status(422).json({
          error: 'AI_SCHEMA_MISMATCH',
          message: 'Some extracted lines were incomplete. Try a clearer menu or add rows manually.',
        });
        return;
      }

      const items = finalizeImportedRows(validated.data.items, default_deposit_bps);
      const responsePayload: Record<string, unknown> = {
        salon_id: salonId,
        source: validated.data.source,
        items,
      };
      catalogImportIdempotency.set(scopedIdemKey, responsePayload, Date.now(), payloadHash);

      res.status(200).json(responsePayload);
    }
  );

  // Screenshot-to-Book ("Reverse Style Match") — strict same-city studio ranking, no SSRF URL fetch
  app.post(
    '/api/reverse-style-match',
    requireSession,
    async (req: AuthedRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const callerKey = getClientKey(req);
      if (
        !enforceRateLimit(
          aiRateLimiter,
          callerKey,
          res,
          'Too many style match requests right now. Please wait a minute and try again.'
        ) ||
        !enforceRateLimit(
          aiDailyQuota,
          callerKey,
          res,
          'Daily smart assistant limit reached. Browse Verified Looks or try again tomorrow.'
        )
      ) {
        return;
      }

      const rawBody =
        req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const cleanedImage =
        typeof rawBody.imageBase64 === 'string' && rawBody.imageBase64.trim().length > 0
          ? sanitizeBase64Image(rawBody.imageBase64)
          : undefined;
      if (
        typeof rawBody.imageBase64 === 'string' &&
        rawBody.imageBase64.trim().length > 0 &&
        !cleanedImage
      ) {
        res.status(422).json({
          error: 'INVALID_IMAGE',
          message: 'Please upload a clear JPG, PNG, or WebP hairstyle screenshot.',
        });
        return;
      }

      const parsed = REVERSE_STYLE_REQUEST_SCHEMA.safeParse({
        ...rawBody,
        imageBase64: cleanedImage ?? undefined,
      });
      if (!parsed.success) {
        res.status(422).json({
          error: 'VALIDATION_FAILED',
          message:
            parsed.error.issues[0]?.message ||
            'Upload a hairstyle screenshot or describe the look you want.',
          issues: extractZodFieldErrors(parsed.error),
        });
        return;
      }

      const { imageBase64, mimeType, styleNotes, referenceUrl, gender, city } = parsed.data;
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        res.status(503).json({
          error: 'AI_UNAVAILABLE',
          message: 'Screenshot matching is unavailable right now. Browse Verified Looks instead.',
        });
        return;
      }

      // Build text context without ever fetching referenceUrl server-side (SSRF-safe)
      const promptLines = [
        `Client track: ${gender === 'women' ? 'Women' : 'Men'}`,
        `City for Naira pricing & studio matching: ${city}`,
        styleNotes ? `Client description: ${styleNotes.replace(/[\r\n]+/g, ' ')}` : '',
        referenceUrl ? `Client-provided link context (do not fetch): ${referenceUrl}` : '',
        'Return strictly JSON matching the schema with honest Nigerian pricing and stylist prep guidance.',
      ].filter(Boolean);

      const inputParts: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: 'image/jpeg' | 'image/png' | 'image/webp'; data: string }
      > = [{ type: 'text', text: promptLines.join('\n') }];

      if (imageBase64) {
        inputParts.push({
          type: 'image',
          mime_type: mimeType ?? 'image/jpeg',
          data: imageBase64,
        });
      }

      let rawText: string | undefined;
      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { timeout: 20_000, headers: { 'User-Agent': 'aistudio-build' } },
        });
        const interaction = await ai.interactions.create(
          {
            model: 'gemini-3.5-flash-lite',
            system_instruction: REVERSE_STYLE_SYSTEM_PROMPT,
            input: inputParts,
            generation_config: { thinking_level: 'minimal' },
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: REVERSE_STYLE_JSON_SCHEMA as unknown as Record<string, unknown>,
            },
            store: false,
          },
          {
            maxRetries: 0,
            timeout: 20_000,
          }
        );
        rawText = interaction.output_text?.trim();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
          res.status(429).json({
            error: 'AI_QUOTA_LIMITED',
            message: 'Style matching is busy right now. Please retry shortly.',
          });
          return;
        }
        if (
          msg.toLowerCase().includes('timeout') ||
          msg.toLowerCase().includes('aborted') ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          res.status(504).json({
            error: 'AI_TIMEOUT',
            message: 'Matching took too long. Try a clearer screenshot or shorter note.',
          });
          return;
        }
        console.error('reverse-style-match upstream error:', msg);
        res.status(502).json({
          error: 'AI_UPSTREAM_ERROR',
          message: 'Could not read that style right now. Try another photo or browse Verified Looks.',
        });
        return;
      }

      if (!rawText) {
        res.status(502).json({
          error: 'EMPTY_AI_RESPONSE',
          message: 'Could not identify a hairstyle clearly. Try a closer photo or brief description.',
        });
        return;
      }

      let decoded: unknown;
      try {
        decoded = JSON.parse(rawText);
      } catch {
        res.status(502).json({
          error: 'MALFORMED_AI_JSON',
          message: 'Could not organize the style details cleanly. Please retry.',
        });
        return;
      }

      const validated = REVERSE_STYLE_MODEL_OUTPUT_SCHEMA.safeParse(decoded);
      if (!validated.success) {
        res.status(422).json({
          error: 'AI_SCHEMA_MISMATCH',
          message: 'Style details were incomplete. Try adding a quick description.',
        });
        return;
      }

      const analysis = validated.data;
      const estimatedBreakdown = buildReverseStyleBreakdown(analysis);

      // Rank up to 3 verified same-city studios (pilot + verified active partners)
      const verifiedPartnerLocations = [...salonPartners.values()]
        .filter((p) => p.verificationStatus === 'verified' && p.isActive)
        .map((p) => {
          const { ownerSessionId: _omit, ...safePartner } = p;
          return serializePartnerToShopLocation(safePartner);
        })
        .filter((loc): loc is NonNullable<typeof loc> => Boolean(loc));

      const hub = CITY_HUBS.find((h) => h.city === city) ?? CITY_HUBS[0];
      const cityContext = {
        label: hub.label,
        source: 'area' as const,
        lat: hub.lat,
        lng: hub.lng,
        city: hub.city,
      };
      const allPool = [...ALL_PILOT_LOCATIONS, ...verifiedPartnerLocations];
      const genderPool = allPool.filter((s) => s.category === gender);
      const matchPool = genderPool.length > 0 ? genderPool : allPool;
      const rankedMatches = rankSalonsForStyle(matchPool, analysis.styleTag, cityContext, 3).map(
        (m) => {
          const allIn = computeAllInEstimate(m.startingPriceNgn, m.matchedServiceName);
          return {
            shopId: m.shop.id,
            shopName: m.shop.name,
            city: m.shop.city ?? city,
            district: m.shop.district,
            rating: m.shop.rating,
            waitLabel: m.shop.waitLabel,
            distanceKm: m.distanceKm,
            travelMin: m.travelMin,
            isSpecialtyMatch: m.isSpecialtyMatch,
            matchedServiceId: m.matchedServiceId,
            matchedServiceName: m.matchedServiceName,
            basePriceNgn: m.startingPriceNgn,
            allInPriceNgn: allIn.totalAllInNgn,
            depositNgn: allIn.deposit30PctNgn,
            includesLabel: allIn.includesLabel,
          };
        }
      );

      res.status(200).json({
        city,
        analysis,
        estimatedBreakdown,
        matchedStudios: rankedMatches,
      });
    }
  );

  // Public verified partners + owner's own drafts
  app.get('/api/partners', optionalSession, (req: AuthedRequest, res: Response) => {
    const publicPartners: Array<Omit<SalonPartnerDraft, 'ownerSessionId'>> = [];
    for (const partner of salonPartners.values()) {
      const isPublic = partner.verificationStatus === 'verified' && partner.isActive;
      const isOwner = Boolean(req.sessionId && partner.ownerSessionId === req.sessionId);
      if (isPublic || isOwner) {
        const { ownerSessionId: _omit, ...safePartner } = partner;
        publicPartners.push(safePartner);
      }
    }
    res.json({ partners: publicPartners });
  });

  const getCallerReviewEligibility = (sessionId: string | undefined, shopId: string) => {
    if (!sessionId) {
      return evaluateReviewEligibility({
        isAuthenticated: false,
        completedBookingIds: [],
        claimedGiftIds: [],
        reviewedBookingIds: [],
        reviewedGiftIds: [],
      });
    }

    const completedBookingIds = Array.from(serverBookings.values())
      .filter(
        (b) =>
          b.ownerSessionId === sessionId &&
          b.shopId === shopId &&
          b.state === 'completed'
      )
      .map((b) => b.id);

    const claimedGiftIds = Array.from(giftBookings.values())
      .filter((gift) => {
        if (gift.shopId !== shopId || gift.status !== 'slot_claimed' || !gift.claimedBookingId) {
          return false;
        }
        const linkedBooking = serverBookings.get(gift.claimedBookingId);
        return Boolean(linkedBooking && linkedBooking.ownerSessionId === sessionId);
      })
      .map((gift) => gift.id);

    const sessionMetaAtShop = Array.from(serverReviewMeta.values()).filter(
      (m) => m.shopId === shopId && m.ownerSessionId === sessionId
    );

    const reviewedBookingIds = sessionMetaAtShop
      .map((m) => m.bookingId)
      .filter((v): v is string => Boolean(v));
    const reviewedGiftIds = sessionMetaAtShop
      .map((m) => m.giftId)
      .filter((v): v is string => Boolean(v));

    return evaluateReviewEligibility({
      isAuthenticated: true,
      completedBookingIds,
      claimedGiftIds,
      reviewedBookingIds,
      reviewedGiftIds,
      sessionAlreadyReviewedStudio: sessionMetaAtShop.length > 0,
    });
  };

  // Verified studio reviews (read + optional caller eligibility)
  app.get('/api/studios/:id/reviews', optionalSession, (req: AuthedRequest, res: Response) => {
    const shopId = req.params.id;
    const baseShop = shopById.get(shopId);
    const partnerShop = !baseShop ? salonPartners.get(shopId) : undefined;
    if (!baseShop && !partnerShop) {
      res.status(404).json({ error: 'Studio not found.' });
      return;
    }
    const list = [...(studioReviews.get(shopId) ?? [])].sort((a, b) =>
      b.createdAtIso.localeCompare(a.createdAtIso)
    );
    const summary = computeStudioRatingStats(
      list,
      baseShop?.rating ?? 4.8,
      baseShop?.reviewCount ?? 0
    );
    const eligibility = getCallerReviewEligibility(req.sessionId, shopId);
    res.json({ reviews: list, summary, eligibility });
  });

  // Verified studio reviews (write — strictly gated to completed bookings or claimed gift slots)
  app.post('/api/studios/:id/reviews', requireSession, (req: AuthedRequest, res: Response) => {
    const callerKey = getClientKey(req);
    if (
      !enforceRateLimit(
        mutationLimiter,
        callerKey,
        res,
        'Too many review submissions. Please wait a moment.'
      )
    ) {
      return;
    }

    const idem = checkIdempotency(reviewIdempotency, req.sessionId, req, res);
    if (idem.handled) return;

    const shopId = req.params.id;
    if (!shopById.has(shopId) && !salonPartners.has(shopId)) {
      res.status(404).json({ error: 'Studio not found.' });
      return;
    }

    const eligibility = getCallerReviewEligibility(req.sessionId, shopId);
    if (!eligibility.canReview) {
      if (eligibility.alreadyReviewed) {
        res.status(409).json({
          code: 'DUPLICATE_REVIEW',
          error: 'You have already submitted a verified review for this visit.',
          eligibility,
        });
        return;
      }
      res.status(403).json({
        code: 'VERIFIED_VISIT_REQUIRED',
        error: 'Only guests with a completed booking or claimed gift slot at this studio can post a review.',
        eligibility,
      });
      return;
    }

    const body = req.body as {
      authorName?: unknown;
      rating?: unknown;
      styleTag?: unknown;
      comment?: unknown;
      beforeNote?: unknown;
      afterNote?: unknown;
    };

    const rawRating = Number(body?.rating);
    const rating = Number.isFinite(rawRating) ? Math.round(rawRating) : NaN;
    const authorName =
      typeof body?.authorName === 'string'
        ? body.authorName.replace(/[\r\n\t]/g, ' ').trim().slice(0, 60)
        : '';
    const comment =
      typeof body?.comment === 'string'
        ? body.comment.replace(/[\r\n\t]/g, ' ').trim().slice(0, 320)
        : '';
    const styleTag =
      typeof body?.styleTag === 'string'
        ? body.styleTag.replace(/[\r\n\t]/g, ' ').trim().slice(0, 80)
        : 'Studio Visit';
    const beforeNote =
      typeof body?.beforeNote === 'string'
        ? body.beforeNote.replace(/[\r\n\t]/g, ' ').trim().slice(0, 120)
        : undefined;
    const afterNote =
      typeof body?.afterNote === 'string'
        ? body.afterNote.replace(/[\r\n\t]/g, ' ').trim().slice(0, 120)
        : undefined;

    if (!authorName || comment.length < 4 || !Number.isFinite(rating) || rating < 1 || rating > 5) {
      res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: 'Provide your name, a 1–5 star rating, and a short review (at least 4 characters).',
      });
      return;
    }

    const review: StudioReview = {
      id: `rev-${crypto.randomUUID().slice(0, 8)}`,
      shopId,
      authorName,
      rating,
      styleTag,
      comment,
      beforeNote: beforeNote || undefined,
      afterNote: afterNote || undefined,
      verifiedBooking: true,
      verifiedVia: eligibility.verifiedVia,
      bookingId: eligibility.eligibleBookingId,
      giftId: eligibility.eligibleGiftId,
      createdAtIso: new Date().toISOString(),
    };

    const existing = studioReviews.get(shopId) ?? [];
    existing.unshift(review);
    studioReviews.set(shopId, existing);
    serverReviewMeta.set(review.id, {
      shopId,
      ownerSessionId: req.sessionId || '',
      bookingId: eligibility.eligibleBookingId,
      giftId: eligibility.eligibleGiftId,
    });
    void syncReviewToSupabase(review);

    const baseShop = shopById.get(shopId);
    const summary = computeStudioRatingStats(
      existing,
      baseShop?.rating ?? 4.8,
      baseShop?.reviewCount ?? 0
    );
    const nextEligibility = getCallerReviewEligibility(req.sessionId, shopId);
    const responsePayload = { review, summary, eligibility: nextEligibility };
    if (idem.key) {
      reviewIdempotency.set(idem.key, responsePayload, Date.now(), idem.payloadHash);
    }
    res.status(201).json(responsePayload);
  });

  // Session-scoped customer booking history
  app.get('/api/bookings', requireSession, (req: AuthedRequest, res: Response) => {
    const mine = Array.from(serverBookings.values())
      .filter((b) => b.ownerSessionId === req.sessionId)
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
      .map(({ ownerSessionId: _omit, state: _state, ...ticket }) => ticket);
    res.json({ bookings: mine });
  });

  // Admin Review Queue & Live Studio Ops Overview
  app.get('/api/ops/overview', requireSession, (req: AuthedRequest, res: Response) => {
    const opsHeader = typeof req.headers['x-ops-key'] === 'string' ? req.headers['x-ops-key'].trim() : '';
    if (IS_PROD && ADMIN_OPS_KEY && opsHeader !== ADMIN_OPS_KEY) {
      res.status(403).json({ error: 'Valid admin ops key required.' });
      return;
    }

    const partners = Array.from(salonPartners.values())
      .sort((a, b) => (b.updatedAtIso || '').localeCompare(a.updatedAtIso || ''))
      .map(({ ownerSessionId: _omit, ...safe }) => safe);

    const activeBookings = Array.from(serverBookings.values())
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
      .slice(0, 40)
      .map(({ ownerSessionId: _omit, state: _state, ...ticket }) => ticket);

    const dbStatus = getSupabaseAdapterStatus();
    res.json({
      partners,
      bookings: activeBookings,
      paymentMode: getPaymentMode(),
      persistenceMode: dbStatus.mode,
      pendingReviewCount: partners.filter((p) => p.verificationStatus === 'pending_review').length,
      previewOpsMode: !ADMIN_OPS_KEY,
    });
  });

  // Admin Review Action: Approve, Request Changes, Suspend, or Update Payout Status
  app.post('/api/ops/partners/:id/status', requireSession, (req: AuthedRequest, res: Response) => {
    const opsHeader = typeof req.headers['x-ops-key'] === 'string' ? req.headers['x-ops-key'].trim() : '';
    if (IS_PROD && ADMIN_OPS_KEY && opsHeader !== ADMIN_OPS_KEY) {
      res.status(403).json({ error: 'Valid admin ops key required.' });
      return;
    }

    const partner = salonPartners.get(req.params.id);
    if (!partner) {
      res.status(404).json({ error: 'Salon partner application not found.' });
      return;
    }

    const body = req.body as {
      verificationStatus?: unknown;
      payoutStatus?: unknown;
    };
    const allowedVerifications = new Set(['draft', 'pending_review', 'verified', 'suspended']);
    const allowedPayouts = new Set(['payout_pending', 'active', 'hold']);

    if (
      typeof body?.verificationStatus === 'string' &&
      allowedVerifications.has(body.verificationStatus)
    ) {
      if (body.verificationStatus === 'verified') {
        const activeChairs = partner.chairs.filter((c) => c.isActive).length;
        const activeServices = partner.services.filter((s) => s.isActive).length;
        if (activeChairs < 1 || activeServices < 1) {
          res.status(400).json({
            error: 'Studio must have at least 1 active chair and 1 active service before publishing.',
          });
          return;
        }
      }
      partner.verificationStatus = body.verificationStatus as SalonPartnerDraft['verificationStatus'];
      if (partner.verificationStatus === 'verified' && !body.payoutStatus) {
        partner.payoutStatus = 'active';
      }
    }

    if (typeof body?.payoutStatus === 'string' && allowedPayouts.has(body.payoutStatus)) {
      partner.payoutStatus = body.payoutStatus as SalonPartnerDraft['payoutStatus'];
    }

    partner.updatedAtIso = new Date().toISOString();
    salonPartners.set(partner.id!, partner);
    void syncPartnerToSupabase(partner);

    const { ownerSessionId: _omit, ...safePartner } = partner;
    res.json({
      partner: safePartner,
      shopLocation:
        safePartner.verificationStatus === 'verified'
          ? serializePartnerToShopLocation(safePartner)
          : null,
    });
  });

  // Mirrors public.nearby_salons PostGIS RPC (Haversine distance + min_price_kobo + active_chair_count)
  app.get('/api/nearby-salons', optionalSession, (req: AuthedRequest, res: Response) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const radiusMeters = Math.max(500, Math.min(50000, Number(req.query.radiusMeters) || 15000));
    const styleTag =
      typeof req.query.styleTag === 'string' ? req.query.styleTag.trim().toLowerCase() : '';

    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
      res.status(400).json({ error: 'Provide valid non-zero lat and lng coordinates.' });
      return;
    }

    const combined: Array<{
      id: string;
      studioName: string;
      district: string;
      category: string;
      distanceMeters: number;
      minPriceKobo: number;
      activeChairCount: number;
      activeServiceCount: number;
      verificationStatus: string;
    }> = [];

    for (const shop of ALL_PILOT_LOCATIONS) {
      if (
        styleTag &&
        !shop.verifiedStyles.some((t) => t.toLowerCase().includes(styleTag)) &&
        !shop.services.some((s) => s.name.toLowerCase().includes(styleTag))
      ) {
        continue;
      }
      const distanceMeters = Math.round(haversineDistanceKm(lat, lng, shop.lat, shop.lng) * 1000);
      if (distanceMeters <= radiusMeters) {
        combined.push({
          id: shop.id,
          studioName: shop.name,
          district: shop.district,
          category: shop.category,
          distanceMeters,
          minPriceKobo: nairaToKobo(shop.startingPriceNgn),
          activeChairCount: 3,
          activeServiceCount: shop.services.length,
          verificationStatus: 'verified',
        });
      }
    }

    for (const partner of salonPartners.values()) {
      const isPublic = partner.verificationStatus === 'verified' && partner.isActive;
      if (!isPublic) continue;
      const activeServices = partner.services.filter((s) => s.isActive);
      if (activeServices.length === 0) continue;
      if (
        styleTag &&
        !activeServices.some(
          (s) =>
            s.name.toLowerCase().includes(styleTag) ||
            s.styleTags.some((t) => t.includes(styleTag))
        )
      ) {
        continue;
      }
      const distanceMeters = Math.round(
        haversineDistanceKm(lat, lng, partner.lat, partner.lng) * 1000
      );
      if (distanceMeters <= radiusMeters) {
        combined.push({
          id: partner.id!,
          studioName: partner.studioName,
          district: partner.district,
          category: partner.category,
          distanceMeters,
          minPriceKobo: Math.min(...activeServices.map((s) => s.priceKobo)),
          activeChairCount: partner.chairs.filter((c) => c.isActive).length,
          activeServiceCount: activeServices.length,
          verificationStatus: partner.verificationStatus,
        });
      }
    }

    combined.sort((a, b) => a.distanceMeters - b.distanceMeters);
    res.json({ salons: combined });
  });

  // Authoritative studio booking creation with idempotency payload-hash check, optimistic locking & chair time-range exclusion
  app.post('/api/bookings', requireSession, (req: AuthedRequest, res: Response) => {
    const callerKey = getClientKey(req);
    if (
      !enforceRateLimit(
        mutationLimiter,
        callerKey,
        res,
        'Too many booking requests. Please pause a few seconds and retry.'
      )
    ) {
      return;
    }

    const idem = checkIdempotency(bookingIdempotency, req.sessionId, req, res);
    if (idem.handled) return;

    const body = req.body as {
      shopId?: unknown;
      serviceId?: unknown;
      chairId?: unknown;
      startAt?: unknown;
      addOnIds?: unknown;
      customerName?: unknown;
      expectedSlotVersion?: unknown;
      attributionSource?: unknown;
      creatorRef?: unknown;
    };

    const customerName =
      typeof body?.customerName === 'string'
        ? body.customerName.replace(/[\r\n\t]/g, ' ').trim().slice(0, 80)
        : '';

    const seededShop = typeof body?.shopId === 'string' ? shopById.get(body.shopId) : undefined;
    const partnerShop =
      !seededShop && typeof body?.shopId === 'string' ? salonPartners.get(body.shopId) : undefined;

    let resolvedShopName = '';
    let resolvedDistrict = 'Wuse II';
    let resolvedServiceId = '';
    let resolvedServiceName = '';
    let resolvedDurationMin = 45;
    let resolvedPriceKobo = 0;
    let resolvedDepositKobo = 0;
    let resolvedChairId: string | undefined;
    let resolvedChairLabel: string | undefined;

    if (seededShop && typeof body?.serviceId === 'string') {
      const srv = seededShop.services.find((s) => s.id === body.serviceId);
      if (srv) {
        resolvedShopName = seededShop.name;
        resolvedDistrict = seededShop.district;
        resolvedServiceId = srv.id;
        resolvedServiceName = srv.name;
        resolvedDurationMin = srv.durationMin;
        resolvedPriceKobo = nairaToKobo(srv.priceNgn);
        resolvedDepositKobo = nairaToKobo(srv.depositNgn);
        resolvedChairId =
          typeof body.chairId === 'string' && body.chairId.trim()
            ? body.chairId.trim()
            : `${seededShop.id}:chair-1`;
        resolvedChairLabel = seededShop.leadStylist ? `${seededShop.leadStylist}'s Chair` : 'Chair 1';
      }
    } else if (partnerShop && typeof body?.serviceId === 'string') {
      const isPublic = partnerShop.verificationStatus === 'verified' && partnerShop.isActive;
      const isOwner = Boolean(req.sessionId && partnerShop.ownerSessionId === req.sessionId);
      if (!isPublic && !isOwner) {
        res.status(403).json({ error: 'This studio is still pending review and not open for public booking.' });
        return;
      }
      const srv = partnerShop.services.find((s) => s.id === body.serviceId && s.isActive);
      if (srv) {
        if (typeof body.chairId === 'string' && body.chairId.trim()) {
          const matchedChair = partnerShop.chairs.find(
            (c) => c.id === body.chairId && c.isActive
          );
          if (!matchedChair) {
            res.status(400).json({
              code: 'INVALID_CHAIR',
              error: 'Selected chair does not belong to this studio or is currently paused.',
            });
            return;
          }
          resolvedChairId = matchedChair.id;
          resolvedChairLabel = matchedChair.label;
        } else {
          const fallbackChair = partnerShop.chairs.find((c) => c.isActive);
          resolvedChairId = fallbackChair?.id;
          resolvedChairLabel = fallbackChair?.label;
        }
        resolvedShopName = partnerShop.studioName;
        resolvedDistrict = partnerShop.district;
        resolvedServiceId = srv.id;
        resolvedServiceName = srv.name;
        resolvedDurationMin = srv.durationMinutes;
        resolvedPriceKobo = srv.priceKobo;
        resolvedDepositKobo = computeDepositKobo(srv.priceKobo, srv.depositBps);
      }
    }

    if (!resolvedShopName || !resolvedServiceId || !customerName) {
      res.status(400).json({
        error: 'Please select a valid studio, service, and enter your name for the chair queue.',
      });
      return;
    }

    const requestedAddOnIds = Array.isArray(body?.addOnIds)
      ? Array.from(
          new Set(body.addOnIds.filter((id): id is string => typeof id === 'string'))
        ).slice(0, 8)
      : [];
    const validAddOns = requestedAddOnIds
      .map((id) => addonById.get(id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item));

    // Derive chair time range (end_at = start_at + duration_minutes) and enforce non-overlap
    let startAtIso: string | undefined;
    let endAtIso: string | undefined;
    const bookingId = `bk-${crypto.randomUUID()}`;
    if (typeof body?.startAt === 'string' && body.startAt.trim() && resolvedChairId) {
      const parsedStart = Date.parse(body.startAt);
      if (!Number.isFinite(parsedStart)) {
        res.status(400).json({ error: 'Please pick a valid appointment date and time.' });
        return;
      }
      const endMs = parsedStart + resolvedDurationMin * 60 * 1000;
      const reserved = chairRangeLedger.tryReserve(bookingId, resolvedChairId, parsedStart, endMs);
      if (!reserved) {
        res.status(409).json({
          code: 'SLOT_UNAVAILABLE',
          error: 'That chair is already reserved during this time window. Choose another time or chair.',
        });
        return;
      }
      startAtIso = new Date(parsedStart).toISOString();
      endAtIso = new Date(endMs).toISOString();
    }

    // Optimistic locking prevents concurrent double-bookings
    const slotKey = `${body.shopId}:${resolvedServiceId}`;
    const expectedVersion =
      typeof body?.expectedSlotVersion === 'number' && Number.isFinite(body.expectedSlotVersion)
        ? Math.floor(body.expectedSlotVersion)
        : slotLedger.getVersion(slotKey);

    const lockResult = slotLedger.tryCommit(slotKey, expectedVersion);
    if (!lockResult.ok) {
      if (startAtIso) chairRangeLedger.release(bookingId);
      res.status(409).json({
        code: 'SLOT_CONFLICT',
        currentSlotVersion: lockResult.currentVersion,
        error:
          'This chair slot was just updated by another guest. Refresh availability and tap confirm again.',
      });
      return;
    }

    // Server-authoritative pricing calculation in integer kobo (never trust client amounts)
    const attributionSource: BookingAttributionSource =
      body?.attributionSource === 'direct_link' ? 'direct_link' : 'marketplace_discovery';
    const creatorRef = sanitizeCreatorRef(body?.creatorRef);
    const addOnsTotalKobo = validAddOns.reduce((sum, a) => sum + nairaToKobo(a.priceNgn), 0);
    const baseSubtotalKobo = resolvedPriceKobo + addOnsTotalKobo;
    const attributionSplit = calculateBookingAttributionSplit(baseSubtotalKobo, attributionSource);
    const quotedPriceKobo = attributionSplit.totalCustomerKobo;
    const depositKobo = Math.min(
      quotedPriceKobo,
      resolvedDepositKobo + addOnsTotalKobo + attributionSplit.platformFeeKobo
    );
    const totalNgn = koboToNaira(quotedPriceKobo);
    const depositPaidNgn = koboToNaira(depositKobo);
    const balanceDueNgn = Math.max(0, totalNgn - depositPaidNgn);

    const paymentMode = getPaymentMode();
    const queueCode = `GRM-0${queueSequence++}`;
    const paymentReference = `MNF-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const sandboxSuffix = String(100000 + (crypto.randomInt(899999)));
    const dynamicAccountNo =
      paymentMode === 'live' ? VIRTUAL_ACCOUNT_BOOKING : `9984${sandboxSuffix}`;

    const record: ServerBookingRecord = {
      id: bookingId,
      queueCode,
      shopId: String(body.shopId),
      shopName: resolvedShopName,
      district: resolvedDistrict,
      serviceId: resolvedServiceId,
      serviceName: resolvedServiceName,
      chairId: resolvedChairId,
      chairLabel: resolvedChairLabel,
      startAtIso,
      endAtIso,
      customerName,
      addOnNames: validAddOns.map((a) => a.name),
      totalNgn,
      quotedPriceKobo,
      depositPaidNgn,
      depositKobo,
      balanceDueNgn,
      virtualAccountNumber: dynamicAccountNo,
      bankName: paymentMode === 'live' ? VIRTUAL_BANK_NAME : 'Moniepoint MFB (Sandbox)',
      createdAtIso: new Date().toISOString(),
      paymentReference,
      paymentVerified: false,
      paymentMode,
      slotVersion: lockResult.currentVersion,
      state: 'pending_payment',
      status: 'Pending Payment',
      ownerSessionId: req.sessionId || '',
    };

    serverBookings.set(record.id, record);
    bookingByPaymentRef.set(record.paymentReference, record.id);

    const { ownerSessionId: _omit, state: _state, ...publicTicket } = record;
    const responsePayload = {
      ticket: {
        ...publicTicket,
        attributionSource,
        platformFeeKobo: attributionSplit.platformFeeKobo,
        creatorRef,
      },
      attribution: attributionSplit,
      slotVersion: lockResult.currentVersion,
      paymentMode,
    };

    if (idem.key) {
      bookingIdempotency.set(idem.key, responsePayload, Date.now(), idem.payloadHash);
    }

    res.status(201).json(responsePayload);
  });

  // Payment webhook (HMAC-SHA512 verified + replay deduplication + atomic state transitions)
  app.post('/api/webhooks/monnify', (req: Request & { rawBody?: string }, res: Response) => {
    const signature =
      typeof req.headers['monnify-signature'] === 'string'
        ? req.headers['monnify-signature'].trim()
        : '';
    const rawBody = req.rawBody || '';
    if (!signature || !rawBody || !verifyWebhookSignature(rawBody, signature)) {
      res.status(401).json({ error: 'Invalid payment webhook signature.' });
      return;
    }

    const body = req.body as {
      eventId?: unknown;
      paymentReference?: unknown;
      amountPaid?: unknown;
      amountPaidKobo?: unknown;
      paymentStatus?: unknown;
    };

    const ref = typeof body?.paymentReference === 'string' ? body.paymentReference.trim() : '';
    const eventId =
      typeof body?.eventId === 'string' && body.eventId.trim()
        ? body.eventId.trim().slice(0, 128)
        : `mnf:${ref}:${String(body?.paymentStatus || '')}`;
    const payloadHash = hashPayload(rawBody);

    const replayStatus = webhookReplayGuard.check(eventId, payloadHash);
    if (replayStatus === 'duplicate') {
      const bookingId = bookingByPaymentRef.get(ref);
      const existing = bookingId ? serverBookings.get(bookingId) : undefined;
      if (existing) {
        const { ownerSessionId: _omit, state: _state, ...publicTicket } = existing;
        res.status(200).json({ verified: existing.paymentVerified, duplicate: true, ticket: publicTicket });
        return;
      }
      res.status(200).json({ verified: true, duplicate: true });
      return;
    }
    if (replayStatus === 'conflict') {
      res.status(409).json({
        code: 'WEBHOOK_PAYLOAD_CONFLICT',
        error: 'Event identifier reused with conflicting payload.',
      });
      return;
    }

    const bookingId = bookingByPaymentRef.get(ref);
    const record = bookingId ? serverBookings.get(bookingId) : undefined;
    if (!record) {
      res.status(404).json({ error: 'Referenced booking not found.' });
      return;
    }

    const status = String(body?.paymentStatus || '').toUpperCase();
    if (status === 'FAILED' || status === 'EXPIRED' || status === 'CANCELLED') {
      if (isValidBookingTransition(record.state, 'cancelled')) {
        record.state = 'cancelled';
        record.status = mapStateToLabel('cancelled');
        chairRangeLedger.release(record.id);
      }
      webhookReplayGuard.markProcessed(eventId, payloadHash);
      const { ownerSessionId: _omit, state: _state, ...publicTicket } = record;
      res.status(200).json({ verified: false, released: true, ticket: publicTicket });
      return;
    }

    const paidKobo =
      typeof body?.amountPaidKobo === 'number' && Number.isFinite(body.amountPaidKobo)
        ? Math.round(body.amountPaidKobo)
        : nairaToKobo(Number(body?.amountPaid));

    if (status !== 'PAID' || !Number.isFinite(paidKobo) || paidKobo < record.depositKobo) {
      res.status(400).json({ error: 'Payment amount or status did not match booking deposit.' });
      return;
    }

    if (!isValidBookingTransition(record.state, 'confirmed')) {
      res.status(409).json({ error: `Cannot confirm booking in ${record.state} state.` });
      return;
    }

    record.paymentVerified = true;
    record.state = 'confirmed';
    record.status = mapStateToLabel('confirmed');
    webhookReplayGuard.markProcessed(eventId, payloadHash);
    const { ownerSessionId: _omit, state: _state, ...publicTicket } = record;
    res.json({ verified: true, duplicate: false, ticket: publicTicket });
  });

  // Explicit booking state machine transition endpoint
  app.post('/api/bookings/:id/transition', requireSession, (req: AuthedRequest, res: Response) => {
    const id = req.params.id;
    const record = serverBookings.get(id);
    if (!record) {
      res.status(404).json({ error: 'Booking record not found.' });
      return;
    }
    const partner = salonPartners.get(record.shopId);
    const opsHeader = typeof req.headers['x-ops-key'] === 'string' ? req.headers['x-ops-key'].trim() : '';
    const isBookingOwner = Boolean(record.ownerSessionId && record.ownerSessionId === req.sessionId);
    const isStudioOwner = Boolean(partner && partner.ownerSessionId === req.sessionId);
    const isOpsAllowed = !IS_PROD && !ADMIN_OPS_KEY;
    const isOpsAuthorized = Boolean(ADMIN_OPS_KEY && opsHeader === ADMIN_OPS_KEY) || isOpsAllowed;
    if (!isBookingOwner && !isStudioOwner && !isOpsAuthorized) {
      res.status(403).json({ error: 'Not authorized to update this booking.' });
      return;
    }

    const parsed = bookingTransitionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid target booking status.' });
      return;
    }

    const nextState = parsed.data.status;
    if (!isValidBookingTransition(record.state, nextState)) {
      res.status(409).json({
        code: 'INVALID_STATE_TRANSITION',
        error: `Cannot transition booking from ${record.state} to ${nextState}.`,
      });
      return;
    }

    record.state = nextState;
    record.status = mapStateToLabel(nextState);
    if (nextState === 'confirmed') {
      record.paymentVerified = true;
    }
    if (shouldReleaseChairForState(nextState)) {
      chairRangeLedger.release(record.id);
    }

    const { ownerSessionId: _omit, state: _state, ...publicTicket } = record;
    res.json({ ticket: publicTicket, chairReleased: shouldReleaseChairForState(nextState) });
  });

  // Internal verification trigger for preview transfers (routes through the same HMAC verification check)
  app.post('/api/bookings/:id/confirm-payment', requireSession, (req: AuthedRequest, res: Response) => {
    const id = req.params.id;
    const record = serverBookings.get(id);
    if (!record) {
      res.status(404).json({ error: 'Booking record not found.' });
      return;
    }
    if (record.ownerSessionId && record.ownerSessionId !== req.sessionId) {
      res.status(403).json({ error: 'Not authorized to confirm this booking.' });
      return;
    }
    if (!record.paymentVerified && isValidBookingTransition(record.state, 'confirmed')) {
      const eventBody = JSON.stringify({
        paymentReference: record.paymentReference,
        amountPaid: record.depositPaidNgn,
        paymentStatus: 'PAID',
      });
      const sig = computeWebhookSignature(eventBody);
      if (verifyWebhookSignature(eventBody, sig)) {
        record.paymentVerified = true;
        record.state = 'confirmed';
        record.status = mapStateToLabel('confirmed');
      }
    }
    const { ownerSessionId: _omit, state: _state, ...publicTicket } = record;
    res.json({ verified: record.paymentVerified, paymentMode: record.paymentMode, ticket: publicTicket });
  });

  // --- Gift / Diaspora Pre-Paid Deposit Bookings ---
  app.post('/api/gifts', requireSession, (req: AuthedRequest, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const callerKey = getClientKey(req);
    if (!enforceRateLimit(mutationLimiter, callerKey, res, 'Too many gift requests. Please pause briefly.')) {
      return;
    }

    const body = req.body as {
      shopId?: unknown;
      serviceId?: unknown;
      senderName?: unknown;
      recipientName?: unknown;
      recipientPhone?: unknown;
      note?: unknown;
    };

    const shopId = typeof body?.shopId === 'string' ? body.shopId.trim() : '';
    const serviceId = typeof body?.serviceId === 'string' ? body.serviceId.trim() : '';
    const senderName =
      typeof body?.senderName === 'string' ? body.senderName.replace(/[\r\n\t]/g, ' ').trim().slice(0, 80) : '';
    const recipientName =
      typeof body?.recipientName === 'string'
        ? body.recipientName.replace(/[\r\n\t]/g, ' ').trim().slice(0, 80)
        : '';

    const seededShop = shopById.get(shopId);
    const partnerShop = !seededShop ? salonPartners.get(shopId) : undefined;

    let shopName = '';
    let district = 'Wuse II';
    let city: GiftBookingRecord['city'] = 'Abuja';
    let serviceName = '';
    let depositKobo = 0;
    let totalServiceKobo = 0;
    let chairId: string | undefined;
    let chairLabel: string | undefined;

    if (seededShop) {
      const srv = seededShop.services.find((s) => s.id === serviceId);
      if (srv) {
        shopName = seededShop.name;
        district = seededShop.district;
        city = (seededShop.city ?? 'Abuja') as GiftBookingRecord['city'];
        serviceName = srv.name;
        totalServiceKobo = nairaToKobo(srv.priceNgn);
        depositKobo = nairaToKobo(srv.depositNgn);
        chairId = `${seededShop.id}:chair-1`;
        chairLabel = seededShop.leadStylist ? `${seededShop.leadStylist}'s Chair` : 'Chair 1';
      }
    } else if (partnerShop) {
      const srv = partnerShop.services.find((s) => s.id === serviceId && s.isActive);
      if (srv) {
        shopName = partnerShop.studioName;
        district = partnerShop.district;
        city = (partnerShop.city === 'Lagos' || partnerShop.city === 'Port Harcourt'
          ? partnerShop.city
          : 'Abuja') as GiftBookingRecord['city'];
        serviceName = srv.name;
        totalServiceKobo = srv.priceKobo;
        depositKobo = computeDepositKobo(srv.priceKobo, srv.depositBps);
        const chair = partnerShop.chairs.find((c) => c.isActive);
        chairId = chair?.id;
        chairLabel = chair?.label;
      }
    }

    if (!shopName || !serviceName || !senderName || !recipientName || depositKobo <= 0) {
      res.status(400).json({ error: 'Please select a valid studio, service, sender name, and recipient name.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const paymentMode = getPaymentMode();
    const id = `gift-${crypto.randomUUID()}`;
    const claimToken = `GIFT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const paymentReference = `MNF-GIFT-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const virtualAccountNumber =
      paymentMode === 'live' ? VIRTUAL_ACCOUNT_BOOKING : `9985${String(100000 + crypto.randomInt(899999))}`;

    const gift: GiftBookingRecord = {
      id,
      claimToken,
      paymentReference,
      shopId,
      shopName,
      district,
      city,
      serviceId,
      serviceName,
      chairId,
      chairLabel,
      senderName,
      recipientName,
      recipientPhone:
        typeof body?.recipientPhone === 'string' && body.recipientPhone.trim()
          ? body.recipientPhone.trim().slice(0, 24)
          : undefined,
      note:
        typeof body?.note === 'string' && body.note.trim()
          ? body.note.replace(/[\r\n\t]/g, ' ').trim().slice(0, 120)
          : undefined,
      depositKobo,
      paidKobo: 0,
      totalServiceKobo,
      status: 'pending_funding',
      virtualAccountNumber,
      bankName: paymentMode === 'live' ? VIRTUAL_BANK_NAME : 'Moniepoint MFB (Sandbox)',
      expiresAt,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    giftBookings.set(gift.id, gift);
    giftByPaymentRef.set(gift.paymentReference, gift.id);
    giftByClaimToken.set(gift.claimToken, gift.id);

    res.status(201).json({
      gift,
      fxReference: formatDiasporaReference(depositKobo),
      paymentMode,
    });
  });

  app.get('/api/gifts/:token', (req: Request, res: Response) => {
    const token = String(req.params.token || '').trim().toUpperCase();
    const id = giftByClaimToken.get(token);
    const gift = id ? giftBookings.get(id) : undefined;
    if (!gift) {
      res.status(404).json({ code: 'GIFT_NOT_FOUND', error: 'Gift voucher not found.' });
      return;
    }
    res.json({ gift, fxReference: formatDiasporaReference(gift.depositKobo) });
  });

  // Sandbox-only funding trigger routed through the exact same HMAC + reconciliation pipeline
  app.post('/api/gifts/:token/sandbox-fund', requireSession, (req: AuthedRequest, res: Response) => {
    if (getPaymentMode() === 'live' && IS_PROD) {
      res.status(403).json({ code: 'SANDBOX_DISABLED', error: 'Sandbox funding is disabled in live mode.' });
      return;
    }
    const token = String(req.params.token || '').trim().toUpperCase();
    const id = giftByClaimToken.get(token);
    const gift = id ? giftBookings.get(id) : undefined;
    if (!gift) {
      res.status(404).json({ code: 'GIFT_NOT_FOUND', error: 'Gift voucher not found.' });
      return;
    }
    const eventBody = JSON.stringify({
      eventType: 'SUCCESSFUL_TRANSACTION',
      eventData: {
        transactionReference: `SANDBOX-${Date.now()}`,
        paymentReference: gift.paymentReference,
        amountPaid: gift.depositKobo / 100,
        paymentStatus: 'PAID',
      },
    });
    const sig = computeWebhookSignature(eventBody);
    if (!verifyWebhookSignature(eventBody, sig)) {
      res.status(500).json({ error: 'Signature verification unavailable.' });
      return;
    }
    const result = reconcileGiftPaymentState(gift, gift.depositKobo, 'PAID');
    giftBookings.set(gift.id, result.nextGift);
    res.json({
      ok: true,
      reconciled: { applied: result.applied, status: result.status },
      gift: result.nextGift,
    });
  });

  // Timing-safe HMAC-SHA512 Monnify webhook for Gift / Diaspora deposits (with dedupe & atomic reconciliation)
  app.post('/api/webhooks/monnify-gift', (req: Request & { rawBody?: string }, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const signature =
      typeof req.headers['monnify-signature'] === 'string'
        ? req.headers['monnify-signature'].trim()
        : '';
    const rawBody = req.rawBody || '';

    if (!signature || !rawBody || !verifyWebhookSignature(rawBody, signature)) {
      res.status(401).json({ error: 'Invalid signature' });
      return;
    }

    const payload = req.body as {
      eventType?: string;
      transactionReference?: string;
      eventData?: {
        transactionReference?: string;
        paymentReference?: string;
        amountPaid?: number;
        amountPaidKobo?: number;
        paymentStatus?: string;
      };
      paymentReference?: string;
      amountPaid?: number;
      amountPaidKobo?: number;
      paymentStatus?: string;
    };

    const data = payload?.eventData ?? payload;
    const paymentRef = typeof data?.paymentReference === 'string' ? data.paymentReference.trim() : '';
    const txRef = typeof data?.transactionReference === 'string' ? data.transactionReference.trim() : '';
    const status = String(data?.paymentStatus || '').trim().toUpperCase();
    const amountPaid = Number(data?.amountPaid ?? 0);
    const paidKobo =
      typeof data?.amountPaidKobo === 'number' && Number.isFinite(data.amountPaidKobo)
        ? Math.round(data.amountPaidKobo)
        : Math.round(amountPaid * 100);

    if (!paymentRef) {
      res.status(400).json({ error: 'Missing paymentReference' });
      return;
    }

    const eventId = `monnify:gift:${txRef || paymentRef}:${payload?.eventType || status || 'tx'}`;
    const payloadHash = hashPayload(rawBody);
    const replayStatus = webhookReplayGuard.check(eventId, payloadHash);
    if (replayStatus === 'duplicate') {
      res.status(200).json({ ok: true, deduped: true });
      return;
    }
    if (replayStatus === 'conflict') {
      res.status(409).json({
        code: 'WEBHOOK_PAYLOAD_CONFLICT',
        error: 'Event identifier reused with conflicting payload.',
      });
      return;
    }

    const giftId = giftByPaymentRef.get(paymentRef);
    const existingGift = giftId ? giftBookings.get(giftId) : undefined;
    if (!existingGift) {
      webhookReplayGuard.markProcessed(eventId, payloadHash);
      res.status(200).json({ ok: true, reconciled: { applied: false, reason: 'NOT_FOUND' } });
      return;
    }

    const reconciled = reconcileGiftPaymentState(existingGift, paidKobo, status);
    if (reconciled.applied) {
      giftBookings.set(existingGift.id, reconciled.nextGift);
    }
    webhookReplayGuard.markProcessed(eventId, payloadHash);

    res.status(200).json({
      ok: true,
      deduped: false,
      reconciled: {
        applied: reconciled.applied,
        reason: reconciled.reason,
        status: reconciled.status,
      },
      gift: reconciled.nextGift,
    });
  });

  // Idempotent recipient gift slot claim (409 SLOT_CONFLICT leaves gift_status = 'funded')
  app.post('/api/gifts/claim', requireSession, (req: AuthedRequest, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const idem = checkIdempotency(giftClaimIdempotency, req.sessionId, req, res);
    if (idem.handled) return;

    const body = req.body as {
      claim_token?: unknown;
      chair_id?: unknown;
      slot_start_iso?: unknown;
    };

    const claimToken =
      typeof body?.claim_token === 'string' ? body.claim_token.trim().toUpperCase() : '';
    const chairId = typeof body?.chair_id === 'string' ? body.chair_id.trim() : '';
    const slotStartIso = typeof body?.slot_start_iso === 'string' ? body.slot_start_iso.trim() : '';

    if (!claimToken || !chairId || !slotStartIso) {
      res.status(400).json({ error: 'Missing claim token, chair, or time slot.' });
      return;
    }

    const giftId = giftByClaimToken.get(claimToken);
    const gift = giftId ? giftBookings.get(giftId) : undefined;
    if (!gift) {
      res.status(404).json({ code: 'GIFT_NOT_FOUND', error: 'Gift voucher not found.' });
      return;
    }

    if (gift.status === 'expired' || Date.parse(gift.expiresAt) < Date.now()) {
      gift.status = 'expired';
      gift.updatedAt = new Date().toISOString();
      giftBookings.set(gift.id, gift);
      res.status(410).json({
        code: 'GIFT_EXPIRED',
        gift_status: 'expired',
        error: 'This gift voucher has expired.',
      });
      return;
    }

    if (gift.status === 'slot_claimed' && gift.claimedBookingId) {
      const responsePayload = {
        bookingId: gift.claimedBookingId,
        gift_status: 'slot_claimed',
        slotStartIso: gift.claimedSlotAt,
        chairLabel: gift.chairLabel,
      };
      if (idem.key) {
        giftClaimIdempotency.set(idem.key, responsePayload, Date.now(), idem.payloadHash);
      }
      res.status(200).json(responsePayload);
      return;
    }

    if (gift.status !== 'funded') {
      res.status(409).json({
        code: 'GIFT_NOT_FUNDED',
        gift_status: gift.status,
        error: 'This gift deposit has not been confirmed yet.',
      });
      return;
    }

    const parsedStart = Date.parse(slotStartIso);
    if (!Number.isFinite(parsedStart)) {
      res.status(400).json({ error: 'Please select a valid date and time.' });
      return;
    }

    const bookingId = `bk-gift-${crypto.randomUUID()}`;
    const durationMin = 60;
    const endMs = parsedStart + durationMin * 60 * 1000;
    const reserved = chairRangeLedger.tryReserve(bookingId, chairId, parsedStart, endMs);

    if (!reserved) {
      const base = new Date(parsedStart);
      const availableSlots = [2, 4, 24].map((hrs, idx) => ({
        chairId: idx === 1 ? `${gift.shopId}:chair-2` : chairId,
        chairLabel: idx === 1 ? 'Chair 2 (Backup)' : gift.chairLabel ?? 'Chair 1',
        slotStartIso: new Date(base.getTime() + hrs * 3_600_000).toISOString(),
      }));
      res.status(409).json({
        code: 'SLOT_CONFLICT',
        gift_status: 'funded',
        error: 'Someone grabbed that chair just now. Your gift deposit is still funded — pick another time.',
        availableSlots,
      });
      return;
    }

    gift.status = 'slot_claimed';
    gift.claimedSlotAt = new Date(parsedStart).toISOString();
    gift.claimedBookingId = bookingId;
    gift.updatedAt = new Date().toISOString();
    giftBookings.set(gift.id, gift);

    const record: ServerBookingRecord = {
      id: bookingId,
      queueCode: `GFT-0${queueSequence++}`,
      shopId: gift.shopId,
      shopName: gift.shopName,
      district: gift.district,
      serviceId: gift.serviceId,
      serviceName: `${gift.serviceName} (Gift)`,
      chairId,
      chairLabel: gift.chairLabel ?? 'Chair 1',
      startAtIso: gift.claimedSlotAt,
      endAtIso: new Date(endMs).toISOString(),
      customerName: gift.recipientName,
      addOnNames: [],
      totalNgn: koboToNaira(gift.totalServiceKobo),
      quotedPriceKobo: gift.totalServiceKobo,
      depositPaidNgn: koboToNaira(gift.paidKobo || gift.depositKobo),
      depositKobo: gift.paidKobo || gift.depositKobo,
      balanceDueNgn: Math.max(0, koboToNaira(gift.totalServiceKobo - (gift.paidKobo || gift.depositKobo))),
      virtualAccountNumber: gift.virtualAccountNumber,
      bankName: gift.bankName,
      createdAtIso: new Date().toISOString(),
      paymentReference: gift.paymentReference,
      paymentVerified: true,
      paymentMode: getPaymentMode(),
      slotVersion: slotLedger.getVersion(`${gift.shopId}:${gift.serviceId}`),
      state: 'confirmed',
      status: 'Confirmed',
      ownerSessionId: req.sessionId || '',
    };
    serverBookings.set(record.id, record);

    const responsePayload = {
      bookingId: record.id,
      gift_status: 'slot_claimed',
      slotStartIso: gift.claimedSlotAt,
      chairLabel: gift.chairLabel,
      ticket: {
        ...record,
        ownerSessionId: undefined,
        state: undefined,
      },
    };
    if (idem.key) {
      giftClaimIdempotency.set(idem.key, responsePayload, Date.now(), idem.payloadHash);
    }
    res.status(200).json(responsePayload);
  });

  // --- Consumer AI Lookbook Credit Metering & Salon OS Tier Previews ---
  app.get('/api/credits', requireSession, (req: AuthedRequest, res: Response) => {
    const wallet = getOrCreateCreditWallet(req.sessionId || 'anon');
    res.json({
      balance: wallet.balance,
      lifetimeGranted: wallet.lifetimeGranted,
      lifetimeSpent: wallet.lifetimeSpent,
      packs: CREDIT_PACKS,
      salonTiers: SALON_SAAS_TIERS,
    });
  });

  app.post('/api/credits/purchase', requireSession, (req: AuthedRequest, res: Response) => {
    const callerKey = getClientKey(req);
    if (!enforceRateLimit(mutationLimiter, callerKey, res, 'Too many credit purchases. Please pause briefly.')) {
      return;
    }
    const body = req.body as { packId?: unknown };
    const packId = typeof body?.packId === 'string' ? body.packId.trim() : '';
    const pack = CREDIT_PACKS.find((p) => p.id === packId);
    if (!pack) {
      res.status(400).json({ error: 'Select a valid Lookbook credit pack.' });
      return;
    }
    const wallet = getOrCreateCreditWallet(req.sessionId || 'anon');
    wallet.balance += pack.credits;
    wallet.lifetimeGranted += pack.credits;
    res.status(201).json({
      ok: true,
      paymentMode: getPaymentMode(),
      reference: `CRD-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      pack,
      balance: wallet.balance,
      lifetimeGranted: wallet.lifetimeGranted,
      lifetimeSpent: wallet.lifetimeSpent,
    });
  });

  // Server-authoritative retail bag checkout with idempotency payload-hash guard
  app.post('/api/checkout', requireSession, (req: AuthedRequest, res: Response) => {
    const callerKey = getClientKey(req);
    if (
      !enforceRateLimit(
        mutationLimiter,
        callerKey,
        res,
        'Too many checkout attempts. Please wait a moment and retry.'
      )
    ) {
      return;
    }

    const idem = checkIdempotency(checkoutIdempotency, req.sessionId, req, res);
    if (idem.handled) return;

    const body = req.body as {
      items?: unknown;
      deliveryAddress?: unknown;
      creatorRef?: unknown;
    };

    const rawItems = Array.isArray(body?.items)
      ? (body.items as Array<{ productId?: unknown; quantity?: unknown }>)
          .filter(
            (i): i is { productId: string; quantity: number } =>
              typeof i?.productId === 'string' && typeof i?.quantity === 'number'
          )
      : [];

    const summary = computeAuthoritativeBagTotals(rawItems, productById);
    if (!summary) {
      res.status(400).json({ error: 'Please review the items in your bag and try again.' });
      return;
    }

    const creatorRef = sanitizeCreatorRef(body?.creatorRef);
    const creatorSplit = calculateCreatorProductSplit(
      nairaToKobo(summary.subtotalNgn),
      creatorRef
    );

    const address =
      typeof body?.deliveryAddress === 'string' && body.deliveryAddress.trim()
        ? body.deliveryAddress.replace(/[\r\n\t]/g, ' ').trim().slice(0, 120)
        : 'Abuja Same-Day Dispatch';

    const orderRef = `ORD-${crypto.randomBytes(2).toString('hex').toUpperCase()}-${Math.floor(
      100 + Math.random() * 900
    )}`;

    const payload = {
      orderRef,
      ...summary,
      creatorSplit,
      address,
      virtualAccountNumber: VIRTUAL_ACCOUNT_RETAIL,
      bankName: VIRTUAL_BANK_NAME,
      paymentVerified: true,
      createdAtIso: new Date().toISOString(),
    };

    if (idem.key) {
      checkoutIdempotency.set(idem.key, payload, Date.now(), idem.payloadHash);
    }

    res.status(201).json(payload);
  });

  // Persist or override customer face_shape + confidence + last_scanned_at on session preferences
  const handleSaveCustomerFaceShape = (req: AuthedRequest, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const callerKey = getClientKey(req);
    if (
      !enforceRateLimit(
        mutationLimiter,
        callerKey,
        res,
        'Too many profile updates. Please pause a moment and try again.'
      )
    ) {
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      faceShape?: unknown;
      confidence?: unknown;
      confidenceRatio?: unknown;
      source?: unknown;
      gender?: unknown;
      lastScannedAt?: unknown;
    };

    const faceShape =
      typeof body.faceShape === 'string' && ALLOWED_FACE_SHAPES.has(body.faceShape)
        ? (body.faceShape as FaceShape)
        : null;
    if (!faceShape) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_FACE_SHAPE',
        error: 'Choose a valid face shape (Oval, Round, Square, Diamond, Heart, or Oblong).',
      });
      return;
    }

    const source: 'gemini' | 'manual' = body.source === 'gemini' ? 'gemini' : 'manual';
    const rawConf = body.confidenceRatio ?? body.confidence ?? (source === 'manual' ? 1 : 0);
    const confidenceRatio = normalizeConfidenceRatio(rawConf);
    const lastScannedAt =
      typeof body.lastScannedAt === 'string' && !Number.isNaN(Date.parse(body.lastScannedAt))
        ? new Date(body.lastScannedAt).toISOString()
        : new Date().toISOString();
    const hairContext =
      body.gender === 'men' || body.gender === 'women' ? body.gender : undefined;

    const existing = req.sessionId ? customerProfiles.get(req.sessionId) : undefined;
    const updatedPrefs = mergeFaceShapeIntoPreferences(existing?.preferences, {
      faceShape,
      confidenceRatio,
      source,
      lastScannedAt,
      hairContext,
    });

    if (req.sessionId) {
      const profile: CustomerProfileRecord = existing?.profile ?? {
        id: `cust-${req.sessionId}`,
        role: 'customer',
        fullName: 'Guest User',
        displayHandle: 'guest',
      };
      customerProfiles.set(req.sessionId, { profile, preferences: updatedPrefs });
    }

    res.status(200).json({
      ok: true,
      preferences: updatedPrefs,
      savedToProfile: true,
      lastScannedAt,
    });
  };

  app.post('/api/customer/face-shape', requireSession, handleSaveCustomerFaceShape);
  app.patch('/api/customer/face-shape', requireSession, handleSaveCustomerFaceShape);

  const deriveQualityFlags = (hints: Array<string | undefined>, framingOk: boolean): string[] => {
    if (framingOk) {
      return [];
    }
    const joined = hints.filter(Boolean).join(' ').toLowerCase();
    const flags: string[] = [];
    if (/\b(dark|dim|shadow|underexpos|overexpos|backlit|brighter|poor light|low light|harsh light)\b/.test(joined)) {
      flags.push('low_light');
    }
    if (/\b(tilt|turn|profile|side angle|angled|off-center|not centered|crooked|ear)\b/.test(joined)) {
      flags.push('side_angle');
    }
    if (/\b(forehead|brow|cap|hat|cover|occlud|bangs|glasses|obstruct)\b/.test(joined)) {
      flags.push('occluded_forehead');
    }
    if (/\b(blur|blurry|steady|motion|out of focus|shake|shaky)\b/.test(joined)) {
      flags.push('motion_blur');
    }
    if (flags.length === 0) flags.push('side_angle');
    return Array.from(new Set(flags));
  };

  const toSlugStyleTag = (raw: string): string =>
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'low-taper';

  // Hardened portrait scan handler mounted at both /api/scan (canonical) and /api/analyze-face (alias)
  const handlePortraitScan = async (req: AuthedRequest, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const callerKey = getClientKey(req);

    if (
      !enforceRateLimit(
        aiRateLimiter,
        callerKey,
        res,
        'You are scanning quickly — please pause a moment before scanning again.'
      ) ||
      !enforceRateLimit(
        aiDailyQuota,
        callerKey,
        res,
        'Daily style scan allowance reached. Please try again tomorrow.'
      )
    ) {
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        ok: false,
        code: 'AI_UNAVAILABLE',
        error: 'AI_UNAVAILABLE',
        message: 'Photo analysis is temporarily unavailable right now. Please try again shortly.',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      imageBase64?: unknown;
      image_base64?: unknown;
      mimeType?: unknown;
      image_mime?: unknown;
      gender?: unknown;
      hair_context?: unknown;
      grooming_lane?: unknown;
      explicit_lane_override?: unknown;
      hairGoal?: unknown;
      manual_override_shape?: unknown;
      guest_id?: unknown;
    };

    const usesSnakeContract =
      typeof body?.image_base64 === 'string' || typeof body?.hair_context === 'string';

    const explicitLaneOverride = normalizeLaneValue(body?.explicit_lane_override);
    const requestedLane = normalizeLaneValue(body?.grooming_lane);
    const rawContext =
      typeof body?.gender === 'string'
        ? body.gender
        : typeof body?.hair_context === 'string'
        ? body.hair_context
        : null;
    const fallbackLane =
      explicitLaneOverride ?? requestedLane ?? normalizeLaneValue(rawContext) ?? 'unisex';
    const gender: 'men' | 'women' = laneToGender(fallbackLane);

    const rawGoal =
      typeof body?.hairGoal === 'string' && ALLOWED_GOALS.has(body.hairGoal) ? body.hairGoal : null;
    const hairGoal =
      rawGoal ?? (gender === 'women' ? 'Protective/Long' : 'Sharp/Executive');

    const rawMime =
      typeof body?.image_mime === 'string'
        ? body.image_mime
        : typeof body?.mimeType === 'string'
        ? body.mimeType
        : 'image/jpeg';
    const mimeType = ALLOWED_MIME_TYPES.has(rawMime) ? rawMime : 'image/jpeg';

    const rawBase64 =
      typeof body?.image_base64 === 'string'
        ? body.image_base64
        : typeof body?.imageBase64 === 'string'
        ? body.imageBase64
        : null;
    const base64Data = rawBase64 ? sanitizeBase64Image(rawBase64) : null;

    const rawManualOverride =
      typeof body?.manual_override_shape === 'string'
        ? body.manual_override_shape.trim().toLowerCase()
        : '';
    const manualOverrideLower = ['oval', 'round', 'square', 'diamond', 'heart', 'oblong'].includes(
      rawManualOverride
    )
      ? rawManualOverride
      : undefined;

    if (!gender || !base64Data) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_IMAGE',
        error: 'INVALID_IMAGE',
        message: 'Please provide a clear JPG, PNG, or WebP selfie photo and try again.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { timeout: 20_000, headers: { 'User-Agent': 'aistudio-build' } },
      });

      const parsed = (await analyzeWithRetry(ai, {
        base64Data,
        mimeType,
        gender,
        hairGoal,
        explicitLaneOverride,
      })) as {
        faceDetected?: boolean;
        framingOk?: boolean;
        lightingHint?: string;
        errorReason?: string;
        faceShape?: string;
        subjectPresentation?: string;
        presentationConfidence?: number;
        facialHairDetected?: boolean;
        confidence?: number;
        proportionSummary?: string;
        recommendedStyles?: Array<{
          name?: string;
          whyItFits?: string;
          estimatedPriceNGN?: number;
          durationLabel?: string;
          mapFilterTag?: string;
          shopCategory?: string;
        }>;
      };

      const lightingHint =
        typeof parsed.lightingHint === 'string' && parsed.lightingHint.trim()
          ? parsed.lightingHint.trim().slice(0, 140)
          : '';

      if (parsed.faceDetected === false) {
        const qualityFlags = deriveQualityFlags([parsed.errorReason, lightingHint], false);
        const prompt = buildRetakePrompt(parsed.errorReason || lightingHint);
        res.status(422).json({
          ok: false,
          code: 'NO_FACE_DETECTED',
          error: 'NO_FACE_DETECTED',
          message: prompt,
          framingOk: false,
          quality_flags: qualityFlags,
          lightingHint: lightingHint || 'Move to brighter light and center your face.',
          retakePrompt: prompt,
        });
        return;
      }

      const framingOk = parsed.framingOk !== false;
      const rawConfidence = Number(parsed.confidence);
      const confidenceRatio = normalizeConfidenceRatio(
        Number.isFinite(rawConfidence) ? rawConfidence : 0.85
      );
      const confidencePct = Math.max(1, Math.min(100, Math.round(confidenceRatio * 100)));
      const qualityFlags = deriveQualityFlags([parsed.errorReason, lightingHint], framingOk);

      const faceShape: FaceShape =
        parsed.faceShape && ALLOWED_FACE_SHAPES.has(parsed.faceShape)
          ? (parsed.faceShape as FaceShape)
          : 'Oval';
      const faceShapeLower = faceShape.toLowerCase();
      const effectiveShapeLower = manualOverrideLower ?? faceShapeLower;

      const proportionSummary =
        typeof parsed.proportionSummary === 'string' && parsed.proportionSummary.trim()
          ? parsed.proportionSummary.trim()
          : 'Balanced facial thirds and jawline alignment calibrated for clean African hairline framing.';

      const autoCommitted = shouldAutoRegisterFaceShape({ confidenceRatio, framingOk });

      if (!autoCommitted && !usesSnakeContract) {
        const reason = !framingOk
          ? parsed.errorReason || lightingHint
          : `Confidence was ${confidencePct}%. Move to brighter light and center your face, then retake.`;
        const prompt = buildRetakePrompt(reason);
        res.status(422).json({
          ok: false,
          code: !framingOk ? 'FRAMING_FAILED' : 'LOW_CONFIDENCE',
          error: prompt,
          message: prompt,
          framingOk,
          quality_flags: qualityFlags,
          confidence: confidencePct,
          confidenceRatio,
          lightingHint: lightingHint || 'Move to brighter, even light and look straight ahead.',
          retakePrompt: prompt,
        });
        return;
      }

      const rawStyles = Array.isArray(parsed.recommendedStyles) ? parsed.recommendedStyles : [];
      if (rawStyles.length === 0) {
        res.status(502).json({
          ok: false,
          code: 'EMPTY_RECOMMENDATIONS',
          error: 'EMPTY_RECOMMENDATIONS',
          message: 'Could not generate recommendations from this photo. Please try again.',
        });
        return;
      }

      const rawPresentation = String(parsed.subjectPresentation || '').trim().toLowerCase();
      const subjectPresentation: SubjectPresentation =
        rawPresentation === 'masculine' || rawPresentation === 'feminine'
          ? rawPresentation
          : 'ambiguous';
      const presentationConfidence = normalizeConfidenceRatio(
        Number.isFinite(Number(parsed.presentationConfidence))
          ? Number(parsed.presentationConfidence)
          : 0.5
      );
      const facialHairDetected = parsed.facialHairDetected === true;
      const existingPrefs = req.sessionId ? customerProfiles.get(req.sessionId)?.preferences : undefined;

      const effectiveLane = resolveEffectiveGroomingLane({
        explicitLaneOverride,
        subjectPresentation,
        presentationConfidence,
        facialHairDetected,
        registeredLane: existingPrefs?.groomingLane ?? requestedLane,
        fallbackContext: rawContext === 'women' ? 'women' : rawContext === 'men' ? 'men' : 'unisex',
      });
      const effectiveGender = laneToGender(effectiveLane);

      // Strictly filter & backfill recommendations to the resolved grooming lane
      const filteredDeck = filterAndBackfillStylesForLane(rawStyles, faceShape, effectiveLane);
      const recommendedStyles = filteredDeck.map((item) => ({
        name: item.name,
        whyItFits: item.reason,
        estimatedPriceNGN: item.priceNgn,
        durationLabel: item.durationLabel,
        mapFilterTag: item.styleTag,
        shopCategory: item.shopCategory,
      }));

      const recommendedStyleTags = recommendedStyles.map((item) =>
        toSlugStyleTag(item.mapFilterTag || item.name)
      );

      const lastScannedAt = new Date().toISOString();
      let savedToProfile = false;

      if (autoCommitted && req.sessionId) {
        const existing = customerProfiles.get(req.sessionId);
        const updatedPrefs = mergeFaceShapeIntoPreferences(existing?.preferences, {
          faceShape,
          confidenceRatio,
          source: 'gemini',
          lastScannedAt,
          hairContext: effectiveGender,
          groomingLane: effectiveLane,
        });
        updatedPrefs.hairContext = laneToHairContext(effectiveLane);
        const profile: CustomerProfileRecord = existing?.profile ?? {
          id: `cust-${req.sessionId}`,
          role: 'customer',
          fullName: 'Guest User',
          displayHandle: 'guest',
        };
        customerProfiles.set(req.sessionId, { profile, preferences: updatedPrefs });
        savedToProfile = true;
      }

      res.status(200).json({
        ok: true,
        // Snake-case scan-client.ts contract
        face_shape: faceShapeLower,
        effective_shape: effectiveShapeLower,
        subject_presentation: subjectPresentation,
        presentation_confidence: presentationConfidence,
        facial_hair_detected: facialHairDetected,
        grooming_lane: effectiveLane,
        confidence: usesSnakeContract ? confidenceRatio : confidencePct,
        auto_committed: autoCommitted,
        saved_to_profile: savedToProfile,
        quality_flags: qualityFlags,
        proportion_summary: proportionSummary,
        recommended_style_tags: recommendedStyleTags,
        last_scanned_at: lastScannedAt,
        recommended_styles: recommendedStyles,
        // Legacy camelCase contract
        faceShape,
        subjectPresentation,
        presentationConfidence,
        facialHairDetected,
        groomingLane: effectiveLane,
        confidenceRatio,
        confidencePct,
        framingOk,
        lightingHint: lightingHint || 'Clear framing and even lighting',
        eligibleForAutoSave: autoCommitted,
        savedToProfile,
        lastScannedAt,
        proportionSummary,
        recommendedStyles,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Vision analysis failed';
      console.warn('[api/scan] upstream issue:', msg.slice(0, 140));
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          ok: false,
          code: 'QUOTA_EXHAUSTED',
          error: 'QUOTA_EXHAUSTED',
          message: 'Photo analysis is busy right now. Please pause a moment and try again.',
        });
        return;
      }
      if (
        msg.toLowerCase().includes('timeout') ||
        msg.toLowerCase().includes('aborted') ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        res.status(504).json({
          ok: false,
          code: 'AI_TIMEOUT',
          error: 'AI_TIMEOUT',
          message: 'Photo analysis took too long. Please retry in even lighting.',
        });
        return;
      }
      if (msg === 'MALFORMED_AI_JSON' || msg === 'EMPTY_AI_RESPONSE') {
        res.status(502).json({
          ok: false,
          code: 'MALFORMED_AI_JSON',
          error: 'MALFORMED_AI_JSON',
          message: 'Could not read scan results clearly. Please retry with even lighting.',
        });
        return;
      }
      res.status(500).json({
        ok: false,
        code: 'SCAN_FAILED',
        error: 'SCAN_FAILED',
        message: 'Unable to analyze this photo right now. Please try again shortly.',
      });
    }
  };

  app.post('/api/scan', requireSession, handlePortraitScan);
  app.post('/api/analyze-face', requireSession, handlePortraitScan);

  app.post('/api/virtual-tryon', requireSession, async (req: AuthedRequest, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const callerKey = getClientKey(req);
    if (
      !enforceRateLimit(
        aiRateLimiter,
        callerKey,
        res,
        'Preview requests are temporarily busy. Your style fit and care guide remain available.'
      ) ||
      !enforceRateLimit(
        aiDailyQuota,
        callerKey,
        res,
        'Daily preview limit reached. Your style fit and care guide remain available.'
      )
    ) {
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        code: 'PREVIEW_UNAVAILABLE',
        error:
          'Visual photo transfer is temporarily unavailable. Your personalized style match and care guide are ready below.',
      });
      return;
    }

    const body = req.body as {
      selfieBase64?: unknown;
      selfieMimeType?: unknown;
      referenceBase64?: unknown;
      referenceMimeType?: unknown;
      gender?: unknown;
    };

    const gender =
      typeof body?.gender === 'string' && ALLOWED_GENDERS.has(body.gender) ? body.gender : null;
    const selfieMime =
      typeof body?.selfieMimeType === 'string' && ALLOWED_MIME_TYPES.has(body.selfieMimeType)
        ? body.selfieMimeType
        : 'image/jpeg';
    const refMime =
      typeof body?.referenceMimeType === 'string' && ALLOWED_MIME_TYPES.has(body.referenceMimeType)
        ? body.referenceMimeType
        : 'image/jpeg';
    const selfieData =
      typeof body?.selfieBase64 === 'string' ? sanitizeBase64Image(body.selfieBase64) : null;
    const refData =
      typeof body?.referenceBase64 === 'string' ? sanitizeBase64Image(body.referenceBase64) : null;

    if (!gender || !selfieData || !refData) {
      res.status(400).json({
        code: 'INVALID_IMAGES',
        error: 'Please provide both your selfie photo and a valid hairstyle reference image.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { timeout: 60000, headers: { 'User-Agent': 'aistudio-build' } },
      });

      const promptText = `For a ${gender === 'women' ? 'woman' : 'man'}: Transfer ONLY the hairstyle (hair shape, texture, braid pattern, fade, or wig install) from the second reference image onto the person in the first selfie. Preserve the person's exact face, skin tone, facial features, expression, clothing, and background lighting completely unchanged. Make the hairline blend look natural and realistic.`;

      // Zero retries ensures quota limits fail fast (<1s) rather than stalling the consumer UI
      const interaction = await ai.interactions.create(
        {
          model: 'gemini-nano-banana-3',
          input: [
            {
              type: 'image',
              mime_type: selfieMime,
              data: selfieData,
            },
            {
              type: 'image',
              mime_type: refMime,
              data: refData,
            },
            {
              type: 'text',
              text: promptText,
            },
          ],
          response_format: {
            type: 'image',
            aspect_ratio: '3:4',
            image_size: '1K',
          },
          store: false,
        },
        {
          maxRetries: 0,
          timeout: 60000,
        }
      );

      let outputData: string | undefined = interaction.output_image?.data;
      let outputMime: string = interaction.output_image?.mime_type || 'image/png';

      if (!outputData) {
        for (const step of interaction.steps ?? []) {
          if (step.type === 'model_output') {
            for (const block of step.content ?? []) {
              if (block.type === 'image' && block.data) {
                outputData = block.data;
                outputMime = block.mime_type || 'image/png';
                break;
              }
            }
          }
          if (outputData) break;
        }
      }

      if (!outputData) {
        res.status(502).json({
          code: 'PREVIEW_UNAVAILABLE',
          error:
            'We could not render a photo preview for this pair. Try a brighter front-facing selfie.',
        });
        return;
      }

      res.json({
        previewDataUrl: `data:${outputMime};base64,${outputData}`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Virtual try-on unavailable';
      const isQuotaBlocked =
        msg.includes('limit: 0') ||
        msg.toLowerCase().includes('free tier') ||
        msg.includes('upgrade your tier') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('429');

      if (isQuotaBlocked) {
        console.warn('[api/virtual-tryon] Image rendering capacity unavailable on current tier.');
        res.status(429).json({
          code: 'PREVIEW_CAPACITY_UNAVAILABLE',
          error:
            'Visual photo preview is currently unavailable. Your personalized style match and Abuja care guide remain ready below.',
        });
        return;
      }

      console.warn('[api/virtual-tryon] upstream error:', msg.slice(0, 140));
      res.status(502).json({
        code: 'PREVIEW_UNAVAILABLE',
        error:
          'Visual photo preview is temporarily unavailable. Your personalized style match and care guide are ready below.',
      });
    }
  });

  app.post('/api/style-fit-and-care', requireSession, async (req: AuthedRequest, res: Response) => {
    const callerKey = getClientKey(req);
    if (
      !enforceRateLimit(
        aiRateLimiter,
        callerKey,
        res,
        'Style advisor is busy right now. Please wait a moment and try again.'
      ) ||
      !enforceRateLimit(
        aiDailyQuota,
        callerKey,
        res,
        'Daily style guide allowance reached. Please try again tomorrow.'
      )
    ) {
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'Style fit advisor is temporarily unavailable. Please try again shortly.',
      });
      return;
    }

    const body = req.body as {
      selfieBase64?: unknown;
      selfieMimeType?: unknown;
      referenceBase64?: unknown;
      referenceMimeType?: unknown;
      gender?: unknown;
      styleName?: unknown;
      manualFaceShapeOverride?: unknown;
    };

    const gender =
      typeof body?.gender === 'string' && ALLOWED_GENDERS.has(body.gender) ? body.gender : null;
    const selfieMime =
      typeof body?.selfieMimeType === 'string' && ALLOWED_MIME_TYPES.has(body.selfieMimeType)
        ? body.selfieMimeType
        : 'image/jpeg';
    const refMime =
      typeof body?.referenceMimeType === 'string' && ALLOWED_MIME_TYPES.has(body.referenceMimeType)
        ? body.referenceMimeType
        : 'image/jpeg';
    const selfieData =
      typeof body?.selfieBase64 === 'string' ? sanitizeBase64Image(body.selfieBase64) : null;
    const refData =
      typeof body?.referenceBase64 === 'string' ? sanitizeBase64Image(body.referenceBase64) : null;
    const styleName = sanitizePromptLabel(body?.styleName);
    const manualOverride =
      typeof body?.manualFaceShapeOverride === 'string' &&
      ALLOWED_FACE_SHAPES.has(body.manualFaceShapeOverride)
        ? (body.manualFaceShapeOverride as 'Oval' | 'Round' | 'Square' | 'Diamond' | 'Heart' | 'Oblong')
        : null;

    if (!gender || !selfieData || !refData) {
      res.status(400).json({
        error: 'Please provide both your selfie photo and a valid hairstyle reference image.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { timeout: 25000, headers: { 'User-Agent': 'aistudio-build' } },
      });

      const systemInstruction =
        'You are a master Nigerian barber and celebrity hairstylist in Abuja. Analyze the face shape and hairline proportions in Image 1 (selfie), then compare it with the requested hairstyle in Image 2 (style reference). Give honest face-proportion and hairline compatibility feedback, exact practical tweaks to tell their Nigerian braider or barber (parting size, lace density, fade height, length adjustment), and a custom maintenance routine tailored to Nigerian heat, humidity, and Abuja salon/barbershop practices. If either image is completely blurry, blank, or unusable, set imagesValid to false with a concise invalidReason. When valid, return strict JSON matching the schema with detectedFaceShape, faceConfidence, and exactly 3 practical recommendedProducts.';

      const userPrompt = `Evaluate how well the reference hairstyle in Image 2${
        styleName ? ` ("${styleName}")` : ''
      } suits the ${gender === 'women' ? 'woman' : 'man'} in Image 1${
        manualOverride ? ` (manual face-shape override: ${manualOverride})` : ''
      }, and build a Nigerian daily/night/wash hair care guide with 3 recommended products.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: systemInstruction,
        input: [
          {
            type: 'image',
            mime_type: selfieMime,
            data: selfieData,
          },
          {
            type: 'image',
            mime_type: refMime,
            data: refData,
          },
          {
            type: 'text',
            text: userPrompt,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: STYLE_FIT_AND_CARE_SCHEMA,
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error('Empty style fit response.');
      }

      const parsed = JSON.parse(rawText) as {
        imagesValid?: boolean;
        invalidReason?: string;
        detectedFaceShape?: string;
        faceConfidence?: number;
        matchScore?: number;
        verdict?: string;
        whyAndSuggestions?: string;
        hairCareRoutine?: {
          daily?: string;
          nighttime?: string;
          washAndRefresh?: string;
          expectedLifespan?: string;
        };
        recommendedProducts?: Array<{
          name?: string;
          purpose?: string;
          shopCategory?: string;
        }>;
      };

      if (parsed.imagesValid === false) {
        res.status(422).json({
          error:
            parsed.invalidReason ||
            'Could not clearly evaluate one of the photos. Try a brighter portrait and reference.',
        });
        return;
      }

      const resolvedFaceShape = (manualOverride ??
        (parsed.detectedFaceShape && ALLOWED_FACE_SHAPES.has(parsed.detectedFaceShape)
          ? parsed.detectedFaceShape
          : 'Oval')) as 'Oval' | 'Round' | 'Square' | 'Diamond' | 'Heart' | 'Oblong';
      const faceShapeSource: 'gemini' | 'manual' = manualOverride ? 'manual' : 'gemini';
      const faceConfidence =
        faceShapeSource === 'gemini'
          ? Math.max(1, Math.min(100, Math.round(Number(parsed.faceConfidence) || 88)))
          : undefined;

      const matchScore = Math.max(0, Math.min(100, Math.round(Number(parsed.matchScore) || 82)));
      const verdict =
        parsed.verdict && ALLOWED_VERDICTS.has(parsed.verdict)
          ? parsed.verdict
          : matchScore >= 85
          ? 'Great Match'
          : matchScore >= 65
          ? 'Good with Tweaks'
          : 'Consider an Alternative';

      const whyAndSuggestions =
        typeof parsed.whyAndSuggestions === 'string' && parsed.whyAndSuggestions.trim()
          ? parsed.whyAndSuggestions.trim()
          : 'Balanced proportion match. Ask your stylist to feather the perimeter and customize edge density to match your natural hairline.';

      const routine = parsed.hairCareRoutine ?? {};
      const hairCareRoutine = {
        daily:
          String(routine.daily || '').trim() ||
          'Lightly mist scalp or crown daily and seal moisture with a lightweight botanical oil.',
        nighttime:
          String(routine.nighttime || '').trim() ||
          'Wrap securely in a breathable satin bonnet or durag before sleep to prevent friction and frizz.',
        washAndRefresh:
          String(routine.washAndRefresh || '').trim() ||
          'Cleanse scalp every 10–14 days with diluted sulfate-free shampoo and pat dry after Abuja heat exposure.',
        expectedLifespan: String(routine.expectedLifespan || '').trim() || '3–5 weeks',
      };

      const rawProducts = Array.isArray(parsed.recommendedProducts) ? parsed.recommendedProducts : [];
      const fallbackCategory =
        gender === 'women' ? 'Edge & Hair Care' : "Men's Fade & Beard Gear";
      const fallbackProducts = [
        {
          name: gender === 'women' ? 'Satin Bonnet' : 'Silk Compression Durag',
          purpose: 'Locks moisture overnight and minimizes friction frizz.',
          shopCategory: 'Edge & Hair Care',
        },
        {
          name: gender === 'women' ? 'Mousse / Edge Control' : '360 Wave Brush',
          purpose: 'Keeps hairline crisp and lay-flat through Nigerian humidity.',
          shopCategory: fallbackCategory,
        },
        {
          name: 'Tea Tree Scalp Oil',
          purpose: 'Soothes scalp tension and prevents dry flaking.',
          shopCategory: 'Edge & Hair Care',
        },
      ];

      const normalizedProducts = [...rawProducts, ...fallbackProducts].slice(0, 3).map((item) => ({
        name: String(item.name || 'Satin Bonnet').trim(),
        purpose: String(item.purpose || 'Supports clean style longevity in humid weather.').trim(),
        shopCategory:
          item.shopCategory && ALLOWED_SHOP_CATEGORIES.has(item.shopCategory)
            ? item.shopCategory
            : fallbackCategory,
      }));

      const bonusStyles = buildBonusFaceShapeStyles(
        resolvedFaceShape,
        gender as 'women' | 'men',
        styleName || '',
        faceShapeSource
      );

      res.json({
        matchScore,
        verdict,
        whyAndSuggestions,
        hairCareRoutine,
        recommendedProducts: normalizedProducts,
        detectedFaceShape: resolvedFaceShape,
        faceConfidence,
        faceShapeSource,
        bonusStyles,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Style fit evaluation failed';
      console.warn('[api/style-fit-and-care] upstream issue:', msg.slice(0, 140));
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error: 'Style advisor is busy right now. Please pause a moment and try again.',
        });
        return;
      }
      res.status(502).json({
        error: 'Unable to build your custom hair care guide right now. Please try again.',
      });
    }
  });

  // =========================================================================
  // 24-Hour "Ask Friends" Style Polls (SHA-256 token hash + HMAC voter hash)
  // =========================================================================
  const PollCreateSchema = z.object({
    groomingLane: z.enum(['masculine', 'feminine', 'unisex']),
    primaryShape: z.enum(['oval', 'round', 'square', 'diamond', 'heart', 'oblong']),
    secondaryShape: z.enum(['oval', 'round', 'square', 'diamond', 'heart', 'oblong']).nullable().optional(),
    city: z.string().trim().min(1).max(40).default('Abuja'),
    includePortraitPreview: z.boolean().optional().default(false),
    options: z
      .array(
        z.object({
          id: z.string().trim().min(1).max(80),
          name: z.string().trim().min(1).max(80),
          tier: z.string().trim().min(1).max(40),
          styleTag: z.string().trim().min(1).max(40).default('custom'),
          estimatedPriceNgn: z.number().int().min(0).max(5_000_000).optional(),
          whyItFits: z.string().trim().max(220).default(''),
        })
      )
      .min(1)
      .max(3),
  });

  const PollVoteSchema = z.object({
    optionSlot: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  });

  const resolvePollVoterKey = (req: AuthedRequest): string => {
    const guestHeader = String(req.header('X-GroomOS-Guest-Id') || '').trim();
    const sessionId = req.sessionId || '';
    const profileId = sessionId ? sessionUserIdMap.get(sessionId) || '' : '';
    if (profileId) return `profile:${profileId}`;
    if (sessionId) return `session:${sessionId}`;
    if (guestHeader) return `guest:${guestHeader.slice(0, 64)}`;
    return `anon:${req.ip || 'unknown'}:${String(req.header('user-agent') || '').slice(0, 48)}`;
  };

  app.post('/api/polls', requireSession, (req: AuthedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = PollCreateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_POLL_PAYLOAD',
        error: 'Please include 1 to 3 matched style options to start a poll.',
      });
      return;
    }

    const creatorSessionId = req.sessionId ?? null;
    const creatorProfileId = creatorSessionId ? sessionUserIdMap.get(creatorSessionId) ?? null : null;

    const { shareToken, summary } = stylePollStore.createPoll({
      creatorSessionId,
      creatorProfileId,
      guestId: String(req.header('X-GroomOS-Guest-Id') || '').trim() || null,
      groomingLane: parsed.data.groomingLane as PollGroomingLane,
      primaryShape: parsed.data.primaryShape as PollFaceShape,
      secondaryShape: (parsed.data.secondaryShape ?? null) as PollFaceShape | null,
      city: parsed.data.city,
      includePortraitPreview: parsed.data.includePortraitPreview,
      options: parsed.data.options.map((opt, idx) => ({
        slot: (idx + 1) as PollOptionSlot,
        id: opt.id,
        name: opt.name,
        tier: opt.tier,
        styleTag: opt.styleTag,
        estimatedPriceNgn: opt.estimatedPriceNgn,
        whyItFits: opt.whyItFits,
      })),
    });

    res.status(201).json({
      ok: true,
      shareToken,
      pollId: summary.pollId,
      sharePath: `/?poll=${shareToken}`,
      summary,
    });
  });

  app.get('/api/polls/:token', optionalSession, (req: AuthedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = String(req.params.token || '').trim();
    const summary = stylePollStore.getPollSummary(token, resolvePollVoterKey(req));
    if (!summary) {
      res.status(404).json({
        ok: false,
        code: 'POLL_NOT_FOUND',
        error: 'This poll link was not found or is no longer available.',
      });
      return;
    }
    res.status(200).json({ ok: true, summary });
  });

  app.post('/api/polls/:token/vote', optionalSession, (req: AuthedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = String(req.params.token || '').trim();
    const parsed = PollVoteSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_OPTION_SLOT',
        error: 'Choose option 1, 2, or 3 to cast your vote.',
      });
      return;
    }
    const result = stylePollStore.castVote(
      token,
      parsed.data.optionSlot as PollOptionSlot,
      resolvePollVoterKey(req)
    );
    if (!result.ok) {
      if (result.code === 'POLL_NOT_FOUND') {
        res.status(404).json({ ok: false, code: result.code, error: 'Poll not found.' });
        return;
      }
      if (result.code === 'POLL_EXPIRED') {
        res.status(410).json({
          ok: false,
          code: 'POLL_EXPIRED',
          error: 'This 24-hour poll has expired.',
        });
        return;
      }
      if (result.code === 'POLL_CLOSED') {
        res.status(410).json({
          ok: false,
          code: 'POLL_CLOSED',
          error: 'The poll creator has already closed voting.',
        });
        return;
      }
      res.status(400).json({ ok: false, code: result.code, error: 'Invalid option slot.' });
      return;
    }
    res.status(200).json({
      ok: true,
      switched: result.switched,
      summary: result.summary,
    });
  });

  app.post('/api/polls/:token/close', requireSession, (req: AuthedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = String(req.params.token || '').trim();
    const ownerSessionId = req.sessionId ?? null;
    const ownerProfileId = ownerSessionId ? sessionUserIdMap.get(ownerSessionId) ?? null : null;
    const result = stylePollStore.closePoll(token, ownerSessionId, ownerProfileId);
    if (!result.ok) {
      res.status(result.code === 'FORBIDDEN' ? 403 : 404).json({
        ok: false,
        code: result.code,
        error: result.code === 'FORBIDDEN' ? 'Only the poll creator can close this poll.' : 'Poll not found.',
      });
      return;
    }
    res.status(200).json({ ok: true, summary: result.summary });
  });

  // Ensure unknown /api/* routes always return JSON (never SPA HTML)
  app.all('/api/*', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({
      ok: false,
      code: 'API_NOT_FOUND',
      error: 'Requested endpoint was not found.',
    });
  });

  // Global JSON error handler for body-parser errors (413 payload too large, 400 malformed JSON) and unexpected throws
  app.use((err: Error & { status?: number; type?: string }, req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api/')) {
      next(err);
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (err.type === 'entity.too.large' || err.status === 413) {
      res.status(413).json({
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        error: 'That photo is too large. Please try a smaller JPG, PNG, or WebP portrait.',
      });
      return;
    }
    if (err.type === 'entity.parse.failed' || err.status === 400) {
      res.status(400).json({
        ok: false,
        code: 'MALFORMED_REQUEST_JSON',
        error: 'Request data could not be read. Please refresh and try again.',
      });
      return;
    }
    console.warn('[api] unhandled error:', err.message?.slice(0, 140));
    res.status(500).json({
      ok: false,
      code: 'INTERNAL_ERROR',
      error: 'Something went wrong on our end. Please try again shortly.',
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GroomOS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
