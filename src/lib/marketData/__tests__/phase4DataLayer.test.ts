// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  TwelveDataProvider,
  OandaProvider,
  splitRangeIntoWindows,
  PROVIDER_BEHAVIOR_SPECS,
} from '../../server/marketProvider';
import { fetchCandlesWithClientCache, MemoryCandleMonthStore } from '../cache';
import { parseNewsEventsCsv } from '../newsCsv';
import { runDeterministicBacktest } from '../../backtest/engine';
import { validateStrictStrategy } from '../../backtest/validateStrictStrategy';
import { FIXTURE_STRATEGY, eur, buildCandles, bar } from '../../backtest/__tests__/fixtures';
import twelveDataRecorded from './fixtures/twelveDataRecorded.json';
import oandaRecorded from './fixtures/oandaRecorded.json';
import { Candle } from '../qualityReport';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatTdUtc(ts: number): string {
  const d = new Date(ts);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:00`;
}

describe('Phase 4: Real Data Layer (P1-P3)', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'odin-p4-cache-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('P1.1: documents verified provider ordering, 5000 cap, and OANDA from+to without count rule', () => {
    expect(PROVIDER_BEHAVIOR_SPECS.TWELVEDATA.maxBarsPerRequest).toBe(5000);
    expect(PROVIDER_BEHAVIOR_SPECS.TWELVEDATA.defaultOrder).toBe('desc');
    expect(PROVIDER_BEHAVIOR_SPECS.OANDA.maxBarsPerRequest).toBe(5000);
    expect(PROVIDER_BEHAVIOR_SPECS.OANDA.forbidsCountWithFromAndTo).toBe(true);
  });

  it('P1.2: 75,000-bar 5-minute range splits into 15 windows, retries 429, stitches strictly monotonically with zero duplicates', async () => {
    const startMs = Date.UTC(2025, 0, 1, 0, 0, 0);
    const barMs = 300_000;
    const totalBars = 75_000;
    const endMs = startMs + totalBars * barMs;

    const windows = splitRangeIntoWindows(startMs, endMs, '5m', 5000);
    // Arithmetic: 75,000 bars / 5,000 cap per window = 15 exact non-overlapping windows
    expect(windows).toHaveLength(15);

    let fetchCalls = 0;
    let rateLimitInjected = false;

    const mockFetch = (async (input: RequestInfo | URL) => {
      fetchCalls += 1;
      const u = new URL(input.toString());
      const sParam = u.searchParams.get('start_date') || '';
      const eParam = u.searchParams.get('end_date') || '';
      expect(u.searchParams.get('outputsize')).toBe('5000');

      // Inject a transient 429 rate-limit once on the 3rd call to verify backoff retry
      if (fetchCalls === 3 && !rateLimitInjected) {
        rateLimitInjected = true;
        return new Response('Rate limited', { status: 429, headers: { 'Retry-After': '0' } });
      }

      const wStart = Date.parse(sParam.replace(' ', 'T') + 'Z');
      const wEnd = Date.parse(eParam.replace(' ', 'T') + 'Z');

      const values: any[] = [];
      for (let t = wStart; t <= wEnd; t += barMs) {
        if (t >= endMs) break;
        const barIdx = Math.round((t - startMs) / barMs);
        values.push({
          datetime: formatTdUtc(t),
          open: (1.1 + barIdx * 0.00001).toFixed(5),
          high: (1.1002 + barIdx * 0.00001).toFixed(5),
          low: (1.0998 + barIdx * 0.00001).toFixed(5),
          close: (1.1001 + barIdx * 0.00001).toFixed(5),
          volume: '100',
        });
      }
      // Return newest-first like default TwelveData response to verify sorting
      values.reverse();
      return new Response(JSON.stringify({ status: 'ok', values }), { status: 200 });
    }) as typeof fetch;

    const provider = new TwelveDataProvider('test-key', {
      fetchImpl: mockFetch,
      cacheDir: tmpDir,
      retryDelaysMs: [0, 0, 0],
    });

    const result = await provider.fetchCandles({
      symbol: 'EUR/USD',
      interval: '5m',
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
    });

    expect(result.candles).toHaveLength(75_000);
    expect(result.truncated).toBe(false);
    expect(fetchCalls).toBe(16); // 15 windows + 1 retry
    for (let i = 1; i < result.candles.length; i++) {
      expect(result.candles[i].timestamp).toBeGreaterThan(result.candles[i - 1].timestamp);
    }
  });

  it('P1.3: mid-range provider error surfaces as an error instead of returning short candles, and flags truncated on safety cap', async () => {
    const startMs = Date.UTC(2025, 0, 1, 0, 0, 0);
    const barMs = 300_000;
    const endMs = startMs + 12_000 * barMs; // 3 windows

    let callNum = 0;
    const failingMidFetch = (async () => {
      callNum += 1;
      if (callNum === 2) {
        return new Response('Bad Request mid-range', { status: 400 });
      }
      return new Response(
        JSON.stringify({
          status: 'ok',
          values: twelveDataRecorded.values,
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const pFail = new TwelveDataProvider('test-key', {
      fetchImpl: failingMidFetch,
      cacheDir: tmpDir,
      retryDelaysMs: [0],
    });

    await expect(
      pFail.fetchCandles({
        symbol: 'EUR/USD',
        interval: '5m',
        start: new Date(startMs).toISOString(),
        end: new Date(endMs).toISOString(),
      })
    ).rejects.toThrow(/400|TwelveData/i);

    // Safety cap sets truncated=true explicitly
    const okFetch = (async () =>
      new Response(JSON.stringify({ status: 'ok', values: twelveDataRecorded.values }), { status: 200 })) as typeof fetch;

    const pTrunc = new TwelveDataProvider('test-key', {
      fetchImpl: okFetch,
      cacheDir: path.join(tmpDir, 'trunc'),
      maxWindowsPerRequest: 1,
      retryDelaysMs: [0],
    });

    const truncRes = await pTrunc.fetchCandles({
      symbol: 'EUR/USD',
      interval: '5m',
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
    });
    expect(truncRes.truncated).toBe(true);
  });

  it('P1.4: OandaProvider sends from & to without count, filters incomplete candles, and normalizes recorded fixture', async () => {
    const seenUrls: string[] = [];
    const mockOandaFetch = (async (input: RequestInfo | URL) => {
      seenUrls.push(input.toString());
      return new Response(JSON.stringify(oandaRecorded), { status: 200 });
    }) as typeof fetch;

    const oanda = new OandaProvider('oanda-key', 'acct-1', {
      fetchImpl: mockOandaFetch,
      cacheDir: tmpDir,
      retryDelaysMs: [0],
    });

    const res = await oanda.fetchCandles({
      symbol: 'EUR/USD',
      interval: '5m',
      start: '2026-01-15T10:00:00Z',
      end: '2026-01-15T10:15:00Z',
    });

    expect(seenUrls).toHaveLength(1);
    const reqUrl = new URL(seenUrls[0]);
    expect(reqUrl.searchParams.has('from')).toBe(true);
    expect(reqUrl.searchParams.has('to')).toBe(true);
    expect(reqUrl.searchParams.has('count')).toBe(false);
    // Complete candles only (3rd recorded candle has complete: false)
    expect(res.candles).toHaveLength(2);
    expect(res.candles[0].open).toBe(1.1);
    expect(res.candles[1].close).toBe(1.1008);
  });

  it('P2.1: persistent month-chunk server cache returns 0 provider calls on repeat and fetches only missing months on expansion', async () => {
    let providerCalls = 0;
    const requestedStarts: string[] = [];

    const mockFetch = (async (input: RequestInfo | URL) => {
      providerCalls += 1;
      const u = new URL(input.toString());
      const sParam = u.searchParams.get('start_date') || '';
      const eParam = u.searchParams.get('end_date') || '';
      requestedStarts.push(sParam);

      const sMs = Date.parse(sParam.replace(' ', 'T') + 'Z');
      const eMs = Date.parse(eParam.replace(' ', 'T') + 'Z');
      const values: any[] = [];
      for (let t = sMs; t <= eMs; t += 3_600_000) {
        values.push({
          datetime: formatTdUtc(t),
          open: '1.10000',
          high: '1.10100',
          low: '1.09900',
          close: '1.10050',
          volume: '50',
        });
      }
      return new Response(JSON.stringify({ status: 'ok', values }), { status: 200 });
    }) as typeof fetch;

    const p1 = new TwelveDataProvider('key', {
      fetchImpl: mockFetch,
      cacheDir: tmpDir,
      retryDelaysMs: [0],
    });

    // Run 1: Jan 1 - Jan 31 UTC
    const r1 = await p1.fetchCandles({
      symbol: 'EUR/USD',
      interval: '1h',
      start: '2025-01-01T00:00:00Z',
      end: '2025-01-31T23:00:00Z',
    });
    expect(r1.candles.length).toBe(31 * 24);
    expect(providerCalls).toBe(1);

    // Run 2 across a fresh instance -> persisted on disk -> 0 provider calls!
    const p2 = new TwelveDataProvider('key', {
      fetchImpl: mockFetch,
      cacheDir: tmpDir,
      retryDelaysMs: [0],
    });
    const r2 = await p2.fetchCandles({
      symbol: 'EUR/USD',
      interval: '1h',
      start: '2025-01-01T00:00:00Z',
      end: '2025-01-31T23:00:00Z',
    });
    expect(r2.candles).toEqual(r1.candles);
    expect(providerCalls).toBe(1);

    // Run 3: Overlapping Jan + new Feb -> fetches ONLY Feb missing month!
    const r3 = await p2.fetchCandles({
      symbol: 'EUR/USD',
      interval: '1h',
      start: '2025-01-15T00:00:00Z',
      end: '2025-02-10T23:00:00Z',
    });
    expect(providerCalls).toBe(2);
    expect(requestedStarts[1]).toContain('2025-02-01');
    expect(r3.candles[0].timestamp).toBe(Date.UTC(2025, 0, 15, 0, 0, 0));
    expect(r3.candles[r3.candles.length - 1].timestamp).toBe(Date.UTC(2025, 1, 10, 23, 0, 0));
  });

  it('P2.2: client month-chunk IndexedDB cache hits zero API calls on second identical run and fetches only missing months', async () => {
    const store = new MemoryCandleMonthStore();
    const apiRequests: Array<{ start: string; end: string }> = [];

    const fakeRangeFetcher = async (params: { symbol: string; interval: string; start: string; end: string }) => {
      apiRequests.push({ start: params.start, end: params.end });
      const sMs = Date.parse(params.start);
      const eMs = Date.parse(params.end);
      const candles: Candle[] = [];
      for (let t = sMs; t <= eMs; t += 3_600_000) {
        candles.push({ timestamp: t, open: 1.1, high: 1.102, low: 1.099, close: 1.101, volume: 10 });
      }
      return { candles, truncated: false };
    };

    const run1 = await fetchCandlesWithClientCache({
      symbol: 'EUR/USD',
      interval: '1h',
      start: '2025-03-01T00:00:00Z',
      end: '2025-03-31T23:00:00Z',
      fetchRange: fakeRangeFetcher,
      store,
    });
    expect(run1.candles.length).toBe(31 * 24);
    expect(apiRequests).toHaveLength(1);

    const run2 = await fetchCandlesWithClientCache({
      symbol: 'EUR/USD',
      interval: '1h',
      start: '2025-03-01T00:00:00Z',
      end: '2025-03-31T23:00:00Z',
      fetchRange: fakeRangeFetcher,
      store,
    });
    expect(run2.candles).toEqual(run1.candles);
    expect(apiRequests).toHaveLength(1); // zero extra calls

    const run3 = await fetchCandlesWithClientCache({
      symbol: 'EUR/USD',
      interval: '1h',
      start: '2025-03-10T00:00:00Z',
      end: '2025-04-05T23:00:00Z',
      fetchRange: fakeRangeFetcher,
      store,
    });
    expect(apiRequests).toHaveLength(2);
    expect(apiRequests[1].start).toContain('2025-04-01');
    expect(run3.candles[0].timestamp).toBe(Date.UTC(2025, 2, 10, 0, 0, 0));
    expect(run3.candles[run3.candles.length - 1].timestamp).toBe(Date.UTC(2025, 3, 5, 23, 0, 0));
  });

  it('P3.1: htfTrend filter blocks look-ahead and respects exact bar-close boundary (1h bucket closing 10:00 visible at 10:00, never 09:55)', () => {
    const inst = eur;
    const startTs = Date.UTC(2026, 0, 5, 0, 0, 0); // Monday 00:00 UTC
    const candles: Candle[] = [];

    // 00:00 .. 08:55 (9 hours = 108 bars): slight UPTREND (1.1000 -> 1.1090) so EMA(5) is bullish
    // 09:00 .. 09:55 (hour ending 10:00): sharp DROP at 09:55 close to 1.0800 -> closes 1h bucket BEARISH at 10:00!
    // 10:00 .. 12:00: sideways around 1.0800
    for (let m = 0; m < 15 * 12; m++) {
      const ts = startTs + m * 300_000;
      const hour = Math.floor(m / 12);
      let price = 1.1000 + hour * 0.0010;
      if (hour === 9) {
        price = m === 9 * 12 + 11 ? 1.0800 : 1.1090; // last bar of 09:00 hour (09:55) drops close to 1.0800
      } else if (hour >= 10) {
        price = 1.0800;
      }
      candles.push({
        timestamp: ts,
        open: price,
        high: price + 0.0004,
        low: price - 0.0004,
        close: price,
        volume: 100,
      });
    }

    // Inject a BULLISH FVG confirming BEFORE 09:55 (confirmed on 09:45 -> triggers at 09:50/09:55)
    //Wait: index for 09:55 is 9*12 + 11 = 119.
    // Let bar 117 (09:45) be strong bullish candle forming FVG between bar 116 high & bar 118 (09:50) low!
    // Then confirmed at bar 118 (09:50) -> signal evaluated at bar 119 (09:55), when 09:00 1h bucket is NOT YET CLOSED!
    const idx0940 = 9 * 12 + 8;  // 09:40
    const idx0945 = 9 * 12 + 9;  // 09:45
    const idx0950 = 9 * 12 + 10; // 09:50 (confirms FVG at bar i-1 before 09:55)
    candles[idx0940] = { timestamp: startTs + idx0940 * 300_000, open: 1.1090, high: 1.1095, low: 1.1088, close: 1.1092, volume: 100 };
    candles[idx0945] = { timestamp: startTs + idx0945 * 300_000, open: 1.1092, high: 1.1140, low: 1.1092, close: 1.1135, volume: 200 };
    candles[idx0950] = { timestamp: startTs + idx0950 * 300_000, open: 1.1135, high: 1.1145, low: 1.1115, close: 1.1140, volume: 150 };

    // Also inject an identical BULLISH FVG confirming at 09:55 so signal evaluates at 10:00 (idx 120):
    // Wait: make a clean identical test starting 1 bar shifted so signal at 10:00 sees the closed 09:00 bucket (bearish -> blocks BUY!)
    const htfStrategy: any = {
      ...FIXTURE_STRATEGY,
      filters: [{ type: 'htfTrend', timeframe: '1h', method: 'ema', period: 5, direction: 'withTrend' }],
      sessions: [],
    };
    expect(validateStrictStrategy(htfStrategy, { dataTimeframe: '5m' }).valid).toBe(true);

    // Run 1: Signal evaluates at 09:55 (idx 119). 09:00 1h candle closes at 10:00 (after 09:55) -> MUST see 08:00 bullish candle & BUY!
    const resBeforeBoundary = runDeterministicBacktest({
      strategy: htfStrategy,
      instruments: [inst],
      candlesBySymbol: { 'EUR/USD': candles },
      initialBalance: 50_000,
      sizingModel: 'riskUSD',
      sizingValue: 500,
      sameBarResolution: 'stopFirst',
      costs: { spreadPips: 0, commissionPerLotUSD: 0, slippagePips: 0 },
    });
    expect(resBeforeBoundary.trades.some((t) => t.entryTime === startTs + 119 * 300_000 && t.direction === 'BUY')).toBe(true);

    // Look-ahead test: mutate candle AFTER 09:55 (e.g. idx 120 at 10:00) dramatically -> must NOT affect entry at 09:55!
    const mutatedFuture = candles.map((c, idx) =>
      idx === 120 ? { ...c, open: 0.9, high: 0.95, low: 0.85, close: 0.9 } : c
    );
    const resMutatedFuture = runDeterministicBacktest({
      strategy: htfStrategy,
      instruments: [inst],
      candlesBySymbol: { 'EUR/USD': mutatedFuture },
      initialBalance: 50_000,
      sizingModel: 'riskUSD',
      sizingValue: 500,
      sameBarResolution: 'stopFirst',
      costs: { spreadPips: 0, commissionPerLotUSD: 0, slippagePips: 0 },
    });
    const tBefore = resBeforeBoundary.trades.find((t) => t.entryTime === startTs + 119 * 300_000);
    const tMutated = resMutatedFuture.trades.find((t) => t.entryTime === startTs + 119 * 300_000);
    expect(tMutated?.entryPrice).toBe(tBefore?.entryPrice);
    expect(tMutated?.direction).toBe(tBefore?.direction);

    // Boundary visibility AT 10:00: 09:00 1h bar ends bearish (close=1.0840 < EMA ~1.098), FVG confirms at 09:55 -> evaluated at 10:00 -> MUST BLOCK!
    const candlesBearBoundary: Candle[] = [];
    for (let m = 0; m < 15 * 12; m++) {
      const ts = startTs + m * 300_000;
      const hour = Math.floor(m / 12);
      const price = hour < 9 ? 1.1000 + hour * 0.0010 : 1.0800;
      candlesBearBoundary.push({
        timestamp: ts,
        open: price,
        high: price + 0.0003,
        low: price - 0.0003,
        close: price,
        volume: 100,
      });
    }
    candlesBearBoundary[idx0945] = { timestamp: startTs + idx0945 * 300_000, open: 1.0800, high: 1.0803, low: 1.0797, close: 1.0800, volume: 100 };
    candlesBearBoundary[idx0950] = { timestamp: startTs + idx0950 * 300_000, open: 1.0800, high: 1.0855, low: 1.0799, close: 1.0850, volume: 200 };
    candlesBearBoundary[119] = { timestamp: startTs + 119 * 300_000, open: 1.0850, high: 1.0855, low: 1.0830, close: 1.0840, volume: 150 };

    const resAtBoundary = runDeterministicBacktest({
      strategy: htfStrategy,
      instruments: [inst],
      candlesBySymbol: { 'EUR/USD': candlesBearBoundary },
      initialBalance: 50_000,
      sizingModel: 'riskUSD',
      sizingValue: 500,
      sameBarResolution: 'stopFirst',
      costs: { spreadPips: 0, commissionPerLotUSD: 0, slippagePips: 0 },
    });
    // At 10:00 (idx 120), 09:00 1h bar has closed bearish -> bullish FVG BUY entry MUST be blocked!
    expect(resAtBoundary.trades.some((t) => t.entryTime === startTs + 120 * 300_000)).toBe(false);
  });

  it('P3.2: parses historical events CSV and blocks entries inside configurable window; reports disabled with no file', () => {
    const candles = buildCandles([bar(1.1035, 1.1056, 1.1034, 1.1055)]);
    const inst = eur;
    const entryBar43 = candles[43].timestamp;

    const csvText = [
      'date,time,impact,currency,title',
      `${new Date(entryBar43).toISOString().slice(0, 10)},${new Date(entryBar43).toISOString().slice(11, 16)},HIGH,USD,US NFP Release`,
      '2025-05-02,12:30,LOW,JPY,Minor Release',
    ].join('\n');

    const events = parseNewsEventsCsv(csvText);
    expect(events).toHaveLength(2);
    expect(events[0].currency).toBe('USD');
    expect(events[0].impact).toBe('HIGH');

    const strategyWithNews: any = {
      ...FIXTURE_STRATEGY,
      filters: [{ type: 'newsFilter', value: 30 }],
    };

    // Baseline without news events -> disabled clearly reported, trade at bar 43 executes
    const resNoFile = runDeterministicBacktest({
      strategy: FIXTURE_STRATEGY,
      instruments: [inst],
      candlesBySymbol: { 'EUR/USD': candles },
      initialBalance: 50_000,
      sizingModel: 'riskUSD',
      sizingValue: 500,
      sameBarResolution: 'stopFirst',
      costs: { spreadPips: 0, commissionPerLotUSD: 0, slippagePips: 0 },
    });
    expect(resNoFile.newsFilterStatus.enabled).toBe(false);
    expect(resNoFile.trades.length).toBe(1);

    // With CSV events matching EUR/USD (USD) inside +/- 30m window -> entry at bar 43 is blocked!
    expect(validateStrictStrategy(strategyWithNews, { dataTimeframe: '5m', hasNewsEvents: true }).valid).toBe(true);
    const resWithNews = runDeterministicBacktest({
      strategy: strategyWithNews,
      instruments: [inst],
      candlesBySymbol: { 'EUR/USD': candles },
      initialBalance: 50_000,
      sizingModel: 'riskUSD',
      sizingValue: 500,
      sameBarResolution: 'stopFirst',
      costs: { spreadPips: 0, commissionPerLotUSD: 0, slippagePips: 0 },
      newsFilterEvents: events,
    });
    expect(resWithNews.newsFilterStatus.enabled).toBe(true);
    expect(resWithNews.newsFilterStatus.blockedEntriesCount).toBe(1);
    expect(resWithNews.trades).toHaveLength(0);
  });
});
