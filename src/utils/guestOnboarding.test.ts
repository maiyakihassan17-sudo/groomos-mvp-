import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CUSTOMER_DRAFT_KEY,
  GUEST_ID_KEY,
  MERGE_IDEM_KEY,
  SALON_DRAFT_KEY,
  clearGuestLocalState,
  getOrCreateGuestId,
  isValidUuid,
  mergeGuestOnboardingMemory,
  shouldShowFinishSignupBanner,
  shouldShowFirstTimeGate,
  type MergeGuestStores,
} from './guestOnboarding.ts';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

function createEmptyStores(): MergeGuestStores {
  return {
    guestMerges: new Map(),
    profilesByUserId: new Map(),
    salonsById: new Map(),
    accountsByUserId: new Map(),
  };
}

describe('First-time gate, guest draft isolation, and idempotent merge', () => {
  it('shows welcome gate strictly when onboarding is unset and no profile or draft exists', () => {
    assert.equal(
      shouldShowFirstTimeGate({
        onboardingStatus: 'unset',
        hasCustomerProfile: false,
        hasPartnerDraft: false,
      }),
      true
    );
    assert.equal(
      shouldShowFirstTimeGate({
        onboardingStatus: 'browsing',
        hasCustomerProfile: false,
        hasPartnerDraft: false,
      }),
      false
    );
    assert.equal(
      shouldShowFirstTimeGate({
        onboardingStatus: 'completed',
        hasCustomerProfile: false,
        hasPartnerDraft: false,
      }),
      false
    );
    assert.equal(
      shouldShowFirstTimeGate({
        onboardingStatus: 'unset',
        hasCustomerProfile: true,
        hasPartnerDraft: false,
      }),
      false
    );

    assert.equal(
      shouldShowFinishSignupBanner({
        onboardingStatus: 'browsing',
        hasCustomerProfile: false,
        hasPartnerDraft: false,
      }),
      true
    );
    assert.equal(
      shouldShowFinishSignupBanner({
        onboardingStatus: 'completed',
        hasCustomerProfile: false,
        hasPartnerDraft: false,
      }),
      false
    );
  });

  it('clears guest_id and stale drafts on explicit sign-out so shared phones stay isolated', () => {
    const storage = createMemoryStorage();
    const firstGuestId = getOrCreateGuestId(storage);
    assert.equal(isValidUuid(firstGuestId), true);
    assert.equal(getOrCreateGuestId(storage), firstGuestId);

    storage.setItem(CUSTOMER_DRAFT_KEY, '{"fullName":"User A"}');
    storage.setItem(SALON_DRAFT_KEY, '{"studioName":"Studio A"}');
    storage.setItem(MERGE_IDEM_KEY, 'merge-abc');

    clearGuestLocalState(storage);

    assert.equal(storage.getItem(GUEST_ID_KEY), null);
    assert.equal(storage.getItem(CUSTOMER_DRAFT_KEY), null);
    assert.equal(storage.getItem(SALON_DRAFT_KEY), null);
    assert.equal(storage.getItem(MERGE_IDEM_KEY), null);

    const secondGuestId = getOrCreateGuestId(storage);
    assert.notEqual(secondGuestId, firstGuestId);
  });

  it('keeps guest merge idempotent so retrying never duplicates a salon_partners draft', () => {
    const stores = createEmptyStores();
    const guestId = '11111111-1111-4111-8111-111111111111';
    const userId = 'usr-owner-1';

    const first = mergeGuestOnboardingMemory(
      stores,
      {
        guestId,
        targetUserId: userId,
        roleIntent: 'salon_owner',
        fullName: 'Amina Bello',
        phoneE164: '+2348031234567',
        city: 'Abuja',
        district: 'Maitama',
        hairContext: 'women',
        draftSalon: {
          studioName: 'Amina Luxe Studio',
          city: 'Abuja',
          district: 'Maitama',
          addressLandmark: '27 Gana Street',
          lat: 9.0882,
          lng: 7.4934,
        },
      },
      '2026-12-25T10:00:00.000Z',
      () => 'salon-uuid-1'
    );

    assert.equal(first.status, 'merged');
    assert.equal(stores.salonsById.size, 1);
    assert.equal(first.salonId, 'partner-salon-uuid-1');

    // Retry after simulated partial network timeout
    const retry = mergeGuestOnboardingMemory(
      stores,
      {
        guestId,
        targetUserId: userId,
        roleIntent: 'salon_owner',
        draftSalon: { studioName: 'Amina Luxe Studio' },
      },
      '2026-12-25T10:00:05.000Z',
      () => 'salon-uuid-2'
    );

    assert.equal(retry.status, 'already_merged');
    assert.equal(retry.salonId, 'partner-salon-uuid-1');
    assert.equal(stores.salonsById.size, 1);
  });

  it('preserves existing role and verified salon on account collision and blocks cross-account replay', () => {
    const stores = createEmptyStores();
    const existingUserId = 'usr-existing-owner';
    stores.accountsByUserId.set(existingUserId, {
      userId: existingUserId,
      role: 'salon_owner',
      fullName: 'Tunde Ade',
      displayHandle: 'tunde_haus',
      phoneE164: '+2348091112222',
    });
    stores.salonsById.set('partner-verified-1', {
      id: 'partner-verified-1',
      ownerSessionId: existingUserId,
      studioName: 'Haus of Fade VIP',
      contactPhoneE164: '+2348091112222',
      whatsappPhoneE164: '+2348091112222',
      category: 'men',
      city: 'Abuja',
      district: 'Wuse II',
      addressLandmark: '42 Aminu Kano Crescent',
      lat: 9.0765,
      lng: 7.4759,
      openingHours: {
        mon: { open: '09:00', close: '20:00', closed: false },
        tue: { open: '09:00', close: '20:00', closed: false },
        wed: { open: '09:00', close: '20:00', closed: false },
        thu: { open: '09:00', close: '20:00', closed: false },
        fri: { open: '09:00', close: '21:00', closed: false },
        sat: { open: '09:00', close: '21:00', closed: false },
        sun: { open: '12:00', close: '19:00', closed: false },
      },
      cancellationPolicy: 'Standard',
      payoutStatus: 'active',
      verificationStatus: 'verified',
      isActive: true,
      chairs: [],
      services: [],
    });

    const guestId = '22222222-2222-4222-8222-222222222222';
    const merged = mergeGuestOnboardingMemory(stores, {
      guestId,
      targetUserId: existingUserId,
      roleIntent: 'admin', // Must never downgrade owner or escalate to admin
      district: 'Garki',
      touchupIntervalDays: 14,
      draftSalon: { studioName: 'Draft Override Attempt' },
    });

    assert.equal(merged.status, 'merged');
    assert.equal(merged.profile?.role, 'salon_owner');
    assert.equal(merged.keptExistingRole, true);
    assert.equal(merged.keptExistingSalon, true);
    assert.equal(merged.salonId, 'partner-verified-1');
    assert.equal(stores.salonsById.size, 1);

    // Cross-account hijack attempt with the same guest_id must fail
    const hijack = mergeGuestOnboardingMemory(stores, {
      guestId,
      targetUserId: 'usr-attacker',
      roleIntent: 'customer',
    });
    assert.equal(hijack.status, 'forbidden_guest_conflict');
  });
});
