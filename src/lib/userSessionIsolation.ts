import {
  buildUserScopedAccountId,
  isForeignScopedAccountId,
  isSharedStarterAccountId,
  sanitizeUserScopePrefix,
} from './accountIdScoping';
import type { CustomStrategy, Trade, TradingAccount } from '../types/trade';
import { KEEP_LOGGED_IN_STORAGE_KEY } from './authSessionPrefs';

export const LAST_AUTH_USER_STORAGE_KEY = 'odin_last_auth_user_id_v1';
export const USER_SESSION_RESET_EVENT = 'odin:user-session-reset';

const PRESERVED_KEY_EXACT = new Set<string>([
  'odin_cookie_consent_v1',
  'odin_tutorial_completed_v1',
  KEEP_LOGGED_IN_STORAGE_KEY,
]);
const PRESERVED_KEY_PREFIXES = ['odin_tutorial_completed_v1:'];

function getStorageSafe(storage?: Storage | null): Storage | null {
  if (storage !== undefined) return storage;
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  if (typeof globalThis !== 'undefined' && (globalThis as any).localStorage) {
    return (globalThis as any).localStorage as Storage;
  }
  return null;
}

/**
 * Determines whether local browser state belongs to a different previously signed-in user
 * and must be wiped before hydrating/merging the incoming user's cloud data.
 *
 * Returns false when `lastUserId` is empty so anonymous offline-to-cloud migration
 * on a user's first sign-in remains preserved.
 */
export function shouldPurgeLocalStateOnUserLogin(
  lastUserId: string | null | undefined,
  nextUserId: string | null | undefined
): boolean {
  const prev = typeof lastUserId === 'string' ? lastUserId.trim() : '';
  const next = typeof nextUserId === 'string' ? nextUserId.trim() : '';
  return Boolean(prev && next && prev !== next);
}

export function readLastAuthUserId(storage?: Storage | null): string | null {
  const store = getStorageSafe(storage);
  if (!store) return null;
  try {
    const val = store.getItem(LAST_AUTH_USER_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export function writeLastAuthUserId(userId: string, storage?: Storage | null): void {
  const store = getStorageSafe(storage);
  const clean = String(userId || '').trim();
  if (!store || !clean) return;
  try {
    store.setItem(LAST_AUTH_USER_STORAGE_KEY, clean);
  } catch {}
}

export function clearLastAuthUserId(storage?: Storage | null): void {
  const store = getStorageSafe(storage);
  if (!store) return;
  try {
    store.removeItem(LAST_AUTH_USER_STORAGE_KEY);
  } catch {}
}

export function isPreservedBrowserStorageKey(key: string, options?: { clearLastAuthUser?: boolean }): boolean {
  if (key === LAST_AUTH_USER_STORAGE_KEY) {
    return !options?.clearLastAuthUser;
  }
  if (PRESERVED_KEY_EXACT.has(key)) return true;
  return PRESERVED_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/**
 * Removes user-scoped `odin_*` and `sb-*` keys from localStorage while preserving
 * browser-level consent/onboarding flags and (optionally) `odin_last_auth_user_id_v1`.
 */
export function clearUserLocalStorageKeys(
  storage?: Storage | null,
  options?: { clearLastAuthUser?: boolean }
): string[] {
  const store = getStorageSafe(storage);
  if (!store) return [];

  const keysToRemove: string[] = [];
  try {
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (!key) continue;
      if (isPreservedBrowserStorageKey(key, options)) continue;
      if (key.startsWith('odin_') || key.startsWith('sb-')) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      store.removeItem(key);
    }
  } catch {}

  return keysToRemove;
}

export function isForeignScopedTradeId(tradeId: string, userId: string): boolean {
  return isForeignScopedAccountId(tradeId, userId);
}

export function buildUserScopedTradeId(tradeId: string, userId: string): string {
  const scope = sanitizeUserScopePrefix(userId);
  const raw = String(tradeId || 'tr').trim();
  const base = raw.replace(/--u-[a-z0-9]+/gi, '') || 'tr';
  return `${base}--u-${scope}`;
}

/**
 * Scopes imported backup accounts and foreign-scoped trades for `userId` so
 * importing a backup exported by another user (or containing shared starter IDs)
 * does not collide on global primary keys or cause Postgres RLS errors.
 */
export function scopeBackupImportForUser(params: {
  trades: Trade[];
  accounts?: TradingAccount[];
  strategies?: CustomStrategy[];
  userId?: string | null;
  existingAccountIds?: ReadonlySet<string>;
  forceScopeAllTrades?: boolean;
}): {
  trades: Trade[];
  accounts?: TradingAccount[];
  strategies?: CustomStrategy[];
  accountIdMap: Record<string, string>;
  tradeIdMap: Record<string, string>;
} {
  const userId = typeof params.userId === 'string' ? params.userId.trim() : '';
  if (!userId) {
    return {
      trades: params.trades,
      accounts: params.accounts,
      strategies: params.strategies,
      accountIdMap: {},
      tradeIdMap: {},
    };
  }

  const existingAccIds = params.existingAccountIds || new Set<string>();
  const accountIdMap: Record<string, string> = {};
  const tradeIdMap: Record<string, string> = {};

  const nextAccounts = params.accounts?.map((acc) => {
    const needsScope =
      !existingAccIds.has(acc.id) &&
      (isSharedStarterAccountId(acc.id) || isForeignScopedAccountId(acc.id, userId));
    if (!needsScope) return acc;

    const scopedId = buildUserScopedAccountId(acc.id.replace(/--u-[a-z0-9]+/gi, ''), userId);
    if (scopedId !== acc.id) {
      accountIdMap[acc.id] = scopedId;
    }
    return {
      ...acc,
      id: scopedId,
      transactions: Array.isArray(acc.transactions)
        ? acc.transactions.map((tx) => ({ ...tx, accountId: scopedId }))
        : [],
    };
  });

  const nextTrades = params.trades.map((trade) => {
    let nextId = trade.id;
    if (params.forceScopeAllTrades || isForeignScopedTradeId(trade.id, userId)) {
      const candidate = buildUserScopedTradeId(trade.id, userId);
      if (candidate !== trade.id) {
        tradeIdMap[trade.id] = candidate;
        nextId = candidate;
      }
    }

    let nextAccountId = trade.accountId;
    if (nextAccountId && accountIdMap[nextAccountId]) {
      nextAccountId = accountIdMap[nextAccountId];
    } else if (nextAccountId && !existingAccIds.has(nextAccountId)) {
      if (isSharedStarterAccountId(nextAccountId) || isForeignScopedAccountId(nextAccountId, userId)) {
        const mappedAcc = buildUserScopedAccountId(nextAccountId.replace(/--u-[a-z0-9]+/gi, ''), userId);
        accountIdMap[nextAccountId] = mappedAcc;
        nextAccountId = mappedAcc;
      }
    }

    if (nextId === trade.id && nextAccountId === trade.accountId) {
      return trade;
    }
    return {
      ...trade,
      id: nextId,
      ...(nextAccountId !== undefined ? { accountId: nextAccountId } : {}),
    };
  });

  return {
    trades: nextTrades,
    accounts: nextAccounts,
    strategies: params.strategies,
    accountIdMap,
    tradeIdMap,
  };
}
