import crypto from 'node:crypto';

export type PollStatus = 'active' | 'closed' | 'expired';

export type PollOptionSlot = 1 | 2 | 3;

export type PollGroomingLane = 'masculine' | 'feminine' | 'unisex';

export type PollFaceShape = 'oval' | 'round' | 'square' | 'diamond' | 'heart' | 'oblong';

export interface StylePollOptionSnapshot {
  slot: PollOptionSlot;
  id: string;
  name: string;
  tier: string;
  styleTag: string;
  estimatedPriceNgn?: number;
  whyItFits: string;
}

export interface StylePollRecord {
  id: string;
  shareTokenHash: string;
  creatorSessionId: string | null;
  creatorProfileId: string | null;
  guestId: string | null;
  groomingLane: PollGroomingLane;
  primaryShape: PollFaceShape;
  secondaryShape: PollFaceShape | null;
  city: string;
  options: StylePollOptionSnapshot[];
  includePortraitPreview: boolean;
  status: PollStatus;
  expiresAtMs: number;
  createdAtMs: number;
  closedAtMs: number | null;
}

export interface StylePollVoteSummary {
  pollId: string;
  groomingLane: PollGroomingLane;
  primaryShape: PollFaceShape;
  secondaryShape: PollFaceShape | null;
  city: string;
  options: StylePollOptionSnapshot[];
  includePortraitPreview: boolean;
  status: PollStatus;
  expiresAtIso: string;
  createdAtIso: string;
  closedAtIso: string | null;
  voteCounts: { 1: number; 2: number; 3: number };
  totalVotes: number;
  myVoteSlot: PollOptionSlot | null;
}

export const STYLE_POLL_TTL_MS = 24 * 60 * 60 * 1000;

export function hashPollShareToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}

export function computePollVoterHash(pepper: string, voterKey: string): string {
  return crypto.createHmac('sha256', pepper).update(voterKey.trim()).digest('hex');
}

export function generatePollShareToken(): string {
  return crypto.randomBytes(18).toString('base64url');
}

export function resolveEffectivePollStatus(
  poll: Pick<StylePollRecord, 'status' | 'expiresAtMs'>,
  nowMs = Date.now()
): PollStatus {
  if (poll.status === 'active' && nowMs >= poll.expiresAtMs) {
    return 'expired';
  }
  return poll.status;
}

/**
 * Preview-safe server store mirroring public.style_polls + public.style_poll_votes
 * invariants: SHA-256 share token hashing, HMAC-SHA256 voter hashing, vote switching
 * without double counting, and automatic 24h expiry.
 */
export class StylePollStore {
  private readonly pollsByHash = new Map<string, StylePollRecord>();
  private readonly votesByPollId = new Map<string, Map<string, PollOptionSlot>>();
  private readonly pepper: string;

  constructor(pepper: string) {
    this.pepper = pepper;
  }

  createPoll(input: {
    creatorSessionId: string | null;
    creatorProfileId?: string | null;
    guestId?: string | null;
    groomingLane: PollGroomingLane;
    primaryShape: PollFaceShape;
    secondaryShape?: PollFaceShape | null;
    city?: string;
    options: StylePollOptionSnapshot[];
    includePortraitPreview?: boolean;
    nowMs?: number;
    ttlMs?: number;
  }): { shareToken: string; summary: StylePollVoteSummary } {
    const nowMs = input.nowMs ?? Date.now();
    const ttlMs = input.ttlMs ?? STYLE_POLL_TTL_MS;
    const shareToken = generatePollShareToken();
    const shareTokenHash = hashPollShareToken(shareToken);
    const id = crypto.randomUUID();

    const normalizedOptions = input.options.slice(0, 3).map((opt, idx) => ({
      ...opt,
      slot: (idx + 1) as PollOptionSlot,
      name: opt.name.trim().slice(0, 80),
      tier: opt.tier.trim().slice(0, 40),
      styleTag: opt.styleTag.trim().slice(0, 40),
      whyItFits: opt.whyItFits.trim().slice(0, 200),
    }));

    const record: StylePollRecord = {
      id,
      shareTokenHash,
      creatorSessionId: input.creatorSessionId,
      creatorProfileId: input.creatorProfileId ?? null,
      guestId: input.guestId ?? null,
      groomingLane: input.groomingLane,
      primaryShape: input.primaryShape,
      secondaryShape: input.secondaryShape ?? null,
      city: (input.city ?? 'Abuja').trim().slice(0, 40),
      options: normalizedOptions,
      includePortraitPreview: Boolean(input.includePortraitPreview),
      status: 'active',
      expiresAtMs: nowMs + ttlMs,
      createdAtMs: nowMs,
      closedAtMs: null,
    };

    this.pollsByHash.set(shareTokenHash, record);
    this.votesByPollId.set(id, new Map());

    return {
      shareToken,
      summary: this.buildSummary(record, null, nowMs),
    };
  }

  getPollSummary(
    rawToken: string,
    voterKey?: string | null,
    nowMs = Date.now()
  ): StylePollVoteSummary | null {
    if (!rawToken || rawToken.length < 6) return null;
    const hash = hashPollShareToken(rawToken);
    const record = this.pollsByHash.get(hash);
    if (!record) return null;
    if (record.status === 'active' && nowMs >= record.expiresAtMs) {
      record.status = 'expired';
      record.closedAtMs = record.closedAtMs ?? nowMs;
    }
    const voterHash = voterKey ? computePollVoterHash(this.pepper, voterKey) : null;
    return this.buildSummary(record, voterHash, nowMs);
  }

  castVote(
    rawToken: string,
    optionSlot: PollOptionSlot,
    voterKey: string,
    nowMs = Date.now()
  ):
    | { ok: true; summary: StylePollVoteSummary; switched: boolean }
    | { ok: false; code: 'POLL_NOT_FOUND' | 'POLL_EXPIRED' | 'POLL_CLOSED' | 'INVALID_SLOT' } {
    if (optionSlot !== 1 && optionSlot !== 2 && optionSlot !== 3) {
      return { ok: false, code: 'INVALID_SLOT' };
    }
    if (!rawToken || rawToken.length < 6) {
      return { ok: false, code: 'POLL_NOT_FOUND' };
    }
    const hash = hashPollShareToken(rawToken);
    const record = this.pollsByHash.get(hash);
    if (!record) {
      return { ok: false, code: 'POLL_NOT_FOUND' };
    }
    if (record.status === 'active' && nowMs >= record.expiresAtMs) {
      record.status = 'expired';
      record.closedAtMs = record.closedAtMs ?? nowMs;
      return { ok: false, code: 'POLL_EXPIRED' };
    }
    if (record.status !== 'active') {
      return { ok: false, code: record.status === 'expired' ? 'POLL_EXPIRED' : 'POLL_CLOSED' };
    }

    const voterHash = computePollVoterHash(this.pepper, voterKey);
    const votes = this.votesByPollId.get(record.id) ?? new Map<string, PollOptionSlot>();
    const prev = votes.get(voterHash);
    votes.set(voterHash, optionSlot);
    this.votesByPollId.set(record.id, votes);

    return {
      ok: true,
      switched: prev !== undefined && prev !== optionSlot,
      summary: this.buildSummary(record, voterHash, nowMs),
    };
  }

  closePoll(
    rawToken: string,
    ownerSessionId: string | null,
    ownerProfileId: string | null,
    nowMs = Date.now()
  ): { ok: true; summary: StylePollVoteSummary } | { ok: false; code: 'POLL_NOT_FOUND' | 'FORBIDDEN' } {
    const hash = hashPollShareToken(rawToken);
    const record = this.pollsByHash.get(hash);
    if (!record) return { ok: false, code: 'POLL_NOT_FOUND' };

    const ownsBySession = Boolean(ownerSessionId && record.creatorSessionId === ownerSessionId);
    const ownsByProfile = Boolean(ownerProfileId && record.creatorProfileId === ownerProfileId);
    if (!ownsBySession && !ownsByProfile) {
      return { ok: false, code: 'FORBIDDEN' };
    }

    record.status = 'closed';
    record.closedAtMs = nowMs;
    return {
      ok: true,
      summary: this.buildSummary(record, null, nowMs),
    };
  }

  private buildSummary(
    record: StylePollRecord,
    voterHash: string | null,
    nowMs: number
  ): StylePollVoteSummary {
    const votes = this.votesByPollId.get(record.id) ?? new Map<string, PollOptionSlot>();
    const counts = { 1: 0, 2: 0, 3: 0 };
    for (const slot of votes.values()) {
      counts[slot] += 1;
    }
    const status = resolveEffectivePollStatus(record, nowMs);
    const totalVotes = counts[1] + counts[2] + counts[3];
    const myVoteSlot = voterHash ? votes.get(voterHash) ?? null : null;

    return {
      pollId: record.id,
      groomingLane: record.groomingLane,
      primaryShape: record.primaryShape,
      secondaryShape: record.secondaryShape,
      city: record.city,
      options: record.options,
      includePortraitPreview: record.includePortraitPreview,
      status,
      expiresAtIso: new Date(record.expiresAtMs).toISOString(),
      createdAtIso: new Date(record.createdAtMs).toISOString(),
      closedAtIso: record.closedAtMs ? new Date(record.closedAtMs).toISOString() : null,
      voteCounts: counts,
      totalVotes,
      myVoteSlot,
    };
  }
}
