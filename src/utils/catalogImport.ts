import { z } from 'zod';
import { computeDepositKobo, normalizeStyleTags } from './validationSchemas.ts';
import type { CatalogServiceItem } from '../types/groomos.ts';

export const GROOMOS_SERVICE_CATEGORIES = [
  "Men's Cut",
  'Braids',
  'Wig Install',
  'Locs & Natural',
  'Treatment',
  'Styling',
] as const;

export type GroomosServiceCategory = (typeof GROOMOS_SERVICE_CATEGORIES)[number];

export const REVIEW_REASONS = [
  'missing_price',
  'estimated_duration',
  'unclear_category',
  'ambiguous_name',
  'clamped_price',
  'clamped_duration',
  'price_range_used_low',
  'needs_confirmation',
] as const;

export type ImportReviewReason = (typeof REVIEW_REASONS)[number];

export const MAX_IMPORT_TEXT_CHARS = 8000;
export const MAX_IMPORT_IMAGE_BASE64_CHARS = 5_600_000; // ~4 MB decoded
export const MAX_IMPORT_ITEMS = 40;
export const MAX_PRICE_KOBO = 100_000_000; // ₦1,000,000
export const MIN_DURATION_MINUTES = 10;
export const MAX_DURATION_MINUTES = 480;

export const CatalogImportRequestSchema = z
  .object({
    source_text: z
      .string()
      .trim()
      .max(MAX_IMPORT_TEXT_CHARS, 'Price list text must be 8,000 characters or fewer.')
      .optional(),
    image_base64: z
      .string()
      .trim()
      .max(MAX_IMPORT_IMAGE_BASE64_CHARS, 'Menu photo is too large (max ~4 MB).')
      .optional(),
    image_mime: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
    default_city: z.string().trim().min(2).max(60).optional(),
    default_deposit_bps: z.number().int().min(0).max(10000).default(3000),
  })
  .superRefine((val, ctx) => {
    const hasText = Boolean(val.source_text && val.source_text.length >= 3);
    const hasImage = Boolean(val.image_base64 && val.image_base64.length >= 32);
    if (!hasText && !hasImage) {
      ctx.addIssue({
        code: 'custom',
        message: 'Paste price list text or upload a clear menu photo.',
        path: ['source_text'],
      });
    }
    if (hasImage && !val.image_mime) {
      ctx.addIssue({
        code: 'custom',
        message: 'Specify image MIME type (JPG, PNG, or WebP).',
        path: ['image_mime'],
      });
    }
  });

export type CatalogImportRequest = z.infer<typeof CatalogImportRequestSchema>;

export const ImportedServiceRowSchema = z.object({
  name: z.string().trim().min(2).max(80),
  category: z.enum(GROOMOS_SERVICE_CATEGORIES).default('Styling'),
  price_kobo: z.number().int().min(0).max(MAX_PRICE_KOBO).default(0),
  duration_minutes: z.number().int().min(MIN_DURATION_MINUTES).max(MAX_DURATION_MINUTES).default(45),
  deposit_bps: z.number().int().min(0).max(10000).default(0),
  walk_in_allowed: z.boolean().default(true),
  style_tags: z.array(z.string().trim().max(40)).max(8).default([]),
  aftercare_note: z.string().trim().max(200).optional().default(''),
  needs_review: z.boolean().default(false),
  review_reasons: z.array(z.enum(REVIEW_REASONS)).default([]),
});

export type ImportedServiceRow = z.infer<typeof ImportedServiceRowSchema>;

export const CatalogImportResponseSchema = z.object({
  items: z.array(ImportedServiceRowSchema).max(MAX_IMPORT_ITEMS),
  warnings: z.array(z.string().trim().max(200)).default([]),
  source: z.enum(['gemini_vision', 'gemini_text']),
});

export type CatalogImportResponse = z.infer<typeof CatalogImportResponseSchema>;

export const CATALOG_IMPORT_RESPONSE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Clean customer-facing service name (2-80 chars).' },
          category: {
            type: 'string',
            enum: [...GROOMOS_SERVICE_CATEGORIES],
            description: 'Closest GroomOS service category.',
          },
          price_kobo: {
            type: 'integer',
            description: 'Price in Nigerian kobo (1 Naira = 100 kobo; 15k = 1500000). Use 0 if missing.',
          },
          duration_minutes: {
            type: 'integer',
            description: 'Estimated service duration in minutes (10-480).',
          },
          deposit_bps: {
            type: 'integer',
            description: 'Deposit percentage in basis points (e.g., 30% = 3000). Use 0 to inherit studio default.',
          },
          walk_in_allowed: { type: 'boolean' },
          style_tags: {
            type: 'array',
            items: { type: 'string' },
            description: 'Up to 6 short lowercase hyphenated search tags.',
          },
          aftercare_note: {
            type: 'string',
            description: 'Optional brief prep or aftercare note under 140 chars.',
          },
          needs_review: { type: 'boolean' },
          review_reasons: {
            type: 'array',
            items: {
              type: 'string',
              enum: [...REVIEW_REASONS],
            },
          },
        },
        required: [
          'name',
          'category',
          'price_kobo',
          'duration_minutes',
          'deposit_bps',
          'walk_in_allowed',
          'style_tags',
          'needs_review',
          'review_reasons',
        ],
      },
    },
  },
  required: ['items'],
} as const;

export const CATALOG_IMPORT_SYSTEM_PROMPT = `You extract structured salon and barbershop service menus for Nigerian personal care studios into strict JSON.
Rules:
1. Extract only real services visible in the text or photo. Never invent unrelated services.
2. Convert ALL Nigerian Naira prices to integer kobo (1 NGN = 100 kobo). Examples: "₦5,000" -> 500000, "15k" -> 1500000, "3.5k" -> 350000, "N12000" -> 1200000.
3. If a price is missing, illegible, or "DM/ask", set price_kobo to 0, needs_review to true, and include "missing_price" in review_reasons.
4. If a price is a range (e.g. "20k-35k"), use the lower bound (2000000), set needs_review to true, and include "price_range_used_low" in review_reasons.
5. Map category strictly to one of: "Men's Cut", "Braids", "Wig Install", "Locs & Natural", "Treatment", "Styling". If unsure, pick the closest match and add "unclear_category".
6. If duration is not listed, estimate a realistic Nigerian studio duration (haircut 35-45, wig install 90, cornrows 60, knotless braids 180-240, locs retwist 75, treatment 45), set needs_review to true, and include "estimated_duration" in review_reasons.
7. Set deposit_bps to 0 unless a specific deposit percentage is stated in the menu (e.g. 50% deposit -> 5000).
8. Keep names concise (2-80 chars) and customer-facing. Limit to at most 40 items.
9. Return strictly JSON matching the provided schema with no markdown fences or commentary.`;

export function buildCatalogUserPrompt(params: {
  city: string;
  defaultDepositBps: number;
  sourceText?: string;
}): string {
  const pct = Math.round(params.defaultDepositBps / 100);
  const parts = [
    `Studio city: ${params.city}, Nigeria.`,
    `Default deposit policy if not stated per service: ${pct}% (${params.defaultDepositBps} bps).`,
    `Extract every service row from the provided menu into JSON.`,
  ];
  if (params.sourceText && params.sourceText.trim().length > 0) {
    parts.push('', 'Menu text:', params.sourceText.trim());
  } else {
    parts.push('', 'Read the attached salon menu photo carefully.');
  }
  return parts.join('\n');
}

export function finalizeImportedRows(
  rows: ImportedServiceRow[],
  defaultDepositBps: number
): ImportedServiceRow[] {
  const safeDefaultBps = Math.max(0, Math.min(10000, Math.round(defaultDepositBps)));
  return rows.slice(0, MAX_IMPORT_ITEMS).map((row) => {
    const reasons = new Set<ImportReviewReason>(row.review_reasons);
    let priceKobo = Math.round(Number(row.price_kobo) || 0);
    if (priceKobo < 0) {
      priceKobo = 0;
      reasons.add('clamped_price');
    } else if (priceKobo > MAX_PRICE_KOBO) {
      priceKobo = MAX_PRICE_KOBO;
      reasons.add('clamped_price');
    }
    if (priceKobo === 0) {
      reasons.add('missing_price');
    }

    let durationMinutes = Math.round(Number(row.duration_minutes) || 45);
    if (durationMinutes < MIN_DURATION_MINUTES) {
      durationMinutes = MIN_DURATION_MINUTES;
      reasons.add('clamped_duration');
    } else if (durationMinutes > MAX_DURATION_MINUTES) {
      durationMinutes = MAX_DURATION_MINUTES;
      reasons.add('clamped_duration');
    }

    const depositBps =
      row.deposit_bps && row.deposit_bps > 0
        ? Math.max(0, Math.min(10000, Math.round(row.deposit_bps)))
        : safeDefaultBps;

    const category = (GROOMOS_SERVICE_CATEGORIES as readonly string[]).includes(row.category)
      ? row.category
      : 'Styling';

    return {
      ...row,
      name: row.name.trim().slice(0, 80),
      category,
      price_kobo: priceKobo,
      duration_minutes: durationMinutes,
      deposit_bps: depositBps,
      style_tags: normalizeStyleTags(row.style_tags).slice(0, 8),
      aftercare_note: (row.aftercare_note || '').trim().slice(0, 160),
      needs_review: reasons.size > 0 || row.needs_review,
      review_reasons: Array.from(reasons),
    };
  });
}

export function convertImportedRowToCatalogItem(
  row: ImportedServiceRow,
  sortOrder: number
): CatalogServiceItem {
  const safePriceKobo = Math.max(0, Math.min(MAX_PRICE_KOBO, Math.round(row.price_kobo)));
  const safeDepositBps = Math.max(0, Math.min(10000, Math.round(row.deposit_bps)));
  return {
    id: `srv-imp-${Date.now()}-${sortOrder}-${Math.random().toString(36).slice(2, 6)}`,
    name: row.name.trim().slice(0, 80),
    category: row.category,
    styleTags: normalizeStyleTags(row.style_tags),
    durationMinutes: Math.max(
      MIN_DURATION_MINUTES,
      Math.min(MAX_DURATION_MINUTES, Math.round(row.duration_minutes))
    ),
    priceKobo: safePriceKobo,
    depositBps: safeDepositBps,
    depositKobo: computeDepositKobo(safePriceKobo, safeDepositBps),
    walkInAllowed: Boolean(row.walk_in_allowed),
    chairId: null,
    aftercareNote: (row.aftercare_note || '').trim().slice(0, 160),
    isActive: safePriceKobo > 0, // Keep missing-price rows paused until owner sets a price
    sortOrder,
  };
}

export const REVIEW_REASON_LABELS: Record<ImportReviewReason, string> = {
  missing_price: 'Missing price',
  estimated_duration: 'Duration estimated',
  unclear_category: 'Check category',
  ambiguous_name: 'Check name',
  clamped_price: 'Price capped',
  clamped_duration: 'Duration capped',
  price_range_used_low: 'Range (low price used)',
  needs_confirmation: 'Confirm details',
};

export function isValidSalonIdParam(salonId: string): boolean {
  return /^[a-zA-Z0-9_-]{3,80}$/.test(salonId);
}
