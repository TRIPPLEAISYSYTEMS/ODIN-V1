import { describe, it, expect } from 'vitest';
import {
  calculateSMA,
  calculateEMA,
  calculateWMA,
  calculateRSI,
  calculateMACD,
  calculateBollingerBands,
  calculateATR,
  calculateStochastic,
  calculateDonchian,
  calculateSupertrend,
  calculateVWAP,
  CandleData,
} from '../index';

describe('Indicator Calculations (Reference Value Testing)', () => {
  const samplePrices = [10, 11, 12, 11, 12, 13, 14, 13, 12, 11, 10, 11, 12, 13, 14, 15];

  it('calculates SMA correctly', () => {
    const sma5 = calculateSMA(samplePrices, 5);
    expect(sma5[0]).toBeNull();
    expect(sma5[3]).toBeNull();
    // Sum of first 5: 10 + 11 + 12 + 11 + 12 = 56 / 5 = 11.2
    expect(sma5[4]).toBeCloseTo(11.2, 4);
    // Sum of next 5 (idx 1..5): 11 + 12 + 11 + 12 + 13 = 59 / 5 = 11.8
    expect(sma5[5]).toBeCloseTo(11.8, 4);
  });

  it('calculates EMA correctly', () => {
    const ema5 = calculateEMA(samplePrices, 5);
    expect(ema5[0]).toBeNull();
    // Seed at idx 4 is SMA(5) = 11.2
    expect(ema5[4]).toBeCloseTo(11.2, 4);
    // k = 2 / 6 = 0.333333. Price at idx 5 = 13.
    // EMA = (13 - 11.2) * 0.333333 + 11.2 = 11.8
    expect(ema5[5]).toBeCloseTo(11.8, 4);
  });

  it('calculates WMA correctly', () => {
    const wma3 = calculateWMA([10, 12, 15], 3);
    // Weights: 1, 2, 3. Weight sum = 6.
    // (10*1 + 12*2 + 15*3) / 6 = (10 + 24 + 45) / 6 = 79 / 6 = 13.16666
    expect(wma3[2]).toBeCloseTo(13.1667, 3);
  });

  it('calculates Wilder RSI correctly', () => {
    const rsiData = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.00];
    const rsi14 = calculateRSI(rsiData, 14);
    expect(rsi14[13]).toBeNull(); // 14 bars needed (idx 14 is 15th element)
    expect(rsi14[14]).not.toBeNull();
    expect(rsi14[14]).toBeGreaterThan(50);
  });

  it('calculates EMA-based MACD correctly', () => {
    const prices = Array.from({ length: 35 }, (_, i) => 100 + Math.sin(i / 2) * 10);
    const macdResult = calculateMACD(prices, 12, 26, 9);
    expect(macdResult.line[25]).not.toBeNull(); // Slow EMA becomes valid at 26th element (idx 25)
    expect(macdResult.signal[33]).not.toBeNull();
  });

  it('calculates Bollinger Bands correctly', () => {
    const prices = [10, 11, 12, 11, 12, 13, 14, 13, 12, 11, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
    const bb = calculateBollingerBands(prices, 20, 2);
    expect(bb.middle[19]).not.toBeNull();
    expect(bb.upper[19]).toBeGreaterThan(bb.middle[19]!);
    expect(bb.lower[19]).toBeLessThan(bb.middle[19]!);
  });

  it('calculates ATR correctly', () => {
    const candles: CandleData[] = Array.from({ length: 20 }, (_, i) => ({
      timestamp: 1600000000000 + i * 60000,
      open: 100 + i,
      high: 102 + i,
      low: 99 + i,
      close: 101 + i,
      volume: 1000,
    }));
    const atr14 = calculateATR(candles, 14);
    expect(atr14[12]).toBeNull();
    expect(atr14[13]).toBeCloseTo(3, 4); // High - Low = 3 on every bar
  });

  it('calculates Stochastic Oscillator correctly', () => {
    const candles: CandleData[] = Array.from({ length: 20 }, (_, i) => ({
      timestamp: 1600000000000 + i * 60000,
      open: 100 + i,
      high: 105 + i,
      low: 95 + i,
      close: 100 + i,
      volume: 1000,
    }));
    // Fast Stochastic (slowing = 1)
    const fastStoch = calculateStochastic(candles, 14, 3, 1);
    expect(fastStoch.k[13]).not.toBeNull();
    expect(fastStoch.k[13]).toBeCloseTo(78.26, 1);

    // Slow Stochastic (slowing = 3) requires 14 + 3 - 1 = 16th bar (idx 15)
    const slowStoch = calculateStochastic(candles, 14, 3, 3);
    expect(slowStoch.k[15]).not.toBeNull();
    expect(slowStoch.k[15]).toBeCloseTo(78.26, 1);
  });

  it('calculates Donchian Channels correctly', () => {
    const candles: CandleData[] = Array.from({ length: 10 }, (_, i) => ({
      timestamp: 1600000000000 + i * 60000,
      open: 10 + i,
      high: 15 + i,
      low: 5 + i,
      close: 12 + i,
      volume: 1000,
    }));
    const donchian = calculateDonchian(candles, 5);
    // For last bar (i=9, prices 5..9 -> high 15+9=24, low 5+5=10)
    expect(donchian.upper[9]).toBe(24);
    expect(donchian.lower[9]).toBe(10);
    expect(donchian.middle[9]).toBe(17);
  });

  it('calculates Supertrend and VWAP correctly', () => {
    const candles: CandleData[] = Array.from({ length: 15 }, (_, i) => ({
      timestamp: Date.UTC(2026, 9, 30, 0, i, 0),
      open: 100 + i,
      high: 102 + i,
      low: 99 + i,
      close: 101 + i,
      volume: 100,
    }));
    const st = calculateSupertrend(candles, 10, 3);
    expect(st.supertrend[9]).not.toBeNull();

    const vwap = calculateVWAP(candles);
    expect(vwap[0]).toBeCloseTo((102 + 99 + 101) / 3, 4);
  });
});
