import { runDeterministicBacktest } from '../engine';
import { DEFAULT_INSTRUMENTS } from '../../instruments/registry';

export type Bar = [number, number, number, number]; // open, high, low, close
export const T0 = Date.UTC(2025, 0, 6, 0, 0);
export const STEP = 300000; // 5 minutes in milliseconds
export const eur = DEFAULT_INSTRUMENTS.find((i) => i.symbol === 'EUR/USD')!;
export const bar = (o: number, h: number, l: number, c: number): Bar => [o, h, l, c];
export const barOf = (ts: number) => (ts - T0) / STEP;
const flat = (n: number): Bar[] => Array.from({ length: n }, () => bar(1.1, 1.1, 1.1, 1.1));
// Bars 40, 41, 42 create exactly ONE bullish fair value gap (zone 1.1010 to 1.1015), confirmed on bar 42.
const SETUP: Bar[] = [bar(1.1, 1.101, 1.1, 1.101), bar(1.101, 1.103, 1.0999, 1.103), bar(1.103, 1.104, 1.1015, 1.1035)];
export const buildCandles = (rest: Bar[]) =>
  [...flat(40), ...SETUP, ...rest].map((b, i) => ({ timestamp: T0 + i * STEP, open: b[0], high: b[1], low: b[2], close: b[3], volume: 1 }));
export const FIXTURE_STRATEGY: any = {
  name: 'Fixture',
  timeframes: { execution: '5m', context: [] },
  entry: { direction: 'long', allOf: [{ type: 'fairValueGap', minSizeAtr: 0 }], orderType: 'market' },
  stopLoss: { type: 'pips', pips: 10 },
  takeProfit: { type: 'rMultiple', value: 2 },
};
export const runWithCandles = (candles: any[], strategy: any = FIXTURE_STRATEGY, extra: any = {}) =>
  runDeterministicBacktest({
    strategy,
    instruments: [eur],
    candlesBySymbol: { 'EUR/USD': candles },
    initialBalance: 50000,
    sizingModel: 'riskPercent',
    sizingValue: 1,
    sameBarResolution: 'stopFirst',
    costs: { spreadPips: 0, commissionPerLotUSD: 0, slippagePips: 0 },
    ...extra,
  } as any);
export const runFixture = (rest: Bar[], strategy: any = FIXTURE_STRATEGY, extra: any = {}) =>
  runWithCandles(buildCandles(rest), strategy, extra);
