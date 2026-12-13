import { describe, it, expect } from 'vitest';
import { runFixture, runWithCandles, buildCandles, bar, barOf, FIXTURE_STRATEGY } from './fixtures';

const LIMIT_STRATEGY = { ...FIXTURE_STRATEGY, entry: { ...FIXTURE_STRATEGY.entry, orderType: 'limit', limitAt: 'fvgMidpoint', expireAfterBars: 2 } };
const LIMIT_5 = { ...FIXTURE_STRATEGY, entry: { ...FIXTURE_STRATEGY.entry, orderType: 'limit', limitAt: 'fvgMidpoint', expireAfterBars: 5 } };
const BE_STRATEGY = { ...FIXTURE_STRATEGY, management: [{ type: 'moveToBreakeven', atR: 1 }] };
const PARTIAL_STRATEGY = { ...FIXTURE_STRATEGY, management: [{ type: 'partialClose', atR: 1, percent: 50 }] };
const PARTIAL_BARS = [bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.1032, 1.1042, 1.1031, 1.104), bar(1.104, 1.1055, 1.1038, 1.105)];

describe('engine fixtures (hand-computed, do not change the numbers)', () => {
  it('F: breakeven exit', () => {
    const r = runFixture(
      [bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.1032, 1.1042, 1.1031, 1.104), bar(1.104, 1.1041, 1.1029, 1.103)],
      BE_STRATEGY
    );
    expect(r.totalTrades).toBe(1);
    expect(r.trades[0].exitReason).toBe('BREAKEVEN');
    expect(barOf(r.trades[0].exitTime)).toBe(45);
    expect(r.trades[0].exitPrice).toBeCloseTo(1.103, 5);
    expect(r.trades[0].netPnlUSD).toBeCloseTo(0, 2);
  });

  it('F2: breakeven is NOT armed on the entry bar (bar 43 reaches +1R, bar 44 dips to 1.1029, exit only on bar 45)', () => {
    const r = runFixture(
      [bar(1.103, 1.1042, 1.1028, 1.104), bar(1.104, 1.1041, 1.1029, 1.103), bar(1.103, 1.1035, 1.1025, 1.1026)],
      BE_STRATEGY
    );
    expect(r.totalTrades).toBe(1);
    const t = r.trades[0];
    expect(t.exitReason).toBe('BREAKEVEN');
    expect(barOf(t.exitTime)).toBe(45);
    expect(t.exitPrice).toBeCloseTo(1.103, 5);
    expect(t.netPnlUSD).toBeCloseTo(0, 2);
  });

  it('B: the stop is hit on the ENTRY bar itself', () => {
    const r = runFixture([bar(1.103, 1.1032, 1.1015, 1.1028), bar(1.1028, 1.106, 1.1027, 1.1055)]);
    expect(r.totalTrades).toBe(1);
    const t = r.trades[0];
    expect(t.exitReason).toBe('STOP_LOSS');
    expect(barOf(t.exitTime)).toBe(43);
    expect(t.exitPrice).toBeCloseTo(1.102, 5);
    expect(t.netPnlUSD).toBeCloseTo(-500, 2);
    expect(t.realizedR).toBeCloseTo(-1, 4);
  });

  it('C: price gaps BELOW the stop on bar 44, fill at the open 1.1010 (-2R)', () => {
    const r = runFixture([bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.101, 1.1012, 1.1005, 1.1008)]);
    const t = r.trades[0];
    expect(t.exitReason).toBe('STOP_LOSS');
    expect(barOf(t.exitTime)).toBe(44);
    expect(t.exitPrice).toBeCloseTo(1.101, 5);
    expect(t.netPnlUSD).toBeCloseTo(-1000, 2);
    expect(t.realizedR).toBeCloseTo(-2, 4);
  });

  it('D: price gaps ABOVE the target on bar 44, fill at the open 1.1060 (+3R)', () => {
    const r = runFixture([bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.106, 1.1065, 1.1058, 1.1062)]);
    const t = r.trades[0];
    expect(t.exitReason).toBe('TAKE_PROFIT');
    expect(barOf(t.exitTime)).toBe(44);
    expect(t.exitPrice).toBeCloseTo(1.106, 5);
    expect(t.netPnlUSD).toBeCloseTo(1500, 2);
    expect(t.realizedR).toBeCloseTo(3, 4);
  });

  it('G1: limit order at the fair value gap MIDPOINT 1.10125 fills on bar 43; stop, target and risk are measured from the FILL price', () => {
    const r = runFixture([bar(1.102, 1.103, 1.1012, 1.1018), bar(1.1018, 1.1035, 1.1015, 1.1033)], LIMIT_STRATEGY);
    expect(r.totalTrades).toBe(1);
    const t = r.trades[0];
    expect(barOf(t.entryTime)).toBe(43);
    expect(t.entryPrice).toBeCloseTo(1.10125, 5);
    expect(t.stopLossPrice).toBeCloseTo(1.10025, 5);
    expect(t.takeProfitPrice).toBeCloseTo(1.10325, 5);
    expect(t.lots).toBeCloseTo(5, 4);
    expect(t.riskUSD).toBeCloseTo(500, 2);
    expect(barOf(t.exitTime)).toBe(44);
    expect(t.exitPrice).toBeCloseTo(1.10325, 5);
    expect(t.exitReason).toBe('TAKE_PROFIT');
    expect(t.netPnlUSD).toBeCloseTo(1000, 2);
  });

  it('G2: the limit order expires after 2 bars (43 and 44), bar 45 touching 1.1012 must NOT fill it', () => {
    const r = runFixture(
      [bar(1.103, 1.104, 1.102, 1.1035), bar(1.1035, 1.1045, 1.1025, 1.104), bar(1.104, 1.1042, 1.1012, 1.102)],
      LIMIT_STRATEGY
    );
    expect(r.totalTrades).toBe(0);
  });

  it('G3: while a limit order is pending, a second fair value gap does NOT replace it', () => {
    // bars 43-45 form a second bullish gap (1.1045 to 1.1050) while order #1 (1.10125) is still pending.
    const r = runFixture(
      [
        bar(1.104, 1.1045, 1.1035, 1.1042), // 43
        bar(1.1042, 1.1062, 1.104, 1.106), // 44
        bar(1.106, 1.107, 1.105, 1.1065), // 45: confirms the second gap
        bar(1.1065, 1.1066, 1.1047, 1.1052), // 46: touches the second gap midpoint 1.10475 (must be ignored)
        bar(1.102, 1.1022, 1.1012, 1.1018), // 47: touches order #1 at 1.10125
        bar(1.1018, 1.104, 1.1015, 1.1035), // 48: target 1.10325
      ],
      LIMIT_5
    );
    expect(r.totalTrades).toBe(1);
    const t = r.trades[0];
    expect(barOf(t.entryTime)).toBe(47);
    expect(t.entryPrice).toBeCloseTo(1.10125, 5);
    expect(barOf(t.exitTime)).toBe(48);
    expect(t.exitPrice).toBeCloseTo(1.10325, 5);
    expect(t.netPnlUSD).toBeCloseTo(1000, 2);
  });

  it('H: partial close writes TWO rows (50% at +1R, the rest at the target, stop not moved)', () => {
    const r = runFixture(PARTIAL_BARS, PARTIAL_STRATEGY);
    expect(r.trades.length).toBe(2);
    const [a, b] = r.trades;
    expect(a.exitReason).toBe('PARTIAL_CLOSE');
    expect(barOf(a.entryTime)).toBe(43);
    expect(barOf(a.exitTime)).toBe(44);
    expect(a.exitPrice).toBeCloseTo(1.104, 5);
    expect(a.lots).toBeCloseTo(2.5, 4);
    expect(a.riskUSD).toBeCloseTo(250, 2);
    expect(a.netPnlUSD).toBeCloseTo(250, 2);
    expect(a.realizedR).toBeCloseTo(0.5, 4);
    expect(b.exitReason).toBe('TAKE_PROFIT');
    expect(barOf(b.entryTime)).toBe(43);
    expect(barOf(b.exitTime)).toBe(45);
    expect(b.exitPrice).toBeCloseTo(1.105, 5);
    expect(b.lots).toBeCloseTo(2.5, 4);
    expect(b.riskUSD).toBeCloseTo(250, 2);
    expect(b.netPnlUSD).toBeCloseTo(500, 2);
    expect(b.realizedR).toBeCloseTo(1, 4);
    expect(r.totalNetPnlUSD).toBeCloseTo(750, 2);
  });

  it('H2: commission is charged on the lots of EACH row ($7 per lot)', () => {
    const r = runWithCandles(buildCandles(PARTIAL_BARS), PARTIAL_STRATEGY, { costs: { spreadPips: 0, commissionPerLotUSD: 7, slippagePips: 0 } });
    expect(r.trades.length).toBe(2);
    expect(r.trades[0].costsUSD).toBeCloseTo(17.5, 2);
    expect(r.trades[0].netPnlUSD).toBeCloseTo(232.5, 2);
    expect(r.trades[1].costsUSD).toBeCloseTo(17.5, 2);
    expect(r.trades[1].netPnlUSD).toBeCloseTo(482.5, 2);
    expect(r.totalNetPnlUSD).toBeCloseTo(715, 2);
  });

  it('H3: partial lots are floored to the lot step (1.65 lots -> 0.82 + 0.83)', () => {
    const r = runWithCandles(buildCandles(PARTIAL_BARS), PARTIAL_STRATEGY, { sizingValue: 0.33 });
    expect(r.trades.length).toBe(2);
    expect(r.trades[0].lots).toBeCloseTo(0.82, 4);
    expect(r.trades[1].lots).toBeCloseTo(0.83, 4);
  });

  it('H4: the entry bar never triggers a partial close (bar 43 reaches +1R, nothing closes until bar 44)', () => {
    const r = runFixture(
      [bar(1.103, 1.1042, 1.1028, 1.104), bar(1.104, 1.1045, 1.1036, 1.1044), bar(1.1044, 1.1055, 1.1038, 1.105)],
      PARTIAL_STRATEGY
    );
    expect(r.trades.length).toBe(2);
    expect(barOf(r.trades[0].exitTime)).toBe(44);
    expect(barOf(r.trades[1].exitTime)).toBe(45);
  });
});
