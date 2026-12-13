import type { BacktestTrade } from './engine';
import type { Trade } from '../../types/trade';

export interface BuildJournalTradesOptions {
  timeframe: string;
  sizingValue: number;
  accountId?: string;
  initialBalance: number;
  runHash: string;
  strategyName?: string;
  nowMs?: number;
}

export function buildJournalTrades(
  rows: BacktestTrade[],
  opts: BuildJournalTradesOptions
): Trade[] {
  if (rows.length === 0) return [];

  const groupOrder: string[] = [];
  const groups = new Map<string, BacktestTrade[]>();

  for (const r of rows) {
    const list = groups.get(r.positionId);
    if (list) {
      list.push(r);
    } else {
      groupOrder.push(r.positionId);
      groups.set(r.positionId, [r]);
    }
  }

  const result: Trade[] = [];
  const nowMs = opts.nowMs ?? Date.now();

  groupOrder.forEach((posId, groupIndex) => {
    const posRows = groups.get(posId)!;
    const first = posRows[0];
    const last = posRows[posRows.length - 1];

    let totalNetPnl = 0;
    let totalRealizedR = 0;
    let totalRiskUSD = 0;

    for (const r of posRows) {
      totalNetPnl += r.netPnlUSD;
      totalRealizedR += r.realizedR;
      totalRiskUSD += r.riskUSD;
    }

    const roundedPnl = Number(totalNetPnl.toFixed(2));
    const roundedR = Number(totalRealizedR.toFixed(2));
    const roundedRiskUSD = Number(totalRiskUSD.toFixed(2));

    const initStop = first.initialStopPrice;
    const entry = first.entryPrice;
    const riskDist = Math.abs(entry - initStop);

    let projectedRR = 0;
    if (riskDist > 0) {
      projectedRR = Math.abs(first.takeProfitPrice - entry) / riskDist;
    }
    const roundedProjectedRR = Number(projectedRR.toFixed(4));

    let status: 'WIN' | 'LOSS' | 'BREAKEVEN';
    if (roundedPnl > 0) status = 'WIN';
    else if (roundedPnl < 0) status = 'LOSS';
    else status = 'BREAKEVEN';

    const exitReasons = Array.from(new Set(posRows.map((r) => r.exitReason)));
    const exitReasonCombined = exitReasons.join(' + ');

    const strategyLabel = opts.strategyName || 'Backtest';

    const dateStr = new Date(first.entryTime).toISOString().split('T')[0];
    const timeUTCStr = new Date(first.entryTime).toISOString().substring(11, 16);

    let lessonsLearned = '';
    if (posRows.length > 1) {
      const partialCount = posRows.length - 1;
      lessonsLearned = `Closed in ${posRows.length} parts after ${partialCount} partial close${partialCount > 1 ? 's' : ''}. Exits: ${exitReasonCombined}`;
    } else {
      lessonsLearned = `Exit reason: ${exitReasonCombined}`;
    }

    const tradeItem: Trade = {
      id: `bt-import-${nowMs}-${groupIndex}`,
      isBacktest: true,
      source: 'ENGINE_BACKTEST',
      accountId: opts.accountId,
      date: dateStr,
      timeUTC: timeUTCStr,
      pair: first.symbol,
      direction: first.direction,
      htfBias: first.direction === 'BUY' ? 'Bullish' : 'Bearish',
      zone: 'Discount',
      poiType: 'FVG',
      timeframeLTF: (opts.timeframe as any) || '5m',
      timeframeMTF: '15m',
      timeframeHTF: '4h',
      entryPrice: first.entryPrice,
      stopLossPrice: initStop,
      takeProfitPrice: first.takeProfitPrice,
      exitPrice: last.exitPrice,
      riskPercentage: opts.sizingValue,
      accountEquity: opts.initialBalance,
      riskAmountUSD: roundedRiskUSD,
      projectedRR: roundedProjectedRR,
      realizedR: roundedR,
      pnlUSD: roundedPnl,
      status: status,
      rules: {
        notRangingAlignedHTF: true,
        validPOI: true,
        volumeAndZoneConfirmation: true,
        liquiditySweep: true,
        mssConfirmed: true,
        inKillZone: true,
        noNewsBlackout: true,
        minRRMet: true,
        fixedRiskSizing: true,
        heldPerPlan: true,
      },
      ruleComplianceScore: 10,
      screenshots: [],
      mindset: 'Calm & Objective',
      notes: `Backtest run ${opts.runHash} position ${posId}\nStrategy: ${strategyLabel}\nInstrument: ${first.symbol}\nTimeframe: ${opts.timeframe}\nPosition rows: ${posRows.length}\nInitial stop: ${initStop}\nTake profit: ${first.takeProfitPrice}\nExit reasons: ${exitReasonCombined}\nNet P&L: $${roundedPnl.toFixed(2)} (${roundedR > 0 ? '+' : ''}${roundedR.toFixed(2)}R)\nSizing: ${opts.sizingValue}\nInitial balance: $${opts.initialBalance}`,
      lessonsLearned: lessonsLearned,
      tags: [
        'backtest',
        `tf:${opts.timeframe}`,
        `hash:${opts.runHash}`,
        ...(posRows.length > 1 ? ['partial'] : []),
        ...exitReasons.map((er) => `exit:${er.toLowerCase().replace(/_/g, '-')}`),
      ],
      createdAt: nowMs,
      updatedAt: nowMs,
    };

    result.push(tradeItem);
  });

  return result;
}
