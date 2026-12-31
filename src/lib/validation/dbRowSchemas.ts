import { z } from 'zod';
import {
  DEFAULT_USER_SETTINGS,
  DEFAULT_WIDGET_PREFERENCES,
  WidgetFeatureId,
  WidgetPreferences,
} from '../../types/trade';

export interface DbSanitizationEntry {
  table: string;
  repairedFields: number;
  droppedRows: number;
  lastReasons: string[];
}

const sanitizationStats = new Map<string, DbSanitizationEntry>();

export function resetDbSanitizationStats(): void {
  sanitizationStats.clear();
}

export interface DbSanitizationSummary {
  totalQuarantined: number;
  totalRepaired: number;
  byTable: Record<string, number>;
  entries: Record<string, DbSanitizationEntry>;
}

export function getDbSanitizationReport(): DbSanitizationSummary {
  const entries: Record<string, DbSanitizationEntry> = {};
  const byTable: Record<string, number> = {};
  let totalQuarantined = 0;
  let totalRepaired = 0;
  for (const [k, v] of sanitizationStats.entries()) {
    entries[k] = { ...v, lastReasons: [...v.lastReasons] };
    byTable[k] = v.droppedRows;
    totalQuarantined += v.droppedRows;
    totalRepaired += v.repairedFields;
  }
  return { totalQuarantined, totalRepaired, byTable, entries };
}

function recordIssue(table: string, kind: 'repaired' | 'dropped', reason: string): void {
  const entry = sanitizationStats.get(table) || {
    table,
    repairedFields: 0,
    droppedRows: 0,
    lastReasons: [],
  };
  if (kind === 'repaired') {
    entry.repairedFields += 1;
  } else {
    entry.droppedRows += 1;
  }
  if (reason && !entry.lastReasons.includes(reason)) {
    entry.lastReasons = [...entry.lastReasons.slice(-4), reason];
  }
  sanitizationStats.set(table, entry);
}

export function coerceFiniteNumber(val: unknown, fallback: number, table?: string, field?: string): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (val !== undefined && val !== null && table && field) {
    recordIssue(table, 'repaired', `${field}: non-finite number coerced`);
  }
  return fallback;
}

export function coerceOptionalFiniteNumber(
  val: unknown,
  table?: string,
  field?: string
): number | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Number(val.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  if (table && field) {
    recordIssue(table, 'repaired', `${field}: corrupt optional number dropped`);
  }
  return undefined;
}

export function coerceTimestampMs(val: unknown, fallback: number, table?: string, field?: string): number {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Date.parse(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (val !== undefined && val !== null && table && field) {
    recordIssue(table, 'repaired', `${field}: invalid date coerced`);
  }
  return fallback;
}

export function coerceEnum<T extends readonly string[]>(
  val: unknown,
  allowed: T,
  fallback: T[number],
  table?: string,
  field?: string
): T[number] {
  if (typeof val === 'string' && (allowed as readonly string[]).includes(val)) {
    return val as T[number];
  }
  if (val !== undefined && val !== null && table && field) {
    recordIssue(table, 'repaired', `${field}: invalid enum "${String(val)}" fallback`);
  }
  return fallback;
}

export function coerceRecord(val: unknown, table?: string, field?: string): Record<string, any> {
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    return val as Record<string, any>;
  }
  if (val !== undefined && val !== null && table && field) {
    recordIssue(table, 'repaired', `${field}: non-object coerced`);
  }
  return {};
}

export function coerceArray<T = any>(val: unknown, table?: string, field?: string): T[] {
  if (Array.isArray(val)) return val as T[];
  if (val !== undefined && val !== null && table && field) {
    recordIssue(table, 'repaired', `${field}: non-array coerced`);
  }
  return [];
}

const VALID_WIDGET_FEATURES: readonly WidgetFeatureId[] = [
  'account_equity',
  'prop_cushion',
  'kill_zone',
  'open_trades',
  'price_alerts',
  'quick_log',
];

export function sanitizeWidgetPreferences(raw: unknown): WidgetPreferences | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, any>;
  const rawFeatures = Array.isArray(obj.enabledFeatures) ? obj.enabledFeatures : [];
  const enabledFeatures = rawFeatures.filter(
    (f): f is WidgetFeatureId =>
      typeof f === 'string' && (VALID_WIDGET_FEATURES as readonly string[]).includes(f)
  );
  const rawPlatform = obj.preferredPlatform ?? obj.platformTarget;
  const preferredPlatform: 'windows' | 'android' =
    rawPlatform === 'android' ? 'android' : 'windows';
  const refreshRaw = Number(obj.refreshIntervalSec ?? obj.refreshSeconds);
  const refreshIntervalSec =
    Number.isFinite(refreshRaw) && refreshRaw >= 15 && refreshRaw <= 3600
      ? Math.round(refreshRaw)
      : DEFAULT_WIDGET_PREFERENCES.refreshIntervalSec;

  return {
    enabledFeatures:
      enabledFeatures.length > 0 ? Array.from(new Set(enabledFeatures)) : [...DEFAULT_WIDGET_PREFERENCES.enabledFeatures],
    preferredPlatform,
    compactMode: Boolean(obj.compactMode ?? obj.compactDensity ?? DEFAULT_WIDGET_PREFERENCES.compactMode),
    refreshIntervalSec,
  };
}

function zodCoercedNumber(fallback: number) {
  return z.preprocess((v) => coerceFiniteNumber(v, fallback), z.number().finite()).optional().default(fallback);
}

function zodCoercedOptionalNumber() {
  return z.preprocess((v) => coerceOptionalFiniteNumber(v), z.number().finite().optional()).optional();
}

export const DbTradeBaseSchema = z
  .object({
    id: z.union([z.string().min(1), z.number().finite()]),
    entry_price: zodCoercedNumber(0),
    stop_loss_price: zodCoercedNumber(0),
    take_profit_price: zodCoercedNumber(0),
    exit_price: zodCoercedOptionalNumber(),
    risk_percentage: zodCoercedNumber(1.0),
    risk_amount_usd: zodCoercedNumber(0),
    projected_rr: zodCoercedNumber(2.0),
    realized_r: zodCoercedOptionalNumber(),
    pnl_usd: zodCoercedOptionalNumber(),
  })
  .passthrough();

export const DbAccountBaseSchema = z
  .object({
    id: z.union([z.string().min(1), z.number().finite()]),
    initial_balance: zodCoercedNumber(50000),
    current_balance: zodCoercedNumber(50000),
  })
  .passthrough();

export const DbStrategyBaseSchema = z
  .object({
    id: z.union([z.string().min(1), z.number().finite()]),
  })
  .passthrough();

export const DbInstrumentBaseSchema = z
  .object({
    symbol: z.string().trim().min(1),
  })
  .passthrough();

export const DbSettingsBaseSchema = z
  .object({
    username: z.any().optional(),
  })
  .passthrough();

export const DbBacktestRunBaseSchema = z
  .object({
    id: z.union([z.string().min(1), z.number().finite()]),
  })
  .passthrough();

export function validateRowEnvelope<T extends z.ZodTypeAny>(
  schema: T,
  raw: unknown,
  tableName: string
): z.infer<T> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    recordIssue(tableName, 'dropped', 'Row was not a plain object');
    return null;
  }
  const res = schema.safeParse(raw);
  if (!res.success) {
    const issueMsg = res.error.issues[0]?.message || 'Missing primary identifier';
    recordIssue(tableName, 'dropped', issueMsg);
    return null;
  }
  return res.data;
}

export function decodeSafeBatch<TOutput>(
  rows: unknown,
  tableName: string,
  mapper: (row: any) => TOutput,
  envelopeSchema: z.ZodTypeAny
): TOutput[] {
  if (!Array.isArray(rows)) {
    if (rows !== undefined && rows !== null) {
      recordIssue(tableName, 'dropped', 'Expected row array from Supabase');
    }
    return [];
  }
  const out: TOutput[] = [];
  for (const row of rows) {
    const checked = validateRowEnvelope(envelopeSchema, row, tableName);
    if (!checked) continue;
    try {
      out.push(mapper(checked));
    } catch (err: any) {
      recordIssue(tableName, 'dropped', String(err?.message || 'Mapper threw unexpectedly'));
    }
  }
  return out;
}

export function decodeValidatedRows<T extends z.ZodTypeAny>(
  rows: unknown,
  schema: T,
  tableName: string
): { items: Array<z.infer<T>>; quarantinedCount: number } {
  if (!Array.isArray(rows)) {
    if (rows !== undefined && rows !== null) {
      recordIssue(tableName, 'dropped', 'Expected row array');
    }
    return { items: [], quarantinedCount: rows ? 1 : 0 };
  }
  const items: Array<z.infer<T>> = [];
  let quarantinedCount = 0;
  for (const row of rows) {
    const checked = validateRowEnvelope(schema, row, tableName);
    if (!checked) {
      quarantinedCount += 1;
      continue;
    }
    items.push(checked);
  }
  return { items, quarantinedCount };
}

export const SETTINGS_THEME_VALUES = [
  'infinity-gold',
  'light-prism',
  'dark-glacial',
  'obsidian-amber',
  'cyber-gold',
  'titanium-slate',
] as const;

export const SETTINGS_DENSITY_VALUES = ['default', 'compact', 'expanded'] as const;

export const SETTINGS_TIMEFRAME_VALUES = ['1m', '5m', '15m', '1h', '4h', '1D'] as const;

export function sanitizeStringArray(val: unknown, fallback: string[], table?: string, field?: string): string[] {
  if (!Array.isArray(val)) {
    if (val !== undefined && val !== null && table && field) {
      recordIssue(table, 'repaired', `${field}: non-array replaced`);
    }
    return fallback;
  }
  const cleaned = val.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  if (cleaned.length !== val.length && table && field) {
    recordIssue(table, 'repaired', `${field}: non-string entries removed`);
  }
  return cleaned;
}

export const DEFAULT_DIRECTION = 'BUY' as const;
export const DEFAULT_TRADE_STATUS = 'OPEN' as const;
export const DEFAULT_ACCOUNT_TYPE = 'DEMO' as const;
export const DEFAULT_ASSET_CLASS = 'forex' as const;
export const DEFAULT_MIN_CONFLUENCE = DEFAULT_USER_SETTINGS.minConfluenceRequired;
