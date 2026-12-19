import { describe, expect, it } from 'vitest';
import {
  buildUserScopedAccountId,
  isRlsPolicyViolationError,
  isSharedStarterAccountId,
  remapSharedStarterAccountsForUser,
} from './accountIdScoping';
import { shouldAutoShowTutorial, TUTORIAL_VERSION } from './tutorialState';
import { GENERAL_TRADE_PLAN_PRESET, TRADE_PLAN_PRESETS } from '../data/tradePlanPresets';
import { INITIAL_STRATEGIES } from '../data/initialStrategies';
import { INITIAL_ACCOUNTS } from '../data/initialAccounts';
import { DEFAULT_TRADE_PLAN, DEFAULT_USER_SETTINGS } from '../types/trade';
import type { Trade, TradingAccount } from '../types/trade';

describe('accountIdScoping, tutorialState, and strategy-neutral defaults', () => {
  it('identifies shared starter account IDs accurately', () => {
    expect(isSharedStarterAccountId('acc-demo-primary')).toBe(true);
    expect(isSharedStarterAccountId('acc-live-primary')).toBe(true);
    expect(isSharedStarterAccountId('acc-prop-ftmo-100k')).toBe(true);
    expect(isSharedStarterAccountId('acc-demo-primary--u-abc123456789')).toBe(false);
    expect(isSharedStarterAccountId('custom-acc-1')).toBe(false);
  });

  it('builds deterministic idempotent user-scoped account IDs', () => {
    const once = buildUserScopedAccountId('acc-demo-primary', 'User-UUID-9988-7766');
    const twice = buildUserScopedAccountId(once, 'User-UUID-9988-7766');
    expect(once).toBe('acc-demo-primary--u-useruuid9988');
    expect(twice).toBe(once);

    const otherUser = buildUserScopedAccountId('acc-demo-primary', 'Friend-UUID-1122-3344');
    expect(once).not.toBe(otherUser);
  });

  it('detects Supabase RLS policy errors by code or message', () => {
    expect(isRlsPolicyViolationError({ code: '42501', message: 'permission denied' })).toBe(true);
    expect(
      isRlsPolicyViolationError({
        message: 'new row violates row-level security policy (USING expression) for table "trading_accounts"',
      })
    ).toBe(true);
    expect(isRlsPolicyViolationError({ code: 'PGRST116', message: 'No rows found' })).toBe(false);
    expect(isRlsPolicyViolationError(null)).toBe(false);
  });

  it('preserves existing owner starter IDs without remapping', () => {
    const accounts: TradingAccount[] = [
      {
        id: 'acc-demo-primary',
        name: 'Demo',
        type: 'DEMO',
        initialBalance: 50000,
        currentBalance: 50000,
        currency: 'USD',
        transactions: [],
        createdAt: 1,
        updatedAt: 2,
      },
    ];
    const result = remapSharedStarterAccountsForUser({
      accounts,
      trades: [],
      activeAccountId: 'acc-demo-primary',
      userId: 'owner-123456',
      ownedCloudAccountIds: new Set(['acc-demo-primary']),
    });
    expect(result.didRemap).toBe(false);
    expect(result.accounts[0].id).toBe('acc-demo-primary');
    expect(result.activeAccountId).toBe('acc-demo-primary');
  });

  it('remaps unowned starter IDs for new users and preserves trade & transaction links', () => {
    const accounts: TradingAccount[] = [
      {
        id: 'acc-demo-primary',
        name: 'Demo',
        type: 'DEMO',
        initialBalance: 50000,
        currentBalance: 50500,
        currency: 'USD',
        transactions: [
          { id: 'tx-1', accountId: 'acc-demo-primary', type: 'DEPOSIT', amount: 500, timestamp: 10 },
        ],
        createdAt: 1,
        updatedAt: 2,
      },
    ];
    const trades = [
      { id: 't-1', accountId: 'acc-demo-primary' } as Trade,
      { id: 't-2', accountId: undefined } as unknown as Trade,
      { id: 't-3', accountId: 'other-acc' } as Trade,
    ];
    const result = remapSharedStarterAccountsForUser({
      accounts,
      trades,
      activeAccountId: 'acc-demo-primary',
      userId: 'friend-uuid-aaaa',
      ownedCloudAccountIds: new Set(),
    });
    const expectedId = buildUserScopedAccountId('acc-demo-primary', 'friend-uuid-aaaa');
    expect(result.didRemap).toBe(true);
    expect(result.accounts[0].id).toBe(expectedId);
    expect(result.accounts[0].transactions[0].accountId).toBe(expectedId);
    expect(result.activeAccountId).toBe(expectedId);
    expect(result.trades[0].accountId).toBe(expectedId);
    expect(result.trades[1].accountId).toBe(expectedId);
    expect(result.trades[2].accountId).toBe('other-acc');
  });

  it('tutorial auto-show respects missing, completed, and older versions', () => {
    expect(shouldAutoShowTutorial(null, TUTORIAL_VERSION)).toBe(true);
    expect(shouldAutoShowTutorial({ version: 0, completedAt: 123 }, 1)).toBe(true);
    expect(shouldAutoShowTutorial({ version: 1, completedAt: 123 }, 1)).toBe(false);
    expect(shouldAutoShowTutorial({ version: 1, completedAt: 123, skipped: true }, 1)).toBe(false);
  });

  it('defaults are strategy-neutral while ICT/SMC remains available as a preset', () => {
    expect(DEFAULT_USER_SETTINGS.title).toBe('Systematic Trader');
    expect(DEFAULT_TRADE_PLAN.planTitle).toBe(GENERAL_TRADE_PLAN_PRESET.planTitle);
    expect(/ICT|SMC/i.test(DEFAULT_TRADE_PLAN.planTitle)).toBe(false);
    expect(/ICT|SMC/i.test(DEFAULT_TRADE_PLAN.thesis)).toBe(false);

    const ictPreset = TRADE_PLAN_PRESETS.find((p) => p.id === 'ict_smc');
    expect(ictPreset).toBeTruthy();

    expect(INITIAL_STRATEGIES[0].id).toBe('strat-general');
    expect(INITIAL_STRATEGIES[0].isDefault).toBe(true);
    const ictStrat = INITIAL_STRATEGIES.find((s) => s.id === 'strat-ict-smc');
    expect(ictStrat).toBeTruthy();
    expect(ictStrat?.isDefault).toBe(false);

    for (const acc of INITIAL_ACCOUNTS) {
      expect(acc.strategyId).toBe('strat-general');
    }
  });

  it('remaps foreign user-scoped account IDs and mints unique fallback IDs on forced collisions', () => {
    const friendId = 'friend-uuid-aaaa';
    const otherAccId = 'acc-demo-primary--u-owner999999';
    const sameUserAccId = buildUserScopedAccountId('acc-demo-primary', friendId);

    const accounts: TradingAccount[] = [
      {
        id: otherAccId,
        name: 'Other User Demo',
        type: 'DEMO',
        initialBalance: 50000,
        currentBalance: 50000,
        currency: 'USD',
        transactions: [],
        createdAt: 1,
        updatedAt: 2,
      },
      {
        id: sameUserAccId,
        name: 'Colliding Scoped',
        type: 'LIVE',
        initialBalance: 10000,
        currentBalance: 10000,
        currency: 'USD',
        transactions: [],
        createdAt: 1,
        updatedAt: 2,
      },
    ];

    const result = remapSharedStarterAccountsForUser({
      accounts,
      trades: [{ id: 't-1', accountId: sameUserAccId } as Trade],
      activeAccountId: sameUserAccId,
      userId: friendId,
      ownedCloudAccountIds: new Set(),
      forceAccountIds: new Set([sameUserAccId]),
      forceUniqueOnCollision: true,
      collisionSalt: 'abc123',
    });

    expect(result.didRemap).toBe(true);
    expect(result.idMap[otherAccId]).toBeTruthy();
    expect(result.idMap[otherAccId]).not.toBe(otherAccId);
    expect(result.idMap[sameUserAccId]).toBeTruthy();
    expect(result.idMap[sameUserAccId]).not.toBe(sameUserAccId);
    expect(result.idMap[sameUserAccId]).toContain('--r-');
    expect(result.trades[0].accountId).toBe(result.idMap[sameUserAccId]);
  });
});
