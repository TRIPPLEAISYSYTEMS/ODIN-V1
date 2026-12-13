import { describe, it, expect } from 'vitest';
import { runFixture, bar, barOf, FIXTURE_STRATEGY } from './fixtures';
import { validateStrictStrategy } from '../validateStrictStrategy';
import { DEFAULT_LONDON_SWEEP_STRATEGY } from '../strategySchema';

describe('fixture sanity (this must pass before anything else)', () => {
  it('baseline: long entry on bar 43 at 1.1030, take profit on bar 44 at 1.1050, +1000 USD', () => {
    const r = runFixture([bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.1032, 1.1055, 1.103, 1.105)]);
    expect(r.totalTrades).toBe(1);
    const t = r.trades[0];
    expect(barOf(t.entryTime)).toBe(43);
    expect(t.entryPrice).toBeCloseTo(1.103, 5);
    expect(t.lots).toBeCloseTo(5, 4);
    expect(barOf(t.exitTime)).toBe(44);
    expect(t.exitPrice).toBeCloseTo(1.105, 5);
    expect(t.exitReason).toBe('TAKE_PROFIT');
    expect(t.netPnlUSD).toBeCloseTo(1000, 2);
    expect(t.realizedR).toBeCloseTo(2, 4);
  });

  it('engine refuses a liquiditySweep strategy and an empty allOf', () => {
    const sweep = { ...FIXTURE_STRATEGY, entry: { ...FIXTURE_STRATEGY.entry, allOf: [{ type: 'liquiditySweep' }] } };
    const empty = { ...FIXTURE_STRATEGY, entry: { ...FIXTURE_STRATEGY.entry, allOf: [] } };
    expect(() => runFixture([], sweep)).toThrow(/liquiditySweep/);
    expect(() => runFixture([], empty)).toThrow(/allOf is empty/);
  });

  it('the app default strategy passes strict validation and runs without throwing', () => {
    expect(validateStrictStrategy(DEFAULT_LONDON_SWEEP_STRATEGY).unsupportedItems).toEqual([]);
    expect(() => runFixture([bar(1.103, 1.1035, 1.1025, 1.1032)], DEFAULT_LONDON_SWEEP_STRATEGY)).not.toThrow();
  });
});
