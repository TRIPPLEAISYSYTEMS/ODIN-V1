/**
 * Microsecond-precision UTC ISO-8601 timestamp helpers (`YYYY-MM-DDTHH:mm:ss.SSSSSSZ`).
 *
 * Uses `performance.timeOrigin + performance.now()` when available so newly recorded
 * events capture genuine sub-millisecond clock resolution, and deterministically formats
 * legacy millisecond epochs as `.mmm000Z` without fabricating digits.
 */

const ISO_WITH_FRAC_RE =
  /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})?$/i;

function pad2(n: number): string {
  return String(Math.trunc(n)).padStart(2, '0');
}

function pad3(n: number): string {
  return String(Math.trunc(n)).padStart(3, '0');
}

function pad6(n: number): string {
  return String(Math.trunc(n)).padStart(6, '0');
}

/**
 * Formats an epoch timestamp (in milliseconds, optionally fractional) plus optional
 * extra microseconds (0..999+) into UTC ISO-8601 microsecond precision:
 * `YYYY-MM-DDTHH:mm:ss.SSSSSSZ`.
 */
export function formatTimestampMicros(epochMs: number, extraMicros = 0): string {
  if (!Number.isFinite(epochMs)) {
    return '';
  }

  // Combine millisecond fraction and extra microseconds with full carry handling
  const totalMicros = Math.round(epochMs * 1000) + Math.round(Number.isFinite(extraMicros) ? extraMicros : 0);
  const wholeMs = Math.floor(totalMicros / 1000);
  const subMsMicros = ((totalMicros % 1000) + 1000) % 1000;

  const date = new Date(wholeMs);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const base = date.toISOString(); // YYYY-MM-DDTHH:mm:ss.mmmZ
  const msStr = pad3(date.getUTCMilliseconds());
  const microStr = pad3(subMsMicros);
  return `${base.slice(0, 20)}${msStr}${microStr}Z`;
}

/**
 * Normalizes an ISO timestamp string (preserving up to 6 microsecond fractional digits
 * verbatim, never truncating via `Date.parse`) or numeric epoch ms into UTC ISO-8601
 * microsecond format `YYYY-MM-DDTHH:mm:ss.SSSSSSZ`.
 */
export function normalizeIsoMicros(
  raw: string | number | null | undefined,
  fallback = ''
): string {
  if (typeof raw === 'number') {
    const formatted = formatTimestampMicros(raw);
    return formatted || fallback;
  }
  if (typeof raw !== 'string') {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return fallback;
  }

  const match = trimmed.match(ISO_WITH_FRAC_RE);
  if (!match) {
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? formatTimestampMicros(parsed) : fallback;
  }

  const [, datePart, timePart, fracRaw = '', tzRaw = 'Z'] = match;
  const microDigits = fracRaw.slice(0, 6).padEnd(6, '0');
  const tzUpper = tzRaw.toUpperCase();

  // Fast path: already UTC (`Z` or `+00:00` / `-00:00` / `+0000`)
  if (tzUpper === 'Z' || tzUpper === '+00:00' || tzUpper === '-00:00' || tzUpper === '+0000' || tzUpper === '-0000') {
    const check = Date.parse(`${datePart}T${timePart}Z`);
    if (!Number.isFinite(check)) return fallback;
    return `${datePart}T${timePart}.${microDigits}Z`;
  }

  // Non-UTC offset: convert whole seconds via Date.parse and preserve exact sub-second microseconds
  const baseMs = Date.parse(`${datePart}T${timePart}${tzRaw}`);
  if (!Number.isFinite(baseMs)) return fallback;
  const utc = new Date(baseMs);
  return (
    `${utc.getUTCFullYear()}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}` +
    `T${pad2(utc.getUTCHours())}:${pad2(utc.getUTCMinutes())}:${pad2(utc.getUTCSeconds())}` +
    `.${microDigits}Z`
  );
}

/**
 * Captures the current instant at microsecond precision using
 * `performance.timeOrigin + performance.now()` when available (falling back to
 * `Date.now()` if unavailable or skewed > 5s from wall clock).
 */
export function nowMicros(): { ms: number; isoMicros: string } {
  const wallMs = Date.now();
  let highResMs = wallMs;

  if (
    typeof performance !== 'undefined' &&
    typeof performance.now === 'function' &&
    typeof performance.timeOrigin === 'number' &&
    Number.isFinite(performance.timeOrigin)
  ) {
    const candidate = performance.timeOrigin + performance.now();
    if (Number.isFinite(candidate) && Math.abs(candidate - wallMs) < 5_000) {
      highResMs = candidate;
    }
  }

  const totalMicros = Math.round(highResMs * 1000);
  const wholeMs = Math.floor(totalMicros / 1000);
  const subMsMicros = ((totalMicros % 1000) + 1000) % 1000;
  const date = new Date(wholeMs);
  const msStr = pad3(date.getUTCMilliseconds());
  const microStr = pad3(subMsMicros);
  const isoMicros = `${date.toISOString().slice(0, 20)}${msStr}${microStr}Z`;

  return { ms: wholeMs, isoMicros };
}

/**
 * Returns the current UTC timestamp formatted to microseconds (`YYYY-MM-DDTHH:mm:ss.SSSSSSZ`).
 */
export function nowMicrosIso(): string {
  return nowMicros().isoMicros;
}

/**
 * Resolves the best available microsecond UTC ISO timestamp for a record,
 * preferring an explicit `isoMicros` string when present and falling back to
 * formatting its numeric epoch millisecond timestamp.
 */
export function resolveRecordMicros(
  explicitMicros?: string | null,
  epochMs?: number | null
): string {
  const normalized = normalizeIsoMicros(explicitMicros, '');
  if (normalized) return normalized;
  if (typeof epochMs === 'number' && Number.isFinite(epochMs)) {
    return formatTimestampMicros(epochMs);
  }
  return '';
}

/**
 * Formats a microsecond ISO string or epoch ms into `HH:MM:SS.SSSSSS` UTC for compact UI display.
 */
export function formatTimeUtcMicros(value?: string | number | null): string {
  const iso = normalizeIsoMicros(value, '');
  if (!iso || iso.length < 27) return '';
  return iso.slice(11, 26);
}

/**
 * Formats epoch milliseconds with 6-digit microsecond padding (`123456.789` -> `123456789000`? No, epoch in integer microseconds).
 */
export function toEpochMicrosString(
  explicitMicros?: string | null,
  epochMs?: number | null
): string {
  const iso = resolveRecordMicros(explicitMicros, epochMs);
  if (!iso) return '';
  const match = iso.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})\.(\d{6})Z$/);
  if (!match) return '';
  const secMs = Date.parse(`${match[1]}Z`);
  if (!Number.isFinite(secMs)) return '';
  const secBig = BigInt(Math.trunc(secMs / 1000));
  const microBig = BigInt(match[2]);
  return (secBig * 1_000_000n + microBig).toString();
}

export { pad6 };
