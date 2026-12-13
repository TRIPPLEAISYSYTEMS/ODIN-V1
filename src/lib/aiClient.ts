import { UserSettings } from '../types/trade';
import * as supabaseMod from './supabase';
import { getLocalSecrets } from './localVault';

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
 * Returns HTTP headers configured with BYO AI Provider, API key (from memory/localVault in local mode),
 * allowed custom AI hosts from Settings, and Supabase auth Bearer token.
 */
export function getAiHeaders(settings?: UserSettings, authToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const localSecrets = getLocalSecrets();

  if (settings && settings.aiConfig) {
    headers['x-ai-provider'] = settings.aiConfig.provider || 'GEMINI';
    headers['x-ai-api-key'] = authToken ? '' : (settings.aiConfig.apiKey || localSecrets.aiApiKey || '');
    headers['x-ai-model'] = settings.aiConfig.model || '';
    headers['x-ai-base-url'] = settings.aiConfig.baseUrl || '';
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
  const token = await getSupabaseAccessToken();
  return getAiHeaders(settings, token);
}

/**
 * Returns HTTP headers configured with BYO Market Data provider credentials + Supabase auth token.
 */
export function getMarketHeaders(settings?: UserSettings, authToken?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const localSecrets = getLocalSecrets();
  const md = settings?.marketDataConfig;
  const effectiveKey = authToken ? '' : (md?.apiKey?.trim() || localSecrets.marketApiKey || '');

  if (!authToken && md && md.provider && md.provider !== 'NONE' && effectiveKey) {
    headers['x-market-provider'] = md.provider;
    headers['x-market-api-key'] = effectiveKey;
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

export async function getMarketHeadersAsync(settings?: UserSettings): Promise<Record<string, string>> {
  const token = await getSupabaseAccessToken();
  return getMarketHeaders(settings, token);
}

/**
 * Returns HTTP headers configured with BYO Economic Calendar feed settings + Supabase auth token.
 */
export function getCalendarHeaders(settings?: UserSettings, authToken?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const localSecrets = getLocalSecrets();
  const cal = settings?.calendarConfig;
  const effectiveKey = authToken ? '' : (cal?.apiKey?.trim() || localSecrets.calendarApiKey || '');

  if (!authToken && cal && cal.feedUrl?.trim()) {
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
  const token = await getSupabaseAccessToken();
  return getCalendarHeaders(settings, token);
}
