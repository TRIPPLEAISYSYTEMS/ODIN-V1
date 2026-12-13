import { Candle } from './qualityReport';

const TIMEFRAME_MINUTES: Record<string, number> = {
  '1m': 1,
  '5m': 5,
  '15m': 15,
  '30m': 30,
  '1h': 60,
  '4h': 240,
  '1D': 1440,
};

/**
 * Align a timestamp in milliseconds to the start of its timeframe bucket in UTC
 */
export function alignTimestampToBucket(timestamp: number, targetInterval: string): number {
  const targetMins = TIMEFRAME_MINUTES[targetInterval] || 5;
  const targetMs = targetMins * 60000;

  if (targetInterval === '1D') {
    const d = new Date(timestamp);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }

  return Math.floor(timestamp / targetMs) * targetMs;
}

/**
 * Resample lower-timeframe candles (e.g. 1m) into higher timeframe candles (e.g. 5m, 15m, 1h)
 */
export function resampleCandles(candles: Candle[], targetInterval: string): Candle[] {
  if (!candles || candles.length === 0) return [];
  if (targetInterval === '1m') return candles;

  const buckets: Map<number, Candle[]> = new Map();

  for (const c of candles) {
    const bucketTs = alignTimestampToBucket(c.timestamp, targetInterval);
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
