import React, { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import type { GroomingLane } from '../types/groomos';

interface GroomingLaneToggleProps {
  value: GroomingLane;
  onChange: (lane: GroomingLane) => void;
  ariaLabel: string;
  size?: 'compact' | 'default';
  showActiveHint?: boolean;
  fullWidthOnMobile?: boolean;
  className?: string;
}

const LANE_OPTIONS: Array<{
  id: GroomingLane;
  label: string;
  hint: string;
  translateClass: string;
}> = [
  {
    id: 'masculine',
    label: 'Masculine',
    hint: 'Barbershops, fades & beard specs',
    translateClass: 'translate-x-0',
  },
  {
    id: 'feminine',
    label: 'Feminine',
    hint: 'Braids, wigs, silk press & salons',
    translateClass: 'translate-x-full',
  },
  {
    id: 'unisex',
    label: 'Unisex',
    hint: 'Balanced barbershop & salon matches',
    translateClass: 'translate-x-[200%]',
  },
];

function triggerLightHaptic(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(10);
    }
  } catch {
    // Silently ignore browsers that restrict navigator.vibrate
  }
}

export const GroomingLaneToggle: React.FC<GroomingLaneToggleProps> = ({
  value,
  onChange,
  ariaLabel,
  size = 'default',
  showActiveHint = false,
  fullWidthOnMobile = true,
  className = '',
}) => {
  const [pulseSeq, setPulseSeq] = useState(0);
  const [pressedLane, setPressedLane] = useState<GroomingLane | null>(null);
  const prevValueRef = useRef<GroomingLane>(value);

  useEffect(() => {
    if (prevValueRef.current !== value) {
      prevValueRef.current = value;
      setPulseSeq((s) => s + 1);
    }
  }, [value]);

  const activeOption =
    LANE_OPTIONS.find((opt) => opt.id === value) ?? LANE_OPTIONS[2];

  const handleSelect = (nextLane: GroomingLane) => {
    triggerLightHaptic();
    if (nextLane !== value) {
      setPulseSeq((s) => s + 1);
    } else {
      // Subtle tactile re-tap confirmation
      setPulseSeq((s) => s + 1);
    }
    onChange(nextLane);
  };

  const trackHeight = size === 'compact' ? 'min-h-[40px]' : 'min-h-[44px]';
  const widthClass = fullWidthOnMobile ? 'w-full sm:w-fit' : 'w-fit';

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div
        role="group"
        aria-label={ariaLabel}
        className={`relative grid ${widthClass} grid-cols-3 rounded-xl border border-[#DDD6CA] bg-[#EAE5DC] p-1 shadow-inner shadow-[#181512]/[0.04] select-none touch-manipulation`}
      >
        {/* Sliding spring-eased warm espresso active pill */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-1 left-1 w-[calc((100%-0.5rem)/3)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${activeOption.translateClass}`}
        >
          <div
            key={pulseSeq}
            className={`relative h-full w-full rounded-[10px] bg-[#181512] shadow-md shadow-[#181512]/20 ${
              pulseSeq > 0 ? 'animate-[lane-pill-pop_240ms_cubic-bezier(0.22,1,0.36,1)]' : ''
            }`}
          >
            {pulseSeq > 0 && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-[10px] border-2 border-[#9A5B2A]/70 animate-[lane-ring-pulse_320ms_ease-out_forwards]"
              />
            )}
          </div>
        </div>

        {LANE_OPTIONS.map((opt) => {
          const isActive = value === opt.id;
          const isPressed = pressedLane === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={isActive}
              onPointerDown={() => setPressedLane(opt.id)}
              onPointerUp={() => setPressedLane(null)}
              onPointerLeave={() => setPressedLane(null)}
              onPointerCancel={() => setPressedLane(null)}
              onClick={() => handleSelect(opt.id)}
              className={`relative z-10 inline-flex ${trackHeight} min-w-0 items-center justify-center gap-1 rounded-[10px] px-1.5 sm:px-3.5 text-[11px] sm:text-xs font-semibold transition-all duration-200 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9A5B2A] focus-visible:ring-offset-1 ${
                isPressed ? 'scale-[0.94]' : 'scale-100'
              } ${
                isActive
                  ? 'text-[#F5F2EC]'
                  : 'text-[#5C554E] hover:text-[#181512] active:scale-[0.95]'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="inline-flex h-3 w-3 shrink-0 items-center justify-center rounded-full bg-[#1F6F50] text-white transition-transform duration-200"
                >
                  <Check className="h-2 w-2 stroke-[3.5]" />
                </span>
              )}
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>

      {showActiveHint && (
        <p
          role="status"
          aria-live="polite"
          className="flex items-center gap-1.5 text-[11px] font-medium text-[#5C554E]"
        >
          <span
            aria-hidden="true"
            className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#1F6F50]"
          />
          <span className="truncate">
            <span className="font-semibold text-[#181512]">{activeOption.label}:</span>{' '}
            {activeOption.hint}
          </span>
        </p>
      )}
    </div>
  );
};
