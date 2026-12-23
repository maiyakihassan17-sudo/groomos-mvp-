import React, { useEffect, useState } from 'react';
import { Check, Copy, MessageCircle, X } from 'lucide-react';
import type { BonusStyleOption, FaceShape } from '../types/groomos';
import { formatNaira } from '../utils/formatters';
import {
  assignCommitmentTier,
  buildAskFriendShareText,
  buildAskFriendWhatsAppUrl,
  formatSourceBadgeLabel,
} from '../utils/shareAndRetention';

interface AskFriendModalProps {
  isOpen: boolean;
  onClose: () => void;
  options: BonusStyleOption[];
  faceShape: FaceShape;
  source: 'gemini' | 'manual';
  onNotify: (message: string, tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian') => void;
}

export const AskFriendModal: React.FC<AskFriendModalProps> = ({
  isOpen,
  onClose,
  options,
  faceShape,
  source,
  onNotify,
}) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || options.length === 0) return null;

  const topThree = options.slice(0, 3);
  const shareText = buildAskFriendShareText(topThree, faceShape, source);
  const whatsAppUrl = buildAskFriendWhatsAppUrl(topThree, faceShape, source);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
    } catch {
      // Clipboard may be blocked in restricted contexts
    }
    setCopied(true);
    onNotify('Co-sign comparison link copied for your group chat', 'emerald');
    window.setTimeout(() => setCopied(false), 2200);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ask-friend-title"
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] bg-white p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="mx-auto h-1.5 w-10 rounded-full bg-[#E4E4E7] sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-medium text-[#71717A]">
              {faceShape} face · {formatSourceBadgeLabel(source)}
            </p>
            <h2 id="ask-friend-title" className="mt-0.5 text-lg font-bold text-[#09090B]">
              Ask a Friend to Co-Sign
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#71717A]">
              Share your 3 matched picks so friends can vote 1, 2, or 3 before you lock a chair.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Ask a Friend"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#E4E4E7] text-[#09090B] hover:bg-[#F4F4F5]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="divide-y divide-[#F4F4F5] rounded-2xl border border-[#E4E4E7] bg-[#FAFAFA] px-4">
          {topThree.map((opt, idx) => {
            const tier = assignCommitmentTier(idx, opt.isTarget);
            return (
              <div key={opt.id} className="py-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#059669] tabular-nums">
                    {idx + 1}. {tier}
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-[#09090B]">{opt.name}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[#71717A] line-clamp-2">
                    {opt.whyItFits}
                  </p>
                </div>
                {opt.estimatedPriceNgn ? (
                  <span className="text-xs font-semibold text-[#09090B] tabular-nums shrink-0">
                    {formatNaira(opt.estimatedPriceNgn)}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-4 py-2 text-xs font-medium text-[#09090B] hover:border-[#09090B] transition-colors whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#059669]" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy Picks</span>
              </>
            )}
          </button>
          <a
            href={whatsAppUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#09090B] px-4 py-2 text-xs font-medium text-white hover:bg-[#27272A] transition-colors whitespace-nowrap"
          >
            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Send on WhatsApp</span>
          </a>
        </div>
      </div>
    </div>
  );
};
