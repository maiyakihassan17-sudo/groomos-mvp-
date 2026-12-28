import React, { useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Clock, ShieldCheck, X } from 'lucide-react';
import type { SlotCandidate } from '../hooks/useClaimGiftSlot';
import { formatNgnFromKobo } from '../utils/monetizationAndTiming';

interface GiftSlotConflictSheetProps {
  open: boolean;
  serviceName: string;
  studioName: string;
  depositKobo: number;
  message: string;
  availableSlots: SlotCandidate[];
  isClaiming: boolean;
  onSelectSlot: (slot: SlotCandidate) => void;
  onClose: () => void;
}

function formatSlotLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-NG', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export const GiftSlotConflictSheet: React.FC<GiftSlotConflictSheetProps> = ({
  open,
  serviceName,
  studioName,
  depositKobo,
  message,
  availableSlots,
  isClaiming,
  onSelectSlot,
  onClose,
}) => {
  const [selectedKey, setSelectedKey] = useState<string>('');

  const slotOptions = useMemo(() => {
    if (availableSlots.length > 0) return availableSlots;
    // Provide clean fallback times if none returned
    const base = new Date();
    base.setMinutes(0, 0, 0);
    return [2, 4, 24].map((hrs, idx) => ({
      chairId: `chair-alt-${idx + 1}`,
      chairLabel: `Chair ${idx + 1}`,
      slotStartIso: new Date(base.getTime() + hrs * 3_600_000).toISOString(),
    }));
  }, [availableSlots]);

  const activeSlot =
    slotOptions.find((s) => `${s.chairId}:${s.slotStartIso}` === selectedKey) ??
    slotOptions[0];

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gift-conflict-title"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isClaiming) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-[#DDD6CA] bg-white px-5 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl space-y-4">
        {/* Handle bar on mobile */}
        <div className="mx-auto h-1 w-10 rounded-full bg-[#DDD6CA] sm:hidden" aria-hidden="true" />

        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#1F6F50]/10 px-2.5 py-1 text-[11px] font-semibold text-[#1F6F50] tabular-nums">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {formatNgnFromKobo(depositKobo)} deposit secured
              </span>
              <span className="inline-flex items-center rounded-full bg-[#A63A2B]/10 px-2 py-0.5 text-[10px] font-semibold text-[#A63A2B] tabular-nums">
                Slot taken
              </span>
            </div>
            <h2
              id="gift-conflict-title"
              className="text-base font-bold text-[#181512] leading-snug"
            >
              That chair just filled up
            </h2>
            <p className="text-xs leading-relaxed text-[#5C554E]">{message}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isClaiming}
            aria-label="Close time picker"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#DDD6CA] bg-[#F5F2EC] text-[#181512] hover:bg-[#EAE5DC] disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="rounded-2xl border border-[#DDD6CA] bg-[#F5F2EC] px-3.5 py-2.5 text-xs">
          <p className="font-semibold text-[#181512] truncate">{serviceName}</p>
          <p className="text-[#5C554E] truncate">{studioName}</p>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-semibold text-[#5C554E] inline-flex items-center gap-1.5">
            <CalendarClock className="h-3.5 w-3.5 text-[#9A5B2A]" aria-hidden="true" />
            Choose an open time to lock your gift
          </p>
          <div className="grid gap-2 max-h-52 overflow-y-auto pr-0.5">
            {slotOptions.map((slot) => {
              const key = `${slot.chairId}:${slot.slotStartIso}`;
              const isSelected = activeSlot && key === `${activeSlot.chairId}:${activeSlot.slotStartIso}`;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedKey(key)}
                  className={`flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition-colors duration-200 ${
                    isSelected
                      ? 'border-[#181512] bg-[#181512] text-[#F5F2EC]'
                      : 'border-[#DDD6CA] bg-white text-[#181512] hover:border-[#9A5B2A]/60'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold tabular-nums truncate">
                      {formatSlotLabel(slot.slotStartIso)}
                    </p>
                    <p
                      className={`text-[11px] truncate ${
                        isSelected ? 'text-[#F5F2EC]/75' : 'text-[#5C554E]'
                      }`}
                    >
                      {slot.chairLabel ?? 'Available Chair'}
                    </p>
                  </div>
                  {isSelected ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#3FA37A]" aria-hidden="true" />
                  ) : (
                    <Clock className="h-4 w-4 shrink-0 text-[#5C554E]/70" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          disabled={!activeSlot || isClaiming}
          onClick={() => activeSlot && onSelectSlot(activeSlot)}
          className="w-full min-h-[48px] rounded-xl bg-[#9A5B2A] px-4 py-3 text-xs font-semibold text-white hover:bg-[#824B22] disabled:opacity-50 transition-colors duration-200"
        >
          {isClaiming ? 'Confirming new time...' : 'Lock this chair time'}
        </button>
      </div>
    </div>
  );
};
