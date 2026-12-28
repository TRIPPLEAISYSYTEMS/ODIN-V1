import { Candle } from './qualityReport';
import { CandleRecord, getCandleRecordFromIDB, saveCandleRecordToIDB } from '../db';

export type TimestampRange = [number, number];

export interface MonthWindowSpec {
  yearMonth: string; // YYYY-MM UTC
  startMs: number;
  endMs: number;
}

export interface CandleMonthStore {
  get(key: string): Promise<CandleRecord | null>;
  put(record: CandleRecord): Promise<void>;
}

export class MemoryCandleMonthStore implements CandleMonthStore {
  private map = new Map<string, CandleRecord>();

  async get(key: string): Promise<CandleRecord | null> {
    return this.map.get(key) || null;
  }

  async put(record: CandleRecord): Promise<void> {
    this.map.set(record.key, record);
  }
}

export const IndexedDBCandleMonthStore: CandleMonthStore = {
  async get(key: string): Promise<CandleRecord | null> {
    return getCandleRecordFromIDB(key);
  },
  async put(record: CandleRecord): Promise<void> {
    await saveCandleRecordToIDB(record);
  },
};

export function makeMonthCacheKey(symbol: string, interval: string, yearMonth: string): string {
  return `${symbol.trim().toUpperCase()}_${interval}_${yearMonth}`;
}

export function listUtcMonthsInRange(startMs: number, endMs: number): MonthWindowSpec[] {
  if (endMs < startMs) return [];
  const startDate = new Date(startMs);
  let year = startDate.getUTCFullYear();
  let month = startDate.getUTCMonth();

  const endDate = new Date(endMs);
  const endYear = endDate.getUTCFullYear();
  const endMonth = endDate.getUTCMonth();

  const months: MonthWindowSpec[] = [];
  while (year < endYear || (year === endYear && month <= endMonth)) {
    const monthStart = Date.UTC(year, month, 1, 0, 0, 0, 0);
    const nextMonthStart = Date.UTC(year, month + 1, 1, 0, 0, 0, 0);
    const monthEnd = nextMonthStart - 1;
    const clampedStart = Math.max(startMs, monthStart);
    const clampedEnd = Math.min(endMs, monthEnd);
    const ym = `${year}-${String(month + 1).padStart(2, '0')}`;
    if (clampedStart <= clampedEnd) {
      months.push({ yearMonth: ym, startMs: clampedStart, endMs: clampedEnd });
    }
    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
  }
  return months;
}

export function normalizeCoveredRanges(ranges: TimestampRange[]): TimestampRange[] {
  if (ranges.length === 0) return [];
  const sorted = [...ranges]
    .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && s <= e)
    .sort((a, b) => a[0] - b[0]);
  if (sorted.length === 0) return [];

  const merged: TimestampRange[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const [curStart, curEnd] = sorted[i];
    const last = merged[merged.length - 1];
    if (curStart <= last[1] + 1) {
      last[1] = Math.max(last[1], curEnd);
    } else {
      merged.push([curStart, curEnd]);
    }
  }
  return merged;
}

export function getUncoveredSubRanges(
  reqStart: number,
  reqEnd: number,
  coveredRanges: TimestampRange[]
): TimestampRange[] {
  if (reqEnd < reqStart) return [];
  const merged = normalizeCoveredRanges(coveredRanges);
  const missing: TimestampRange[] = [];
  let cursor = reqStart;

  for (const [cStart, cEnd] of merged) {
    if (cEnd < cursor) continue;
    if (cStart > reqEnd) break;
    if (cStart > cursor) {
      missing.push([cursor, Math.min(reqEnd, cStart - 1)]);
    }
    cursor = Math.max(cursor, cEnd + 1);
    if (cursor > reqEnd) break;
  }

  if (cursor <= reqEnd) {
    missing.push([cursor, reqEnd]);
  }
  return missing;
}

export function mergeCandleArrays(existing: Candle[], incoming: Candle[]): Candle[] {
  const byTs = new Map<number, Candle>();
  for (const c of existing) {
    byTs.set(c.timestamp, c);
  }
  for (const c of incoming) {
    byTs.set(c.timestamp, c);
  }
  return Array.from(byTs.values()).sort((a, b) => a.timestamp - b.timestamp);
}

export function getUtcMonthKey(timestamp: number): string {
  const d = new Date(timestamp);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export interface ClientCacheFetchParams {
  symbol: string;
  interval: string;
  start: string;
  end: string;
  fetchRange: (params: {
    symbol: string;
    interval: string;
    start: string;
    end: string;
  }) => Promise<{ candles: Candle[]; truncated?: boolean }>;
  store?: CandleMonthStore;
}

export interface ClientCacheFetchResult {
  candles: Candle[];
  truncated: boolean;
  cachedMonths: string[];
  fetchedMonths: string[];
}

const CLIENT_INTERVAL_MS: Record<string, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '30m': 1_800_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1D': 86_400_000,
};

const inFlightCacheRequests = new Map<string, Promise<ClientCacheFetchResult>>();

export async function fetchCandlesWithClientCache(
  params: ClientCacheFetchParams
): Promise<ClientCacheFetchResult> {
  const store = params.store ?? IndexedDBCandleMonthStore;
  const dedupeKey =
    store === IndexedDBCandleMonthStore
      ? `${params.symbol.trim().toUpperCase()}|${params.interval}|${params.start}|${params.end}`
      : null;

  if (dedupeKey && inFlightCacheRequests.has(dedupeKey)) {
    return inFlightCacheRequests.get(dedupeKey)!;
  }

  const run = async (): Promise<ClientCacheFetchResult> => {
  const barMs = CLIENT_INTERVAL_MS[params.interval] || 300_000;
  const startMs = Date.parse(params.start);
  const endMs = Date.parse(params.end);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs >= endMs) {
    const res = await params.fetchRange({
      symbol: params.symbol,
      interval: params.interval,
      start: params.start,
      end: params.end,
    });
    return {
      candles: mergeCandleArrays([], res.candles),
      truncated: Boolean(res.truncated),
      cachedMonths: [],
      fetchedMonths: [],
    };
  }

  const monthSpecs = listUtcMonthsInRange(startMs, endMs);
  const collected: Candle[] = [];
  const cachedMonths: string[] = [];
  const fetchedMonths: string[] = [];
  let anyTruncated = false;

  for (const m of monthSpecs) {
    const key = makeMonthCacheKey(params.symbol, params.interval, m.yearMonth);
    const existing = await store.get(key);
    const covered: TimestampRange[] = existing?.coveredRanges || [];
    const missingRanges = getUncoveredSubRanges(m.startMs, m.endMs, covered);

    if (missingRanges.length === 0 && existing) {
      cachedMonths.push(m.yearMonth);
      collected.push(
        ...existing.candles.filter((c) => c.timestamp >= m.startMs && c.timestamp <= m.endMs)
      );
      continue;
    }

    fetchedMonths.push(m.yearMonth);
    let mergedCandles = existing?.candles || [];
    let updatedRanges: TimestampRange[] = [...covered];

    for (const [subStart, subEnd] of missingRanges) {
      const res = await params.fetchRange({
        symbol: params.symbol,
        interval: params.interval,
        start: new Date(subStart).toISOString(),
        end: new Date(subEnd).toISOString(),
      });
      if (res.truncated) anyTruncated = true;
      const monthOnly = res.candles.filter((c) => getUtcMonthKey(c.timestamp) === m.yearMonth);
      mergedCandles = mergeCandleArrays(mergedCandles, monthOnly);
      const monthFullEnd = Date.UTC(
        new Date(m.startMs).getUTCFullYear(),
        new Date(m.startMs).getUTCMonth() + 1,
        1
      ) - 1;
      if (!res.truncated) {
        const paddedEnd = Math.min(monthFullEnd, subEnd + barMs - 1);
        updatedRanges = normalizeCoveredRanges([...updatedRanges, [subStart, paddedEnd]]);
      } else if (monthOnly.length > 0) {
        updatedRanges = normalizeCoveredRanges([
          ...updatedRanges,
          [subStart, monthOnly[monthOnly.length - 1].timestamp],
        ]);
      }
    }

    await store.put({
      key,
      symbol: params.symbol.toUpperCase(),
      interval: params.interval,
      yearMonth: m.yearMonth,
      candles: mergedCandles,
      coveredRanges: updatedRanges,
      updatedAt: Date.now(),
    });

    collected.push(
      ...mergedCandles.filter((c) => c.timestamp >= m.startMs && c.timestamp <= m.endMs)
    );
  }

  const finalCandles = mergeCandleArrays([], collected).filter(
    (c) => c.timestamp >= startMs && c.timestamp <= endMs
  );

  return {
    candles: finalCandles,
    truncated: anyTruncated,
    cachedMonths,
    fetchedMonths,
  };
  };

  if (!dedupeKey) {
    return run();
  }

  const promise = run().finally(() => {
    inFlightCacheRequests.delete(dedupeKey);
  });
  inFlightCacheRequests.set(dedupeKey, promise);
  return promise;
}
