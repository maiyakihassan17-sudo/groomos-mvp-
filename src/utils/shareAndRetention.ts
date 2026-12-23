import type {
  BarberReceiptPayload,
  BonusStyleOption,
  CommitmentTier,
  FaceShape,
  Gender,
  GrowOutCheckpoint,
  RankedSalonMatch,
  ShopLocation,
  TouchUpReminder,
  VerifiedLookExample,
} from '../types/groomos.ts';
import { formatDurationMinutes, formatNaira } from './formatters.ts';

export function assignCommitmentTier(index: number, isTarget: boolean): CommitmentTier {
  if (isTarget || index === 0) return 'Safe Upgrade';
  if (index === 1) return 'Fresh Reset';
  return 'Bold Shift';
}

export function formatSourceBadgeLabel(source: 'gemini' | 'manual'): 'Vision Scan' | 'Manual Override' {
  return source === 'gemini' ? 'Vision Scan' : 'Manual Override';
}

export function buildGrowOutTimeline(styleName: string, gender: Gender): GrowOutCheckpoint[] {
  const lower = styleName.toLowerCase();

  if (lower.includes('fade') || lower.includes('taper') || lower.includes('beard')) {
    return [
      {
        phase: 'Day 1 · Fresh',
        timingLabel: 'Days 1–4',
        tip: 'Keep lineup dry for 2 hr post-cut and mist lightly before applying sponge or curl cream.',
      },
      {
        phase: 'Week 2 · Edge-Up',
        timingLabel: 'Day 10–14',
        tip: 'Temple taper softens and sideburn blend grows in—book a quick 20 min line-up to stay crisp.',
      },
      {
        phase: 'Harmattan & Humidity',
        timingLabel: 'Abuja Climate',
        tip: 'Use 2 drops of lightweight scalp/beard oil in harmattan dust; wear a silk durag at night.',
      },
    ];
  }

  if (lower.includes('loc') || lower.includes('retwist') || lower.includes('twist')) {
    return [
      {
        phase: 'Day 1 · Fresh',
        timingLabel: 'Days 1–5',
        tip: 'Let root gel set completely under a breathable wrap; avoid tight high ponytails.',
      },
      {
        phase: 'Week 2–3 · Mid-Cycle',
        timingLabel: 'Day 14–21',
        tip: 'Light scalp cleanse with diluted shampoo and a quick temple tidy keep parts neat without tension.',
      },
      {
        phase: 'Harmattan & Humidity',
        timingLabel: 'Abuja Climate',
        tip: 'Spritz rosewater mist every 2 days against dry harmattan air; satin bonnet prevents frizz.',
      },
    ];
  }

  if (lower.includes('bob') || lower.includes('wig') || lower.includes('lace')) {
    return [
      {
        phase: 'Day 1 · Fresh',
        timingLabel: 'Days 1–4',
        tip: 'Press hairline with an HD melt band for 10 min each morning to lock down humidity lift.',
      },
      {
        phase: 'Week 2 · Edge Refresh',
        timingLabel: 'Day 12–16',
        tip: 'Re-cleanse the front lace perimeter gently and re-lay baby hairs—avoid heavy oil near the glue.',
      },
      {
        phase: 'Harmattan & Humidity',
        timingLabel: 'Abuja Climate',
        tip: 'Brush ends upward with light anti-humidity serum and store flat or wrapped in a satin scarf.',
      },
    ];
  }

  if (lower.includes('cornrow') || lower.includes('stitch')) {
    return [
      {
        phase: 'Day 1 · Fresh',
        timingLabel: 'Days 1–4',
        tip: 'Keep outer temple rows tension-free and sleep in a snug silk wrap to hold stitch clarity.',
      },
      {
        phase: 'Week 2 · Refresh',
        timingLabel: 'Day 10–14',
        tip: 'Wipe parts gently with damp cotton and touch up the front hairline with light mousse.',
      },
      {
        phase: 'Harmattan & Humidity',
        timingLabel: 'Abuja Climate',
        tip: 'Light tea tree oil along parts prevents flaking during Abuja dry spells.',
      },
    ];
  }

  if (gender === 'women') {
    return [
      {
        phase: 'Day 1 · Fresh',
        timingLabel: 'Days 1–5',
        tip: 'Let knotless parts settle tension-free; finger-separate boho tendrils with light mousse.',
      },
      {
        phase: 'Week 2–3 · Mid-Cycle',
        timingLabel: 'Day 14–21',
        tip: 'Cleanse scalp bi-weekly with diluted shampoo and re-dip frizzy ends with cool mousse set.',
      },
      {
        phase: 'Harmattan & Humidity',
        timingLabel: 'Abuja Climate',
        tip: 'Seal scalp moisture lightly against harmattan dust and sleep in a double-lined satin bonnet.',
      },
    ];
  }

  return [
    {
      phase: 'Day 1 · Fresh',
      timingLabel: 'Days 1–4',
      tip: 'Brush with the grain daily and lock lines down overnight with a silk durag.',
    },
    {
      phase: 'Week 2 · Edge-Up',
      timingLabel: 'Day 12–14',
      tip: 'Schedule a quick shape-up before side growth blurs your hairline angle.',
    },
    {
      phase: 'Harmattan & Humidity',
      timingLabel: 'Abuja Climate',
      tip: 'Hydrate scalp lightly every other day to beat harmattan dryness and itch.',
    },
  ];
}

export function getDefaultTouchUpCadence(
  styleName: string,
  gender: Gender
): { days: number; label: string } {
  const lower = styleName.toLowerCase();
  if (lower.includes('fade') || lower.includes('taper') || lower.includes('beard')) {
    return { days: 14, label: '14-day line-up' };
  }
  if (lower.includes('cornrow') || lower.includes('stitch')) {
    return { days: 14, label: '14-day edge refresh' };
  }
  if (lower.includes('loc') || lower.includes('retwist') || lower.includes('twist')) {
    return { days: 21, label: '21-day retwist' };
  }
  if (lower.includes('bob') || lower.includes('wig')) {
    return { days: 21, label: '21-day lace refresh' };
  }
  if (lower.includes('knotless') || lower.includes('braid')) {
    return { days: 35, label: '35-day braid refresh' };
  }
  return gender === 'men'
    ? { days: 14, label: '14-day line-up' }
    : { days: 21, label: '21-day refresh' };
}

export function computeTouchUpReminder(
  params: {
    styleName: string;
    shopId: string;
    shopName: string;
    serviceId: string;
    chairId?: string;
    chairLabel?: string;
    gender: Gender;
  },
  baseDate = new Date()
): TouchUpReminder {
  const cadence = getDefaultTouchUpCadence(params.styleName, params.gender);
  const due = new Date(baseDate.getTime() + cadence.days * 24 * 60 * 60 * 1000);
  const dueDateLabel = due.toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return {
    id: `rem-${params.shopId}-${params.serviceId}-${cadence.days}`,
    styleName: params.styleName,
    shopId: params.shopId,
    shopName: params.shopName,
    serviceId: params.serviceId,
    chairId: params.chairId,
    chairLabel: params.chairLabel,
    cadenceDays: cadence.days,
    cadenceLabel: cadence.label,
    dueDateIso: due.toISOString(),
    dueDateLabel,
  };
}

export function buildBarberReceiptData(params: {
  option: BonusStyleOption;
  commitmentTier: CommitmentTier;
  faceShape: FaceShape;
  gender: Gender;
  closestSalon?: RankedSalonMatch;
  now?: Date;
}): BarberReceiptPayload {
  const { option, commitmentTier, faceShape, gender, closestSalon } = params;
  const now = params.now ?? new Date();
  const basePrice = closestSalon?.startingPriceNgn ?? option.estimatedPriceNgn ?? (gender === 'men' ? 4000 : 25000);
  const highPrice = Math.round((basePrice * 1.2) / 500) * 500;
  const timeline = buildGrowOutTimeline(option.name, gender);

  return {
    styleName: option.name,
    commitmentTier,
    faceShape,
    faceShapeSourceLabel: formatSourceBadgeLabel(option.faceShapeSource),
    guardOrPartingNote: option.fitAndCare.whyAndSuggestions,
    weekOneNote: timeline[0].tip,
    weekThreeNote: timeline[1].tip,
    priceRangeLabel: `${formatNaira(basePrice)} – ${formatNaira(highPrice)}`,
    closestStudioLabel: closestSalon ? closestSalon.shop.name : 'Verified Abuja Studio',
    closestStudioDistrict: closestSalon ? closestSalon.shop.district : 'Wuse II',
    travelLabel: closestSalon
      ? `${closestSalon.distanceKm.toFixed(1)} km · ${closestSalon.travelMin} min`
      : 'Abuja hub',
    expectedLifespan: option.fitAndCare.hairCareRoutine.expectedLifespan,
    createdDateLabel: now.toLocaleDateString('en-NG', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }),
  };
}

export function buildBarberReceiptShareText(receipt: BarberReceiptPayload): string {
  return [
    `GroomOS Barber Receipt · ${receipt.commitmentTier}`,
    `Style: ${receipt.styleName}`,
    `Face Shape: ${receipt.faceShape} (${receipt.faceShapeSourceLabel})`,
    `Stylist Note: ${receipt.guardOrPartingNote}`,
    `Day 1–5: ${receipt.weekOneNote}`,
    `Week 2–3: ${receipt.weekThreeNote}`,
    `Estimated Abuja Price: ${receipt.priceRangeLabel}`,
    `Closest Studio: ${receipt.closestStudioLabel} (${receipt.closestStudioDistrict} · ${receipt.travelLabel})`,
    `Lifespan: ${receipt.expectedLifespan}`,
  ].join('\n');
}

export function buildBarberReceiptWhatsAppUrl(receipt: BarberReceiptPayload): string {
  return `https://wa.me/?text=${encodeURIComponent(buildBarberReceiptShareText(receipt))}`;
}

export function buildAskFriendShareText(
  options: BonusStyleOption[],
  faceShape: FaceShape,
  source: 'gemini' | 'manual'
): string {
  const sourceLabel = formatSourceBadgeLabel(source);
  const lines = options.slice(0, 3).map((opt, idx) => {
    const tier = assignCommitmentTier(idx, opt.isTarget);
    const price = opt.estimatedPriceNgn ? ` · ${formatNaira(opt.estimatedPriceNgn)}` : '';
    return `${idx + 1}. [${tier}] ${opt.name}${price} — ${opt.whyItFits}`;
  });
  return [
    `Help me pick my next Abuja look (${faceShape} face · ${sourceLabel})`,
    '',
    ...lines,
    '',
    'Reply 1, 2, or 3 with your vote.',
  ].join('\n');
}

export function buildAskFriendWhatsAppUrl(
  options: BonusStyleOption[],
  faceShape: FaceShape,
  source: 'gemini' | 'manual'
): string {
  return `https://wa.me/?text=${encodeURIComponent(
    buildAskFriendShareText(options, faceShape, source)
  )}`;
}

export function buildVerifiedLookExamples(
  gender: Gender,
  locations: ShopLocation[]
): VerifiedLookExample[] {
  const womenAssets = [
    {
      id: 'vl-w-1',
      styleName: 'Waist-Length Boho Knotless',
      image: '/src/assets/images/preset_waist_boho_knotless_1797479639945.jpg',
      fallbackShopId: 'shop-zainab-braids',
      faceShapeTag: 'Oval · Round',
    },
    {
      id: 'vl-w-2',
      styleName: '13x4 Bone Straight Bob Wig',
      image: '/src/assets/images/preset_sleek_bob_wig_1797479640771.jpg',
      fallbackShopId: 'shop-bella-natural',
      faceShapeTag: 'Oval · Heart',
    },
    {
      id: 'vl-w-3',
      styleName: 'Sleek All-Back Cornrows',
      image: '/src/assets/images/sample_woman_face_1797477511102.jpg',
      fallbackShopId: 'shop-zainab-braids',
      faceShapeTag: 'Square · Oval',
    },
  ];

  const menAssets = [
    {
      id: 'vl-m-1',
      styleName: 'Low Taper Fade + Sponge Curls',
      image: '/src/assets/images/preset_low_taper_curls_1797479626440.jpg',
      fallbackShopId: 'shop-crown-barbers',
      faceShapeTag: 'Oval · Round',
    },
    {
      id: 'vl-m-2',
      styleName: 'High Skin Fade + Full Beard Sculpt',
      image: '/src/assets/images/preset_high_skin_fade_1797479625339.jpg',
      fallbackShopId: 'shop-garki-blades',
      faceShapeTag: 'Square · Diamond',
    },
    {
      id: 'vl-m-3',
      styleName: 'Neat Dreadlock Retwist',
      image: '/src/assets/images/sample_man_face_1797477510688.jpg',
      fallbackShopId: 'shop-utako-locs',
      faceShapeTag: 'Oblong · Square',
    },
  ];

  const sourceList = gender === 'women' ? womenAssets : menAssets;

  return sourceList.map((item) => {
    const shop =
      locations.find((s) => s.id === item.fallbackShopId) ??
      locations.find((s) => s.category === gender) ??
      locations[0];
    const srv =
      shop.services.find((sv) =>
        sv.name.toLowerCase().includes(item.styleName.split(' ')[0].toLowerCase())
      ) ?? shop.services[0];

    return {
      id: item.id,
      styleName: srv.name,
      studioName: shop.name,
      shopId: shop.id,
      serviceId: srv.id,
      district: shop.district,
      priceNgn: srv.priceNgn,
      durationLabel: formatDurationMinutes(srv.durationMin),
      image: item.image,
      faceShapeTag: item.faceShapeTag,
    };
  });
}
