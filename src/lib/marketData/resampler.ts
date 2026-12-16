import { Candle } from './qualityReport';

const TIMEFRAME_SECONDS: Record<string, number> = {
  '1s': 1,
  '5s': 5,
  '15s': 15,
  '30s': 30,
  '1m': 60,
  '3m': 180,
  '5m': 300,
  '10m': 600,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '2h': 7200,
  '4h': 14400,
  '1D': 86400,
  '1W': 604800,
};

/**
 * Parses standard or user-defined custom interval strings (e.g. "45m", "2h", "10s", "1W", "1M")
 * into approximate milliseconds. Returns null for non-time-based tick/range intervals.
 */
export function parseIntervalToMs(interval: string): number | null {
  const trimmed = (interval || '').trim();
  if (!trimmed) return null;
  if (TIMEFRAME_SECONDS[trimmed] !== undefined) {
    return TIMEFRAME_SECONDS[trimmed] * 1000;
  }
  if (trimmed === '1M') return 30 * 86400 * 1000;

  const m = /^(\d+)(s|m|h|D|W|M)$/i.exec(trimmed);
  if (!m) return null;
  const count = Math.max(1, parseInt(m[1], 10));
  const unit = m[2];
  if (unit === 's') return count * 1000;
  if (unit === 'm') return count * 60_000;
  if (unit === 'h' || unit === 'H') return count * 3_600_000;
  if (unit === 'D' || unit === 'd') return count * 86_400_000;
  if (unit === 'W' || unit === 'w') return count * 604_800_000;
  if (unit === 'M') return count * 30 * 86_400_000;
  return null;
}

/**
 * Align a timestamp in milliseconds to the start of its timeframe bucket in UTC
 */
export function alignTimestampToBucket(timestamp: number, targetInterval: string): number {
  const d = new Date(timestamp);

  if (targetInterval === '1M') {
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  }

  if (targetInterval === '1W') {
    const day = d.getUTCDay(); // 0 = Sun, 1 = Mon
    const diffToMon = (day + 6) % 7;
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diffToMon);
  }

  if (targetInterval === '1D') {
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }

  const targetMs = parseIntervalToMs(targetInterval) ?? 5 * 60_000;
  return Math.floor(timestamp / targetMs) * targetMs;
}

/**
 * Groups candles into fixed N-bar tick buckets (e.g. "5T", "10T")
 */
export function resampleTickBars(candles: Candle[], barsPerTickBucket: number): Candle[] {
  const step = Math.max(1, Math.floor(barsPerTickBucket));
  if (candles.length === 0 || step <= 1) return candles;
  const out: Candle[] = [];
  for (let i = 0; i < candles.length; i += step) {
    const slice = candles.slice(i, i + step);
    let high = -Infinity;
    let low = Infinity;
    let volume = 0;
    for (const c of slice) {
      if (c.high > high) high = c.high;
      if (c.low < low) low = c.low;
      volume += c.volume;
    }
    out.push({
      timestamp: slice[0].timestamp,
      open: slice[0].open,
      high,
      low,
      close: slice[slice.length - 1].close,
      volume,
    });
  }
  return out;
}

/**
 * Resample lower-timeframe candles (e.g. 1m) into higher/custom timeframe candles (e.g. 5m, 45m, 2h, 1W, 1M, 5T)
 */
export function resampleCandles(candles: Candle[], targetInterval: string): Candle[] {
  if (!candles || candles.length === 0) return [];
  const trimmed = (targetInterval || '').trim();
  if (trimmed === '1m') return candles;

  const tickMatch = /^(\d+)T$/i.exec(trimmed);
  if (tickMatch) {
    return resampleTickBars(candles, parseInt(tickMatch[1], 10));
  }

  const buckets: Map<number, Candle[]> = new Map();

  for (const c of candles) {
    const bucketTs = alignTimestampToBucket(c.timestamp, trimmed);
    if (!buckets.has(bucketTs)) {
      buckets.set(bucketTs, []);
    }
    buckets.get(bucketTs)!.push(c);
  }

  const resampled: Candle[] = [];
  const sortedBucketKeys = Array.from(buckets.keys()).sort((a, b) => a - b);

  for (const bucketTs of sortedBucketKeys) {
    const barList = buckets.get(bucketTs)!;
    if (barList.length === 0) continue;

    const open = barList[0].open;
    const close = barList[barList.length - 1].close;
    let high = -Infinity;
    let low = Infinity;
    let volume = 0;

    for (const item of barList) {
      if (item.high > high) high = item.high;
      if (item.low < low) low = item.low;
      volume += item.volume;
    }

    resampled.push({
      timestamp: bucketTs,
      open,
      high,
      low,
      close,
      volume,
    });
  }

  return resampled;
}

/**
 * Filters candles to regular core market hours (13:30 - 20:00 UTC / equities or 07:00 - 20:00 UTC FX active)
 * when extendedHours is false, or returns all candles when extendedHours is true.
 */
export function filterExtendedHoursCandles<T extends { timestamp: number }>(
  candles: T[],
  includeExtendedHours: boolean = true
): T[] {
  if (includeExtendedHours || candles.length === 0) return candles;
  return candles.filter((c) => {
    const d = new Date(c.timestamp);
    const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
    // Core liquid London + NY overlap & regular session (07:00 - 20:00 UTC)
    return mins >= 7 * 60 && mins <= 20 * 60;
  });
}
