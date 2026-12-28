// Client-side session token holder (in-memory only, never localStorage) + text-first API helper.

let memorySessionToken: string | null = null;
let sessionPromise: Promise<string | null> | null = null;

export interface SafeJsonResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  errorCode?: string;
  errorMessage?: string;
  isJson: boolean;
}

export async function readJsonSafely<T = Record<string, unknown>>(
  response: Response,
  fallbackMessage = 'Something went wrong while reading the response. Please try again.'
): Promise<SafeJsonResult<T>> {
  const status = response.status;
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  let rawText = '';

  try {
    rawText = await response.text();
  } catch {
    return {
      ok: false,
      status,
      data: null,
      errorCode: 'READ_FAILED',
      errorMessage: fallbackMessage,
      isJson: false,
    };
  }

  const trimmed = rawText.trim();
  const looksLikeJson =
    contentType.includes('application/json') ||
    contentType.includes('+json') ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[');

  if (trimmed.length > 0 && looksLikeJson) {
    try {
      const parsed = JSON.parse(trimmed) as T & {
        error?: unknown;
        message?: unknown;
        code?: unknown;
      };
      if (response.ok) {
        return {
          ok: true,
          status,
          data: parsed,
          isJson: true,
        };
      }
      const errMsg =
        typeof parsed?.error === 'string' && parsed.error.trim()
          ? parsed.error.trim()
          : typeof parsed?.message === 'string' && parsed.message.trim()
          ? parsed.message.trim()
          : fallbackMessage;
      const errCode = typeof parsed?.code === 'string' ? parsed.code : undefined;
      return {
        ok: false,
        status,
        data: parsed,
        errorCode: errCode,
        errorMessage: errMsg,
        isJson: true,
      };
    } catch {
      return {
        ok: false,
        status,
        data: null,
        errorCode: 'MALFORMED_JSON',
        errorMessage:
          status === 429
            ? 'You are scanning quickly — please pause a moment and try again.'
            : fallbackMessage,
        isJson: false,
      };
    }
  }

  // Non-JSON / HTML / plain-text body (e.g., proxy "Too many requests", "The service...", 502 HTML)
  if (status === 429) {
    return {
      ok: false,
      status,
      data: null,
      errorCode: 'RATE_LIMITED',
      errorMessage: 'You are scanning quickly — please pause a moment and try again.',
      isJson: false,
    };
  }
  if (status === 413) {
    return {
      ok: false,
      status,
      data: null,
      errorCode: 'PAYLOAD_TOO_LARGE',
      errorMessage: 'That photo is too large. Try a smaller JPG, PNG, or WebP portrait.',
      isJson: false,
    };
  }
  if (status === 503 || status === 502 || status === 504) {
    return {
      ok: false,
      status,
      data: null,
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Photo analysis is temporarily busy. Please retry shortly or pick manually.',
      isJson: false,
    };
  }

  return {
    ok: false,
    status,
    data: null,
    errorCode: 'NON_JSON_RESPONSE',
    errorMessage: fallbackMessage,
    isJson: false,
  };
}

export async function ensureSessionToken(): Promise<string | null> {
  if (memorySessionToken) return memorySessionToken;
  if (sessionPromise) return sessionPromise;

  sessionPromise = fetch('/api/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  })
    .then(async (res) => {
      const parsed = await readJsonSafely<{ token?: string }>(res, 'Session unavailable');
      if (parsed.ok && typeof parsed.data?.token === 'string' && parsed.data.token.length > 0) {
        memorySessionToken = parsed.data.token;
        return memorySessionToken;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      sessionPromise = null;
    });

  return sessionPromise;
}

export async function apiFetch(
  url: string,
  init: RequestInit = {},
  idempotencyKey?: string
): Promise<Response> {
  const token = await ensureSessionToken();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (idempotencyKey) {
    headers.set('Idempotency-Key', idempotencyKey);
  }
  const response = await fetch(url, {
    ...init,
    headers,
  });

  // If server restarted and rotated in-memory secret, refresh session once
  if (response.status === 401) {
    memorySessionToken = null;
    const refreshed = await ensureSessionToken();
    if (refreshed) {
      headers.set('Authorization', `Bearer ${refreshed}`);
      return fetch(url, { ...init, headers });
    }
  }

  return response;
}

export function resetSessionToken(): void {
  memorySessionToken = null;
  sessionPromise = null;
}

export function createIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}
