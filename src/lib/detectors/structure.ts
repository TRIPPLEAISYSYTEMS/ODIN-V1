import { calculateATR, type CandleData } from '../indicators';
import type { ZoneFreshnessStatus } from '../../types/scout';
import {
  detectCausalLiquiditySweeps,
  detectSwings,
  type FairValueGap,
  type SwingPoint,
} from './index';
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

export type SwingStructureTag = 'HH' | 'HL' | 'LH' | 'LL' | 'SH' | 'SL';

export interface LabeledSwingPoint extends SwingPoint {
  structureLabel: SwingStructureTag;
  timestamp: number;
}

export interface PivotOrderBlock {
  id: string;
  pivotIndex: number;
  candleIndex: number;
  type: 'BULLISH' | 'BEARISH';
  method: 'PIVOT';
  top: number;
  bottom: number;
  midpoint: number;
  confirmationBarIndex: number;
  status: ZoneFreshnessStatus;
  firstTapBarIndex?: number;
  mitigatedBarIndex?: number;
}

export type LiquidityKind = 'BSL' | 'SSL' | 'EQH' | 'EQL' | 'PDH' | 'PDL' | 'SWEEP';

export interface NearbyLiquidityLevel {
  id: string;
  kind: LiquidityKind;
  side: 'BUY_SIDE' | 'SELL_SIDE';
  label: string;
  price: number;
  timestamp: number;
  distance: number;
  swept: boolean;
  timeframeRole?: 'HTF' | 'LTF';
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

/**
 * Classifies causal Swing Highs and Swing Lows into market structure sequence labels:
 * HH (Higher High), LH (Lower High), HL (Higher Low), LL (Lower Low).
 */
export function classifySwingStructure(
  candles: CandleData[],
  swings: SwingPoint[]
): LabeledSwingPoint[] {
  if (!Array.isArray(candles) || candles.length === 0 || !Array.isArray(swings) || swings.length === 0) {
    return [];
  }

  const ordered = [...swings].sort((a, b) => a.index - b.index);
  let prevHigh: SwingPoint | null = null;
  let prevLow: SwingPoint | null = null;
  const labeled: LabeledSwingPoint[] = [];

  for (const sw of ordered) {
    const timestamp = candles[sw.index]?.timestamp ?? candles[candles.length - 1].timestamp;
    let structureLabel: SwingStructureTag;

    if (sw.type === 'HIGH') {
      if (!prevHigh) {
        structureLabel = 'SH';
      } else {
        structureLabel = sw.price > prevHigh.price ? 'HH' : 'LH';
      }
      prevHigh = sw;
    } else {
      if (!prevLow) {
        structureLabel = 'SL';
      } else {
        structureLabel = sw.price > prevLow.price ? 'HL' : 'LL';
      }
      prevLow = sw;
    }

    labeled.push({
      ...sw,
      structureLabel,
      timestamp,
    });
  }

  return labeled;
}

/**
 * Pivot-Method Order Block (OB) Detector — Strictly causal:
 * Anchors each Order Block at a confirmed Swing Pivot candle (preferring the opposing candle at/adjacent to the pivot extreme)
 * that precedes a confirmed impulsive break away from the pivot (`close > obCandle.high` for Bullish Pivot OB from Swing Low;
 * `close < obCandle.low` for Bearish Pivot OB from Swing High).
 */
export function detectPivotOrderBlocks(
  candles: CandleData[],
  options: {
    leftBars?: number;
    rightBars?: number;
    minImpulseAtr?: number;
    maxConfirmBars?: number;
    swings?: SwingPoint[];
    atrSeries?: (number | null)[];
  } = {}
): PivotOrderBlock[] {
  if (!Array.isArray(candles) || candles.length < 5) return [];

  const leftBars = Math.max(1, Math.floor(options.leftBars ?? 2));
  const rightBars = Math.max(1, Math.floor(options.rightBars ?? 2));
  const minImpulseAtr = Math.max(0.25, options.minImpulseAtr ?? 0.65);
  const maxConfirmBars = Math.max(3, Math.floor(options.maxConfirmBars ?? 14));
  const swings = options.swings ?? detectSwings(candles, leftBars, rightBars);
  if (swings.length === 0) return [];

  const atr = options.atrSeries ?? calculateATR(candles, 14);
  const fallbackAtr = Math.max(1e-6, (candles[0].high - candles[0].low) || 0.0005);
  const seen = new Set<string>();
  const results: PivotOrderBlock[] = [];

  for (const sw of swings) {
    const p = sw.index;
    const minAdj = Math.max(0, p - 1);
    const maxAdj = Math.min(candles.length - 1, p + 1);

    if (sw.type === 'LOW') {
      // Bullish Pivot OB anchored at swing low pivot (preferring bearish candle at pivot base)
      let obIdx = p;
      const candidates = [p, p - 1, p + 1].filter((idx) => idx >= minAdj && idx <= maxAdj);
      const bearishCandidate = candidates.find((idx) => candles[idx].close < candles[idx].open);
      if (bearishCandidate !== undefined) obIdx = bearishCandidate;

      const obBar = candles[obIdx];
      const top = Math.max(obBar.high, candles[p].high);
      const bottom = Math.min(obBar.low, candles[p].low);
      if (!(top > bottom)) continue;

      const priorHigh = Math.max(
        candles[Math.max(0, p - 1)].high,
        candles[Math.max(0, p - 2)].high
      );
      let confirmedAt = -1;
      const startCheck = Math.max(sw.confirmationBarIndex, obIdx + 1);
      const endCheck = Math.min(candles.length - 1, p + maxConfirmBars);

      for (let k = startCheck; k <= endCheck; k++) {
        const bar = candles[k];
        const barAtr = atr[k] || atr[k - 1] || fallbackAtr;
        const bullBody = bar.close - bar.open;
        if (bar.close > top && (bullBody >= minImpulseAtr * barAtr || bar.close > priorHigh)) {
          confirmedAt = k;
          break;
        }
      }
      if (confirmedAt === -1) continue;

      const key = `BULLISH:${obIdx}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const freshness = evaluateZoneFreshness(candles, top, bottom, 'BULLISH', confirmedAt);
      results.push({
        id: `pivot-ob-bull-${obIdx}`,
        pivotIndex: p,
        candleIndex: obIdx,
        type: 'BULLISH',
        method: 'PIVOT',
        top,
        bottom,
        midpoint: (top + bottom) / 2,
        confirmationBarIndex: confirmedAt,
        status: freshness.status,
        ...(freshness.firstTapBarIndex !== undefined ? { firstTapBarIndex: freshness.firstTapBarIndex } : {}),
        ...(freshness.mitigatedBarIndex !== undefined ? { mitigatedBarIndex: freshness.mitigatedBarIndex } : {}),
      });
    } else {
      // Bearish Pivot OB anchored at swing high pivot (preferring bullish candle at pivot peak)
      let obIdx = p;
      const candidates = [p, p - 1, p + 1].filter((idx) => idx >= minAdj && idx <= maxAdj);
      const bullishCandidate = candidates.find((idx) => candles[idx].close > candles[idx].open);
      if (bullishCandidate !== undefined) obIdx = bullishCandidate;

      const obBar = candles[obIdx];
      const top = Math.max(obBar.high, candles[p].high);
      const bottom = Math.min(obBar.low, candles[p].low);
      if (!(top > bottom)) continue;

      const priorLow = Math.min(
        candles[Math.max(0, p - 1)].low,
        candles[Math.max(0, p - 2)].low
      );
      let confirmedAt = -1;
      const startCheck = Math.max(sw.confirmationBarIndex, obIdx + 1);
      const endCheck = Math.min(candles.length - 1, p + maxConfirmBars);

      for (let k = startCheck; k <= endCheck; k++) {
        const bar = candles[k];
        const barAtr = atr[k] || atr[k - 1] || fallbackAtr;
        const bearBody = bar.open - bar.close;
        if (bar.close < bottom && (bearBody >= minImpulseAtr * barAtr || bar.close < priorLow)) {
          confirmedAt = k;
          break;
        }
      }
      if (confirmedAt === -1) continue;

      const key = `BEARISH:${obIdx}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const freshness = evaluateZoneFreshness(candles, top, bottom, 'BEARISH', confirmedAt);
      results.push({
        id: `pivot-ob-bear-${obIdx}`,
        pivotIndex: p,
        candleIndex: obIdx,
        type: 'BEARISH',
        method: 'PIVOT',
        top,
        bottom,
        midpoint: (top + bottom) / 2,
        confirmationBarIndex: confirmedAt,
        status: freshness.status,
        ...(freshness.firstTapBarIndex !== undefined ? { firstTapBarIndex: freshness.firstTapBarIndex } : {}),
        ...(freshness.mitigatedBarIndex !== undefined ? { mitigatedBarIndex: freshness.mitigatedBarIndex } : {}),
      });
    }
  }

  return results;
}

const LIQUIDITY_DAY_MS = 86_400_000;

/**
 * Identifies nearby resting and swept Buy-Side (BSL / EQH / PDH) and Sell-Side (SSL / EQL / PDL)
 * liquidity pools ranked by proximity to the current reference price.
 */
export function detectNearbyLiquidityLevels(
  candles: CandleData[],
  options: {
    referencePrice?: number;
    swings?: SwingPoint[];
    atrSeries?: (number | null)[];
    timeframeRole?: 'HTF' | 'LTF';
    maxLevels?: number;
  } = {}
): NearbyLiquidityLevel[] {
  if (!Array.isArray(candles) || candles.length < 3) return [];

  const lastBar = candles[candles.length - 1];
  const refPrice = options.referencePrice ?? lastBar.close;
  const swings = options.swings ?? detectSwings(candles, 2, 2);
  const atr = options.atrSeries ?? calculateATR(candles, 14);
  const lastAtr = atr[candles.length - 1] || Math.max(1e-5, lastBar.high - lastBar.low || 0.0005);
  const eqTolerance = lastAtr * 0.35;
  const dedupeTolerance = lastAtr * 0.15;
  const tfRole = options.timeframeRole ?? 'LTF';

  const candidates: NearbyLiquidityLevel[] = [];

  // 1. Recent causal sweeps
  const sweeps = detectCausalLiquiditySweeps(candles, { swings, atrSeries: atr }).slice(-4);
  for (const sw of sweeps) {
    const ts = candles[sw.index]?.timestamp ?? lastBar.timestamp;
    const isBull = sw.type === 'BULLISH_SWEEP';
    candidates.push({
      id: `liq-sweep-${tfRole.toLowerCase()}-${sw.referenceLevelName}-${sw.index}`,
      kind: 'SWEEP',
      side: isBull ? 'SELL_SIDE' : 'BUY_SIDE',
      label: `Swept ${sw.referenceLevelName} (${isBull ? 'SSL' : 'BSL'})`,
      price: sw.sweptPrice,
      timestamp: ts,
      distance: Math.abs(sw.sweptPrice - refPrice),
      swept: true,
      timeframeRole: tfRole,
    });
  }

  // 2. Equal Highs (EQH) & Equal Lows (EQL) across confirmed swings
  const highSwings = swings.filter((s) => s.type === 'HIGH');
  const lowSwings = swings.filter((s) => s.type === 'LOW');

  for (let i = highSwings.length - 1; i >= 1; i--) {
    let matched = false;
    for (let j = i - 1; j >= 0; j--) {
      if (Math.abs(highSwings[i].price - highSwings[j].price) <= eqTolerance) {
        const eqPrice = Math.max(highSwings[i].price, highSwings[j].price);
        const startCheck = Math.max(highSwings[i].confirmationBarIndex, highSwings[j].confirmationBarIndex) + 1;
        let untaken = true;
        for (let k = startCheck; k < candles.length; k++) {
          if (candles[k].close > eqPrice) {
            untaken = false;
            break;
          }
        }
        if (untaken) {
          candidates.push({
            id: `liq-eqh-${tfRole.toLowerCase()}-${highSwings[j].index}-${highSwings[i].index}`,
            kind: 'EQH',
            side: 'BUY_SIDE',
            label: `${tfRole === 'HTF' ? 'HTF ' : ''}EQH · Buy-Side Liq`,
            price: eqPrice,
            timestamp: candles[highSwings[i].index]?.timestamp ?? lastBar.timestamp,
            distance: Math.abs(eqPrice - refPrice),
            swept: false,
            timeframeRole: tfRole,
          });
          matched = true;
          break;
        }
      }
    }
    if (matched) break;
  }

  for (let i = lowSwings.length - 1; i >= 1; i--) {
    let matched = false;
    for (let j = i - 1; j >= 0; j--) {
      if (Math.abs(lowSwings[i].price - lowSwings[j].price) <= eqTolerance) {
        const eqPrice = Math.min(lowSwings[i].price, lowSwings[j].price);
        const startCheck = Math.max(lowSwings[i].confirmationBarIndex, lowSwings[j].confirmationBarIndex) + 1;
        let untaken = true;
        for (let k = startCheck; k < candles.length; k++) {
          if (candles[k].close < eqPrice) {
            untaken = false;
            break;
          }
        }
        if (untaken) {
          candidates.push({
            id: `liq-eql-${tfRole.toLowerCase()}-${lowSwings[j].index}-${lowSwings[i].index}`,
            kind: 'EQL',
            side: 'SELL_SIDE',
            label: `${tfRole === 'HTF' ? 'HTF ' : ''}EQL · Sell-Side Liq`,
            price: eqPrice,
            timestamp: candles[lowSwings[i].index]?.timestamp ?? lastBar.timestamp,
            distance: Math.abs(eqPrice - refPrice),
            swept: false,
            timeframeRole: tfRole,
          });
          matched = true;
          break;
        }
      }
    }
    if (matched) break;
  }

  // 3. Previous Day High (PDH) & Previous Day Low (PDL)
  let curDay = -1;
  let curDayHigh = -Infinity;
  let curDayLow = Infinity;
  let curDayHighTs = lastBar.timestamp;
  let curDayLowTs = lastBar.timestamp;
  let pdh: { price: number; ts: number } | null = null;
  let pdl: { price: number; ts: number } | null = null;

  for (const c of candles) {
    const utcDay = Math.floor(c.timestamp / LIQUIDITY_DAY_MS);
    if (utcDay !== curDay) {
      if (curDay !== -1 && Number.isFinite(curDayHigh) && Number.isFinite(curDayLow)) {
        pdh = { price: curDayHigh, ts: curDayHighTs };
        pdl = { price: curDayLow, ts: curDayLowTs };
      }
      curDay = utcDay;
      curDayHigh = -Infinity;
      curDayLow = Infinity;
    }
    if (c.high > curDayHigh) {
      curDayHigh = c.high;
      curDayHighTs = c.timestamp;
    }
    if (c.low < curDayLow) {
      curDayLow = c.low;
      curDayLowTs = c.timestamp;
    }
  }

  if (pdh) {
    candidates.push({
      id: `liq-pdh-${tfRole.toLowerCase()}`,
      kind: 'PDH',
      side: 'BUY_SIDE',
      label: 'PDH · Buy-Side Liq',
      price: pdh.price,
      timestamp: pdh.ts,
      distance: Math.abs(pdh.price - refPrice),
      swept: false,
      timeframeRole: tfRole,
    });
  }
  if (pdl) {
    candidates.push({
      id: `liq-pdl-${tfRole.toLowerCase()}`,
      kind: 'PDL',
      side: 'SELL_SIDE',
      label: 'PDL · Sell-Side Liq',
      price: pdl.price,
      timestamp: pdl.ts,
      distance: Math.abs(pdl.price - refPrice),
      swept: false,
      timeframeRole: tfRole,
    });
  }

  // 4. Nearest untaken Swing Highs (BSL) above price and Swing Lows (SSL) below price
  const restingBsl = highSwings
    .filter((sw) => {
      if (sw.price < refPrice - lastAtr * 0.1) return false;
      for (let k = sw.confirmationBarIndex + 1; k < candles.length; k++) {
        if (candles[k].close > sw.price) return false;
      }
      return true;
    })
    .map((sw) => ({
      id: `liq-bsl-${tfRole.toLowerCase()}-${sw.index}`,
      kind: 'BSL' as const,
      side: 'BUY_SIDE' as const,
      label: `${tfRole === 'HTF' ? 'HTF ' : 'Nearby '}BSL (Swing High)`,
      price: sw.price,
      timestamp: candles[sw.index]?.timestamp ?? lastBar.timestamp,
      distance: Math.abs(sw.price - refPrice),
      swept: false,
      timeframeRole: tfRole,
    }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 2);

  const restingSsl = lowSwings
    .filter((sw) => {
      if (sw.price > refPrice + lastAtr * 0.1) return false;
      for (let k = sw.confirmationBarIndex + 1; k < candles.length; k++) {
        if (candles[k].close < sw.price) return false;
      }
      return true;
    })
    .map((sw) => ({
      id: `liq-ssl-${tfRole.toLowerCase()}-${sw.index}`,
      kind: 'SSL' as const,
      side: 'SELL_SIDE' as const,
      label: `${tfRole === 'HTF' ? 'HTF ' : 'Nearby '}SSL (Swing Low)`,
      price: sw.price,
      timestamp: candles[sw.index]?.timestamp ?? lastBar.timestamp,
      distance: Math.abs(sw.price - refPrice),
      swept: false,
      timeframeRole: tfRole,
    }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 2);

  candidates.push(...restingBsl, ...restingSsl);

  // Fallback latest swings if everything else was broken
  if (restingBsl.length === 0 && highSwings.length > 0) {
    const sw = highSwings[highSwings.length - 1];
    candidates.push({
      id: `liq-bsl-latest-${tfRole.toLowerCase()}-${sw.index}`,
      kind: 'BSL',
      side: 'BUY_SIDE',
      label: `${tfRole === 'HTF' ? 'HTF ' : ''}BSL Pool (Buy-Side Liq)`,
      price: sw.price,
      timestamp: candles[sw.index]?.timestamp ?? lastBar.timestamp,
      distance: Math.abs(sw.price - refPrice),
      swept: false,
      timeframeRole: tfRole,
    });
  }
  if (restingSsl.length === 0 && lowSwings.length > 0) {
    const sw = lowSwings[lowSwings.length - 1];
    candidates.push({
      id: `liq-ssl-latest-${tfRole.toLowerCase()}-${sw.index}`,
      kind: 'SSL',
      side: 'SELL_SIDE',
      label: `${tfRole === 'HTF' ? 'HTF ' : ''}SSL Pool (Sell-Side Liq)`,
      price: sw.price,
      timestamp: candles[sw.index]?.timestamp ?? lastBar.timestamp,
      distance: Math.abs(sw.price - refPrice),
      swept: false,
      timeframeRole: tfRole,
    });
  }

  // Sort closest first (with resting nearby pools ahead of older sweeps at equal distance) and deduplicate near-identical prices
  candidates.sort((a, b) => a.distance - b.distance);
  const deduped: NearbyLiquidityLevel[] = [];
  for (const item of candidates) {
    const dup = deduped.find(
      (existing) => existing.side === item.side && Math.abs(existing.price - item.price) <= dedupeTolerance
    );
    if (!dup) {
      deduped.push(item);
    }
  }

  return deduped.slice(0, options.maxLevels ?? 8);
}
