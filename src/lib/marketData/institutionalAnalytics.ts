import { Candle, VolumeProfileBucket } from '../../types/charting';
import { computeVolumeProfile } from '../../utils/marketDataGenerator';

export interface SessionVolumeProfile {
  sessionKey: string;
  startIndex: number;
  endIndex: number;
  pocPrice: number;
  vahPrice: number;
  valPrice: number;
  buckets: VolumeProfileBucket[];
}

export interface FootprintLevel {
  price: number;
  buyVolume: number;
  sellVolume: number;
  delta: number;
  isImbalanceBuy: boolean;
  isImbalanceSell: boolean;
}

export interface FootprintBar {
  timestamp: number;
  totalDelta: number;
  cumulativeDelta: number;
  pocPrice: number;
  levels: FootprintLevel[];
}

export interface TPOLevel {
  priceMin: number;
  priceMax: number;
  priceMid: number;
  letters: string;
  tpoCount: number;
  isPOC: boolean;
  isVAH: boolean;
  isVAL: boolean;
}

export interface TPOProfile {
  sessionKey: string;
  startIndex: number;
  endIndex: number;
  ibHigh: number;
  ibLow: number;
  pocPrice: number;
  vahPrice: number;
  valPrice: number;
  levels: TPOLevel[];
}

/**
 * Fixed Range Volume Profile (FRVP) between startIndex and endIndex inclusive.
 */
export function computeFixedRangeVolumeProfile(
  candles: Candle[],
  startIndex: number,
  endIndex: number,
  bucketsCount: number = 24
): {
  buckets: VolumeProfileBucket[];
  pocPrice: number | null;
  vahPrice: number | null;
  valPrice: number | null;
} {
  if (candles.length === 0) {
    return { buckets: [], pocPrice: null, vahPrice: null, valPrice: null };
  }
  const lo = Math.max(0, Math.min(startIndex, endIndex));
  const hi = Math.min(candles.length - 1, Math.max(startIndex, endIndex));
  const slice = candles.slice(lo, hi + 1);
  const buckets = computeVolumeProfile(slice, Math.max(4, bucketsCount));
  const poc = buckets.find((b) => b.isPOC) || null;
  const vah = buckets.find((b) => b.isVAH) || null;
  const val = buckets.find((b) => b.isVAL) || null;
  return {
    buckets,
    pocPrice: poc ? poc.priceMid : null,
    vahPrice: vah ? vah.priceMax : null,
    valPrice: val ? val.priceMin : null,
  };
}

/**
 * Session Volume Profile grouped by UTC trading day (00:00-23:59 UTC).
 */
export function computeSessionVolumeProfiles(
  candles: Candle[],
  bucketsCount: number = 16
): SessionVolumeProfile[] {
  if (candles.length === 0) return [];
  const groups = new Map<string, { startIndex: number; endIndex: number; bars: Candle[] }>();

  candles.forEach((c, idx) => {
    const d = new Date(c.timestamp);
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, { startIndex: idx, endIndex: idx, bars: [c] });
    } else {
      existing.endIndex = idx;
      existing.bars.push(c);
    }
  });

  const profiles: SessionVolumeProfile[] = [];
  for (const [sessionKey, grp] of groups.entries()) {
    const buckets = computeVolumeProfile(grp.bars, bucketsCount);
    if (buckets.length === 0) continue;
    const poc = buckets.find((b) => b.isPOC);
    const vah = buckets.find((b) => b.isVAH);
    const val = buckets.find((b) => b.isVAL);
    profiles.push({
      sessionKey,
      startIndex: grp.startIndex,
      endIndex: grp.endIndex,
      pocPrice: poc?.priceMid ?? grp.bars[0].close,
      vahPrice: vah?.priceMax ?? grp.bars[0].high,
      valPrice: val?.priceMin ?? grp.bars[0].low,
      buckets,
    });
  }
  return profiles;
}

/**
 * Anchored VWAP starting strictly from anchorTimestamp (or nearest subsequent bar).
 */
export function computeAnchoredVWAP(
  candles: Candle[],
  anchorTimestamp: number
): (number | null)[] {
  const result: (number | null)[] = new Array(candles.length).fill(null);
  if (candles.length === 0) return result;

  let cumPV = 0;
  let cumVol = 0;
  let started = false;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (!started && c.timestamp >= anchorTimestamp) {
      started = true;
    }
    if (!started) continue;
    const typical = (c.high + c.low + c.close) / 3;
    const vol = Math.max(1, c.volume || 1);
    cumPV += typical * vol;
    cumVol += vol;
    result[i] = cumPV / cumVol;
  }

  return result;
}

/**
 * Volume Footprint intra-bar order-flow approximation from candle OHLCV.
 * When tick-level bid/ask volume is absent, distributes bar volume across price rows
 * weighted by close direction & wick/body proportions, exposing delta & 3:1 imbalance flags.
 */
export function computeVolumeFootprint(
  candles: Candle[],
  rowsPerBar: number = 5
): FootprintBar[] {
  const rows = Math.max(3, Math.min(12, rowsPerBar));
  let cvd = 0;

  return candles.map((c) => {
    const range = Math.max(1e-7, c.high - c.low);
    const step = range / rows;
    const totalVol = Math.max(rows, c.volume || rows * 10);
    const closeRatio = Math.max(0.05, Math.min(0.95, (c.close - c.low) / range));
    const isBull = c.close >= c.open;

    const levels: FootprintLevel[] = [];
    let pocPrice = c.close;
    let maxRowVol = -1;
    let barDelta = 0;

    for (let r = 0; r < rows; r++) {
      const levelPrice = c.low + (r + 0.5) * step;
      const inBody =
        levelPrice >= Math.min(c.open, c.close) && levelPrice <= Math.max(c.open, c.close);
      const rowWeight = inBody ? 1.45 : 0.7;
      const rowVol = (totalVol / rows) * rowWeight;
      const bias = Math.max(0.15, Math.min(0.85, isBull ? 0.5 + closeRatio * 0.3 : 0.5 - (1 - closeRatio) * 0.3));
      const buyVolume = Math.round(rowVol * bias);
      const sellVolume = Math.max(0, Math.round(rowVol - buyVolume));
      const delta = buyVolume - sellVolume;
      barDelta += delta;

      if (buyVolume + sellVolume > maxRowVol) {
        maxRowVol = buyVolume + sellVolume;
        pocPrice = levelPrice;
      }

      levels.push({
        price: levelPrice,
        buyVolume,
        sellVolume,
        delta,
        isImbalanceBuy: buyVolume >= Math.max(1, sellVolume * 2.5),
        isImbalanceSell: sellVolume >= Math.max(1, buyVolume * 2.5),
      });
    }

    cvd += barDelta;
    return {
      timestamp: c.timestamp,
      totalDelta: barDelta,
      cumulativeDelta: cvd,
      pocPrice,
      levels,
    };
  });
}

const TPO_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/**
 * Time Price Opportunity (TPO / Market Profile) grouped by UTC session day.
 */
export function computeTPOProfiles(
  candles: Candle[],
  bucketsCount: number = 20
): TPOProfile[] {
  if (candles.length === 0) return [];
  const groups = new Map<string, { startIndex: number; endIndex: number; bars: Candle[] }>();

  candles.forEach((c, idx) => {
    const d = new Date(c.timestamp);
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, { startIndex: idx, endIndex: idx, bars: [c] });
    } else {
      existing.endIndex = idx;
      existing.bars.push(c);
    }
  });

  const result: TPOProfile[] = [];
  for (const [sessionKey, grp] of groups.entries()) {
    let minP = Infinity;
    let maxP = -Infinity;
    grp.bars.forEach((b) => {
      if (b.low < minP) minP = b.low;
      if (b.high > maxP) maxP = b.high;
    });
    if (minP >= maxP) continue;

    const bucketSize = (maxP - minP) / bucketsCount;
    const levelLetters: string[] = Array.from({ length: bucketsCount }, () => '');

    const sessionStartTs = Date.UTC(
      new Date(grp.bars[0].timestamp).getUTCFullYear(),
      new Date(grp.bars[0].timestamp).getUTCMonth(),
      new Date(grp.bars[0].timestamp).getUTCDate()
    );

    let ibHigh = -Infinity;
    let ibLow = Infinity;

    grp.bars.forEach((bar) => {
      const halfHourSlot = Math.max(
        0,
        Math.min(TPO_LETTERS.length - 1, Math.floor((bar.timestamp - sessionStartTs) / (30 * 60_000)))
      );
      if (halfHourSlot <= 1) {
        // First 60 minutes = Initial Balance
        if (bar.high > ibHigh) ibHigh = bar.high;
        if (bar.low < ibLow) ibLow = bar.low;
      }
      const letter = TPO_LETTERS[halfHourSlot] || 'Z';
      const loIdx = Math.max(0, Math.min(bucketsCount - 1, Math.floor((bar.low - minP) / bucketSize)));
      const hiIdx = Math.max(0, Math.min(bucketsCount - 1, Math.floor((bar.high - minP) / bucketSize)));
      for (let b = loIdx; b <= hiIdx; b++) {
        if (!levelLetters[b].includes(letter)) {
          levelLetters[b] += letter;
        }
      }
    });

    if (!Number.isFinite(ibHigh)) {
      ibHigh = grp.bars[0].high;
      ibLow = grp.bars[0].low;
    }

    const levels: TPOLevel[] = levelLetters.map((letters, idx) => {
      const priceMin = minP + idx * bucketSize;
      const priceMax = priceMin + bucketSize;
      return {
        priceMin,
        priceMax,
        priceMid: (priceMin + priceMax) / 2,
        letters,
        tpoCount: letters.length,
        isPOC: false,
        isVAH: false,
        isVAL: false,
      };
    });

    let pocIdx = 0;
    let maxTpo = -1;
    let totalTpo = 0;
    levels.forEach((lv, idx) => {
      totalTpo += lv.tpoCount;
      if (lv.tpoCount > maxTpo) {
        maxTpo = lv.tpoCount;
        pocIdx = idx;
      }
    });

    if (levels[pocIdx]) levels[pocIdx].isPOC = true;

    const target70 = totalTpo * 0.7;
    let acc = maxTpo;
    let top = pocIdx;
    let bot = pocIdx;
    while (acc < target70 && (top < levels.length - 1 || bot > 0)) {
      const up = top < levels.length - 1 ? levels[top + 1].tpoCount : -1;
      const dn = bot > 0 ? levels[bot - 1].tpoCount : -1;
      if (up >= dn && top < levels.length - 1) {
        top++;
        acc += levels[top].tpoCount;
      } else if (bot > 0) {
        bot--;
        acc += levels[bot].tpoCount;
      } else {
        break;
      }
    }

    if (levels[top]) levels[top].isVAH = true;
    if (levels[bot]) levels[bot].isVAL = true;

    result.push({
      sessionKey,
      startIndex: grp.startIndex,
      endIndex: grp.endIndex,
      ibHigh,
      ibLow,
      pocPrice: levels[pocIdx]?.priceMid ?? grp.bars[0].close,
      vahPrice: levels[top]?.priceMax ?? maxP,
      valPrice: levels[bot]?.priceMin ?? minP,
      levels,
    });
  }

  return result;
}
