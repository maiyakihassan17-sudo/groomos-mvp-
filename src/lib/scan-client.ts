import { apiFetch } from '../utils/apiClient.ts';

export type FaceShape =
  | 'oval'
  | 'round'
  | 'square'
  | 'diamond'
  | 'heart'
  | 'oblong';

export interface ScanSuccess {
  ok: true;
  face_shape: FaceShape;
  effective_shape: FaceShape;
  confidence: number; // 0..1 normalized decimal
  auto_committed: boolean;
  saved_to_profile: boolean;
  quality_flags: string[];
  proportion_summary: string;
  recommended_style_tags: string[];
  // Optional rich studio fields when returned by /api/scan
  last_scanned_at?: string;
  subject_presentation?: 'masculine' | 'feminine' | 'ambiguous';
  presentation_confidence?: number;
  facial_hair_detected?: boolean;
  grooming_lane?: 'masculine' | 'feminine' | 'unisex';
  recommended_styles?: Array<{
    name: string;
    whyItFits: string;
    estimatedPriceNGN: number;
    durationLabel: string;
    mapFilterTag: string;
    shopCategory:
      | 'Human Hair Wigs'
      | 'Braids & Attachments'
      | 'Edge & Hair Care'
      | "Men's Fade & Beard Gear";
  }>;
}

export interface ScanFailure {
  ok: false;
  code: string;
  message: string;
  status: number;
  quality_flags?: string[];
}

export interface GuestScanDraft {
  face_shape: FaceShape;
  confidence: number;
  grooming_lane?: 'masculine' | 'feminine' | 'unisex';
  updated_at: string;
}

export const GUEST_DRAFT_KEY = 'groomos_guest_scan_draft_v1';

/**
 * Re-encodes via canvas to strip EXIF metadata and cap payload size (~768px max edge).
 */
export async function prepareImageBase64(
  file: File,
  maxEdge = 768
): Promise<{ base64: string; mime: 'image/jpeg' | 'image/webp' }> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('CANVAS_UNAVAILABLE');
    }
    ctx.drawImage(bitmap, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const commaIdx = dataUrl.indexOf(',');
    return {
      base64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
      mime: 'image/jpeg',
    };
  } finally {
    bitmap.close();
  }
}

/**
 * Safe text-first JSON parser so HTML 404/502 pages never trigger
 * `Unexpected token 'T', "The page c"... is not valid JSON`.
 */
export async function parseJsonSafely<T>(res: Response): Promise<T | null> {
  const raw = await res.text();
  if (!raw) return null;
  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json') && raw.trim().startsWith('<')) {
    return null;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function readGuestScanDraft(): GuestScanDraft | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(GUEST_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GuestScanDraft>;
    if (
      parsed &&
      typeof parsed.face_shape === 'string' &&
      typeof parsed.confidence === 'number' &&
      typeof parsed.updated_at === 'string'
    ) {
      return parsed as GuestScanDraft;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Non-destructive guest draft persistence (never overwrites a higher-confidence scan).
 */
export function persistGuestScanDraft(params: {
  face_shape: FaceShape;
  confidence: number;
  nowIso?: string;
}): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    const existing = readGuestScanDraft();
    if (existing && params.confidence < existing.confidence) {
      return false;
    }
    localStorage.setItem(
      GUEST_DRAFT_KEY,
      JSON.stringify({
        face_shape: params.face_shape,
        confidence: params.confidence,
        updated_at: params.nowIso ?? new Date().toISOString(),
      })
    );
    return true;
  } catch {
    // Ignore storage quota errors in private browsing
    return false;
  }
}

export function clearGuestScanDraft(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(GUEST_DRAFT_KEY);
  } catch {
    // Ignore
  }
}

export async function runPortraitScan(params: {
  file?: File;
  preparedBase64?: string;
  preparedMime?: 'image/jpeg' | 'image/webp';
  hairContext: 'men' | 'women' | 'unisex';
  groomingLane?: 'masculine' | 'feminine' | 'unisex';
  explicitLaneOverride?: 'masculine' | 'feminine' | 'unisex';
  manualOverrideShape?: FaceShape;
  guestId?: string;
  signal?: AbortSignal;
}): Promise<ScanSuccess | ScanFailure> {
  let prepared: { base64: string; mime: 'image/jpeg' | 'image/webp' };
  if (params.preparedBase64) {
    prepared = {
      base64: params.preparedBase64,
      mime: params.preparedMime ?? 'image/jpeg',
    };
  } else if (params.file) {
    try {
      prepared = await prepareImageBase64(params.file);
    } catch {
      return {
        ok: false,
        code: 'IMAGE_PREP_FAILED',
        message: 'Could not process that photo. Try another portrait.',
        status: 400,
      };
    }
  } else {
    return {
      ok: false,
      code: 'INVALID_IMAGE',
      message: 'Please provide a clear portrait photo.',
      status: 400,
    };
  }

  let res: Response;
  try {
    res = await apiFetch('/api/scan', {
      method: 'POST',
      signal: params.signal,
      body: JSON.stringify({
        image_base64: prepared.base64,
        image_mime: prepared.mime,
        hair_context: params.hairContext,
        grooming_lane: params.groomingLane,
        explicit_lane_override: params.explicitLaneOverride,
        manual_override_shape: params.manualOverrideShape,
        guest_id: params.guestId,
      }),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        ok: false,
        code: 'SCAN_CANCELLED',
        message: 'Scan cancelled.',
        status: 499,
      };
    }
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      message: 'Connection interrupted. Check your signal and retry.',
      status: 0,
    };
  }

  const parsed = await parseJsonSafely<
    | ScanSuccess
    | {
        ok?: false;
        code?: string;
        error?: string;
        message?: string;
        retakePrompt?: string;
        quality_flags?: string[];
      }
  >(res);

  if (!res.ok || !parsed || !('ok' in parsed) || !parsed.ok) {
    const rawCode =
      parsed && 'code' in parsed && typeof parsed.code === 'string'
        ? parsed.code
        : parsed && 'error' in parsed && typeof parsed.error === 'string'
        ? parsed.error
        : 'BAD_GATEWAY_RESPONSE';
    const rawMsg =
      parsed && 'message' in parsed && typeof parsed.message === 'string'
        ? parsed.message
        : parsed && 'retakePrompt' in parsed && typeof parsed.retakePrompt === 'string'
        ? parsed.retakePrompt
        : parsed && 'error' in parsed && typeof parsed.error === 'string'
        ? parsed.error
        : 'Scan service returned an unexpected response. Please retry.';
    return {
      ok: false,
      code: rawCode,
      message: rawMsg,
      status: res.status,
      quality_flags:
        parsed && 'quality_flags' in parsed && Array.isArray(parsed.quality_flags)
          ? parsed.quality_flags
          : undefined,
    };
  }

  // Normalize confidence defensively to 0..1 decimal
  const normalizedConfidence =
    parsed.confidence > 1 ? Math.min(1, parsed.confidence / 100) : Math.max(0, parsed.confidence);
  const normalized: ScanSuccess = {
    ...parsed,
    confidence: normalizedConfidence,
  };

  if (normalized.auto_committed && !normalized.saved_to_profile) {
    persistGuestScanDraft({
      face_shape: normalized.face_shape,
      confidence: normalized.confidence,
    });
  }

  return normalized;
}
