// Pure utility helpers for formatting, unit standardization, EXIF checks, and consumer-safe error copy.

export function formatNaira(amount: number): string {
  const safe = Math.round(Number.isFinite(amount) ? amount : 0);
  return `₦${safe.toLocaleString('en-NG')}`;
}

export function formatDurationMinutes(minutes: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(minutes) ? minutes : 0));
  if (safe < 60) return `${safe} min`;
  const hrs = Math.floor(safe / 60);
  const rem = safe % 60;
  if (rem === 0) return `${hrs} hr`;
  return `${hrs} hr ${rem} min`;
}

export function formatDurationLabel(raw: string): string {
  const text = String(raw || '').trim();
  if (!text) return '45 min';

  // Match "1 hr 15m" / "1 hr 15 min" / "1h 15m"
  const combo = text.match(/(\d+(?:\.\d+)?)\s*(?:hrs?|h)\s*(\d+)\s*(?:mins?|m)?/i);
  if (combo) {
    const h = Number(combo[1]);
    const m = Number(combo[2]);
    return formatDurationMinutes(h * 60 + m);
  }

  // Match "3.5 hrs" / "1 hr" / "2 hours"
  const hoursOnly = text.match(/^(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)$/i);
  if (hoursOnly) {
    return formatDurationMinutes(Number(hoursOnly[1]) * 60);
  }

  // Match "35 mins" / "45m" / "45 minutes"
  const minsOnly = text.match(/^(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)$/i);
  if (minsOnly) {
    return formatDurationMinutes(Number(minsOnly[1]));
  }

  // Standardize wait labels like "5m wait" -> "5 min wait"
  const waitMatch = text.match(/^(\d+)\s*m\s*wait$/i);
  if (waitMatch) {
    return `${waitMatch[1]} min wait`;
  }

  return text.replace(/\s+/g, ' ');
}

export function formatPercent(value: number): string {
  const safe = Math.max(0, Math.min(100, Math.round(Number.isFinite(value) ? value : 0)));
  return `${safe}%`;
}

export function formatStepIndex(indexZeroBased: number): string {
  const num = Math.max(1, Math.floor(indexZeroBased) + 1);
  return num < 10 ? `0${num}` : `${num}`;
}

export function formatBadgeCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '';
  return count > 99 ? '99+' : String(Math.floor(count));
}

export function hasJpegExifSegment(bytes: Uint8Array): boolean {
  // JPEG SOI marker is 0xFF 0xD8; APP1 (EXIF/XMP) is 0xFF 0xE1
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return false;
  }
  let offset = 2;
  while (offset + 3 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1];
    if (marker === 0xda || marker === 0xd9) break; // SOS or EOI
    if (marker === 0xe1) return true;
    const segmentLength = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segmentLength < 2) break;
    offset += 2 + segmentLength;
  }
  return false;
}

const BANNED_TECH_PATTERNS = [
  /gemini-[a-z0-9.-]+/gi,
  /nano\s*banana\s*\d*/gi,
  /settings\s*>\s*secrets/gi,
  /api[_\s]?key/gi,
  /free\s*tier/gi,
  /\b(400|401|403|429|500|502|503|504)\b/g,
  /resource_exhausted/gi,
  /permission_denied/gi,
  /upgrade\s+your\s+tier/gi,
  /billing[- ]enabled/gi,
];

export function sanitizeConsumerMessage(raw: string, fallback: string): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return fallback;
  for (const pattern of BANNED_TECH_PATTERNS) {
    if (pattern.test(cleaned)) {
      return fallback;
    }
  }
  return cleaned;
}
