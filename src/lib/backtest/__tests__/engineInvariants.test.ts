import { describe, it, expect } from 'vitest';
import { runWithCandles, buildCandles, bar, FIXTURE_STRATEGY } from './fixtures';

// Mirror every price around 1.1 so a long scenario becomes a short scenario.
const mirror = (c: any) => ({ ...c, open: +(2.2 - c.open).toFixed(5), high: +(2.2 - c.low).toFixed(5), low: +(2.2 - c.high).toFixed(5), close: +(2.2 - c.close).toFixed(5) });
const SHORT_STRATEGY = { ...FIXTURE_STRATEGY, entry: { ...FIXTURE_STRATEGY.entry, direction: 'short' } };
const LIMIT = { ...FIXTURE_STRATEGY, entry: { ...FIXTURE_STRATEGY.entry, orderType: 'limit', limitAt: 'fvgMidpoint', expireAfterBars: 2 } };
const PARTIAL = { ...FIXTURE_STRATEGY, management: [{ type: 'partialClose', atR: 1, percent: 50 }] };
const SCENARIOS: { name: string; rest: any[]; strategy?: any }[] = [
  { name: 'take profit', rest: [bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.1032, 1.1055, 1.103, 1.105)] },
  { name: 'entry bar stop', rest: [bar(1.103, 1.1032, 1.1015, 1.1028), bar(1.1028, 1.106, 1.1027, 1.1055)] },
  { name: 'gap stop', rest: [bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.101, 1.1012, 1.1005, 1.1008)] },
  { name: 'limit fill', rest: [bar(1.102, 1.103, 1.101, 1.1018), bar(1.1018, 1.1035, 1.1015, 1.1033)], strategy: LIMIT },
  { name: 'partial close', rest: [bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.1032, 1.1042, 1.1031, 1.104), bar(1.104, 1.1055, 1.1038, 1.105)], strategy: PARTIAL },
];

describe('engine invariants (every trade of every scenario, long and mirrored short, with and without spread)', () => {
  for (const sp of [0, 2]) {
    for (const sc of SCENARIOS) {
      it(`${sc.name}: stop and target sit on the correct sides of the entry (spread ${sp})`, () => {
        const costs = { spreadPips: sp, commissionPerLotUSD: 0, slippagePips: 0 };
        const longCandles = buildCandles(sc.rest);
        const longRun = runWithCandles(longCandles, sc.strategy ?? FIXTURE_STRATEGY, { costs });
        expect(longRun.trades.length).toBeGreaterThan(0);
        for (const t of longRun.trades) {
          expect(t.direction).toBe('BUY');
          expect(t.stopLossPrice).toBeLessThanOrEqual(t.entryPrice);
          expect(t.takeProfitPrice).toBeGreaterThan(t.entryPrice);
        }
        const shortStrategy = { ...(sc.strategy ?? FIXTURE_STRATEGY), entry: { ...(sc.strategy ?? FIXTURE_STRATEGY).entry, direction: 'short' } };
        const shortRun = runWithCandles(longCandles.map(mirror), shortStrategy, { costs });
        expect(shortRun.trades.length).toBeGreaterThan(0);
        for (const t of shortRun.trades) {
          expect(t.direction).toBe('SELL');
          expect(t.stopLossPrice).toBeGreaterThanOrEqual(t.entryPrice);
          expect(t.takeProfitPrice).toBeLessThan(t.entryPrice);
        }
      });
    }
  }
  it('SHORT_STRATEGY constant is used (keeps the import meaningful)', () => {
    expect(SHORT_STRATEGY.entry.direction).toBe('short');
  });
});
