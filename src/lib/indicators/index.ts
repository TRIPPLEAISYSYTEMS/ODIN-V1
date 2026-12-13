export interface CandleData {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  [key: string]: any;
}

/**
 * Simple Moving Average (SMA)
 */
export function calculateSMA(data: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(data.length).fill(null);
  if (period <= 0 || data.length < period) return result;

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += data[i];
  }
  result[period - 1] = sum / period;

  for (let i = period; i < data.length; i++) {
    sum += data[i] - data[i - period];
    result[i] = sum / period;
  }

  return result;
}

/**
 * Exponential Moving Average (EMA)
 */
export function calculateEMA(data: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(data.length).fill(null);
  if (period <= 0 || data.length < period) return result;

  const k = 2 / (period + 1);
  
  // Initialize with SMA
  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += data[i];
  }
  let prevEma = sum / period;
  result[period - 1] = prevEma;

  for (let i = period; i < data.length; i++) {
    const currentEma = (data[i] - prevEma) * k + prevEma;
    result[i] = currentEma;
    prevEma = currentEma;
  }

  return result;
}

/**
 * Weighted Moving Average (WMA)
 */
export function calculateWMA(data: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(data.length).fill(null);
  if (period <= 0 || data.length < period) return result;

  const weightSum = (period * (period + 1)) / 2;

  for (let i = period - 1; i < data.length; i++) {
    let sum = 0;
    for (let j = 0; j < period; j++) {
      sum += data[i - period + 1 + j] * (j + 1);
    }
    result[i] = sum / weightSum;
  }

  return result;
}

/**
 * Relative Strength Index (RSI - Wilder Smoothing)
 */
export function calculateRSI(data: number[], period: number = 14): (number | null)[] {
  const result: (number | null)[] = new Array(data.length).fill(null);
  if (period <= 0 || data.length <= period) return result;

  let gainSum = 0;
  let lossSum = 0;

  for (let i = 1; i <= period; i++) {
    const diff = data[i] - data[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  let rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + rs);

  for (let i = period + 1; i < data.length; i++) {
    const diff = data[i] - data[i - 1];
    const gain = diff >= 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;

    // Wilder's smoothing
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;

    if (avgLoss === 0) {
      result[i] = 100;
    } else {
      rs = avgGain / avgLoss;
      result[i] = 100 - 100 / (1 + rs);
    }
  }

  return result;
}

export interface MACDResult {
  line: (number | null)[];
  signal: (number | null)[];
  histogram: (number | null)[];
}

/**
 * Moving Average Convergence Divergence (MACD)
 */
export function calculateMACD(
  data: number[],
  fastPeriod: number = 12,
  slowPeriod: number = 26,
  signalPeriod: number = 9
): MACDResult {
  const fastEma = calculateEMA(data, fastPeriod);
  const slowEma = calculateEMA(data, slowPeriod);

  const macdLine: (number | null)[] = new Array(data.length).fill(null);
  const validMacdValues: number[] = [];
  const validMacdIndices: number[] = [];

  for (let i = 0; i < data.length; i++) {
    if (fastEma[i] !== null && slowEma[i] !== null) {
      const val = (fastEma[i] as number) - (slowEma[i] as number);
      macdLine[i] = val;
      validMacdValues.push(val);
      validMacdIndices.push(i);
    }
  }

  const signalEma = calculateEMA(validMacdValues, signalPeriod);
  const signalLine: (number | null)[] = new Array(data.length).fill(null);
  const histogram: (number | null)[] = new Array(data.length).fill(null);

  for (let j = 0; j < validMacdValues.length; j++) {
    const originalIndex = validMacdIndices[j];
    const sigVal = signalEma[j];
    signalLine[originalIndex] = sigVal;

    if (macdLine[originalIndex] !== null && sigVal !== null) {
      histogram[originalIndex] = (macdLine[originalIndex] as number) - sigVal;
    }
  }

  return { line: macdLine, signal: signalLine, histogram };
}

export interface BollingerBandsResult {
  middle: (number | null)[];
  upper: (number | null)[];
  lower: (number | null)[];
}

/**
 * Bollinger Bands
 */
export function calculateBollingerBands(
  data: number[],
  period: number = 20,
  stdDevMultiplier: number = 2
): BollingerBandsResult {
  const sma = calculateSMA(data, period);
  const upper: (number | null)[] = new Array(data.length).fill(null);
  const lower: (number | null)[] = new Array(data.length).fill(null);

  for (let i = period - 1; i < data.length; i++) {
    const mean = sma[i];
    if (mean === null) continue;

    let varianceSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      varianceSum += Math.pow(data[j] - mean, 2);
    }
    const stdDev = Math.sqrt(varianceSum / period);

    upper[i] = mean + stdDevMultiplier * stdDev;
    lower[i] = mean - stdDevMultiplier * stdDev;
  }

  return { middle: sma, upper, lower };
}

/**
 * Average True Range (ATR - Wilder Smoothing)
 */
export function calculateATR(candles: CandleData[], period: number = 14): (number | null)[] {
  const result: (number | null)[] = new Array(candles.length).fill(null);
  if (candles.length <= period || period <= 0) return result;

  const trueRanges: number[] = new Array(candles.length);
  trueRanges[0] = candles[0].high - candles[0].low;

  for (let i = 1; i < candles.length; i++) {
    const h = candles[i].high;
    const l = candles[i].low;
    const cp = candles[i - 1].close;
    trueRanges[i] = Math.max(h - l, Math.abs(h - cp), Math.abs(l - cp));
  }

  let trSum = 0;
  for (let i = 0; i < period; i++) {
    trSum += trueRanges[i];
  }
  let prevAtr = trSum / period;
  result[period - 1] = prevAtr;

  for (let i = period; i < candles.length; i++) {
    const currentAtr = (prevAtr * (period - 1) + trueRanges[i]) / period;
    result[i] = currentAtr;
    prevAtr = currentAtr;
  }

  return result;
}

export interface StochasticResult {
  k: (number | null)[];
  d: (number | null)[];
}

/**
 * Stochastic Oscillator (%K and %D)
 */
export function calculateStochastic(
  candles: CandleData[],
  kPeriod: number = 14,
  dPeriod: number = 3,
  slowing: number = 3
): StochasticResult {
  const kLine: (number | null)[] = new Array(candles.length).fill(null);
  if (candles.length < kPeriod) return { k: kLine, d: new Array(candles.length).fill(null) };

  const rawK: number[] = [];
  const rawKIndices: number[] = [];

  for (let i = kPeriod - 1; i < candles.length; i++) {
    let highestHigh = -Infinity;
    let lowestLow = Infinity;
    for (let j = i - kPeriod + 1; j <= i; j++) {
      if (candles[j].high > highestHigh) highestHigh = candles[j].high;
      if (candles[j].low < lowestLow) lowestLow = candles[j].low;
    }

    const range = highestHigh - lowestLow;
    const currentClose = candles[i].close;
    const val = range === 0 ? 50 : ((currentClose - lowestLow) / range) * 100;
    
    rawK.push(val);
    rawKIndices.push(i);
  }

  // Smooth raw %K if slowing > 1
  const smoothedK = slowing > 1 ? calculateSMA(rawK, slowing) : rawK.map(v => v);

  for (let m = 0; m < rawK.length; m++) {
    const origIdx = rawKIndices[m];
    kLine[origIdx] = smoothedK[m];
  }

  // Calculate %D (SMA of %K)
  const validK = smoothedK.filter((v): v is number => v !== null);
  const dSma = calculateSMA(validK, dPeriod);

  const dLine: (number | null)[] = new Array(candles.length).fill(null);
  let validKIdx = 0;
  for (let m = 0; m < rawK.length; m++) {
    if (smoothedK[m] !== null) {
      const origIdx = rawKIndices[m];
      dLine[origIdx] = dSma[validKIdx];
      validKIdx++;
    }
  }

  return { k: kLine, d: dLine };
}

export interface DonchianResult {
  upper: (number | null)[];
  middle: (number | null)[];
  lower: (number | null)[];
}

/**
 * Donchian Channels
 */
export function calculateDonchian(candles: CandleData[], period: number = 20): DonchianResult {
  const upper: (number | null)[] = new Array(candles.length).fill(null);
  const middle: (number | null)[] = new Array(candles.length).fill(null);
  const lower: (number | null)[] = new Array(candles.length).fill(null);

  if (candles.length < period) return { upper, middle, lower };

  for (let i = period - 1; i < candles.length; i++) {
    let highestHigh = -Infinity;
    let lowestLow = Infinity;

    for (let j = i - period + 1; j <= i; j++) {
      if (candles[j].high > highestHigh) highestHigh = candles[j].high;
      if (candles[j].low < lowestLow) lowestLow = candles[j].low;
    }

    upper[i] = highestHigh;
    lower[i] = lowestLow;
    middle[i] = (highestHigh + lowestLow) / 2;
  }

  return { upper, middle, lower };
}

export interface SupertrendResult {
  supertrend: (number | null)[];
  direction: (1 | -1 | null)[];
}

/**
 * Supertrend Indicator
 */
export function calculateSupertrend(
  candles: CandleData[],
  period: number = 10,
  multiplier: number = 3
): SupertrendResult {
  const supertrend: (number | null)[] = new Array(candles.length).fill(null);
  const direction: (1 | -1 | null)[] = new Array(candles.length).fill(null);

  const atr = calculateATR(candles, period);
  if (candles.length < period) return { supertrend, direction };

  let prevUpper = 0;
  let prevLower = 0;
  let prevSupertrend = 0;
  let prevDir: 1 | -1 = 1;

  for (let i = period - 1; i < candles.length; i++) {
    const hl2 = (candles[i].high + candles[i].low) / 2;
    const currentAtr = atr[i] || 0;

    let basicUpper = hl2 + multiplier * currentAtr;
    let basicLower = hl2 - multiplier * currentAtr;

    let finalUpper = basicUpper;
    let finalLower = basicLower;

    if (i > period - 1) {
      if (basicUpper < prevUpper || candles[i - 1].close > prevUpper) {
        finalUpper = basicUpper;
      } else {
        finalUpper = prevUpper;
      }

      if (basicLower > prevLower || candles[i - 1].close < prevLower) {
        finalLower = basicLower;
      } else {
        finalLower = prevLower;
      }
    }

    let currentDir: 1 | -1 = prevDir;
    if (i === period - 1) {
      currentDir = candles[i].close > finalUpper ? 1 : -1;
    } else {
      if (prevSupertrend === prevUpper) {
        currentDir = candles[i].close > finalUpper ? 1 : -1;
      } else {
        currentDir = candles[i].close < finalLower ? -1 : 1;
      }
    }

    const currentST = currentDir === 1 ? finalLower : finalUpper;

    supertrend[i] = currentST;
    direction[i] = currentDir;

    prevUpper = finalUpper;
    prevLower = finalLower;
    prevSupertrend = currentST;
    prevDir = currentDir;
  }

  return { supertrend, direction };
}

/**
 * Volume Weighted Average Price (VWAP - Session Reset at 00:00 UTC)
 */
export function calculateVWAP(candles: CandleData[]): (number | null)[] {
  const result: (number | null)[] = new Array(candles.length).fill(null);
  if (candles.length === 0) return result;

  let cumulativePriceVolume = 0;
  let cumulativeVolume = 0;
  let lastDayStr = '';

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const dateObj = new Date(c.timestamp);
    const currentDayStr = `${dateObj.getUTCFullYear()}-${dateObj.getUTCMonth()}-${dateObj.getUTCDate()}`;

    // Reset cumulative sums on new day
    if (currentDayStr !== lastDayStr) {
      cumulativePriceVolume = 0;
      cumulativeVolume = 0;
      lastDayStr = currentDayStr;
    }

    const typicalPrice = (c.high + c.low + c.close) / 3;
    const vol = c.volume || 1;

    cumulativePriceVolume += typicalPrice * vol;
    cumulativeVolume += vol;

    result[i] = cumulativePriceVolume / cumulativeVolume;
  }

  return result;
}
