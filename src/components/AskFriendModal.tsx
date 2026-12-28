import React, { useEffect, useMemo, useState } from 'react';
import { Check, Clock, Copy, Link2, MessageCircle, RefreshCw, X } from 'lucide-react';
import type { BonusStyleOption, FaceShape, GroomingLane } from '../types/groomos';
import { apiFetch, readJsonSafely } from '../utils/apiClient';
import { formatNaira } from '../utils/formatters';
import {
  ASK_FRIEND_VOTE_TTL_MS,
  assignCommitmentTier,
  buildAskFriendShareText,
  buildAskFriendVoteUrl,
  buildAskFriendWhatsAppUrl,
  formatSourceBadgeLabel,
  formatVoteTimeRemaining,
} from '../utils/shareAndRetention';
import type { StylePollVoteSummary } from '../utils/stylePolls';
import { SpringVoteBar } from './SpringVoteBar';

interface AskFriendModalProps {
  isOpen: boolean;
  onClose: () => void;
  options: BonusStyleOption[];
  faceShape: FaceShape;
  secondaryShape?: FaceShape | null;
  groomingLane?: GroomingLane;
  city?: string;
  source: 'gemini' | 'manual';
  onBookStyle?: (styleTag: string, styleName: string) => void;
  onNotify: (message: string, tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian') => void;
}

export const AskFriendModal: React.FC<AskFriendModalProps> = ({
  isOpen,
  onClose,
  options,
  faceShape,
  secondaryShape = null,
  groomingLane = 'unisex',
  city = 'Abuja',
  source,
  onBookStyle,
  onNotify,
}) => {
  const [copiedMode, setCopiedMode] = useState<'link' | 'text' | null>(null);
  const [openedAtMs, setOpenedAtMs] = useState<number>(() => Date.now());
  const [serverToken, setServerToken] = useState<string | null>(null);
  const [pollSummary, setPollSummary] = useState<StylePollVoteSummary | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const topThree = useMemo(() => options.slice(0, 3), [options]);

  // Create a live 24-hour server-backed poll when opened (falls back to signed URL token offline)
  useEffect(() => {
    if (!isOpen || topThree.length === 0) return;
    const now = Date.now();
    setOpenedAtMs(now);
    setServerToken(null);
    setPollSummary(null);

    const controller = new AbortController();
    void (async () => {
      try {
        const res = await apiFetch('/api/polls', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            groomingLane,
            primaryShape: faceShape.toLowerCase(),
            secondaryShape: secondaryShape ? secondaryShape.toLowerCase() : null,
            city,
            includePortraitPreview: false,
            options: topThree.map((opt, idx) => ({
              id: opt.id,
              name: opt.name,
              tier: assignCommitmentTier(idx, opt.isTarget),
              styleTag: opt.mapFilterTag || opt.name.toLowerCase(),
              estimatedPriceNgn: opt.estimatedPriceNgn,
              whyItFits: opt.whyItFits,
            })),
          }),
        });
        const parsed = await readJsonSafely<{
          ok?: boolean;
          shareToken?: string;
          summary?: StylePollVoteSummary;
        }>(res, 'Could not start live poll');
        if (!controller.signal.aborted && parsed.ok && parsed.data?.shareToken && parsed.data.summary) {
          setServerToken(parsed.data.shareToken);
          setPollSummary(parsed.data.summary);
        }
      } catch {
        // Fallback to stateless signed URL link cleanly
      }
    })();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      controller.abort();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, topThree, faceShape, secondaryShape, groomingLane, city, onClose]);

  const fallbackUrl = useMemo(
    () =>
      isOpen && topThree.length > 0
        ? buildAskFriendVoteUrl(topThree, faceShape, source, undefined, openedAtMs)
        : '',
    [isOpen, topThree, faceShape, source, openedAtMs]
  );

  const shareUrl = useMemo(() => {
    if (serverToken && typeof window !== 'undefined') {
      return `${window.location.origin}${window.location.pathname}?poll=${encodeURIComponent(serverToken)}`;
    }
    return fallbackUrl;
  }, [serverToken, fallbackUrl]);

  if (!isOpen || topThree.length === 0) return null;

  const expiresAtMs = pollSummary
    ? new Date(pollSummary.expiresAtIso).getTime()
    : openedAtMs + ASK_FRIEND_VOTE_TTL_MS;
  const expiryLabel = formatVoteTimeRemaining(expiresAtMs, Date.now());
  const shareText = buildAskFriendShareText(topThree, faceShape, source, shareUrl);
  const whatsAppUrl = buildAskFriendWhatsAppUrl(topThree, faceShape, source, shareUrl);
  const voteCounts = pollSummary?.voteCounts ?? { 1: 0, 2: 0, 3: 0 };
  const totalVotes = pollSummary?.totalVotes ?? 0;

  const handleRefreshVotes = async () => {
    if (!serverToken) return;
    setIsRefreshing(true);
    try {
      const res = await apiFetch(`/api/polls/${encodeURIComponent(serverToken)}`, { method: 'GET' });
      const parsed = await readJsonSafely<{ summary?: StylePollVoteSummary }>(res, 'Unable to refresh votes');
      if (parsed.ok && parsed.data?.summary) {
        setPollSummary(parsed.data.summary);
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleCopy = async (mode: 'link' | 'text') => {
    const content = mode === 'link' ? shareUrl : shareText;
    try {
      await navigator.clipboard.writeText(content);
    } catch {
      // Clipboard may be blocked in restricted contexts
    }
    setCopiedMode(mode);
    onNotify(
      mode === 'link'
        ? '24-hour live poll link copied — share it before booking'
        : 'Comparison card & poll link copied for WhatsApp',
      'emerald'
    );
    window.setTimeout(() => setCopiedMode(null), 2200);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ask-friend-title"
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-[#181512]/55 p-0 sm:p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border border-[#DDD6CA] bg-white p-5 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl space-y-4">
        <div className="mx-auto h-1.5 w-10 rounded-full bg-[#DDD6CA] sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
              <span className="text-[#5C554E]">
                {faceShape} face · {formatSourceBadgeLabel(source)}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#1F6F50]/10 px-2 py-0.5 text-[10px] font-semibold text-[#1F6F50] tabular-nums">
                <Clock className="h-3 w-3" aria-hidden="true" />
                {pollSummary?.status === 'expired' ? 'Expired' : pollSummary?.status === 'closed' ? 'Closed' : expiryLabel}
              </span>
            </div>
            <h2 id="ask-friend-title" className="mt-1 text-lg font-bold text-[#181512]">
              Ask Friends to Vote
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#5C554E]">
              Share a 24-hour poll so friends vote 1, 2, or 3 with live tallies before you lock a chair.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Ask a Friend"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#DDD6CA] bg-[#F5F2EC] text-[#181512] hover:bg-[#EAE5DC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="divide-y divide-[#DDD6CA]/70 rounded-2xl border border-[#DDD6CA] bg-[#F5F2EC] px-4">
          {(() => {
            const countsList = topThree.map((_, idx) => voteCounts[(idx + 1) as 1 | 2 | 3] ?? 0);
            const maxVoteCount = countsList.length > 0 ? Math.max(...countsList) : 0;
            const leaderCount = maxVoteCount > 0 ? countsList.filter((c) => c === maxVoteCount).length : 0;
            return topThree.map((opt, idx) => {
              const slot = (idx + 1) as 1 | 2 | 3;
              const tier = assignCommitmentTier(idx, opt.isTarget);
              const count = voteCounts[slot] ?? 0;
              const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
              const isLeader = totalVotes > 0 && count === maxVoteCount && leaderCount === 1;
              return (
                <div key={opt.id} className="py-3 space-y-1.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-[#1F6F50] tabular-nums">
                        {slot}. {tier}
                        {totalVotes > 0 && (
                          <span
                            key={`${slot}-${count}-${pct}`}
                            className="vote-count-pop ml-1"
                          >
                            · {count} vote{count === 1 ? '' : 's'} ({pct}%)
                            {isLeader ? ' · Leading' : ''}
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 text-sm font-semibold text-[#181512]">{opt.name}</p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-[#5C554E] line-clamp-2">
                        {opt.whyItFits}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      {opt.estimatedPriceNgn ? (
                        <span className="text-xs font-semibold text-[#181512] tabular-nums">
                          {formatNaira(opt.estimatedPriceNgn)}
                        </span>
                      ) : null}
                      {onBookStyle && (
                        <button
                          type="button"
                          onClick={() => {
                            onBookStyle(opt.mapFilterTag || opt.name, opt.name);
                            onClose();
                          }}
                          className="text-[11px] font-semibold text-[#9A5B2A] hover:underline whitespace-nowrap"
                        >
                          Book this
                        </button>
                      )}
                    </div>
                  </div>
                  {totalVotes > 0 && (
                    <SpringVoteBar
                      percentage={pct}
                      voteCount={count}
                      totalVotes={totalVotes}
                      label={opt.name}
                      isLeader={isLeader}
                      revealDelayMs={idx * 65}
                    />
                  )}
                </div>
              );
            });
          })()}
        </div>

        {/* Live Poll Summary + Refresh */}
        {serverToken && (
          <div className="flex items-center justify-between gap-2 text-[11px] text-[#5C554E]">
            <span className="tabular-nums">
              {totalVotes} {totalVotes === 1 ? 'vote' : 'votes'} cast · Privacy-safe HMAC poll
            </span>
            <button
              type="button"
              disabled={isRefreshing}
              onClick={() => void handleRefreshVotes()}
              className="inline-flex items-center gap-1 font-semibold text-[#9A5B2A] hover:underline disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        )}

        {/* Compact 24-hour voting link box */}
        <div className="flex items-center gap-2 rounded-xl border border-[#DDD6CA] bg-[#EAE5DC]/60 px-3 py-2">
          <Link2 className="h-3.5 w-3.5 shrink-0 text-[#9A5B2A]" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[#5C554E]">
            {shareUrl}
          </span>
          <button
            type="button"
            onClick={() => void handleCopy('link')}
            className="min-h-[32px] shrink-0 rounded-lg border border-[#DDD6CA] bg-white px-2.5 text-[11px] font-semibold text-[#181512] hover:border-[#9A5B2A] transition-colors whitespace-nowrap"
          >
            {copiedMode === 'link' ? 'Copied!' : 'Copy link'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-0.5">
          <button
            type="button"
            onClick={() => void handleCopy('text')}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#DDD6CA] bg-white px-4 py-2 text-xs font-semibold text-[#181512] hover:border-[#181512] transition-colors whitespace-nowrap"
          >
            {copiedMode === 'text' ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#1F6F50]" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy Card</span>
              </>
            )}
          </button>
          <a
            href={whatsAppUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#9A5B2A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#824B22] transition-colors whitespace-nowrap"
          >
            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Share on WhatsApp</span>
          </a>
        </div>
      </div>
    </div>
  );
};
