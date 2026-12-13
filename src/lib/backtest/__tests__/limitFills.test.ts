import { describe, it, expect } from 'vitest';
import { runFixture, runWithCandles, buildCandles, bar, barOf, FIXTURE_STRATEGY } from './fixtures';

const LIMIT = { ...FIXTURE_STRATEGY, entry: { ...FIXTURE_STRATEGY.entry, orderType: 'limit', limitAt: 'fvgMidpoint', expireAfterBars: 2 } };
const COSTS = { spreadPips: 2, commissionPerLotUSD: 0, slippagePips: 1 };
// Mirror every price around 1.1 so the long scenario becomes a short scenario.
const mirror = (c: any) => ({ ...c, open: +(2.2 - c.open).toFixed(5), high: +(2.2 - c.low).toFixed(5), low: +(2.2 - c.high).toFixed(5), close: +(2.2 - c.close).toFixed(5) });

describe('limit order fills (limit price or better, no slippage)', () => {
  it('L1: a BUY limit fills at the limit 1.10125 even with 2 pip spread and 1 pip slippage (never above it)', () => {
    // Bar 43 low 1.1010: the ASK low is 1.1012, which is at or below the limit, so the order fills.
    const r = runWithCandles(
      buildCandles([bar(1.102, 1.103, 1.101, 1.1018), bar(1.1018, 1.1035, 1.1015, 1.1033)]),
      LIMIT,
      { costs: COSTS }
    );
    expect(r.trades.length).toBe(1);
    const t = r.trades[0];
    expect(barOf(t.entryTime)).toBe(43);
    expect(t.entryPrice).toBeCloseTo(1.10125, 5);
    expect(t.entryPrice).toBeLessThanOrEqual(1.10125 + 1e-9);
    expect(t.takeProfitPrice).toBeCloseTo(1.10325, 5);
    expect(barOf(t.exitTime)).toBe(44);
    expect(t.exitReason).toBe('TAKE_PROFIT');
    expect(t.lots).toBeCloseTo(5, 4);
    expect(t.netPnlUSD).toBeCloseTo(900, 2); // 20 pips * 5 lots * 10 USD = 1000, minus 2 pip spread cost = 100
  });

  it('L2: a BUY limit does NOT fill when only the bid touches the limit but the ask does not', () => {
    // Ask lows are 1.1014 and 1.1015, both above the limit 1.10125.
    const r = runWithCandles(
      buildCandles([bar(1.102, 1.103, 1.1012, 1.1018), bar(1.1018, 1.1025, 1.1013, 1.102)]),
      LIMIT,
      { costs: COSTS }
    );
    expect(r.totalTrades).toBe(0);
  });

  it('L3: the target is NOT credited on the bar where the limit order fills (it is credited from the next bar)', () => {
    // Bar 43 fills the order (low 1.1012) and also spikes to 1.1040, above the target 1.10325.
    const r = runFixture([bar(1.102, 1.104, 1.1012, 1.1018), bar(1.1018, 1.1035, 1.1015, 1.1033)], LIMIT);
    expect(r.trades.length).toBe(1);
    const t = r.trades[0];
    expect(barOf(t.entryTime)).toBe(43);
    expect(barOf(t.exitTime)).toBe(44);
    expect(t.exitReason).toBe('TAKE_PROFIT');
    expect(t.netPnlUSD).toBeCloseTo(1000, 2);
  });

  it('L4: the stop IS still checked on the fill bar', () => {
    // Bar 43 fills at 1.10125 and also falls to 1.1000, below the stop 1.10025.
    const r = runFixture([bar(1.102, 1.103, 1.1, 1.1018), bar(1.1018, 1.1035, 1.1015, 1.1033)], LIMIT);
    expect(r.trades.length).toBe(1);
    const t = r.trades[0];
    expect(barOf(t.exitTime)).toBe(43);
    expect(t.exitReason).toBe('STOP_LOSS');
    expect(t.netPnlUSD).toBeCloseTo(-500, 2);
  });

  it('L5: a SELL limit fills at the limit or better (never below it) with spread and slippage', () => {
    const short = { ...LIMIT, entry: { ...LIMIT.entry, direction: 'short' } };
    const candles = buildCandles([bar(1.102, 1.103, 1.101, 1.1018), bar(1.1018, 1.1035, 1.1015, 1.1033)]).map(mirror);
    const r = runWithCandles(candles, short, { costs: COSTS });
    expect(r.trades.length).toBe(1);
    const t = r.trades[0];
    expect(t.direction).toBe('SELL');
    expect(t.entryPrice).toBeGreaterThanOrEqual(1.09875 - 1e-9);
    expect(t.entryPrice).toBeCloseTo(1.09875, 5);
  });
});
