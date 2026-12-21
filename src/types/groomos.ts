export type Gender = 'women' | 'men';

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
  faceShape: FaceShape;
  hairGoal: HairGoal;
  confidence?: number;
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
  confidence: number;
  proportionSummary: string;
  recommendedStyles: VisionRecommendedStyle[];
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

export interface ShopLocation {
  id: string;
  name: string;
  district: 'Wuse II' | 'Maitama' | 'Gwarinpa' | 'Utako' | 'Garki';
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
  mapX: number; // percentage 0-100 on styled Abuja vector grid
  mapY: number; // percentage 0-100 on styled Abuja vector grid
  address: string;
  leadStylist: string;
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

export interface BookingTicket {
  id: string;
  queueCode: string;
  shopId: string;
  shopName: string;
  district: string;
  serviceName: string;
  customerName: string;
  addOnNames: string[];
  totalNgn: number;
  depositPaidNgn: number;
  balanceDueNgn: number;
  virtualAccountNumber: string;
  bankName: string;
  createdAtIso: string;
  status: 'Confirmed' | 'Seated' | 'Completed';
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

export type ScanSubMode = 'face-shape' | 'virtual-tryon';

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

export interface StyleFitAndCareResponse {
  matchScore: number;
  verdict: StyleFitVerdict;
  whyAndSuggestions: string;
  hairCareRoutine: HairCareRoutine;
  recommendedProducts: StyleCareProduct[];
}

export interface SavedTryOnResult {
  beforeDataUrl: string;
  afterDataUrl: string | null;
  tryOnError: string | null;
  referenceLabel: string;
  referenceMapTag: string;
  gender: Gender;
  fitAndCare: StyleFitAndCareResponse | null;
  fitError: string | null;
  createdAtIso: string;
}

