import type {
  CustomerPreferencesRecord,
  FaceAnalysisResult,
  FaceShape,
  Gender,
  GroomingLane,
  GuestFaceShapeDraft,
  ScanErrorKind,
  StyleRecommendation,
} from '../types/groomos.ts';
import {
  filterAndBackfillStylesForLane,
  genderToLane,
  laneToHairContext,
} from './groomingLane.ts';
import { formatDurationLabel, formatNaira } from './formatters.ts';

export const FACE_SHAPE_AUTO_SAVE_THRESHOLD = 0.8;

const GUEST_IDB_NAME = 'groomos_guest_db_v1';
const GUEST_IDB_STORE = 'face_shape_drafts';
const GUEST_IDB_KEY = 'latest';
const GUEST_LS_FALLBACK_KEY = 'groomos_guest_face_shape_fallback_v1';

/**
 * Normalizes either a 0..1 confidence ratio (e.g., 0.86) or a 0..100 percentage (e.g., 86)
 * into a clamped 0..1 decimal rounded to 3 places.
 */
export function normalizeConfidenceRatio(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const ratio = num > 1 ? num / 100 : num;
  return Math.max(0, Math.min(1, Math.round(ratio * 1000) / 1000));
}

export function ratioToConfidencePct(ratio: number): number {
  const safe = normalizeConfidenceRatio(ratio);
  return Math.max(0, Math.min(100, Math.round(safe * 100)));
}

export function shouldAutoRegisterFaceShape(params: {
  confidenceRatio: number;
  framingOk: boolean;
}): boolean {
  return params.framingOk === true && normalizeConfidenceRatio(params.confidenceRatio) >= FACE_SHAPE_AUTO_SAVE_THRESHOLD;
}

export function buildRetakePrompt(reason?: string | null): string {
  const cleaned = typeof reason === 'string' ? reason.trim() : '';
  if (cleaned.length >= 10 && cleaned.length <= 160 && !/[<>{}]/.test(cleaned)) {
    return cleaned;
  }
  return 'Move to brighter light and center your face inside the frame, then try again.';
}

export function classifyScanErrorKind(status: number, code?: string): ScanErrorKind {
  const c = (code || '').toUpperCase();
  if (c === 'QUOTA_EXHAUSTED' || c === 'DAILY_QUOTA_EXCEEDED' || c === 'AI_QUOTA_LIMITED') {
    return 'quota_exceeded';
  }
  if (status === 429 || c === 'RATE_LIMITED') return 'rate_limited';
  if (status === 504 || c === 'AI_TIMEOUT' || c === 'TIMEOUT') return 'timeout';
  if (status === 503 || c === 'AI_UNAVAILABLE' || c === 'SERVICE_UNAVAILABLE') return 'unavailable';
  if (c === 'LOW_CONFIDENCE') return 'low_confidence';
  if (c === 'FRAMING_FAILED' || c === 'NO_FACE_DETECTED') return 'framing_failed';
  if (status === 400 || status === 413 || c === 'INVALID_IMAGE' || c === 'PAYLOAD_TOO_LARGE') {
    return 'invalid_image';
  }
  if (c === 'MALFORMED_JSON' || c === 'NON_JSON_RESPONSE' || c === 'MALFORMED_AI_JSON') {
    return 'malformed_response';
  }
  if (status === 0 || c === 'NETWORK_ERROR') return 'network';
  return 'unknown';
}

export function mergeFaceShapeIntoPreferences(
  existing: CustomerPreferencesRecord | null | undefined,
  update: {
    faceShape: FaceShape;
    confidenceRatio: number;
    source: 'gemini' | 'manual';
    lastScannedAt: string;
    defaultCity?: string;
    defaultDistrict?: CustomerPreferencesRecord['district'];
    hairContext?: Gender;
    groomingLane?: GroomingLane;
  }
): CustomerPreferencesRecord {
  const resolvedLane =
    update.groomingLane ??
    existing?.groomingLane ??
    (update.hairContext ? genderToLane(update.hairContext) : undefined);

  const base: CustomerPreferencesRecord = existing ?? {
    hairContext: resolvedLane ? laneToHairContext(resolvedLane) : update.hairContext ?? 'unisex',
    groomingLane: resolvedLane,
    budgetTier: 'mid',
    touchupIntervalDays: 21,
    touchupRemindersEnabled: true,
    city: update.defaultCity || 'Abuja',
    district: update.defaultDistrict || 'Wuse II',
    locationConsent: false,
  };

  return {
    ...base,
    groomingLane: resolvedLane ?? base.groomingLane,
    hairContext: resolvedLane ? laneToHairContext(resolvedLane) : base.hairContext,
    faceShape: update.faceShape,
    faceConfidence: normalizeConfidenceRatio(update.confidenceRatio),
    faceShapeSource: update.source,
    lastScannedAt: update.lastScannedAt,
  };
}

/**
 * Ensures the 3-card style deck always contains 3 distinct face-shape-matched styles
 * strictly filtered to the active grooming lane (no women's styles on masculine scans or vice versa).
 */
export function buildThreeCardStyleDeck(
  analysis: FaceAnalysisResult,
  gender: Gender,
  laneOverride?: GroomingLane
): StyleRecommendation[] {
  const activeLane: GroomingLane = laneOverride ?? analysis.groomingLane ?? genderToLane(gender);
  const baseList = Array.isArray(analysis.recommendations) ? analysis.recommendations : [];
  const filtered = filterAndBackfillStylesForLane(
    baseList.map((r) => ({
      name: r.name,
      whyItFits: r.reason,
      priceNgn: r.priceNgn,
      durationLabel: formatDurationLabel(r.durationLabel),
      styleTag: r.styleTag,
      shopCategory: r.shopCategory,
    })),
    analysis.faceShape,
    activeLane
  );
  return filtered.map((item, idx) => ({
    ...item,
    priceLabel: item.priceLabel || formatNaira(item.priceNgn),
    matchScoreNote:
      idx === 0 || (item.matchScoreNote && item.matchScoreNote.includes('Bonus'))
        ? item.matchScoreNote
        : `${item.matchScoreNote || `${analysis.faceShape}`} · Bonus ${idx}`,
  }));
}

const STYLE_PREVIEW_IMAGES = {
  boho: '/src/assets/images/preset_waist_boho_knotless_1797479639945.jpg',
  bob: '/src/assets/images/preset_sleek_bob_wig_1797479640771.jpg',
  taper: '/src/assets/images/preset_low_taper_curls_1797479626440.jpg',
  skinFade: '/src/assets/images/preset_high_skin_fade_1797479625339.jpg',
} as const;

export function resolveStylePreviewImage(styleTagOrName: string, gender: Gender): string {
  const key = (styleTagOrName || '').toLowerCase();
  if (key.includes('bob') || key.includes('wig') || key.includes('straight') || key.includes('frontal')) {
    return STYLE_PREVIEW_IMAGES.bob;
  }
  if (key.includes('boho') || key.includes('knotless') || key.includes('braid') || key.includes('cornrow') || key.includes('twist')) {
    return STYLE_PREVIEW_IMAGES.boho;
  }
  if (key.includes('skin') || key.includes('beard') || key.includes('razor') || key.includes('high')) {
    return STYLE_PREVIEW_IMAGES.skinFade;
  }
  if (key.includes('taper') || key.includes('sponge') || key.includes('curl') || key.includes('loc') || key.includes('dread')) {
    return STYLE_PREVIEW_IMAGES.taper;
  }
  return gender === 'women' ? STYLE_PREVIEW_IMAGES.boho : STYLE_PREVIEW_IMAGES.taper;
}

export function getDefaultHairGoalForGender(gender: Gender): 'Protective/Long' | 'Sharp/Executive' {
  return gender === 'women' ? 'Protective/Long' : 'Sharp/Executive';
}

// --- IndexedDB Guest Draft Store (pre-auth persistence with localStorage fallback) ---

function openGuestDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(GUEST_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(GUEST_IDB_STORE)) {
          db.createObjectStore(GUEST_IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveGuestFaceShapeDraft(draft: GuestFaceShapeDraft): Promise<boolean> {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(GUEST_LS_FALLBACK_KEY, JSON.stringify(draft));
    }
  } catch {
    // Ignore storage quota errors
  }

  const db = await openGuestDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(GUEST_IDB_STORE, 'readwrite');
      const store = tx.objectStore(GUEST_IDB_STORE);
      store.put(draft, GUEST_IDB_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function loadGuestFaceShapeDraft(): Promise<GuestFaceShapeDraft | null> {
  const db = await openGuestDb();
  if (db) {
    const idbResult = await new Promise<GuestFaceShapeDraft | null>((resolve) => {
      try {
        const tx = db.transaction(GUEST_IDB_STORE, 'readonly');
        const store = tx.objectStore(GUEST_IDB_STORE);
        const req = store.get(GUEST_IDB_KEY);
        req.onsuccess = () => {
          db.close();
          const val = req.result as GuestFaceShapeDraft | undefined;
          resolve(val && val.faceShape ? val : null);
        };
        req.onerror = () => {
          db.close();
          resolve(null);
        };
      } catch {
        db.close();
        resolve(null);
      }
    });
    if (idbResult) return idbResult;
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(GUEST_LS_FALLBACK_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as GuestFaceShapeDraft;
        if (parsed && parsed.faceShape) return parsed;
      }
    }
  } catch {
    // Ignore parse/storage errors
  }
  return null;
}

export async function clearGuestFaceShapeDraft(): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(GUEST_LS_FALLBACK_KEY);
    }
  } catch {
    // Ignore
  }
  const db = await openGuestDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(GUEST_IDB_STORE, 'readwrite');
      tx.objectStore(GUEST_IDB_STORE).delete(GUEST_IDB_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
