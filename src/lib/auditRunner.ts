import { Trade, StrategyPerformanceMetrics, UserSettings, TradingAccount } from '../types/trade';
import * as supabaseMod from './supabase';
import { tradeToDbRecord, dbRecordToTrade } from './tradeMappers';
import { calculateMetrics } from './metrics';
import { evaluateGates } from './riskGate';
import { getTradingDayKey, getTradingDayKeyFromDate } from './tradingDay';
import { nowMicrosIso } from './timestamps';

export interface AuditCheckItem {
  id: string;
  category: 'QUANT_MATH' | 'RISK_GATES' | 'DATABASE_RLS' | 'PERSISTENCE';
  name: string;
  description: string;
  status: 'PASS' | 'FAIL' | 'WARN';
  details: string;
  executionTimeMs: number;
}

export interface SystemAuditReport {
  timestamp: string;
  totalChecks: number;
  passedCount: number;
  warnCount: number;
  failedCount: number;
  overallStatus: 'HEALTHY_VERIFIED' | 'ATTENTION_NEEDED' | 'FAILURES_DETECTED';
  checks: AuditCheckItem[];
  markdownReport: string;
}

export function runFullSystemAudit(
  trades: Trade[],
  account: TradingAccount,
  settings: UserSettings,
  metrics: StrategyPerformanceMetrics
): SystemAuditReport {
  const checks: AuditCheckItem[] = [];
  const startTotal = performance.now();

  // Filter live trades for this specific account
  const accountTrades = trades.filter((t) => (!t.accountId || t.accountId === account.id) && !t.isBacktest && t.source !== 'AI_HYPOTHETICAL');

  // 1. Quantitative Math Engine Invariance
  const t1 = performance.now();
  const recomputed = calculateMetrics(accountTrades, account.initialBalance, {
    minConfluenceRequired: settings.minConfluenceRequired,
    maxDailyLosses: settings.maxDailyLosses,
    maxDailyTrades: settings.maxDailyTrades,
    timezone: settings.timezone,
    rolloverHourUTC: settings.rolloverHourUTC,
  });

  const mathPassed =
    recomputed.winRate === metrics.winRate &&
    recomputed.netR === metrics.netR &&
    recomputed.netPnLUSD === metrics.netPnLUSD &&
    recomputed.maxDrawdownR === metrics.maxDrawdownR;

  checks.push({
    id: 'MATH-01',
    category: 'QUANT_MATH',
    name: 'Deterministic Win Rate, Net R & Drawdown Engine Invariance',
    description: 'Ensures live metrics match single source-of-truth calculateMetrics engine.',
    status: mathPassed ? 'PASS' : 'FAIL',
    details: `Account "${account.name}": Win Rate = ${metrics.winRate}% (Recomputed: ${recomputed.winRate}%), Net R = ${metrics.netR}R (Recomputed: ${recomputed.netR}R), Max DD = ${metrics.maxDrawdownR}R (Recomputed: ${recomputed.maxDrawdownR}R).`,
    executionTimeMs: Number((performance.now() - t1).toFixed(2)),
  });

  // 2. Risk Gate Evaluation
  const t2 = performance.now();
  const rollover = settings.rolloverHourUTC ?? 0;
  const tz = settings.timezone || 'UTC';
  const today = getTradingDayKeyFromDate(new Date(), rollover, tz);
  const todayLosses = accountTrades.filter(
    (t) => getTradingDayKey(t.date, t.timeUTC, rollover, tz) === today && t.status === 'LOSS'
  ).length;
  const maxLossesAllowed = settings.maxDailyLosses || 3;
  const isLossCapCorrect = metrics.isDailyLossCapTripped === (todayLosses >= maxLossesAllowed);

  // Test dummy gate evaluation
  const testGateResult = evaluateGates(
    {
      direction: 'BUY',
      entryPrice: 100,
      stopLossPrice: 90,
      takeProfitPrice: 120,
      riskPercentage: 1.0,
      date: today,
    },
    { account, settings, existingTrades: accountTrades }
  );

  const riskGatesPassed = isLossCapCorrect && (todayLosses < maxLossesAllowed ? testGateResult.allowed : !testGateResult.allowed);

  checks.push({
    id: 'RISK-01',
    category: 'RISK_GATES',
    name: `Daily Loss Cap Gate (${maxLossesAllowed} Losses Cap)`,
    description: 'Validates that daily loss cap enforcement matches user settings and evaluates live gate rules.',
    status: riskGatesPassed ? 'PASS' : 'FAIL',
    details: `Today losses: ${todayLosses}/${maxLossesAllowed}. Daily loss cap tripped: ${metrics.isDailyLossCapTripped ? 'YES' : 'NO'}. Test gate allowed: ${testGateResult.allowed ? 'YES' : 'NO'}.`,
    executionTimeMs: Number((performance.now() - t2).toFixed(2)),
  });

  // 3. Database Schema Mapper Integrity
  const t3 = performance.now();
  let mappersPassed = true;
  let mappersDetails = '';

  const sampleTrade: Trade = accountTrades[0] || {
    id: 'tr-audit-sample',
    accountId: account.id,
    pair: 'XAU/USD',
    direction: 'BUY',
    date: today,
    timeUTC: '08:00',
    entryPrice: 2700,
    stopLossPrice: 2690,
    takeProfitPrice: 2730,
    riskPercentage: 1.0,
    accountEquity: 50000,
    riskAmountUSD: 500,
    projectedRR: 3.0,
    status: 'WIN',
    rules: { mssConfirmed: true },
    ruleComplianceScore: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  try {
    const dbRow = tradeToDbRecord(sampleTrade, '00000000-0000-0000-0000-000000000000');
    const restored = dbRecordToTrade(dbRow);

    mappersPassed =
      restored.id === sampleTrade.id &&
      restored.pair === sampleTrade.pair &&
      restored.direction === sampleTrade.direction &&
      restored.status === sampleTrade.status &&
      Math.abs(restored.entryPrice - sampleTrade.entryPrice) < 0.0001;

    mappersDetails = mappersPassed
      ? `Round-trip mapper test passed on trade ${sampleTrade.id}.`
      : `Mapper mismatch on trade ${sampleTrade.id}.`;
  } catch (err: any) {
    mappersPassed = false;
    mappersDetails = `Mapper error: ${err?.message || err}`;
  }

  checks.push({
    id: 'DB-01',
    category: 'DATABASE_RLS',
    name: 'Bidirectional Database Mapper Round-Trip Integrity',
    description: 'Executes actual round-trip serialization between Trade model and database row format.',
    status: mappersPassed ? 'PASS' : 'FAIL',
    details: mappersDetails,
    executionTimeMs: Number((performance.now() - t3).toFixed(2)),
  });

  // 4. Supabase Connection Status
  const t4 = performance.now();
  const configured = Boolean(supabaseMod.isSupabaseConfigured);
  checks.push({
    id: 'DB-02',
    category: 'DATABASE_RLS',
    name: 'Supabase Cloud Connection Credentials',
    description: 'Checks whether Supabase PostgreSQL endpoints are configured.',
    status: configured ? 'PASS' : 'WARN',
    details: configured
      ? 'Supabase PostgreSQL cloud active.'
      : 'Supabase credentials not configured. Configure Supabase in Settings → Integrations & Secrets or server runtime config. Operating in IndexedDB local mode.',
    executionTimeMs: Number((performance.now() - t4).toFixed(2)),
  });

  const passedCount = checks.filter((c) => c.status === 'PASS').length;
  const warnCount = checks.filter((c) => c.status === 'WARN').length;
  const failedCount = checks.filter((c) => c.status === 'FAIL').length;

  const overallStatus: SystemAuditReport['overallStatus'] =
    failedCount > 0 ? 'FAILURES_DETECTED' : warnCount > 0 ? 'ATTENTION_NEEDED' : 'HEALTHY_VERIFIED';

  const timestamp = nowMicrosIso();

  const markdownReport = `# ODIN SYSTEM REAL-TIME AUDIT REPORT
**Timestamp (UTC)**: ${timestamp}  
**Account**: ${account.name} (${account.type})  
**Overall Status**: ${overallStatus}  
**Passed**: ${passedCount} | **Warnings**: ${warnCount} | **Failed**: ${failedCount}  
**Execution Latency**: ${(performance.now() - startTotal).toFixed(2)} ms

---

## Executed System Diagnostics

| ID | Category | Name | Status | Latency | Details |
|:---|:---|:---|:---:|:---:|:---|
${checks.map((c) => `| \`${c.id}\` | ${c.category} | ${c.name} | **${c.status}** | ${c.executionTimeMs}ms | ${c.details} |`).join('\n')}
`;

  return {
    timestamp,
    totalChecks: checks.length,
    passedCount,
    warnCount,
    failedCount,
    overallStatus,
    checks,
    markdownReport,
  };
}

export function downloadAuditReport(report: SystemAuditReport) {
  const blob = new Blob([report.markdownReport], { type: 'text/markdown;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `ODIN_System_Audit_Report_${report.timestamp.split('T')[0]}.md`;
  link.click();
  URL.revokeObjectURL(url);
}
