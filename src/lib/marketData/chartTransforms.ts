import { Candle, ChartType } from '../../types/charting';

export interface ChartTransformOptions {
  brickSize?: number;
  lineBreakCount?: number;
  kagiReversalPct?: number;
  pnfBoxSize?: number;
  pnfReversalBoxes?: number;
  rangeSize?: number;
}

function estimateDefaultBoxSize(candles: Candle[]): number {
  if (candles.length === 0) return 0.001;
  let sumRange = 0;
  const sampleCount = Math.min(candles.length, 50);
  for (let i = 0; i < sampleCount; i++) {
    sumRange += Math.max(0, candles[i].high - candles[i].low);
  }
  const avgRange = sumRange / sampleCount;
  const avgClose = candles[candles.length - 1].close || 1;
  return Math.max(avgRange * 0.8, avgClose * 0.0015, 1e-6);
}

/**
 * Heikin Ashi candlestick transformation
 */
export function toHeikinAshi(candles: Candle[]): Candle[] {
  if (candles.length === 0) return [];
  const out: Candle[] = [];
  let prevHaOpen = (candles[0].open + candles[0].close) / 2;
  let prevHaClose = (candles[0].open + candles[0].high + candles[0].low + candles[0].close) / 4;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const haClose = (c.open + c.high + c.low + c.close) / 4;
    const haOpen = i === 0 ? (c.open + c.close) / 2 : (prevHaOpen + prevHaClose) / 2;
    const haHigh = Math.max(c.high, haOpen, haClose);
    const haLow = Math.min(c.low, haOpen, haClose);

    out.push({
      ...c,
      open: haOpen,
      high: haHigh,
      low: haLow,
      close: haClose,
    });

    prevHaOpen = haOpen;
    prevHaClose = haClose;
  }
  return out;
}

/**
 * Renko bricks transformation (constant price box size)
 */
export function toRenko(candles: Candle[], brickSize?: number): Candle[] {
  if (candles.length === 0) return [];
  const box = Math.max(1e-7, brickSize ?? estimateDefaultBoxSize(candles));
  const bricks: Candle[] = [];

  let anchor = Math.floor(candles[0].close / box) * box;
  let trend: 1 | -1 | 0 = 0;

  for (const c of candles) {
    const price = c.close;
    if (trend === 0) {
      if (price >= anchor + box) {
        while (price >= anchor + box) {
          const open = anchor;
          const close = anchor + box;
          bricks.push({
            ...c,
            open,
            high: close,
            low: open,
            close,
          });
          anchor = close;
          trend = 1;
        }
      } else if (price <= anchor - box) {
        while (price <= anchor - box) {
          const open = anchor;
          const close = anchor - box;
          bricks.push({
            ...c,
            open,
            high: open,
            low: close,
            close,
          });
          anchor = close;
          trend = -1;
        }
      }
      continue;
    }

    if (trend === 1) {
      while (price >= anchor + box) {
        const open = anchor;
        const close = anchor + box;
        bricks.push({ ...c, open, high: close, low: open, close });
        anchor = close;
      }
      if (price <= anchor - 2 * box) {
        let revAnchor = anchor - box;
        while (price <= revAnchor - box) {
          const open = revAnchor;
          const close = revAnchor - box;
          bricks.push({ ...c, open, high: open, low: close, close });
          revAnchor = close;
        }
        anchor = revAnchor;
        trend = -1;
      }
    } else {
      while (price <= anchor - box) {
        const open = anchor;
        const close = anchor - box;
        bricks.push({ ...c, open, high: open, low: close, close });
        anchor = close;
      }
      if (price >= anchor + 2 * box) {
        let revAnchor = anchor + box;
        while (price >= revAnchor + box) {
          const open = revAnchor;
          const close = revAnchor + box;
          bricks.push({ ...c, open, high: close, low: open, close });
          revAnchor = close;
        }
        anchor = revAnchor;
        trend = 1;
      }
    }
  }

  return bricks.length > 0 ? bricks : candles.slice(0, 1);
}

/**
 * Three-Line Break (N-Line Break) transformation
 */
export function toLineBreak(candles: Candle[], linesCount: number = 3): Candle[] {
  if (candles.length === 0) return [];
  const n = Math.max(1, Math.floor(linesCount));
  const bars: Candle[] = [];

  const first = candles[0];
  bars.push({
    ...first,
    high: Math.max(first.open, first.close),
    low: Math.min(first.open, first.close),
  });

  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const last = bars[bars.length - 1];
    const isUp = last.close >= last.open;

    const recent = bars.slice(-n);
    const highestHigh = Math.max(...recent.map((b) => Math.max(b.open, b.close)));
    const lowestLow = Math.min(...recent.map((b) => Math.min(b.open, b.close)));

    if (isUp) {
      if (c.close > last.close) {
        bars.push({
          ...c,
          open: last.close,
          high: c.close,
          low: last.close,
          close: c.close,
        });
      } else if (c.close < lowestLow) {
        bars.push({
          ...c,
          open: last.open,
          high: last.open,
          low: c.close,
          close: c.close,
        });
      }
    } else {
      if (c.close < last.close) {
        bars.push({
          ...c,
          open: last.close,
          high: last.close,
          low: c.close,
          close: c.close,
        });
      } else if (c.close > highestHigh) {
        bars.push({
          ...c,
          open: last.open,
          high: c.close,
          low: last.open,
          close: c.close,
        });
      }
    }
  }

  return bars;
}

/**
 * Kagi chart transformation
 */
export function toKagi(candles: Candle[], reversalPct: number = 0.004): Candle[] {
  if (candles.length === 0) return [];
  const pct = Math.max(0.0005, reversalPct);
  const segments: Candle[] = [];

  let dir: 1 | -1 = candles.length > 1 && candles[1].close < candles[0].close ? -1 : 1;
  let extreme = candles[0].close;
  let segmentStart = candles[0].close;

  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const threshold = extreme * pct;
    if (dir === 1) {
      if (c.close > extreme) {
        extreme = c.close;
      } else if (extreme - c.close >= threshold) {
        segments.push({
          ...c,
          open: segmentStart,
          high: Math.max(segmentStart, extreme),
          low: Math.min(segmentStart, extreme),
          close: extreme,
          kagiPolarity: 'YANG',
        });
        segmentStart = extreme;
        extreme = c.close;
        dir = -1;
      }
    } else {
      if (c.close < extreme) {
        extreme = c.close;
      } else if (c.close - extreme >= threshold) {
        segments.push({
          ...c,
          open: segmentStart,
          high: Math.max(segmentStart, extreme),
          low: Math.min(segmentStart, extreme),
          close: extreme,
          kagiPolarity: 'YIN',
        });
        segmentStart = extreme;
        extreme = c.close;
        dir = 1;
      }
    }
  }

  const last = candles[candles.length - 1];
  segments.push({
    ...last,
    open: segmentStart,
    high: Math.max(segmentStart, extreme),
    low: Math.min(segmentStart, extreme),
    close: extreme,
    kagiPolarity: dir === 1 ? 'YANG' : 'YIN',
  });

  return segments;
}

/**
 * Point & Figure (PnF) columns transformation (X = up column, O = down column)
 */
export function toPointAndFigure(
  candles: Candle[],
  boxSize?: number,
  reversalBoxes: number = 3
): Candle[] {
  if (candles.length === 0) return [];
  const box = Math.max(1e-7, boxSize ?? estimateDefaultBoxSize(candles));
  const rev = Math.max(2, Math.floor(reversalBoxes));
  const columns: Candle[] = [];

  let dir: 1 | -1 = 1;
  let colStart = Math.floor(candles[0].close / box) * box;
  let colEnd = colStart + box;

  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    if (dir === 1) {
      if (c.high >= colEnd + box) {
        while (c.high >= colEnd + box) colEnd += box;
      } else if (c.low <= colEnd - rev * box) {
        columns.push({
          ...c,
          open: colStart,
          high: colEnd,
          low: colStart,
          close: colEnd,
          pnfColumn: 'X',
          pnfBoxSize: box,
        });
        const newTop = colEnd - box;
        let newBot = newTop - rev * box;
        while (c.low <= newBot - box) newBot -= box;
        colStart = newTop;
        colEnd = newBot;
        dir = -1;
      }
    } else {
      if (c.low <= colEnd - box) {
        while (c.low <= colEnd - box) colEnd -= box;
      } else if (c.high >= colEnd + rev * box) {
        columns.push({
          ...c,
          open: colStart,
          high: colStart,
          low: colEnd,
          close: colEnd,
          pnfColumn: 'O',
          pnfBoxSize: box,
        });
        const newBot = colEnd + box;
        let newTop = newBot + rev * box;
        while (c.high >= newTop + box) newTop += box;
        colStart = newBot;
        colEnd = newTop;
        dir = 1;
      }
    }
  }

  const last = candles[candles.length - 1];
  columns.push({
    ...last,
    open: colStart,
    high: Math.max(colStart, colEnd),
    low: Math.min(colStart, colEnd),
    close: colEnd,
    pnfColumn: dir === 1 ? 'X' : 'O',
    pnfBoxSize: box,
  });

  return columns;
}

/**
 * Range bars transformation (each bar closes when High - Low reaches rangeSize)
 */
export function toRangeBars(candles: Candle[], rangeSize?: number): Candle[] {
  if (candles.length === 0) return [];
  const targetRange = Math.max(1e-7, rangeSize ?? estimateDefaultBoxSize(candles) * 1.4);
  const bars: Candle[] = [];

  let barOpen = candles[0].open;
  let barHigh = candles[0].high;
  let barLow = candles[0].low;
  let barVol = candles[0].volume;
  let barStartTs = candles[0].timestamp;
  let barFormatted = candles[0].formattedTime;

  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    barHigh = Math.max(barHigh, c.high);
    barLow = Math.min(barLow, c.low);
    barVol += c.volume;

    if (barHigh - barLow >= targetRange) {
      const closeVal = c.close;
      bars.push({
        ...c,
        timestamp: barStartTs,
        formattedTime: barFormatted,
        open: barOpen,
        high: barHigh,
        low: barLow,
        close: closeVal,
        volume: barVol,
      });
      barOpen = closeVal;
      barHigh = closeVal;
      barLow = closeVal;
      barVol = 0;
      barStartTs = c.timestamp;
      barFormatted = c.formattedTime;
    }
  }

  if (bars.length === 0 || barVol > 0) {
    const last = candles[candles.length - 1];
    bars.push({
      ...last,
      timestamp: barStartTs,
      formattedTime: barFormatted,
      open: barOpen,
      high: barHigh,
      low: barLow,
      close: last.close,
      volume: barVol,
    });
  }

  return bars;
}

/**
 * Master dispatcher for chart type series transforms
 */
export function transformCandlesForChartType(
  candles: Candle[],
  chartType: ChartType = 'Candles',
  options: ChartTransformOptions = {}
): Candle[] {
  if (candles.length === 0) return candles;
  switch (chartType) {
    case 'Heikin Ashi':
      return toHeikinAshi(candles);
    case 'Renko':
      return toRenko(candles, options.brickSize);
    case 'Line Break':
      return toLineBreak(candles, options.lineBreakCount ?? 3);
    case 'Kagi':
      return toKagi(candles, options.kagiReversalPct);
    case 'Point & Figure':
      return toPointAndFigure(candles, options.pnfBoxSize, options.pnfReversalBoxes ?? 3);
    case 'Range':
      return toRangeBars(candles, options.rangeSize);
    default:
      return candles;
  }
}
