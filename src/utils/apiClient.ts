// Client-side session token holder (in-memory only, never localStorage) + API helper.

let memorySessionToken: string | null = null;
let sessionPromise: Promise<string | null> | null = null;

export async function ensureSessionToken(): Promise<string | null> {
  if (memorySessionToken) return memorySessionToken;
  if (sessionPromise) return sessionPromise;

  sessionPromise = fetch('/api/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as { token?: string };
      if (typeof data.token === 'string' && data.token.length > 0) {
        memorySessionToken = data.token;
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
