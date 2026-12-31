import { z } from 'zod';
import { Trade, TradingAccount, CustomStrategy } from '../types/trade';
import { formatMicrosIso, formatMicrosTimeUTC } from './time/microseconds';
import { reconcileTradePnL } from './executionEngine';
import type { CostAssumptionProfile, CostAssumptionTier } from '../types/execution';

export const TradeZodSchema = z.object({
  id: z.string(),
  accountId: z.string().optional(),
  isBacktest: z.boolean().default(false),
  date: z.string(),
  timeUTC: z.string().optional().default('00:00'),
  pair: z.string(),
  direction: z.enum(['BUY', 'SELL']),
  htfBias: z.string().optional().default('Bullish'),
  zone: z.string().optional().default('Discount'),
  poiType: z.string().optional().default('Order Block'),
  timeframeLTF: z.string().optional().default('5m'),
  timeframeMTF: z.string().optional().default('15m'),
  timeframeHTF: z.string().optional().default('4h'),
  entryPrice: z.number(),
  stopLossPrice: z.number(),
  takeProfitPrice: z.number(),
  exitPrice: z.number().optional().nullable(),
  riskPercentage: z.number().default(1.0),
  accountEquity: z.number().optional(),
  riskAmountUSD: z.number().optional(),
  projectedRR: z.number().default(2.0),
  realizedR: z.number().optional().nullable(),
  pnlUSD: z.number().optional().nullable(),
  status: z.enum(['WIN', 'LOSS', 'BREAKEVEN', 'OPEN']),
  rules: z.record(z.string(), z.boolean()).default({}),
  ruleComplianceScore: z.number().default(0),
  screenshots: z.array(z.any()).default([]),
  mindset: z.string().default('Calm & Objective'),
  notes: z.string().optional().default(''),
  lessonsLearned: z.string().optional().default(''),
  tags: z.array(z.string()).default([]),
  source: z.string().optional(),
  session: z.string().optional(),
  strategyId: z.string().optional(),
  customRules: z.record(z.string(), z.boolean()).optional(),
  gateOverrides: z
    .array(
      z.object({
        rule: z.string(),
        reason: z.string(),
        timestamp: z.number(),
      })
    )
    .optional(),
  tracking: z.any().optional(),
  mt5Execution: z.any().optional(),
  execution: z.any().optional(),
  rawBrokerEvents: z.array(z.any()).optional(),
  auditTrail: z.array(z.any()).optional(),
  createdAtMicros: z.string().optional(),
  updatedAtMicros: z.string().optional(),
  closedAtMicros: z.string().optional(),
  createdAt: z.number().optional().default(() => Date.now()),
  updatedAt: z.number().optional().default(() => Date.now()),
});

export interface ExportDataPayload {
  schemaVersion: number;
  exportedAt: string;
  trades: Trade[];
  accounts: TradingAccount[];
  strategies: CustomStrategy[];
}

const DISALLOWED_BACKUP_KEYS = new Set([
  'settings',
  'aiconfig',
  'marketdataconfig',
  'calendarconfig',
  'webhookconfig',
  'supabaseoverride',
  'apikey',
  'api_key',
  'secrettoken',
  'secret_token',
  'secret',
  'anonkey',
  'anon_key',
  'password',
  'privatekey',
  'private_key',
  'accesstoken',
  'refreshtoken',
]);

function scrubCredentialsDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => scrubCredentialsDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (DISALLOWED_BACKUP_KEYS.has(key.toLowerCase())) {
        continue;
      }
      out[key] = scrubCredentialsDeep(val);
    }
    return out as T;
  }
  return value;
}

/**
 * Builds a sanitized backup export payload guaranteed to exclude settings, API keys,
 * webhook secrets, and any credential-like properties.
 */
export function buildSafeExportPayload(input: {
  trades: Trade[];
  accounts: TradingAccount[];
  strategies: CustomStrategy[];
  exportedAt?: string;
}): ExportDataPayload {
  return {
    schemaVersion: 1,
    exportedAt: input.exportedAt ? formatMicrosIso(input.exportedAt) : formatMicrosIso(Date.now()),
    trades: scrubCredentialsDeep(input.trades || []),
    accounts: scrubCredentialsDeep(input.accounts || []),
    strategies: scrubCredentialsDeep(input.strategies || []),
  };
}

export type ImportMode = 'merge' | 'replace';

export interface ImportCounts {
  totalRows: number;
  newCount: number;
  duplicateCount: number;
  invalidCount: number;
}

export interface ImportPreview {
  validTrades: Trade[];
  newTrades: Trade[];
  duplicateTrades: Trade[];
  errors: { row: number; error: string }[];
  counts: ImportCounts;
  accounts?: TradingAccount[];
  strategies?: CustomStrategy[];
}

export function validateAndParseImportData(jsonString: string): {
  validTrades: Trade[];
  errors: { row: number; error: string }[];
  accounts?: TradingAccount[];
  strategies?: CustomStrategy[];
} {
  let parsed: any;
  try {
    parsed = JSON.parse(jsonString);
  } catch (err: any) {
    throw new Error(`JSON Syntax Error: ${err?.message || 'Invalid JSON file'}`);
  }

  const validTrades: Trade[] = [];
  const errors: { row: number; error: string }[] = [];

  let rawTrades: any[] = [];
  let accounts: TradingAccount[] | undefined = undefined;
  let strategies: CustomStrategy[] | undefined = undefined;

  if (Array.isArray(parsed)) {
    rawTrades = parsed;
  } else if (typeof parsed === 'object' && parsed !== null && Array.isArray(parsed.trades)) {
    rawTrades = parsed.trades;
    if (Array.isArray(parsed.accounts)) accounts = scrubCredentialsDeep(parsed.accounts);
    if (Array.isArray(parsed.strategies)) strategies = scrubCredentialsDeep(parsed.strategies);
  } else {
    throw new Error('Invalid backup file format: expected array of trades or backup payload object.');
  }

  rawTrades.forEach((item, index) => {
    const result = TradeZodSchema.safeParse(scrubCredentialsDeep(item));
    if (result.success) {
      validTrades.push(scrubCredentialsDeep(result.data) as unknown as Trade);
    } else {
      errors.push({
        row: index + 1,
        error: result.error.issues.map((e: any) => `${e.path.join('.')}: ${e.message}`).join('; '),
      });
    }
  });

  return { validTrades, errors, accounts, strategies };
}

export function previewImportData(jsonString: string, existingTrades: Trade[]): ImportPreview {
  const parsed = validateAndParseImportData(jsonString);
  const existingIds = new Set(existingTrades.map((t) => t.id));
  const seenImportIds = new Set<string>();
  const newTrades: Trade[] = [];
  const duplicateTrades: Trade[] = [];

  for (const trade of parsed.validTrades) {
    if (existingIds.has(trade.id) || seenImportIds.has(trade.id)) {
      duplicateTrades.push(trade);
    } else {
      seenImportIds.add(trade.id);
      newTrades.push(trade);
    }
  }

  return {
    validTrades: parsed.validTrades,
    newTrades,
    duplicateTrades,
    errors: parsed.errors,
    counts: {
      totalRows: parsed.validTrades.length + parsed.errors.length,
      newCount: newTrades.length,
      duplicateCount: duplicateTrades.length,
      invalidCount: parsed.errors.length,
    },
    accounts: parsed.accounts,
    strategies: parsed.strategies,
  };
}

export function applyImportPlan(
  existingTrades: Trade[],
  preview: ImportPreview,
  options: { mode: ImportMode; confirmReplace?: boolean } = { mode: 'merge' }
): {
  success: boolean;
  trades: Trade[];
  addedCount: number;
  skippedDuplicates: number;
  invalidCount: number;
  errors: { row: number; error: string }[];
  message: string;
} {
  if (options.mode === 'replace' && !options.confirmReplace) {
    return {
      success: false,
      trades: existingTrades,
      addedCount: 0,
      skippedDuplicates: 0,
      invalidCount: preview.counts.invalidCount,
      errors: preview.errors,
      message: 'Replace mode requires explicit confirmation.',
    };
  }

  if (preview.validTrades.length === 0 && preview.errors.length > 0) {
    return {
      success: false,
      trades: existingTrades,
      addedCount: 0,
      skippedDuplicates: 0,
      invalidCount: preview.errors.length,
      errors: preview.errors,
      message: `Import failed with ${preview.errors.length} invalid row(s): Row ${preview.errors[0].row}: ${preview.errors[0].error}`,
    };
  }

  const invalidNote =
    preview.errors.length > 0
      ? ` Invalid rows (${preview.errors.length}): ${preview.errors.map((e) => `Row ${e.row} (${e.error})`).join('; ')}.`
      : '';

  if (options.mode === 'replace') {
    const dedupMap = new Map<string, Trade>();
    for (const t of preview.validTrades) {
      dedupMap.set(t.id, t);
    }
    const replaced = Array.from(dedupMap.values());
    return {
      success: true,
      trades: replaced,
      addedCount: replaced.length,
      skippedDuplicates: preview.validTrades.length - replaced.length,
      invalidCount: preview.errors.length,
      errors: preview.errors,
      message: `Replaced journal with ${replaced.length} trade(s).${invalidNote}`,
    };
  }

  // Merge mode: preserve existing trades and append only non-duplicate IDs
  const merged = [...preview.newTrades, ...existingTrades];
  return {
    success: true,
    trades: merged,
    addedCount: preview.newTrades.length,
    skippedDuplicates: preview.duplicateTrades.length,
    invalidCount: preview.errors.length,
    errors: preview.errors,
    message: `Merged ${preview.newTrades.length} new trade(s), skipped ${preview.duplicateTrades.length} duplicate(s), ${preview.errors.length} invalid.${invalidNote}`,
  };
}

/**
 * Escapes a string field safely for CSV export.
 */
function escapeCsvField(val: any): string {
  if (val === null || val === undefined) return '""';
  const str = String(val).replace(/"/g, '""');
  return `"${str}"`;
}

export function exportToCSV(
  trades: Trade[],
  options?: { costAssumptionTier?: CostAssumptionTier; costProfiles?: CostAssumptionProfile[] }
): void {
  if (trades.length === 0) return;

  const headers = [
    'ID',
    'AccountId',
    'Timestamp_UTC_Micros',
    'UpdatedAt_Micros',
    'ClosedAt_Micros',
    'Record_Updated_At_UTC',
    'Closed_At_UTC',
    'Signal_Created_At_UTC',
    'Order_Submitted_At_UTC',
    'Entry_Fill_At_UTC',
    'Exit_Fill_At_UTC',
    'Provenance',
    'Order_State',
    'Date',
    'Time_UTC',
    'Pair',
    'Direction',
    'Status',
    'Entry_Price',
    'SL_Price',
    'TP_Price',
    'Exit_Price',
    'Filled_Quantity',
    'Risk_Pct',
    'Projected_RR',
    'Realized_R',
    'PnL_USD',
    'Gross_PnL_Reconciled',
    'Actual_Fees',
    'Fee_Status',
    'Estimated_Costs_USD',
    'Net_PnL_Reconciled',
    'Cost_Mode',
    'Compliance_Score',
    'Mindset',
    'Notes',
    'Lessons_Learned',
  ];

  const rows = trades.map((t) => {
    const createdMicros = formatMicrosIso(t.createdAtMicros || t.createdAt);
    const updatedMicros = formatMicrosIso(t.updatedAtMicros || t.updatedAt);
    const explicitClosedMicros = t.closedAtMicros || t.tracking?.closedAtMicros;
    const closedMicros = explicitClosedMicros ? formatMicrosIso(explicitClosedMicros) : '';
    const recon = reconcileTradePnL(t, {
      costAssumptionTier: options?.costAssumptionTier || 'OFF',
      costProfiles: options?.costProfiles,
    });
    const ts = t.execution?.timestamps;
    const recordUpdatedAt = formatMicrosIso(
      ts?.recordUpdatedAt || t.updatedAtMicros || t.updatedAt
    );
    const signalCreatedAt = ts?.signalCreatedAt || '';
    const orderSubmittedAt = ts?.orderSubmittedAt || '';
    const entryFillAt = t.execution?.entryFills?.[0]?.executedAt || 'UNKNOWN';
    const exitFillAt =
      t.execution?.exitFills && t.execution.exitFills.length > 0
        ? t.execution.exitFills[t.execution.exitFills.length - 1].executedAt
        : 'UNKNOWN';
    const closedAtUtc = closedMicros
      ? closedMicros
      : exitFillAt !== 'UNKNOWN'
        ? exitFillAt
        : 'UNKNOWN';
    const filledQty =
      recon.filledEntryQuantity !== null && recon.filledEntryQuantity > 0
        ? recon.filledEntryQuantity
        : '';
    return [
      escapeCsvField(t.id),
      escapeCsvField(t.accountId || 'acc-demo-primary'),
      escapeCsvField(createdMicros),
      escapeCsvField(updatedMicros),
      escapeCsvField(closedMicros),
      escapeCsvField(recordUpdatedAt),
      escapeCsvField(closedAtUtc),
      escapeCsvField(signalCreatedAt),
      escapeCsvField(orderSubmittedAt),
      escapeCsvField(entryFillAt),
      escapeCsvField(exitFillAt),
      escapeCsvField(recon.provenance),
      escapeCsvField(recon.orderState),
      escapeCsvField(t.date),
      escapeCsvField(formatMicrosTimeUTC(createdMicros)),
      escapeCsvField(t.pair),
      escapeCsvField(t.direction),
      escapeCsvField(t.status),
      t.entryPrice,
      t.stopLossPrice,
      t.takeProfitPrice,
      t.exitPrice ?? '',
      filledQty,
      t.riskPercentage,
      t.projectedRR,
      t.realizedR ?? '',
      t.pnlUSD ?? '',
      escapeCsvField(recon.grossPnL.status === 'KNOWN' ? recon.grossPnL.value ?? 'UNKNOWN' : 'UNKNOWN'),
      escapeCsvField(recon.actualFees.status === 'KNOWN' ? recon.actualFees.value ?? 'UNKNOWN' : 'UNKNOWN'),
      escapeCsvField(recon.actualFees.status),
      recon.estimatedCosts.status === 'ESTIMATED' ? recon.estimatedCosts.value ?? '' : '',
      escapeCsvField(
        recon.netPnL.status === 'KNOWN' || recon.netPnL.status === 'ESTIMATED'
          ? recon.netPnL.value ?? 'UNKNOWN'
          : 'UNKNOWN'
      ),
      escapeCsvField(options?.costAssumptionTier || 'OFF'),
      `${t.ruleComplianceScore}/10`,
      escapeCsvField(t.mindset),
      escapeCsvField(t.notes || ''),
      escapeCsvField(t.lessonsLearned || ''),
    ];
  });

  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `ODIN_Trading_Journal_${new Date().toISOString().split('T')[0]}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
