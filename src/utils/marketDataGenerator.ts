import {
  Candle,
  ExtendedTimeframe,
  ActiveIndicator,
  VolumeProfileBucket,
} from '../types/charting';
import {
  calculateSMA,
  calculateEMA,
  calculateWMA,
  calculateRSI,
  calculateMACD,
  calculateBollingerBands,
  calculateStochastic,
  calculateSupertrend,
  calculateVWAP,
  calculateATR,
  calculateDonchian,
  calculateKeltnerChannels,
  calculateADX,
  calculateCCI,
  calculateOBV,
  calculateMFI,
  calculateIchimoku,
  calculatePSAR,
  calculatePivotPoints,
} from '../lib/indicators';
import { computeAnchoredVWAP } from '../lib/marketData/institutionalAnalytics';
import { evaluateCustomScript } from '../lib/indicators/customScript';
import {
  detectSwings,
  detectMarketStructureShift,
  detectFairValueGap,
  detectOrderBlocks,
  detectCausalLiquiditySweeps,
  detectChartPatterns,
  detectCandlestickPatterns,
  SwingPoint,
  MarketStructureShift,
  FairValueGap,
  OrderBlock,
  LiquiditySweep,
  ChartPattern,
  CandlestickPattern,
} from '../lib/detectors';

export const TIMEFRAME_MS: Record<string, number> = {
  '1s': 1000,
  '5s': 5000,
  '15s': 15000,
  '30s': 30000,
  '1m': 60000,
  '3m': 180000,
  '5m': 300000,
  '10m': 600000,
  '15m': 900000,
  '30m': 1800000,
  '1h': 3600000,
  '2h': 7200000,
  '4h': 14400000,
  '1D': 86400000,
  '1W': 604800000,
  '1M': 2592000000,
};

export interface ComputedSMCOverlays {
  swings: SwingPoint[];
  mss: MarketStructureShift[];
  fvgs: FairValueGap[];
  orderBlocks: OrderBlock[];
  sweeps: LiquiditySweep[];
}

export interface ComputedPatternOverlays {
  chartPatterns: ChartPattern[];
  candlePatterns: CandlestickPattern[];
}

export function getIndicatorPrimaryOutputKey(ind: ActiveIndicator): string {
  switch (ind.type) {
    case 'MACD':
      return `MACD_LINE_${ind.id}`;
    case 'STOCH':
      return `STOCH_K_${ind.id}`;
    case 'BB':
      return `BB_MIDDLE_${ind.id}`;
    case 'DONCHIAN':
      return `DONCHIAN_MID_${ind.id}`;
    case 'KELTNER':
      return `KELTNER_MID_${ind.id}`;
    case 'ADX':
      return `ADX_${ind.id}`;
    case 'ICHIMOKU':
      return `ICHI_TENKAN_${ind.id}`;
    case 'PIVOTS':
      return `PIVOT_PP_${ind.id}`;
    default:
      return `${ind.type}_${ind.id}`;
  }
}

function resolveIndicatorSourceSeries(
  result: Candle[],
  source?: string
): { values: number[]; validIndices: number[] } {
  const src = (source || 'close').trim();

  // Indicator-on-indicator reference: "ind:<id>:<field>" or direct field name
  let fieldName = src;
  if (src.startsWith('ind:')) {
    const parts = src.split(':');
    fieldName = parts[2] || parts[1] || 'close';
  }

  const values: number[] = [];
  const validIndices: number[] = [];

  for (let i = 0; i < result.length; i++) {
    const c = result[i];
    let v: number | undefined;
    if (fieldName === 'hl2') v = (c.high + c.low) / 2;
    else if (fieldName === 'hlc3') v = (c.high + c.low + c.close) / 3;
    else if (fieldName === 'ohlc4') v = (c.open + c.high + c.low + c.close) / 4;
    else if (['open', 'high', 'low', 'close', 'volume'].includes(fieldName)) {
      v = Number(c[fieldName]);
    } else if (typeof c[fieldName] === 'number' && Number.isFinite(c[fieldName])) {
      v = Number(c[fieldName]);
    }

    if (v !== undefined && Number.isFinite(v)) {
      values.push(v);
      validIndices.push(i);
    }
  }

  return { values, validIndices };
}

function orderIndicatorsByDependency(activeIndicators: ActiveIndicator[]): ActiveIndicator[] {
  const byId = new Map<string, ActiveIndicator>();
  activeIndicators.forEach((ind) => byId.set(ind.id, ind));

  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: ActiveIndicator[] = [];

  function visit(ind: ActiveIndicator) {
    if (visited.has(ind.id) || visiting.has(ind.id)) return;
    visiting.add(ind.id);
    const src = ind.source || ind.params?.source || '';
    if (src.startsWith('ind:')) {
      const parentId = src.split(':')[1];
      const parent = byId.get(parentId);
      if (parent) visit(parent);
    }
    visiting.delete(ind.id);
    visited.add(ind.id);
    ordered.push(ind);
  }

  activeIndicators.forEach(visit);
  return ordered;
}

// Compute Technical Indicators on real candle dataset (supports Indicator-on-Indicator dependencies)
export function computeIndicators(
  candles: Candle[],
  activeIndicators: ActiveIndicator[]
): Candle[] {
  if (candles.length === 0) return candles;

  const result: Candle[] = candles.map((c) => ({ ...c }));
  const orderedIndicators = orderIndicatorsByDependency(activeIndicators);

  orderedIndicators.forEach((ind) => {
    if (!ind.visible) return;

    const period = Math.max(1, ind.params.period || 14);
    let rawSource = ind.source || ind.params?.source;
    if (rawSource && rawSource.startsWith('ind:') && rawSource.split(':').length === 2) {
      const targetId = rawSource.split(':')[1];
      const parentInd = activeIndicators.find((a) => a.id === targetId);
      if (parentInd) {
        rawSource = `ind:${targetId}:${getIndicatorPrimaryOutputKey(parentInd)}`;
      }
    }
    const { values, validIndices } = resolveIndicatorSourceSeries(result, rawSource);

    const writeAligned = (field: string, series: (number | null)[], decimals: number = 5) => {
      for (let j = 0; j < series.length; j++) {
        const val = series[j];
        const origIdx = validIndices[j];
        if (val !== null && Number.isFinite(val) && origIdx !== undefined) {
          result[origIdx][field] = Number(val.toFixed(decimals));
        }
      }
    };

    if (ind.type === 'SMA') {
      writeAligned(`SMA_${ind.id}`, calculateSMA(values, period));
    } else if (ind.type === 'EMA') {
      writeAligned(`EMA_${ind.id}`, calculateEMA(values, period));
    } else if (ind.type === 'WMA') {
      writeAligned(`WMA_${ind.id}`, calculateWMA(values, period));
    } else if (ind.type === 'RSI') {
      writeAligned(`RSI_${ind.id}`, calculateRSI(values, period), 2);
    } else if (ind.type === 'MACD') {
      const fastP = ind.params.fastPeriod || 12;
      const slowP = ind.params.slowPeriod || 26;
      const signalP = ind.params.signalPeriod || 9;
      const { line, signal, histogram } = calculateMACD(values, fastP, slowP, signalP);
      writeAligned(`MACD_LINE_${ind.id}`, line);
      writeAligned(`MACD_SIGNAL_${ind.id}`, signal);
      writeAligned(`MACD_HIST_${ind.id}`, histogram);
    } else if (ind.type === 'STOCH') {
      const { k, d } = calculateStochastic(result, period, 3, 3);
      const kField = `STOCH_K_${ind.id}`;
      const dField = `STOCH_D_${ind.id}`;
      for (let i = 0; i < result.length; i++) {
        if (k[i] !== null) result[i][kField] = Number((k[i] as number).toFixed(2));
        if (d[i] !== null) result[i][dField] = Number((d[i] as number).toFixed(2));
      }
    } else if (ind.type === 'BB') {
      const stdDev = ind.params.stdDev || 2;
      const { middle, upper, lower } = calculateBollingerBands(values, period, stdDev);
      writeAligned(`BB_MIDDLE_${ind.id}`, middle);
      writeAligned(`BB_UPPER_${ind.id}`, upper);
      writeAligned(`BB_LOWER_${ind.id}`, lower);
    } else if (ind.type === 'SUPERTREND') {
      const mult = ind.params.multiplier || 3;
      const { supertrend, direction } = calculateSupertrend(result, period, mult);
      const stField = `SUPERTREND_${ind.id}`;
      const dirField = `SUPERTREND_DIR_${ind.id}`;
      for (let i = 0; i < result.length; i++) {
        if (supertrend[i] !== null) result[i][stField] = Number((supertrend[i] as number).toFixed(5));
        if (direction[i] !== null) result[i][dirField] = direction[i];
      }
    } else if (ind.type === 'VWAP') {
      const vwap = calculateVWAP(result);
      const field = `VWAP_${ind.id}`;
      vwap.forEach((v, idx) => {
        if (v !== null) result[idx][field] = Number(v.toFixed(5));
      });
    } else if (ind.type === 'ANCHORED_VWAP') {
      const anchorTs =
        ind.params.anchorTimestamp ?? result[Math.floor(result.length * 0.5)]?.timestamp ?? result[0].timestamp;
      const avwap = computeAnchoredVWAP(result, anchorTs);
      const field = `ANCHORED_VWAP_${ind.id}`;
      avwap.forEach((v, idx) => {
        if (v !== null) result[idx][field] = Number(v.toFixed(5));
      });
    } else if (ind.type === 'ATR') {
      const atr = calculateATR(result, period);
      const field = `ATR_${ind.id}`;
      atr.forEach((v, idx) => {
        if (v !== null) result[idx][field] = Number(v.toFixed(5));
      });
    } else if (ind.type === 'DONCHIAN') {
      const { upper, middle, lower } = calculateDonchian(result, period);
      for (let i = 0; i < result.length; i++) {
        if (upper[i] !== null) result[i][`DONCHIAN_UPPER_${ind.id}`] = Number((upper[i] as number).toFixed(5));
        if (middle[i] !== null) result[i][`DONCHIAN_MID_${ind.id}`] = Number((middle[i] as number).toFixed(5));
        if (lower[i] !== null) result[i][`DONCHIAN_LOWER_${ind.id}`] = Number((lower[i] as number).toFixed(5));
      }
    } else if (ind.type === 'KELTNER') {
      const mult = ind.params.multiplier || 1.5;
      const { upper, middle, lower } = calculateKeltnerChannels(result, period, mult);
      for (let i = 0; i < result.length; i++) {
        if (upper[i] !== null) result[i][`KELTNER_UPPER_${ind.id}`] = Number((upper[i] as number).toFixed(5));
        if (middle[i] !== null) result[i][`KELTNER_MID_${ind.id}`] = Number((middle[i] as number).toFixed(5));
        if (lower[i] !== null) result[i][`KELTNER_LOWER_${ind.id}`] = Number((lower[i] as number).toFixed(5));
      }
    } else if (ind.type === 'ADX') {
      const { adx, plusDI, minusDI } = calculateADX(result, period);
      for (let i = 0; i < result.length; i++) {
        if (adx[i] !== null) result[i][`ADX_${ind.id}`] = Number((adx[i] as number).toFixed(2));
        if (plusDI[i] !== null) result[i][`ADX_PDI_${ind.id}`] = Number((plusDI[i] as number).toFixed(2));
        if (minusDI[i] !== null) result[i][`ADX_MDI_${ind.id}`] = Number((minusDI[i] as number).toFixed(2));
      }
    } else if (ind.type === 'CCI') {
      const cci = calculateCCI(result, period);
      cci.forEach((v, idx) => {
        if (v !== null) result[idx][`CCI_${ind.id}`] = Number(v.toFixed(2));
      });
    } else if (ind.type === 'OBV') {
      const obv = calculateOBV(result);
      obv.forEach((v, idx) => {
        result[idx][`OBV_${ind.id}`] = Math.round(v);
      });
    } else if (ind.type === 'MFI') {
      const mfi = calculateMFI(result, period);
      mfi.forEach((v, idx) => {
        if (v !== null) result[idx][`MFI_${ind.id}`] = Number(v.toFixed(2));
      });
    } else if (ind.type === 'ICHIMOKU') {
      const { tenkan, kijun, senkouA, senkouB } = calculateIchimoku(result, 9, 26, 52);
      for (let i = 0; i < result.length; i++) {
        if (tenkan[i] !== null) result[i][`ICHI_TENKAN_${ind.id}`] = Number((tenkan[i] as number).toFixed(5));
        if (kijun[i] !== null) result[i][`ICHI_KIJUN_${ind.id}`] = Number((kijun[i] as number).toFixed(5));
        if (senkouA[i] !== null) result[i][`ICHI_SA_${ind.id}`] = Number((senkouA[i] as number).toFixed(5));
        if (senkouB[i] !== null) result[i][`ICHI_SB_${ind.id}`] = Number((senkouB[i] as number).toFixed(5));
      }
    } else if (ind.type === 'PSAR') {
      const psar = calculatePSAR(result, ind.params.step || 0.02, ind.params.maxStep || 0.2);
      psar.forEach((v, idx) => {
        if (v !== null) result[idx][`PSAR_${ind.id}`] = Number(v.toFixed(5));
      });
    } else if (ind.type === 'PIVOTS') {
      const piv = calculatePivotPoints(result);
      for (let i = 0; i < result.length; i++) {
        if (piv.pp[i] !== null) result[i][`PIVOT_PP_${ind.id}`] = Number((piv.pp[i] as number).toFixed(5));
        if (piv.r1[i] !== null) result[i][`PIVOT_R1_${ind.id}`] = Number((piv.r1[i] as number).toFixed(5));
        if (piv.s1[i] !== null) result[i][`PIVOT_S1_${ind.id}`] = Number((piv.s1[i] as number).toFixed(5));
      }
    } else if (ind.type === 'CUSTOM_SCRIPT' && (ind.params.scriptFormula || (ind.params as any).customFormula)) {
      const srcSeries = new Array<number | null>(result.length).fill(null);
      validIndices.forEach((origIdx, j) => {
        srcSeries[origIdx] = values[j];
      });
      const formulaStr = ind.params.scriptFormula || (ind.params as any).customFormula;
      const { series } = evaluateCustomScript(formulaStr, result, {
        period,
        sourceSeries: srcSeries,
      });
      series.forEach((v, idx) => {
        if (v !== null && Number.isFinite(v)) {
          result[idx][`CUSTOM_SCRIPT_${ind.id}`] = Number(v.toFixed(5));
        }
      });
    }
  });

  return result;
}

// Compute Real SMC / ICT Overlays using causal detectors
export function computeSMCOverlays(
  candles: Candle[],
  activeIndicators: ActiveIndicator[]
): ComputedSMCOverlays {
  const empty: ComputedSMCOverlays = { swings: [], mss: [], fvgs: [], orderBlocks: [], sweeps: [] };
  if (candles.length < 4) return empty;

  const needSwings = activeIndicators.some((i) => i.visible && (i.type === 'SMC_SWINGS' || i.type === 'SMC_MSS'));
  const needMSS = activeIndicators.some((i) => i.visible && i.type === 'SMC_MSS');
  const needFVG = activeIndicators.some((i) => i.visible && i.type === 'SMC_FVG');
  const needOB = activeIndicators.some((i) => i.visible && i.type === 'SMC_OB');
  const needLiq = activeIndicators.some((i) => i.visible && i.type === 'SMC_LIQUIDITY');

  const swings = needSwings || needLiq ? detectSwings(candles, 3, 3) : [];
  return {
    swings: needSwings ? swings : [],
    mss: needMSS ? detectMarketStructureShift(candles, swings) : [],
    fvgs: needFVG ? detectFairValueGap(candles, 0.2) : [],
    orderBlocks: needOB ? detectOrderBlocks(candles) : [],
    sweeps: needLiq ? detectCausalLiquiditySweeps(candles, { swings }) : [],
  };
}

// Compute Causal Chart & Candlestick Pattern Overlays
export function computePatternOverlays(
  candles: Candle[],
  activeIndicators: ActiveIndicator[]
): ComputedPatternOverlays {
  const empty: ComputedPatternOverlays = { chartPatterns: [], candlePatterns: [] };
  if (candles.length < 5) return empty;

  const needChart = activeIndicators.some((i) => i.visible && i.type === 'CHART_PATTERNS');
  const needCandle = activeIndicators.some((i) => i.visible && i.type === 'CANDLE_PATTERNS');

  return {
    chartPatterns: needChart ? detectChartPatterns(candles) : [],
    candlePatterns: needCandle ? detectCandlestickPatterns(candles) : [],
  };
}

// Compute Volume Profile (VPVR) distribution histogram
export function computeVolumeProfile(candles: Candle[], bucketsCount: number = 24): VolumeProfileBucket[] {
  if (candles.length === 0) return [];

  let minPrice = Infinity;
  let maxPrice = -Infinity;

  candles.forEach((c) => {
    if (c.low < minPrice) minPrice = c.low;
    if (c.high > maxPrice) maxPrice = c.high;
  });

  if (minPrice >= maxPrice) return [];

  const range = maxPrice - minPrice;
  const bucketSize = range / bucketsCount;

  const buckets: VolumeProfileBucket[] = Array.from({ length: bucketsCount }, (_, idx) => {
    const pMin = minPrice + idx * bucketSize;
    const pMax = pMin + bucketSize;
    return {
      priceMin: pMin,
      priceMax: pMax,
      priceMid: (pMin + pMax) / 2,
      buyVolume: 0,
      sellVolume: 0,
      totalVolume: 0,
      isPOC: false,
      isVAH: false,
      isVAL: false,
    };
  });

  candles.forEach((c) => {
    const isBullish = c.close >= c.open;
    const midPrice = (c.high + c.low) / 2;
    const bucketIndex = Math.min(
      bucketsCount - 1,
      Math.max(0, Math.floor((midPrice - minPrice) / bucketSize))
    );

    if (buckets[bucketIndex]) {
      if (isBullish) {
        buckets[bucketIndex].buyVolume += c.volume;
      } else {
        buckets[bucketIndex].sellVolume += c.volume;
      }
      buckets[bucketIndex].totalVolume += c.volume;
    }
  });

  let maxVol = -1;
  let pocIndex = 0;
  let grandTotalVol = 0;

  buckets.forEach((b, idx) => {
    grandTotalVol += b.totalVolume;
    if (b.totalVolume > maxVol) {
      maxVol = b.totalVolume;
      pocIndex = idx;
    }
  });

  if (buckets[pocIndex]) {
    buckets[pocIndex].isPOC = true;
  }

  const targetValueAreaVol = grandTotalVol * 0.7;
  let accumulatedVol = maxVol;
  let top = pocIndex;
  let bottom = pocIndex;

  while (accumulatedVol < targetValueAreaVol && (top < bucketsCount - 1 || bottom > 0)) {
    const topVol = top < bucketsCount - 1 ? buckets[top + 1].totalVolume : -1;
    const bottomVol = bottom > 0 ? buckets[bottom - 1].totalVolume : -1;

    if (topVol >= bottomVol && top < bucketsCount - 1) {
      top++;
      accumulatedVol += buckets[top].totalVolume;
    } else if (bottom > 0) {
      bottom--;
      accumulatedVol += buckets[bottom].totalVolume;
    } else {
      break;
    }
  }

  if (buckets[top]) buckets[top].isVAH = true;
  if (buckets[bottom]) buckets[bottom].isVAL = true;

  return buckets;
}
