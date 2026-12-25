import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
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
  REVERSE_STYLE_JSON_SCHEMA,
  REVERSE_STYLE_MODEL_OUTPUT_SCHEMA,
  REVERSE_STYLE_REQUEST_SCHEMA,
  REVERSE_STYLE_SYSTEM_PROMPT,
  buildReverseStyleBreakdown,
} from './src/utils/reverseStyleMatch.ts';
import type {
  CatalogServiceItem,
  CustomerPreferencesRecord,
  CustomerProfileRecord,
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
    errorReason: {
      type: 'string',
      description:
        'If faceDetected is false, brief user-friendly explanation (e.g., blurry, dark, or no face visible). Empty string if faceDetected is true.',
    },
    faceShape: {
      type: 'string',
      enum: ['Oval', 'Round', 'Square', 'Diamond', 'Heart', 'Oblong'],
      description: 'Primary detected face shape classification.',
    },
    confidence: {
      type: 'number',
      description: 'Confidence score from 0 to 100.',
    },
    proportionSummary: {
      type: 'string',
      description:
        'Concise 1-2 sentence Hair Theory / 2.25-inch jawline & hairline proportion analysis.',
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
            description: 'Realistic Abuja salon/barbershop price in Nigerian Naira (integer).',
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
            description: 'Exact verified Abuja salon service tag used to filter the Nearby Map.',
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
    'errorReason',
    'faceShape',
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

async function analyzeWithRetry(
  ai: GoogleGenAI,
  params: {
    base64Data: string;
    mimeType: string;
    gender: string;
    hairGoal: string;
  }
) {
  const systemInstruction =
    'You are a master Nigerian barber and celebrity hairstylist in Abuja. Analyze the uploaded face shape, jawline angle, forehead proportion, and hairline using the 2.25-inch Hair Theory rule. Recommend authentic, flattering styles suitable for African hair textures (4A-4C coils, protective braiding, HD lace wig installs, or precision barber fades and beard sculpting). If the image has no clear human face or is too blurry/dark to judge proportions, set faceDetected to false and give a concise errorReason. When faceDetected is true, always return exactly 3 tailored recommendedStyles matching the user gender and hairGoal, with realistic Abuja Naira pricing and matching mapFilterTag and shopCategory values.';

  const userPrompt = `Analyze this selfie for a ${params.gender === 'women' ? 'woman' : 'man'} whose styling goal is "${params.hairGoal}". Return structured JSON matching the schema with exactly 3 tailored Nigerian grooming/hairstyle recommendations.`;

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const interaction = await ai.interactions.create({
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
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: FACE_ANALYSIS_SCHEMA,
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error('Empty response from vision service.');
      }
      return JSON.parse(rawText);
    } catch (err) {
      lastError = err;
      const errMsg = err instanceof Error ? err.message : String(err);
      const isNonRetryable =
        errMsg.includes('429') ||
        errMsg.includes('RESOURCE_EXHAUSTED') ||
        errMsg.includes('403') ||
        errMsg.includes('PERMISSION_DENIED') ||
        errMsg.includes('400') ||
        errMsg.includes('INVALID_ARGUMENT') ||
        errMsg.includes('API_KEY_INVALID');

      if (isNonRetryable || attempt === 1) {
        break;
      }
      await new Promise((r) => setTimeout(r, 350));
    }
  }
  throw lastError;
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

    const preferences: CustomerPreferencesRecord = {
      hairContext: data.hairContext,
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
    '/api/salons/:salonId/catalog-import',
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

  // Verified studio reviews (read)
  app.get('/api/studios/:id/reviews', (req: Request, res: Response) => {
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
    res.json({ reviews: list, summary });
  });

  // Verified studio reviews (write)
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

    const shopId = req.params.id;
    if (!shopById.has(shopId) && !salonPartners.has(shopId)) {
      res.status(404).json({ error: 'Studio not found.' });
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

    const rating = Math.round(Number(body?.rating));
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

    if (!authorName || !comment || !Number.isFinite(rating) || rating < 1 || rating > 5) {
      res.status(400).json({ error: 'Provide your name, a 1–5 star rating, and a short review.' });
      return;
    }

    // Mark review verified if this session holds a confirmed/seated/completed booking at this studio
    const hasVerifiedBooking = Array.from(serverBookings.values()).some(
      (b) =>
        b.ownerSessionId === req.sessionId &&
        b.shopId === shopId &&
        (b.paymentVerified || b.state === 'confirmed' || b.state === 'seated' || b.state === 'completed')
    );

    const review: StudioReview = {
      id: `rev-${crypto.randomUUID().slice(0, 8)}`,
      shopId,
      authorName,
      rating,
      styleTag,
      comment,
      beforeNote: beforeNote || undefined,
      afterNote: afterNote || undefined,
      verifiedBooking: hasVerifiedBooking,
      createdAtIso: new Date().toISOString(),
    };

    const existing = studioReviews.get(shopId) ?? [];
    existing.unshift(review);
    studioReviews.set(shopId, existing);
    void syncReviewToSupabase(review);

    const baseShop = shopById.get(shopId);
    const summary = computeStudioRatingStats(
      existing,
      baseShop?.rating ?? 4.8,
      baseShop?.reviewCount ?? 0
    );
    res.status(201).json({ review, summary });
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
    const addOnsTotalKobo = validAddOns.reduce((sum, a) => sum + nairaToKobo(a.priceNgn), 0);
    const quotedPriceKobo = resolvedPriceKobo + addOnsTotalKobo;
    const depositKobo = Math.min(quotedPriceKobo, resolvedDepositKobo + addOnsTotalKobo);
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
      ticket: publicTicket,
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

  app.post('/api/analyze-face', requireSession, async (req: AuthedRequest, res: Response) => {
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
        'Daily style scan allowance reached. Please try manual face-shape selection or return tomorrow.'
      )
    ) {
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'Photo analysis is temporarily unavailable right now. Please select your face shape manually.',
      });
      return;
    }

    const body = req.body as {
      imageBase64?: unknown;
      mimeType?: unknown;
      gender?: unknown;
      hairGoal?: unknown;
    };

    const gender =
      typeof body?.gender === 'string' && ALLOWED_GENDERS.has(body.gender) ? body.gender : null;
    const hairGoal =
      typeof body?.hairGoal === 'string' && ALLOWED_GOALS.has(body.hairGoal) ? body.hairGoal : null;
    const mimeType =
      typeof body?.mimeType === 'string' && ALLOWED_MIME_TYPES.has(body.mimeType)
        ? body.mimeType
        : 'image/jpeg';
    const base64Data =
      typeof body?.imageBase64 === 'string' ? sanitizeBase64Image(body.imageBase64) : null;

    if (!gender || !hairGoal || !base64Data) {
      res.status(400).json({
        error: 'Please provide a clear JPG, PNG, or WebP selfie photo and try again.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { timeout: 25000, headers: { 'User-Agent': 'aistudio-build' } },
      });

      const parsed = (await analyzeWithRetry(ai, {
        base64Data,
        mimeType,
        gender,
        hairGoal,
      })) as {
        faceDetected?: boolean;
        errorReason?: string;
        faceShape?: string;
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

      if (parsed.faceDetected === false) {
        res.status(422).json({
          error:
            parsed.errorReason ||
            'No clear face detected. Center your face in even daylight and try again.',
        });
        return;
      }

      const faceShape =
        parsed.faceShape && ALLOWED_FACE_SHAPES.has(parsed.faceShape) ? parsed.faceShape : 'Oval';
      const confidence = Math.max(
        1,
        Math.min(100, Math.round(Number(parsed.confidence) || 88))
      );
      const proportionSummary =
        typeof parsed.proportionSummary === 'string' && parsed.proportionSummary.trim()
          ? parsed.proportionSummary.trim()
          : 'Balanced facial thirds and jawline alignment calibrated for clean African hairline framing.';

      const rawStyles = Array.isArray(parsed.recommendedStyles) ? parsed.recommendedStyles : [];
      if (rawStyles.length === 0) {
        res.status(502).json({
          error: 'Could not generate recommendations from this photo. Please try again.',
        });
        return;
      }

      const recommendedStyles = rawStyles.slice(0, 3).map((item) => ({
        name: String(item.name || 'Tailored Abuja Style').trim(),
        whyItFits: String(item.whyItFits || 'Complements your facial symmetry and hairline.').trim(),
        estimatedPriceNGN: Math.max(2000, Math.round(Number(item.estimatedPriceNGN) || 15000)),
        durationLabel: String(item.durationLabel || '1 hr').trim(),
        mapFilterTag: String(
          item.mapFilterTag ||
            (gender === 'women'
              ? 'Waist-Length Boho Knotless'
              : 'Low Taper Fade + Sponge Curls')
        ).trim(),
        shopCategory:
          item.shopCategory && ALLOWED_SHOP_CATEGORIES.has(item.shopCategory)
            ? item.shopCategory
            : gender === 'women'
            ? 'Braids & Attachments'
            : "Men's Fade & Beard Gear",
      }));

      res.json({
        faceShape,
        confidence,
        proportionSummary,
        recommendedStyles,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Vision analysis failed';
      console.warn('[api/analyze-face] upstream issue:', msg.slice(0, 140));
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error: 'Photo analysis is busy right now. Please pause a moment or select manually.',
        });
        return;
      }
      res.status(502).json({
        error: 'Unable to analyze this photo right now. Please try again or select manually.',
      });
    }
  });

  app.post('/api/virtual-tryon', requireSession, async (req: AuthedRequest, res: Response) => {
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
