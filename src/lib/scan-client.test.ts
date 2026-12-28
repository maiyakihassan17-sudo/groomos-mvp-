import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GUEST_DRAFT_KEY,
  clearGuestScanDraft,
  parseJsonSafely,
  persistGuestScanDraft,
  readGuestScanDraft,
} from './scan-client.ts';
import {
  CONFIDENCE_THRESHOLD,
  FLAG_COPY,
  buildRetakeGuidance,
  buildThreeCardDeck,
} from '../hooks/usePortraitScan.ts';

function withMockLocalStorage(run: () => void): void {
  const store = new Map<string, string>();
  const prev = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage?: Storage }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
  try {
    run();
  } finally {
    (globalThis as { localStorage?: Storage }).localStorage = prev;
  }
}

test('parseJsonSafely prevents SyntaxError on HTML 404/502, empty body, and bad JSON', async () => {
  const html = new Response('The page could not be found\n<html>...</html>', {
    status: 404,
    headers: { 'content-type': 'text/html' },
  });
  assert.equal(await parseJsonSafely(html), null);

  const empty = new Response(null, { status: 204 });
  assert.equal(await parseJsonSafely(empty), null);

  const badJson = new Response('{broken', {
    status: 502,
    headers: { 'content-type': 'application/json' },
  });
  assert.equal(await parseJsonSafely(badJson), null);

  const okJson = new Response(JSON.stringify({ ok: true, face_shape: 'oval', confidence: 0.91 }), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
  const parsed = await parseJsonSafely<{ ok: boolean; face_shape: string; confidence: number }>(
    okJson
  );
  assert.equal(parsed?.ok, true);
  assert.equal(parsed?.face_shape, 'oval');
  assert.equal(parsed?.confidence, 0.91);
});

test('persistGuestScanDraft never overwrites a higher-confidence scan', () => {
  withMockLocalStorage(() => {
    clearGuestScanDraft();
    assert.equal(readGuestScanDraft(), null);

    const savedHigh = persistGuestScanDraft({
      face_shape: 'square',
      confidence: 0.93,
      nowIso: '2026-12-25T20:00:00.000Z',
    });
    assert.equal(savedHigh, true);
    assert.equal(readGuestScanDraft()?.face_shape, 'square');

    // Lower confidence scan MUST NOT overwrite
    const savedLow = persistGuestScanDraft({
      face_shape: 'round',
      confidence: 0.82,
      nowIso: '2026-12-25T20:05:00.000Z',
    });
    assert.equal(savedLow, false);
    assert.equal(readGuestScanDraft()?.face_shape, 'square');
    assert.equal(readGuestScanDraft()?.confidence, 0.93);

    // Equal or higher confidence replaces draft cleanly
    const savedHigher = persistGuestScanDraft({
      face_shape: 'diamond',
      confidence: 0.96,
      nowIso: '2026-12-25T20:10:00.000Z',
    });
    assert.equal(savedHigher, true);
    assert.equal(readGuestScanDraft()?.face_shape, 'diamond');
    assert.ok(GUEST_DRAFT_KEY.includes('groomos_guest_scan_draft'));
  });
});

test('buildRetakeGuidance gates honestly at 0.80 and maps FLAG_COPY tips', () => {
  assert.equal(CONFIDENCE_THRESHOLD, 0.8);

  const clear = buildRetakeGuidance([], 0.88, true);
  assert.equal(clear.needsRetake, false);
  assert.equal(clear.headline, 'Clear scan registered');

  const low = buildRetakeGuidance(['low_light', 'side_angle'], 0.64, false);
  assert.equal(low.needsRetake, true);
  assert.equal(low.tips[0], FLAG_COPY.low_light);
  assert.equal(low.tips[1], FLAG_COPY.side_angle);

  const fallback = buildRetakeGuidance([], 0.72, false);
  assert.equal(fallback.needsRetake, true);
  assert.equal(fallback.tips.length, 2);
});

test('buildThreeCardDeck exposes Target, Bonus 1, Bonus 2 with commitment tiers and saved state', () => {
  const deck = buildThreeCardDeck({
    shape: 'round',
    matchSource: 'vision_scan',
    preferredTag: 'drop-fade',
    savedIds: new Set(['masculine-round-target-drop-fade']),
  });

  assert.equal(deck.length, 3);
  assert.equal(deck[0].slot, 'target');
  assert.equal(deck[0].title, 'Drop Fade');
  assert.equal(deck[0].commitment, 'Safe Upgrade');
  assert.equal(deck[0].saved, true);
  assert.equal(deck[1].slot, 'bonus_1');
  assert.equal(deck[1].commitment, 'Fresh Reset');
  assert.equal(deck[1].saved, false);
  assert.equal(deck[2].slot, 'bonus_2');
  assert.equal(deck[2].commitment, 'Bold Shift');
});
