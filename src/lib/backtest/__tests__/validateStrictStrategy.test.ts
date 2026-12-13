import { describe, it, expect } from 'vitest';
import { validateStrictStrategy } from '../validateStrictStrategy';
import { FIXTURE_STRATEGY } from './fixtures';

const withEntry = (allOf: any[]) => ({ ...FIXTURE_STRATEGY, entry: { ...FIXTURE_STRATEGY.entry, allOf } });
const text = (s: any, o?: any) => validateStrictStrategy(s, o).unsupportedItems.join(' | ');

describe('validateStrictStrategy', () => {
  it('accepts the fixture strategy', () => {
    const r = validateStrictStrategy(FIXTURE_STRATEGY, { dataTimeframe: '5m' });
    expect(r.valid).toBe(true);
    expect(r.unsupportedItems).toEqual([]);
  });
  it('rejects liquiditySweep', () => {
    const s = withEntry([{ type: 'liquiditySweep' }]);
    expect(validateStrictStrategy(s).valid).toBe(false);
    expect(text(s)).toContain('liquiditySweep');
  });
  it('rejects an empty allOf', () => {
    const s = withEntry([]);
    expect(validateStrictStrategy(s).valid).toBe(false);
    expect(text(s)).toContain('allOf is empty');
  });
  it('rejects an RSI rule with no operator', () => {
    const s = withEntry([{ type: 'indicator', indicatorName: 'RSI', threshold: 30 }]);
    expect(validateStrictStrategy(s).valid).toBe(false);
    expect(text(s)).toContain('operator');
  });
  it('rejects an indicator that is not RSI', () => {
    const s = withEntry([{ type: 'indicator', indicatorName: 'MACD', condition: '>', threshold: 0 }]);
    expect(validateStrictStrategy(s).valid).toBe(false);
    expect(text(s)).toContain('MACD');
  });
  it('accepts RSI in any letter case with a valid operator', () => {
    const s = withEntry([{ type: 'indicator', indicatorName: 'rsi', condition: 'crossesAbove', threshold: 30 }]);
    expect(validateStrictStrategy(s).valid).toBe(true);
  });
  it('rejects an unknown filter type', () => {
    const s = { ...FIXTURE_STRATEGY, filters: [{ type: 'newsFilter', value: 1 }] };
    expect(validateStrictStrategy(s).valid).toBe(false);
    expect(text(s)).toContain('newsFilter');
  });
  it('rejects stop type fixedRisk', () => {
    const s = { ...FIXTURE_STRATEGY, stopLoss: { type: 'fixedRisk' } };
    expect(validateStrictStrategy(s).valid).toBe(false);
    expect(text(s)).toContain('fixedRisk');
  });
  it('rejects an unknown take profit type', () => {
    const s = { ...FIXTURE_STRATEGY, takeProfit: { type: 'trailing', value: 1 } };
    expect(validateStrictStrategy(s).valid).toBe(false);
    expect(text(s)).toContain('trailing');
  });
  it('rejects an unknown management rule', () => {
    const s = { ...FIXTURE_STRATEGY, management: [{ type: 'trailingStop' }] };
    expect(validateStrictStrategy(s).valid).toBe(false);
    expect(text(s)).toContain('trailingStop');
  });
  it('rejects an execution timeframe that differs from the data timeframe', () => {
    const s = { ...FIXTURE_STRATEGY, timeframes: { execution: '1h', context: [] } };
    expect(validateStrictStrategy(s, { dataTimeframe: '5m' }).valid).toBe(false);
    expect(text(s, { dataTimeframe: '5m' })).toContain('1h');
  });
});
