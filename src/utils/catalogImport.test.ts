import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CatalogImportRequestSchema,
  buildCatalogUserPrompt,
  convertImportedRowToCatalogItem,
  finalizeImportedRows,
  isValidSalonIdParam,
} from './catalogImport.ts';

describe('Smart Catalog Import helpers', () => {
  it('validates import requests and rejects empty or unsupported image MIME payloads', () => {
    const empty = CatalogImportRequestSchema.safeParse({});
    assert.equal(empty.success, false);

    const badMime = CatalogImportRequestSchema.safeParse({
      image_base64: 'a'.repeat(120),
      image_mime: 'image/gif',
    });
    assert.equal(badMime.success, false);

    const textOnly = CatalogImportRequestSchema.safeParse({
      source_text: 'Low Taper Fade - ₦5,000\nBeard Sculpt - ₦3,500',
      default_city: 'Abuja',
      default_deposit_bps: 2500,
    });
    assert.equal(textOnly.success, true);

    const imageOnly = CatalogImportRequestSchema.safeParse({
      image_base64: 'a'.repeat(120),
      image_mime: 'image/jpeg',
    });
    assert.equal(imageOnly.success, true);
  });

  it('builds Nigerian salon prompt context with city, deposit policy, and source text', () => {
    const prompt = buildCatalogUserPrompt({
      city: 'Lagos',
      defaultDepositBps: 3000,
      sourceText: 'Boho Knotless 35k',
    });
    assert.match(prompt, /Lagos, Nigeria/);
    assert.match(prompt, /30% \(3000 bps\)/);
    assert.match(prompt, /Boho Knotless 35k/);
  });

  it('flags missing prices, defaults deposit_bps, and clamps extreme numeric values', () => {
    const finalized = finalizeImportedRows(
      [
        {
          name: 'Consultation & Scalp Check',
          category: 'Treatment',
          price_kobo: 0,
          duration_minutes: 30,
          deposit_bps: 0,
          walk_in_allowed: true,
          style_tags: ['Scalp Care', 'Dandruff!'],
          aftercare_note: '',
          needs_review: false,
          review_reasons: [],
        },
        {
          name: 'Extreme Row',
          category: "Men's Cut",
          price_kobo: 999_999_999,
          duration_minutes: 999,
          deposit_bps: 5000,
          walk_in_allowed: false,
          style_tags: ['fade'],
          aftercare_note: 'Book early',
          needs_review: false,
          review_reasons: [],
        },
      ],
      3000
    );

    assert.equal(finalized[0].needs_review, true);
    assert.ok(finalized[0].review_reasons.includes('missing_price'));
    assert.equal(finalized[0].deposit_bps, 3000);
    assert.deepEqual(finalized[0].style_tags, ['scalp-care', 'dandruff']);

    assert.equal(finalized[1].price_kobo, 100_000_000);
    assert.equal(finalized[1].duration_minutes, 480);
    assert.equal(finalized[1].deposit_bps, 5000);
    assert.ok(finalized[1].review_reasons.includes('clamped_price'));
    assert.ok(finalized[1].review_reasons.includes('clamped_duration'));
  });

  it('converts confirmed rows into CatalogServiceItem and pauses missing-price rows safely', () => {
    const paid = convertImportedRowToCatalogItem(
      {
        name: 'Low Taper Fade',
        category: "Men's Cut",
        price_kobo: 500000,
        duration_minutes: 40,
        deposit_bps: 3000,
        walk_in_allowed: true,
        style_tags: ['fade', 'oval-face'],
        aftercare_note: 'Fresh blade finish.',
        needs_review: false,
        review_reasons: [],
      },
      0
    );
    assert.equal(paid.isActive, true);
    assert.equal(paid.priceKobo, 500000);
    assert.equal(paid.depositKobo, 150000);

    const unpriced = convertImportedRowToCatalogItem(
      {
        name: 'Custom Wig Color',
        category: 'Wig Install',
        price_kobo: 0,
        duration_minutes: 90,
        deposit_bps: 3000,
        walk_in_allowed: false,
        style_tags: ['wig'],
        aftercare_note: '',
        needs_review: true,
        review_reasons: ['missing_price'],
      },
      1
    );
    assert.equal(unpriced.isActive, false);
    assert.equal(unpriced.depositKobo, 0);
  });

  it('accepts safe salonId params (draft, partner IDs, UUIDs) and blocks traversal chars', () => {
    assert.equal(isValidSalonIdParam('draft'), true);
    assert.equal(isValidSalonIdParam('partner-1fb67d9c-41bf-4f0e-8e03-5e2683e8b2f9'), true);
    assert.equal(isValidSalonIdParam('550e8400-e29b-41d4-a716-446655440000'), true);
    assert.equal(isValidSalonIdParam('../admin'), false);
    assert.equal(isValidSalonIdParam('a'), false);
  });
});
