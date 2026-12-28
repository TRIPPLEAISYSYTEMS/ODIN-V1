import {
  classifySwingStructure,
  detectBreakOfStructure,
  detectFairValueGap,
  detectInverseFairValueGaps,
  detectMarketStructureShift,
  detectNearbyLiquidityLevels,
  detectOrderBlocks,
  detectPivotOrderBlocks,
  detectSupplyDemandZones,
  detectSwings,
  evaluateZoneFreshness,
} from '../detectors';
import { calculateATR, type CandleData } from '../indicators';
import type { Timeframe } from '../../types/trade';
import type {
  ScoutChartCandle,
  ScoutChartFocus,
  ScoutChartOverlay,
  ScoutFibLevel,
  ScoutFibZone,
  ScoutSwingAnchor,
} from '../../types/scout';

const STANDARD_FIB_RATIOS: ReadonlyArray<{ ratio: number; label: string; isGoldenZone?: boolean }> = [
  { ratio: 0, label: '0' },
  { ratio: 0.5, label: '0.5' },
  { ratio: 1, label: '1' },
];

export function getMarkupPriceDecimals(pair: string, samplePrice?: number): number {
  const upper = (pair || '').toUpperCase();
  if (upper.includes('JPY')) return 3;
  if (
    upper.includes('XAU') ||
    upper.includes('XAG') ||
    upper.includes('BTC') ||
    upper.includes('US30') ||
    upper.includes('NAS')
  ) {
    return 2;
  }
  if (typeof samplePrice === 'number' && Number.isFinite(samplePrice) && samplePrice >= 50) return 2;
  return 5;
}

export function roundMarkupPrice(price: number, decimals: number): number {
  if (!Number.isFinite(price)) return 0;
  return Number(price.toFixed(decimals));
}

/**
 * Aggregates LTF candles into coarse HTF buckets when explicit HTF candles are unavailable.
 */
function aggregateCandlesAsHtf(candles: CandleData[], factor: number = 4): CandleData[] {
  if (!Array.isArray(candles) || candles.length === 0) return [];
  if (candles.length < factor * 3) return candles;
  const out: CandleData[] = [];
  for (let i = 0; i < candles.length; i += factor) {
    const slice = candles.slice(i, i + factor);
    if (slice.length === 0) continue;
    let hi = -Infinity;
    let lo = Infinity;
    let vol = 0;
    for (const bar of slice) {
      if (bar.high > hi) hi = bar.high;
      if (bar.low < lo) lo = bar.low;
      vol += bar.volume ?? 0;
    }
    out.push({
      timestamp: slice[0].timestamp,
      open: slice[0].open,
      high: hi,
      low: lo,
      close: slice[slice.length - 1].close,
      volume: vol,
    });
  }
  return out.length >= 5 ? out : candles;
}

/**
 * Classifies a price relative to a swing range's 50% equilibrium.
 * In ICT/SMC pricing: strictly above midpoint = PREMIUM, strictly below = DISCOUNT, midpoint = EQUILIBRIUM.
 */
export function classifyPriceDiscountPremium(
  price: number,
  swingHigh: number,
  swingLow: number
): ScoutFibZone {
  const hi = Math.max(swingHigh, swingLow);
  const lo = Math.min(swingHigh, swingLow);
  const range = hi - lo;
  if (range <= 0 || !Number.isFinite(price)) return 'EQUILIBRIUM';
  const eq = (hi + lo) / 2;
  const eps = Math.max(range * 0.005, 1e-9);
  if (price > eq + eps) return 'PREMIUM';
  if (price < eq - eps) return 'DISCOUNT';
  return 'EQUILIBRIUM';
}

export function computeDiscountPremiumFibLevels(
  swingHighPrice: number,
  swingLowPrice: number,
  direction: 'BULLISH' | 'BEARISH',
  decimals: number = 5
): ScoutFibLevel[] {
  const high = Math.max(swingHighPrice, swingLowPrice);
  const low = Math.min(swingHighPrice, swingLowPrice);
  const range = Math.max(0, high - low);

  return STANDARD_FIB_RATIOS.map(({ ratio, label, isGoldenZone }) => {
    const rawPrice = direction === 'BULLISH' ? high - range * ratio : low + range * ratio;
    const rounded = roundMarkupPrice(rawPrice, decimals);
    const zone = classifyPriceDiscountPremium(rawPrice, high, low);
    return {
      ratio,
      label,
      price: rounded,
      zone,
      ...(isGoldenZone ? { isGoldenZone: true } : {}),
    };
  });
}

export function findMajorSwingAnchors(
  candles: CandleData[],
  decimals: number = 5
): { swingHigh: ScoutSwingAnchor; swingLow: ScoutSwingAnchor } | null {
  if (!Array.isArray(candles) || candles.length === 0) return null;
  const window = candles.slice(-120);
  const swings = detectSwings(window, 2, 2);

  let bestHighBar: { price: number; timestamp: number } | null = null;
  let bestLowBar: { price: number; timestamp: number } | null = null;

  for (const sw of swings) {
    const ts = window[sw.index]?.timestamp ?? candles[candles.length - 1].timestamp;
    if (sw.type === 'HIGH' && (!bestHighBar || sw.price >= bestHighBar.price)) {
      bestHighBar = { price: sw.price, timestamp: ts };
    }
    if (sw.type === 'LOW' && (!bestLowBar || sw.price <= bestLowBar.price)) {
      bestLowBar = { price: sw.price, timestamp: ts };
    }
  }

  // Include active unconfirmed edge bars (last 4 bars) if price already broke beyond the prior confirmed swing
  const tailBars = window.slice(-4);
  if (bestHighBar) {
    for (const c of tailBars) {
      if (c.high > bestHighBar.price) {
        bestHighBar = { price: c.high, timestamp: c.timestamp };
      }
    }
  }
  if (bestLowBar) {
    for (const c of tailBars) {
      if (c.low < bestLowBar.price) {
        bestLowBar = { price: c.low, timestamp: c.timestamp };
      }
    }
  }

  if (!bestHighBar) {
    let hi = window[0];
    for (const c of window) {
      if (c.high > hi.high) hi = c;
    }
    bestHighBar = { price: hi.high, timestamp: hi.timestamp };
  }
  if (!bestLowBar) {
    let lo = window[0];
    for (const c of window) {
      if (c.low < lo.low) lo = c;
    }
    bestLowBar = { price: lo.low, timestamp: lo.timestamp };
  }

  return {
    swingHigh: {
      type: 'HIGH',
      price: roundMarkupPrice(bestHighBar.price, decimals),
      timestamp: bestHighBar.timestamp,
    },
    swingLow: {
      type: 'LOW',
      price: roundMarkupPrice(bestLowBar.price, decimals),
      timestamp: bestLowBar.timestamp,
    },
  };
}

export interface ComputeFullTradeMarkupsResult {
  overlays: ScoutChartOverlay[];
  swingHigh?: ScoutSwingAnchor;
  swingLow?: ScoutSwingAnchor;
  fibLevels: ScoutFibLevel[];
  htfSwingHigh?: ScoutSwingAnchor;
  htfSwingLow?: ScoutSwingAnchor;
  htfFibLevels: ScoutFibLevel[];
  ltfSwingHigh?: ScoutSwingAnchor;
  ltfSwingLow?: ScoutSwingAnchor;
}

/**
 * Computes complete ICT/SMC structural markup categories directly from real OHLC candles:
 * BOS & MSS lines, Pivot-Method Order Blocks (OB), FVGs, Inverse FVGs (IFVG),
 * Supply & Demand zones, Nearby Liquidity pools/sweeps, HH/HL/LH/LL swing structure tags,
 * and HTF Swing High / Swing Low Fib Retracement with HTF Premium & Discount zones.
 */
export function computeFullTradeMarkups(params: {
  pair: string;
  candles: CandleData[];
  htfCandles?: CandleData[];
  htfTimeframe?: Timeframe;
  direction: 'BULLISH' | 'BEARISH';
  decimals?: number;
  minFvgAtr?: number;
  minImpulseAtr?: number;
}): ComputeFullTradeMarkupsResult {
  const {
    pair,
    candles,
    htfCandles,
    htfTimeframe,
    direction,
    minFvgAtr = 0.2,
    minImpulseAtr = 1.0,
  } = params;
  const lastBar = candles[candles.length - 1];
  const decimals = params.decimals ?? getMarkupPriceDecimals(pair, lastBar?.close);
  const overlays: ScoutChartOverlay[] = [];

  if (!candles || candles.length === 0) {
    return { overlays, fibLevels: [], htfFibLevels: [] };
  }

  const lastTs = lastBar.timestamp;
  const firstTs = candles[0].timestamp;
  const barStep =
    candles.length >= 2
      ? Math.max(60_000, lastBar.timestamp - candles[candles.length - 2].timestamp)
      : 300_000;
  const endExtendTs = lastTs + barStep * 12;

  const atr = calculateATR(candles, 14);
  const swings = detectSwings(candles, 2, 2);
  const effectiveHtfCandles =
    Array.isArray(htfCandles) && htfCandles.length >= 5
      ? htfCandles
      : aggregateCandlesAsHtf(candles, 4);
  const htfLabel = htfTimeframe ? htfTimeframe.toUpperCase() : 'HTF';

  // 0. Market Swing Structure Labels: HH, HL, LH, LL
  const labeledSwings = classifySwingStructure(candles, swings).slice(-12);
  for (const sw of labeledSwings) {
    const isBullStructure = sw.structureLabel === 'HH' || sw.structureLabel === 'HL' || sw.structureLabel === 'SL';
    overlays.push({
      kind: 'marker',
      id: `mk-swing-${sw.structureLabel}-${sw.index}`,
      category: 'SWING',
      label: `${sw.structureLabel} ${roundMarkupPrice(sw.price, decimals).toFixed(decimals)}`,
      color: isBullStructure ? '#10b981' : '#f43f5e',
      price: roundMarkupPrice(sw.price, decimals),
      timestamp: sw.timestamp,
      position: sw.type === 'HIGH' ? 'above' : 'below',
    });
  }

  // 1. Break of Structure (BOS) lines
  const bosList = detectBreakOfStructure(candles, swings).slice(-4).reverse();
  for (const b of bosList) {
    const startTs = candles[b.brokenSwing.index]?.timestamp ?? candles[b.index]?.timestamp ?? lastTs;
    const labelPrice = roundMarkupPrice(b.levelPrice, decimals);
    overlays.push({
      kind: 'line',
      id: `mk-bos-${b.type}-${b.index}`,
      category: 'BOS',
      label: `${b.type === 'BULLISH' ? 'Bullish' : 'Bearish'} BOS`,
      color: b.type === 'BULLISH' ? '#22d3ee' : '#fb7185',
      price: labelPrice,
      startTs,
      endTs: endExtendTs,
      dashed: false,
    });
  }

  // Market Structure Shifts (MSS) lines (kept distinct alongside BOS)
  const mssList = detectMarketStructureShift(candles, swings).slice(-3).reverse();
  for (const sh of mssList) {
    const startTs = candles[sh.brokenSwing.index]?.timestamp ?? candles[sh.index]?.timestamp ?? lastTs;
    const labelPrice = roundMarkupPrice(sh.brokenSwing.price, decimals);
    overlays.push({
      kind: 'line',
      id: `mk-mss-${sh.type}-${sh.index}`,
      category: 'MSS',
      label: `${sh.type === 'BULLISH' ? 'Bullish' : 'Bearish'} MSS`,
      color: '#fbbf24',
      price: labelPrice,
      startTs,
      endTs: endExtendTs,
      dashed: true,
    });
  }

  // 2. Order Blocks (Pivot Method prioritized, supplemented causally if no pivot OB found)
  const pivotObs = detectPivotOrderBlocks(candles, {
    minImpulseAtr: Math.max(0.55, minImpulseAtr - 0.3),
    swings,
    atrSeries: atr,
  });
  const activePivotObs = pivotObs.filter((ob) => ob.status !== 'MITIGATED');
  const pivotIndices = new Set(activePivotObs.map((ob) => `${ob.type}:${ob.candleIndex}`));

  const fallbackObs = detectOrderBlocks(candles, {
    minSizeAtr: Math.max(0.7, minImpulseAtr - 0.2),
    atrSeries: atr,
  })
    .map((ob) => ({
      ob,
      fresh: evaluateZoneFreshness(candles, ob.top, ob.bottom, ob.type, ob.confirmationBarIndex),
    }))
    .filter(
      ({ ob, fresh }) =>
        fresh.status !== 'MITIGATED' && !pivotIndices.has(`${ob.type}:${ob.candleIndex}`)
    );

  const selectedPivotObs = activePivotObs.slice(-4).reverse();
  for (const ob of selectedPivotObs) {
    overlays.push({
      kind: 'zone',
      id: `mk-ob-${ob.type}-${ob.candleIndex}`,
      category: 'OB',
      label: `${ob.type === 'BULLISH' ? 'Bullish' : 'Bearish'} Pivot OB (${ob.status})`,
      color: ob.type === 'BULLISH' ? '#38bdf8' : '#f97316',
      top: roundMarkupPrice(ob.top, decimals),
      bottom: roundMarkupPrice(ob.bottom, decimals),
      startTs: candles[ob.candleIndex]?.timestamp ?? lastTs,
      endTs: endExtendTs,
      status: ob.status,
    });
  }

  if (selectedPivotObs.length < 3) {
    const remainingSlots = 4 - selectedPivotObs.length;
    for (const { ob, fresh } of fallbackObs.slice(-remainingSlots).reverse()) {
      overlays.push({
        kind: 'zone',
        id: `mk-ob-disp-${ob.type}-${ob.candleIndex}`,
        category: 'OB',
        label: `${ob.type === 'BULLISH' ? 'Bullish' : 'Bearish'} OB (${fresh.status})`,
        color: ob.type === 'BULLISH' ? '#38bdf8' : '#f97316',
        top: roundMarkupPrice(ob.top, decimals),
        bottom: roundMarkupPrice(ob.bottom, decimals),
        startTs: candles[ob.candleIndex]?.timestamp ?? lastTs,
        endTs: endExtendTs,
        status: fresh.status,
      });
    }
  }

  // 3. Fair Value Gaps (FVG)
  const allFvgs = detectFairValueGap(candles, minFvgAtr);
  const activeFvgs = allFvgs
    .map((f) => ({
      f,
      fresh: evaluateZoneFreshness(candles, f.top, f.bottom, f.type, f.confirmationBarIndex),
    }))
    .filter(({ fresh }) => fresh.status !== 'MITIGATED')
    .slice(-4)
    .reverse();
  for (const { f, fresh } of activeFvgs) {
    overlays.push({
      kind: 'zone',
      id: `mk-fvg-${f.type}-${f.endIndex}`,
      category: 'FVG',
      label: `${f.type === 'BULLISH' ? 'Bullish' : 'Bearish'} FVG (${fresh.status})`,
      color: f.type === 'BULLISH' ? '#10b981' : '#f43f5e',
      top: roundMarkupPrice(f.top, decimals),
      bottom: roundMarkupPrice(f.bottom, decimals),
      startTs: candles[f.startIndex]?.timestamp ?? lastTs,
      endTs: endExtendTs,
      status: fresh.status,
    });
  }

  // 4. Inverse Fair Value Gaps (IFVG)
  const ifvgs = detectInverseFairValueGaps(candles, allFvgs);
  const selectedIfvgs = (
    ifvgs.filter((z) => z.status !== 'MITIGATED').length > 0
      ? ifvgs.filter((z) => z.status !== 'MITIGATED')
      : ifvgs
  )
    .slice(-4)
    .reverse();
  for (const inv of selectedIfvgs) {
    overlays.push({
      kind: 'zone',
      id: `mk-${inv.id}`,
      category: 'IFVG',
      label: `${inv.type === 'BULLISH' ? 'Bullish' : 'Bearish'} IFVG (${inv.status})`,
      color: inv.type === 'BULLISH' ? '#2dd4bf' : '#e879f9',
      top: roundMarkupPrice(inv.top, decimals),
      bottom: roundMarkupPrice(inv.bottom, decimals),
      startTs: candles[inv.inversionBarIndex]?.timestamp ?? lastTs,
      endTs: endExtendTs,
      status: inv.status,
    });
  }

  // 5. Supply & Demand Zones
  const sdZones = detectSupplyDemandZones(candles, {
    minImpulseAtr,
    atrSeries: atr,
  });
  const activeSd = sdZones
    .filter((z) => z.status !== 'MITIGATED')
    .slice(-4)
    .reverse();
  for (const z of activeSd) {
    overlays.push({
      kind: 'zone',
      id: `mk-${z.id}`,
      category: 'SUPPLY_DEMAND',
      label: `${z.type === 'DEMAND' ? 'Demand' : 'Supply'} ${z.pattern} (${z.status})`,
      color: z.type === 'DEMAND' ? '#34d399' : '#ef4444',
      top: roundMarkupPrice(z.top, decimals),
      bottom: roundMarkupPrice(z.bottom, decimals),
      startTs: candles[z.baseStartIndex]?.timestamp ?? lastTs,
      endTs: endExtendTs,
      status: z.status,
    });
  }

  // 6. Nearby Liquidity Pools & Causal Sweeps (EQH/EQL, PDH/PDL, Nearby BSL/SSL, Sweeps)
  const ltfLiquidity = detectNearbyLiquidityLevels(candles, {
    referencePrice: lastBar.close,
    swings,
    atrSeries: atr,
    timeframeRole: 'LTF',
    maxLevels: 5,
  });
  const htfLiquidity =
    effectiveHtfCandles !== candles
      ? detectNearbyLiquidityLevels(effectiveHtfCandles, {
          referencePrice: lastBar.close,
          timeframeRole: 'HTF',
          maxLevels: 3,
        })
      : [];

  const combinedLiquidity = [...ltfLiquidity, ...htfLiquidity];
  const seenLiqPrices: number[] = [];
  const lastAtr = atr[candles.length - 1] || Math.max(1e-5, lastBar.high - lastBar.low || 0.0005);

  for (const liq of combinedLiquidity) {
    const roundedPrice = roundMarkupPrice(liq.price, decimals);
    if (seenLiqPrices.some((p) => Math.abs(p - roundedPrice) <= lastAtr * 0.1)) continue;
    seenLiqPrices.push(roundedPrice);
    overlays.push({
      kind: 'line',
      id: `mk-${liq.id}`,
      category: 'LIQUIDITY',
      label: liq.label,
      color: liq.side === 'BUY_SIDE' ? '#f472b6' : '#22d3ee',
      price: roundedPrice,
      startTs: Math.max(firstTs, liq.timestamp),
      endTs: endExtendTs,
      dashed: !liq.swept,
    });
  }

  // 7. HTF + LTF Swing High / Swing Low & Fib Retracement (HTF Premium & Discount Zones)
  const ltfMajor = findMajorSwingAnchors(candles, decimals);
  const rawHtfMajor = findMajorSwingAnchors(effectiveHtfCandles, decimals) ?? ltfMajor;

  // Keep HTF swing bounds aligned with active LTF price expansion when LTF broke beyond the latest closed HTF pivot
  let htfSwingHigh = rawHtfMajor?.swingHigh;
  let htfSwingLow = rawHtfMajor?.swingLow;
  const recentLtfBars = candles.slice(-60);
  if (recentLtfBars.length > 0 && htfSwingHigh && htfSwingLow) {
    let ltfMaxBar = recentLtfBars[0];
    let ltfMinBar = recentLtfBars[0];
    for (const c of recentLtfBars) {
      if (c.high > ltfMaxBar.high) ltfMaxBar = c;
      if (c.low < ltfMinBar.low) ltfMinBar = c;
    }
    if (ltfMaxBar.high > htfSwingHigh.price) {
      htfSwingHigh = {
        type: 'HIGH',
        price: roundMarkupPrice(ltfMaxBar.high, decimals),
        timestamp: ltfMaxBar.timestamp,
      };
    }
    if (ltfMinBar.low < htfSwingLow.price) {
      htfSwingLow = {
        type: 'LOW',
        price: roundMarkupPrice(ltfMinBar.low, decimals),
        timestamp: ltfMinBar.timestamp,
      };
    }
  }

  const ltfSwingHigh = ltfMajor?.swingHigh;
  const ltfSwingLow = ltfMajor?.swingLow;

  const htfFibLevels =
    htfSwingHigh && htfSwingLow
      ? computeDiscountPremiumFibLevels(htfSwingHigh.price, htfSwingLow.price, direction, decimals)
      : [];

  // Default Fib anchors use HTF Swing High & Swing Low so Premium/Discount zones map directly to HTF structure
  const swingHigh = htfSwingHigh ?? ltfSwingHigh;
  const swingLow = htfSwingLow ?? ltfSwingLow;
  const fibLevels = htfFibLevels;

  if (htfSwingHigh && htfSwingLow && htfSwingHigh.price > htfSwingLow.price) {
    const htfEq = roundMarkupPrice((htfSwingHigh.price + htfSwingLow.price) / 2, decimals);
    const zoneStartTs = Math.min(firstTs, htfSwingHigh.timestamp, htfSwingLow.timestamp);

    overlays.push(
      {
        kind: 'zone',
        id: 'mk-htf-premium-zone',
        category: 'HTF_ZONE',
        label: `HTF ${htfLabel} Premium Zone (50%–100%)`,
        color: '#f43f5e',
        top: htfSwingHigh.price,
        bottom: htfEq,
        startTs: zoneStartTs,
        endTs: endExtendTs,
      },
      {
        kind: 'zone',
        id: 'mk-htf-discount-zone',
        category: 'HTF_ZONE',
        label: `HTF ${htfLabel} Discount Zone (0%–50%)`,
        color: '#10b981',
        top: htfEq,
        bottom: htfSwingLow.price,
        startTs: zoneStartTs,
        endTs: endExtendTs,
      }
    );
  }

  if (swingHigh) {
    overlays.push(
      {
        kind: 'marker',
        id: 'ov-swing-high-marker',
        category: 'SWING',
        label: `HTF ${htfLabel} SH ${swingHigh.price}`,
        color: '#f43f5e',
        price: swingHigh.price,
        timestamp: swingHigh.timestamp,
        position: 'above',
      },
      {
        kind: 'line',
        id: 'ov-swing-high-line',
        category: 'SWING',
        label: `HTF ${htfLabel} Swing High ${swingHigh.price}`,
        color: '#f43f5e',
        price: swingHigh.price,
        startTs: swingHigh.timestamp,
        endTs: endExtendTs,
        dashed: true,
      }
    );
  }
  if (swingLow) {
    overlays.push(
      {
        kind: 'marker',
        id: 'ov-swing-low-marker',
        category: 'SWING',
        label: `HTF ${htfLabel} SL ${swingLow.price}`,
        color: '#10b981',
        price: swingLow.price,
        timestamp: swingLow.timestamp,
        position: 'below',
      },
      {
        kind: 'line',
        id: 'ov-swing-low-line',
        category: 'SWING',
        label: `HTF ${htfLabel} Swing Low ${swingLow.price}`,
        color: '#10b981',
        price: swingLow.price,
        startTs: swingLow.timestamp,
        endTs: endExtendTs,
        dashed: true,
      }
    );
  }

  if (swingHigh && swingLow && fibLevels.length > 0) {
    overlays.push({
      kind: 'fib',
      id: 'ov-auto-fib',
      label: `HTF ${htfLabel} Fib Retracement (Premium / Discount)`,
      swingHigh,
      swingLow,
      direction,
      levels: fibLevels,
    });
  }

  return {
    overlays,
    swingHigh,
    swingLow,
    fibLevels,
    htfSwingHigh,
    htfSwingLow,
    htfFibLevels,
    ltfSwingHigh,
    ltfSwingLow,
  };
}

export interface BuildTradeChartFocusInput {
  id: string;
  source: 'SCOUT' | 'BACKTEST';
  pair: string;
  timeframe: Timeframe;
  htfTimeframe?: Timeframe;
  direction: 'BULLISH' | 'BEARISH';
  candles: CandleData[];
  htfCandles?: CandleData[];
  entryPrice: number;
  stopLossPrice: number;
  takeProfitPrice: number;
  exitPrice?: number;
  entryTime?: number;
  exitTime?: number;
  primaryLabel?: string;
  tradeId?: string;
}

function toScoutChartCandles(bars: CandleData[], maxCount: number = 100): ScoutChartCandle[] {
  return bars.slice(-maxCount).map((c) => ({
    timestamp: c.timestamp,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    volume: c.volume ?? 0,
  }));
}

/**
 * Builds a complete `ScoutChartFocus` payload for any Backtest or Scout trade,
 * including HTF Swing High/Low Fib Retracement, HTF Premium/Discount zones,
 * Pivot-method Order Blocks, FVGs, HH/HL/LH/LL swing structure, and Nearby Liquidity.
 */
export function buildTradeChartFocus(input: BuildTradeChartFocusInput): ScoutChartFocus {
  const {
    id,
    source,
    pair,
    timeframe,
    htfTimeframe,
    direction,
    candles,
    htfCandles,
    entryPrice,
    stopLossPrice,
    takeProfitPrice,
    exitPrice,
    entryTime,
    exitTime,
    primaryLabel,
    tradeId,
  } = input;

  const decimals = getMarkupPriceDecimals(pair, entryPrice || candles[candles.length - 1]?.close);

  // Slice causally around the trade when entryTime is provided (with generous lookback for structure & S&D)
  let analysisCandles = candles;
  if (entryTime && candles.length > 0) {
    const entryIdx = candles.findIndex((c) => c.timestamp >= entryTime);
    if (entryIdx >= 0) {
      const startIdx = Math.max(0, entryIdx - 120);
      const exitIdx = exitTime ? candles.findIndex((c) => c.timestamp >= exitTime) : entryIdx;
      const endIdx = Math.min(candles.length, Math.max(entryIdx + 1, exitIdx + 1));
      const sliced = candles.slice(startIdx, endIdx);
      if (sliced.length >= 6) {
        analysisCandles = sliced;
      }
    }
  }

  const resolvedHtfTimeframe: Timeframe =
    htfTimeframe ??
    (timeframe === '1m' ? '15m' : timeframe === '5m' ? '1h' : timeframe === '15m' ? '4h' : '1D');

  const markups = computeFullTradeMarkups({
    pair,
    candles: analysisCandles,
    htfCandles,
    htfTimeframe: resolvedHtfTimeframe,
    direction,
    decimals,
  });

  const windowStartTs =
    analysisCandles[0]?.timestamp ?? entryTime ?? Date.now() - 3_600_000;
  const windowEndTs =
    analysisCandles[analysisCandles.length - 1]?.timestamp ?? exitTime ?? Date.now();

  const fallbackHigh = Math.max(entryPrice, stopLossPrice, takeProfitPrice, exitPrice ?? entryPrice);
  const fallbackLow = Math.min(entryPrice, stopLossPrice, takeProfitPrice, exitPrice ?? entryPrice);
  const swingHigh: ScoutSwingAnchor = markups.swingHigh ?? {
    type: 'HIGH',
    price: roundMarkupPrice(fallbackHigh, decimals),
    timestamp: windowStartTs,
  };
  const swingLow: ScoutSwingAnchor = markups.swingLow ?? {
    type: 'LOW',
    price: roundMarkupPrice(fallbackLow, decimals),
    timestamp: windowEndTs,
  };
  const fibLevels =
    markups.fibLevels.length > 0
      ? markups.fibLevels
      : computeDiscountPremiumFibLevels(swingHigh.price, swingLow.price, direction, decimals);

  const entryZone = classifyPriceDiscountPremium(entryPrice, swingHigh.price, swingLow.price);

  const overlays: ScoutChartOverlay[] = [...markups.overlays];
  if (!overlays.some((o) => o.kind === 'fib')) {
    overlays.push({
      kind: 'fib',
      id: 'ov-auto-fib',
      label: `HTF ${resolvedHtfTimeframe.toUpperCase()} Fib Retracement (Premium / Discount)`,
      swingHigh,
      swingLow,
      direction,
      levels: fibLevels,
    });
  }

  overlays.push(
    {
      kind: 'line',
      id: 'ov-entry',
      category: 'PLAN',
      label: `Entry ${roundMarkupPrice(entryPrice, decimals)}`,
      color: '#f59e0b',
      price: roundMarkupPrice(entryPrice, decimals),
      startTs: entryTime ?? windowStartTs,
      endTs: windowEndTs,
    },
    {
      kind: 'line',
      id: 'ov-sl',
      category: 'PLAN',
      label: `SL ${roundMarkupPrice(stopLossPrice, decimals)}`,
      color: '#f43f5e',
      price: roundMarkupPrice(stopLossPrice, decimals),
      startTs: entryTime ?? windowStartTs,
      endTs: windowEndTs,
      dashed: true,
    },
    {
      kind: 'line',
      id: 'ov-tp',
      category: 'PLAN',
      label: `TP ${roundMarkupPrice(takeProfitPrice, decimals)}`,
      color: '#10b981',
      price: roundMarkupPrice(takeProfitPrice, decimals),
      startTs: entryTime ?? windowStartTs,
      endTs: windowEndTs,
      dashed: true,
    }
  );

  if (exitPrice !== undefined && Number.isFinite(exitPrice)) {
    overlays.push({
      kind: 'line',
      id: 'ov-exit',
      category: 'PLAN',
      label: `Exit ${roundMarkupPrice(exitPrice, decimals)}`,
      color: '#38bdf8',
      price: roundMarkupPrice(exitPrice, decimals),
      startTs: exitTime ?? windowEndTs,
      endTs: windowEndTs,
      dashed: true,
    });
  }

  return {
    alertId: id,
    pair,
    timeframe,
    htfTimeframe: resolvedHtfTimeframe,
    direction,
    primaryLabel:
      primaryLabel ||
      `${source === 'BACKTEST' ? 'Backtest' : 'Scout'} ${direction === 'BULLISH' ? 'BUY' : 'SELL'} (${entryZone})`,
    windowStartTs,
    windowEndTs,
    swingHigh,
    swingLow,
    fibLevels,
    htfSwingHigh: markups.htfSwingHigh ?? swingHigh,
    htfSwingLow: markups.htfSwingLow ?? swingLow,
    htfFibLevels: markups.htfFibLevels.length > 0 ? markups.htfFibLevels : fibLevels,
    ltfSwingHigh: markups.ltfSwingHigh,
    ltfSwingLow: markups.ltfSwingLow,
    candles: analysisCandles.length > 0 ? toScoutChartCandles(analysisCandles, 100) : undefined,
    htfCandles: htfCandles && htfCandles.length > 0 ? toScoutChartCandles(htfCandles, 80) : undefined,
    overlays,
    createdAt: Date.now(),
    source,
    tradeId,
    entryTime,
    exitTime,
    exitPrice: exitPrice !== undefined ? roundMarkupPrice(exitPrice, decimals) : undefined,
    entryZone,
  };
}
