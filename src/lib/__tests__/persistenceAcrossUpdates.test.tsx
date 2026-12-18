// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import {
  DEFAULT_USER_SETTINGS,
  DEFAULT_TRADE_PLAN,
  DEFAULT_PRE_TRADING_CHECKLIST,
  Trade,
  TradingAccount,
  CustomStrategy,
  UserSettings,
} from '../../types/trade';
import {
  settingsToDbRecord,
  dbRecordToSettings,
  strategyToDbRecord,
  dbRecordToStrategy,
} from '../tradeMappers';
import { hydrateSettingsWithDefaults, APP_STATE_KEYS } from '../settingsMigration';
import { resetLocalVaultForTests } from '../localVault';

const { idbStore, mockSupabaseState } = vi.hoisted(() => ({
  idbStore: {
    trades: [] as Trade[],
    accounts: [] as TradingAccount[],
    strategies: [] as CustomStrategy[],
    appState: new Map<string, { key: string; value: any; updatedAt: number }>(),
  },
  mockSupabaseState: {
    signedIn: false,
    userId: 'user-persist-1',
    cloudTrades: [] as any[],
    cloudAccounts: [] as any[],
    cloudStrategies: [] as any[],
    cloudSettingsRow: null as any,
    upsertedTrades: [] as any[],
    upsertedAccounts: [] as any[],
    upsertedStrategies: [] as any[],
    upsertedSettings: [] as any[],
    deletedAccounts: [] as string[],
    rejectPreferencesMeta: false,
  },
}));

vi.mock('../supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({
        data: {
          session: mockSupabaseState.signedIn ? { user: { id: mockSupabaseState.userId } } : null,
        },
      })),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    },
    from: vi.fn((table: string) => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn(async () => {
            if (table === 'trades') return { data: mockSupabaseState.cloudTrades, error: null };
            if (table === 'trading_accounts') return { data: mockSupabaseState.cloudAccounts, error: null };
            if (table === 'user_strategies') return { data: mockSupabaseState.cloudStrategies, error: null };
            return { data: [], error: null };
          }),
          single: vi.fn(async () => {
            if (table === 'user_settings') {
              return mockSupabaseState.cloudSettingsRow
                ? { data: mockSupabaseState.cloudSettingsRow, error: null }
                : { data: null, error: { code: 'PGRST116' } };
            }
            return { data: null, error: { code: 'PGRST116' } };
          }),
        })),
      })),
      upsert: vi.fn(async (payload: any) => {
        const rows = Array.isArray(payload) ? payload : [payload];
        if (table === 'trades') mockSupabaseState.upsertedTrades.push(...rows);
        if (table === 'trading_accounts') mockSupabaseState.upsertedAccounts.push(...rows);
        if (table === 'user_strategies') mockSupabaseState.upsertedStrategies.push(...rows);
        if (table === 'user_settings') {
          if (mockSupabaseState.rejectPreferencesMeta && rows.some((r) => 'preferences_meta' in r)) {
            return {
              error: {
                code: 'PGRST204',
                message: "Could not find the 'preferences_meta' column of 'user_settings' in the schema cache",
              },
            };
          }
          mockSupabaseState.upsertedSettings.push(...rows);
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
        eq: vi.fn((col: string, val: string) => ({
          eq: vi.fn(async () => {
            if (table === 'trading_accounts' && col === 'id') {
              mockSupabaseState.deletedAccounts.push(val);
            }
            return { error: null };
          }),
        })),
      })),
    })),
  },
  getProductionAppUrl: () => 'https://example.com',
  getAuthCallbackUrl: () => 'https://example.com/',
}));

vi.mock('../db', () => ({
  getAllTradesFromIDB: vi.fn(async () => idbStore.trades),
  saveTradeToIDB: vi.fn(async (t: Trade) => {
    idbStore.trades = [t, ...idbStore.trades.filter((x) => x.id !== t.id)];
  }),
  saveTradesBatchToIDB: vi.fn(async (list: Trade[]) => {
    const map = new Map(idbStore.trades.map((t) => [t.id, t]));
    list.forEach((t) => map.set(t.id, t));
    idbStore.trades = Array.from(map.values());
  }),
  deleteTradeFromIDB: vi.fn(async (id: string) => {
    idbStore.trades = idbStore.trades.filter((t) => t.id !== id);
  }),
  clearAllTradesFromIDB: vi.fn(async () => {
    idbStore.trades = [];
  }),
  getAllAccountsFromIDB: vi.fn(async () => idbStore.accounts),
  saveAccountToIDB: vi.fn(async (acc: TradingAccount) => {
    idbStore.accounts = [acc, ...idbStore.accounts.filter((x) => x.id !== acc.id)];
  }),
  saveAccountsBatchToIDB: vi.fn(async (list: TradingAccount[]) => {
    const map = new Map(idbStore.accounts.map((a) => [a.id, a]));
    list.forEach((a) => map.set(a.id, a));
    idbStore.accounts = Array.from(map.values());
  }),
  deleteAccountFromIDB: vi.fn(async (id: string) => {
    idbStore.accounts = idbStore.accounts.filter((a) => a.id !== id);
  }),
  getAllStrategiesFromIDB: vi.fn(async () => idbStore.strategies),
  saveStrategyToIDB: vi.fn(async (s: CustomStrategy) => {
    idbStore.strategies = [s, ...idbStore.strategies.filter((x) => x.id !== s.id)];
  }),
  deleteStrategyFromIDB: vi.fn(async (id: string) => {
    idbStore.strategies = idbStore.strategies.filter((s) => s.id !== id);
  }),
  getAppStateFromIDB: vi.fn(async (key: string) => idbStore.appState.get(key) || null),
  saveAppStateToIDB: vi.fn(async (key: string, value: any, updatedAt: number = Date.now()) => {
    idbStore.appState.set(key, { key, value, updatedAt });
  }),
  clearAllLocalDataFromIDB: vi.fn(async () => {
    idbStore.trades = [];
    idbStore.accounts = [];
    idbStore.strategies = [];
    idbStore.appState.clear();
  }),
}));

import { TradingProvider, useTrading } from '../../context/TradingContext';

const Harness: React.FC<{ onCtx: (c: ReturnType<typeof useTrading>) => void }> = ({ onCtx }) => {
  const ctx = useTrading();
  onCtx(ctx);
  return null;
};

function makeTrade(overrides: Partial<Trade> = {}): Trade {
  return {
    id: 'tr-user-persist-1',
    accountId: 'acc-demo-primary',
    isBacktest: false,
    date: '2026-12-18',
    timeUTC: '08:30',
    pair: 'EUR/USD',
    direction: 'BUY',
    htfBias: 'Bullish',
    zone: 'Discount',
    poiType: 'Order Block',
    timeframeLTF: '5m',
    timeframeMTF: '15m',
    timeframeHTF: '4h',
    entryPrice: 1.09,
    stopLossPrice: 1.088,
    takeProfitPrice: 1.096,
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
    notes: 'Persistent trade',
    createdAt: 1700000000000,
    updatedAt: 1700000500000,
    ...overrides,
  };
}

describe('Durable Persistence Across App Updates & Edits', () => {
  beforeEach(() => {
    localStorage.clear();
    resetLocalVaultForTests();
    idbStore.trades = [];
    idbStore.accounts = [];
    idbStore.strategies = [];
    idbStore.appState.clear();
    mockSupabaseState.signedIn = false;
    mockSupabaseState.cloudTrades = [];
    mockSupabaseState.cloudAccounts = [];
    mockSupabaseState.cloudStrategies = [];
    mockSupabaseState.cloudSettingsRow = null;
    mockSupabaseState.upsertedTrades = [];
    mockSupabaseState.upsertedAccounts = [];
    mockSupabaseState.upsertedStrategies = [];
    mockSupabaseState.upsertedSettings = [];
    mockSupabaseState.deletedAccounts = [];
    mockSupabaseState.rejectPreferencesMeta = false;

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ serverVaultEnabled: false, configured: false, events: [] }), { status: 200 }))
    );
  });

  afterEach(async () => {
    cleanup();
    await new Promise((r) => setTimeout(r, 0));
  });

  it('survives app schema upgrades without resetting user customizations and backfills new defaults cleanly', async () => {
    // Simulate an older app version saved settings without checklist/tradePlan/newsFeeds/rolloverHourUTC
    localStorage.setItem(
      'odin_trading_settings_v1',
      JSON.stringify({
        username: 'Apex Desk',
        theme: 'cyber-gold',
        layoutDensity: 'compact',
        glowBloom: false,
        maxDailyLosses: 2,
        maxDailyTrades: 4,
        defaultRiskPercent: 0.75,
        primaryTimeframe: '5m',
      })
    );
    localStorage.setItem('odin_trading_settings_updated_at_v1', '1750000000000');

    let ctx!: ReturnType<typeof useTrading>;
    const first = render(
      <TradingProvider>
        <Harness onCtx={(c) => { ctx = c; }} />
      </TradingProvider>
    );

    await waitFor(() => expect(ctx.settings.username).toBe('Apex Desk'));
    expect(ctx.settings.theme).toBe('cyber-gold');
    expect(ctx.settings.layoutDensity).toBe('compact');
    expect(ctx.settings.glowBloom).toBe(false);
    expect(ctx.settings.maxDailyLosses).toBe(2);
    expect(ctx.settings.defaultRiskPercent).toBe(0.75);
    // Backfilled newly added schema fields
    expect(ctx.settings.preTradingChecklist).toEqual(DEFAULT_PRE_TRADING_CHECKLIST);
    expect(ctx.settings.tradePlan?.minTargetRR).toBe(DEFAULT_TRADE_PLAN.minTargetRR);

    // User intentionally empties checklist & updates trade plan
    act(() => {
      ctx.updateSettings({
        preTradingChecklist: [],
        strictPreTradeChecklist: true,
        tradePlan: { ...DEFAULT_TRADE_PLAN, planTitle: 'Custom Desk Spec', minTargetRR: 3.5 },
      });
    });

    first.unmount();

    // Simulate reload / app restart: empty checklist and custom plan MUST survive
    render(
      <TradingProvider>
        <Harness onCtx={(c) => { ctx = c; }} />
      </TradingProvider>
    );

    await waitFor(() => expect(ctx.settings.tradePlan?.planTitle).toBe('Custom Desk Spec'));
    expect(ctx.settings.preTradingChecklist).toEqual([]);
    expect(ctx.settings.strictPreTradeChecklist).toBe(true);
    expect(ctx.settings.tradePlan?.minTargetRR).toBe(3.5);
  });

  it('recovers settings, pairs, trades, accounts & strategies from IndexedDB if localStorage is cleared during an update', async () => {
    const recoveredSettings: UserSettings = hydrateSettingsWithDefaults({
      ...DEFAULT_USER_SETTINGS,
      username: 'Recovered Trader',
      theme: 'obsidian-amber',
      maxDailyTrades: 7,
      strictPreTradeChecklist: true,
      preTradingChecklist: [{ id: 'pt-custom', label: 'Session bias locked', required: true }],
    });
    const recoveredTrade = makeTrade({ id: 'tr-imported-uuid-99', isBacktest: true, notes: 'Survives reload & cache clear' });
    const recoveredAccount: TradingAccount = {
      id: 'acc-recovered-1',
      name: 'Funded 200K',
      type: 'PROP_FIRM',
      initialBalance: 200000,
      currentBalance: 200000,
      currency: 'USD',
      transactions: [],
      createdAt: 1700000000000,
      updatedAt: 1760000000000,
    };

    idbStore.appState.set(APP_STATE_KEYS.SETTINGS, {
      key: APP_STATE_KEYS.SETTINGS,
      value: recoveredSettings,
      updatedAt: 1760000000000,
    });
    idbStore.appState.set(APP_STATE_KEYS.PAIRS, {
      key: APP_STATE_KEYS.PAIRS,
      value: ['EUR/USD', 'NAS100'],
      updatedAt: 1760000000000,
    });
    idbStore.appState.set(APP_STATE_KEYS.ACTIVE_ACCOUNT_ID, {
      key: APP_STATE_KEYS.ACTIVE_ACCOUNT_ID,
      value: 'acc-recovered-1',
      updatedAt: 1760000000000,
    });
    idbStore.appState.set(APP_STATE_KEYS.DEFAULT_RISK, {
      key: APP_STATE_KEYS.DEFAULT_RISK,
      value: 1.5,
      updatedAt: 1760000000000,
    });
    idbStore.trades = [recoveredTrade];
    idbStore.accounts = [recoveredAccount];

    // Simulate wiped localStorage
    localStorage.clear();

    let ctx!: ReturnType<typeof useTrading>;
    render(
      <TradingProvider>
        <Harness onCtx={(c) => { ctx = c; }} />
      </TradingProvider>
    );

    await waitFor(() => expect(ctx.settings.username).toBe('Recovered Trader'));
    expect(ctx.settings.theme).toBe('obsidian-amber');
    expect(ctx.settings.maxDailyTrades).toBe(7);
    expect(ctx.settings.preTradingChecklist?.[0]?.label).toBe('Session bias locked');
    expect(ctx.availablePairs).toContain('NAS100');
    expect(ctx.defaultRiskPercent).toBe(1.5);
    expect(ctx.trades.some((t) => t.id === 'tr-imported-uuid-99')).toBe(true);
    expect(ctx.activeAccount.id).toBe('acc-recovered-1');
    expect(localStorage.getItem('odin_trading_settings_v1')).toContain('Recovered Trader');
  });

  it('keeps imported UUID trades and manual backtest trades across page reloads while excluding AI_HYPOTHETICAL', async () => {
    const importedTrade = makeTrade({ id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d', notes: 'UUID import' });
    const manualBacktest = makeTrade({ id: 'tr-user-bt-1', isBacktest: true, notes: 'Manual backtest' });
    const aiHypo = makeTrade({ id: 'bt-ai-hypo', isBacktest: true, source: 'AI_HYPOTHETICAL', notes: 'Discard me' });

    localStorage.setItem(
      'odin_trading_system_trades_v10',
      JSON.stringify([importedTrade, manualBacktest, aiHypo])
    );

    let ctx!: ReturnType<typeof useTrading>;
    render(
      <TradingProvider>
        <Harness onCtx={(c) => { ctx = c; }} />
      </TradingProvider>
    );

    await waitFor(() => expect(ctx.trades.length).toBe(2));
    expect(ctx.trades.map((t) => t.id)).toContain('9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d');
    expect(ctx.trades.map((t) => t.id)).toContain('tr-user-bt-1');
    expect(ctx.trades.map((t) => t.id)).not.toContain('bt-ai-hypo');
  });

  it('preserves deleted trade & account tombstones so stale IDB/cloud entries do not resurrect after updates', async () => {
    const tradeToDelete = makeTrade({ id: 'tr-user-del-1', updatedAt: 1700000000000 });
    const accountToKeep: TradingAccount = {
      id: 'acc-keep-1',
      name: 'Keep Account',
      type: 'DEMO',
      initialBalance: 50000,
      currentBalance: 50000,
      currency: 'USD',
      transactions: [],
      createdAt: 1700000000000,
      updatedAt: 1700001000000,
    };
    const accountToDelete: TradingAccount = {
      id: 'acc-del-1',
      name: 'Old Prop',
      type: 'PROP_FIRM',
      initialBalance: 100000,
      currentBalance: 100000,
      currency: 'USD',
      transactions: [],
      createdAt: 1700000000000,
      updatedAt: 1700001000000,
    };

    localStorage.setItem('odin_trading_system_trades_v10', JSON.stringify([tradeToDelete]));
    localStorage.setItem('odin_trading_accounts_v2', JSON.stringify([accountToKeep, accountToDelete]));

    let ctx!: ReturnType<typeof useTrading>;
    const first = render(
      <TradingProvider>
        <Harness onCtx={(c) => { ctx = c; }} />
      </TradingProvider>
    );

    await waitFor(() => expect(ctx.trades.some((t) => t.id === 'tr-user-del-1')).toBe(true));

    act(() => {
      ctx.deleteTrade('tr-user-del-1');
      ctx.deleteAccount('acc-del-1');
    });

    first.unmount();

    // Simulate stale IDB still having old rows on app restart
    idbStore.trades = [tradeToDelete];
    idbStore.accounts = [accountToKeep, accountToDelete];

    render(
      <TradingProvider>
        <Harness onCtx={(c) => { ctx = c; }} />
      </TradingProvider>
    );

    await waitFor(() => expect(ctx.accounts.some((a) => a.id === 'acc-keep-1')).toBe(true));
    expect(ctx.trades.some((t) => t.id === 'tr-user-del-1')).toBe(false);
    expect(ctx.accounts.some((a) => a.id === 'acc-del-1')).toBe(false);
  });

  it('round-trips extended preferences_meta & CustomStrategy through Supabase mappers without leaking secrets', () => {
    const richSettings: UserSettings = {
      ...DEFAULT_USER_SETTINGS,
      username: 'Cloud Trader',
      theme: 'titanium-slate',
      tradePlan: {
        ...DEFAULT_TRADE_PLAN,
        planTitle: 'Cloud Synced Plan',
        minTargetRR: 3.0,
      },
      preTradingChecklist: [
        { id: 'pt-1', label: 'Daily levels annotated', required: true },
        { id: 'pt-2', label: 'Screenshot prepared', required: false },
      ],
      strictPreTradeChecklist: true,
      marketDataConfig: {
        provider: 'OANDA',
        apiKey: 'oanda-secret-should-strip',
        oandaAccountId: '001-004-9999',
        oandaEnv: 'live',
      },
      calendarConfig: {
        providerName: 'ForexFactory Mirror',
        feedUrl: 'https://feeds.example.com/ff.json',
        apiKey: 'cal-secret-should-strip',
      },
      webhookConfig: {
        defaultWebhookUrl: 'https://hooks.example.com/signals',
        secretToken: 'whsec-should-strip',
        retryCount: 2,
        isEnabled: true,
      },
      newsFeeds: [{ name: 'Desk RSS', url: 'https://news.example.com/rss' }],
      allowedAiHosts: ['api.together.xyz'],
    };

    const dbSettings = settingsToDbRecord(richSettings, 'user-1', 1765000000000);
    const serialized = JSON.stringify(dbSettings);
    expect(serialized).not.toContain('oanda-secret-should-strip');
    expect(serialized).not.toContain('cal-secret-should-strip');
    expect(serialized).not.toContain('whsec-should-strip');

    const restored = dbRecordToSettings(JSON.parse(serialized));
    expect(restored.tradePlan).toEqual(richSettings.tradePlan);
    expect(restored.preTradingChecklist).toEqual(richSettings.preTradingChecklist);
    expect(restored.strictPreTradeChecklist).toBe(true);
    expect(restored.marketDataConfig?.provider).toBe('OANDA');
    expect(restored.marketDataConfig?.oandaAccountId).toBe('001-004-9999');
    expect(restored.marketDataConfig?.apiKey).toBe('');
    expect(restored.webhookConfig?.defaultWebhookUrl).toBe('https://hooks.example.com/signals');
    expect(restored.webhookConfig?.secretToken).toBe('');
    expect(restored.newsFeeds).toEqual(richSettings.newsFeeds);
    expect(restored.allowedAiHosts).toEqual(['api.together.xyz']);

    const strategy: CustomStrategy & { updatedAt: number } = {
      id: 'strat-custom-cloud-1',
      name: 'NY Liquidity Sweep',
      category: 'ICT / SMC',
      description: 'Wait for NY open sweep then MSS',
      preferredTimeframes: ['5m', '1m'],
      minTargetRR: 2.5,
      rules: [{ id: 'r1', label: 'Sweep confirmed', isRequired: true }],
      createdAt: 1760000000000,
      updatedAt: 1765000000000,
    };
    const dbStrat = strategyToDbRecord(strategy, 'user-1');
    expect(dbRecordToStrategy(JSON.parse(JSON.stringify(dbStrat)))).toEqual(strategy);
  });

  it('pushes newer offline settings, created accounts, and strategies automatically upon cloud login', async () => {
    const newerLocalTs = 1770000000000;
    const olderCloudTs = 1760000000000;

    localStorage.setItem(
      'odin_trading_settings_v1',
      JSON.stringify({
        ...DEFAULT_USER_SETTINGS,
        username: 'Offline Edited User',
        strictPreTradeChecklist: true,
        preTradingChecklist: [{ id: 'pt-x', label: 'Custom Rule', required: true }],
      })
    );
    localStorage.setItem('odin_trading_settings_updated_at_v1', String(newerLocalTs));

    const localAcc: TradingAccount = {
      id: 'acc-offline-created',
      name: 'Offline Live Account',
      type: 'LIVE',
      initialBalance: 75000,
      currentBalance: 75000,
      currency: 'USD',
      transactions: [],
      createdAt: newerLocalTs,
      updatedAt: newerLocalTs,
    };
    localStorage.setItem('odin_trading_accounts_v2', JSON.stringify([localAcc]));

    const localStrat: CustomStrategy & { updatedAt: number } = {
      id: 'strat-offline-1',
      name: 'London Breakout Offline',
      category: 'Breakout / Momentum',
      description: 'Synced on login',
      preferredTimeframes: ['15m'],
      minTargetRR: 2.0,
      rules: [],
      createdAt: newerLocalTs,
      updatedAt: newerLocalTs,
    };
    localStorage.setItem('odin_trading_strategies_v2', JSON.stringify([localStrat]));

    mockSupabaseState.signedIn = true;
    mockSupabaseState.cloudSettingsRow = {
      ...settingsToDbRecord(DEFAULT_USER_SETTINGS, mockSupabaseState.userId, olderCloudTs),
      username: 'Stale Cloud Name',
    };

    let ctx!: ReturnType<typeof useTrading>;
    render(
      <TradingProvider>
        <Harness onCtx={(c) => { ctx = c; }} />
      </TradingProvider>
    );

    await waitFor(() => {
      expect(mockSupabaseState.upsertedSettings.length).toBeGreaterThan(0);
      expect(mockSupabaseState.upsertedAccounts.some((a) => a.id === 'acc-offline-created')).toBe(true);
      expect(mockSupabaseState.upsertedStrategies.some((s) => s.id === 'strat-offline-1')).toBe(true);
    });

    // Newer local settings MUST NOT be overwritten by older cloud row
    expect(ctx.settings.username).toBe('Offline Edited User');
    expect(ctx.settings.strictPreTradeChecklist).toBe(true);
    expect(mockSupabaseState.upsertedSettings[0].username).toBe('Offline Edited User');
  });

  it('retries user_settings upsert without preferences_meta when Supabase returns PGRST204 schema cache error', async () => {
    mockSupabaseState.signedIn = true;
    mockSupabaseState.rejectPreferencesMeta = true;

    let ctx!: ReturnType<typeof useTrading>;
    render(
      <TradingProvider>
        <Harness onCtx={(c) => { ctx = c; }} />
      </TradingProvider>
    );

    await waitFor(() => expect(ctx?.user?.id).toBe(mockSupabaseState.userId));

    act(() => {
      ctx.updateSettings({
        username: 'Legacy Schema User',
        strictPreTradeChecklist: true,
        notificationPreferences: {
          enabled: true,
          browserPush: false,
          soundChime: false,
          categories: {
            tradeMilestones: true,
            killZone: true,
            newsBlackout: true,
            riskLimits: true,
            priceAlerts: true,
            coachTilt: true,
          },
        },
      });
    });

    await waitFor(() => {
      expect(mockSupabaseState.upsertedSettings.length).toBeGreaterThan(0);
    });

    const latest = mockSupabaseState.upsertedSettings[mockSupabaseState.upsertedSettings.length - 1];
    expect(latest.username).toBe('Legacy Schema User');
    expect('preferences_meta' in latest).toBe(false);
    expect(ctx.cloudSyncError).toBeNull();
    // Extended preferences remain safely preserved locally
    expect(ctx.settings.strictPreTradeChecklist).toBe(true);
    expect(ctx.settings.notificationPreferences?.soundChime).toBe(false);
  });
});
