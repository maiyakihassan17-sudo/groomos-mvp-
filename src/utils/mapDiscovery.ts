// Pure geospatial, contact URL safety, closest-stylist ranking, and verified review gating helpers.
// Node 22 strip-only TypeScript ESM compatible: import type + explicit .ts extensions + no enums.

import type {
  GroomingLane,
  ShopLocation,
  StudioReview,
  UserLocationContext,
} from '../types/groomos.ts';
import {
  MAX_SAME_CITY_RADIUS_KM,
  estimateTravelMinutes,
  filterLocationsForUserCity,
  haversineDistanceKm,
} from './locationLogic.ts';

export const E164_SAFE_REGEX = /^\+[1-9][0-9]{7,14}$/;

export interface CoordinateValidationResult {
  valid: boolean;
  error?: string;
  inNigeria?: boolean;
}

/**
 * Validates geographic latitude/longitude bounds and rejects (0, 0) placeholder pins.
 */
export function validateCoordinates(lat: number, lng: number): CoordinateValidationResult {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { valid: false, error: 'Coordinates must be valid numbers.' };
  }
  if (lat < -90 || lat > 90) {
    return { valid: false, error: 'Latitude must be between -90 and 90.' };
  }
  if (lng < -180 || lng > 180) {
    return { valid: false, error: 'Longitude must be between -180 and 180.' };
  }
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) {
    return { valid: false, error: 'Set a real studio map pin (0, 0 is not allowed).' };
  }
  const inNigeria = lat >= 4.0 && lat <= 14.0 && lng >= 2.5 && lng <= 15.0;
  return { valid: true, inNigeria };
}

/**
 * Formats coordinates as a PostGIS-compatible WKT POINT(lng lat) string.
 */
export function formatGeoPointWkt(lat: number, lng: number): string {
  const safeLat = Number.isFinite(lat) ? lat.toFixed(6) : '0.000000';
  const safeLng = Number.isFinite(lng) ? lng.toFixed(6) : '0.000000';
  return `POINT(${safeLng} ${safeLat})`;
}

/**
 * Sanitizes Nigerian local or international numbers into strict E.164 format.
 * Returns null if the value cannot safely form a telephone or WhatsApp URI.
 */
export function sanitizeE164Phone(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\s\-()]/g, '').trim();
  if (!cleaned) return null;
  if (E164_SAFE_REGEX.test(cleaned)) return cleaned;
  if (/^0[789][01]\d{8}$/.test(cleaned)) return `+234${cleaned.slice(1)}`;
  if (/^234[789][01]\d{8}$/.test(cleaned)) return `+${cleaned}`;
  return null;
}

/**
 * Builds a safe tel: URI strictly from validated E.164 digits.
 */
export function buildTelUrl(phone?: string | null): string | null {
  const safe = sanitizeE164Phone(phone);
  return safe ? `tel:${safe}` : null;
}

/**
 * Builds a safe https://wa.me/ URI strictly from validated E.164 digits.
 */
export function buildWhatsAppContactUrl(
  phone?: string | null,
  message?: string
): string | null {
  const safe = sanitizeE164Phone(phone);
  if (!safe) return null;
  const digitsOnly = safe.slice(1);
  const text = typeof message === 'string' && message.trim()
    ? `?text=${encodeURIComponent(message.trim().slice(0, 300))}`
    : '';
  return `https://wa.me/${digitsOnly}${text}`;
}

/**
 * Builds a Google Maps turn-by-turn directions URL using exact destination pin coordinates.
 * Never invokes legacy DirectionsService JS APIs.
 */
export function buildDirectionsUrl(params: {
  lat: number;
  lng: number;
  originLat?: number;
  originLng?: number;
  mode?: 'driving' | 'walking' | 'transit';
}): string {
  const destCheck = validateCoordinates(params.lat, params.lng);
  const destLat = destCheck.valid ? params.lat.toFixed(6) : '9.076500';
  const destLng = destCheck.valid ? params.lng.toFixed(6) : '7.475900';
  const mode = params.mode ?? 'driving';

  const query = new URLSearchParams({
    api: '1',
    destination: `${destLat},${destLng}`,
    travelmode: mode,
  });

  if (
    typeof params.originLat === 'number' &&
    typeof params.originLng === 'number' &&
    validateCoordinates(params.originLat, params.originLng).valid
  ) {
    query.set('origin', `${params.originLat.toFixed(6)},${params.originLng.toFixed(6)}`);
  }

  return `https://www.google.com/maps/dir/?${query.toString()}`;
}

export interface RankedDiscoverySalon {
  shop: ShopLocation;
  distanceKm: number;
  travelMin: number;
  styleTagMatched: boolean;
  matchedServiceId: string;
  matchedServiceName: string;
  rankScore: number; // higher is better
}

/**
 * Composite closest-stylist ranking combining:
 * - style-tag match (strong priority when user selects/scans a style)
 * - distance (km) & estimated travel time (min)
 * - verified rating & open-now availability
 */
export function rankNearbySalons(
  locations: ShopLocation[],
  userLocation: UserLocationContext,
  options: {
    styleTag?: string | null;
    groomingLane?: GroomingLane;
    maxRadiusKm?: number;
    enforceCityBoundary?: boolean;
  } = {}
): RankedDiscoverySalon[] {
  const target = (options.styleTag ?? '').trim().toLowerCase();
  const lane = options.groomingLane ?? 'unisex';
  const maxRadiusKm = options.maxRadiusKm ?? MAX_SAME_CITY_RADIUS_KM;

  let pool = options.enforceCityBoundary === false
    ? [...locations]
    : filterLocationsForUserCity(locations, userLocation, maxRadiusKm);

  if (lane !== 'unisex') {
    pool = pool.filter((s) =>
      lane === 'masculine' ? s.category === 'men' : s.category === 'women'
    );
  }

  const ranked = pool.map((shop) => {
    const distanceKm = haversineDistanceKm(
      userLocation.lat,
      userLocation.lng,
      shop.lat,
      shop.lng
    );
    const travelMin = estimateTravelMinutes(distanceKm);

    const GENERIC_STYLE_TOKENS = new Set([
      'fade',
      'hair',
      'cuts',
      'style',
      'braid',
      'braids',
      'install',
      'studio',
      'full',
      'with',
      'long',
      'short',
    ]);
    const targetTokens = target
      .split(/[\s+-]+/)
      .filter((w) => w.length >= 4 && !GENERIC_STYLE_TOKENS.has(w));

    const matchedService = target
      ? shop.services.find((s) => s.styleTag.toLowerCase() === target) ??
        shop.services.find((s) => {
          const sTag = s.styleTag.toLowerCase();
          const sName = s.name.toLowerCase();
          if (sTag.includes(target) || target.includes(sTag) || sName.includes(target)) {
            return true;
          }
          if (targetTokens.length === 0) return false;
          const matchCount = targetTokens.filter((w) => sName.includes(w) || sTag.includes(w)).length;
          return targetTokens.length === 1 ? matchCount === 1 : matchCount >= 2;
        })
      : undefined;

    const hasVerifiedTag = target
      ? shop.verifiedStyles.some(
          (tag) =>
            tag.toLowerCase().includes(target) || target.includes(tag.toLowerCase())
        )
      : false;

    const styleTagMatched = Boolean(matchedService || hasVerifiedTag);
    const fallbackService = shop.services[0];
    const resolvedService = matchedService ?? fallbackService;

    // Composite score (max ~100):
    // Style match bonus (35) + proximity/travel (35) + rating (22) + open now (8)
    const styleScore = target ? (styleTagMatched ? 35 : 0) : 20;
    const distanceScore = Math.max(0, 25 - Math.min(25, distanceKm * 2.2));
    const travelScore = Math.max(0, 10 - Math.min(10, travelMin * 0.25));
    const ratingScore = Math.max(0, Math.min(5, shop.rating)) * 4.4;
    const openBonus = shop.openNow ? 8 : 0;
    const rankScore = Math.round((styleScore + distanceScore + travelScore + ratingScore + openBonus) * 10) / 10;

    return {
      shop: { ...shop, distanceKm },
      distanceKm,
      travelMin,
      styleTagMatched,
      matchedServiceId: resolvedService?.id ?? '',
      matchedServiceName: resolvedService?.name ?? shop.featuredService,
      rankScore,
    };
  });

  ranked.sort((a, b) => {
    if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
    if (a.distanceKm !== b.distanceKm) return a.distanceKm - b.distanceKm;
    return b.shop.rating - a.shop.rating;
  });

  return ranked;
}

export interface ReviewEligibilityResult {
  canReview: boolean;
  reason: 'ELIGIBLE_BOOKING' | 'ELIGIBLE_GIFT' | 'AUTH_REQUIRED' | 'VERIFIED_VISIT_REQUIRED' | 'DUPLICATE_REVIEW';
  alreadyReviewed: boolean;
  eligibleBookingId?: string;
  eligibleGiftId?: string;
  verifiedVia?: 'booking' | 'gift';
}

/**
 * Pure trust guardrail determining whether a caller can submit a studio review.
 * Requires an authenticated session with an unreviewed completed booking OR claimed gift slot.
 */
export function evaluateReviewEligibility(params: {
  isAuthenticated: boolean;
  completedBookingIds: string[];
  claimedGiftIds: string[];
  reviewedBookingIds: string[];
  reviewedGiftIds: string[];
  sessionAlreadyReviewedStudio?: boolean;
}): ReviewEligibilityResult {
  if (!params.isAuthenticated) {
    return {
      canReview: false,
      reason: 'AUTH_REQUIRED',
      alreadyReviewed: false,
    };
  }

  const reviewedBookings = new Set(params.reviewedBookingIds);
  const reviewedGifts = new Set(params.reviewedGiftIds);

  const unreviewedBookingId = params.completedBookingIds.find((id) => !reviewedBookings.has(id));
  if (unreviewedBookingId) {
    return {
      canReview: true,
      reason: 'ELIGIBLE_BOOKING',
      alreadyReviewed: false,
      eligibleBookingId: unreviewedBookingId,
      verifiedVia: 'booking',
    };
  }

  const unreviewedGiftId = params.claimedGiftIds.find((id) => !reviewedGifts.has(id));
  if (unreviewedGiftId) {
    return {
      canReview: true,
      reason: 'ELIGIBLE_GIFT',
      alreadyReviewed: false,
      eligibleGiftId: unreviewedGiftId,
      verifiedVia: 'gift',
    };
  }

  const hadAnyVisit =
    params.completedBookingIds.length > 0 ||
    params.claimedGiftIds.length > 0 ||
    Boolean(params.sessionAlreadyReviewedStudio);

  if (hadAnyVisit) {
    return {
      canReview: false,
      reason: 'DUPLICATE_REVIEW',
      alreadyReviewed: true,
    };
  }

  return {
    canReview: false,
    reason: 'VERIFIED_VISIT_REQUIRED',
    alreadyReviewed: false,
  };
}

/**
 * Picks the single latest review snippet for compact display on Map cards.
 */
export function getLatestReviewSnippet(
  reviews: StudioReview[],
  shopId: string
): ShopLocation['latestReviewSnippet'] | undefined {
  const latest = reviews
    .filter((r) => r.shopId === shopId)
    .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))[0];
  if (!latest) return undefined;
  return {
    authorName: latest.authorName,
    rating: latest.rating,
    comment: latest.comment,
    styleTag: latest.styleTag,
  };
}
