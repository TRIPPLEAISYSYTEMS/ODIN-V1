// @vitest-environment jsdom
import React from 'react';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { TradingProvider, useTrading } from '../../context/TradingContext';
import { PropFirmEngineView } from '../../components/PropFirmEngineView';
import { RiskRulesHub } from '../../components/RiskRulesHub';
import { TradeModal } from '../../components/TradeModal';
import { computeBacktestAnalytics, getTradePnLUSD, getTradeR } from '../metrics';
import { buildAccountEquitySeries, getAccountCurrentBalance } from '../ledger';
import { LAST_AUTH_USER_STORAGE_KEY } from '../userSessionIsolation';
import { createApp } from '../server/app';
import { DiskMonthCandleCache, MarketDataProvider } from '../server/marketProvider';
import type { Trade, TradingAccount } from '../../types/trade';

const { mockIsolationState } = vi.hoisted(() => ({
  mockIsolationState: {
    currentUser: null as any,
    authChangeCb: null as ((event: string, session: any) => void) | null,
    cloudAccountsById: new Map<string, any>(),
    cloudTradesById: new Map<string, any>(),
    rlsAccountsOnFirstUpsert: new Set<string>(),
    rlsRejectTradeIdsOnce: new Set<string>(),
    accountUpsertCalls: [] as any[],
    tradeUpsertCalls: [] as any[],
    clearIDBCalls: 0,
  },
}));

vi.mock('../supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: mockIsolationState.currentUser ? { user: mockIsolationState.currentUser } : null },
      })),
      onAuthStateChange: vi.fn((cb: (event: string, session: any) => void) => {
        mockIsolationState.authChangeCb = cb;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      }),
      signOut: vi.fn(async () => {
        mockIsolationState.currentUser = null;
        return { error: null };
      }),
    },
    from: vi.fn((table: string) => ({
      select: vi.fn(() => ({
        eq: vi.fn((col: string, val: string) => {
          const runFilter = async () => {
            if (table === 'trading_accounts') {
              const rows = Array.from(mockIsolationState.cloudAccountsById.values()).filter(
                (r) => col !== 'user_id' || r.user_id === val
              );
              return { data: rows, error: null };
            }
            if (table === 'trades') {
              const rows = Array.from(mockIsolationState.cloudTradesById.values()).filter(
                (r) => col !== 'user_id' || r.user_id === val
              );
              return { data: rows, error: null };
            }
            return { data: [], error: null };
          };
          return {
            then: (onFulfilled: any, onRejected: any) => runFilter().then(onFulfilled, onRejected),
            order: vi.fn(() => runFilter()),
            single: vi.fn(async () => ({ data: null, error: { code: 'PGRST116' } })),
          };
        }),
      })),
      upsert: vi.fn(async (payload: any) => {
        const rows = Array.isArray(payload) ? payload : [payload];
        if (table === 'trading_accounts') {
          mockIsolationState.accountUpsertCalls.push(...rows);
          for (const row of rows) {
            if (mockIsolationState.rlsAccountsOnFirstUpsert.has(row.id)) {
              mockIsolationState.rlsAccountsOnFirstUpsert.delete(row.id);
              return {
                error: {
                  code: '42501',
                  message:
                    'new row violates row-level security policy (USING expression) for table "trading_accounts"',
                },
              };
            }
            const existing = mockIsolationState.cloudAccountsById.get(row.id);
            if (existing && existing.user_id !== row.user_id) {
              return {
                error: {
                  code: '42501',
                  message:
                    'new row violates row-level security policy (USING expression) for table "trading_accounts"',
                },
              };
            }
          }
          for (const row of rows) {
            mockIsolationState.cloudAccountsById.set(row.id, row);
          }
          return { error: null };
        }
        if (table === 'trades') {
          mockIsolationState.tradeUpsertCalls.push(...rows);
          for (const row of rows) {
            if (mockIsolationState.rlsRejectTradeIdsOnce.has(row.id)) {
              mockIsolationState.rlsRejectTradeIdsOnce.delete(row.id);
              return {
                error: {
                  code: '42501',
                  message: 'new row violates row-level security policy for table "trades"',
                },
              };
            }
            const existing = mockIsolationState.cloudTradesById.get(row.id);
            if (existing && existing.user_id !== row.user_id) {
              return {
                error: {
                  code: '42501',
                  message: 'new row violates row-level security policy for table "trades"',
                },
              };
            }
          }
          for (const row of rows) {
            mockIsolationState.cloudTradesById.set(row.id, row);
          }
          return { error: null };
        }
        return { error: null };
      }),
      insert: vi.fn(async () => ({ error: null })),
      update: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(async () => ({ error: null })),
        })),
      })),
      delete: vi.fn(() => ({
        eq: vi.fn(() => ({
          eq: vi.fn(async () => ({ error: null })),
        })),
      })),
    })),
  },
  getProductionAppUrl: () => 'https://example.com',
  getAuthCallbackUrl: () => 'https://example.com/',
  getOAuthCallbackUrl: () => 'https://example.com/auth-callback.html',
  isEmbeddedIframe: () => false,
  initSupabaseRuntime: vi.fn(async () => ({ configured: true, url: 'https://proj.supabase.co' })),
  subscribeSupabaseConfig: vi.fn(() => () => {}),
}));

vi.mock('../db', () => ({
  getAllTradesFromIDB: vi.fn().mockResolvedValue([]),
  saveTradeToIDB: vi.fn().mockResolvedValue(undefined),
  saveTradesBatchToIDB: vi.fn().mockResolvedValue(undefined),
  deleteTradeFromIDB: vi.fn().mockResolvedValue(undefined),
  clearAllTradesFromIDB: vi.fn().mockResolvedValue(undefined),
  getAllAccountsFromIDB: vi.fn().mockResolvedValue([]),
  saveAccountToIDB: vi.fn().mockResolvedValue(undefined),
  saveAccountsBatchToIDB: vi.fn().mockResolvedValue(undefined),
  getAllStrategiesFromIDB: vi.fn().mockResolvedValue([]),
  saveStrategyToIDB: vi.fn().mockResolvedValue(undefined),
  getAllInstrumentsFromIDB: vi.fn().mockResolvedValue([]),
  saveInstrumentsBatchToIDB: vi.fn().mockResolvedValue(undefined),
  clearUserScopedDataFromIDB: vi.fn(async () => {
    mockIsolationState.clearIDBCalls += 1;
  }),
}));

const ContextProbe: React.FC<{ onContext: (ctx: ReturnType<typeof useTrading>) => void }> = ({
  onContext,
}) => {
  const ctx = useTrading();
  onContext(ctx);
  return null;
};

describe('Edge Cases: Multi-User Isolation, RLS Auto-Recovery, Backend Validation & Math Guards', () => {
  let activeServers: http.Server[] = [];

  beforeEach(() => {
    localStorage.clear();
    mockIsolationState.currentUser = null;
    mockIsolationState.authChangeCb = null;
    mockIsolationState.cloudAccountsById.clear();
    mockIsolationState.cloudTradesById.clear();
    mockIsolationState.rlsAccountsOnFirstUpsert.clear();
    mockIsolationState.rlsRejectTradeIdsOnce.clear();
    mockIsolationState.accountUpsertCalls = [];
    mockIsolationState.tradeUpsertCalls = [];
    mockIsolationState.clearIDBCalls = 0;
  });

  afterEach(async () => {
    cleanup();
    for (const s of activeServers) {
      await new Promise<void>((resolve) => s.close(() => resolve()));
    }
    activeServers = [];
  });

  it('isolates multi-user sessions on account switch without leaking User A accounts or hitting trading_accounts RLS errors', async () => {
    const userAId = 'user-alpha-11111111';
    const userBId = 'user-bravo-22222222';
    mockIsolationState.currentUser = { id: userAId, email: 'alpha@example.com' };

    // Simulate cloud ownership conflict for any shared starter account ID owned by someone else
    mockIsolationState.cloudAccountsById.set('acc-prop-user-a', {
      id: 'acc-prop-user-a',
      user_id: userAId,
      name: 'Alpha Prop',
      type: 'PROP_FIRM',
      initial_balance: 100000,
      current_balance: 102000,
      currency: 'USD',
      created_at: 1700000000000,
      updated_at: 1700000001000,
    });
    localStorage.setItem(LAST_AUTH_USER_STORAGE_KEY, userAId);
    localStorage.setItem('odin_trades_v1', JSON.stringify([{ id: 'tr-alpha-local', pair: 'EUR/USD' }]));

    let latestCtx!: ReturnType<typeof useTrading>;
    render(
      <TradingProvider>
        <ContextProbe onContext={(c) => (latestCtx = c)} />
      </TradingProvider>
    );

    await waitFor(() => {
      expect(latestCtx.user?.id).toBe(userAId);
      expect(latestCtx.accounts.some((a) => a.id === 'acc-prop-user-a')).toBe(true);
    });

    // Simulate immediate switch to User B (e.g. token swap / different browser auth session)
    await act(async () => {
      mockIsolationState.currentUser = { id: userBId, email: 'bravo@example.com' };
      mockIsolationState.authChangeCb?.('SIGNED_IN', { user: mockIsolationState.currentUser });
    });

    await waitFor(() => {
      expect(latestCtx.user?.id).toBe(userBId);
      expect(latestCtx.isCloudSyncing).toBe(false);
    });

    // User A's accounts and trades must NOT leak into User B's state or User B's upserts
    expect(latestCtx.accounts.some((a) => a.id === 'acc-prop-user-a')).toBe(false);
    expect(mockIsolationState.clearIDBCalls).toBeGreaterThanOrEqual(1);
    const userBAccountUpserts = mockIsolationState.accountUpsertCalls.filter((r) => r.user_id === userBId);
    expect(userBAccountUpserts.some((r) => r.id === 'acc-prop-user-a')).toBe(false);
    expect(latestCtx.cloudSyncError).toBeNull();
  });

  it('auto-recovers cleanly when syncAccountToCloud encounters trading_accounts RLS USING violation', async () => {
    const userId = 'user-rls-recovery-9999';
    mockIsolationState.currentUser = { id: userId, email: 'givenarori77@gmail.com' };

    let latestCtx!: ReturnType<typeof useTrading>;
    render(
      <TradingProvider>
        <ContextProbe onContext={(c) => (latestCtx = c)} />
      </TradingProvider>
    );

    await waitFor(() => {
      expect(latestCtx.user?.id).toBe(userId);
      expect(latestCtx.isCloudSyncing).toBe(false);
    });

    const targetAcc = latestCtx.activeAccount;
    mockIsolationState.rlsAccountsOnFirstUpsert.add(targetAcc.id);

    await act(async () => {
      latestCtx.createAccount({
        name: 'Custom Prop Account',
        type: 'PROP_FIRM',
        initialBalance: 100000,
        currentBalance: 100000,
        currency: 'USD',
      });
    });

    // Create explicit collision on the newly created account ID on first upsert to verify fallback
    const customAcc = latestCtx.accounts.find((a) => a.name === 'Custom Prop Account');
    expect(customAcc).toBeDefined();
    mockIsolationState.rlsAccountsOnFirstUpsert.add(customAcc!.id);

    await act(async () => {
      latestCtx.updateAccount(customAcc!.id, { name: 'Custom Prop Account Updated' });
    });

    await waitFor(() => {
      const updated = latestCtx.accounts.find((a) => a.name === 'Custom Prop Account Updated');
      expect(updated).toBeDefined();
      expect(mockIsolationState.cloudAccountsById.has(updated!.id)).toBe(true);
    });

    expect(latestCtx.cloudSyncError).toBeNull();
  });

  it('recovers automatically from Postgres 42501 RLS collisions when importing a foreign backup JSON', async () => {
    const userId = 'user-importer-5555';
    mockIsolationState.currentUser = { id: userId, email: 'importer@example.com' };
    mockIsolationState.rlsRejectTradeIdsOnce.add('tr-custom-colliding-id');

    let latestCtx!: ReturnType<typeof useTrading>;
    render(
      <TradingProvider>
        <ContextProbe onContext={(c) => (latestCtx = c)} />
      </TradingProvider>
    );

    await waitFor(() => {
      expect(latestCtx.user?.id).toBe(userId);
      expect(latestCtx.isCloudSyncing).toBe(false);
    });

    const foreignBackup = JSON.stringify({
      trades: [
        {
          id: 'tr-custom-colliding-id',
          accountId: 'acc-demo-primary',
          isBacktest: false,
          date: '2026-12-10',
          timeUTC: '08:00',
          pair: 'EUR/USD',
          direction: 'BUY',
          htfBias: 'Bullish',
          zone: 'Discount',
          poiType: 'Order Block',
          timeframeLTF: '5m',
          timeframeMTF: '15m',
          timeframeHTF: '4h',
          entryPrice: 1.085,
          stopLossPrice: 1.083,
          takeProfitPrice: 1.09,
          riskPercentage: 1,
          accountEquity: 50000,
          riskAmountUSD: 500,
          projectedRR: 2.5,
          status: 'WIN',
          rules: {
            notRangingAlignedHTF: true, validPOI: true, volumeAndZoneConfirmation: true,
            liquiditySweep: true, mssConfirmed: true, inKillZone: true, noNewsBlackout: true,
            minRRMet: true, fixedRiskSizing: true, heldPerPlan: true,
          },
          ruleComplianceScore: 10,
          screenshots: [],
          mindset: 'Calm & Objective',
          notes: 'Imported trade',
          createdAt: 1700000000000,
        },
      ],
      accounts: [
        {
          id: 'acc-demo-primary',
          name: 'Imported Foreign Account',
          type: 'DEMO',
          initialBalance: 50000,
          currentBalance: 50000,
          currency: 'USD',
          createdAt: 1700000000000,
          transactions: [],
        },
      ],
    });

    const importFile = new File([foreignBackup], 'foreign-backup.json', { type: 'application/json' });
    let importResult: { success: boolean; counts?: { newCount?: number } } = { success: false };
    await act(async () => {
      importResult = await latestCtx.importJSON(importFile, { mode: 'merge' });
    });

    expect(importResult.success).toBe(true);
    expect(importResult.counts?.newCount).toBe(1);
    await waitFor(() => {
      const cloudTradeIds = Array.from(mockIsolationState.cloudTradesById.keys());
      expect(cloudTradeIds.some((id) => id.startsWith('tr-custom-colliding-id--u-'))).toBe(true);
    });
  });

  it('validates backend API routes, handles partial quote failures, and writes candle cache atomically', async () => {
    const partialProvider: MarketDataProvider = {
      name: 'MockPartialProvider',
      async fetchCandles({ symbol }) {
        if (symbol === 'BAD/PAIR') {
          throw new Error('Upstream symbol unavailable');
        }
        return {
          provider: 'twelvedata',
          symbol,
          interval: '1m',
          source: 'MockPartialProvider',
          isSimulated: false,
          truncated: false,
          windowsFetched: 1,
          cacheHits: 0,
          candles: [
            { timestamp: 1700000000000, open: 1.08, high: 1.085, low: 1.079, close: 1.084, volume: 100 },
          ],
        };
      },
      async fetchSymbols() {
        return [];
      },
    };

    const app = createApp({
      allowMissingVaultConfig: true,
      marketProvider: partialProvider,
    });
    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    activeServers.push(server);
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Zod rejection on /api/alerts/evaluate, /api/alerts/webhook-test, /api/strategy/translate
    const badAlertRes = await fetch(`${baseUrl}/api/alerts/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ alerts: 'not-an-array' }),
    });
    expect(badAlertRes.status).toBe(400);

    const badWebhookRes = await fetch(`${baseUrl}/api/alerts/webhook-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(badWebhookRes.status).toBe(400);

    const badTranslateRes = await fetch(`${baseUrl}/api/strategy/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '' }),
    });
    expect(badTranslateRes.status).toBe(400);

    // 2. Partial symbol failure in /api/market/quotes returns successful quotes + errors map
    const quotesRes = await fetch(`${baseUrl}/api/market/quotes?symbols=EUR/USD,BAD/PAIR`);
    expect(quotesRes.status).toBe(200);
    const quotesBody = await quotesRes.json();
    expect(quotesBody.quotes).toHaveLength(1);
    expect(quotesBody.quotes[0].symbol).toBe('EUR/USD');
    expect(quotesBody.errors['BAD/PAIR']).toContain('Upstream symbol unavailable');

    // 3. Atomic DiskMonthCandleCache write leaves zero .tmp artifacts and readable JSON
    const tmpCacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'odin-cache-test-'));
    try {
      const cache = new DiskMonthCandleCache(tmpCacheDir);
      cache.writeChunk('twelvedata', 'fp-test', {
        symbol: 'EUR/USD',
        interval: '1h',
        yearMonth: '2026-12',
        coveredRanges: [[1700000000000, 1700000000000]],
        candles: [
          { timestamp: 1700000000000, open: 1.08, high: 1.09, low: 1.07, close: 1.085, volume: 100 },
        ],
        updatedAt: Date.now(),
      });
      const files = fs.readdirSync(tmpCacheDir);
      expect(files.some((f) => f.includes('.tmp'))).toBe(false);
      expect(files).toHaveLength(1);
      const readBack = cache.readChunk('twelvedata', 'fp-test', 'EUR/USD', '1h', '2026-12');
      expect(readBack?.candles).toHaveLength(1);
      expect(readBack?.candles?.[0].close).toBe(1.085);
    } finally {
      fs.rmSync(tmpCacheDir, { recursive: true, force: true });
    }
  });

  it('guards metrics, ledger, PropFirmEngineView, RiskRulesHub, and TradeModal against NaN, div-by-zero, and invalid timestamps', async () => {
    // 1. metrics.ts & ledger.ts guards
    const brokenAccount: TradingAccount = {
      id: 'acc-broken',
      name: 'Broken Account',
      type: 'PROP_FIRM',
      initialBalance: Number.NaN,
      currentBalance: 0,
      currency: 'USD',
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
      transactions: [
        {
          id: 'tx-bad-ts',
          accountId: 'acc-broken',
          type: 'DEPOSIT',
          amount: Number.NaN,
          timestamp: Number.NaN,
        },
      ],
    };
    expect(getAccountCurrentBalance(brokenAccount, [])).toBe(0);
    expect(() => buildAccountEquitySeries(brokenAccount, [])).not.toThrow();

    const nanTrade = {
      id: 'tr-nan',
      isBacktest: false,
      date: '2026-12-10',
      timeUTC: '08:00',
      pair: 'EUR/USD',
      direction: 'BUY',
      status: 'WIN',
      projectedRR: Number.NaN,
      realizedR: Number.NaN,
      pnlUSD: Number.NaN,
      riskAmountUSD: Number.NaN,
    } as unknown as Trade;
    expect(getTradeR(nanTrade)).toBe(2.0);
    expect(getTradePnLUSD(nanTrade)).toBe(1000);

    expect(() =>
      computeBacktestAnalytics(
        [
          {
            id: 'r-bad',
            symbol: 'EUR/USD',
            direction: 'BUY',
            entryTime: Number.NaN,
            exitTime: Number.NaN,
            netPnlUSD: Number.NaN,
            realizedR: Number.NaN,
          },
        ],
        Number.NaN
      )
    ).not.toThrow();

    // 2. PropFirmEngineView handles zero limits cleanly without NaN style widths
    mockIsolationState.currentUser = null;
    localStorage.clear();
    const { container } = render(
      <TradingProvider>
        <PropFirmEngineView />
        <RiskRulesHub />
      </TradingProvider>
    );
    expect(container.innerHTML).not.toContain('NaN%');

    // RiskRulesHub Entry === SL guard
    const calcInputs = screen.getAllByRole('spinbutton');
    if (calcInputs.length >= 2) {
      fireEvent.change(calcInputs[0], { target: { value: '1.08500' } });
      fireEvent.change(calcInputs[1], { target: { value: '1.08500' } });
    }
    expect(container.textContent).not.toContain('NaN');
    expect(container.textContent).not.toContain('Infinity');
  });

  it('prevents TradeModal from submitting a trade when Stop Loss equals Entry Price', async () => {
    let latestCtx!: ReturnType<typeof useTrading>;
    render(
      <TradingProvider>
        <ContextProbe onContext={(c) => (latestCtx = c)} />
        <TradeModal />
      </TradingProvider>
    );

    act(() => {
      latestCtx.openCreateTradeModal({
        pair: 'EUR/USD',
        entryPrice: 1.085,
        stopLossPrice: 1.085,
        takeProfitPrice: 1.09,
      });
    });

    const dialog = await screen.findByRole('dialog');
    const form = dialog.querySelector('form')!;
    fireEvent.submit(form);

    await waitFor(() => {
      expect(screen.getByText(/Stop Loss cannot equal Entry Price/i)).toBeTruthy();
    });
  });
});
