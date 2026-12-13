// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import { TradingProvider, useTrading } from '../../context/TradingContext';
import type { Trade } from '../../types/trade';

const { mockSupabaseState } = vi.hoisted(() => ({
  mockSupabaseState: {
    cloudTrades: [] as any[],
    tradesSelectError: null as any,
    settingsUpsertError: null as any,
    lastSettingsUpsertPayload: null as any,
  },
}));

vi.mock('../supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { user: { id: 'user-cloud-1' } } },
      }),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    },
    from: vi.fn((table: string) => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn(async () => {
            if (table === 'trades') {
              return { data: mockSupabaseState.cloudTrades, error: mockSupabaseState.tradesSelectError };
            }
            return { data: [], error: null };
          }),
          single: vi.fn(async () => ({ data: null, error: null })),
        })),
      })),
      upsert: vi.fn(async (payload: any) => {
        if (table === 'user_settings') {
          mockSupabaseState.lastSettingsUpsertPayload = payload;
          return { error: mockSupabaseState.settingsUpsertError };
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
}));

const TestHarness: React.FC<{ onContext: (ctx: ReturnType<typeof useTrading>) => void }> = ({ onContext }) => {
  const ctx = useTrading();
  onContext(ctx);
  return null;
};

describe('Phase 5: TradingContext LWW Merge & Visible Sync Error', () => {
  beforeEach(() => {
    localStorage.clear();
    mockSupabaseState.cloudTrades = [];
    mockSupabaseState.tradesSelectError = null;
    mockSupabaseState.settingsUpsertError = null;
    mockSupabaseState.lastSettingsUpsertPayload = null;
  });

  it('C3 Merge by updatedAt: keeps local-only trades, keeps newer local edits, preserves cloud non-demo accountId', async () => {
    const localOnly: Trade = {
      id: 'tr-user-local-only',
      accountId: 'acc-prop-99',
      isBacktest: false,
      date: '2026-11-15',
      timeUTC: '08:00',
      pair: 'EUR/USD',
      direction: 'BUY',
      htfBias: 'Bullish',
      zone: 'Discount',
      poiType: 'Order Block',
      timeframeLTF: '5m',
      timeframeMTF: '15m',
      timeframeHTF: '4h',
      entryPrice: 1.1,
      stopLossPrice: 1.098,
      takeProfitPrice: 1.106,
      riskPercentage: 1,
      accountEquity: 100000,
      riskAmountUSD: 1000,
      projectedRR: 3,
      status: 'OPEN',
      rules: {
        notRangingAlignedHTF: true, validPOI: true, volumeAndZoneConfirmation: true,
        liquiditySweep: true, mssConfirmed: true, inKillZone: true, noNewsBlackout: true,
        minRRMet: true, fixedRiskSizing: true, heldPerPlan: true,
      },
      ruleComplianceScore: 10,
      screenshots: [],
      mindset: 'Calm & Objective',
      notes: 'Local only unsynced',
      createdAt: 1700000000000,
      updatedAt: 1700000500000,
    };

    const localEdited: Trade = {
      ...localOnly,
      id: 'tr-user-shared',
      notes: 'Newer local note wins',
      updatedAt: 1700000900000,
    };

    localStorage.setItem('odin_trading_system_trades_v10', JSON.stringify([localOnly, localEdited]));

    mockSupabaseState.cloudTrades = [
      {
        id: 'tr-user-shared',
        account_id: 'acc-prop-99',
        is_backtest: false,
        date: '2026-11-15',
        time_utc: '08:00',
        session: 'London Kill Zone',
        pair: 'EUR/USD',
        direction: 'BUY',
        htf_bias: 'Bullish',
        zone: 'Discount',
        poi_type: 'Order Block',
        timeframe_ltf: '5m',
        timeframe_mtf: '15m',
        timeframe_htf: '4h',
        entry_price: 1.1,
        stop_loss_price: 1.098,
        take_profit_price: 1.106,
        risk_percentage: 1,
        risk_amount_usd: 1000,
        projected_rr: 3,
        status: 'OPEN',
        confluence_rules: {},
        rule_compliance_score: 10,
        updated_at: new Date(1700000100000).toISOString(),
        created_at: new Date(1700000000000).toISOString(),
      },
      {
        id: 'tr-user-cloud-only',
        account_id: 'acc-prop-99',
        is_backtest: false,
        date: '2026-11-14',
        time_utc: '13:00',
        session: 'New York Kill Zone',
        pair: 'GBP/USD',
        direction: 'SELL',
        htf_bias: 'Bearish',
        zone: 'Premium',
        poi_type: 'Liquidity Pool',
        timeframe_ltf: '5m',
        timeframe_mtf: '15m',
        timeframe_htf: '4h',
        entry_price: 1.28,
        stop_loss_price: 1.282,
        take_profit_price: 1.274,
        risk_percentage: 1,
        risk_amount_usd: 1000,
        projected_rr: 3,
        status: 'WIN',
        confluence_rules: {},
        rule_compliance_score: 10,
        updated_at: new Date(1700000200000).toISOString(),
        created_at: new Date(1700000000000).toISOString(),
      },
    ];

    let latestCtx!: ReturnType<typeof useTrading>;
    render(
      <TradingProvider>
        <TestHarness onContext={(c) => { latestCtx = c; }} />
      </TradingProvider>
    );

    await waitFor(() => expect(latestCtx.trades.some((t) => t.id === 'tr-user-cloud-only')).toBe(true));

    // Must preserve local-only trade (merge, NOT overwrite!)
    expect(latestCtx.trades.some((t) => t.id === 'tr-user-local-only')).toBe(true);
    // Must keep newer local edit over older cloud row
    const shared = latestCtx.trades.find((t) => t.id === 'tr-user-shared');
    expect(shared?.notes).toBe('Newer local note wins');
    // Must keep cloud trade's non-demo accountId
    const cloudOnly = latestCtx.trades.find((t) => t.id === 'tr-user-cloud-only');
    expect(cloudOnly?.accountId).toBe('acc-prop-99');
  });

  it('C1-C3 Surfaces cloud sync failure to the user via context state and visible alert banner', async () => {
    mockSupabaseState.tradesSelectError = { message: 'column "default_risk_percent" does not exist' };
    mockSupabaseState.settingsUpsertError = { message: 'settings sync rejected by database' };

    let latestCtx!: ReturnType<typeof useTrading>;
    render(
      <TradingProvider>
        <TestHarness onContext={(c) => { latestCtx = c; }} />
      </TradingProvider>
    );

    await waitFor(() => expect(latestCtx.user?.id).toBe('user-cloud-1'));
    await waitFor(() => {
      const alertEl = screen.queryByRole('alert');
      expect(alertEl).not.toBeNull();
    });

    expect((latestCtx as any).cloudSyncError).toMatch(/default_risk_percent|sync/i);

    act(() => {
      latestCtx.updateSettings({ maxDailyLosses: 2 });
    });

    await waitFor(() => {
      expect((latestCtx as any).cloudSyncError).toMatch(/settings sync rejected/i);
    });
  });
});
