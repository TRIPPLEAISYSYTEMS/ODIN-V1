import type { Trade, TradingAccount } from '../types/trade';

export const SHARED_STARTER_ACCOUNT_IDS: ReadonlySet<string> = new Set([
  'acc-demo-primary',
  'acc-live-primary',
  'acc-prop-ftmo-100k',
]);

export function sanitizeUserScopePrefix(userId: string): string {
  const clean = String(userId || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return clean.slice(0, 12) || 'user';
}

export function isSharedStarterAccountId(accountId: string): boolean {
  return SHARED_STARTER_ACCOUNT_IDS.has(String(accountId || '').trim());
}

/**
 * Generates a deterministic user-scoped account ID so multiple users
 * sharing starter templates never collide on the global `trading_accounts.id` primary key.
 */
export function buildUserScopedAccountId(accountId: string, userId: string): string {
  const scope = sanitizeUserScopePrefix(userId);
  const raw = String(accountId || 'acc').trim();
  const suffix = `--u-${scope}`;
  if (raw.endsWith(suffix)) return raw;
  return `${raw}${suffix}`;
}

export function isRlsPolicyViolationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string; details?: string };
  if (e.code === '42501') return true;
  const msg = `${e.message || ''} ${e.details || ''}`.toLowerCase();
  return msg.includes('row-level security policy') || msg.includes('violates row-level security');
}

export interface AccountScopeRemapResult {
  accounts: TradingAccount[];
  trades: Trade[];
  activeAccountId: string;
  idMap: Record<string, string>;
  didRemap: boolean;
}

/**
 * Remaps any local shared starter account IDs that are NOT already owned by `userId` in cloud
 * to deterministic user-scoped IDs, preserving trade and transaction linkages.
 */
export function remapSharedStarterAccountsForUser(params: {
  accounts: TradingAccount[];
  trades: Trade[];
  activeAccountId: string;
  userId: string;
  ownedCloudAccountIds: ReadonlySet<string>;
  forceAccountIds?: ReadonlySet<string>;
}): AccountScopeRemapResult {
  const { accounts, trades, activeAccountId, userId, ownedCloudAccountIds, forceAccountIds } = params;
  const idMap: Record<string, string> = {};

  for (const acc of accounts) {
    const isForced = Boolean(forceAccountIds && forceAccountIds.has(acc.id));
    if (isForced || (isSharedStarterAccountId(acc.id) && !ownedCloudAccountIds.has(acc.id))) {
      const scopedId = buildUserScopedAccountId(acc.id, userId);
      if (scopedId !== acc.id) {
        idMap[acc.id] = scopedId;
      }
    }
  }

  const didRemap = Object.keys(idMap).length > 0;
  if (!didRemap) {
    return { accounts, trades, activeAccountId, idMap, didRemap: false };
  }

  const nextAccounts = accounts.map((acc) => {
    const mappedId = idMap[acc.id];
    if (!mappedId) return acc;
    return {
      ...acc,
      id: mappedId,
      transactions: Array.isArray(acc.transactions)
        ? acc.transactions.map((tx) => ({ ...tx, accountId: mappedId }))
        : [],
    };
  });

  const demoMappedId = idMap['acc-demo-primary'];
  const nextTrades = trades.map((t) => {
    if (t.accountId && idMap[t.accountId]) {
      return { ...t, accountId: idMap[t.accountId] };
    }
    if (!t.accountId && demoMappedId) {
      return { ...t, accountId: demoMappedId };
    }
    return t;
  });

  const nextActiveAccountId = idMap[activeAccountId] || activeAccountId;

  return {
    accounts: nextAccounts,
    trades: nextTrades,
    activeAccountId: nextActiveAccountId,
    idMap,
    didRemap: true,
  };
}
