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
import { ABUJA_LOCATIONS, INITIAL_AD_CAMPAIGNS } from '../data/seedData';

test('formatNaira formats Nigerian Naira cleanly with comma grouping', () => {
  assert.equal(formatNaira(35000), '₦35,000');
  assert.equal(formatNaira(700), '₦700');
  assert.equal(formatNaira(0), '₦0');
});

test('analyzeFaceAndGoal returns 3 tailored recommendations for both women and men including Oblong', () => {
  const women = analyzeFaceAndGoal('women', 'Oval', 'Protective/Long');
  assert.equal(women.recommendations.length, 3);
  assert.equal(women.recommendations[0].name, 'Waist-Length Boho Knotless');
  assert.equal(women.recommendations[0].priceNgn, 35000);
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
  assert.equal(adMen?.brandName, 'Abuja Beard Co.');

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
