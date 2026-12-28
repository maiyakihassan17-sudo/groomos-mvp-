import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStyleFitSpecCard,
  filterAndBackfillStylesForLane,
  filterCareKitsForLane,
  filterSalonsForLane,
  getCanonicalStylesForLane,
  isStyleAllowedInLane,
  laneToGender,
  laneToHairContext,
  resolveEffectiveGroomingLane,
} from './groomingLane.ts';
import { buildThreeCardStyleDeck } from './faceShapeStore.ts';
import { buildThreeCardDeck } from '../hooks/usePortraitScan.ts';
import { buildVerifiedLookExamples } from './shareAndRetention.ts';
import { ALL_PILOT_LOCATIONS, SHOP_PRODUCTS } from '../data/seedData.ts';
import type { FaceAnalysisResult, FaceShape, UserLocationContext } from '../types/groomos.ts';
import type { FaceShape as ClientFaceShape } from '../lib/scan-client.ts';

const ALL_FACE_SHAPES: FaceShape[] = ['Oval', 'Round', 'Square', 'Diamond', 'Heart', 'Oblong'];
const ALL_CLIENT_SHAPES: ClientFaceShape[] = [
  'oval',
  'round',
  'square',
  'diamond',
  'heart',
  'oblong',
];

const MASCULINE_POLLUTION_PATTERN =
  /\b(skin fade|taper fade|low taper|mid fade|high fade|drop fade|burst fade|temp fade|temple fade|bald fade|beard|mustache|goatee|stubble|sponge curl|buzz cut|buzz|quiff|line-up|lineup|line up|textured crop|crop fringe|360 waves|frohawk|barber cut)\b/i;

const FEMININE_EXPECTED_PATTERN =
  /(knotless|boho|silk press|bob|wig|cornrow|all-back|fulani|box braid|sew-in|weave|lace|frontal)/i;

const ABUJA_WUSE_II: UserLocationContext = {
  label: 'Wuse II, Abuja',
  city: 'Abuja',
  district: 'Wuse II',
  source: 'area',
  lat: 9.0765,
  lng: 7.4795,
};

describe('Female selfie routing → feminine styles without cross-gender pollution', () => {
  it('routes clear female selfies to feminine lane even over stale masculine defaults and percentage confidence', () => {
    const scenarios = [
      { registeredLane: 'masculine' as const, fallbackContext: 'men' as const, conf: 0.91 },
      { registeredLane: 'unisex' as const, fallbackContext: 'men' as const, conf: 0.85 },
      { registeredLane: null, fallbackContext: 'men' as const, conf: 94 }, // 0..100 percentage input
      { registeredLane: 'masculine' as const, fallbackContext: 'unisex' as const, conf: 0.65 }, // exact threshold
    ];

    for (const s of scenarios) {
      const resolved = resolveEffectiveGroomingLane({
        subjectPresentation: 'feminine',
        presentationConfidence: s.conf,
        facialHairDetected: false,
        registeredLane: s.registeredLane,
        fallbackContext: s.fallbackContext,
      });
      assert.equal(resolved, 'feminine');
      assert.equal(laneToGender(resolved), 'women');
      assert.equal(laneToHairContext(resolved), 'women');
    }
  });

  it('does not blindly force masculine when a female selfie has low presentation confidence', () => {
    const withFeminineProfile = resolveEffectiveGroomingLane({
      subjectPresentation: 'feminine',
      presentationConfidence: 0.48,
      facialHairDetected: false,
      registeredLane: 'feminine',
      fallbackContext: 'women',
    });
    assert.equal(withFeminineProfile, 'feminine');

    const withNoProfile = resolveEffectiveGroomingLane({
      subjectPresentation: 'ambiguous',
      presentationConfidence: 0.4,
      facialHairDetected: false,
      registeredLane: null,
      fallbackContext: 'unisex',
    });
    assert.equal(withNoProfile, 'unisex');
  });

  it('routes all 6 face shapes to knotless braids, silk presses, bobs, or cornrows with zero masculine leakage', () => {
    for (const shape of ALL_FACE_SHAPES) {
      const canonical = getCanonicalStylesForLane(shape, 'feminine');
      assert.equal(canonical.length, 3, `Expected 3 canonical styles for ${shape}`);
      assert.equal(new Set(canonical.map((c) => c.name.toLowerCase())).size, 3);
      for (const card of canonical) {
        assert.match(card.name, FEMININE_EXPECTED_PATTERN);
        assert.doesNotMatch(card.name, MASCULINE_POLLUTION_PATTERN);
        assert.doesNotMatch(card.styleTag, MASCULINE_POLLUTION_PATTERN);
        assert.notEqual(card.shopCategory, "Men's Fade & Beard Gear");
        assert.equal(isStyleAllowedInLane(`${card.name} ${card.styleTag}`, 'feminine'), true);
      }
    }

    for (const clientShape of ALL_CLIENT_SHAPES) {
      const hookDeck = buildThreeCardDeck({
        shape: clientShape,
        matchSource: 'vision_scan',
        groomingLane: 'feminine',
        savedIds: new Set(),
      });
      assert.equal(hookDeck.length, 3, `Expected 3 hook deck cards for ${clientShape}`);
      assert.equal(new Set(hookDeck.map((c) => c.title.toLowerCase())).size, 3);
      for (const card of hookDeck) {
        assert.match(card.title, FEMININE_EXPECTED_PATTERN);
        assert.doesNotMatch(card.title, MASCULINE_POLLUTION_PATTERN);
        assert.doesNotMatch(card.styleTag, MASCULINE_POLLUTION_PATTERN);
        assert.equal(isStyleAllowedInLane(`${card.title} ${card.styleTag}`, 'feminine'), true);
      }
    }

    // Verify iconic feminine styles explicitly appear across the preset catalog
    const allHookTitles = ALL_CLIENT_SHAPES.flatMap((shape) =>
      buildThreeCardDeck({
        shape,
        matchSource: 'vision_scan',
        groomingLane: 'feminine',
        savedIds: new Set(),
      }).map((c) => c.title)
    );
    assert.ok(allHookTitles.some((t) => /knotless/i.test(t)), 'Expected knotless braids in feminine presets');
    assert.ok(allHookTitles.some((t) => /silk press/i.test(t)), 'Expected silk press in feminine presets');
    assert.ok(allHookTitles.some((t) => /bob/i.test(t)), 'Expected bob style in feminine presets');
  });

  it('strips 100% polluted, tag-polluted, hybrid, and men-category AI outputs when routing female selfies', () => {
    const heavilyPollutedAi = [
      {
        name: 'High Skin Fade + Full Beard Sculpt',
        mapFilterTag: 'high-skin-fade',
        shopCategory: "Men's Fade & Beard Gear",
        estimatedPriceNGN: 6500,
      },
      {
        name: 'Low Taper Fade + Sponge Curls',
        mapFilterTag: 'low-taper',
        shopCategory: "Men's Fade & Beard Gear",
        estimatedPriceNGN: 4000,
      },
      {
        name: 'Classic Abuja Cut',
        mapFilterTag: 'Crisp Bald Fade Line Up',
        shopCategory: "Men's Fade & Beard Gear",
        estimatedPriceNGN: 4500,
      },
      {
        name: 'Knotless Braids + Beard Sculpt',
        mapFilterTag: 'knotless-beard',
        shopCategory: 'Braids & Attachments',
        estimatedPriceNGN: 28000,
      },
      {
        name: 'Executive Trim',
        mapFilterTag: 'clean-trim',
        shopCategory: "Men's Fade & Beard Gear",
        estimatedPriceNGN: 5000,
      },
      {
        name: 'Silk Press + Sleek Center Part',
        mapFilterTag: 'silk-press',
        shopCategory: 'Edge & Hair Care',
        estimatedPriceNGN: 18000,
      },
    ];

    const deck = filterAndBackfillStylesForLane(heavilyPollutedAi, 'Round', 'feminine');
    assert.equal(deck.length, 3);
    assert.equal(deck[0].name, 'Silk Press + Sleek Center Part');
    assert.equal(new Set(deck.map((d) => d.name.toLowerCase())).size, 3);

    for (const card of deck) {
      assert.match(card.name, FEMININE_EXPECTED_PATTERN);
      assert.doesNotMatch(card.name, MASCULINE_POLLUTION_PATTERN);
      assert.doesNotMatch(card.styleTag, MASCULINE_POLLUTION_PATTERN);
      assert.notEqual(card.shopCategory, "Men's Fade & Beard Gear");
    }
  });

  it('rejects hybrid cross-gender strings strictly in both lanes', () => {
    assert.equal(isStyleAllowedInLane('High Skin Fade + Knotless Braids', 'feminine'), false);
    assert.equal(isStyleAllowedInLane('Bob Wig + Beard Sculpt', 'feminine'), false);
    assert.equal(isStyleAllowedInLane('Silk Press + Stubble Line Up', 'feminine'), false);
    assert.equal(isStyleAllowedInLane('Low Taper Fade + Silk Press', 'masculine'), false);
    assert.equal(isStyleAllowedInLane('Waist-Length Boho Knotless', 'feminine'), true);
    assert.equal(isStyleAllowedInLane('Silk Press + Center Part', 'feminine'), true);
    assert.equal(isStyleAllowedInLane('13x4 Bone Straight Bob Wig', 'feminine'), true);
    assert.equal(isStyleAllowedInLane('Fulani Cornrows', 'feminine'), true);
    assert.equal(isStyleAllowedInLane('Box Braids', 'feminine'), true);
    assert.equal(isStyleAllowedInLane('High Skin Fade + Beard', 'masculine'), true);
  });

  it('sanitizes mismatched shopCategory metadata on legitimate feminine styles', () => {
    const mislabeled = [
      {
        name: 'Medium Boho Knotless Braids',
        mapFilterTag: 'boho-knotless',
        shopCategory: "Men's Fade & Beard Gear",
        estimatedPriceNGN: 32000,
      },
      {
        name: 'Silk Press Blowout',
        mapFilterTag: 'silk-press',
        shopCategory: 'Edge & Hair Care',
        estimatedPriceNGN: 20000,
      },
    ];
    // Explicit men's category entry is rejected; legitimate silk press survives and canonical cards backfill
    const deck = filterAndBackfillStylesForLane(mislabeled, 'Heart', 'feminine');
    assert.equal(deck.length, 3);
    assert.equal(deck[0].name, 'Silk Press Blowout');
    for (const card of deck) {
      assert.notEqual(card.shopCategory, "Men's Fade & Beard Gear");
      assert.match(card.name, FEMININE_EXPECTED_PATTERN);
    }
  });

  it('buildThreeCardStyleDeck overrides stale men gender on analysis when groomingLane is feminine', () => {
    const mismatchedAnalysis: FaceAnalysisResult = {
      gender: 'men',
      groomingLane: 'feminine',
      faceShape: 'Diamond',
      hairGoal: 'Sharp/Executive',
      source: 'gemini',
      proportionRuleSummary: 'Balanced diamond cheekbones.',
      hairlineGuidance: 'Soft low-tension framing.',
      recommendations: [
        {
          id: 'bad-1',
          name: 'High Skin Fade + Full Beard Sculpt',
          priceNgn: 6500,
          priceLabel: '₦6,500',
          durationLabel: '45 min',
          reason: 'Polluted upstream output.',
          styleTag: 'High Skin Fade',
          shopCategory: "Men's Fade & Beard Gear",
          matchScoreNote: 'Diamond',
        },
      ],
    };

    const deck = buildThreeCardStyleDeck(mismatchedAnalysis, 'men', 'feminine');
    assert.equal(deck.length, 3);
    assert.ok(deck[1].matchScoreNote.includes('Bonus'));
    assert.ok(deck[2].matchScoreNote.includes('Bonus'));
    for (const card of deck) {
      assert.match(card.name, FEMININE_EXPECTED_PATTERN);
      assert.doesNotMatch(card.name, MASCULINE_POLLUTION_PATTERN);
      assert.notEqual(card.shopCategory, "Men's Fade & Beard Gear");
    }
  });

  it('routes feminine Abuja studios, care kits, and fallback spec cards with zero barber contamination', () => {
    const abuja = ALL_PILOT_LOCATIONS.filter((l) => l.city === 'Abuja');
    const femSalons = filterSalonsForLane(abuja, 'feminine');
    assert.ok(femSalons.length > 0);
    assert.ok(femSalons.every((s) => s.category === 'women'));

    const shopCategoryById = new Map(abuja.map((s) => [s.id, s.category]));
    const femLooks = buildVerifiedLookExamples('feminine', abuja, ABUJA_WUSE_II);
    assert.ok(femLooks.length > 0);
    assert.ok(femLooks.every((l) => shopCategoryById.get(l.shopId) === 'women'));
    assert.ok(femLooks.every((l) => !MASCULINE_POLLUTION_PATTERN.test(l.styleName)));

    // Never fall back to men's barbershops if a city pool contains only men's studios
    const menOnly = abuja.filter((s) => s.category === 'men');
    assert.equal(buildVerifiedLookExamples('feminine', menOnly, ABUJA_WUSE_II).length, 0);

    const kits = filterCareKitsForLane(SHOP_PRODUCTS, 'feminine');
    assert.ok(kits.length > 0);
    assert.ok(kits.every((k) => k.category !== "Men's Fade & Beard Gear"));

    // Verify stylist spec cards for knotless, silk press, and bob never include clipper guard/beard notes
    for (const styleName of [
      'Waist-Length Boho Knotless',
      'Silk Press + Center Part',
      '13x4 Bone Straight Bob Wig',
    ]) {
      const spec = buildStyleFitSpecCard({
        styleName,
        faceShape: 'Oval',
        lane: 'feminine',
        beardDetected: false,
        priceNgn: 25000,
        durationLabel: '2 hr',
      });
      assert.equal(spec.lane, 'feminine');
      assert.doesNotMatch(spec.guardOrParting, /0\.0 foil|#1\.5|#0\.5|beard|cheek line/i);
      assert.doesNotMatch(spec.beardOrHairlineNote, /adam’s apple|facial hair|barber/i);
      assert.match(spec.statusNote, /instead of another person's photo/i);
      assert.ok(spec.growOutTimeline.length >= 3);
    }
  });
});
