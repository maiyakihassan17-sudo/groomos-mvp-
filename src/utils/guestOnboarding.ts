// Pure helpers for first-time gate routing, OTP validation, guest draft isolation,
// and idempotent guest-to-account merge (shared by server.ts and node:test unit tests).
// Node 22 native ESM compatible: import type + explicit .ts extensions + no enums.

import type {
  BudgetTier,
  CustomerPreferencesRecord,
  CustomerProfileRecord,
  HairContext,
  OnboardingStatus,
  SalonPartnerDraft,
  UserRole,
} from '../types/groomos.ts';

export const GUEST_ID_KEY = 'groomos_guest_id_v1';
export const ONBOARDING_STATUS_KEY = 'groomos_onboarding_status_v1';
export const CUSTOMER_DRAFT_KEY = 'groomos_customer_onboarding_draft_v1';
export const SALON_DRAFT_KEY = 'groomos_salon_onboarding_draft_v1';
export const CUSTOMER_STEP_KEY = 'groomos_customer_onboarding_step_v1';
export const SALON_STEP_KEY = 'groomos_salon_onboarding_step_v1';
export const MERGE_IDEM_KEY = 'groomos_merge_idem_key_v1';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function generateGuestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // RFC 4122 v4 fallback for constrained runtimes
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getOrCreateGuestId(storage?: Pick<Storage, 'getItem' | 'setItem'>): string {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!store) return generateGuestId();
  try {
    const existing = store.getItem(GUEST_ID_KEY);
    if (isValidUuid(existing)) return existing;
    const fresh = generateGuestId();
    store.setItem(GUEST_ID_KEY, fresh);
    return fresh;
  } catch {
    return generateGuestId();
  }
}

/**
 * Clears all guest identity & onboarding drafts on explicit sign-out so a second
 * user on a shared phone can never inherit the previous visitor's draft state.
 */
export function clearGuestLocalState(
  storage?: Pick<Storage, 'removeItem'>
): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!store) return;
  const keys = [
    GUEST_ID_KEY,
    CUSTOMER_DRAFT_KEY,
    SALON_DRAFT_KEY,
    CUSTOMER_STEP_KEY,
    SALON_STEP_KEY,
    MERGE_IDEM_KEY,
  ];
  for (const key of keys) {
    try {
      store.removeItem(key);
    } catch {
      // Ignore storage access restrictions
    }
  }
}

export function shouldShowFirstTimeGate(input: {
  onboardingStatus: OnboardingStatus;
  hasCustomerProfile: boolean;
  hasPartnerDraft: boolean;
}): boolean {
  if (input.onboardingStatus === 'completed' || input.onboardingStatus === 'browsing') {
    return false;
  }
  if (input.hasCustomerProfile || input.hasPartnerDraft) {
    return false;
  }
  return true;
}

export function shouldShowFinishSignupBanner(input: {
  onboardingStatus: OnboardingStatus;
  hasCustomerProfile: boolean;
  hasPartnerDraft: boolean;
}): boolean {
  if (input.hasCustomerProfile || input.hasPartnerDraft) return false;
  return input.onboardingStatus !== 'completed';
}

export function normalizeContactKey(raw: string): string {
  return raw.trim().toLowerCase();
}

export function sanitizeDisplayHandleFromName(fullName: string, fallbackId: string): string {
  const base = fullName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 14);
  const suffix = fallbackId.replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 5) || '10001';
  const combined = `${base || 'member'}_${suffix}`.slice(0, 24);
  return combined.length >= 3 ? combined : `grm_${suffix}`;
}

export interface GuestMergeRecord {
  guestId: string;
  targetUserId: string;
  salonId: string | null;
  mergedAtIso: string;
}

export interface ExistingAccountRecord {
  userId: string;
  role: UserRole | 'admin';
  fullName: string;
  displayHandle: string;
  phoneE164?: string;
  email?: string;
}

export interface MergeGuestInput {
  guestId: string;
  targetUserId: string;
  roleIntent: UserRole | 'admin';
  fullName?: string;
  displayHandle?: string;
  phoneE164?: string;
  email?: string;
  city?: string;
  district?: string;
  hairContext?: HairContext;
  budgetTier?: BudgetTier;
  touchupIntervalDays?: number | null;
  locationConsent?: boolean;
  draftSalon?: Partial<SalonPartnerDraft> | null;
}

export interface MergeGuestStores {
  guestMerges: Map<string, GuestMergeRecord>;
  profilesByUserId: Map<
    string,
    { profile: CustomerProfileRecord; preferences: CustomerPreferencesRecord }
  >;
  salonsById: Map<string, SalonPartnerDraft>;
  accountsByUserId: Map<string, ExistingAccountRecord>;
}

export interface MergeGuestResult {
  status: 'merged' | 'already_merged' | 'forbidden_guest_conflict';
  userId: string;
  salonId: string | null;
  keptExistingRole: boolean;
  keptExistingSalon: boolean;
  profile?: CustomerProfileRecord;
  preferences?: CustomerPreferencesRecord;
  salonDraft?: SalonPartnerDraft | null;
}

/**
 * In-memory mirror of public.merge_guest_onboarding(...) enforcing:
 * 1) Idempotent guest_id merge (retries return already_merged with no duplicate salon)
 * 2) Cross-account hijack block (guest_id owned by another user returns forbidden)
 * 3) Account collision safety (never downgrades existing role or overwrites verified salon)
 * 4) Self-assigned admin role coerced down to customer
 */
export function mergeGuestOnboardingMemory(
  stores: MergeGuestStores,
  input: MergeGuestInput,
  nowIso = new Date().toISOString(),
  idFactory: () => string = () => generateGuestId()
): MergeGuestResult {
  const existingMerge = stores.guestMerges.get(input.guestId);
  if (existingMerge) {
    if (existingMerge.targetUserId !== input.targetUserId) {
      return {
        status: 'forbidden_guest_conflict',
        userId: input.targetUserId,
        salonId: null,
        keptExistingRole: false,
        keptExistingSalon: false,
      };
    }
    const existingEntry = stores.profilesByUserId.get(input.targetUserId);
    const existingSalon = existingMerge.salonId
      ? stores.salonsById.get(existingMerge.salonId) ?? null
      : null;
    return {
      status: 'already_merged',
      userId: input.targetUserId,
      salonId: existingMerge.salonId,
      keptExistingRole: false,
      keptExistingSalon: false,
      profile: existingEntry?.profile,
      preferences: existingEntry?.preferences,
      salonDraft: existingSalon,
    };
  }

  // Claim guest_id atomically BEFORE mutating salon store
  const claim: GuestMergeRecord = {
    guestId: input.guestId,
    targetUserId: input.targetUserId,
    salonId: null,
    mergedAtIso: nowIso,
  };
  stores.guestMerges.set(input.guestId, claim);

  const safeRequestedRole: UserRole =
    input.roleIntent === 'salon_owner' ? 'salon_owner' : 'customer';

  const existingAccount = stores.accountsByUserId.get(input.targetUserId);
  const existingEntry = stores.profilesByUserId.get(input.targetUserId);

  const resolvedRole: UserRole =
    existingAccount?.role === 'salon_owner' || existingEntry?.profile.role === 'salon_owner'
      ? 'salon_owner'
      : safeRequestedRole;
  const keptExistingRole =
    Boolean(existingAccount && existingAccount.role !== safeRequestedRole) ||
    Boolean(existingEntry && existingEntry.profile.role !== safeRequestedRole);

  const fullName =
    existingEntry?.profile.fullName?.trim() ||
    existingAccount?.fullName?.trim() ||
    input.fullName?.trim() ||
    'GroomOS Member';

  const displayHandle =
    existingEntry?.profile.displayHandle?.trim() ||
    existingAccount?.displayHandle?.trim() ||
    (input.displayHandle?.trim() && /^[a-z0-9_]{3,24}$/.test(input.displayHandle.trim())
      ? input.displayHandle.trim()
      : sanitizeDisplayHandleFromName(fullName, input.targetUserId));

  const profile: CustomerProfileRecord = {
    id: input.targetUserId,
    role: resolvedRole,
    fullName,
    displayHandle,
    phoneE164: existingEntry?.profile.phoneE164 || existingAccount?.phoneE164 || input.phoneE164,
    email: existingEntry?.profile.email || existingAccount?.email || input.email,
    onboardingCompletedAt: existingEntry?.profile.onboardingCompletedAt,
    otpVerified: true,
  };

  const prevPrefs = existingEntry?.preferences;
  const consent = Boolean(prevPrefs?.locationConsent || input.locationConsent);
  const preferences: CustomerPreferencesRecord = {
    hairContext: prevPrefs?.hairContext || input.hairContext || 'women',
    hairTexture: prevPrefs?.hairTexture || '4C Coily',
    budgetTier: prevPrefs?.budgetTier || input.budgetTier || 'mid',
    touchupIntervalDays:
      prevPrefs?.touchupIntervalDays !== undefined && prevPrefs?.touchupIntervalDays !== null
        ? prevPrefs.touchupIntervalDays
        : input.touchupIntervalDays ?? 21,
    touchupRemindersEnabled: prevPrefs?.touchupRemindersEnabled ?? true,
    city: prevPrefs?.city || input.city?.trim() || 'Abuja',
    district: prevPrefs?.district || input.district?.trim() || 'Wuse II',
    locationConsent: consent,
    locationConsentAt: prevPrefs?.locationConsentAt || (consent ? nowIso : undefined),
    lat: prevPrefs?.lat,
    lng: prevPrefs?.lng,
  };

  stores.profilesByUserId.set(input.targetUserId, { profile, preferences });
  stores.accountsByUserId.set(input.targetUserId, {
    userId: input.targetUserId,
    role: existingAccount?.role === 'admin' ? 'admin' : resolvedRole,
    fullName: profile.fullName,
    displayHandle: profile.displayHandle,
    phoneE164: profile.phoneE164,
    email: profile.email,
  });

  // Salon partner draft merge: keep any existing verified salon intact
  let salonId: string | null = null;
  let salonDraft: SalonPartnerDraft | null = null;
  let keptExistingSalon = false;

  const existingVerifiedSalon = [...stores.salonsById.values()].find(
    (s) => s.ownerSessionId === input.targetUserId && s.verificationStatus === 'verified'
  );

  if (existingVerifiedSalon) {
    keptExistingSalon = Boolean(input.draftSalon?.studioName?.trim());
    salonId = existingVerifiedSalon.id ?? null;
    salonDraft = existingVerifiedSalon;
  } else if (
    input.roleIntent === 'salon_owner' &&
    input.draftSalon &&
    typeof input.draftSalon.studioName === 'string' &&
    input.draftSalon.studioName.trim().length >= 2
  ) {
    const newId = `partner-${idFactory()}`;
    const created: SalonPartnerDraft = {
      id: newId,
      ownerSessionId: input.targetUserId,
      studioName: input.draftSalon.studioName.trim().slice(0, 100),
      cacNote: input.draftSalon.cacNote,
      contactPhoneE164:
        input.draftSalon.contactPhoneE164 || profile.phoneE164 || '+2348000000000',
      whatsappPhoneE164:
        input.draftSalon.whatsappPhoneE164 || profile.phoneE164 || '+2348000000000',
      category: input.draftSalon.category || input.hairContext || 'unisex',
      city: input.draftSalon.city || preferences.city || 'Abuja',
      district: input.draftSalon.district || preferences.district || 'Wuse II',
      addressLandmark: input.draftSalon.addressLandmark?.trim() || 'Address pending',
      lat:
        typeof input.draftSalon.lat === 'number' &&
        Number.isFinite(input.draftSalon.lat) &&
        !(input.draftSalon.lat === 0 && (input.draftSalon.lng ?? 0) === 0)
          ? input.draftSalon.lat
          : 9.0765,
      lng:
        typeof input.draftSalon.lng === 'number' &&
        Number.isFinite(input.draftSalon.lng) &&
        !((input.draftSalon.lat ?? 0) === 0 && input.draftSalon.lng === 0)
          ? input.draftSalon.lng
          : 7.4759,
      openingHours: input.draftSalon.openingHours ?? {
        mon: { open: '09:00', close: '20:00', closed: false },
        tue: { open: '09:00', close: '20:00', closed: false },
        wed: { open: '09:00', close: '20:00', closed: false },
        thu: { open: '09:00', close: '20:00', closed: false },
        fri: { open: '09:00', close: '21:00', closed: false },
        sat: { open: '09:00', close: '21:00', closed: false },
        sun: { open: '12:00', close: '19:00', closed: false },
      },
      cancellationPolicy:
        input.draftSalon.cancellationPolicy ||
        'Free reschedule up to 4 hours before slot. Deposits are non-refundable for no-shows.',
      payoutBankName: input.draftSalon.payoutBankName || 'Moniepoint MFB',
      payoutAccountLast4: input.draftSalon.payoutAccountLast4,
      payoutStatus: 'payout_pending',
      verificationStatus: 'draft',
      isActive: false,
      chairs:
        Array.isArray(input.draftSalon.chairs) && input.draftSalon.chairs.length > 0
          ? input.draftSalon.chairs
          : [
              {
                id: 'chair-1',
                label: 'Chair 1',
                stylistName: 'Lead Stylist',
                isActive: true,
                sortOrder: 0,
              },
            ],
      services: Array.isArray(input.draftSalon.services) ? input.draftSalon.services : [],
      updatedAtIso: nowIso,
    };
    stores.salonsById.set(newId, created);
    salonId = newId;
    salonDraft = created;
  }

  claim.salonId = salonId;
  stores.guestMerges.set(input.guestId, claim);

  return {
    status: 'merged',
    userId: input.targetUserId,
    salonId,
    keptExistingRole,
    keptExistingSalon,
    profile,
    preferences,
    salonDraft,
  };
}
