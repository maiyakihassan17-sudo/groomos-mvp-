import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAppointmentIcs,
  buildTouchUpIcs,
  computeStudioRatingStats,
  projectLatLngToMap,
} from './calendarAndReviews.ts';
import { getSupabaseAdapterStatus } from './supabaseAdapter.ts';
import { ALL_PILOT_LOCATIONS, INITIAL_STUDIO_REVIEWS } from '../data/seedData.ts';
import { resolveUserAreaByText } from './locationLogic.ts';

describe('Next upgrades: calendar export, reviews, multi-city, and Supabase adapter', () => {
  it('generates RFC 5545 .ics calendar invites for bookings and touch-up reminders', () => {
    const apptIcs = buildAppointmentIcs({
      id: 'bk-123',
      queueCode: 'GRM-099',
      shopId: 'shop-haus-fade',
      shopName: 'Haus of Fade VIP',
      district: 'Wuse II',
      serviceName: 'Low Taper Fade + Sponge Curls',
      customerName: 'Tunde Bello',
      addOnNames: [],
      totalNgn: 4000,
      depositPaidNgn: 1500,
      balanceDueNgn: 2500,
      virtualAccountNumber: '9984123456',
      bankName: 'Moniepoint MFB (Sandbox)',
      createdAtIso: '2026-12-22T12:00:00.000Z',
      startAtIso: '2026-12-23T14:00:00.000Z',
      endAtIso: '2026-12-23T14:35:00.000Z',
      status: 'Confirmed',
    });

    assert.match(apptIcs, /^BEGIN:VCALENDAR/m);
    assert.match(apptIcs, /SUMMARY:GroomOS · Low Taper Fade \+ Sponge Curls \(GRM-099\)/);
    assert.match(apptIcs, /DTSTART:20261223T140000Z/);
    assert.match(apptIcs, /DTEND:20261223T143500Z/);
    assert.match(apptIcs, /END:VCALENDAR$/m);

    const remIcs = buildTouchUpIcs({
      id: 'rem-1',
      styleName: 'Waist-Length Boho Knotless',
      shopId: 'shop-zainab-braids',
      shopName: 'Zainab Luxe Braids',
      serviceId: 'srv-zb-1',
      cadenceDays: 35,
      cadenceLabel: 'Every 35 days',
      dueDateIso: '2027-01-26T00:00:00.000Z',
      dueDateLabel: 'Jan 26',
    });

    assert.match(remIcs, /SUMMARY:Touch-Up Reminder: Waist-Length Boho Knotless/);
    assert.match(remIcs, /DTSTART:20270126T100000Z/);
    assert.match(remIcs, /LOCATION:Zainab Luxe Braids/);
  });

  it('computes weighted studio rating summaries and counts verified visits', () => {
    const hausReviews = INITIAL_STUDIO_REVIEWS.filter((r) => r.shopId === 'shop-haus-fade');
    const summary = computeStudioRatingStats(hausReviews, 4.8, 10);
    assert.equal(summary.reviewCount, 12);
    assert.equal(summary.verifiedCount, 2);
    assert.ok(summary.averageRating >= 4.8 && summary.averageRating <= 5.0);

    const empty = computeStudioRatingStats([], 4.7, 25);
    assert.deepEqual(empty, { averageRating: 4.7, reviewCount: 25, verifiedCount: 0 });
  });

  it('projects coordinates cleanly across Abuja, Lagos, and Port Harcourt', () => {
    const gwarinpa = projectLatLngToMap(9.112, 7.405, 'Abuja');
    const utako = projectLatLngToMap(9.066, 7.442, 'Abuja');
    const abuja = projectLatLngToMap(9.0765, 7.4759, 'Abuja');
    const maitama = projectLatLngToMap(9.095, 7.495, 'Abuja');
    const lagos = projectLatLngToMap(6.4474, 3.4723, 'Lagos');
    const ph = projectLatLngToMap(4.8242, 7.0025, 'Port Harcourt');
    for (const pt of [gwarinpa, utako, abuja, maitama, lagos, ph]) {
      assert.ok(pt.x >= 8 && pt.x <= 92);
      assert.ok(pt.y >= 8 && pt.y <= 92);
    }
    // Verify genuine east-west and north-south spatial spread (no clamping collapse)
    assert.ok(gwarinpa.x < utako.x && utako.x < abuja.x && abuja.x < maitama.x);
    assert.ok(gwarinpa.y < abuja.y && abuja.y < utako.y);
    assert.ok(abuja.x > 60 && abuja.x < 80, `unexpected Abuja x: ${abuja.x}`);
    assert.ok(abuja.y > 35 && abuja.y < 60, `unexpected Abuja y: ${abuja.y}`);

    const cities = new Set(ALL_PILOT_LOCATIONS.map((s) => s.city));
    assert.deepEqual([...cities].sort(), ['Abuja', 'Lagos', 'Port Harcourt']);
    assert.equal(ALL_PILOT_LOCATIONS.length, 11);
  });

  it('resolves multi-city neighborhoods and falls back safely in Supabase adapter', () => {
    const lekki = resolveUserAreaByText('Lekki Phase 1');
    assert.equal(lekki?.city, 'Lagos');
    assert.equal(lekki?.district, 'Lekki Phase 1');

    const ph = resolveUserAreaByText('Old GRA');
    assert.equal(ph?.city, 'Port Harcourt');
    assert.equal(ph?.district, 'Old GRA');

    const prevUrl = process.env.SUPABASE_URL;
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    assert.equal(getSupabaseAdapterStatus().mode, 'memory');
    assert.equal(getSupabaseAdapterStatus().configured, false);
    if (prevUrl) process.env.SUPABASE_URL = prevUrl;
    if (prevKey) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  });
});
