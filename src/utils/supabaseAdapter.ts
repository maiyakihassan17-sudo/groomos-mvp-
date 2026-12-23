import type {
  SalonPartnerDraft,
  StudioReview,
} from '../types/groomos.ts';

export interface SupabaseAdapterStatus {
  mode: 'supabase' | 'memory';
  configured: boolean;
  urlHost: string | null;
}

interface SupabaseConfig {
  url: string;
  serviceRoleKey: string;
}

function getConfig(): SupabaseConfig | null {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceRoleKey) return null;
  if (!/^https:\/\//i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)/i.test(url)) {
    return null;
  }
  return { url, serviceRoleKey };
}

export function getSupabaseAdapterStatus(): SupabaseAdapterStatus {
  const cfg = getConfig();
  if (!cfg) {
    return { mode: 'memory', configured: false, urlHost: null };
  }
  try {
    return { mode: 'supabase', configured: true, urlHost: new URL(cfg.url).host };
  } catch {
    return { mode: 'memory', configured: false, urlHost: null };
  }
}

async function restRequest(
  pathWithQuery: string,
  init: RequestInit = {}
): Promise<Response | null> {
  const cfg = getConfig();
  if (!cfg) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`${cfg.url}/rest/v1/${pathWithQuery}`, {
      ...init,
      signal: controller.signal,
      headers: {
        apikey: cfg.serviceRoleKey,
        Authorization: `Bearer ${cfg.serviceRoleKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
        ...(init.headers || {}),
      },
    });
    return res;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Best-effort sync of a SalonPartnerDraft into Supabase `public.salon_partners`.
 * Always returns gracefully so preview deployments stay live with in-memory fallback.
 */
export async function syncPartnerToSupabase(
  partner: SalonPartnerDraft
): Promise<boolean> {
  if (!partner.id) return false;
  const res = await restRequest('salon_partners?on_conflict=id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({
      id: partner.id,
      studio_name: partner.studioName,
      cac_note: partner.cacNote || null,
      contact_phone_e164: partner.contactPhoneE164,
      whatsapp_phone_e164: partner.whatsappPhoneE164,
      category: partner.category,
      city: partner.city,
      district: partner.district,
      address_landmark: partner.addressLandmark,
      lat: partner.lat,
      lng: partner.lng,
      opening_hours: partner.openingHours,
      cancellation_policy: partner.cancellationPolicy,
      payout_bank_name: partner.payoutBankName || null,
      payout_account_last4: partner.payoutAccountLast4 || null,
      payout_status: partner.payoutStatus,
      verification_status: partner.verificationStatus,
      is_active: partner.isActive,
    }),
  });
  return Boolean(res && res.ok);
}

/**
 * Best-effort fetch of public verified partners from Supabase.
 * Returns null if unconfigured or unreachable, letting caller keep in-memory records.
 */
export async function fetchVerifiedPartnersFromSupabase(): Promise<
  Array<Record<string, unknown>> | null
> {
  const res = await restRequest(
    'salon_partners?verification_status=eq.verified&is_active=eq.true&select=*'
  );
  if (!res || !res.ok) return null;
  try {
    const data = await res.json();
    return Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

/**
 * Best-effort insert of a verified studio review if a `studio_reviews` table exists.
 */
export async function syncReviewToSupabase(review: StudioReview): Promise<boolean> {
  const res = await restRequest('studio_reviews', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      id: review.id,
      salon_id: review.shopId,
      author_name: review.authorName,
      rating: review.rating,
      style_tag: review.styleTag,
      comment: review.comment,
      before_note: review.beforeNote || null,
      after_note: review.afterNote || null,
      verified_booking: review.verifiedBooking,
      created_at: review.createdAtIso,
    }),
  });
  return Boolean(res && res.ok);
}
