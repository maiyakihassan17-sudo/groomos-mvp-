export type Gender = 'women' | 'men';

export type GroomingLane = 'masculine' | 'feminine' | 'unisex';

export type SubjectPresentation = 'masculine' | 'feminine' | 'ambiguous';

export type FaceShape = 'Oval' | 'Round' | 'Square' | 'Diamond' | 'Heart' | 'Oblong';

export type HairGoal = 'Low Maintenance' | 'Sharp/Executive' | 'Protective/Long';

export type NavTab = 'scan' | 'map' | 'book' | 'shop' | 'portal';

export type MapFilter =
  | 'All'
  | "Men's Barber"
  | "Women's Hair"
  | 'Open Now'
  | 'Shortest Wait'
  | 'Under 2km';

export type ShopCategory =
  | 'All'
  | 'Human Hair Wigs'
  | 'Braids & Attachments'
  | 'Edge & Hair Care'
  | "Men's Fade & Beard Gear";

export interface StyleRecommendation {
  id: string;
  name: string;
  priceNgn: number;
  priceLabel: string;
  durationLabel: string;
  reason: string;
  styleTag: string;
  shopCategory: Exclude<ShopCategory, 'All'>;
  matchScoreNote: string;
}

export interface FaceAnalysisResult {
  gender: Gender;
  groomingLane?: GroomingLane;
  subjectPresentation?: SubjectPresentation;
  presentationConfidence?: number; // 0..1
  facialHairDetected?: boolean;
  faceShape: FaceShape;
  hairGoal: HairGoal;
  confidence?: number; // 0..100 integer display score
  confidenceRatio?: number; // 0..1 normalized score
  framingOk?: boolean;
  lightingHint?: string;
  savedToProfile?: boolean;
  lastScannedAt?: string;
  source: 'gemini' | 'manual';
  proportionRuleSummary: string;
  hairlineGuidance: string;
  recommendations: StyleRecommendation[];
}

export interface VisionRecommendedStyle {
  name: string;
  whyItFits: string;
  estimatedPriceNGN: number;
  durationLabel: string;
  mapFilterTag: string;
  shopCategory: Exclude<ShopCategory, 'All'>;
}

export interface VisionAnalysisResponse {
  faceShape: FaceShape;
  confidence: number; // 0..100 integer
  confidenceRatio?: number; // 0..1 decimal
  framingOk?: boolean;
  lightingHint?: string;
  retakePrompt?: string | null;
  eligibleForAutoSave?: boolean;
  savedToProfile?: boolean;
  lastScannedAt?: string;
  proportionSummary: string;
  recommendedStyles: VisionRecommendedStyle[];
}

export type ScanErrorKind =
  | 'rate_limited'
  | 'quota_exceeded'
  | 'invalid_image'
  | 'low_confidence'
  | 'framing_failed'
  | 'timeout'
  | 'unavailable'
  | 'malformed_response'
  | 'network'
  | 'unknown';

export interface GuestFaceShapeDraft {
  faceShape: FaceShape;
  confidenceRatio: number; // 0..1
  confidencePct: number; // 0..100
  source: 'gemini' | 'manual';
  gender: Gender;
  hairGoal: HairGoal;
  lastScannedAt: string;
}

export interface SavedScanResult {
  analysis: FaceAnalysisResult;
  previewDataUrl: string | null;
  analyzedAtIso: string;
}

export interface ShopService {
  id: string;
  name: string;
  durationMin: number;
  priceNgn: number;
  depositNgn: number;
  styleTag: string;
}

export type CityId = 'Abuja' | 'Lagos' | 'Port Harcourt';

export type PaymentMode = 'live' | 'sandbox';

export interface StudioReview {
  id: string;
  shopId: string;
  authorName: string;
  rating: number; // 1..5
  styleTag: string;
  comment: string;
  beforeNote?: string;
  afterNote?: string;
  verifiedBooking: boolean;
  verifiedVia?: 'booking' | 'gift';
  bookingId?: string;
  giftId?: string;
  createdAtIso: string;
}

export interface ShopLocation {
  id: string;
  name: string;
  city?: CityId;
  district: string;
  category: 'men' | 'women';
  distanceKm: number;
  waitMinutes: number;
  waitLabel: string;
  openNow: boolean;
  rating: number;
  reviewCount: number;
  startingPriceNgn: number;
  featuredService: string;
  verifiedStyles: string[];
  sponsored?: boolean;
  lat: number;
  lng: number;
  mapX: number; // percentage 0-100 on styled vector grid
  mapY: number; // percentage 0-100 on styled vector grid
  address: string;
  leadStylist: string;
  phoneE164?: string;
  whatsappE164?: string;
  geoPointWkt?: string;
  latestReviewSnippet?: {
    authorName: string;
    rating: number;
    comment: string;
    styleTag: string;
  };
  services: ShopService[];
}

export interface AddOnItem {
  id: string;
  name: string;
  priceNgn: number;
  categoryHint: string;
}

export interface ProductItem {
  id: string;
  name: string;
  brand: string;
  category: Exclude<ShopCategory, 'All'>;
  priceNgn: number;
  image?: string;
  visualTone: 'obsidian' | 'travertine' | 'slate';
  verifiedSeller: boolean;
  sameDayAbuja: boolean;
  sponsored?: boolean;
  styleMatchTags: string[];
  description: string;
}

export interface CartItem {
  productId: string;
  quantity: number;
}

export type ProfileRole = 'consumer' | 'studio';

export interface BookingTicket {
  id: string;
  queueCode: string;
  shopId: string;
  shopName: string;
  district: string;
  serviceId?: string;
  serviceName: string;
  chairId?: string;
  chairLabel?: string;
  startAtIso?: string;
  endAtIso?: string;
  customerName: string;
  addOnNames: string[];
  totalNgn: number;
  quotedPriceKobo?: number;
  depositPaidNgn: number;
  depositKobo?: number;
  balanceDueNgn: number;
  virtualAccountNumber: string;
  bankName: string;
  createdAtIso: string;
  paymentReference?: string;
  paymentVerified?: boolean;
  paymentMode?: PaymentMode;
  slotVersion?: number;
  status: 'Confirmed' | 'Pending Payment' | 'Seated' | 'Completed' | 'Cancelled' | 'No Show';
}

export interface QueueEntry {
  id: string;
  queueCode: string;
  customerName: string;
  serviceName: string;
  stylistName: string;
  amountNgn: number;
  depositNgn: number;
  status: 'Waiting' | 'Seated' | 'Completed';
  arrivalTime: string;
}

export interface StylistSplitConfig {
  id: string;
  stylistName: string;
  specialty: string;
  stylistPct: number; // e.g. 38% (Owner gets 100 - stylistPct - platformPct)
  platformPct: number; // fixed 2%
  sampleServiceName: string;
  sampleGrossNgn: number;
}

export type AdPlacement = 'Inside AI Scan Result' | 'Top of Shop';

export interface AdCampaign {
  id: string;
  brandName: string;
  title: string;
  subtitle: string;
  targetGender: Gender;
  trigger: string; // Face shape or service keyword
  placement: AdPlacement;
  dailyBudgetNgn: number;
  impressions: number;
  clicks: number;
  attributedSalesNgn: number;
  active: boolean;
  ctaLabel: string;
  linkedCategory: Exclude<ShopCategory, 'All'>;
}

export interface ToastMessage {
  id: string;
  message: string;
  tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian';
}

export type ScanSubMode =
  | 'verified-looks'
  | 'reverse-match'
  | 'face-shape'
  | 'virtual-tryon';

export interface StylePresetItem {
  id: string;
  name: string;
  subtitle: string;
  gender: Gender;
  image: string;
  mapFilterTag: string;
}

export type StyleFitVerdict =
  | 'Great Match'
  | 'Good with Tweaks'
  | 'Consider an Alternative';

export interface HairCareRoutine {
  daily: string;
  nighttime: string;
  washAndRefresh: string;
  expectedLifespan: string;
}

export interface StyleCareProduct {
  name: string;
  purpose: string;
  shopCategory: Exclude<ShopCategory, 'All'>;
}

export interface UserLocationContext {
  label: string;
  source: 'gps' | 'area' | 'default';
  lat: number;
  lng: number;
  city?: CityId;
  district?: ShopLocation['district'];
}

export interface RankedSalonMatch {
  shop: ShopLocation;
  matchedServiceId: string;
  matchedServiceName: string;
  startingPriceNgn: number;
  distanceKm: number;
  travelMin: number;
  isSpecialtyMatch: boolean;
}

export interface BonusStyleOption {
  id: string;
  isTarget: boolean;
  name: string;
  mapFilterTag: string;
  shopCategory: Exclude<ShopCategory, 'All'>;
  estimatedPriceNgn?: number;
  durationLabel?: string;
  whyItFits: string;
  faceShapeSource: 'gemini' | 'manual';
  fitAndCare: StyleFitAndCareResponse;
}

export interface StyleFitAndCareResponse {
  matchScore: number;
  verdict: StyleFitVerdict;
  whyAndSuggestions: string;
  hairCareRoutine: HairCareRoutine;
  recommendedProducts: StyleCareProduct[];
  detectedFaceShape?: FaceShape;
  faceConfidence?: number;
  faceShapeSource?: 'gemini' | 'manual';
  bonusStyles?: BonusStyleOption[];
}

export type CommitmentTier = 'Safe Upgrade' | 'Fresh Reset' | 'Bold Shift';

export interface SavedLookItem {
  id: string;
  name: string;
  mapFilterTag: string;
  shopCategory: Exclude<ShopCategory, 'All'>;
  estimatedPriceNgn?: number;
  faceShape: FaceShape;
  faceShapeSource: 'gemini' | 'manual';
  commitmentTier: CommitmentTier;
  whyItFits: string;
  savedAtIso: string;
}

export interface GrowOutCheckpoint {
  phase: string;
  timingLabel: string;
  tip: string;
}

export interface TouchUpReminder {
  id: string;
  styleName: string;
  shopId: string;
  shopName: string;
  serviceId: string;
  chairId?: string;
  chairLabel?: string;
  cadenceDays: number;
  cadenceLabel: string;
  dueDateIso: string;
  dueDateLabel: string;
}

export interface VerifiedLookExample {
  id: string;
  styleName: string;
  studioName: string;
  shopId: string;
  serviceId: string;
  district: string;
  priceNgn: number;
  durationLabel: string;
  image: string;
  faceShapeTag: string;
}

export interface BarberReceiptPayload {
  styleName: string;
  commitmentTier: CommitmentTier;
  faceShape: FaceShape;
  faceShapeSourceLabel: 'Vision Scan' | 'Manual Override';
  guardOrPartingNote: string;
  weekOneNote: string;
  weekThreeNote: string;
  priceRangeLabel: string;
  closestStudioLabel: string;
  closestStudioDistrict: string;
  travelLabel: string;
  expectedLifespan: string;
  createdDateLabel: string;
}

export interface SavedTryOnResult {
  beforeDataUrl: string;
  afterDataUrl: string | null;
  tryOnError: string | null;
  tryOnUnavailableReason?: 'quota' | 'network' | 'invalid' | null;
  tryOnRequiresPaidKey?: boolean;
  referenceLabel: string;
  referenceMapTag: string;
  gender: Gender;
  fitAndCare: StyleFitAndCareResponse | null;
  fitError: string | null;
  createdAtIso: string;
  detectedFaceShape?: FaceShape;
  faceConfidence?: number;
  faceShapeSource?: 'gemini' | 'manual';
  bonusStyles?: BonusStyleOption[];
  activeStyleId?: string;
}

// --- Onboarding, Salon Partner Catalog & Booking State Machine Types ---

export type UserRole = 'customer' | 'salon_owner';
export type OnboardingTrack = 'customer' | 'salon_owner';
export type OnboardingStatus = 'unset' | 'browsing' | 'completed';
export type AuthContactChannel = 'phone' | 'email';
export type VerificationStatus = 'draft' | 'pending_review' | 'verified' | 'suspended';
export type PayoutStatus = 'payout_pending' | 'active' | 'hold';
export type HairContext = 'men' | 'women' | 'unisex';
export type BudgetTier = 'value' | 'mid' | 'premium';
export type WeekDay = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export type BookingState =
  | 'pending_payment'
  | 'confirmed'
  | 'seated'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export interface OpeningHoursDay {
  open: string; // HH:mm
  close: string; // HH:mm
  closed: boolean;
}

export type SalonOpeningHours = Record<WeekDay, OpeningHoursDay>;

export interface CustomerProfileRecord {
  id: string;
  role: UserRole;
  fullName: string;
  displayHandle: string;
  phoneE164?: string;
  email?: string;
  avatarUrl?: string;
  onboardingCompletedAt?: string;
  otpVerified?: boolean;
}

export interface CustomerPreferencesRecord {
  hairContext: HairContext;
  groomingLane?: GroomingLane;
  hairTexture?: string;
  budgetTier: BudgetTier;
  touchupIntervalDays: number | null;
  touchupRemindersEnabled: boolean;
  city: string;
  district: ShopLocation['district'];
  locationConsent: boolean;
  locationConsentAt?: string;
  lat?: number;
  lng?: number;
  faceShape?: FaceShape;
  faceConfidence?: number; // 0..1 ratio
  faceShapeSource?: 'gemini' | 'manual';
  lastScannedAt?: string;
}

export interface CustomerOnboardingPayload {
  fullName: string;
  displayHandle: string;
  phoneE164?: string;
  email?: string;
  avatarUrl?: string;
  hairContext: HairContext;
  groomingLane?: GroomingLane;
  hairTexture?: string;
  budgetTier: BudgetTier;
  touchupIntervalDays: number | null;
  touchupRemindersEnabled: boolean;
  city: string;
  district: ShopLocation['district'];
  locationConsent: boolean;
  lat?: number;
  lng?: number;
}

export interface SalonChair {
  id: string;
  label: string;
  stylistName: string;
  isActive: boolean;
  sortOrder: number;
}

export interface CatalogServiceItem {
  id: string;
  name: string;
  category: string;
  styleTags: string[];
  durationMinutes: number;
  priceKobo: number;
  depositBps: number; // 0..10000 (e.g. 3000 = 30%)
  depositKobo?: number; // server-derived
  walkInAllowed: boolean;
  chairId?: string | null;
  aftercareNote?: string;
  isActive: boolean;
  sortOrder: number;
}

export interface SalonPartnerDraft {
  id?: string;
  ownerSessionId?: string;
  studioName: string;
  cacNote?: string;
  contactPhoneE164: string;
  whatsappPhoneE164: string;
  category: HairContext;
  city: string;
  district: ShopLocation['district'];
  addressLandmark: string;
  lat: number;
  lng: number;
  geoPointWkt?: string;
  openingHours: SalonOpeningHours;
  cancellationPolicy: string;
  payoutBankName?: string;
  payoutAccountLast4?: string;
  payoutStatus: PayoutStatus;
  verificationStatus: VerificationStatus;
  isActive: boolean;
  chairs: SalonChair[];
  services: CatalogServiceItem[];
  updatedAtIso?: string;
}

export interface WebhookEventRecord {
  eventId: string;
  provider: 'monnify';
  paymentReference: string;
  payloadHash: string;
  processedAtIso: string;
}
