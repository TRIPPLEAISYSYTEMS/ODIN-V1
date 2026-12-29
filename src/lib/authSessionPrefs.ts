export const KEEP_LOGGED_IN_STORAGE_KEY = 'odin_keep_me_logged_in_v1';

export interface AuthStorageAdapter {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

function getLocalStorageSafe(override?: Storage | null): Storage | null {
  if (override !== undefined) return override;
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  if (typeof globalThis !== 'undefined' && (globalThis as { localStorage?: Storage }).localStorage) {
    return (globalThis as { localStorage: Storage }).localStorage;
  }
  return null;
}

function getSessionStorageSafe(override?: Storage | null): Storage | null {
  if (override !== undefined) return override;
  if (typeof window !== 'undefined' && window.sessionStorage) return window.sessionStorage;
  if (typeof globalThis !== 'undefined' && (globalThis as { sessionStorage?: Storage }).sessionStorage) {
    return (globalThis as { sessionStorage: Storage }).sessionStorage;
  }
  return null;
}

/**
 * Matches Supabase auth session/PKCE token storage keys (including chunked keys like `.0`, `.1`).
 */
export function isSupabaseAuthStorageKey(key: string): boolean {
  return key.startsWith('sb-') && key.includes('-auth-token');
}

/**
 * Reads the device-level "Keep me logged in" preference.
 * Defaults to `true` so closing the app or shutting down a laptop preserves login
 * unless the user explicitly turns persistent login off in Settings or on Sign Up/Sign In.
 */
export function readKeepMeLoggedInPreference(localStore?: Storage | null): boolean {
  const store = getLocalStorageSafe(localStore);
  if (!store) return true;
  try {
    const raw = store.getItem(KEEP_LOGGED_IN_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

function migrateSupabaseAuthKeys(from: Storage | null, to: Storage | null): void {
  if (!from || !to || from === to) return;
  const keysToMove: Array<{ key: string; value: string }> = [];
  try {
    for (let i = 0; i < from.length; i += 1) {
      const key = from.key(i);
      if (!key || !isSupabaseAuthStorageKey(key)) continue;
      const value = from.getItem(key);
      if (value !== null) {
        keysToMove.push({ key, value });
      }
    }
    for (const { key, value } of keysToMove) {
      to.setItem(key, value);
      from.removeItem(key);
    }
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

/**
 * Saves the "Keep me logged in" preference and migrates any active Supabase session
 * tokens between `localStorage` and `sessionStorage` so toggling takes effect immediately
 * without unexpectedly signing out the current session.
 */
export function writeKeepMeLoggedInPreference(
  enabled: boolean,
  options?: {
    migrateExistingTokens?: boolean;
    localStore?: Storage | null;
    sessionStore?: Storage | null;
  }
): void {
  const normalized = Boolean(enabled);
  const localStore = getLocalStorageSafe(options?.localStore);
  const sessionStore = getSessionStorageSafe(options?.sessionStore);

  try {
    localStore?.setItem(KEEP_LOGGED_IN_STORAGE_KEY, normalized ? 'true' : 'false');
  } catch {
    // Ignore storage access errors
  }

  if (options?.migrateExistingTokens === false) return;

  if (normalized) {
    migrateSupabaseAuthKeys(sessionStore, localStore);
  } else {
    migrateSupabaseAuthKeys(localStore, sessionStore);
  }
}

/**
 * Dynamic Supabase auth storage adapter that switches cleanly between:
 * - `localStorage` when persistent login is ON (survives app close & laptop restart)
 * - `sessionStorage` when persistent login is OFF (clears when tab/browser closes)
 */
export function createDynamicAuthStorage(options?: {
  localStore?: Storage | null;
  sessionStore?: Storage | null;
}): AuthStorageAdapter {
  const resolveStores = () => ({
    localStore: getLocalStorageSafe(options?.localStore),
    sessionStore: getSessionStorageSafe(options?.sessionStore),
  });

  return {
    getItem(key: string): string | null {
      const { localStore, sessionStore } = resolveStores();
      const persistent = readKeepMeLoggedInPreference(localStore);
      try {
        if (persistent) {
          const fromLocal = localStore?.getItem(key) ?? null;
          if (fromLocal !== null) return fromLocal;
          return sessionStore?.getItem(key) ?? null;
        }
        return sessionStore?.getItem(key) ?? null;
      } catch {
        return null;
      }
    },
    setItem(key: string, value: string): void {
      const { localStore, sessionStore } = resolveStores();
      const persistent = readKeepMeLoggedInPreference(localStore);
      try {
        if (persistent) {
          localStore?.setItem(key, value);
          sessionStore?.removeItem(key);
        } else {
          sessionStore?.setItem(key, value);
          localStore?.removeItem(key);
        }
      } catch {
        // Ignore storage quota or access errors
      }
    },
    removeItem(key: string): void {
      const { localStore, sessionStore } = resolveStores();
      try {
        localStore?.removeItem(key);
      } catch {}
      try {
        sessionStore?.removeItem(key);
      } catch {}
    },
  };
}
