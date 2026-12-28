import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStyleFitSpecCard,
  filterAndBackfillStylesForLane,
  filterCareKitsForLane,
  filterSalonsForLane,
  isStyleAllowedInLane,
  resolveEffectiveGroomingLane,
} from './groomingLane.ts';
import { buildThreeCardStyleDeck } from './faceShapeStore.ts';
import { buildThreeCardDeck } from '../hooks/usePortraitScan.ts';
import { ALL_PILOT_LOCATIONS, SHOP_PRODUCTS } from '../data/seedData.ts';
import { buildVerifiedLookExamples } from './shareAndRetention.ts';
import type { FaceAnalysisResult } from '../types/groomos.ts';

describe('Grooming lane detection, strict filtering & spec card', () => {
  it('(a) bearded male selfie resolves to masculine even when profile defaulted to women/feminine', () => {
    const lane = resolveEffectiveGroomingLane({
      subjectPresentation: 'masculine',
      presentationConfidence: 0.94,
      facialHairDetected: true,
      registeredLane: 'feminine',
      fallbackContext: 'women',
    });
    assert.equal(lane, 'masculine');

    // Even if an upstream model leaked women's hairstyles, strict filter removes them and backfills taper/fade/beard
    const pollutedAiOutput = [
      { name: 'Waist-Length Boho Knotless', mapFilterTag: 'Waist-Length Boho Knotless', shopCategory: 'Braids & Attachments', estimatedPriceNGN: 35000 },
      { name: '13x4 Bone Straight Bob Wig', mapFilterTag: '13x4 Bone Straight Bob Wig', shopCategory: 'Human Hair Wigs', estimatedPriceNGN: 25000 },
      { name: 'High Skin Fade + Full Beard Sculpt', mapFilterTag: 'High Skin Fade + Full Beard Sculpt', shopCategory: "Men's Fade & Beard Gear", estimatedPriceNGN: 6500 },
    ];

    const deck = filterAndBackfillStylesForLane(pollutedAiOutput, 'Square', lane);
    assert.equal(deck.length, 3);
    for (const card of deck) {
      assert.equal(isStyleAllowedInLane(card.name, 'masculine'), true, `Unexpected style ${card.name} in masculine lane`);
      assert.doesNotMatch(card.name.toLowerCase(), /boho|knotless|bob|wig|cornrow/);
    }
    assert.ok(deck.some((c) => /fade|taper|beard/i.test(c.name)));

    // Nearby studios & care kits strictly masculine
    const abujaLocations = ALL_PILOT_LOCATIONS.filter((l) => l.city === 'Abuja');
    const salons = filterSalonsForLane(abujaLocations, lane);
    assert.ok(salons.length > 0);
    assert.ok(salons.every((s) => s.category === 'men'));

    const kits = filterCareKitsForLane(SHOP_PRODUCTS, lane);
    assert.ok(kits.length > 0);
    assert.ok(kits.every((k) => k.category !== 'Human Hair Wigs' && k.category !== 'Braids & Attachments'));

    // Spec card replaces stock portrait fallback honestly
    const spec = buildStyleFitSpecCard({
      styleName: deck[0].name,
      faceShape: 'Square',
      lane: 'masculine',
      beardDetected: true,
      priceNgn: 6500,
      durationLabel: '45 min',
    });
    assert.match(spec.guardOrParting, /foil|taper|razor/i);
    assert.match(spec.beardOrHairlineNote, /facial hair/i);
    assert.match(spec.statusNote, /instead of another person's photo/i);
    assert.ok(spec.growOutTimeline.length >= 3);
  });

  it('(b) female selfie resolves to feminine even when profile defaulted to men/masculine', () => {
    const lane = resolveEffectiveGroomingLane({
      subjectPresentation: 'feminine',
      presentationConfidence: 0.92,
      facialHairDetected: false,
      registeredLane: 'masculine',
      fallbackContext: 'men',
    });
    assert.equal(lane, 'feminine');

    const pollutedAiOutput = [
      { name: 'High Skin Fade + Full Beard Sculpt', mapFilterTag: 'High Skin Fade + Full Beard Sculpt', shopCategory: "Men's Fade & Beard Gear", estimatedPriceNGN: 6500 },
      { name: 'Low Taper Fade + Sponge Curls', mapFilterTag: 'Low Taper Fade + Sponge Curls', shopCategory: "Men's Fade & Beard Gear", estimatedPriceNGN: 4000 },
      { name: '13x4 Bone Straight Bob Wig', mapFilterTag: '13x4 Bone Straight Bob Wig', shopCategory: 'Human Hair Wigs', estimatedPriceNGN: 25000 },
    ];

    const deck = filterAndBackfillStylesForLane(pollutedAiOutput, 'Oval', lane);
    assert.equal(deck.length, 3);
    for (const card of deck) {
      assert.equal(isStyleAllowedInLane(card.name, 'feminine'), true, `Unexpected style ${card.name} in feminine lane`);
      assert.doesNotMatch(card.name.toLowerCase(), /fade|beard|taper|sponge curl/);
    }
    assert.ok(deck.some((c) => /knotless|bob|cornrow|silk/i.test(c.name)));

    const hookDeck = buildThreeCardDeck({
      shape: 'diamond',
      matchSource: 'vision_scan',
      groomingLane: 'feminine',
      savedIds: new Set(),
    });
    assert.equal(hookDeck.length, 3);
    assert.ok(hookDeck.some((c) => /bob|knotless|silk/i.test(c.title)));

    const abujaLocations = ALL_PILOT_LOCATIONS.filter((l) => l.city === 'Abuja');
    const salons = filterSalonsForLane(abujaLocations, lane);
    assert.ok(salons.length > 0);
    assert.ok(salons.every((s) => s.category === 'women'));

    const kits = filterCareKitsForLane(SHOP_PRODUCTS, lane);
    assert.ok(kits.length > 0);
    assert.ok(kits.every((k) => k.category !== "Men's Fade & Beard Gear"));
  });

  it('(c) manual lane override updates both style cards and studio recommendations', () => {
    // Explicit override always beats detected presentation & facial hair
    const overridden = resolveEffectiveGroomingLane({
      explicitLaneOverride: 'feminine',
      subjectPresentation: 'masculine',
      presentationConfidence: 0.99,
      facialHairDetected: true,
      registeredLane: 'masculine',
    });
    assert.equal(overridden, 'feminine');

    const analysis: FaceAnalysisResult = {
      gender: 'men',
      groomingLane: 'masculine',
      faceShape: 'Oval',
      hairGoal: 'Sharp/Executive',
      source: 'gemini',
      proportionRuleSummary: 'Balanced oval structure.',
      hairlineGuidance: 'Clean edges.',
      recommendations: [
        {
          id: 'm1',
          name: 'Low Taper Fade + Sponge Curls',
          priceNgn: 4000,
          priceLabel: '₦4,000',
          durationLabel: '35 min',
          reason: 'Clean taper.',
          styleTag: 'Low Taper Fade + Sponge Curls',
          shopCategory: "Men's Fade & Beard Gear",
          matchScoreNote: 'Oval · Masculine',
        },
      ],
    };

    const mascDeck = buildThreeCardStyleDeck(analysis, 'men', 'masculine');
    const femDeck = buildThreeCardStyleDeck(analysis, 'women', 'feminine');
    assert.ok(mascDeck.every((c) => isStyleAllowedInLane(c.name, 'masculine')));
    assert.ok(femDeck.every((c) => isStyleAllowedInLane(c.name, 'feminine')));
    assert.notDeepEqual(
      mascDeck.map((c) => c.name),
      femDeck.map((c) => c.name)
    );

    const abuja = ALL_PILOT_LOCATIONS.filter((l) => l.city === 'Abuja');
    assert.ok(filterSalonsForLane(abuja, 'masculine').every((s) => s.category === 'men'));
    assert.ok(filterSalonsForLane(abuja, 'feminine').every((s) => s.category === 'women'));
  });

  it('(d) buildVerifiedLookExamples strictly filters Abuja studios for Masculine, Feminine, and Unisex without cross-lane leakage', () => {
    const abujaUser = {
      label: 'Wuse II, Abuja',
      city: 'Abuja' as const,
      district: 'Wuse II' as const,
      source: 'area' as const,
      lat: 9.0765,
      lng: 7.4795,
    };
    const abuja = ALL_PILOT_LOCATIONS.filter((l) => l.city === 'Abuja');
    const shopCategoryById = new Map(abuja.map((s) => [s.id, s.category]));

    const mascLooks = buildVerifiedLookExamples('masculine', abuja, abujaUser);
    assert.ok(mascLooks.length > 0);
    assert.ok(mascLooks.every((l) => shopCategoryById.get(l.shopId) === 'men'));

    const femLooks = buildVerifiedLookExamples('feminine', abuja, abujaUser);
    assert.ok(femLooks.length > 0);
    assert.ok(femLooks.every((l) => shopCategoryById.get(l.shopId) === 'women'));

    const unisexLooks = buildVerifiedLookExamples('unisex', abuja, abujaUser);
    assert.ok(unisexLooks.length > 0 && unisexLooks.length <= 6);
    assert.ok(unisexLooks.some((l) => shopCategoryById.get(l.shopId) === 'men'));
    assert.ok(unisexLooks.some((l) => shopCategoryById.get(l.shopId) === 'women'));

    // Never fall back to women's salons when only women's salons exist and lane is masculine
    const womenOnly = abuja.filter((s) => s.category === 'women');
    assert.equal(buildVerifiedLookExamples('masculine', womenOnly, abujaUser).length, 0);
  });
});
