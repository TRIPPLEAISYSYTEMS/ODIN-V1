import { MarketKeyRole, UserSettings } from '../types/trade';
import * as supabaseMod from './supabase';
import { getLocalSecrets } from './localVault';
import {
  MARKET_KEY_ROLE_HEADER,
  MARKET_KEY_SLOT_HEADER,
  MARKET_KEY_STRICT_HEADER,
  resolveTwelveDataKeySlotForRole,
} from './marketData/keyRouting';

let serverVaultEnabled = false;
let activeVaultProbePromise: Promise<unknown> | null = null;

export function setServerVaultEnabled(enabled: boolean): void {
  serverVaultEnabled = enabled;
}

export function getServerVaultEnabled(): boolean {
  return serverVaultEnabled;
}

export function registerServerVaultProbe(probe: Promise<unknown> | null): void {
  activeVaultProbePromise = probe;
}

export async function waitForServerVaultCheck(): Promise<void> {
  if (activeVaultProbePromise) {
    try {
      await activeVaultProbePromise;
    } catch {}
  }
}

export async function getSupabaseAccessToken(): Promise<string | undefined> {
  const configured = Boolean(supabaseMod.isSupabaseConfigured);
  const client = supabaseMod.supabase;
  if (configured && client) {
    try {
      const { data } = await client.auth.getSession();
      return data?.session?.access_token;
    } catch {}
  }
  return undefined;
}

export async function getAuthHeadersAsync(): Promise<Record<string, string>> {
  const token = await getSupabaseAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * Returns HTTP headers configured with BYO AI Provider, API key (from memory/localVault when server vault is inactive),
 * allowed custom AI hosts from Settings, and Supabase auth Bearer token.
 */
export function getAiHeaders(settings?: UserSettings, authToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const localSecrets = getLocalSecrets();
  const omitClientSecret = Boolean(authToken && serverVaultEnabled);

  if (settings && settings.aiConfig) {
    const provider = String(settings.aiConfig.provider || 'GEMINI').trim().toUpperCase();
    const mappedKey = localSecrets.aiApiKeysByProvider?.[provider];
    const hasMappedKeys = Boolean(
      localSecrets.aiApiKeysByProvider && Object.keys(localSecrets.aiApiKeysByProvider).length > 0
    );
    const effectiveAiKey = omitClientSecret
      ? ''
      : (
          settings.aiConfig.apiKey?.trim() ||
          mappedKey ||
          (!hasMappedKeys ? localSecrets.aiApiKey : '') ||
          ''
        );
    const mappedBackupAiKey = localSecrets.aiBackupApiKeysByProvider?.[provider];
    const hasMappedBackupAiKeys = Boolean(
      localSecrets.aiBackupApiKeysByProvider &&
        Object.keys(localSecrets.aiBackupApiKeysByProvider).length > 0
    );
    const effectiveAiBackupKey = omitClientSecret
      ? ''
      : (
          settings.aiConfig.backupApiKey?.trim() ||
          mappedBackupAiKey ||
          (!hasMappedBackupAiKeys ? localSecrets.aiBackupApiKey : '') ||
          ''
        );

    headers['x-ai-provider'] = provider;
    headers['x-ai-api-key'] = effectiveAiKey;
    if (effectiveAiBackupKey && effectiveAiBackupKey !== effectiveAiKey) {
      headers['x-ai-backup-api-key'] = effectiveAiBackupKey;
    }
    headers['x-ai-model'] = (settings.aiConfig.model || '').trim();
    headers['x-ai-base-url'] = (settings.aiConfig.baseUrl || '').trim();
  }

  if (Array.isArray(settings?.allowedAiHosts) && settings.allowedAiHosts.length > 0) {
    headers['x-ai-allowed-hosts'] = settings.allowedAiHosts.join(',');
  }

  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  return headers;
}

export async function getAiHeadersAsync(settings?: UserSettings): Promise<Record<string, string>> {
  await waitForServerVaultCheck();
  const token = await getSupabaseAccessToken();
  return getAiHeaders(settings, token);
}

/**
 * Returns HTTP headers configured with BYO Market Data provider credentials + Supabase auth token.
 */
export function getMarketHeaders(
  settings?: UserSettings,
  authToken?: string,
  options?: { keyRole?: MarketKeyRole }
): Record<string, string> {
  const headers: Record<string, string> = {};
  const localSecrets = getLocalSecrets();
  const md = settings?.marketDataConfig;
  const provider = String(md?.provider || '').trim().toUpperCase();
  const omitClientSecret = Boolean(authToken && serverVaultEnabled);
  const mappedKey = provider ? localSecrets.marketApiKeysByProvider?.[provider] : undefined;
  const hasMappedKeys = Boolean(
    localSecrets.marketApiKeysByProvider && Object.keys(localSecrets.marketApiKeysByProvider).length > 0
  );
  const effectiveKey = omitClientSecret
    ? ''
    : (
        md?.apiKey?.trim() ||
        mappedKey ||
        (!hasMappedKeys ? localSecrets.marketApiKey : '') ||
        ''
      );
  const mappedBackupKey = provider ? localSecrets.marketBackupApiKeysByProvider?.[provider] : undefined;
  const hasMappedBackupKeys = Boolean(
    localSecrets.marketBackupApiKeysByProvider &&
      Object.keys(localSecrets.marketBackupApiKeysByProvider).length > 0
  );
  const effectiveBackupKey = omitClientSecret
    ? ''
    : (
        md?.backupApiKey?.trim() ||
        mappedBackupKey ||
        (!hasMappedBackupKeys ? localSecrets.marketBackupApiKey : '') ||
        ''
      );

  const directive = resolveTwelveDataKeySlotForRole(settings, options?.keyRole ?? 'auto');
  if (directive.role !== 'auto') {
    headers[MARKET_KEY_ROLE_HEADER] = directive.role;
    if (directive.strict && directive.slot !== 'AUTO') {
      headers[MARKET_KEY_SLOT_HEADER] = directive.slot;
      headers[MARKET_KEY_STRICT_HEADER] = 'true';
    }
  }

  if (!omitClientSecret && md && md.provider && md.provider !== 'NONE' && (effectiveKey || effectiveBackupKey)) {
    headers['x-market-provider'] = md.provider;
    if (effectiveKey) {
      headers['x-market-api-key'] = effectiveKey;
    }
    if (effectiveBackupKey && effectiveBackupKey !== effectiveKey) {
      headers['x-market-backup-api-key'] = effectiveBackupKey;
    }
    if (md.provider === 'OANDA') {
      if (md.oandaAccountId?.trim()) {
        headers['x-oanda-account-id'] = md.oandaAccountId.trim();
      }
      if (md.oandaEnv) {
        headers['x-oanda-env'] = md.oandaEnv;
      }
    }
  }
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }
  return headers;
}

export async function getMarketHeadersAsync(
  settings?: UserSettings,
  options?: { keyRole?: MarketKeyRole }
): Promise<Record<string, string>> {
  await waitForServerVaultCheck();
  const token = await getSupabaseAccessToken();
  return getMarketHeaders(settings, token, options);
}

/**
 * Returns HTTP headers configured with BYO Economic Calendar feed settings + Supabase auth token.
 */
export function getCalendarHeaders(settings?: UserSettings, authToken?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const localSecrets = getLocalSecrets();
  const cal = settings?.calendarConfig;
  const omitClientSecret = Boolean(authToken && serverVaultEnabled);
  const effectiveKey = omitClientSecret ? '' : (cal?.apiKey?.trim() || localSecrets.calendarApiKey || '');

  if (!omitClientSecret && cal && cal.feedUrl?.trim()) {
    headers['x-calendar-url'] = cal.feedUrl.trim();
    if (cal.providerName?.trim()) {
      headers['x-calendar-provider'] = cal.providerName.trim();
    }
    if (effectiveKey) {
      headers['x-calendar-api-key'] = effectiveKey;
    }
  }
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }
  return headers;
}

export async function getCalendarHeadersAsync(settings?: UserSettings): Promise<Record<string, string>> {
  await waitForServerVaultCheck();
  const token = await getSupabaseAccessToken();
  return getCalendarHeaders(settings, token);
}
