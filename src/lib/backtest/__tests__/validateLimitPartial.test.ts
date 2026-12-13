import { describe, it, expect } from 'vitest';
import { validateStrictStrategy } from '../validateStrictStrategy';
import { FIXTURE_STRATEGY } from './fixtures';

const limitEntry = (over: any = {}) => ({ ...FIXTURE_STRATEGY, entry: { ...FIXTURE_STRATEGY.entry, orderType: 'limit', limitAt: 'fvgMidpoint', expireAfterBars: 2, ...over } });
const withMgmt = (m: any) => ({ ...FIXTURE_STRATEGY, management: [m] });
const text = (s: any) => validateStrictStrategy(s).unsupportedItems.join(' | ');

describe('strict validator: limit orders', () => {
  it('accepts a complete limit order', () => {
    expect(validateStrictStrategy(limitEntry()).unsupportedItems).toEqual([]);
  });
  it('rejects limitAt fvgEntry', () => {
    expect(validateStrictStrategy(limitEntry({ limitAt: 'fvgEntry' })).valid).toBe(false);
    expect(text(limitEntry({ limitAt: 'fvgEntry' }))).toContain('limitAt');
  });
  it('rejects limitAt foo', () => {
    expect(text(limitEntry({ limitAt: 'foo' }))).toContain('limitAt');
  });
  it('rejects a missing expireAfterBars', () => {
    expect(text(limitEntry({ expireAfterBars: undefined }))).toContain('expireAfterBars');
  });
  it('rejects expireAfterBars -5 and 1.5 and 0', () => {
    expect(text(limitEntry({ expireAfterBars: -5 }))).toContain('expireAfterBars');
    expect(text(limitEntry({ expireAfterBars: 1.5 }))).toContain('expireAfterBars');
    expect(text(limitEntry({ expireAfterBars: 0 }))).toContain('expireAfterBars');
  });
  it('rejects a limit order without a fairValueGap condition', () => {
    expect(text(limitEntry({ allOf: [{ type: 'marketStructureShift' }] }))).toContain('fairValueGap');
  });
  it('rejects order type stop', () => {
    expect(validateStrictStrategy({ ...FIXTURE_STRATEGY, entry: { ...FIXTURE_STRATEGY.entry, orderType: 'stop' } }).valid).toBe(false);
    expect(text({ ...FIXTURE_STRATEGY, entry: { ...FIXTURE_STRATEGY.entry, orderType: 'stop' } })).toContain('stop');
  });
});

describe('strict validator: management rules', () => {
  it('accepts partialClose atR 1 percent 50', () => {
    expect(validateStrictStrategy(withMgmt({ type: 'partialClose', atR: 1, percent: 50 })).unsupportedItems).toEqual([]);
  });
  it('rejects partialClose percent 0, 100 and 150', () => {
    for (const percent of [0, 100, 150]) expect(text(withMgmt({ type: 'partialClose', atR: 1, percent }))).toContain('percent');
  });
  it('rejects partialClose atR 0, -1 and missing', () => {
    for (const atR of [0, -1, undefined]) expect(text(withMgmt({ type: 'partialClose', atR, percent: 50 }))).toContain('atR');
  });
  it('rejects partialClose with no percent', () => {
    expect(text(withMgmt({ type: 'partialClose', atR: 1 }))).toContain('percent');
  });
  it('rejects moveToBreakeven with atR missing, 0 or -1', () => {
    for (const atR of [undefined, 0, -1]) expect(text(withMgmt({ type: 'moveToBreakeven', atR }))).toContain('atR');
  });
  it('accepts moveToBreakeven atR 1', () => {
    expect(validateStrictStrategy(withMgmt({ type: 'moveToBreakeven', atR: 1 })).unsupportedItems).toEqual([]);
  });
  it('rejects timeStop barsLimit 0, 1.5 and missing', () => {
    for (const barsLimit of [0, 1.5, undefined]) expect(text(withMgmt({ type: 'timeStop', barsLimit }))).toContain('barsLimit');
  });
  it('accepts timeStop barsLimit 5', () => {
    expect(validateStrictStrategy(withMgmt({ type: 'timeStop', barsLimit: 5 })).unsupportedItems).toEqual([]);
  });
});
