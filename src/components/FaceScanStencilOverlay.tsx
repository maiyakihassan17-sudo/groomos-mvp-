import React from 'react';
import { Sparkles } from 'lucide-react';
import {
  HEADWEAR_CUE_META,
  STENCIL_OPTIONS,
  STENCIL_SHAPE_PATHS,
  type HeadwearFramingCue,
  type LightingFramingReport,
  type StencilOption,
} from '../utils/hybridFaceGeometry';

interface FaceScanStencilOverlayProps {
  /** Currently selected stencil overlay shape (or 'Off'). */
  stencil: StencilOption;
  /** Shows the smooth sweeping scan line & pulsing reticle rings while analyzing. */
  isAnalyzing?: boolean;
  /** Optional status label shown during analysis. */
  analyzingLabel?: string;
  /** Optional dark-backdrop mode (true on live camera feed or captured portrait). */
  overMedia?: boolean;
  /** Optional lighting/framing report badge. */
  lightingReport?: LightingFramingReport | null;
  /** When false, renders quiet corner brackets only so idle placeholder copy stays crisp. */
  showShapePath?: boolean;
}

/**
 * Pure visual overlay rendered directly inside the Style Scan capture/preview viewport.
 * Renders crisp SVG face-shape stencil paths and a smooth cognac/brass scanning pulse
 * animation when `isAnalyzing` is true (respecting prefers-reduced-motion via index.css).
 */
export const FaceScanStencilOverlay: React.FC<FaceScanStencilOverlayProps> = ({
  stencil,
  isAnalyzing = false,
  analyzingLabel = 'Analyzing facial structure…',
  overMedia = false,
  lightingReport = null,
  showShapePath = true,
}) => {
  const stencilPath =
    showShapePath && stencil !== 'Off' ? STENCIL_SHAPE_PATHS[stencil] : null;
  const strokeMain = overMedia ? '#F5F2EC' : '#9A5B2A';
  const strokeAccent = overMedia ? '#D4A359' : '#9A5B2A';

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden"
      aria-hidden={isAnalyzing ? undefined : true}
    >
      {/* Subtle vignette while scanning so pulsing geometry stays crisp */}
      {isAnalyzing && (
        <div
          className={`absolute inset-0 transition-opacity duration-300 ${
            overMedia ? 'bg-[#181512]/38' : 'bg-[#9A5B2A]/[0.06]'
          }`}
        />
      )}

      {/* Concentric breathing pulse rings centered on face zone when analyzing */}
      {isAnalyzing && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span
            className="scan-pulse-ring absolute h-[62%] w-[54%] rounded-[50%] border border-[#D4A359]/80"
            aria-hidden="true"
          />
          <span
            className="scan-pulse-ring-delay absolute h-[62%] w-[54%] rounded-[50%] border border-[#9A5B2A]/65"
            aria-hidden="true"
          />
        </div>
      )}

      {/* Sweeping vertical scan beam (cognac/champagne gold gradient — zero neon) */}
      {isAnalyzing && (
        <div
          className="scan-sweep-line absolute inset-x-4 top-0 h-16"
          aria-hidden="true"
        >
          <div className="h-full w-full bg-gradient-to-b from-transparent via-[#D4A359]/22 to-[#D4A359]/45" />
          <div className="h-[2px] w-full rounded-full bg-gradient-to-r from-transparent via-[#D4A359] to-transparent shadow-[0_0_12px_rgba(212,163,89,0.65)]" />
        </div>
      )}

      {/* SVG Face Stencil & Editorial Corner Framing Reticles */}
      <svg
        viewBox="0 0 300 375"
        className={`h-full w-full ${isAnalyzing ? 'scan-reticle-breathe' : ''}`}
        fill="none"
        aria-hidden="true"
      >
        {/* Corner brackets */}
        <path
          d="M36 74 L36 48 L62 48 M238 48 L264 48 L264 74 M36 286 L36 312 L62 312 M238 312 L264 312 L264 286"
          stroke={isAnalyzing ? strokeAccent : strokeMain}
          strokeOpacity={isAnalyzing ? '0.92' : overMedia ? '0.78' : '0.45'}
          strokeWidth={isAnalyzing ? '2.5' : '2'}
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Selected Stencil Shape Path */}
        {stencilPath && (
          <>
            <path
              d={stencilPath.d}
              stroke={isAnalyzing ? strokeAccent : strokeMain}
              strokeOpacity={isAnalyzing ? '0.95' : overMedia ? '0.88' : '0.58'}
              strokeWidth={isAnalyzing ? '2.2' : '1.9'}
              strokeDasharray={isAnalyzing ? '7 4' : '6 5'}
            />
            {/* Minimal landmark guide ticks: forehead, cheekbones, chin */}
            <line
              x1="150"
              y1="88"
              x2="150"
              y2="104"
              stroke={strokeAccent}
              strokeOpacity={isAnalyzing ? '0.9' : '0.45'}
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <line
              x1="84"
              y1="176"
              x2="102"
              y2="176"
              stroke={strokeAccent}
              strokeOpacity={isAnalyzing ? '0.9' : '0.45'}
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <line
              x1="198"
              y1="176"
              x2="216"
              y2="176"
              stroke={strokeAccent}
              strokeOpacity={isAnalyzing ? '0.9' : '0.45'}
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </>
        )}
      </svg>

      {/* Top lighting status badge (only when checked on-device) */}
      {lightingReport && !isAnalyzing && (
        <div className="absolute left-3 right-3 top-3 flex justify-center">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium backdrop-blur-md shadow-sm ${
              lightingReport.status === 'good'
                ? 'bg-[#1F6F50]/90 text-white'
                : 'bg-[#181512]/85 text-[#F5F2EC]'
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                lightingReport.status === 'good' ? 'bg-[#B7E4CE]' : 'bg-[#D4A359]'
              }`}
            />
            {lightingReport.headline}
          </span>
        </div>
      )}

      {/* Calm bottom analysis status readout */}
      {isAnalyzing && (
        <div
          role="status"
          aria-live="polite"
          className="absolute bottom-3 left-3 right-3 flex justify-center"
        >
          <span className="inline-flex items-center gap-2 rounded-full border border-[#D4A359]/40 bg-[#181512]/88 px-3.5 py-1.5 text-xs font-medium text-[#F5F2EC] shadow-lg backdrop-blur-md">
            <Sparkles className="h-3.5 w-3.5 text-[#D4A359]" aria-hidden="true" />
            <span>{analyzingLabel}</span>
          </span>
        </div>
      )}
    </div>
  );
};

interface FaceScanControlsProps {
  stencil: StencilOption;
  onSelectStencil: (next: StencilOption) => void;
  activeCue: HeadwearFramingCue | null;
  onToggleCue: (cue: HeadwearFramingCue) => void;
  disabled?: boolean;
}

const HEADWEAR_LIST: HeadwearFramingCue[] = ['hijab', 'durag', 'cap', 'braids', 'beard'];

export const FaceScanControls: React.FC<FaceScanControlsProps> = ({
  stencil,
  onSelectStencil,
  activeCue,
  onToggleCue,
  disabled = false,
}) => {
  return (
    <div className="mt-3 space-y-2.5">
      {/* Interactive Stencil Selector */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px] min-w-0">
          <span className="font-medium text-[#5C554E] whitespace-nowrap shrink-0">
            Stencil guide
          </span>
          {stencil !== 'Off' && (
            <span className="text-[#9A5B2A] font-medium truncate text-right">
              {STENCIL_SHAPE_PATHS[stencil].subtitle}
            </span>
          )}
        </div>
        <div
          role="group"
          aria-label="Face shape stencil guide"
          className="flex flex-wrap gap-1.5"
        >
          {STENCIL_OPTIONS.map((option) => {
            const active = stencil === option;
            return (
              <button
                key={option}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                onClick={() => onSelectStencil(option)}
                className={`min-h-[34px] shrink-0 rounded-lg border px-2.5 text-[11px] font-semibold transition-all duration-200 whitespace-nowrap disabled:opacity-50 ${
                  active
                    ? 'border-[#9A5B2A] bg-[#9A5B2A] text-white shadow-sm'
                    : 'border-[#DDD6CA] bg-[#FFFFFF] text-[#5C554E] hover:border-[#9A5B2A]/60 hover:text-[#181512]'
                }`}
              >
                {option}
              </button>
            );
          })}
        </div>
      </div>

      {/* Headwear & Framing Cues */}
      <div className="space-y-1">
        <span className="block text-[11px] font-medium text-[#5C554E]">
          Framing &amp; headwear cue (optional)
        </span>
        <div
          role="group"
          aria-label="Headwear and framing cues"
          className="flex flex-wrap gap-1.5"
        >
          {HEADWEAR_LIST.map((cue) => {
            const active = activeCue === cue;
            return (
              <button
                key={cue}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                onClick={() => onToggleCue(cue)}
                className={`min-h-[32px] rounded-lg border px-2.5 text-[11px] font-medium transition-all duration-200 whitespace-nowrap disabled:opacity-50 ${
                  active
                    ? 'border-[#181512] bg-[#181512] text-[#F5F2EC]'
                    : 'border-[#DDD6CA] bg-[#EAE5DC]/70 text-[#5C554E] hover:border-[#181512]/40 hover:text-[#181512]'
                }`}
              >
                {HEADWEAR_CUE_META[cue].label}
              </button>
            );
          })}
        </div>
        {activeCue && (
          <p
            role="status"
            aria-live="polite"
            className="rounded-lg border border-[#DDD6CA] bg-[#EAE5DC]/55 px-2.5 py-2 text-[11px] leading-relaxed text-[#5C554E]"
          >
            <span className="font-semibold text-[#181512]">
              {HEADWEAR_CUE_META[activeCue].label}:
            </span>{' '}
            {HEADWEAR_CUE_META[activeCue].guidance}
          </p>
        )}
      </div>
    </div>
  );
};
