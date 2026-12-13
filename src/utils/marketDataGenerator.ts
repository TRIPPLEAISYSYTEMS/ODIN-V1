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
} from '../lib/indicators';
import {
  detectSwings,
  detectMarketStructureShift,
  detectFairValueGap,
  detectOrderBlocks,
  detectCausalLiquiditySweeps,
  SwingPoint,
  MarketStructureShift,
  FairValueGap,
  OrderBlock,
  LiquiditySweep,
} from '../lib/detectors';

export const TIMEFRAME_MS: Record<ExtendedTimeframe, number> = {
  '1s': 1000,
  '5s': 5000,
  '15s': 15000,
  '30s': 30000,
  '1m': 60000,
  '3m': 180000,
  '5m': 300000,
  '15m': 900000,
  '30m': 1800000,
  '1h': 3600000,
  '4h': 14400000,
  '1D': 86400000,
  '1W': 604800000,
};

export interface ComputedSMCOverlays {
  swings: SwingPoint[];
  mss: MarketStructureShift[];
  fvgs: FairValueGap[];
  orderBlocks: OrderBlock[];
  sweeps: LiquiditySweep[];
}

// Compute Technical Indicators on real candle dataset using validated Phase 4 indicator engine
export function computeIndicators(
  candles: Candle[],
  activeIndicators: ActiveIndicator[]
): Candle[] {
  if (candles.length === 0) return candles;

  const result: Candle[] = candles.map((c) => ({ ...c }));

  activeIndicators.forEach((ind) => {
    if (!ind.visible) return;

    const period = Math.max(1, ind.params.period || 14);
    const sourceKey = ind.params.source || 'close';
    const values = result.map((c) => Number(c[sourceKey] ?? c.close));

    if (ind.type === 'SMA') {
      const series = calculateSMA(values, period);
      const field = `SMA_${ind.id}`;
      series.forEach((v, idx) => {
        if (v !== null) result[idx][field] = Number(v.toFixed(5));
      });
    } else if (ind.type === 'EMA') {
      const series = calculateEMA(values, period);
      const field = `EMA_${ind.id}`;
      series.forEach((v, idx) => {
        if (v !== null) result[idx][field] = Number(v.toFixed(5));
      });
    } else if (ind.type === 'WMA') {
      const series = calculateWMA(values, period);
      const field = `WMA_${ind.id}`;
      series.forEach((v, idx) => {
        if (v !== null) result[idx][field] = Number(v.toFixed(5));
      });
    } else if (ind.type === 'RSI') {
      const series = calculateRSI(values, period);
      const field = `RSI_${ind.id}`;
      series.forEach((v, idx) => {
        if (v !== null) result[idx][field] = Number(v.toFixed(2));
      });
    } else if (ind.type === 'MACD') {
      const fastP = ind.params.fastPeriod || 12;
      const slowP = ind.params.slowPeriod || 26;
      const signalP = ind.params.signalPeriod || 9;
      const { line, signal, histogram } = calculateMACD(values, fastP, slowP, signalP);
      const lineF = `MACD_LINE_${ind.id}`;
      const sigF = `MACD_SIGNAL_${ind.id}`;
      const histF = `MACD_HIST_${ind.id}`;
      for (let i = 0; i < result.length; i++) {
        if (line[i] !== null) result[i][lineF] = Number((line[i] as number).toFixed(5));
        if (signal[i] !== null) result[i][sigF] = Number((signal[i] as number).toFixed(5));
        if (histogram[i] !== null) result[i][histF] = Number((histogram[i] as number).toFixed(5));
      }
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
      const upperF = `BB_UPPER_${ind.id}`;
      const midF = `BB_MIDDLE_${ind.id}`;
      const lowerF = `BB_LOWER_${ind.id}`;
      for (let i = 0; i < result.length; i++) {
        if (middle[i] !== null) result[i][midF] = Number((middle[i] as number).toFixed(5));
        if (upper[i] !== null) result[i][upperF] = Number((upper[i] as number).toFixed(5));
        if (lower[i] !== null) result[i][lowerF] = Number((lower[i] as number).toFixed(5));
      }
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
