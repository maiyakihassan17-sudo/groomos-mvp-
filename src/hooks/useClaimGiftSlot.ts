import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, readJsonSafely } from '../utils/apiClient';
import type { GiftBookingStatus } from '../utils/monetizationAndTiming';

export interface SlotCandidate {
  chairId: string;
  chairLabel?: string;
  slotStartIso: string; // ISO-8601
}

export type ClaimGiftState =
  | { kind: 'idle'; giftStatus: GiftBookingStatus }
  | { kind: 'claiming'; giftStatus: GiftBookingStatus; attempt: SlotCandidate }
  | { kind: 'claimed'; giftStatus: 'slot_claimed'; bookingId: string; slotStartIso: string; chairLabel?: string }
  | { kind: 'conflict'; giftStatus: 'funded'; message: string; availableSlots: SlotCandidate[] }
  | { kind: 'expired'; giftStatus: 'expired'; message: string }
  | { kind: 'error'; giftStatus: GiftBookingStatus; message: string };

interface ClaimApiPayload {
  bookingId?: string;
  gift_status?: GiftBookingStatus;
  slotStartIso?: string;
  chairLabel?: string;
  code?: string;
  error?: string;
  message?: string;
  availableSlots?: SlotCandidate[];
}

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `gift-claim-${crypto.randomUUID()}`;
  }
  return `gift-claim-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function useClaimGiftSlot(
  claimToken: string,
  initialStatus: GiftBookingStatus = 'funded'
) {
  const [state, setState] = useState<ClaimGiftState>({
    kind: 'idle',
    giftStatus: initialStatus,
  });

  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);
  const lastIdemKeyRef = useRef<{ tuple: string; key: string } | null>(null);

  useEffect(() => {
    setState((prev) =>
      prev.kind === 'idle' ? { kind: 'idle', giftStatus: initialStatus } : prev
    );
  }, [initialStatus, claimToken]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const claimSlot = useCallback(
    async (slot: SlotCandidate) => {
      if (!claimToken) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const mySeq = ++seqRef.current;

      const tuple = `${claimToken}:${slot.chairId}:${slot.slotStartIso}`;
      const idempotencyKey =
        lastIdemKeyRef.current?.tuple === tuple
          ? lastIdemKeyRef.current.key
          : makeIdempotencyKey();
      lastIdemKeyRef.current = { tuple, key: idempotencyKey };

      setState((prev) => ({
        kind: 'claiming',
        giftStatus: prev.giftStatus,
        attempt: slot,
      }));

      try {
        const res = await apiFetch(
          '/api/gifts/claim',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              claim_token: claimToken,
              chair_id: slot.chairId,
              slot_start_iso: slot.slotStartIso,
            }),
            signal: controller.signal,
          },
          idempotencyKey
        );

        const parsed = await readJsonSafely<ClaimApiPayload>(
          res,
          'Could not confirm this slot. Your gift deposit is still safely held.'
        );

        if (mySeq !== seqRef.current) return;

        if (parsed.ok && parsed.data?.bookingId) {
          setState({
            kind: 'claimed',
            giftStatus: 'slot_claimed',
            bookingId: parsed.data.bookingId,
            slotStartIso: parsed.data.slotStartIso ?? slot.slotStartIso,
            chairLabel: parsed.data.chairLabel ?? slot.chairLabel,
          });
          return;
        }

        // 409 SLOT_CONFLICT: deposit stays funded, recipient chooses another slot
        if (parsed.status === 409 && parsed.errorCode === 'SLOT_CONFLICT') {
          setState({
            kind: 'conflict',
            giftStatus: 'funded',
            message:
              parsed.errorMessage ??
              'Someone grabbed that chair just now. Your deposit is still funded — pick another time.',
            availableSlots: Array.isArray(parsed.data?.availableSlots)
              ? parsed.data.availableSlots
              : [],
          });
          return;
        }

        if (parsed.status === 410) {
          setState({
            kind: 'expired',
            giftStatus: 'expired',
            message: parsed.errorMessage ?? 'This gift voucher has expired.',
          });
          return;
        }

        setState((prev) => ({
          kind: 'error',
          giftStatus: prev.giftStatus,
          message:
            parsed.errorMessage ??
            'Could not confirm this slot. Please try again in a moment.',
        }));
      } catch (err) {
        if ((err as Error)?.name === 'AbortError' || mySeq !== seqRef.current) return;
        setState((prev) => ({
          kind: 'error',
          giftStatus: prev.giftStatus,
          message: 'Network drop — your gift deposit is safe. Tap again to retry.',
        }));
      }
    },
    [claimToken]
  );

  const resetToIdle = useCallback(() => {
    setState((prev) => ({ kind: 'idle', giftStatus: prev.giftStatus }));
  }, []);

  return { state, claimSlot, resetToIdle };
}
