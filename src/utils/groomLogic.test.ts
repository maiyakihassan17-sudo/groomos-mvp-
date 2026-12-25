import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeFaceAndGoal,
  buildGoogleMapsUrl,
  buildTryOnWhatsAppUrl,
  buildWhatsAppShareUrl,
  calculateCheckoutTotals,
  calculateCommissionSplit,
  clampComparisonPercent,
  computeResizedDimensions,
  filterLocations,
  formatNaira,
  getVerdictBadgeTone,
  mapVisionResponseToAnalysis,
  matchSponsoredAdForScan,
} from './groomLogic';
import {
  formatBadgeCount,
  formatDurationLabel,
  formatDurationMinutes,
  formatPercent,
  formatStepIndex,
  hasJpegExifSegment,
  sanitizeConsumerMessage,
} from './formatters';
import {
  IdempotencyStore,
  OptimisticSlotLedger,
  SlidingWindowLimiter,
  computeAuthoritativeBagTotals,
} from './serverGuards';
import {
  buildBonusFaceShapeStyles,
  estimateTravelMinutes,
  haversineDistanceKm,
  rankSalonsForStyle,
  resolveUserAreaByText,
} from './locationLogic';
import { ABUJA_LOCATIONS, INITIAL_AD_CAMPAIGNS, SHOP_PRODUCTS } from '../data/seedData';

test('formatNaira formats Nigerian Naira cleanly with comma grouping', () => {
  assert.equal(formatNaira(35000), '₦35,000');
  assert.equal(formatNaira(700), '₦700');
  assert.equal(formatNaira(0), '₦0');
});

test('formatter helpers standardize units, numerals, badges, and strip tech leaks', () => {
  assert.equal(formatDurationMinutes(45), '45 min');
  assert.equal(formatDurationMinutes(60), '1 hr');
  assert.equal(formatDurationMinutes(90), '1 hr 30 min');
  assert.equal(formatDurationMinutes(210), '3 hr 30 min');

  assert.equal(formatDurationLabel('3.5 hrs'), '3 hr 30 min');
  assert.equal(formatDurationLabel('35 mins'), '35 min');
  assert.equal(formatDurationLabel('5m wait'), '5 min wait');
  assert.equal(formatDurationLabel('1 hr 15m'), '1 hr 15 min');

  assert.equal(formatPercent(94.6), '95%');
  assert.equal(formatPercent(120), '100%');
  assert.equal(formatStepIndex(0), '01');
  assert.equal(formatStepIndex(9), '10');
  assert.equal(formatBadgeCount(0), '');
  assert.equal(formatBadgeCount(3), '3');
  assert.equal(formatBadgeCount(120), '99+');

  const safeMsg = sanitizeConsumerMessage(
    '429 Rate limit exceeded for model gemini-nano-banana-3 on Free Tier',
    'Try-on preview is temporarily unavailable.'
  );
  assert.equal(safeMsg, 'Try-on preview is temporarily unavailable.');

  const secretsMsg = sanitizeConsumerMessage(
    'Please add your API key in Settings > Secrets',
    'Service unavailable.'
  );
  assert.equal(secretsMsg, 'Service unavailable.');

  assert.equal(
    sanitizeConsumerMessage('Please upload a clearer front-facing photo.', 'Fallback'),
    'Please upload a clearer front-facing photo.'
  );
});

test('hasJpegExifSegment detects APP1 EXIF marker and confirms clean stripped output', () => {
  const withExif = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0xff, 0xda]);
  const cleanJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xda]);
  assert.equal(hasJpegExifSegment(withExif), true);
  assert.equal(hasJpegExifSegment(cleanJpeg), false);
});

test('serverGuards enforce rate limiting, idempotency, optimistic slot locking, and authoritative totals', () => {
  const limiter = new SlidingWindowLimiter(2, 1000);
  assert.equal(limiter.check('u1', 100).allowed, true);
  assert.equal(limiter.check('u1', 200).allowed, true);
  const blocked = limiter.check('u1', 300);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
  assert.equal(limiter.check('u1', 1200).allowed, true);

  const idem = new IdempotencyStore<{ ok: boolean }>(1000);
  idem.set('key-1', { ok: true }, 100);
  assert.deepEqual(idem.get('key-1', 500), { ok: true });
  assert.equal(idem.get('key-1', 1500), null);

  const ledger = new OptimisticSlotLedger();
  assert.equal(ledger.getVersion('shop:srv'), 1);
  const firstCommit = ledger.tryCommit('shop:srv', 1);
  assert.deepEqual(firstCommit, { ok: true, currentVersion: 2 });
  const staleCommit = ledger.tryCommit('shop:srv', 1);
  assert.deepEqual(staleCommit, { ok: false, currentVersion: 2 });

  const catalog = new Map(SHOP_PRODUCTS.map((p) => [p.id, p]));
  const sample = SHOP_PRODUCTS[0];
  const bag = computeAuthoritativeBagTotals([{ productId: sample.id, quantity: 1 }], catalog);
  assert.ok(bag);
  assert.equal(bag.subtotalNgn, sample.priceNgn);
  assert.equal(bag.deliveryNgn, sample.priceNgn >= 50000 ? 0 : 1500);
  assert.equal(bag.totalNgn, bag.subtotalNgn + bag.deliveryNgn);
  assert.equal(computeAuthoritativeBagTotals([{ productId: 'missing', quantity: 1 }], catalog), null);
});

test('analyzeFaceAndGoal returns 3 tailored recommendations for both women and men including Oblong', () => {
  const women = analyzeFaceAndGoal('women', 'Oval', 'Protective/Long');
  assert.equal(women.recommendations.length, 3);
  assert.equal(women.recommendations[0].name, 'Waist-Length Boho Knotless');
  assert.equal(women.recommendations[0].priceNgn, 35000);
  assert.equal(women.recommendations[0].durationLabel, '3 hr 30 min');
  assert.equal(women.source, 'manual');

  const men = analyzeFaceAndGoal('men', 'Square', 'Sharp/Executive');
  assert.equal(men.recommendations.length, 3);
  assert.equal(men.recommendations[0].name, 'High Skin Fade + Full Beard Sculpt');
  assert.equal(men.recommendations[0].priceNgn, 6500);

  const oblong = analyzeFaceAndGoal('women', 'Oblong', 'Low Maintenance');
  assert.equal(oblong.faceShape, 'Oblong');
  assert.equal(oblong.recommendations.length, 3);
});

test('computeResizedDimensions scales oversized photos down to maxWidth=1024 preserving aspect ratio', () => {
  assert.deepEqual(computeResizedDimensions(2048, 1536, 1024), { width: 1024, height: 768 });
  assert.deepEqual(computeResizedDimensions(800, 600, 1024), { width: 800, height: 600 });
});

test('mapVisionResponseToAnalysis converts Gemini Vision JSON into UI FaceAnalysisResult', () => {
  const mapped = mapVisionResponseToAnalysis(
    {
      faceShape: 'Diamond',
      confidence: 93.4,
      proportionSummary: 'High cheekbones with balanced 2.25-inch jaw clearance.',
      recommendedStyles: [
        {
          name: '13x4 Bone Straight Bob Wig',
          whyItFits: 'Frames your cheekbones without hiding jawline taper.',
          estimatedPriceNGN: 25000,
          durationLabel: '1.5 hrs',
          mapFilterTag: '13x4 Bone Straight Bob Wig',
          shopCategory: 'Human Hair Wigs',
        },
        {
          name: 'Waist-Length Boho Knotless',
          whyItFits: 'Adds soft width around the chin.',
          estimatedPriceNGN: 35000,
          durationLabel: '3.5 hrs',
          mapFilterTag: 'Waist-Length Boho Knotless',
          shopCategory: 'Braids & Attachments',
        },
        {
          name: 'Sleek All-Back Cornrows',
          whyItFits: 'Highlights cheekbone symmetry cleanly.',
          estimatedPriceNGN: 10000,
          durationLabel: '1 hr',
          mapFilterTag: 'Sleek All-Back Cornrows',
          shopCategory: 'Edge & Hair Care',
        },
      ],
    },
    'women',
    'Sharp/Executive'
  );

  assert.equal(mapped.source, 'gemini');
  assert.equal(mapped.confidence, 93);
  assert.equal(mapped.faceShape, 'Diamond');
  assert.equal(mapped.recommendations.length, 3);
  assert.equal(mapped.recommendations[0].priceLabel, '₦25,000');
  assert.equal(mapped.recommendations[0].durationLabel, '1 hr 30 min');
  assert.equal(mapped.recommendations[1].durationLabel, '3 hr 30 min');
  assert.equal(mapped.recommendations[0].styleTag, '13x4 Bone Straight Bob Wig');
});

test('filterLocations filters by category, distance, shortest wait, and style tag', () => {
  const menOnly = filterLocations(ABUJA_LOCATIONS, "Men's Barber", null);
  assert.ok(menOnly.every((s) => s.category === 'men'));
  assert.equal(menOnly.length, 3);

  const under2km = filterLocations(ABUJA_LOCATIONS, 'Under 2km', null);
  assert.ok(under2km.every((s) => s.distanceKm < 2));

  const shortestWait = filterLocations(ABUJA_LOCATIONS, 'Shortest Wait', null);
  assert.equal(shortestWait[0].id, 'shop-haus-fade');
  assert.equal(shortestWait[0].waitMinutes, 5);

  const bohoTagged = filterLocations(ABUJA_LOCATIONS, 'All', 'Waist-Length Boho Knotless');
  assert.ok(bohoTagged.length >= 2);
  assert.ok(bohoTagged.some((s) => s.name === 'Zainab Luxe Braids'));
});

test('calculateCheckoutTotals splits deposit due today and chair balance accurately', () => {
  const totals = calculateCheckoutTotals(35000, 10000, [
    { id: 'a1', name: 'Edge Control', priceNgn: 3500, categoryHint: 'Edge' },
  ]);
  assert.equal(totals.totalNgn, 38500);
  assert.equal(totals.depositDueTodayNgn, 13500);
  assert.equal(totals.balanceDueInChairNgn, 25000);
});

test('calculateCommissionSplit enforces exact sum conservation (60% / 38% / 2%)', () => {
  const split = calculateCommissionSplit(35000, 38, 2);
  assert.equal(split.shopOwnerPct, 60);
  assert.equal(split.stylistPct, 38);
  assert.equal(split.platformPct, 2);
  assert.equal(split.shopOwnerNgn, 21000);
  assert.equal(split.stylistNgn, 13300);
  assert.equal(split.platformNgn, 700);
  assert.equal(split.shopOwnerNgn + split.stylistNgn + split.platformNgn, 35000);
});

test('matchSponsoredAdForScan returns active gender-matched ad and respects paused ads', () => {
  const adWomen = matchSponsoredAdForScan(INITIAL_AD_CAMPAIGNS, 'women', 'Oval');
  assert.equal(adWomen?.brandName, 'Darling Nigeria');

  const adMen = matchSponsoredAdForScan(INITIAL_AD_CAMPAIGNS, 'men', 'Square');
  assert.equal(adMen?.brandName, 'Crown Beard Co.');

  const paused = INITIAL_AD_CAMPAIGNS.map((c) =>
    c.id === 'ad-darling-braids' ? { ...c, active: false } : c
  );
  const afterPause = matchSponsoredAdForScan(paused, 'women', 'Oval');
  assert.notEqual(afterPause?.id, 'ad-darling-braids');
});

test('URL builders produce valid Google Maps and WhatsApp links', () => {
  const mapUrl = buildGoogleMapsUrl(9.0765, 7.4759);
  assert.equal(mapUrl, 'https://www.google.com/maps/dir/?api=1&destination=9.0765,7.4759');

  const waUrl = buildWhatsAppShareUrl({
    id: 'bk-1',
    queueCode: 'GRM-101',
    shopId: 'shop-zainab-braids',
    shopName: 'Zainab Luxe Braids',
    district: 'Maitama',
    serviceName: 'Waist-Length Boho Knotless',
    customerName: 'Amina',
    addOnNames: ['Edge Control'],
    totalNgn: 38500,
    depositPaidNgn: 13500,
    balanceDueNgn: 25000,
    virtualAccountNumber: '8094128830',
    bankName: 'Moniepoint MFB (Monnify)',
    createdAtIso: '2026-12-16T12:00:00.000Z',
    status: 'Confirmed',
  });
  assert.ok(waUrl.startsWith('https://wa.me/?text='));
  assert.ok(waUrl.includes('GRM-101'));
});

test('Try-On helpers clamp slider bounds, style verdicts, and build share URLs', () => {
  assert.equal(clampComparisonPercent(-10), 5);
  assert.equal(clampComparisonPercent(120), 95);
  assert.equal(clampComparisonPercent(47.6), 48);

  assert.ok(getVerdictBadgeTone('Great Match').text.includes('#059669'));
  assert.ok(getVerdictBadgeTone('Good with Tweaks').text.includes('#D97706'));
  assert.ok(getVerdictBadgeTone('Consider an Alternative').text.includes('#09090B'));

  const tryOnWa = buildTryOnWhatsAppUrl('Waist Boho Knotless', {
    matchScore: 91,
    verdict: 'Great Match',
    whyAndSuggestions: 'Request medium knotless parting with light curls.',
    hairCareRoutine: {
      daily: 'Mist scalp with rosewater.',
      nighttime: 'Wear a satin bonnet.',
      washAndRefresh: 'Diluted shampoo every 14 days.',
      expectedLifespan: '5–6 weeks',
    },
    recommendedProducts: [
      { name: 'Satin Bonnet', purpose: 'Reduces frizz', shopCategory: 'Edge & Hair Care' },
      { name: 'Mousse', purpose: 'Defines curls', shopCategory: 'Edge & Hair Care' },
      { name: 'Boho Pack', purpose: 'Matches blend', shopCategory: 'Braids & Attachments' },
    ],
  });
  assert.ok(tryOnWa.startsWith('https://wa.me/?text='));
  assert.ok(tryOnWa.includes('91%2F100'));
});

test('locationLogic ranks closest specialty salons accurately and builds 2 distinct bonus face-shape styles', () => {
  const dist = haversineDistanceKm(9.0765, 7.4759, 9.0882, 7.4934);
  assert.ok(dist > 1.5 && dist < 3.5);
  assert.ok(estimateTravelMinutes(dist) >= 4);

  const maitama = resolveUserAreaByText('maitama');
  assert.ok(maitama);
  assert.equal(maitama?.district, 'Maitama');

  const jabi = resolveUserAreaByText('Jabi');
  assert.ok(jabi);
  assert.equal(jabi?.district, 'Utako');

  const rankedMaitama = rankSalonsForStyle(
    ABUJA_LOCATIONS,
    'Waist-Length Boho Knotless',
    maitama!,
    2
  );
  assert.equal(rankedMaitama.length, 2);
  assert.equal(rankedMaitama[0].shop.name, 'Zainab Luxe Braids');
  assert.equal(rankedMaitama[0].isSpecialtyMatch, true);
  assert.equal(rankedMaitama[0].startingPriceNgn, 35000);

  const bonusWomenRound = buildBonusFaceShapeStyles(
    'Round',
    'women',
    'Waist Boho Knotless',
    'gemini'
  );
  assert.equal(bonusWomenRound.length, 2);
  assert.ok(
    bonusWomenRound.every((b) => !b.name.toLowerCase().includes('knotless'))
  );
  assert.ok(bonusWomenRound.every((b) => b.faceShapeSource === 'gemini'));

  const bonusMenSquare = buildBonusFaceShapeStyles(
    'Square',
    'men',
    'High Skin Fade + Full Beard Sculpt',
    'manual'
  );
  assert.equal(bonusMenSquare.length, 2);
  assert.ok(bonusMenSquare.every((b) => b.faceShapeSource === 'manual'));
  assert.ok(bonusMenSquare.every((b) => b.fitAndCare.recommendedProducts.length === 3));
});

test('shareAndRetention helpers build commitment tiers, Barber Receipt, Ask a Friend, grow-out timeline, reminders, and verified looks', async () => {
  const {
    assignCommitmentTier,
    buildAskFriendShareText,
    buildAskFriendWhatsAppUrl,
    buildBarberReceiptData,
    buildBarberReceiptWhatsAppUrl,
    buildGrowOutTimeline,
    buildVerifiedLookExamples,
    computeTouchUpReminder,
    getDefaultTouchUpCadence,
  } = await import('./shareAndRetention.ts');

  assert.equal(assignCommitmentTier(0, true), 'Safe Upgrade');
  assert.equal(assignCommitmentTier(1, false), 'Fresh Reset');
  assert.equal(assignCommitmentTier(2, false), 'Bold Shift');

  const fadeTimeline = buildGrowOutTimeline('Low Taper Fade + Sponge Curls', 'men');
  assert.equal(fadeTimeline.length, 3);
  assert.ok(fadeTimeline[2].phase.includes('Harmattan'));

  const braidsCadence = getDefaultTouchUpCadence('Waist-Length Boho Knotless', 'women');
  assert.equal(braidsCadence.days, 35);
  const fadeCadence = getDefaultTouchUpCadence('High Skin Fade', 'men');
  assert.equal(fadeCadence.days, 14);

  const rem = computeTouchUpReminder(
    {
      styleName: 'Low Taper Fade + Sponge Curls',
      shopId: 'shop-crown-barbers',
      shopName: 'Abuja Crown Barbershop',
      serviceId: 'srv-low-taper',
      gender: 'men',
    },
    new Date('2026-12-01T10:00:00.000Z')
  );
  assert.equal(rem.cadenceDays, 14);
  assert.ok(rem.dueDateIso.startsWith('2026-12-15'));

  const bonus = buildBonusFaceShapeStyles('Oval', 'women', 'Waist Boho Knotless', 'gemini');
  const receipt = buildBarberReceiptData({
    option: bonus[0],
    commitmentTier: 'Fresh Reset',
    faceShape: 'Oval',
    gender: 'women',
    now: new Date('2026-12-22T10:00:00.000Z'),
  });
  assert.equal(receipt.faceShapeSourceLabel, 'Vision Scan');
  assert.ok(receipt.priceRangeLabel.includes('₦'));
  assert.ok(buildBarberReceiptWhatsAppUrl(receipt).startsWith('https://wa.me/?text='));

  const askText = buildAskFriendShareText(bonus, 'Oval', 'manual');
  assert.ok(askText.includes('Manual Override'));
  assert.ok(askText.includes('Reply 1, 2, or 3'));
  assert.ok(buildAskFriendWhatsAppUrl(bonus, 'Oval', 'manual').startsWith('https://wa.me/?text='));

  const looksW = buildVerifiedLookExamples('women', ABUJA_LOCATIONS);
  assert.ok(looksW.length >= 3 && looksW.length <= 6);
  assert.ok(looksW.every((l) => l.shopId && l.serviceId && l.image.startsWith('/src/assets/images/')));
});

