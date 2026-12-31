import { MarketKeyRole, MarketKeySlot, UserSettings } from '../../types/trade';
import { getMarketHeadersAsync } from '../aiClient';
import { getLocalSecrets } from '../localVault';
import {
  emitKeyFailoverEvent,
  isRateLimitOrQuotaError,
  notifyFailoverFromResponse,
} from '../keyFailover';
import {
  MARKET_KEY_SLOT_RESPONSE_HEADER,
  normalizeMarketKeySlot,
  pickTwelveDataKeyForDirective,
  resolveTwelveDataKeySlotForRole,
} from './keyRouting';
import type { Candle } from './qualityReport';

const TD_INTERVAL_MAP: Record<string, string> = {
  '1m': '1min',
  '5m': '5min',
  '15m': '15min',
  '30m': '30min',
  '1h': '1h',
  '4h': '4h',
  '1D': '1day',
};

export interface MarketQuoteItem {
  symbol: string;
  price: number;
  open?: number;
  high?: number;
  low?: number;
  prevPrice?: number;
  timestamp: number;
}

export interface MarketQuotesResult {
  ok: boolean;
  status: number;
  quotes: MarketQuoteItem[];
  source: 'backend' | 'twelvedata-direct';
  usedBackupKey?: boolean;
  keySlot?: MarketKeySlot;
  error?: string;
}

export interface MarketCandlesResult {
  ok: boolean;
  status: number;
  candles: Candle[];
  provider: string;
  symbol: string;
  interval: string;
  truncated: boolean;
  source: 'backend' | 'twelvedata-direct';
  usedBackupKey?: boolean;
  keySlot?: MarketKeySlot;
  error?: string;
}

export interface MarketSymbolsResult {
  ok: boolean;
  status: number;
  symbols: Array<{ symbol: string; name: string }>;
  source: 'backend' | 'twelvedata-direct';
  error?: string;
}

export function resolveBackendApiUrl(apiPath: string): string {
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const rawBase =
    (typeof import.meta !== 'undefined' && (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL) || '/';
  if (!rawBase || rawBase === '/') {
    return cleanPath;
  }
  const normalizedBase = rawBase.startsWith('/') ? rawBase : `/${rawBase}`;
  const trimmedBase = normalizedBase.replace(/\/+$/, '');
  return `${trimmedBase}${cleanPath}`;
}

export function isMissingBackendResponse(res: Response, parsedJson: any): boolean {
  const hasJsonError = Boolean(
    parsedJson && typeof parsedJson.error === 'string' && parsedJson.error.trim().length > 0
  );
  if (hasJsonError) return false;
  if (res.status === 404 || res.status === 405) {
    return true;
  }
  const contentType = (res.headers?.get('content-type') || '').toLowerCase();
  if (
    res.status >= 200 &&
    res.status < 400 &&
    contentType.includes('text/html') &&
    !parsedJson?.reply &&
    !parsedJson?.ok &&
    !parsedJson?.secrets &&
    !parsedJson?.brief &&
    !parsedJson?.coaching &&
    !parsedJson?.quotes &&
    !parsedJson?.candles
  ) {
    return true;
  }
  return false;
}

function shouldFallbackToTwelveDataDirect(
  res: Response,
  parsedJson: any,
  settings?: UserSettings
): boolean {
  if (isMissingBackendResponse(res, parsedJson)) return true;
  if (res.status === 401 && /bearer token required/i.test(String(parsedJson?.error || ''))) {
    const { provider, apiKey } = resolveDirectMarketCredentials(settings);
    return provider === 'TWELVEDATA' && Boolean(apiKey);
  }
  return false;
}

function formatUtcDatetime(tsMs: number): string {
  const d = new Date(tsMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

function resolveDirectMarketCredentials(settings?: UserSettings): {
  provider: string;
  apiKey: string;
  backupApiKey: string;
} {
  const md = settings?.marketDataConfig;
  const localSecrets = getLocalSecrets();
  const provider = String(md?.provider || 'NONE').trim().toUpperCase();
  const mappedKey = provider && provider !== 'NONE' ? localSecrets.marketApiKeysByProvider?.[provider] : undefined;
  const hasMappedKeys = Boolean(
    localSecrets.marketApiKeysByProvider && Object.keys(localSecrets.marketApiKeysByProvider).length > 0
  );
  const apiKey = (
    md?.apiKey?.trim() ||
    mappedKey ||
    (!hasMappedKeys ? localSecrets.marketApiKey : '') ||
    ''
  ).trim();
  const mappedBackup =
    provider && provider !== 'NONE' ? localSecrets.marketBackupApiKeysByProvider?.[provider] : undefined;
  const hasMappedBackups = Boolean(
    localSecrets.marketBackupApiKeysByProvider &&
      Object.keys(localSecrets.marketBackupApiKeysByProvider).length > 0
  );
  const rawBackup = (
    md?.backupApiKey?.trim() ||
    mappedBackup ||
    (!hasMappedBackups ? localSecrets.marketBackupApiKey : '') ||
    ''
  ).trim();
  const backupApiKey = rawBackup && rawBackup !== apiKey ? rawBackup : '';
  return { provider, apiKey, backupApiKey };
}

function parseTwelveDataValues(values: any[]): Candle[] {
  return (Array.isArray(values) ? values : [])
    .map((v: any) => ({
      timestamp: Date.parse(String(v.datetime).replace(' ', 'T').replace(/Z$/i, '') + 'Z'),
      open: parseFloat(v.open),
      high: parseFloat(v.high),
      low: parseFloat(v.low),
      close: parseFloat(v.close),
      volume: v.volume ? parseFloat(v.volume) : 0,
    }))
    .filter((c: Candle) => Number.isFinite(c.timestamp) && Number.isFinite(c.close))
    .sort((a: Candle, b: Candle) => a.timestamp - b.timestamp);
}

async function fetchTwelveDataDirectCandles(params: {
  apiKey: string;
  symbol: string;
  interval: string;
  start?: string;
  end?: string;
  limit?: number;
}): Promise<{ ok: boolean; status: number; candles: Candle[]; error?: string }> {
  const tdSymbol = params.symbol.trim().replace(/_/g, '/');
  const tdInterval = TD_INTERVAL_MAP[params.interval] || '5min';
  const outputsize =
    typeof params.limit === 'number' && Number.isFinite(params.limit)
      ? Math.min(5000, Math.max(1, Math.floor(params.limit)))
      : 5000;

  let url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(tdSymbol)}&interval=${tdInterval}&outputsize=${outputsize}&order=asc&timezone=UTC`;
  if (params.start) {
    const startMs = Date.parse(params.start);
    if (Number.isFinite(startMs)) {
      url += `&start_date=${encodeURIComponent(formatUtcDatetime(startMs))}`;
    }
  }
  if (params.end) {
    const endMs = Date.parse(params.end);
    if (Number.isFinite(endMs)) {
      url += `&end_date=${encodeURIComponent(formatUtcDatetime(endMs))}`;
    }
  }

  const res = await fetch(url, {
    headers: { Authorization: `apikey ${params.apiKey}` },
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || data?.status === 'error' || (typeof data?.code === 'number' && data.code >= 400)) {
    const status = !res.ok ? res.status : Number(data?.code) || 400;
    const message = data?.message || `TwelveData HTTP Error ${status}`;
    return { ok: false, status, candles: [], error: message };
  }

  return {
    ok: true,
    status: 200,
    candles: parseTwelveDataValues(data?.values || []),
  };
}

function normalizeQuotesArray(rawQuotes: any): MarketQuoteItem[] {
  if (Array.isArray(rawQuotes)) {
    return rawQuotes.filter((q) => q && typeof q.symbol === 'string' && Number.isFinite(q.price));
  }
  if (rawQuotes && typeof rawQuotes === 'object') {
    return Object.entries(rawQuotes)
      .map(([sym, q]: [string, any]) => ({
        symbol: typeof q?.symbol === 'string' ? q.symbol : sym,
        price: Number(q?.price),
        open: typeof q?.open === 'number' ? q.open : undefined,
        high: typeof q?.high === 'number' ? q.high : undefined,
        low: typeof q?.low === 'number' ? q.low : undefined,
        prevPrice: typeof q?.prevPrice === 'number' ? q.prevPrice : undefined,
        timestamp: typeof q?.timestamp === 'number' ? q.timestamp : Date.now(),
      }))
      .filter((q) => Number.isFinite(q.price));
  }
  return [];
}

function readResponseKeySlot(res: Response, body?: any): MarketKeySlot | undefined {
  const fromHeader = normalizeMarketKeySlot(res.headers?.get(MARKET_KEY_SLOT_RESPONSE_HEADER));
  if (fromHeader === 'PRIMARY' || fromHeader === 'BACKUP') return fromHeader;
  const fromBody = normalizeMarketKeySlot(body?.keySlot);
  if (fromBody === 'PRIMARY' || fromBody === 'BACKUP') return fromBody;
  return undefined;
}

export async function requestMarketQuotes(
  symbols: string[],
  settings?: UserSettings,
  options?: { keyRole?: MarketKeyRole }
): Promise<MarketQuotesResult> {
  const keyRole: MarketKeyRole = options?.keyRole ?? 'auto';
  const cleanSymbols = symbols.map((s) => s.trim()).filter(Boolean);
  const queryPath = `/api/market/quotes?symbols=${encodeURIComponent(cleanSymbols.join(','))}`;
  const headers = await getMarketHeadersAsync(settings, { keyRole });

  try {
    const res = await fetch(resolveBackendApiUrl(queryPath), { headers });
    const didFailover = notifyFailoverFromResponse(
      res,
      'MARKET',
      settings?.marketDataConfig?.provider || 'TWELVEDATA',
      '/api/market/quotes'
    );
    const data: any = await res.json().catch(() => ({}));

    if (res.ok) {
      const keySlot = readResponseKeySlot(res, data);
      return {
        ok: true,
        status: res.status,
        quotes: normalizeQuotesArray(data?.quotes),
        source: 'backend',
        ...(didFailover ? { usedBackupKey: true } : {}),
        ...(keySlot ? { keySlot } : {}),
      };
    }

    if (!shouldFallbackToTwelveDataDirect(res, data, settings)) {
      return {
        ok: false,
        status: res.status,
        quotes: [],
        source: 'backend',
        error: data?.error || `Market feed check failed (HTTP ${res.status}).`,
      };
    }
  } catch (err: any) {
    // Fall through to direct client routing only if no backend is available and TwelveData is selected.
    const { provider, apiKey } = resolveDirectMarketCredentials(settings);
    if (provider !== 'TWELVEDATA' || !apiKey) {
      return {
        ok: false,
        status: 0,
        quotes: [],
        source: 'backend',
        error: err?.message || 'Market backend unreachable.',
      };
    }
  }

  // Missing backend or unauthenticated local TwelveData mode: route TwelveData directly over HTTPS CORS
  const { provider, apiKey, backupApiKey } = resolveDirectMarketCredentials(settings);
  if (provider === 'NONE') {
    return {
      ok: false,
      status: 400,
      quotes: [],
      source: 'backend',
      error: 'Select TwelveData or OANDA and configure an API key in Settings.',
    };
  }
  if (provider === 'OANDA') {
    return {
      ok: false,
      status: 404,
      quotes: [],
      source: 'backend',
      error: 'Backend /api/market/quotes not available on this host. OANDA v20 requires the Node server (npm run dev / Docker); TwelveData works directly in browser mode.',
    };
  }
  if (!apiKey && !backupApiKey) {
    return {
      ok: false,
      status: 400,
      quotes: [],
      source: 'twelvedata-direct',
      error: 'API key is required to test TWELVEDATA.',
    };
  }

  const directive = resolveTwelveDataKeySlotForRole(settings, keyRole);
  const picked = pickTwelveDataKeyForDirective(apiKey, backupApiKey, directive);
  let activeKey = picked.primary;
  let activeSlot: MarketKeySlot | undefined =
    picked.slotUsed === 'PRIMARY' || picked.slotUsed === 'BACKUP' ? picked.slotUsed : undefined;
  let usingBackup = picked.slotUsed === 'BACKUP';
  const quotes: MarketQuoteItem[] = [];
  for (const sym of cleanSymbols) {
    try {
      let direct = await fetchTwelveDataDirectCandles({
        apiKey: activeKey,
        symbol: sym,
        interval: '1m',
        limit: 5,
      });
      if (
        !direct.ok &&
        picked.allowFailover &&
        !usingBackup &&
        picked.fallback &&
        isRateLimitOrQuotaError(direct.status, direct.error)
      ) {
        usingBackup = true;
        activeKey = picked.fallback;
        activeSlot = 'BACKUP';
        emitKeyFailoverEvent({
          kind: 'MARKET',
          provider: 'TWELVEDATA',
          reason: direct.error || `HTTP ${direct.status} rate limit reached`,
          endpoint: 'twelvedata-direct/quotes',
        });
        direct = await fetchTwelveDataDirectCandles({
          apiKey: picked.fallback,
          symbol: sym,
          interval: '1m',
          limit: 5,
        });
      }
      if (!direct.ok) {
        return {
          ok: false,
          status: direct.status,
          quotes: [],
          source: 'twelvedata-direct',
          ...(usingBackup ? { usedBackupKey: true } : {}),
          ...(activeSlot ? { keySlot: activeSlot } : {}),
          error: direct.error || `TwelveData check failed (HTTP ${direct.status}).`,
        };
      }
      if (direct.candles.length > 0) {
        const last = direct.candles[direct.candles.length - 1];
        const prev = direct.candles.length > 1 ? direct.candles[direct.candles.length - 2] : undefined;
        quotes.push({
          symbol: sym,
          price: last.close,
          open: last.open,
          high: last.high,
          low: last.low,
          prevPrice: prev?.close,
          timestamp: last.timestamp,
        });
      }
    } catch (err: any) {
      return {
        ok: false,
        status: 0,
        quotes: [],
        source: 'twelvedata-direct',
        ...(activeSlot ? { keySlot: activeSlot } : {}),
        error: err?.message || 'Unable to reach TwelveData API.',
      };
    }
  }

  return {
    ok: true,
    status: 200,
    quotes,
    source: 'twelvedata-direct',
    ...(usingBackup ? { usedBackupKey: true } : {}),
    ...(activeSlot ? { keySlot: activeSlot } : {}),
  };
}

export async function requestMarketCandles(
  params: {
    symbol: string;
    interval: string;
    start?: string;
    end?: string;
  },
  settings?: UserSettings,
  options?: { keyRole?: MarketKeyRole }
): Promise<MarketCandlesResult> {
  const keyRole: MarketKeyRole = options?.keyRole ?? 'auto';
  const qs = new URLSearchParams({
    symbol: params.symbol,
    interval: params.interval,
  });
  if (params.start) qs.set('start', params.start);
  if (params.end) qs.set('end', params.end);

  const apiPath = `/api/market/candles?${qs.toString()}`;
  const headers = await getMarketHeadersAsync(settings, { keyRole });

  try {
    const res = await fetch(resolveBackendApiUrl(apiPath), { headers });
    const didFailover = notifyFailoverFromResponse(
      res,
      'MARKET',
      settings?.marketDataConfig?.provider || 'TWELVEDATA',
      '/api/market/candles'
    );
    const data: any = await res.json().catch(() => ({}));
    if (res.ok) {
      const keySlot = readResponseKeySlot(res, data);
      return {
        ok: true,
        status: res.status,
        candles: Array.isArray(data?.candles) ? data.candles : [],
        provider: String(data?.provider || settings?.marketDataConfig?.provider || 'Backend'),
        symbol: String(data?.symbol || params.symbol),
        interval: String(data?.interval || params.interval),
        truncated: Boolean(data?.truncated),
        source: 'backend',
        ...(didFailover ? { usedBackupKey: true } : {}),
        ...(keySlot ? { keySlot } : {}),
      };
    }
    if (!shouldFallbackToTwelveDataDirect(res, data, settings)) {
      return {
        ok: false,
        status: res.status,
        candles: [],
        provider: settings?.marketDataConfig?.provider || 'NONE',
        symbol: params.symbol,
        interval: params.interval,
        truncated: false,
        source: 'backend',
        error: data?.error || `Market data provider returned HTTP ${res.status}`,
      };
    }
  } catch (err: any) {
    const { provider, apiKey } = resolveDirectMarketCredentials(settings);
    if (provider !== 'TWELVEDATA' || !apiKey) {
      return {
        ok: false,
        status: 0,
        candles: [],
        provider,
        symbol: params.symbol,
        interval: params.interval,
        truncated: false,
        source: 'backend',
        error: err?.message || 'Market backend unreachable.',
      };
    }
  }

  const { provider, apiKey, backupApiKey } = resolveDirectMarketCredentials(settings);
  if (provider !== 'TWELVEDATA' || (!apiKey && !backupApiKey)) {
    return {
      ok: false,
      status: 404,
      candles: [],
      provider,
      symbol: params.symbol,
      interval: params.interval,
      truncated: false,
      source: 'backend',
      error:
        provider === 'OANDA'
          ? 'OANDA requires the Node backend server (/api/market/candles).'
          : 'No market data provider configured. Connect TwelveData in Settings or load CSV data in Backtest Lab.',
    };
  }

  try {
    const directive = resolveTwelveDataKeySlotForRole(settings, keyRole);
    const picked = pickTwelveDataKeyForDirective(apiKey, backupApiKey, directive);
    let activeSlot: MarketKeySlot | undefined =
      picked.slotUsed === 'PRIMARY' || picked.slotUsed === 'BACKUP' ? picked.slotUsed : undefined;
    let usedBackupKey = picked.slotUsed === 'BACKUP';
    let direct = await fetchTwelveDataDirectCandles({
      apiKey: picked.primary,
      symbol: params.symbol,
      interval: params.interval,
      start: params.start,
      end: params.end,
    });

    if (
      !direct.ok &&
      picked.allowFailover &&
      !usedBackupKey &&
      picked.fallback &&
      isRateLimitOrQuotaError(direct.status, direct.error)
    ) {
      usedBackupKey = true;
      activeSlot = 'BACKUP';
      emitKeyFailoverEvent({
        kind: 'MARKET',
        provider: 'TWELVEDATA',
        reason: direct.error || `HTTP ${direct.status} rate limit reached`,
        endpoint: 'twelvedata-direct/candles',
      });
      direct = await fetchTwelveDataDirectCandles({
        apiKey: picked.fallback,
        symbol: params.symbol,
        interval: params.interval,
        start: params.start,
        end: params.end,
      });
    }

    if (!direct.ok) {
      return {
        ok: false,
        status: direct.status,
        candles: [],
        provider: 'TwelveData',
        symbol: params.symbol,
        interval: params.interval,
        truncated: false,
        source: 'twelvedata-direct',
        ...(usedBackupKey ? { usedBackupKey: true } : {}),
        ...(activeSlot ? { keySlot: activeSlot } : {}),
        error: direct.error || `TwelveData returned HTTP ${direct.status}`,
      };
    }

    return {
      ok: true,
      status: 200,
      candles: direct.candles,
      provider: 'TwelveData',
      symbol: params.symbol,
      interval: params.interval,
      truncated: direct.candles.length >= 5000,
      source: 'twelvedata-direct',
      ...(usedBackupKey ? { usedBackupKey: true } : {}),
      ...(activeSlot ? { keySlot: activeSlot } : {}),
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      candles: [],
      provider: 'TwelveData',
      symbol: params.symbol,
      interval: params.interval,
      truncated: false,
      source: 'twelvedata-direct',
      error: err?.message || 'Unable to reach TwelveData API.',
    };
  }
}

export async function requestMarketSymbols(settings?: UserSettings): Promise<MarketSymbolsResult> {
  const headers = await getMarketHeadersAsync(settings);
  try {
    const res = await fetch(resolveBackendApiUrl('/api/market/symbols'), { headers });
    const data: any = await res.json().catch(() => ({}));
    if (res.ok && Array.isArray(data?.symbols)) {
      return {
        ok: true,
        status: res.status,
        symbols: data.symbols,
        source: 'backend',
      };
    }
    if (!shouldFallbackToTwelveDataDirect(res, data, settings)) {
      return {
        ok: false,
        status: res.status,
        symbols: [],
        source: 'backend',
        error: data?.error || `Failed to load symbols (HTTP ${res.status})`,
      };
    }
  } catch {
    // fall through
  }

  const { provider, apiKey } = resolveDirectMarketCredentials(settings);
  if (provider === 'TWELVEDATA' && apiKey) {
    try {
      const res = await fetch('https://api.twelvedata.com/forex_pairs', {
        headers: { Authorization: `apikey ${apiKey}` },
      });
      if (res.ok) {
        const data: any = await res.json().catch(() => ({}));
        if (Array.isArray(data?.data)) {
          return {
            ok: true,
            status: 200,
            symbols: data.data.map((item: any) => ({
              symbol: item.symbol,
              name: `${item.currency_base} / ${item.currency_quote}`,
            })),
            source: 'twelvedata-direct',
          };
        }
      }
    } catch {
      // fall back to built-in major symbols below
    }
  }

  return {
    ok: true,
    status: 200,
    symbols: [
      { symbol: 'EUR/USD', name: 'Euro / US Dollar' },
      { symbol: 'GBP/USD', name: 'British Pound / US Dollar' },
      { symbol: 'USD/JPY', name: 'US Dollar / Japanese Yen' },
      { symbol: 'XAU/USD', name: 'Gold / US Dollar' },
      { symbol: 'XAG/USD', name: 'Silver / US Dollar' },
    ],
    source: 'twelvedata-direct',
  };
}
