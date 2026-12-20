import type { CandleData } from '../indicators';
import type { ZoneFreshnessStatus } from '../../types/scout';
import type { FairValueGap, SwingPoint } from './index';
import { evaluateZoneFreshness } from './supplyDemand';

export interface BreakOfStructure {
  index: number; // Bar index where close broke prior confirmed swing
  type: 'BULLISH' | 'BEARISH'; // Continuation break aligned with prevailing trend
  brokenSwing: SwingPoint;
  breakPrice: number; // Close price confirming the break
  levelPrice: number; // Broken swing price (horizontal BOS line)
  confirmationBarIndex: number;
}

export interface InverseFairValueGap {
  id: string;
  sourceFvgEndIndex: number;
  originalType: 'BULLISH' | 'BEARISH';
  type: 'BULLISH' | 'BEARISH'; // Inverted polarity (broken Bullish FVG -> Bearish IFVG, and vice versa)
  top: number;
  bottom: number;
  midpoint: number;
  inversionBarIndex: number; // First closed bar that closed strictly through the distal edge
  confirmationBarIndex: number;
  status: ZoneFreshnessStatus;
  firstTapBarIndex?: number;
  mitigatedBarIndex?: number;
}

/**
 * Strictly causal Break of Structure (BOS) detector.
 * Tracks prevailing directional trend from confirmed swing breaks:
 * - A close above a confirmed swing high while trend is already BULLISH (or first continuation break) is a Bullish BOS.
 * - A close below a confirmed swing low while trend is already BEARISH is a Bearish BOS.
 * - Opposite-direction breaks flip trend state (MSS/CHoCH) and establish the new trend for subsequent BOS continuations.
 * Zero look-ahead: only swings with confirmationBarIndex <= i are visible at bar i.
 */
export function detectBreakOfStructure(
  candles: CandleData[],
  swings: SwingPoint[]
): BreakOfStructure[] {
  const results: BreakOfStructure[] = [];
  if (candles.length === 0 || swings.length === 0) return results;

  let lastSwingHigh: SwingPoint | undefined;
  let lastSwingLow: SwingPoint | undefined;
  let swingPtr = 0;
  let trend: 'BULLISH' | 'BEARISH' | 'NONE' = 'NONE';
  const brokenSwingIndices = new Set<number>();

  for (let i = 0; i < candles.length; i++) {
    while (swingPtr < swings.length && swings[swingPtr].confirmationBarIndex <= i) {
      const sw = swings[swingPtr];
      if (sw.type === 'HIGH') lastSwingHigh = sw;
      if (sw.type === 'LOW') lastSwingLow = sw;
      swingPtr++;
    }

    const c = candles[i];

    if (lastSwingHigh && c.close > lastSwingHigh.price && !brokenSwingIndices.has(lastSwingHigh.index)) {
      if (trend === 'BULLISH') {
        results.push({
          index: i,
          type: 'BULLISH',
          brokenSwing: lastSwingHigh,
          breakPrice: c.close,
          levelPrice: lastSwingHigh.price,
          confirmationBarIndex: i,
        });
      }
      trend = 'BULLISH';
      brokenSwingIndices.add(lastSwingHigh.index);
    } else if (lastSwingLow && c.close < lastSwingLow.price && !brokenSwingIndices.has(lastSwingLow.index)) {
      if (trend === 'BEARISH') {
        results.push({
          index: i,
          type: 'BEARISH',
          brokenSwing: lastSwingLow,
          breakPrice: c.close,
          levelPrice: lastSwingLow.price,
          confirmationBarIndex: i,
        });
      }
      trend = 'BEARISH';
      brokenSwingIndices.add(lastSwingLow.index);
    }
  }

  return results;
}

/**
 * Strictly causal Inverse Fair Value Gap (IFVG) detector.
 * Detects when an existing causal FVG is invalidated by a closed candle closing strictly past its distal edge:
 * - Bullish FVG with close < fvg.bottom flips into a BEARISH IFVG (resistance / supply imbalance).
 * - Bearish FVG with close > fvg.top flips into a BULLISH IFVG (support / demand imbalance).
 * Freshness of the inverted gap is then evaluated strictly on bars after `inversionBarIndex`.
 */
export function detectInverseFairValueGaps(
  candles: CandleData[],
  fvgs: FairValueGap[]
): InverseFairValueGap[] {
  const results: InverseFairValueGap[] = [];
  if (candles.length < 4 || fvgs.length === 0) return results;

  for (const fvg of fvgs) {
    let inversionBarIndex = -1;
    for (let i = fvg.confirmationBarIndex + 1; i < candles.length; i++) {
      const c = candles[i];
      if (fvg.type === 'BULLISH' && c.close < fvg.bottom) {
        inversionBarIndex = i;
        break;
      }
      if (fvg.type === 'BEARISH' && c.close > fvg.top) {
        inversionBarIndex = i;
        break;
      }
    }

    if (inversionBarIndex === -1) continue;

    const invertedType: 'BULLISH' | 'BEARISH' = fvg.type === 'BULLISH' ? 'BEARISH' : 'BULLISH';
    const freshness = evaluateZoneFreshness(
      candles,
      fvg.top,
      fvg.bottom,
      invertedType,
      inversionBarIndex
    );

    results.push({
      id: `ifvg-${invertedType.toLowerCase()}-${fvg.endIndex}-${inversionBarIndex}`,
      sourceFvgEndIndex: fvg.endIndex,
      originalType: fvg.type,
      type: invertedType,
      top: fvg.top,
      bottom: fvg.bottom,
      midpoint: fvg.midpoint,
      inversionBarIndex,
      confirmationBarIndex: inversionBarIndex,
      status: freshness.status,
      ...(freshness.firstTapBarIndex !== undefined ? { firstTapBarIndex: freshness.firstTapBarIndex } : {}),
      ...(freshness.mitigatedBarIndex !== undefined ? { mitigatedBarIndex: freshness.mitigatedBarIndex } : {}),
    });
  }

  return results;
}
