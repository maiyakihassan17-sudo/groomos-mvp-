import type { CityId, Gender, ProductItem, ShopCategory } from '../types/groomos';

export type BookingAttributionSource = 'direct_link' | 'marketplace_discovery';

export type GiftBookingStatus =
  | 'pending_funding'
  | 'funded'
  | 'slot_claimed'
  | 'completed'
  | 'expired'
  | 'refunded';

export type SalonSaasTierId = 'starter' | 'growth' | 'pro';

export type CreditPackId = 'lookbook_5' | 'lookbook_15' | 'lookbook_40';

export interface BookingAttributionSplit {
  source: BookingAttributionSource;
  subtotalKobo: number;
  platformFeeKobo: number;
  totalCustomerKobo: number;
  studioNetKobo: number;
  feeRateBps: number;
  feeLabel: string;
  disclosure: string;
}

export interface CreatorProductSplit {
  grossKobo: number;
  creatorKobo: number;
  sellerKobo: number;
  platformKobo: number;
  creatorRef: string | null;
}

export interface DiasporaReferenceAmounts {
  ngnKobo: number;
  ngnLabel: string;
  usdApproxLabel: string;
  gbpApproxLabel: string;
  note: string;
}

export interface GiftBookingRecord {
  id: string;
  claimToken: string;
  paymentReference: string;
  shopId: string;
  shopName: string;
  district: string;
  city: CityId;
  serviceId: string;
  serviceName: string;
  chairId?: string;
  chairLabel?: string;
  senderName: string;
  recipientName: string;
  recipientPhone?: string;
  note?: string;
  depositKobo: number;
  paidKobo: number;
  totalServiceKobo: number;
  status: GiftBookingStatus;
  virtualAccountNumber: string;
  bankName: string;
  claimedSlotAt?: string;
  claimedBookingId?: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface GiftReconcileResult {
  applied: boolean;
  reason?: 'NOT_FOUND' | 'ALREADY_FINALIZED' | 'UNDERPAID_DEPOSIT';
  status: GiftBookingStatus;
  expectedKobo: number;
  receivedKobo: number;
  nextGift: GiftBookingRecord;
}

export interface SalonSaasTier {
  id: SalonSaasTierId;
  name: string;
  monthlyPriceNgn: number;
  monthlyPriceKobo: number;
  tagline: string;
  highlights: string[];
  recommended?: boolean;
}

export interface CreditPack {
  id: CreditPackId;
  label: string;
  credits: number;
  priceNgn: number;
  priceKobo: number;
  perPreviewLabel: string;
  badge?: string;
}

export interface GlowUpTimingWindow {
  id: string;
  title: string;
  cyclePhase: string;
  windowLabel: string;
  bestFor: string;
  weatherCheckpoint: string;
  active: boolean;
}

export const MARKETPLACE_DISCOVERY_FEE_BPS = 500; // 5%
export const MARKETPLACE_DISCOVERY_FEE_CAP_KOBO = 250_000; // ₦2,500 cap
export const GIFT_FX_TOLERANCE_KOBO = 100; // ₦1 tolerance for bank/FX rounding

// Informational FX reference rates only — server charges remain authoritative in kobo/₦
export const FX_REFERENCE_NGN = {
  USD: 1550,
  GBP: 1960,
} as const;

export const SALON_SAAS_TIERS: SalonSaasTier[] = [
  {
    id: 'starter',
    name: 'Starter',
    monthlyPriceNgn: 0,
    monthlyPriceKobo: 0,
    tagline: 'Direct booking link & chair queue essentials.',
    highlights: [
      '0% commission on your direct salon link',
      'Up to 3 active chairs & deposit holds',
      'Manual services catalog & receipt export',
    ],
  },
  {
    id: 'growth',
    name: 'Growth',
    monthlyPriceNgn: 18500,
    monthlyPriceKobo: 1_850_000,
    tagline: 'Automated retention & menu onboarding for busy studios.',
    recommended: true,
    highlights: [
      'Everything in Starter + unlimited chairs',
      '10 AI menu imports / month from photos or PDFs',
      'Automated WhatsApp touch-up win-back reminders',
      'Stylist split-payout ledger & deposit protection',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    monthlyPriceNgn: 42000,
    monthlyPriceKobo: 4_200_000,
    tagline: 'Multi-branch control, priority discovery & analytics.',
    highlights: [
      'Everything in Growth across multiple branches',
      'Unlimited AI menu imports & price guardrails',
      'Peak-chair utilization & repeat-rate analytics',
      'Gift / Diaspora prepaid campaign attribution',
    ],
  },
];

export const CREDIT_PACKS: CreditPack[] = [
  {
    id: 'lookbook_5',
    label: 'Starter Pack',
    credits: 5,
    priceNgn: 1500,
    priceKobo: 150_000,
    perPreviewLabel: '₦300 / try-on',
  },
  {
    id: 'lookbook_15',
    label: 'Lookbook Pack',
    credits: 15,
    priceNgn: 3500,
    priceKobo: 350_000,
    perPreviewLabel: '₦233 / try-on',
    badge: 'Best value',
  },
  {
    id: 'lookbook_40',
    label: 'Season Pass',
    credits: 40,
    priceNgn: 7500,
    priceKobo: 750_000,
    perPreviewLabel: '₦188 / try-on',
  },
];

export const GLOW_UP_DISCLAIMER =
  'Optional editorial timing paired with local weather and grow-out habits — just for fun, never medical advice or a limit on real chair slots.';

export function sanitizeCreatorRef(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
  return cleaned.length >= 2 ? cleaned : null;
}

export function formatNgnFromKobo(kobo: number): string {
  const safeNgn = Math.round((Number.isFinite(kobo) ? kobo : 0) / 100);
  return `₦${safeNgn.toLocaleString('en-NG')}`;
}

export function formatDiasporaReference(amountKobo: number): DiasporaReferenceAmounts {
  const safeKobo = Math.max(0, Math.round(Number.isFinite(amountKobo) ? amountKobo : 0));
  const ngn = safeKobo / 100;
  const usd = Math.max(0.5, ngn / FX_REFERENCE_NGN.USD);
  const gbp = Math.max(0.5, ngn / FX_REFERENCE_NGN.GBP);
  return {
    ngnKobo: safeKobo,
    ngnLabel: formatNgnFromKobo(safeKobo),
    usdApproxLabel: `≈ $${usd.toFixed(2)}`,
    gbpApproxLabel: `≈ £${gbp.toFixed(2)}`,
    note: 'Charged authoritatively in ₦ (kobo). USD/GBP amounts are indicative reference figures only.',
  };
}

/**
 * Computes unbundled booking fees:
 * - Direct Salon Link: 0% platform commission
 * - Marketplace Discovery Match: 5% convenience fee capped at ₦2,500
 */
export function calculateBookingAttributionSplit(
  subtotalKobo: number,
  source: BookingAttributionSource
): BookingAttributionSplit {
  const safeSubtotal = Math.max(0, Math.round(Number.isFinite(subtotalKobo) ? subtotalKobo : 0));

  if (source === 'direct_link') {
    return {
      source,
      subtotalKobo: safeSubtotal,
      platformFeeKobo: 0,
      totalCustomerKobo: safeSubtotal,
      studioNetKobo: safeSubtotal,
      feeRateBps: 0,
      feeLabel: 'Direct Salon Link · 0% fee',
      disclosure: 'Booked via this studio’s direct link — 0% platform commission.',
    };
  }

  const rawFee = Math.round((safeSubtotal * MARKETPLACE_DISCOVERY_FEE_BPS) / 10_000);
  const platformFeeKobo = Math.min(rawFee, MARKETPLACE_DISCOVERY_FEE_CAP_KOBO);
  return {
    source,
    subtotalKobo: safeSubtotal,
    platformFeeKobo,
    totalCustomerKobo: safeSubtotal + platformFeeKobo,
    studioNetKobo: safeSubtotal,
    feeRateBps: MARKETPLACE_DISCOVERY_FEE_BPS,
    feeLabel: `Marketplace Discovery · ${formatNgnFromKobo(platformFeeKobo)} fee`,
    disclosure: 'Includes a transparent 5% discovery & deposit-protection fee (capped at ₦2,500).',
  };
}

/**
 * Integer-kobo conservation for Scan-to-Shop / Barber Receipt care kits.
 * With creator referral: 10% creator / 5% platform / remainder (85%) seller.
 * Without creator referral: 0% creator / 8% platform / remainder (92%) seller.
 */
export function calculateCreatorProductSplit(
  priceKobo: number,
  rawCreatorRef?: string | null
): CreatorProductSplit {
  const grossKobo = Math.max(0, Math.round(Number.isFinite(priceKobo) ? priceKobo : 0));
  const creatorRef = sanitizeCreatorRef(rawCreatorRef);

  if (creatorRef) {
    const creatorKobo = Math.round(grossKobo * 0.1);
    const platformKobo = Math.round(grossKobo * 0.05);
    const sellerKobo = Math.max(0, grossKobo - creatorKobo - platformKobo);
    return { grossKobo, creatorKobo, sellerKobo, platformKobo, creatorRef };
  }

  const platformKobo = Math.round(grossKobo * 0.08);
  const sellerKobo = Math.max(0, grossKobo - platformKobo);
  return { grossKobo, creatorKobo: 0, sellerKobo, platformKobo, creatorRef: null };
}

/**
 * Pure mirror of `public.reconcile_gift_payment` SQL RPC for server fallback and unit tests.
 * Enforces terminal immutability, ₦1 (100 kobo) tolerance, and slot_claimed vs funded preservation.
 */
export function reconcileGiftPaymentState(
  gift: GiftBookingRecord,
  paidKoboRaw: number,
  providerStatusRaw: string,
  nowIso: string = new Date().toISOString()
): GiftReconcileResult {
  const paidKobo = Math.max(0, Math.round(Number.isFinite(paidKoboRaw) ? paidKoboRaw : 0));
  const status = String(providerStatusRaw || '').trim().toUpperCase();

  // Terminal states are strictly immutable
  if (gift.status === 'completed' || gift.status === 'refunded') {
    return {
      applied: false,
      reason: 'ALREADY_FINALIZED',
      status: gift.status,
      expectedKobo: gift.depositKobo,
      receivedKobo: paidKobo,
      nextGift: gift,
    };
  }

  if (status === 'PAID' || status === 'OVERPAID') {
    if (paidKobo < gift.depositKobo - GIFT_FX_TOLERANCE_KOBO) {
      return {
        applied: false,
        reason: 'UNDERPAID_DEPOSIT',
        status: gift.status,
        expectedKobo: gift.depositKobo,
        receivedKobo: paidKobo,
        nextGift: gift,
      };
    }

    const nextStatus: GiftBookingStatus = gift.claimedSlotAt ? 'slot_claimed' : 'funded';
    const nextGift: GiftBookingRecord = {
      ...gift,
      paidKobo: Math.max(gift.paidKobo, paidKobo),
      status: nextStatus,
      updatedAt: nowIso,
    };
    return {
      applied: true,
      status: nextStatus,
      expectedKobo: gift.depositKobo,
      receivedKobo: paidKobo,
      nextGift,
    };
  }

  if (status === 'EXPIRED' || status === 'FAILED') {
    const nextStatus: GiftBookingStatus = gift.status === 'slot_claimed' ? 'slot_claimed' : 'expired';
    const nextGift: GiftBookingRecord = {
      ...gift,
      status: nextStatus,
      updatedAt: nowIso,
    };
    return {
      applied: nextStatus !== gift.status,
      status: nextStatus,
      expectedKobo: gift.depositKobo,
      receivedKobo: paidKobo,
      nextGift,
    };
  }

  if (status === 'REVERSED' || status === 'REFUNDED') {
    const nextGift: GiftBookingRecord = {
      ...gift,
      status: 'refunded',
      updatedAt: nowIso,
    };
    return {
      applied: true,
      status: 'refunded',
      expectedKobo: gift.depositKobo,
      receivedKobo: paidKobo,
      nextGift,
    };
  }

  return {
    applied: false,
    status: gift.status,
    expectedKobo: gift.depositKobo,
    receivedKobo: paidKobo,
    nextGift: gift,
  };
}

/**
 * Finds the most relevant shoppable care kit / hair essential for a recommended style or receipt.
 */
export function matchCareKitForStyle(
  styleName: string,
  shopCategory: Exclude<ShopCategory, 'All'> | undefined,
  products: ProductItem[]
): ProductItem | null {
  if (!products.length) return null;
  const normalized = styleName.toLowerCase();

  // 1. Exact/partial tag match preferring lower-priced daily essentials (non-wig kits when possible)
  const tagMatches = products.filter((p) =>
    p.styleMatchTags.some((tag) => {
      const t = tag.toLowerCase();
      return normalized.includes(t.split(' ')[0]) || t.includes(normalized.split(' ')[0]);
    })
  );
  if (tagMatches.length > 0) {
    const nonSponsored = tagMatches.find((p) => !p.sponsored);
    return nonSponsored ?? tagMatches[0];
  }

  // 2. Category match
  if (shopCategory) {
    const catMatches = products.filter((p) => p.category === shopCategory);
    if (catMatches.length > 0) {
      const sorted = [...catMatches].sort((a, b) => a.priceNgn - b.priceNgn);
      return sorted[0];
    }
  }

  // 3. Sensible fallback (edge care kit)
  return products.find((p) => p.id === 'prod-edge-kit') ?? products[0];
}

function getCityWeatherCheckpoint(city: CityId, monthIndex: number): string {
  // Dry Harmattan peaks Nov–Feb; humid rainy season peaks May–Sep across Nigerian pilot cities
  const isHarmattan = monthIndex === 10 || monthIndex === 11 || monthIndex === 0 || monthIndex === 1;
  const isRainy = monthIndex >= 4 && monthIndex <= 8;

  if (city === 'Abuja') {
    if (isHarmattan) return 'Abuja dry Harmattan air: lock moisture with light oil & satin wrap.';
    if (isRainy) return 'Abuja humid afternoon: anti-frizz edge balm holds sleek outlines longer.';
    return 'Mild Abuja breeze: crisp week-2 taper refresh keeps proportions sharp.';
  }
  if (city === 'Lagos') {
    if (isHarmattan) return 'Coastal Harmattan dip: hydrate scalp every 48 hrs between resets.';
    return 'Lagos coastal humidity: opt for low-flake hold & breathable parting.';
  }
  return isRainy
    ? 'Port Harcourt rainy spell: seal ends well before weekend outings.'
    : 'Warm Port Harcourt humidity: keep lace/edges light and sweat-resistant.';
}

/**
 * Generates lighthearted, non-blocking "Glow-Up Timing" editorial windows alongside local weather checkpoints.
 */
export function buildGlowUpTimingWindows(
  city: CityId = 'Abuja',
  gender: Gender = 'women',
  now: Date = new Date()
): GlowUpTimingWindow[] {
  const day = now.getDate();
  const monthIdx = now.getMonth();
  // Soft 28-day editorial rhythm (never claims scientific or astrological causality)
  const phaseIndex = Math.floor(((day - 1) % 28) / 7);
  const weather = getCityWeatherCheckpoint(city, monthIdx);

  const isMen = gender === 'men';
  const windows: Array<Omit<GlowUpTimingWindow, 'active' | 'weatherCheckpoint'>> = [
    {
      id: 'new-cycle-reset',
      title: 'New-Cycle Reset',
      cyclePhase: 'Fresh start window',
      windowLabel: 'Days 1–7 of cycle',
      bestFor: isMen
        ? 'Clean skin fade, crisp lineup & beard re-mapping.'
        : 'Full install reset, fresh parting or length trim.',
    },
    {
      id: 'mid-cycle-refresh',
      title: 'Mid-Cycle Refresh',
      cyclePhase: 'Polish & maintain',
      windowLabel: 'Days 8–14 of cycle',
      bestFor: isMen
        ? 'Quick taper edge-up & hot-towel beard condition.'
        : 'Edge refresh, mousse re-set & scalp oil mist.',
    },
    {
      id: 'event-prep-window',
      title: 'Event Prep Window',
      cyclePhase: 'Camera-ready peak',
      windowLabel: 'Days 15–21 of cycle',
      bestFor: isMen
        ? '24–48 hrs before owambe, weddings or portraits.'
        : 'Silk press, sleek bob lay or fresh boho curl dip.',
    },
    {
      id: 'protective-rest',
      title: 'Protective Rest',
      cyclePhase: 'Low-tension hold',
      windowLabel: 'Days 22–28 of cycle',
      bestFor: isMen
        ? 'Condition scalp, rest hairline from tight tapers.'
        : 'Tension-free braids, bonnet nights & deep mask.',
    },
  ];

  return windows.map((w, idx) => ({
    ...w,
    weatherCheckpoint: weather,
    active: idx === phaseIndex,
  }));
}
