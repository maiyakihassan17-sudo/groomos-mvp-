import React from 'react';
import { ArrowRight, Scissors, ShieldCheck, Sparkles, User } from 'lucide-react';
import type { OnboardingTrack } from '../types/groomos';

interface WelcomeGateProps {
  hasSavedDraft: boolean;
  onSelectTrack: (track: OnboardingTrack) => void;
  onBrowseFirst: () => void;
}

export const WelcomeGate: React.FC<WelcomeGateProps> = ({
  hasSavedDraft,
  onSelectTrack,
  onBrowseFirst,
}) => {
  return (
    <div className="min-h-screen bg-[#F5F2EC] text-[#181512] flex flex-col justify-between px-4 py-8 sm:py-12 pb-[calc(2rem+env(safe-area-inset-bottom))]">
      <div className="mx-auto w-full max-w-md flex-1 flex flex-col justify-center gap-6">
        {/* Brand Mark & Value Prop */}
        <header className="space-y-3 text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#DDD6CA] bg-white px-3.5 py-1.5 text-xs font-semibold tracking-tight text-[#181512]">
            <Sparkles className="h-3.5 w-3.5 text-[#1F6F50]" aria-hidden="true" />
            <span>GroomOS · Abuja · Lagos · Port Harcourt</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#181512]">
            Personal care, matched to you.
          </h1>
          <p className="text-sm leading-relaxed text-[#5C554E]">
            Pick how you want to start. You can switch roles or finish setup anytime.
          </p>
        </header>

        {/* Two Primary Role Cards */}
        <div className="space-y-3" role="group" aria-label="Choose your GroomOS account type">
          <button
            type="button"
            onClick={() => onSelectTrack('customer')}
            className="group w-full rounded-2xl border border-[#DDD6CA] bg-white p-5 text-left transition-colors hover:border-[#181512] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#181512]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#181512] text-white">
                <User className="h-5 w-5" aria-hidden="true" />
              </div>
              <ArrowRight
                className="h-5 w-5 text-[#5C554E] transition-transform group-hover:translate-x-0.5 group-hover:text-[#181512]"
                aria-hidden="true"
              />
            </div>
            <h2 className="mt-4 text-lg font-bold text-[#181512]">Customer</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#5C554E]">
              Scan your face shape, match local ₦ studios, lock deposits, and track touch-up reminders in under 60 seconds.
            </p>
            <p className="mt-3 text-[11px] font-semibold text-[#1F6F50]">
              {hasSavedDraft ? 'Resume your draft →' : 'Quick setup · Under 60s'}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onSelectTrack('salon_owner')}
            className="group w-full rounded-2xl border border-[#DDD6CA] bg-white p-5 text-left transition-colors hover:border-[#181512] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#181512]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#DDD6CA] bg-[#EAE5DC] text-[#181512]">
                <Scissors className="h-5 w-5" aria-hidden="true" />
              </div>
              <ArrowRight
                className="h-5 w-5 text-[#5C554E] transition-transform group-hover:translate-x-0.5 group-hover:text-[#181512]"
                aria-hidden="true"
              />
            </div>
            <h2 className="mt-4 text-lg font-bold text-[#181512]">Salon Owner</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#5C554E]">
              Add your studio pin, opening hours, active chairs, and full ₦ services menu. No API keys or technical setup needed.
            </p>
            <p className="mt-3 text-[11px] font-semibold text-[#5C554E]">
              Save draft anytime · Publish after review
            </p>
          </button>
        </div>

        {/* Browse First Escape Hatch */}
        <div className="pt-1 text-center space-y-3">
          <button
            type="button"
            onClick={onBrowseFirst}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#DDD6CA] bg-transparent px-4 py-2.5 text-sm font-semibold text-[#181512] hover:bg-white transition-colors"
          >
            Browse First
          </button>
          <p className="inline-flex items-center justify-center gap-1.5 text-[11px] text-[#5C554E]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#1F6F50]" aria-hidden="true" />
            <span>Drafts autosave privately on this device until you sign in.</span>
          </p>
        </div>
      </div>
    </div>
  );
};
