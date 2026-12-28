import React, { useEffect, useState } from 'react';
import { CalendarCheck, Check, Clock, X } from 'lucide-react';
import { apiFetch, readJsonSafely } from '../utils/apiClient';
import { formatNaira } from '../utils/formatters';
import {
  formatVoteTimeRemaining,
  parseAskFriendVoteToken,
} from '../utils/shareAndRetention';
import type { PollOptionSlot, StylePollVoteSummary } from '../utils/stylePolls';
import { SpringVoteBar } from './SpringVoteBar';

interface AskFriendVoteOverlayProps {
  onNotify?: (message: string, tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian') => void;
  onBookStyle?: (styleTag: string, styleName: string) => void;
}

interface NormalizedPollView {
  mode: 'server' | 'stateless';
  token: string;
  faceShapeLabel: string;
  status: 'active' | 'closed' | 'expired';
  expiresAtMs: number;
  voteCounts: { 1: number; 2: number; 3: number };
  totalVotes: number;
  myVoteSlot: PollOptionSlot | null;
  options: Array<{
    slot: PollOptionSlot;
    id: string;
    name: string;
    tier: string;
    styleTag: string;
    priceNgn?: number;
  }>;
}

function mapServerSummary(token: string, s: StylePollVoteSummary): NormalizedPollView {
  const cap = (v: string) => (v ? v.charAt(0).toUpperCase() + v.slice(1) : v);
  return {
    mode: 'server',
    token,
    faceShapeLabel: s.secondaryShape
      ? `${cap(s.primaryShape)} / ${cap(s.secondaryShape)}`
      : cap(s.primaryShape),
    status: s.status,
    expiresAtMs: new Date(s.expiresAtIso).getTime(),
    voteCounts: s.voteCounts,
    totalVotes: s.totalVotes,
    myVoteSlot: s.myVoteSlot,
    options: s.options.map((opt) => ({
      slot: opt.slot,
      id: opt.id,
      name: opt.name,
      tier: opt.tier,
      styleTag: opt.styleTag,
      priceNgn: opt.estimatedPriceNgn,
    })),
  };
}

/**
 * Interactive 24-hour "Ask Friends" poll sheet.
 * Supports live server-backed polls (`?poll=<token>`) with real vote counts & vote switching,
 * plus stateless fallback links (`?vote=<token>`), auto-expiry, and 1-tap Book prefill.
 */
export const AskFriendVoteOverlay: React.FC<AskFriendVoteOverlayProps> = ({
  onNotify,
  onBookStyle,
}) => {
  const [poll, setPoll] = useState<NormalizedPollView | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<PollOptionSlot | null>(null);
  const [isVoting, setIsVoting] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const serverPollToken = params.get('poll');
    const statelessVoteToken = params.get('vote');

    if (serverPollToken) {
      const controller = new AbortController();
      void (async () => {
        try {
          const res = await apiFetch(`/api/polls/${encodeURIComponent(serverPollToken)}`, {
            method: 'GET',
            signal: controller.signal,
          });
          const parsed = await readJsonSafely<{ summary?: StylePollVoteSummary }>(
            res,
            'Poll not available'
          );
          if (!controller.signal.aborted && parsed.ok && parsed.data?.summary) {
            const view = mapServerSummary(serverPollToken, parsed.data.summary);
            setPoll(view);
            setSelectedSlot(view.myVoteSlot);
          }
        } catch {
          // Silently ignore aborted or unavailable poll lookups
        }
      })();
      return () => controller.abort();
    }

    if (statelessVoteToken) {
      const parsed = parseAskFriendVoteToken(statelessVoteToken);
      if (!parsed.payload) return;
      let priorSlot: PollOptionSlot | null = null;
      try {
        const stored = window.localStorage.getItem(`groomos_vote_${statelessVoteToken.slice(0, 24)}`);
        if (stored === '1' || stored === '2' || stored === '3') {
          priorSlot = Number(stored) as PollOptionSlot;
        }
      } catch {
        // ignore storage errors
      }
      setPoll({
        mode: 'stateless',
        token: statelessVoteToken,
        faceShapeLabel: parsed.payload.faceShape,
        status: parsed.expired ? 'expired' : 'active',
        expiresAtMs: parsed.payload.expiresAtMs,
        voteCounts: priorSlot
          ? { 1: priorSlot === 1 ? 1 : 0, 2: priorSlot === 2 ? 1 : 0, 3: priorSlot === 3 ? 1 : 0 }
          : { 1: 0, 2: 0, 3: 0 },
        totalVotes: priorSlot ? 1 : 0,
        myVoteSlot: priorSlot,
        options: parsed.payload.options.slice(0, 3).map((opt, idx) => ({
          slot: (idx + 1) as PollOptionSlot,
          id: opt.id,
          name: opt.name,
          tier: opt.tier,
          styleTag: opt.name.toLowerCase(),
          priceNgn: opt.priceNgn,
        })),
      });
      setSelectedSlot(priorSlot);
    }
  }, []);

  if (!poll) return null;

  const isClosed = poll.status !== 'active';

  const handleClose = () => {
    setPoll(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('poll');
      url.searchParams.delete('vote');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // ignore history errors
    }
  };

  const handleSubmitVote = async () => {
    if (!selectedSlot || isClosed || isVoting) return;

    if (poll.mode === 'server') {
      setIsVoting(true);
      try {
        const res = await apiFetch(`/api/polls/${encodeURIComponent(poll.token)}/vote`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ optionSlot: selectedSlot }),
        });
        const parsed = await readJsonSafely<{
          switched?: boolean;
          summary?: StylePollVoteSummary;
          code?: string;
          error?: string;
        }>(res, 'Could not record vote right now.');
        if (parsed.ok && parsed.data?.summary) {
          const updated = mapServerSummary(poll.token, parsed.data.summary);
          setPoll(updated);
          const pick = updated.options.find((o) => o.slot === selectedSlot);
          onNotify?.(
            parsed.data.switched
              ? `Switched your vote to ${pick?.name ?? 'new pick'}`
              : `Vote locked for ${pick?.name ?? 'your pick'}`,
            'emerald'
          );
        } else if (parsed.status === 410) {
          setPoll((prev) => (prev ? { ...prev, status: 'expired' } : prev));
          onNotify?.('This 24-hour poll has closed.', 'amber');
        } else {
          onNotify?.(parsed.errorMessage || 'Could not record vote right now.', 'amber');
        }
      } finally {
        setIsVoting(false);
      }
      return;
    }

    try {
      window.localStorage.setItem(`groomos_vote_${poll.token.slice(0, 24)}`, String(selectedSlot));
    } catch {
      // ignore storage errors
    }
    setPoll((prev) =>
      prev
        ? {
            ...prev,
            myVoteSlot: selectedSlot,
            totalVotes: 1,
            voteCounts: {
              1: selectedSlot === 1 ? 1 : 0,
              2: selectedSlot === 2 ? 1 : 0,
              3: selectedSlot === 3 ? 1 : 0,
            },
          }
        : prev
    );
    const pick = poll.options.find((o) => o.slot === selectedSlot);
    onNotify?.(`Vote recorded for ${pick?.name ?? 'your pick'}`, 'emerald');
  };

  const activeOption = poll.options.find((o) => o.slot === (selectedSlot ?? poll.myVoteSlot)) ?? poll.options[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="friend-vote-title"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-[#181512]/55 p-0 sm:p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-[#DDD6CA] bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl space-y-4">
        <div className="mx-auto h-1.5 w-10 rounded-full bg-[#DDD6CA] sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
              <span className="text-[#5C554E]">{poll.faceShapeLabel} face poll</span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                  isClosed
                    ? 'bg-[#A63A2B]/10 text-[#A63A2B]'
                    : 'bg-[#1F6F50]/10 text-[#1F6F50]'
                }`}
              >
                <Clock className="h-3 w-3" aria-hidden="true" />
                {poll.status === 'closed'
                  ? 'Closed'
                  : formatVoteTimeRemaining(poll.expiresAtMs)}
              </span>
            </div>
            <h2 id="friend-vote-title" className="mt-1 text-lg font-bold text-[#181512]">
              {isClosed ? 'This 24-hour poll has ended' : 'Help your friend pick a look'}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#5C554E]">
              {isClosed
                ? 'Voting links close after 24 hours. You can still book any pick directly.'
                : 'Pick 1, 2, or 3 below. Repeat voters can switch picks before the timer closes.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close poll"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#DDD6CA] bg-[#F5F2EC] text-[#181512] hover:bg-[#EAE5DC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-2">
          {(() => {
            const countsList = poll.options.map((o) => poll.voteCounts[o.slot] ?? 0);
            const maxVoteCount = countsList.length > 0 ? Math.max(...countsList) : 0;
            const leaderCount = maxVoteCount > 0 ? countsList.filter((c) => c === maxVoteCount).length : 0;
            return poll.options.map((opt, idx) => {
              const isSelected = selectedSlot === opt.slot;
              const count = poll.voteCounts[opt.slot] ?? 0;
              const pct = poll.totalVotes > 0 ? Math.round((count / poll.totalVotes) * 100) : 0;
              const isLeader = poll.totalVotes > 0 && count === maxVoteCount && leaderCount === 1;
              return (
                <button
                  key={opt.slot}
                  type="button"
                  disabled={isClosed}
                  onClick={() => setSelectedSlot(opt.slot)}
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-left transition-[border-color,box-shadow] duration-150 ${
                    isSelected
                      ? 'border-[#181512] bg-[#181512] text-[#F5F2EC]'
                      : isLeader
                      ? 'border-[#1F6F50]/45 bg-[#F5F2EC]/85 text-[#181512] hover:border-[#1F6F50]'
                      : 'border-[#DDD6CA] bg-[#F5F2EC]/70 text-[#181512] hover:border-[#9A5B2A]'
                  } disabled:opacity-80 space-y-1.5`}
                >
                  <div className="flex min-h-[36px] items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p
                        className={`text-[10px] font-semibold tabular-nums ${
                          isSelected ? 'text-[#D4A359]' : 'text-[#1F6F50]'
                        }`}
                      >
                        {opt.slot}. {opt.tier}
                        {poll.totalVotes > 0 && (
                          <span
                            key={`${opt.slot}-${count}-${pct}`}
                            className="vote-count-pop ml-1"
                          >
                            · {count} ({pct}%)
                            {isLeader ? ' · Leading' : ''}
                          </span>
                        )}
                      </p>
                      <p className="text-sm font-semibold truncate">{opt.name}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {opt.priceNgn ? (
                        <span className="text-xs font-semibold tabular-nums">
                          {formatNaira(opt.priceNgn)}
                        </span>
                      ) : null}
                      {isSelected && (
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#1F6F50] text-white">
                          <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />
                        </span>
                      )}
                    </div>
                  </div>
                  {poll.totalVotes > 0 && (
                    <SpringVoteBar
                      percentage={pct}
                      voteCount={count}
                      totalVotes={poll.totalVotes}
                      label={opt.name}
                      isSelected={isSelected}
                      isLeader={isLeader}
                      revealDelayMs={idx * 65}
                    />
                  )}
                </button>
              );
            });
          })()}
        </div>

        <div className="grid grid-cols-1 gap-2">
          {!isClosed && (
            <button
              type="button"
              disabled={!selectedSlot || isVoting}
              onClick={() => void handleSubmitVote()}
              className="w-full min-h-[46px] rounded-xl bg-[#9A5B2A] text-xs font-semibold text-white hover:bg-[#824B22] disabled:opacity-45 transition-colors"
            >
              {isVoting
                ? 'Saving vote…'
                : poll.myVoteSlot && poll.myVoteSlot === selectedSlot
                ? 'Vote saved — tap to keep'
                : poll.myVoteSlot
                ? 'Switch my vote'
                : 'Cast my vote'}
            </button>
          )}
          {onBookStyle && activeOption && (
            <button
              type="button"
              onClick={() => {
                onBookStyle(activeOption.styleTag, activeOption.name);
                handleClose();
              }}
              className="inline-flex w-full min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] text-xs font-semibold text-[#181512] hover:border-[#9A5B2A] transition-colors"
            >
              <CalendarCheck className="h-3.5 w-3.5 text-[#9A5B2A]" aria-hidden="true" />
              <span>Book “{activeOption.name}”</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
