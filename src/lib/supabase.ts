import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { createDynamicAuthStorage } from './authSessionPrefs';

export interface PublicRuntimeConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  cloudAuthEnabled?: boolean;
}

export interface SupabaseOverrideCredentials {
  url?: string;
  anonKey?: string;
}

export let supabase: SupabaseClient | null = null;
export let isSupabaseConfigured = false;
export let activeSupabaseUrl = '';

let initPromise: Promise<{ configured: boolean; url: string }> | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const cb of listeners) {
    try {
      cb();
    } catch {}
  }
}

export function subscribeSupabaseConfig(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSupabase(): SupabaseClient | null {
  return supabase;
}

export function getIsSupabaseConfigured(): boolean {
  return isSupabaseConfigured;
}

function isValidSupabasePair(url?: string, anonKey?: string): { url: string; anonKey: string } | null {
  const cleanUrl = (url || '').trim().replace(/\/+$/, '');
  const cleanKey = (anonKey || '').trim();
  if (
    cleanUrl &&
    cleanKey &&
    cleanUrl.startsWith('https://') &&
    !cleanUrl.includes('your-project') &&
    !cleanKey.includes('your-anon-key')
  ) {
    return { url: cleanUrl, anonKey: cleanKey };
  }
  return null;
}

function applySupabaseCredentials(pair: { url: string; anonKey: string } | null): boolean {
  if (!pair) {
    const changed = isSupabaseConfigured || supabase !== null || activeSupabaseUrl !== '';
    supabase = null;
    isSupabaseConfigured = false;
    activeSupabaseUrl = '';
    if (changed) notifyListeners();
    return false;
  }

  if (isSupabaseConfigured && supabase && activeSupabaseUrl === pair.url) {
    return true;
  }

  supabase = createClient(pair.url, pair.anonKey, {
    auth: {
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storage: typeof window !== 'undefined' ? createDynamicAuthStorage() : undefined,
    },
  });
  isSupabaseConfigured = true;
  activeSupabaseUrl = pair.url;
  notifyListeners();
  return true;
}

declare const __ODIN_STATIC_PUBLIC_CONFIG__: PublicRuntimeConfig | undefined;

function getStaticBuildPublicConfig(): { url: string; anonKey: string } | null {
  try {
    if (typeof __ODIN_STATIC_PUBLIC_CONFIG__ === 'undefined' || !__ODIN_STATIC_PUBLIC_CONFIG__) {
      return null;
    }
    return isValidSupabasePair(
      __ODIN_STATIC_PUBLIC_CONFIG__.supabaseUrl,
      __ODIN_STATIC_PUBLIC_CONFIG__.supabaseAnonKey
    );
  } catch {
    return null;
  }
}

/**
 * Lazily initializes the browser Supabase client from:
 * 1) Explicit override credentials (if supplied),
 * 2) Runtime server config endpoint `GET /api/public-config` (never build-time VITE_* constants), or
 * 3) Static build-time public config fallback for static deployments (e.g. GitHub Pages) when `/api/public-config` is unavailable.
 */
export async function initSupabaseRuntime(
  override?: SupabaseOverrideCredentials,
  options?: { forceRefresh?: boolean }
): Promise<{ configured: boolean; url: string }> {
  const overridePair = isValidSupabasePair(override?.url, override?.anonKey);
  if (overridePair) {
    applySupabaseCredentials(overridePair);
    return { configured: true, url: overridePair.url };
  }

  if (!options?.forceRefresh && initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    if (typeof window === 'undefined' || typeof fetch !== 'function') {
      return { configured: isSupabaseConfigured, url: activeSupabaseUrl };
    }

    let serverExplicitlyDisabled = false;
    try {
      const res = await fetch('/api/public-config', {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const data = (await res.json().catch(() => null)) as PublicRuntimeConfig | null;
        if (data && typeof data === 'object') {
          const runtimePair = isValidSupabasePair(data.supabaseUrl, data.supabaseAnonKey);
          if (runtimePair) {
            applySupabaseCredentials(runtimePair);
            return { configured: true, url: runtimePair.url };
          }
          if (data.cloudAuthEnabled === false) {
            serverExplicitlyDisabled = true;
          }
        }
      }
    } catch {
      // Offline or static hosting (e.g. GitHub Pages without Express /api/public-config)
    }

    if (!serverExplicitlyDisabled) {
      const staticPair = getStaticBuildPublicConfig();
      if (staticPair) {
        applySupabaseCredentials(staticPair);
        return { configured: true, url: staticPair.url };
      }
    }

    applySupabaseCredentials(null);
    return { configured: false, url: '' };
  })();

  return initPromise;
}

export async function reinitializeSupabase(
  override?: SupabaseOverrideCredentials
): Promise<{ configured: boolean; url: string }> {
  initPromise = null;
  return initSupabaseRuntime(override, { forceRefresh: true });
}

export function resetSupabaseRuntimeForTests(): void {
  initPromise = null;
  supabase = null;
  isSupabaseConfigured = false;
  activeSupabaseUrl = '';
  listeners.clear();
}

/**
 * Resolves the active application origin URL for Supabase Auth redirects.
 * Uses user-supplied URL if provided, otherwise window.location.origin.
 */
export function getProductionAppUrl(overrideUrl?: string): string {
  const trimmed = (overrideUrl || '').trim();
  if (trimmed && (trimmed.startsWith('https://') || trimmed.startsWith('http://'))) {
    return trimmed.replace(/\/+$/, '');
  }

  if (typeof window !== 'undefined' && window.location?.origin && window.location.origin.startsWith('http')) {
    return window.location.origin.replace(/\/+$/, '');
  }

  return '';
}

export function getAuthCallbackUrl(overrideUrl?: string): string {
  const baseUrl = getProductionAppUrl(overrideUrl);
  const rawBase =
    (typeof import.meta !== 'undefined' && (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL) || '/';
  const normalizedBase = rawBase.startsWith('/') ? rawBase : `/${rawBase}`;
  const finalBase = normalizedBase.endsWith('/') ? normalizedBase : `${normalizedBase}/`;
  return baseUrl ? `${baseUrl}${finalBase}` : finalBase;
}

export function getOAuthCallbackUrl(overrideUrl?: string): string {
  const baseCallback = getAuthCallbackUrl(overrideUrl);
  const normalized = baseCallback.endsWith('/') ? baseCallback : `${baseCallback}/`;
  return `${normalized}auth-callback.html`;
}

export function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}
