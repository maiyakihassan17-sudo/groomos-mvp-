import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  MessageCircle,
  Plus,
  QrCode,
  ShieldCheck,
} from 'lucide-react';
import {
  AddOnItem,
  BookingTicket,
  ShopLocation,
} from '../types/groomos';
import { CHECKOUT_ADDONS } from '../data/seedData';
import {
  buildWhatsAppShareUrl,
  calculateCheckoutTotals,
  formatNaira,
} from '../utils/groomLogic';

interface BookQueueViewProps {
  locations: ShopLocation[];
  selectedShopId: string;
  onSelectShop: (shopId: string) => void;
  bookings: BookingTicket[];
  onConfirmBooking: (ticket: BookingTicket) => void;
  onNotify: (message: string, tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian') => void;
}

const VIRTUAL_ACCOUNT_NO = '8094128830';
const VIRTUAL_BANK_NAME = 'Moniepoint MFB (Monnify)';

function TicketQrMatrix({ seed }: { seed: string }) {
  // Deterministic 9x9 QR-style geometric SVG matrix from seed string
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
  bookings,
  onConfirmBooking,
  onNotify,
}) => {
  const shop = locations.find((s) => s.id === selectedShopId) ?? locations[0];
  const [selectedServiceId, setSelectedServiceId] = useState<string>(shop.services[0].id);
  const [selectedAddOnIds, setSelectedAddOnIds] = useState<string[]>([]);
  const [addOnsOpen, setAddOnsOpen] = useState(true);
  const [customerName, setCustomerName] = useState('Amina Yusuf');
  const [nameError, setNameError] = useState('');
  const [copiedAccount, setCopiedAccount] = useState(false);
  const [activeTicket, setActiveTicket] = useState<BookingTicket | null>(null);

  useEffect(() => {
    const valid = shop.services.some((srv) => srv.id === selectedServiceId);
    if (!valid && shop.services[0]) {
      setSelectedServiceId(shop.services[0].id);
    }
  }, [shop, selectedServiceId]);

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
      // Clipboard API may be blocked in non-HTTPS contexts; still show feedback
    }
    setCopiedAccount(true);
    onNotify(`Copied Monnify account ${VIRTUAL_ACCOUNT_NO}`, 'obsidian');
    setTimeout(() => setCopiedAccount(false), 2200);
  };

  const handleConfirmTransfer = () => {
    const trimmed = customerName.trim();
    if (!trimmed) {
      setNameError('Enter your name for the chair queue.');
      return;
    }
    setNameError('');

    const nextNum = 45 + bookings.length;
    const queueCode = `GRM-0${nextNum}`;
    const ticket: BookingTicket = {
      id: `bk-${Date.now()}`,
      queueCode,
      shopId: shop.id,
      shopName: shop.name,
      district: shop.district,
      serviceName: activeService.name,
      customerName: trimmed,
      addOnNames: chosenAddOns.map((a) => a.name),
      totalNgn: totals.totalNgn,
      depositPaidNgn: totals.depositDueTodayNgn,
      balanceDueNgn: totals.balanceDueInChairNgn,
      virtualAccountNumber: VIRTUAL_ACCOUNT_NO,
      bankName: VIRTUAL_BANK_NAME,
      createdAtIso: new Date().toISOString(),
      status: 'Confirmed',
    };

    onConfirmBooking(ticket);
    setActiveTicket(ticket);
  };

  return (
    <section aria-labelledby="book-heading" className="space-y-6">
      {/* Studio Header & Switcher */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-[#059669]">Open now</span>
            <span aria-hidden="true" className="text-[#71717A]">·</span>
            <span className="font-medium text-[#D97706] tabular-nums">
              {shop.waitLabel}
            </span>
            <span aria-hidden="true" className="text-[#71717A]">·</span>
            <span className="text-[#71717A]">{shop.district}, Abuja</span>
          </div>
          <h1 id="book-heading" className="mt-1 text-2xl sm:text-3xl font-bold text-[#09090B]">
            {shop.name}
          </h1>
          <p className="mt-1 text-xs text-[#71717A]">
            {shop.address} · Lead Stylist: {shop.leadStylist}
          </p>
        </div>

        <div className="w-full sm:w-64">
          <label htmlFor="booking-studio-select" className="block text-xs font-medium text-[#71717A] mb-1">
            Switch Abuja Studio
          </label>
          <select
            id="booking-studio-select"
            value={shop.id}
            onChange={(e) => {
              onSelectShop(e.target.value);
              setActiveTicket(null);
            }}
            className="w-full min-h-[42px] rounded-lg border border-[#E4E4E7] bg-white px-3 py-2 text-sm font-medium text-[#09090B] focus:border-[#09090B] focus:outline-none"
          >
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name} ({loc.district})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Content: Either Active Confirmed Digital Ticket OR Split-Checkout Flow */}
      {activeTicket ? (
        <div className="mx-auto max-w-2xl rounded-xl border border-[#E4E4E7] bg-white p-6 sm:p-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between border-b border-[#E4E4E7] pb-6">
            <div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#059669]">
                <Check className="h-4 w-4" aria-hidden="true" />
                Deposit Verified · Zero-App Queue Ticket
              </span>
              <h2 className="mt-2 text-3xl font-bold text-[#09090B] font-mono tabular-nums">
                {activeTicket.queueCode}
              </h2>
              <p className="mt-1 text-sm text-[#71717A]">
                {activeTicket.shopName} · {activeTicket.district}, Abuja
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
            <div className="rounded-lg bg-[#FAFAFA] p-3.5 border border-[#E4E4E7]">
              <dt className="text-xs text-[#71717A]">Client &amp; Service</dt>
              <dd className="mt-1 font-semibold text-[#09090B]">
                {activeTicket.customerName}
              </dd>
              <dd className="text-xs text-[#71717A] mt-0.5">{activeTicket.serviceName}</dd>
            </div>

            <div className="rounded-lg bg-[#FAFAFA] p-3.5 border border-[#E4E4E7]">
              <dt className="text-xs text-[#71717A]">Monnify Split Settlement</dt>
              <dd className="mt-1 font-semibold text-[#059669] tabular-nums">
                Paid Today: {formatNaira(activeTicket.depositPaidNgn)}
              </dd>
              <dd className="text-xs text-[#71717A] mt-0.5 tabular-nums">
                Balance in Chair: {formatNaira(activeTicket.balanceDueNgn)}
              </dd>
            </div>
          </dl>

          {activeTicket.addOnNames.length > 0 && (
            <div className="mt-4 rounded-lg border border-[#E4E4E7] p-3.5 text-xs text-[#71717A]">
              <span className="font-semibold text-[#09090B]">Reserved Chair Add-Ons:</span>{' '}
              {activeTicket.addOnNames.join(' · ')}
            </div>
          )}

          <div className="mt-6 flex flex-col sm:flex-row gap-3">
            <a
              href={buildWhatsAppShareUrl(activeTicket)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#059669] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#047857] transition-colors"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              Share Ticket to WhatsApp
            </a>
            <button
              type="button"
              onClick={() => setActiveTicket(null)}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg border border-[#E4E4E7] bg-white px-4 py-2.5 text-sm font-medium text-[#09090B] hover:bg-[#FAFAFA] transition-colors"
            >
              Book Another Slot
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* Left 7 Cols: Service Menu & Smart Add-Ons Drawer */}
          <div className="lg:col-span-7 space-y-6">
            {/* Service Menu */}
            <div className="rounded-xl border border-[#E4E4E7] bg-white p-5 sm:p-6">
              <h2 className="text-base font-semibold text-[#09090B]">
                1. Select Service &amp; Lock Deposit
              </h2>
              <div className="mt-4 divide-y divide-[#E4E4E7] border border-[#E4E4E7] rounded-lg">
                {shop.services.map((srv) => {
                  const selected = srv.id === activeService.id;
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => setSelectedServiceId(srv.id)}
                      aria-pressed={selected}
                      className={`flex w-full items-center justify-between gap-4 p-4 text-left transition-colors ${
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
                          <span className="text-sm font-semibold text-[#09090B]">
                            {srv.name}
                          </span>
                        </div>
                        <div className="mt-1 pl-6 flex items-center gap-2 text-xs text-[#71717A] tabular-nums">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          <span>{srv.durationMin} mins</span>
                          <span aria-hidden="true">·</span>
                          <span>Deposit {formatNaira(srv.depositNgn)}</span>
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
                  className="mt-1.5 w-full min-h-[44px] rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3.5 py-2 text-sm text-[#09090B] focus:border-[#09090B] focus:bg-white focus:outline-none"
                />
                {nameError && (
                  <p role="alert" className="mt-1 text-xs font-medium text-[#DC2626]">
                    {nameError}
                  </p>
                )}
              </div>
            </div>

            {/* Smart Add-Ons Drawer */}
            <div className="rounded-xl border border-[#E4E4E7] bg-white">
              <button
                type="button"
                onClick={() => setAddOnsOpen((v) => !v)}
                aria-expanded={addOnsOpen}
                className="flex w-full items-center justify-between p-5 sm:p-6 text-left"
              >
                <div>
                  <h2 className="text-base font-semibold text-[#09090B]">
                    2. Smart Add-Ons Drawer
                  </h2>
                  <p className="mt-0.5 text-xs text-[#71717A]">
                    Bundle hair extensions or grooming care so your stylist preps them before arrival.
                  </p>
                </div>
                {addOnsOpen ? (
                  <ChevronUp className="h-5 w-5 text-[#71717A] shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-5 w-5 text-[#71717A] shrink-0" aria-hidden="true" />
                )}
              </button>

              {addOnsOpen && (
                <div className="border-t border-[#E4E4E7] p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {CHECKOUT_ADDONS.map((addon) => {
                    const added = selectedAddOnIds.includes(addon.id);
                    return (
                      <button
                        key={addon.id}
                        type="button"
                        onClick={() => toggleAddOn(addon.id)}
                        aria-pressed={added}
                        className={`flex min-h-[56px] items-center justify-between gap-3 rounded-lg border p-3.5 text-left transition-colors ${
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

          {/* Right 5 Cols: Simulated Monnify Dynamic Virtual Account Checkout */}
          <div className="lg:col-span-5 rounded-xl border border-[#E4E4E7] bg-white p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-4">
              <div>
                <h2 className="text-base font-semibold text-[#09090B]">
                  Monnify Split-Checkout
                </h2>
                <p className="text-xs text-[#71717A]">
                  Dynamic Virtual Account · Instant Escrow Split
                </p>
              </div>
              <ShieldCheck className="h-5 w-5 text-[#059669]" aria-hidden="true" />
            </div>

            {/* Line Items */}
            <dl className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-[#71717A]">{activeService.name}</dt>
                <dd className="font-medium text-[#09090B] tabular-nums">
                  {formatNaira(totals.servicePriceNgn)}
                </dd>
              </div>
              {chosenAddOns.length > 0 && (
                <div className="flex items-center justify-between">
                  <dt className="text-[#71717A]">
                    Add-ons ({chosenAddOns.length})
                  </dt>
                  <dd className="font-medium text-[#09090B] tabular-nums">
                    {formatNaira(totals.addOnsTotalNgn)}
                  </dd>
                </div>
              )}
              <div className="border-t border-[#E4E4E7] pt-2.5 flex items-center justify-between">
                <dt className="font-semibold text-[#09090B]">Total Value</dt>
                <dd className="font-bold text-[#09090B] tabular-nums">
                  {formatNaira(totals.totalNgn)}
                </dd>
              </div>
              <div className="flex items-center justify-between text-[#059669]">
                <dt className="font-semibold">Deposit Due Today</dt>
                <dd className="text-base font-bold tabular-nums">
                  {formatNaira(totals.depositDueTodayNgn)}
                </dd>
              </div>
              <div className="flex items-center justify-between text-xs text-[#71717A]">
                <dt>Balance Due in Chair</dt>
                <dd className="font-medium tabular-nums">
                  {formatNaira(totals.balanceDueInChairNgn)}
                </dd>
              </div>
            </dl>

            {/* Dynamic Virtual Account Box */}
            <div className="rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#71717A]">
                <span>Bank</span>
                <span className="font-medium text-[#09090B]">{VIRTUAL_BANK_NAME}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs text-[#71717A]">Virtual Account No.</div>
                  <div className="mt-0.5 font-mono text-lg font-bold tracking-wider text-[#09090B] tabular-nums">
                    {VIRTUAL_ACCOUNT_NO}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyAccount}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedAccount ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#059669]" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      Copy Virtual Account No.
                    </>
                  )}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={handleConfirmTransfer}
              className="w-full min-h-[48px] rounded-lg bg-[#09090B] px-4 py-3 text-sm font-semibold text-white hover:bg-[#27272A] transition-colors"
            >
              Confirm Transfer ({formatNaira(totals.depositDueTodayNgn)})
            </button>

            <p className="text-[11px] leading-relaxed text-[#71717A] text-center">
              Split settlement automatically allocates studio &amp; {shop.leadStylist}&apos;s commission on confirmation.
            </p>
          </div>
        </div>
      )}

      {/* Saved Confirmed Tickets History */}
      {bookings.length > 0 && (
        <div className="rounded-xl border border-[#E4E4E7] bg-white p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#09090B]">
              Recent Confirmed Queue Tickets ({bookings.length})
            </h2>
            <span className="text-xs text-[#71717A]">Saved on this device</span>
          </div>
          <div className="mt-3 divide-y divide-[#E4E4E7]">
            {bookings.slice(0, 4).map((b) => (
              <div
                key={b.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-[#09090B] tabular-nums">
                      {b.queueCode}
                    </span>
                    <span aria-hidden="true" className="text-[#71717A]">·</span>
                    <span className="font-medium text-[#059669]">{b.status}</span>
                    <span aria-hidden="true" className="text-[#71717A]">·</span>
                    <span className="text-[#71717A]">{b.shopName}</span>
                  </div>
                  <p className="mt-0.5 text-sm font-medium text-[#09090B]">
                    {b.serviceName} ({b.customerName})
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-[#71717A] tabular-nums">
                    Deposit {formatNaira(b.depositPaidNgn)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTicket(b)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#E4E4E7] px-3 py-1.5 text-xs font-medium text-[#09090B] hover:bg-[#FAFAFA]"
                  >
                    <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                    View Ticket
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
