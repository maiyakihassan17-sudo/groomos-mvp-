import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  LocateFixed,
  Plus,
  RotateCcw,
  Scissors,
  ShieldCheck,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type {
  BudgetTier,
  CustomerOnboardingPayload,
  CustomerPreferencesRecord,
  CustomerProfileRecord,
  GroomingLane,
  HairContext,
  OnboardingTrack,
  SalonChair,
  SalonPartnerDraft,
  ShopLocation,
  WeekDay,
} from '../types/groomos';
import {
  ABUJA_DISTRICTS,
  DISTRICT_COORDS,
  WEEK_DAYS,
  createDefaultOpeningHours,
  customerOnboardingSchema,
  extractZodFieldErrors,
  formatPayoutBadgeLabel,
  formatVerificationBadgeLabel,
  koboToNaira,
  salonPartnerOnboardingSchema,
} from '../utils/validationSchemas';
import { apiFetch, createIdempotencyKey } from '../utils/apiClient';
import { trackEvent } from '../utils/telemetry';
import { formatNaira } from '../utils/groomLogic';
import { AREA_PRESETS, CITY_HUBS } from '../utils/locationLogic';
import {
  CUSTOMER_DRAFT_KEY,
  CUSTOMER_STEP_KEY,
  MERGE_IDEM_KEY,
  SALON_DRAFT_KEY,
  SALON_STEP_KEY,
  getOrCreateGuestId,
} from '../utils/guestOnboarding';
import { ServicesCatalogBuilder } from './ServicesCatalogBuilder';
import { GroomingLaneToggle } from './GroomingLaneToggle';
import { SalonPinPicker } from './SalonPinPicker';
import { RouteErrorBoundary } from './RouteErrorBoundary';
import {
  laneToHairContext,
  normalizeLaneValue,
} from '../utils/groomingLane';

const DAY_LABELS: Record<WeekDay, string> = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
};

interface OnboardingModalProps {
  isOpen: boolean;
  initialTrack?: OnboardingTrack;
  guestId?: string;
  firstRunMode?: boolean;
  onClose: () => void;
  existingCustomer?: {
    profile: CustomerProfileRecord;
    preferences: CustomerPreferencesRecord;
  } | null;
  existingPartner?: SalonPartnerDraft | null;
  onCustomerCompleted: (
    profile: CustomerProfileRecord,
    preferences: CustomerPreferencesRecord
  ) => void;
  onPartnerSaved: (partner: SalonPartnerDraft, shopLocation: ShopLocation | null) => void;
  onAccountLinked?: (
    profile: CustomerProfileRecord,
    preferences: CustomerPreferencesRecord
  ) => void;
  onNotify: (message: string, tone?: 'emerald' | 'amber' | 'cobalt' | 'obsidian') => void;
  googleMapsQuotaExceeded?: boolean;
}

function createInitialCustomerDraft(
  existing?: { profile: CustomerProfileRecord; preferences: CustomerPreferencesRecord } | null
): CustomerOnboardingPayload {
  if (existing) {
    const lane: GroomingLane =
      existing.preferences.groomingLane ??
      normalizeLaneValue(existing.preferences.hairContext) ??
      'unisex';
    return {
      fullName: existing.profile.fullName,
      displayHandle: existing.profile.displayHandle,
      phoneE164: existing.profile.phoneE164 || '',
      email: existing.profile.email || '',
      hairContext: laneToHairContext(lane),
      groomingLane: lane,
      hairTexture: existing.preferences.hairTexture || '4C Coily',
      budgetTier: existing.preferences.budgetTier,
      touchupIntervalDays: existing.preferences.touchupIntervalDays ?? 21,
      touchupRemindersEnabled: existing.preferences.touchupRemindersEnabled,
      city: existing.preferences.city || 'Abuja',
      district: existing.preferences.district || 'Wuse II',
      locationConsent: existing.preferences.locationConsent,
      lat: existing.preferences.lat,
      lng: existing.preferences.lng,
    };
  }
  return {
    fullName: '',
    displayHandle: '',
    phoneE164: '',
    email: '',
    hairContext: 'unisex',
    groomingLane: 'unisex',
    hairTexture: '4C Coily',
    budgetTier: 'mid',
    touchupIntervalDays: 21,
    touchupRemindersEnabled: true,
    city: 'Abuja',
    district: 'Wuse II',
    locationConsent: false,
  };
}

function createInitialSalonDraft(existing?: SalonPartnerDraft | null): SalonPartnerDraft {
  if (existing) return existing;
  const coords = DISTRICT_COORDS['Wuse II'];
  return {
    studioName: '',
    cacNote: '',
    contactPhoneE164: '',
    whatsappPhoneE164: '',
    category: 'unisex',
    city: 'Abuja',
    district: 'Wuse II',
    addressLandmark: '',
    lat: coords.lat,
    lng: coords.lng,
    openingHours: createDefaultOpeningHours(),
    cancellationPolicy:
      'Free reschedule up to 4 hours before slot. Deposits are non-refundable for no-shows.',
    payoutBankName: 'Moniepoint MFB',
    payoutAccountLast4: '',
    payoutStatus: 'payout_pending',
    verificationStatus: 'draft',
    isActive: true,
    chairs: [
      {
        id: 'chair-1',
        label: 'Chair 1',
        stylistName: 'Lead Stylist',
        isActive: true,
        sortOrder: 0,
      },
    ],
    services: [],
  };
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  isOpen,
  initialTrack = 'customer',
  guestId: propGuestId,
  firstRunMode = false,
  onClose,
  existingCustomer,
  existingPartner,
  onCustomerCompleted,
  onPartnerSaved,
  onAccountLinked,
  onNotify,
  googleMapsQuotaExceeded = false,
}) => {
  const [track, setTrack] = useState<OnboardingTrack>(initialTrack);
  const [customerStep, setCustomerStep] = useState<1 | 2 | 3>(1);
  const [salonStep, setSalonStep] = useState<1 | 2 | 3 | 4>(1);
  const [customerDraft, setCustomerDraft] = useState<CustomerOnboardingPayload>(() =>
    createInitialCustomerDraft(existingCustomer)
  );
  const [salonDraft, setSalonDraft] = useState<SalonPartnerDraft>(() =>
    createInitialSalonDraft(existingPartner)
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasSavedDraft, setHasSavedDraft] = useState(false);
  const [otpChannel, setOtpChannel] = useState<'phone' | 'email'>('phone');
  const [otpChallengeId, setOtpChallengeId] = useState<string | null>(null);
  const [otpPreviewCode, setOtpPreviewCode] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [otpNotice, setOtpNotice] = useState('');
  const [mergeStatusNote, setMergeStatusNote] = useState('');
  const [showGpsConsent, setShowGpsConsent] = useState(false);
  const [newChairLabel, setNewChairLabel] = useState('');
  const [newChairStylist, setNewChairStylist] = useState('');

  // Restore autosaved drafts and last active step when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setTrack(initialTrack);
    setFieldErrors({});
    setSubmitError('');
    setOtpNotice('');
    setMergeStatusNote('');
    trackEvent('onboarding_started', 1, { track: initialTrack });

    try {
      const savedCustomerRaw = localStorage.getItem(CUSTOMER_DRAFT_KEY);
      if (savedCustomerRaw) {
        const parsed = JSON.parse(savedCustomerRaw) as CustomerOnboardingPayload;
        const lane: GroomingLane =
          parsed.groomingLane ?? normalizeLaneValue(parsed.hairContext) ?? 'unisex';
        setCustomerDraft({
          ...parsed,
          groomingLane: lane,
          hairContext: laneToHairContext(lane),
        });
        setHasSavedDraft(true);
      } else {
        setCustomerDraft(createInitialCustomerDraft(existingCustomer));
      }

      const savedCustomerStep = Number(localStorage.getItem(CUSTOMER_STEP_KEY));
      if (savedCustomerStep >= 1 && savedCustomerStep <= 3) {
        setCustomerStep(savedCustomerStep as 1 | 2 | 3);
      } else {
        setCustomerStep(1);
      }

      const savedSalonRaw = localStorage.getItem(SALON_DRAFT_KEY);
      if (savedSalonRaw) {
        const parsed = JSON.parse(savedSalonRaw) as SalonPartnerDraft;
        setSalonDraft(parsed);
        setHasSavedDraft(true);
      } else {
        setSalonDraft(createInitialSalonDraft(existingPartner));
      }

      const savedSalonStep = Number(localStorage.getItem(SALON_STEP_KEY));
      if (savedSalonStep >= 1 && savedSalonStep <= 4) {
        setSalonStep(savedSalonStep as 1 | 2 | 3 | 4);
      } else {
        setSalonStep(1);
      }
    } catch {
      // Ignore corrupt draft caches
    }
  }, [isOpen, initialTrack, existingCustomer, existingPartner]);

  // Autosave drafts & step progress on change
  useEffect(() => {
    if (!isOpen) return;
    try {
      localStorage.setItem(CUSTOMER_DRAFT_KEY, JSON.stringify(customerDraft));
      localStorage.setItem(CUSTOMER_STEP_KEY, String(customerStep));
    } catch {
      // Ignore storage quota errors
    }
  }, [isOpen, customerDraft, customerStep]);

  useEffect(() => {
    if (!isOpen) return;
    try {
      localStorage.setItem(SALON_DRAFT_KEY, JSON.stringify(salonDraft));
      localStorage.setItem(SALON_STEP_KEY, String(salonStep));
    } catch {
      // Ignore storage quota errors
    }
  }, [isOpen, salonDraft, salonStep]);

  if (!isOpen) return null;

  const activeGuestId = propGuestId || getOrCreateGuestId();
  const totalSteps = track === 'customer' ? 3 : 4;
  const activeStep = track === 'customer' ? customerStep : salonStep;

  const getStableMergeIdemKey = (): string => {
    try {
      const existing = localStorage.getItem(MERGE_IDEM_KEY);
      if (existing) return existing;
      const fresh = createIdempotencyKey('merge');
      localStorage.setItem(MERGE_IDEM_KEY, fresh);
      return fresh;
    } catch {
      return createIdempotencyKey('merge');
    }
  };

  const syncBaseProfileMerge = async (roleIntent: OnboardingTrack, overrideName?: string) => {
    const res = await apiFetch(
      '/api/auth/merge-guest',
      {
        method: 'POST',
        body: JSON.stringify({
          guestId: activeGuestId,
          roleIntent,
          fullName: (overrideName ?? customerDraft.fullName).trim() || undefined,
          displayHandle: customerDraft.displayHandle.trim() || undefined,
          phoneE164: customerDraft.phoneE164 || undefined,
          email: customerDraft.email || undefined,
          city: customerDraft.city || 'Abuja',
          district: customerDraft.district || 'Wuse II',
          hairContext: customerDraft.hairContext,
          groomingLane:
            customerDraft.groomingLane ??
            normalizeLaneValue(customerDraft.hairContext) ??
            'unisex',
          budgetTier: customerDraft.budgetTier,
          touchupIntervalDays: customerDraft.touchupIntervalDays,
          locationConsent: customerDraft.locationConsent,
          draftSalon:
            roleIntent === 'salon_owner' && salonDraft.studioName.trim().length >= 2
              ? salonDraft
              : null,
        }),
      },
      getStableMergeIdemKey()
    );
    const data = (await res.json().catch(() => ({}))) as {
      status?: string;
      keptExistingRole?: boolean;
      keptExistingSalon?: boolean;
      profile?: CustomerProfileRecord | null;
      preferences?: CustomerPreferencesRecord | null;
      error?: string;
    };
    if (res.ok && data.profile && data.preferences) {
      onAccountLinked?.(data.profile, data.preferences);
      if (data.keptExistingRole || data.keptExistingSalon) {
        setMergeStatusNote(
          'Existing account found — we kept your verified role and studio details while syncing missing preferences.'
        );
      } else if (data.status === 'already_merged') {
        setMergeStatusNote('Account draft already synced safely.');
      }
      return true;
    }
    if (!res.ok) {
      setOtpNotice(data.error || 'Saved locally — sync will retry on finish.');
    }
    return false;
  };

  const handleRequestOtp = async () => {
    const destination =
      otpChannel === 'phone'
        ? (customerDraft.phoneE164 || '').trim()
        : (customerDraft.email || '').trim();
    if (!destination) {
      setOtpNotice(
        otpChannel === 'phone'
          ? 'Enter your Nigerian phone number first.'
          : 'Enter your email address first.'
      );
      return;
    }
    setOtpBusy(true);
    setOtpNotice('');
    try {
      const res = await apiFetch('/api/auth/otp/request', {
        method: 'POST',
        body: JSON.stringify({
          channel: otpChannel,
          destination,
          roleIntent: track,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        challengeId?: string;
        previewCode?: string;
        isExistingAccount?: boolean;
        error?: string;
      };
      if (!res.ok || !data.challengeId) {
        setOtpNotice(data.error || 'Could not send verification code.');
        return;
      }
      setOtpChallengeId(data.challengeId);
      setOtpPreviewCode(data.previewCode ?? null);
      setOtpCode(data.previewCode ?? '');
      setOtpNotice(
        data.isExistingAccount
          ? 'Existing account detected — verifying signs you in safely.'
          : data.previewCode
            ? `Sandbox code ready: ${data.previewCode}`
            : 'Code sent — enter the 6 digits you received.'
      );
      onNotify(
        data.previewCode ? `Sandbox OTP ready: ${data.previewCode}` : 'Verification code sent',
        'cobalt'
      );
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!otpChallengeId) return;
    setOtpBusy(true);
    setOtpNotice('');
    try {
      const res = await apiFetch('/api/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify({
          challengeId: otpChallengeId,
          code: otpCode.trim(),
          fullName: customerDraft.fullName.trim() || undefined,
          roleIntent: track,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        verified?: boolean;
        isExistingAccount?: boolean;
        profile?: CustomerProfileRecord;
        preferences?: CustomerPreferencesRecord;
        error?: string;
      };
      if (!res.ok || !data.verified) {
        setOtpNotice(data.error || 'Invalid code. Please try again.');
        return;
      }
      setOtpVerified(true);
      setOtpPreviewCode(null);
      await syncBaseProfileMerge(track, data.profile?.fullName);
      setOtpNotice(
        data.isExistingAccount
          ? 'Signed into existing account · progress synced.'
          : 'Verified · draft progress now synced.'
      );
      onNotify('Contact verified & synced', 'emerald');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleContinueGuestPreview = async () => {
    setOtpBusy(true);
    try {
      await syncBaseProfileMerge(track);
      setOtpVerified(true);
      setOtpNotice('Sandbox guest session active — progress autosaves safely.');
      onNotify('Sandbox session started', 'obsidian');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleResetDraft = () => {
    if (track === 'customer') {
      localStorage.removeItem(CUSTOMER_DRAFT_KEY);
      localStorage.removeItem(CUSTOMER_STEP_KEY);
      setCustomerDraft(createInitialCustomerDraft(null));
      setCustomerStep(1);
    } else {
      localStorage.removeItem(SALON_DRAFT_KEY);
      localStorage.removeItem(SALON_STEP_KEY);
      setSalonDraft(createInitialSalonDraft(null));
      setSalonStep(1);
    }
    setOtpChallengeId(null);
    setOtpPreviewCode(null);
    setOtpCode('');
    setOtpVerified(false);
    setOtpNotice('');
    setMergeStatusNote('');
    setFieldErrors({});
    setSubmitError('');
    setHasSavedDraft(false);
    onNotify('Onboarding draft cleared', 'obsidian');
  };

  const handleGrantGpsForCustomer = () => {
    setShowGpsConsent(false);
    if (!navigator.geolocation) {
      onNotify('Location is unavailable on this device. Choose an Abuja district instead.', 'amber');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCustomerDraft((prev) => ({
          ...prev,
          locationConsent: true,
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
        }));
        onNotify('GPS location saved with consent', 'emerald');
      },
      () => {
        onNotify('Location permission declined. Using your selected Abuja district.', 'amber');
      },
      { timeout: 6000 }
    );
  };

  const handleCustomerSubmit = async () => {
    setSubmitError('');
    const resolvedLane: GroomingLane =
      customerDraft.groomingLane ??
      normalizeLaneValue(customerDraft.hairContext) ??
      'unisex';
    const parsed = customerOnboardingSchema.safeParse({
      ...customerDraft,
      groomingLane: resolvedLane,
      hairContext: laneToHairContext(resolvedLane),
      phoneE164: customerDraft.phoneE164 || undefined,
      email: customerDraft.email || undefined,
      lat: customerDraft.locationConsent ? customerDraft.lat : undefined,
      lng: customerDraft.locationConsent ? customerDraft.lng : undefined,
    });
    if (!parsed.success) {
      const errs = extractZodFieldErrors(parsed.error);
      setFieldErrors(errs);
      setSubmitError('Please fix the highlighted fields before completing setup.');
      if (errs.fullName || errs.displayHandle || errs.phoneE164 || errs.email) {
        setCustomerStep(1);
      } else {
        setCustomerStep(2);
      }
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);
    try {
      const res = await apiFetch(
        '/api/onboarding/customer',
        {
          method: 'POST',
          body: JSON.stringify(parsed.data),
        },
        createIdempotencyKey('onb-cust')
      );
      const data = (await res.json().catch(() => ({}))) as {
        profile?: CustomerProfileRecord;
        preferences?: CustomerPreferencesRecord;
        fieldErrors?: Record<string, string>;
        error?: string;
      };
      if (!res.ok || !data.profile || !data.preferences) {
        if (data.fieldErrors) setFieldErrors(data.fieldErrors);
        setSubmitError(data.error || 'Could not save your profile right now.');
        return;
      }
      localStorage.removeItem(CUSTOMER_DRAFT_KEY);
      localStorage.removeItem(CUSTOMER_STEP_KEY);
      localStorage.removeItem(MERGE_IDEM_KEY);
      onCustomerCompleted(data.profile, data.preferences);
      trackEvent('onboarding_completed', 1, { track: 'customer', district: data.preferences.district });
      onNotify(`Welcome, ${data.profile.fullName.split(' ')[0]} · Preferences synced`, 'emerald');
      onClose();
    } catch {
      setSubmitError('Connection interrupted. Your draft is saved safely on this device.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSalonSubmit = async (targetStatus: 'draft' | 'pending_review') => {
    setSubmitError('');
    const candidate: SalonPartnerDraft = {
      ...salonDraft,
      verificationStatus: targetStatus,
    };
    const parsed = salonPartnerOnboardingSchema.safeParse(candidate);
    if (!parsed.success) {
      const errs = extractZodFieldErrors(parsed.error);
      setFieldErrors(errs);
      setSubmitError('Please check the highlighted studio details before saving.');
      if (errs.studioName || errs.contactPhoneE164 || errs.whatsappPhoneE164) {
        setSalonStep(1);
      } else if (errs.addressLandmark || errs.lat || errs.openingHours || errs.chairs) {
        setSalonStep(2);
      } else if (errs.services) {
        setSalonStep(3);
      }
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);
    try {
      const endpoint = salonDraft.id
        ? `/api/onboarding/salon/${encodeURIComponent(salonDraft.id)}`
        : '/api/onboarding/salon';
      const method = salonDraft.id ? 'PATCH' : 'POST';
      const res = await apiFetch(
        endpoint,
        {
          method,
          body: JSON.stringify(parsed.data),
        },
        createIdempotencyKey('onb-salon')
      );
      const data = (await res.json().catch(() => ({}))) as {
        partner?: SalonPartnerDraft;
        shopLocation?: ShopLocation | null;
        fieldErrors?: Record<string, string>;
        error?: string;
      };
      if (!res.ok || !data.partner) {
        if (data.fieldErrors) setFieldErrors(data.fieldErrors);
        setSubmitError(data.error || 'Could not save studio details right now.');
        return;
      }
      setSalonDraft(data.partner);
      if (targetStatus === 'pending_review') {
        localStorage.removeItem(SALON_DRAFT_KEY);
        localStorage.removeItem(SALON_STEP_KEY);
        localStorage.removeItem(MERGE_IDEM_KEY);
        trackEvent('salon_submitted_review', data.partner.services.length, {
          district: data.partner.district,
        });
        onNotify(`${data.partner.studioName} submitted for verification`, 'emerald');
        onClose();
      } else {
        trackEvent('salon_draft_saved', data.partner.services.length);
        onNotify('Studio draft saved', 'obsidian');
      }
      onPartnerSaved(data.partner, data.shopLocation ?? null);
    } catch {
      setSubmitError('Connection interrupted. Your studio draft is saved locally.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAddChair = () => {
    const label = newChairLabel.trim();
    if (!label) return;
    const chair: SalonChair = {
      id: `chair-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      label,
      stylistName: newChairStylist.trim() || 'Stylist',
      isActive: true,
      sortOrder: salonDraft.chairs.length,
    };
    setSalonDraft((prev) => ({ ...prev, chairs: [...prev.chairs, chair] }));
    setNewChairLabel('');
    setNewChairStylist('');
  };

  const activeChairsCount = salonDraft.chairs.filter((c) => c.isActive).length;
  const activeServicesCount = salonDraft.services.filter((s) => s.isActive).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-modal-title"
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/50 sm:p-4 backdrop-blur-[2px]"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl border border-[#DDD6CA] bg-white shadow-2xl">
        {/* Sticky Header */}
        <div className="border-b border-[#DDD6CA] p-4 sm:p-5 space-y-3 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#5C554E] tabular-nums">
                Step {activeStep} of {totalSteps}
                {hasSavedDraft ? ' · Draft autosaved' : ''}
              </p>
              <h2
                id="onboarding-modal-title"
                className="mt-0.5 text-lg sm:text-xl font-bold text-[#181512]"
              >
                {track === 'customer' ? 'Complete Your Profile' : 'Studio Partner Setup'}
              </h2>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleResetDraft}
                aria-label="Reset onboarding draft"
                title="Reset draft"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#DDD6CA] text-[#5C554E] hover:text-[#181512]"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close onboarding"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#DDD6CA] text-[#5C554E] hover:text-[#181512]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* 2-Track Switcher */}
          <div
            role="tablist"
            aria-label="Onboarding track"
            className="grid grid-cols-2 rounded-xl border border-[#DDD6CA] bg-[#EAE5DC] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={track === 'customer'}
              onClick={() => {
                setTrack('customer');
                setFieldErrors({});
                setSubmitError('');
              }}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                track === 'customer'
                  ? 'bg-white text-[#181512] shadow-sm'
                  : 'text-[#5C554E] hover:text-[#181512]'
              }`}
            >
              <User className="h-3.5 w-3.5" aria-hidden="true" />
              Customer
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={track === 'salon_owner'}
              onClick={() => {
                setTrack('salon_owner');
                setFieldErrors({});
                setSubmitError('');
              }}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                track === 'salon_owner'
                  ? 'bg-white text-[#181512] shadow-sm'
                  : 'text-[#5C554E] hover:text-[#181512]'
              }`}
            >
              <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
              Salon Owner
            </button>
          </div>

          {/* Segmented Progress Bar */}
          <div className="flex gap-1.5" aria-hidden="true">
            {Array.from({ length: totalSteps }).map((_, idx) => (
              <div
                key={idx}
                className={`h-1 flex-1 rounded-full transition-colors ${
                  idx < activeStep ? 'bg-[#181512]' : 'bg-[#DDD6CA]'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {submitError && (
            <p
              role="alert"
              className="rounded-xl border border-[#A63A2B]/30 bg-[#A63A2B]/5 px-3.5 py-2.5 text-xs font-medium text-[#A63A2B]"
            >
              {submitError}
            </p>
          )}

          {/* CUSTOMER TRACK */}
          {track === 'customer' && customerStep === 1 && (
            <div className="space-y-4">
              <p className="text-xs text-[#5C554E]">
                Under 60 seconds · Sync your grooming preferences across Scan, Map, and Book.
              </p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="cust-name" className="block text-xs font-semibold text-[#181512]">
                    Full Name
                  </label>
                  <input
                    id="cust-name"
                    type="text"
                    value={customerDraft.fullName}
                    onChange={(e) =>
                      setCustomerDraft((prev) => ({ ...prev, fullName: e.target.value }))
                    }
                    placeholder="e.g. Amina Yusuf"
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3.5 text-sm text-[#181512] focus:border-[#181512] focus:bg-white focus:outline-none"
                  />
                  {fieldErrors.fullName && (
                    <p className="mt-1 text-xs text-[#A63A2B]">{fieldErrors.fullName}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="cust-handle" className="block text-xs font-semibold text-[#181512]">
                    Display Handle
                  </label>
                  <input
                    id="cust-handle"
                    type="text"
                    value={customerDraft.displayHandle}
                    onChange={(e) =>
                      setCustomerDraft((prev) => ({
                        ...prev,
                        displayHandle: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''),
                      }))
                    }
                    placeholder="amina_abuja"
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3.5 text-sm text-[#181512] focus:border-[#181512] focus:bg-white focus:outline-none"
                  />
                  {fieldErrors.displayHandle && (
                    <p className="mt-1 text-xs text-[#A63A2B]">{fieldErrors.displayHandle}</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="cust-phone" className="block text-xs font-semibold text-[#181512]">
                    Phone (Nigeria / E.164)
                  </label>
                  <input
                    id="cust-phone"
                    type="tel"
                    value={customerDraft.phoneE164 || ''}
                    onChange={(e) =>
                      setCustomerDraft((prev) => ({ ...prev, phoneE164: e.target.value }))
                    }
                    placeholder="+2348031234567"
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3.5 text-sm text-[#181512] tabular-nums focus:border-[#181512] focus:bg-white focus:outline-none"
                  />
                  {fieldErrors.phoneE164 && (
                    <p className="mt-1 text-xs text-[#A63A2B]">{fieldErrors.phoneE164}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="cust-email" className="block text-xs font-semibold text-[#181512]">
                    Email (optional if phone set)
                  </label>
                  <input
                    id="cust-email"
                    type="email"
                    value={customerDraft.email || ''}
                    onChange={(e) =>
                      setCustomerDraft((prev) => ({ ...prev, email: e.target.value }))
                    }
                    placeholder="amina@example.com"
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3.5 text-sm text-[#181512] focus:border-[#181512] focus:bg-white focus:outline-none"
                  />
                  {fieldErrors.email && (
                    <p className="mt-1 text-xs text-[#A63A2B]">{fieldErrors.email}</p>
                  )}
                </div>
              </div>

              {/* Server-Backed Email/Phone OTP + Sandbox Guest Preview */}
              <div className="rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-[#181512] font-medium">
                    <ShieldCheck
                      className={`h-4 w-4 shrink-0 ${
                        otpVerified ? 'text-[#1F6F50]' : 'text-[#5C554E]'
                      }`}
                      aria-hidden="true"
                    />
                    <span>
                      {otpVerified
                        ? 'Account verified & draft synced'
                        : firstRunMode
                          ? 'Verify contact (Sandbox preview)'
                          : 'Verify phone or email OTP'}
                    </span>
                  </div>
                  <span className="rounded-full border border-[#D97706]/30 bg-[#D97706]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#B45309]">
                    Sandbox
                  </span>
                </div>

                {!otpVerified && (
                  <>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div className="inline-flex rounded-lg border border-[#DDD6CA] bg-white p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setOtpChannel('phone')}
                          className={`rounded-md px-2.5 py-1 font-medium ${
                            otpChannel === 'phone'
                              ? 'bg-[#181512] text-white'
                              : 'text-[#5C554E]'
                          }`}
                        >
                          Phone OTP
                        </button>
                        <button
                          type="button"
                          onClick={() => setOtpChannel('email')}
                          className={`rounded-md px-2.5 py-1 font-medium ${
                            otpChannel === 'email'
                              ? 'bg-[#181512] text-white'
                              : 'text-[#5C554E]'
                          }`}
                        >
                          Email OTP
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={otpBusy}
                        onClick={() => void handleRequestOtp()}
                        className="inline-flex min-h-[34px] items-center rounded-lg border border-[#DDD6CA] bg-white px-3 text-xs font-medium text-[#181512] hover:bg-[#EAE5DC] disabled:opacity-60 whitespace-nowrap"
                      >
                        {otpChallengeId ? 'Resend Code' : 'Send Code'}
                      </button>
                      <button
                        type="button"
                        disabled={otpBusy}
                        onClick={() => void handleContinueGuestPreview()}
                        className="inline-flex min-h-[34px] items-center rounded-lg px-2.5 text-xs font-medium text-[#5C554E] underline underline-offset-2 hover:text-[#181512] disabled:opacity-60 whitespace-nowrap"
                      >
                        Guest Preview
                      </button>
                    </div>

                    {otpChallengeId && (
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={otpCode}
                          onChange={(e) =>
                            setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                          }
                          placeholder={otpPreviewCode || '6-digit code'}
                          aria-label="6-digit verification code"
                          className="w-28 min-h-[38px] rounded-lg border border-[#DDD6CA] bg-white px-2.5 text-center font-mono text-xs tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={otpBusy || otpCode.length !== 6}
                          onClick={() => void handleVerifyOtp()}
                          className="min-h-[38px] rounded-lg bg-[#181512] px-3.5 text-xs font-semibold text-white disabled:opacity-50"
                        >
                          Verify
                        </button>
                      </div>
                    )}
                  </>
                )}

                {otpNotice && (
                  <p className="text-[11px] text-[#5C554E] leading-snug">{otpNotice}</p>
                )}
                {mergeStatusNote && (
                  <p className="rounded-lg border border-[#1F6F50]/25 bg-[#1F6F50]/5 px-2.5 py-1.5 text-[11px] font-medium text-[#1F6F50]">
                    {mergeStatusNote}
                  </p>
                )}
              </div>
            </div>
          )}

          {track === 'customer' && customerStep === 2 && (
            <div className="space-y-4">
              {/* Location Picker + Explicit Consent GPS */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="cust-district" className="text-xs font-semibold text-[#181512]">
                    Abuja Area
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowGpsConsent((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2563EB] hover:underline"
                  >
                    <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
                    {customerDraft.locationConsent ? 'GPS enabled' : 'Use GPS with consent'}
                  </button>
                </div>

                {showGpsConsent && (
                  <div className="rounded-xl border border-[#2563EB]/30 bg-[#2563EB]/5 p-3 space-y-2 text-xs">
                    <p className="text-[#181512]">
                      Allow GroomOS to read your coordinates once to rank nearby studios? You can
                      always switch neighborhoods manually.
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleGrantGpsForCustomer}
                        className="min-h-[36px] rounded-lg bg-[#181512] px-3 text-xs font-medium text-white"
                      >
                        Allow GPS
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowGpsConsent(false)}
                        className="min-h-[36px] rounded-lg border border-[#DDD6CA] bg-white px-3 text-xs font-medium text-[#5C554E]"
                      >
                        Keep Area
                      </button>
                    </div>
                  </div>
                )}

                <select
                  id="cust-district"
                  value={customerDraft.district}
                  onChange={(e) => {
                    const chosen = AREA_PRESETS.find((p) => p.district === e.target.value);
                    setCustomerDraft((prev) => ({
                      ...prev,
                      city: chosen?.city ?? prev.city,
                      district: e.target.value as ShopLocation['district'],
                    }));
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3.5 text-sm text-[#181512]"
                >
                  {CITY_HUBS.map((hub) => (
                    <optgroup key={hub.city} label={hub.city}>
                      {AREA_PRESETS.filter((p) => p.city === hub.city).map((p) => (
                        <option key={p.id} value={p.district}>
                          {p.district}, {hub.city}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              {/* Grooming Lane Toggle */}
              <div>
                <p className="text-xs font-semibold text-[#181512] mb-1.5">Grooming Lane</p>
                <GroomingLaneToggle
                  value={
                    customerDraft.groomingLane ??
                    normalizeLaneValue(customerDraft.hairContext) ??
                    'unisex'
                  }
                  onChange={(lane) =>
                    setCustomerDraft((prev) => ({
                      ...prev,
                      groomingLane: lane,
                      hairContext: laneToHairContext(lane),
                    }))
                  }
                  ariaLabel="Onboarding grooming lane"
                  showActiveHint
                />
              </div>

              {/* Budget Tier */}
              <div>
                <p className="text-xs font-semibold text-[#181512] mb-2">Typical Budget</p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'value', label: 'Value', hint: 'Under ₦10k' },
                      { id: 'mid', label: 'Mid', hint: '₦10k–₦30k' },
                      { id: 'premium', label: 'Premium', hint: '₦30k+' },
                    ] as Array<{ id: BudgetTier; label: string; hint: string }>
                  ).map((tier) => (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => setCustomerDraft((prev) => ({ ...prev, budgetTier: tier.id }))}
                      className={`min-h-[52px] rounded-xl border p-2 text-center transition-colors ${
                        customerDraft.budgetTier === tier.id
                          ? 'border-[#181512] bg-[#181512] text-white'
                          : 'border-[#DDD6CA] bg-white text-[#181512]'
                      }`}
                    >
                      <div className="text-xs font-semibold">{tier.label}</div>
                      <div
                        className={`text-[11px] tabular-nums ${
                          customerDraft.budgetTier === tier.id ? 'text-white/75' : 'text-[#5C554E]'
                        }`}
                      >
                        {tier.hint}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Texture & Touch-up Reminder Cadence */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="cust-texture" className="block text-xs font-semibold text-[#181512]">
                    Hair Texture
                  </label>
                  <select
                    id="cust-texture"
                    value={customerDraft.hairTexture || '4C Coily'}
                    onChange={(e) =>
                      setCustomerDraft((prev) => ({ ...prev, hairTexture: e.target.value }))
                    }
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3 text-xs text-[#181512]"
                  >
                    <option>4C Coily</option>
                    <option>4B Tight Curl</option>
                    <option>4A Soft Coil</option>
                    <option>3C Curly</option>
                    <option>Locs / Protective</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="cust-cadence" className="block text-xs font-semibold text-[#181512]">
                    Touch-Up Reminder (Days)
                  </label>
                  <input
                    id="cust-cadence"
                    type="number"
                    min="7"
                    max="90"
                    value={customerDraft.touchupIntervalDays ?? 21}
                    onChange={(e) =>
                      setCustomerDraft((prev) => ({
                        ...prev,
                        touchupIntervalDays: Math.max(
                          7,
                          Math.min(90, Math.round(Number(e.target.value) || 21))
                        ),
                      }))
                    }
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3 text-xs text-[#181512] tabular-nums"
                  />
                </div>
              </div>
            </div>
          )}

          {track === 'customer' && customerStep === 3 && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#DDD6CA] bg-[#F5F2EC] p-4 space-y-2.5 text-sm">
                <p className="text-xs font-semibold text-[#1F6F50]">Ready to sync</p>
                <p className="text-base font-bold text-[#181512]">
                  {customerDraft.fullName || 'Your Name'} · @{customerDraft.displayHandle || 'handle'}
                </p>
                <dl className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#DDD6CA] text-xs">
                  <div>
                    <dt className="text-[#5C554E]">District</dt>
                    <dd className="font-semibold text-[#181512]">{customerDraft.district}, Abuja</dd>
                  </div>
                  <div>
                    <dt className="text-[#5C554E]">Style Context</dt>
                    <dd className="font-semibold text-[#181512] capitalize">
                      {customerDraft.hairContext}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#5C554E]">Budget Tier</dt>
                    <dd className="font-semibold text-[#181512] capitalize">
                      {customerDraft.budgetTier}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#5C554E]">Touch-Up Cadence</dt>
                    <dd className="font-semibold text-[#181512] tabular-nums">
                      Every {customerDraft.touchupIntervalDays ?? 21} days
                    </dd>
                  </div>
                </dl>
              </div>
              <p className="text-xs leading-relaxed text-[#5C554E]">
                Saving updates your default Scan filter, nearby studio area across Map, and name
                inside Book.
              </p>
            </div>
          )}

          {/* SALON OWNER TRACK */}
          {track === 'salon_owner' && salonStep === 1 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-md bg-[#EAE5DC] px-2 py-1 font-semibold text-[#181512]">
                  {formatVerificationBadgeLabel(salonDraft.verificationStatus)}
                </span>
                <span className="rounded-md bg-[#D97706]/10 px-2 py-1 font-semibold text-[#B45309]">
                  {formatPayoutBadgeLabel(salonDraft.payoutStatus)}
                </span>
              </div>

              <div>
                <label htmlFor="salon-name" className="block text-xs font-semibold text-[#181512]">
                  Studio Name
                </label>
                <input
                  id="salon-name"
                  type="text"
                  value={salonDraft.studioName}
                  onChange={(e) =>
                    setSalonDraft((prev) => ({ ...prev, studioName: e.target.value }))
                  }
                  placeholder="e.g. Crowned by Zuri Studio"
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3.5 text-sm text-[#181512]"
                />
                {fieldErrors.studioName && (
                  <p className="mt-1 text-xs text-[#A63A2B]">{fieldErrors.studioName}</p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="salon-phone" className="block text-xs font-semibold text-[#181512]">
                    Studio Phone
                  </label>
                  <input
                    id="salon-phone"
                    type="tel"
                    value={salonDraft.contactPhoneE164}
                    onChange={(e) =>
                      setSalonDraft((prev) => ({ ...prev, contactPhoneE164: e.target.value }))
                    }
                    placeholder="+2348091234567"
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3.5 text-sm text-[#181512] tabular-nums"
                  />
                  {fieldErrors.contactPhoneE164 && (
                    <p className="mt-1 text-xs text-[#A63A2B]">{fieldErrors.contactPhoneE164}</p>
                  )}
                </div>
                <div>
                  <label htmlFor="salon-wa" className="block text-xs font-semibold text-[#181512]">
                    WhatsApp Booking Line
                  </label>
                  <input
                    id="salon-wa"
                    type="tel"
                    value={salonDraft.whatsappPhoneE164}
                    onChange={(e) =>
                      setSalonDraft((prev) => ({ ...prev, whatsappPhoneE164: e.target.value }))
                    }
                    placeholder="+2348091234567"
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3.5 text-sm text-[#181512] tabular-nums"
                  />
                  {fieldErrors.whatsappPhoneE164 && (
                    <p className="mt-1 text-xs text-[#A63A2B]">{fieldErrors.whatsappPhoneE164}</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="salon-cac" className="block text-xs font-semibold text-[#181512]">
                    RC / CAC Note (optional)
                  </label>
                  <input
                    id="salon-cac"
                    type="text"
                    value={salonDraft.cacNote || ''}
                    onChange={(e) =>
                      setSalonDraft((prev) => ({ ...prev, cacNote: e.target.value }))
                    }
                    placeholder="e.g. BN-3948102"
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3.5 text-sm text-[#181512]"
                  />
                </div>
                <div>
                  <p className="block text-xs font-semibold text-[#181512] mb-1">Specialty</p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['women', 'men', 'unisex'] as HairContext[]).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSalonDraft((prev) => ({ ...prev, category: cat }))}
                        className={`min-h-[44px] rounded-xl border text-xs font-semibold capitalize ${
                          salonDraft.category === cat
                            ? 'border-[#181512] bg-[#181512] text-white'
                            : 'border-[#DDD6CA] bg-white text-[#181512]'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {track === 'salon_owner' && salonStep === 2 && (
            <div className="space-y-4">
              <RouteErrorBoundary routeName="Studio Map Pin Picker">
                <SalonPinPicker
                  lat={salonDraft.lat}
                  lng={salonDraft.lng}
                  city={salonDraft.city}
                  district={salonDraft.district}
                  addressLandmark={salonDraft.addressLandmark}
                  quotaExceeded={googleMapsQuotaExceeded}
                  onChangePin={({ lat, lng, geoPointWkt, district }) =>
                    setSalonDraft((prev) => ({
                      ...prev,
                      lat,
                      lng,
                      geoPointWkt,
                      district: district ?? prev.district,
                    }))
                  }
                  onChangeLandmark={(landmark) =>
                    setSalonDraft((prev) => ({ ...prev, addressLandmark: landmark }))
                  }
                />
              </RouteErrorBoundary>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="salon-district" className="block text-xs font-semibold text-[#181512]">
                    District
                  </label>
                  <select
                    id="salon-district"
                    value={salonDraft.district}
                    onChange={(e) => {
                      const district = e.target.value as ShopLocation['district'];
                      const coords = DISTRICT_COORDS[district];
                      setSalonDraft((prev) => ({
                        ...prev,
                        district,
                        lat: coords.lat,
                        lng: coords.lng,
                        geoPointWkt: `POINT(${coords.lng.toFixed(6)} ${coords.lat.toFixed(6)})`,
                      }));
                    }}
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3 text-sm text-[#181512]"
                  >
                    {ABUJA_DISTRICTS.map((d) => (
                      <option key={d} value={d}>
                        {d}, Abuja
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="salon-lat" className="block text-xs font-semibold text-[#181512]">
                      Lat
                    </label>
                    <input
                      id="salon-lat"
                      type="number"
                      step="0.0001"
                      value={salonDraft.lat}
                      onChange={(e) =>
                        setSalonDraft((prev) => {
                          const nextLat = Number(e.target.value);
                          return {
                            ...prev,
                            lat: nextLat,
                            geoPointWkt: `POINT(${prev.lng.toFixed(6)} ${nextLat.toFixed(6)})`,
                          };
                        })
                      }
                      className="mt-1 w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-2.5 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="salon-lng" className="block text-xs font-semibold text-[#181512]">
                      Lng
                    </label>
                    <input
                      id="salon-lng"
                      type="number"
                      step="0.0001"
                      value={salonDraft.lng}
                      onChange={(e) =>
                        setSalonDraft((prev) => {
                          const nextLng = Number(e.target.value);
                          return {
                            ...prev,
                            lng: nextLng,
                            geoPointWkt: `POINT(${nextLng.toFixed(6)} ${prev.lat.toFixed(6)})`,
                          };
                        })
                      }
                      className="mt-1 w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-2.5 text-xs tabular-nums"
                    />
                  </div>
                </div>
              </div>
              {fieldErrors.lat && <p className="text-xs text-[#A63A2B]">{fieldErrors.lat}</p>}

              <div>
                <label htmlFor="salon-addr" className="block text-xs font-semibold text-[#181512]">
                  Street Address &amp; Landmark
                </label>
                <input
                  id="salon-addr"
                  type="text"
                  value={salonDraft.addressLandmark}
                  onChange={(e) =>
                    setSalonDraft((prev) => ({ ...prev, addressLandmark: e.target.value }))
                  }
                  placeholder="e.g. Plot 42 Aminu Kano Crescent, beside Banex"
                  className="mt-1 w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3.5 text-sm text-[#181512]"
                />
                {fieldErrors.addressLandmark && (
                  <p className="mt-1 text-xs text-[#A63A2B]">{fieldErrors.addressLandmark}</p>
                )}
              </div>

              {/* Chairs / Stations */}
              <div className="rounded-xl border border-[#DDD6CA] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#181512]">
                    Chairs &amp; Stations ({activeChairsCount} active)
                  </p>
                  <span className="text-[11px] text-[#5C554E]">Min 1 required</span>
                </div>
                {fieldErrors.chairs && (
                  <p className="text-xs text-[#A63A2B]">{fieldErrors.chairs}</p>
                )}

                <div className="space-y-1.5">
                  {salonDraft.chairs.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[#F5F2EC] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-semibold text-[#181512]">{c.label}</span>
                        {c.stylistName ? (
                          <span className="text-[#5C554E]"> · {c.stylistName}</span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setSalonDraft((prev) => ({
                              ...prev,
                              chairs: prev.chairs.map((item) =>
                                item.id === c.id ? { ...item, isActive: !item.isActive } : item
                              ),
                            }))
                          }
                          className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                            c.isActive
                              ? 'bg-[#1F6F50]/10 text-[#1F6F50]'
                              : 'bg-[#DDD6CA] text-[#5C554E]'
                          }`}
                        >
                          {c.isActive ? 'Active' : 'Paused'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSalonDraft((prev) => ({
                              ...prev,
                              chairs: prev.chairs.filter((item) => item.id !== c.id),
                            }))
                          }
                          aria-label={`Remove ${c.label}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#5C554E] hover:text-[#A63A2B]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                  <input
                    type="text"
                    value={newChairLabel}
                    onChange={(e) => setNewChairLabel(e.target.value)}
                    placeholder="Chair 2"
                    aria-label="New chair label"
                    className="sm:col-span-2 min-h-[38px] rounded-lg border border-[#DDD6CA] bg-white px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    value={newChairStylist}
                    onChange={(e) => setNewChairStylist(e.target.value)}
                    placeholder="Stylist name"
                    aria-label="New chair stylist name"
                    className="sm:col-span-2 min-h-[38px] rounded-lg border border-[#DDD6CA] bg-white px-2.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddChair}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg bg-[#181512] px-3 text-xs font-medium text-white"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add
                  </button>
                </div>
              </div>

              {/* Compact Opening Hours */}
              <div className="rounded-xl border border-[#DDD6CA] p-3.5 space-y-2">
                <p className="text-xs font-semibold text-[#181512]">Opening Hours</p>
                <div className="space-y-1.5">
                  {WEEK_DAYS.map((day) => {
                    const entry = salonDraft.openingHours[day];
                    return (
                      <div key={day} className="flex items-center justify-between gap-2 text-xs">
                        <span className="w-9 font-medium text-[#181512]">{DAY_LABELS[day]}</span>
                        <label className="inline-flex items-center gap-1 text-[11px] text-[#5C554E] shrink-0">
                          <input
                            type="checkbox"
                            checked={!entry.closed}
                            onChange={(e) =>
                              setSalonDraft((prev) => ({
                                ...prev,
                                openingHours: {
                                  ...prev.openingHours,
                                  [day]: { ...prev.openingHours[day], closed: !e.target.checked },
                                },
                              }))
                            }
                            className="accent-[#181512]"
                          />
                          Open
                        </label>
                        {entry.closed ? (
                          <span className="flex-1 text-right text-[11px] text-[#5C554E]">Closed</span>
                        ) : (
                          <div className="flex items-center gap-1 tabular-nums">
                            <input
                              type="time"
                              aria-label={`${DAY_LABELS[day]} open`}
                              value={entry.open}
                              onChange={(e) =>
                                setSalonDraft((prev) => ({
                                  ...prev,
                                  openingHours: {
                                    ...prev.openingHours,
                                    [day]: { ...prev.openingHours[day], open: e.target.value },
                                  },
                                }))
                              }
                              className="rounded-md border border-[#DDD6CA] bg-[#F5F2EC] px-1.5 py-1 text-[11px]"
                            />
                            <span className="text-[#5C554E]">–</span>
                            <input
                              type="time"
                              aria-label={`${DAY_LABELS[day]} close`}
                              value={entry.close}
                              onChange={(e) =>
                                setSalonDraft((prev) => ({
                                  ...prev,
                                  openingHours: {
                                    ...prev.openingHours,
                                    [day]: { ...prev.openingHours[day], close: e.target.value },
                                  },
                                }))
                              }
                              className="rounded-md border border-[#DDD6CA] bg-[#F5F2EC] px-1.5 py-1 text-[11px]"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {track === 'salon_owner' && salonStep === 3 && (
            <ServicesCatalogBuilder
              services={salonDraft.services}
              chairs={salonDraft.chairs}
              studioCategory={salonDraft.category}
              salonId={salonDraft.id}
              city={salonDraft.city}
              onChange={(services) => setSalonDraft((prev) => ({ ...prev, services }))}
              validationError={fieldErrors.services}
            />
          )}

          {track === 'salon_owner' && salonStep === 4 && (
            <div className="space-y-4">
              {/* Summary Status Card */}
              <div className="rounded-2xl border border-[#DDD6CA] bg-[#F5F2EC] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-[#181512]">
                      {salonDraft.studioName || 'Unnamed Studio'}
                    </h3>
                    <p className="text-xs text-[#5C554E]">
                      {salonDraft.district}, Abuja · {activeChairsCount} active chair(s) ·{' '}
                      {activeServicesCount} active service(s)
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <span className="rounded-md bg-white border border-[#DDD6CA] px-2 py-1 text-[11px] font-semibold text-[#181512]">
                      {formatVerificationBadgeLabel(salonDraft.verificationStatus)}
                    </span>
                    <span className="rounded-md bg-[#D97706]/10 px-2 py-1 text-[11px] font-semibold text-[#B45309]">
                      {formatPayoutBadgeLabel(salonDraft.payoutStatus)}
                    </span>
                  </div>
                </div>

                {activeServicesCount > 0 && (
                  <p className="text-xs text-[#5C554E] tabular-nums">
                    Starting price:{' '}
                    <span className="font-semibold text-[#181512]">
                      {formatNaira(
                        Math.min(
                          ...salonDraft.services
                            .filter((s) => s.isActive)
                            .map((s) => koboToNaira(s.priceKobo))
                        )
                      )}
                    </span>
                  </p>
                )}
              </div>

              {/* Settlement Placeholder */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="salon-bank" className="block text-xs font-semibold text-[#181512]">
                    Settlement Bank
                  </label>
                  <input
                    id="salon-bank"
                    type="text"
                    value={salonDraft.payoutBankName || ''}
                    onChange={(e) =>
                      setSalonDraft((prev) => ({ ...prev, payoutBankName: e.target.value }))
                    }
                    placeholder="Moniepoint MFB"
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3.5 text-sm text-[#181512]"
                  />
                </div>
                <div>
                  <label htmlFor="salon-last4" className="block text-xs font-semibold text-[#181512]">
                    Account Last 4 Digits
                  </label>
                  <input
                    id="salon-last4"
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={salonDraft.payoutAccountLast4 || ''}
                    onChange={(e) =>
                      setSalonDraft((prev) => ({
                        ...prev,
                        payoutAccountLast4: e.target.value.replace(/\D/g, '').slice(0, 4),
                      }))
                    }
                    placeholder="8830"
                    className="mt-1 w-full min-h-[44px] rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] px-3.5 text-sm font-mono tabular-nums text-[#181512]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="salon-policy" className="block text-xs font-semibold text-[#181512]">
                  Cancellation &amp; No-Show Policy
                </label>
                <textarea
                  id="salon-policy"
                  rows={2}
                  value={salonDraft.cancellationPolicy}
                  onChange={(e) =>
                    setSalonDraft((prev) => ({ ...prev, cancellationPolicy: e.target.value }))
                  }
                  className="mt-1 w-full rounded-xl border border-[#DDD6CA] bg-[#F5F2EC] p-3 text-xs leading-relaxed text-[#181512]"
                />
              </div>

              <div className="rounded-xl border border-[#DDD6CA] p-3 flex items-start gap-2.5 text-xs text-[#5C554E]">
                <ShieldCheck className="h-4 w-4 text-[#1F6F50] shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  New studios publish as <strong>Pending Review</strong> first. Verified status is
                  enabled only after GroomOS confirms your address and payout details. No API keys
                  or technical secrets are ever required from studio partners.
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer Actions */}
        <div className="border-t border-[#DDD6CA] bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-4 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (track === 'customer') {
                if (customerStep > 1) setCustomerStep((s) => (s - 1) as 1 | 2 | 3);
                else onClose();
              } else {
                if (salonStep > 1) setSalonStep((s) => (s - 1) as 1 | 2 | 3 | 4);
                else onClose();
              }
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DDD6CA] bg-white px-4 text-xs font-semibold text-[#181512] hover:bg-[#EAE5DC]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{activeStep === 1 ? 'Cancel' : 'Back'}</span>
          </button>

          {track === 'customer' ? (
            customerStep < 3 ? (
              <button
                type="button"
                onClick={() => setCustomerStep((s) => (s + 1) as 1 | 2 | 3)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#181512] px-5 text-xs font-semibold text-white hover:bg-[#27272A]"
              >
                <span>Continue</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleCustomerSubmit}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#1F6F50] px-5 text-xs font-semibold text-white hover:bg-[#047857] disabled:opacity-60"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isSubmitting ? 'Saving…' : 'Finish & Sync'}</span>
              </button>
            )
          ) : salonStep < 4 ? (
            <button
              type="button"
              onClick={() => setSalonStep((s) => (s + 1) as 1 | 2 | 3 | 4)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#181512] px-5 text-xs font-semibold text-white hover:bg-[#27272A]"
            >
              <span>Continue</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleSalonSubmit('draft')}
                className="inline-flex min-h-[44px] items-center rounded-xl border border-[#DDD6CA] bg-white px-4 text-xs font-semibold text-[#181512] hover:bg-[#EAE5DC] disabled:opacity-60"
              >
                Save Draft
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleSalonSubmit('pending_review')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#1F6F50] px-4 text-xs font-semibold text-white hover:bg-[#047857] disabled:opacity-60 whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isSubmitting ? 'Submitting…' : 'Submit for Review'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
