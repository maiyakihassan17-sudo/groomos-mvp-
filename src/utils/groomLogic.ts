import {
  AdCampaign,
  AddOnItem,
  BookingTicket,
  FaceAnalysisResult,
  FaceShape,
  Gender,
  HairGoal,
  MapFilter,
  ShopLocation,
  StyleFitAndCareResponse,
  StyleFitVerdict,
  StyleRecommendation,
  VisionAnalysisResponse,
} from '../types/groomos';

export function formatNaira(amount: number): string {
  const safe = Math.round(Number.isFinite(amount) ? amount : 0);
  return `₦${safe.toLocaleString('en-NG')}`;
}

const FACE_THEORY_NOTES: Record<FaceShape, { women: string; men: string }> = {
  Oval: {
    women:
      'Balanced 1:1.5 facial length-to-width ratio and soft 2.25-inch jaw clearance suit center-parted knotless braids and sleek bone-straight bobs without elongating the forehead.',
    men:
      'Symmetrical cheekbones and a proportional 2.25-inch jaw drop allow clean low-to-high taper transitions that frame the natural hairline without adding artificial height.',
  },
  Round: {
    women:
      'A softer zygomatic curve benefits from vertical crown volume or crisp center-parted waist-length braids that lengthen facial thirds and sharpen cheekbone definition.',
    men:
      'Controlled height at the crown paired with tight temple tapers elongates the facial silhouette while crisp C-cup lineups restore angular structure.',
  },
  Square: {
    women:
      'Strong mandibular angles balance effortlessly with soft bohemian curly tendrils and wispy baby hairs that soften the jawline while preserving editorial structure.',
    men:
      'A prominent jaw and 2.25-inch chin geometry are built for high skin fades and razor-defined beard contours that accentuate bone structure.',
  },
  Diamond: {
    women:
      'High cheekbones with a narrower forehead and chin shine with cheekbone-grazing 13x4 lace bobs and face-framing boho knotless pieces.',
    men:
      'High cheekbones pair cleanly with textured sponge curls at the temples and a sculpted beard line that adds fullness along the lower third.',
  },
  Heart: {
    women:
      'A wider brow tapering to a delicate chin harmonizes with shoulder-to-waist movement in boho knotless braids or chin-skimming sleek bobs.',
    men:
      'Balances a broader upper third by keeping temple fades low and pairing them with fuller jawline beard sculpting or neat retwisted locs.',
  },
  Oblong: {
    women:
      'An elongated facial vertical benefits from cheekbone-width volume—shoulder-skimming 13x4 bobs or layered boho knotless curls add balanced horizontal softness.',
    men:
      'Keeping top height controlled with a crisp low taper fade and textured sponge curls balances vertical proportion without elongating the forehead.',
  },
};

const GOAL_TAILORING: Record<HairGoal, string> = {
  'Low Maintenance': 'Prioritized 4–6 week durability, sweat-resistant edge hold, and minimal daily heat.',
  'Sharp/Executive': 'Prioritized razor-clean hairlines, boardroom polish, and structured symmetry.',
  'Protective/Long': 'Prioritized low-tension root parting, natural moisture retention, and length protection.',
};

export function analyzeFaceAndGoal(
  gender: Gender,
  faceShape: FaceShape,
  hairGoal: HairGoal
): FaceAnalysisResult {
  const proportionRuleSummary = FACE_THEORY_NOTES[faceShape][gender];
  const hairlineGuidance = `${GOAL_TAILORING[hairGoal]} Calibrated for 4B/4C coil density and Abuja dry-season humidity.`;

  const womenBase: StyleRecommendation[] = [
    {
      id: 'rec-w-boho',
      name: 'Waist-Length Boho Knotless',
      priceNgn: 35000,
      priceLabel: '₦35,000',
      durationLabel: '3.5 hrs',
      reason: `Low-tension square parting tailored for ${faceShape.toLowerCase()} symmetry with soft human-hair curls.`,
      styleTag: 'Waist-Length Boho Knotless',
      shopCategory: 'Braids & Attachments',
      matchScoreNote: '2.25" Jawline Harmony · Low Tension',
    },
    {
      id: 'rec-w-bob',
      name: '13x4 Bone Straight Bob Wig',
      priceNgn: 25000,
      priceLabel: '₦25,000 install',
      durationLabel: '1.5 hrs',
      reason: `HD melted hairline angled to graze the jaw for ${faceShape.toLowerCase()} proportions.`,
      styleTag: '13x4 Bone Straight Bob Wig',
      shopCategory: 'Human Hair Wigs',
      matchScoreNote: 'Precision Collarbone Frame',
    },
    {
      id: 'rec-w-cornrows',
      name: 'Sleek All-Back Cornrows',
      priceNgn: 10000,
      priceLabel: '₦10,000',
      durationLabel: '1 hr',
      reason: `Clean geometric stitch lines that lift the brow and protect natural edges under wigs or solo.`,
      styleTag: 'Sleek All-Back Cornrows',
      shopCategory: 'Edge & Hair Care',
      matchScoreNote: 'Zero-Bulk Protective Base',
    },
  ];

  const menBase: StyleRecommendation[] = [
    {
      id: 'rec-m-taper',
      name: 'Low Taper Fade + Sponge Curls',
      priceNgn: 4000,
      priceLabel: '₦4,000',
      durationLabel: '35 mins',
      reason: `Preserves C-cup fullness around ${faceShape.toLowerCase()} temples with defined natural coil texture on top.`,
      styleTag: 'Low Taper Fade + Sponge Curls',
      shopCategory: "Men's Fade & Beard Gear",
      matchScoreNote: 'Natural Hairline Preservation',
    },
    {
      id: 'rec-m-skin',
      name: 'High Skin Fade + Full Beard Sculpt',
      priceNgn: 6500,
      priceLabel: '₦6,500',
      durationLabel: '45 mins',
      reason: `Graduated foil fade and straight-razor cheek lines built to sharpen ${faceShape.toLowerCase()} jaw geometry.`,
      styleTag: 'High Skin Fade + Full Beard Sculpt',
      shopCategory: "Men's Fade & Beard Gear",
      matchScoreNote: '2.25" Jaw Contour Alignment',
    },
    {
      id: 'rec-m-locs',
      name: 'Neat Dreadlock Retwist',
      priceNgn: 12000,
      priceLabel: '₦12,000',
      durationLabel: '1 hr 15m',
      reason: `Crisp palm-rolled sections with residue-free botanical lock wax and tapered nape cleanup.`,
      styleTag: 'Neat Dreadlock Retwist',
      shopCategory: 'Edge & Hair Care',
      matchScoreNote: 'Clean Parting Grid',
    },
  ];

  const baseList = gender === 'women' ? womenBase : menBase;

  // Reorder subtly by Hair Goal so the #1 card aligns with goal while keeping all 3 recommended styles
  const reordered = [...baseList];
  if (hairGoal === 'Sharp/Executive') {
    if (gender === 'women') {
      // Bob wig first for executive polish
      reordered.splice(0, 3, baseList[1], baseList[0], baseList[2]);
    } else {
      // High Skin Fade + Full Beard Sculpt first
      reordered.splice(0, 3, baseList[1], baseList[0], baseList[2]);
    }
  } else if (hairGoal === 'Low Maintenance') {
    if (gender === 'women') {
      // Sleek All-Back Cornrows first
      reordered.splice(0, 3, baseList[2], baseList[0], baseList[1]);
    }
  }

  return {
    gender,
    faceShape,
    hairGoal,
    source: 'manual',
    proportionRuleSummary,
    hairlineGuidance,
    recommendations: reordered,
  };
}

export function computeResizedDimensions(
  srcWidth: number,
  srcHeight: number,
  maxWidth = 1024
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(srcWidth));
  const safeH = Math.max(1, Math.round(srcHeight));
  if (safeW <= maxWidth) {
    return { width: safeW, height: safeH };
  }
  const scale = maxWidth / safeW;
  return {
    width: maxWidth,
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

export function mapVisionResponseToAnalysis(
  vision: VisionAnalysisResponse,
  gender: Gender,
  hairGoal: HairGoal
): FaceAnalysisResult {
  return {
    gender,
    faceShape: vision.faceShape,
    hairGoal,
    confidence: Math.max(1, Math.min(100, Math.round(vision.confidence))),
    source: 'gemini',
    proportionRuleSummary: vision.proportionSummary,
    hairlineGuidance: `${GOAL_TAILORING[hairGoal]} Calibrated live via Gemini Vision Hair Theory.`,
    recommendations: vision.recommendedStyles.slice(0, 3).map((rec, index) => ({
      id: `vision-rec-${index}-${Date.now()}`,
      name: rec.name,
      priceNgn: rec.estimatedPriceNGN,
      priceLabel: formatNaira(rec.estimatedPriceNGN),
      durationLabel: rec.durationLabel,
      reason: rec.whyItFits,
      styleTag: rec.mapFilterTag,
      shopCategory: rec.shopCategory,
      matchScoreNote: `${vision.faceShape} AI Match`,
    })),
  };
}

export function filterLocations(
  locations: ShopLocation[],
  filter: MapFilter,
  styleFilterTag: string | null
): ShopLocation[] {
  let list = [...locations];

  if (styleFilterTag) {
    const normalized = styleFilterTag.toLowerCase();
    const matched = list.filter((shop) =>
      shop.verifiedStyles.some((tag) => tag.toLowerCase().includes(normalized))
    );
    if (matched.length > 0) {
      list = matched;
    }
  }

  switch (filter) {
    case "Men's Barber":
      list = list.filter((s) => s.category === 'men');
      break;
    case "Women's Hair":
      list = list.filter((s) => s.category === 'women');
      break;
    case 'Open Now':
      list = list.filter((s) => s.openNow);
      break;
    case 'Under 2km':
      list = list.filter((s) => s.distanceKm < 2);
      break;
    case 'Shortest Wait':
      list.sort((a, b) => a.waitMinutes - b.waitMinutes);
      return list;
    case 'All':
    default:
      break;
  }

  // Keep sponsored pins surfaced near top when not explicitly wait-sorted
  return list.sort((a, b) => {
    if (Boolean(a.sponsored) !== Boolean(b.sponsored)) {
      return a.sponsored ? -1 : 1;
    }
    return a.distanceKm - b.distanceKm;
  });
}

export function calculateCheckoutTotals(
  servicePriceNgn: number,
  depositAmountNgn: number,
  selectedAddOns: AddOnItem[]
): {
  servicePriceNgn: number;
  addOnsTotalNgn: number;
  totalNgn: number;
  depositDueTodayNgn: number;
  balanceDueInChairNgn: number;
} {
  const addOnsTotalNgn = selectedAddOns.reduce((sum, item) => sum + item.priceNgn, 0);
  const totalNgn = servicePriceNgn + addOnsTotalNgn;
  // Deposit locks the service slot + full retail add-ons reserved for pickup in chair
  const depositDueTodayNgn = Math.min(totalNgn, depositAmountNgn + addOnsTotalNgn);
  const balanceDueInChairNgn = Math.max(0, totalNgn - depositDueTodayNgn);
  return {
    servicePriceNgn,
    addOnsTotalNgn,
    totalNgn,
    depositDueTodayNgn,
    balanceDueInChairNgn,
  };
}

export function calculateCommissionSplit(
  grossAmountNgn: number,
  stylistPct: number,
  platformPct = 2
): {
  shopOwnerPct: number;
  stylistPct: number;
  platformPct: number;
  shopOwnerNgn: number;
  stylistNgn: number;
  platformNgn: number;
} {
  const clampedStylistPct = Math.max(10, Math.min(70, Math.round(stylistPct)));
  const clampedPlatformPct = Math.max(0, Math.min(10, Math.round(platformPct)));
  const shopOwnerPct = Math.max(0, 100 - clampedStylistPct - clampedPlatformPct);

  const stylistNgn = Math.round((grossAmountNgn * clampedStylistPct) / 100);
  const platformNgn = Math.round((grossAmountNgn * clampedPlatformPct) / 100);
  const shopOwnerNgn = grossAmountNgn - stylistNgn - platformNgn;

  return {
    shopOwnerPct,
    stylistPct: clampedStylistPct,
    platformPct: clampedPlatformPct,
    shopOwnerNgn,
    stylistNgn,
    platformNgn,
  };
}

export function matchSponsoredAdForScan(
  campaigns: AdCampaign[],
  gender: Gender,
  faceShape: FaceShape
): AdCampaign | null {
  const activeScanAds = campaigns.filter(
    (c) => c.active && c.placement === 'Inside AI Scan Result'
  );
  if (activeScanAds.length === 0) return null;

  const exactMatch = activeScanAds.find(
    (c) =>
      c.targetGender === gender &&
      c.trigger.toLowerCase().includes(faceShape.toLowerCase())
  );
  if (exactMatch) return exactMatch;

  const genderMatch = activeScanAds.find((c) => c.targetGender === gender);
  return genderMatch ?? activeScanAds[0];
}

export function matchSponsoredAdsForShop(campaigns: AdCampaign[]): AdCampaign[] {
  return campaigns.filter((c) => c.active && c.placement === 'Top of Shop');
}

export function buildGoogleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

export function buildWhatsAppShareUrl(ticket: BookingTicket): string {
  const lines = [
    `GroomOS Confirmed Slot: ${ticket.queueCode}`,
    `Studio: ${ticket.shopName} (${ticket.district}, Abuja)`,
    `Service: ${ticket.serviceName}`,
    ticket.addOnNames.length > 0 ? `Add-ons: ${ticket.addOnNames.join(', ')}` : null,
    `Deposit Locked: ${formatNaira(ticket.depositPaidNgn)}`,
    `Balance in Chair: ${formatNaira(ticket.balanceDueNgn)}`,
    `Booked: ${new Date(ticket.createdAtIso).toLocaleString('en-NG')}`,
  ]
    .filter(Boolean)
    .join('\n');
  return `https://wa.me/?text=${encodeURIComponent(lines)}`;
}

export function clampComparisonPercent(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(5, Math.min(95, Math.round(value)));
}

export function getVerdictBadgeTone(verdict: StyleFitVerdict): {
  bg: string;
  text: string;
  border: string;
} {
  switch (verdict) {
    case 'Great Match':
      return {
        bg: 'bg-[#059669]/10',
        text: 'text-[#059669]',
        border: 'border-[#059669]/30',
      };
    case 'Good with Tweaks':
      return {
        bg: 'bg-[#D97706]/10',
        text: 'text-[#D97706]',
        border: 'border-[#D97706]/30',
      };
    case 'Consider an Alternative':
    default:
      return {
        bg: 'bg-[#F4F4F5]',
        text: 'text-[#09090B]',
        border: 'border-[#E4E4E7]',
      };
  }
}

export function buildTryOnWhatsAppUrl(
  styleName: string,
  fit: StyleFitAndCareResponse
): string {
  const lines = [
    `GroomOS Style Try-On: ${styleName}`,
    `Match Score: ${fit.matchScore}/100 (${fit.verdict})`,
    `Stylist Note: ${fit.whyAndSuggestions}`,
    `Expected Lifespan: ${fit.hairCareRoutine.expectedLifespan}`,
    `Daily Care: ${fit.hairCareRoutine.daily}`,
  ].join('\n');
  return `https://wa.me/?text=${encodeURIComponent(lines)}`;
}
