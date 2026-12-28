import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Candle } from '../marketData/qualityReport';
import { safeFetch, SafeFetchError, sanitizeSnippet } from './safeFetch.js';
import {
  TimestampRange,
  getUncoveredSubRanges,
  getUtcMonthKey,
  listUtcMonthsInRange,
  mergeCandleArrays,
  normalizeCoveredRanges,
} from '../marketData/cache';

export interface FetchCandlesResult {
  candles: Candle[];
  provider: string;
  symbol: string;
  interval: string;
  truncated: boolean;
  windowsFetched: number;
  cacheHits: number;
}

export interface MarketDataProvider {
  name: string;
  fetchCandles(params: {
    symbol: string;
    interval: string;
    start?: string;
    end?: string;
    limit?: number;
  }): Promise<FetchCandlesResult>;
  fetchSymbols(): Promise<Array<{ symbol: string; name: string }>>;
}

export const PROVIDER_MAX_BARS = 5000;

/**
 * Verified provider contracts (TwelveData & OANDA v20 REST specs):
 * - TwelveData /time_series caps outputsize at 5000 bars and defaults to order=desc (newest first) unless order=asc is supplied.
 * - OANDA v20 /v3/instruments/{instrument}/candles caps count at 5000, returns ascending chronological order,
 *   and rejects requests supplying `count` simultaneously with both `from` and `to`.
 */
export const PROVIDER_BEHAVIOR_SPECS = {
  TWELVEDATA: {
    maxBarsPerRequest: 5000,
    defaultOrder: 'desc' as const,
    supportedOrderParam: 'asc' as const,
    utcParam: 'timezone=UTC',
  },
  OANDA: {
    maxBarsPerRequest: 5000,
    defaultOrder: 'asc' as const,
    forbidsCountWithFromAndTo: true,
    filtersIncompleteCandles: true,
  },
} as const;

export const INTERVAL_MS_MAP: Record<string, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '30m': 1_800_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1D': 86_400_000,
};

export interface ProviderRuntimeOptions {
  fetchImpl?: typeof fetch;
  lookupImpl?: (hostname: string) => Promise<string[]>;
  isCloudMode?: boolean;
  cacheDir?: string;
  retryDelaysMs?: number[];
  maxWindowsPerRequest?: number;
  providerBarCap?: number;
  oandaEnvironment?: 'practice' | 'live';
}

interface DiskMonthChunk {
  symbol: string;
  interval: string;
  yearMonth: string;
  coveredRanges: TimestampRange[];
  candles: Candle[];
  updatedAt: number;
}

export function splitRangeIntoWindows(
  startMs: number,
  endMs: number,
  interval: string,
  maxBarsPerWindow: number = PROVIDER_MAX_BARS
): Array<{ startMs: number; endMs: number }> {
  const barMs = INTERVAL_MS_MAP[interval] || 300_000;
  const cap = Math.max(1, maxBarsPerWindow);
  const windowSpanMs = cap * barMs;
  const windows: Array<{ startMs: number; endMs: number }> = [];

  let cursor = startMs;
  do {
    const wEnd = Math.min(endMs, cursor + windowSpanMs - 1);
    windows.push({ startMs: cursor, endMs: wEnd });
    cursor += windowSpanMs;
  } while (cursor < endMs);

  return windows;
}

function coalesceTimestampRanges(ranges: TimestampRange[]): TimestampRange[] {
  if (ranges.length === 0) return [];
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const out: TimestampRange[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const [s, e] = sorted[i];
    const last = out[out.length - 1];
    if (s <= last[1] + 1) {
      last[1] = Math.max(last[1], e);
    } else {
      out.push([s, e]);
    }
  }
  return out;
}

function sanitizeFileSegment(input: string): string {
  return input.replace(/[^A-Za-z0-9_-]/g, '_');
}

function formatUtcDatetime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

export function computeCredentialFingerprint(apiKey: string): string {
  return crypto
    .createHmac('sha256', 'odin-candle-cache-v1')
    .update(apiKey || '')
    .digest('hex')
    .slice(0, 12);
}

export class DiskMonthCandleCache {
  private dir: string;

  constructor(cacheDir?: string) {
    this.dir = cacheDir || process.env.ODIN_CANDLE_CACHE_DIR || path.join(os.tmpdir(), 'odin-market-cache');
  }

  private filePath(
    providerKey: string,
    credentialFingerprint: string,
    symbol: string,
    interval: string,
    yearMonth: string
  ): string {
    const safeProvider = sanitizeFileSegment(providerKey.toLowerCase());
    const safeFp = sanitizeFileSegment(credentialFingerprint);
    const safeSym = sanitizeFileSegment(symbol.toUpperCase());
    const safeInt = sanitizeFileSegment(interval);
    const safeYm = sanitizeFileSegment(yearMonth);
    return path.join(this.dir, `${safeProvider}_${safeFp}_${safeSym}_${safeInt}_${safeYm}.json`);
  }

  readChunk(
    providerKey: string,
    credentialFingerprint: string,
    symbol: string,
    interval: string,
    yearMonth: string
  ): DiskMonthChunk | null {
    const fp = this.filePath(providerKey, credentialFingerprint, symbol, interval, yearMonth);
    try {
      if (!fs.existsSync(fp)) return null;
      const raw = fs.readFileSync(fp, 'utf8');
      const parsed = JSON.parse(raw) as DiskMonthChunk;
      if (!parsed || !Array.isArray(parsed.candles)) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  writeChunk(providerKey: string, credentialFingerprint: string, chunk: DiskMonthChunk): void {
    const fp = this.filePath(providerKey, credentialFingerprint, chunk.symbol, chunk.interval, chunk.yearMonth);
    const dir = path.dirname(fp);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${fp}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify(chunk), 'utf8');
      fs.renameSync(tmp, fp);
    } catch (err) {
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {}
      throw err;
    }

    try {
      const MAX_FILES = 500;
      const MAX_TOTAL_BYTES = 250 * 1024 * 1024;
      const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
      const withStats = files
        .map((name) => {
          const full = path.join(dir, name);
          try {
            const st = fs.statSync(full);
            return { full, mtimeMs: st.mtimeMs, size: st.size };
          } catch {
            return null;
          }
        })
        .filter((x): x is { full: string; mtimeMs: number; size: number } => Boolean(x))
        .sort((a, b) => a.mtimeMs - b.mtimeMs);

      let totalBytes = withStats.reduce((sum, item) => sum + item.size, 0);
      let remainingFiles = withStats.length;
      for (const item of withStats) {
        if (remainingFiles <= MAX_FILES && totalBytes <= MAX_TOTAL_BYTES) break;
        try {
          fs.unlinkSync(item.full);
          remainingFiles -= 1;
          totalBytes -= item.size;
        } catch (unlinkErr) {
          console.warn('[ODIN:candle-cache] Failed to evict old cache chunk:', unlinkErr);
        }
      }
    } catch (evictErr) {
      console.warn('[ODIN:candle-cache] Eviction scan failed:', evictErr);
    }
  }
}

async function fetchWithRetry(
  options: ProviderRuntimeOptions,
  url: string,
  init: RequestInit | undefined,
  retryDelaysMs: number[],
  providerLabel: string
): Promise<Response> {
  let attempt = 0;
  while (true) {
    try {
      const res = await safeFetch(url, init, {
        timeoutMs: 12_000,
        maxBytes: 8 * 1024 * 1024,
        isCloudMode: options.isCloudMode,
        allowHttpLoopback: false,
        fetchImpl: options.fetchImpl,
        lookupFn: options.lookupImpl,
      });
      if (res.ok) return res;

      const isRetryable = res.status === 429 || res.status >= 500;
      if (!isRetryable || attempt >= retryDelaysMs.length) {
        const body = await res.text().catch(() => '');
        const cleanBody = sanitizeSnippet(body, res.statusText || `HTTP ${res.status}`, 200);
        throw new Error(`${providerLabel} HTTP Error ${res.status}: ${cleanBody}`);
      }

      const retryAfterHeader = res.headers.get('retry-after');
      const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
      const delayMs =
        Number.isFinite(retryAfterSec) && retryAfterSec >= 0 && retryAfterSec <= 5
          ? retryAfterSec * 1000
          : retryDelaysMs[attempt];
      if (delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
      attempt += 1;
    } catch (err: any) {
      if (err instanceof SafeFetchError && err.statusCode === 400) {
        throw err;
      }
      if (attempt >= retryDelaysMs.length || String(err?.message || '').includes('HTTP Error 4')) {
        throw new Error(sanitizeSnippet(err?.message, `${providerLabel} request failed`, 200));
      }
      const delayMs = retryDelaysMs[attempt];
      if (delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
      attempt += 1;
    }
  }
}

async function fetchPagedAndCache(params: {
  providerKey: string;
  credentialFingerprint: string;
  providerName: string;
  symbol: string;
  interval: string;
  start?: string;
  end?: string;
  options: ProviderRuntimeOptions;
  fetchWindow: (windowStartMs?: number, windowEndMs?: number) => Promise<Candle[]>;
}): Promise<FetchCandlesResult> {
  const { providerKey, credentialFingerprint, providerName, symbol, interval, start, end, options, fetchWindow } = params;
  const barCap = options.providerBarCap ?? PROVIDER_MAX_BARS;
  const maxWindows = options.maxWindowsPerRequest ?? 100;

  if (!start || !end) {
    const raw = await fetchWindow(undefined, undefined);
    const merged = mergeCandleArrays([], raw);
    return {
      candles: merged,
      provider: providerName,
      symbol,
      interval,
      truncated: false,
      windowsFetched: 1,
      cacheHits: 0,
    };
  }

  const startMs = Date.parse(start);
  const endMs = Date.parse(end);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs >= endMs) {
    throw new Error(`Invalid date range for ${symbol} (${interval}): start="${start}", end="${end}"`);
  }

  const cache = new DiskMonthCandleCache(options.cacheDir);
  const monthSpecs = listUtcMonthsInRange(startMs, endMs);

  const chunksByMonth = new Map<string, DiskMonthChunk>();
  const missingMonthSubRanges: TimestampRange[] = [];
  let cacheHits = 0;

  for (const m of monthSpecs) {
    const existing = cache.readChunk(providerKey, credentialFingerprint, symbol, interval, m.yearMonth);
    if (existing) {
      chunksByMonth.set(m.yearMonth, existing);
    }
    const covered = existing?.coveredRanges || [];
    const uncovered = getUncoveredSubRanges(m.startMs, m.endMs, covered);
    if (uncovered.length === 0 && existing) {
      cacheHits += 1;
    } else {
      missingMonthSubRanges.push(...uncovered);
    }
  }

  const coalescedMissing = coalesceTimestampRanges(missingMonthSubRanges);
  const fetchedCandles: Candle[] = [];
  const completedSubRanges: TimestampRange[] = [];
  let windowsFetched = 0;
  let truncated = false;

  for (const [mStart, mEnd] of coalescedMissing) {
    const windows = splitRangeIntoWindows(mStart, mEnd, interval, barCap);
    for (const w of windows) {
      if (windowsFetched >= maxWindows) {
        truncated = true;
        break;
      }
      windowsFetched += 1;
      const batch = await fetchWindow(w.startMs, w.endMs);
      fetchedCandles.push(...batch);
      completedSubRanges.push([w.startMs, w.endMs]);
    }
    if (truncated) break;
  }

  if (completedSubRanges.length > 0) {
    // Group fetched candles by UTC month and persist updated month chunks
    const byMonth = new Map<string, Candle[]>();
    for (const c of fetchedCandles) {
      const ym = getUtcMonthKey(c.timestamp);
      const list = byMonth.get(ym) || [];
      list.push(c);
      byMonth.set(ym, list);
    }

    const barMs = INTERVAL_MS_MAP[interval] || 300_000;
    for (const m of monthSpecs) {
      const monthFullEnd = Date.UTC(
        new Date(m.startMs).getUTCFullYear(),
        new Date(m.startMs).getUTCMonth() + 1,
        1
      ) - 1;
      const monthCompleted = completedSubRanges
        .map(([s, e]): TimestampRange | null => {
          const cs = Math.max(s, m.startMs);
          const ce = Math.min(monthFullEnd, Math.min(e, monthFullEnd) + barMs - 1);
          return cs <= Math.min(e, monthFullEnd) ? [cs, ce] : null;
        })
        .filter((r): r is TimestampRange => r !== null);

      if (monthCompleted.length === 0 && !byMonth.has(m.yearMonth)) continue;

      const existing = chunksByMonth.get(m.yearMonth);
      const mergedCandles = mergeCandleArrays(existing?.candles || [], byMonth.get(m.yearMonth) || []);
      const updatedRanges = normalizeCoveredRanges([...(existing?.coveredRanges || []), ...monthCompleted]);

      const nextChunk: DiskMonthChunk = {
        symbol: symbol.toUpperCase(),
        interval,
        yearMonth: m.yearMonth,
        coveredRanges: updatedRanges,
        candles: mergedCandles,
        updatedAt: Date.now(),
      };
      cache.writeChunk(providerKey, credentialFingerprint, nextChunk);
      chunksByMonth.set(m.yearMonth, nextChunk);
    }
  }

  const collected: Candle[] = [];
  for (const m of monthSpecs) {
    const chunk = chunksByMonth.get(m.yearMonth);
    if (chunk) {
      collected.push(...chunk.candles);
    }
  }
  const finalCandles = mergeCandleArrays(collected, fetchedCandles).filter(
    (c) => c.timestamp >= startMs && c.timestamp <= endMs
  );

  return {
    candles: finalCandles,
    provider: providerName,
    symbol,
    interval,
    truncated,
    windowsFetched,
    cacheHits,
  };
}

export class TwelveDataDataOptions {
  apiKey: string;
  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }
}

export class TwelveDataProvider implements MarketDataProvider {
  name = 'TwelveData';
  private apiKey: string;
  private options: ProviderRuntimeOptions;

  constructor(apiKey: string, options: ProviderRuntimeOptions = {}) {
    this.apiKey = apiKey.trim();
    this.options = options;
  }

  async fetchCandles(params: {
    symbol: string;
    interval: string;
    start?: string;
    end?: string;
    limit?: number;
  }): Promise<FetchCandlesResult> {
    const retryDelaysMs = this.options.retryDelaysMs ?? [250, 750, 1500];
    const barCap = this.options.providerBarCap ?? PROVIDER_MAX_BARS;
    const requestedLimit =
      !params.start && !params.end && typeof params.limit === 'number' && Number.isFinite(params.limit)
        ? Math.min(barCap, Math.max(1, Math.floor(params.limit)))
        : barCap;

    const intervalMap: Record<string, string> = {
      '1m': '1min',
      '5m': '5min',
      '15m': '15min',
      '30m': '30min',
      '1h': '1h',
      '4h': '4h',
      '1D': '1day',
    };
    const tdInterval = intervalMap[params.interval] || '5min';
    // TwelveData forex/metal pairs require slash notation (e.g. "EUR/USD", "XAU/USD").
    const tdSymbol = params.symbol.trim().replace(/_/g, '/');

    return fetchPagedAndCache({
      providerKey: 'twelvedata',
      credentialFingerprint: computeCredentialFingerprint(this.apiKey),
      providerName: this.name,
      symbol: params.symbol,
      interval: params.interval,
      start: params.start,
      end: params.end,
      options: this.options,
      fetchWindow: async (wStartMs, wEndMs) => {
        let url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(tdSymbol)}&interval=${tdInterval}&outputsize=${requestedLimit}&order=asc&timezone=UTC`;
        if (wStartMs !== undefined) url += `&start_date=${encodeURIComponent(formatUtcDatetime(wStartMs))}`;
        if (wEndMs !== undefined) url += `&end_date=${encodeURIComponent(formatUtcDatetime(wEndMs))}`;

        const res = await fetchWithRetry(
          this.options,
          url,
          { headers: { Authorization: `apikey ${this.apiKey}` } },
          retryDelaysMs,
          'TwelveData'
        );
        const data: any = await res.json();
        if (data?.status === 'error' || (typeof data?.code === 'number' && data.code >= 400)) {
          const codeLabel = data?.code ? ` (${data.code})` : '';
          throw new Error(`TwelveData Error${codeLabel}: ${sanitizeSnippet(data?.message, 'Unknown error', 200)}`);
        }

        const rawValues = data?.values || [];
        return rawValues
          .map((v: any) => ({
            timestamp: Date.parse(String(v.datetime).replace(' ', 'T').replace(/Z$/i, '') + 'Z'),
            open: parseFloat(v.open),
            high: parseFloat(v.high),
            low: parseFloat(v.low),
            close: parseFloat(v.close),
            volume: v.volume ? parseFloat(v.volume) : 0,
          }))
          .filter((c: Candle) => Number.isFinite(c.timestamp) && Number.isFinite(c.close));
      },
    });
  }

  async fetchSymbols(): Promise<Array<{ symbol: string; name: string }>> {
    const res = await safeFetch(
      'https://api.twelvedata.com/forex_pairs',
      { headers: { Authorization: `apikey ${this.apiKey}` } },
      {
        timeoutMs: 10_000,
        maxBytes: 4 * 1024 * 1024,
        isCloudMode: this.options.isCloudMode,
        allowHttpLoopback: false,
        fetchImpl: this.options.fetchImpl,
        lookupFn: this.options.lookupImpl,
      }
    );
    if (!res.ok) return [];
    const data: any = await res.json();
    return (data.data || []).map((item: any) => ({
      symbol: item.symbol,
      name: item.currency_base + ' / ' + item.currency_quote,
    }));
  }
}

export class OandaProvider implements MarketDataProvider {
  name = 'OANDA';
  private apiKey: string;
  private accountId: string;
  private options: ProviderRuntimeOptions;

  constructor(apiKey: string, accountId: string = '', options: ProviderRuntimeOptions = {}) {
    this.apiKey = apiKey.trim();
    this.accountId = accountId.trim();
    this.options = options;
  }

  async fetchCandles(params: {
    symbol: string;
    interval: string;
    start?: string;
    end?: string;
    limit?: number;
  }): Promise<FetchCandlesResult> {
    const retryDelaysMs = this.options.retryDelaysMs ?? [250, 750, 1500];
    const barCap = this.options.providerBarCap ?? PROVIDER_MAX_BARS;
    const requestedLimit =
      !params.start && !params.end && typeof params.limit === 'number' && Number.isFinite(params.limit)
        ? Math.min(barCap, Math.max(1, Math.floor(params.limit)))
        : barCap;

    const oandaSymbol = params.symbol.replace('/', '_');
    const intervalMap: Record<string, string> = {
      '1m': 'M1',
      '5m': 'M5',
      '15m': 'M15',
      '30m': 'M30',
      '1h': 'H1',
      '4h': 'H4',
      '1D': 'D',
    };
    const granularity = intervalMap[params.interval] || 'M5';
    const envMode = this.options.oandaEnvironment ?? 'practice';
    const baseHost =
      envMode === 'live'
        ? 'https://api-fxtrade.oanda.com'
        : 'https://api-fxpractice.oanda.com';

    return fetchPagedAndCache({
      providerKey: `oanda_${envMode}`,
      credentialFingerprint: computeCredentialFingerprint(`${this.apiKey}:${this.accountId}:${envMode}`),
      providerName: this.name,
      symbol: params.symbol,
      interval: params.interval,
      start: params.start,
      end: params.end,
      options: this.options,
      fetchWindow: async (wStartMs, wEndMs) => {
        // Verified OANDA v20 rule: never combine `count` with both `from` and `to`.
        let url = `${baseHost}/v3/instruments/${oandaSymbol}/candles?granularity=${granularity}&price=M`;
        if (wStartMs !== undefined && wEndMs !== undefined) {
          url += `&from=${encodeURIComponent(new Date(wStartMs).toISOString())}&to=${encodeURIComponent(new Date(wEndMs).toISOString())}`;
        } else {
          url += `&count=${requestedLimit}`;
        }

        const res = await fetchWithRetry(
          this.options,
          url,
          { headers: { Authorization: `Bearer ${this.apiKey}` } },
          retryDelaysMs,
          'OANDA'
        );

        const data: any = await res.json();
        return (data.candles || [])
          .filter((c: any) => c.complete !== false)
          .map((c: any) => ({
            timestamp: Date.parse(c.time),
            open: parseFloat(c.mid?.o || '0'),
            high: parseFloat(c.mid?.h || '0'),
            low: parseFloat(c.mid?.l || '0'),
            close: parseFloat(c.mid?.c || '0'),
            volume: parseInt(c.volume || '0', 10),
          }))
          .filter((c: Candle) => Number.isFinite(c.timestamp) && Number.isFinite(c.close));
      },
    });
  }

  async fetchSymbols(): Promise<Array<{ symbol: string; name: string }>> {
    if (!this.accountId) return [];
    const envMode = this.options.oandaEnvironment ?? 'practice';
    const baseHost =
      envMode === 'live'
        ? 'https://api-fxtrade.oanda.com'
        : 'https://api-fxpractice.oanda.com';
    const res = await safeFetch(
      `${baseHost}/v3/accounts/${encodeURIComponent(this.accountId)}/instruments`,
      { headers: { Authorization: `Bearer ${this.apiKey}` } },
      {
        timeoutMs: 10_000,
        maxBytes: 4 * 1024 * 1024,
        isCloudMode: this.options.isCloudMode,
        allowHttpLoopback: false,
        fetchImpl: this.options.fetchImpl,
        lookupFn: this.options.lookupImpl,
      }
    );
    if (!res.ok) return [];
    const data: any = await res.json();
    return (data.instruments || []).map((i: any) => ({
      symbol: i.name.replace('_', '/'),
      name: i.displayName || i.name,
    }));
  }
}

export function getMarketDataProvider(): MarketDataProvider | null {
  // Environment credential fallbacks intentionally removed; Market Data keys come from User Settings / Secrets Vault.
  return null;
}
