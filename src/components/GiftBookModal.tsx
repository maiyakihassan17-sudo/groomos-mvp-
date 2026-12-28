import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Gift,
  Globe2,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { PaymentMode, ShopLocation, ShopService } from '../types/groomos';
import { apiFetch, readJsonSafely } from '../utils/apiClient';
import {
  formatDiasporaReference,
  formatNgnFromKobo,
  type GiftBookingRecord,
} from '../utils/monetizationAndTiming';
import { useClaimGiftSlot, type SlotCandidate } from '../hooks/useClaimGiftSlot';
import { GiftSlotConflictSheet } from './GiftSlotConflictSheet';

interface GiftBookModalProps {
  open: boolean;
  shop: ShopLocation | null;
  service: ShopService | null;
  paymentMode: PaymentMode;
  defaultSenderName?: string;
  onClose: () => void;
  onNotify: (message: string, tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian') => void;
}

export const GiftBookModal: React.FC<GiftBookModalProps> = ({
  open,
  shop,
  service,
  paymentMode,
  defaultSenderName = '',
  onClose,
  onNotify,
}) => {
  const [senderName, setSenderName] = useState(defaultSenderName);
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [giftNote, setGiftNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [fundingSandbox, setFundingSandbox] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdGift, setCreatedGift] = useState<GiftBookingRecord | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  const selectedSlotIso = useMemo(() => {
    const d = new Date();
    d.setHours(d.getHours() + 3, 0, 0, 0);
    return d.toISOString();
  }, [open]);

  const { state: claimState, claimSlot, resetToIdle } = useClaimGiftSlot(
    createdGift?.claimToken ?? '',
    createdGift?.status ?? 'pending_funding'
  );

  if (!open || !shop || !service) return null;

  const depositKobo = service.depositNgn * 100;
  const fxRef = formatDiasporaReference(depositKobo);

  const handleCreateGift = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!senderName.trim() || !recipientName.trim()) {
      setErrorMsg('Please enter both your name and the recipient’s name.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/gifts', {
        method: 'POST',
        body: JSON.stringify({
          shopId: shop.id,
          serviceId: service.id,
          senderName: senderName.trim(),
          recipientName: recipientName.trim(),
          recipientPhone: recipientPhone.trim() || undefined,
          note: giftNote.trim() || undefined,
        }),
      });
      const parsed = await readJsonSafely<{ gift?: GiftBookingRecord }>(
        res,
        'Could not create the gift voucher right now.'
      );
      if (!parsed.ok || !parsed.data?.gift) {
        setErrorMsg(parsed.errorMessage ?? 'Could not create the gift voucher.');
        return;
      }
      setCreatedGift(parsed.data.gift);
      onNotify('Gift voucher created — ready for deposit funding.', 'emerald');
    } catch {
      setErrorMsg('Network issue — please retry creating the gift.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSandboxFund = async () => {
    if (!createdGift) return;
    setFundingSandbox(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch(`/api/gifts/${encodeURIComponent(createdGift.claimToken)}/sandbox-fund`, {
        method: 'POST',
      });
      const parsed = await readJsonSafely<{ gift?: GiftBookingRecord }>(
        res,
        'Could not complete sandbox funding.'
      );
      if (!parsed.ok || !parsed.data?.gift) {
        setErrorMsg(parsed.errorMessage ?? 'Sandbox funding failed.');
        return;
      }
      setCreatedGift(parsed.data.gift);
      onNotify('Sandbox deposit reconciled via HMAC webhook.', 'emerald');
    } catch {
      setErrorMsg('Network issue while confirming sandbox deposit.');
    } finally {
      setFundingSandbox(false);
    }
  };

  const handleCopyLink = async () => {
    if (!createdGift) return;
    const shareText = `You’ve been gifted a ${createdGift.serviceName} deposit (${formatNgnFromKobo(
      createdGift.depositKobo
    )}) at ${createdGift.shopName}, ${createdGift.district}. Claim code: ${createdGift.claimToken}`;
    try {
      await navigator.clipboard.writeText(shareText);
    } catch {
      // Clipboard may be blocked in sandboxed iframe
    }
    setCopiedToken(true);
    onNotify('Gift claim code copied for WhatsApp.', 'emerald');
    window.setTimeout(() => setCopiedToken(false), 2000);
  };

  const handleClaimAttempt = async (slot: SlotCandidate) => {
    await claimSlot(slot);
  };

  const handleResetAndClose = () => {
    setCreatedGift(null);
    setErrorMsg(null);
    resetToIdle();
    onClose();
  };

  const effectiveStatus =
    claimState.kind === 'claimed'
      ? 'slot_claimed'
      : claimState.kind === 'conflict'
      ? 'funded'
      : claimState.kind === 'expired'
      ? 'expired'
      : createdGift?.status ?? 'pending_funding';

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="gift-book-title"
        className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 backdrop-blur-[2px]"
        onClick={(e) => {
          if (e.target === e.currentTarget) handleResetAndClose();
        }}
      >
        <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-[#E4E4E7] bg-white px-5 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl space-y-4">
          <div className="mx-auto h-1 w-10 rounded-full bg-[#E4E4E7] sm:hidden" aria-hidden="true" />

          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#059669]">
                <Globe2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Gift / Diaspora Book</span>
                {paymentMode === 'sandbox' && (
                  <span className="rounded bg-[#D97706]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#D97706]">
                    Sandbox
                  </span>
                )}
              </div>
              <h2 id="gift-book-title" className="text-base font-bold text-[#09090B]">
                Pre-pay a verified studio deposit
              </h2>
              <p className="text-xs text-[#71717A] leading-relaxed">
                Fund a chair deposit in ₦ for family or friends in {shop.city ?? 'Abuja'}. They pick their preferred slot anytime.
              </p>
            </div>
            <button
              type="button"
              onClick={handleResetAndClose}
              aria-label="Close gift booking"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B] hover:bg-[#F4F4F5]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Authoritative NGN + Informational FX */}
          <div className="rounded-2xl border border-[#E4E4E7] bg-[#FAFAFA] p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#09090B] truncate">{service.name}</span>
              <span className="text-sm font-bold text-[#09090B] tabular-nums shrink-0">
                {fxRef.ngnLabel}
              </span>
            </div>
            <p className="text-[11px] text-[#71717A] truncate">
              {shop.name} · {shop.district}
            </p>
            <p className="text-[11px] font-medium text-[#52525B] tabular-nums pt-0.5">
              Indicative diaspora ref: {fxRef.usdApproxLabel} · {fxRef.gbpApproxLabel}
            </p>
            <p className="text-[10px] text-[#71717A]">{fxRef.note}</p>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-[#D97706]/30 bg-[#D97706]/10 px-3 py-2 text-xs text-[#92400E]">
              {errorMsg}
            </div>
          )}

          {!createdGift ? (
            <form onSubmit={handleCreateGift} className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="gift-sender" className="text-xs font-medium text-[#09090B]">
                  Your name (sender)
                </label>
                <input
                  id="gift-sender"
                  type="text"
                  required
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  placeholder="e.g. Tolu Adeyemi (London)"
                  className="w-full min-h-[44px] rounded-xl border border-[#E4E4E7] bg-white px-3 text-sm text-[#09090B] placeholder:text-[#A1A1AA] focus:border-[#09090B] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="gift-recipient" className="text-xs font-medium text-[#09090B]">
                  Recipient name
                </label>
                <input
                  id="gift-recipient"
                  type="text"
                  required
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="e.g. Amaka Okafor"
                  className="w-full min-h-[44px] rounded-xl border border-[#E4E4E7] bg-white px-3 text-sm text-[#09090B] placeholder:text-[#A1A1AA] focus:border-[#09090B] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="gift-phone" className="text-xs font-medium text-[#09090B]">
                  Recipient WhatsApp / phone (optional)
                </label>
                <input
                  id="gift-phone"
                  type="tel"
                  value={recipientPhone}
                  onChange={(e) => setRecipientPhone(e.target.value)}
                  placeholder="+234 803 000 0000"
                  className="w-full min-h-[44px] rounded-xl border border-[#E4E4E7] bg-white px-3 text-sm text-[#09090B] placeholder:text-[#A1A1AA] focus:border-[#09090B] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="gift-note" className="text-xs font-medium text-[#09090B]">
                  Short note (optional)
                </label>
                <input
                  id="gift-note"
                  type="text"
                  maxLength={120}
                  value={giftNote}
                  onChange={(e) => setGiftNote(e.target.value)}
                  placeholder="Treat yourself before the wedding!"
                  className="w-full min-h-[44px] rounded-xl border border-[#E4E4E7] bg-white px-3 text-sm text-[#09090B] placeholder:text-[#A1A1AA] focus:border-[#09090B] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#09090B] px-4 py-3 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-50 transition-colors"
              >
                <Gift className="h-4 w-4" aria-hidden="true" />
                <span>{submitting ? 'Generating gift voucher...' : `Create Gift (${fxRef.ngnLabel} deposit)`}</span>
              </button>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="rounded-2xl border border-[#E4E4E7] bg-white p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#71717A]">Voucher status</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      effectiveStatus === 'slot_claimed' || effectiveStatus === 'funded'
                        ? 'bg-[#059669]/10 text-[#059669]'
                        : 'bg-[#D97706]/10 text-[#D97706]'
                    }`}
                  >
                    {effectiveStatus === 'pending_funding'
                      ? 'Awaiting funding'
                      : effectiveStatus === 'funded'
                      ? 'Funded · Ready to claim'
                      : effectiveStatus === 'slot_claimed'
                      ? 'Slot claimed'
                      : effectiveStatus}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#71717A]">Claim code</span>
                  <span className="font-mono font-semibold text-[#09090B]">{createdGift.claimToken}</span>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#71717A]">Transfer account</span>
                  <span className="font-mono text-[#09090B] tabular-nums">
                    {createdGift.virtualAccountNumber}
                  </span>
                </div>

                <p className="text-[11px] text-[#71717A]">{createdGift.bankName}</p>
              </div>

              {effectiveStatus === 'pending_funding' && (
                <button
                  type="button"
                  onClick={handleSandboxFund}
                  disabled={fundingSandbox}
                  className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#059669] px-4 py-3 text-xs font-semibold text-white hover:bg-[#047857] disabled:opacity-50 transition-colors"
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {fundingSandbox
                      ? 'Verifying sandbox deposit...'
                      : 'Simulate Deposit Funding (Sandbox)'}
                  </span>
                </button>
              )}

              {effectiveStatus === 'funded' && (
                <button
                  type="button"
                  disabled={claimState.kind === 'claiming'}
                  onClick={() =>
                    handleClaimAttempt({
                      chairId: `${shop.id}:chair-1`,
                      chairLabel: shop.leadStylist ? `${shop.leadStylist}'s Chair` : 'Chair 1',
                      slotStartIso: selectedSlotIso,
                    })
                  }
                  className="w-full min-h-[48px] rounded-xl bg-[#09090B] px-4 py-3 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-50 transition-colors"
                >
                  {claimState.kind === 'claiming'
                    ? 'Claiming chair...'
                    : 'Claim Next Open Chair Slot'}
                </button>
              )}

              {claimState.kind === 'claimed' && (
                <div className="rounded-xl border border-[#059669]/30 bg-[#059669]/10 p-3 text-xs text-[#065F46] space-y-0.5">
                  <p className="font-semibold">Chair slot locked for {createdGift.recipientName}</p>
                  <p className="text-[11px] tabular-nums">
                    Booking ID: {claimState.bookingId.slice(0, 12)} · {claimState.chairLabel ?? 'Assigned Chair'}
                  </p>
                </div>
              )}

              {claimState.kind === 'error' && (
                <div className="rounded-xl border border-[#D97706]/30 bg-[#D97706]/10 p-3 text-xs text-[#92400E]">
                  {claimState.message}
                </div>
              )}

              <button
                type="button"
                onClick={handleCopyLink}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] px-4 py-2.5 text-xs font-medium text-[#09090B] hover:border-[#09090B] transition-colors"
              >
                {copiedToken ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#059669]" aria-hidden="true" />
                    <span>Claim code copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy WhatsApp claim invite</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      <GiftSlotConflictSheet
        open={claimState.kind === 'conflict'}
        serviceName={createdGift?.serviceName ?? service.name}
        studioName={createdGift?.shopName ?? shop.name}
        depositKobo={createdGift?.depositKobo ?? depositKobo}
        message={claimState.kind === 'conflict' ? claimState.message : ''}
        availableSlots={claimState.kind === 'conflict' ? claimState.availableSlots : []}
        isClaiming={claimState.kind === 'claiming'}
        onSelectSlot={(slot) => void handleClaimAttempt(slot)}
        onClose={resetToIdle}
      />
    </>
  );
};
