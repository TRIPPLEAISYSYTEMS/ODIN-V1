import { TradingAccount, Trade, AccountTransaction } from '../types/trade';

/**
 * Pure Selector: Derives the current account balance from its initial balance,
 * closed live trade PnLs, and cash flow transactions (deposits & withdrawals).
 * 
 * Never mutates account.currentBalance incrementally.
 */
export function getAccountCurrentBalance(account: TradingAccount, trades: Trade[]): number {
  if (!account) return 0;

  const initial = account.initialBalance || 0;

  // Filter closed live trades belonging to this specific account
  const accountTrades = trades.filter(
    (t) => (!t.isBacktest && t.source !== 'AI_HYPOTHETICAL') && (t.accountId === account.id || (!t.accountId && account.id === 'acc-demo-primary'))
  );

  const tradePnL = accountTrades.reduce((sum, t) => {
    if (t.status === 'OPEN') return sum;
    return sum + (t.pnlUSD || 0);
  }, 0);

  const txSum = (account.transactions || []).reduce((sum, tx) => {
    if (tx.type === 'DEPOSIT' || tx.type === 'ADJUSTMENT') return sum + tx.amount;
    if (tx.type === 'WITHDRAWAL') return sum - tx.amount;
    return sum;
  }, 0);

  return Math.round((initial + tradePnL + txSum) * 100) / 100;
}

/**
 * Builds a chronological equity curve combining starting equity,
 * cash flow deposits/withdrawals/adjustments, and trade PnLs as distinct events.
 */
export function buildAccountEquitySeries(
  account: TradingAccount,
  trades: Trade[]
): { timestamp: number; date: string; equity: number; event: string }[] {
  if (!account) return [];

  const initial = account.initialBalance || 50000;
  let runningEquity = initial;

  const events: { timestamp: number; order: number; date: string; pnlDelta: number; label: string }[] = [];
  let seq = 0;

  // Add transactions
  (account.transactions || []).forEach((tx) => {
    const delta = tx.type === 'WITHDRAWAL' ? -tx.amount : tx.amount;
    const dateStr = new Date(tx.timestamp).toISOString().split('T')[0];
    const label =
      tx.type === 'ADJUSTMENT'
        ? `Adjustment: ${tx.amount >= 0 ? '+' : '-'}$${Math.abs(tx.amount).toLocaleString()} (${tx.note || 'manual adjustment'})`
        : `${tx.type === 'DEPOSIT' ? 'Deposit' : 'Withdrawal'}: $${tx.amount.toLocaleString()}`;
    events.push({
      timestamp: tx.timestamp,
      order: seq++,
      date: dateStr,
      pnlDelta: delta,
      label,
    });
  });

  // Add closed trades for this account
  const accountTrades = trades.filter(
    (t) => (!t.isBacktest && t.source !== 'AI_HYPOTHETICAL') && (t.accountId === account.id || (!t.accountId && account.id === 'acc-demo-primary'))
  );

  accountTrades.forEach((t) => {
    if (t.status === 'OPEN') return;
    const pnl = t.pnlUSD || 0;
    const dateStr = t.date || '1970-01-01';
    const timeStr = (t.timeUTC || '00:00').trim();
    const parsedTs = new Date(`${dateStr}T${timeStr}:00Z`).getTime();
    const fallbackTs = t.createdAt || Date.now();
    const timestamp = isNaN(parsedTs) ? fallbackTs : parsedTs;

    events.push({
      timestamp,
      order: t.createdAt ? t.createdAt : seq++,
      date: dateStr,
      pnlDelta: pnl,
      label: `Trade ${t.pair} (${t.status}): ${pnl >= 0 ? '+' : ''}$${pnl}`,
    });
  });

  // Sort events chronologically with deterministic tie-breaker
  events.sort((a, b) => a.timestamp - b.timestamp || a.order - b.order);

  const series = [
    {
      timestamp: account.createdAt || Date.now() - 86400000 * 30,
      date: new Date(account.createdAt || Date.now() - 86400000 * 30).toISOString().split('T')[0],
      equity: initial,
      event: 'Initial Balance',
    },
  ];

  events.forEach((ev) => {
    runningEquity += ev.pnlDelta;
    series.push({
      timestamp: ev.timestamp,
      date: ev.date,
      equity: Math.round(runningEquity * 100) / 100,
      event: ev.label,
    });
  });

  return series;
}
