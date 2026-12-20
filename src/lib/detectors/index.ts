import { CandleData, calculateATR } from '../indicators';

export interface SwingPoint {
  index: number;
  type: 'HIGH' | 'LOW';
  price: number;
  confirmationBarIndex: number; // Index where rightBars closed and swing was confirmed
}

export interface MarketStructureShift {
  index: number; // Bar where close broke previous swing
  type: 'BULLISH' | 'BEARISH'; // BULLISH = broke swing high, BEARISH = broke swing low
  brokenSwing: SwingPoint;
  price: number;
  confirmationBarIndex: number;
}

export interface FairValueGap {
  startIndex: number; // i - 2
  gapIndex: number;   // i - 1
  endIndex: number;   // i (confirmation bar)
  type: 'BULLISH' | 'BEARISH';
  top: number;        // Bullish: low[i], Bearish: low[i-2]
  bottom: number;     // Bullish: high[i-2], Bearish: high[i]
  midpoint: number;
  size: number;
  confirmationBarIndex: number;
}

export interface OrderBlock {
  candleIndex: number;
  type: 'BULLISH' | 'BEARISH';
  top: number;
  bottom: number;
  confirmationBarIndex: number;
}

export interface LiquiditySweep {
  index: number; // Bar where wick swept and closed inside
  type: 'BULLISH_SWEEP' | 'BEARISH_SWEEP'; // BULLISH_SWEEP = swept low, BEARISH_SWEEP = swept high
  sweptPrice: number;
  closePrice: number;
  referenceLevelName: string;
  confirmationBarIndex: number;
}

/**
 * Swing High and Swing Low Detector with strict Confirmation Bar
 */
export function detectSwings(
  candles: CandleData[],
  leftBars: number = 3,
  rightBars: number = 3
): SwingPoint[] {
  const swings: SwingPoint[] = [];
  if (candles.length < leftBars + rightBars + 1) return swings;

  for (let i = leftBars; i < candles.length - rightBars; i++) {
    const currentHigh = candles[i].high;
    const currentLow = candles[i].low;

    let isHigh = true;
    let isLow = true;

    for (let j = i - leftBars; j <= i + rightBars; j++) {
      if (j === i) continue;
      if (candles[j].high >= currentHigh) isHigh = false;
      if (candles[j].low <= currentLow) isLow = false;
    }

    const confirmationBarIndex = i + rightBars;

    if (isHigh) {
      swings.push({
        index: i,
        type: 'HIGH',
        price: currentHigh,
        confirmationBarIndex,
      });
    } else if (isLow) {
      swings.push({
        index: i,
        type: 'LOW',
        price: currentLow,
        confirmationBarIndex,
      });
    }
  }

  return swings;
}

/**
 * Market Structure Shift (MSS) Detector - Linear O(n) implementation
 */
export function detectMarketStructureShift(
  candles: CandleData[],
  swings: SwingPoint[]
): MarketStructureShift[] {
  const shifts: MarketStructureShift[] = [];
  if (candles.length === 0 || swings.length === 0) return shifts;

  let lastSwingHigh: SwingPoint | undefined;
  let lastSwingLow: SwingPoint | undefined;
  let swingPtr = 0;
  const recordedBrokenSwings = new Set<number>();

  for (let i = 0; i < candles.length; i++) {
    while (swingPtr < swings.length && swings[swingPtr].confirmationBarIndex <= i) {
      const sw = swings[swingPtr];
      if (sw.type === 'HIGH') lastSwingHigh = sw;
      if (sw.type === 'LOW') lastSwingLow = sw;
      swingPtr++;
    }

    const c = candles[i];

    if (lastSwingHigh && c.close > lastSwingHigh.price) {
      if (!recordedBrokenSwings.has(lastSwingHigh.index)) {
        shifts.push({
          index: i,
          type: 'BULLISH',
          brokenSwing: lastSwingHigh,
          price: c.close,
          confirmationBarIndex: i,
        });
        recordedBrokenSwings.add(lastSwingHigh.index);
      }
    } else if (lastSwingLow && c.close < lastSwingLow.price) {
      if (!recordedBrokenSwings.has(lastSwingLow.index)) {
        shifts.push({
          index: i,
          type: 'BEARISH',
          brokenSwing: lastSwingLow,
          price: c.close,
          confirmationBarIndex: i,
        });
        recordedBrokenSwings.add(lastSwingLow.index);
      }
    }
  }

  return shifts;
}

/**
 * Fair Value Gap (FVG) Detector
 */
export function detectFairValueGap(
  candles: CandleData[],
  minSizeAtr: number = 0.2
): FairValueGap[] {
  const fvgs: FairValueGap[] = [];
  if (candles.length < 3) return fvgs;

  const atr = calculateATR(candles, 14);

  for (let i = 2; i < candles.length; i++) {
    const c1 = candles[i - 2];
    const c3 = candles[i];
    const currentAtr = atr[i] || 0.0010;
    const threshold = minSizeAtr * currentAtr;

    // Bullish FVG: Low of bar 3 > High of bar 1
    if (c3.low > c1.high) {
      const gapSize = c3.low - c1.high;
      if (gapSize >= threshold) {
        fvgs.push({
          startIndex: i - 2,
          gapIndex: i - 1,
          endIndex: i,
          type: 'BULLISH',
          top: c3.low,
          bottom: c1.high,
          midpoint: (c3.low + c1.high) / 2,
          size: gapSize,
          confirmationBarIndex: i,
        });
      }
    }
    // Bearish FVG: High of bar 3 < Low of bar 1
    else if (c3.high < c1.low) {
      const gapSize = c1.low - c3.high;
      if (gapSize >= threshold) {
        fvgs.push({
          startIndex: i - 2,
          gapIndex: i - 1,
          endIndex: i,
          type: 'BEARISH',
          top: c1.low,
          bottom: c3.high,
          midpoint: (c1.low + c3.high) / 2,
          size: gapSize,
          confirmationBarIndex: i,
        });
      }
    }
  }

  return fvgs;
}

/**
 * Liquidity Sweep Detector
 */
export function detectLiquiditySweep(
  candles: CandleData[],
  referenceLevels: Array<{ name: string; price: number; type: 'HIGH' | 'LOW' }>
): LiquiditySweep[] {
  const sweeps: LiquiditySweep[] = [];
  if (candles.length === 0 || referenceLevels.length === 0) return sweeps;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    for (const ref of referenceLevels) {
      if (ref.type === 'LOW') {
        // Bullish sweep: Low pierced reference low, but Close recovered above
        if (c.low < ref.price && c.close > ref.price) {
          sweeps.push({
            index: i,
            type: 'BULLISH_SWEEP',
            sweptPrice: c.low,
            closePrice: c.close,
            referenceLevelName: ref.name,
            confirmationBarIndex: i,
          });
        }
      } else if (ref.type === 'HIGH') {
        // Bearish sweep: High pierced reference high, but Close dropped below
        if (c.high > ref.price && c.close < ref.price) {
          sweeps.push({
            index: i,
            type: 'BEARISH_SWEEP',
            sweptPrice: c.high,
            closePrice: c.close,
            referenceLevelName: ref.name,
            confirmationBarIndex: i,
          });
        }
      }
    }
  }

  return sweeps;
}

/**
 * Order Block (OB) Detector — Strictly causal definition:
 * Confirmed at displacement bar `i` (i >= 1) when bar `i` prints a directional body >= minSizeAtr * ATR[i]
 * and closes beyond bar `i - 1`'s extreme (bullish: close > high[i-1]; bearish: close < low[i-1]).
 * The Order Block zone is the most recent opposing candle within `lookbackBars` strictly preceding bar `i`.
 */
export function detectOrderBlocks(
  candles: CandleData[],
  options: { lookbackBars?: number; minSizeAtr?: number; atrSeries?: (number | null)[] } = {}
): OrderBlock[] {
  const lookbackBars = Math.max(1, Math.floor(options.lookbackBars ?? 10));
  const minSizeAtr = Math.max(0, options.minSizeAtr ?? 1.0);
  const obs: OrderBlock[] = [];
  if (candles.length < 2) return obs;

  const atr = options.atrSeries ?? calculateATR(candles, 14);
  const fallbackAtr =
    candles.length > 0 ? Math.max(0.0001, (candles[0].high - candles[0].low) || 0.0005) : 0.0005;

  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const prev = candles[i - 1];
    const currentAtr = atr[i] || atr[i - 1] || fallbackAtr;
    const threshold = minSizeAtr * currentAtr;
    const minJ = Math.max(0, i - lookbackBars);

    // Bullish displacement breaking above previous bar high
    const bullBody = c.close - c.open;
    if (bullBody > 0 && bullBody >= threshold && c.close > prev.high) {
      for (let j = i - 1; j >= minJ; j--) {
        if (candles[j].close < candles[j].open) {
          obs.push({
            candleIndex: j,
            type: 'BULLISH',
            top: candles[j].high,
            bottom: candles[j].low,
            confirmationBarIndex: i,
          });
          break;
        }
      }
    }

    // Bearish displacement breaking below previous bar low
    const bearBody = c.open - c.close;
    if (bearBody > 0 && bearBody >= threshold && c.close < prev.low) {
      for (let j = i - 1; j >= minJ; j--) {
        if (candles[j].close > candles[j].open) {
          obs.push({
            candleIndex: j,
            type: 'BEARISH',
            top: candles[j].high,
            bottom: candles[j].low,
            confirmationBarIndex: i,
          });
          break;
        }
      }
    }
  }

  return obs;
}

export type SweepReferenceMode =
  | 'asianRange'
  | 'pdhl'
  | 'pwhl'
  | 'equalLevels'
  | 'confirmedSwings'
  | 'all';

const DAY_MS = 86_400_000;
const ASIAN_SESSION_MS = 6 * 3_600_000; // 00:00 - 05:59 UTC

/**
 * Causal Liquidity Sweep Detector O(N):
 * Reference levels (Asian session range 00:00-06:00 UTC, Previous Day H/L, Previous Week H/L,
 * Equal Highs/Lows within toleranceAtr * ATR, and confirmed Swings) are constructed exclusively from
 * closed bars strictly prior to bar `i`. Zero future bars are ever inspected.
 */
export function detectCausalLiquiditySweeps(
  candles: CandleData[],
  options: {
    reference?: SweepReferenceMode;
    toleranceAtr?: number;
    swings?: SwingPoint[];
    atrSeries?: (number | null)[];
  } = {}
): LiquiditySweep[] {
  const sweeps: LiquiditySweep[] = [];
  if (candles.length < 2) return sweeps;

  const mode: SweepReferenceMode = options.reference ?? 'all';
  const needAsian = mode === 'asianRange' || mode === 'all';
  const needPdhl = mode === 'pdhl' || mode === 'all';
  const needPwhl = mode === 'pwhl' || mode === 'all';
  const needEqual = mode === 'equalLevels' || mode === 'all';
  const needSwings = mode === 'confirmedSwings' || mode === 'all';

  const toleranceAtr = Math.max(0.01, options.toleranceAtr ?? 0.2);
  const atr = options.atrSeries ?? (needEqual ? calculateATR(candles, 14) : []);
  const swings = options.swings ?? (needEqual || needSwings ? detectSwings(candles, 3, 3) : []);

  let curDay = -1;
  let curDayHigh = -Infinity;
  let curDayLow = Infinity;
  let prevDayHigh: number | null = null;
  let prevDayLow: number | null = null;

  let curWeek = -1;
  let curWeekHigh = -Infinity;
  let curWeekLow = Infinity;
  let prevWeekHigh: number | null = null;
  let prevWeekLow: number | null = null;

  let asianDay = -1;
  let asianHigh = -Infinity;
  let asianLow = Infinity;
  let asianCount = 0;

  let swingPtr = 0;
  let latestSwingHigh: SwingPoint | null = null;
  let latestSwingLow: SwingPoint | null = null;
  const recentHighSwings: SwingPoint[] = [];
  const recentLowSwings: SwingPoint[] = [];

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const utcDay = Math.floor(c.timestamp / DAY_MS);
    const msInDay = c.timestamp - utcDay * DAY_MS;
    const utcWeek = Math.floor((utcDay + 3) / 7); // 1970-01-01 is Thu (idx 3) -> Monday = 0

    // Roll day accumulator cleanly BEFORE updating with bar `i`
    if (utcDay !== curDay) {
      if (curDay !== -1) {
        prevDayHigh = curDayHigh;
        prevDayLow = curDayLow;
      }
      curDay = utcDay;
      curDayHigh = -Infinity;
      curDayLow = Infinity;
      asianDay = utcDay;
      asianHigh = -Infinity;
      asianLow = Infinity;
      asianCount = 0;
    }

    if (utcWeek !== curWeek) {
      if (curWeek !== -1) {
        prevWeekHigh = curWeekHigh;
        prevWeekLow = curWeekLow;
      }
      curWeek = utcWeek;
      curWeekHigh = -Infinity;
      curWeekLow = Infinity;
    }

    // Advance swings strictly confirmed BEFORE bar i (confirmationBarIndex <= i - 1)
    if (needEqual || needSwings) {
      while (swingPtr < swings.length && swings[swingPtr].confirmationBarIndex <= i - 1) {
        const sw = swings[swingPtr];
        if (sw.type === 'HIGH') {
          latestSwingHigh = sw;
          if (needEqual) {
            recentHighSwings.push(sw);
            if (recentHighSwings.length > 20) recentHighSwings.shift();
          }
        } else {
          latestSwingLow = sw;
          if (needEqual) {
            recentLowSwings.push(sw);
            if (recentLowSwings.length > 20) recentLowSwings.shift();
          }
        }
        swingPtr++;
      }
    }

    // Check bar `i` against currently closed references strictly from `< i`
    let detected = false;
    const checkLowRef = (name: string, refPrice: number) => {
      if (detected) return;
      if (c.low < refPrice && c.close > refPrice) {
        sweeps.push({
          index: i,
          type: 'BULLISH_SWEEP',
          sweptPrice: c.low,
          closePrice: c.close,
          referenceLevelName: name,
          confirmationBarIndex: i,
        });
        detected = true;
      }
    };
    const checkHighRef = (name: string, refPrice: number) => {
      if (detected) return;
      if (c.high > refPrice && c.close < refPrice) {
        sweeps.push({
          index: i,
          type: 'BEARISH_SWEEP',
          sweptPrice: c.high,
          closePrice: c.close,
          referenceLevelName: name,
          confirmationBarIndex: i,
        });
        detected = true;
      }
    };

    // Asian session 00:00 - 05:59 UTC is closed once msInDay >= ASIAN_SESSION_MS
    if (needAsian && asianCount > 0 && asianDay === utcDay && msInDay >= ASIAN_SESSION_MS) {
      checkLowRef('AsianLow', asianLow);
      checkHighRef('AsianHigh', asianHigh);
    }

    if (needPdhl && prevDayLow !== null && prevDayHigh !== null) {
      checkLowRef('PDL', prevDayLow);
      checkHighRef('PDH', prevDayHigh);
    }

    if (needPwhl && prevWeekLow !== null && prevWeekHigh !== null) {
      checkLowRef('PWL', prevWeekLow);
      checkHighRef('PWH', prevWeekHigh);
    }

    if (needEqual) {
      const tol = toleranceAtr * (atr[i - 1] || 0.001);
      if (recentLowSwings.length >= 2) {
        for (let a = recentLowSwings.length - 1; a >= 1 && !detected; a--) {
          for (let b = a - 1; b >= 0; b--) {
            if (Math.abs(recentLowSwings[a].price - recentLowSwings[b].price) <= tol) {
              const eqLow = Math.min(recentLowSwings[a].price, recentLowSwings[b].price);
              checkLowRef('EqualLows', eqLow);
              break;
            }
          }
        }
      }
      if (recentHighSwings.length >= 2 && !detected) {
        for (let a = recentHighSwings.length - 1; a >= 1 && !detected; a--) {
          for (let b = a - 1; b >= 0; b--) {
            if (Math.abs(recentHighSwings[a].price - recentHighSwings[b].price) <= tol) {
              const eqHigh = Math.max(recentHighSwings[a].price, recentHighSwings[b].price);
              checkHighRef('EqualHighs', eqHigh);
              break;
            }
          }
        }
      }
    }

    if (needSwings && !detected) {
      if (latestSwingLow) checkLowRef('Swing LOW', latestSwingLow.price);
      if (latestSwingHigh) checkHighRef('Swing HIGH', latestSwingHigh.price);
    }

    // Update running closed-bar accumulators WITH bar `i` AFTER testing bar `i`
    if (c.high > curDayHigh) curDayHigh = c.high;
    if (c.low < curDayLow) curDayLow = c.low;
    if (c.high > curWeekHigh) curWeekHigh = c.high;
    if (c.low < curWeekLow) curWeekLow = c.low;

    if (msInDay < ASIAN_SESSION_MS) {
      if (c.high > asianHigh) asianHigh = c.high;
      if (c.low < asianLow) asianLow = c.low;
      asianCount++;
    }
  }

  return sweeps;
}

export * from './patterns';
export * from './supplyDemand';
export * from './structure';


