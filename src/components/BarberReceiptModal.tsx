import React, { useEffect, useState } from 'react';
import { Check, Copy, MapPin, MessageCircle, Scissors, ShoppingBag, X } from 'lucide-react';
import type { BarberReceiptPayload, ProductItem } from '../types/groomos';
import {
  buildBarberReceiptShareText,
  buildBarberReceiptWhatsAppUrl,
} from '../utils/shareAndRetention';
import { formatNaira } from '../utils/groomLogic';

interface BarberReceiptModalProps {
  receipt: BarberReceiptPayload | null;
  careKitProduct?: ProductItem | null;
  creatorRef?: string | null;
  onAddToCart?: (product: ProductItem) => void;
  onClose: () => void;
  onNotify: (message: string, tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian') => void;
}

export const BarberReceiptModal: React.FC<BarberReceiptModalProps> = ({
  receipt,
  careKitProduct,
  creatorRef,
  onAddToCart,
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
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#181512]/55 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-[340px] max-h-[92vh] overflow-y-auto rounded-3xl bg-[#F5F2EC] border border-[#DDD6CA] shadow-2xl">
        {/* Top Modal Controls */}
        <div className="flex items-center justify-between px-4 pt-3.5 pb-2">
          <span className="text-[11px] font-medium text-[#5C554E] tabular-nums">
            9:16 Share Card
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Barber Receipt"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#DDD6CA] bg-white text-[#181512] hover:bg-[#EAE5DC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* 9:16 Editorial Receipt Card */}
        <div className="mx-3 mb-3 rounded-2xl border border-[#DDD6CA] bg-white p-5 flex flex-col justify-between gap-4">
          {/* Header */}
          <div className="border-b border-dashed border-[#DDD6CA] pb-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold tracking-tight text-[#181512]">
                <Scissors className="h-3.5 w-3.5 text-[#9A5B2A]" aria-hidden="true" />
                GroomOS Receipt
              </span>
              <span className="font-mono text-[11px] text-[#5C554E] tabular-nums">
                {receipt.createdDateLabel}
              </span>
            </div>

            <div className="pt-1">
              <p className="text-[11px] font-semibold text-[#1F6F50]">{receipt.commitmentTier}</p>
              <h2
                id="barber-receipt-title"
                className="mt-0.5 text-lg font-bold text-[#181512] leading-snug text-balance"
              >
                {receipt.styleName}
              </h2>
              <p className="mt-1 text-xs text-[#5C554E]">
                {receipt.faceShape} face · {receipt.faceShapeSourceLabel}
              </p>
            </div>
          </div>

          {/* Stylist Brief */}
          <div className="space-y-1.5 border-b border-dashed border-[#DDD6CA] pb-3.5">
            <p className="text-[11px] font-semibold text-[#181512]">
              Stylist instructions (guard / parting)
            </p>
            <p className="text-xs leading-relaxed text-[#5C554E]">
              {receipt.guardOrPartingNote}
            </p>
          </div>

          {/* Week 1 vs Week 3 Grow-Out */}
          <div className="grid grid-cols-2 gap-3 border-b border-dashed border-[#DDD6CA] pb-3.5">
            <div className="space-y-1">
              <p className="text-[11px] font-semibold text-[#181512]">Day 1 · Fresh</p>
              <p className="text-[11px] leading-relaxed text-[#5C554E]">{receipt.weekOneNote}</p>
            </div>
            <div className="space-y-1 border-l border-[#EAE5DC] pl-3">
              <p className="text-[11px] font-semibold text-[#181512] whitespace-nowrap">Week 2–3</p>
              <p className="text-[11px] leading-relaxed text-[#5C554E]">
                {receipt.weekThreeNote}
              </p>
            </div>
          </div>

          {/* Price Range & Lifespan */}
          <div className="flex items-start justify-between gap-3 border-b border-dashed border-[#DDD6CA] pb-3.5">
            <div>
              <p className="text-[11px] text-[#5C554E]">Estimated price</p>
              <p className="mt-0.5 text-base font-bold text-[#181512] tabular-nums">
                {receipt.priceRangeLabel}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] text-[#5C554E]">Lifespan</p>
              <p className="mt-0.5 text-xs font-semibold text-[#1F6F50] tabular-nums">
                {receipt.expectedLifespan}
              </p>
            </div>
          </div>

          {/* Closest Studio Pin */}
          <div className="flex items-start gap-2.5 text-xs">
            <MapPin className="h-4 w-4 text-[#9A5B2A] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-semibold text-[#181512] truncate">{receipt.closestStudioLabel}</p>
              <p className="text-[11px] text-[#5C554E] tabular-nums">
                {receipt.closestStudioDistrict} · {receipt.travelLabel}
              </p>
            </div>
          </div>

          {/* Scan-to-Shop Care Kit */}
          {careKitProduct && onAddToCart && (
            <div className="border-t border-dashed border-[#DDD6CA] pt-3 flex items-center justify-between gap-2.5">
              <div className="min-w-0">
                <p className="text-[10px] font-medium text-[#5C554E]">
                  Matched care kit{creatorRef ? ` · Creator ${creatorRef}` : ''}
                </p>
                <p className="text-xs font-semibold text-[#181512] truncate">
                  {careKitProduct.name}
                </p>
                <p className="text-[11px] font-semibold text-[#1F6F50] tabular-nums">
                  {formatNaira(careKitProduct.priceNgn)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onAddToCart(careKitProduct);
                  onNotify(`Added ${careKitProduct.name} to your bag`, 'emerald');
                }}
                className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-lg bg-[#181512] px-2.5 py-1.5 text-[11px] font-semibold text-[#F5F2EC] hover:bg-[#2F2A24] whitespace-nowrap"
              >
                <ShoppingBag className="h-3 w-3" aria-hidden="true" />
                <span>Add</span>
              </button>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="px-3 pb-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#DDD6CA] bg-white px-3 py-2 text-xs font-semibold text-[#181512] hover:border-[#181512] transition-colors whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#1F6F50]" aria-hidden="true" />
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
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#9A5B2A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#824B22] transition-colors whitespace-nowrap"
          >
            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>WhatsApp</span>
          </a>
        </div>
      </div>
    </div>
  );
};
