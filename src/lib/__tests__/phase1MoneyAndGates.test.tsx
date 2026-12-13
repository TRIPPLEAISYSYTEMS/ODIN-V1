// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { Trade } from '../../types/trade';

const {
  mockUpdateEq2,
  mockUpdateEq1,
  mockUpdate,
  mockInsert,
  mockFrom,
  mockSaveTradeToIDB,
  mockClearAllTradesFromIDB,
  mockSaveTradesBatchToIDB,
} = vi.hoisted(() => {
  const mockUpdateEq2 = vi.fn().mockResolvedValue({ error: null });
  const mockUpdateEq1 = vi.fn(() => ({ eq: mockUpdateEq2 }));
  const mockUpdate = vi.fn((_payload: any) => ({ eq: mockUpdateEq1 }));
  const mockInsert = vi.fn().mockResolvedValue({ error: null });
  const mockFrom = vi.fn((table: string) => ({
    select: vi.fn(() => ({
      eq: vi.fn(() => ({
        order: vi.fn().mockResolvedValue({ data: [], error: null }),
        single: vi.fn().mockResolvedValue({ data: null, error: null }),
      })),
    })),
    insert: mockInsert,
    update: mockUpdate,
    delete: vi.fn(() => ({ eq: vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ error: null }) })) })),
    upsert: vi.fn().mockResolvedValue({ error: null }),
  }));

  return {
    mockUpdateEq2,
    mockUpdateEq1,
    mockUpdate,
    mockInsert,
    mockFrom,
    mockSaveTradeToIDB: vi.fn().mockResolvedValue(undefined),
    mockClearAllTradesFromIDB: vi.fn().mockResolvedValue(undefined),
    mockSaveTradesBatchToIDB: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('../supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: mockFrom,
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { user: { id: 'user-test-1' } } },
      }),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    },
  },
  getProductionAppUrl: () => 'https://example.com',
  getAuthCallbackUrl: () => 'https://example.com/',
}));

vi.mock('../db', () => ({
  getAllTradesFromIDB: vi.fn().mockResolvedValue([]),
  saveTradeToIDB: mockSaveTradeToIDB,
  saveTradesBatchToIDB: mockSaveTradesBatchToIDB,
  deleteTradeFromIDB: vi.fn().mockResolvedValue(undefined),
  clearAllTradesFromIDB: mockClearAllTradesFromIDB,
  getAllAccountsFromIDB: vi.fn().mockResolvedValue([]),
  saveAccountToIDB: vi.fn().mockResolvedValue(undefined),
  saveAccountsBatchToIDB: vi.fn().mockResolvedValue(undefined),
  getAllStrategiesFromIDB: vi.fn().mockResolvedValue([]),
  saveStrategyToIDB: vi.fn().mockResolvedValue(undefined),
}));

import { TradingProvider, useTrading } from '../../context/TradingContext';
import { evaluateGates } from '../riskGate';
import { DEFAULT_USER_SETTINGS, TradingAccount } from '../../types/trade';

const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <TradingProvider>{children}</TradingProvider>
);

function makeValidOpenTradeInput(overrides: Partial<Trade> = {}) {
  const today = new Date().toISOString().split('T')[0];
  return {
    isBacktest: false,
    date: today,
    timeUTC: '07:30',
    pair: 'EUR/USD',
    direction: 'BUY' as const,
    htfBias: 'Bullish' as const,
    zone: 'Discount' as const,
    poiType: 'Order Block' as const,
    timeframeLTF: '5m' as const,
    timeframeMTF: '15m' as const,
    timeframeHTF: '4h' as const,
    entryPrice: 1.1000,
    stopLossPrice: 1.0950,
    takeProfitPrice: 1.1150,
    riskPercentage: 1.0,
    accountEquity: 50000,
    riskAmountUSD: 500,
    projectedRR: 3.0,
    status: 'OPEN' as const,
    rules: {
      notRangingAlignedHTF: true,
      validPOI: true,
      volumeAndZoneConfirmation: true,
      liquiditySweep: true,
      mssConfirmed: true,
      inKillZone: true,
      noNewsBlackout: true,
      minRRMet: true,
      fixedRiskSizing: true,
      heldPerPlan: true,
    },
    screenshots: [],
    mindset: 'Calm & Objective' as const,
    notes: 'Valid test setup',
    lessonsLearned: '',
    tags: [],
    ...overrides,
  };
}

describe('Phase 1: Money and the gates (B1-B6)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('B1: autoLogTradeOutcome and updateTrade return merged trade and call Supabase update once outside updater', async () => {
    const { result } = renderHook(() => useTrading(), { wrapper });
    await waitFor(() => expect(result.current.user?.id).toBe('user-test-1'));

    let created!: Trade;
    act(() => {
      created = result.current.addTrade(makeValidOpenTradeInput());
    });

    mockUpdate.mockClear();

    let updated: any;
    act(() => {
      updated = result.current.updateTrade(created.id, { notes: 'Edited note sync check' });
    });

    expect(updated).not.toBeNull();
    expect(updated?.notes).toBe('Edited note sync check');
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect((mockUpdate.mock.calls[0] as any[])[0].notes).toBe('Edited note sync check');

    mockUpdate.mockClear();

    let resolved: any = null;
    act(() => {
      resolved = result.current.autoLogTradeOutcome(created.id, 'WIN');
    });

    expect(resolved).not.toBeNull();
    expect(resolved?.status).toBe('WIN');
    expect(resolved?.realizedR).toBe(3.0);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect((mockUpdate.mock.calls[0] as any[])[0].status).toBe('WIN');
  });

  it('B2: cash flow enforces finite positive deposits and rejects overdraft withdrawals without state mutation', async () => {
    const { result } = renderHook(() => useTrading(), { wrapper });
    await waitFor(() => expect(result.current.activeAccount.initialBalance).toBe(50000));

    let depRes: any;
    act(() => {
      depRes = result.current.depositCash(10000, 'Top up');
    });
    expect(depRes?.success).toBe(true);
    expect(result.current.accountEquity).toBe(60000);

    let badDep: any;
    act(() => {
      badDep = result.current.depositCash(Number.NaN, 'NaN deposit');
    });
    expect(badDep?.success).toBe(false);
    expect(result.current.accountEquity).toBe(60000);

    let wd70k: any;
    act(() => {
      wd70k = result.current.withdrawCash(70000, 'Overdraft');
    });
    expect(wd70k?.success).toBe(false);
    expect(result.current.accountEquity).toBe(60000);

    let wd500k: any;
    act(() => {
      wd500k = result.current.withdrawCash(500000, 'Huge overdraft');
    });
    expect(wd500k?.success).toBe(false);
    expect(result.current.accountEquity).toBe(60000);

    let wd10k: any;
    act(() => {
      wd10k = result.current.withdrawCash(10000, 'Partial cashout');
    });
    expect(wd10k?.success).toBe(true);
    expect(result.current.accountEquity).toBe(50000);
  });

  it('B3: updateAccount with currentBalance records a single manual adjustment transaction and updates derived equity', async () => {
    const { result } = renderHook(() => useTrading(), { wrapper });
    await waitFor(() => expect(result.current.activeAccount.initialBalance).toBe(50000));

    act(() => {
      result.current.updateAccount(result.current.activeAccount.id, {
        currentBalance: 123456,
      });
    });

    expect(result.current.accountEquity).toBe(123456);
    expect(result.current.activeAccount.currentBalance).toBe(123456);
    expect(result.current.activeAccount.transactions).toHaveLength(1);
    expect(result.current.activeAccount.transactions[0].amount).toBe(73456);
    expect(result.current.activeAccount.transactions[0].note).toBe('manual adjustment');
  });

  it('B4: five losing trades added in a single tick with maxDailyLosses 3 save 3 and reject 2', async () => {
    const { result } = renderHook(() => useTrading(), { wrapper });
    await waitFor(() => expect(result.current.settings.maxDailyLosses).toBe(3));

    const errors: string[] = [];
    const saved: Trade[] = [];

    act(() => {
      for (let i = 0; i < 5; i++) {
        try {
          const t = result.current.addTrade(
            makeValidOpenTradeInput({
              status: 'LOSS',
              realizedR: -1,
              pnlUSD: -500,
            })
          );
          saved.push(t);
        } catch (err: any) {
          errors.push(err?.message || String(err));
        }
      }
    });

    expect(saved).toHaveLength(3);
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain('Daily loss limit reached');
    expect(result.current.trades).toHaveLength(3);
  });

  it('B5: trailing and static drawdown gates evaluate prop equity against floors and override requires non-empty reason', async () => {
    const today = new Date().toISOString().split('T')[0];
    const propAccount: TradingAccount = {
      id: 'acc-prop-trail',
      name: 'Trailing Prop',
      type: 'PROP_FIRM',
      initialBalance: 50000,
      currentBalance: 50000,
      currency: 'USD',
      propFirmConfig: {
        propFirmName: 'Apex 50K',
        targetEquity: 55000,
        targetProfitPct: 10,
        maxTotalDrawdownPct: 2,
        maxDailyLossPct: 5,
        trailingDrawdown: true,
        status: 'ACTIVE',
      },
      transactions: [],
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    };

    // Initial 50,000, +1,000 win -> peak 51,000 -> trailing floor = 51,000 * 0.98 = 49,980
    const tradeWin = {
      ...makeValidOpenTradeInput({ date: '2026-11-10', timeUTC: '08:00', status: 'WIN', pnlUSD: 1000, realizedR: 2 }),
      id: 't-win-1',
      accountId: propAccount.id,
      ruleComplianceScore: 10,
      createdAt: 1700000100000,
      updatedAt: 1700000100000,
    } as Trade;

    // Next loss -1,100 -> equity 49,900 <= 49,980 trailing floor
    const tradeLoss1100 = {
      ...makeValidOpenTradeInput({ date: '2026-11-11', timeUTC: '08:00', status: 'LOSS', pnlUSD: -1100, realizedR: -1 }),
      id: 't-loss-1100',
      accountId: propAccount.id,
      ruleComplianceScore: 10,
      createdAt: 1700000200000,
      updatedAt: 1700000200000,
    } as Trade;

    // Next loss -1,000 -> equity 50,000 > 49,980 trailing floor
    const tradeLoss1000 = {
      ...makeValidOpenTradeInput({ date: '2026-11-11', timeUTC: '08:00', status: 'LOSS', pnlUSD: -1000, realizedR: -1 }),
      id: 't-loss-1000',
      accountId: propAccount.id,
      ruleComplianceScore: 10,
      createdAt: 1700000200000,
      updatedAt: 1700000200000,
    } as Trade;

    const candidate = makeValidOpenTradeInput({ date: today });

    // Trailing: equity 49,900 violates 49,980
    const resTrailFail = evaluateGates(candidate, {
      account: propAccount,
      settings: DEFAULT_USER_SETTINGS,
      existingTrades: [tradeWin, tradeLoss1100],
    });
    expect(resTrailFail.allowed).toBe(false);
    expect(resTrailFail.violations.some((v) => v.toLowerCase().includes('trailing drawdown'))).toBe(true);

    // Trailing: equity 50,000 passes 49,980
    const resTrailPass = evaluateGates(candidate, {
      account: propAccount,
      settings: DEFAULT_USER_SETTINGS,
      existingTrades: [tradeWin, tradeLoss1000],
    });
    expect(resTrailPass.allowed).toBe(true);

    // Static: equity 49,900 passes static floor 49,000
    const staticAccount: TradingAccount = {
      ...propAccount,
      propFirmConfig: { ...propAccount.propFirmConfig!, trailingDrawdown: false },
    };
    const resStaticPass = evaluateGates(candidate, {
      account: staticAccount,
      settings: DEFAULT_USER_SETTINGS,
      existingTrades: [tradeWin, tradeLoss1100],
    });
    expect(resStaticPass.allowed).toBe(true);

    // Override path through context addTrade
    const { result } = renderHook(() => useTrading(), { wrapper });
    await waitFor(() => expect(result.current.activeAccount.initialBalance).toBe(50000));

    const oldDate = '2020-01-15';
    expect(() => {
      act(() => {
        result.current.addTrade(makeValidOpenTradeInput({ date: oldDate }));
      });
    }).toThrow(/override/i);

    expect(() => {
      act(() => {
        (result.current.addTrade as any)(makeValidOpenTradeInput({ date: oldDate }), { overrideReason: '   ' });
      });
    }).toThrow();

    let overridden!: Trade;
    act(() => {
      overridden = (result.current.addTrade as any)(makeValidOpenTradeInput({ date: oldDate }), {
        overrideReason: 'Backlogged travel entry',
      });
    });
    expect(overridden.gateOverrides).toBeDefined();
    expect(overridden.gateOverrides).toHaveLength(1);
    expect(overridden.gateOverrides![0].reason).toBe('Backlogged travel entry');
  });

  it('B6: importJSON defaults to merge with duplicate skipping, invalid reporting, and requires confirmation for replace', async () => {
    const { result } = renderHook(() => useTrading(), { wrapper });
    await waitFor(() => expect(result.current.activeAccount.initialBalance).toBe(50000));

    let existing!: Trade;
    act(() => {
      existing = result.current.addTrade(makeValidOpenTradeInput({ notes: 'Existing trade' }));
    });

    const importPayload = JSON.stringify({
      trades: [
        existing, // duplicate by id
        { ...makeValidOpenTradeInput({ notes: 'New imported trade' }), id: 'tr-user-imp-1', ruleComplianceScore: 10 },
        { id: 'broken-row', pair: 'EUR/USD' }, // invalid row
      ],
    });
    const file = new File([importPayload], 'backup.json', { type: 'application/json' });

    let res: any;
    await act(async () => {
      res = await result.current.importJSON(file);
    });

    expect(res.success).toBe(true);
    expect(result.current.trades.map((t) => t.id)).toContain(existing.id);
    expect(result.current.trades.map((t) => t.id)).toContain('tr-user-imp-1');
    expect(result.current.trades).toHaveLength(2);
    expect(res.message).toMatch(/1/); // invalid or new count reported
    expect(mockClearAllTradesFromIDB).not.toHaveBeenCalled();

    // Replace without confirmation must fail
    let unconfirmedReplace: any;
    await act(async () => {
      unconfirmedReplace = await (result.current.importJSON as any)(file, { mode: 'replace', confirmReplace: false });
    });
    expect(unconfirmedReplace.success).toBe(false);
    expect(result.current.trades).toHaveLength(2);
    expect(mockClearAllTradesFromIDB).not.toHaveBeenCalled();
  });
});
