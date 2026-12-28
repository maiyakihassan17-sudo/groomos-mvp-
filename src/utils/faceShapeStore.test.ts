import assert from 'node:assert/strict';
import test from 'node:test';
import { readJsonSafely } from './apiClient.ts';
import {
  FACE_SHAPE_AUTO_SAVE_THRESHOLD,
  buildRetakePrompt,
  buildThreeCardStyleDeck,
  classifyScanErrorKind,
  getDefaultHairGoalForGender,
  mergeFaceShapeIntoPreferences,
  normalizeConfidenceRatio,
  resolveStylePreviewImage,
  shouldAutoRegisterFaceShape,
} from './faceShapeStore.ts';
import { analyzeFaceAndGoal } from './groomLogic.ts';

test('readJsonSafely parses plain-text "Too many requests" and HTML errors without throwing SyntaxError', async () => {
  const plain429 = new Response('Too many requests, please retry later.', {
    status: 429,
    headers: { 'Content-Type': 'text/plain' },
  });
  const r429 = await readJsonSafely(plain429);
  assert.equal(r429.ok, false);
  assert.equal(r429.isJson, false);
  assert.equal(r429.errorCode, 'RATE_LIMITED');
  assert.ok(r429.errorMessage?.includes('pause a moment'));

  const html502 = new Response('<!doctype html><html><body>The service is down</body></html>', {
    status: 502,
    headers: { 'Content-Type': 'text/html' },
  });
  const r502 = await readJsonSafely(html502);
  assert.equal(r502.ok, false);
  assert.equal(r502.isJson, false);
  assert.equal(r502.errorCode, 'SERVICE_UNAVAILABLE');

  const brokenJson = new Response('{not valid json', {
    status: 500,
    headers: { 'Content-Type': 'application/json' },
  });
  const rBroken = await readJsonSafely(brokenJson);
  assert.equal(rBroken.ok, false);
  assert.equal(rBroken.errorCode, 'MALFORMED_JSON');

  const goodJson = new Response(JSON.stringify({ ok: true, faceShape: 'Oval', confidenceRatio: 0.88 }), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
  const rGood = await readJsonSafely<{ ok: boolean; faceShape: string; confidenceRatio: number }>(goodJson);
  assert.equal(rGood.ok, true);
  assert.equal(rGood.isJson, true);
  assert.equal(rGood.data?.faceShape, 'Oval');
  assert.equal(rGood.data?.confidenceRatio, 0.88);
});

test('normalizeConfidenceRatio and shouldAutoRegisterFaceShape enforce >= 0.80 and framingOk', () => {
  assert.equal(FACE_SHAPE_AUTO_SAVE_THRESHOLD, 0.8);
  assert.equal(normalizeConfidenceRatio(0.86), 0.86);
  assert.equal(normalizeConfidenceRatio(86), 0.86);
  assert.equal(normalizeConfidenceRatio(120), 1);
  assert.equal(normalizeConfidenceRatio(-4), 0);
  assert.equal(normalizeConfidenceRatio('bad'), 0);

  assert.equal(shouldAutoRegisterFaceShape({ confidenceRatio: 0.79, framingOk: true }), false);
  assert.equal(shouldAutoRegisterFaceShape({ confidenceRatio: 0.8, framingOk: true }), true);
  assert.equal(shouldAutoRegisterFaceShape({ confidenceRatio: 0.96, framingOk: false }), false);
});

test('classifyScanErrorKind and buildRetakePrompt produce safe typed feedback', () => {
  assert.equal(classifyScanErrorKind(429, 'RATE_LIMITED'), 'rate_limited');
  assert.equal(classifyScanErrorKind(429, 'QUOTA_EXHAUSTED'), 'quota_exceeded');
  assert.equal(classifyScanErrorKind(422, 'LOW_CONFIDENCE'), 'low_confidence');
  assert.equal(classifyScanErrorKind(422, 'FRAMING_FAILED'), 'framing_failed');
  assert.equal(classifyScanErrorKind(504, 'AI_TIMEOUT'), 'timeout');
  assert.equal(classifyScanErrorKind(413, 'PAYLOAD_TOO_LARGE'), 'invalid_image');
  assert.equal(classifyScanErrorKind(500, 'MALFORMED_JSON'), 'malformed_response');

  assert.equal(
    buildRetakePrompt('Move to brighter light and look straight at the lens.'),
    'Move to brighter light and look straight at the lens.'
  );
  assert.ok(buildRetakePrompt('<script>alert(1)</script>').includes('brighter light'));
  assert.ok(buildRetakePrompt('').includes('center your face'));
});

test('mergeFaceShapeIntoPreferences preserves existing preferences while registering scan fields', () => {
  const merged = mergeFaceShapeIntoPreferences(
    {
      hairContext: 'women',
      budgetTier: 'premium',
      touchupIntervalDays: 30,
      touchupRemindersEnabled: true,
      city: 'Port Harcourt',
      district: 'Old GRA',
      locationConsent: true,
    },
    {
      faceShape: 'Diamond',
      confidenceRatio: 0.87,
      source: 'gemini',
      lastScannedAt: '2026-12-25T14:00:00.000Z',
    }
  );

  assert.equal(merged.city, 'Port Harcourt');
  assert.equal(merged.budgetTier, 'premium');
  assert.equal(merged.faceShape, 'Diamond');
  assert.equal(merged.faceConfidence, 0.87);
  assert.equal(merged.faceShapeSource, 'gemini');
  assert.equal(merged.lastScannedAt, '2026-12-25T14:00:00.000Z');
});

test('buildThreeCardStyleDeck returns target style plus 2 distinct face-shape-matched bonus styles', () => {
  const womenAnalysis = analyzeFaceAndGoal('women', 'Square', 'Protective/Long');
  const deckW = buildThreeCardStyleDeck(womenAnalysis, 'women');
  assert.equal(deckW.length, 3);
  assert.equal(new Set(deckW.map((d) => d.name.toLowerCase())).size, 3);
  assert.ok(deckW[1].matchScoreNote.includes('Bonus'));
  assert.ok(deckW[2].matchScoreNote.includes('Bonus'));

  const menAnalysis = analyzeFaceAndGoal('men', 'Round', 'Sharp/Executive');
  const deckM = buildThreeCardStyleDeck(menAnalysis, 'men');
  assert.equal(deckM.length, 3);
  assert.equal(new Set(deckM.map((d) => d.name.toLowerCase())).size, 3);
});

test('resolveStylePreviewImage and getDefaultHairGoalForGender map styles and genders cleanly', () => {
  assert.ok(resolveStylePreviewImage('13x4 Bone Straight Bob Wig', 'women').includes('sleek_bob'));
  assert.ok(resolveStylePreviewImage('Waist-Length Boho Knotless', 'women').includes('boho_knotless'));
  assert.ok(resolveStylePreviewImage('High Skin Fade + Full Beard Sculpt', 'men').includes('high_skin_fade'));
  assert.ok(resolveStylePreviewImage('Low Taper Fade + Sponge Curls', 'men').includes('low_taper_curls'));
  assert.ok(resolveStylePreviewImage('Unknown Style', 'women').includes('boho_knotless'));
  assert.ok(resolveStylePreviewImage('Unknown Style', 'men').includes('low_taper_curls'));

  assert.equal(getDefaultHairGoalForGender('women'), 'Protective/Long');
  assert.equal(getDefaultHairGoalForGender('men'), 'Sharp/Executive');
});
