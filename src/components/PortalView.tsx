import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  CloudOff,
  Megaphone,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Scissors,
  X,
} from 'lucide-react';
import {
  AdCampaign,
  AdPlacement,
  Gender,
  QueueEntry,
  ShopCategory,
  StylistSplitConfig,
} from '../types/groomos';
import { calculateCommissionSplit, formatNaira } from '../utils/groomLogic';

interface PortalViewProps {
  offlineMode: boolean;
  onToggleOffline: () => void;
  queue: QueueEntry[];
  onAddWalkIn: (entry: Omit<QueueEntry, 'id' | 'queueCode' | 'arrivalTime'>) => void;
  onAdvanceQueueStatus: (id: string) => void;
  stylistSplits: StylistSplitConfig[];
  onUpdateStylistPct: (id: string, stylistPct: number) => void;
  campaigns: AdCampaign[];
  onToggleCampaignActive: (id: string) => void;
  onCreateCampaign: (campaign: Omit<AdCampaign, 'id' | 'impressions' | 'clicks' | 'attributedSalesNgn'>) => void;
  subTab?: 'salon' | 'ads';
  onChangeSubTab?: (tab: 'salon' | 'ads') => void;
}

const SHOP_CATEGORIES: Exclude<ShopCategory, 'All'>[] = [
  'Human Hair Wigs',
  'Braids & Attachments',
  'Edge & Hair Care',
  "Men's Fade & Beard Gear",
];

export const PortalView: React.FC<PortalViewProps> = ({
  offlineMode,
  onToggleOffline,
  queue,
  onAddWalkIn,
  onAdvanceQueueStatus,
  stylistSplits,
  onUpdateStylistPct,
  campaigns,
  onToggleCampaignActive,
  onCreateCampaign,
  subTab: controlledSubTab,
  onChangeSubTab,
}) => {
  const [internalSubTab, setInternalSubTab] = useState<'salon' | 'ads'>('salon');
  const subTab = controlledSubTab ?? internalSubTab;
  const setSubTab = onChangeSubTab ?? setInternalSubTab;

  // Walk-in add form state
  const [showWalkInForm, setShowWalkInForm] = useState(false);
  const [walkInCustomer, setWalkInCustomer] = useState('');
  const [walkInService, setWalkInService] = useState('Low Taper Fade + Sponge Curls');
  const [walkInStylist, setWalkInStylist] = useState('Tunde');
  const [walkInAmount, setWalkInAmount] = useState('4000');
  const [walkInError, setWalkInError] = useState('');

  // Launch Campaign Modal state
  const [showAdModal, setShowAdModal] = useState(false);
  const [adBrand, setAdBrand] = useState('Lagos Luxe Hair');
  const [adTitle, setAdTitle] = useState('Bone Straight HD Bob — Abuja Launch');
  const [adSubtitle, setAdSubtitle] = useState('Pre-plucked 13x4 lace · Free same-day Wuse II courier.');
  const [adGender, setAdGender] = useState<Gender>('women');
  const [adTrigger, setAdTrigger] = useState('Oval');
  const [adPlacement, setAdPlacement] = useState<AdPlacement>('Inside AI Scan Result');
  const [adBudget, setAdBudget] = useState('20000');
  const [adCategory, setAdCategory] = useState<Exclude<ShopCategory, 'All'>>('Human Hair Wigs');
  const [adFormError, setAdFormError] = useState('');

  // Salon OS KPIs
  const todayGmvNgn =
    185500 + queue.filter((q) => q.status === 'Completed').reduce((s, q) => s + q.amountNgn, 0);
  const activeChairsCount = Math.min(6, 2 + queue.filter((q) => q.status === 'Seated').length);
  const lockedDepositsNgn = queue.reduce((sum, q) => sum + q.depositNgn, 0);
  const pendingSplitsNgn = queue
    .filter((q) => q.status !== 'Completed')
    .reduce((sum, q) => {
      const cfg = stylistSplits.find((sp) => sp.stylistName === q.stylistName) ?? stylistSplits[0];
      const split = calculateCommissionSplit(q.amountNgn, cfg.stylistPct, cfg.platformPct);
      return sum + split.stylistNgn;
    }, 0);

  // Brand Ads KPIs
  const totalImpressions = campaigns.reduce((s, c) => s + c.impressions, 0);
  const totalClicks = campaigns.reduce((s, c) => s + c.clicks, 0);
  const scanCtr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(1) : '0.0';
  const totalAttributedSales = campaigns.reduce((s, c) => s + c.attributedSalesNgn, 0);
  const remainingBudget = campaigns
    .filter((c) => c.active)
    .reduce((s, c) => s + c.dailyBudgetNgn * 7, 0);

  const handleWalkInSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = walkInCustomer.trim();
    const amount = Number(walkInAmount);
    if (!name || !Number.isFinite(amount) || amount <= 0) {
      setWalkInError('Provide a client name and valid ₦ amount.');
      return;
    }
    setWalkInError('');
    onAddWalkIn({
      customerName: name,
      serviceName: walkInService,
      stylistName: walkInStylist,
      amountNgn: amount,
      depositNgn: Math.round(amount * 0.3),
      status: 'Waiting',
    });
    setWalkInCustomer('');
    setShowWalkInForm(false);
  };

  const handleCreateCampaignSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const budget = Number(adBudget);
    if (!adBrand.trim() || !adTitle.trim() || !adTrigger.trim() || !Number.isFinite(budget) || budget < 1000) {
      setAdFormError('Fill all campaign fields with a daily budget of at least ₦1,000.');
      return;
    }
    setAdFormError('');
    onCreateCampaign({
      brandName: adBrand.trim(),
      title: adTitle.trim(),
      subtitle: adSubtitle.trim() || 'Verified Abuja beauty retail partner.',
      targetGender: adGender,
      trigger: adTrigger.trim(),
      placement: adPlacement,
      dailyBudgetNgn: budget,
      active: true,
      ctaLabel: `Shop ${adCategory}`,
      linkedCategory: adCategory,
    });
    setShowAdModal(false);
  };

  return (
    <section aria-labelledby="portal-heading" className="space-y-6">
      {/* Portal Top Switcher + Offline Sync Toggle */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#71717A]">
            Dual Business Operating System · Abuja Merchant &amp; Brand Network
          </p>
          <h1 id="portal-heading" className="mt-1 text-2xl sm:text-3xl font-bold text-[#09090B]">
            GroomOS Business Portal
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Offline-First Sync Toggle */}
          <button
            type="button"
            onClick={onToggleOffline}
            aria-pressed={offlineMode}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              offlineMode
                ? 'border-[#D97706]/50 bg-[#D97706]/10 text-[#D97706]'
                : 'border-[#059669]/40 bg-[#059669]/5 text-[#059669]'
            }`}
          >
            {offlineMode ? (
              <>
                <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
                Offline Mode (Saved Locally)
              </>
            ) : (
              <>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Synced
              </>
            )}
          </button>

          {/* Sub-Tab Switcher */}
          <div
            role="tablist"
            aria-label="Business portal modes"
            className="inline-flex rounded-lg border border-[#E4E4E7] bg-white p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'salon'}
              onClick={() => setSubTab('salon')}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                subTab === 'salon'
                  ? 'bg-[#09090B] text-white'
                  : 'text-[#71717A] hover:text-[#09090B]'
              }`}
            >
              <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
              Salon OS
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'ads'}
              onClick={() => setSubTab('ads')}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                subTab === 'ads'
                  ? 'bg-[#09090B] text-white'
                  : 'text-[#71717A] hover:text-[#09090B]'
              }`}
            >
              <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
              Brand Ads Manager
            </button>
          </div>
        </div>
      </div>

      {/* SUB-TAB A: SALON OS */}
      {subTab === 'salon' ? (
        <div className="space-y-6">
          {/* 4 Crisp KPI Cards */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-[#E4E4E7] bg-white p-4 sm:p-5">
              <p className="text-xs font-medium text-[#71717A]">Today&apos;s GMV</p>
              <p className="mt-2 text-2xl font-bold text-[#09090B] tabular-nums">
                {formatNaira(todayGmvNgn)}
              </p>
            </div>
            <div className="rounded-xl border border-[#E4E4E7] bg-white p-4 sm:p-5">
              <p className="text-xs font-medium text-[#71717A]">Active Chairs</p>
              <p className="mt-2 text-2xl font-bold text-[#09090B] tabular-nums">
                {activeChairsCount}/6
              </p>
            </div>
            <div className="rounded-xl border border-[#E4E4E7] bg-white p-4 sm:p-5">
              <p className="text-xs font-medium text-[#71717A]">Locked Deposits</p>
              <p className="mt-2 text-2xl font-bold text-[#059669] tabular-nums">
                {formatNaira(lockedDepositsNgn)}
              </p>
            </div>
            <div className="rounded-xl border border-[#E4E4E7] bg-white p-4 sm:p-5">
              <p className="text-xs font-medium text-[#71717A]">Pending Stylist Splits</p>
              <p className="mt-2 text-2xl font-bold text-[#2563EB] tabular-nums">
                {formatNaira(pendingSplitsNgn)}
              </p>
            </div>
          </div>

          {/* Live Floor Queue Board */}
          <div className="rounded-xl border border-[#E4E4E7] bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] p-5">
              <div>
                <h2 className="text-base font-semibold text-[#09090B]">
                  Live Floor Queue Board
                </h2>
                <p className="text-xs text-[#71717A]">
                  One-click chair progression and automatic Monnify split payout release.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowWalkInForm((v) => !v)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#09090B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#27272A] whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Walk-in Add
              </button>
            </div>

            {showWalkInForm && (
              <form
                onSubmit={handleWalkInSubmit}
                className="border-b border-[#E4E4E7] bg-[#FAFAFA] p-5 grid grid-cols-1 gap-3 sm:grid-cols-5 sm:items-end"
              >
                <div>
                  <label htmlFor="walkin-name" className="block text-xs font-medium text-[#09090B]">
                    Client Name
                  </label>
                  <input
                    id="walkin-name"
                    type="text"
                    value={walkInCustomer}
                    onChange={(e) => setWalkInCustomer(e.target.value)}
                    placeholder="e.g. Chinedu"
                    className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs text-[#09090B]"
                  />
                </div>
                <div>
                  <label htmlFor="walkin-service" className="block text-xs font-medium text-[#09090B]">
                    Service
                  </label>
                  <select
                    id="walkin-service"
                    value={walkInService}
                    onChange={(e) => setWalkInService(e.target.value)}
                    className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-1.5 text-xs text-[#09090B]"
                  >
                    <option>Low Taper Fade + Sponge Curls</option>
                    <option>High Skin Fade + Full Beard Sculpt</option>
                    <option>Waist-Length Boho Knotless</option>
                    <option>13x4 Bone Straight Bob Wig Install</option>
                    <option>Sleek All-Back Cornrows</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="walkin-stylist" className="block text-xs font-medium text-[#09090B]">
                    Stylist
                  </label>
                  <select
                    id="walkin-stylist"
                    value={walkInStylist}
                    onChange={(e) => setWalkInStylist(e.target.value)}
                    className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-1.5 text-xs text-[#09090B]"
                  >
                    <option>Amina</option>
                    <option>Tunde</option>
                    <option>Zainab</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="walkin-amount" className="block text-xs font-medium text-[#09090B]">
                    Amount (₦)
                  </label>
                  <input
                    id="walkin-amount"
                    type="number"
                    min="1000"
                    step="500"
                    value={walkInAmount}
                    onChange={(e) => setWalkInAmount(e.target.value)}
                    className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs text-[#09090B] tabular-nums"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="min-h-[40px] flex-1 rounded-lg bg-[#09090B] px-3 py-2 text-xs font-medium text-white hover:bg-[#27272A]"
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowWalkInForm(false)}
                    className="min-h-[40px] rounded-lg border border-[#E4E4E7] bg-white px-3 py-2 text-xs font-medium text-[#71717A]"
                  >
                    Cancel
                  </button>
                </div>
                {walkInError && (
                  <p role="alert" className="sm:col-span-5 text-xs font-medium text-[#DC2626]">
                    {walkInError}
                  </p>
                )}
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-xs font-medium text-[#71717A]">
                  <tr>
                    <th className="px-5 py-3">Queue</th>
                    <th className="px-4 py-3">Client</th>
                    <th className="px-4 py-3">Service</th>
                    <th className="px-4 py-3">Stylist</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {queue.map((item) => (
                    <tr key={item.id} className="hover:bg-[#FAFAFA]">
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-[#09090B] tabular-nums whitespace-nowrap">
                        {item.queueCode}
                      </td>
                      <td className="px-4 py-3.5 font-medium text-[#09090B] whitespace-nowrap">
                        {item.customerName}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#71717A]">
                        {item.serviceName}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#09090B]">
                        {item.stylistName}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-[#09090B] tabular-nums whitespace-nowrap">
                        {formatNaira(item.amountNgn)}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold ${
                            item.status === 'Completed'
                              ? 'text-[#059669]'
                              : item.status === 'Seated'
                              ? 'text-[#2563EB]'
                              : 'text-[#D97706]'
                          }`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        {item.status === 'Waiting' && (
                          <button
                            type="button"
                            onClick={() => onAdvanceQueueStatus(item.id)}
                            className="min-h-[36px] rounded-lg border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5]"
                          >
                            Mark Seated
                          </button>
                        )}
                        {item.status === 'Seated' && (
                          <button
                            type="button"
                            onClick={() => onAdvanceQueueStatus(item.id)}
                            className="min-h-[36px] rounded-lg bg-[#09090B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#27272A]"
                          >
                            Complete &amp; Split Payout
                          </button>
                        )}
                        {item.status === 'Completed' && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#059669]">
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            Split Settled
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Automated Monnify Commission Split Ledger */}
          <div className="rounded-xl border border-[#E4E4E7] bg-white p-5 sm:p-6">
            <div className="border-b border-[#E4E4E7] pb-4">
              <h2 className="text-base font-semibold text-[#09090B]">
                Automated Monnify Commission Split Ledger
              </h2>
              <p className="mt-0.5 text-xs text-[#71717A]">
                Adjust stylist commission ratios live to inspect exact sub-account settlements.
              </p>
            </div>

            <div className="mt-4 divide-y divide-[#E4E4E7]">
              {stylistSplits.map((cfg) => {
                const calc = calculateCommissionSplit(
                  cfg.sampleGrossNgn,
                  cfg.stylistPct,
                  cfg.platformPct
                );
                return (
                  <div key={cfg.id} className="py-4 space-y-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-[#09090B]">
                            Stylist {cfg.stylistName}
                          </span>
                          <span aria-hidden="true" className="text-[#71717A]">·</span>
                          <span className="text-xs text-[#71717A]">{cfg.specialty}</span>
                        </div>
                        <p className="mt-1 text-xs text-[#71717A] tabular-nums">
                          {formatNaira(cfg.sampleGrossNgn)} {cfg.sampleServiceName} →{' '}
                          <span className="font-medium text-[#09090B]">
                            Shop Owner ({calc.shopOwnerPct}% = {formatNaira(calc.shopOwnerNgn)})
                          </span>{' '}
                          |{' '}
                          <span className="font-semibold text-[#2563EB]">
                            Stylist {cfg.stylistName} ({calc.stylistPct}% = {formatNaira(calc.stylistNgn)})
                          </span>{' '}
                          |{' '}
                          <span>
                            Platform Fee ({calc.platformPct}% = {formatNaira(calc.platformNgn)})
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-3 sm:w-64 shrink-0">
                        <label
                          htmlFor={`split-slider-${cfg.id}`}
                          className="text-xs font-medium text-[#71717A] whitespace-nowrap"
                        >
                          Stylist %
                        </label>
                        <input
                          id={`split-slider-${cfg.id}`}
                          type="range"
                          min={20}
                          max={60}
                          value={cfg.stylistPct}
                          onChange={(e) => onUpdateStylistPct(cfg.id, Number(e.target.value))}
                          className="w-full accent-[#09090B]"
                        />
                        <span className="w-10 text-right font-mono text-xs font-semibold text-[#09090B] tabular-nums">
                          {calc.stylistPct}%
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* SUB-TAB B: BRAND ADS MANAGER */
        <div className="space-y-6">
          {/* 4 KPI Cards */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-[#E4E4E7] bg-white p-4 sm:p-5">
              <p className="text-xs font-medium text-[#71717A]">Impressions</p>
              <p className="mt-2 text-2xl font-bold text-[#09090B] tabular-nums">
                {totalImpressions.toLocaleString('en-NG')}
              </p>
            </div>
            <div className="rounded-xl border border-[#E4E4E7] bg-white p-4 sm:p-5">
              <p className="text-xs font-medium text-[#71717A]">Scan-Result CTR</p>
              <p className="mt-2 text-2xl font-bold text-[#2563EB] tabular-nums">
                {scanCtr}%
              </p>
            </div>
            <div className="rounded-xl border border-[#E4E4E7] bg-white p-4 sm:p-5">
              <p className="text-xs font-medium text-[#71717A]">Attributed Sales</p>
              <p className="mt-2 text-2xl font-bold text-[#059669] tabular-nums">
                {formatNaira(totalAttributedSales)}
              </p>
            </div>
            <div className="rounded-xl border border-[#E4E4E7] bg-white p-4 sm:p-5">
              <p className="text-xs font-medium text-[#71717A]">Remaining Ad Budget</p>
              <p className="mt-2 text-2xl font-bold text-[#09090B] tabular-nums">
                {formatNaira(remainingBudget)}
              </p>
            </div>
          </div>

          {/* Campaigns Table */}
          <div className="rounded-xl border border-[#E4E4E7] bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] p-5">
              <div>
                <h2 className="text-base font-semibold text-[#09090B]">
                  Active Native Beauty &amp; Grooming Campaigns
                </h2>
                <p className="text-xs text-[#71717A]">
                  Pause, resume, or launch placements synced live with AI Style Scan &amp; Shop.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAdModal(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#09090B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#27272A] whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Launch Ad Campaign
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-xs font-medium text-[#71717A]">
                  <tr>
                    <th className="px-5 py-3">Campaign</th>
                    <th className="px-4 py-3">Placement</th>
                    <th className="px-4 py-3">Target</th>
                    <th className="px-4 py-3 text-right">Daily Budget</th>
                    <th className="px-4 py-3 text-right">Attributed Sales</th>
                    <th className="px-4 py-3">State</th>
                    <th className="px-5 py-3 text-right">Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {campaigns.map((camp) => (
                    <tr key={camp.id} className="hover:bg-[#FAFAFA]">
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-[#09090B]">{camp.title}</div>
                        <div className="text-xs text-[#71717A]">
                          {camp.brandName} · Trigger: {camp.trigger}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#09090B] whitespace-nowrap">
                        {camp.placement}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#71717A] capitalize whitespace-nowrap">
                        {camp.targetGender}
                      </td>
                      <td className="px-4 py-3.5 text-right font-medium text-[#09090B] tabular-nums whitespace-nowrap">
                        {formatNaira(camp.dailyBudgetNgn)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-[#059669] tabular-nums whitespace-nowrap">
                        {formatNaira(camp.attributedSalesNgn)}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold ${
                            camp.active ? 'text-[#059669]' : 'text-[#71717A]'
                          }`}
                        >
                          {camp.active ? 'Live' : 'Paused'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onToggleCampaignActive(camp.id)}
                          aria-label={`${camp.active ? 'Pause' : 'Resume'} ${camp.title}`}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5]"
                        >
                          {camp.active ? (
                            <>
                              <Pause className="h-3 w-3" aria-hidden="true" />
                              Pause
                            </>
                          ) : (
                            <>
                              <Play className="h-3 w-3" aria-hidden="true" />
                              Live
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Launch Ad Campaign Modal */}
          {showAdModal && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="launch-ad-title"
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
            >
              <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-xl border border-[#E4E4E7] bg-white p-6 shadow-xl">
                <div className="flex items-start justify-between gap-4 border-b border-[#E4E4E7] pb-4">
                  <div>
                    <h3 id="launch-ad-title" className="text-lg font-semibold text-[#09090B]">
                      Launch Ad Campaign
                    </h3>
                    <p className="text-xs text-[#71717A]">
                      New campaigns go live immediately in AI Style Scan &amp; Shop placements.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAdModal(false)}
                    aria-label="Close campaign modal"
                    className="rounded-lg p-1.5 text-[#71717A] hover:bg-[#F4F4F5] hover:text-[#09090B]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <form onSubmit={handleCreateCampaignSubmit} className="mt-4 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="ad-brand" className="block text-xs font-medium text-[#09090B]">
                        Brand Name
                      </label>
                      <input
                        id="ad-brand"
                        type="text"
                        value={adBrand}
                        onChange={(e) => setAdBrand(e.target.value)}
                        className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#09090B]"
                      />
                    </div>
                    <div>
                      <label htmlFor="ad-budget" className="block text-xs font-medium text-[#09090B]">
                        Daily Budget (₦)
                      </label>
                      <input
                        id="ad-budget"
                        type="number"
                        min="1000"
                        step="1000"
                        value={adBudget}
                        onChange={(e) => setAdBudget(e.target.value)}
                        className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#09090B] tabular-nums"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="ad-title" className="block text-xs font-medium text-[#09090B]">
                      Campaign Headline
                    </label>
                    <input
                      id="ad-title"
                      type="text"
                      value={adTitle}
                      onChange={(e) => setAdTitle(e.target.value)}
                      className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#09090B]"
                    />
                  </div>

                  <div>
                    <label htmlFor="ad-subtitle" className="block text-xs font-medium text-[#09090B]">
                      Offer Copy
                    </label>
                    <input
                      id="ad-subtitle"
                      type="text"
                      value={adSubtitle}
                      onChange={(e) => setAdSubtitle(e.target.value)}
                      className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#09090B]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <span className="block text-xs font-medium text-[#09090B]">Target Track</span>
                      <div className="mt-1 grid grid-cols-2 gap-1.5">
                        {(['women', 'men'] as Gender[]).map((g) => (
                          <button
                            key={g}
                            type="button"
                            onClick={() => setAdGender(g)}
                            className={`min-h-[38px] rounded-lg border text-xs font-medium capitalize ${
                              adGender === g
                                ? 'border-[#09090B] bg-[#09090B] text-white'
                                : 'border-[#E4E4E7] bg-white text-[#09090B]'
                            }`}
                          >
                            {g}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label htmlFor="ad-trigger" className="block text-xs font-medium text-[#09090B]">
                        Trigger (Face Shape or Service)
                      </label>
                      <input
                        id="ad-trigger"
                        type="text"
                        value={adTrigger}
                        onChange={(e) => setAdTrigger(e.target.value)}
                        placeholder="Oval, Square, Skin Fade..."
                        className="mt-1 w-full min-h-[38px] rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#09090B]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="ad-placement" className="block text-xs font-medium text-[#09090B]">
                        Placement
                      </label>
                      <select
                        id="ad-placement"
                        value={adPlacement}
                        onChange={(e) => setAdPlacement(e.target.value as AdPlacement)}
                        className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#09090B]"
                      >
                        <option value="Inside AI Scan Result">Inside AI Scan Result</option>
                        <option value="Top of Shop">Top of Shop</option>
                      </select>
                    </div>

                    <div>
                      <label htmlFor="ad-category" className="block text-xs font-medium text-[#09090B]">
                        Linked Shop Category
                      </label>
                      <select
                        id="ad-category"
                        value={adCategory}
                        onChange={(e) =>
                          setAdCategory(e.target.value as Exclude<ShopCategory, 'All'>)
                        }
                        className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#09090B]"
                      >
                        {SHOP_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Live Native Ad Card Preview */}
                  <div className="rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-4">
                    <p className="text-[11px] font-medium text-[#71717A] mb-2">
                      Live Native Ad Card Preview ({adPlacement})
                    </p>
                    <div className="rounded-lg border border-[#E4E4E7] bg-white p-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className="font-semibold text-[#2563EB]">Sponsored</span>
                          <span aria-hidden="true" className="text-[#71717A]">·</span>
                          <span className="text-[#71717A]">{adBrand || 'Brand'}</span>
                        </div>
                        <p className="mt-0.5 text-sm font-semibold text-[#09090B] truncate">
                          {adTitle || 'Campaign Title'}
                        </p>
                        <p className="text-xs text-[#71717A] truncate">
                          {adSubtitle || 'Offer copy preview'}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#2563EB] px-2.5 py-1.5 text-xs font-medium text-[#2563EB] shrink-0">
                        Shop <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </span>
                    </div>
                  </div>

                  {adFormError && (
                    <p role="alert" className="text-xs font-medium text-[#DC2626]">
                      {adFormError}
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowAdModal(false)}
                      className="min-h-[42px] rounded-lg border border-[#E4E4E7] bg-white px-4 py-2 text-xs font-medium text-[#09090B] hover:bg-[#FAFAFA]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="min-h-[42px] rounded-lg bg-[#09090B] px-5 py-2 text-xs font-semibold text-white hover:bg-[#27272A]"
                    >
                      Publish Live Campaign
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
