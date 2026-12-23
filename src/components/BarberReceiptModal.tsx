import React, { useEffect, useState } from 'react';
import { Check, Copy, MapPin, MessageCircle, Scissors, X } from 'lucide-react';
import type { BarberReceiptPayload } from '../types/groomos';
import {
  buildBarberReceiptShareText,
  buildBarberReceiptWhatsAppUrl,
} from '../utils/shareAndRetention';

interface BarberReceiptModalProps {
  receipt: BarberReceiptPayload | null;
  onClose: () => void;
  onNotify: (message: string, tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian') => void;
}

export const BarberReceiptModal: React.FC<BarberReceiptModalProps> = ({
  receipt,
  onClose,
  onNotify,
}) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!receipt) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [receipt, onClose]);

  if (!receipt) return null;

  const shareText = buildBarberReceiptShareText(receipt);
  const whatsAppUrl = buildBarberReceiptWhatsAppUrl(receipt);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
    } catch {
      // Clipboard may be restricted in sandboxed browsers
    }
    setCopied(true);
    onNotify('Barber Receipt copied — ready to paste to your stylist', 'emerald');
    window.setTimeout(() => setCopied(false), 2200);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="barber-receipt-title"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-[340px] max-h-[92vh] overflow-y-auto rounded-3xl bg-[#FAFAFA] border border-[#E4E4E7] shadow-2xl">
        {/* Top Modal Controls */}
        <div className="flex items-center justify-between px-4 pt-3.5 pb-2">
          <span className="text-[11px] font-medium text-[#71717A] tabular-nums">
            9:16 Share Card
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Barber Receipt"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E4E4E7] bg-white text-[#09090B] hover:bg-[#F4F4F5]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* 9:16 Editorial Receipt Card */}
        <div className="mx-3 mb-3 rounded-2xl border border-[#E4E4E7] bg-white p-5 flex flex-col justify-between gap-4">
          {/* Header */}
          <div className="border-b border-dashed border-[#D4D4D8] pb-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold tracking-tight text-[#09090B]">
                <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                GroomOS Receipt
              </span>
              <span className="font-mono text-[11px] text-[#71717A] tabular-nums">
                {receipt.createdDateLabel}
              </span>
            </div>

            <div className="pt-1">
              <p className="text-[11px] font-medium text-[#059669]">{receipt.commitmentTier}</p>
              <h2
                id="barber-receipt-title"
                className="mt-0.5 text-lg font-bold text-[#09090B] leading-snug text-balance"
              >
                {receipt.styleName}
              </h2>
              <p className="mt-1 text-xs text-[#71717A]">
                {receipt.faceShape} face · {receipt.faceShapeSourceLabel}
              </p>
            </div>
          </div>

          {/* Stylist Brief */}
          <div className="space-y-1.5 border-b border-dashed border-[#D4D4D8] pb-3.5">
            <p className="text-[11px] font-semibold text-[#09090B]">
              Stylist instructions (guard / parting)
            </p>
            <p className="text-xs leading-relaxed text-[#52525B]">
              {receipt.guardOrPartingNote}
            </p>
          </div>

          {/* Week 1 vs Week 3 Grow-Out */}
          <div className="grid grid-cols-2 gap-3 border-b border-dashed border-[#D4D4D8] pb-3.5">
            <div className="space-y-1">
              <p className="text-[11px] font-semibold text-[#09090B]">Day 1 · Fresh</p>
              <p className="text-[11px] leading-relaxed text-[#71717A]">{receipt.weekOneNote}</p>
            </div>
            <div className="space-y-1 border-l border-[#F4F4F5] pl-3">
              <p className="text-[11px] font-semibold text-[#09090B] whitespace-nowrap">Week 2–3</p>
              <p className="text-[11px] leading-relaxed text-[#71717A]">
                {receipt.weekThreeNote}
              </p>
            </div>
          </div>

          {/* Price Range & Lifespan */}
          <div className="flex items-start justify-between gap-3 border-b border-dashed border-[#D4D4D8] pb-3.5">
            <div>
              <p className="text-[11px] text-[#71717A]">Estimated Abuja price</p>
              <p className="mt-0.5 text-base font-bold text-[#09090B] tabular-nums">
                {receipt.priceRangeLabel}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] text-[#71717A]">Lifespan</p>
              <p className="mt-0.5 text-xs font-semibold text-[#059669] tabular-nums">
                {receipt.expectedLifespan}
              </p>
            </div>
          </div>

          {/* Closest Studio Pin */}
          <div className="flex items-start gap-2.5 text-xs">
            <MapPin className="h-4 w-4 text-[#09090B] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-semibold text-[#09090B] truncate">{receipt.closestStudioLabel}</p>
              <p className="text-[11px] text-[#71717A] tabular-nums">
                {receipt.closestStudioDistrict} · {receipt.travelLabel}
              </p>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="px-3 pb-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B] hover:border-[#09090B] transition-colors whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#059669]" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy Receipt</span>
              </>
            )}
          </button>
          <a
            href={whatsAppUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#09090B] px-3 py-2 text-xs font-medium text-white hover:bg-[#27272A] transition-colors whitespace-nowrap"
          >
            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>WhatsApp</span>
          </a>
        </div>
      </div>
    </div>
  );
};
