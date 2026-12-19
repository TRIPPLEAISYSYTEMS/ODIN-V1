import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LAST_AUTH_USER_STORAGE_KEY,
  buildUserScopedTradeId,
  clearUserLocalStorageKeys,
  isForeignScopedTradeId,
  scopeBackupImportForUser,
  shouldPurgeLocalStateOnUserLogin,
} from '../src/lib/userSessionIsolation.ts';
import type { Trade, TradingAccount } from '../src/types/trade.ts';

function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('userSessionIsolation pure helpers (node:test)', () => {
  it('purges local state only when switching between two distinct authenticated users', () => {
    assert.equal(shouldPurgeLocalStateOnUserLogin(null, 'user-a'), false);
    assert.equal(shouldPurgeLocalStateOnUserLogin('', 'user-a'), false);
    assert.equal(shouldPurgeLocalStateOnUserLogin('user-a', 'user-a'), false);
    assert.equal(shouldPurgeLocalStateOnUserLogin('user-a', 'user-b'), true);
    assert.equal(shouldPurgeLocalStateOnUserLogin('user-a', null), false);
  });

  it('clears odin_* and sb-* user keys while preserving consent and tutorial state', () => {
    const storage = createMemoryStorage({
      odin_trades_v1: '[]',
      odin_accounts_v1: '[]',
      'sb-proj-auth-token': 'secret-jwt',
      odin_cookie_consent_v1: '{"analytics":false}',
      odin_tutorial_completed_v1: '1',
      'odin_tutorial_completed_v1:user-a': '1',
      [LAST_AUTH_USER_STORAGE_KEY]: 'user-a',
      unrelated_app_key: 'keep-me',
    });

    const removed = clearUserLocalStorageKeys(storage);
    assert.deepEqual(removed.sort(), ['odin_accounts_v1', 'odin_trades_v1', 'sb-proj-auth-token']);
    assert.equal(storage.getItem('odin_cookie_consent_v1'), '{"analytics":false}');
    assert.equal(storage.getItem('odin_tutorial_completed_v1'), '1');
    assert.equal(storage.getItem('odin_tutorial_completed_v1:user-a'), '1');
    assert.equal(storage.getItem(LAST_AUTH_USER_STORAGE_KEY), 'user-a');
    assert.equal(storage.getItem('unrelated_app_key'), 'keep-me');

    clearUserLocalStorageKeys(storage, { clearLastAuthUser: true });
    assert.equal(storage.getItem(LAST_AUTH_USER_STORAGE_KEY), null);
  });

  it('scopes shared starter & foreign accounts and foreign-scoped trades without colliding on custom user IDs', () => {
    const starterAcc: TradingAccount = {
      id: 'acc-demo-primary',
      name: 'User A Demo',
      type: 'DEMO',
      initialBalance: 50000,
      currentBalance: 50000,
      currency: 'USD',
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
      transactions: [{ id: 'tx-1', accountId: 'acc-demo-primary', type: 'DEPOSIT', amount: 1000, timestamp: 1700000001000 }],
    };
    const foreignAcc: TradingAccount = {
      ...starterAcc,
      id: 'acc-prop-1--u-useraaaa',
      transactions: [],
    };
    const sampleTrades: Trade[] = [
      {
        id: 'tr-100--u-useraaaa',
        accountId: 'acc-prop-1--u-useraaaa',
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
        notes: 'Foreign trade',
        createdAt: 1700000000000,
        updatedAt: 1700000000000,
      },
      {
        id: 'tr-user-imp-1',
        accountId: 'acc-demo-primary',
        isBacktest: false,
        date: '2026-12-10',
        timeUTC: '09:00',
        pair: 'GBP/USD',
        direction: 'SELL',
        htfBias: 'Bearish',
        zone: 'Premium',
        poiType: 'FVG',
        timeframeLTF: '5m',
        timeframeMTF: '15m',
        timeframeHTF: '4h',
        entryPrice: 1.27,
        stopLossPrice: 1.272,
        takeProfitPrice: 1.264,
        riskPercentage: 1,
        accountEquity: 50000,
        riskAmountUSD: 500,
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
        notes: 'Custom ID',
        createdAt: 1700000002000,
        updatedAt: 1700000002000,
      },
    ];

    assert.equal(isForeignScopedTradeId('tr-100--u-useraaaa', 'user-bbbb-2222'), true);
    assert.equal(isForeignScopedTradeId('tr-user-imp-1', 'user-bbbb-2222'), false);

    const scoped = scopeBackupImportForUser({
      trades: sampleTrades,
      accounts: [starterAcc, foreignAcc],
      userId: 'user-bbbb-2222',
    });

    assert.notEqual(scoped.accounts?.[0].id, 'acc-demo-primary');
    assert.notEqual(scoped.accounts?.[1].id, 'acc-prop-1--u-useraaaa');
    assert.equal(scoped.accounts?.[0].transactions?.[0].accountId, scoped.accounts?.[0].id);
    assert.equal(scoped.trades[0].id, buildUserScopedTradeId('tr-100--u-useraaaa', 'user-bbbb-2222'));
    assert.equal(scoped.trades[0].accountId, scoped.accounts?.[1].id);
    // Custom ID preserved on normal pass, remapped to user scope on RLS fallback
    assert.equal(scoped.trades[1].id, 'tr-user-imp-1');
    assert.equal(scoped.trades[1].accountId, scoped.accounts?.[0].id);

    const forced = scopeBackupImportForUser({
      trades: sampleTrades,
      accounts: [starterAcc, foreignAcc],
      userId: 'user-bbbb-2222',
      forceScopeAllTrades: true,
    });
    assert.equal(forced.trades[1].id, buildUserScopedTradeId('tr-user-imp-1', 'user-bbbb-2222'));
  });
});
