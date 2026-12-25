import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ALL_PILOT_LOCATIONS } from '../data/seedData.ts';
import {
  MAX_SAME_CITY_RADIUS_KM,
  computeAllInEstimate,
  filterLocationsForUserCity,
  rankSalonsForStyle,
} from './locationLogic.ts';
import {
  buildVerifiedLookExamples,
  buildWhatsAppBookingQuoteUrl,
} from './shareAndRetention.ts';
import {
  REVERSE_STYLE_REQUEST_SCHEMA,
  buildReverseStyleBreakdown,
} from './reverseStyleMatch.ts';

describe('Geo-integrity, single-source pricing, and pivot safeguards', () => {
  it('never leaks cross-city studios (e.g., Lagos 434 km away for a Port Harcourt user)', () => {
    const phLocation = {
      label: 'GRA Phase 2, Port Harcourt',
      source: 'area' as const,
      lat: 4.8242,
      lng: 7.0025,
      city: 'Port Harcourt' as const,
      district: 'GRA Phase 2',
    };

    const filtered = filterLocationsForUserCity(ALL_PILOT_LOCATIONS, phLocation);
    assert.ok(filtered.length >= 2);
    for (const shop of filtered) {
      assert.equal(shop.city, 'Port Harcourt');
    }

    const rankedCornrows = rankSalonsForStyle(
      ALL_PILOT_LOCATIONS,
      'Sleek All-Back Cornrows',
      phLocation,
      3
    );
    assert.ok(rankedCornrows.length >= 1);
    for (const match of rankedCornrows) {
      assert.equal(match.shop.city, 'Port Harcourt');
      assert.ok(match.distanceKm <= MAX_SAME_CITY_RADIUS_KM);
      assert.notEqual(match.shop.name, 'Island Lace Lounge');
      // Starting price must ALWAYS equal the matched service's real price
      const realSrv = match.shop.services.find((s) => s.id === match.matchedServiceId);
      assert.ok(realSrv);
      assert.equal(match.startingPriceNgn, realSrv.priceNgn);
    }
  });

  it('builds verified look cards strictly from the active city inventory with all-in pricing', () => {
    const phLocation = {
      label: 'GRA Phase 2, Port Harcourt',
      source: 'area' as const,
      lat: 4.8242,
      lng: 7.0025,
      city: 'Port Harcourt' as const,
      district: 'GRA Phase 2',
    };
    const cards = buildVerifiedLookExamples('women', ALL_PILOT_LOCATIONS, phLocation);
    assert.ok(cards.length >= 1);
    for (const card of cards) {
      assert.equal(card.city, 'Port Harcourt');
      assert.ok(card.distanceKm <= MAX_SAME_CITY_RADIUS_KM);
      assert.ok(card.allInPriceNgn >= card.priceNgn);
      assert.ok(card.depositNgn > 0);
    }
  });

  it('computes honest all-in pricing breakdowns and 30% deposits', () => {
    const braidEstimate = computeAllInEstimate(35000, 'Waist-Length Boho Knotless');
    assert.equal(braidEstimate.packsRequired, 4);
    assert.equal(braidEstimate.extensionsNgn, 10000);
    assert.equal(braidEstimate.washPrepNgn, 3000);
    assert.equal(braidEstimate.totalAllInNgn, 48000);
    assert.equal(braidEstimate.deposit30PctNgn, 14500);

    const fadeEstimate = computeAllInEstimate(5000, 'Low Taper Fade + Sponge Curls');
    assert.equal(fadeEstimate.packsRequired, 0);
    assert.equal(fadeEstimate.totalAllInNgn, 6000);
  });

  it('validates Screenshot-to-Book payloads and blocks non-HTTPS reference links', () => {
    assert.equal(REVERSE_STYLE_REQUEST_SCHEMA.safeParse({}).success, false);
    assert.equal(
      REVERSE_STYLE_REQUEST_SCHEMA.safeParse({
        referenceUrl: 'javascript:alert(1)',
      }).success,
      false
    );
    assert.equal(
      REVERSE_STYLE_REQUEST_SCHEMA.safeParse({
        referenceUrl: 'https://www.instagram.com/p/demo/',
        city: 'Port Harcourt',
        gender: 'women',
      }).success,
      true
    );

    const breakdown = buildReverseStyleBreakdown({
      styleName: 'Boho Knotless',
      styleTag: 'Waist-Length Boho Knotless',
      shopCategory: 'Braids & Attachments',
      installDurationMin: 210,
      packsNeeded: 4,
      extensionSuggestion: 'Darling Pre-Stretched #1B',
      estimatedBasePriceNgn: 34000,
      estimatedExtensionsNgn: 10000,
      estimatedWashPrepNgn: 3000,
      hairlineNote: 'Ask for low-tension temple parts.',
      askYourStylist: 'Medium square parts, curls below cheek.',
    });
    assert.equal(breakdown.totalAllInNgn, 47000);
    assert.equal(breakdown.deposit30PctNgn, 14000);
  });

  it('builds a properly encoded WhatsApp concierge quote URL', () => {
    const url = buildWhatsAppBookingQuoteUrl({
      studioName: 'Riviera Hair & Lace Studio',
      city: 'Port Harcourt',
      district: 'Old GRA',
      serviceName: 'Waist-Length Boho Knotless',
      basePriceNgn: 34000,
      allInPriceNgn: 47000,
      depositNgn: 10000,
      includesLabel: 'Install + 4 packs hair est. + wash/prep',
      waitLabel: 'Next: 3:00 PM',
    });
    assert.ok(url.startsWith('https://wa.me/?text='));
    const decoded = decodeURIComponent(url.split('?text=')[1]);
    assert.match(decoded, /Riviera Hair & Lace Studio/);
    assert.match(decoded, /Port Harcourt/);
    assert.match(decoded, /₦47,000/);
  });

  it('defines strict PostGIS geo-matching view, RPC, and WhatsApp concierge RLS migration', () => {
    const sqlPath = path.resolve(
      process.cwd(),
      'supabase/migrations/20261225120000_strict_geo_and_all_in_pricing.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');
    assert.match(sql, /v_verified_catalog_offers/);
    assert.match(sql, /match_studios_for_style/);
    assert.match(sql, /st_dwithin/i);
    assert.match(sql, /lower\(o\.city\) = lower\(trim\(p_city\)\)/i);
    assert.match(sql, /whatsapp_concierge_threads/);
    assert.match(sql, /enable row level security/i);
  });
});
