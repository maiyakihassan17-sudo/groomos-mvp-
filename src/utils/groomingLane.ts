import type {
  FaceShape,
  Gender,
  HairContext,
  ProductItem,
  ShopCategory,
  ShopLocation,
  StyleRecommendation,
} from '../types/groomos.ts';
import { formatDurationLabel, formatNaira } from './formatters.ts';

export type GroomingLane = 'masculine' | 'feminine' | 'unisex';
export type SubjectPresentation = 'masculine' | 'feminine' | 'ambiguous';

export interface LaneResolutionInput {
  explicitLaneOverride?: GroomingLane | null;
  subjectPresentation?: SubjectPresentation | null;
  presentationConfidence?: number | null; // 0..1 or 0..100
  facialHairDetected?: boolean | null;
  registeredLane?: GroomingLane | null;
  fallbackContext?: HairContext | Gender | null;
}

export interface StyleFitSpecCard {
  styleName: string;
  lane: GroomingLane;
  faceShape: FaceShape;
  guardOrParting: string;
  faceShapeFit: string;
  beardOrHairlineNote: string;
  growOutTimeline: Array<{ phase: string; note: string }>;
  maintenanceCue: string;
  statusNote: string;
  priceNgn?: number;
  durationLabel?: string;
}

export const PRESENTATION_CONFIDENCE_THRESHOLD = 0.65;

export function normalizeLaneValue(raw: unknown): GroomingLane | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  if (v === 'masculine' || v === 'men' || v === 'male') return 'masculine';
  if (v === 'feminine' || v === 'women' || v === 'female') return 'feminine';
  if (v === 'unisex' || v === 'all' || v === 'neutral') return 'unisex';
  return null;
}

export function laneToGender(lane: GroomingLane): Gender {
  return lane === 'feminine' ? 'women' : 'men';
}

export function laneToHairContext(lane: GroomingLane): HairContext {
  if (lane === 'masculine') return 'men';
  if (lane === 'feminine') return 'women';
  return 'unisex';
}

export function genderToLane(gender: Gender): GroomingLane {
  return gender === 'women' ? 'feminine' : 'masculine';
}

export function formatLaneLabel(lane: GroomingLane): string {
  if (lane === 'masculine') return 'Masculine';
  if (lane === 'feminine') return 'Feminine';
  return 'Unisex';
}

/**
 * Resolves the authoritative grooming lane so a bearded male selfie never receives
 * women's hairstyles (or vice versa) due to a stale UI/onboarding default.
 */
export function resolveEffectiveGroomingLane(input: LaneResolutionInput): GroomingLane {
  // 1. User's explicit manual toggle always wins
  if (input.explicitLaneOverride) {
    return input.explicitLaneOverride;
  }

  const rawConf = Number(input.presentationConfidence ?? 0);
  const conf = Number.isFinite(rawConf)
    ? rawConf > 1
      ? Math.min(1, rawConf / 100)
      : Math.max(0, rawConf)
    : 0;

  // 2. Visible facial hair is a strong masculine grooming signal unless user explicitly overrode
  if (input.facialHairDetected === true) {
    return 'masculine';
  }

  // 3. Clear portrait presentation overrides stale default
  if (
    input.subjectPresentation === 'masculine' &&
    conf >= PRESENTATION_CONFIDENCE_THRESHOLD
  ) {
    return 'masculine';
  }
  if (
    input.subjectPresentation === 'feminine' &&
    conf >= PRESENTATION_CONFIDENCE_THRESHOLD
  ) {
    return 'feminine';
  }

  // 4. Fall back to registered profile preference
  if (input.registeredLane) {
    return input.registeredLane;
  }

  // 5. Last resort: fallback context or unisex
  return normalizeLaneValue(input.fallbackContext) ?? 'unisex';
}

const FEMININE_ONLY_KEYWORDS = [
  'boho',
  'knotless',
  'box braid',
  'fulani',
  'bob',
  'wig',
  'lace',
  'frontal',
  'closure',
  'silk press',
  'cornrow',
  'all-back',
  'weave',
  'sew-in',
  'sew in',
  'ponytail',
  'bonnet',
  'bundle',
  'goddess',
  'passion twist',
  'butterfly loc',
  'faux loc',
  'bantu knot',
  'shuku',
];

const MASCULINE_ONLY_KEYWORDS = [
  'skin fade',
  'taper fade',
  'low taper',
  'mid fade',
  'high fade',
  'drop fade',
  'burst fade',
  'temp fade',
  'temple fade',
  'bald fade',
  'beard',
  'mustache',
  'goatee',
  'stubble',
  'sponge curl',
  'razor',
  'buzz cut',
  'buzz',
  '360 waves',
  'waves',
  'quiff',
  'line-up',
  'lineup',
  'line up',
  'crop fringe',
  'textured crop',
  'barber cut',
  'frohawk',
];

const HARD_MASCULINE_BLOCKERS = [
  'skin fade',
  'taper fade',
  'bald fade',
  'beard',
  'mustache',
  'goatee',
  'stubble',
  'buzz cut',
  'sponge curl',
  'line-up',
  'lineup',
  'line up',
];

const HARD_FEMININE_BLOCKERS = [
  'knotless',
  'boho',
  'lace frontal',
  'bone straight bob',
  'bob wig',
  'silk press',
  'sew-in',
  'closure wig',
  'all-back cornrow',
];

export function isStyleAllowedInLane(styleNameOrTag: string, lane: GroomingLane): boolean {
  if (lane === 'unisex') return true;
  const lower = (styleNameOrTag || '').toLowerCase();
  const isFem = FEMININE_ONLY_KEYWORDS.some((kw) => lower.includes(kw));
  const isMasc = MASCULINE_ONLY_KEYWORDS.some((kw) => lower.includes(kw));

  if (lane === 'masculine') {
    // Strictly reject explicit feminine hairpiece/braid blockers even inside hybrid strings
    if (HARD_FEMININE_BLOCKERS.some((kw) => lower.includes(kw))) return false;
    if (isFem && !isMasc) return false;
    return true;
  }

  // Feminine lane: strictly reject explicit masculine barber/facial-hair blockers even inside hybrid strings
  if (HARD_MASCULINE_BLOCKERS.some((kw) => lower.includes(kw))) return false;
  if (isMasc && !isFem) return false;
  return true;
}

export function getCanonicalStylesForLane(
  faceShape: FaceShape,
  lane: GroomingLane
): StyleRecommendation[] {
  const shapeWord = faceShape.toLowerCase();
  const masculine: StyleRecommendation[] = [
    {
      id: `rec-m-taper-${shapeWord}`,
      name: 'Low Taper Fade + Sponge Curls',
      priceNgn: 4000,
      priceLabel: '₦4,000',
      durationLabel: '35 min',
      reason: `Preserves C-cup fullness around ${shapeWord} temples with crisp natural coil texture on top.`,
      styleTag: 'Low Taper Fade + Sponge Curls',
      shopCategory: "Men's Fade & Beard Gear",
      matchScoreNote: `${faceShape} · Masculine match`,
    },
    {
      id: `rec-m-skin-${shapeWord}`,
      name: 'High Skin Fade + Full Beard Sculpt',
      priceNgn: 6500,
      priceLabel: '₦6,500',
      durationLabel: '45 min',
      reason: `Graduated foil fade and razor-clean beard cheek lines built to sharpen ${shapeWord} jaw geometry.`,
      styleTag: 'High Skin Fade + Full Beard Sculpt',
      shopCategory: "Men's Fade & Beard Gear",
      matchScoreNote: `${faceShape} · Beard contour`,
    },
    {
      id: `rec-m-locs-${shapeWord}`,
      name: 'Neat Dreadlock Retwist',
      priceNgn: 12000,
      priceLabel: '₦12,000',
      durationLabel: '1 hr 15 min',
      reason: `Clean palm-rolled sections with residue-free botanical wax and tapered nape cleanup for ${faceShape} symmetry.`,
      styleTag: 'Neat Dreadlock Retwist',
      shopCategory: "Men's Fade & Beard Gear",
      matchScoreNote: `${faceShape} · Clean grid`,
    },
  ];

  const feminine: StyleRecommendation[] = [
    {
      id: `rec-w-boho-${shapeWord}`,
      name: 'Waist-Length Boho Knotless',
      priceNgn: 35000,
      priceLabel: '₦35,000',
      durationLabel: '3 hr 30 min',
      reason: `Low-tension square parting tailored for ${shapeWord} symmetry with soft human-blend curls.`,
      styleTag: 'Waist-Length Boho Knotless',
      shopCategory: 'Braids & Attachments',
      matchScoreNote: `${faceShape} · Jawline harmony`,
    },
    {
      id: `rec-w-bob-${shapeWord}`,
      name: '13x4 Bone Straight Bob Wig',
      priceNgn: 25000,
      priceLabel: '₦25,000',
      durationLabel: '1 hr 30 min',
      reason: `HD melted lace angled at the jaw to frame ${shapeWord} cheekbones cleanly.`,
      styleTag: '13x4 Bone Straight Bob Wig',
      shopCategory: 'Human Hair Wigs',
      matchScoreNote: `${faceShape} · Silk/Bob frame`,
    },
    {
      id: `rec-w-silk-${shapeWord}`,
      name: 'Sleek All-Back Cornrows',
      priceNgn: 10000,
      priceLabel: '₦10,000',
      durationLabel: '1 hr',
      reason: `Clean geometric stitch lines that lift the brow and double as a silk-press or wig base.`,
      styleTag: 'Sleek All-Back Cornrows',
      shopCategory: 'Edge & Hair Care',
      matchScoreNote: `${faceShape} · Protective base`,
    },
  ];

  if (lane === 'masculine') {
    if (faceShape === 'Round' || faceShape === 'Square') {
      return [masculine[1], masculine[0], masculine[2]];
    }
    return masculine;
  }

  if (lane === 'feminine') {
    if (faceShape === 'Diamond' || faceShape === 'Heart' || faceShape === 'Oblong') {
      return [feminine[1], feminine[0], feminine[2]];
    }
    return feminine;
  }

  // Unisex balanced deck
  return [masculine[2], masculine[0], feminine[2]];
}

/**
 * Filters raw AI recommendations strictly to the resolved grooming lane and backfills
 * from canonical face-shape-matched styles so mismatched hairstyles never leak through.
 */
export function filterAndBackfillStylesForLane<
  T extends {
    name?: string;
    whyItFits?: string;
    reason?: string;
    estimatedPriceNGN?: number;
    priceNgn?: number;
    durationLabel?: string;
    mapFilterTag?: string;
    styleTag?: string;
    shopCategory?: string;
  },
>(
  rawStyles: T[],
  faceShape: FaceShape,
  lane: GroomingLane
): StyleRecommendation[] {
  const out: StyleRecommendation[] = [];
  const seenNames = new Set<string>();

  for (const item of rawStyles) {
    if (out.length >= 3) break;
    const name = String(item.name || '').trim();
    const tag = String(item.mapFilterTag || item.styleTag || '').trim();
    if (!name) continue;
    if (!isStyleAllowedInLane(`${name} ${tag}`, lane)) continue;
    if (lane === 'feminine' && item.shopCategory === "Men's Fade & Beard Gear") continue;
    if (
      lane === 'masculine' &&
      (item.shopCategory === 'Human Hair Wigs' || item.shopCategory === 'Braids & Attachments')
    ) {
      continue;
    }
    const key = name.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);

    const priceNgn = Math.max(
      2000,
      Math.round(Number(item.estimatedPriceNGN ?? item.priceNgn) || (lane === 'masculine' ? 5000 : 18000))
    );
    const defaultCategory: Exclude<ShopCategory, 'All'> =
      lane === 'masculine'
        ? "Men's Fade & Beard Gear"
        : lane === 'feminine'
        ? 'Braids & Attachments'
        : 'Edge & Hair Care';

    const safeCat =
      item.shopCategory &&
      (lane === 'unisex' ||
        (lane === 'masculine' &&
          item.shopCategory !== 'Human Hair Wigs' &&
          item.shopCategory !== 'Braids & Attachments') ||
        (lane === 'feminine' && item.shopCategory !== "Men's Fade & Beard Gear"))
        ? (item.shopCategory as Exclude<ShopCategory, 'All'>)
        : defaultCategory;

    out.push({
      id: `ai-${lane}-${out.length}-${tag.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`,
      name,
      priceNgn,
      priceLabel: formatNaira(priceNgn),
      durationLabel: formatDurationLabel(item.durationLabel || (lane === 'masculine' ? '40 min' : '2 hr')),
      reason: String(
        item.whyItFits || item.reason || `Tailored for ${faceShape.toLowerCase()} proportions.`
      ).trim(),
      styleTag:
        tag && isStyleAllowedInLane(tag, lane)
          ? tag
          : lane === 'masculine'
          ? 'Low Taper Fade + Sponge Curls'
          : 'Waist-Length Boho Knotless',
      shopCategory: safeCat,
      matchScoreNote: `${faceShape} · ${formatLaneLabel(lane)}`,
    });
  }

  // Backfill any filtered-out slots with canonical same-lane styles
  const canonical = getCanonicalStylesForLane(faceShape, lane);
  for (const fallback of canonical) {
    if (out.length >= 3) break;
    const key = fallback.name.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    out.push(fallback);
  }

  return out.slice(0, 3);
}

export function filterSalonsForLane(
  locations: ShopLocation[],
  lane: GroomingLane
): ShopLocation[] {
  if (lane === 'unisex') return locations;
  if (lane === 'masculine') {
    const menOnly = locations.filter((shop) => shop.category === 'men');
    return menOnly.length > 0 ? menOnly : locations;
  }
  const womenOnly = locations.filter((shop) => shop.category === 'women');
  return womenOnly.length > 0 ? womenOnly : locations;
}

export function filterCareKitsForLane(
  products: ProductItem[],
  lane: GroomingLane
): ProductItem[] {
  if (lane === 'unisex') return products;
  if (lane === 'masculine') {
    const filtered = products.filter(
      (p) => p.category !== 'Human Hair Wigs' && p.category !== 'Braids & Attachments'
    );
    return filtered.length > 0 ? filtered : products;
  }
  const filtered = products.filter((p) => p.category !== "Men's Fade & Beard Gear");
  return filtered.length > 0 ? filtered : products;
}

/**
 * Generates a barber/stylist-ready Style Fit & Spec Card when live AI photo blending
 * is unavailable or quota-limited — NEVER substitutes another person's stock photo.
 */
export function buildStyleFitSpecCard(params: {
  styleName: string;
  faceShape: FaceShape;
  lane: GroomingLane;
  beardDetected?: boolean;
  priceNgn?: number;
  durationLabel?: string;
}): StyleFitSpecCard {
  const lower = params.styleName.toLowerCase();
  const isSkinFade = lower.includes('skin') || lower.includes('high') || lower.includes('beard');
  const isTaper = lower.includes('taper') || lower.includes('sponge') || lower.includes('crop');
  const isLocs = lower.includes('loc') || lower.includes('dread') || lower.includes('retwist');
  const isBobOrSilk =
    lower.includes('bob') || lower.includes('wig') || lower.includes('silk') || lower.includes('straight');

  let guardOrParting = 'Balanced crown volume with clean edge finish suited to your natural hairline.';
  let growOutTimeline: Array<{ phase: string; note: string }> = [
    { phase: 'Day 1', note: 'Crisp perimeter outline and fresh moisture seal.' },
    { phase: 'Week 2', note: 'Light lineup / edge refresh preserves sharp symmetry.' },
    { phase: 'Week 4', note: 'Full reset recommended to keep proportions balanced.' },
  ];
  let maintenanceCue = 'Wrap or sleep on satin nightly to prevent breakage and lint.';

  if (params.lane === 'masculine') {
    if (isSkinFade) {
      guardOrParting =
        '0.0 foil zero at temples blending cleanly into #1.5 / #2 crown, crisp C-cup corners & straight-razor cheek contour.';
      growOutTimeline = [
        { phase: 'Day 1–5', note: 'Razor-sharp foil fade contrast & crisp jaw outline.' },
        { phase: 'Day 10–14', note: 'Book a quick temple taper & beard edge-up.' },
        { phase: 'Week 3', note: 'Full skin fade reset to restore clean gradient.' },
      ];
      maintenanceCue = 'Warm towel + 3 drops baobab beard oil daily keeps coarse lines soft.';
    } else if (isTaper) {
      guardOrParting =
        'Low #0.5 temple/nape taper keeping full sides intact; 12–18mm sponge-coil definition on top with light lineup.';
      growOutTimeline = [
        { phase: 'Day 1–7', note: 'Soft C-cup framing with crisp coil separation.' },
        { phase: 'Week 2', note: 'Lineup refresh keeps natural hairline sharp.' },
        { phase: 'Week 3–4', note: 'Re-taper sides and nape to prevent temple bulk.' },
      ];
      maintenanceCue = 'Mist with water + curl cream before light sponge rotation.';
    } else if (isLocs) {
      guardOrParting =
        'Clean square/brick root sections, residue-free botanical wax palm-roll & low tapered nape cleanup.';
      growOutTimeline = [
        { phase: 'Week 1', note: 'Neat grid parting with light scalp oil mist.' },
        { phase: 'Week 3', note: 'Tie down at night with durag/bonnet to hold roots.' },
        { phase: 'Week 5–6', note: 'Clarifying wash + root retwist appointment.' },
      ];
      maintenanceCue = 'Avoid heavy beeswax to prevent buildup in humid air.';
    }
  } else if (params.lane === 'feminine') {
    if (isBobOrSilk) {
      guardOrParting =
        'HD melted lace laid flush at the natural hairline, center or subtle side part angled cleanly at jaw/collarbone.';
      growOutTimeline = [
        { phase: 'Day 1–5', note: 'Glass-flat lay with satin melt band nightly.' },
        { phase: 'Week 2', note: 'Light lace refresh and heatless pin-curl at night.' },
        { phase: 'Week 3–4', note: 'Wash, deep condition & re-install for scalp health.' },
      ];
      maintenanceCue = 'Use low-flake holding spray and keep edges dry in humidity.';
    } else if (lower.includes('cornrow') || lower.includes('all-back')) {
      guardOrParting =
        'Even low-tension stitch lines starting 0.5cm behind baby hairs to protect edges and minimize brow pull.';
      growOutTimeline = [
        { phase: 'Day 1–7', note: 'Crisp scalp lines sealed with light botanical oil.' },
        { phase: 'Week 2', note: 'Mousse + satin scarf refresh tames stray frizz.' },
        { phase: 'Week 3–4', note: 'Gently takedown & cleanse before next install.' },
      ];
      maintenanceCue = 'Light oil mist every 3 days prevents dry-season itch.';
    } else {
      guardOrParting =
        'Knotless brick-base parting (medium-small) with tapered human-blend boho curls starting mid-shaft.';
      growOutTimeline = [
        { phase: 'Week 1', note: 'Featherlight tension & bouncy curl definition.' },
        { phase: 'Week 3', note: 'Apply curl mousse to boho tendrils & wrap ends.' },
        { phase: 'Week 5–6', note: 'Clean takedown + deep protein/moisture mask.' },
      ];
      maintenanceCue = 'Sleep in a loose pineapple inside a double-lined bonnet.';
    }
  }

  const beardOrHairlineNote =
    params.lane === 'masculine'
      ? params.beardDetected
        ? 'Calibrated for your visible facial hair — keep cheek line crisp and neck line 1 finger above the Adam’s apple.'
        : 'Keep temple corners natural and ask your barber for light enhancement only (no heavy painted hairline).'
      : 'Keep front parting low-tension around delicate temples and avoid heavy alcohol gels along edges.';

  return {
    styleName: params.styleName,
    lane: params.lane,
    faceShape: params.faceShape,
    guardOrParting,
    faceShapeFit: `Tailored to balance your detected ${params.faceShape.toLowerCase()} face proportions and hairline geometry.`,
    beardOrHairlineNote,
    growOutTimeline,
    maintenanceCue,
    statusNote:
      "Live AI preview unavailable right now — showing your face-matched stylist spec instead of another person's photo.",
    priceNgn: params.priceNgn,
    durationLabel: params.durationLabel,
  };
}
