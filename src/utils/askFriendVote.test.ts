import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ASK_FRIEND_VOTE_TTL_MS,
  buildAskFriendShareText,
  buildAskFriendVoteUrl,
  formatVoteTimeRemaining,
  parseAskFriendVoteToken,
} from './shareAndRetention.ts';
import type { BonusStyleOption } from '../types/groomos.ts';

const SAMPLE_OPTIONS: BonusStyleOption[] = [
  {
    id: 'opt-1',
    name: 'Low Taper + Sponge Curls',
    mapFilterTag: 'taper',
    shopCategory: "Men's Fade & Beard Gear",
    isTarget: true,
    whyItFits: 'Balances cheekbone width cleanly.',
    estimatedPriceNgn: 4500,
    faceShapeSource: 'gemini',
    fitAndCare: {
      matchScore: 88,
      verdict: 'Great Match',
      whyAndSuggestions: 'Keep temples tapered.',
      recommendedProducts: [],
      hairCareRoutine: {
        daily: 'Mist lightly',
        nighttime: 'Silk durag',
        washAndRefresh: 'Weekly cleanse',
        expectedLifespan: '2 weeks',
      },
    },
  },
  {
    id: 'opt-2',
    name: 'Mid Skin Fade + Line-Up',
    mapFilterTag: 'fade',
    shopCategory: "Men's Fade & Beard Gear",
    isTarget: false,
    whyItFits: 'Sharp angular frame.',
    estimatedPriceNgn: 5000,
    faceShapeSource: 'gemini',
    fitAndCare: {
      matchScore: 83,
      verdict: 'Good with Tweaks',
      whyAndSuggestions: 'Mid arc blend.',
      recommendedProducts: [],
      hairCareRoutine: {
        daily: 'Brush grain',
        nighttime: 'Silk durag',
        washAndRefresh: 'Weekly cleanse',
        expectedLifespan: '10 days',
      },
    },
  },
];

test('24-hour Ask Friends voting link round-trips cleanly and expires accurately', () => {
  const now = 1_750_000_000_000;
  const url = buildAskFriendVoteUrl(SAMPLE_OPTIONS, 'Oval', 'gemini', 'https://groomos.app/', now);
  assert.ok(url.includes('?vote='));

  const token = new URL(url).searchParams.get('vote')!;
  const fresh = parseAskFriendVoteToken(token, now + 60_000);
  assert.equal(fresh.valid, true);
  assert.equal(fresh.expired, false);
  assert.equal(fresh.payload?.faceShape, 'Oval');
  assert.equal(fresh.payload?.options.length, 2);
  assert.equal(fresh.payload?.options[0].name, 'Low Taper + Sponge Curls');
  assert.equal(fresh.payload?.options[0].priceNgn, 4500);

  const expired = parseAskFriendVoteToken(token, now + ASK_FRIEND_VOTE_TTL_MS + 1000);
  assert.equal(expired.valid, false);
  assert.equal(expired.expired, true);

  assert.equal(formatVoteTimeRemaining(now + 3 * 3_600_000 + 15 * 60_000, now), '3h 15m left');
  assert.equal(formatVoteTimeRemaining(now - 5000, now), 'Expired');

  const text = buildAskFriendShareText(SAMPLE_OPTIONS, 'Oval', 'gemini', url);
  assert.ok(text.includes('expires in 24h'));
  assert.ok(text.includes(url));
});

test('parseAskFriendVoteToken rejects malformed and empty tokens safely', () => {
  assert.deepEqual(parseAskFriendVoteToken(''), { valid: false, expired: false, payload: null });
  assert.deepEqual(parseAskFriendVoteToken('not-valid-base64!!!'), {
    valid: false,
    expired: false,
    payload: null,
  });
});
