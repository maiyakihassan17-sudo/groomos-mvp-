import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computePollVoterHash,
  hashPollShareToken,
  STYLE_POLL_TTL_MS,
  StylePollStore,
} from './stylePolls.ts';

const OPTIONS = [
  {
    slot: 1 as const,
    id: 'rec-1',
    name: 'Low Taper + Sponge Curls',
    tier: 'Safe Upgrade',
    styleTag: 'taper',
    estimatedPriceNgn: 4500,
    whyItFits: 'Balances cheekbones cleanly.',
  },
  {
    slot: 2 as const,
    id: 'rec-2',
    name: 'Mid Skin Fade + Line-Up',
    tier: 'Fresh Reset',
    styleTag: 'fade',
    estimatedPriceNgn: 5000,
    whyItFits: 'Crisp perimeter.',
  },
  {
    slot: 3 as const,
    id: 'rec-3',
    name: 'Defined Beard + Temple Blend',
    tier: 'Bold Shift',
    styleTag: 'beard',
    estimatedPriceNgn: 6000,
    whyItFits: 'Sharpens jawline.',
  },
];

test('StylePollStore hashes share tokens and voters without storing raw PII', () => {
  const store = new StylePollStore('test-pepper-secret');
  const now = 1_750_000_000_000;
  const { shareToken, summary } = store.createPoll({
    creatorSessionId: 'sess-owner',
    groomingLane: 'masculine',
    primaryShape: 'oval',
    secondaryShape: 'oblong',
    city: 'Abuja',
    options: OPTIONS,
    nowMs: now,
  });

  assert.equal(summary.status, 'active');
  assert.equal(summary.totalVotes, 0);
  assert.notEqual(hashPollShareToken(shareToken), shareToken);
  assert.notEqual(computePollVoterHash('test-pepper-secret', 'user-1'), 'user-1');
  assert.equal(
    computePollVoterHash('test-pepper-secret', 'user-1'),
    computePollVoterHash('test-pepper-secret', 'user-1')
  );
});

test('StylePollStore allows repeat voters to switch slots without double counting', () => {
  const store = new StylePollStore('test-pepper-secret');
  const now = 1_750_000_000_000;
  const { shareToken } = store.createPoll({
    creatorSessionId: 'sess-owner',
    groomingLane: 'masculine',
    primaryShape: 'oval',
    options: OPTIONS,
    nowMs: now,
  });

  const v1 = store.castVote(shareToken, 1, 'voter-A', now + 1000);
  assert.equal(v1.ok, true);
  if (v1.ok) {
    assert.equal(v1.switched, false);
    assert.deepEqual(v1.summary.voteCounts, { 1: 1, 2: 0, 3: 0 });
    assert.equal(v1.summary.totalVotes, 1);
  }

  // Voter A switches from slot 1 to slot 3 — total votes stay 1
  const v2 = store.castVote(shareToken, 3, 'voter-A', now + 2000);
  assert.equal(v2.ok, true);
  if (v2.ok) {
    assert.equal(v2.switched, true);
    assert.deepEqual(v2.summary.voteCounts, { 1: 0, 2: 0, 3: 1 });
    assert.equal(v2.summary.totalVotes, 1);
    assert.equal(v2.summary.myVoteSlot, 3);
  }

  // Voter B votes slot 2
  const v3 = store.castVote(shareToken, 2, 'voter-B', now + 3000);
  assert.equal(v3.ok, true);
  if (v3.ok) {
    assert.deepEqual(v3.summary.voteCounts, { 1: 0, 2: 1, 3: 1 });
    assert.equal(v3.summary.totalVotes, 2);
  }
});

test('StylePollStore auto-expires after 24h and enforces owner-only close', () => {
  const store = new StylePollStore('test-pepper-secret');
  const now = 1_750_000_000_000;
  const { shareToken } = store.createPoll({
    creatorSessionId: 'sess-owner',
    groomingLane: 'feminine',
    primaryShape: 'diamond',
    options: OPTIONS,
    nowMs: now,
  });

  // Non-owner cannot close
  const forbidden = store.closePoll(shareToken, 'sess-stranger', null, now + 1000);
  assert.deepEqual(forbidden, { ok: false, code: 'FORBIDDEN' });

  // After 24h, poll auto-expires and rejects new votes
  const expiredVote = store.castVote(shareToken, 1, 'voter-C', now + STYLE_POLL_TTL_MS + 1000);
  assert.deepEqual(expiredVote, { ok: false, code: 'POLL_EXPIRED' });

  const afterRead = store.getPollSummary(shareToken, 'voter-C', now + STYLE_POLL_TTL_MS + 2000);
  assert.equal(afterRead?.status, 'expired');

  // Fresh poll closed by owner rejects subsequent votes
  const fresh = store.createPoll({
    creatorSessionId: 'sess-owner',
    groomingLane: 'unisex',
    primaryShape: 'round',
    options: OPTIONS,
    nowMs: now,
  });
  const closed = store.closePoll(fresh.shareToken, 'sess-owner', null, now + 5000);
  assert.equal(closed.ok, true);
  const blocked = store.castVote(fresh.shareToken, 2, 'voter-D', now + 6000);
  assert.deepEqual(blocked, { ok: false, code: 'POLL_CLOSED' });
});
