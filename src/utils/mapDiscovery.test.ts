import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDirectionsUrl,
  buildTelUrl,
  buildWhatsAppContactUrl,
  evaluateReviewEligibility,
  formatGeoPointWkt,
  rankNearbySalons,
  sanitizeE164Phone,
  validateCoordinates,
} from './mapDiscovery.ts';
import type { ShopLocation, UserLocationContext } from '../types/groomos.ts';

const ABUJA_USER: UserLocationContext = {
  label: 'Wuse II, Abuja',
  source: 'gps',
  lat: 9.0765,
  lng: 7.4759,
  city: 'Abuja',
  district: 'Wuse II',
};

const TEST_SHOPS: ShopLocation[] = [
  {
    id: 'shop-far-high',
    name: 'Maitama Crown',
    city: 'Abuja',
    district: 'Maitama',
    category: 'men',
    distanceKm: 4.5,
    waitMinutes: 15,
    waitLabel: '15 min wait',
    openNow: true,
    rating: 4.9,
    reviewCount: 42,
    startingPriceNgn: 6000,
    featuredService: 'High Skin Fade + Full Beard Sculpt',
    verifiedStyles: ['high skin fade', 'beard sculpt'],
    lat: 9.092,
    lng: 7.501,
    mapX: 60,
    mapY: 30,
    address: 'Maitama, Abuja',
    leadStylist: 'Tunde',
    services: [
      {
        id: 'srv-1',
        name: 'High Skin Fade + Full Beard Sculpt',
        durationMin: 45,
        priceNgn: 6000,
        depositNgn: 2000,
        styleTag: 'High Skin Fade',
      },
    ],
  },
  {
    id: 'shop-near-other',
    name: 'Wuse Taper Studio',
    city: 'Abuja',
    district: 'Wuse II',
    category: 'men',
    distanceKm: 0.4,
    waitMinutes: 10,
    waitLabel: '10 min wait',
    openNow: true,
    rating: 4.6,
    reviewCount: 18,
    startingPriceNgn: 4500,
    featuredService: 'Low Taper Fade',
    verifiedStyles: ['low taper fade'],
    lat: 9.077,
    lng: 7.477,
    mapX: 48,
    mapY: 42,
    address: 'Wuse II, Abuja',
    leadStylist: 'Musa',
    services: [
      {
        id: 'srv-2',
        name: 'Low Taper Fade',
        durationMin: 35,
        priceNgn: 4500,
        depositNgn: 1500,
        styleTag: 'Low Taper Fade',
      },
    ],
  },
  {
    id: 'shop-women-near',
    name: 'Zainab Luxe Braids',
    city: 'Abuja',
    district: 'Wuse II',
    category: 'women',
    distanceKm: 0.5,
    waitMinutes: 20,
    waitLabel: '20 min wait',
    openNow: true,
    rating: 4.9,
    reviewCount: 64,
    startingPriceNgn: 30000,
    featuredService: 'Waist-Length Boho Knotless',
    verifiedStyles: ['boho knotless', 'silk press'],
    lat: 9.078,
    lng: 7.476,
    mapX: 50,
    mapY: 40,
    address: 'Wuse II, Abuja',
    leadStylist: 'Zainab',
    services: [
      {
        id: 'srv-3',
        name: 'Waist-Length Boho Knotless',
        durationMin: 180,
        priceNgn: 30000,
        depositNgn: 9000,
        styleTag: 'Boho Knotless',
      },
    ],
  },
];

test('validateCoordinates rejects (0,0) and out-of-range coordinates', () => {
  assert.equal(validateCoordinates(0, 0).valid, false);
  assert.equal(validateCoordinates(95, 7.4).valid, false);
  assert.equal(validateCoordinates(9.07, -185).valid, false);
  assert.equal(validateCoordinates(NaN, 7.4).valid, false);
  const ok = validateCoordinates(9.0765, 7.4759);
  assert.equal(ok.valid, true);
  assert.equal(ok.inNigeria, true);
  assert.equal(formatGeoPointWkt(9.0765, 7.4759), 'POINT(7.475900 9.076500)');
});

test('contact URL sanitizers normalize Nigerian phones and block unsafe schemes', () => {
  assert.equal(sanitizeE164Phone('0803 123 4567'), '+2348031234567');
  assert.equal(sanitizeE164Phone('2348091234567'), '+2348091234567');
  assert.equal(sanitizeE164Phone('javascript:alert(1)'), null);
  assert.equal(buildTelUrl('08031234567'), 'tel:+2348031234567');
  assert.equal(buildTelUrl('invalid'), null);
  const wa = buildWhatsAppContactUrl('08091234567', 'Hi, I want to book a chair.');
  assert.ok(wa?.startsWith('https://wa.me/2348091234567?text='));
  assert.equal(buildWhatsAppContactUrl('javascript:alert(1)', 'hi'), null);
});

test('buildDirectionsUrl creates exact-pin Google Maps directions URL with optional origin', () => {
  const url = buildDirectionsUrl({
    lat: 9.0765,
    lng: 7.4759,
    originLat: 9.0697,
    originLng: 7.4452,
    mode: 'driving',
  });
  assert.ok(url.startsWith('https://www.google.com/maps/dir/?'));
  assert.ok(url.includes('destination=9.076500%2C7.475900'));
  assert.ok(url.includes('origin=9.069700%2C7.445200'));
  assert.ok(url.includes('travelmode=driving'));
});

test('rankNearbySalons prioritizes style-tag match, distance, travel time, rating, and lane', () => {
  const menByStyle = rankNearbySalons(TEST_SHOPS, ABUJA_USER, {
    groomingLane: 'masculine',
    styleTag: 'High Skin Fade',
  });
  assert.equal(menByStyle.length, 2);
  assert.equal(menByStyle[0].shop.id, 'shop-far-high');
  assert.equal(menByStyle[0].styleTagMatched, true);
  assert.ok(menByStyle[0].travelMin >= 4);

  const womenOnly = rankNearbySalons(TEST_SHOPS, ABUJA_USER, {
    groomingLane: 'feminine',
  });
  assert.equal(womenOnly.length, 1);
  assert.equal(womenOnly[0].shop.id, 'shop-women-near');

  const menByProximity = rankNearbySalons(TEST_SHOPS, ABUJA_USER, {
    groomingLane: 'masculine',
  });
  assert.equal(menByProximity[0].shop.id, 'shop-near-other');
});

test('evaluateReviewEligibility enforces auth, completed booking/gift gating, and duplicate blocking', () => {
  // Unauthenticated blocked
  assert.deepEqual(
    evaluateReviewEligibility({
      isAuthenticated: false,
      completedBookingIds: [],
      claimedGiftIds: [],
      reviewedBookingIds: [],
      reviewedGiftIds: [],
    }).reason,
    'AUTH_REQUIRED'
  );

  // Authenticated with no visit blocked
  const noVisit = evaluateReviewEligibility({
    isAuthenticated: true,
    completedBookingIds: [],
    claimedGiftIds: [],
    reviewedBookingIds: [],
    reviewedGiftIds: [],
  });
  assert.equal(noVisit.canReview, false);
  assert.equal(noVisit.reason, 'VERIFIED_VISIT_REQUIRED');

  // Completed booking allowed
  const withBooking = evaluateReviewEligibility({
    isAuthenticated: true,
    completedBookingIds: ['bk-1'],
    claimedGiftIds: [],
    reviewedBookingIds: [],
    reviewedGiftIds: [],
  });
  assert.equal(withBooking.canReview, true);
  assert.equal(withBooking.eligibleBookingId, 'bk-1');
  assert.equal(withBooking.verifiedVia, 'booking');

  // Duplicate booking blocked
  const dupBooking = evaluateReviewEligibility({
    isAuthenticated: true,
    completedBookingIds: ['bk-1'],
    claimedGiftIds: [],
    reviewedBookingIds: ['bk-1'],
    reviewedGiftIds: [],
  });
  assert.equal(dupBooking.canReview, false);
  assert.equal(dupBooking.reason, 'DUPLICATE_REVIEW');
  assert.equal(dupBooking.alreadyReviewed, true);

  // Claimed gift slot allowed
  const withGift = evaluateReviewEligibility({
    isAuthenticated: true,
    completedBookingIds: [],
    claimedGiftIds: ['gift-9'],
    reviewedBookingIds: [],
    reviewedGiftIds: [],
  });
  assert.equal(withGift.canReview, true);
  assert.equal(withGift.eligibleGiftId, 'gift-9');
  assert.equal(withGift.verifiedVia, 'gift');

  // Duplicate gift blocked
  const dupGift = evaluateReviewEligibility({
    isAuthenticated: true,
    completedBookingIds: [],
    claimedGiftIds: ['gift-9'],
    reviewedBookingIds: [],
    reviewedGiftIds: ['gift-9'],
  });
  assert.equal(dupGift.canReview, false);
  assert.equal(dupGift.reason, 'DUPLICATE_REVIEW');
});
