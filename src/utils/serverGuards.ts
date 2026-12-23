// Lightweight server-side rate limiter, quota tracker, idempotency cache, and optimistic lock store.

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSec: number;
  remaining: number;
}

export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(maxRequests: number, windowMs: number) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  check(key: string, now = Date.now()): RateLimitDecision {
    const cutoff = now - this.windowMs;
    const existing = this.hits.get(key) ?? [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= this.maxRequests) {
      const oldest = recent[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      this.hits.set(key, recent);
      return { allowed: false, retryAfterSec, remaining: 0 };
    }

    recent.push(now);
    this.hits.set(key, recent);
    return {
      allowed: true,
      retryAfterSec: 0,
      remaining: Math.max(0, this.maxRequests - recent.length),
    };
  }
}

export type IdempotencyLookupResult<T> =
  | { status: 'miss' }
  | { status: 'hit'; value: T }
  | { status: 'conflict' };

export class IdempotencyStore<T> {
  private readonly entries = new Map<
    string,
    { value: T; payloadHash?: string; expiresAt: number }
  >();
  private readonly ttlMs: number;

  constructor(ttlMs = 10 * 60 * 1000) {
    this.ttlMs = ttlMs;
  }

  get(key: string, now = Date.now()): T | null {
    const res = this.lookup(key, undefined, now);
    return res.status === 'hit' ? res.value : null;
  }

  lookup(key: string, payloadHash?: string, now = Date.now()): IdempotencyLookupResult<T> {
    const entry = this.entries.get(key);
    if (!entry) return { status: 'miss' };
    if (entry.expiresAt <= now) {
      this.entries.delete(key);
      return { status: 'miss' };
    }
    if (payloadHash && entry.payloadHash && entry.payloadHash !== payloadHash) {
      return { status: 'conflict' };
    }
    return { status: 'hit', value: entry.value };
  }

  set(key: string, value: T, now = Date.now(), payloadHash?: string): void {
    this.entries.set(key, { value, payloadHash, expiresAt: now + this.ttlMs });
    if (this.entries.size > 500) {
      for (const [k, v] of this.entries) {
        if (v.expiresAt <= now) this.entries.delete(k);
      }
    }
  }
}

export interface SlotLockCheck {
  ok: boolean;
  currentVersion: number;
}

export class OptimisticSlotLedger {
  private readonly versions = new Map<string, number>();

  getVersion(slotKey: string): number {
    return this.versions.get(slotKey) ?? 1;
  }

  tryCommit(slotKey: string, expectedVersion: number): SlotLockCheck {
    const current = this.getVersion(slotKey);
    if (expectedVersion !== current) {
      return { ok: false, currentVersion: current };
    }
    const next = current + 1;
    this.versions.set(slotKey, next);
    return { ok: true, currentVersion: next };
  }
}

// Mirrors Postgres: exclude using gist (chair_id with =, slot_range with &&)
// where (status in ('pending_payment', 'confirmed', 'seated'))
export interface ChairReservation {
  bookingId: string;
  chairId: string;
  startMs: number;
  endMs: number;
  active: boolean;
}

export class ChairTimeRangeLedger {
  private readonly reservations = new Map<string, ChairReservation>();

  tryReserve(bookingId: string, chairId: string, startMs: number, endMs: number): boolean {
    if (!chairId || !Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      return false;
    }
    for (const existing of this.reservations.values()) {
      if (!existing.active || existing.chairId !== chairId || existing.bookingId === bookingId) {
        continue;
      }
      // [startMs, endMs) half-open overlap check
      if (startMs < existing.endMs && endMs > existing.startMs) {
        return false;
      }
    }
    this.reservations.set(bookingId, {
      bookingId,
      chairId,
      startMs,
      endMs,
      active: true,
    });
    return true;
  }

  release(bookingId: string): boolean {
    const existing = this.reservations.get(bookingId);
    if (!existing) return false;
    existing.active = false;
    return true;
  }

  isActive(bookingId: string): boolean {
    return Boolean(this.reservations.get(bookingId)?.active);
  }
}

export type ServerBookingState =
  | 'pending_payment'
  | 'confirmed'
  | 'seated'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export const ALLOWED_BOOKING_TRANSITIONS: Record<ServerBookingState, ServerBookingState[]> = {
  pending_payment: ['confirmed', 'cancelled', 'no_show'],
  confirmed: ['seated', 'completed', 'cancelled', 'no_show'],
  seated: ['completed', 'cancelled', 'no_show'],
  completed: [],
  cancelled: [],
  no_show: [],
};

export function isValidBookingTransition(
  from: ServerBookingState,
  to: ServerBookingState
): boolean {
  if (from === to) return true;
  return ALLOWED_BOOKING_TRANSITIONS[from].includes(to);
}

export function shouldReleaseChairForState(state: ServerBookingState): boolean {
  return state === 'cancelled' || state === 'no_show' || state === 'completed';
}

export class WebhookReplayGuard {
  private readonly processed = new Map<string, { payloadHash: string; processedAt: number }>();
  private readonly ttlMs: number;

  constructor(ttlMs = 24 * 60 * 60 * 1000) {
    this.ttlMs = ttlMs;
  }

  check(
    eventId: string,
    payloadHash: string,
    now = Date.now()
  ): 'fresh' | 'duplicate' | 'conflict' {
    const existing = this.processed.get(eventId);
    if (!existing) return 'fresh';
    if (existing.processedAt + this.ttlMs <= now) {
      this.processed.delete(eventId);
      return 'fresh';
    }
    return existing.payloadHash === payloadHash ? 'duplicate' : 'conflict';
  }

  markProcessed(eventId: string, payloadHash: string, now = Date.now()): void {
    this.processed.set(eventId, { payloadHash, processedAt: now });
  }
}

export interface AuthoritativeRetailSummary {
  items: Array<{
    productId: string;
    name: string;
    unitPriceNgn: number;
    quantity: number;
    lineTotalNgn: number;
  }>;
  subtotalNgn: number;
  deliveryNgn: number;
  totalNgn: number;
}

export function computeAuthoritativeBagTotals(
  requestedItems: Array<{ productId: string; quantity: number }>,
  catalogById: Map<string, { id: string; name: string; priceNgn: number }>
): AuthoritativeRetailSummary | null {
  if (!Array.isArray(requestedItems) || requestedItems.length === 0) return null;

  const items: AuthoritativeRetailSummary['items'] = [];
  let subtotalNgn = 0;

  for (const entry of requestedItems) {
    const product = catalogById.get(entry.productId);
    if (!product) return null;
    const qty = Math.floor(Number(entry.quantity));
    if (!Number.isFinite(qty) || qty < 1 || qty > 20) return null;
    const lineTotalNgn = product.priceNgn * qty;
    subtotalNgn += lineTotalNgn;
    items.push({
      productId: product.id,
      name: product.name,
      unitPriceNgn: product.priceNgn,
      quantity: qty,
      lineTotalNgn,
    });
  }

  const deliveryNgn = subtotalNgn === 0 || subtotalNgn >= 50000 ? 0 : 1500;
  return {
    items,
    subtotalNgn,
    deliveryNgn,
    totalNgn: subtotalNgn + deliveryNgn,
  };
}
