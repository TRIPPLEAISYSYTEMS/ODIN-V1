import {
  detectBreakOfStructure,
  detectCausalLiquiditySweeps,
  detectFairValueGap,
  detectInverseFairValueGaps,
  detectMarketStructureShift,
  detectOrderBlocks,
  detectSupplyDemandZones,
  detectSwings,
  evaluateZoneFreshness,
} from '../detectors';
import { calculateATR, type CandleData } from '../indicators';
import type { Timeframe } from '../../types/trade';
import type {
  ScoutChartFocus,
  ScoutChartOverlay,
  ScoutFibLevel,
  ScoutFibZone,
  ScoutSwingAnchor,
} from '../../types/scout';

const STANDARD_FIB_RATIOS: ReadonlyArray<{ ratio: number; label: string; isGoldenZone?: boolean }> = [
  { ratio: 0, label: '0.0%' },
  { ratio: 0.236, label: '23.6%' },
  { ratio: 0.382, label: '38.2%' },
  { ratio: 0.5, label: '50.0% EQ' },
  { ratio: 0.618, label: '61.8% Golden', isGoldenZone: true },
  { ratio: 0.705, label: '70.5% OTE', isGoldenZone: true },
  { ratio: 0.786, label: '78.6% OTE', isGoldenZone: true },
  { ratio: 1, label: '100.0%' },
  { ratio: -0.272, label: '-27.2% Ext' },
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
}

/**
 * Computes all 7 ICT/SMC structural markup categories directly from real OHLC candles:
 * BOS & MSS lines, Order Blocks (OB), FVGs, Inverse FVGs (IFVG), Supply & Demand zones,
 * Liquidity pools/sweeps, and Fib retracement with Discount / Equilibrium / Premium zones.
 */
export function computeFullTradeMarkups(params: {
  pair: string;
  candles: CandleData[];
  direction: 'BULLISH' | 'BEARISH';
  decimals?: number;
  minFvgAtr?: number;
  minImpulseAtr?: number;
}): ComputeFullTradeMarkupsResult {
  const {
    pair,
    candles,
    direction,
    minFvgAtr = 0.2,
    minImpulseAtr = 1.0,
  } = params;
  const lastBar = candles[candles.length - 1];
  const decimals = params.decimals ?? getMarkupPriceDecimals(pair, lastBar?.close);
  const overlays: ScoutChartOverlay[] = [];

  if (!candles || candles.length === 0) {
    return { overlays, fibLevels: [] };
  }

  const lastTs = lastBar.timestamp;
  const barStep =
    candles.length >= 2
      ? Math.max(60_000, lastBar.timestamp - candles[candles.length - 2].timestamp)
      : 300_000;
  const endExtendTs = lastTs + barStep * 12;

  const atr = calculateATR(candles, 14);
  const swings = detectSwings(candles, 2, 2);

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

  // 2. Order Blocks (OB)
  const obs = detectOrderBlocks(candles, {
    minSizeAtr: Math.max(0.7, minImpulseAtr - 0.2),
    atrSeries: atr,
  });
  const activeObs = obs
    .map((ob) => ({
      ob,
      fresh: evaluateZoneFreshness(candles, ob.top, ob.bottom, ob.type, ob.confirmationBarIndex),
    }))
    .filter(({ fresh }) => fresh.status !== 'MITIGATED')
    .slice(-4)
    .reverse();
  for (const { ob, fresh } of activeObs) {
    overlays.push({
      kind: 'zone',
      id: `mk-ob-${ob.type}-${ob.candleIndex}`,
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

  // 6. Liquidity Pools & Causal Sweeps (Buy-side / Sell-side swings, PDH/PDL, Sweeps)
  const sweeps = detectCausalLiquiditySweeps(candles, { swings, atrSeries: atr }).slice(-4).reverse();
  for (const sw of sweeps) {
    const swTs = candles[sw.index]?.timestamp ?? lastTs;
    overlays.push({
      kind: 'line',
      id: `mk-liq-sweep-${sw.referenceLevelName}-${sw.index}`,
      category: 'LIQUIDITY',
      label: `${sw.referenceLevelName} Sweep (${sw.type === 'BULLISH_SWEEP' ? 'SSL' : 'BSL'})`,
      color: sw.type === 'BULLISH_SWEEP' ? '#22d3ee' : '#f472b6',
      price: roundMarkupPrice(sw.sweptPrice, decimals),
      startTs: swTs,
      endTs: endExtendTs,
      dashed: true,
    });
  }

  // Include active Buy-Side Liquidity (BSL) and Sell-Side Liquidity (SSL) swing pools if distinct
  const latestHighSwing = [...swings].reverse().find((s) => s.type === 'HIGH');
  const latestLowSwing = [...swings].reverse().find((s) => s.type === 'LOW');
  if (latestHighSwing) {
    overlays.push({
      kind: 'line',
      id: `mk-liq-bsl-${latestHighSwing.index}`,
      category: 'LIQUIDITY',
      label: 'BSL Pool (Buy-Side Liq)',
      color: '#f472b6',
      price: roundMarkupPrice(latestHighSwing.price, decimals),
      startTs: candles[latestHighSwing.index]?.timestamp ?? lastTs,
      endTs: endExtendTs,
      dashed: true,
    });
  }
  if (latestLowSwing) {
    overlays.push({
      kind: 'line',
      id: `mk-liq-ssl-${latestLowSwing.index}`,
      category: 'LIQUIDITY',
      label: 'SSL Pool (Sell-Side Liq)',
      color: '#22d3ee',
      price: roundMarkupPrice(latestLowSwing.price, decimals),
      startTs: candles[latestLowSwing.index]?.timestamp ?? lastTs,
      endTs: endExtendTs,
      dashed: true,
    });
  }

  // 7. Swing High / Swing Low & Fibonacci Retracement (Discount / Equilibrium / Premium)
  const majorSwings = findMajorSwingAnchors(candles, decimals);
  const swingHigh = majorSwings?.swingHigh;
  const swingLow = majorSwings?.swingLow;
  const fibLevels =
    swingHigh && swingLow
      ? computeDiscountPremiumFibLevels(swingHigh.price, swingLow.price, direction, decimals)
      : [];

  if (swingHigh) {
    overlays.push(
      {
        kind: 'marker',
        id: 'ov-swing-high-marker',
        category: 'SWING',
        label: `SH ${swingHigh.price}`,
        color: '#f43f5e',
        price: swingHigh.price,
        timestamp: swingHigh.timestamp,
        position: 'above',
      },
      {
        kind: 'line',
        id: 'ov-swing-high-line',
        category: 'SWING',
        label: `Swing High ${swingHigh.price}`,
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
        label: `SL ${swingLow.price}`,
        color: '#10b981',
        price: swingLow.price,
        timestamp: swingLow.timestamp,
        position: 'below',
      },
      {
        kind: 'line',
        id: 'ov-swing-low-line',
        category: 'SWING',
        label: `Swing Low ${swingLow.price}`,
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
      label: 'Fib Retracement (Discount / Premium)',
      swingHigh,
      swingLow,
      direction,
      levels: fibLevels,
    });
  }

  return { overlays, swingHigh, swingLow, fibLevels };
}

export interface BuildTradeChartFocusInput {
  id: string;
  source: 'SCOUT' | 'BACKTEST';
  pair: string;
  timeframe: Timeframe;
  direction: 'BULLISH' | 'BEARISH';
  candles: CandleData[];
  entryPrice: number;
  stopLossPrice: number;
  takeProfitPrice: number;
  exitPrice?: number;
  entryTime?: number;
  exitTime?: number;
  primaryLabel?: string;
  tradeId?: string;
}

/**
 * Builds a complete `ScoutChartFocus` payload for any Backtest or Scout trade,
 * including all 7 ICT/SMC structural markup categories and Discount/Premium Fib zones.
 */
export function buildTradeChartFocus(input: BuildTradeChartFocusInput): ScoutChartFocus {
  const {
    id,
    source,
    pair,
    timeframe,
    direction,
    candles,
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

  const markups = computeFullTradeMarkups({
    pair,
    candles: analysisCandles,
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
      label: 'Fib Retracement (Discount / Premium)',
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
    direction,
    primaryLabel:
      primaryLabel ||
      `${source === 'BACKTEST' ? 'Backtest' : 'Scout'} ${direction === 'BULLISH' ? 'BUY' : 'SELL'} (${entryZone})`,
    windowStartTs,
    windowEndTs,
    swingHigh,
    swingLow,
    fibLevels,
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
