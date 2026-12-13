import { describe, it, expect } from 'vitest';
import { T0, STEP, eur, buildCandles, FIXTURE_STRATEGY } from './fixtures';
import { runDeterministicBacktest, BacktestTrade } from '../engine';
import { computeBacktestAnalytics } from '../../metrics';
import { runMonteCarloSimulation } from '../monteCarlo';
import { runWalkForwardAndSweep } from '../walkForward';
import { runBacktestWithWorkerProtocol } from '../workerClient';
import { Instrument } from '../../instruments/registry';

function makeSyntheticCandles(count: number, startTs: number, basePrice: number = 1.1) {
  const arr = new Array(count);
  for (let i = 0; i < count; i++) {
    const mod = i % 200;
    if (mod === 10) {
      arr[i] = { timestamp: startTs + i * STEP, open: basePrice, high: basePrice + 0.001, low: basePrice, close: basePrice + 0.001, volume: 10 };
    } else if (mod === 11) {
      arr[i] = { timestamp: startTs + i * STEP, open: basePrice + 0.001, high: basePrice + 0.003, low: basePrice + 0.0008, close: basePrice + 0.003, volume: 10 };
    } else if (mod === 12) {
      arr[i] = { timestamp: startTs + i * STEP, open: basePrice + 0.003, high: basePrice + 0.004, low: basePrice + 0.0016, close: basePrice + 0.0036, volume: 10 };
    } else if (mod === 14) {
      arr[i] = { timestamp: startTs + i * STEP, open: basePrice + 0.0036, high: basePrice + 0.0065, low: basePrice + 0.0035, close: basePrice + 0.0062, volume: 10 };
    } else {
      const wave = Math.sin(i * 0.17) * 0.0005;
      const o = basePrice + wave;
      const c = o + (i % 2 === 0 ? 0.0002 : -0.0002);
      arr[i] = {
        timestamp: startTs + i * STEP,
        open: o,
        high: Math.max(o, c) + 0.0003,
        low: Math.min(o, c) - 0.0003,
        close: c,
        volume: 10,
      };
    }
  }
  return arr;
}

describe('Phase 6A: Worker, Benchmark (1M bars < 10s), Analytics, Monte Carlo, Walk-Forward', () => {
  it('6a: executes 1,000,000 bars across 4 instruments in under 10 seconds with progress & cancel', async () => {
    const barsPerInst = 250_000;
    const syms: Instrument[] = [
      { ...eur, symbol: 'EUR/USD' },
      { ...eur, symbol: 'GBP/USD', displayName: 'GBP/USD' },
      { ...eur, symbol: 'AUD/USD', displayName: 'AUD/USD' },
      { ...eur, symbol: 'NZD/USD', displayName: 'NZD/USD' },
    ];
    const candlesBySymbol: Record<string, any[]> = {};
    syms.forEach((s, idx) => {
      candlesBySymbol[s.symbol] = makeSyntheticCandles(barsPerInst, T0, 1.1 + idx * 0.1);
    });

    let progressEvents = 0;
    const tStart = performance.now();
    const res = runDeterministicBacktest(
      {
        strategy: FIXTURE_STRATEGY,
        instruments: syms,
        candlesBySymbol,
        initialBalance: 50000,
        sizingModel: 'riskPercent',
        sizingValue: 1,
        sameBarResolution: 'stopFirst',
        costs: { spreadPips: 1, commissionPerLotUSD: 7, slippagePips: 0 },
      },
      {
        onProgress: () => {
          progressEvents += 1;
        },
      }
    );
    const elapsedMs = performance.now() - tStart;
    // Record benchmark timing explicitly
    console.info(`[BENCHMARK 1M BARS] 4x250,000 = 1,000,000 bars completed in ${elapsedMs.toFixed(1)} ms (${res.totalTrades} positions)`);
    expect(elapsedMs).toBeLessThan(10_000);
    expect(progressEvents).toBeGreaterThan(0);

    // Cancel control aborts execution cleanly
    let checks = 0;
    expect(() =>
      runDeterministicBacktest(
        {
          strategy: FIXTURE_STRATEGY,
          instruments: syms,
          candlesBySymbol,
          initialBalance: 50000,
          sizingModel: 'riskPercent',
          sizingValue: 1,
          sameBarResolution: 'stopFirst',
          costs: { spreadPips: 1, commissionPerLotUSD: 7, slippagePips: 0 },
        },
        {
          shouldCancel: () => {
            checks += 1;
            return checks >= 2;
          },
        }
      )
    ).toThrow(/cancel/i);
  }, 30_000);

  it('6a: worker execution returns bit-identical result and runHash to main thread', async () => {
    const candles = buildCandles([
      [1.1035, 1.105, 1.102, 1.1045],
      [1.1045, 1.1065, 1.104, 1.106],
      [1.106, 1.109, 1.1055, 1.1085],
    ]);
    const cfg = {
      strategy: FIXTURE_STRATEGY,
      instruments: [eur],
      candlesBySymbol: { 'EUR/USD': candles },
      initialBalance: 50000,
      sizingModel: 'riskPercent' as const,
      sizingValue: 1,
      sameBarResolution: 'stopFirst' as const,
      costs: { spreadPips: 1, commissionPerLotUSD: 7, slippagePips: 0 },
    };

    const mainResult = runDeterministicBacktest(cfg);
    const progressValues: number[] = [];
    const handle = runBacktestWithWorkerProtocol(cfg, {
      onProgress: (p) => progressValues.push(p.percent),
    });
    const workerResult = await handle.promise;

    expect(workerResult.runHash).toBe(mainResult.runHash);
    expect(workerResult.totalNetPnlUSD).toBe(mainResult.totalNetPnlUSD);
    expect(workerResult.trades).toEqual(mainResult.trades);
    expect(progressValues.length).toBeGreaterThan(0);
  });

  it('6b: computes hand-verified Sharpe, Sortino, monthly heatmap, breakdowns, R histogram, and underwater DD', () => {
    // Hand-derived fixture:
    // Initial balance = 50,000
    // Day 1 (2026-01-05 08:00 London, BUY): +$1,000 (+2R) => balance 51,000, r1 = +0.02
    // Day 2 (2026-01-06 14:00 NY, SELL):    -$510   (-1R) => balance 50,490, r2 = -0.01
    // Day 3 (2026-01-07 02:00 Asian, BUY):  +$1,514.70 (+3R) => balance 52,004.70, r3 = +0.03
    // Daily returns r = [0.02, -0.01, 0.03], mean = 0.04/3
    // Sample std dev s = sqrt(0.0039) / 3 => Sharpe = (0.04 / sqrt(0.0039)) * sqrt(252) ~= 10.1678
    // Downside dev below 0: sqrt((0 + (-0.01)^2 + 0)/3) = 0.01 / sqrt(3) => Sortino = 4 * sqrt(84) ~= 36.6606
    const mkTrade = (
      id: string,
      symbol: string,
      direction: 'BUY' | 'SELL',
      entryIso: string,
      exitIso: string,
      netPnlUSD: number,
      realizedR: number
    ): BacktestTrade => ({
      id,
      symbol,
      direction,
      entryTime: Date.parse(entryIso),
      exitTime: Date.parse(exitIso),
      entryPrice: 1.1,
      exitPrice: 1.102,
      stopLossPrice: 1.099,
      takeProfitPrice: 1.104,
      lots: 1,
      riskUSD: 500,
      grossPnlUSD: netPnlUSD,
      costsUSD: 0,
      netPnlUSD,
      realizedR,
      maeR: 0.2,
      mfeR: 2,
      barsHeld: 4,
      exitReason: netPnlUSD >= 0 ? 'TAKE_PROFIT' : 'STOP_LOSS',
      sameBarAmbiguity: false,
      ruleTriggers: ['FVG BULLISH'],
      positionId: id,
      initialStopPrice: 1.099,
    });

    const trades: BacktestTrade[] = [
      mkTrade('p1', 'EUR/USD', 'BUY', '2026-01-05T08:00:00Z', '2026-01-05T09:00:00Z', 1000, 2.0),
      mkTrade('p2', 'GBP/USD', 'SELL', '2026-01-06T14:00:00Z', '2026-01-06T15:00:00Z', -510, -1.0),
      mkTrade('p3', 'EUR/USD', 'BUY', '2026-01-07T02:00:00Z', '2026-01-07T03:00:00Z', 1514.7, 3.0),
    ];

    const analytics = computeBacktestAnalytics(trades, 50000);
    const expectedSharpe = (0.04 / Math.sqrt(0.0039)) * Math.sqrt(252);
    const expectedSortino = 4 * Math.sqrt(84);

    expect(analytics.sharpeRatio).toBeCloseTo(expectedSharpe, 2);
    expect(analytics.sortinoRatio).toBeCloseTo(expectedSortino, 2);
    expect(analytics.dailyReturns).toHaveLength(3);
    expect(analytics.monthlyReturns).toHaveLength(1);
    expect(analytics.monthlyReturns[0].key).toBe('2026-01');
    expect(analytics.monthlyReturns[0].netPnlUSD).toBeCloseTo(2004.7, 2);

    expect(analytics.breakdowns.byInstrument.map((b) => b.key)).toEqual(['EUR/USD', 'GBP/USD']);
    expect(analytics.breakdowns.byDirection.find((d) => d.key === 'BUY')?.tradesCount).toBe(2);
    expect(analytics.breakdowns.byDirection.find((d) => d.key === 'SELL')?.tradesCount).toBe(1);
    expect(analytics.breakdowns.bySession.some((s) => s.key === 'London' && s.tradesCount === 1)).toBe(true);
    expect(analytics.breakdowns.byWeekday.length).toBeGreaterThan(0);
    expect(analytics.breakdowns.byHour.length).toBe(3);

    const totalHist = analytics.rHistogram.reduce((acc, b) => acc + b.count, 0);
    expect(totalHist).toBe(3);
    expect(analytics.underwaterCurve).toHaveLength(4); // initial + 3 closed
    expect(analytics.underwaterCurve[2].underwaterPercent).toBeLessThan(0);
  });

  it('6c: Monte Carlo resamples positions (not split rows), is seed-deterministic, and satisfies p5 <= p50 <= p95', () => {
    // 4 positions where 1 position has two partial-close rows that belong together
    const mkRow = (id: string, posId: string, pnl: number, ts: number): BacktestTrade => ({
      id,
      symbol: 'EUR/USD',
      direction: 'BUY',
      entryTime: ts,
      exitTime: ts + STEP,
      entryPrice: 1.1,
      exitPrice: 1.102,
      stopLossPrice: 1.099,
      takeProfitPrice: 1.104,
      lots: 1,
      riskUSD: 500,
      grossPnlUSD: pnl,
      costsUSD: 0,
      netPnlUSD: pnl,
      realizedR: pnl / 500,
      maeR: 0,
      mfeR: 1,
      barsHeld: 1,
      exitReason: 'TAKE_PROFIT',
      sameBarAmbiguity: false,
      ruleTriggers: [],
      positionId: posId,
      initialStopPrice: 1.099,
    });

    const tradesWithPartial = [
      mkRow('r1a', 'pos-1', 400, T0),
      mkRow('r1b', 'pos-1', 600, T0 + STEP),
      mkRow('r2', 'pos-2', -500, T0 + 10 * STEP),
      mkRow('r3', 'pos-3', 1000, T0 + 20 * STEP),
      mkRow('r4', 'pos-4', -500, T0 + 30 * STEP),
    ];

    const mcA = runMonteCarloSimulation(tradesWithPartial, 50000, { iterations: 500, seed: 42 });
    const mcB = runMonteCarloSimulation(tradesWithPartial, 50000, { iterations: 500, seed: 42 });
    const mcDiffSeed = runMonteCarloSimulation(tradesWithPartial, 50000, { iterations: 500, seed: 99 });

    expect(mcA.positionCount).toBe(4);
    expect(mcA.finalEquity).toEqual(mcB.finalEquity);
    expect(mcA.maxDrawdownPercent).toEqual(mcB.maxDrawdownPercent);

    expect(mcA.finalEquity.p5).toBeLessThanOrEqual(mcA.finalEquity.p50);
    expect(mcA.finalEquity.p50).toBeLessThanOrEqual(mcA.finalEquity.p95);
    expect(mcA.maxDrawdownPercent.p5).toBeLessThanOrEqual(mcA.maxDrawdownPercent.p50);
    expect(mcA.maxDrawdownPercent.p50).toBeLessThanOrEqual(mcA.maxDrawdownPercent.p95);

    expect(mcDiffSeed.iterations).toBe(500);
    expect(() => runMonteCarloSimulation(tradesWithPartial, 50000, { iterations: 50, seed: 1 })).toThrow();
    expect(() => runMonteCarloSimulation(tradesWithPartial, 50000, { iterations: 5001, seed: 1 })).toThrow();
  });

  it('6d: Walk-forward and grid sweep never leak out-of-sample data into in-sample parameter selection (mutation test)', () => {
    const candles = makeSyntheticCandles(400, T0, 1.1);
    const splitIdx = 260;
    const splitTs = candles[splitIdx].timestamp;

    const baseConfig = {
      strategy: {
        ...FIXTURE_STRATEGY,
        stopLoss: { type: 'atr' as const, offsetAtr: 1.5 },
        takeProfit: { type: 'rMultiple' as const, value: 2.0 },
      },
      instruments: [eur],
      candlesBySymbol: { 'EUR/USD': candles },
      initialBalance: 50000,
      sizingModel: 'riskPercent' as const,
      sizingValue: 1,
      sameBarResolution: 'stopFirst' as const,
      costs: { spreadPips: 0.5, commissionPerLotUSD: 0, slippagePips: 0 },
    };

    const wfOriginal = runWalkForwardAndSweep({
      baseConfig,
      inSampleEndTs: splitTs,
      windowCount: 2,
      objective: 'netPnlUSD',
      grid: {
        stopLossValues: [1.0, 2.0],
        takeProfitValues: [1.5, 2.5],
      },
    });

    // Mutate EVERY out-of-sample candle violently
    const mutatedCandles = candles.map((c, idx) =>
      idx >= splitIdx
        ? { ...c, open: 1.9, high: 2.2, low: 0.8, close: 1.5 }
        : c
    );

    const wfMutated = runWalkForwardAndSweep({
      baseConfig: {
        ...baseConfig,
        candlesBySymbol: { 'EUR/USD': mutatedCandles },
      },
      inSampleEndTs: splitTs,
      windowCount: 2,
      objective: 'netPnlUSD',
      grid: {
        stopLossValues: [1.0, 2.0],
        takeProfitValues: [1.5, 2.5],
      },
    });

    // Parameter selection and all IS columns must remain identical regardless of OOS mutation
    expect(wfMutated.bestInSampleCandidate.params).toEqual(wfOriginal.bestInSampleCandidate.params);
    expect(wfMutated.bestInSampleCandidate.inSamplePnlUSD).toBe(wfOriginal.bestInSampleCandidate.inSamplePnlUSD);
    expect(wfMutated.gridRows.map((r) => r.inSamplePnlUSD)).toEqual(wfOriginal.gridRows.map((r) => r.inSamplePnlUSD));
    expect(wfOriginal.gridRows[0]).toHaveProperty('outOfSamplePnlUSD');
    expect(wfOriginal.windows).toHaveLength(2);
  });
});
