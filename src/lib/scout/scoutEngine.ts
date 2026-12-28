import {
  detectSwings,
  detectMarketStructureShift,
  detectFairValueGap,
  detectOrderBlocks,
  detectPivotOrderBlocks,
  detectCausalLiquiditySweeps,
  detectChartPatterns,
  detectCandlestickPatterns,
  detectSupplyDemandZones,
  evaluateZoneFreshness,
} from '../detectors';
import {
  classifyPriceDiscountPremium,
  computeDiscountPremiumFibLevels,
  computeFullTradeMarkups,
} from '../charting/tradeMarkups';
import { calculateATR, calculateEMA, type CandleData } from '../indicators';
import { evaluateStrategyIndicators, sanitizeStrategyIndicatorKeys } from './strategyIndicators';
import { classifyTradeSession } from '../tradingDay';
import type { POIType, Timeframe, Trade, UserSettings } from '../../types/trade';
import type {
  ScoutAlert,
  ScoutChartFocus,
  ScoutChartOverlay,
  ScoutCooldownMap,
  ScoutDetectorConfig,
  ScoutDetectorFamily,
  ScoutEvidenceItem,
  ScoutFibLevel,
  ScoutGateResult,
  ScoutSwingAnchor,
  ScoutTimeframePreset,
  ScoutTradeGeometry,
  ZoneFreshnessStatus,
} from '../../types/scout';

export function resolvePresetTimeframes(preset: ScoutTimeframePreset): {
  htf: Timeframe;
  ltf: Timeframe;
} {
  switch (preset) {
    case '4h/15m':
      return { htf: '4h', ltf: '15m' };
    case '15m/1m':
      return { htf: '15m', ltf: '1m' };
    case '1h/5m':
    default:
      return { htf: '1h', ltf: '5m' };
  }
}

export function getPriceDecimalsForPair(pair: string, samplePrice?: number): number {
  const upper = (pair || '').toUpperCase();
  if (upper.includes('JPY')) return 3;
  if (upper.includes('XAU') || upper.includes('XAG') || upper.includes('BTC') || upper.includes('US30') || upper.includes('NAS')) {
    return 2;
  }
  if (typeof samplePrice === 'number' && Number.isFinite(samplePrice) && samplePrice >= 50) return 2;
  return 5;
}

export function roundPrice(price: number, decimals: number): number {
  if (!Number.isFinite(price)) return 0;
  return Number(price.toFixed(decimals));
}

function getFamilyColor(family: ScoutDetectorFamily, direction: 'BULLISH' | 'BEARISH'): string {
  if (family === 'liquiditySweep') return direction === 'BULLISH' ? '#22d3ee' : '#f472b6';
  if (family === 'mss') return '#fbbf24';
  if (family === 'patterns') return '#a78bfa';
  if (family === 'orderBlock') return direction === 'BULLISH' ? '#38bdf8' : '#f97316';
  if (family === 'fvg') return direction === 'BULLISH' ? '#10b981' : '#f43f5e';
  return direction === 'BULLISH' ? '#34d399' : '#ef4444';
}

function mapFamilyToPoiType(family: ScoutDetectorFamily): POIType {
  switch (family) {
    case 'fvg':
      return 'FVG';
    case 'supplyDemand':
      return 'Supply / Demand Zone';
    case 'orderBlock':
      return 'Order Block';
    case 'liquiditySweep':
      return 'Liquidity Pool';
    case 'mss':
      return 'Flip Zone / Breaker';
    case 'patterns':
    default:
      return 'Supply / Demand Zone';
  }
}

function isZoneEventRecent(
  candlesLen: number,
  confirmationBarIndex: number,
  firstTapBarIndex: number | undefined,
  recencyBars: number
): { match: boolean; triggerEvent: 'FORMATION' | 'FIRST_TAP'; eventBarIndex: number } {
  const cutoff = Math.max(0, candlesLen - recencyBars);
  // Prefer reporting FIRST_TAP when a fresh tap occurred recently on an already-formed zone
  if (firstTapBarIndex !== undefined && firstTapBarIndex >= cutoff && firstTapBarIndex > confirmationBarIndex) {
    return { match: true, triggerEvent: 'FIRST_TAP', eventBarIndex: firstTapBarIndex };
  }
  if (confirmationBarIndex >= cutoff) {
    return { match: true, triggerEvent: 'FORMATION', eventBarIndex: confirmationBarIndex };
  }
  return { match: false, triggerEvent: 'FORMATION', eventBarIndex: confirmationBarIndex };
}

function collectHtfEvidence(
  candles: CandleData[],
  timeframe: Timeframe,
  config: ScoutDetectorConfig
): { bullish: ScoutEvidenceItem[]; bearish: ScoutEvidenceItem[] } {
  const bullish: ScoutEvidenceItem[] = [];
  const bearish: ScoutEvidenceItem[] = [];
  if (candles.length < 15) return { bullish, bearish };

  const atr = calculateATR(candles, 14);
  const closes = candles.map((c) => c.close);
  const ema50 = calculateEMA(closes, Math.min(50, Math.max(10, Math.floor(candles.length / 2))));
  const lastIdx = candles.length - 1;
  const lastBar = candles[lastIdx];
  const lastEma = ema50[lastIdx];
  const lastTs = lastBar.timestamp;

  // Baseline HTF trend alignment from EMA slope / price position
  if (lastEma !== null && Number.isFinite(lastEma)) {
    const prevEma = ema50[Math.max(0, lastIdx - 3)] ?? lastEma;
    if (lastBar.close > lastEma && lastEma >= prevEma) {
      bullish.push({
        id: `htf-trend-bull-${lastTs}`,
        family: 'mss',
        timeframeRole: 'HTF',
        timeframe,
        direction: 'BULLISH',
        label: `HTF Trend Bullish (${timeframe})`,
        detail: `Close above rising EMA (${lastEma.toFixed(5)})`,
        priceTop: lastBar.close,
        priceBottom: lastEma,
        confirmationBarIndex: lastIdx,
        timestamp: lastTs,
        triggerEvent: 'FORMATION',
      });
    } else if (lastBar.close < lastEma && lastEma <= prevEma) {
      bearish.push({
        id: `htf-trend-bear-${lastTs}`,
        family: 'mss',
        timeframeRole: 'HTF',
        timeframe,
        direction: 'BEARISH',
        label: `HTF Trend Bearish (${timeframe})`,
        detail: `Close below falling EMA (${lastEma.toFixed(5)})`,
        priceTop: lastEma,
        priceBottom: lastBar.close,
        confirmationBarIndex: lastIdx,
        timestamp: lastTs,
        triggerEvent: 'FORMATION',
      });
    }
  }

  const swings = detectSwings(candles, 2, 2);

  if (config.detectors.mss) {
    const shifts = detectMarketStructureShift(candles, swings).slice(-3);
    for (const sh of shifts) {
      const target = sh.type === 'BULLISH' ? bullish : bearish;
      target.push({
        id: `htf-mss-${sh.type}-${sh.index}`,
        family: 'mss',
        timeframeRole: 'HTF',
        timeframe,
        direction: sh.type,
        label: `HTF ${sh.type === 'BULLISH' ? 'Bullish' : 'Bearish'} MSS`,
        detail: `Broke ${sh.brokenSwing.type.toLowerCase()} swing at ${sh.brokenSwing.price}`,
        priceTop: Math.max(sh.price, sh.brokenSwing.price),
        priceBottom: Math.min(sh.price, sh.brokenSwing.price),
        confirmationBarIndex: sh.confirmationBarIndex,
        timestamp: candles[sh.confirmationBarIndex]?.timestamp ?? lastTs,
        triggerEvent: 'FORMATION',
      });
    }
  }

  if (config.detectors.supplyDemand) {
    const sdZones = detectSupplyDemandZones(candles, {
      minImpulseAtr: config.minImpulseAtr,
      atrSeries: atr,
    })
      .filter((z) => z.status !== 'MITIGATED')
      .slice(-6);
    for (const z of sdZones) {
      const dir = z.type === 'DEMAND' ? 'BULLISH' : 'BEARISH';
      const target = dir === 'BULLISH' ? bullish : bearish;
      target.push({
        id: `htf-sd-${z.id}`,
        family: 'supplyDemand',
        timeframeRole: 'HTF',
        timeframe,
        direction: dir,
        label: `HTF ${z.type === 'DEMAND' ? 'Demand' : 'Supply'} (${z.pattern})`,
        detail: `${z.status} zone · ${z.impulseAtrRatio}x ATR departure`,
        priceTop: z.top,
        priceBottom: z.bottom,
        confirmationBarIndex: z.confirmationBarIndex,
        timestamp: candles[z.confirmationBarIndex]?.timestamp ?? lastTs,
        triggerEvent: z.status === 'TAPPED' ? 'FIRST_TAP' : 'FORMATION',
        freshness: z.status,
      });
    }
  }

  if (config.detectors.fvg) {
    const fvgs = detectFairValueGap(candles, config.minFvgAtr).slice(-12);
    for (const f of fvgs) {
      const fresh = evaluateZoneFreshness(candles, f.top, f.bottom, f.type, f.confirmationBarIndex);
      if (fresh.status === 'MITIGATED') continue;
      const target = f.type === 'BULLISH' ? bullish : bearish;
      target.push({
        id: `htf-fvg-${f.type}-${f.endIndex}`,
        family: 'fvg',
        timeframeRole: 'HTF',
        timeframe,
        direction: f.type,
        label: `HTF ${f.type === 'BULLISH' ? 'Bullish' : 'Bearish'} FVG`,
        detail: `${fresh.status} imbalance on ${timeframe}`,
        priceTop: f.top,
        priceBottom: f.bottom,
        confirmationBarIndex: f.confirmationBarIndex,
        timestamp: candles[f.confirmationBarIndex]?.timestamp ?? lastTs,
        triggerEvent: fresh.status === 'TAPPED' ? 'FIRST_TAP' : 'FORMATION',
        freshness: fresh.status,
      });
    }
  }

  if (config.detectors.orderBlock) {
    const pivotObs = detectPivotOrderBlocks(candles, {
      minImpulseAtr: Math.max(0.6, config.minImpulseAtr - 0.35),
      swings,
      atrSeries: atr,
    });
    const usedIndices = new Set<string>();
    for (const ob of pivotObs.slice(-8)) {
      if (ob.status === 'MITIGATED') continue;
      usedIndices.add(`${ob.type}:${ob.candleIndex}`);
      const target = ob.type === 'BULLISH' ? bullish : bearish;
      target.push({
        id: `htf-ob-${ob.type}-${ob.candleIndex}`,
        family: 'orderBlock',
        timeframeRole: 'HTF',
        timeframe,
        direction: ob.type,
        label: `HTF ${ob.type === 'BULLISH' ? 'Bullish' : 'Bearish'} Pivot OB`,
        detail: `${ob.status} pivot order block on ${timeframe}`,
        priceTop: ob.top,
        priceBottom: ob.bottom,
        confirmationBarIndex: ob.confirmationBarIndex,
        timestamp: candles[ob.confirmationBarIndex]?.timestamp ?? lastTs,
        triggerEvent: ob.status === 'TAPPED' ? 'FIRST_TAP' : 'FORMATION',
        freshness: ob.status,
      });
    }
    const obs = detectOrderBlocks(candles, { minSizeAtr: Math.max(0.8, config.minImpulseAtr - 0.2), atrSeries: atr }).slice(-10);
    for (const ob of obs) {
      if (usedIndices.has(`${ob.type}:${ob.candleIndex}`)) continue;
      const fresh = evaluateZoneFreshness(candles, ob.top, ob.bottom, ob.type, ob.confirmationBarIndex);
      if (fresh.status === 'MITIGATED') continue;
      const target = ob.type === 'BULLISH' ? bullish : bearish;
      target.push({
        id: `htf-ob-${ob.type}-${ob.candleIndex}`,
        family: 'orderBlock',
        timeframeRole: 'HTF',
        timeframe,
        direction: ob.type,
        label: `HTF ${ob.type === 'BULLISH' ? 'Bullish' : 'Bearish'} OB`,
        detail: `${fresh.status} order block on ${timeframe}`,
        priceTop: ob.top,
        priceBottom: ob.bottom,
        confirmationBarIndex: ob.confirmationBarIndex,
        timestamp: candles[ob.confirmationBarIndex]?.timestamp ?? lastTs,
        triggerEvent: fresh.status === 'TAPPED' ? 'FIRST_TAP' : 'FORMATION',
        freshness: fresh.status,
      });
    }
  }

  if (config.detectors.liquiditySweep) {
    const sweeps = detectCausalLiquiditySweeps(candles, { swings, atrSeries: atr }).slice(-6);
    for (const sw of sweeps) {
      if (sw.confirmationBarIndex < Math.max(0, candles.length - 12)) continue;
      const dir = sw.type === 'BULLISH_SWEEP' ? 'BULLISH' : 'BEARISH';
      const target = dir === 'BULLISH' ? bullish : bearish;
      target.push({
        id: `htf-sweep-${sw.referenceLevelName}-${sw.index}`,
        family: 'liquiditySweep',
        timeframeRole: 'HTF',
        timeframe,
        direction: dir,
        label: `HTF Sweep (${sw.referenceLevelName})`,
        detail: `Wick swept ${sw.sweptPrice} and reclaimed`,
        priceTop: Math.max(sw.sweptPrice, sw.closePrice),
        priceBottom: Math.min(sw.sweptPrice, sw.closePrice),
        confirmationBarIndex: sw.confirmationBarIndex,
        timestamp: candles[sw.confirmationBarIndex]?.timestamp ?? lastTs,
        triggerEvent: 'FORMATION',
      });
    }
  }

  return { bullish, bearish };
}

function collectLtfEvidence(
  candles: CandleData[],
  timeframe: Timeframe,
  config: ScoutDetectorConfig
): { bullish: ScoutEvidenceItem[]; bearish: ScoutEvidenceItem[] } {
  const bullish: ScoutEvidenceItem[] = [];
  const bearish: ScoutEvidenceItem[] = [];
  if (candles.length < 10) return { bullish, bearish };

  const atr = calculateATR(candles, 14);
  const swings = detectSwings(candles, 2, 2);
  const recency = Math.max(4, config.recencyBars || 18);
  const cutoff = Math.max(0, candles.length - recency);

  if (config.detectors.fvg) {
    const fvgs = detectFairValueGap(candles, config.minFvgAtr);
    for (const f of fvgs) {
      const fresh = evaluateZoneFreshness(candles, f.top, f.bottom, f.type, f.confirmationBarIndex);
      if (fresh.status === 'MITIGATED') continue;
      const rec = isZoneEventRecent(candles.length, f.confirmationBarIndex, fresh.firstTapBarIndex, recency);
      if (!rec.match) continue;
      const target = f.type === 'BULLISH' ? bullish : bearish;
      target.push({
        id: `ltf-fvg-${f.type}-${f.endIndex}-${rec.triggerEvent}`,
        family: 'fvg',
        timeframeRole: 'LTF',
        timeframe,
        direction: f.type,
        label: `${f.type === 'BULLISH' ? 'Bullish' : 'Bearish'} FVG`,
        detail: rec.triggerEvent === 'FIRST_TAP' ? 'First fresh retest into gap' : 'Fresh imbalance formed',
        priceTop: f.top,
        priceBottom: f.bottom,
        confirmationBarIndex: rec.eventBarIndex,
        timestamp: candles[rec.eventBarIndex]?.timestamp ?? candles[candles.length - 1].timestamp,
        triggerEvent: rec.triggerEvent,
        freshness: fresh.status,
      });
    }
  }

  if (config.detectors.supplyDemand) {
    const sdZones = detectSupplyDemandZones(candles, {
      minImpulseAtr: config.minImpulseAtr,
      atrSeries: atr,
    });
    for (const z of sdZones) {
      if (z.status === 'MITIGATED') continue;
      const rec = isZoneEventRecent(candles.length, z.confirmationBarIndex, z.firstTapBarIndex, recency);
      if (!rec.match) continue;
      const dir = z.type === 'DEMAND' ? 'BULLISH' : 'BEARISH';
      const target = dir === 'BULLISH' ? bullish : bearish;
      target.push({
        id: `ltf-sd-${z.id}-${rec.triggerEvent}`,
        family: 'supplyDemand',
        timeframeRole: 'LTF',
        timeframe,
        direction: dir,
        label: `${z.type === 'DEMAND' ? 'Demand' : 'Supply'} Zone (${z.pattern})`,
        detail:
          rec.triggerEvent === 'FIRST_TAP'
            ? `First fresh tap · ${z.impulseAtrRatio}x ATR base`
            : `Fresh ${z.pattern} base · ${z.impulseAtrRatio}x ATR leg-out`,
        priceTop: z.top,
        priceBottom: z.bottom,
        confirmationBarIndex: rec.eventBarIndex,
        timestamp: candles[rec.eventBarIndex]?.timestamp ?? candles[candles.length - 1].timestamp,
        triggerEvent: rec.triggerEvent,
        freshness: z.status,
      });
    }
  }

  if (config.detectors.orderBlock) {
    const pivotObs = detectPivotOrderBlocks(candles, {
      minImpulseAtr: Math.max(0.6, config.minImpulseAtr - 0.35),
      swings,
      atrSeries: atr,
    });
    const usedIndices = new Set<string>();
    for (const ob of pivotObs) {
      if (ob.status === 'MITIGATED') continue;
      const rec = isZoneEventRecent(candles.length, ob.confirmationBarIndex, ob.firstTapBarIndex, recency);
      if (!rec.match) continue;
      usedIndices.add(`${ob.type}:${ob.candleIndex}`);
      const target = ob.type === 'BULLISH' ? bullish : bearish;
      target.push({
        id: `ltf-ob-${ob.type}-${ob.candleIndex}-${rec.triggerEvent}`,
        family: 'orderBlock',
        timeframeRole: 'LTF',
        timeframe,
        direction: ob.type,
        label: `${ob.type === 'BULLISH' ? 'Bullish' : 'Bearish'} Pivot OB`,
        detail: rec.triggerEvent === 'FIRST_TAP' ? 'First fresh pivot OB tap' : 'Fresh pivot order block',
        priceTop: ob.top,
        priceBottom: ob.bottom,
        confirmationBarIndex: rec.eventBarIndex,
        timestamp: candles[rec.eventBarIndex]?.timestamp ?? candles[candles.length - 1].timestamp,
        triggerEvent: rec.triggerEvent,
        freshness: ob.status,
      });
    }
    const obs = detectOrderBlocks(candles, {
      minSizeAtr: Math.max(0.8, config.minImpulseAtr - 0.2),
      atrSeries: atr,
    });
    for (const ob of obs) {
      if (usedIndices.has(`${ob.type}:${ob.candleIndex}`)) continue;
      const fresh = evaluateZoneFreshness(candles, ob.top, ob.bottom, ob.type, ob.confirmationBarIndex);
      if (fresh.status === 'MITIGATED') continue;
      const rec = isZoneEventRecent(candles.length, ob.confirmationBarIndex, fresh.firstTapBarIndex, recency);
      if (!rec.match) continue;
      const target = ob.type === 'BULLISH' ? bullish : bearish;
      target.push({
        id: `ltf-ob-${ob.type}-${ob.candleIndex}-${rec.triggerEvent}`,
        family: 'orderBlock',
        timeframeRole: 'LTF',
        timeframe,
        direction: ob.type,
        label: `${ob.type === 'BULLISH' ? 'Bullish' : 'Bearish'} Order Block`,
        detail: rec.triggerEvent === 'FIRST_TAP' ? 'First fresh OB tap' : 'Fresh OB after displacement',
        priceTop: ob.top,
        priceBottom: ob.bottom,
        confirmationBarIndex: rec.eventBarIndex,
        timestamp: candles[rec.eventBarIndex]?.timestamp ?? candles[candles.length - 1].timestamp,
        triggerEvent: rec.triggerEvent,
        freshness: fresh.status,
      });
    }
  }

  if (config.detectors.mss) {
    const shifts = detectMarketStructureShift(candles, swings);
    for (const sh of shifts) {
      if (sh.confirmationBarIndex < cutoff) continue;
      const target = sh.type === 'BULLISH' ? bullish : bearish;
      target.push({
        id: `ltf-mss-${sh.type}-${sh.index}`,
        family: 'mss',
        timeframeRole: 'LTF',
        timeframe,
        direction: sh.type,
        label: `${sh.type === 'BULLISH' ? 'Bullish' : 'Bearish'} MSS`,
        detail: `Close broke prior ${sh.brokenSwing.type.toLowerCase()} swing`,
        priceTop: Math.max(sh.price, sh.brokenSwing.price),
        priceBottom: Math.min(sh.price, sh.brokenSwing.price),
        confirmationBarIndex: sh.confirmationBarIndex,
        timestamp: candles[sh.confirmationBarIndex]?.timestamp ?? candles[candles.length - 1].timestamp,
        triggerEvent: 'FORMATION',
      });
    }
  }

  if (config.detectors.liquiditySweep) {
    const sweeps = detectCausalLiquiditySweeps(candles, { swings, atrSeries: atr });
    for (const sw of sweeps) {
      if (sw.confirmationBarIndex < cutoff) continue;
      const dir = sw.type === 'BULLISH_SWEEP' ? 'BULLISH' : 'BEARISH';
      const target = dir === 'BULLISH' ? bullish : bearish;
      target.push({
        id: `ltf-sweep-${sw.referenceLevelName}-${sw.index}`,
        family: 'liquiditySweep',
        timeframeRole: 'LTF',
        timeframe,
        direction: dir,
        label: `Liquidity Sweep (${sw.referenceLevelName})`,
        detail: `Swept ${sw.sweptPrice} and closed inside`,
        priceTop: Math.max(sw.sweptPrice, sw.closePrice),
        priceBottom: Math.min(sw.sweptPrice, sw.closePrice),
        confirmationBarIndex: sw.confirmationBarIndex,
        timestamp: candles[sw.confirmationBarIndex]?.timestamp ?? candles[candles.length - 1].timestamp,
        triggerEvent: 'FORMATION',
      });
    }
  }

  if (config.detectors.patterns) {
    const chartPats = detectChartPatterns(candles, swings);
    for (const cp of chartPats) {
      if (cp.direction === 'NEUTRAL' || cp.confirmationBarIndex < cutoff) continue;
      const target = cp.direction === 'BULLISH' ? bullish : bearish;
      target.push({
        id: `ltf-cpat-${cp.id}`,
        family: 'patterns',
        timeframeRole: 'LTF',
        timeframe,
        direction: cp.direction,
        label: cp.name,
        detail: cp.necklinePrice ? `Chart pattern · Neckline ${cp.necklinePrice}` : 'Confirmed chart pattern',
        priceTop: cp.necklinePrice ?? candles[cp.confirmationBarIndex]?.high ?? candles[candles.length - 1].high,
        priceBottom: cp.necklinePrice ?? candles[cp.confirmationBarIndex]?.low ?? candles[candles.length - 1].low,
        confirmationBarIndex: cp.confirmationBarIndex,
        timestamp: candles[cp.confirmationBarIndex]?.timestamp ?? candles[candles.length - 1].timestamp,
        triggerEvent: 'FORMATION',
      });
    }

    const candlePats = detectCandlestickPatterns(candles);
    for (const cp of candlePats) {
      if (cp.direction === 'NEUTRAL' || cp.confirmationBarIndex < cutoff) continue;
      const target = cp.direction === 'BULLISH' ? bullish : bearish;
      target.push({
        id: `ltf-kpat-${cp.type}-${cp.index}`,
        family: 'patterns',
        timeframeRole: 'LTF',
        timeframe,
        direction: cp.direction,
        label: cp.name,
        detail: `Candlestick signal on ${timeframe}`,
        priceTop: candles[cp.index]?.high ?? cp.price,
        priceBottom: candles[cp.index]?.low ?? cp.price,
        confirmationBarIndex: cp.confirmationBarIndex,
        timestamp: candles[cp.confirmationBarIndex]?.timestamp ?? candles[candles.length - 1].timestamp,
        triggerEvent: 'FORMATION',
      });
    }
  }

  // Sort most recent first
  bullish.sort((a, b) => b.confirmationBarIndex - a.confirmationBarIndex);
  bearish.sort((a, b) => b.confirmationBarIndex - a.confirmationBarIndex);
  return { bullish, bearish };
}

function buildGeometry(
  pair: string,
  direction: 'BULLISH' | 'BEARISH',
  anchor: ScoutEvidenceItem,
  candles: CandleData[],
  minTargetRR: number
): ScoutTradeGeometry {
  const decimals = getPriceDecimalsForPair(pair, candles[candles.length - 1]?.close);
  const atrSeries = calculateATR(candles, 14);
  const fallbackAtr = Math.max(1e-5, (candles[candles.length - 1]?.high - candles[candles.length - 1]?.low) || 0.0005);
  const lastAtr = atrSeries[atrSeries.length - 1] || fallbackAtr;
  const buffer = lastAtr * 0.25;

  const lastClose = candles[candles.length - 1].close;
  const zoneHeight = Math.max(0, anchor.priceTop - anchor.priceBottom);
  const isZoneAnchor = anchor.family === 'fvg' || anchor.family === 'supplyDemand' || anchor.family === 'orderBlock';

  let entryPrice: number;
  let stopLossPrice: number;

  if (direction === 'BULLISH') {
    entryPrice = isZoneAnchor ? (anchor.priceTop + anchor.priceBottom) / 2 : lastClose;
    stopLossPrice = Math.min(anchor.priceBottom, entryPrice - lastAtr * 0.6) - buffer;
  } else {
    entryPrice = isZoneAnchor ? (anchor.priceTop + anchor.priceBottom) / 2 : lastClose;
    stopLossPrice = Math.max(anchor.priceTop, entryPrice + lastAtr * 0.6) + buffer;
  }

  const risk = Math.max(Math.abs(entryPrice - stopLossPrice), lastAtr * 0.4);
  if (direction === 'BULLISH') {
    stopLossPrice = entryPrice - risk;
  } else {
    stopLossPrice = entryPrice + risk;
  }

  const targetRR = Math.max(2.0, minTargetRR || 2.0);
  const takeProfitPrice = direction === 'BULLISH' ? entryPrice + risk * targetRR : entryPrice - risk * targetRR;

  // Discount / Premium check against last 60 candles range
  const recent = candles.slice(-60);
  let hh = -Infinity;
  let ll = Infinity;
  for (const c of recent) {
    if (c.high > hh) hh = c.high;
    if (c.low < ll) ll = c.low;
  }
  const eq = Number.isFinite(hh) && Number.isFinite(ll) ? (hh + ll) / 2 : lastClose;
  const zoneType = entryPrice <= eq ? 'Discount' : 'Premium';

  const roundedEntry = roundPrice(entryPrice, decimals);
  const roundedSL = roundPrice(stopLossPrice, decimals);
  const roundedTP = roundPrice(takeProfitPrice, decimals);
  const actualRisk = Math.abs(roundedEntry - roundedSL);
  const projectedRR = actualRisk > 0 ? Number((Math.abs(roundedTP - roundedEntry) / actualRisk).toFixed(2)) : targetRR;

  return {
    entryPrice: roundedEntry,
    stopLossPrice: roundedSL,
    takeProfitPrice: roundedTP,
    projectedRR,
    invalidationNote:
      direction === 'BULLISH'
        ? `Invalidated on close below ${roundedSL.toFixed(decimals)} (distal edge + buffer)`
        : `Invalidated on close above ${roundedSL.toFixed(decimals)} (distal edge + buffer)`,
    zoneType,
    primaryPoiType: mapFamilyToPoiType(anchor.family),
    htfBias: direction === 'BULLISH' ? 'Bullish' : 'Bearish',
    direction: direction === 'BULLISH' ? 'BUY' : 'SELL',
  };
}

export function computeFibRetracementLevels(
  swingHighPrice: number,
  swingLowPrice: number,
  direction: 'BULLISH' | 'BEARISH',
  decimals: number = 5
): ScoutFibLevel[] {
  return computeDiscountPremiumFibLevels(swingHighPrice, swingLowPrice, direction, decimals);
}

export function detectMajorSwingHighLow(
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
      price: roundPrice(bestHighBar.price, decimals),
      timestamp: bestHighBar.timestamp,
    },
    swingLow: {
      type: 'LOW',
      price: roundPrice(bestLowBar.price, decimals),
      timestamp: bestLowBar.timestamp,
    },
  };
}

function buildOverlaysForAlert(
  evidence: ScoutEvidenceItem[],
  geometry: ScoutTradeGeometry,
  candles: CandleData[],
  swingHigh?: ScoutSwingAnchor,
  swingLow?: ScoutSwingAnchor,
  fibLevels?: ScoutFibLevel[],
  direction?: 'BULLISH' | 'BEARISH'
): ScoutChartOverlay[] {
  const overlays: ScoutChartOverlay[] = [];
  const lastTs = candles[candles.length - 1]?.timestamp ?? Date.now();
  const barStep =
    candles.length >= 2 ? Math.max(60_000, candles[candles.length - 1].timestamp - candles[candles.length - 2].timestamp) : 300_000;
  const endExtendTs = lastTs + barStep * 12;

  for (const ev of evidence.slice(0, 6)) {
    const color = getFamilyColor(ev.family, ev.direction);
    if (ev.family === 'fvg' || ev.family === 'supplyDemand' || ev.family === 'orderBlock') {
      const category =
        ev.family === 'fvg' ? 'FVG' : ev.family === 'orderBlock' ? 'OB' : 'SUPPLY_DEMAND';
      overlays.push({
        kind: 'zone',
        id: `ov-${ev.id}`,
        category,
        label: ev.label,
        color,
        top: ev.priceTop,
        bottom: ev.priceBottom,
        startTs: ev.timestamp,
        endTs: endExtendTs,
        status: ev.freshness,
      });
    } else if (ev.family === 'mss') {
      overlays.push({
        kind: 'line',
        id: `ov-${ev.id}`,
        category: 'MSS',
        label: ev.label,
        color,
        price: ev.direction === 'BULLISH' ? ev.priceBottom : ev.priceTop,
        startTs: Math.max(candles[0]?.timestamp ?? ev.timestamp, ev.timestamp - barStep * 15),
        endTs: endExtendTs,
        dashed: true,
      });
    } else {
      overlays.push({
        kind: 'marker',
        id: `ov-${ev.id}`,
        category: ev.family === 'liquiditySweep' ? 'LIQUIDITY' : undefined,
        label: ev.label,
        color,
        price: ev.direction === 'BULLISH' ? ev.priceBottom : ev.priceTop,
        timestamp: ev.timestamp,
        position: ev.direction === 'BULLISH' ? 'below' : 'above',
      });
    }
  }

  // Swing High & Swing Low structural markers + lines
  if (swingHigh) {
    overlays.push(
      {
        kind: 'marker',
        id: 'ov-swing-high-marker',
        label: `SH ${swingHigh.price}`,
        color: '#f43f5e',
        price: swingHigh.price,
        timestamp: swingHigh.timestamp,
        position: 'above',
      },
      {
        kind: 'line',
        id: 'ov-swing-high-line',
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
        label: `SL ${swingLow.price}`,
        color: '#10b981',
        price: swingLow.price,
        timestamp: swingLow.timestamp,
        position: 'below',
      },
      {
        kind: 'line',
        id: 'ov-swing-low-line',
        label: `Swing Low ${swingLow.price}`,
        color: '#10b981',
        price: swingLow.price,
        startTs: swingLow.timestamp,
        endTs: endExtendTs,
        dashed: true,
      }
    );
  }

  if (swingHigh && swingLow && fibLevels && fibLevels.length > 0) {
    overlays.push({
      kind: 'fib',
      id: 'ov-auto-fib',
      label: 'Scout Fib Retracement',
      swingHigh,
      swingLow,
      direction: direction || (geometry.direction === 'BUY' ? 'BULLISH' : 'BEARISH'),
      levels: fibLevels,
    });
  }

  // Trade plan levels
  overlays.push(
    {
      kind: 'line',
      id: 'ov-entry',
      category: 'PLAN',
      label: `Entry ${geometry.entryPrice}`,
      color: '#f59e0b',
      price: geometry.entryPrice,
      endTs: endExtendTs,
    },
    {
      kind: 'line',
      id: 'ov-sl',
      category: 'PLAN',
      label: `SL ${geometry.stopLossPrice}`,
      color: '#f43f5e',
      price: geometry.stopLossPrice,
      endTs: endExtendTs,
      dashed: true,
    },
    {
      kind: 'line',
      id: 'ov-tp',
      category: 'PLAN',
      label: `TP ${geometry.takeProfitPrice}`,
      color: '#10b981',
      price: geometry.takeProfitPrice,
      endTs: endExtendTs,
      dashed: true,
    }
  );

  return overlays;
}

export interface EvaluatePairScoutInput {
  pair: string;
  htfCandles: CandleData[];
  ltfCandles: CandleData[];
  htfTimeframe: Timeframe;
  ltfTimeframe: Timeframe;
  config: ScoutDetectorConfig;
  settings: UserSettings;
  dataSource: 'LIVE' | 'CACHED' | 'RESAMPLED';
  nowMs?: number;
  cooldownMap?: ScoutCooldownMap;
  /** Optional user-selected strategy playbook & its chart/confluence indicators */
  strategy?: {
    id: string;
    name: string;
    indicatorKeys?: string[];
  };
}

/**
 * Evaluates a single pair for stacked HTF + LTF confluence setups, firing on
 * both formation and first fresh zone tap/retest, gated by Kill Zone session
 * windows (when enabled) and per-pair cooldowns.
 */
export function evaluatePairScout(input: EvaluatePairScoutInput): ScoutAlert[] {
  const {
    pair,
    htfCandles,
    ltfCandles,
    htfTimeframe,
    ltfTimeframe,
    config,
    settings,
    dataSource,
    nowMs = Date.now(),
    cooldownMap = {},
    strategy,
  } = input;

  if (ltfCandles.length < 10) return [];

  const strategyIndicatorKeys =
    strategy?.indicatorKeys !== undefined
      ? sanitizeStrategyIndicatorKeys(strategy.indicatorKeys) ?? []
      : undefined;
  const strategyDecimals = getPriceDecimalsForPair(pair, ltfCandles[ltfCandles.length - 1].close);
  const indicatorSignals =
    strategyIndicatorKeys && strategyIndicatorKeys.length > 0
      ? evaluateStrategyIndicators(ltfCandles, strategyIndicatorKeys, strategyDecimals)
      : [];

  const htfEv = collectHtfEvidence(htfCandles, htfTimeframe, config);
  const ltfEv = collectLtfEvidence(ltfCandles, ltfTimeframe, config);

  const nowDate = new Date(nowMs);
  const hhmmUTC = `${String(nowDate.getUTCHours()).padStart(2, '0')}:${String(nowDate.getUTCMinutes()).padStart(2, '0')}`;
  const sessionLabel = classifyTradeSession(hhmmUTC, settings);
  const inKillZone = sessionLabel !== 'Off-Session';
  const minTargetRR = settings.tradePlan?.minTargetRR ?? 2.0;

  const alerts: ScoutAlert[] = [];

  for (const dir of ['BULLISH', 'BEARISH'] as const) {
    const htfMatches = dir === 'BULLISH' ? htfEv.bullish : htfEv.bearish;
    const ltfMatches = dir === 'BULLISH' ? ltfEv.bullish : ltfEv.bearish;

    // Stacked confluence requires HTF context + at least 1 LTF trigger
    if (htfMatches.length === 0 || ltfMatches.length === 0) continue;

    // Strict mode requires either (Sweep or MSS) + a zone/POI (FVG, S&D, or OB) on LTF
    if (config.strictness === 'STRICT') {
      const hasTrigger = ltfMatches.some((e) => e.family === 'liquiditySweep' || e.family === 'mss');
      const hasZone = ltfMatches.some((e) => e.family === 'fvg' || e.family === 'supplyDemand' || e.family === 'orderBlock');
      if (!hasTrigger || !hasZone) continue;
    }

    // Prefer a fresh tap or fresh zone anchor as primary setup handle
    const anchor =
      ltfMatches.find((e) => e.triggerEvent === 'FIRST_TAP') ||
      ltfMatches.find((e) => e.family === 'supplyDemand' || e.family === 'fvg' || e.family === 'orderBlock') ||
      ltfMatches[0];

    const lastBar = ltfCandles[ltfCandles.length - 1];
    const barStep =
      ltfCandles.length >= 2
        ? Math.max(60_000, ltfCandles[ltfCandles.length - 1].timestamp - ltfCandles[ltfCandles.length - 2].timestamp)
        : 300_000;

    const decimals = getPriceDecimalsForPair(pair, lastBar.close);
    const geometry = buildGeometry(pair, dir, anchor, ltfCandles, minTargetRR);
    const fullMarkups = computeFullTradeMarkups({
      pair,
      candles: ltfCandles,
      htfCandles,
      htfTimeframe,
      direction: dir,
      decimals,
      minFvgAtr: config.minFvgAtr,
      minImpulseAtr: config.minImpulseAtr,
    });
    const majorSwings = detectMajorSwingHighLow(ltfCandles, decimals);
    const swingHigh = fullMarkups.htfSwingHigh ?? fullMarkups.swingHigh ?? majorSwings?.swingHigh;
    const swingLow = fullMarkups.htfSwingLow ?? fullMarkups.swingLow ?? majorSwings?.swingLow;
    const fibLevels =
      fullMarkups.htfFibLevels.length > 0
        ? fullMarkups.htfFibLevels
        : fullMarkups.fibLevels.length > 0
          ? fullMarkups.fibLevels
          : swingHigh && swingLow
            ? computeFibRetracementLevels(swingHigh.price, swingLow.price, dir, decimals)
            : undefined;
    const alertOverlays = buildOverlaysForAlert(ltfMatches, geometry, ltfCandles, swingHigh, swingLow, fibLevels, dir);
    // Prioritize structural fullMarkups overlays first (HTF zones, HH/HL/LH/LL, Pivot OB, FVG, Nearby Liquidity)
    const overlays: ScoutChartOverlay[] = [...fullMarkups.overlays];
    const seenIds = new Set(overlays.map((o) => o.id));
    for (const ov of alertOverlays) {
      if (!seenIds.has(ov.id)) {
        overlays.push(ov);
        seenIds.add(ov.id);
      }
    }

    // Gate 1: Kill Zone / Session window only
    let gateResult: ScoutGateResult = 'PASSED';
    let gateReason: string | undefined;
    if (config.killZoneOnly && !inKillZone) {
      gateResult = 'BLOCKED_SESSION';
      gateReason = `Outside configured session (${settings.sessionStartUTC || '06:00'}-${settings.sessionEndUTC || '09:00'} UTC)`;
    }

    // Gate 2: Per-pair cooldown
    const cooldownKey = `${pair}:${dir}`;
    const lastAlertTs = cooldownMap[cooldownKey] ?? cooldownMap[pair];
    if (gateResult === 'PASSED' && config.cooldownMinutes > 0 && lastAlertTs) {
      const elapsedMs = nowMs - lastAlertTs;
      const requiredMs = config.cooldownMinutes * 60_000;
      if (elapsedMs < requiredMs) {
        gateResult = 'BLOCKED_COOLDOWN';
        const remMin = Math.max(1, Math.ceil((requiredMs - elapsedMs) / 60_000));
        gateReason = `Cooldown active (${remMin}m remaining)`;
      }
    }

    const alertId = `scout-${pair.replace(/[^A-Z0-9]/gi, '')}-${ltfTimeframe}-${dir}-${anchor.family}-${anchor.triggerEvent}-${anchor.timestamp}`;
    const uniqueFamilies = new Set([
      ...htfMatches.map((e) => `H:${e.family}`),
      ...ltfMatches.map((e) => `L:${e.family}`),
    ]);

    const windowStartTs = Math.max(ltfCandles[0].timestamp, anchor.timestamp - barStep * 25);
    const windowEndTs = lastBar.timestamp + barStep * 10;

    const zoneStatus: ZoneFreshnessStatus = anchor.freshness ?? (anchor.triggerEvent === 'FIRST_TAP' ? 'TAPPED' : 'FRESH');

    alerts.push({
      id: alertId,
      pair,
      direction: dir,
      htfTimeframe,
      ltfTimeframe,
      triggerEvent: anchor.triggerEvent,
      primaryLabel: anchor.label,
      primaryFamily: anchor.family,
      zoneStatus,
      zoneTop: roundPrice(anchor.priceTop, decimals),
      zoneBottom: roundPrice(anchor.priceBottom, decimals),
      currentPrice: roundPrice(lastBar.close, decimals),
      htfEvidence: htfMatches.slice(0, 5),
      ltfEvidence: ltfMatches.slice(0, 6),
      confluenceCount: uniqueFamilies.size,
      geometry,
      sessionLabel,
      gateResult,
      gateReason,
      dataSource,
      detectedAt: nowMs,
      barTimestamp: anchor.timestamp,
      windowStartTs,
      windowEndTs,
      userState: 'NEW',
      ...(swingHigh ? { swingHigh } : {}),
      ...(swingLow ? { swingLow } : {}),
      ...(fibLevels ? { fibLevels } : {}),
      ...(fullMarkups.htfSwingHigh ? { htfSwingHigh: fullMarkups.htfSwingHigh } : {}),
      ...(fullMarkups.htfSwingLow ? { htfSwingLow: fullMarkups.htfSwingLow } : {}),
      ...(fullMarkups.htfFibLevels.length > 0 ? { htfFibLevels: fullMarkups.htfFibLevels } : {}),
      ...(fullMarkups.ltfSwingHigh ? { ltfSwingHigh: fullMarkups.ltfSwingHigh } : {}),
      ...(fullMarkups.ltfSwingLow ? { ltfSwingLow: fullMarkups.ltfSwingLow } : {}),
      ...(strategy ? { strategyId: strategy.id, strategyName: strategy.name } : {}),
      ...(strategyIndicatorKeys !== undefined ? { strategyIndicatorKeys } : {}),
      ...(indicatorSignals.length > 0 ? { indicatorSignals } : {}),
      overlays,
    });
  }

  return alerts;
}

export function buildChartFocusFromScoutAlert(
  alert: ScoutAlert,
  ltfCandles?: CandleData[],
  htfCandles?: CandleData[]
): ScoutChartFocus {
  const decimals = getPriceDecimalsForPair(alert.pair, alert.currentPrice);
  const htfLabel = (alert.htfTimeframe || 'HTF').toUpperCase();

  // If fresh candles are available on click, enrich full markups directly so legacy stored alerts also get HTF Fib, Pivot OB, HH/HL/LH/LL, and Nearby Liquidity
  const computedFromCandles =
    Array.isArray(ltfCandles) && ltfCandles.length >= 6
      ? computeFullTradeMarkups({
          pair: alert.pair,
          candles: ltfCandles,
          htfCandles,
          htfTimeframe: alert.htfTimeframe,
          direction: alert.direction,
          decimals,
        })
      : null;

  const derivedHighPrice = Math.max(
    computedFromCandles?.htfSwingHigh?.price ?? alert.htfSwingHigh?.price ?? alert.swingHigh?.price ?? -Infinity,
    alert.zoneTop,
    alert.geometry.entryPrice,
    alert.geometry.stopLossPrice,
    alert.geometry.takeProfitPrice,
    alert.currentPrice
  );
  const derivedLowPrice = Math.min(
    computedFromCandles?.htfSwingLow?.price ?? alert.htfSwingLow?.price ?? alert.swingLow?.price ?? Infinity,
    alert.zoneBottom,
    alert.geometry.entryPrice,
    alert.geometry.stopLossPrice,
    alert.geometry.takeProfitPrice,
    alert.currentPrice
  );

  const swingHigh: ScoutSwingAnchor =
    computedFromCandles?.htfSwingHigh ??
    alert.htfSwingHigh ??
    alert.swingHigh ?? {
      type: 'HIGH',
      price: roundPrice(derivedHighPrice, decimals),
      timestamp: alert.windowStartTs,
    };
  const swingLow: ScoutSwingAnchor =
    computedFromCandles?.htfSwingLow ??
    alert.htfSwingLow ??
    alert.swingLow ?? {
      type: 'LOW',
      price: roundPrice(derivedLowPrice, decimals),
      timestamp: alert.barTimestamp,
    };
  const fibLevels: ScoutFibLevel[] =
    computedFromCandles && computedFromCandles.htfFibLevels.length > 0
      ? computedFromCandles.htfFibLevels
      : alert.htfFibLevels && alert.htfFibLevels.length > 0
        ? alert.htfFibLevels
        : alert.fibLevels && alert.fibLevels.length > 0
          ? alert.fibLevels
          : computeFibRetracementLevels(swingHigh.price, swingLow.price, alert.direction, decimals);

  const baseOverlays: ScoutChartOverlay[] = computedFromCandles
    ? [...computedFromCandles.overlays]
    : [...alert.overlays];

  if (computedFromCandles) {
    const existingIds = new Set(baseOverlays.map((o) => o.id));
    for (const ov of alert.overlays) {
      if (!existingIds.has(ov.id)) {
        baseOverlays.push(ov);
        existingIds.add(ov.id);
      }
    }
  }

  // Ensure HTF Premium & Discount zone boxes always exist even on restored/minimal alerts
  if (!baseOverlays.some((o) => o.id === 'mk-htf-premium-zone') && swingHigh.price > swingLow.price) {
    const htfEq = roundPrice((swingHigh.price + swingLow.price) / 2, decimals);
    const startTs = Math.min(alert.windowStartTs, swingHigh.timestamp, swingLow.timestamp);
    baseOverlays.unshift(
      {
        kind: 'zone',
        id: 'mk-htf-premium-zone',
        category: 'HTF_ZONE',
        label: `HTF ${htfLabel} Premium Zone (50%–100%)`,
        color: '#f43f5e',
        top: swingHigh.price,
        bottom: htfEq,
        startTs,
        endTs: alert.windowEndTs,
      },
      {
        kind: 'zone',
        id: 'mk-htf-discount-zone',
        category: 'HTF_ZONE',
        label: `HTF ${htfLabel} Discount Zone (0%–50%)`,
        color: '#10b981',
        top: htfEq,
        bottom: swingLow.price,
        startTs,
        endTs: alert.windowEndTs,
      }
    );
  }

  if (!baseOverlays.some((o) => o.id === 'ov-swing-high-line')) {
    baseOverlays.push({
      kind: 'line',
      id: 'ov-swing-high-line',
      category: 'SWING',
      label: `HTF ${htfLabel} Swing High ${swingHigh.price}`,
      color: '#f43f5e',
      price: swingHigh.price,
      startTs: swingHigh.timestamp,
      endTs: alert.windowEndTs,
      dashed: true,
    });
  }
  if (!baseOverlays.some((o) => o.id === 'ov-swing-low-line')) {
    baseOverlays.push({
      kind: 'line',
      id: 'ov-swing-low-line',
      category: 'SWING',
      label: `HTF ${htfLabel} Swing Low ${swingLow.price}`,
      color: '#10b981',
      price: swingLow.price,
      startTs: swingLow.timestamp,
      endTs: alert.windowEndTs,
      dashed: true,
    });
  }
  if (!baseOverlays.some((o) => o.kind === 'fib')) {
    baseOverlays.push({
      kind: 'fib',
      id: 'ov-auto-fib',
      label: `HTF ${htfLabel} Fib Retracement (Premium / Discount)`,
      swingHigh,
      swingLow,
      direction: alert.direction,
      levels: fibLevels,
    });
  }
  if (!baseOverlays.some((o) => o.id === 'ov-entry')) {
    baseOverlays.push(
      {
        kind: 'line',
        id: 'ov-entry',
        category: 'PLAN',
        label: `Entry ${alert.geometry.entryPrice}`,
        color: '#f59e0b',
        price: alert.geometry.entryPrice,
        endTs: alert.windowEndTs,
      },
      {
        kind: 'line',
        id: 'ov-sl',
        category: 'PLAN',
        label: `SL ${alert.geometry.stopLossPrice}`,
        color: '#f43f5e',
        price: alert.geometry.stopLossPrice,
        endTs: alert.windowEndTs,
        dashed: true,
      },
      {
        kind: 'line',
        id: 'ov-tp',
        category: 'PLAN',
        label: `TP ${alert.geometry.takeProfitPrice}`,
        color: '#10b981',
        price: alert.geometry.takeProfitPrice,
        endTs: alert.windowEndTs,
        dashed: true,
      }
    );
  }

  const entryZone = classifyPriceDiscountPremium(alert.geometry.entryPrice, swingHigh.price, swingLow.price);

  return {
    alertId: alert.id,
    pair: alert.pair,
    timeframe: alert.ltfTimeframe,
    htfTimeframe: alert.htfTimeframe,
    direction: alert.direction,
    primaryLabel: alert.primaryLabel,
    windowStartTs: alert.windowStartTs,
    windowEndTs: alert.windowEndTs,
    swingHigh,
    swingLow,
    fibLevels,
    htfSwingHigh: computedFromCandles?.htfSwingHigh ?? alert.htfSwingHigh ?? swingHigh,
    htfSwingLow: computedFromCandles?.htfSwingLow ?? alert.htfSwingLow ?? swingLow,
    htfFibLevels:
      computedFromCandles && computedFromCandles.htfFibLevels.length > 0
        ? computedFromCandles.htfFibLevels
        : alert.htfFibLevels ?? fibLevels,
    ltfSwingHigh: computedFromCandles?.ltfSwingHigh ?? alert.ltfSwingHigh,
    ltfSwingLow: computedFromCandles?.ltfSwingLow ?? alert.ltfSwingLow,
    candles:
      Array.isArray(ltfCandles) && ltfCandles.length > 0
        ? ltfCandles.slice(-100).map((c) => ({
            timestamp: c.timestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            volume: c.volume ?? 0,
          }))
        : undefined,
    htfCandles:
      Array.isArray(htfCandles) && htfCandles.length > 0
        ? htfCandles.slice(-80).map((c) => ({
            timestamp: c.timestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            volume: c.volume ?? 0,
          }))
        : undefined,
    overlays: baseOverlays,
    createdAt: Date.now(),
    source: 'SCOUT',
    entryZone,
    ...(alert.strategyId ? { strategyId: alert.strategyId } : {}),
    ...(alert.strategyName ? { strategyName: alert.strategyName } : {}),
    ...(alert.strategyIndicatorKeys !== undefined ? { strategyIndicatorKeys: alert.strategyIndicatorKeys } : {}),
    ...(alert.indicatorSignals && alert.indicatorSignals.length > 0
      ? { indicatorSignals: alert.indicatorSignals }
      : {}),
  };
}

export function buildTradePrefillFromScoutAlert(
  alert: ScoutAlert,
  accountEquity: number,
  defaultRiskPercent: number
): Partial<Trade> {
  const now = new Date();
  const date = now.toISOString().split('T')[0];
  const timeUTC = `${String(now.getUTCHours()).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')}`;
  const allFamilies = new Set(alert.ltfEvidence.map((e) => e.family));
  const riskAmountUSD = Number(((accountEquity * defaultRiskPercent) / 100).toFixed(2));

  const ltfMapped: '1m' | '5m' = alert.ltfTimeframe === '1m' ? '1m' : '5m';
  const mtfMapped: '15m' | '1h' = alert.htfTimeframe === '1h' ? '1h' : '15m';

  const summaryLines = [
    `Scout Alert: ${alert.primaryLabel} (${alert.triggerEvent === 'FIRST_TAP' ? 'First Fresh Retest' : 'Formation'})`,
    ...(alert.strategyName ? [`Strategy: ${alert.strategyName}`] : []),
    `HTF (${alert.htfTimeframe}): ${alert.htfEvidence.map((e) => e.label).join(', ')}`,
    `LTF (${alert.ltfTimeframe}): ${alert.ltfEvidence.map((e) => e.label).join(', ')}`,
    ...(alert.indicatorSignals && alert.indicatorSignals.length > 0
      ? [
          `Indicators: ${alert.indicatorSignals
            .map((s) => `${s.label} ${s.direction} (${s.valueText})`)
            .join(', ')}`,
        ]
      : []),
    alert.geometry.invalidationNote,
    ...(alert.aiBrief?.summary ? [`AI Brief: ${alert.aiBrief.summary}`] : []),
  ];

  return {
    isBacktest: false,
    date,
    timeUTC,
    pair: alert.pair,
    direction: alert.geometry.direction,
    htfBias: alert.geometry.htfBias,
    zone: alert.geometry.zoneType,
    poiType: alert.geometry.primaryPoiType,
    timeframeLTF: ltfMapped,
    timeframeMTF: mtfMapped,
    timeframeHTF: '4h',
    entryPrice: alert.geometry.entryPrice,
    stopLossPrice: alert.geometry.stopLossPrice,
    takeProfitPrice: alert.geometry.takeProfitPrice,
    riskPercentage: defaultRiskPercent,
    riskAmountUSD,
    projectedRR: alert.geometry.projectedRR,
    status: 'OPEN',
    rules: {
      notRangingAlignedHTF: alert.htfEvidence.length > 0,
      validPOI: allFamilies.has('fvg') || allFamilies.has('orderBlock') || allFamilies.has('supplyDemand'),
      volumeAndZoneConfirmation: allFamilies.has('supplyDemand'),
      liquiditySweep: allFamilies.has('liquiditySweep'),
      mssConfirmed: allFamilies.has('mss'),
      inKillZone: alert.sessionLabel !== 'Off-Session',
      noNewsBlackout: true,
      minRRMet: alert.geometry.projectedRR >= 2.0,
      fixedRiskSizing: true,
      heldPerPlan: true,
    },
    notes: summaryLines.join('\n'),
    tags: ['scout-agent', alert.triggerEvent.toLowerCase(), alert.primaryFamily],
  };
}
