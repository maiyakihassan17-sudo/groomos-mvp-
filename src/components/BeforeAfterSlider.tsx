import React, { useRef, useState } from 'react';
import { MoveHorizontal } from 'lucide-react';
import { clampComparisonPercent } from '../utils/groomLogic';

interface BeforeAfterSliderProps {
  beforeSrc: string;
  afterSrc: string;
  beforeAlt?: string;
  afterAlt?: string;
}

export const BeforeAfterSlider: React.FC<BeforeAfterSliderProps> = ({
  beforeSrc,
  afterSrc,
  beforeAlt = 'Original photo before hairstyle',
  afterAlt = 'Virtual try-on preview after hairstyle',
}) => {
  const [percent, setPercent] = useState(50);
  const [dragging, setDragging] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const updateFromClientX = (clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const rawPct = ((clientX - rect.left) / rect.width) * 100;
    setPercent(clampComparisonPercent(rawPct));
  };

  return (
    <div className="space-y-2.5">
      <div
        ref={containerRef}
        onPointerDown={(e) => {
          setDragging(true);
          updateFromClientX(e.clientX);
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!dragging) return;
          updateFromClientX(e.clientX);
        }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        className="relative aspect-[3/4] w-full max-w-md mx-auto overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] select-none touch-none cursor-ew-resize"
      >
        {/* Base Layer: After Preview */}
        <img
          src={afterSrc}
          alt={afterAlt}
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover object-top"
        />

        {/* Clipped Layer: Before Selfie */}
        <div
          aria-hidden="true"
          style={{ clipPath: `inset(0 ${100 - percent}% 0 0)` }}
          className="absolute inset-0"
        >
          <img
            src={beforeSrc}
            alt={beforeAlt}
            draggable={false}
            className="h-full w-full object-cover object-top"
          />
        </div>

        {/* Minimal Divider & Handle */}
        <div
          aria-hidden="true"
          style={{ left: `${percent}%` }}
          className="pointer-events-none absolute top-0 bottom-0 -translate-x-1/2 flex flex-col items-center"
        >
          <div className="h-full w-0.5 bg-white shadow-sm" />
          <div className="absolute top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full border border-[#E4E4E7] bg-[#09090B] text-white shadow-md">
            <MoveHorizontal className="h-4 w-4" aria-hidden="true" />
          </div>
        </div>

        {/* Corner Labels */}
        <span className="pointer-events-none absolute top-3 left-3 rounded-md bg-[#09090B]/80 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
          Before
        </span>
        <span className="pointer-events-none absolute top-3 right-3 rounded-md bg-[#059669]/90 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
          After
        </span>
      </div>

      {/* Accessible Slider Input */}
      <div className="mx-auto max-w-md flex items-center gap-3 px-1">
        <span className="text-[11px] font-medium text-[#71717A] whitespace-nowrap">Before</span>
        <input
          type="range"
          min={5}
          max={95}
          value={percent}
          onChange={(e) => setPercent(clampComparisonPercent(Number(e.target.value)))}
          aria-label="Compare before and after hairstyle preview"
          className="w-full accent-[#09090B] cursor-pointer"
        />
        <span className="text-[11px] font-medium text-[#09090B] whitespace-nowrap">After</span>
      </div>
    </div>
  );
};
