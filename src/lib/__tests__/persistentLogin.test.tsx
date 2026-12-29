// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  KEEP_LOGGED_IN_STORAGE_KEY,
  createDynamicAuthStorage,
  isSupabaseAuthStorageKey,
  readKeepMeLoggedInPreference,
  writeKeepMeLoggedInPreference,
} from '../authSessionPrefs';
import {
  clearUserLocalStorageKeys,
  isPreservedBrowserStorageKey,
} from '../userSessionIsolation';
import { dbRecordToSettings, settingsToDbRecord } from '../tradeMappers';
import { hydrateSettingsWithDefaults } from '../settingsMigration';
import { DEFAULT_USER_SETTINGS } from '../../types/trade';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

const mockUpdateSettings = vi.fn();
let mockSettings = { ...DEFAULT_USER_SETTINGS, keepMeLoggedIn: true };

vi.mock('../../context/TradingContext', () => ({
  useTrading: () => ({
    user: null,
    userProfile: null,
    isCloudSyncing: false,
    isSupabaseActive: true,
    syncLocalTradesToSupabase: vi.fn(),
    trades: [],
    signOutUser: vi.fn(),
    setActiveTab: vi.fn(),
    isPasswordRecovery: false,
    clearPasswordRecovery: vi.fn(),
    authErrorMessage: null,
    clearAuthErrorMessage: vi.fn(),
    marketingOptIn: false,
    updateCommunicationPreferences: vi.fn(),
    requestAccountAndDataDeletion: vi.fn(),
    settings: mockSettings,
    updateSettings: mockUpdateSettings,
    accounts: [],
    activeAccountId: 'acc-demo-primary',
    activeAccount: null,
    switchAccount: vi.fn(),
    createAccount: vi.fn(),
    deleteAccount: vi.fn(),
    openCashFlowModal: vi.fn(),
    strategies: [],
    openStrategyBuilder: vi.fn(),
    openTutorial: vi.fn(),
    openAuthModal: vi.fn(),
    availablePairs: ['EUR/USD'],
    addCustomPair: vi.fn(),
    removeCustomPair: vi.fn(),
    accountEquity: 50000,
    setAccountEquity: vi.fn(),
    defaultRiskPercent: 1,
    setDefaultRiskPercent: vi.fn(),
    loadSampleTrades: vi.fn(),
    exportJSON: vi.fn(),
    exportCSV: vi.fn(),
    previewImportJSON: vi.fn(),
    importJSON: vi.fn(),
    clearAllTrades: vi.fn(),
    requestedSettingsTab: null,
    clearRequestedSettingsTab: vi.fn(),
    triggerTestNotification: vi.fn(),
  }),
}));

vi.mock('../../context/ConsentContext', () => ({
  useConsent: () => ({
    openCookieBanner: vi.fn(),
    consent: null,
    setConsent: vi.fn(),
  }),
}));

vi.mock('../instruments/useInstruments', () => ({
  useInstruments: () => ({
    activeInstruments: [],
    allInstruments: [],
    addInstrument: vi.fn(),
    restoreInstrument: vi.fn(),
    archiveInstrument: vi.fn(),
  }),
}));

vi.mock('../supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      signUp: vi.fn(),
      signInWithPassword: vi.fn(),
      signInWithOtp: vi.fn(),
      signInWithOAuth: vi.fn(),
      verifyOtp: vi.fn(),
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
    },
  },
  subscribeSupabaseConfig: () => () => {},
  getAuthCallbackUrl: () => 'https://example.com/',
  getOAuthCallbackUrl: () => 'https://example.com/auth-callback.html',
  isEmbeddedIframe: () => false,
}));

import { SupabaseAuthForm } from '../../components/SupabaseAuthForm';
import { SettingsPanel } from '../../components/SettingsPanel';

describe('Persistent Login ("Keep me logged in")', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    mockUpdateSettings.mockClear();
    mockSettings = { ...DEFAULT_USER_SETTINGS, keepMeLoggedIn: true };
  });

  it('defaults to true and persists explicit false', () => {
    const localStore = createMemoryStorage();
    const sessionStore = createMemoryStorage();

    expect(readKeepMeLoggedInPreference(localStore)).toBe(true);

    writeKeepMeLoggedInPreference(false, { localStore, sessionStore });
    expect(localStore.getItem(KEEP_LOGGED_IN_STORAGE_KEY)).toBe('false');
    expect(readKeepMeLoggedInPreference(localStore)).toBe(false);

    writeKeepMeLoggedInPreference(true, { localStore, sessionStore });
    expect(localStore.getItem(KEEP_LOGGED_IN_STORAGE_KEY)).toBe('true');
    expect(readKeepMeLoggedInPreference(localStore)).toBe(true);
  });

  it('matches Supabase auth token keys and migrates active tokens between localStorage and sessionStorage', () => {
    const localStore = createMemoryStorage();
    const sessionStore = createMemoryStorage();
    const tokenKey = 'sb-abc123-auth-token';
    const verifierKey = 'sb-abc123-auth-token-code-verifier';

    expect(isSupabaseAuthStorageKey(tokenKey)).toBe(true);
    expect(isSupabaseAuthStorageKey(verifierKey)).toBe(true);
    expect(isSupabaseAuthStorageKey('sb-abc123-other')).toBe(false);

    localStore.setItem(tokenKey, '{"access_token":"tok"}');
    localStore.setItem(verifierKey, 'verifier');
    localStore.setItem('unrelated_key', 'keep');

    writeKeepMeLoggedInPreference(false, { localStore, sessionStore });
    expect(localStore.getItem(tokenKey)).toBeNull();
    expect(localStore.getItem(verifierKey)).toBeNull();
    expect(localStore.getItem('unrelated_key')).toBe('keep');
    expect(sessionStore.getItem(tokenKey)).toBe('{"access_token":"tok"}');
    expect(sessionStore.getItem(verifierKey)).toBe('verifier');

    writeKeepMeLoggedInPreference(true, { localStore, sessionStore });
    expect(sessionStore.getItem(tokenKey)).toBeNull();
    expect(localStore.getItem(tokenKey)).toBe('{"access_token":"tok"}');
  });

  it('routes dynamic auth storage reads, writes, and removals cleanly', () => {
    const localStore = createMemoryStorage();
    const sessionStore = createMemoryStorage();
    const adapter = createDynamicAuthStorage({ localStore, sessionStore });
    const key = 'sb-proj-auth-token';

    // Default persistent = true -> writes to localStorage
    adapter.setItem(key, 'persistent-token');
    expect(localStore.getItem(key)).toBe('persistent-token');
    expect(sessionStore.getItem(key)).toBeNull();
    expect(adapter.getItem(key)).toBe('persistent-token');

    // Switch off -> migrates & writes to sessionStorage only
    writeKeepMeLoggedInPreference(false, { localStore, sessionStore, migrateExistingTokens: false });
    localStore.setItem(key, 'stale-local-token');
    expect(adapter.getItem(key)).toBeNull();

    adapter.setItem(key, 'ephemeral-token');
    expect(sessionStore.getItem(key)).toBe('ephemeral-token');
    expect(localStore.getItem(key)).toBeNull();
    expect(adapter.getItem(key)).toBe('ephemeral-token');

    // Remove clears both stores
    localStore.setItem(key, 'extra');
    adapter.removeItem(key);
    expect(localStore.getItem(key)).toBeNull();
    expect(sessionStore.getItem(key)).toBeNull();
  });

  it('preserves keep-me-logged-in preference during user localStorage cleanup', () => {
    const store = createMemoryStorage();
    store.setItem(KEEP_LOGGED_IN_STORAGE_KEY, 'false');
    store.setItem('odin_trades_cache', '[]');

    expect(isPreservedBrowserStorageKey(KEEP_LOGGED_IN_STORAGE_KEY, { clearLastAuthUser: true })).toBe(true);
    clearUserLocalStorageKeys(store, { clearLastAuthUser: true });

    expect(store.getItem(KEEP_LOGGED_IN_STORAGE_KEY)).toBe('false');
    expect(store.getItem('odin_trades_cache')).toBeNull();
  });

  it('round-trips keepMeLoggedIn in settings mapper and hydrator', () => {
    const dbFalse = settingsToDbRecord({ ...DEFAULT_USER_SETTINGS, keepMeLoggedIn: false }, 'user-1');
    expect(dbFalse.preferences_meta.keepMeLoggedIn).toBe(false);
    expect(dbRecordToSettings(dbFalse).keepMeLoggedIn).toBe(false);
    expect(hydrateSettingsWithDefaults({ keepMeLoggedIn: false }).keepMeLoggedIn).toBe(false);

    const dbTrue = settingsToDbRecord({ ...DEFAULT_USER_SETTINGS, keepMeLoggedIn: true }, 'user-1');
    expect(dbTrue.preferences_meta.keepMeLoggedIn).toBe(true);
    expect(dbRecordToSettings(dbTrue).keepMeLoggedIn).toBe(true);
  });

  it('renders "Keep me logged in" on Sign Up while keeping compliance checkboxes unchecked', () => {
    render(<SupabaseAuthForm variant="page" />);

    fireEvent.click(screen.getByRole('button', { name: 'Sign Up' }));

    const keepCheckbox = screen.getByLabelText(/keep me logged in/i) as HTMLInputElement;
    const ageTermsCheckbox = document.getElementById('auth-signup-age-terms') as HTMLInputElement;
    const marketingCheckbox = document.getElementById('auth-signup-marketing') as HTMLInputElement;

    expect(keepCheckbox.checked).toBe(true);
    expect(ageTermsCheckbox.checked).toBe(false);
    expect(marketingCheckbox.checked).toBe(false);

    fireEvent.click(keepCheckbox);
    expect(keepCheckbox.checked).toBe(false);
    expect(localStorage.getItem(KEEP_LOGGED_IN_STORAGE_KEY)).toBe('false');
    expect(mockUpdateSettings).toHaveBeenCalledWith({ keepMeLoggedIn: false });
  });

  it('toggles "Keep me logged in" inside Settings Profile tab', () => {
    render(<SettingsPanel mode="page" />);

    const toggle = screen.getByRole('switch', { name: /keep me logged in/i });
    expect(toggle.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(localStorage.getItem(KEEP_LOGGED_IN_STORAGE_KEY)).toBe('false');
    expect(mockUpdateSettings).toHaveBeenCalledWith({ keepMeLoggedIn: false });
  });
});
