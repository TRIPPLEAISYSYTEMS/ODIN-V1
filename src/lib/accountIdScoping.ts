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
 * Detects whether an account ID was already scoped to a DIFFERENT user (`--u-<otherPrefix>`).
 * Prevents cross-user RLS collisions when two accounts share the same browser localStorage.
 */
export function isForeignScopedAccountId(accountId: string, userId: string): boolean {
  const raw = String(accountId || '').trim();
  const match = raw.match(/--u-([a-z0-9]+)/i);
  if (!match) return false;
  const currentScope = sanitizeUserScopePrefix(userId);
  return match[1].toLowerCase() !== currentScope;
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

/**
 * Generates a guaranteed-different user-scoped account ID after an actual RLS collision
 * on an already-scoped or custom ID (ensuring a retry never sends the exact same colliding key).
 */
export function buildUniqueFallbackAccountId(accountId: string, userId: string, salt?: string): string {
  const scope = sanitizeUserScopePrefix(userId);
  const base = String(accountId || 'acc')
    .trim()
    .replace(/(--u-[a-z0-9]+|--r-[a-z0-9]+)+$/i, '') || 'acc';
  const uniqueSalt = (
    salt ||
    `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  )
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 10);
  return `${base}--u-${scope}--r-${uniqueSalt}`;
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
 * Remaps any local shared starter account IDs (or foreign user-scoped IDs) that are NOT
 * already owned by `userId` in cloud to user-scoped IDs, preserving trade and transaction links.
 * When `forceUniqueOnCollision` is true, forced IDs always receive a brand-new unique ID
 * even if they already carry the current user's `--u-` suffix.
 */
export function remapSharedStarterAccountsForUser(params: {
  accounts: TradingAccount[];
  trades: Trade[];
  activeAccountId: string;
  userId: string;
  ownedCloudAccountIds: ReadonlySet<string>;
  forceAccountIds?: ReadonlySet<string>;
  forceUniqueOnCollision?: boolean;
  collisionSalt?: string;
}): AccountScopeRemapResult {
  const {
    accounts,
    trades,
    activeAccountId,
    userId,
    ownedCloudAccountIds,
    forceAccountIds,
    forceUniqueOnCollision = false,
    collisionSalt,
  } = params;
  const idMap: Record<string, string> = {};

  for (let i = 0; i < accounts.length; i++) {
    const acc = accounts[i];
    const isForced = Boolean(forceAccountIds && forceAccountIds.has(acc.id));
    const isUnownedStarter = isSharedStarterAccountId(acc.id) && !ownedCloudAccountIds.has(acc.id);
    const isUnownedForeign = isForeignScopedAccountId(acc.id, userId) && !ownedCloudAccountIds.has(acc.id);

    if (isForced || isUnownedStarter || isUnownedForeign) {
      let scopedId = buildUserScopedAccountId(acc.id, userId);
      if (isForced && (forceUniqueOnCollision || scopedId === acc.id)) {
        const salt = collisionSalt ? `${collisionSalt}${i}` : undefined;
        scopedId = buildUniqueFallbackAccountId(acc.id, userId, salt);
      }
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
