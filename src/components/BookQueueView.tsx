import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Gift,
  Loader2,
  MessageCircle,
  Plus,
  QrCode,
  ShieldCheck,
  Star,
} from 'lucide-react';
import {
  AddOnItem,
  BookingTicket,
  CustomerProfileRecord,
  OnboardingTrack,
  PaymentMode,
  SalonChair,
  ShopLocation,
  TouchUpReminder,
  UserLocationContext,
} from '../types/groomos';
import { buildAppointmentIcs, downloadIcsFile } from '../utils/calendarAndReviews';
import { CHECKOUT_ADDONS } from '../data/seedData';
import {
  buildWhatsAppShareUrl,
  calculateCheckoutTotals,
  formatNaira,
} from '../utils/groomLogic';
import {
  computeTouchUpReminder,
  getDefaultTouchUpCadence,
} from '../utils/shareAndRetention';
import {
  formatDurationLabel,
  formatDurationMinutes,
  sanitizeConsumerMessage,
} from '../utils/formatters';
import { apiFetch, createIdempotencyKey } from '../utils/apiClient';
import { trackEvent } from '../utils/telemetry';
import {
  calculateBookingAttributionSplit,
  formatNgnFromKobo,
  type BookingAttributionSource,
} from '../utils/monetizationAndTiming';
import { GiftBookModal } from './GiftBookModal';
import { GlowUpTimingPill } from './GlowUpTimingPill';

interface BookQueueViewProps {
  locations: ShopLocation[];
  selectedShopId: string;
  onSelectShop: (shopId: string) => void;
  preselectedServiceId?: string | null;
  onClearPreselectedService?: () => void;
  userLocation?: UserLocationContext;
  bookings: BookingTicket[];
  reminders?: TouchUpReminder[];
  onAddReminder?: (reminder: TouchUpReminder) => void;
  slotVersions?: Record<string, number>;
  onSlotVersionUpdate?: (slotKey: string, version: number) => void;
  onConfirmBooking: (ticket: BookingTicket) => void;
  onNotify: (message: string, tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian') => void;
  customerProfile?: CustomerProfileRecord | null;
  onOpenOnboarding?: (track: OnboardingTrack) => void;
  preselectedChairId?: string | null;
  onClearPreselectedChair?: () => void;
  partnerChairs?: SalonChair[];
  paymentMode?: PaymentMode;
  onOpenReviews?: (shop: ShopLocation) => void;
  creatorRef?: string | null;
}

const VIRTUAL_ACCOUNT_NO = '8094128830';
const VIRTUAL_BANK_NAME = 'Moniepoint MFB (Monnify)';

function TicketQrMatrix({ seed }: { seed: string }) {
  const cells: boolean[] = [];
  for (let i = 0; i < 81; i++) {
    const r = Math.floor(i / 9);
    const c = i % 9;
    const isCorner =
      (r < 3 && c < 3) || (r < 3 && c > 5) || (r > 5 && c < 3);
    if (isCorner) {
      cells.push(true);
    } else {
      const code = seed.charCodeAt(i % seed.length) + i * 7;
      cells.push(code % 3 !== 0);
    }
  }

  return (
    <svg
      viewBox="0 0 90 90"
      aria-label={`QR verification code for ${seed}`}
      className="h-24 w-24 rounded-lg border border-[#E4E4E7] bg-white p-1.5"
    >
      {cells.map((filled, idx) => {
        if (!filled) return null;
        const x = (idx % 9) * 10;
        const y = Math.floor(idx / 9) * 10;
        return <rect key={idx} x={x} y={y} width="8.5" height="8.5" rx="1" fill="#09090B" />;
      })}
    </svg>
  );
}

export const BookQueueView: React.FC<BookQueueViewProps> = ({
  locations,
  selectedShopId,
  onSelectShop,
  preselectedServiceId,
  onClearPreselectedService,
  userLocation,
  bookings,
  reminders = [],
  onAddReminder,
  slotVersions = {},
  onSlotVersionUpdate,
  onConfirmBooking,
  onNotify,
  customerProfile,
  onOpenOnboarding,
  preselectedChairId,
  onClearPreselectedChair,
  partnerChairs = [],
  paymentMode = 'sandbox',
  onOpenReviews,
  creatorRef = null,
}) => {
  const [attributionSource, setAttributionSource] =
    useState<BookingAttributionSource>('marketplace_discovery');
  const [giftModalOpen, setGiftModalOpen] = useState(false);
  const shop = locations.find((s) => s.id === selectedShopId) ?? locations[0];
  const [selectedServiceId, setSelectedServiceId] = useState<string>(
    preselectedServiceId && shop.services.some((s) => s.id === preselectedServiceId)
      ? preselectedServiceId
      : shop.services[0].id
  );
  const availableChairs: Array<{ id: string; label: string }> =
    partnerChairs.length > 0
      ? partnerChairs.filter((c) => c.isActive).map((c) => ({ id: c.id, label: c.stylistName ? `${c.label} (${c.stylistName})` : c.label }))
      : [
          { id: `${shop.id}:chair-1`, label: `${shop.leadStylist}'s Chair` },
          { id: `${shop.id}:chair-2`, label: 'Chair 2 (Senior Stylist)' },
        ];
  const [selectedChairId, setSelectedChairId] = useState<string>(
    preselectedChairId || availableChairs[0]?.id || ''
  );
  const [selectedAddOnIds, setSelectedAddOnIds] = useState<string[]>([]);
  const [addOnsOpen, setAddOnsOpen] = useState(true);
  const [customerName, setCustomerName] = useState(customerProfile?.fullName || 'Amina Yusuf');
  const [nameError, setNameError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedAccount, setCopiedAccount] = useState(false);
  const [activeTicket, setActiveTicket] = useState<BookingTicket | null>(null);

  useEffect(() => {
    if (customerProfile?.fullName) {
      setCustomerName(customerProfile.fullName);
    }
  }, [customerProfile?.fullName]);

  useEffect(() => {
    if (preselectedChairId) {
      setSelectedChairId(preselectedChairId);
      onClearPreselectedChair?.();
    } else if (!availableChairs.some((c) => c.id === selectedChairId) && availableChairs[0]) {
      setSelectedChairId(availableChairs[0].id);
    }
  }, [preselectedChairId, onClearPreselectedChair, shop.id]);

  const submittingRef = useRef(false);
  const attemptKeyRef = useRef<string>('');

  useEffect(() => {
    if (preselectedServiceId && shop.services.some((s) => s.id === preselectedServiceId)) {
      setSelectedServiceId(preselectedServiceId);
      setActiveTicket(null);
      onClearPreselectedService?.();
      return;
    }
    const valid = shop.services.some((srv) => srv.id === selectedServiceId);
    if (!valid && shop.services[0]) {
      setSelectedServiceId(shop.services[0].id);
    }
  }, [shop, selectedServiceId, preselectedServiceId, onClearPreselectedService]);

  // Reset idempotency key when booking inputs change so a fresh attempt gets its own key
  useEffect(() => {
    attemptKeyRef.current = '';
    setSubmitError('');
  }, [shop.id, selectedServiceId, selectedAddOnIds, customerName]);

  const activeService =
    shop.services.find((s) => s.id === selectedServiceId) ?? shop.services[0];

  const chosenAddOns: AddOnItem[] = CHECKOUT_ADDONS.filter((a) =>
    selectedAddOnIds.includes(a.id)
  );

  const totals = calculateCheckoutTotals(
    activeService.priceNgn,
    activeService.depositNgn,
    chosenAddOns
  );

  const toggleAddOn = (id: string) => {
    setSelectedAddOnIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleCopyAccount = async () => {
    try {
      await navigator.clipboard.writeText(VIRTUAL_ACCOUNT_NO);
    } catch {
      // Clipboard API may be blocked in restricted contexts; still give feedback
    }
    setCopiedAccount(true);
    onNotify(`Copied Monnify account ${VIRTUAL_ACCOUNT_NO}`, 'obsidian');
    setTimeout(() => setCopiedAccount(false), 2200);
  };

  const handleConfirmTransfer = async () => {
    // Double-tap guard prevents duplicate concurrent booking requests
    if (submittingRef.current) return;

    const trimmed = customerName.trim();
    if (!trimmed) {
      setNameError('Enter your name for the chair queue.');
      return;
    }
    setNameError('');
    setSubmitError('');

    submittingRef.current = true;
    setIsSubmitting(true);
    trackEvent('book_clicked', totals.depositDueTodayNgn, {
      shopId: shop.id,
      serviceId: activeService.id,
    });

    if (!attemptKeyRef.current) {
      attemptKeyRef.current = createIdempotencyKey('bk');
    }

    const slotKey = `${shop.id}:${activeService.id}`;
    const expectedSlotVersion = slotVersions[slotKey];

    try {
      const createRes = await apiFetch(
        '/api/bookings',
        {
          method: 'POST',
          body: JSON.stringify({
            shopId: shop.id,
            serviceId: activeService.id,
            chairId: selectedChairId || undefined,
            addOnIds: selectedAddOnIds,
            customerName: trimmed,
            expectedSlotVersion,
            attributionSource,
            creatorRef: creatorRef || undefined,
          }),
        },
        attemptKeyRef.current
      );

      const createData = (await createRes.json().catch(() => ({}))) as {
        ticket?: BookingTicket;
        slotVersion?: number;
        currentSlotVersion?: number;
        code?: string;
        error?: string;
      };

      if (createRes.status === 409 && typeof createData.currentSlotVersion === 'number') {
        onSlotVersionUpdate?.(slotKey, createData.currentSlotVersion);
        attemptKeyRef.current = '';
        setSubmitError(
          sanitizeConsumerMessage(
            createData.error || '',
            'Availability just updated for this slot. Review your total and tap Confirm again.'
          )
        );
        return;
      }

      if (!createRes.ok || !createData.ticket) {
        setSubmitError(
          sanitizeConsumerMessage(
            createData.error || '',
            'Could not lock your slot right now. Please check your connection and try again.'
          )
        );
        return;
      }

      if (typeof createData.slotVersion === 'number') {
        onSlotVersionUpdate?.(slotKey, createData.slotVersion);
      }

      // Verify deposit settlement through the server HMAC webhook verification check
      const verifyRes = await apiFetch(
        `/api/bookings/${encodeURIComponent(createData.ticket.id)}/confirm-payment`,
        { method: 'POST' }
      );
      const verifyData = (await verifyRes.json().catch(() => ({}))) as {
        verified?: boolean;
        ticket?: BookingTicket;
        error?: string;
      };

      const finalTicket =
        verifyRes.ok && verifyData.ticket ? verifyData.ticket : createData.ticket;

      if (!finalTicket.paymentVerified && !verifyRes.ok) {
        setSubmitError(
          sanitizeConsumerMessage(
            verifyData.error || '',
            'Slot reserved, awaiting transfer verification. Tap confirm again in a moment.'
          )
        );
        return;
      }

      attemptKeyRef.current = '';
      onConfirmBooking(finalTicket);
      setActiveTicket(finalTicket);
      trackEvent('booking_confirmed', finalTicket.depositPaidNgn, {
        shopId: finalTicket.shopId,
        queueCode: finalTicket.queueCode,
      });
    } catch {
      setSubmitError('Network interrupted before confirming. Tap confirm again safely — you will not be double-booked.');
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <section aria-labelledby="book-heading" className="space-y-5">
      {/* Studio Header & Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-[#059669]">Open now</span>
            <span aria-hidden="true" className="text-[#71717A]">·</span>
            <span className="font-medium text-[#D97706] tabular-nums">
              {formatDurationLabel(shop.waitLabel)}
            </span>
            <span aria-hidden="true" className="text-[#71717A]">·</span>
            <span className="text-[#71717A]">
              {shop.district}, {shop.city ?? 'Abuja'}
            </span>
          </div>
          <h1 id="book-heading" className="mt-1 text-2xl sm:text-3xl font-bold text-[#09090B]">
            {shop.name}
          </h1>
          <p className="mt-1 text-xs text-[#71717A]">
            {shop.address} · Lead Stylist: {shop.leadStylist}
            {userLocation ? ` · Area: ${userLocation.label}` : ''}
          </p>
        </div>

        <div className="w-full sm:w-64">
          <label htmlFor="booking-studio-select" className="block text-xs font-medium text-[#71717A] mb-1">
            Switch Studio
          </label>
          <select
            id="booking-studio-select"
            value={shop.id}
            onChange={(e) => {
              onSelectShop(e.target.value);
              setActiveTicket(null);
            }}
            className="w-full min-h-[44px] rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-sm font-medium text-[#09090B] focus:border-[#09090B] focus:outline-none"
          >
            {(['Abuja', 'Lagos', 'Port Harcourt'] as const).map((city) => {
              const cityShops = locations.filter((l) => (l.city ?? 'Abuja') === city);
              if (cityShops.length === 0) return null;
              return (
                <optgroup key={city} label={city}>
                  {cityShops.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name} ({loc.district})
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </select>
        </div>
      </div>

      {/* Main Content: Either Active Confirmed Digital Ticket OR Split-Checkout Flow */}
      {activeTicket ? (
        <div className="mx-auto max-w-2xl rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-7">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between border-b border-[#E4E4E7] pb-5">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#059669]">
                <Check className="h-4 w-4" aria-hidden="true" />
                {activeTicket.paymentVerified
                  ? 'Deposit Verified · Queue Ticket Ready'
                  : 'Slot Reserved · Pending Transfer'}
              </span>
              <h2 className="mt-2 text-3xl font-bold text-[#09090B] font-mono tabular-nums">
                {activeTicket.queueCode}
              </h2>
              <p className="mt-1 text-sm text-[#71717A]">
                {activeTicket.shopName} · {activeTicket.district},{' '}
                {locations.find((l) => l.id === activeTicket.shopId)?.city ?? 'Abuja'}
              </p>
              <p className="mt-0.5 text-xs text-[#71717A] tabular-nums">
                Issued {new Date(activeTicket.createdAtIso).toLocaleString('en-NG')}
              </p>
            </div>

            <div className="shrink-0">
              <TicketQrMatrix seed={activeTicket.queueCode} />
            </div>
          </div>

          <dl className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 text-sm">
            <div className="rounded-xl bg-[#FAFAFA] p-3.5 border border-[#E4E4E7]">
              <dt className="text-xs text-[#71717A]">Client &amp; Service</dt>
              <dd className="mt-1 font-semibold text-[#09090B]">
                {activeTicket.customerName}
              </dd>
              <dd className="text-xs text-[#71717A] mt-0.5">{activeTicket.serviceName}</dd>
            </div>

            <div className="rounded-xl bg-[#FAFAFA] p-3.5 border border-[#E4E4E7]">
              <dt className="text-xs text-[#71717A] flex items-center justify-between gap-2">
                <span>Monnify Split Settlement</span>
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[#52525B]">
                  {activeTicket.paymentMode === 'live' ? 'Live' : 'Sandbox'}
                </span>
              </dt>
              <dd className="mt-1 font-semibold text-[#059669] tabular-nums">
                Paid Today: {formatNaira(activeTicket.depositPaidNgn)}
              </dd>
              <dd className="text-xs text-[#71717A] mt-0.5 tabular-nums">
                Balance in Chair: {formatNaira(activeTicket.balanceDueNgn)}
              </dd>
              {activeTicket.paymentReference && (
                <dd className="text-[10px] font-mono text-[#71717A] mt-1 truncate">
                  Ref: {activeTicket.paymentReference}
                </dd>
              )}
            </div>
          </dl>

          {activeTicket.addOnNames.length > 0 && (
            <div className="mt-4 rounded-xl border border-[#E4E4E7] p-3.5 text-xs text-[#71717A]">
              <span className="font-semibold text-[#09090B]">Reserved Chair Add-Ons:</span>{' '}
              {activeTicket.addOnNames.join(' · ')}
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-2.5">
            <a
              href={buildWhatsAppShareUrl(activeTicket)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#059669] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#047857] transition-colors whitespace-nowrap"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              WhatsApp Ticket
            </a>
            <button
              type="button"
              onClick={() => {
                downloadIcsFile(
                  `groomos-${activeTicket.queueCode.toLowerCase()}.ics`,
                  buildAppointmentIcs(activeTicket)
                );
                onNotify('Appointment exported (.ics) for your calendar', 'emerald');
              }}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#E4E4E7] bg-white px-4 py-2.5 text-sm font-medium text-[#09090B] hover:bg-[#FAFAFA] transition-colors whitespace-nowrap"
            >
              <CalendarPlus className="h-4 w-4" aria-hidden="true" />
              Calendar (.ics)
            </button>
            {onAddReminder &&
              (() => {
                const cadence = getDefaultTouchUpCadence(activeTicket.serviceName, shop.category);
                const exists = reminders.find(
                  (r) =>
                    r.shopId === activeTicket.shopId &&
                    r.serviceId === (activeTicket.serviceId ?? activeService.id)
                );
                return (
                  <button
                    type="button"
                    onClick={() =>
                      onAddReminder(
                        computeTouchUpReminder({
                          styleName: activeTicket.serviceName,
                          shopId: activeTicket.shopId,
                          shopName: activeTicket.shopName,
                          serviceId: activeTicket.serviceId ?? activeService.id,
                          chairId: activeTicket.chairId ?? selectedChairId,
                          chairLabel: activeTicket.chairLabel,
                          gender: shop.category,
                        })
                      )
                    }
                    className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                      exists
                        ? 'border-[#059669]/40 bg-[#059669]/5 text-[#059669]'
                        : 'border-[#E4E4E7] bg-white text-[#09090B] hover:border-[#09090B]'
                    }`}
                  >
                    {exists ? (
                      <>
                        <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="tabular-nums">Due {exists.dueDateLabel}</span>
                      </>
                    ) : (
                      <>
                        <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Remind ({cadence.label})</span>
                      </>
                    )}
                  </button>
                );
              })()}
            <button
              type="button"
              onClick={() => setActiveTicket(null)}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#E4E4E7] bg-white px-4 py-2.5 text-sm font-medium text-[#09090B] hover:bg-[#FAFAFA] transition-colors"
            >
              Book Another Slot
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          {/* Left 7 Cols: Service Menu & Smart Add-Ons Drawer */}
          <div className="lg:col-span-7 space-y-5">
            {/* Service Menu */}
            <div className="rounded-2xl border border-[#E4E4E7] bg-white p-4 sm:p-6">
              <h2 className="text-base font-semibold text-[#09090B]">
                1. Select Service &amp; Lock Deposit
              </h2>
              <div className="mt-3.5 divide-y divide-[#E4E4E7] border border-[#E4E4E7] rounded-xl overflow-hidden">
                {shop.services.map((srv) => {
                  const selected = srv.id === activeService.id;
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => setSelectedServiceId(srv.id)}
                      aria-pressed={selected}
                      className={`flex w-full min-h-[56px] items-center justify-between gap-3 p-3.5 sm:p-4 text-left transition-colors ${
                        selected ? 'bg-[#FAFAFA]' : 'bg-white hover:bg-[#FAFAFA]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                              selected
                                ? 'border-[#09090B] bg-[#09090B] text-white'
                                : 'border-[#D4D4D8] bg-white'
                            }`}
                          >
                            {selected && <Check className="h-2.5 w-2.5" aria-hidden="true" />}
                          </span>
                          <span className="text-sm font-semibold text-[#09090B] leading-snug">
                            {srv.name}
                          </span>
                        </div>
                        <div className="mt-1 pl-6 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#71717A] tabular-nums">
                          <span className="inline-flex items-center gap-1 whitespace-nowrap">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {formatDurationMinutes(srv.durationMin)}
                          </span>
                          <span className="whitespace-nowrap">Deposit {formatNaira(srv.depositNgn)}</span>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-sm font-semibold text-[#09090B] tabular-nums">
                          {formatNaira(srv.priceNgn)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Client Name */}
              <div className="mt-5">
                <label
                  htmlFor="booking-client-name"
                  className="block text-xs font-semibold text-[#09090B]"
                >
                  Client Name (for Chair Queue)
                </label>
                <input
                  id="booking-client-name"
                  type="text"
                  value={customerName}
                  onChange={(e) => {
                    setCustomerName(e.target.value);
                    if (nameError) setNameError('');
                  }}
                  placeholder="e.g. Amina Yusuf"
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] px-3.5 py-2 text-sm text-[#09090B] focus:border-[#09090B] focus:bg-white focus:outline-none"
                />
                {nameError && (
                  <p role="alert" className="mt-1 text-xs font-medium text-[#DC2626]">
                    {nameError}
                  </p>
                )}
              </div>

              {/* Optional Chair Selection */}
              <div className="mt-4">
                <label
                  htmlFor="booking-chair-select"
                  className="block text-xs font-semibold text-[#09090B]"
                >
                  Preferred Chair
                </label>
                <select
                  id="booking-chair-select"
                  value={selectedChairId}
                  onChange={(e) => setSelectedChairId(e.target.value)}
                  className="mt-1.5 w-full min-h-[44px] rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] px-3.5 text-sm text-[#09090B] focus:border-[#09090B] focus:bg-white focus:outline-none"
                >
                  {availableChairs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              {!customerProfile && onOpenOnboarding && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#059669]/30 bg-[#059669]/5 px-3.5 py-2.5 text-xs">
                  <span className="text-[#09090B]">
                    Finish Sign-Up to save your contact, deposits, and touch-up reminders.
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenOnboarding('customer')}
                    className="inline-flex min-h-[34px] items-center rounded-lg bg-[#09090B] px-3 py-1.5 font-semibold text-white hover:bg-[#27272A] whitespace-nowrap"
                  >
                    Finish Sign-Up
                  </button>
                </div>
              )}
            </div>

            {/* Smart Add-Ons Drawer */}
            <div className="rounded-2xl border border-[#E4E4E7] bg-white">
              <button
                type="button"
                onClick={() => setAddOnsOpen((v) => !v)}
                aria-expanded={addOnsOpen}
                className="flex w-full min-h-[56px] items-center justify-between gap-3 p-4 sm:p-6 text-left"
              >
                <div>
                  <h2 className="text-base font-semibold text-[#09090B]">
                    2. Smart Add-Ons
                  </h2>
                  <p className="mt-0.5 text-xs text-[#71717A]">
                    Bundle hair extensions or care so your stylist preps them before arrival.
                  </p>
                </div>
                {addOnsOpen ? (
                  <ChevronUp className="h-5 w-5 text-[#71717A] shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-5 w-5 text-[#71717A] shrink-0" aria-hidden="true" />
                )}
              </button>

              {addOnsOpen && (
                <div className="border-t border-[#E4E4E7] p-4 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {CHECKOUT_ADDONS.map((addon) => {
                    const added = selectedAddOnIds.includes(addon.id);
                    return (
                      <button
                        key={addon.id}
                        type="button"
                        onClick={() => toggleAddOn(addon.id)}
                        aria-pressed={added}
                        className={`flex min-h-[54px] items-center justify-between gap-3 rounded-xl border p-3 text-left transition-colors ${
                          added
                            ? 'border-[#09090B] bg-[#09090B] text-white'
                            : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B] hover:bg-white'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">{addon.name}</div>
                          <div
                            className={`text-xs tabular-nums mt-0.5 ${
                              added ? 'text-white/80' : 'text-[#71717A]'
                            }`}
                          >
                            {formatNaira(addon.priceNgn)}
                          </div>
                        </div>
                        <span className="shrink-0">
                          {added ? (
                            <Check className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Plus className="h-4 w-4 text-[#71717A]" aria-hidden="true" />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right 5 Cols: Monnify Dynamic Virtual Account Checkout */}
          <div className="lg:col-span-5 rounded-2xl border border-[#E4E4E7] bg-white p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 border-b border-[#E4E4E7] pb-3.5">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-[#09090B]">
                    Monnify Split-Checkout
                  </h2>
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                      paymentMode === 'live'
                        ? 'bg-[#059669]/10 text-[#059669]'
                        : 'bg-[#D97706]/10 text-[#B45309]'
                    }`}
                  >
                    {paymentMode === 'live' ? 'Live' : 'Sandbox'}
                  </span>
                </div>
                <p className="text-xs text-[#71717A]">
                  {paymentMode === 'live'
                    ? 'Server-verified pricing · Escrow split'
                    : 'Sandbox mode — simulated HMAC verification, no real debit'}
                </p>
              </div>
              <ShieldCheck className="h-5 w-5 text-[#059669] shrink-0" aria-hidden="true" />
            </div>

            {/* Line Items */}
            <dl className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#71717A] truncate">{activeService.name}</dt>
                <dd className="font-medium text-[#09090B] tabular-nums shrink-0">
                  {formatNaira(totals.servicePriceNgn)}
                </dd>
              </div>
              {chosenAddOns.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#71717A] tabular-nums">
                    Add-ons ({chosenAddOns.length})
                  </dt>
                  <dd className="font-medium text-[#09090B] tabular-nums shrink-0">
                    {formatNaira(totals.addOnsTotalNgn)}
                  </dd>
                </div>
              )}
              <div className="border-t border-[#E4E4E7] pt-2.5 flex items-center justify-between gap-2">
                <dt className="font-semibold text-[#09090B]">Total Value</dt>
                <dd className="font-bold text-[#09090B] tabular-nums shrink-0">
                  {formatNaira(totals.totalNgn)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 text-[#059669]">
                <dt className="font-semibold">Deposit Due Today</dt>
                <dd className="text-base font-bold tabular-nums shrink-0">
                  {formatNaira(totals.depositDueTodayNgn)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-[#71717A]">
                <dt>Balance Due in Chair</dt>
                <dd className="font-medium tabular-nums shrink-0">
                  {formatNaira(totals.balanceDueInChairNgn)}
                </dd>
              </div>
            </dl>

            {/* Dynamic Virtual Account Box */}
            <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs text-[#71717A]">
                <span>Bank</span>
                <span className="font-medium text-[#09090B] text-right">{VIRTUAL_BANK_NAME}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs text-[#71717A]">Virtual Account No.</div>
                  <div className="mt-0.5 font-mono text-base sm:text-lg font-bold tracking-wider text-[#09090B] tabular-nums">
                    {VIRTUAL_ACCOUNT_NO}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyAccount}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedAccount ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#059669]" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      Copy
                    </>
                  )}
                </button>
              </div>
            </div>

            {submitError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#D97706]/40 bg-[#D97706]/5 p-3 text-xs leading-relaxed text-[#92400E]"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{submitError}</span>
              </div>
            )}

            {/* Unbundled Attribution Fee Disclosure */}
            <div className="rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-3 space-y-2">
              <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Booking source">
                <button
                  type="button"
                  role="radio"
                  aria-checked={attributionSource === 'direct_link'}
                  onClick={() => setAttributionSource('direct_link')}
                  className={`min-h-[38px] rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                    attributionSource === 'direct_link'
                      ? 'bg-[#09090B] text-white'
                      : 'bg-white border border-[#E4E4E7] text-[#52525B]'
                  }`}
                >
                  Direct Link · 0%
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={attributionSource === 'marketplace_discovery'}
                  onClick={() => setAttributionSource('marketplace_discovery')}
                  className={`min-h-[38px] rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                    attributionSource === 'marketplace_discovery'
                      ? 'bg-[#09090B] text-white'
                      : 'bg-white border border-[#E4E4E7] text-[#52525B]'
                  }`}
                >
                  Discovery · 5%
                </button>
              </div>
              {(() => {
                const split = calculateBookingAttributionSplit(
                  totals.totalNgn * 100,
                  attributionSource
                );
                return (
                  <p className="text-[11px] leading-relaxed text-[#52525B] tabular-nums">
                    {split.disclosure}
                    {split.platformFeeKobo > 0 && (
                      <span className="font-semibold text-[#09090B]">
                        {' '}
                        (+{formatNgnFromKobo(split.platformFeeKobo)})
                      </span>
                    )}
                  </p>
                );
              })()}
            </div>

            <GlowUpTimingPill
              city={shop.city ?? 'Abuja'}
              gender={shop.category === 'men' ? 'men' : 'women'}
              compact
            />

            <button
              type="button"
              disabled={isSubmitting}
              aria-busy={isSubmitting}
              onClick={handleConfirmTransfer}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#09090B] px-4 py-3 text-sm font-semibold text-white hover:bg-[#27272A] disabled:opacity-60 disabled:cursor-not-allowed transition-colors tabular-nums"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Verifying Transfer…
                </>
              ) : (
                <>
                  Confirm Transfer (
                  {formatNgnFromKobo(
                    totals.depositDueTodayNgn * 100 +
                      calculateBookingAttributionSplit(totals.totalNgn * 100, attributionSource)
                        .platformFeeKobo
                  )}
                  )
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setGiftModalOpen(true)}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-4 py-2.5 text-xs font-semibold text-[#09090B] hover:border-[#09090B] transition-colors"
            >
              <Gift className="h-3.5 w-3.5 text-[#059669]" aria-hidden="true" />
              <span>Gift / Diaspora Book Deposit</span>
            </button>

            <p className="text-[11px] leading-relaxed text-[#71717A] text-center">
              Split settlement automatically allocates studio &amp; {shop.leadStylist}&apos;s commission after payment verification.
            </p>
          </div>
        </div>
      )}

      <GiftBookModal
        open={giftModalOpen}
        shop={shop}
        service={activeService}
        paymentMode={paymentMode}
        defaultSenderName={customerProfile?.fullName ?? ''}
        onClose={() => setGiftModalOpen(false)}
        onNotify={onNotify}
      />

      {/* Saved Confirmed Tickets History */}
      {bookings.length > 0 && (
        <div className="rounded-2xl border border-[#E4E4E7] bg-white p-4 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#09090B] tabular-nums">
              Confirmed Queue Tickets ({bookings.length})
            </h2>
            <span className="text-xs text-[#71717A]">Synced to session</span>
          </div>
          <div className="mt-3 divide-y divide-[#E4E4E7]">
            {bookings.slice(0, 6).map((b) => {
              const matchedShop = locations.find((l) => l.id === b.shopId) ?? shop;
              return (
                <div
                  key={b.id}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-mono font-semibold text-[#09090B] tabular-nums">
                        {b.queueCode}
                      </span>
                      <span aria-hidden="true" className="text-[#71717A]">·</span>
                      <span className="font-medium text-[#059669]">{b.status}</span>
                      <span aria-hidden="true" className="text-[#71717A]">·</span>
                      <span className="text-[#71717A]">{b.shopName}</span>
                    </div>
                    <p className="mt-0.5 text-sm font-medium text-[#09090B] truncate">
                      {b.serviceName} ({b.customerName})
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="text-xs text-[#71717A] tabular-nums">
                      Deposit {formatNaira(b.depositPaidNgn)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        downloadIcsFile(
                          `groomos-${b.queueCode.toLowerCase()}.ics`,
                          buildAppointmentIcs(b)
                        );
                        onNotify('Calendar invite exported (.ics)', 'emerald');
                      }}
                      aria-label={`Export calendar invite for ${b.queueCode}`}
                      className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#E4E4E7] px-2.5 py-1.5 text-xs font-medium text-[#52525B] hover:bg-[#FAFAFA] whitespace-nowrap"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      .ics
                    </button>
                    {onOpenReviews && (
                      <button
                        type="button"
                        onClick={() => onOpenReviews(matchedShop)}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#E4E4E7] px-2.5 py-1.5 text-xs font-medium text-[#52525B] hover:bg-[#FAFAFA] whitespace-nowrap"
                      >
                        <Star className="h-3.5 w-3.5" aria-hidden="true" />
                        Review
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTicket(b)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E4E4E7] px-3 py-1.5 text-xs font-medium text-[#09090B] hover:bg-[#FAFAFA] whitespace-nowrap"
                    >
                      <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                      Ticket
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
