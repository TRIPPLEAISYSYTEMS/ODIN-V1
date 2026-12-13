import { describe, it, expect } from 'vitest';
import { hashCandles } from '../hash';
import { buildCandles, runWithCandles, bar, eur } from './fixtures';

const REST = [bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.1032, 1.1055, 1.103, 1.105)];

describe('run hash', () => {
  it('hashCandles depends on candle order', () => {
    const c = buildCandles(REST);
    const swapped = c.map((x, i) =>
      i === 41 ? { ...c[42], timestamp: x.timestamp } : i === 42 ? { ...c[41], timestamp: x.timestamp } : x
    );
    expect(hashCandles(swapped)).not.toBe(hashCandles(c));
  });
  it('hashCandles is stable', () => {
    expect(hashCandles(buildCandles(REST))).toBe(hashCandles(buildCandles(REST)));
  });
  it('runHash changes when two candles swap contents', () => {
    const c = buildCandles(REST);
    const swapped = c.map((x, i) =>
      i === 41 ? { ...c[42], timestamp: x.timestamp } : i === 42 ? { ...c[41], timestamp: x.timestamp } : x
    );
    expect(runWithCandles(swapped).runHash).not.toBe(runWithCandles(c).runHash);
  });
  it('runHash changes when ANY instrument field changes (minLot)', () => {
    const c = buildCandles(REST);
    const a = runWithCandles(c).runHash;
    const b = runWithCandles(c, undefined, { instruments: [{ ...eur, minLot: 0.5 }] }).runHash;
    expect(a).not.toBe(b);
  });
  it('runHash is identical for identical input', () => {
    const c = buildCandles(REST);
    expect(runWithCandles(c).runHash).toBe(runWithCandles(c).runHash);
  });
});
