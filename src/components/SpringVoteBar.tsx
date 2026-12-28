import React, { useEffect, useRef, useState } from 'react';

interface SpringVoteBarProps {
  /** Target vote share percentage (0–100). */
  percentage: number;
  /** Raw vote count used to trigger sheen pulse when votes increment. */
  voteCount: number;
  /** Total votes cast in the poll. */
  totalVotes: number;
  /** Human-readable option name for accessible progressbar labeling. */
  label: string;
  /** Whether the parent option card is currently selected (dark espresso surface). */
  isSelected?: boolean;
  /** Whether this option is the sole current leader with at least 1 vote. */
  isLeader?: boolean;
  /** Optional stagger delay on initial reveal in milliseconds. */
  revealDelayMs?: number;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

/**
 * GPU-accelerated spring progress bar for live GroomOS style poll vote counts.
 * Uses `transform: scaleX()` with a spring-pop cubic-bezier curve, staggered mount
 * reveal, sheen pulse on vote gains, and full `prefers-reduced-motion` support.
 */
export const SpringVoteBar: React.FC<SpringVoteBarProps> = ({
  percentage,
  voteCount,
  totalVotes,
  label,
  isSelected = false,
  isLeader = false,
  revealDelayMs = 0,
}) => {
  const safeTarget = clampPct(percentage);
  const [renderedPct, setRenderedPct] = useState(0);
  const [sheenTick, setSheenTick] = useState(0);
  const hasMountedRef = useRef(false);
  const prevCountRef = useRef(voteCount);

  useEffect(() => {
    const reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduceMotion) {
      hasMountedRef.current = true;
      setRenderedPct(safeTarget);
      return;
    }

    if (!hasMountedRef.current) {
      let rafInner = 0;
      let timerId = 0;
      const startReveal = () => {
        rafInner = window.requestAnimationFrame(() => {
          hasMountedRef.current = true;
          setRenderedPct(safeTarget);
        });
      };
      if (revealDelayMs > 0) {
        timerId = window.setTimeout(startReveal, revealDelayMs);
      } else {
        rafInner = window.requestAnimationFrame(startReveal);
      }
      return () => {
        window.clearTimeout(timerId);
        window.cancelAnimationFrame(rafInner);
      };
    }

    setRenderedPct(safeTarget);
    if (voteCount > prevCountRef.current) {
      setSheenTick((t) => t + 1);
    }
    prevCountRef.current = voteCount;
  }, [safeTarget, voteCount, revealDelayMs]);

  const trackClass = isSelected ? 'bg-[#F5F2EC]/20' : 'bg-[#DDD6CA]';
  const fillClass = isSelected
    ? 'bg-[#D4A359]'
    : isLeader
    ? 'bg-[#1F6F50]'
    : 'bg-[#9A5B2A]';

  return (
    <div
      role="progressbar"
      aria-label={`${label} vote share`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(safeTarget)}
      aria-valuetext={`${voteCount} ${voteCount === 1 ? 'vote' : 'votes'} (${Math.round(safeTarget)}%)`}
      className={`vote-bar-track relative h-1.5 w-full overflow-hidden rounded-full ${trackClass}`}
    >
      <div
        data-testid="spring-vote-bar-fill"
        className={`vote-bar-fill relative h-full w-full rounded-full ${fillClass}`}
        style={{
          transform: `scaleX(${renderedPct / 100})`,
        }}
      >
        {sheenTick > 0 && totalVotes > 0 && safeTarget > 0 && (
          <span
            key={sheenTick}
            className="vote-bar-sheen pointer-events-none absolute inset-0"
            aria-hidden="true"
          />
        )}
      </div>
    </div>
  );
};
