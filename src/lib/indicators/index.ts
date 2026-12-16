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

export interface KeltnerResult {
  middle: (number | null)[];
  upper: (number | null)[];
  lower: (number | null)[];
}

export function calculateKeltnerChannels(
  candles: CandleData[],
  period: number = 20,
  atrMultiplier: number = 1.5
): KeltnerResult {
  const closes = candles.map((c) => c.close);
  const middle = calculateEMA(closes, period);
  const atr = calculateATR(candles, period);
  const upper: (number | null)[] = new Array(candles.length).fill(null);
  const lower: (number | null)[] = new Array(candles.length).fill(null);

  for (let i = 0; i < candles.length; i++) {
    if (middle[i] !== null && atr[i] !== null) {
      upper[i] = (middle[i] as number) + atrMultiplier * (atr[i] as number);
      lower[i] = (middle[i] as number) - atrMultiplier * (atr[i] as number);
    }
  }
  return { middle, upper, lower };
}

export interface ADXResult {
  adx: (number | null)[];
  plusDI: (number | null)[];
  minusDI: (number | null)[];
}

export function calculateADX(candles: CandleData[], period: number = 14): ADXResult {
  const n = candles.length;
  const adx: (number | null)[] = new Array(n).fill(null);
  const plusDI: (number | null)[] = new Array(n).fill(null);
  const minusDI: (number | null)[] = new Array(n).fill(null);
  if (n < period * 2 || period <= 0) return { adx, plusDI, minusDI };

  const tr: number[] = new Array(n).fill(0);
  const dmPlus: number[] = new Array(n).fill(0);
  const dmMinus: number[] = new Array(n).fill(0);

  for (let i = 1; i < n; i++) {
    const h = candles[i].high;
    const l = candles[i].low;
    const prevC = candles[i - 1].close;
    tr[i] = Math.max(h - l, Math.abs(h - prevC), Math.abs(l - prevC));
    const upMove = h - candles[i - 1].high;
    const downMove = candles[i - 1].low - l;
    dmPlus[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    dmMinus[i] = downMove > upMove && downMove > 0 ? downMove : 0;
  }

  let smTr = 0;
  let smPlus = 0;
  let smMinus = 0;
  for (let i = 1; i <= period; i++) {
    smTr += tr[i];
    smPlus += dmPlus[i];
    smMinus += dmMinus[i];
  }

  const dxArr: number[] = [];
  for (let i = period; i < n; i++) {
    if (i > period) {
      smTr = smTr - smTr / period + tr[i];
      smPlus = smPlus - smPlus / period + dmPlus[i];
      smMinus = smMinus - smMinus / period + dmMinus[i];
    }
    const pdi = smTr > 0 ? (smPlus / smTr) * 100 : 0;
    const mdi = smTr > 0 ? (smMinus / smTr) * 100 : 0;
    plusDI[i] = pdi;
    minusDI[i] = mdi;
    const sumDi = pdi + mdi;
    const dx = sumDi > 0 ? (Math.abs(pdi - mdi) / sumDi) * 100 : 0;
    dxArr.push(dx);

    if (dxArr.length === period) {
      adx[i] = dxArr.reduce((a, b) => a + b, 0) / period;
    } else if (dxArr.length > period && adx[i - 1] !== null) {
      adx[i] = ((adx[i - 1] as number) * (period - 1) + dx) / period;
    }
  }

  return { adx, plusDI, minusDI };
}

export function calculateCCI(candles: CandleData[], period: number = 20): (number | null)[] {
  const result: (number | null)[] = new Array(candles.length).fill(null);
  if (period <= 0 || candles.length < period) return result;
  const tp = candles.map((c) => (c.high + c.low + c.close) / 3);
  const sma = calculateSMA(tp, period);

  for (let i = period - 1; i < candles.length; i++) {
    const mean = sma[i];
    if (mean === null) continue;
    let devSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      devSum += Math.abs(tp[j] - mean);
    }
    const meanDev = devSum / period;
    result[i] = meanDev === 0 ? 0 : (tp[i] - mean) / (0.015 * meanDev);
  }
  return result;
}

export function calculateOBV(candles: CandleData[]): number[] {
  if (candles.length === 0) return [];
  const obv: number[] = new Array(candles.length).fill(0);
  obv[0] = candles[0].volume || 0;
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].close > candles[i - 1].close) {
      obv[i] = obv[i - 1] + (candles[i].volume || 0);
    } else if (candles[i].close < candles[i - 1].close) {
      obv[i] = obv[i - 1] - (candles[i].volume || 0);
    } else {
      obv[i] = obv[i - 1];
    }
  }
  return obv;
}

export function calculateMFI(candles: CandleData[], period: number = 14): (number | null)[] {
  const result: (number | null)[] = new Array(candles.length).fill(null);
  if (period <= 0 || candles.length <= period) return result;

  const tp = candles.map((c) => (c.high + c.low + c.close) / 3);
  const posFlow: number[] = new Array(candles.length).fill(0);
  const negFlow: number[] = new Array(candles.length).fill(0);

  for (let i = 1; i < candles.length; i++) {
    const mf = tp[i] * Math.max(1, candles[i].volume || 1);
    if (tp[i] >= tp[i - 1]) posFlow[i] = mf;
    else negFlow[i] = mf;
  }

  for (let i = period; i < candles.length; i++) {
    let pSum = 0;
    let nSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      pSum += posFlow[j];
      nSum += negFlow[j];
    }
    if (nSum === 0) result[i] = 100;
    else {
      const mfr = pSum / nSum;
      result[i] = 100 - 100 / (1 + mfr);
    }
  }
  return result;
}

export interface IchimokuResult {
  tenkan: (number | null)[];
  kijun: (number | null)[];
  senkouA: (number | null)[];
  senkouB: (number | null)[];
}

function midpointHL(candles: CandleData[], endIdx: number, period: number): number | null {
  if (endIdx < period - 1) return null;
  let hh = -Infinity;
  let ll = Infinity;
  for (let j = endIdx - period + 1; j <= endIdx; j++) {
    if (candles[j].high > hh) hh = candles[j].high;
    if (candles[j].low < ll) ll = candles[j].low;
  }
  return (hh + ll) / 2;
}

export function calculateIchimoku(
  candles: CandleData[],
  tenkanPeriod: number = 9,
  kijunPeriod: number = 26,
  senkouBPeriod: number = 52
): IchimokuResult {
  const n = candles.length;
  const tenkan: (number | null)[] = new Array(n).fill(null);
  const kijun: (number | null)[] = new Array(n).fill(null);
  const senkouA: (number | null)[] = new Array(n).fill(null);
  const senkouB: (number | null)[] = new Array(n).fill(null);

  for (let i = 0; i < n; i++) {
    tenkan[i] = midpointHL(candles, i, tenkanPeriod);
    kijun[i] = midpointHL(candles, i, kijunPeriod);
    if (tenkan[i] !== null && kijun[i] !== null) {
      senkouA[i] = ((tenkan[i] as number) + (kijun[i] as number)) / 2;
    }
    senkouB[i] = midpointHL(candles, i, senkouBPeriod);
  }
  return { tenkan, kijun, senkouA, senkouB };
}

export function calculatePSAR(
  candles: CandleData[],
  step: number = 0.02,
  maxStep: number = 0.2
): (number | null)[] {
  const n = candles.length;
  const psar: (number | null)[] = new Array(n).fill(null);
  if (n < 2) return psar;

  let isUp = candles[1].close >= candles[0].close;
  let af = step;
  let ep = isUp ? candles[0].high : candles[0].low;
  let sar = isUp ? candles[0].low : candles[0].high;
  psar[0] = sar;

  for (let i = 1; i < n; i++) {
    const c = candles[i];
    sar = sar + af * (ep - sar);
    if (isUp) {
      if (i >= 2) sar = Math.min(sar, candles[i - 1].low, candles[i - 2].low);
      if (c.low < sar) {
        isUp = false;
        sar = ep;
        ep = c.low;
        af = step;
      } else if (c.high > ep) {
        ep = c.high;
        af = Math.min(maxStep, af + step);
      }
    } else {
      if (i >= 2) sar = Math.max(sar, candles[i - 1].high, candles[i - 2].high);
      if (c.high > sar) {
        isUp = true;
        sar = ep;
        ep = c.high;
        af = step;
      } else if (c.low < ep) {
        ep = c.low;
        af = Math.min(maxStep, af + step);
      }
    }
    psar[i] = sar;
  }
  return psar;
}

export interface PivotPointSeries {
  pp: (number | null)[];
  r1: (number | null)[];
  s1: (number | null)[];
  r2: (number | null)[];
  s2: (number | null)[];
}

export function calculatePivotPoints(candles: CandleData[]): PivotPointSeries {
  const n = candles.length;
  const pp: (number | null)[] = new Array(n).fill(null);
  const r1: (number | null)[] = new Array(n).fill(null);
  const s1: (number | null)[] = new Array(n).fill(null);
  const r2: (number | null)[] = new Array(n).fill(null);
  const s2: (number | null)[] = new Array(n).fill(null);
  if (n === 0) return { pp, r1, s1, r2, s2 };

  let curDay = -1;
  let dayHigh = -Infinity;
  let dayLow = Infinity;
  let dayClose = candles[0].close;

  let prevP: { p: number; r1: number; s1: number; r2: number; s2: number } | null = null;

  for (let i = 0; i < n; i++) {
    const c = candles[i];
    const utcDay = Math.floor(c.timestamp / 86_400_000);
    if (utcDay !== curDay) {
      if (curDay !== -1 && Number.isFinite(dayHigh) && Number.isFinite(dayLow)) {
        const p = (dayHigh + dayLow + dayClose) / 3;
        prevP = {
          p,
          r1: 2 * p - dayLow,
          s1: 2 * p - dayHigh,
          r2: p + (dayHigh - dayLow),
          s2: p - (dayHigh - dayLow),
        };
      }
      curDay = utcDay;
      dayHigh = c.high;
      dayLow = c.low;
      dayClose = c.close;
    } else {
      if (c.high > dayHigh) dayHigh = c.high;
      if (c.low < dayLow) dayLow = c.low;
      dayClose = c.close;
    }

    if (prevP) {
      pp[i] = prevP.p;
      r1[i] = prevP.r1;
      s1[i] = prevP.s1;
      r2[i] = prevP.r2;
      s2[i] = prevP.s2;
    }
  }

  return { pp, r1, s1, r2, s2 };
}

