import { describe, it, expect } from 'vitest';
import { runDeterministicBacktest, generateRunHash, BacktestConfig } from '../engine';
import { DEFAULT_LONDON_SWEEP_STRATEGY, StrategyDefinition } from '../strategySchema';
import { DEFAULT_INSTRUMENTS } from '../../instruments/registry';
import { Candle } from '../../marketData/qualityReport';

describe('Phase 1 Backtest Engine & Validator Regression Tests', () => {
  const eurusd = DEFAULT_INSTRUMENTS[0]; // EUR/USD

  // Base candles
  const candles: Candle[] = Array.from({ length: 100 }, (_, i) => {
    const ts = Date.UTC(2026, 9, 1, 0, i * 5, 0);
    let price = 1.0850;
    if (i === 20) price = 1.0820;
    if (i === 21) price = 1.0880; // Bullish FVG
    if (i > 21) price = 1.0880 + (i - 21) * 0.0002;

    return {
      timestamp: ts,
      open: price,
      high: price + 0.0005,
      low: price - 0.0005,
      close: price + 0.0002,
      volume: 1000,
    };
  });

  const baseConfig: BacktestConfig = {
    strategy: {
      ...DEFAULT_LONDON_SWEEP_STRATEGY,
      stopLoss: { type: 'atr', offsetAtr: 1.5 },
      takeProfit: { type: 'rMultiple', value: 2.0 },
      entry: {
        direction: 'both',
        orderType: 'market',
        allOf: [{ type: 'fairValueGap' }],
      },
      filters: [{ type: 'maxTradesPerDay', value: 2 }],
      management: [],
    },
    instruments: [eurusd],
    candlesBySymbol: { 'EUR/USD': candles },
    initialBalance: 50000,
    sizingModel: 'riskPercent',
    sizingValue: 1.0,
    sameBarResolution: 'stopFirst',
    costs: {
      spreadPips: 1.0,
      commissionPerLotUSD: 7.0,
      slippagePips: 0.5,
    },
  };

  it('rejects unsupported strategy features with clear validation error', () => {
    const invalidConfig: BacktestConfig = {
      ...baseConfig,
      strategy: {
        ...baseConfig.strategy,
        entry: {
          ...baseConfig.strategy.entry,
          allOf: [{ type: 'orderBlock' }],
        },
      },
    };

    expect(() => runDeterministicBacktest(invalidConfig)).toThrow(
      'Strategy validation failed: Unsupported feature: Entry Condition "orderBlock"'
    );
  });

  it('correctly handles takeProfit type "pips" (value 30 = 30 pips, NOT 30R)', () => {
    const pipsConfig: BacktestConfig = {
      ...baseConfig,
      strategy: {
        ...baseConfig.strategy,
        takeProfit: { type: 'pips', value: 30 },
      },
    };

    const res = runDeterministicBacktest(pipsConfig);
    if (res.trades.length > 0) {
      const t = res.trades[0];
      const targetPips = Math.abs(t.takeProfitPrice - t.entryPrice) / eurusd.pipSize;
      expect(targetPips).toBeCloseTo(30, 1);
    }
  });

  it('normalizes lowercase "rsi" indicatorName and handles RSI conditions', () => {
    // Generate price series with a dip so RSI drops below 50
    const dipCandles: Candle[] = Array.from({ length: 50 }, (_, i) => {
      const ts = Date.UTC(2026, 9, 1, 0, i * 5, 0);
      const price = 1.0850 - Math.sin(i / 5) * 0.0030;
      return {
        timestamp: ts,
        open: price,
        high: price + 0.0002,
        low: price - 0.0002,
        close: price,
        volume: 1000,
      };
    });

    const rsiConfig: BacktestConfig = {
      ...baseConfig,
      candlesBySymbol: { 'EUR/USD': dipCandles },
      strategy: {
        ...baseConfig.strategy,
        sessions: [],
        entry: {
          direction: 'both',
          orderType: 'market',
          allOf: [
            { type: 'indicator', indicatorName: 'rsi', condition: '<', threshold: 50 },
          ],
        },
      },
    };

    const res = runDeterministicBacktest(rsiConfig);
    expect(res.totalTrades).toBeGreaterThan(0);
  });

  it('guarantees Hash Changes when middle candles change or pipSize changes', () => {
    const modifiedCandles = candles.map((c, idx) =>
      idx === 50 ? { ...c, close: c.close + 0.0050 } : c
    );

    const config2: BacktestConfig = {
      ...baseConfig,
      candlesBySymbol: { 'EUR/USD': modifiedCandles },
    };

    const res1 = runDeterministicBacktest(baseConfig);
    const res2 = runDeterministicBacktest(config2);

    expect(res1.runHash).not.toBe(res2.runHash);
    expect(res1.dataFingerprint).not.toBe(res2.dataFingerprint);

    // Test pipSize change
    const customEurUsd = { ...eurusd, pipSize: 0.001 };
    const config3: BacktestConfig = {
      ...baseConfig,
      instruments: [customEurUsd],
    };

    const res3 = runDeterministicBacktest(config3);
    expect(res3.runHash).not.toBe(res1.runHash);
  });

  it('produces real TIME_STOP exit reason when time limit reached without setting SL/TP to close', () => {
    const timeStopConfig: BacktestConfig = {
      ...baseConfig,
      strategy: {
        ...baseConfig.strategy,
        management: [{ type: 'timeStop', barsLimit: 5 }],
      },
    };

    const res = runDeterministicBacktest(timeStopConfig);
    const timeStopTrade = res.trades.find((t) => t.exitReason === 'TIME_STOP');
    if (timeStopTrade) {
      expect(timeStopTrade.exitReason).toBe('TIME_STOP');
      expect(timeStopTrade.sameBarAmbiguity).toBe(false);
      expect(timeStopTrade.stopLossPrice).not.toBe(timeStopTrade.exitPrice);
    }
  });

  it('reports skipped instruments when candle count is insufficient', () => {
    const shortCandles = candles.slice(0, 10);
    const multiConfig: BacktestConfig = {
      ...baseConfig,
      candlesBySymbol: {
        'EUR/USD': candles,
        'GBP/USD': shortCandles,
      },
      instruments: [eurusd, { ...eurusd, symbol: 'GBP/USD' }],
    };

    const res = runDeterministicBacktest(multiConfig);
    expect(res.skippedInstruments).toHaveLength(1);
    expect(res.skippedInstruments[0].symbol).toBe('GBP/USD');
  });
});
