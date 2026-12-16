import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';

export const CONSENT_STORAGE_KEY = 'odin_consent_preferences_v1';

export type ConsentStatus = 'undecided' | 'saved';

export interface ConsentPreferences {
  status: ConsentStatus;
  essential: true;
  thirdPartyEmbeds: boolean;
  analytics: boolean;
  updatedAt: string | null;
}

const DEFAULT_CONSENT: ConsentPreferences = {
  status: 'undecided',
  essential: true,
  thirdPartyEmbeds: false,
  analytics: false,
  updatedAt: null,
};

function loadStoredConsent(): ConsentPreferences {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return DEFAULT_CONSENT;
  }
  try {
    const raw = localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return DEFAULT_CONSENT;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return DEFAULT_CONSENT;
    return {
      status: parsed.status === 'saved' ? 'saved' : 'undecided',
      essential: true,
      thirdPartyEmbeds: Boolean(parsed.thirdPartyEmbeds),
      analytics: Boolean(parsed.analytics),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
    };
  } catch {
    return DEFAULT_CONSENT;
  }
}

function persistConsent(next: ConsentPreferences): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

interface ConsentContextValue {
  consent: ConsentPreferences;
  isBannerVisible: boolean;
  isPreferencesOpen: boolean;
  acceptAll: () => void;
  rejectNonEssential: () => void;
  savePreferences: (prefs: { thirdPartyEmbeds: boolean; analytics: boolean }) => void;
  updateThirdPartyEmbeds: (enabled: boolean) => void;
  openPreferences: () => void;
  closePreferences: () => void;
  resetConsent: () => void;
}

const ConsentContext = createContext<ConsentContextValue | undefined>(undefined);

export const ConsentProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [consent, setConsent] = useState<ConsentPreferences>(() => loadStoredConsent());
  const [isPreferencesOpen, setIsPreferencesOpen] = useState(false);

  const commit = useCallback((next: ConsentPreferences) => {
    setConsent(next);
    persistConsent(next);
  }, []);

  const acceptAll = useCallback(() => {
    commit({
      status: 'saved',
      essential: true,
      thirdPartyEmbeds: true,
      analytics: true,
      updatedAt: new Date().toISOString(),
    });
    setIsPreferencesOpen(false);
  }, [commit]);

  const rejectNonEssential = useCallback(() => {
    commit({
      status: 'saved',
      essential: true,
      thirdPartyEmbeds: false,
      analytics: false,
      updatedAt: new Date().toISOString(),
    });
    setIsPreferencesOpen(false);
  }, [commit]);

  const savePreferences = useCallback(
    (prefs: { thirdPartyEmbeds: boolean; analytics: boolean }) => {
      commit({
        status: 'saved',
        essential: true,
        thirdPartyEmbeds: Boolean(prefs.thirdPartyEmbeds),
        analytics: Boolean(prefs.analytics),
        updatedAt: new Date().toISOString(),
      });
      setIsPreferencesOpen(false);
    },
    [commit]
  );

  const updateThirdPartyEmbeds = useCallback(
    (enabled: boolean) => {
      commit({
        status: 'saved',
        essential: true,
        thirdPartyEmbeds: Boolean(enabled),
        analytics: consent.analytics,
        updatedAt: new Date().toISOString(),
      });
    },
    [commit, consent.analytics]
  );

  const openPreferences = useCallback(() => {
    setIsPreferencesOpen(true);
  }, []);

  const closePreferences = useCallback(() => {
    setIsPreferencesOpen(false);
  }, []);

  const resetConsent = useCallback(() => {
    setConsent(DEFAULT_CONSENT);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(CONSENT_STORAGE_KEY);
      }
    } catch {}
  }, []);

  // Sync across tabs if consent changes in another window
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onStorage = (e: StorageEvent) => {
      if (e.key === CONSENT_STORAGE_KEY) {
        setConsent(loadStoredConsent());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  return (
    <ConsentContext.Provider
      value={{
        consent,
        isBannerVisible: consent.status === 'undecided',
        isPreferencesOpen,
        acceptAll,
        rejectNonEssential,
        savePreferences,
        updateThirdPartyEmbeds,
        openPreferences,
        closePreferences,
        resetConsent,
      }}
    >
      {children}
    </ConsentContext.Provider>
  );
};

export function useConsent(): ConsentContextValue {
  const ctx = useContext(ConsentContext);
  if (!ctx) {
    return {
      consent: DEFAULT_CONSENT,
      isBannerVisible: false,
      isPreferencesOpen: false,
      acceptAll: () => {},
      rejectNonEssential: () => {},
      savePreferences: () => {},
      updateThirdPartyEmbeds: () => {},
      openPreferences: () => {},
      closePreferences: () => {},
      resetConsent: () => {},
    };
  }
  return ctx;
}
