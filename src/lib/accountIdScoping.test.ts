import test from 'node:test';
import assert from 'node:assert/strict';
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

test('identifies shared starter account IDs accurately', () => {
  assert.equal(isSharedStarterAccountId('acc-demo-primary'), true);
  assert.equal(isSharedStarterAccountId('acc-live-primary'), true);
  assert.equal(isSharedStarterAccountId('acc-prop-ftmo-100k'), true);
  assert.equal(isSharedStarterAccountId('acc-demo-primary--u-abc123456789'), false);
  assert.equal(isSharedStarterAccountId('custom-acc-1'), false);
});

test('builds deterministic idempotent user-scoped account IDs', () => {
  const once = buildUserScopedAccountId('acc-demo-primary', 'User-UUID-9988-7766');
  const twice = buildUserScopedAccountId(once, 'User-UUID-9988-7766');
  assert.equal(once, 'acc-demo-primary--u-useruuid9988');
  assert.equal(twice, once);

  const otherUser = buildUserScopedAccountId('acc-demo-primary', 'Friend-UUID-1122-3344');
  assert.notEqual(once, otherUser);
});

test('detects Supabase RLS policy errors by code or message', () => {
  assert.equal(isRlsPolicyViolationError({ code: '42501', message: 'permission denied' }), true);
  assert.equal(
    isRlsPolicyViolationError({
      message: 'new row violates row-level security policy (USING expression) for table "trading_accounts"',
    }),
    true
  );
  assert.equal(isRlsPolicyViolationError({ code: 'PGRST116', message: 'No rows found' }), false);
  assert.equal(isRlsPolicyViolationError(null), false);
});

test('preserves existing owner starter IDs without remapping', () => {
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
  assert.equal(result.didRemap, false);
  assert.equal(result.accounts[0].id, 'acc-demo-primary');
  assert.equal(result.activeAccountId, 'acc-demo-primary');
});

test('remaps unowned starter IDs for new users and preserves trade & transaction links', () => {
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
  assert.equal(result.didRemap, true);
  assert.equal(result.accounts[0].id, expectedId);
  assert.equal(result.accounts[0].transactions[0].accountId, expectedId);
  assert.equal(result.activeAccountId, expectedId);
  assert.equal(result.trades[0].accountId, expectedId);
  assert.equal(result.trades[1].accountId, expectedId);
  assert.equal(result.trades[2].accountId, 'other-acc');
});

test('tutorial auto-show respects missing, completed, and older versions', () => {
  assert.equal(shouldAutoShowTutorial(null, TUTORIAL_VERSION), true);
  assert.equal(shouldAutoShowTutorial({ version: 0, completedAt: 123 }, 1), true);
  assert.equal(shouldAutoShowTutorial({ version: 1, completedAt: 123 }, 1), false);
  assert.equal(shouldAutoShowTutorial({ version: 1, completedAt: 123, skipped: true }, 1), false);
});

test('defaults are strategy-neutral while ICT/SMC remains available as a preset', () => {
  assert.equal(DEFAULT_USER_SETTINGS.title, 'Systematic Trader');
  assert.equal(DEFAULT_TRADE_PLAN.planTitle, GENERAL_TRADE_PLAN_PRESET.planTitle);
  assert.equal(/ICT|SMC/i.test(DEFAULT_TRADE_PLAN.planTitle), false);
  assert.equal(/ICT|SMC/i.test(DEFAULT_TRADE_PLAN.thesis), false);

  const ictPreset = TRADE_PLAN_PRESETS.find((p) => p.id === 'ict_smc');
  assert.ok(ictPreset, 'ICT / SMC preset must remain available');

  assert.equal(INITIAL_STRATEGIES[0].id, 'strat-general');
  assert.equal(INITIAL_STRATEGIES[0].isDefault, true);
  const ictStrat = INITIAL_STRATEGIES.find((s) => s.id === 'strat-ict-smc');
  assert.ok(ictStrat, 'strat-ict-smc must remain in strategy presets');
  assert.equal(ictStrat.isDefault, false);

  for (const acc of INITIAL_ACCOUNTS) {
    assert.equal(acc.strategyId, 'strat-general');
  }
});
