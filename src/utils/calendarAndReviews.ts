import type {
  BookingTicket,
  CityId,
  StudioReview,
  TouchUpReminder,
} from '../types/groomos.ts';

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function formatIcsUtc(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}` +
    `${pad(date.getUTCMonth() + 1)}` +
    `${pad(date.getUTCDate())}T` +
    `${pad(date.getUTCHours())}` +
    `${pad(date.getUTCMinutes())}` +
    `${pad(date.getUTCSeconds())}Z`
  );
}

/**
 * Generates an RFC 5545 compliant .ics calendar invite for a studio booking.
 */
export function buildAppointmentIcs(ticket: BookingTicket): string {
  const start = ticket.startAtIso ? new Date(ticket.startAtIso) : new Date(ticket.createdAtIso);
  const safeStart = Number.isNaN(start.getTime()) ? new Date() : start;
  const end = ticket.endAtIso
    ? new Date(ticket.endAtIso)
    : new Date(safeStart.getTime() + 60 * 60 * 1000);
  const safeEnd = Number.isNaN(end.getTime()) || end <= safeStart
    ? new Date(safeStart.getTime() + 60 * 60 * 1000)
    : end;

  const summary = `GroomOS · ${ticket.serviceName} (${ticket.queueCode})`;
  const description = [
    `Studio: ${ticket.shopName} (${ticket.district})`,
    `Client: ${ticket.customerName}`,
    `Queue Code: ${ticket.queueCode}`,
    `Deposit Paid: NGN ${ticket.depositPaidNgn.toLocaleString('en-NG')}`,
    `Balance in Chair: NGN ${ticket.balanceDueNgn.toLocaleString('en-NG')}`,
  ].join('\n');

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GroomOS//Personal Care Booking//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${escapeIcsText(ticket.id)}@groomos.ng`,
    `DTSTAMP:${formatIcsUtc(new Date())}`,
    `DTSTART:${formatIcsUtc(safeStart)}`,
    `DTEND:${formatIcsUtc(safeEnd)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `LOCATION:${escapeIcsText(`${ticket.shopName}, ${ticket.district}`)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

/**
 * Generates an RFC 5545 compliant .ics calendar reminder for a recurring touch-up.
 */
export function buildTouchUpIcs(reminder: TouchUpReminder): string {
  const due = new Date(reminder.dueDateIso);
  const safeDue = Number.isNaN(due.getTime())
    ? new Date(Date.now() + reminder.cadenceDays * 24 * 60 * 60 * 1000)
    : due;
  // Schedule reminder at 10:00 UTC (11:00 AM WAT)
  safeDue.setUTCHours(10, 0, 0, 0);
  const end = new Date(safeDue.getTime() + 45 * 60 * 1000);

  const summary = `Touch-Up Reminder: ${reminder.styleName}`;
  const description = [
    `Suggested studio: ${reminder.shopName}`,
    `Cadence: ${reminder.cadenceLabel}`,
    reminder.chairLabel ? `Preferred chair: ${reminder.chairLabel}` : null,
    'Open GroomOS to lock your chair before peak weekend hours.',
  ]
    .filter(Boolean)
    .join('\n');

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//GroomOS//Touch-Up Reminders//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:rem-${escapeIcsText(reminder.id)}@groomos.ng`,
    `DTSTAMP:${formatIcsUtc(new Date())}`,
    `DTSTART:${formatIcsUtc(safeDue)}`,
    `DTEND:${formatIcsUtc(end)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `LOCATION:${escapeIcsText(reminder.shopName)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

export function downloadIcsFile(filename: string, icsContent: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.ics') ? filename : `${filename}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface StudioRatingSummary {
  averageRating: number;
  reviewCount: number;
  verifiedCount: number;
}

export function computeStudioRatingStats(
  reviews: StudioReview[],
  baseRating = 4.8,
  baseReviewCount = 0
): StudioRatingSummary {
  const verifiedCount = reviews.filter((r) => r.verifiedBooking).length;
  if (reviews.length === 0) {
    return {
      averageRating: Number(baseRating.toFixed(1)),
      reviewCount: baseReviewCount,
      verifiedCount: 0,
    };
  }
  const weightedBase = baseRating * Math.max(0, baseReviewCount);
  const newSum = reviews.reduce((acc, r) => acc + Math.max(1, Math.min(5, r.rating)), 0);
  const totalCount = Math.max(0, baseReviewCount) + reviews.length;
  return {
    averageRating: Math.round(((weightedBase + newSum) / totalCount) * 10) / 10,
    reviewCount: totalCount,
    verifiedCount,
  };
}

export interface CityMapBounds {
  city: CityId;
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
  centerLat: number;
  centerLng: number;
  districtLabels: Array<{ name: string; lat: number; lng: number }>;
}

export const CITY_MAP_BOUNDS: Record<CityId, CityMapBounds> = {
  Abuja: {
    city: 'Abuja',
    minLat: 9.012,
    maxLat: 9.122,
    minLng: 7.385,
    maxLng: 7.53,
    centerLat: 9.0765,
    centerLng: 7.4759,
    districtLabels: [
      { name: 'Gwarinpa', lat: 9.112, lng: 7.405 },
      { name: 'Maitama', lat: 9.095, lng: 7.495 },
      { name: 'Wuse II', lat: 9.0765, lng: 7.4759 },
      { name: 'Utako', lat: 9.066, lng: 7.442 },
      { name: 'Garki', lat: 9.036, lng: 7.488 },
    ],
  },
  Lagos: {
    city: 'Lagos',
    minLat: 6.37,
    maxLat: 6.615,
    minLng: 3.33,
    maxLng: 3.515,
    centerLat: 6.4474,
    centerLng: 3.4723,
    districtLabels: [
      { name: 'Ikeja GRA', lat: 6.588, lng: 3.356 },
      { name: 'Ikoyi', lat: 6.456, lng: 3.438 },
      { name: 'Victoria Island', lat: 6.428, lng: 3.422 },
      { name: 'Lekki Phase 1', lat: 6.448, lng: 3.478 },
    ],
  },
  'Port Harcourt': {
    city: 'Port Harcourt',
    minLat: 4.745,
    maxLat: 4.865,
    minLng: 6.975,
    maxLng: 7.065,
    centerLat: 4.8242,
    centerLng: 7.0186,
    districtLabels: [
      { name: 'GRA Phase 2', lat: 4.828, lng: 7.002 },
      { name: 'Old GRA', lat: 4.782, lng: 7.015 },
      { name: 'Trans-Amadi', lat: 4.812, lng: 7.048 },
      { name: 'Peter Odili Rd', lat: 4.795, lng: 7.039 },
    ],
  },
};

/**
 * Projects a geographic lat/lng coordinate to clamped [6..94]% coordinates inside the active city vector map.
 */
export function projectLatLngToMap(
  lat: number,
  lng: number,
  city: CityId = 'Abuja'
): { x: number; y: number } {
  const b = CITY_MAP_BOUNDS[city] ?? CITY_MAP_BOUNDS.Abuja;
  const xRatio = (lng - b.minLng) / (b.maxLng - b.minLng);
  const yRatio = 1 - (lat - b.minLat) / (b.maxLat - b.minLat);
  const clamp = (v: number) => Math.max(8, Math.min(92, Math.round(v * 10) / 10));
  return {
    x: clamp(xRatio * 100),
    y: clamp(yRatio * 100),
  };
}
