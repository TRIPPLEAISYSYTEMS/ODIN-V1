import { CandleData } from '../indicators';
import { SwingPoint, detectSwings } from './index';

export type ChartPatternType =
  | 'DOUBLE_TOP'
  | 'DOUBLE_BOTTOM'
  | 'HEAD_AND_SHOULDERS'
  | 'INVERSE_HEAD_AND_SHOULDERS'
  | 'ASCENDING_TRIANGLE'
  | 'DESCENDING_TRIANGLE'
  | 'SYMMETRICAL_TRIANGLE'
  | 'RISING_WEDGE'
  | 'FALLING_WEDGE'
  | 'PARALLEL_CHANNEL'
  | 'BULL_FLAG'
  | 'BEAR_FLAG';

export interface ChartPattern {
  id: string;
  type: ChartPatternType;
  name: string;
  direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  points: Array<{ index: number; price: number }>;
  necklinePrice?: number;
  targetPrice?: number;
  confirmationBarIndex: number;
  confidence: number; // 0..100
}

export type CandlestickPatternType =
  | 'BULLISH_ENGULFING'
  | 'BEARISH_ENGULFING'
  | 'HAMMER'
  | 'SHOOTING_STAR'
  | 'DOJI'
  | 'MORNING_STAR'
  | 'EVENING_STAR'
  | 'BULLISH_PIN_BAR'
  | 'BEARISH_PIN_BAR'
  | 'INSIDE_BAR';

export interface CandlestickPattern {
  index: number;
  type: CandlestickPatternType;
  name: string;
  direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  price: number;
  confirmationBarIndex: number;
  confidence: number;
}

function pctDiff(a: number, b: number): number {
  const denom = Math.max(Math.abs(a), Math.abs(b), 1e-8);
  return Math.abs(a - b) / denom;
}

function slope(p1: SwingPoint, p2: SwingPoint): number {
  const dx = Math.max(1, p2.index - p1.index);
  return (p2.price - p1.price) / dx;
}

/**
 * Strictly causal Chart Pattern Detector using confirmed swing highs & lows.
 */
export function detectChartPatterns(
  candles: CandleData[],
  providedSwings?: SwingPoint[]
): ChartPattern[] {
  if (candles.length < 15) return [];
  const swings = providedSwings ?? detectSwings(candles, 2, 2);
  const highs = swings.filter((s) => s.type === 'HIGH');
  const lows = swings.filter((s) => s.type === 'LOW');
  const patterns: ChartPattern[] = [];

  // 1. Double Tops
  for (let i = 1; i < highs.length; i++) {
    const h1 = highs[i - 1];
    const h2 = highs[i];
    if (h2.index - h1.index < 4 || h2.index - h1.index > 60) continue;
    if (pctDiff(h1.price, h2.price) <= 0.006) {
      const valley = lows.find((l) => l.index > h1.index && l.index < h2.index);
      if (valley && valley.price < Math.min(h1.price, h2.price)) {
        const height = Math.max(h1.price, h2.price) - valley.price;
        patterns.push({
          id: `cp-dt-${h1.index}-${h2.index}`,
          type: 'DOUBLE_TOP',
          name: 'Double Top',
          direction: 'BEARISH',
          points: [
            { index: h1.index, price: h1.price },
            { index: valley.index, price: valley.price },
            { index: h2.index, price: h2.price },
          ],
          necklinePrice: valley.price,
          targetPrice: valley.price - height,
          confirmationBarIndex: h2.confirmationBarIndex,
          confidence: Math.round(85 - pctDiff(h1.price, h2.price) * 3000),
        });
      }
    }
  }

  // 2. Double Bottoms
  for (let i = 1; i < lows.length; i++) {
    const l1 = lows[i - 1];
    const l2 = lows[i];
    if (l2.index - l1.index < 4 || l2.index - l1.index > 60) continue;
    if (pctDiff(l1.price, l2.price) <= 0.006) {
      const peak = highs.find((h) => h.index > l1.index && h.index < l2.index);
      if (peak && peak.price > Math.max(l1.price, l2.price)) {
        const height = peak.price - Math.min(l1.price, l2.price);
        patterns.push({
          id: `cp-db-${l1.index}-${l2.index}`,
          type: 'DOUBLE_BOTTOM',
          name: 'Double Bottom',
          direction: 'BULLISH',
          points: [
            { index: l1.index, price: l1.price },
            { index: peak.index, price: peak.price },
            { index: l2.index, price: l2.price },
          ],
          necklinePrice: peak.price,
          targetPrice: peak.price + height,
          confirmationBarIndex: l2.confirmationBarIndex,
          confidence: Math.round(85 - pctDiff(l1.price, l2.price) * 3000),
        });
      }
    }
  }

  // 3. Head & Shoulders
  for (let i = 2; i < highs.length; i++) {
    const ls = highs[i - 2];
    const head = highs[i - 1];
    const rs = highs[i];
    if (head.price > ls.price && head.price > rs.price && pctDiff(ls.price, rs.price) <= 0.012) {
      const v1 = lows.find((l) => l.index > ls.index && l.index < head.index);
      const v2 = lows.find((l) => l.index > head.index && l.index < rs.index);
      if (v1 && v2) {
        const neckline = (v1.price + v2.price) / 2;
        patterns.push({
          id: `cp-hs-${ls.index}-${rs.index}`,
          type: 'HEAD_AND_SHOULDERS',
          name: 'Head & Shoulders',
          direction: 'BEARISH',
          points: [
            { index: ls.index, price: ls.price },
            { index: v1.index, price: v1.price },
            { index: head.index, price: head.price },
            { index: v2.index, price: v2.price },
            { index: rs.index, price: rs.price },
          ],
          necklinePrice: neckline,
          targetPrice: neckline - (head.price - neckline),
          confirmationBarIndex: rs.confirmationBarIndex,
          confidence: 82,
        });
      }
    }
  }

  // 4. Inverse Head & Shoulders
  for (let i = 2; i < lows.length; i++) {
    const ls = lows[i - 2];
    const head = lows[i - 1];
    const rs = lows[i];
    if (head.price < ls.price && head.price < rs.price && pctDiff(ls.price, rs.price) <= 0.012) {
      const p1 = highs.find((h) => h.index > ls.index && h.index < head.index);
      const p2 = highs.find((h) => h.index > head.index && h.index < rs.index);
      if (p1 && p2) {
        const neckline = (p1.price + p2.price) / 2;
        patterns.push({
          id: `cp-ihs-${ls.index}-${rs.index}`,
          type: 'INVERSE_HEAD_AND_SHOULDERS',
          name: 'Inverse H&S',
          direction: 'BULLISH',
          points: [
            { index: ls.index, price: ls.price },
            { index: p1.index, price: p1.price },
            { index: head.index, price: head.price },
            { index: p2.index, price: p2.price },
            { index: rs.index, price: rs.price },
          ],
          necklinePrice: neckline,
          targetPrice: neckline + (neckline - head.price),
          confirmationBarIndex: rs.confirmationBarIndex,
          confidence: 82,
        });
      }
    }
  }

  // 5. Triangles, Wedges & Channels (using recent pairs of swing highs and lows)
  if (highs.length >= 2 && lows.length >= 2) {
    for (let i = 1; i < highs.length; i++) {
      const h1 = highs[i - 1];
      const h2 = highs[i];
      const pairedLows = lows.filter((l) => l.index >= h1.index - 6 && l.index <= h2.index + 6);
      if (pairedLows.length < 2) continue;
      const l1 = pairedLows[0];
      const l2 = pairedLows[pairedLows.length - 1];

      const highSlope = slope(h1, h2);
      const lowSlope = slope(l1, l2);
      const flatHigh = pctDiff(h1.price, h2.price) <= 0.004;
      const flatLow = pctDiff(l1.price, l2.price) <= 0.004;
      const confBar = Math.max(h2.confirmationBarIndex, l2.confirmationBarIndex);

      if (flatHigh && lowSlope > 0) {
        patterns.push({
          id: `cp-at-${h1.index}-${h2.index}`,
          type: 'ASCENDING_TRIANGLE',
          name: 'Ascending Triangle',
          direction: 'BULLISH',
          points: [
            { index: h1.index, price: h1.price },
            { index: h2.index, price: h2.price },
            { index: l1.index, price: l1.price },
            { index: l2.index, price: l2.price },
          ],
          confirmationBarIndex: confBar,
          confidence: 78,
        });
      } else if (flatLow && highSlope < 0) {
        patterns.push({
          id: `cp-dtri-${h1.index}-${h2.index}`,
          type: 'DESCENDING_TRIANGLE',
          name: 'Descending Triangle',
          direction: 'BEARISH',
          points: [
            { index: h1.index, price: h1.price },
            { index: h2.index, price: h2.price },
            { index: l1.index, price: l1.price },
            { index: l2.index, price: l2.price },
          ],
          confirmationBarIndex: confBar,
          confidence: 78,
        });
      } else if (highSlope < 0 && lowSlope > 0) {
        patterns.push({
          id: `cp-stri-${h1.index}-${h2.index}`,
          type: 'SYMMETRICAL_TRIANGLE',
          name: 'Symmetrical Triangle',
          direction: 'NEUTRAL',
          points: [
            { index: h1.index, price: h1.price },
            { index: h2.index, price: h2.price },
            { index: l1.index, price: l1.price },
            { index: l2.index, price: l2.price },
          ],
          confirmationBarIndex: confBar,
          confidence: 74,
        });
      } else if (highSlope > 0 && lowSlope > 0 && lowSlope > highSlope * 1.15) {
        patterns.push({
          id: `cp-rw-${h1.index}-${h2.index}`,
          type: 'RISING_WEDGE',
          name: 'Rising Wedge',
          direction: 'BEARISH',
          points: [
            { index: h1.index, price: h1.price },
            { index: h2.index, price: h2.price },
            { index: l1.index, price: l1.price },
            { index: l2.index, price: l2.price },
          ],
          confirmationBarIndex: confBar,
          confidence: 76,
        });
      } else if (highSlope < 0 && lowSlope < 0 && highSlope < lowSlope * 1.15) {
        patterns.push({
          id: `cp-fw-${h1.index}-${h2.index}`,
          type: 'FALLING_WEDGE',
          name: 'Falling Wedge',
          direction: 'BULLISH',
          points: [
            { index: h1.index, price: h1.price },
            { index: h2.index, price: h2.price },
            { index: l1.index, price: l1.price },
            { index: l2.index, price: l2.price },
          ],
          confirmationBarIndex: confBar,
          confidence: 76,
        });
      } else if (
        highSlope !== 0 &&
        lowSlope !== 0 &&
        Math.sign(highSlope) === Math.sign(lowSlope) &&
        pctDiff(highSlope, lowSlope) < 0.35
      ) {
        // Check for Bull/Bear Flag if preceded by sharp impulse
        const preStart = Math.max(0, Math.min(h1.index, l1.index) - 8);
        const poleDelta = candles[Math.min(h1.index, l1.index)].close - candles[preStart].open;
        const avgRange = Math.max(1e-6, Math.abs(h1.price - l1.price));
        if (highSlope < 0 && poleDelta > avgRange * 1.2) {
          patterns.push({
            id: `cp-bflag-${h1.index}-${h2.index}`,
            type: 'BULL_FLAG',
            name: 'Bull Flag',
            direction: 'BULLISH',
            points: [
              { index: h1.index, price: h1.price },
              { index: h2.index, price: h2.price },
              { index: l1.index, price: l1.price },
              { index: l2.index, price: l2.price },
            ],
            confirmationBarIndex: confBar,
            confidence: 77,
          });
        } else if (highSlope > 0 && -poleDelta > avgRange * 1.2) {
          patterns.push({
            id: `cp-sflag-${h1.index}-${h2.index}`,
            type: 'BEAR_FLAG',
            name: 'Bear Flag',
            direction: 'BEARISH',
            points: [
              { index: h1.index, price: h1.price },
              { index: h2.index, price: h2.price },
              { index: l1.index, price: l1.price },
              { index: l2.index, price: l2.price },
            ],
            confirmationBarIndex: confBar,
            confidence: 77,
          });
        } else {
          patterns.push({
            id: `cp-chan-${h1.index}-${h2.index}`,
            type: 'PARALLEL_CHANNEL',
            name: 'Channel',
            direction: highSlope > 0 ? 'BULLISH' : 'BEARISH',
            points: [
              { index: h1.index, price: h1.price },
              { index: h2.index, price: h2.price },
              { index: l1.index, price: l1.price },
              { index: l2.index, price: l2.price },
            ],
            confirmationBarIndex: confBar,
            confidence: 72,
          });
        }
      }
    }
  }

  // Deduplicate overlapping pattern IDs and limit recent density
  return patterns.slice(-24);
}

/**
 * Strictly causal Candlestick Pattern Detector.
 */
export function detectCandlestickPatterns(candles: CandleData[]): CandlestickPattern[] {
  const out: CandlestickPattern[] = [];
  if (candles.length < 3) return out;

  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const prev = candles[i - 1];
    const range = Math.max(1e-8, c.high - c.low);
    const body = Math.abs(c.close - c.open);
    const upperWick = c.high - Math.max(c.open, c.close);
    const lowerWick = Math.min(c.open, c.close) - c.low;
    const isBull = c.close > c.open;
    const isBear = c.close < c.open;
    const prevBody = Math.abs(prev.close - prev.open);

    // Engulfing
    if (prev.close < prev.open && isBull && c.open <= prev.close && c.close >= prev.open && body > prevBody) {
      out.push({
        index: i,
        type: 'BULLISH_ENGULFING',
        name: 'Bull Engulf',
        direction: 'BULLISH',
        price: c.low,
        confirmationBarIndex: i,
        confidence: 82,
      });
      continue;
    }
    if (prev.close > prev.open && isBear && c.open >= prev.close && c.close <= prev.open && body > prevBody) {
      out.push({
        index: i,
        type: 'BEARISH_ENGULFING',
        name: 'Bear Engulf',
        direction: 'BEARISH',
        price: c.high,
        confirmationBarIndex: i,
        confidence: 82,
      });
      continue;
    }

    // Hammer / Bullish Pin Bar
    if (lowerWick >= body * 2.2 && upperWick <= range * 0.2 && body > 0) {
      const isPin = lowerWick >= range * 0.6;
      out.push({
        index: i,
        type: isPin ? 'BULLISH_PIN_BAR' : 'HAMMER',
        name: isPin ? 'Bull Pin' : 'Hammer',
        direction: 'BULLISH',
        price: c.low,
        confirmationBarIndex: i,
        confidence: isPin ? 80 : 75,
      });
      continue;
    }

    // Shooting Star / Bearish Pin Bar
    if (upperWick >= body * 2.2 && lowerWick <= range * 0.2 && body > 0) {
      const isPin = upperWick >= range * 0.6;
      out.push({
        index: i,
        type: isPin ? 'BEARISH_PIN_BAR' : 'SHOOTING_STAR',
        name: isPin ? 'Bear Pin' : 'Shooting Star',
        direction: 'BEARISH',
        price: c.high,
        confirmationBarIndex: i,
        confidence: isPin ? 80 : 75,
      });
      continue;
    }

    // Morning Star / Evening Star (3-bar)
    if (i >= 2) {
      const b0 = candles[i - 2];
      const b1 = candles[i - 1];
      const b0Body = Math.abs(b0.close - b0.open);
      const b1Body = Math.abs(b1.close - b1.open);
      if (
        b0.close < b0.open &&
        b0Body > 0 &&
        b1Body <= b0Body * 0.45 &&
        isBull &&
        c.close > (b0.open + b0.close) / 2
      ) {
        out.push({
          index: i,
          type: 'MORNING_STAR',
          name: 'Morning Star',
          direction: 'BULLISH',
          price: c.low,
          confirmationBarIndex: i,
          confidence: 84,
        });
        continue;
      }
      if (
        b0.close > b0.open &&
        b0Body > 0 &&
        b1Body <= b0Body * 0.45 &&
        isBear &&
        c.close < (b0.open + b0.close) / 2
      ) {
        out.push({
          index: i,
          type: 'EVENING_STAR',
          name: 'Evening Star',
          direction: 'BEARISH',
          price: c.high,
          confirmationBarIndex: i,
          confidence: 84,
        });
        continue;
      }
    }

    // Doji
    if (body <= range * 0.1) {
      out.push({
        index: i,
        type: 'DOJI',
        name: 'Doji',
        direction: 'NEUTRAL',
        price: c.high,
        confirmationBarIndex: i,
        confidence: 70,
      });
      continue;
    }

    // Inside Bar
    if (c.high <= prev.high && c.low >= prev.low) {
      out.push({
        index: i,
        type: 'INSIDE_BAR',
        name: 'Inside Bar',
        direction: 'NEUTRAL',
        price: c.high,
        confirmationBarIndex: i,
        confidence: 72,
      });
    }
  }

  return out;
}
