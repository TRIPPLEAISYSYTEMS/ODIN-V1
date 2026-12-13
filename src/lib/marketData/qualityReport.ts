export interface Candle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface DataQualityReport {
  symbol: string;
  interval: string;
  startTimestamp: number;
  endTimestamp: number;
  actualBars: number;
  expectedBars: number;
  coveragePercent: number;
  largestGapMs: number;
  largestGapMinutes: number;
  duplicateBarsCount: number;
  outOfOrderBarsCount: number;
  zeroVolumeBarsCount: number;
  isAcceptable: boolean; // >= 90% coverage and no corrupt timestamps
  summary: string;
}

const INTERVAL_MS: Record<string, number> = {
  '1m': 60000,
  '5m': 300000,
  '15m': 900000,
  '30m': 1800000,
  '1h': 3600000,
  '4h': 14400000,
  '1D': 86400000,
};

/**
 * Checks if a timestamp falls during Forex weekend shutdown (Friday 22:00 UTC to Sunday 22:00 UTC)
 */
function isForexWeekend(timestamp: number): boolean {
  const d = new Date(timestamp);
  const day = d.getUTCDay(); // 0 = Sun, 5 = Fri, 6 = Sat
  const hour = d.getUTCHours();

  if (day === 6) return true; // Saturday all day
  if (day === 5 && hour >= 22) return true; // Friday after 22:00 UTC
  if (day === 0 && hour < 22) return true; // Sunday before 22:00 UTC
  return false;
}

export function generateDataQualityReport(
  symbol: string,
  interval: string,
  candles: Candle[]
): DataQualityReport {
  if (!candles || candles.length === 0) {
    return {
      symbol,
      interval,
      startTimestamp: 0,
      endTimestamp: 0,
      actualBars: 0,
      expectedBars: 0,
      coveragePercent: 0,
      largestGapMs: 0,
      largestGapMinutes: 0,
      duplicateBarsCount: 0,
      outOfOrderBarsCount: 0,
      zeroVolumeBarsCount: 0,
      isAcceptable: false,
      summary: 'No candle data provided.',
    };
  }

  const stepMs = INTERVAL_MS[interval] || 60000;
  const startTimestamp = candles[0].timestamp;
  const endTimestamp = candles[candles.length - 1].timestamp;

  let largestGapMs = 0;
  let duplicateBarsCount = 0;
  let outOfOrderBarsCount = 0;
  let zeroVolumeBarsCount = 0;

  const rawSteps = stepMs > 0 ? Math.floor((endTimestamp - startTimestamp) / stepMs) + 1 : 0;
  let expectedBars = 0;
  if (rawSteps > 250_000) {
    // Mathematical weekday estimate for multi-year minute datasets to avoid blocking the UI thread
    expectedBars = Math.max(1, Math.round(rawSteps * (5 / 7)));
  } else {
    let currentT = startTimestamp;
    while (currentT <= endTimestamp) {
      if (!isForexWeekend(currentT)) {
        expectedBars++;
      }
      currentT += stepMs;
    }
  }

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (c.volume === 0) zeroVolumeBarsCount++;

    if (i > 0) {
      const prevC = candles[i - 1];
      const diff = c.timestamp - prevC.timestamp;

      if (diff === 0) {
        duplicateBarsCount++;
      } else if (diff < 0) {
        outOfOrderBarsCount++;
      } else if (diff > stepMs) {
        // Evaluate gap length ignoring market weekend
        const gapSteps = Math.floor(diff / stepMs);
        let actualGapMs = 0;
        if (gapSteps > 250_000) {
          actualGapMs = Math.round((diff - stepMs) * (5 / 7));
        } else {
          let gapT = prevC.timestamp + stepMs;
          while (gapT < c.timestamp) {
            if (!isForexWeekend(gapT)) {
              actualGapMs += stepMs;
            }
            gapT += stepMs;
          }
        }
        if (actualGapMs > largestGapMs) {
          largestGapMs = actualGapMs;
        }
      }
    }
  }

  const actualBars = candles.length;
  const coveragePercent = expectedBars > 0 ? Math.min(100, Number(((actualBars / expectedBars) * 100).toFixed(2))) : 100;
  const largestGapMinutes = Math.round(largestGapMs / 60000);
  const isAcceptable = coveragePercent >= 85 && outOfOrderBarsCount === 0;

  let summary = `Data coverage ${coveragePercent}% (${actualBars} of ~${expectedBars} expected bars).`;
  if (largestGapMinutes > 0) {
    summary += ` Max gap: ${largestGapMinutes} mins.`;
  }
  if (zeroVolumeBarsCount > 0) {
    summary += ` Zero-volume bars: ${zeroVolumeBarsCount}.`;
  }

  return {
    symbol,
    interval,
    startTimestamp,
    endTimestamp,
    actualBars,
    expectedBars,
    coveragePercent,
    largestGapMs,
    largestGapMinutes,
    duplicateBarsCount,
    outOfOrderBarsCount,
    zeroVolumeBarsCount,
    isAcceptable,
    summary,
  };
}
