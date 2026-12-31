import { describe, it, expect } from 'vitest';
import { evaluateAlertCondition, evaluateAlertsBatch } from '../alerts/alertEvaluator';
import {
  parseIntervalToMs,
  alignTimestampToBucket,
  resampleTickBars,
  resampleCandles,
  filterExtendedHoursCandles,
} from '../marketData/resampler';
import type { PriceAlert } from '../../types/charting';

function makeAlert(overrides: Partial<PriceAlert>): PriceAlert {
  return {
    id: 'a1',
    symbol: 'EUR/USD',
    condition: 'ABOVE',
    targetPrice: 1.1,
    message: 'Test alert',
    isTriggered: false,
    isPersistent: false,
    createdAt: 1000,
    ...overrides,
  };
}

describe('Alert evaluator & market data resampler edge coverage', () => {
  it('evaluates channel, pct move, indicator cross, drawing cross, and batch cooldown/expiry guards', () => {
    const now = Date.UTC(2026, 0, 5, 12, 0);
    expect(evaluateAlertCondition(makeAlert({ condition: 'ABOVE', targetPrice: 1.1 }), -1)).toBe(false);
    expect(evaluateAlertCondition(makeAlert({ condition: 'ABOVE', expiresAt: now - 1 }), 1.2, 1.0, { nowMs: now })).toBe(false);
    expect(evaluateAlertCondition(makeAlert({ condition: 'TOUCHES', targetPrice: 1.1 }), 1.10001)).toBe(true);
    expect(evaluateAlertCondition(makeAlert({ condition: 'CROSS_UP', targetPrice: 1.1 }), 1.11)).toBe(true);
    expect(evaluateAlertCondition(makeAlert({ condition: 'CROSS_DOWN', targetPrice: 1.1 }), 1.09)).toBe(true);
    expect(evaluateAlertCondition(makeAlert({ condition: 'CROSS_DOWN', targetPrice: 1.1 }), 1.09, 1.12)).toBe(true);

    expect(evaluateAlertCondition(makeAlert({ condition: 'ENTERS_CHANNEL', lowerPrice: 1.08, upperPrice: 1.1 }), 1.09, 1.07)).toBe(true);
    expect(evaluateAlertCondition(makeAlert({ condition: 'ENTERS_CHANNEL', lowerPrice: 1.1, upperPrice: 1.08 }), 1.09)).toBe(false);
    expect(evaluateAlertCondition(makeAlert({ condition: 'EXITS_CHANNEL', lowerPrice: 1.08, upperPrice: 1.1 }), 1.12, 1.09)).toBe(true);
    expect(evaluateAlertCondition(makeAlert({ condition: 'EXITS_CHANNEL', lowerPrice: 1.08, upperPrice: 1.1 }), 1.12)).toBe(true);

    expect(evaluateAlertCondition(makeAlert({ condition: 'PCT_MOVE_UP', targetPrice: 100, pctMove: 2 }), 103)).toBe(true);
    expect(evaluateAlertCondition(makeAlert({ condition: 'PCT_MOVE_DOWN', targetPrice: 100, pctMove: 2 }), 97)).toBe(true);
    expect(evaluateAlertCondition(makeAlert({ condition: 'PCT_MOVE_UP', targetPrice: 0, pctMove: 2 }), 103)).toBe(false);

    expect(
      evaluateAlertCondition(
        makeAlert({ condition: 'INDICATOR_CROSS_UP', indicatorField: 'RSI', indicatorThreshold: 70 }),
        1.1,
        1.09,
        { indicatorValues: { RSI: { current: 72, previous: 68 } } }
      )
    ).toBe(true);
    expect(
      evaluateAlertCondition(
        makeAlert({ condition: 'INDICATOR_CROSS_DOWN', indicatorField: 'RSI', indicatorThreshold: 30 }),
        1.1,
        1.11,
        { indicatorValues: { RSI: { current: 28 } } }
      )
    ).toBe(true);
    expect(evaluateAlertCondition(makeAlert({ condition: 'INDICATOR_CROSS_UP', indicatorField: 'RSI' }), 1.1)).toBe(false);

    expect(
      evaluateAlertCondition(
        makeAlert({
          condition: 'DRAWING_CROSS',
          drawingPoints: [
            { timestamp: now - 1000, price: 1.0 },
            { timestamp: now + 1000, price: 1.2 },
          ],
        }),
        1.11,
        1.08,
        { nowMs: now }
      )
    ).toBe(true);
    expect(
      evaluateAlertCondition(
        makeAlert({
          condition: 'DRAWING_CROSS',
          drawingPoints: [{ timestamp: now, price: 1.1 }],
        }),
        1.1,
        undefined,
        { nowMs: now }
      )
    ).toBe(true);
    expect(evaluateAlertCondition(makeAlert({ condition: 'DRAWING_CROSS', drawingPoints: [] }), 1.1)).toBe(false);
    expect(evaluateAlertCondition(makeAlert({ condition: 'UNKNOWN' as never }), 1.1)).toBe(false);

    const batch = evaluateAlertsBatch(
      [
        makeAlert({ id: 'skip-missing', symbol: 'GBP/USD' }),
        makeAlert({ id: 'skip-done', isTriggered: true, isPersistent: false }),
        makeAlert({ id: 'skip-expired', expiresAt: now - 1 }),
        makeAlert({ id: 'skip-cooldown', isPersistent: true, isTriggered: true, triggerTime: now - 1000, cooldownSeconds: 60 }),
        makeAlert({ id: 'fire-me', condition: 'ABOVE', targetPrice: 1.1 }),
      ],
      { 'EUR/USD': { price: 1.15, prevPrice: 1.12 } },
      now
    );
    expect(batch.triggered.map((t) => t.alert.id)).toEqual(['fire-me']);
  });

  it('parses custom intervals, aligns buckets, resamples tick bars, and filters extended hours', () => {
    expect(parseIntervalToMs('')).toBeNull();
    expect(parseIntervalToMs('1M')).toBe(30 * 86400 * 1000);
    expect(parseIntervalToMs('10s')).toBe(10_000);
    expect(parseIntervalToMs('45m')).toBe(45 * 60_000);
    expect(parseIntervalToMs('3h')).toBe(3 * 3_600_000);
    expect(parseIntervalToMs('2D')).toBe(2 * 86_400_000);
    expect(parseIntervalToMs('2W')).toBe(2 * 604_800_000);
    expect(parseIntervalToMs('2M')).toBe(60 * 86_400_000);
    expect(parseIntervalToMs('invalid')).toBeNull();

    const ts = Date.UTC(2026, 0, 7, 14, 30); // Wed 14:30 UTC
    expect(alignTimestampToBucket(ts, '1M')).toBe(Date.UTC(2026, 0, 1));
    expect(alignTimestampToBucket(ts, '1W')).toBe(Date.UTC(2026, 0, 5)); // Monday
    expect(alignTimestampToBucket(ts, '1D')).toBe(Date.UTC(2026, 0, 7));

    const candles = [
      { timestamp: Date.UTC(2026, 0, 7, 5, 0), open: 1, high: 1.2, low: 0.9, close: 1.1, volume: 10 },
      { timestamp: Date.UTC(2026, 0, 7, 10, 0), open: 1.1, high: 1.3, low: 1.0, close: 1.2, volume: 20 },
      { timestamp: Date.UTC(2026, 0, 7, 15, 0), open: 1.2, high: 1.4, low: 1.1, close: 1.35, volume: 30 },
    ];
    expect(resampleTickBars(candles, 1)).toEqual(candles);
    const ticked = resampleCandles(candles, '2T');
    expect(ticked).toHaveLength(2);
    expect(ticked[0]).toMatchObject({ open: 1, high: 1.3, low: 0.9, close: 1.2, volume: 30 });
    expect(resampleCandles([], '5m')).toEqual([]);
    expect(resampleCandles(candles, '1m')).toEqual(candles);

    expect(filterExtendedHoursCandles(candles, true)).toHaveLength(3);
    expect(filterExtendedHoursCandles(candles, false)).toHaveLength(2);
  });
});
