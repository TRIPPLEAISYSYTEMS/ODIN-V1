import { describe, it, expect } from 'vitest';
import { validateStrategyCapabilities } from '../validateStrategy';
import { DEFAULT_LONDON_SWEEP_STRATEGY, StrategyDefinition } from '../strategySchema';

describe('Strategy Capabilities Validator Unit Tests', () => {
  it('validates a supported ATR/RSI strategy successfully', () => {
    const validStrategy: StrategyDefinition = {
      ...DEFAULT_LONDON_SWEEP_STRATEGY,
      stopLoss: { type: 'atr', offsetAtr: 1.5 },
      takeProfit: { type: 'rMultiple', value: 2.0 },
      entry: {
        ...DEFAULT_LONDON_SWEEP_STRATEGY.entry,
        orderType: 'market',
      },
      filters: [{ type: 'maxTradesPerDay', value: 2 }],
      management: [{ type: 'moveToBreakeven', atR: 1.0 }],
    };

    const res = validateStrategyCapabilities(validStrategy);
    expect(res.valid).toBe(true);
    expect(res.unsupportedItems).toHaveLength(0);
  });

  it('rejects orderBlock and sessionBreakout entry conditions explicitly', () => {
    const strat: StrategyDefinition = {
      ...DEFAULT_LONDON_SWEEP_STRATEGY,
      stopLoss: { type: 'atr', offsetAtr: 1.5 },
      entry: {
        direction: 'both',
        orderType: 'market',
        allOf: [
          { type: 'orderBlock' },
          { type: 'sessionBreakout' },
        ],
      },
    };

    const res = validateStrategyCapabilities(strat);
    expect(res.valid).toBe(false);
    expect(res.unsupportedItems).toContain('Entry Condition "orderBlock"');
    expect(res.unsupportedItems).toContain('Entry Condition "sessionBreakout"');
  });

  it('rejects htfTrend filter and stop order types', () => {
    const strat: StrategyDefinition = {
      ...DEFAULT_LONDON_SWEEP_STRATEGY,
      stopLoss: { type: 'atr', offsetAtr: 1.5 },
      entry: {
        direction: 'both',
        orderType: 'stop',
        limitAt: 'fvgMidpoint',
        allOf: [{ type: 'fairValueGap' }],
      },
      filters: [{ type: 'htfTrend' }],
    };

    const res = validateStrategyCapabilities(strat);
    expect(res.valid).toBe(false);
    expect(res.unsupportedItems).toContain('Order Type "stop" (only market and limit orders are supported)');
    expect(res.unsupportedItems).toContain('Filter "htfTrend" (higher timeframe trend filter unsupported)');
  });

  it('rejects structure stops and structure take profits', () => {
    const strat: StrategyDefinition = {
      ...DEFAULT_LONDON_SWEEP_STRATEGY,
      stopLoss: { type: 'structure' },
      takeProfit: { type: 'structure', value: 2 },
      entry: {
        direction: 'both',
        orderType: 'market',
        allOf: [{ type: 'fairValueGap' }],
      },
    };

    const res = validateStrategyCapabilities(strat);
    expect(res.valid).toBe(false);
    expect(res.unsupportedItems).toContain('Stop Loss Type "structure" (structure swing stops unsupported; use atr or pips)');
    expect(res.unsupportedItems).toContain('Take Profit Type "structure" (structure swing targets unsupported; use rMultiple or pips)');
  });

  it('rejects invalid indicator condition operators', () => {
    const strat: StrategyDefinition = {
      ...DEFAULT_LONDON_SWEEP_STRATEGY,
      stopLoss: { type: 'atr', offsetAtr: 1.5 },
      entry: {
        direction: 'both',
        orderType: 'market',
        allOf: [
          { type: 'indicator', indicatorName: 'RSI', condition: 'INVALID_OP', threshold: 30 },
        ],
      },
    };

    const res = validateStrategyCapabilities(strat);
    expect(res.valid).toBe(false);
    expect(res.errors).toContain('Invalid indicator condition operator "INVALID_OP"');
  });
});
