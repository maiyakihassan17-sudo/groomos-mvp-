import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NIGERIAN_SERVICE_PRESETS,
  coerceOwnerVerificationStatus,
  computeDepositKobo,
  createDefaultOpeningHours,
  customerOnboardingSchema,
  koboToNaira,
  nairaToKobo,
  normalizeNigerianPhoneToE164,
  normalizeStyleTags,
  openingHoursSchema,
  salonPartnerOnboardingSchema,
  serializePartnerToShopLocation,
} from './validationSchemas.ts';
import {
  ChairTimeRangeLedger,
  IdempotencyStore,
  WebhookReplayGuard,
  isValidBookingTransition,
  shouldReleaseChairForState,
} from './serverGuards.ts';

test('normalizeNigerianPhoneToE164 converts local Nigerian numbers', () => {
  assert.equal(normalizeNigerianPhoneToE164('0803 123 4567'), '+2348031234567');
  assert.equal(normalizeNigerianPhoneToE164('2348091234567'), '+2348091234567');
  assert.equal(normalizeNigerianPhoneToE164('+2347011234567'), '+2347011234567');
});

test('customerOnboardingSchema validates contact, handle, cadence, and GPS consent', () => {
  const valid = customerOnboardingSchema.safeParse({
    fullName: 'Amina Yusuf',
    displayHandle: 'amina_abj',
    phoneE164: '08031234567',
    hairContext: 'women',
    budgetTier: 'mid',
    touchupIntervalDays: 21,
    touchupRemindersEnabled: true,
    city: 'Abuja',
    district: 'Wuse II',
    locationConsent: false,
  });
  assert.equal(valid.success, true);

  // Rejects GPS coordinates without explicit consent
  const noConsent = customerOnboardingSchema.safeParse({
    fullName: 'Amina Yusuf',
    displayHandle: 'amina_abj',
    email: 'amina@example.com',
    hairContext: 'women',
    budgetTier: 'mid',
    touchupIntervalDays: 21,
    touchupRemindersEnabled: true,
    city: 'Abuja',
    district: 'Wuse II',
    locationConsent: false,
    lat: 9.0765,
    lng: 7.4765,
  });
  assert.equal(noConsent.success, false);

  // Rejects touch-up cadence outside 7..90
  const badCadence = customerOnboardingSchema.safeParse({
    fullName: 'Amina Yusuf',
    displayHandle: 'amina_abj',
    email: 'amina@example.com',
    hairContext: 'women',
    budgetTier: 'mid',
    touchupIntervalDays: 120,
    touchupRemindersEnabled: true,
    city: 'Abuja',
    district: 'Wuse II',
    locationConsent: false,
  });
  assert.equal(badCadence.success, false);

  // Rejects missing both phone and email
  const noContact = customerOnboardingSchema.safeParse({
    fullName: 'Amina Yusuf',
    displayHandle: 'amina_abj',
    hairContext: 'women',
    budgetTier: 'mid',
    touchupIntervalDays: 21,
    touchupRemindersEnabled: true,
    city: 'Abuja',
    district: 'Wuse II',
    locationConsent: false,
  });
  assert.equal(noContact.success, false);
});

test('openingHoursSchema enforces close > open when day is open', () => {
  const valid = openingHoursSchema.safeParse(createDefaultOpeningHours());
  assert.equal(valid.success, true);

  const bad = createDefaultOpeningHours();
  bad.mon = { open: '18:00', close: '09:00', closed: false };
  assert.equal(openingHoursSchema.safeParse(bad).success, false);

  // Closed day permits any times
  bad.mon = { open: '18:00', close: '09:00', closed: true };
  assert.equal(openingHoursSchema.safeParse(bad).success, true);
});

test('salonPartnerOnboardingSchema blocks (0,0), requires active chair/service for pending_review, and prevents self-verify', () => {
  const baseService = {
    ...NIGERIAN_SERVICE_PRESETS[0].item,
    id: 'srv-1',
    sortOrder: 0,
  };
  const base = {
    studioName: 'Crowned by Zuri',
    contactPhoneE164: '+2348091234567',
    whatsappPhoneE164: '+2348091234567',
    category: 'unisex' as const,
    city: 'Abuja',
    district: 'Wuse II' as const,
    addressLandmark: 'Plot 42 Aminu Kano Crescent',
    lat: 9.0765,
    lng: 7.4765,
    openingHours: createDefaultOpeningHours(),
    cancellationPolicy: 'Free reschedule up to 4 hours before slot.',
    payoutStatus: 'payout_pending' as const,
    verificationStatus: 'pending_review' as const,
    isActive: true,
    chairs: [{ id: 'c1', label: 'Chair 1', stylistName: 'Zuri', isActive: true, sortOrder: 0 }],
    services: [baseService],
  };

  assert.equal(salonPartnerOnboardingSchema.safeParse(base).success, true);

  // (0, 0) rejected
  assert.equal(
    salonPartnerOnboardingSchema.safeParse({ ...base, lat: 0, lng: 0 }).success,
    false
  );

  // pending_review requires >= 1 active chair
  assert.equal(
    salonPartnerOnboardingSchema.safeParse({
      ...base,
      chairs: [{ id: 'c1', label: 'Chair 1', stylistName: 'Zuri', isActive: false, sortOrder: 0 }],
    }).success,
    false
  );

  // pending_review requires >= 1 active service
  assert.equal(
    salonPartnerOnboardingSchema.safeParse({
      ...base,
      services: [{ ...baseService, isActive: false }],
    }).success,
    false
  );

  // Owners can NEVER self-approve verified status
  assert.equal(coerceOwnerVerificationStatus('verified'), 'draft');
  assert.equal(coerceOwnerVerificationStatus('pending_review'), 'pending_review');
  assert.equal(coerceOwnerVerificationStatus('draft'), 'draft');
});

test('kobo math, style tag normalization, and partner-to-map serialization stay authoritative', () => {
  assert.equal(nairaToKobo(35000), 3_500_000);
  assert.equal(koboToNaira(3_500_000), 35000);
  assert.equal(computeDepositKobo(3_500_000, 3000), 1_050_000);

  const tags = normalizeStyleTags(['Boho Knotless', 'boho-knotless', 'Oval Face', '  ', 'Women']);
  assert.deepEqual(tags, ['boho-knotless', 'oval-face', 'women']);

  const shop = serializePartnerToShopLocation({
    id: 'partner-test',
    studioName: 'Maitama Fade House',
    contactPhoneE164: '+2348090001111',
    whatsappPhoneE164: '+2348090001111',
    category: 'men',
    city: 'Abuja',
    district: 'Maitama',
    addressLandmark: '18 Aguiyi Ironsi St',
    lat: 9.0882,
    lng: 7.4934,
    openingHours: createDefaultOpeningHours(),
    cancellationPolicy: 'Free reschedule 4 hr ahead.',
    payoutStatus: 'payout_pending',
    verificationStatus: 'pending_review',
    isActive: true,
    chairs: [{ id: 'c1', label: 'Chair 1', stylistName: 'Tunde', isActive: true, sortOrder: 0 }],
    services: [
      {
        ...NIGERIAN_SERVICE_PRESETS[0].item,
        id: 'srv-a',
        priceKobo: nairaToKobo(6000),
        depositBps: 2500,
        sortOrder: 0,
      },
      {
        ...NIGERIAN_SERVICE_PRESETS[1].item,
        id: 'srv-paused',
        priceKobo: nairaToKobo(1500),
        isActive: false,
        sortOrder: 1,
      },
    ],
  });

  assert.ok(shop);
  assert.equal(shop.services.length, 1);
  assert.equal(shop.startingPriceNgn, 6000);
  assert.equal(shop.services[0].depositNgn, 1500);
  assert.equal(shop.leadStylist, 'Tunde');
});

test('IdempotencyStore detects same-payload replay vs conflicting payload', () => {
  const store = new IdempotencyStore<{ ok: boolean }>(60_000);
  store.set('sess:key1', { ok: true }, 1000, 'hash-A');

  assert.deepEqual(store.lookup('sess:key1', 'hash-A', 2000), {
    status: 'hit',
    value: { ok: true },
  });
  assert.deepEqual(store.lookup('sess:key1', 'hash-B', 2000), {
    status: 'conflict',
  });
  assert.deepEqual(store.lookup('sess:key1', 'hash-A', 70_000), {
    status: 'miss',
  });
});

test('ChairTimeRangeLedger rejects overlapping bookings and releases on cancel/no-show', () => {
  const ledger = new ChairTimeRangeLedger();
  const base = Date.parse('2026-12-23T10:00:00Z');
  const min = 60_000;

  assert.equal(ledger.tryReserve('bk-1', 'chair-1', base, base + 45 * min), true);
  // Overlap inside [10:00, 10:45)
  assert.equal(ledger.tryReserve('bk-2', 'chair-1', base + 30 * min, base + 60 * min), false);
  // Adjacent [10:45, 11:30) allowed
  assert.equal(ledger.tryReserve('bk-3', 'chair-1', base + 45 * min, base + 90 * min), true);
  // Different chair same time allowed
  assert.equal(ledger.tryReserve('bk-4', 'chair-2', base, base + 45 * min), true);

  // Release bk-1 frees [10:00, 10:45)
  assert.equal(ledger.release('bk-1'), true);
  assert.equal(ledger.tryReserve('bk-5', 'chair-1', base, base + 45 * min), true);
});

test('booking state machine and webhook replay guard enforce invariants', () => {
  assert.equal(isValidBookingTransition('pending_payment', 'confirmed'), true);
  assert.equal(isValidBookingTransition('pending_payment', 'cancelled'), true);
  assert.equal(isValidBookingTransition('pending_payment', 'completed'), false);
  assert.equal(isValidBookingTransition('confirmed', 'seated'), true);
  assert.equal(isValidBookingTransition('completed', 'cancelled'), false);
  assert.equal(isValidBookingTransition('cancelled', 'confirmed'), false);
  assert.equal(shouldReleaseChairForState('cancelled'), true);
  assert.equal(shouldReleaseChairForState('no_show'), true);
  assert.equal(shouldReleaseChairForState('confirmed'), false);

  const guard = new WebhookReplayGuard(60_000);
  assert.equal(guard.check('evt-1', 'hash-1', 1000), 'fresh');
  guard.markProcessed('evt-1', 'hash-1', 1000);
  assert.equal(guard.check('evt-1', 'hash-1', 2000), 'duplicate');
  assert.equal(guard.check('evt-1', 'hash-2', 2000), 'conflict');
});
