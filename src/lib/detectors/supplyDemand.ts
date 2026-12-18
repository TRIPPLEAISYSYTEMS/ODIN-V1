import { CandleData, calculateATR } from '../indicators';
import type { SupplyDemandPattern, SupplyDemandZone, ZoneFreshnessStatus } from '../../types/scout';

export interface SupplyDemandOptions {
  minImpulseAtr?: number;
  maxBaseBars?: number;
  baseMaxBodyAtr?: number;
  atrSeries?: (number | null)[];
}

/**
 * Tracks a causal zone's freshness lifecycle (`FRESH` -> `TAPPED` -> `MITIGATED`)
 * strictly using closed bars occurring AFTER `confirmationBarIndex`.
 */
export function evaluateZoneFreshness(
  candles: CandleData[],
  top: number,
  bottom: number,
  direction: 'BULLISH' | 'BEARISH',
  confirmationBarIndex: number
): { status: ZoneFreshnessStatus; firstTapBarIndex?: number; mitigatedBarIndex?: number } {
  let firstTapBarIndex: number | undefined;
  let mitigatedBarIndex: number | undefined;

  for (let i = confirmationBarIndex + 1; i < candles.length; i++) {
    const c = candles[i];
    if (direction === 'BULLISH') {
      // Demand / Bullish FVG / Bullish OB: invalidated when a bar closes strictly below bottom (distal edge)
      if (c.close < bottom) {
        mitigatedBarIndex = i;
        if (firstTapBarIndex === undefined) firstTapBarIndex = i;
        return { status: 'MITIGATED', firstTapBarIndex, mitigatedBarIndex };
      }
      // Fresh tap when low touches or enters [bottom, top]
      if (firstTapBarIndex === undefined && c.low <= top && c.high >= bottom) {
        firstTapBarIndex = i;
      }
    } else {
      // Supply / Bearish FVG / Bearish OB: invalidated when a bar closes strictly above top (distal edge)
      if (c.close > top) {
        mitigatedBarIndex = i;
        if (firstTapBarIndex === undefined) firstTapBarIndex = i;
        return { status: 'MITIGATED', firstTapBarIndex, mitigatedBarIndex };
      }
      // Fresh tap when high touches or enters [bottom, top]
      if (firstTapBarIndex === undefined && c.high >= bottom && c.low <= top) {
        firstTapBarIndex = i;
      }
    }
  }

  if (firstTapBarIndex !== undefined) {
    return { status: 'TAPPED', firstTapBarIndex };
  }
  return { status: 'FRESH' };
}

/**
 * Strictly causal Supply & Demand Zone detector.
 * Identifies consolidation bases (1..maxBaseBars small-body candles) followed by an impulsive
 * departure candle whose directional body is >= minImpulseAtr * ATR[i], classifying into
 * DBR / RBR (Demand) and RBD / DBD (Supply). Also computes current freshness lifecycle.
 */
export function detectSupplyDemandZones(
  candles: CandleData[],
  options: SupplyDemandOptions = {}
): SupplyDemandZone[] {
  const minImpulseAtr = Math.max(0.4, options.minImpulseAtr ?? 1.2);
  const maxBaseBars = Math.min(5, Math.max(1, Math.floor(options.maxBaseBars ?? 3)));
  const baseMaxBodyAtr = Math.max(0.25, options.baseMaxBodyAtr ?? 0.75);

  if (candles.length < 6) return [];

  const atr = options.atrSeries ?? calculateATR(candles, 14);
  const fallbackAtr = Math.max(1e-6, candles[0].high - candles[0].low || 0.0005);
  const zones: SupplyDemandZone[] = [];

  let i = 3;
  while (i < candles.length) {
    const legOut = candles[i];
    const currentAtr = atr[i] || atr[i - 1] || fallbackAtr;
    const legBody = legOut.close - legOut.open;
    const absLegBody = Math.abs(legBody);

    if (currentAtr <= 0 || absLegBody < minImpulseAtr * currentAtr) {
      i++;
      continue;
    }

    const isBullLegOut = legBody > 0;

    // Walk backward from i - 1 to collect 1..maxBaseBars tight basing candles
    let baseEnd = i - 1;
    let baseStart = -1;
    for (let j = baseEnd; j >= Math.max(1, i - maxBaseBars); j--) {
      const b = candles[j];
      const bAtr = atr[j] || currentAtr;
      const bBody = Math.abs(b.close - b.open);
      if (bBody <= baseMaxBodyAtr * bAtr) {
        baseStart = j;
      } else {
        break;
      }
    }

    if (baseStart === -1) {
      i++;
      continue;
    }

    // Confirm leg-in direction strictly before the base
    const legInIdx = baseStart - 1;
    const legInBody = candles[legInIdx].close - candles[legInIdx].open;
    const isBullLegIn = legInBody >= 0;

    let top = -Infinity;
    let bottom = Infinity;
    for (let k = baseStart; k <= baseEnd; k++) {
      if (candles[k].high > top) top = candles[k].high;
      if (candles[k].low < bottom) bottom = candles[k].low;
    }

    // Require non-zero zone height
    if (!Number.isFinite(top) || !Number.isFinite(bottom) || top <= bottom) {
      i++;
      continue;
    }

    let pattern: SupplyDemandPattern;
    if (isBullLegOut) {
      pattern = isBullLegIn ? 'RBR' : 'DBR';
    } else {
      pattern = isBullLegIn ? 'RBD' : 'DBD';
    }

    const type = isBullLegOut ? 'DEMAND' : 'SUPPLY';
    const freshness = evaluateZoneFreshness(
      candles,
      top,
      bottom,
      isBullLegOut ? 'BULLISH' : 'BEARISH',
      i
    );

    zones.push({
      id: `sd-${type.toLowerCase()}-${baseStart}-${i}`,
      type,
      pattern,
      baseStartIndex: baseStart,
      baseEndIndex: baseEnd,
      confirmationBarIndex: i,
      top,
      bottom,
      proximal: isBullLegOut ? top : bottom,
      distal: isBullLegOut ? bottom : top,
      midpoint: (top + bottom) / 2,
      impulseAtrRatio: Number((absLegBody / currentAtr).toFixed(2)),
      status: freshness.status,
      firstTapBarIndex: freshness.firstTapBarIndex,
      mitigatedBarIndex: freshness.mitigatedBarIndex,
    });

    // Advance past this impulse bar so adjacent bases don't duplicate
    i++;
  }

  return zones;
}
