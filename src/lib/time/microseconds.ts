/**
 * High-resolution UTC timestamp helpers formatted to microsecond precision (6 fractional digits).
 * Uses `performance.timeOrigin + performance.now()` when available with strict monotonic
 * tie-breaking so rapid consecutive records never collide at the same microsecond.
 */

let lastEmittedTotalMicros = 0n;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function pad6(n: number): string {
  return String(n).padStart(6, '0');
}

function splitEpochMsToMicros(epochMs: number): { secMs: number; micros: number } {
  if (!Number.isFinite(epochMs)) {
    const fallback = Date.now();
    const wholeMs = Math.floor(fallback);
    return { secMs: Math.floor(wholeMs / 1000) * 1000, micros: (wholeMs % 1000) * 1000 };
  }
  const wholeSec = Math.floor(epochMs / 1000);
  const fracMs = epochMs - wholeSec * 1000;
  let micros = Math.round(fracMs * 1000);
  if (micros >= 1_000_000) {
    return { secMs: (wholeSec + 1) * 1000, micros: micros - 1_000_000 };
  }
  if (micros < 0) {
    return { secMs: (wholeSec - 1) * 1000, micros: micros + 1_000_000 };
  }
  return { secMs: wholeSec * 1000, micros };
}

function formatFromBigIntMicros(totalMicros: bigint): string {
  const oneMillion = 1_000_000n;
  const wholeSec = Number(totalMicros / oneMillion);
  let micros = Number(totalMicros % oneMillion);
  if (micros < 0) micros += 1_000_000;
  const d = new Date(wholeSec * 1000);
  return (
    `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}` +
    `T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}` +
    `.${pad6(micros)}Z`
  );
}

/**
 * Computes current UTC epoch time in integer microseconds using the high-resolution monotonic clock.
 */
export function nowEpochMicros(): bigint {
  let rawMicros: bigint;
  const perf = typeof globalThis !== 'undefined' ? globalThis.performance : undefined;
  if (
    perf &&
    typeof perf.timeOrigin === 'number' &&
    typeof perf.now === 'function' &&
    Number.isFinite(perf.timeOrigin) &&
    Number.isFinite(perf.now())
  ) {
    const originMs = BigInt(Math.floor(perf.timeOrigin));
    const originFracMicros = BigInt(Math.round((perf.timeOrigin - Math.floor(perf.timeOrigin)) * 1000));
    const nowMicros = BigInt(Math.round(perf.now() * 1000));
    rawMicros = originMs * 1000n + originFracMicros + nowMicros;
  } else {
    rawMicros = BigInt(Date.now()) * 1000n;
  }

  if (rawMicros <= lastEmittedTotalMicros) {
    rawMicros = lastEmittedTotalMicros + 1n;
  }
  lastEmittedTotalMicros = rawMicros;
  return rawMicros;
}

/**
 * Returns the current UTC timestamp formatted strictly to microseconds:
 * `YYYY-MM-DDTHH:mm:ss.uuuuuuZ`
 */
export function nowMicrosIso(): string {
  return formatFromBigIntMicros(nowEpochMicros());
}

/**
 * Normalizes a Date, epoch millisecond number (supports fractional ms), or ISO string
 * into an exact microsecond UTC ISO string: `YYYY-MM-DDTHH:mm:ss.uuuuuuZ`.
 */
export function formatMicrosIso(
  input: number | string | Date | null | undefined,
  fallbackMicrosIso?: string
): string {
  if (input === null || input === undefined || input === '') {
    return fallbackMicrosIso || nowMicrosIso();
  }

  if (typeof input === 'string') {
    const trimmed = input.trim();
    const isoMatch = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})?$/i.exec(
      trimmed
    );
    if (isoMatch) {
      const [, datePart, timePart, fracPart = '', tzPart = 'Z'] = isoMatch;
      // Preserve exact microsecond digits when UTC (`Z` or bare UTC string)
      if (!tzPart || tzPart.toUpperCase() === 'Z') {
        const micros = fracPart.padEnd(6, '0').slice(0, 6);
        return `${datePart}T${timePart}.${micros}Z`;
      }
      const parsedMs = Date.parse(trimmed);
      if (Number.isFinite(parsedMs)) {
        const subMsDigits = fracPart.length > 3 ? fracPart.slice(3, 6).padEnd(3, '0') : '000';
        const { secMs, micros } = splitEpochMsToMicros(parsedMs);
        const combinedMicros = Math.floor(micros / 1000) * 1000 + Number(subMsDigits);
        const d = new Date(secMs);
        return (
          `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}` +
          `T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}` +
          `.${pad6(combinedMicros)}Z`
        );
      }
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed)) {
      return formatMicrosIso(parsed, fallbackMicrosIso);
    }
    return fallbackMicrosIso || nowMicrosIso();
  }

  if (input instanceof Date) {
    return formatMicrosIso(input.getTime(), fallbackMicrosIso);
  }

  if (typeof input === 'number' && Number.isFinite(input)) {
    const { secMs, micros } = splitEpochMsToMicros(input);
    const d = new Date(secMs);
    return (
      `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}` +
      `T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}` +
      `.${pad6(micros)}Z`
    );
  }

  return fallbackMicrosIso || nowMicrosIso();
}

/**
 * Extracts UTC clock time to microsecond precision: `HH:mm:ss.uuuuuu`.
 */
export function formatMicrosTimeUTC(
  input: number | string | Date | null | undefined
): string {
  const iso = formatMicrosIso(input);
  return iso.slice(11, 26);
}

/**
 * Extracts UTC date portion: `YYYY-MM-DD`.
 */
export function formatMicrosDateUTC(
  input: number | string | Date | null | undefined
): string {
  const iso = formatMicrosIso(input);
  return iso.slice(0, 10);
}
