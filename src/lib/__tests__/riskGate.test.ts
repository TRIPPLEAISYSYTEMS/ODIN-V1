import { describe, it, expect } from 'vitest';
import { evaluateGates, validatePriceLevels } from '../riskGate';
import { TradingAccount, Trade, CustomStrategy, UserSettings, DEFAULT_USER_SETTINGS } from '../../types/trade';

const mockAccount: TradingAccount = {
  id: 'acc-demo-1',
  name: 'Main Demo',
  type: 'DEMO',
  initialBalance: 50000,
  currentBalance: 50000,
  currency: 'USD',
  transactions: [],
  createdAt: Date.now(),
  updatedAt: Date.now(),
};

const mockPropBreachedAccount: TradingAccount = {
  ...mockAccount,
  id: 'acc-prop-1',
  type: 'PROP_FIRM',
  propFirmConfig: {
    propFirmName: 'FTMO 100K',
    targetEquity: 110000,
    targetProfitPct: 10,
    maxDailyLossPct: 5,
    maxTotalDrawdownPct: 10,
    trailingDrawdown: false,
    status: 'BREACHED',
  },
};

const mockStrategy: CustomStrategy = {
  id: 'strat-1',
  name: 'ICT SMC Strategy',
  category: 'Smart Money Concepts',
  minTargetRR: 2.5,
  description: 'Test Strategy',
  preferredTimeframes: ['15m', '5m'],
  rules: [],
  createdAt: Date.now(),
};

describe('Phase 4 Risk Gate Enforcement', () => {
  it('validates price level placement correctly for BUY and SELL', () => {
    // Valid BUY: SL (1.0800) < Entry (1.0850) < TP (1.0900)
    expect(validatePriceLevels('BUY', 1.0850, 1.0800, 1.0900)).toBeNull();
    // Invalid BUY: SL (1.0860) >= Entry
    expect(validatePriceLevels('BUY', 1.0850, 1.0860, 1.0900)).toBeDefined();

    // Valid SELL: TP (1.0800) < Entry (1.0850) < SL (1.0900)
    expect(validatePriceLevels('SELL', 1.0850, 1.0900, 1.0800)).toBeNull();
    // Invalid SELL: TP (1.0860) >= Entry
    expect(validatePriceLevels('SELL', 1.0850, 1.0900, 1.0860)).toBeDefined();
  });

  it('rejects trade if R:R is below active strategy minTargetRR', () => {
    const trade: Partial<Trade> = {
      direction: 'BUY',
      entryPrice: 100,
      stopLossPrice: 90, // 10 risk
      takeProfitPrice: 115, // 15 reward = 1.5 R:R
      riskPercentage: 1.0,
      date: new Date().toISOString().split('T')[0],
    };

    const res = evaluateGates(trade, {
      account: mockAccount,
      strategy: mockStrategy, // requires 2.5 min RR
      settings: DEFAULT_USER_SETTINGS,
      existingTrades: [],
    });

    expect(res.allowed).toBe(false);
    expect(res.violations.some((v) => v.includes('below strategy minimum'))).toBe(true);
  });

  it('blocks new live trades on a BREACHED prop firm account', () => {
    const trade: Partial<Trade> = {
      direction: 'BUY',
      entryPrice: 100,
      stopLossPrice: 90,
      takeProfitPrice: 130,
      riskPercentage: 1.0,
      date: new Date().toISOString().split('T')[0],
    };

    const res = evaluateGates(trade, {
      account: mockPropBreachedAccount,
      strategy: mockStrategy,
      settings: DEFAULT_USER_SETTINGS,
      existingTrades: [],
    });

    expect(res.allowed).toBe(false);
    expect(res.violations.some((v) => v.includes('BREACHED'))).toBe(true);
  });

  it('detects daily loss cap violations', () => {
    const today = new Date().toISOString().split('T')[0];
    const existingLosses: Trade[] = [
      { id: 't1', isBacktest: false, date: today, status: 'LOSS', accountId: mockAccount.id } as Trade,
      { id: 't2', isBacktest: false, date: today, status: 'LOSS', accountId: mockAccount.id } as Trade,
      { id: 't3', isBacktest: false, date: today, status: 'LOSS', accountId: mockAccount.id } as Trade,
    ];

    const trade: Partial<Trade> = {
      direction: 'BUY',
      entryPrice: 100,
      stopLossPrice: 90,
      takeProfitPrice: 130,
      riskPercentage: 1.0,
      date: today,
    };

    const res = evaluateGates(trade, {
      account: mockAccount,
      strategy: mockStrategy,
      settings: { ...DEFAULT_USER_SETTINGS, maxDailyLosses: 3 },
      existingTrades: existingLosses,
    });

    expect(res.allowed).toBe(false);
    expect(res.violations.some((v) => v.includes('Daily loss limit reached'))).toBe(true);
  });
});
