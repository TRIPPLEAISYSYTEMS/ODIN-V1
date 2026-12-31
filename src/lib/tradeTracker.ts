import {
  Trade,
  TradeMilestoneType,
  TradeProgressMilestone,
  TradeTrackingState,
} from '../types/trade';
import { formatTimestampMicros, resolveRecordMicros } from './timestamps';

export interface LiveQuoteTick {
  price: number;
  open?: number;
  high?: number;
  low?: number;
  timestamp?: number;
}

export type TradeTickEvaluation =
  | {
      kind: 'STILL_OPEN';
      tracking: TradeTrackingState;
      newMilestones: TradeProgressMilestone[];
    }
  | {
      kind: 'CLOSED';
      outcome: 'WIN' | 'LOSS' | 'BREAKEVEN';
      exitPrice: number;
      exitReason: 'TP_HIT' | 'SL_HIT' | 'BE_HIT';
      realizedR: number;
      tracking: TradeTrackingState;
      summaryNote: string;
    };

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function formatPriceByPair(pair: string, price: number): string {
  if (!Number.isFinite(price)) return '—';
  const upper = (pair || '').toUpperCase();
  if (upper.includes('JPY')) return price.toFixed(3);
  if (upper.includes('XAU') || upper.includes('XAG') || upper.includes('US30') || upper.includes('NAS') || upper.includes('SPX') || upper.includes('BTC')) {
    return price.toFixed(2);
  }
  return price.toFixed(5);
}

export function formatHoldDuration(openedAt: number, closedAt: number): string {
  const diffMs = Math.max(0, closedAt - openedAt);
  const totalMins = Math.floor(diffMs / 60_000);
  if (totalMins < 1) return '<1m';
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export function getInitialRiskDistance(trade: Pick<Trade, 'entryPrice' | 'stopLossPrice' | 'tracking'>): number {
  const initialSL = trade.tracking?.initialStopLossPrice ?? trade.stopLossPrice;
  const dist = Math.abs(trade.entryPrice - initialSL);
  if (dist > 0) return dist;
  return Math.abs(trade.entryPrice - trade.stopLossPrice);
}

export function computeRAtPrice(
  trade: Pick<Trade, 'direction' | 'entryPrice' | 'stopLossPrice' | 'tracking'>,
  price: number
): number {
  if (!Number.isFinite(price) || !Number.isFinite(trade.entryPrice)) return 0;
  const riskDist = getInitialRiskDistance(trade);
  if (riskDist <= 0) return 0;
  const raw =
    trade.direction === 'BUY'
      ? (price - trade.entryPrice) / riskDist
      : (trade.entryPrice - price) / riskDist;
  return round2(raw);
}

export function computeProgressToTpPct(
  trade: Pick<Trade, 'direction' | 'entryPrice' | 'stopLossPrice' | 'takeProfitPrice' | 'tracking'>,
  price: number
): number {
  if (!Number.isFinite(price)) return 0;
  const tpDist = Math.abs(trade.takeProfitPrice - trade.entryPrice);
  const slDist = Math.abs(trade.entryPrice - trade.stopLossPrice);
  const isFavorable =
    trade.direction === 'BUY' ? price >= trade.entryPrice : price <= trade.entryPrice;

  if (isFavorable) {
    if (tpDist <= 0) return 0;
    return round2(Math.min(100, (Math.abs(price - trade.entryPrice) / tpDist) * 100));
  }
  if (slDist <= 0) return -100;
  return round2(-Math.min(100, (Math.abs(price - trade.entryPrice) / slDist) * 100));
}

function makeMilestone(
  type: TradeMilestoneType,
  price: number,
  rMultiple: number,
  message: string,
  timestamp: number
): TradeProgressMilestone {
  return {
    id: `ms-${timestamp.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp,
    type,
    price,
    rMultiple,
    message,
  };
}

export function createInitialTrackingState(
  trade: Pick<Trade, 'pair' | 'direction' | 'entryPrice' | 'stopLossPrice' | 'takeProfitPrice' | 'createdAt' | 'createdAtMicros'>,
  nowMs: number = Date.now(),
  openedAtMicros?: string
): TradeTrackingState {
  const openedAt = trade.createdAt || nowMs;
  const resolvedOpenedMicros = resolveRecordMicros(openedAtMicros ?? trade.createdAtMicros, openedAt);
  const fmtEntry = formatPriceByPair(trade.pair, trade.entryPrice);
  const fmtSl = formatPriceByPair(trade.pair, trade.stopLossPrice);
  const fmtTp = formatPriceByPair(trade.pair, trade.takeProfitPrice);

  return {
    initialStopLossPrice: trade.stopLossPrice,
    openedAt,
    ...(resolvedOpenedMicros ? { openedAtMicros: resolvedOpenedMicros } : {}),
    lastCheckedAt: nowMs,
    currentPrice: trade.entryPrice,
    currentR: 0,
    unrealizedPnLUSD: 0,
    progressToTpPct: 0,
    mfePrice: trade.entryPrice,
    mfeR: 0,
    maePrice: trade.entryPrice,
    maeR: 0,
    breakevenMoved: false,
    milestones: [
      makeMilestone(
        'OPENED',
        trade.entryPrice,
        0,
        `${trade.direction} ${trade.pair} active @ ${fmtEntry} (SL ${fmtSl} · TP ${fmtTp})`,
        openedAt
      ),
    ],
  };
}

export function ensureTrackingState(trade: Trade, nowMs: number = Date.now()): TradeTrackingState {
  if (trade.tracking && Number.isFinite(trade.tracking.initialStopLossPrice)) {
    return {
      ...trade.tracking,
      milestones: Array.isArray(trade.tracking.milestones) ? trade.tracking.milestones : [],
    };
  }
  return createInitialTrackingState(trade, nowMs);
}

export function evaluateTradeTick(
  trade: Trade,
  tick: LiveQuoteTick,
  nowMs: number = Date.now()
): TradeTickEvaluation {
  const base = ensureTrackingState(trade, nowMs);
  const price = tick.price;

  if (!Number.isFinite(price) || price <= 0) {
    return { kind: 'STILL_OPEN', tracking: base, newMilestones: [] };
  }

  // Only inspect candle high/low if the candle timestamp is at or after the trade opened
  const canUseBarExtremes =
    tick.timestamp === undefined || tick.timestamp >= base.openedAt;

  const highToCheck =
    canUseBarExtremes && typeof tick.high === 'number' && Number.isFinite(tick.high)
      ? Math.max(price, tick.high)
      : price;
  const lowToCheck =
    canUseBarExtremes && typeof tick.low === 'number' && Number.isFinite(tick.low)
      ? Math.min(price, tick.low)
      : price;

  const favorableExtreme = trade.direction === 'BUY' ? highToCheck : lowToCheck;
  const adverseExtreme = trade.direction === 'BUY' ? lowToCheck : highToCheck;

  const currentR = computeRAtPrice({ ...trade, tracking: base }, price);
  const favorableR = computeRAtPrice({ ...trade, tracking: base }, favorableExtreme);
  const adverseR = computeRAtPrice({ ...trade, tracking: base }, adverseExtreme);

  const prevMfeR = base.mfeR ?? 0;
  const prevMaeR = base.maeR ?? 0;

  const mfeR = favorableR > prevMfeR ? favorableR : prevMfeR;
  const mfePrice = favorableR > prevMfeR ? favorableExtreme : (base.mfePrice ?? trade.entryPrice);
  const maeR = adverseR < prevMaeR ? adverseR : prevMaeR;
  const maePrice = adverseR < prevMaeR ? adverseExtreme : (base.maePrice ?? trade.entryPrice);

  const riskUsd = trade.riskAmountUSD || 0;
  const unrealizedPnLUSD = round2(currentR * riskUsd);
  const progressToTpPct = computeProgressToTpPct({ ...trade, tracking: base }, price);

  const existingTypes = new Set(base.milestones.map((m) => m.type));
  const newMilestones: TradeProgressMilestone[] = [];

  // Check TP / SL triggers first
  const isBreakevenStop =
    Boolean(base.breakevenMoved) ||
    Math.abs(trade.stopLossPrice - trade.entryPrice) <= 1e-9;

  const slHit =
    trade.direction === 'BUY'
      ? lowToCheck <= trade.stopLossPrice
      : highToCheck >= trade.stopLossPrice;
  const tpHit =
    trade.direction === 'BUY'
      ? highToCheck >= trade.takeProfitPrice
      : lowToCheck <= trade.takeProfitPrice;

  if (slHit || tpHit) {
    const bothHitSameBar = slHit && tpHit;
    let outcome: 'WIN' | 'LOSS' | 'BREAKEVEN';
    let exitPrice: number;
    let exitReason: 'TP_HIT' | 'SL_HIT' | 'BE_HIT';

    if (slHit) {
      if (isBreakevenStop) {
        outcome = 'BREAKEVEN';
        exitPrice = trade.stopLossPrice;
        exitReason = 'BE_HIT';
      } else {
        outcome = 'LOSS';
        exitPrice = trade.stopLossPrice;
        exitReason = 'SL_HIT';
      }
    } else {
      outcome = 'WIN';
      exitPrice = trade.takeProfitPrice;
      exitReason = 'TP_HIT';
    }

    const realizedR =
      exitReason === 'BE_HIT'
        ? 0
        : exitReason === 'SL_HIT'
        ? -1.0
        : computeRAtPrice({ ...trade, tracking: base }, exitPrice) || trade.projectedRR;

    const fmtExit = formatPriceByPair(trade.pair, exitPrice);
    const holdDur = formatHoldDuration(base.openedAt, nowMs);
    const finalMfe = Math.max(mfeR, realizedR > 0 ? realizedR : 0);
    const finalMae = Math.min(maeR, realizedR < 0 ? realizedR : 0);

    const closeMsg =
      exitReason === 'TP_HIT'
        ? `Take Profit hit @ ${fmtExit} (+${realizedR}R · Hold ${holdDur})`
        : exitReason === 'BE_HIT'
        ? `Breakeven stop triggered @ ${fmtExit} (0R · Hold ${holdDur})`
        : `Stop Loss hit @ ${fmtExit} (${realizedR}R · Hold ${holdDur})${bothHitSameBar ? ' [SL & TP touched same bar — conservative SL-first]' : ''}`;

    const closeMilestone = makeMilestone(exitReason, exitPrice, realizedR, closeMsg, nowMs);

    const closedTracking: TradeTrackingState = {
      ...base,
      lastCheckedAt: nowMs,
      currentPrice: exitPrice,
      currentR: realizedR,
      unrealizedPnLUSD: round2(realizedR * riskUsd),
      progressToTpPct: exitReason === 'TP_HIT' ? 100 : exitReason === 'BE_HIT' ? 0 : -100,
      mfePrice,
      mfeR: round2(finalMfe),
      maePrice,
      maeR: round2(finalMae),
      closedAt: nowMs,
      exitReason,
      milestones: [...base.milestones, closeMilestone],
    };

    const summaryNote = `${closeMsg} | MFE: +${round2(finalMfe)}R · MAE: ${round2(finalMae)}R`;

    return {
      kind: 'CLOSED',
      outcome,
      exitPrice,
      exitReason,
      realizedR: round2(realizedR),
      tracking: closedTracking,
      summaryNote,
    };
  }

  // Record intermediate progress milestones while still open
  if (progressToTpPct >= 50 && !existingTypes.has('MILESTONE_50_TP')) {
    newMilestones.push(
      makeMilestone(
        'MILESTONE_50_TP',
        price,
        currentR,
        `50% to Take Profit @ ${formatPriceByPair(trade.pair, price)} (+${currentR}R)`,
        nowMs
      )
    );
  }
  if (currentR >= 1.0 && !existingTypes.has('MILESTONE_1R')) {
    newMilestones.push(
      makeMilestone(
        'MILESTONE_1R',
        price,
        currentR,
        `+1.0R target reached @ ${formatPriceByPair(trade.pair, price)}`,
        nowMs
      )
    );
  }
  if (currentR >= 2.0 && !existingTypes.has('MILESTONE_2R')) {
    newMilestones.push(
      makeMilestone(
        'MILESTONE_2R',
        price,
        currentR,
        `+2.0R expansion reached @ ${formatPriceByPair(trade.pair, price)}`,
        nowMs
      )
    );
  }
  if (currentR <= -0.75 && !existingTypes.has('DRAWDOWN_ALERT')) {
    newMilestones.push(
      makeMilestone(
        'DRAWDOWN_ALERT',
        price,
        currentR,
        `Approaching Stop Loss (${currentR}R @ ${formatPriceByPair(trade.pair, price)})`,
        nowMs
      )
    );
  }

  const nextTracking: TradeTrackingState = {
    ...base,
    lastCheckedAt: nowMs,
    currentPrice: price,
    currentR,
    unrealizedPnLUSD,
    progressToTpPct,
    mfePrice,
    mfeR,
    maePrice,
    maeR,
    milestones: [...base.milestones, ...newMilestones],
  };

  return {
    kind: 'STILL_OPEN',
    tracking: nextTracking,
    newMilestones,
  };
}

export function finalizeTrackingOnClose(
  trade: Trade,
  opts: {
    outcome: 'WIN' | 'LOSS' | 'BREAKEVEN';
    exitPrice: number;
    realizedR: number;
    exitReason?: 'TP_HIT' | 'SL_HIT' | 'BE_HIT' | 'MANUAL_CLOSE';
    nowMs?: number;
    closedAtMicros?: string;
    note?: string;
  }
): TradeTrackingState {
  const nowMs = opts.nowMs ?? Date.now();
  const closedAtMicros = resolveRecordMicros(opts.closedAtMicros, nowMs) || formatTimestampMicros(nowMs);
  const base = ensureTrackingState(trade, nowMs);
  const riskUsd = trade.riskAmountUSD || 0;
  const exitReason =
    opts.exitReason ??
    (opts.outcome === 'WIN'
      ? 'TP_HIT'
      : opts.outcome === 'LOSS'
      ? 'SL_HIT'
      : 'BE_HIT');

  const finalMfe = Math.max(base.mfeR ?? 0, opts.realizedR > 0 ? opts.realizedR : 0);
  const finalMae = Math.min(base.maeR ?? 0, opts.realizedR < 0 ? opts.realizedR : 0);
  const holdDur = formatHoldDuration(base.openedAt, nowMs);
  const msg =
    opts.note ||
    `Closed (${opts.outcome}) @ ${formatPriceByPair(trade.pair, opts.exitPrice)} (${opts.realizedR > 0 ? '+' : ''}${opts.realizedR}R · Hold ${holdDur})`;

  const alreadyHasCloseMilestone = base.milestones.some(
    (m) => m.type === 'TP_HIT' || m.type === 'SL_HIT' || m.type === 'BE_HIT' || m.type === 'MANUAL_CLOSE'
  );

  return {
    ...base,
    lastCheckedAt: nowMs,
    currentPrice: opts.exitPrice,
    currentR: opts.realizedR,
    unrealizedPnLUSD: round2(opts.realizedR * riskUsd),
    progressToTpPct: computeProgressToTpPct({ ...trade, tracking: base }, opts.exitPrice),
    mfeR: round2(finalMfe),
    maeR: round2(finalMae),
    closedAt: nowMs,
    closedAtMicros,
    exitReason,
    milestones: alreadyHasCloseMilestone
      ? base.milestones
      : [...base.milestones, makeMilestone(exitReason, opts.exitPrice, opts.realizedR, msg, nowMs)],
  };
}
