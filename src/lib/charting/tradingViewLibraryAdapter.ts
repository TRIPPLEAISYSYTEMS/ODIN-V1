import type { ScoutChartFocus } from '../../types/scout';
import { buildTradingViewWidgetStudies } from './tradingViewStudies';

/**
 * Minimal typed surface of TradingView's licensed Charting Library SDK.
 * NOTE: TradingView's free public `s3.tradingview.com/tv.js` widget does NOT expose
 * `onChartReady` / `activeChart().createShape()` across its cross-origin iframe.
 * This adapter detects those APIs at runtime and draws natively whenever a licensed
 * self-hosted Charting Library widget is mounted.
 */
export interface TvChartPoint {
  time: number; // UNIX seconds
  price: number;
}

export interface TvChartApi {
  createStudy?: (
    name: string,
    forceOverlay?: boolean,
    lock?: boolean,
    inputs?: Record<string, unknown> | unknown[]
  ) => Promise<unknown> | unknown;
  createShape?: (
    point: TvChartPoint,
    options: Record<string, unknown>
  ) => Promise<string | null> | string | null;
  createMultipointShape?: (
    points: TvChartPoint[],
    options: Record<string, unknown>
  ) => Promise<string | null> | string | null;
  removeEntity?: (entityId: string) => void;
}

export interface TvLibraryWidgetLike {
  onChartReady?: (cb: () => void) => void;
  activeChart?: () => TvChartApi;
}

export function hasChartingLibraryDrawingApi(widget: unknown): widget is TvLibraryWidgetLike {
  if (!widget || typeof widget !== 'object') return false;
  const candidate = widget as TvLibraryWidgetLike;
  return typeof candidate.onChartReady === 'function' && typeof candidate.activeChart === 'function';
}

function toSeconds(tsMs: number | undefined, fallbackSec: number): number {
  if (!tsMs || !Number.isFinite(tsMs) || tsMs <= 0) return fallbackSec;
  return Math.floor(tsMs / 1000);
}

/**
 * Draws the complete Scout setup (Fib 0/0.5/1, HTF Premium/Discount, Pivot OB,
 * FVG/iFVG, S&D, BOS/MSS, Liquidity, Entry/SL/TP, HH/HL/LH/LL) natively inside a
 * licensed TradingView Charting Library chart instance.
 */
export async function applyScoutMarkupsToChartingLibrary(
  widget: TvLibraryWidgetLike,
  focus: ScoutChartFocus,
  studyKeys: string[] = [],
  previousEntityIds: string[] = []
): Promise<string[]> {
  const chart = widget.activeChart?.();
  if (!chart || typeof chart.createShape !== 'function' || typeof chart.createMultipointShape !== 'function') {
    return [];
  }

  for (const id of previousEntityIds) {
    try {
      chart.removeEntity?.(id);
    } catch {
      // Ignore already-removed shapes
    }
  }

  const createdIds: string[] = [];
  const pushId = (res: unknown) => {
    if (typeof res === 'string' && res.length > 0) createdIds.push(res);
  };

  // 1. Apply built-in TradingView studies when available
  if (typeof chart.createStudy === 'function') {
    for (const entry of buildTradingViewWidgetStudies(studyKeys)) {
      try {
        if (typeof entry === 'string') {
          const baseName = entry.replace(/@tv-basicstudies$/, '');
          await chart.createStudy(baseName, false, false);
        } else {
          const baseName = entry.id.replace(/@tv-basicstudies$/, '');
          await chart.createStudy(baseName, false, false, entry.inputs);
        }
      } catch {
        // Ignore individual study errors (e.g., duplicate or unavailable study)
      }
    }
  }

  const nowSec = Math.floor((focus.windowEndTs || Date.now()) / 1000);
  const startSec = Math.min(nowSec - 3600 * 6, toSeconds(focus.windowStartTs, nowSec - 3600 * 6));

  // 2. Fib Retracement (strictly 0 grey, 0.5 green, 1 grey, dashed trendline, Don't extend)
  const fibHigh = focus.htfSwingHigh ?? focus.swingHigh;
  const fibLow = focus.htfSwingLow ?? focus.swingLow;
  if (fibHigh && fibLow && fibHigh.price !== fibLow.price) {
    const isBull = focus.direction === 'BULLISH';
    const p0: TvChartPoint = {
      time: toSeconds(isBull ? fibHigh.timestamp : fibLow.timestamp, startSec),
      price: isBull ? fibHigh.price : fibLow.price,
    };
    const p1: TvChartPoint = {
      time: toSeconds(isBull ? fibLow.timestamp : fibHigh.timestamp, nowSec),
      price: isBull ? fibLow.price : fibHigh.price,
    };
    if (p1.time <= p0.time) p1.time = p0.time + 900;

    pushId(
      await chart.createMultipointShape([p0, p1], {
        shape: 'fib_retracement',
        lock: true,
        disableSelection: false,
        overrides: {
          extendLines: false,
          showCoeffs: true,
          showPrices: true,
          'trendline.visible': true,
          'trendline.color': '#94a3b8',
          'trendline.linestyle': 2,
          'trendline.linewidth': 1,
          'level1.visible': true,
          'level1.coeff': 0,
          'level1.color': '#94a3b8',
          'level1.linestyle': 0,
          'level1.linewidth': 1,
          'level2.visible': true,
          'level2.coeff': 0.5,
          'level2.color': '#22c55e',
          'level2.linestyle': 0,
          'level2.linewidth': 1,
          'level3.visible': true,
          'level3.coeff': 1,
          'level3.color': '#94a3b8',
          'level3.linestyle': 0,
          'level3.linewidth': 1,
          transparency: 91,
        },
      })
    );
  }

  // 3. Draw Zones (OB, FVG, iFVG, S&D, HTF Premium/Discount), Lines, and Swing Markers
  for (const ov of focus.overlays) {
    try {
      if (ov.kind === 'zone') {
        const left = toSeconds(ov.startTs, startSec);
        const right = Math.max(left + 900, toSeconds(ov.endTs, nowSec));
        pushId(
          await chart.createMultipointShape(
            [
              { time: left, price: Math.max(ov.top, ov.bottom) },
              { time: right, price: Math.min(ov.top, ov.bottom) },
            ],
            {
              shape: 'rectangle',
              text: ov.label,
              lock: true,
              overrides: {
                color: ov.color,
                backgroundColor: ov.color,
                transparency: ov.category === 'HTF_ZONE' ? 92 : 82,
                linewidth: 1,
                showLabel: true,
                textcolor: ov.color,
                fontsize: 10,
              },
            }
          )
        );
      } else if (ov.kind === 'line') {
        const left = toSeconds(ov.startTs, startSec);
        const right = Math.max(left + 900, toSeconds(ov.endTs, nowSec));
        if (ov.category === 'PLAN') {
          pushId(
            await chart.createShape(
              { time: left, price: ov.price },
              {
                shape: 'horizontal_line',
                text: ov.label,
                lock: true,
                overrides: {
                  linecolor: ov.color,
                  linewidth: 2,
                  linestyle: ov.dashed ? 2 : 0,
                  showLabel: true,
                  textcolor: ov.color,
                },
              }
            )
          );
        } else {
          pushId(
            await chart.createMultipointShape(
              [
                { time: left, price: ov.price },
                { time: right, price: ov.price },
              ],
              {
                shape: 'trend_line',
                text: ov.label,
                lock: true,
                overrides: {
                  linecolor: ov.color,
                  linewidth: 1,
                  linestyle: ov.category === 'LIQUIDITY' ? 1 : ov.dashed ? 2 : 0,
                  showLabel: true,
                  textcolor: ov.color,
                },
              }
            )
          );
        }
      } else if (ov.kind === 'marker') {
        pushId(
          await chart.createShape(
            { time: toSeconds(ov.timestamp, nowSec), price: ov.price },
            {
              shape: 'text',
              text: ov.label,
              lock: true,
              overrides: {
                color: ov.color,
                fontsize: 10,
                bold: true,
              },
            }
          )
        );
      }
    } catch {
      // Continue plotting remaining overlays if one shape type is rejected
    }
  }

  return createdIds;
}
