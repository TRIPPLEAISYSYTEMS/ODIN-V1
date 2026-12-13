import { describe, it, expect } from 'vitest';
import { runFixture, bar, FIXTURE_STRATEGY } from './fixtures';

const PARTIAL = { ...FIXTURE_STRATEGY, management: [{ type: 'partialClose', atR: 1, percent: 50 }] };
const PARTIAL_BE = { ...FIXTURE_STRATEGY, management: [{ type: 'partialClose', atR: 1, percent: 50 }, { type: 'moveToBreakeven', atR: 1 }] };

describe('statistics are per position, not per row', () => {
  it('P1: a partial close followed by the target is ONE winning trade', () => {
    const r = runFixture(
      [bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.1032, 1.1042, 1.1031, 1.104), bar(1.104, 1.1055, 1.1038, 1.105)],
      PARTIAL
    );
    expect(r.trades.length).toBe(2);
    expect(r.totalRows).toBe(2);
    expect(r.trades[0].positionId).toBe(r.trades[1].positionId);
    expect(r.trades[0].id).not.toBe(r.trades[1].id);
    expect(r.totalTrades).toBe(1);
    expect(r.winningTrades).toBe(1);
    expect(r.losingTrades).toBe(0);
    expect(r.winRatePercent).toBeCloseTo(100, 1);
    expect(r.expectancyUSD).toBeCloseTo(750, 2);
    expect(r.expectancyR).toBeCloseTo(1.5, 2);
  });

  it('P2: a partial win followed by a breakeven remainder is ONE winning trade (not 1 win out of 2)', () => {
    const r = runFixture(
      [bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.1032, 1.1042, 1.1031, 1.104), bar(1.104, 1.1041, 1.1029, 1.103)],
      PARTIAL_BE
    );
    expect(r.trades.length).toBe(2);
    expect(r.trades[0].exitReason).toBe('PARTIAL_CLOSE');
    expect(r.trades[1].exitReason).toBe('BREAKEVEN');
    expect(r.totalRows).toBe(2);
    expect(r.totalTrades).toBe(1);
    expect(r.winningTrades).toBe(1);
    expect(r.winRatePercent).toBeCloseTo(100, 1);
    expect(r.expectancyUSD).toBeCloseTo(250, 2);
  });

  it('P3: a trade without a partial close has one row, one position, and a positionId', () => {
    const r = runFixture([bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.1032, 1.1055, 1.103, 1.105)]);
    expect(r.trades.length).toBe(1);
    expect(r.totalRows).toBe(1);
    expect(r.totalTrades).toBe(1);
    expect(typeof r.trades[0].positionId).toBe('string');
    expect(r.trades[0].positionId.length).toBeGreaterThan(0);
  });
});
