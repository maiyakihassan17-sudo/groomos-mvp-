import React, { useMemo, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronUp, Sparkles, Sun } from 'lucide-react';
import type { CityId, Gender } from '../types/groomos';
import {
  buildGlowUpTimingWindows,
  GLOW_UP_DISCLAIMER,
} from '../utils/monetizationAndTiming';

interface GlowUpTimingPillProps {
  city?: CityId;
  gender?: Gender;
  compact?: boolean;
  defaultOpen?: boolean;
}

export const GlowUpTimingPill: React.FC<GlowUpTimingPillProps> = ({
  city = 'Abuja',
  gender = 'women',
  compact = false,
  defaultOpen = false,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const windows = useMemo(() => buildGlowUpTimingWindows(city, gender), [city, gender]);
  const activeWindow = windows.find((w) => w.active) ?? windows[0];

  return (
    <div className="rounded-2xl border border-[#E4E4E7] bg-white overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className={`flex w-full items-center justify-between gap-2 text-left transition-colors hover:bg-[#FAFAFA] ${
          compact ? 'px-3 py-2 min-h-[40px]' : 'px-3.5 py-2.5 min-h-[44px]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#D97706]/10 text-[#D97706]">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[#09090B] truncate">
              Glow-Up Timing · <span className="text-[#D97706]">{activeWindow.title}</span>
            </p>
            {!compact && (
              <p className="text-[11px] text-[#71717A] truncate">
                Optional ritual cue · {city} weather check
              </p>
            )}
          </div>
        </div>
        {open ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-[#71717A]" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-[#71717A]" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div className="border-t border-[#F4F4F5] bg-[#FAFAFA] px-3.5 py-3 space-y-2.5">
          <div className="flex items-start gap-2 rounded-xl border border-[#E4E4E7] bg-white p-2.5 text-[11px] text-[#52525B]">
            <Sun className="h-3.5 w-3.5 shrink-0 text-[#D97706] mt-0.5" aria-hidden="true" />
            <span className="leading-relaxed">{activeWindow.weatherCheckpoint}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {windows.map((win) => (
              <div
                key={win.id}
                className={`rounded-xl border px-3 py-2 text-[11px] ${
                  win.active
                    ? 'border-[#09090B] bg-white'
                    : 'border-[#E4E4E7] bg-white/70'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="font-semibold text-[#09090B]">{win.title}</span>
                  {win.active && (
                    <span className="text-[10px] font-semibold text-[#059669]">Now</span>
                  )}
                </div>
                <p className="mt-0.5 text-[#71717A] inline-flex items-center gap-1 tabular-nums">
                  <CalendarDays className="h-3 w-3" aria-hidden="true" />
                  {win.windowLabel}
                </p>
                <p className="mt-1 text-[#52525B] leading-snug">{win.bestFor}</p>
              </div>
            ))}
          </div>

          <p className="text-[10px] leading-relaxed text-[#71717A]">
            {GLOW_UP_DISCLAIMER}
          </p>
        </div>
      )}
    </div>
  );
};
