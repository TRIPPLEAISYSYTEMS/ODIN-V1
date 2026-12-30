import type { ScoutAlert } from '../../types/scout';
import type { Trade, TradingAccount } from '../../types/trade';
import { buildUserScopedAccountId } from '../accountIdScoping';
import { buildTradePrefillFromScoutAlert } from './scoutEngine';

export const SCOUT_TEST_DEMO_ACCOUNT_BASE_ID = 'acc-scout-test-demo';
export const SCOUT_TEST_DEMO_ACCOUNT_NAME = 'Scout Research Lab (Test Demo)';
export const SCOUT_TEST_DEMO_INITIAL_BALANCE = 10_000;

export const SCOUT_TRADE_SOURCE_TEST = 'SCOUT_TEST';
export const SCOUT_TRADE_SOURCE_ACTUAL = 'SCOUT_ACTUAL';

export type ScoutAutoLogMode = 'TEST' | 'ACTUAL';

export function buildScoutAlertTag(alertId: string): string {
  return `scout-alert:${String(alertId || '').trim()}`;
}

export function hasValidScoutGeometry(alert: ScoutAlert | null | undefined): boolean {
  const g = alert?.geometry;
  if (!g) return false;
  return (
    Number.isFinite(g.entryPrice) &&
    g.entryPrice > 0 &&
    Number.isFinite(g.stopLossPrice) &&
    g.stopLossPrice > 0 &&
    Number.isFinite(g.takeProfitPrice) &&
    g.takeProfitPrice > 0
  );
}

export function isScoutTestDemoAccount(
  account: Pick<TradingAccount, 'id' | 'name' | 'type'> | null | undefined
): boolean {
  if (!account || account.type !== 'DEMO') return false;
  const id = String(account.id || '').trim();
  return id === SCOUT_TEST_DEMO_ACCOUNT_BASE_ID || id.startsWith(`${SCOUT_TEST_DEMO_ACCOUNT_BASE_ID}--`);
}

export function isScoutTestTrade(
  trade: Pick<Trade, 'accountId' | 'source' | 'isBacktest' | 'tags'> | null | undefined,
  labAccountId?: string | null
): boolean {
  if (!trade || trade.isBacktest) return false;
  if (trade.source === SCOUT_TRADE_SOURCE_TEST) return true;
  if (labAccountId && trade.accountId === labAccountId) return true;
  const accId = String(trade.accountId || '').trim();
  if (accId === SCOUT_TEST_DEMO_ACCOUNT_BASE_ID || accId.startsWith(`${SCOUT_TEST_DEMO_ACCOUNT_BASE_ID}--`)) {
    return true;
  }
  return Array.isArray(trade.tags) && trade.tags.includes('scout-test-demo');
}

export function findScoutTestDemoAccount(accounts: TradingAccount[]): TradingAccount | undefined {
  return accounts.find((a) => isScoutTestDemoAccount(a));
}

export function createScoutTestDemoAccount(params?: {
  userId?: string | null;
  nowMs?: number;
  initialBalance?: number;
}): TradingAccount {
  const now = params?.nowMs ?? Date.now();
  const userId = typeof params?.userId === 'string' ? params.userId.trim() : '';
  const initialBalance =
    typeof params?.initialBalance === 'number' &&
    Number.isFinite(params.initialBalance) &&
    params.initialBalance > 0
      ? params.initialBalance
      : SCOUT_TEST_DEMO_INITIAL_BALANCE;

  const id = userId
    ? buildUserScopedAccountId(SCOUT_TEST_DEMO_ACCOUNT_BASE_ID, userId)
    : SCOUT_TEST_DEMO_ACCOUNT_BASE_ID;

  return {
    id,
    name: SCOUT_TEST_DEMO_ACCOUNT_NAME,
    type: 'DEMO',
    initialBalance,
    currentBalance: initialBalance,
    currency: 'USD',
    transactions: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function findScoutLoggedTradesForAlert(
  trades: Trade[],
  alertId: string
): { testTrade?: Trade; actualTrade?: Trade } {
  const alertTag = buildScoutAlertTag(alertId);
  let testTrade: Trade | undefined;
  let actualTrade: Trade | undefined;

  for (const t of trades) {
    if (t.isBacktest) continue;
    const tags = Array.isArray(t.tags) ? t.tags : [];
    const matchesAlert = tags.includes(alertTag);
    if (!matchesAlert) continue;

    if (!testTrade && (t.source === SCOUT_TRADE_SOURCE_TEST || tags.includes('scout-test-demo'))) {
      testTrade = t;
    } else if (!actualTrade && (t.source === SCOUT_TRADE_SOURCE_ACTUAL || tags.includes('scout-actual'))) {
      actualTrade = t;
    }
  }

  return { testTrade, actualTrade };
}

export function buildScoutAutoLogTradePayload(params: {
  alert: ScoutAlert;
  mode: ScoutAutoLogMode;
  account: TradingAccount;
  accountBalance: number;
  riskPercent: number;
  strategyId?: string;
}): Omit<Trade, 'id' | 'createdAt' | 'updatedAt' | 'ruleComplianceScore'> {
  const { alert, mode, account, accountBalance, riskPercent, strategyId } = params;
  const g = alert.geometry;

  if (
    !Number.isFinite(g.entryPrice) ||
    g.entryPrice <= 0 ||
    !Number.isFinite(g.stopLossPrice) ||
    g.stopLossPrice <= 0 ||
    !Number.isFinite(g.takeProfitPrice) ||
    g.takeProfitPrice <= 0
  ) {
    throw new Error('Scout setup is missing valid entry, stop-loss, or take-profit prices.');
  }

  const safeBalance =
    Number.isFinite(accountBalance) && accountBalance > 0
      ? accountBalance
      : account.currentBalance || account.initialBalance || SCOUT_TEST_DEMO_INITIAL_BALANCE;
  const safeRiskPct = Number.isFinite(riskPercent) && riskPercent > 0 ? riskPercent : 1.0;

  const prefill = buildTradePrefillFromScoutAlert(alert, safeBalance, safeRiskPct);
  const riskAmountUSD = Number(((safeBalance * safeRiskPct) / 100).toFixed(2));
  const alertTag = buildScoutAlertTag(alert.id);
  const baseTags = Array.isArray(prefill.tags) ? prefill.tags : ['scout-agent'];

  const modeTag = mode === 'TEST' ? 'scout-test-demo' : 'scout-actual';
  const modeHeader =
    mode === 'TEST'
      ? `[SCOUT TEST TRADE · ${account.name} — Outcome Auto-Logged by System]`
      : `[SCOUT ACTUAL TRADE · ${account.name}]`;

  const tags = Array.from(new Set([...baseTags, 'scout-auto-log', modeTag, alertTag]));
  const notes = [modeHeader, prefill.notes || ''].filter(Boolean).join('\n');

  return {
    isBacktest: false,
    accountId: account.id,
    strategyId: alert.strategyId || strategyId,
    source: mode === 'TEST' ? SCOUT_TRADE_SOURCE_TEST : SCOUT_TRADE_SOURCE_ACTUAL,
    pair: alert.pair,
    direction: g.direction,
    date: prefill.date || new Date().toISOString().split('T')[0],
    timeUTC: prefill.timeUTC || '00:00',
    session: alert.sessionLabel || prefill.session || 'London Kill Zone',
    htfBias: g.htfBias,
    zone: g.zoneType,
    poiType: g.primaryPoiType,
    timeframeLTF: prefill.timeframeLTF || '5m',
    timeframeMTF: prefill.timeframeMTF || '15m',
    timeframeHTF: prefill.timeframeHTF || '4h',
    entryPrice: g.entryPrice,
    stopLossPrice: g.stopLossPrice,
    takeProfitPrice: g.takeProfitPrice,
    riskPercentage: safeRiskPct,
    accountEquity: safeBalance,
    riskAmountUSD,
    projectedRR: Number.isFinite(g.projectedRR) && g.projectedRR > 0 ? g.projectedRR : 2.0,
    status: 'OPEN',
    rules: prefill.rules || {
      notRangingAlignedHTF: true,
      validPOI: true,
      volumeAndZoneConfirmation: false,
      liquiditySweep: false,
      mssConfirmed: false,
      inKillZone: alert.sessionLabel !== 'Off-Session',
      noNewsBlackout: true,
      minRRMet: g.projectedRR >= 2.0,
      fixedRiskSizing: true,
      heldPerPlan: true,
    },
    notes,
    tags,
    screenshots: [],
    mindset: 'Calm & Objective',
  };
}

export interface ScoutLabBreakdownRow {
  key: string;
  label: string;
  total: number;
  open: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number | null;
  netR: number;
  netPnlUSD: number;
}

export interface ScoutTestDemoSummary {
  account?: TradingAccount;
  balance: number;
  total: number;
  open: number;
  closed: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number | null;
  avgR: number | null;
  expectancyR: number | null;
  profitFactor: number | null;
  netR: number;
  netPnlUSD: number;
  byPair: ScoutLabBreakdownRow[];
  byStrategy: ScoutLabBreakdownRow[];
  bySession: ScoutLabBreakdownRow[];
  byPoi: ScoutLabBreakdownRow[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function buildBreakdown(
  demoTrades: Trade[],
  getKeyAndLabel: (t: Trade) => { key: string; label: string }
): ScoutLabBreakdownRow[] {
  const buckets = new Map<string, ScoutLabBreakdownRow>();
  for (const t of demoTrades) {
    const { key, label } = getKeyAndLabel(t);
    const existing = buckets.get(key) || {
      key,
      label,
      total: 0,
      open: 0,
      wins: 0,
      losses: 0,
      breakevens: 0,
      winRatePct: null,
      netR: 0,
      netPnlUSD: 0,
    };
    existing.total += 1;
    if (t.status === 'OPEN') {
      existing.open += 1;
    } else {
      if (t.status === 'WIN') existing.wins += 1;
      else if (t.status === 'LOSS') existing.losses += 1;
      else if (t.status === 'BREAKEVEN') existing.breakevens += 1;
      if (typeof t.realizedR === 'number' && Number.isFinite(t.realizedR)) {
        existing.netR += t.realizedR;
      }
      if (typeof t.pnlUSD === 'number' && Number.isFinite(t.pnlUSD)) {
        existing.netPnlUSD += t.pnlUSD;
      }
    }
    buckets.set(key, existing);
  }

  return Array.from(buckets.values())
    .map((row) => {
      const decided = row.wins + row.losses;
      return {
        ...row,
        winRatePct: decided > 0 ? Math.round((row.wins / decided) * 1000) / 10 : null,
        netR: round2(row.netR),
        netPnlUSD: round2(row.netPnlUSD),
      };
    })
    .sort((a, b) => {
      if (b.netR !== a.netR) return b.netR - a.netR;
      return b.total - a.total;
    });
}

export function computeScoutTestDemoSummary(
  trades: Trade[],
  accounts: TradingAccount[],
  strategies?: Array<{ id: string; name: string }>
): ScoutTestDemoSummary {
  const account = findScoutTestDemoAccount(accounts);
  const demoTrades = trades.filter((t) => isScoutTestTrade(t, account?.id ?? null));
  const strategyNameById = new Map<string, string>(
    (strategies || []).map((s) => [s.id, s.name])
  );

  let open = 0;
  let wins = 0;
  let losses = 0;
  let breakevens = 0;
  let netR = 0;
  let netPnlUSD = 0;
  let grossWinR = 0;
  let grossLossR = 0;
  let closedWithR = 0;

  for (const t of demoTrades) {
    if (t.status === 'OPEN') {
      open += 1;
    } else if (t.status === 'WIN') {
      wins += 1;
    } else if (t.status === 'LOSS') {
      losses += 1;
    } else if (t.status === 'BREAKEVEN') {
      breakevens += 1;
    }
    if (t.status !== 'OPEN') {
      if (typeof t.realizedR === 'number' && Number.isFinite(t.realizedR)) {
        netR += t.realizedR;
        closedWithR += 1;
        if (t.realizedR > 0) grossWinR += t.realizedR;
        else if (t.realizedR < 0) grossLossR += Math.abs(t.realizedR);
      }
      if (typeof t.pnlUSD === 'number' && Number.isFinite(t.pnlUSD)) {
        netPnlUSD += t.pnlUSD;
      }
    }
  }

  const closed = wins + losses + breakevens;
  const decided = wins + losses;
  const winRatePct = decided > 0 ? Math.round((wins / decided) * 1000) / 10 : null;
  const avgR = closedWithR > 0 ? round2(netR / closedWithR) : null;
  let expectancyR: number | null = null;
  if (decided > 0) {
    const pWin = wins / decided;
    const pLoss = losses / decided;
    const avgWinR = wins > 0 ? grossWinR / wins : 0;
    const avgLossR = losses > 0 ? grossLossR / losses : 0;
    expectancyR = round2(pWin * avgWinR - pLoss * avgLossR);
  }
  const profitFactor = grossLossR > 0 ? round2(grossWinR / grossLossR) : null;

  return {
    account,
    balance: account?.currentBalance ?? SCOUT_TEST_DEMO_INITIAL_BALANCE,
    total: demoTrades.length,
    open,
    closed,
    wins,
    losses,
    breakevens,
    winRatePct,
    avgR,
    expectancyR,
    profitFactor,
    netR: round2(netR),
    netPnlUSD: round2(netPnlUSD),
    byPair: buildBreakdown(demoTrades, (t) => ({ key: t.pair, label: t.pair })),
    byStrategy: buildBreakdown(demoTrades, (t) => {
      const sid = t.strategyId || 'unassigned';
      const label = (t.strategyId && strategyNameById.get(t.strategyId)) || (t.strategyId ? t.strategyId : 'General / Unassigned');
      return { key: sid, label };
    }),
    bySession: buildBreakdown(demoTrades, (t) => {
      const label = t.session || 'Unknown Session';
      return { key: label, label };
    }),
    byPoi: buildBreakdown(demoTrades, (t) => {
      const label = t.poiType || 'Unknown Setup';
      return { key: label, label };
    }),
  };
}

export interface ScoutExpectancyPoint {
  index: number;
  tradeId: string;
  pair: string;
  direction: Trade['direction'];
  status: 'WIN' | 'LOSS' | 'BREAKEVEN';
  date: string;
  timeUTC: string;
  dateLabel: string;
  timestamp: number;
  poiType: string;
  session: string;
  realizedR: number;
  pnlUSD: number;
  wins: number;
  losses: number;
  breakevens: number;
  decided: number;
  winRatePct: number | null;
  lossRatePct: number | null;
  expectancyR: number | null;
  cumulativeR: number;
  cumulativePnlUSD: number;
}

function parseTradeTimestamp(t: Trade): number {
  if (t.date) {
    const iso = `${t.date}T${t.timeUTC || '00:00'}:00Z`;
    const parsed = Date.parse(iso);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Number.isFinite(t.createdAt) ? t.createdAt : 0;
}

function formatShortDate(date: string, timestamp: number): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return `${date.slice(5, 7)}/${date.slice(8, 10)}`;
  }
  if (timestamp > 0) {
    const d = new Date(timestamp);
    if (Number.isFinite(d.getTime())) {
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(d.getUTCDate()).padStart(2, '0');
      return `${mm}/${dd}`;
    }
  }
  return date || '—';
}

export function computeScoutExpectancySeries(
  trades: Trade[],
  labAccountId?: string | null
): ScoutExpectancyPoint[] {
  const closedTrades = trades
    .filter((t) => isScoutTestTrade(t, labAccountId) && t.status !== 'OPEN')
    .map((t) => ({ trade: t, timestamp: parseTradeTimestamp(t) }))
    .sort((a, b) => {
      if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
      if ((a.trade.createdAt || 0) !== (b.trade.createdAt || 0)) {
        return (a.trade.createdAt || 0) - (b.trade.createdAt || 0);
      }
      return String(a.trade.id).localeCompare(String(b.trade.id));
    });

  let wins = 0;
  let losses = 0;
  let breakevens = 0;
  let grossWinR = 0;
  let grossLossR = 0;
  let cumulativeR = 0;
  let cumulativePnlUSD = 0;

  return closedTrades.map(({ trade: t, timestamp }, idx) => {
    const status = t.status as 'WIN' | 'LOSS' | 'BREAKEVEN';
    const realizedR =
      typeof t.realizedR === 'number' && Number.isFinite(t.realizedR)
        ? round2(t.realizedR)
        : status === 'WIN' && Number.isFinite(t.projectedRR)
          ? round2(t.projectedRR)
          : status === 'LOSS'
            ? -1
            : 0;
    const pnlUSD =
      typeof t.pnlUSD === 'number' && Number.isFinite(t.pnlUSD) ? round2(t.pnlUSD) : 0;

    if (status === 'WIN') {
      wins += 1;
      if (realizedR > 0) grossWinR += realizedR;
    } else if (status === 'LOSS') {
      losses += 1;
      if (realizedR < 0) grossLossR += Math.abs(realizedR);
    } else {
      breakevens += 1;
    }

    cumulativeR += realizedR;
    cumulativePnlUSD += pnlUSD;

    const decided = wins + losses;
    const winRatePct = decided > 0 ? Math.round((wins / decided) * 1000) / 10 : null;
    const lossRatePct = decided > 0 ? Math.round((losses / decided) * 1000) / 10 : null;
    let expectancyR: number | null = null;
    if (decided > 0) {
      const pWin = wins / decided;
      const pLoss = losses / decided;
      const avgWinR = wins > 0 ? grossWinR / wins : 0;
      const avgLossR = losses > 0 ? grossLossR / losses : 0;
      expectancyR = round2(pWin * avgWinR - pLoss * avgLossR);
    }

    return {
      index: idx + 1,
      tradeId: t.id,
      pair: t.pair,
      direction: t.direction,
      status,
      date: t.date,
      timeUTC: t.timeUTC || '00:00',
      dateLabel: formatShortDate(t.date, timestamp),
      timestamp,
      poiType: t.poiType || 'Unknown',
      session: t.session || '—',
      realizedR,
      pnlUSD,
      wins,
      losses,
      breakevens,
      decided,
      winRatePct,
      lossRatePct,
      expectancyR,
      cumulativeR: round2(cumulativeR),
      cumulativePnlUSD: round2(cumulativePnlUSD),
    };
  });
}
