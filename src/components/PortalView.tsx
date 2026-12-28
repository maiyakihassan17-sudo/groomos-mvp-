import React, { useState } from 'react';
import {
  ArrowRight,
  Bell,
  Bookmark,
  CalendarCheck,
  CalendarPlus,
  Check,
  CloudOff,
  ClipboardCheck,
  Loader2,
  LogOut,
  Megaphone,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ScanFace,
  Scissors,
  ShieldCheck,
  Sun,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { buildTouchUpIcs, downloadIcsFile } from '../utils/calendarAndReviews';
import { apiFetch } from '../utils/apiClient';
import {
  AdCampaign,
  AdPlacement,
  BookingTicket,
  CustomerPreferencesRecord,
  CustomerProfileRecord,
  Gender,
  GroomingLane,
  OnboardingStatus,
  OnboardingTrack,
  ProfileRole,
  QueueEntry,
  SalonPartnerDraft,
  SavedLookItem,
  SavedScanResult,
  ShopCategory,
  StylistSplitConfig,
  TouchUpReminder,
} from '../types/groomos';
import { calculateCommissionSplit, formatNaira } from '../utils/groomLogic';
import { formatPercent } from '../utils/formatters';
import {
  formatPayoutBadgeLabel,
  formatVerificationBadgeLabel,
} from '../utils/validationSchemas';
import {
  CREDIT_PACKS,
  SALON_SAAS_TIERS,
  type CreditPackId,
  type SalonSaasTierId,
} from '../utils/monetizationAndTiming';
import { GlowUpTimingPill } from './GlowUpTimingPill';
import { GroomingLaneToggle } from './GroomingLaneToggle';
import { readJsonSafely } from '../utils/apiClient';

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
  onCreateCampaign: (
    campaign: Omit<AdCampaign, 'id' | 'impressions' | 'clicks' | 'attributedSalesNgn'>
  ) => void;
  bookings: BookingTicket[];
  savedScan: SavedScanResult | null;
  savedLooks?: SavedLookItem[];
  onToggleSaveLook?: (look: SavedLookItem) => void;
  reminders?: TouchUpReminder[];
  onDeleteReminder?: (id: string) => void;
  onBookStyleHere?: (
    shopId: string,
    serviceId: string,
    styleName: string,
    chairId?: string
  ) => void;
  onOpenScan: () => void;
  onOpenBook: () => void;
  subTab?: 'salon' | 'ads' | 'admin';
  onChangeSubTab?: (tab: 'salon' | 'ads' | 'admin') => void;
  customerProfile?: CustomerProfileRecord | null;
  customerPreferences?: CustomerPreferencesRecord | null;
  partnerDraft?: SalonPartnerDraft | null;
  onboardingStatus?: OnboardingStatus;
  groomingLane?: GroomingLane;
  onOpenOnboarding?: (track: OnboardingTrack) => void;
  onChangeGroomingLane?: (lane: GroomingLane) => void;
  onSignOut?: () => void;
  onPartnerStatusChanged?: (partner: SalonPartnerDraft) => void;
  onNotify?: (message: string, tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian') => void;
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
  bookings,
  savedScan,
  savedLooks = [],
  onToggleSaveLook,
  reminders = [],
  onDeleteReminder,
  onBookStyleHere,
  onOpenScan,
  onOpenBook,
  subTab: controlledSubTab,
  onChangeSubTab,
  customerProfile,
  customerPreferences,
  partnerDraft,
  onboardingStatus = 'unset',
  groomingLane,
  onOpenOnboarding,
  onChangeGroomingLane,
  onSignOut,
  onPartnerStatusChanged,
  onNotify,
}) => {
  const [role, setRole] = useState<ProfileRole>('consumer');
  const [internalSubTab, setInternalSubTab] = useState<'salon' | 'ads' | 'admin'>('salon');
  const [lowGlareMode, setLowGlareMode] = useState(true);
  const subTab = controlledSubTab ?? internalSubTab;
  const setSubTab = onChangeSubTab ?? setInternalSubTab;

  // Admin Review & Ops Overview state
  const [opsLoading, setOpsLoading] = useState(false);
  const [opsPartners, setOpsPartners] = useState<SalonPartnerDraft[]>([]);
  const [opsBookings, setOpsBookings] = useState<BookingTicket[]>([]);
  const [opsMeta, setOpsMeta] = useState<{
    paymentMode: string;
    persistenceMode: string;
    pendingReviewCount: number;
  }>({ paymentMode: 'sandbox', persistenceMode: 'memory', pendingReviewCount: 0 });
  const [opsBusyId, setOpsBusyId] = useState<string | null>(null);

  const loadOpsOverview = async () => {
    setOpsLoading(true);
    try {
      const res = await apiFetch('/api/ops/overview');
      if (!res.ok) return;
      const data = (await res.json()) as {
        partners?: SalonPartnerDraft[];
        bookings?: BookingTicket[];
        paymentMode?: string;
        persistenceMode?: string;
        pendingReviewCount?: number;
      };
      setOpsPartners(Array.isArray(data.partners) ? data.partners : []);
      setOpsBookings(Array.isArray(data.bookings) ? data.bookings : []);
      setOpsMeta({
        paymentMode: data.paymentMode || 'sandbox',
        persistenceMode: data.persistenceMode || 'memory',
        pendingReviewCount: data.pendingReviewCount || 0,
      });
    } finally {
      setOpsLoading(false);
    }
  };

  const [creditBalance, setCreditBalance] = useState<number>(2);
  const [buyingPackId, setBuyingPackId] = useState<CreditPackId | null>(null);
  const [selectedTierId, setSelectedTierId] = useState<SalonSaasTierId>('growth');

  const loadCreditBalance = React.useCallback(async () => {
    try {
      const res = await apiFetch('/api/credits');
      const parsed = await readJsonSafely<{ balance?: number }>(res);
      if (parsed.ok && typeof parsed.data?.balance === 'number') {
        setCreditBalance(parsed.data.balance);
      }
    } catch {
      // Quietly keep default preview balance when offline
    }
  }, []);

  React.useEffect(() => {
    void loadCreditBalance();
  }, [loadCreditBalance]);

  const handlePurchasePack = async (packId: CreditPackId) => {
    setBuyingPackId(packId);
    try {
      const res = await apiFetch('/api/credits/purchase', {
        method: 'POST',
        body: JSON.stringify({ packId }),
      });
      const parsed = await readJsonSafely<{ balance?: number; pack?: { label: string; credits: number } }>(
        res,
        'Could not add credits right now.'
      );
      if (parsed.ok && typeof parsed.data?.balance === 'number') {
        setCreditBalance(parsed.data.balance);
        onNotify?.(
          `Added ${parsed.data.pack?.credits ?? ''} Lookbook credits (Sandbox)`.trim(),
          'emerald'
        );
      } else {
        onNotify?.(parsed.errorMessage ?? 'Could not add credits right now.', 'amber');
      }
    } finally {
      setBuyingPackId(null);
    }
  };

  React.useEffect(() => {
    if (role === 'studio' && (subTab === 'admin' || subTab === 'salon')) {
      void loadOpsOverview();
    }
  }, [role, subTab]);

  const handleReviewPartner = async (
    partnerId: string,
    verificationStatus: SalonPartnerDraft['verificationStatus'],
    payoutStatus?: SalonPartnerDraft['payoutStatus']
  ) => {
    setOpsBusyId(partnerId);
    try {
      const res = await apiFetch(`/api/ops/partners/${encodeURIComponent(partnerId)}/status`, {
        method: 'POST',
        body: JSON.stringify({ verificationStatus, payoutStatus }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        partner?: SalonPartnerDraft;
        error?: string;
      };
      if (!res.ok || !data.partner) {
        onNotify?.(data.error || 'Could not update studio status.', 'amber');
        return;
      }
      setOpsPartners((prev) =>
        prev.map((p) => (p.id === partnerId ? data.partner! : p))
      );
      setOpsMeta((m) => ({
        ...m,
        pendingReviewCount: Math.max(
          0,
          opsPartners.filter((p) =>
            p.id === partnerId
              ? data.partner!.verificationStatus === 'pending_review'
              : p.verificationStatus === 'pending_review'
          ).length
        ),
      }));
      onPartnerStatusChanged?.(data.partner);
      onNotify?.(
        `${data.partner.studioName} marked ${data.partner.verificationStatus.replace('_', ' ')}`,
        'emerald'
      );
    } finally {
      setOpsBusyId(null);
    }
  };

  const handleTransitionLiveBooking = async (
    bookingId: string,
    status: 'seated' | 'completed' | 'cancelled' | 'no_show'
  ) => {
    setOpsBusyId(bookingId);
    try {
      const res = await apiFetch(`/api/bookings/${encodeURIComponent(bookingId)}/transition`, {
        method: 'POST',
        body: JSON.stringify({ status }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ticket?: BookingTicket;
        error?: string;
      };
      if (!res.ok || !data.ticket) {
        onNotify?.(data.error || 'Could not update booking state.', 'amber');
        return;
      }
      setOpsBookings((prev) => prev.map((b) => (b.id === bookingId ? data.ticket! : b)));
      onNotify?.(`${data.ticket.queueCode} updated to ${data.ticket.status}`, 'emerald');
    } finally {
      setOpsBusyId(null);
    }
  };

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
  const [adSubtitle, setAdSubtitle] = useState(
    'Pre-plucked 13x4 lace · Free same-day Wuse II courier.'
  );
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
      const cfg =
        stylistSplits.find((sp) => sp.stylistName === q.stylistName) ?? stylistSplits[0];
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
    if (
      !adBrand.trim() ||
      !adTitle.trim() ||
      !adTrigger.trim() ||
      !Number.isFinite(budget) ||
      budget < 1000
    ) {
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
    <section aria-labelledby="profile-heading" className="space-y-6">
      {/* Header with Explicit Consumer vs. Studio Partner Role Switcher */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-[#E4E4E7] pb-5">
        <div>
          <p className="text-xs font-medium text-[#71717A]">
            {role === 'consumer'
              ? 'Personal account · Abuja'
              : 'Studio partner workspace · Abuja'}
          </p>
          <h1 id="profile-heading" className="mt-1 text-2xl sm:text-3xl font-bold text-[#09090B]">
            {role === 'consumer' ? 'Profile' : 'Studio & Brand Console'}
          </h1>
        </div>

        {/* Explicit Role Switcher */}
        <div
          role="tablist"
          aria-label="Account mode"
          className="inline-flex w-full sm:w-fit items-center rounded-xl border border-[#E4E4E7] bg-[#F4F4F5] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={role === 'consumer'}
            onClick={() => setRole('consumer')}
            className={`flex-1 sm:flex-none inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              role === 'consumer'
                ? 'bg-white text-[#09090B] shadow-sm'
                : 'text-[#71717A] hover:text-[#09090B]'
            }`}
          >
            <User className="h-3.5 w-3.5" aria-hidden="true" />
            Consumer
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={role === 'studio'}
            onClick={() => setRole('studio')}
            className={`flex-1 sm:flex-none inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              role === 'studio'
                ? 'bg-white text-[#09090B] shadow-sm'
                : 'text-[#71717A] hover:text-[#09090B]'
            }`}
          >
            <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
            Studio Partner
          </button>
        </div>
      </div>

      {/* CONSUMER PROFILE VIEW */}
      {role === 'consumer' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Customer Account / Sign Up Entry */}
          <div className="lg:col-span-12 rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#71717A]">
                <User className="h-4 w-4 text-[#09090B]" aria-hidden="true" />
                <span>{customerProfile ? 'Account synced' : 'Quick setup (< 60s)'}</span>
                {customerProfile?.otpVerified && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[#059669]">Verified</span>
                  </>
                )}
              </div>
              {customerProfile ? (
                <>
                  <h2 className="text-lg font-bold text-[#09090B] truncate">
                    {customerProfile.fullName}{' '}
                    <span className="font-normal text-sm text-[#71717A]">
                      @{customerProfile.displayHandle}
                    </span>
                  </h2>
                  <p className="text-xs text-[#71717A] tabular-nums">
                    {customerPreferences?.district ?? 'Wuse II'}, Abuja ·{' '}
                    {customerPreferences?.groomingLane
                      ? `${customerPreferences.groomingLane[0].toUpperCase()}${customerPreferences.groomingLane.slice(1)} lane`
                      : customerPreferences?.hairContext === 'men'
                      ? 'Masculine lane'
                      : customerPreferences?.hairContext === 'women'
                      ? 'Feminine lane'
                      : 'Unisex lane'}{' '}
                    · {customerPreferences?.budgetTier ?? 'mid'} budget · Touch-up every{' '}
                    {customerPreferences?.touchupIntervalDays ?? 21} days
                  </p>
                </>
              ) : (
                <>
                  <h2 className="text-lg font-semibold text-[#09090B]">
                    {onboardingStatus === 'browsing'
                      ? 'Finish Sign-Up'
                      : 'Sign up or complete your profile'}
                  </h2>
                  <p className="text-xs leading-relaxed text-[#71717A]">
                    Save your neighborhood, hair context, budget tier, and touch-up schedule so Scan,
                    Map, and Book stay personalized across reloads.
                  </p>
                </>
              )}
              {onChangeGroomingLane && (() => {
                const activeLane: GroomingLane =
                  groomingLane ??
                  customerPreferences?.groomingLane ??
                  (customerPreferences?.hairContext === 'men'
                    ? 'masculine'
                    : customerPreferences?.hairContext === 'women'
                      ? 'feminine'
                      : 'unisex');
                return (
                  <div className="pt-2 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[11px] font-medium text-[#71717A]">Grooming lane</span>
                      <span className="text-[10px] text-[#71717A]">Saved across reloads</span>
                    </div>
                    <GroomingLaneToggle
                      value={activeLane}
                      onChange={onChangeGroomingLane}
                      ariaLabel="Grooming lane"
                      size="compact"
                      showActiveHint
                    />
                  </div>
                );
              })()}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onOpenOnboarding && (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenOnboarding('customer')}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#09090B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#27272A] whitespace-nowrap"
                  >
                    <span>
                      {customerProfile
                        ? 'Edit Profile'
                        : onboardingStatus === 'browsing'
                          ? 'Finish Sign-Up'
                          : 'Complete Profile'}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  {!partnerDraft && (
                    <button
                      type="button"
                      onClick={() => onOpenOnboarding('salon_owner')}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-4 py-2 text-xs font-semibold text-[#09090B] hover:bg-[#F4F4F5] whitespace-nowrap"
                    >
                      <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                      List a Salon
                    </button>
                  )}
                </>
              )}
              {(customerProfile || partnerDraft) && onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3.5 py-2 text-xs font-semibold text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#09090B] whitespace-nowrap"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign Out
                </button>
              )}
            </div>
          </div>

          {/* Saved Grooming Profile */}
          <div className="lg:col-span-6 rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[#71717A]">
                <ScanFace className="h-4 w-4 text-[#09090B]" aria-hidden="true" />
                <span>Latest style scan</span>
              </div>
              {savedScan ? (
                <>
                  <h2 className="text-lg font-semibold text-[#09090B]">
                    {savedScan.analysis.faceShape} face ·{' '}
                    {savedScan.analysis.gender === 'women' ? 'Women' : 'Men'}
                  </h2>
                  <p className="text-sm leading-relaxed text-[#71717A]">
                    {savedScan.analysis.proportionRuleSummary}
                  </p>
                  <p className="text-xs text-[#059669] tabular-nums">
                    {savedScan.analysis.source === 'gemini' && savedScan.analysis.confidence
                      ? `Saved to profile (${formatPercent(savedScan.analysis.confidence)} confidence)`
                      : 'Saved manual selection'}
                  </p>
                </>
              ) : customerPreferences?.faceShape ? (
                <>
                  <h2 className="text-lg font-semibold text-[#09090B]">
                    {customerPreferences.faceShape} face · Registered
                  </h2>
                  <p className="text-sm leading-relaxed text-[#71717A]">
                    Your saved face shape personalizes local studio recommendations and style
                    matches.
                  </p>
                  <p className="text-xs text-[#059669] tabular-nums">
                    {customerPreferences.faceShapeSource === 'gemini' &&
                    typeof customerPreferences.faceConfidence === 'number'
                      ? `Saved to profile (${formatPercent(Math.round(customerPreferences.faceConfidence * 100))} confidence)`
                      : 'Saved manual override'}
                  </p>
                </>
              ) : (
                <>
                  <h2 className="text-lg font-semibold text-[#09090B]">No saved scan yet</h2>
                  <p className="text-sm leading-relaxed text-[#71717A]">
                    Run a quick face-shape scan or select your shape manually to save local studio
                    recommendations here.
                  </p>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenScan}
              className="inline-flex min-h-[44px] w-fit items-center gap-2 rounded-xl bg-[#09090B] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#27272A] transition-colors whitespace-nowrap"
            >
              <span>{savedScan ? 'View Style Scan' : 'Start Style Scan'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Active Bookings Summary */}
          <div className="lg:col-span-6 rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-medium text-[#71717A]">
                <CalendarCheck className="h-4 w-4 text-[#09090B]" aria-hidden="true" />
                <span>Your studio bookings</span>
              </div>

              {bookings.length > 0 ? (
                <div className="divide-y divide-[#E4E4E7]">
                  {bookings.slice(0, 3).map((b) => (
                    <div key={b.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#09090B] truncate">
                          {b.serviceName}
                        </p>
                        <p className="text-xs text-[#71717A] tabular-nums">
                          {b.queueCode} · {b.shopName}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-[#059669] whitespace-nowrap shrink-0">
                        {b.status}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <>
                  <h2 className="text-lg font-semibold text-[#09090B]">No active tickets</h2>
                  <p className="text-sm leading-relaxed text-[#71717A]">
                    Lock a chair across Wuse II, Maitama, Utako, Garki, or Gwarinpa with a deposit
                    and instant queue code.
                  </p>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenBook}
              className="inline-flex min-h-[44px] w-fit items-center gap-2 rounded-xl border border-[#E4E4E7] bg-white px-5 py-2.5 text-sm font-medium text-[#09090B] hover:bg-[#F4F4F5] transition-colors whitespace-nowrap"
            >
              <span>{bookings.length > 0 ? 'Manage Bookings' : 'Book a Studio'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Touch-Up Reminders */}
          <div className="lg:col-span-6 rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[#71717A]">
                <Bell className="h-4 w-4 text-[#09090B]" aria-hidden="true" />
                <span>Touch-up reminders</span>
              </div>
              {reminders.length > 0 && (
                <span className="text-xs font-semibold text-[#09090B] tabular-nums">
                  {reminders.length}
                </span>
              )}
            </div>

            {reminders.length > 0 ? (
              <div className="divide-y divide-[#F4F4F5]">
                {reminders.map((rem) => (
                  <div key={rem.id} className="py-3 first:pt-1 last:pb-0 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#09090B] truncate">
                        {rem.styleName}
                      </p>
                      <p className="text-xs text-[#71717A] tabular-nums">
                        {rem.shopName}
                        {rem.chairLabel ? ` · ${rem.chairLabel}` : ''} · {rem.cadenceLabel} · Due{' '}
                        {rem.dueDateLabel}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          downloadIcsFile(
                            `groomos-touchup-${rem.id}.ics`,
                            buildTouchUpIcs(rem)
                          );
                          onNotify?.('Touch-up reminder exported (.ics)', 'emerald');
                        }}
                        aria-label={`Export calendar reminder for ${rem.styleName}`}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E4E4E7] text-[#52525B] hover:border-[#09090B]"
                      >
                        <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      {onBookStyleHere && (
                        <button
                          type="button"
                          onClick={() =>
                            onBookStyleHere(rem.shopId, rem.serviceId, rem.styleName, rem.chairId)
                          }
                          className="inline-flex min-h-[36px] items-center rounded-lg bg-[#09090B] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#27272A] whitespace-nowrap"
                        >
                          Re-Book
                        </button>
                      )}
                      {onDeleteReminder && (
                        <button
                          type="button"
                          onClick={() => onDeleteReminder(rem.id)}
                          aria-label={`Remove reminder for ${rem.styleName}`}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E4E4E7] text-[#71717A] hover:text-[#DC2626] hover:border-[#DC2626]/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-[#71717A]">
                Tap &ldquo;Remind Me for Touch-Up&rdquo; on any style guide or booking ticket to
                queue your next 14-day line-up, 21-day retwist, or 35-day braid refresh here.
              </p>
            )}

            <div className="pt-2">
              <GlowUpTimingPill
                city={
                  customerPreferences?.city === 'Lagos' || customerPreferences?.city === 'Port Harcourt'
                    ? customerPreferences.city
                    : 'Abuja'
                }
                gender={customerPreferences?.hairContext === 'men' ? 'men' : 'women'}
                compact
              />
            </div>
          </div>

          {/* Consumer AI Lookbook Credit Packs */}
          <div className="lg:col-span-6 rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#09090B]">Lookbook Preview Credits</h3>
                <p className="text-xs text-[#71717A]">
                  Optional photo try-on packs · Always falls back cleanly if unavailable
                </p>
              </div>
              <span className="rounded-full bg-[#09090B] px-2.5 py-1 text-xs font-semibold text-white tabular-nums whitespace-nowrap">
                {creditBalance} left
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {CREDIT_PACKS.map((pack) => (
                <div
                  key={pack.id}
                  className={`rounded-xl border p-3 flex flex-col justify-between gap-2 ${
                    pack.badge ? 'border-[#09090B] bg-[#FAFAFA]' : 'border-[#E4E4E7] bg-white'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-[#09090B]">{pack.label}</span>
                      {pack.badge && (
                        <span className="text-[10px] font-semibold text-[#059669]">{pack.badge}</span>
                      )}
                    </div>
                    <p className="mt-1 text-base font-bold text-[#09090B] tabular-nums">
                      {formatNaira(pack.priceNgn)}
                    </p>
                    <p className="text-[11px] text-[#71717A] tabular-nums">
                      {pack.credits} credits · {pack.perPreviewLabel}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={buyingPackId !== null}
                    onClick={() => void handlePurchasePack(pack.id)}
                    className="w-full min-h-[38px] rounded-lg border border-[#E4E4E7] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#09090B] hover:border-[#09090B] disabled:opacity-50 transition-colors"
                  >
                    {buyingPackId === pack.id ? 'Adding...' : 'Top up (Sandbox)'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Saved Looks */}
          <div className="lg:col-span-6 rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[#71717A]">
                <Bookmark className="h-4 w-4 text-[#09090B]" aria-hidden="true" />
                <span>Saved looks</span>
              </div>
              {savedLooks.length > 0 && (
                <span className="text-xs font-semibold text-[#09090B] tabular-nums">
                  {savedLooks.length}
                </span>
              )}
            </div>

            {savedLooks.length > 0 ? (
              <div className="divide-y divide-[#F4F4F5]">
                {savedLooks.map((look) => (
                  <div key={look.id} className="py-3 first:pt-1 last:pb-0 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-[#059669]">
                        {look.commitmentTier} · {look.faceShape}
                      </p>
                      <p className="text-sm font-semibold text-[#09090B] truncate">{look.name}</p>
                      <p className="text-xs text-[#71717A] tabular-nums">
                        {look.faceShapeSource === 'gemini' ? 'Vision Scan' : 'Manual Override'}
                        {look.estimatedPriceNgn ? ` · ${formatNaira(look.estimatedPriceNgn)}` : ''}
                      </p>
                    </div>
                    {onToggleSaveLook && (
                      <button
                        type="button"
                        onClick={() => onToggleSaveLook(look)}
                        aria-label={`Remove ${look.name} from saved looks`}
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E4E4E7] text-[#71717A] hover:text-[#DC2626] hover:border-[#DC2626]/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-[#71717A]">
                Save picks from your 3-card style deck to compare prices and bring them to your
                stylist later.
              </p>
            )}
          </div>

          {/* Privacy Assurance Row */}
          <div className="lg:col-span-12 rounded-2xl border border-[#E4E4E7] bg-white p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <ShieldCheck className="h-5 w-5 text-[#059669] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h3 className="text-sm font-semibold text-[#09090B]">
                  Photo privacy on GroomOS
                </h3>
                <p className="mt-0.5 text-xs leading-relaxed text-[#71717A]">
                  EXIF location and camera metadata are stripped on your device before analysis.
                  Photos are analyzed instantly and never stored on our servers.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRole('studio')}
              className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-medium text-[#71717A] hover:text-[#09090B] whitespace-nowrap shrink-0"
            >
              <span>Manage a salon or brand campaign</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        /* STUDIO PARTNER & BRAND ADS WORKSPACE (Low-Glare Obsidian Slate / Champagne Gold option) */
        <div
          className={`space-y-6 rounded-3xl transition-colors duration-200 ${
            lowGlareMode
              ? 'studio-os-dark border border-[#2A303C] bg-[#111317] p-3.5 sm:p-5 text-[#F2EFE9]'
              : ''
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
            {/* Sub-Tab Switcher */}
            <div
              role="tablist"
              aria-label="Studio partner tools"
              className={`inline-flex min-w-0 rounded-xl border p-1 ${
                lowGlareMode
                  ? 'border-[#2A303C] bg-[#191D24]'
                  : 'border-[#DDD6CA] bg-white'
              }`}
            >
              <button
                type="button"
                role="tab"
                aria-selected={subTab === 'salon'}
                onClick={() => setSubTab('salon')}
                className={`inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2 sm:px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  subTab === 'salon'
                    ? lowGlareMode
                      ? 'bg-[#D4A359] text-[#111317]'
                      : 'bg-[#181512] text-[#F5F2EC]'
                    : lowGlareMode
                    ? 'text-[#A7B0C0] hover:text-[#F2EFE9]'
                    : 'text-[#5C554E] hover:text-[#181512]'
                }`}
              >
                <Scissors className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Salon OS
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={subTab === 'ads'}
                onClick={() => setSubTab('ads')}
                className={`inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2 sm:px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  subTab === 'ads'
                    ? lowGlareMode
                      ? 'bg-[#D4A359] text-[#111317]'
                      : 'bg-[#181512] text-[#F5F2EC]'
                    : lowGlareMode
                    ? 'text-[#A7B0C0] hover:text-[#F2EFE9]'
                    : 'text-[#5C554E] hover:text-[#181512]'
                }`}
              >
                <Megaphone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Ads
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={subTab === 'admin'}
                onClick={() => setSubTab('admin')}
                className={`inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2 sm:px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  subTab === 'admin'
                    ? lowGlareMode
                      ? 'bg-[#D4A359] text-[#111317]'
                      : 'bg-[#181512] text-[#F5F2EC]'
                    : lowGlareMode
                    ? 'text-[#A7B0C0] hover:text-[#F2EFE9]'
                    : 'text-[#5C554E] hover:text-[#181512]'
                }`}
              >
                <ClipboardCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Review</span>
                {opsMeta.pendingReviewCount > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                      subTab === 'admin'
                        ? lowGlareMode
                          ? 'bg-[#111317] text-[#D4A359]'
                          : 'bg-white text-[#181512]'
                        : 'bg-[#D4A359] text-[#111317]'
                    }`}
                  >
                    {opsMeta.pendingReviewCount}
                  </span>
                )}
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setLowGlareMode((v) => !v)}
                aria-pressed={lowGlareMode}
                aria-label={lowGlareMode ? 'Switch to light editorial mode' : 'Switch to low-glare obsidian mode'}
                className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  lowGlareMode
                    ? 'border-[#2A303C] bg-[#191D24] text-[#D4A359] hover:border-[#D4A359]/60'
                    : 'border-[#DDD6CA] bg-white text-[#5C554E] hover:text-[#181512]'
                }`}
              >
                {lowGlareMode ? (
                  <>
                    <Moon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">Low-glare</span>
                  </>
                ) : (
                  <>
                    <Sun className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">Day</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onToggleOffline}
                aria-pressed={offlineMode}
                className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl border px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  offlineMode
                    ? 'border-[#D4A359]/60 bg-[#D4A359]/12 text-[#D4A359]'
                    : lowGlareMode
                    ? 'border-[#3FA37A]/50 bg-[#1F6F50]/20 text-[#86D9B4]'
                    : 'border-[#1F6F50]/40 bg-[#1F6F50]/8 text-[#1F6F50]'
                }`}
              >
                {offlineMode ? (
                  <>
                    <CloudOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Offline
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Synced
                  </>
                )}
              </button>
            </div>
          </div>

          {subTab === 'salon' ? (
            <div className="space-y-6">
              {/* Studio Onboarding & Services Catalog Card */}
              <div
                className={`rounded-2xl border p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between ${
                  lowGlareMode
                    ? 'border-[#2A303C] bg-[#191D24] text-[#F2EFE9]'
                    : 'border-[#DDD6CA] bg-white text-[#181512]'
                }`}
              >
                <div className="space-y-1.5 min-w-0">
                  <h2 className="text-sm font-semibold text-[#09090B] truncate">
                    {partnerDraft?.studioName || 'Studio Onboarding & Services Catalog'}
                  </h2>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md bg-[#F4F4F5] px-2 py-0.5 text-[11px] font-semibold text-[#09090B]">
                      {formatVerificationBadgeLabel(partnerDraft?.verificationStatus || 'draft')}
                    </span>
                    <span className="rounded-md bg-[#D97706]/10 px-2 py-0.5 text-[11px] font-semibold text-[#B45309]">
                      {formatPayoutBadgeLabel(partnerDraft?.payoutStatus || 'payout_pending')}
                    </span>
                  </div>
                  <p className="text-xs text-[#71717A] tabular-nums">
                    {partnerDraft
                      ? (() => {
                          const chairCount = partnerDraft.chairs.filter((c) => c.isActive).length;
                          const srvCount = partnerDraft.services.filter((s) => s.isActive).length;
                          return `${partnerDraft.district}, Abuja · ${chairCount} active ${
                            chairCount === 1 ? 'chair' : 'chairs'
                          } · ${srvCount} active ${srvCount === 1 ? 'service' : 'services'}`;
                        })()
                      : 'Add your address, opening hours, active chairs, and full ₦ services menu using Nigerian starter presets.'}
                  </p>
                </div>
                {onOpenOnboarding && (
                  <button
                    type="button"
                    onClick={() => onOpenOnboarding('salon_owner')}
                    className="inline-flex min-h-[44px] w-fit items-center gap-2 rounded-xl bg-[#09090B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#27272A] whitespace-nowrap shrink-0"
                  >
                    <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{partnerDraft ? 'Manage Catalog & Hours' : 'Set Up Studio & Catalog'}</span>
                  </button>
                )}
              </div>

              {/* 4 KPI Cards */}
              <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                <div className="rounded-2xl border border-[#E4E4E7] bg-white p-4 sm:p-5">
                  <p className="text-xs font-medium text-[#71717A]">Today&apos;s GMV</p>
                  <p className="mt-1.5 text-xl sm:text-2xl font-bold text-[#09090B] tabular-nums">
                    {formatNaira(todayGmvNgn)}
                  </p>
                </div>
                <div className="rounded-2xl border border-[#E4E4E7] bg-white p-4 sm:p-5">
                  <p className="text-xs font-medium text-[#71717A]">Active Chairs</p>
                  <p className="mt-1.5 text-xl sm:text-2xl font-bold text-[#09090B] tabular-nums">
                    {activeChairsCount}/6
                  </p>
                </div>
                <div className="rounded-2xl border border-[#E4E4E7] bg-white p-4 sm:p-5">
                  <p className="text-xs font-medium text-[#71717A]">Locked Deposits</p>
                  <p className="mt-1.5 text-xl sm:text-2xl font-bold text-[#059669] tabular-nums">
                    {formatNaira(lockedDepositsNgn)}
                  </p>
                </div>
                <div className="rounded-2xl border border-[#E4E4E7] bg-white p-4 sm:p-5">
                  <p className="text-xs font-medium text-[#71717A]">Pending Splits</p>
                  <p className="mt-1.5 text-xl sm:text-2xl font-bold text-[#2563EB] tabular-nums">
                    {formatNaira(pendingSplitsNgn)}
                  </p>
                </div>
              </div>

              {/* Floor Queue Board */}
              <div className="rounded-2xl border border-[#E4E4E7] bg-white overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] p-5">
                  <div>
                    <h2 className="text-base font-semibold text-[#09090B]">Live Floor Queue</h2>
                    <p className="text-xs text-[#71717A]">
                      Track chairs and release automated split payouts on completion.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowWalkInForm((v) => !v)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#09090B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#27272A] whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add Walk-in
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
                          <td className="px-4 py-3.5 text-xs text-[#71717A]">{item.serviceName}</td>
                          <td className="px-4 py-3.5 text-xs text-[#09090B]">{item.stylistName}</td>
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
                                className="min-h-[38px] rounded-lg border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5]"
                              >
                                Mark Seated
                              </button>
                            )}
                            {item.status === 'Seated' && (
                              <button
                                type="button"
                                onClick={() => onAdvanceQueueStatus(item.id)}
                                className="min-h-[38px] rounded-lg bg-[#09090B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#27272A]"
                              >
                                Complete &amp; Split
                              </button>
                            )}
                            {item.status === 'Completed' && (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#059669]">
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                Settled
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Commission Split Ledger */}
              <div className="rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6">
                <div className="border-b border-[#E4E4E7] pb-4">
                  <h2 className="text-base font-semibold text-[#09090B]">
                    Commission Split Ledger
                  </h2>
                  <p className="mt-0.5 text-xs text-[#71717A]">
                    Adjust stylist commission ratios to inspect exact payouts.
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
                                {cfg.stylistName}
                              </span>
                              <span aria-hidden="true" className="text-[#71717A]">
                                ·
                              </span>
                              <span className="text-xs text-[#71717A]">{cfg.specialty}</span>
                            </div>
                            <p className="mt-1 text-xs text-[#71717A] tabular-nums">
                              {formatNaira(cfg.sampleGrossNgn)} → Studio{' '}
                              <span className="font-medium text-[#09090B]">
                                {formatPercent(calc.shopOwnerPct)} ({formatNaira(calc.shopOwnerNgn)})
                              </span>{' '}
                              · Stylist{' '}
                              <span className="font-semibold text-[#2563EB]">
                                {formatPercent(calc.stylistPct)} ({formatNaira(calc.stylistNgn)})
                              </span>{' '}
                              · Platform {formatPercent(calc.platformPct)} (
                              {formatNaira(calc.platformNgn)})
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
                              {formatPercent(calc.stylistPct)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Salon OS Membership Tiers (Starter / Growth / Pro) */}
              <div className="rounded-2xl border border-[#E4E4E7] bg-white p-5 sm:p-6 space-y-4">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-[#09090B]">
                      Salon OS Membership Tiers
                    </h3>
                    <p className="text-xs text-[#71717A]">
                      Whole-salon pricing covering AI menu imports, CRM win-backs, and chair analytics.
                    </p>
                  </div>
                  <span className="text-[11px] font-medium text-[#059669]">
                    0% fee on direct salon links
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {SALON_SAAS_TIERS.map((tier) => {
                    const isSelected = selectedTierId === tier.id;
                    return (
                      <div
                        key={tier.id}
                        className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition-colors ${
                          isSelected
                            ? 'border-[#09090B] bg-[#FAFAFA]'
                            : 'border-[#E4E4E7] bg-white'
                        }`}
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="text-sm font-bold text-[#09090B]">{tier.name}</h4>
                            {tier.recommended && (
                              <span className="rounded-full bg-[#059669]/10 px-2 py-0.5 text-[10px] font-semibold text-[#059669]">
                                Popular
                              </span>
                            )}
                          </div>
                          <p className="text-lg font-bold text-[#09090B] tabular-nums">
                            {tier.monthlyPriceNgn === 0
                              ? 'Free'
                              : `${formatNaira(tier.monthlyPriceNgn)}/mo`}
                          </p>
                          <p className="text-xs text-[#52525B] leading-relaxed">{tier.tagline}</p>
                          <ul className="space-y-1.5 pt-1 text-[11px] text-[#52525B]">
                            {tier.highlights.map((item) => (
                              <li key={item} className="flex items-start gap-1.5">
                                <Check
                                  className="h-3.5 w-3.5 shrink-0 text-[#059669] mt-0.5"
                                  aria-hidden="true"
                                />
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTierId(tier.id);
                            onNotify?.(
                              `${tier.name} plan selected for studio preview (no charge).`,
                              'emerald'
                            );
                          }}
                          className={`w-full min-h-[40px] rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                            isSelected
                              ? 'bg-[#09090B] text-white'
                              : 'border border-[#E4E4E7] bg-white text-[#09090B] hover:border-[#09090B]'
                          }`}
                        >
                          {isSelected ? 'Selected (Preview)' : `Preview ${tier.name}`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : subTab === 'admin' ? (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-[#E4E4E7] bg-white p-4">
                  <p className="text-xs font-medium text-[#71717A]">Pending Review</p>
                  <p className="mt-1 text-2xl font-bold text-[#D97706] tabular-nums">
                    {opsMeta.pendingReviewCount}
                  </p>
                </div>
                <div className="rounded-2xl border border-[#E4E4E7] bg-white p-4">
                  <p className="text-xs font-medium text-[#71717A]">Payment Mode</p>
                  <p className="mt-1 text-sm font-bold uppercase tracking-wide text-[#09090B]">
                    Monnify {opsMeta.paymentMode}
                  </p>
                </div>
                <div className="col-span-2 sm:col-span-1 rounded-2xl border border-[#E4E4E7] bg-white p-4">
                  <p className="text-xs font-medium text-[#71717A]">Database Adapter</p>
                  <p className="mt-1 text-sm font-bold uppercase tracking-wide text-[#059669]">
                    {opsMeta.persistenceMode === 'supabase' ? 'Supabase Live' : 'Local Fallback'}
                  </p>
                </div>
              </div>

              {/* Partner Approval Queue */}
              <div className="rounded-2xl border border-[#E4E4E7] bg-white overflow-hidden">
                <div className="flex items-center justify-between gap-3 border-b border-[#E4E4E7] p-5">
                  <div>
                    <h2 className="text-base font-semibold text-[#09090B]">
                      Salon Partner Approval Queue
                    </h2>
                    <p className="text-xs text-[#71717A]">
                      Approve studios once active chairs, hours, and ₦ pricing pass review.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadOpsOverview()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E4E4E7] px-3 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] whitespace-nowrap"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${opsLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                    Refresh
                  </button>
                </div>

                {opsLoading && opsPartners.length === 0 ? (
                  <div className="p-8 flex items-center justify-center gap-2 text-xs text-[#71717A]">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Loading submissions…
                  </div>
                ) : opsPartners.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#71717A]">
                    No studio applications submitted yet. Complete &ldquo;Set Up Studio &amp; Catalog&rdquo; in Salon OS to test the approval queue.
                  </div>
                ) : (
                  <div className="divide-y divide-[#E4E4E7]">
                    {opsPartners.map((partner) => {
                      const activeChairs = partner.chairs.filter((c) => c.isActive).length;
                      const activeServices = partner.services.filter((s) => s.isActive).length;
                      const busy = opsBusyId === partner.id;
                      return (
                        <div
                          key={partner.id}
                          className="p-4 sm:p-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm font-semibold text-[#09090B]">
                                {partner.studioName}
                              </h3>
                              <span className="rounded-md bg-[#F4F4F5] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#09090B]">
                                {formatVerificationBadgeLabel(partner.verificationStatus)}
                              </span>
                              <span className="rounded-md bg-[#D97706]/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-[#B45309]">
                                {formatPayoutBadgeLabel(partner.payoutStatus)}
                              </span>
                            </div>
                            <p className="text-xs text-[#71717A] tabular-nums">
                              {partner.district}, {partner.city} · {activeChairs} active chairs ·{' '}
                              {activeServices} active services
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {partner.verificationStatus !== 'verified' && (
                              <button
                                type="button"
                                disabled={busy || !partner.id}
                                onClick={() =>
                                  partner.id && handleReviewPartner(partner.id, 'verified', 'active')
                                }
                                className="min-h-[38px] rounded-xl bg-[#059669] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#047857] disabled:opacity-60 whitespace-nowrap"
                              >
                                Approve &amp; Publish
                              </button>
                            )}
                            {partner.verificationStatus === 'pending_review' && (
                              <button
                                type="button"
                                disabled={busy || !partner.id}
                                onClick={() =>
                                  partner.id && handleReviewPartner(partner.id, 'draft')
                                }
                                className="min-h-[38px] rounded-xl border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5] disabled:opacity-60 whitespace-nowrap"
                              >
                                Request Changes
                              </button>
                            )}
                            {partner.verificationStatus === 'verified' && (
                              <button
                                type="button"
                                disabled={busy || !partner.id}
                                onClick={() =>
                                  partner.id && handleReviewPartner(partner.id, 'suspended', 'hold')
                                }
                                className="min-h-[38px] rounded-xl border border-[#DC2626]/30 bg-white px-3 py-1.5 text-xs font-medium text-[#DC2626] hover:bg-[#DC2626]/5 disabled:opacity-60 whitespace-nowrap"
                              >
                                Suspend
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Live Server Bookings Transition Controls */}
              {opsBookings.length > 0 && (
                <div className="rounded-2xl border border-[#E4E4E7] bg-white overflow-hidden">
                  <div className="border-b border-[#E4E4E7] p-5">
                    <h2 className="text-base font-semibold text-[#09090B]">
                      Live Booked Chairs (Server Queue)
                    </h2>
                    <p className="text-xs text-[#71717A]">
                      Advance real booked appointments across Confirmed → Seated → Completed or No Show.
                    </p>
                  </div>
                  <div className="divide-y divide-[#E4E4E7]">
                    {opsBookings.map((b) => {
                      const busy = opsBusyId === b.id;
                      return (
                        <div
                          key={b.id}
                          className="p-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#09090B] truncate">
                              {b.queueCode} · {b.customerName}
                            </p>
                            <p className="text-xs text-[#71717A] tabular-nums">
                              {b.shopName} · {b.serviceName} · {formatNaira(b.totalNgn)} ·{' '}
                              <span className="font-semibold text-[#059669]">{b.status}</span>
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {b.status === 'Confirmed' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleTransitionLiveBooking(b.id, 'seated')}
                                className="min-h-[36px] rounded-lg border border-[#E4E4E7] bg-white px-3 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5]"
                              >
                                Seat Guest
                              </button>
                            )}
                            {(b.status === 'Confirmed' || b.status === 'Seated') && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleTransitionLiveBooking(b.id, 'completed')}
                                  className="min-h-[36px] rounded-lg bg-[#09090B] px-3 text-xs font-medium text-white hover:bg-[#27272A]"
                                >
                                  Complete
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleTransitionLiveBooking(b.id, 'no_show')}
                                  className="min-h-[36px] rounded-lg border border-[#DC2626]/30 px-2.5 text-xs font-medium text-[#DC2626] hover:bg-[#DC2626]/5"
                                >
                                  No Show
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              {/* 4 KPI Cards */}
              <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                <div className="rounded-2xl border border-[#E4E4E7] bg-white p-4 sm:p-5">
                  <p className="text-xs font-medium text-[#71717A]">Impressions</p>
                  <p className="mt-1.5 text-xl sm:text-2xl font-bold text-[#09090B] tabular-nums">
                    {totalImpressions.toLocaleString('en-NG')}
                  </p>
                </div>
                <div className="rounded-2xl border border-[#E4E4E7] bg-white p-4 sm:p-5">
                  <p className="text-xs font-medium text-[#71717A]">Scan CTR</p>
                  <p className="mt-1.5 text-xl sm:text-2xl font-bold text-[#2563EB] tabular-nums">
                    {scanCtr}%
                  </p>
                </div>
                <div className="rounded-2xl border border-[#E4E4E7] bg-white p-4 sm:p-5">
                  <p className="text-xs font-medium text-[#71717A]">Attributed Sales</p>
                  <p className="mt-1.5 text-xl sm:text-2xl font-bold text-[#059669] tabular-nums">
                    {formatNaira(totalAttributedSales)}
                  </p>
                </div>
                <div className="rounded-2xl border border-[#E4E4E7] bg-white p-4 sm:p-5">
                  <p className="text-xs font-medium text-[#71717A]">Remaining Budget</p>
                  <p className="mt-1.5 text-xl sm:text-2xl font-bold text-[#09090B] tabular-nums">
                    {formatNaira(remainingBudget)}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-[#E4E4E7] bg-white overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E7] p-5">
                  <div>
                    <h2 className="text-base font-semibold text-[#09090B]">
                      Sponsored Partner Campaigns
                    </h2>
                    <p className="text-xs text-[#71717A]">
                      Manage native sponsored placements across Style Scan and Shop.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAdModal(true)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#09090B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#27272A] whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Launch Campaign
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
                        <th className="px-4 py-3 text-right">Sales</th>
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
                              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-white px-3 py-1.5 text-xs font-medium text-[#09090B] hover:bg-[#F4F4F5]"
                            >
                              {camp.active ? (
                                <>
                                  <Pause className="h-3 w-3" aria-hidden="true" />
                                  Pause
                                </>
                              ) : (
                                <>
                                  <Play className="h-3 w-3" aria-hidden="true" />
                                  Resume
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

              {showAdModal && (
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="launch-ad-title"
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
                >
                  <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#E4E4E7] bg-white p-6 shadow-xl">
                    <div className="flex items-start justify-between gap-4 border-b border-[#E4E4E7] pb-4">
                      <div>
                        <h3 id="launch-ad-title" className="text-lg font-semibold text-[#09090B]">
                          Launch Campaign
                        </h3>
                        <p className="text-xs text-[#71717A]">
                          New campaigns render as labeled Sponsored placements.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowAdModal(false)}
                        aria-label="Close campaign modal"
                        className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#71717A] hover:bg-[#F4F4F5] hover:text-[#09090B]"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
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
                            className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#09090B]"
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
                            className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#09090B] tabular-nums"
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
                          className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#09090B]"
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
                          className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#09090B]"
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
                                className={`min-h-[40px] rounded-lg border text-xs font-medium capitalize ${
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
                            Trigger (Shape or Service)
                          </label>
                          <input
                            id="ad-trigger"
                            type="text"
                            value={adTrigger}
                            onChange={(e) => setAdTrigger(e.target.value)}
                            placeholder="Oval, Square, Skin Fade"
                            className="mt-1 w-full min-h-[40px] rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#09090B]"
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
                            className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#09090B]"
                          >
                            <option value="Inside AI Scan Result">Inside AI Scan Result</option>
                            <option value="Top of Shop">Top of Shop</option>
                          </select>
                        </div>
                        <div>
                          <label htmlFor="ad-category" className="block text-xs font-medium text-[#09090B]">
                            Shop Category
                          </label>
                          <select
                            id="ad-category"
                            value={adCategory}
                            onChange={(e) =>
                              setAdCategory(e.target.value as Exclude<ShopCategory, 'All'>)
                            }
                            className="mt-1 w-full min-h-[42px] rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#09090B]"
                          >
                            {SHOP_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="rounded-xl border border-dashed border-[#D4D4D8] bg-[#FAFAFA] p-4">
                        <p className="text-[11px] font-medium text-[#71717A] mb-2">
                          Sponsored disclosure preview ({adPlacement})
                        </p>
                        <div className="rounded-lg bg-white p-3.5 border border-[#E4E4E7] flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-xs">
                              <span className="font-semibold text-[#52525B]">Sponsored</span>
                              <span aria-hidden="true" className="text-[#A1A1AA]">·</span>
                              <span className="text-[#71717A]">{adBrand || 'Brand'}</span>
                            </div>
                            <p className="mt-0.5 text-sm font-semibold text-[#09090B] truncate">
                              {adTitle || 'Campaign Title'}
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-md border border-[#E4E4E7] px-2.5 py-1.5 text-xs font-medium text-[#09090B] shrink-0">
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
                          Publish Campaign
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
