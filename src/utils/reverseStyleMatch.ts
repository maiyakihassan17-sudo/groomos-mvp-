import { z } from 'zod';

export const REVERSE_STYLE_REQUEST_SCHEMA = z
  .object({
    imageBase64: z.string().trim().max(5_600_000).optional(),
    mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
    styleNotes: z.string().trim().max(400).optional(),
    referenceUrl: z
      .string()
      .trim()
      .max(300)
      .optional()
      .refine(
        (val) => {
          if (!val) return true;
          try {
            const u = new URL(val);
            return u.protocol === 'https:';
          } catch {
            return false;
          }
        },
        { message: 'Enter a valid https:// Instagram, TikTok, or Pinterest link.' }
      ),
    gender: z.enum(['women', 'men']).default('women'),
    city: z.enum(['Abuja', 'Lagos', 'Port Harcourt']).default('Abuja'),
  })
  .superRefine((val, ctx) => {
    const hasImg = Boolean(val.imageBase64 && val.imageBase64.length >= 32);
    const hasNotes = Boolean(val.styleNotes && val.styleNotes.length >= 3);
    const hasUrl = Boolean(val.referenceUrl && val.referenceUrl.length >= 8);
    if (!hasImg && !hasNotes && !hasUrl) {
      ctx.addIssue({
        code: 'custom',
        message: 'Upload a hairstyle screenshot or describe the look you want.',
        path: ['styleNotes'],
      });
    }
  });

export type ReverseStyleRequest = z.infer<typeof REVERSE_STYLE_REQUEST_SCHEMA>;

export const REVERSE_STYLE_MODEL_OUTPUT_SCHEMA = z.object({
  styleName: z.string().trim().min(2).max(80),
  styleTag: z.string().trim().min(2).max(80),
  shopCategory: z.enum([
    'Human Hair Wigs',
    'Braids & Attachments',
    'Edge & Hair Care',
    "Men's Fade & Beard Gear",
  ]),
  installDurationMin: z.number().int().min(15).max(480),
  packsNeeded: z.number().int().min(0).max(12),
  extensionSuggestion: z.string().trim().max(120),
  estimatedBasePriceNgn: z.number().int().min(1000).max(500000),
  estimatedExtensionsNgn: z.number().int().min(0).max(300000),
  estimatedWashPrepNgn: z.number().int().min(0).max(50000),
  hairlineNote: z.string().trim().max(220),
  askYourStylist: z.string().trim().max(220),
});

export type ReverseStyleModelOutput = z.infer<typeof REVERSE_STYLE_MODEL_OUTPUT_SCHEMA>;

export const REVERSE_STYLE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    styleName: { type: 'string' },
    styleTag: {
      type: 'string',
      description:
        'Closest matching studio style tag from: Waist-Length Boho Knotless, 13x4 Bone Straight Bob Wig, Sleek All-Back Cornrows, Low Taper Fade + Sponge Curls, High Skin Fade + Full Beard Sculpt, Neat Dreadlock Retwist.',
    },
    shopCategory: {
      type: 'string',
      enum: [
        'Human Hair Wigs',
        'Braids & Attachments',
        'Edge & Hair Care',
        "Men's Fade & Beard Gear",
      ],
    },
    installDurationMin: { type: 'integer' },
    packsNeeded: { type: 'integer' },
    extensionSuggestion: { type: 'string' },
    estimatedBasePriceNgn: { type: 'integer' },
    estimatedExtensionsNgn: { type: 'integer' },
    estimatedWashPrepNgn: { type: 'integer' },
    hairlineNote: { type: 'string' },
    askYourStylist: { type: 'string' },
  },
  required: [
    'styleName',
    'styleTag',
    'shopCategory',
    'installDurationMin',
    'packsNeeded',
    'extensionSuggestion',
    'estimatedBasePriceNgn',
    'estimatedExtensionsNgn',
    'estimatedWashPrepNgn',
    'hairlineNote',
    'askYourStylist',
  ],
} as const;

export const REVERSE_STYLE_SYSTEM_PROMPT = `You are GroomOS Reverse Style Match — an expert Nigerian hairstylist and barber estimator.
Given a hairstyle screenshot (or description), identify the exact look and return honest all-in Nigerian studio prep details so the client avoids hidden fees and "what I ordered vs. what I got" surprises.
Rules:
1. Map styleTag to the closest core service tag: "Waist-Length Boho Knotless", "13x4 Bone Straight Bob Wig", "Sleek All-Back Cornrows", "Low Taper Fade + Sponge Curls", "High Skin Fade + Full Beard Sculpt", or "Neat Dreadlock Retwist".
2. Specify realistic packsNeeded (0 for haircuts/wig installs/loc retwist; 1-6 for braids/cornrows) and suggest common Nigerian brands like Darling or X-Pression Pre-Stretched when packs > 0.
3. Give honest Naira (integer NGN) estimates for base install, hair extensions (0 if none needed), and wash/prep in the requested Nigerian city.
4. Give concise hairlineNote (tension/edge protection warning) and askYourStylist (exact parting/guard instruction).
5. Return strictly JSON matching the schema with no markdown fences.`;

export function buildReverseStyleBreakdown(parsed: ReverseStyleModelOutput) {
  const safeBase = Math.max(1000, Math.round(parsed.estimatedBasePriceNgn));
  const safeExt = Math.max(0, Math.round(parsed.estimatedExtensionsNgn));
  const safeWash = Math.max(0, Math.round(parsed.estimatedWashPrepNgn));
  const totalAllInNgn = safeBase + safeExt + safeWash;
  const deposit30PctNgn = Math.round((totalAllInNgn * 0.3) / 500) * 500;
  return {
    baseInstallNgn: safeBase,
    extensionsNgn: safeExt,
    washPrepNgn: safeWash,
    totalAllInNgn,
    deposit30PctNgn,
  };
}
