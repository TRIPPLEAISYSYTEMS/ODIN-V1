// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import type { ActiveIndicator, Candle, PriceAlert } from '../../types/charting';
import {
  toHeikinAshi,
  toRenko,
  toLineBreak,
  toKagi,
  toPointAndFigure,
  toRangeBars,
  transformCandlesForChartType,
} from '../marketData/chartTransforms';
import {
  validateSpreadExpression,
  extractFormulaSymbols,
  computeFormulaCandles,
} from '../marketData/formulaParser';
import {
  computeFixedRangeVolumeProfile,
  computeSessionVolumeProfiles,
  computeAnchoredVWAP,
  computeVolumeFootprint,
  computeTPOProfiles,
} from '../marketData/institutionalAnalytics';
import { evaluateCustomScript } from '../indicators/customScript';
import { computeIndicators } from '../../utils/marketDataGenerator';
import { detectCandlestickPatterns, detectChartPatterns } from '../detectors/patterns';
import { parseIntervalToMs, resampleCandles, resampleTickBars, filterExtendedHoursCandles } from '../marketData/resampler';
import { evaluateAlertCondition, evaluateAlertsBatch } from '../alerts/alertEvaluator';
import {
  createInitialPaperAccount,
  placePaperOrder,
  evaluatePaperTriggers,
  closePaperPosition,
  buildDomLadder,
} from '../paperTrading';
import { UltimateChartCanvas } from '../../components/UltimateChartCanvas';
import { UltimateMultiChartWorkspace } from '../../components/UltimateMultiChartWorkspace';
import { ChartsView } from '../../components/ChartsView';
import { MarketScreenerView } from '../../components/MarketScreenerView';
import { TradingProvider } from '../../context/TradingContext';

function makeTrendCandles(count: number = 60, startPrice: number = 100): Candle[] {
  const baseTs = Date.UTC(2026, 9, 1, 8, 0, 0);
  const out: Candle[] = [];
  let price = startPrice;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i * 0.45) * 1.4 + (i % 5 === 0 ? -0.9 : 0.45);
    const open = price;
    const close = Number((open + wave).toFixed(4));
    const high = Number((Math.max(open, close) + 0.8).toFixed(4));
    const low = Number((Math.min(open, close) - 0.7).toFixed(4));
    price = close;
    out.push({
      timestamp: baseTs + i * 15 * 60_000,
      formattedTime: `10/01 ${String(8 + Math.floor(i / 4)).padStart(2, '0')}:00`,
      open,
      high,
      low,
      close,
      volume: 1000 + i * 35,
    });
  }
  return out;
}

describe('TradingView Supercharts Feature Upgrade Suite', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('1. Chart Type Transforms (Heikin Ashi, Renko, Line Break, Kagi, PnF, Range)', () => {
    it('transforms candles across all structural chart types cleanly without crashing', () => {
      const candles = makeTrendCandles(80, 100);
      const ha = toHeikinAshi(candles);
      expect(ha).toHaveLength(candles.length);
      expect(ha[0].high).toBeGreaterThanOrEqual(Math.max(ha[0].open, ha[0].close));

      const renko = toRenko(candles, 1.0);
      expect(renko.length).toBeGreaterThan(0);

      const lb = toLineBreak(candles, 3);
      expect(lb.length).toBeGreaterThan(0);

      const kagi = toKagi(candles, 1.5);
      expect(kagi.length).toBeGreaterThan(0);

      const pnf = toPointAndFigure(candles, 1.0, 3);
      expect(pnf.length).toBeGreaterThan(0);

      const rangeBars = toRangeBars(candles, 2.0);
      expect(rangeBars.length).toBeGreaterThan(0);

      expect(transformCandlesForChartType(candles, 'Candles')).toHaveLength(candles.length);
      expect(transformCandlesForChartType(candles, 'Heikin Ashi')).toHaveLength(candles.length);
    });
  });

  describe('2. Custom Spread / Formula Parser & Custom Intervals', () => {
    it('validates, extracts symbols, and computes spread expressions safely', () => {
      expect(validateSpreadExpression('EUR/USD*GBP/USD').valid).toBe(true);
      expect(validateSpreadExpression('EUR/USD +').valid).toBe(false);
      expect(extractFormulaSymbols('XAUUSD/USDJPY + 2')).toEqual(['XAUUSD', 'USDJPY']);

      const s1 = makeTrendCandles(20, 1.1);
      const s2 = makeTrendCandles(20, 1.25);
      const synthetic = computeFormulaCandles('EUR/USD*GBP/USD', {
        'EUR/USD': s1,
        'GBP/USD': s2,
      });
      expect(synthetic).toHaveLength(20);
      expect(synthetic[0].close).toBeCloseTo(s1[0].close * s2[0].close, 3);
    });

    it('parses custom timeframes and resamples bars + extended hours', () => {
      expect(parseIntervalToMs('45m')).toBe(45 * 60_000);
      expect(parseIntervalToMs('2h')).toBe(2 * 3600_000);
      expect(parseIntervalToMs('1W')).toBe(7 * 86_400_000);

      const bars = makeTrendCandles(40, 100);
      const h1 = resampleCandles(bars, '1h');
      expect(h1.length).toBeLessThan(bars.length);

      const ticks = resampleTickBars(bars, 5);
      expect(ticks).toHaveLength(8);

      const rth = filterExtendedHoursCandles(bars);
      expect(rth.length).toBeGreaterThan(0);
    });
  });

  describe('3. Indicator-on-Indicator Stacking & Custom Scripts', () => {
    it('evaluates Pine-like custom scripts without eval and resolves indicator-on-indicator chains', () => {
      const candles = makeTrendCandles(50, 100);
      const res = evaluateCustomScript('r = rsi(close, period)\nsma(r, 5)', candles, { period: 14 });
      expect(res.error).toBeUndefined();
      expect(res.series.filter((v) => v !== null).length).toBeGreaterThan(20);

      const indicators: ActiveIndicator[] = [
        {
          id: 'rsi1',
          type: 'RSI',
          name: 'RSI 14',
          category: 'Momentum',
          color: '#ec4899',
          visible: true,
          isSubPane: true,
          params: { period: 14 },
        },
        {
          id: 'smaOnRsi',
          type: 'SMA',
          name: 'SMA on RSI',
          category: 'Trend',
          color: '#f59e0b',
          visible: true,
          isSubPane: true,
          params: { period: 5, source: 'ind:rsi1' },
        },
        {
          id: 'custom1',
          type: 'CUSTOM_SCRIPT',
          name: 'Custom Spread Momentum',
          category: 'Custom',
          color: '#22d3ee',
          visible: true,
          isSubPane: true,
          params: { period: 10, scriptFormula: 'ema(close, period) - sma(close, 20)' },
        },
      ];

      const computed = computeIndicators(candles, indicators);
      const last = computed[computed.length - 1];
      expect(typeof last['RSI_rsi1']).toBe('number');
      expect(typeof last['SMA_smaOnRsi']).toBe('number');
      expect(typeof last['CUSTOM_SCRIPT_custom1']).toBe('number');
    });
  });

  describe('4. Institutional Analytics & Automated Pattern Recognition', () => {
    it('computes FRVP, Session VP, Anchored VWAP, Volume Footprint, and TPO profiles', () => {
      const candles = makeTrendCandles(60, 2600);
      const frvp = computeFixedRangeVolumeProfile(candles, 10, 50, 16);
      expect(frvp.buckets.some((b) => b.isPOC)).toBe(true);
      expect(frvp.vahPrice).not.toBeNull();
      expect(frvp.valPrice).not.toBeNull();
      expect(frvp.vahPrice!).toBeGreaterThanOrEqual(frvp.valPrice!);

      const sessions = computeSessionVolumeProfiles(candles, 12);
      expect(sessions.length).toBeGreaterThan(0);

      const avwap = computeAnchoredVWAP(candles, candles[15].timestamp);
      expect(typeof avwap[15]).toBe('number');
      expect(avwap[10]).toBeNull();

      const fp = computeVolumeFootprint(candles.slice(0, 10), 5);
      expect(fp).toHaveLength(10);

      const tpo = computeTPOProfiles(candles, 12);
      expect(tpo.length).toBeGreaterThan(0);
      expect(tpo[0].ibHigh).toBeGreaterThanOrEqual(tpo[0].ibLow);
    });

    it('detects candlestick patterns and causal chart structures', () => {
      const baseTs = Date.UTC(2026, 9, 1, 9, 0, 0);
      const candles: Candle[] = [
        { timestamp: baseTs, formattedTime: '0', open: 104, high: 105.5, low: 103.5, close: 105, volume: 400 },
        { timestamp: baseTs + 60_000, formattedTime: '1', open: 105, high: 106, low: 100, close: 101, volume: 500 },
        { timestamp: baseTs + 120_000, formattedTime: '2', open: 100.5, high: 107, low: 100, close: 106.5, volume: 900 },
      ];
      const cp = detectCandlestickPatterns(candles);
      expect(cp.some((p) => p.type === 'BULLISH_ENGULFING')).toBe(true);

      const trend = makeTrendCandles(80, 100);
      const chartPats = detectChartPatterns(trend);
      expect(Array.isArray(chartPats)).toBe(true);
    });
  });

  describe('5. Alerts, Channels, Trendline Crosses & Cooldowns', () => {
    it('evaluates channels, pct moves, indicator crosses, drawing trendline crosses, expiration, and cooldowns', () => {
      const base: PriceAlert = {
        id: 'al-1',
        symbol: 'EUR/USD',
        targetPrice: 1.1,
        condition: 'ENTERS_CHANNEL',
        lowerPrice: 1.09,
        upperPrice: 1.1,
        message: 'Channel',
        createdAt: 1000,
        isTriggered: false,
        isPersistent: true,
      };
      expect(evaluateAlertCondition(base, 1.095, 1.088)).toBe(true);
      expect(evaluateAlertCondition({ ...base, condition: 'EXITS_CHANNEL' }, 1.102, 1.095)).toBe(true);
      expect(
        evaluateAlertCondition({ ...base, targetPrice: 100, pctMove: 2, condition: 'PCT_MOVE_UP' }, 102.5, 101)
      ).toBe(true);
      expect(
        evaluateAlertCondition(
          { ...base, condition: 'INDICATOR_CROSS_UP', indicatorField: 'RSI', indicatorThreshold: 70 },
          1.1,
          1.09,
          { indicatorValues: { RSI: { current: 72, previous: 68 } } }
        )
      ).toBe(true);
      expect(
        evaluateAlertCondition(
          {
            ...base,
            condition: 'DRAWING_CROSS',
            drawingPoints: [
              { timestamp: 1000, price: 100 },
              { timestamp: 2000, price: 110 },
            ],
          },
          106,
          104,
          { nowMs: 1500 }
        )
      ).toBe(true);

      const cooled = evaluateAlertsBatch(
        [
          {
            ...base,
            condition: 'ABOVE',
            targetPrice: 1.09,
            triggerTime: 50_000,
            cooldownSeconds: 30,
          },
        ],
        { 'EUR/USD': { price: 1.095 } },
        60_000
      );
      expect(cooled.triggered).toHaveLength(0);
    });
  });

  describe('6. Isolated Paper Trading & DOM Ladder', () => {
    it('executes market/limit orders, bracket SL/TP, and closes positions cleanly', () => {
      let acct = createInitialPaperAccount(100_000);
      acct = placePaperOrder(acct, {
        symbol: 'EUR/USD',
        side: 'BUY',
        type: 'MARKET',
        quantity: 1,
        currentPrice: 1.1,
        stopLoss: 1.095,
        takeProfit: 1.11,
      });
      expect(acct.positions.filter((p) => p.status === 'OPEN')).toHaveLength(1);

      acct = evaluatePaperTriggers(acct, 'EUR/USD', {
        price: 1.11,
        high: 1.112,
        low: 1.101,
      });
      expect(acct.positions.filter((p) => p.status === 'OPEN')).toHaveLength(0);
      expect(acct.positions.filter((p) => p.status === 'CLOSED')).toHaveLength(1);
      expect(acct.balanceUSD).toBeGreaterThan(100_000);

      const ladder = buildDomLadder(1.1, 'EUR/USD', 4);
      expect(ladder.length).toBeGreaterThan(4);

      acct = placePaperOrder(acct, {
        symbol: 'EUR/USD',
        side: 'SELL',
        type: 'MARKET',
        quantity: 1,
        currentPrice: 1.1,
      });
      const openPos = acct.positions.find((p) => p.status === 'OPEN');
      expect(openPos).toBeDefined();
      acct = closePaperPosition(acct, openPos!.id, 1.099);
      expect(acct.positions.filter((p) => p.status === 'OPEN')).toHaveLength(0);
    });
  });

  describe('7. Upgraded UI Views (Supercharts Canvas, Multi-Chart Workspace, ChartsView, Screener)', () => {
    it('renders UltimateChartCanvas with chart type selector, paper toggle, object tree & bar replay', () => {
      const candles = makeTrendCandles(40, 2600);
      render(
        <UltimateChartCanvas
          id="tv-pane"
          pair="XAU/USD"
          timeframe="15m"
          candles={candles}
          indicators={[]}
        />
      );
      expect(screen.getByText(/40 real bars/i)).toBeDefined();
      const ctSelect = screen.getByLabelText(/Chart Type/i) as HTMLSelectElement;
      fireEvent.change(ctSelect, { target: { value: 'Heikin Ashi' } });
      expect(ctSelect.value).toBe('Heikin Ashi');

      fireEvent.click(screen.getByTitle(/Paper Trading & DOM Ladder/i));
      expect(screen.getByText(/Isolated from Live & Prop-Firm Risk Engine/i)).toBeDefined();
    });

    it('renders UltimateMultiChartWorkspace with ODIN Supercharts default and sync menu', () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ error: 'Offline' }), { status: 501 }))
      );
      render(
        <TradingProvider>
          <UltimateMultiChartWorkspace />
        </TradingProvider>
      );
      expect(screen.getByText(/ODIN Supercharts/i)).toBeDefined();
      const layoutSelect = screen.getByLabelText(/Multi-Chart Grid Layout/i) as HTMLSelectElement;
      fireEvent.change(layoutSelect, { target: { value: '2' } });
      expect(layoutSelect.value).toBe('2');
    });

    it('renders ChartsView in Live TV Feed mode initially and switches to ODIN Supercharts workspace', () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ error: 'Offline' }), { status: 501 }))
      );
      render(
        <TradingProvider>
          <ChartsView />
        </TradingProvider>
      );
      expect(screen.getByText(/LIVE MARKET FEED/i)).toBeDefined();
      fireEvent.click(screen.getByRole('button', { name: /Multi-Chart ODIN Supercharts Workspace/i }));
      expect(screen.getByLabelText(/Multi-Chart Grid Layout/i)).toBeDefined();
    });

    it('renders MarketScreenerView with Screener, Heatmap, and Fundamentals fallback', () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ error: 'No quote provider' }), { status: 503 }))
      );
      render(
        <TradingProvider>
          <MarketScreenerView />
        </TradingProvider>
      );
      expect(screen.getByText(/Multi-Asset Market Screener/i)).toBeDefined();
      fireEvent.click(screen.getByRole('button', { name: /Fundamentals, Options & Calendar/i }));
      expect(screen.getByText(/Corporate Fundamentals & Options Greeks Provider Unconfigured/i)).toBeDefined();
    });
  });
});
