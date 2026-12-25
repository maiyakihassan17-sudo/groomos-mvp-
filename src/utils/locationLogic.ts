import type {
  BonusStyleOption,
  FaceShape,
  Gender,
  RankedSalonMatch,
  ShopCategory,
  ShopLocation,
  StyleFitAndCareResponse,
  UserLocationContext,
} from '../types/groomos.ts';
import { formatDurationLabel } from './formatters.ts';

export interface AreaPreset {
  id: string;
  label: string;
  shortLabel: string;
  city: 'Abuja' | 'Lagos' | 'Port Harcourt';
  district?: ShopLocation['district'];
  lat: number;
  lng: number;
}

export const CITY_HUBS: Array<{
  city: 'Abuja' | 'Lagos' | 'Port Harcourt';
  label: string;
  defaultAreaId: string;
  lat: number;
  lng: number;
}> = [
  { city: 'Abuja', label: 'Abuja', defaultAreaId: 'wuse-2', lat: 9.0765, lng: 7.4759 },
  { city: 'Lagos', label: 'Lagos', defaultAreaId: 'lekki-1', lat: 6.4474, lng: 3.4723 },
  { city: 'Port Harcourt', label: 'Port Harcourt', defaultAreaId: 'ph-gra-2', lat: 4.8242, lng: 7.0025 },
];

export const AREA_PRESETS: AreaPreset[] = [
  { id: 'wuse-2', label: 'Wuse II, Abuja', shortLabel: 'Wuse II', city: 'Abuja', district: 'Wuse II', lat: 9.0765, lng: 7.4759 },
  { id: 'maitama', label: 'Maitama, Abuja', shortLabel: 'Maitama', city: 'Abuja', district: 'Maitama', lat: 9.0882, lng: 7.4934 },
  { id: 'utako', label: 'Utako, Abuja', shortLabel: 'Utako', city: 'Abuja', district: 'Utako', lat: 9.0672, lng: 7.4465 },
  { id: 'garki', label: 'Garki II, Abuja', shortLabel: 'Garki', city: 'Abuja', district: 'Garki', lat: 9.0398, lng: 7.4864 },
  { id: 'gwarinpa', label: 'Gwarinpa, Abuja', shortLabel: 'Gwarinpa', city: 'Abuja', district: 'Gwarinpa', lat: 9.1082, lng: 7.4021 },
  { id: 'lekki-1', label: 'Lekki Phase 1, Lagos', shortLabel: 'Lekki Ph 1', city: 'Lagos', district: 'Lekki Phase 1', lat: 6.4474, lng: 3.4723 },
  { id: 'vi-lagos', label: 'Victoria Island, Lagos', shortLabel: 'VI', city: 'Lagos', district: 'Victoria Island', lat: 6.4281, lng: 3.4219 },
  { id: 'ikeja-gra', label: 'Ikeja GRA, Lagos', shortLabel: 'Ikeja GRA', city: 'Lagos', district: 'Ikeja GRA', lat: 6.5833, lng: 3.3562 },
  { id: 'ph-gra-2', label: 'GRA Phase 2, Port Harcourt', shortLabel: 'GRA Ph 2', city: 'Port Harcourt', district: 'GRA Phase 2', lat: 4.8242, lng: 7.0025 },
  { id: 'ph-old-gra', label: 'Old GRA, Port Harcourt', shortLabel: 'Old GRA', city: 'Port Harcourt', district: 'Old GRA', lat: 4.7825, lng: 7.0155 },
];

export const DEFAULT_USER_LOCATION: UserLocationContext = {
  label: 'Wuse II, Abuja',
  source: 'default',
  lat: 9.0765,
  lng: 7.4759,
  city: 'Abuja',
  district: 'Wuse II',
};

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const raw = R * c;
  return Math.max(0.2, Math.round(raw * 10) / 10);
}

export function estimateTravelMinutes(distanceKm: number): number {
  const safe = Math.max(0.2, Number.isFinite(distanceKm) ? distanceKm : 1);
  return Math.max(4, Math.round(safe * 3 + 2));
}

export function resolveNearestDistrict(lat: number, lng: number): AreaPreset {
  let best = AREA_PRESETS[0];
  let bestDist = Infinity;
  for (const preset of AREA_PRESETS) {
    const d = haversineDistanceKm(lat, lng, preset.lat, preset.lng);
    if (d < bestDist) {
      bestDist = d;
      best = preset;
    }
  }
  return best;
}

export function resolveUserAreaByText(query: string): UserLocationContext | null {
  const clean = query.trim().toLowerCase();
  if (!clean) return null;

  const matched = AREA_PRESETS.find(
    (p) =>
      p.shortLabel.toLowerCase().includes(clean) ||
      p.label.toLowerCase().includes(clean) ||
      clean.includes(p.shortLabel.toLowerCase()) ||
      (p.district ? clean.includes(p.district.toLowerCase()) : false)
  );
  if (matched) {
    return {
      label: matched.label,
      source: 'area',
      lat: matched.lat,
      lng: matched.lng,
      city: matched.city,
      district: matched.district,
    };
  }

  // Known Nigerian sub-neighborhood hints map cleanly to nearest pilot district
  const aliases: Array<{ match: string; presetId: string; display: string }> = [
    { match: 'asokoro', presetId: 'garki', display: 'Asokoro, Abuja' },
    { match: 'jabi', presetId: 'utako', display: 'Jabi, Abuja' },
    { match: 'life camp', presetId: 'gwarinpa', display: 'Life Camp, Abuja' },
    { match: 'wuse', presetId: 'wuse-2', display: 'Wuse II, Abuja' },
    { match: 'central', presetId: 'wuse-2', display: 'Central Area, Abuja' },
    { match: 'cbd', presetId: 'wuse-2', display: 'Central Area, Abuja' },
    { match: 'abuja', presetId: 'wuse-2', display: 'Wuse II, Abuja' },
    { match: 'ikoyi', presetId: 'vi-lagos', display: 'Ikoyi, Lagos' },
    { match: 'victoria island', presetId: 'vi-lagos', display: 'Victoria Island, Lagos' },
    { match: 'lekki', presetId: 'lekki-1', display: 'Lekki Phase 1, Lagos' },
    { match: 'ikeja', presetId: 'ikeja-gra', display: 'Ikeja GRA, Lagos' },
    { match: 'lagos', presetId: 'lekki-1', display: 'Lekki Phase 1, Lagos' },
    { match: 'port harcourt', presetId: 'ph-gra-2', display: 'GRA Phase 2, Port Harcourt' },
    { match: 'trans-amadi', presetId: 'ph-gra-2', display: 'Trans-Amadi, Port Harcourt' },
    { match: 'old gra', presetId: 'ph-old-gra', display: 'Old GRA, Port Harcourt' },
    { match: 'ph', presetId: 'ph-gra-2', display: 'GRA Phase 2, Port Harcourt' },
  ];

  const alias = aliases.find((a) => clean.includes(a.match));
  if (alias) {
    const preset = AREA_PRESETS.find((p) => p.id === alias.presetId) ?? AREA_PRESETS[0];
    return {
      label: alias.display,
      source: 'area',
      lat: preset.lat,
      lng: preset.lng,
      city: preset.city,
      district: preset.district,
    };
  }

  // Custom area/city saved without blocking recommendations
  return {
    label: query.trim().slice(0, 40),
    source: 'area',
    lat: DEFAULT_USER_LOCATION.lat,
    lng: DEFAULT_USER_LOCATION.lng,
    city: 'Abuja',
  };
}

export const MAX_SAME_CITY_RADIUS_KM = 25;

export function resolveActiveCityName(
  userLocation: UserLocationContext
): 'Abuja' | 'Lagos' | 'Port Harcourt' {
  if (
    userLocation.city === 'Abuja' ||
    userLocation.city === 'Lagos' ||
    userLocation.city === 'Port Harcourt'
  ) {
    return userLocation.city;
  }
  return resolveNearestDistrict(userLocation.lat, userLocation.lng).city;
}

export function filterLocationsForUserCity(
  locations: ShopLocation[],
  userLocation: UserLocationContext,
  maxRadiusKm = MAX_SAME_CITY_RADIUS_KM
): ShopLocation[] {
  const activeCity = resolveActiveCityName(userLocation);
  return locations.filter((shop) => {
    const shopCity = shop.city ?? resolveNearestDistrict(shop.lat, shop.lng).city;
    if (shopCity.toLowerCase() !== activeCity.toLowerCase()) {
      return false;
    }
    const distanceKm = haversineDistanceKm(
      userLocation.lat,
      userLocation.lng,
      shop.lat,
      shop.lng
    );
    return distanceKm <= maxRadiusKm;
  });
}

export interface AllInPriceEstimate {
  baseInstallNgn: number;
  extensionsNgn: number;
  washPrepNgn: number;
  totalAllInNgn: number;
  deposit30PctNgn: number;
  packsRequired: number;
  includesLabel: string;
}

export function computeAllInEstimate(
  baseInstallNgn: number,
  serviceName: string
): AllInPriceEstimate {
  const lower = serviceName.toLowerCase();
  const safeBase = Math.max(0, Math.round(baseInstallNgn));
  let extensionsNgn = 0;
  let washPrepNgn = 0;
  let packsRequired = 0;
  let includesLabel = 'Base cut + finish';

  if (lower.includes('knotless') || lower.includes('boho') || lower.includes('braid')) {
    packsRequired = lower.includes('boho') ? 4 : 3;
    extensionsNgn = packsRequired * 2500;
    washPrepNgn = 3000;
    includesLabel = `Install + ${packsRequired} packs hair est. + wash/prep`;
  } else if (lower.includes('cornrow') || lower.includes('stitch')) {
    packsRequired = lower.includes('all-back') ? 1 : 2;
    extensionsNgn = packsRequired * 2500;
    washPrepNgn = 2500;
    includesLabel = `Install + ${packsRequired} pack hair est. + scalp prep`;
  } else if (lower.includes('wig') || lower.includes('lace') || lower.includes('frontal')) {
    packsRequired = 0;
    extensionsNgn = 0;
    washPrepNgn = 3500;
    includesLabel = 'Melt install + braid-down + wash/prep';
  } else if (lower.includes('loc') || lower.includes('retwist')) {
    packsRequired = 0;
    extensionsNgn = 0;
    washPrepNgn = 2500;
    includesLabel = 'Clarifying wash + root retwist + dry';
  } else {
    washPrepNgn = 1000;
    includesLabel = 'Precision cut + wash & hot towel finish';
  }

  const totalAllInNgn = safeBase + extensionsNgn + washPrepNgn;
  const deposit30PctNgn = Math.round((totalAllInNgn * 0.3) / 500) * 500;

  return {
    baseInstallNgn: safeBase,
    extensionsNgn,
    washPrepNgn,
    totalAllInNgn,
    deposit30PctNgn,
    packsRequired,
    includesLabel,
  };
}

export function rankSalonsForStyle(
  locations: ShopLocation[],
  styleTag: string,
  userLocation: UserLocationContext,
  limit = 2,
  maxRadiusKm = MAX_SAME_CITY_RADIUS_KM
): RankedSalonMatch[] {
  const target = (styleTag || '').trim().toLowerCase();
  // Strict geo boundary: never recommend a studio 434 km away in another city!
  const localPool = filterLocationsForUserCity(locations, userLocation, maxRadiusKm);
  if (localPool.length === 0) return [];

  const scored: RankedSalonMatch[] = localPool.map((shop) => {
    const matchedService =
      shop.services.find((s) => s.styleTag.toLowerCase() === target) ||
      shop.services.find(
        (s) =>
          target.length > 0 &&
          (s.styleTag.toLowerCase().includes(target) ||
            target.includes(s.styleTag.toLowerCase()) ||
            s.name.toLowerCase().includes(target) ||
            target.split(/\s+/).some((w) => w.length >= 4 && s.name.toLowerCase().includes(w)))
      );

    const hasVerifiedTag =
      target.length > 0 &&
      shop.verifiedStyles.some(
        (tag) =>
          tag.toLowerCase().includes(target) || target.includes(tag.toLowerCase())
      );

    const isSpecialtyMatch = Boolean(matchedService || hasVerifiedTag);
    const distanceKm = haversineDistanceKm(
      userLocation.lat,
      userLocation.lng,
      shop.lat,
      shop.lng
    );
    const travelMin = estimateTravelMinutes(distanceKm);
    const fallbackService = shop.services[0];
    const resolvedService = matchedService ?? fallbackService;

    return {
      shop,
      matchedServiceId: resolvedService.id,
      matchedServiceName: resolvedService.name,
      startingPriceNgn: resolvedService.priceNgn,
      distanceKm,
      travelMin,
      isSpecialtyMatch,
    };
  });

  scored.sort((a, b) => {
    if (a.isSpecialtyMatch !== b.isSpecialtyMatch) {
      return a.isSpecialtyMatch ? -1 : 1;
    }
    if (a.distanceKm !== b.distanceKm) {
      return a.distanceKm - b.distanceKm;
    }
    return b.shop.rating - a.shop.rating;
  });

  return scored.slice(0, Math.max(1, limit));
}

export function computeLiveDistanceLabel(
  shop: ShopLocation,
  userLocation: UserLocationContext
): { distanceKm: number; travelMin: number } {
  const distanceKm = haversineDistanceKm(
    userLocation.lat,
    userLocation.lng,
    shop.lat,
    shop.lng
  );
  return {
    distanceKm,
    travelMin: estimateTravelMinutes(distanceKm),
  };
}

interface BonusTemplate {
  name: string;
  mapFilterTag: string;
  shopCategory: Exclude<ShopCategory, 'All'>;
  estimatedPriceNgn: number;
  durationLabel: string;
  fitNote: string;
  stylistTweak: string;
  matchScore: number;
  daily: string;
  nighttime: string;
  washAndRefresh: string;
  expectedLifespan: string;
  products: Array<{
    name: string;
    purpose: string;
    shopCategory: Exclude<ShopCategory, 'All'>;
  }>;
}

const BONUS_CATALOG: Record<Gender, Record<FaceShape, BonusTemplate[]>> = {
  women: {
    Oval: [
      {
        name: '13x4 Bone Straight Bob Wig',
        mapFilterTag: '13x4 Bone Straight Bob Wig',
        shopCategory: 'Human Hair Wigs',
        estimatedPriceNgn: 25000,
        durationLabel: '1 hr 30 min',
        fitNote: 'Balanced oval symmetry lets a clean collarbone bob frame your jaw without adding bulk.',
        stylistTweak: 'Ask for a light center part, 150% lace density, and blunt ends grazing just below the chin.',
        matchScore: 93,
        daily: 'Brush gently from ends upward and touch up the center part with light heat-free serum.',
        nighttime: 'Place on a breathable stand or wrap smoothly in a satin scarf before bed.',
        washAndRefresh: 'Shampoo every 10–14 wears with sulfate-free cleanser and air-dry on a wig stand.',
        expectedLifespan: '3–4 weeks install',
        products: [
          { name: 'Satin Scarf', purpose: 'Keeps the lace flat overnight.', shopCategory: 'Edge & Hair Care' },
          { name: 'HD Lace Melt Band', purpose: 'Locks hairline after humidity exposure.', shopCategory: 'Human Hair Wigs' },
          { name: 'Lightweight Hair Serum', purpose: 'Controls frizz without weighing ends down.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'Waist-Length Boho Knotless',
        mapFilterTag: 'Waist-Length Boho Knotless',
        shopCategory: 'Braids & Attachments',
        estimatedPriceNgn: 35000,
        durationLabel: '3 hr 30 min',
        fitNote: 'Soft cascading curls complement oval proportions and keep the hairline tension-free.',
        stylistTweak: 'Request medium-small square parts with featherlight human-blend boho pieces.',
        matchScore: 91,
        daily: 'Finger-separate curly tendrils with lightweight mousse and mist the scalp lightly.',
        nighttime: 'Gather into a loose pineapple inside a double-lined satin bonnet.',
        washAndRefresh: 'Cleanse scalp bi-weekly with diluted shampoo; reset curls with cool water and mousse.',
        expectedLifespan: '5–6 weeks',
        products: [
          { name: 'Pre-Stretched Attachment x4', purpose: 'Featherlight tapered finish.', shopCategory: 'Braids & Attachments' },
          { name: 'Setting Mousse', purpose: 'Defines bohemian curls in heat.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Prevents overnight matting.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'Sleek All-Back Cornrows',
        mapFilterTag: 'Sleek All-Back Cornrows',
        shopCategory: 'Edge & Hair Care',
        estimatedPriceNgn: 10000,
        durationLabel: '1 hr',
        fitNote: 'Clean geometric rows open up oval cheekbones and double as a crisp protective base.',
        stylistTweak: 'Keep outer braids slightly looser around the temples to protect your natural edges.',
        matchScore: 88,
        daily: 'Apply a small drop of tea tree scalp oil along parts and smooth edges with water.',
        nighttime: 'Tie securely with a breathable satin wrap to preserve neat stitch lines.',
        washAndRefresh: 'Rinse scalp with cool water and witch hazel pads between full washes.',
        expectedLifespan: '2–3 weeks',
        products: [
          { name: 'Tea Tree Scalp Oil', purpose: 'Soothes tension and dryness.', shopCategory: 'Edge & Hair Care' },
          { name: 'Edge Control', purpose: 'Smooths baby hairs without flaking.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Preserves braid neatness.', shopCategory: 'Edge & Hair Care' },
        ],
      },
    ],
    Round: [
      {
        name: 'Waist-Length Boho Knotless',
        mapFilterTag: 'Waist-Length Boho Knotless',
        shopCategory: 'Braids & Attachments',
        estimatedPriceNgn: 35000,
        durationLabel: '3 hr 30 min',
        fitNote: 'Vertical waist-length drop adds flattering length and draws focus away from cheek width.',
        stylistTweak: 'Use a crisp center part and keep added curls starting below the cheekbone line.',
        matchScore: 92,
        daily: 'Lightly apply mousse along the length to prevent width-building frizz.',
        nighttime: 'Braid down loosely inside a long satin bonnet before sleep.',
        washAndRefresh: 'Scalp cleanse every 14 days and dry roots thoroughly after humid days.',
        expectedLifespan: '5–6 weeks',
        products: [
          { name: 'Pre-Stretched Attachment x4', purpose: 'Creates sleek vertical drop.', shopCategory: 'Braids & Attachments' },
          { name: 'Setting Mousse', purpose: 'Keeps boho curls sleek.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Prevents moisture loss.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'Sleek All-Back Cornrows',
        mapFilterTag: 'Sleek All-Back Cornrows',
        shopCategory: 'Edge & Hair Care',
        estimatedPriceNgn: 10000,
        durationLabel: '1 hr',
        fitNote: 'Straight backward stitch lines add subtle crown lift that lengthens round facial thirds.',
        stylistTweak: 'Ask for 8–10 clean straight-back rows with gentle crown height instead of flat side volume.',
        matchScore: 89,
        daily: 'Light scalp mist followed by a sheer sheen spray for crisp definition.',
        nighttime: 'Smooth down with a satin scarf along the forehead hairline.',
        washAndRefresh: 'Wipe parts gently with damp cotton every 5–7 days in Abuja heat.',
        expectedLifespan: '2–3 weeks',
        products: [
          { name: 'Edge Control', purpose: 'Defines neat temple line.', shopCategory: 'Edge & Hair Care' },
          { name: 'Tea Tree Scalp Oil', purpose: 'Calms scalp under heat.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Locks shine overnight.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: '13x4 Bone Straight Bob Wig',
        mapFilterTag: '13x4 Bone Straight Bob Wig',
        shopCategory: 'Human Hair Wigs',
        estimatedPriceNgn: 25000,
        durationLabel: '1 hr 30 min',
        fitNote: 'An angled A-line cut below the chin sharpens soft cheek contours cleanly.',
        stylistTweak: 'Request slightly longer front pieces extending 1.5 inches past the jawline.',
        matchScore: 86,
        daily: 'Sleek flat wrap through the day keeps vertical lines crisp.',
        nighttime: 'Secure lace perimeter with a silk melt band.',
        washAndRefresh: 'Deep condition lightly every 10 wears to keep hair swinging straight.',
        expectedLifespan: '3–4 weeks install',
        products: [
          { name: 'HD Lace Melt Band', purpose: 'Protects hairline seal.', shopCategory: 'Human Hair Wigs' },
          { name: 'Satin Scarf', purpose: 'Maintains sleek wrap.', shopCategory: 'Edge & Hair Care' },
          { name: 'Anti-Humidity Serum', purpose: 'Blocks puffiness.', shopCategory: 'Edge & Hair Care' },
        ],
      },
    ],
    Square: [
      {
        name: 'Waist-Length Boho Knotless',
        mapFilterTag: 'Waist-Length Boho Knotless',
        shopCategory: 'Braids & Attachments',
        estimatedPriceNgn: 35000,
        durationLabel: '3 hr 30 min',
        fitNote: 'Soft bohemian curls around the chin gracefully soften a strong, structured jawline.',
        stylistTweak: 'Add staggered soft curly pieces starting around eye level for natural movement.',
        matchScore: 94,
        daily: 'Spritz curls with leave-in mist and scrunch gently for soft edge balance.',
        nighttime: 'Sleep with hair loosely coiled inside a breathable satin bonnet.',
        washAndRefresh: 'Refresh scalp with diluted cleanser every 14 days.',
        expectedLifespan: '5–6 weeks',
        products: [
          { name: 'Boho Curl Bundle', purpose: 'Adds jaw-softening texture.', shopCategory: 'Braids & Attachments' },
          { name: 'Setting Mousse', purpose: 'Keeps wisps defined.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Protects curls overnight.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: '13x4 Bone Straight Bob Wig',
        mapFilterTag: '13x4 Bone Straight Bob Wig',
        shopCategory: 'Human Hair Wigs',
        estimatedPriceNgn: 25000,
        durationLabel: '1 hr 30 min',
        fitNote: 'A slightly off-center part breaks horizontal symmetry and flatters sculpted cheek angles.',
        stylistTweak: 'Ask for wispy feathered front layers tapering softly past the jaw corner.',
        matchScore: 89,
        daily: 'Finger-comb with a drop of lightweight smoothing serum.',
        nighttime: 'Wrap flat with a silk scarf to keep feathered tips neat.',
        washAndRefresh: 'Cleanse gently every 2 weeks and air-dry smoothly.',
        expectedLifespan: '3–4 weeks install',
        products: [
          { name: 'Satin Scarf', purpose: 'Smooths lace overnight.', shopCategory: 'Edge & Hair Care' },
          { name: 'Edge Control', purpose: 'Softens temple framing.', shopCategory: 'Edge & Hair Care' },
          { name: 'HD Lace Melt Band', purpose: 'Keeps hairline undetectable.', shopCategory: 'Human Hair Wigs' },
        ],
      },
      {
        name: 'Sleek All-Back Cornrows',
        mapFilterTag: 'Sleek All-Back Cornrows',
        shopCategory: 'Edge & Hair Care',
        estimatedPriceNgn: 10000,
        durationLabel: '1 hr',
        fitNote: 'Curved stitch patterns soften angular temple lines while keeping a clean editorial profile.',
        stylistTweak: 'Request slightly curved side parts rather than rigid 90-degree corners.',
        matchScore: 85,
        daily: 'Light oil drop along parts and neat satin-brush touchup.',
        nighttime: 'Tie flat with a silk edge wrap.',
        washAndRefresh: 'Cool rinse every week to remove dust and sweat buildup.',
        expectedLifespan: '2–3 weeks',
        products: [
          { name: 'Tea Tree Scalp Oil', purpose: 'Keeps scalp hydrated.', shopCategory: 'Edge & Hair Care' },
          { name: 'Edge Control', purpose: 'Shapes soft baby hairs.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Preserves curved stitch.', shopCategory: 'Edge & Hair Care' },
        ],
      },
    ],
    Diamond: [
      {
        name: '13x4 Bone Straight Bob Wig',
        mapFilterTag: '13x4 Bone Straight Bob Wig',
        shopCategory: 'Human Hair Wigs',
        estimatedPriceNgn: 25000,
        durationLabel: '1 hr 30 min',
        fitNote: 'Fullness at chin level balances high diamond cheekbones and a narrower lower jaw.',
        stylistTweak: 'Ask for blunt ends right at chin length with subtle inward tuck at the tips.',
        matchScore: 93,
        daily: 'Light brush-through and smoothing drop along the perimeter.',
        nighttime: 'Wrap gently on a satin pillowcase or bonnet.',
        washAndRefresh: 'Wash every 10–14 wears with light moisture conditioner.',
        expectedLifespan: '3–4 weeks install',
        products: [
          { name: 'HD Lace Melt Band', purpose: 'Keeps hairline seamless.', shopCategory: 'Human Hair Wigs' },
          { name: 'Satin Scarf', purpose: 'Locks sleekness overnight.', shopCategory: 'Edge & Hair Care' },
          { name: 'Lightweight Serum', purpose: 'Tames flyaways in heat.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'Waist-Length Boho Knotless',
        mapFilterTag: 'Waist-Length Boho Knotless',
        shopCategory: 'Braids & Attachments',
        estimatedPriceNgn: 35000,
        durationLabel: '3 hr 30 min',
        fitNote: 'Face-framing curly pieces fill out the forehead and chin nicely against high cheekbones.',
        stylistTweak: 'Keep medium part spacing at the crown so width feels airy and balanced.',
        matchScore: 90,
        daily: 'Mist lightly and smooth crown frizz with mousse.',
        nighttime: 'Use a roomy satin bonnet to keep curls bouncy.',
        washAndRefresh: 'Bi-weekly diluted shampoo focusing on the scalp.',
        expectedLifespan: '5–6 weeks',
        products: [
          { name: 'Pre-Stretched Attachment x4', purpose: 'Balanced airy volume.', shopCategory: 'Braids & Attachments' },
          { name: 'Setting Mousse', purpose: 'Refreshes curl coils.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Reduces friction.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'Sleek All-Back Cornrows',
        mapFilterTag: 'Sleek All-Back Cornrows',
        shopCategory: 'Edge & Hair Care',
        estimatedPriceNgn: 10000,
        durationLabel: '1 hr',
        fitNote: 'Highlights striking cheekbone symmetry while protecting hairline edges effortlessly.',
        stylistTweak: 'Keep center row straight and gentle feed-in size along temples.',
        matchScore: 86,
        daily: 'Apply botanical oil sparsely along scalp parts.',
        nighttime: 'Wrap smoothly before sleep.',
        washAndRefresh: 'Gentle scalp refresh every 7–10 days.',
        expectedLifespan: '2–3 weeks',
        products: [
          { name: 'Tea Tree Scalp Oil', purpose: 'Prevents dry flakes.', shopCategory: 'Edge & Hair Care' },
          { name: 'Edge Control', purpose: 'Refines temple line.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Maintains sleek rows.', shopCategory: 'Edge & Hair Care' },
        ],
      },
    ],
    Heart: [
      {
        name: '13x4 Bone Straight Bob Wig',
        mapFilterTag: '13x4 Bone Straight Bob Wig',
        shopCategory: 'Human Hair Wigs',
        estimatedPriceNgn: 25000,
        durationLabel: '1 hr 30 min',
        fitNote: 'Chin-skimming sleek weight adds harmony along a narrower chin relative to the brow.',
        stylistTweak: 'Keep parting slightly off-center with soft layers framing the brow and chin.',
        matchScore: 93,
        daily: 'Comb from ends up and apply minimal edge serum.',
        nighttime: 'Use a silk melt band to keep frontal secure.',
        washAndRefresh: 'Cleanse gently every 2 weeks in cool water.',
        expectedLifespan: '3–4 weeks install',
        products: [
          { name: 'Satin Scarf', purpose: 'Holds smooth wrap.', shopCategory: 'Edge & Hair Care' },
          { name: 'HD Lace Melt Band', purpose: 'Melts frontal edge.', shopCategory: 'Human Hair Wigs' },
          { name: 'Lightweight Serum', purpose: 'Protects shine.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'Waist-Length Boho Knotless',
        mapFilterTag: 'Waist-Length Boho Knotless',
        shopCategory: 'Braids & Attachments',
        estimatedPriceNgn: 35000,
        durationLabel: '3 hr 30 min',
        fitNote: 'Added movement below the shoulders naturally balances a wider upper forehead.',
        stylistTweak: 'Keep top braids sleek and concentrate fuller boho curls from neck downward.',
        matchScore: 90,
        daily: 'Define loose curls with light mousse each morning.',
        nighttime: 'Gather loosely inside a satin bonnet.',
        washAndRefresh: 'Diluted scalp wash every 14 days.',
        expectedLifespan: '5–6 weeks',
        products: [
          { name: 'Pre-Stretched Attachment x4', purpose: 'Smooth lower movement.', shopCategory: 'Braids & Attachments' },
          { name: 'Setting Mousse', purpose: 'Prevents humid frizz.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Keeps strands hydrated.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'Sleek All-Back Cornrows',
        mapFilterTag: 'Sleek All-Back Cornrows',
        shopCategory: 'Edge & Hair Care',
        estimatedPriceNgn: 10000,
        durationLabel: '1 hr',
        fitNote: 'Sweeps gracefully across the brow with zero bulk at the crown.',
        stylistTweak: 'Pair straight rows with soft curved edges along the temples.',
        matchScore: 84,
        daily: 'Apply lightweight scalp drops every other day.',
        nighttime: 'Wrap tightly enough to lie flat without pulling edges.',
        washAndRefresh: 'Refresh scalp weekly after Abuja dust exposure.',
        expectedLifespan: '2–3 weeks',
        products: [
          { name: 'Edge Control', purpose: 'Softens temple framing.', shopCategory: 'Edge & Hair Care' },
          { name: 'Tea Tree Scalp Oil', purpose: 'Refreshes scalp.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Keeps lines neat.', shopCategory: 'Edge & Hair Care' },
        ],
      },
    ],
    Oblong: [
      {
        name: '13x4 Bone Straight Bob Wig',
        mapFilterTag: '13x4 Bone Straight Bob Wig',
        shopCategory: 'Human Hair Wigs',
        estimatedPriceNgn: 25000,
        durationLabel: '1 hr 30 min',
        fitNote: 'Shoulder-skimming bob length adds gentle horizontal balance for oblong proportions.',
        stylistTweak: 'Request soft volume near cheek height rather than excessive height at the crown.',
        matchScore: 94,
        daily: 'Light brush-out keeping a slight natural bend at the jaw.',
        nighttime: 'Wrap gently with a satin scarf.',
        washAndRefresh: 'Condition ends every 10–14 wears.',
        expectedLifespan: '3–4 weeks install',
        products: [
          { name: 'HD Lace Melt Band', purpose: 'Secures hairline.', shopCategory: 'Human Hair Wigs' },
          { name: 'Satin Scarf', purpose: 'Preserves soft bend.', shopCategory: 'Edge & Hair Care' },
          { name: 'Lightweight Serum', purpose: 'Adds movement.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'Waist-Length Boho Knotless',
        mapFilterTag: 'Waist-Length Boho Knotless',
        shopCategory: 'Braids & Attachments',
        estimatedPriceNgn: 35000,
        durationLabel: '3 hr 30 min',
        fitNote: 'Layered curls near the cheeks break vertical length softly and naturally.',
        stylistTweak: 'Ask for fuller curly strands starting at cheekbone level for width balance.',
        matchScore: 90,
        daily: 'Fluff mid-lengths softly with fingers and light mousse.',
        nighttime: 'Use a large satin bonnet so curls retain width.',
        washAndRefresh: 'Cleanse scalp every 14 days with diluted shampoo.',
        expectedLifespan: '5–6 weeks',
        products: [
          { name: 'Pre-Stretched Attachment x4', purpose: 'Soft fullness.', shopCategory: 'Braids & Attachments' },
          { name: 'Setting Mousse', purpose: 'Holds curl volume.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Reduces tangles.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'Sleek All-Back Cornrows',
        mapFilterTag: 'Sleek All-Back Cornrows',
        shopCategory: 'Edge & Hair Care',
        estimatedPriceNgn: 10000,
        durationLabel: '1 hr',
        fitNote: 'Keep braids close to the scalp with low-tension temple framing for a clean finish.',
        stylistTweak: 'Add soft side-swept baby hairs to shorten forehead vertical slightly.',
        matchScore: 84,
        daily: 'Mist scalp lightly and seal with oil drops.',
        nighttime: 'Tie flat with a satin scarf.',
        washAndRefresh: 'Cleanse parts every 7–10 days.',
        expectedLifespan: '2–3 weeks',
        products: [
          { name: 'Edge Control', purpose: 'Shapes brow framing.', shopCategory: 'Edge & Hair Care' },
          { name: 'Tea Tree Scalp Oil', purpose: 'Soothes scalp.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Prevents frizz.', shopCategory: 'Edge & Hair Care' },
        ],
      },
    ],
  },
  men: {
    Oval: [
      {
        name: 'Low Taper Fade + Sponge Curls',
        mapFilterTag: 'Low Taper Fade + Sponge Curls',
        shopCategory: "Men's Fade & Beard Gear",
        estimatedPriceNgn: 4000,
        durationLabel: '35 min',
        fitNote: 'Oval symmetry carries a balanced low taper and textured coils without distorting facial thirds.',
        stylistTweak: 'Keep C-cup temples sharp, blend low above the ear, and preserve natural crown volume.',
        matchScore: 94,
        daily: 'Mist with water, twist lightly with a curl sponge, and seal with a pea-sized balm.',
        nighttime: 'Sleep on a silk pillowcase or loose satin bonnet to keep coil definition.',
        washAndRefresh: 'Co-wash twice weekly; touch up hairline taper every 10–14 days.',
        expectedLifespan: '10–14 days crisp',
        products: [
          { name: 'Curl Sponge + Loc Wax', purpose: 'Defines 4C coils cleanly.', shopCategory: "Men's Fade & Beard Gear" },
          { name: 'Silk Compression Durag', purpose: 'Preserves taper lineups.', shopCategory: 'Edge & Hair Care' },
          { name: 'Beard & Scalp Elixir', purpose: 'Prevents dryness in harmattan.', shopCategory: "Men's Fade & Beard Gear" },
        ],
      },
      {
        name: 'High Skin Fade + Full Beard Sculpt',
        mapFilterTag: 'High Skin Fade + Full Beard Sculpt',
        shopCategory: "Men's Fade & Beard Gear",
        estimatedPriceNgn: 6500,
        durationLabel: '45 min',
        fitNote: 'Crisp high contrast highlights oval bone structure for an executive finish.',
        stylistTweak: 'Blend gradually into the beard sideburn with razor-defined cheek lines.',
        matchScore: 91,
        daily: 'Brush beard downward with boar bristles and apply 2–3 drops of beard oil.',
        nighttime: 'Wear a breathable durag to keep short crown hair flat and smooth.',
        washAndRefresh: 'Cleanse beard every other day; refresh fade every 7–10 days.',
        expectedLifespan: '7–10 days sharp',
        products: [
          { name: 'Executive Beard Elixir', purpose: 'Softens coarse beard hair.', shopCategory: "Men's Fade & Beard Gear" },
          { name: '360 Wave Brush', purpose: 'Trains clean crown lay.', shopCategory: "Men's Fade & Beard Gear" },
          { name: 'Silk Durag', purpose: 'Locks hairline overnight.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'Neat Dreadlock Retwist',
        mapFilterTag: 'Neat Dreadlock Retwist',
        shopCategory: 'Edge & Hair Care',
        estimatedPriceNgn: 12000,
        durationLabel: '1 hr 15 min',
        fitNote: 'Structured clean grid parts elevate balanced oval proportions effortlessly.',
        stylistTweak: 'Palm-roll roots gently with zero heavy wax buildup and taper the nape clean.',
        matchScore: 87,
        daily: 'Light rosewater mist in the morning; avoid heavy oils near roots.',
        nighttime: 'Secure locs in a breathable satin loc sock or bonnet.',
        washAndRefresh: 'Clarifying rinse every 2 weeks; blow-dry roots thoroughly.',
        expectedLifespan: '3–4 weeks neat',
        products: [
          { name: 'Residue-Free Loc Gel', purpose: 'Clean hold without flaking.', shopCategory: 'Edge & Hair Care' },
          { name: 'Tea Tree Scalp Oil', purpose: 'Relieves dry scalp.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Stops overnight lint.', shopCategory: 'Edge & Hair Care' },
        ],
      },
    ],
    Round: [
      {
        name: 'High Skin Fade + Full Beard Sculpt',
        mapFilterTag: 'High Skin Fade + Full Beard Sculpt',
        shopCategory: "Men's Fade & Beard Gear",
        estimatedPriceNgn: 6500,
        durationLabel: '45 min',
        fitNote: 'Tight high sides paired with vertical top texture elongate round facial proportions.',
        stylistTweak: 'Keep extra length on top (0.75–1 inch) and sharpen straight jaw angles on the beard.',
        matchScore: 95,
        daily: 'Lift top coils slightly and brush beard into a squared lower line.',
        nighttime: 'Use a silk pillowcase so crown lift stays natural.',
        washAndRefresh: 'Wash beard every 2 days; schedule fade cleanup every 7–10 days.',
        expectedLifespan: '7–10 days sharp',
        products: [
          { name: 'Executive Beard Elixir', purpose: 'Sharpens squared jawline.', shopCategory: "Men's Fade & Beard Gear" },
          { name: 'Curl Sponge', purpose: 'Adds vertical texture.', shopCategory: "Men's Fade & Beard Gear" },
          { name: 'Silk Durag', purpose: 'Smooths side fade.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'Low Taper Fade + Sponge Curls',
        mapFilterTag: 'Low Taper Fade + Sponge Curls',
        shopCategory: "Men's Fade & Beard Gear",
        estimatedPriceNgn: 4000,
        durationLabel: '35 min',
        fitNote: 'Defined vertical coils at the crown add clean height while keeping sides tight.',
        stylistTweak: 'Ask for tighter side compression with crisp square forehead corners.',
        matchScore: 89,
        daily: 'Dampen crown lightly and sponge upward for vertical definition.',
        nighttime: 'Rest on a satin pillowcase rather than tightly compressing crown height.',
        washAndRefresh: 'Refresh scalp twice weekly; trim sides every 10–14 days.',
        expectedLifespan: '10–14 days crisp',
        products: [
          { name: 'Twist & Loc Wax + Sponge', purpose: 'Builds defined crown lift.', shopCategory: "Men's Fade & Beard Gear" },
          { name: 'Tea Tree Scalp Oil', purpose: 'Keeps skin balanced.', shopCategory: 'Edge & Hair Care' },
          { name: 'Beard Balm', purpose: 'Adds angular jaw structure.', shopCategory: "Men's Fade & Beard Gear" },
        ],
      },
      {
        name: 'Neat Dreadlock Retwist',
        mapFilterTag: 'Neat Dreadlock Retwist',
        shopCategory: 'Edge & Hair Care',
        estimatedPriceNgn: 12000,
        durationLabel: '1 hr 15 min',
        fitNote: 'Upward or side-swept loc height lengthens rounder cheek profiles.',
        stylistTweak: 'Pair fresh retwist with a tight temple taper to sharpen side angles.',
        matchScore: 86,
        daily: 'Hydrate locs lightly with water-aloe mist.',
        nighttime: 'Wear a satin bonnet or loc tube.',
        washAndRefresh: 'Wash every 14 days with lightweight residue-free shampoo.',
        expectedLifespan: '3–4 weeks neat',
        products: [
          { name: 'Residue-Free Loc Gel', purpose: 'Neat crisp root grid.', shopCategory: 'Edge & Hair Care' },
          { name: 'Tea Tree Scalp Oil', purpose: 'Prevents itchy scalp.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Prevents frizz.', shopCategory: 'Edge & Hair Care' },
        ],
      },
    ],
    Square: [
      {
        name: 'High Skin Fade + Full Beard Sculpt',
        mapFilterTag: 'High Skin Fade + Full Beard Sculpt',
        shopCategory: "Men's Fade & Beard Gear",
        estimatedPriceNgn: 6500,
        durationLabel: '45 min',
        fitNote: 'Built for strong square jawlines — sharp transitions reinforce clean bone geometry.',
        stylistTweak: 'Request a seamless skin drop fade blended straight into crisp beard cheek lines.',
        matchScore: 95,
        daily: 'Apply cedarwood oil to soften beard texture and comb clean downward.',
        nighttime: 'Tie down short top cleanly with a silk compression durag.',
        washAndRefresh: 'Exfoliate gently beneath beard weekly; refresh fade every 7–10 days.',
        expectedLifespan: '7–10 days sharp',
        products: [
          { name: 'Executive Beard Elixir', purpose: 'Highlights jaw contour.', shopCategory: "Men's Fade & Beard Gear" },
          { name: 'Boar Bristle Brush', purpose: 'Trains beard symmetry.', shopCategory: "Men's Fade & Beard Gear" },
          { name: 'Silk Durag', purpose: 'Locks crown neatness.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'Low Taper Fade + Sponge Curls',
        mapFilterTag: 'Low Taper Fade + Sponge Curls',
        shopCategory: "Men's Fade & Beard Gear",
        estimatedPriceNgn: 4000,
        durationLabel: '35 min',
        fitNote: 'Structured sponge texture adds subtle movement that softens sharp temple corners.',
        stylistTweak: 'Keep C-cup fullness natural and slightly rounded transition above the ears.',
        matchScore: 91,
        daily: 'Light water mist and quick sponge finish.',
        nighttime: 'Use a satin pillowcase to protect curl pattern.',
        washAndRefresh: 'Cleanse twice weekly in humid Abuja afternoons.',
        expectedLifespan: '10–14 days crisp',
        products: [
          { name: 'Curl Sponge + Balm', purpose: 'Natural coil definition.', shopCategory: "Men's Fade & Beard Gear" },
          { name: 'Tea Tree Scalp Oil', purpose: 'Prevents razor bumps.', shopCategory: 'Edge & Hair Care' },
          { name: 'Silk Durag', purpose: 'Keeps hairline crisp.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'Neat Dreadlock Retwist',
        mapFilterTag: 'Neat Dreadlock Retwist',
        shopCategory: 'Edge & Hair Care',
        estimatedPriceNgn: 12000,
        durationLabel: '1 hr 15 min',
        fitNote: 'Clean loc framing softens angular forehead lines with strong presence.',
        stylistTweak: 'Keep nape tapered and opt for neat mid-size partings.',
        matchScore: 88,
        daily: 'Light aloe mist before stepping out.',
        nighttime: 'Sleep in a breathable satin bonnet.',
        washAndRefresh: 'Wash bi-weekly with diluted clarifying shampoo.',
        expectedLifespan: '3–4 weeks neat',
        products: [
          { name: 'Residue-Free Loc Gel', purpose: 'Long-lasting root hold.', shopCategory: 'Edge & Hair Care' },
          { name: 'Tea Tree Scalp Oil', purpose: 'Soothes scalp tension.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Blocks dust overnight.', shopCategory: 'Edge & Hair Care' },
        ],
      },
    ],
    Diamond: [
      {
        name: 'Low Taper Fade + Sponge Curls',
        mapFilterTag: 'Low Taper Fade + Sponge Curls',
        shopCategory: "Men's Fade & Beard Gear",
        estimatedPriceNgn: 4000,
        durationLabel: '35 min',
        fitNote: 'Fuller temple coverage balances high diamond cheekbones and a narrower forehead.',
        stylistTweak: 'Keep taper low around the ears so side texture frames the upper third.',
        matchScore: 94,
        daily: 'Light curl sponge touchup over damp hair.',
        nighttime: 'Sleep on satin to keep sides from flattening unevenly.',
        washAndRefresh: 'Cleanse twice weekly; refresh taper every 12 days.',
        expectedLifespan: '10–14 days crisp',
        products: [
          { name: 'Curl Sponge + Balm', purpose: 'Builds temple fullness.', shopCategory: "Men's Fade & Beard Gear" },
          { name: 'Beard Elixir', purpose: 'Adds lower-jaw balance.', shopCategory: "Men's Fade & Beard Gear" },
          { name: 'Silk Durag', purpose: 'Smooths perimeter.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'Neat Dreadlock Retwist',
        mapFilterTag: 'Neat Dreadlock Retwist',
        shopCategory: 'Edge & Hair Care',
        estimatedPriceNgn: 12000,
        durationLabel: '1 hr 15 min',
        fitNote: 'Soft loc movement alongside high cheekbones creates balanced width from brow to jaw.',
        stylistTweak: 'Pair a tidy retwist with natural sideburn taper instead of skin-high sides.',
        matchScore: 90,
        daily: 'Hydrate with botanical mist and light palm-smooth.',
        nighttime: 'Protect locs in a satin bonnet.',
        washAndRefresh: 'Cleanse roots every 14 days.',
        expectedLifespan: '3–4 weeks neat',
        products: [
          { name: 'Residue-Free Loc Gel', purpose: 'Clean root retwist.', shopCategory: 'Edge & Hair Care' },
          { name: 'Tea Tree Scalp Oil', purpose: 'Prevents flaking.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Keeps strands smooth.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'High Skin Fade + Full Beard Sculpt',
        mapFilterTag: 'High Skin Fade + Full Beard Sculpt',
        shopCategory: "Men's Fade & Beard Gear",
        estimatedPriceNgn: 6500,
        durationLabel: '45 min',
        fitNote: 'Full lower beard weight balances sharp cheekbones seamlessly.',
        stylistTweak: 'Keep beard fuller along the chin corners while keeping cheek lines crisp.',
        matchScore: 87,
        daily: 'Comb beard downward with nourishing baobab oil.',
        nighttime: 'Wear a breathable durag overnight.',
        washAndRefresh: 'Wash beard gently every 2 days.',
        expectedLifespan: '7–10 days sharp',
        products: [
          { name: 'Executive Beard Elixir', purpose: 'Thickens chin contour.', shopCategory: "Men's Fade & Beard Gear" },
          { name: 'Boar Brush', purpose: 'Shapes clean beard line.', shopCategory: "Men's Fade & Beard Gear" },
          { name: 'Silk Durag', purpose: 'Preserves fade crispness.', shopCategory: 'Edge & Hair Care' },
        ],
      },
    ],
    Heart: [
      {
        name: 'Low Taper Fade + Sponge Curls',
        mapFilterTag: 'Low Taper Fade + Sponge Curls',
        shopCategory: "Men's Fade & Beard Gear",
        estimatedPriceNgn: 4000,
        durationLabel: '35 min',
        fitNote: 'Keeps the temples soft and proportioned while bringing gentle definition along the chin.',
        stylistTweak: 'Avoid high skinny sides; request a gradual low taper with light textured length.',
        matchScore: 93,
        daily: 'Mist lightly and shape curls with soft circular sponge motion.',
        nighttime: 'Use a satin pillowcase to avoid crushing sides.',
        washAndRefresh: 'Wash twice a week with mild moisturizing shampoo.',
        expectedLifespan: '10–14 days crisp',
        products: [
          { name: 'Curl Sponge + Balm', purpose: 'Softly balances brow.', shopCategory: "Men's Fade & Beard Gear" },
          { name: 'Beard Elixir', purpose: 'Builds lower jawline.', shopCategory: "Men's Fade & Beard Gear" },
          { name: 'Silk Durag', purpose: 'Protects clean lineup.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'Neat Dreadlock Retwist',
        mapFilterTag: 'Neat Dreadlock Retwist',
        shopCategory: 'Edge & Hair Care',
        estimatedPriceNgn: 12000,
        durationLabel: '1 hr 15 min',
        fitNote: 'Side-to-jaw loc weight adds harmony to a heart-shaped upper third.',
        stylistTweak: 'Keep parting natural and pair with a light beard trim to ground the chin.',
        matchScore: 90,
        daily: 'Spritz lightly and smooth perimeter stray hairs.',
        nighttime: 'Wrap inside a breathable satin tube.',
        washAndRefresh: 'Scalp cleanse every 14 days.',
        expectedLifespan: '3–4 weeks neat',
        products: [
          { name: 'Residue-Free Loc Gel', purpose: 'Zero-flake neatness.', shopCategory: 'Edge & Hair Care' },
          { name: 'Tea Tree Scalp Oil', purpose: 'Keeps scalp cool.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Locks moisture overnight.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'High Skin Fade + Full Beard Sculpt',
        mapFilterTag: 'High Skin Fade + Full Beard Sculpt',
        shopCategory: "Men's Fade & Beard Gear",
        estimatedPriceNgn: 6500,
        durationLabel: '45 min',
        fitNote: 'Fullness in the lower beard balances a wider forehead cleanly.',
        stylistTweak: 'Blend beard sides softly and keep chin volume fuller.',
        matchScore: 86,
        daily: 'Brush beard softly and seal with cedarwood oil.',
        nighttime: 'Wear a smooth silk durag.',
        washAndRefresh: 'Rinse beard after humid days; refresh lineup weekly.',
        expectedLifespan: '7–10 days sharp',
        products: [
          { name: 'Executive Beard Elixir', purpose: 'Enhances chin balance.', shopCategory: "Men's Fade & Beard Gear" },
          { name: '360 Wave Brush', purpose: 'Smooths crown lines.', shopCategory: "Men's Fade & Beard Gear" },
          { name: 'Silk Durag', purpose: 'Keeps edges flat.', shopCategory: 'Edge & Hair Care' },
        ],
      },
    ],
    Oblong: [
      {
        name: 'Low Taper Fade + Sponge Curls',
        mapFilterTag: 'Low Taper Fade + Sponge Curls',
        shopCategory: "Men's Fade & Beard Gear",
        estimatedPriceNgn: 4000,
        durationLabel: '35 min',
        fitNote: 'Keeps height controlled at the crown so vertical oblong proportions stay crisp and balanced.',
        stylistTweak: 'Ask for low taper around the ears and even short-medium coil length across the top.',
        matchScore: 95,
        daily: 'Keep texture compact with water mist and minimal sponge twist.',
        nighttime: 'Wear a silk compression durag to keep height balanced.',
        washAndRefresh: 'Co-wash twice weekly; trim every 10–14 days.',
        expectedLifespan: '10–14 days crisp',
        products: [
          { name: 'Curl Sponge + Balm', purpose: 'Compact coil texture.', shopCategory: "Men's Fade & Beard Gear" },
          { name: 'Silk Compression Durag', purpose: 'Keeps height sleek.', shopCategory: 'Edge & Hair Care' },
          { name: 'Tea Tree Scalp Oil', purpose: 'Prevents razor irritation.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'Neat Dreadlock Retwist',
        mapFilterTag: 'Neat Dreadlock Retwist',
        shopCategory: 'Edge & Hair Care',
        estimatedPriceNgn: 12000,
        durationLabel: '1 hr 15 min',
        fitNote: 'Even horizontal volume beside the temples softens vertical length naturally.',
        stylistTweak: 'Avoid tying high top-knots constantly; keep nape cleanly tapered.',
        matchScore: 89,
        daily: 'Light botanical mist keeps coils supple.',
        nighttime: 'Sleep inside a loose satin bonnet.',
        washAndRefresh: 'Cleanse every 2 weeks with diluted shampoo.',
        expectedLifespan: '3–4 weeks neat',
        products: [
          { name: 'Residue-Free Loc Gel', purpose: 'Clean root lines.', shopCategory: 'Edge & Hair Care' },
          { name: 'Tea Tree Scalp Oil', purpose: 'Hydrates scalp.', shopCategory: 'Edge & Hair Care' },
          { name: 'Satin Bonnet', purpose: 'Prevents breakage.', shopCategory: 'Edge & Hair Care' },
        ],
      },
      {
        name: 'High Skin Fade + Full Beard Sculpt',
        mapFilterTag: 'High Skin Fade + Full Beard Sculpt',
        shopCategory: "Men's Fade & Beard Gear",
        estimatedPriceNgn: 6500,
        durationLabel: '45 min',
        fitNote: 'Clean side fade with a trimmed beard keeps the lower third sharp without adding chin length.',
        stylistTweak: 'Trim chin length shorter while keeping sideburns blended full.',
        matchScore: 85,
        daily: 'Brush beard evenly and apply 2 drops of beard elixir.',
        nighttime: 'Protect lineup with a smooth durag.',
        washAndRefresh: 'Cleanse every other day; sharpen fade every 7–10 days.',
        expectedLifespan: '7–10 days sharp',
        products: [
          { name: 'Executive Beard Elixir', purpose: 'Keeps beard sleek.', shopCategory: "Men's Fade & Beard Gear" },
          { name: '360 Wave Brush', purpose: 'Smooths crown flat.', shopCategory: "Men's Fade & Beard Gear" },
          { name: 'Silk Durag', purpose: 'Maintains fade line.', shopCategory: 'Edge & Hair Care' },
        ],
      },
    ],
  },
};

function normalizeStyleTokens(value: string): Set<string> {
  const stopWords = new Set(['with', 'and', 'the', 'for', 'style', 'cut', 'length', 'inch', 'full', 'install', 'wig', 'hair']);
  const tokens = value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));
  return new Set(tokens);
}

function isSameStyleFamily(a: string, b: string): boolean {
  const na = a.trim().toLowerCase();
  const nb = b.trim().toLowerCase();
  if (!na || !nb) return false;
  if (na.includes(nb) || nb.includes(na)) return true;

  const ta = normalizeStyleTokens(na);
  const tb = normalizeStyleTokens(nb);
  if (ta.size === 0 || tb.size === 0) return false;

  let overlap = 0;
  for (const tok of ta) {
    if (tb.has(tok)) overlap++;
  }
  const minSize = Math.min(ta.size, tb.size);
  return overlap >= 2 || (minSize === 1 && overlap === 1);
}

export function buildBonusFaceShapeStyles(
  faceShape: FaceShape,
  gender: Gender,
  excludeStyleNameOrTag: string,
  faceShapeSource: 'gemini' | 'manual'
): BonusStyleOption[] {
  const pool = BONUS_CATALOG[gender][faceShape] ?? BONUS_CATALOG[gender].Oval;
  const normalizedExclude = excludeStyleNameOrTag.trim();

  const filtered = pool.filter((item) => {
    if (!normalizedExclude) return true;
    return (
      !isSameStyleFamily(item.name, normalizedExclude) &&
      !isSameStyleFamily(item.mapFilterTag, normalizedExclude)
    );
  });

  const picked = (filtered.length >= 2 ? filtered : pool).slice(0, 2);

  return picked.map((item, idx) => {
    const fitAndCare: StyleFitAndCareResponse = {
      matchScore: item.matchScore,
      verdict: item.matchScore >= 85 ? 'Great Match' : 'Good with Tweaks',
      whyAndSuggestions: `${item.fitNote} ${item.stylistTweak}`,
      hairCareRoutine: {
        daily: item.daily,
        nighttime: item.nighttime,
        washAndRefresh: item.washAndRefresh,
        expectedLifespan: item.expectedLifespan,
      },
      recommendedProducts: item.products,
    };

    return {
      id: `bonus-${gender}-${faceShape.toLowerCase()}-${idx}`,
      isTarget: false,
      name: item.name,
      mapFilterTag: item.mapFilterTag,
      shopCategory: item.shopCategory,
      estimatedPriceNgn: item.estimatedPriceNgn,
      durationLabel: formatDurationLabel(item.durationLabel),
      whyItFits: item.fitNote,
      faceShapeSource,
      fitAndCare,
    };
  });
}
