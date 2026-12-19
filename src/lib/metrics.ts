import { Trade } from '../types/trade';
import { getTradingDayKey, getTradingDayKeyFromDate } from './tradingDay';

export interface CalculatedMetrics {
  totalTrades: number;
  closedTradesCount: number;
  openTradesCount: number;
  winCount: number;
  lossCount: number;
  beCount: number;
  winRate: number; // Percentage e.g. 66.7
  netR: number; // Net R multiple e.g. 10.5
  netPnLUSD: number; // Net PnL in USD
  profitFactor: number; // USD-based (gross win / gross loss)
  avgWinR: number;
  avgLossR: number;
  expectancyR: number;
  maxDrawdownR: number; // Peak-to-trough in R units
  maxDrawdownPercent: number; // Peak-to-trough from peak equity series (%)
  ruleComplianceRate: number; // Average compliance score out of 10 (%)
  minConfluencePassRate: number; // % of trades meeting minConfluenceRequired
  todayTradesCount: number;
  todayLossCount: number;
  todayPnLUSD: number;
  isDailyLossCapTripped: boolean;
  isDailyTradeCapReached: boolean;
}

const TIME_REGEX = /^([0-1][0-9]|2[0-3]):[0-5][0-9]$/;

/**
 * Robustly parses trade date and time into a UTC millisecond timestamp.
 * Fallbacks to '00:00' if HH:MM is invalid or missing.
 * Uses createdAt for stable tiebreaking when timestamps are identical.
 */
export function getTradeTimestamp(trade: Trade): number {
  const dateStr = trade.date || '1970-01-01';
  let timeStr = (trade.timeUTC || '').trim();
  if (!TIME_REGEX.test(timeStr)) {
    timeStr = '00:00';
  }
  const isoStr = `${dateStr}T${timeStr}:00Z`;
  const parsed = new Date(isoStr).getTime();
  return isNaN(parsed) ? (trade.createdAt || 0) : parsed;
}

/**
 * Sorts trades strictly chronologically with stable tiebreak.
 */
export function sortTradesChronologically(trades: Trade[]): Trade[] {
  return [...trades].sort((a, b) => {
    const timeA = getTradeTimestamp(a);
    const timeB = getTradeTimestamp(b);
    if (timeA !== timeB) return timeA - timeB;
    return (a.createdAt || 0) - (b.createdAt || 0);
  });
}

/**
 * Computes trade R realized or projected.
 */
export function getTradeR(trade: Trade): number {
  if (typeof trade.realizedR === 'number' && Number.isFinite(trade.realizedR)) {
    return trade.realizedR;
  }
  if (trade.status === 'WIN') {
    return typeof trade.projectedRR === 'number' && Number.isFinite(trade.projectedRR) ? trade.projectedRR : 2.0;
  }
  if (trade.status === 'LOSS') return -1.0;
  return 0.0;
}

/**
 * Computes trade PnL in USD.
 */
export function getTradePnLUSD(trade: Trade): number {
  if (typeof trade.pnlUSD === 'number' && Number.isFinite(trade.pnlUSD)) {
    return trade.pnlUSD;
  }
  const r = getTradeR(trade);
  const riskUSD = typeof trade.riskAmountUSD === 'number' && Number.isFinite(trade.riskAmountUSD) ? trade.riskAmountUSD : 500;
  const pnl = r * riskUSD;
  return Number.isFinite(pnl) ? pnl : 0;
}

/**
 * Single Source of Truth Metrics Calculation Engine.
 * 
 * - Strictly excludes backtests (isBacktest === true) and AI_HYPOTHETICAL trades from live metrics.
 * - Sorts trades chronologically before computing drawdown so order of insertion does not affect metrics.
 * - Profit factor is USD-based when PnL USD is present, falling back to R-based.
 * - Max drawdown percent is derived from the true equity series.
 */
export function calculateMetrics(
  trades: Trade[],
  initialBalance: number = 50000,
  options?: {
    minConfluenceRequired?: number;
    maxDailyLosses?: number;
    maxDailyTrades?: number;
    timezone?: string;
    rolloverHourUTC?: number;
    targetDateStr?: string;
    transactions?: { amount: number; type: 'DEPOSIT' | 'WITHDRAWAL'; timestamp: number }[];
  }
): CalculatedMetrics {
  const minConfluenceRequired = options?.minConfluenceRequired ?? 7;
  const maxDailyLosses = options?.maxDailyLosses ?? 3;
  const maxDailyTrades = options?.maxDailyTrades ?? 5;

  // RULE 3: Exclude backtests everywhere in live metrics
  const liveTrades = trades.filter((t) => !t.isBacktest && t.source !== 'AI_HYPOTHETICAL');
  const totalTrades = liveTrades.length;

  const closedTrades = liveTrades.filter((t) => t.status !== 'OPEN');
  const openTrades = liveTrades.filter((t) => t.status === 'OPEN');

  const winTrades = closedTrades.filter((t) => t.status === 'WIN');
  const lossTrades = closedTrades.filter((t) => t.status === 'LOSS');
  const beTrades = closedTrades.filter((t) => t.status === 'BREAKEVEN');

  const winCount = winTrades.length;
  const lossCount = lossTrades.length;
  const beCount = beTrades.length;
  const closedCount = closedTrades.length;

  const winRate = closedCount > 0 ? Number(((winCount / closedCount) * 100).toFixed(1)) : 0;

  let netR = 0;
  let netPnLUSD = 0;
  let grossWinUSD = 0;
  let grossLossUSD = 0;
  let totalWinR = 0;
  let totalLossR = 0;
  let totalRuleScore = 0;
  let confluencePassCount = 0;

  closedTrades.forEach((t) => {
    const r = getTradeR(t);
    const pnl = getTradePnLUSD(t);

    netR += r;
    netPnLUSD += pnl;

    if (pnl > 0) grossWinUSD += pnl;
    if (pnl < 0) grossLossUSD += Math.abs(pnl);

    if (r > 0) totalWinR += r;
    if (r < 0) totalLossR += Math.abs(r);

    const score = t.ruleComplianceScore !== undefined ? t.ruleComplianceScore : 0;
    totalRuleScore += score;
    if (score >= minConfluenceRequired) {
      confluencePassCount += 1;
    }
  });

  // Definition 1: Profit factor (USD-based when pnlUSD present, else R-based)
  let profitFactor = 0;
  if (grossLossUSD > 0) {
    profitFactor = Number((grossWinUSD / grossLossUSD).toFixed(2));
  } else if (grossWinUSD > 0) {
    profitFactor = 99.0;
  } else if (totalLossR > 0) {
    profitFactor = Number((totalWinR / totalLossR).toFixed(2));
  } else if (totalWinR > 0) {
    profitFactor = 99.0;
  }

  const avgWinR = winCount > 0 ? Number((totalWinR / winCount).toFixed(2)) : 0;
  const avgLossR = lossCount > 0 ? Number((totalLossR / lossCount).toFixed(2)) : 1.0;
  const expectancyR = closedCount > 0 ? Number((netR / closedCount).toFixed(2)) : 0;

  // Definition 2: Compliance rates
  // Average compliance score as percentage (sum of scores / (closedCount * 10)) * 100
  const ruleComplianceRate = closedCount > 0 ? Math.round((totalRuleScore / (closedCount * 10)) * 100) : 100;
  // % of trades meeting minConfluenceRequired
  const minConfluencePassRate = closedCount > 0 ? Math.round((confluencePassCount / closedCount) * 100) : 100;

  // Chronological sort for peak-to-trough drawdown calculation
  const chronologicalClosedTrades = sortTradesChronologically(closedTrades);

  let peakAccumulatedR = 0;
  let currentAccumulatedR = 0;
  let maxDrawdownR = 0;

  let peakEquity = initialBalance;
  let currentEquity = initialBalance;
  let maxDrawdownPercent = 0;

  // Process chronological closed trades to compute drawdown invariant to order
  chronologicalClosedTrades.forEach((t) => {
    const r = getTradeR(t);
    const pnl = getTradePnLUSD(t);

    currentAccumulatedR += r;
    if (currentAccumulatedR > peakAccumulatedR) {
      peakAccumulatedR = currentAccumulatedR;
    }
    const ddR = peakAccumulatedR - currentAccumulatedR;
    if (ddR > maxDrawdownR) {
      maxDrawdownR = ddR;
    }

    currentEquity += pnl;
    if (currentEquity > peakEquity) {
      peakEquity = currentEquity;
    }
    const ddPercent = peakEquity > 0 ? ((peakEquity - currentEquity) / peakEquity) * 100 : 0;
    if (ddPercent > maxDrawdownPercent) {
      maxDrawdownPercent = ddPercent;
    }
  });

  // "Today" trade filtering honoring rolloverHourUTC and timezone
  const rolloverHourUTC = options?.rolloverHourUTC ?? 0;
  const timezone = options?.timezone || 'UTC';
  const todayStr = options?.targetDateStr || getTradingDayKeyFromDate(new Date(), rolloverHourUTC, timezone);
  const todayTrades = liveTrades.filter(
    (t) => getTradingDayKey(t.date, t.timeUTC, rolloverHourUTC, timezone) === todayStr
  );
  const todayTradesCount = todayTrades.length;
  const todayLossCount = todayTrades.filter((t) => t.status === 'LOSS').length;
  const todayPnLUSD = todayTrades.reduce((sum, t) => sum + getTradePnLUSD(t), 0);

  const isDailyLossCapTripped = todayLossCount >= maxDailyLosses;
  const isDailyTradeCapReached = todayTradesCount >= maxDailyTrades;

  return {
    totalTrades,
    closedTradesCount: closedCount,
    openTradesCount: openTrades.length,
    winCount,
    lossCount,
    beCount,
    winRate,
    netR: Number(netR.toFixed(2)),
    netPnLUSD: Math.round(netPnLUSD),
    profitFactor: Math.min(99.0, profitFactor),
    avgWinR,
    avgLossR,
    expectancyR,
    maxDrawdownR: Number(maxDrawdownR.toFixed(2)),
    maxDrawdownPercent: Number(maxDrawdownPercent.toFixed(1)),
    ruleComplianceRate,
    minConfluencePassRate,
    todayTradesCount,
    todayLossCount,
    todayPnLUSD: Math.round(todayPnLUSD),
    isDailyLossCapTripped,
    isDailyTradeCapReached,
  };
}

export interface AnalyticsTradeRow {
  id: string;
  positionId?: string;
  symbol: string;
  direction: 'BUY' | 'SELL';
  entryTime: number;
  exitTime: number;
  netPnlUSD: number;
  realizedR: number;
}

export interface DailyReturnEntry {
  date: string;
  startBalance: number;
  endBalance: number;
  pnlUSD: number;
  returnRatio: number;
}

export interface MonthlyReturnCell {
  year: number;
  month: number; // 1..12
  key: string; // YYYY-MM
  startBalance: number;
  netPnlUSD: number;
  returnPercent: number;
  tradesCount: number;
}

export interface AnalyticsBreakdownBucket {
  key: string;
  tradesCount: number;
  winCount: number;
  lossCount: number;
  winRatePercent: number;
  netPnlUSD: number;
  netR: number;
  profitFactor: number;
}

export interface RHistogramBucket {
  label: string;
  minR: number;
  maxR: number;
  count: number;
}

export interface UnderwaterPoint {
  timestamp: number;
  equity: number;
  drawdownUSD: number;
  drawdownPercent: number;
  underwaterPercent: number; // <= 0
}

export interface BacktestAnalyticsResult {
  positionCount: number;
  sharpeRatio: number;
  sortinoRatio: number;
  dailyReturns: DailyReturnEntry[];
  monthlyReturns: MonthlyReturnCell[];
  breakdowns: {
    byInstrument: AnalyticsBreakdownBucket[];
    bySession: AnalyticsBreakdownBucket[];
    byWeekday: AnalyticsBreakdownBucket[];
    byHour: AnalyticsBreakdownBucket[];
    byDirection: AnalyticsBreakdownBucket[];
  };
  rHistogram: RHistogramBucket[];
  underwaterCurve: UnderwaterPoint[];
}

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parseUtcMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return ((h || 0) * 60) + (m || 0);
}

function classifyUtcSession(
  timestamp: number,
  sessions?: Array<{ name: string; startUTC: string; endUTC: string }>
): string {
  const d = new Date(timestamp);
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();

  if (sessions && sessions.length > 0) {
    for (const s of sessions) {
      const start = parseUtcMinutes(s.startUTC);
      const end = parseUtcMinutes(s.endUTC);
      if (start <= end) {
        if (mins >= start && mins <= end) return s.name;
      } else {
        if (mins >= start || mins <= end) return s.name;
      }
    }
  }

  if (mins >= 0 && mins < 7 * 60) return 'Asian';
  if (mins >= 7 * 60 && mins < 12 * 60) return 'London';
  if (mins >= 12 * 60 && mins < 17 * 60) return 'New York';
  return 'Off-Hours';
}

function aggregateBreakdown(
  items: Array<{ key: string; netPnlUSD: number; realizedR: number }>
): AnalyticsBreakdownBucket[] {
  const map = new Map<
    string,
    { tradesCount: number; winCount: number; lossCount: number; netPnlUSD: number; netR: number; winsUSD: number; lossesUSD: number }
  >();

  for (const item of items) {
    const existing = map.get(item.key) || {
      tradesCount: 0,
      winCount: 0,
      lossCount: 0,
      netPnlUSD: 0,
      netR: 0,
      winsUSD: 0,
      lossesUSD: 0,
    };
    existing.tradesCount += 1;
    existing.netPnlUSD += item.netPnlUSD;
    existing.netR += item.realizedR;
    if (item.netPnlUSD > 0) {
      existing.winCount += 1;
      existing.winsUSD += item.netPnlUSD;
    } else if (item.netPnlUSD < 0) {
      existing.lossCount += 1;
      existing.lossesUSD += Math.abs(item.netPnlUSD);
    }
    map.set(item.key, existing);
  }

  return Array.from(map.entries()).map(([key, b]) => ({
    key,
    tradesCount: b.tradesCount,
    winCount: b.winCount,
    lossCount: b.lossCount,
    winRatePercent: b.tradesCount > 0 ? Number(((b.winCount / b.tradesCount) * 100).toFixed(1)) : 0,
    netPnlUSD: Number(b.netPnlUSD.toFixed(2)),
    netR: Number(b.netR.toFixed(2)),
    profitFactor:
      b.lossesUSD > 0 ? Number((b.winsUSD / b.lossesUSD).toFixed(2)) : b.winsUSD > 0 ? 99 : 0,
  }));
}

/**
 * Extended quantitative analytics built on top of closed trade rows.
 * Sharpe & Sortino formula:
 * - Daily return r_d = (B_end_d - B_start_d) / B_start_d over each active UTC close day d (closed-trade balance).
 * - Risk-free rate rf = 0, annualized by sqrt(252).
 * - Sharpe = (mean(r) / sampleStdDev(r)) * sqrt(252).
 * - Sortino = (mean(r) / sqrt(mean(min(0, r_d)^2))) * sqrt(252).
 */
export function computeBacktestAnalytics(
  trades: AnalyticsTradeRow[],
  initialBalance: number = 50000,
  sessions?: Array<{ name: string; startUTC: string; endUTC: string }>
): BacktestAnalyticsResult {
  const safeInitialBalance = Number.isFinite(initialBalance) && initialBalance >= 0 ? initialBalance : 0;
  const validRows = trades
    .map((row) => ({
      ...row,
      entryTime: Number.isFinite(row.entryTime) ? row.entryTime : 0,
      exitTime: Number.isFinite(row.exitTime) ? row.exitTime : 0,
      netPnlUSD: Number.isFinite(row.netPnlUSD) ? row.netPnlUSD : 0,
      realizedR: Number.isFinite(row.realizedR) ? row.realizedR : 0,
    }))
    .filter((row) => !Number.isNaN(new Date(row.exitTime).getTime()) && !Number.isNaN(new Date(row.entryTime).getTime()));
  const sortedRows = validRows.sort((a, b) => a.exitTime - b.exitTime || a.entryTime - b.entryTime);

  // 1. Daily returns & Underwater curve
  const dayPnlMap = new Map<string, number>();
  const monthStatsMap = new Map<string, { year: number; month: number; pnl: number; count: number }>();

  let runningBalance = safeInitialBalance;
  let peakEquity = safeInitialBalance;
  const startTs = sortedRows.length > 0 ? sortedRows[0].entryTime : 0;
  const underwaterCurve: UnderwaterPoint[] = [
    {
      timestamp: startTs,
      equity: Number(safeInitialBalance.toFixed(2)),
      drawdownUSD: 0,
      drawdownPercent: 0,
      underwaterPercent: 0,
    },
  ];

  for (const row of sortedRows) {
    const exitDate = new Date(row.exitTime);
    const exitIso = Number.isNaN(exitDate.getTime()) ? '1970-01-01T00:00:00.000Z' : exitDate.toISOString();
    const dayStr = exitIso.slice(0, 10);
    dayPnlMap.set(dayStr, (dayPnlMap.get(dayStr) || 0) + row.netPnlUSD);

    const monthKey = exitIso.slice(0, 7);
    const year = Number(exitIso.slice(0, 4));
    const month = Number(exitIso.slice(5, 7));
    const mEntry = monthStatsMap.get(monthKey) || { year, month, pnl: 0, count: 0 };
    mEntry.pnl += row.netPnlUSD;
    mEntry.count += 1;
    monthStatsMap.set(monthKey, mEntry);

    runningBalance += row.netPnlUSD;
    if (runningBalance > peakEquity) peakEquity = runningBalance;
    const ddUSD = Math.max(0, peakEquity - runningBalance);
    const ddPct = peakEquity > 0 ? (ddUSD / peakEquity) * 100 : 0;
    underwaterCurve.push({
      timestamp: row.exitTime,
      equity: Number(runningBalance.toFixed(2)),
      drawdownUSD: Number(ddUSD.toFixed(2)),
      drawdownPercent: Number(ddPct.toFixed(4)),
      underwaterPercent: ddPct > 0 ? Number((-ddPct).toFixed(4)) : 0,
    });
  }

  const dailyReturns: DailyReturnEntry[] = [];
  let dailyBal = safeInitialBalance;
  for (const date of Array.from(dayPnlMap.keys()).sort()) {
    const pnlUSD = dayPnlMap.get(date) || 0;
    const startBalance = dailyBal;
    const endBalance = dailyBal + pnlUSD;
    const returnRatio = startBalance > 0 ? pnlUSD / startBalance : 0;
    dailyReturns.push({
      date,
      startBalance: Number(startBalance.toFixed(2)),
      endBalance: Number(endBalance.toFixed(2)),
      pnlUSD: Number(pnlUSD.toFixed(2)),
      returnRatio,
    });
    dailyBal = endBalance;
  }

  let sharpeRatio = 0;
  let sortinoRatio = 0;
  if (dailyReturns.length >= 2) {
    const n = dailyReturns.length;
    const mean = dailyReturns.reduce((s, d) => s + d.returnRatio, 0) / n;
    const variance =
      dailyReturns.reduce((s, d) => s + Math.pow(d.returnRatio - mean, 2), 0) / (n - 1);
    const sampleStd = Math.sqrt(variance);
    if (sampleStd > 0) {
      sharpeRatio = Number(((mean / sampleStd) * Math.sqrt(252)).toFixed(4));
    }

    const downsideSqSum = dailyReturns.reduce((s, d) => {
      const neg = Math.min(0, d.returnRatio);
      return s + neg * neg;
    }, 0);
    const downsideDev = Math.sqrt(downsideSqSum / n);
    if (downsideDev > 0) {
      sortinoRatio = Number(((mean / downsideDev) * Math.sqrt(252)).toFixed(4));
    } else if (mean > 0) {
      sortinoRatio = 99;
    }
  }

  const monthlyReturns: MonthlyReturnCell[] = [];
  let monthBal = safeInitialBalance;
  for (const key of Array.from(monthStatsMap.keys()).sort()) {
    const m = monthStatsMap.get(key)!;
    const pct = monthBal > 0 ? (m.pnl / monthBal) * 100 : 0;
    monthlyReturns.push({
      year: m.year,
      month: m.month,
      key,
      startBalance: Number(monthBal.toFixed(2)),
      netPnlUSD: Number(m.pnl.toFixed(2)),
      returnPercent: Number(pct.toFixed(2)),
      tradesCount: m.count,
    });
    monthBal += m.pnl;
  }

  // 2. Group into positions for breakdowns & R histogram
  const posMap = new Map<
    string,
    { symbol: string; direction: 'BUY' | 'SELL'; entryTime: number; netPnlUSD: number; realizedR: number }
  >();
  for (const row of sortedRows) {
    const pid = row.positionId || row.id;
    const prev = posMap.get(pid);
    if (!prev) {
      posMap.set(pid, {
        symbol: row.symbol,
        direction: row.direction,
        entryTime: row.entryTime,
        netPnlUSD: row.netPnlUSD,
        realizedR: row.realizedR,
      });
    } else {
      prev.netPnlUSD += row.netPnlUSD;
      prev.realizedR += row.realizedR;
    }
  }
  const positions = Array.from(posMap.values());

  const byInstrument = aggregateBreakdown(
    positions.map((p) => ({ key: p.symbol, netPnlUSD: p.netPnlUSD, realizedR: p.realizedR }))
  );
  const bySession = aggregateBreakdown(
    positions.map((p) => ({
      key: classifyUtcSession(p.entryTime, sessions),
      netPnlUSD: p.netPnlUSD,
      realizedR: p.realizedR,
    }))
  );
  const byWeekday = aggregateBreakdown(
    positions.map((p) => ({
      key: WEEKDAY_NAMES[new Date(p.entryTime).getUTCDay()],
      netPnlUSD: p.netPnlUSD,
      realizedR: p.realizedR,
    }))
  );
  const byHour = aggregateBreakdown(
    positions.map((p) => ({
      key: `${String(new Date(p.entryTime).getUTCHours()).padStart(2, '0')}:00`,
      netPnlUSD: p.netPnlUSD,
      realizedR: p.realizedR,
    }))
  ).sort((a, b) => a.key.localeCompare(b.key));
  const byDirection = aggregateBreakdown(
    positions.map((p) => ({ key: p.direction, netPnlUSD: p.netPnlUSD, realizedR: p.realizedR }))
  );

  const rBins: Array<{ label: string; minR: number; maxR: number }> = [
    { label: '<= -1.5R', minR: -Infinity, maxR: -1.5 },
    { label: '-1.5 to -1.0R', minR: -1.5, maxR: -1.0 },
    { label: '-1.0 to -0.5R', minR: -1.0, maxR: -0.5 },
    { label: '-0.5 to 0R', minR: -0.5, maxR: 0 },
    { label: '0 to 0.5R', minR: 0, maxR: 0.5 },
    { label: '0.5 to 1.0R', minR: 0.5, maxR: 1.0 },
    { label: '1.0 to 2.0R', minR: 1.0, maxR: 2.0 },
    { label: '2.0 to 3.0R', minR: 2.0, maxR: 3.0 },
    { label: '> 3.0R', minR: 3.0, maxR: Infinity },
  ];

  const rHistogram: RHistogramBucket[] = rBins.map((bin) => {
    const count = positions.filter((p) => {
      if (bin.minR === -Infinity) return p.realizedR <= bin.maxR;
      if (bin.maxR === Infinity) return p.realizedR > bin.minR;
      return p.realizedR > bin.minR && p.realizedR <= bin.maxR;
    }).length;
    return { ...bin, count };
  });

  return {
    positionCount: positions.length,
    sharpeRatio,
    sortinoRatio,
    dailyReturns,
    monthlyReturns,
    breakdowns: {
      byInstrument,
      bySession,
      byWeekday,
      byHour,
      byDirection,
    },
    rHistogram,
    underwaterCurve,
  };
}

