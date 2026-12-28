import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CREDIT_PACKS,
  GLOW_UP_DISCLAIMER,
  MARKETPLACE_DISCOVERY_FEE_CAP_KOBO,
  SALON_SAAS_TIERS,
  buildGlowUpTimingWindows,
  calculateBookingAttributionSplit,
  calculateCreatorProductSplit,
  formatDiasporaReference,
  matchCareKitForStyle,
  reconcileGiftPaymentState,
  sanitizeCreatorRef,
  type GiftBookingRecord,
} from './monetizationAndTiming.ts';
import { SHOP_PRODUCTS } from '../data/seedData.ts';

function makeGift(overrides: Partial<GiftBookingRecord> = {}): GiftBookingRecord {
  const now = new Date().toISOString();
  return {
    id: 'gift-test-1',
    claimToken: 'GIFT-TEST1',
    paymentReference: 'MNF-GIFT-TEST-1',
    shopId: 'shop-abuja-1',
    shopName: 'Wuse Precision Barbers',
    district: 'Wuse II',
    city: 'Abuja',
    serviceId: 'srv-1',
    serviceName: 'High Skin Fade + Full Beard Sculpt',
    senderName: 'Tolu (London)',
    recipientName: 'Chinedu',
    depositKobo: 500_000, // ₦5,000
    paidKobo: 0,
    totalServiceKobo: 1_500_000,
    status: 'pending_funding',
    virtualAccountNumber: '9985123456',
    bankName: 'Moniepoint MFB (Sandbox)',
    expiresAt: new Date(Date.now() + 86_400_000 * 30).toISOString(),
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('Monetization, attribution, and creator splits', () => {
  it('charges 0% platform fee on direct salon links', () => {
    const split = calculateBookingAttributionSplit(1_500_000, 'direct_link');
    assert.equal(split.platformFeeKobo, 0);
    assert.equal(split.totalCustomerKobo, 1_500_000);
    assert.equal(split.studioNetKobo, 1_500_000);
    assert.equal(split.feeRateBps, 0);
  });

  it('charges 5% discovery fee capped at ₦2,500 on marketplace bookings', () => {
    const small = calculateBookingAttributionSplit(1_000_000, 'marketplace_discovery');
    assert.equal(small.platformFeeKobo, 50_000); // ₦500
    assert.equal(small.totalCustomerKobo, 1_050_000);

    const large = calculateBookingAttributionSplit(10_000_000, 'marketplace_discovery');
    assert.equal(large.platformFeeKobo, MARKETPLACE_DISCOVERY_FEE_CAP_KOBO);
    assert.equal(large.totalCustomerKobo, 10_250_000);
  });

  it('conserves exact integer kobo across creator/affiliate product splits', () => {
    const withRef = calculateCreatorProductSplit(1_650_000, 'amaka-24!');
    assert.equal(withRef.creatorRef, 'AMAKA-24');
    assert.equal(
      withRef.creatorKobo + withRef.sellerKobo + withRef.platformKobo,
      withRef.grossKobo
    );
    assert.ok(withRef.creatorKobo > 0);

    const withoutRef = calculateCreatorProductSplit(1_650_000, null);
    assert.equal(withoutRef.creatorRef, null);
    assert.equal(withoutRef.creatorKobo, 0);
    assert.equal(
      withoutRef.sellerKobo + withoutRef.platformKobo,
      withoutRef.grossKobo
    );
  });

  it('sanitizes creator referral codes safely', () => {
    assert.equal(sanitizeCreatorRef('  zainab_01 '), 'ZAINAB_01');
    assert.equal(sanitizeCreatorRef('x'), null);
    assert.equal(sanitizeCreatorRef(123), null);
  });

  it('formats authoritative ₦ with indicative USD/GBP diaspora references', () => {
    const fx = formatDiasporaReference(1_550_000); // ₦15,500
    assert.equal(fx.ngnLabel, '₦15,500');
    assert.match(fx.usdApproxLabel, /\$10\.00/);
    assert.match(fx.gbpApproxLabel, /£/);
  });
});

describe('Gift booking webhook reconciliation state machine', () => {
  it('accepts PAID within ₦1 (100 kobo) FX/rounding tolerance', () => {
    const gift = makeGift({ depositKobo: 500_000 });
    const res = reconcileGiftPaymentState(gift, 499_900, 'PAID');
    assert.equal(res.applied, true);
    assert.equal(res.status, 'funded');
    assert.equal(res.nextGift.paidKobo, 499_900);
  });

  it('rejects underpaid deposits beyond tolerance without altering status', () => {
    const gift = makeGift({ depositKobo: 500_000 });
    const res = reconcileGiftPaymentState(gift, 400_000, 'PAID');
    assert.equal(res.applied, false);
    assert.equal(res.reason, 'UNDERPAID_DEPOSIT');
    assert.equal(res.status, 'pending_funding');
  });

  it('keeps terminal completed and refunded gifts strictly immutable', () => {
    const completed = makeGift({ status: 'completed', paidKobo: 500_000 });
    const res1 = reconcileGiftPaymentState(completed, 500_000, 'REFUNDED');
    assert.equal(res1.applied, false);
    assert.equal(res1.reason, 'ALREADY_FINALIZED');
    assert.equal(res1.status, 'completed');

    const refunded = makeGift({ status: 'refunded', paidKobo: 500_000 });
    const res2 = reconcileGiftPaymentState(refunded, 500_000, 'PAID');
    assert.equal(res2.applied, false);
    assert.equal(res2.reason, 'ALREADY_FINALIZED');
    assert.equal(res2.status, 'refunded');
  });

  it('preserves slot_claimed when a late PAID or EXPIRED webhook arrives', () => {
    const claimed = makeGift({
      status: 'slot_claimed',
      claimedSlotAt: new Date().toISOString(),
      paidKobo: 500_000,
    });
    const latePaid = reconcileGiftPaymentState(claimed, 500_000, 'PAID');
    assert.equal(latePaid.status, 'slot_claimed');

    const lateExpired = reconcileGiftPaymentState(claimed, 0, 'EXPIRED');
    assert.equal(lateExpired.status, 'slot_claimed');
    assert.equal(lateExpired.applied, false);
  });
});

describe('Scan-to-Shop, SaaS tiers, credits, Glow-Up Timing & migration SQL', () => {
  it('matches relevant care kits to recommended styles', () => {
    const beardKit = matchCareKitForStyle(
      'High Skin Fade + Full Beard Sculpt',
      "Men's Fade & Beard Gear",
      SHOP_PRODUCTS
    );
    assert.ok(beardKit);
    assert.equal(beardKit?.category, "Men's Fade & Beard Gear");

    const edgeKit = matchCareKitForStyle(
      'Sleek All-Back Cornrows',
      'Edge & Hair Care',
      SHOP_PRODUCTS
    );
    assert.ok(edgeKit);
  });

  it('exposes Starter/Growth/Pro tiers and Lookbook credit packs', () => {
    assert.deepEqual(
      SALON_SAAS_TIERS.map((t) => t.id),
      ['starter', 'growth', 'pro']
    );
    assert.equal(CREDIT_PACKS.length, 3);
    assert.ok(CREDIT_PACKS.every((p) => p.priceKobo === p.priceNgn * 100));
  });

  it('generates 4 optional Glow-Up Timing windows with 1 active phase and weather checkpoint', () => {
    const windows = buildGlowUpTimingWindows('Abuja', 'women', new Date('2026-12-10T10:00:00Z'));
    assert.equal(windows.length, 4);
    assert.equal(windows.filter((w) => w.active).length, 1);
    assert.match(windows[0].weatherCheckpoint, /Abuja/);
    assert.match(GLOW_UP_DISCLAIMER, /never medical advice/i);
  });

  it('has balanced SQL delimiters and RPC safeguards in monetization migration', () => {
    const sqlPath = path.join(
      process.cwd(),
      'supabase/migrations/20261226120000_monetization_gifts_and_credits.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');
    const dollars = sql.match(/\$\$/g) ?? [];
    assert.equal(dollars.length % 2, 0, 'Expected even $$ delimiters');

    assert.match(sql, /create or replace function public\.reconcile_gift_payment\(/i);
    assert.match(sql, /revoke all on function public\.reconcile_gift_payment\(text, bigint, text\) from public, anon, authenticated;/i);
    assert.match(sql, /grant execute on function public\.reconcile_gift_payment\(text, bigint, text\) to service_role;/i);

    const policies = [...sql.matchAll(/create policy (\w+) on (public\.\w+)/gi)];
    assert.ok(policies.length >= 6);
    for (const m of policies) {
      assert.match(
        sql.slice(0, m.index),
        new RegExp(`drop policy if exists ${m[1]} on ${m[2]};`, 'i')
      );
    }
  });
});
