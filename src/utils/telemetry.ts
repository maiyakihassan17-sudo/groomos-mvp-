import { apiFetch } from './apiClient';

export type TelemetryEventName =
  | 'web_vital_lcp'
  | 'web_vital_inp'
  | 'web_vital_cls'
  | 'scan_started'
  | 'scan_completed'
  | 'style_matched'
  | 'tryon_started'
  | 'tryon_guide_ready'
  | 'tryon_preview_unavailable'
  | 'book_clicked'
  | 'booking_confirmed'
  | 'bag_added'
  | 'checkout_confirmed'
  | 'onboarding_started'
  | 'onboarding_completed'
  | 'salon_draft_saved'
  | 'salon_submitted_review'
  | 'catalog_service_saved';

interface TelemetryPayload {
  event: TelemetryEventName;
  value?: number;
  meta?: Record<string, string | number | boolean>;
  ts: string;
}

export function trackEvent(
  event: TelemetryEventName,
  value?: number,
  meta?: Record<string, string | number | boolean>
): void {
  if (typeof window === 'undefined') return;
  const payload: TelemetryPayload = {
    event,
    value: typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 1000) / 1000 : undefined,
    meta,
    ts: new Date().toISOString(),
  };

  // Fire-and-forget; never block UI or surface errors to consumers
  void apiFetch('/api/telemetry', {
    method: 'POST',
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {});
}

let vitalsInstalled = false;

export function installWebVitalsObserver(): void {
  if (vitalsInstalled || typeof window === 'undefined' || !('PerformanceObserver' in window)) {
    return;
  }
  vitalsInstalled = true;

  try {
    const lcpObserver = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last) {
        trackEvent('web_vital_lcp', last.startTime);
      }
    });
    lcpObserver.observe({ type: 'largest-contentful-paint', buffered: true });
  } catch {
    // Unsupported browser observer
  }

  try {
    let clsValue = 0;
    const clsObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<PerformanceEntry & { hadRecentInput?: boolean; value?: number }>) {
        if (!entry.hadRecentInput && typeof entry.value === 'number') {
          clsValue += entry.value;
        }
      }
      trackEvent('web_vital_cls', clsValue);
    });
    clsObserver.observe({ type: 'layout-shift', buffered: true });
  } catch {
    // Unsupported browser observer
  }

  try {
    let maxInp = 0;
    const inpObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration > maxInp) {
          maxInp = entry.duration;
          trackEvent('web_vital_inp', maxInp);
        }
      }
    });
    inpObserver.observe({ type: 'event', buffered: true });
  } catch {
    // Unsupported browser observer
  }
}
