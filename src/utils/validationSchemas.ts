// Shared client & server Zod schemas + Nigerian service presets + partner catalog serializers.
// Node 22 strip-only TypeScript ESM compatible: import type + explicit .ts extensions + no enums.

import { z } from 'zod';
import type {
  CatalogServiceItem,
  SalonOpeningHours,
  SalonPartnerDraft,
  ShopLocation,
  WeekDay,
} from '../types/groomos.ts';

export const E164_REGEX = /^\+[1-9][0-9]{7,14}$/;
export const HANDLE_REGEX = /^[a-z0-9_]{3,24}$/;
export const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export const ABUJA_DISTRICTS = ['Wuse II', 'Maitama', 'Gwarinpa', 'Utako', 'Garki'] as const;

export const DISTRICT_COORDS: Record<string, { lat: number; lng: number; mapX: number; mapY: number }> = {
  'Wuse II': { lat: 9.0765, lng: 7.4765, mapX: 48, mapY: 42 },
  Maitama: { lat: 9.0882, lng: 7.4934, mapX: 63, mapY: 28 },
  Utako: { lat: 9.0697, lng: 7.4452, mapX: 30, mapY: 54 },
  Garki: { lat: 9.0332, lng: 7.4898, mapX: 56, mapY: 72 },
  Gwarinpa: { lat: 9.1105, lng: 7.4106, mapX: 18, mapY: 22 },
  'Lekki Phase 1': { lat: 6.4474, lng: 3.4723, mapX: 74, mapY: 72 },
  'Victoria Island': { lat: 6.4281, lng: 3.4219, mapX: 50, mapY: 84 },
  'Ikeja GRA': { lat: 6.5833, lng: 3.3562, mapX: 24, mapY: 20 },
  'GRA Phase 2': { lat: 4.8242, lng: 7.0025, mapX: 34, mapY: 42 },
  'Old GRA': { lat: 4.7825, lng: 7.0155, mapX: 52, mapY: 78 },
};

export const WEEK_DAYS: WeekDay[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export function createDefaultOpeningHours(): SalonOpeningHours {
  return {
    mon: { open: '09:00', close: '20:00', closed: false },
    tue: { open: '09:00', close: '20:00', closed: false },
    wed: { open: '09:00', close: '20:00', closed: false },
    thu: { open: '09:00', close: '20:00', closed: false },
    fri: { open: '09:00', close: '21:00', closed: false },
    sat: { open: '09:00', close: '21:00', closed: false },
    sun: { open: '12:00', close: '19:00', closed: false },
  };
}

export function nairaToKobo(naira: number): number {
  if (!Number.isFinite(naira) || naira < 0) return 0;
  return Math.round(naira * 100);
}

export function koboToNaira(kobo: number): number {
  if (!Number.isFinite(kobo) || kobo < 0) return 0;
  return Math.round(kobo / 100);
}

export function computeDepositKobo(priceKobo: number, depositBps: number): number {
  const safePrice = Math.max(0, Math.round(priceKobo));
  const safeBps = Math.max(0, Math.min(10000, Math.round(depositBps)));
  return Math.round((safePrice * safeBps) / 10000);
}

export function slugifyStyleTag(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 40);
}

export function normalizeStyleTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of tags) {
    const slug = slugifyStyleTag(tag);
    if (slug && !seen.has(slug)) {
      seen.add(slug);
      out.push(slug);
    }
    if (out.length >= 8) break;
  }
  return out;
}

export function normalizeNigerianPhoneToE164(raw: string): string {
  const cleaned = raw.replace(/[\s\-()]/g, '');
  if (E164_REGEX.test(cleaned)) return cleaned;
  if (/^0[789][01]\d{8}$/.test(cleaned)) {
    return `+234${cleaned.slice(1)}`;
  }
  if (/^234[789][01]\d{8}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  return cleaned;
}

export const openingHoursDaySchema = z
  .object({
    open: z.string().regex(TIME_HHMM_REGEX, 'Use HH:mm format (e.g. 09:00)'),
    close: z.string().regex(TIME_HHMM_REGEX, 'Use HH:mm format (e.g. 20:00)'),
    closed: z.boolean(),
  })
  .superRefine((val, ctx) => {
    if (!val.closed && val.close <= val.open) {
      ctx.addIssue({
        code: 'custom',
        message: 'Closing time must be after opening time',
        path: ['close'],
      });
    }
  });

export const openingHoursSchema = z.object({
  mon: openingHoursDaySchema,
  tue: openingHoursDaySchema,
  wed: openingHoursDaySchema,
  thu: openingHoursDaySchema,
  fri: openingHoursDaySchema,
  sat: openingHoursDaySchema,
  sun: openingHoursDaySchema,
});

export const customerOnboardingSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your full name').max(80),
    displayHandle: z
      .string()
      .trim()
      .toLowerCase()
      .regex(HANDLE_REGEX, 'Handle must be 3–24 lowercase letters, numbers, or underscores'),
    phoneE164: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ? normalizeNigerianPhoneToE164(v) : undefined))
      .refine((v) => !v || E164_REGEX.test(v), 'Enter a valid phone number (e.g. +2348031234567)'),
    email: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ? v.toLowerCase() : undefined))
      .refine((v) => !v || z.string().email().safeParse(v).success, 'Enter a valid email address'),
    avatarUrl: z.string().trim().max(300).optional(),
    hairContext: z.enum(['men', 'women', 'unisex']),
    groomingLane: z.enum(['masculine', 'feminine', 'unisex']).optional(),
    hairTexture: z.string().trim().max(40).optional(),
    budgetTier: z.enum(['value', 'mid', 'premium']),
    touchupIntervalDays: z
      .number()
      .int()
      .min(7, 'Reminder interval must be at least 7 days')
      .max(90, 'Reminder interval cannot exceed 90 days')
      .nullable(),
    touchupRemindersEnabled: z.boolean(),
    city: z.string().trim().min(2).max(40).default('Abuja'),
    district: z.enum(ABUJA_DISTRICTS),
    locationConsent: z.boolean(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .superRefine((val, ctx) => {
    if (!val.phoneE164 && !val.email) {
      ctx.addIssue({
        code: 'custom',
        message: 'Add at least a phone number or email address',
        path: ['phoneE164'],
      });
    }
    if (!val.locationConsent && (val.lat !== undefined || val.lng !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        message: 'GPS coordinates require explicit location consent',
        path: ['locationConsent'],
      });
    }
  });

export const salonChairSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1, 'Chair label required').max(50),
  stylistName: z.string().trim().max(60).default(''),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(500),
});

export const serviceCatalogItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  name: z.string().trim().min(2, 'Service name must be at least 2 characters').max(80),
  category: z.string().trim().min(2, 'Choose a category').max(40),
  styleTags: z
    .array(z.string().trim().min(1).max(40))
    .max(8, 'Keep up to 8 style tags per service')
    .transform((tags) => normalizeStyleTags(tags)),
  durationMinutes: z
    .number()
    .int()
    .min(10, 'Duration must be at least 10 min')
    .max(480, 'Duration cannot exceed 480 min (8 hr)'),
  priceKobo: z.number().int().min(0, 'Price must be ₦0 or higher'),
  depositBps: z.number().int().min(0).max(10000),
  walkInAllowed: z.boolean(),
  chairId: z.string().trim().max(64).nullable().optional(),
  aftercareNote: z.string().trim().max(160).optional(),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(1000),
});

export const salonPartnerOnboardingSchema = z
  .object({
    id: z.string().trim().max(64).optional(),
    studioName: z.string().trim().min(2, 'Enter your studio name').max(100),
    cacNote: z.string().trim().max(80).optional(),
    contactPhoneE164: z
      .string()
      .trim()
      .transform((v) => normalizeNigerianPhoneToE164(v))
      .refine((v) => E164_REGEX.test(v), 'Enter a valid studio phone (e.g. +2348031234567)'),
    whatsappPhoneE164: z
      .string()
      .trim()
      .transform((v) => normalizeNigerianPhoneToE164(v))
      .refine((v) => E164_REGEX.test(v), 'Enter a valid WhatsApp number (e.g. +2348031234567)'),
    category: z.enum(['men', 'women', 'unisex']),
    city: z.string().trim().min(2).max(40).default('Abuja'),
    district: z.enum(ABUJA_DISTRICTS),
    addressLandmark: z.string().trim().min(4, 'Add street address or landmark').max(160),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    openingHours: openingHoursSchema,
    cancellationPolicy: z.string().trim().min(10).max(280),
    payoutBankName: z.string().trim().max(60).optional(),
    payoutAccountLast4: z
      .string()
      .trim()
      .optional()
      .refine((v) => !v || /^\d{4}$/.test(v), 'Use the last 4 digits only'),
    payoutStatus: z.enum(['payout_pending', 'active', 'hold']).default('payout_pending'),
    // Owners may request draft or pending_review — server always blocks self-verify
    verificationStatus: z.enum(['draft', 'pending_review', 'verified', 'suspended']).default('draft'),
    isActive: z.boolean().default(true),
    chairs: z.array(salonChairSchema).max(30),
    services: z.array(serviceCatalogItemSchema).max(80),
  })
  .superRefine((val, ctx) => {
    if (val.lat === 0 && val.lng === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Set a valid studio map pin (0, 0 is not allowed)',
        path: ['lat'],
      });
    }
    if (val.verificationStatus === 'pending_review') {
      const activeChairs = val.chairs.filter((c) => c.isActive);
      const activeServices = val.services.filter((s) => s.isActive);
      if (activeChairs.length < 1) {
        ctx.addIssue({
          code: 'custom',
          message: 'Add at least 1 active chair before submitting for review',
          path: ['chairs'],
        });
      }
      if (activeServices.length < 1) {
        ctx.addIssue({
          code: 'custom',
          message: 'Add at least 1 active service before submitting for review',
          path: ['services'],
        });
      }
    }
  });

export const serviceUpsertRequestSchema = z.object({
  salonId: z.string().trim().min(1).max(64),
  services: z.array(serviceCatalogItemSchema).min(1).max(80),
});

export const bookingTransitionSchema = z.object({
  status: z.enum(['pending_payment', 'confirmed', 'seated', 'completed', 'cancelled', 'no_show']),
});

export function coerceOwnerVerificationStatus(
  requested: SalonPartnerDraft['verificationStatus']
): 'draft' | 'pending_review' {
  // Owners can NEVER self-approve verified status.
  return requested === 'pending_review' ? 'pending_review' : 'draft';
}

export function formatVerificationBadgeLabel(status: SalonPartnerDraft['verificationStatus']): string {
  switch (status) {
    case 'verified':
      return 'Verified';
    case 'pending_review':
      return 'Pending Review';
    case 'suspended':
      return 'Suspended';
    default:
      return 'Draft';
  }
}

export function formatPayoutBadgeLabel(status: SalonPartnerDraft['payoutStatus']): string {
  switch (status) {
    case 'active':
      return 'Payout Active';
    case 'hold':
      return 'Payout Hold';
    default:
      return 'Payout Pending';
  }
}

export const NIGERIAN_SERVICE_PRESETS: ReadonlyArray<{
  key: string;
  label: string;
  audience: 'men' | 'women';
  item: Omit<CatalogServiceItem, 'id' | 'sortOrder' | 'depositKobo'>;
}> = [
  {
    key: 'taper-sponge',
    label: 'Low Taper Fade + Sponge Curls',
    audience: 'men',
    item: {
      name: 'Low Taper Fade + Sponge Curls',
      category: "Men's Cut",
      styleTags: ['low-taper-fade', 'sponge-curls', 'oval-face', 'men'],
      durationMinutes: 45,
      priceKobo: nairaToKobo(5500),
      depositBps: 3000,
      walkInAllowed: true,
      chairId: null,
      aftercareNote: 'Moisturize sponge curls lightly and wrap with silk durag at night.',
      isActive: true,
    },
  },
  {
    key: 'skin-fade-beard',
    label: 'High Skin Fade + Beard Sculpt',
    audience: 'men',
    item: {
      name: 'High Skin Fade + Beard Sculpt',
      category: "Men's Cut",
      styleTags: ['high-skin-fade', 'beard-sculpt', 'round-face', 'men'],
      durationMinutes: 50,
      priceKobo: nairaToKobo(7000),
      depositBps: 3000,
      walkInAllowed: true,
      chairId: null,
      aftercareNote: 'Book a quick razor line-up in 14 days to keep corners crisp.',
      isActive: true,
    },
  },
  {
    key: 'loc-retwist',
    label: 'Neat Dreadlock Retwist',
    audience: 'men',
    item: {
      name: 'Neat Dreadlock Retwist',
      category: 'Locs & Natural',
      styleTags: ['dreadlock-retwist', 'locs', 'protective', 'men'],
      durationMinutes: 90,
      priceKobo: nairaToKobo(12000),
      depositBps: 2500,
      walkInAllowed: false,
      chairId: null,
      aftercareNote: 'Mist scalp with rose water every 2 days and sleep in a satin cap.',
      isActive: true,
    },
  },
  {
    key: 'boho-knotless',
    label: 'Waist-Length Boho Knotless',
    audience: 'women',
    item: {
      name: 'Waist-Length Boho Knotless',
      category: 'Braids',
      styleTags: ['boho-knotless', 'waist-length', 'protective', 'women'],
      durationMinutes: 240,
      priceKobo: nairaToKobo(35000),
      depositBps: 3000,
      walkInAllowed: false,
      chairId: null,
      aftercareNote: 'Mousse curls every 4–5 days and wrap in an extra-long satin bonnet.',
      isActive: true,
    },
  },
  {
    key: 'bob-wig-install',
    label: '13x4 Bone Straight Bob Wig Install',
    audience: 'women',
    item: {
      name: '13x4 Bone Straight Bob Wig Install',
      category: 'Wig Install',
      styleTags: ['bone-straight-bob', 'hd-lace', 'wig-install', 'women'],
      durationMinutes: 120,
      priceKobo: nairaToKobo(25000),
      depositBps: 3000,
      walkInAllowed: false,
      chairId: null,
      aftercareNote: 'Tie down hairline with a silk melt band for 20 min before stepping out.',
      isActive: true,
    },
  },
  {
    key: 'all-back-cornrows',
    label: 'Sleek All-Back Cornrows',
    audience: 'women',
    item: {
      name: 'Sleek All-Back Cornrows',
      category: 'Braids',
      styleTags: ['all-back-cornrows', 'low-maintenance', 'women'],
      durationMinutes: 90,
      priceKobo: nairaToKobo(14000),
      depositBps: 2500,
      walkInAllowed: true,
      chairId: null,
      aftercareNote: 'Oil scalp parting twice weekly to keep edges hydrated in Harmattan.',
      isActive: true,
    },
  },
];

export function serializePartnerToShopLocation(partner: SalonPartnerDraft): ShopLocation | null {
  const activeServices = partner.services.filter((s) => s.isActive);
  if (activeServices.length === 0) return null;

  const districtMeta = DISTRICT_COORDS[partner.district] ?? DISTRICT_COORDS['Wuse II'];
  const minPriceNgn = Math.min(...activeServices.map((s) => koboToNaira(s.priceKobo)));
  const leadChair = partner.chairs.find((c) => c.isActive);
  const verifiedStyles = Array.from(
    new Set(
      activeServices.flatMap((s) => [s.name, ...s.styleTags.map((t) => t.replace(/-/g, ' '))])
    )
  ).slice(0, 10);

  return {
    id: partner.id || `partner-${slugifyStyleTag(partner.studioName)}`,
    name: partner.studioName,
    district: partner.district,
    category: partner.category === 'men' ? 'men' : 'women',
    distanceKm: 1.8,
    waitMinutes: 15,
    waitLabel: partner.chairs.some((c) => c.isActive) ? '15 min wait' : 'By appointment',
    openNow: true,
    rating: 4.9,
    reviewCount: 1,
    startingPriceNgn: minPriceNgn,
    featuredService: activeServices[0].name,
    verifiedStyles,
    lat: partner.lat,
    lng: partner.lng,
    geoPointWkt: partner.geoPointWkt || `POINT(${partner.lng.toFixed(6)} ${partner.lat.toFixed(6)})`,
    mapX: Math.min(88, Math.max(12, districtMeta.mapX + 4)),
    mapY: Math.min(86, Math.max(14, districtMeta.mapY + 4)),
    address: partner.addressLandmark,
    leadStylist: leadChair?.stylistName || 'Lead Stylist',
    phoneE164: partner.contactPhoneE164,
    whatsappE164: partner.whatsappPhoneE164,
    services: activeServices.map((s) => {
      const priceNgn = koboToNaira(s.priceKobo);
      const depositKobo =
        typeof s.depositKobo === 'number'
          ? s.depositKobo
          : computeDepositKobo(s.priceKobo, s.depositBps);
      return {
        id: s.id,
        name: s.name,
        durationMin: s.durationMinutes,
        priceNgn,
        depositNgn: koboToNaira(depositKobo),
        styleTag: s.styleTags[0] ? s.styleTags[0].replace(/-/g, ' ') : s.name,
      };
    }),
  };
}

export function extractZodFieldErrors(error: z.ZodError): Record<string, string> {
  const map: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || 'form';
    if (!map[key]) {
      map[key] = issue.message;
    }
  }
  return map;
}

const normalizedPhoneField = z
  .string()
  .trim()
  .transform((v) => normalizeNigerianPhoneToE164(v))
  .refine((v) => E164_REGEX.test(v), 'Enter a valid phone number (e.g. 08031234567 or +2348031234567)');

export const otpRequestSchema = z
  .object({
    channel: z.enum(['phone', 'email']),
    destination: z.string().trim().min(5, 'Enter your phone number or email address').max(254),
    roleIntent: z.enum(['customer', 'salon_owner']).default('customer'),
  })
  .superRefine((val, ctx) => {
    if (val.channel === 'phone') {
      const norm = normalizeNigerianPhoneToE164(val.destination);
      if (!E164_REGEX.test(norm)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Enter a valid Nigerian or international phone number.',
          path: ['destination'],
        });
      }
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.destination)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Enter a valid email address.',
        path: ['destination'],
      });
    }
  });

export const otpVerifySchema = z.object({
  challengeId: z.string().trim().min(4).max(120),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
  fullName: z.string().trim().max(80).optional(),
  roleIntent: z.enum(['customer', 'salon_owner']).default('customer'),
});

export const mergeGuestSchema = z.object({
  guestId: z.string().uuid('Valid guest ID is required'),
  roleIntent: z.enum(['customer', 'salon_owner', 'admin']).default('customer'),
  fullName: z.string().trim().max(80).optional(),
  displayHandle: z.string().trim().max(24).optional(),
  phoneE164: normalizedPhoneField.optional().or(z.literal('')).transform((v) => v || undefined),
  email: z.string().trim().email().max(254).optional().or(z.literal('')).transform((v) => v || undefined),
  city: z.string().trim().min(2).max(60).default('Abuja'),
  district: z.string().trim().min(2).max(60).optional(),
  hairContext: z.enum(['men', 'women', 'unisex']).default('women'),
  budgetTier: z.enum(['value', 'mid', 'premium']).default('mid'),
  touchupIntervalDays: z.number().int().min(7).max(90).nullable().optional(),
  locationConsent: z.boolean().default(false),
  draftSalon: z
    .object({
      studioName: z.string().trim().max(100).optional(),
      cacNote: z.string().trim().max(80).optional(),
      contactPhoneE164: z.string().trim().max(24).optional(),
      whatsappPhoneE164: z.string().trim().max(24).optional(),
      category: z.enum(['men', 'women', 'unisex']).optional(),
      city: z.string().trim().max(60).optional(),
      district: z.string().trim().max(60).optional(),
      addressLandmark: z.string().trim().max(180).optional(),
      lat: z.number().finite().min(-90).max(90).optional(),
      lng: z.number().finite().min(-180).max(180).optional(),
      openingHours: openingHoursSchema.optional(),
      cancellationPolicy: z.string().trim().max(300).optional(),
      payoutBankName: z.string().trim().max(60).optional(),
      payoutAccountLast4: z.string().trim().regex(/^\d{4}$/).optional().or(z.literal('')).transform((v) => v || undefined),
      chairs: z
        .array(
          z.object({
            id: z.string().trim().min(1).max(64),
            label: z.string().trim().min(1).max(50),
            stylistName: z.string().trim().max(60),
            isActive: z.boolean(),
            sortOrder: z.number().int().min(0),
          })
        )
        .max(20)
        .optional(),
      services: z
        .array(
          z.object({
            id: z.string().trim().min(1).max(64),
            name: z.string().trim().min(2).max(80),
            category: z.string().trim().min(2).max(40),
            styleTags: z.array(z.string().trim().max(40)).max(8).default([]),
            durationMinutes: z.number().int().min(10).max(480),
            priceKobo: z.number().int().min(0).max(100_000_000),
            depositBps: z.number().int().min(0).max(10000).default(3000),
            walkInAllowed: z.boolean().default(true),
            chairId: z.string().trim().max(64).nullable().optional(),
            aftercareNote: z.string().trim().max(200).optional(),
            isActive: z.boolean().default(true),
            sortOrder: z.number().int().min(0).default(0),
          })
        )
        .max(40)
        .optional(),
    })
    .nullable()
    .optional(),
});

