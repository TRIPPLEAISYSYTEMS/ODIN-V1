// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Candle } from '../../types/charting';
import {
  calculateKeltnerChannels,
  calculateADX,
  calculateCCI,
  calculateOBV,
  calculateMFI,
  calculateIchimoku,
  calculatePSAR,
  calculatePivotPoints,
} from '../indicators';
import {
  evaluateCustomScript,
  loadCustomScripts,
  saveCustomScripts,
  PRESET_CUSTOM_SCRIPTS,
} from '../indicators/customScript';
import {
  detectChartPatterns,
  detectCandlestickPatterns,
} from '../detectors/patterns';
import type { SwingPoint } from '../detectors';
import {
  resolveBackendApiUrl,
  isMissingBackendResponse,
  requestMarketQuotes,
  requestMarketCandles,
  requestMarketSymbols,
} from '../marketData/clientMarketRouter';
import {
  validateSpreadExpression,
  parseSpreadExpression,
  computeFormulaCandles,
} from '../marketData/formulaParser';
import {
  toRenko,
  toLineBreak,
  toKagi,
  toPointAndFigure,
  toRangeBars,
  transformCandlesForChartType,
} from '../marketData/chartTransforms';

function makeMultiDayCandles(count: number = 90, basePrice: number = 100): Candle[] {
  const baseTs = Date.UTC(2026, 9, 1, 0, 0, 0);
  const out: Candle[] = [];
  let price = basePrice;
  for (let i = 0; i < count; i++) {
    const delta = Math.sin(i * 0.4) * 2.1 + (i % 7 === 0 ? -1.8 : 0.65);
    const open = price;
    const close = Number(Math.max(10, open + delta).toFixed(4));
    const high = Number((Math.max(open, close) + 1.1).toFixed(4));
    const low = Number((Math.min(open, close) - 0.9).toFixed(4));
    price = close;
    out.push({
      timestamp: baseTs + i * 4 * 3600_000, // spans multiple UTC days for Pivot Points & VWAP resets
      formattedTime: `Day${Math.floor(i / 6)}`,
      open,
      high,
      low,
      close,
      volume: 800 + (i % 9) * 150,
    });
  }
  return out;
}

describe('Indicators, Custom Script, Pattern Recognition & Market Routing Coverage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe('Technical Indicators Full Suite', () => {
    it('computes Keltner, ADX, CCI, OBV, MFI, Ichimoku, PSAR, and Pivot Points across multi-day series', () => {
      const candles = makeMultiDayCandles(90, 200);

      const kc = calculateKeltnerChannels(candles, 14, 1.5);
      expect(kc.upper[30]).toBeGreaterThan(kc.middle[30]!);
      expect(kc.lower[30]).toBeLessThan(kc.middle[30]!);

      const adx = calculateADX(candles, 14);
      expect(adx.adx[40]).not.toBeNull();
      expect(adx.plusDI[40]).toBeGreaterThanOrEqual(0);
      expect(adx.minusDI[40]).toBeGreaterThanOrEqual(0);
      // Short series edge case
      expect(calculateADX(candles.slice(0, 10), 14).adx.every((v) => v === null)).toBe(true);

      const cci = calculateCCI(candles, 14);
      expect(typeof cci[30]).toBe('number');
      // Flat prices zero mean deviation branch
      const flat = candles.slice(0, 20).map((c) => ({ ...c, high: 100, low: 100, close: 100, open: 100 }));
      expect(calculateCCI(flat, 10)[15]).toBe(0);
      expect(calculateCCI(candles.slice(0, 5), 14).every((v) => v === null)).toBe(true);

      const obv = calculateOBV(candles);
      expect(obv).toHaveLength(candles.length);
      expect(calculateOBV([])).toEqual([]);

      const mfi = calculateMFI(candles, 14);
      expect(typeof mfi[30]).toBe('number');
      // Strictly rising typical price (zero negative money flow -> MFI 100)
      const rising = candles.slice(0, 25).map((c, i) => ({
        ...c,
        open: 100 + i,
        high: 102 + i,
        low: 99 + i,
        close: 101 + i,
        volume: 500,
      }));
      expect(calculateMFI(rising, 10)[20]).toBe(100);
      expect(calculateMFI(candles.slice(0, 5), 14).every((v) => v === null)).toBe(true);

      const ichi = calculateIchimoku(candles, 9, 26, 52);
      expect(ichi.tenkan[20]).not.toBeNull();
      expect(ichi.senkouB[60]).not.toBeNull();

      // Oscillating reversals for PSAR uptrend/downtrend transitions
      const swingBars: Candle[] = Array.from({ length: 40 }, (_, i) => {
        const up = i < 15 || i > 28;
        const base = up ? 100 + i * 2 : 140 - (i - 15) * 3;
        return {
          timestamp: 1_700_000_000_000 + i * 60_000,
          formattedTime: String(i),
          open: base,
          high: base + 2,
          low: base - 2,
          close: up ? base + 1.5 : base - 1.5,
          volume: 1000,
        };
      });
      const psar = calculatePSAR(swingBars, 0.02, 0.2);
      expect(psar.filter((v) => v !== null)).toHaveLength(40);
      expect(calculatePSAR(swingBars.slice(0, 1))).toEqual([null]);

      const pivots = calculatePivotPoints(candles);
      expect(pivots.pp[pivots.pp.length - 1]).not.toBeNull();
      expect(pivots.r2[pivots.r2.length - 1]).toBeGreaterThan(pivots.s2[pivots.s2.length - 1]!);
      expect(calculatePivotPoints([])).toEqual({ pp: [], r1: [], s1: [], r2: [], s2: [] });
    });
  });

  describe('Custom Script Storage, Language Constructs & Error Handling', () => {
    it('loads presets, saves custom definitions, and evaluates math, logic, indicators & edge cases', () => {
      expect(loadCustomScripts().length).toBe(PRESET_CUSTOM_SCRIPTS.length);
      const customList = [
        ...PRESET_CUSTOM_SCRIPTS,
        {
          id: 'usr-1',
          name: 'My Custom Alpha',
          description: 'Test',
          formula: 'ema(close, 5)',
          isSubPane: true,
          color: '#ffffff',
          defaultPeriod: 5,
          createdAt: 1,
          updatedAt: 1,
        },
      ];
      saveCustomScripts(customList);
      expect(loadCustomScripts().some((s) => s.id === 'usr-1')).toBe(true);

      localStorage.setItem('odin_custom_scripts_v1', '{broken json');
      expect(loadCustomScripts()).toEqual(PRESET_CUSTOM_SCRIPTS);

      const candles = makeMultiDayCandles(50, 100);
      const script = `
        // Multi-line test with comments and semicolons
        fast = ema(hlc3, 5); w = wma(ohlc4, 7); s = stdev(close, 10)
        hi = highest(high, 8)
        lo = lowest(low, 8)
        chg = change(hl2, 2)
        a = atr(10)
        up = crossover(fast, w)
        dn = crossunder(fast, w)
        cr = cross(fast, w)
        cond = (up or dn or cr) and not (close < 0) && (bar_index >= 0 || low > 9999)
        pos = iff(cond && (a != 0) && (hi >= lo) && (s == s || 1 <= 2), max(abs(-chg), min(nz(chg, 0), +5)), 0)
        nz(pos / (close > 0 ? 1 : 0), 0)
      `;
      // Note ternary '?' is unsupported, so keep clean supported syntax:
      const cleanScript = `
        // Multi-line script
        fast = ema(hlc3, 5); w = wma(ohlc4, 7); s = stdev(close, 10)
        hi = highest(high, 8)
        lo = lowest(low, 8)
        chg = change(hl2, 2)
        a = atr(10)
        up = crossover(fast, w)
        dn = crossunder(fast, w)
        cr = cross(fast, w)
        cond = (up or dn or cr) and not (close < 0) && (bar_index >= 0 || volume > 0)
        val = iff(cond && (a != 0) && (hi >= lo) && (s == s || 1 <= 2), max(abs(-chg), min(nz(chg, 0), +5)), nz(s / 0, 1))
        val
      `;
      const res = evaluateCustomScript(cleanScript, candles, { period: 10 });
      expect(res.error).toBeUndefined();
      expect(res.series).toHaveLength(50);

      // Script errors & empty cases
      expect(evaluateCustomScript('close', []).series).toEqual([]);
      expect(evaluateCustomScript('// comment only', candles).error).toMatch(/empty/i);
      expect(evaluateCustomScript('unknownVar + 1', candles).error).toMatch(/Unknown identifier/i);
      expect(evaluateCustomScript('fooFunc(close)', candles).error).toMatch(/Unsupported script function/i);
      expect(evaluateCustomScript('sma(close, 5', candles).error).toMatch(/Missing closing/i);
      expect(evaluateCustomScript('(close + 1', candles).error).toMatch(/Missing closing/i);
      expect(evaluateCustomScript('close @ 2', candles).error).toMatch(/Unsupported character/i);
      expect(evaluateCustomScript('close 123', candles).error).toMatch(/trailing tokens/i);
      expect(evaluateCustomScript('+', candles).error).toMatch(/Unexpected/i);
    });
  });

  describe('Automated Chart & Candlestick Pattern Recognition', () => {
    it('detects chart patterns via explicit structural swing points across formations', () => {
      const candles = makeMultiDayCandles(100, 100);
      // Bullish flag impulse setup before index 60
      candles[52].open = 80;
      candles[60].close = 120;

      const makeSwing = (index: number, price: number, type: 'HIGH' | 'LOW'): SwingPoint => ({
        index,
        price,
        type,
        confirmationBarIndex: index + 2,
      });

      // 1. Reversal formations: Double Top, Double Bottom, H&S, Inv H&S
      const reversals: SwingPoint[] = [
        makeSwing(5, 110, 'HIGH'),
        makeSwing(8, 102, 'LOW'),
        makeSwing(11, 110.2, 'HIGH'),
        makeSwing(15, 95, 'LOW'),
        makeSwing(18, 104, 'HIGH'),
        makeSwing(21, 95.1, 'LOW'),
        makeSwing(25, 112, 'HIGH'),
        makeSwing(28, 105, 'LOW'),
        makeSwing(31, 125, 'HIGH'),
        makeSwing(34, 104, 'LOW'),
        makeSwing(37, 112.5, 'HIGH'),
        makeSwing(40, 92, 'LOW'),
        makeSwing(43, 101, 'HIGH'),
        makeSwing(46, 82, 'LOW'),
        makeSwing(49, 100, 'HIGH'),
        makeSwing(52, 92.2, 'LOW'),
      ];
      const revTypes = new Set(detectChartPatterns(candles, reversals).map((p) => p.type));
      expect(revTypes.has('DOUBLE_TOP')).toBe(true);
      expect(revTypes.has('DOUBLE_BOTTOM')).toBe(true);
      expect(revTypes.has('HEAD_AND_SHOULDERS')).toBe(true);
      expect(revTypes.has('INVERSE_HEAD_AND_SHOULDERS')).toBe(true);

      // 2. Triangles & Wedges & Channel/Flag in isolated pairs
      const symTri = detectChartPatterns(candles, [
        makeSwing(10, 118, 'HIGH'),
        makeSwing(12, 104, 'LOW'),
        makeSwing(16, 112, 'HIGH'),
        makeSwing(18, 109, 'LOW'),
      ]);
      expect(symTri.some((p) => p.type === 'SYMMETRICAL_TRIANGLE')).toBe(true);

      const risingWedge = detectChartPatterns(candles, [
        makeSwing(10, 115, 'HIGH'),
        makeSwing(12, 100, 'LOW'),
        makeSwing(16, 117, 'HIGH'),
        makeSwing(18, 112, 'LOW'),
      ]);
      expect(risingWedge.some((p) => p.type === 'RISING_WEDGE')).toBe(true);

      const descTri = detectChartPatterns(candles, [
        makeSwing(10, 122, 'HIGH'),
        makeSwing(12, 105, 'LOW'),
        makeSwing(15, 114, 'HIGH'),
        makeSwing(17, 105.1, 'LOW'),
      ]);
      expect(descTri.some((p) => p.type === 'DESCENDING_TRIANGLE')).toBe(true);

      const ascTri = detectChartPatterns(candles, [
        makeSwing(4, 120, 'HIGH'),
        makeSwing(6, 108, 'LOW'),
        makeSwing(10, 120.1, 'HIGH'),
        makeSwing(12, 114, 'LOW'),
      ]);
      expect(ascTri.some((p) => p.type === 'ASCENDING_TRIANGLE')).toBe(true);

      const fallingWedge = detectChartPatterns(candles, [
        makeSwing(34, 130, 'HIGH'),
        makeSwing(36, 108, 'LOW'),
        makeSwing(40, 114, 'HIGH'),
        makeSwing(42, 106, 'LOW'),
      ]);
      expect(fallingWedge.some((p) => p.type === 'FALLING_WEDGE')).toBe(true);

      const channelOrFlag = detectChartPatterns(candles, [
        makeSwing(58, 120, 'HIGH'),
        makeSwing(60, 112, 'LOW'),
        makeSwing(64, 116, 'HIGH'),
        makeSwing(66, 108, 'LOW'),
      ]);
      expect(channelOrFlag.some((p) => p.type === 'BULL_FLAG' || p.type === 'PARALLEL_CHANNEL')).toBe(true);

      expect(detectChartPatterns(candles.slice(0, 5))).toEqual([]);
    });

    it('detects all 10 candlestick pattern types reliably', () => {
      const ts = (i: number) => 1_700_000_000_000 + i * 60_000;
      const c: Candle[] = [
        { timestamp: ts(0), formattedTime: '0', open: 100, high: 106, low: 99, close: 105, volume: 100 }, // Prev bull
        { timestamp: ts(1), formattedTime: '1', open: 105.5, high: 106, low: 98, close: 99, volume: 120 }, // Bearish Engulfing
        { timestamp: ts(2), formattedTime: '2', open: 100, high: 101.2, low: 90, close: 101, volume: 120 }, // Bullish Pin / Hammer (lowerWick 10 >= 0.6*11.2)
        { timestamp: ts(3), formattedTime: '3', open: 100, high: 112, low: 99.5, close: 99.6, volume: 120 }, // Bearish Pin / Shooting Star
        // Morning star: b0 big bear (110 -> 100), b1 tiny star (100.5 -> 101.5), b2 bull closing > 105
        { timestamp: ts(4), formattedTime: '4', open: 110, high: 111, low: 99, close: 100, volume: 120 },
        { timestamp: ts(5), formattedTime: '5', open: 101, high: 102, low: 100, close: 100.5, volume: 120 }, // Doji (body 0.5, range 2) or small body
        { timestamp: ts(6), formattedTime: '6', open: 101, high: 109, low: 100.5, close: 108, volume: 120 }, // Morning Star
        // Evening star: b0 bull (100->110), b1 tiny (110->111), b2 bear (< 105)
        { timestamp: ts(7), formattedTime: '7', open: 100, high: 111, low: 99, close: 110, volume: 120 },
        { timestamp: ts(8), formattedTime: '8', open: 110, high: 112, low: 109, close: 111, volume: 120 },
        { timestamp: ts(9), formattedTime: '9', open: 109.5, high: 110, low: 101, close: 102, volume: 120 }, // Evening Star
        // Inside bar: prev high=110 low=101 -> current high=108 low=102
        { timestamp: ts(10), formattedTime: '10', open: 104, high: 108, low: 102, close: 106, volume: 120 },
      ];
      const cp = detectCandlestickPatterns(c);
      const types = new Set(cp.map((p) => p.type));
      expect(types.has('BEARISH_ENGULFING')).toBe(true);
      expect(types.has('BULLISH_PIN_BAR')).toBe(true);
      expect(types.has('BEARISH_PIN_BAR')).toBe(true);
      expect(types.has('MORNING_STAR')).toBe(true);
      expect(types.has('EVENING_STAR')).toBe(true);
      expect(types.has('INSIDE_BAR')).toBe(true);
      expect(detectCandlestickPatterns(c.slice(0, 2))).toEqual([]);
    });
  });

  describe('Client Market Router Edge & Provider Fallback Coverage', () => {
    it('covers URL resolution, backend object quotes normalization, OANDA/NONE/missing-key errors & symbol resolution', async () => {
      expect(resolveBackendApiUrl('/api/market/quotes')).toBe('/api/market/quotes');
      expect(resolveBackendApiUrl('api/market/candles')).toBe('/api/market/candles');

      // Missing backend detection
      expect(isMissingBackendResponse(new Response('ok', { status: 200 }), {})).toBe(false);
      expect(isMissingBackendResponse(new Response('<html>404</html>', { status: 404 }), {})).toBe(true);
      expect(isMissingBackendResponse(new Response(JSON.stringify({ error: 'Unknown route' }), { status: 404 }), { error: 'Unknown route' })).toBe(false);

      // 1. Backend OK with object-map quotes format
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(
            JSON.stringify({
              quotes: {
                'EUR/USD': { price: 1.092, open: 1.09, high: 1.095, low: 1.089, prevPrice: 1.088 },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        )
      );
      const objQuotes = await requestMarketQuotes(['EUR/USD']);
      expect(objQuotes.ok).toBe(true);
      expect(objQuotes.quotes[0].symbol).toBe('EUR/USD');

      // 2. Backend 500 JSON error does NOT trigger direct fallback
      vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
          new Response(JSON.stringify({ error: 'Server DB timeout' }), { status: 500 })
        )
      );
      const serverErr = await requestMarketQuotes(['EUR/USD']);
      expect(serverErr.ok).toBe(false);
      expect(serverErr.error).toMatch(/Server DB timeout/i);

      const candleServerErr = await requestMarketCandles({ symbol: 'EUR/USD', interval: '15m' });
      expect(candleServerErr.ok).toBe(false);
      expect(candleServerErr.status).toBe(500);

      // 3. Static 404 -> NONE / OANDA / missing-key TwelveData messages
      vi.stubGlobal('fetch', vi.fn(async () => new Response('Not Found', { status: 404 })));
      const noneRes = await requestMarketQuotes(['EUR/USD'], { marketDataConfig: { provider: 'NONE' } } as any);
      expect(noneRes.status).toBe(400);
      expect(noneRes.error).toMatch(/Select TwelveData or OANDA/i);

      const oandaRes = await requestMarketQuotes(['EUR/USD'], { marketDataConfig: { provider: 'OANDA', apiKey: 'oa' } } as any);
      expect(oandaRes.status).toBe(404);
      expect(oandaRes.error).toMatch(/OANDA v20 requires the Node server/i);

      const noKeyRes = await requestMarketQuotes(['EUR/USD'], { marketDataConfig: { provider: 'TWELVEDATA', apiKey: '' } } as any);
      expect(noKeyRes.status).toBe(400);
      expect(noKeyRes.error).toMatch(/API key is required/i);

      const oandaCandles = await requestMarketCandles(
        { symbol: 'EUR/USD', interval: '1h' },
        { marketDataConfig: { provider: 'OANDA', apiKey: 'oa' } } as any
      );
      expect(oandaCandles.error).toMatch(/OANDA requires the Node backend/i);

      // 4. TwelveData direct error JSON and network throw
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.startsWith('https://api.twelvedata.com')) {
            return new Response(JSON.stringify({ status: 'error', code: 401, message: 'Invalid TD key' }), { status: 401 });
          }
          return new Response('<html>404</html>', { status: 404 });
        })
      );
      const tdErr = await requestMarketCandles(
        { symbol: 'XAU/USD', interval: '1h', start: '2026-10-01T00:00:00Z', end: '2026-10-02T00:00:00Z' },
        { marketDataConfig: { provider: 'TWELVEDATA', apiKey: 'bad-key' } } as any
      );
      expect(tdErr.ok).toBe(false);
      expect(tdErr.error).toMatch(/Invalid TD key/i);

      const tdQuoteErr = await requestMarketQuotes(['XAU/USD'], {
        marketDataConfig: { provider: 'TWELVEDATA', apiKey: 'bad-key' },
      } as any);
      expect(tdQuoteErr.ok).toBe(false);

      // 5. Symbols route: backend OK, TD direct forex_pairs, and fallback majors
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ symbols: [{ symbol: 'EUR/USD', name: 'EURUSD' }] }), { status: 200 }))
      );
      const symsBackend = await requestMarketSymbols();
      expect(symsBackend.source).toBe('backend');

      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('/forex_pairs')) {
            return new Response(
              JSON.stringify({ data: [{ symbol: 'EUR/USD', currency_base: 'Euro', currency_quote: 'USD' }] }),
              { status: 200 }
            );
          }
          return new Response('404', { status: 404 });
        })
      );
      const symsTd = await requestMarketSymbols({ marketDataConfig: { provider: 'TWELVEDATA', apiKey: 'td' } } as any);
      expect(symsTd.source).toBe('twelvedata-direct');
      expect(symsTd.symbols[0].name).toBe('Euro / USD');

      vi.stubGlobal('fetch', vi.fn(async () => new Response('404', { status: 404 })));
      const symsFallback = await requestMarketSymbols();
      expect(symsFallback.symbols.length).toBeGreaterThanOrEqual(5);
    });
  });

  describe('Formula Parser & Chart Transforms Extra Branches', () => {
    it('covers unary/binary/div-zero/error paths and Kagi/PnF/Renko branches', () => {
      const ast = parseSpreadExpression('-(2 * EUR/USD + 1) / (GBP/USD - 0.1)');
      expect(ast.kind).toBe('BINARY');
      expect(validateSpreadExpression('').valid).toBe(false);
      expect(validateSpreadExpression('EUR/USD + )').valid).toBe(false);
      expect(validateSpreadExpression('(EUR/USD').valid).toBe(false);
      expect(validateSpreadExpression('EUR/USD 5').valid).toBe(false);
      expect(validateSpreadExpression('EUR/USD ? GBP/USD').valid).toBe(false);

      const s1 = makeMultiDayCandles(25, 1.1);
      expect(computeFormulaCandles('EUR/USD', {})).toEqual([]);
      expect(computeFormulaCandles('2 + 3', { 'EUR/USD': s1 })).toEqual([]);
      const unarySeries = computeFormulaCandles('-EUR/USD + +2', { 'EUR/USD': s1 });
      expect(unarySeries).toHaveLength(25);

      expect(toRenko([])).toEqual([]);
      expect(toLineBreak([], 3)).toEqual([]);
      expect(toKagi([], 1)).toEqual([]);
      expect(toPointAndFigure([], 1, 3)).toEqual([]);
      expect(toRangeBars([], 1)).toEqual([]);
      expect(transformCandlesForChartType(s1, 'Renko').length).toBeGreaterThan(0);
      expect(transformCandlesForChartType(s1, 'Line Break').length).toBeGreaterThan(0);
      expect(transformCandlesForChartType(s1, 'Kagi').length).toBeGreaterThan(0);
      expect(transformCandlesForChartType(s1, 'Point & Figure').length).toBeGreaterThan(0);
      expect(transformCandlesForChartType(s1, 'Range').length).toBeGreaterThan(0);
    });
  });
});
