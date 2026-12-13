import { describe, it, expect, afterEach } from 'vitest';
import {
  evaluateGates,
  evaluateNewsBlackoutGate,
  setNewsBlackoutHook,
} from '../riskGate';
import { getAccountCurrentBalance, buildAccountEquitySeries } from '../ledger';
import { previewImportData, applyImportPlan } from '../importExport';
import { DEFAULT_USER_SETTINGS, Trade, TradingAccount } from '../../types/trade';

const makeTrade = (overrides: Partial<Trade> = {}): Trade => ({
  id: 'tr-base-1',
  accountId: 'acc-1',
  isBacktest: false,
  date: new Date().toISOString().split('T')[0],
  timeUTC: '07:30',
  pair: 'EUR/USD',
  direction: 'BUY',
  htfBias: 'Bullish',
  zone: 'Discount',
  poiType: 'Order Block',
  timeframeLTF: '5m',
  timeframeMTF: '15m',
  timeframeHTF: '4h',
  entryPrice: 1.1,
  stopLossPrice: 1.095,
  takeProfitPrice: 1.115,
  riskPercentage: 1.0,
  accountEquity: 50000,
  riskAmountUSD: 500,
  projectedRR: 3.0,
  status: 'OPEN',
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
  ruleComplianceScore: 10,
  screenshots: [],
  mindset: 'Calm & Objective',
  notes: '',
  lessonsLearned: '',
  tags: [],
  createdAt: 1700000000000,
  updatedAt: 1700000000000,
  ...overrides,
});

describe('Phase 1: Pure riskGate, ledger & import unit tests', () => {
  afterEach(() => {
    setNewsBlackoutHook(null);
  });

  it('newsBlackoutGate hook returns null by default and blocks when a calendar hook is registered', () => {
    const account: TradingAccount = {
      id: 'acc-1',
      name: 'Demo',
      type: 'DEMO',
      initialBalance: 50000,
      currentBalance: 50000,
      currency: 'USD',
      transactions: [],
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    };
    const trade = makeTrade();

    expect(evaluateNewsBlackoutGate(trade, { account, settings: DEFAULT_USER_SETTINGS })).toBeNull();
    const resDefault = evaluateGates(trade, {
      account,
      settings: DEFAULT_USER_SETTINGS,
      existingTrades: [],
    });
    expect(resDefault.allowed).toBe(true);

    setNewsBlackoutHook(() => 'USD CPI blackout window active');
    const resBlackout = evaluateGates(trade, {
      account,
      settings: DEFAULT_USER_SETTINGS,
      existingTrades: [],
    });
    expect(resBlackout.allowed).toBe(false);
    expect(resBlackout.violations).toContain('USD CPI blackout window active');
  });

  it('gate override requires non-empty reason and attaches structured gateOverrides', () => {
    const account: TradingAccount = {
      id: 'acc-1',
      name: 'Demo',
      type: 'DEMO',
      initialBalance: 50000,
      currentBalance: 50000,
      currency: 'USD',
      transactions: [],
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    };
    const backdated = makeTrade({ date: '2020-01-01' });

    const rejectedEmpty = evaluateGates(backdated, {
      account,
      settings: DEFAULT_USER_SETTINGS,
      existingTrades: [],
      overrideReason: '   ',
    });
    expect(rejectedEmpty.allowed).toBe(false);

    const rejectedEmptyObj = evaluateGates(
      {
        ...backdated,
        gateOverrides: [{ rule: 'BACKDATING', reason: '', timestamp: Date.now() }],
      },
      {
        account,
        settings: DEFAULT_USER_SETTINGS,
        existingTrades: [],
      }
    );
    expect(rejectedEmptyObj.allowed).toBe(false);

    const accepted = evaluateGates(backdated, {
      account,
      settings: DEFAULT_USER_SETTINGS,
      existingTrades: [],
      overrideReason: 'Historical paper trade import',
    });
    expect(accepted.allowed).toBe(true);
    expect(accepted.resolvedOverrides).toHaveLength(1);
    expect(accepted.resolvedOverrides![0]).toMatchObject({
      rule: 'BACKDATING',
      reason: 'Historical paper trade import',
    });
  });

  it('ledger supports ADJUSTMENT transactions in both derived balance and equity curve series', () => {
    const account: TradingAccount = {
      id: 'acc-1',
      name: 'Demo',
      type: 'DEMO',
      initialBalance: 50000,
      currentBalance: 50000,
      currency: 'USD',
      transactions: [
        {
          id: 'tx-adj-1',
          accountId: 'acc-1',
          type: 'ADJUSTMENT',
          amount: 73456,
          note: 'manual adjustment',
          timestamp: 1700000500000,
        },
      ],
      createdAt: 1700000000000,
      updatedAt: 1700000500000,
    };

    expect(getAccountCurrentBalance(account, [])).toBe(123456);
    const series = buildAccountEquitySeries(account, []);
    expect(series[series.length - 1].equity).toBe(123456);
    expect(series[series.length - 1].event).toContain('manual adjustment');
  });

  it('import preview and plan compute new/duplicate/invalid counts, merge safely, and require confirmation for replace', () => {
    const existing = [makeTrade({ id: 'tr-1' }), makeTrade({ id: 'tr-2' })];
    const json = JSON.stringify({
      trades: [
        makeTrade({ id: 'tr-2' }), // duplicate
        makeTrade({ id: 'tr-3' }), // new
        makeTrade({ id: 'tr-3' }), // duplicate within file
        { id: 'tr-bad', direction: 'INVALID_DIR' }, // invalid
      ],
    });

    const preview = previewImportData(json, existing);
    expect(preview.counts).toEqual({
      totalRows: 4,
      newCount: 1,
      duplicateCount: 2,
      invalidCount: 1,
    });
    expect(preview.errors).toHaveLength(1);
    expect(preview.errors[0].row).toBe(4);

    const mergeRes = applyImportPlan(existing, preview, { mode: 'merge' });
    expect(mergeRes.success).toBe(true);
    expect(mergeRes.trades).toHaveLength(3);
    expect(mergeRes.addedCount).toBe(1);
    expect(mergeRes.skippedDuplicates).toBe(2);
    expect(mergeRes.invalidCount).toBe(1);
    expect(mergeRes.message).toContain('Row 4');

    const replaceBlocked = applyImportPlan(existing, preview, {
      mode: 'replace',
      confirmReplace: false,
    });
    expect(replaceBlocked.success).toBe(false);
    expect(replaceBlocked.trades).toHaveLength(2);

    const replaceConfirmed = applyImportPlan(existing, preview, {
      mode: 'replace',
      confirmReplace: true,
    });
    expect(replaceConfirmed.success).toBe(true);
    expect(replaceConfirmed.trades.map((t) => t.id)).toEqual(['tr-2', 'tr-3']);
    expect(replaceConfirmed.invalidCount).toBe(1);
  });
});
