import React, { useState, useEffect } from 'react';
import {
  Activity,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Clock,
  Settings as SettingsIcon,
  CheckCircle2,
  XCircle,
  SlidersHorizontal,
} from 'lucide-react';
import { useTrading } from '../context/TradingContext';
import { Trade } from '../types/trade';
import {
  ensureTrackingState,
  formatHoldDuration,
  formatPriceByPair,
} from '../lib/tradeTracker';
import { isScoutTestTrade } from '../lib/scout/scoutAutoLog';

interface ActiveTradeCardProps {
  trade: Trade;
  nowMs: number;
}

const ActiveTradeCard: React.FC<ActiveTradeCardProps> = ({ trade, nowMs }) => {
  const {
    recordManualPriceCheckpoint,
    moveTradeStopToBreakeven,
    autoLogTradeOutcome,
    openEditTradeModal,
  } = useTrading();

  const tracking = ensureTrackingState(trade, nowMs);
  const currentPrice = tracking.currentPrice ?? trade.entryPrice;
  const currentR = tracking.currentR ?? 0;
  const unrealizedUsd = tracking.unrealizedPnLUSD ?? 0;
  const holdDuration = formatHoldDuration(tracking.openedAt || trade.createdAt, nowMs);

  const [checkpointInput, setCheckpointInput] = useState<string>(String(currentPrice));
  const [showCustomClose, setShowCustomClose] = useState(false);
  const [customExitInput, setCustomExitInput] = useState<string>(String(currentPrice));
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  useEffect(() => {
    setCheckpointInput(String(tracking.currentPrice ?? trade.entryPrice));
  }, [tracking.currentPrice, trade.entryPrice]);

  // Compute progress bar positions using initial SL -> TP span so entry marker stays fixed
  const initialSl = tracking.initialStopLossPrice ?? trade.stopLossPrice;
  const totalSpan = Math.abs(trade.takeProfitPrice - initialSl);
  const entryPosPct =
    totalSpan > 0
      ? Math.min(95, Math.max(5, (Math.abs(trade.entryPrice - initialSl) / totalSpan) * 100))
      : 25;

  const isBuy = trade.direction === 'BUY';
  const rawPriceOffset = isBuy ? currentPrice - initialSl : initialSl - currentPrice;
  const currentPosPct =
    totalSpan > 0 ? Math.min(100, Math.max(0, (rawPriceOffset / totalSpan) * 100)) : entryPosPct;

  const isFavorable = currentR >= 0;
  const fillLeftPct = isFavorable ? entryPosPct : currentPosPct;
  const fillWidthPct = Math.abs(currentPosPct - entryPosPct);

  const handleCheckpointSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(checkpointInput);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const res = recordManualPriceCheckpoint(trade.id, parsed);
    if (res && res.status === 'OPEN') {
      setActionNotice(
        `Checkpoint @ ${formatPriceByPair(trade.pair, parsed)} (${(res.tracking?.currentR ?? 0) >= 0 ? '+' : ''}${res.tracking?.currentR ?? 0}R)`
      );
      setTimeout(() => setActionNotice(null), 3500);
    }
  };

  const handleCustomCloseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(customExitInput);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const isFavorableClose = isBuy ? parsed > trade.entryPrice : parsed < trade.entryPrice;
    const isBeClose = Math.abs(parsed - trade.entryPrice) <= 1e-9;
    const outcome = isBeClose ? 'BREAKEVEN' : isFavorableClose ? 'WIN' : 'LOSS';
    autoLogTradeOutcome(trade.id, outcome, parsed, undefined, { exitReason: 'MANUAL_CLOSE' });
    setShowCustomClose(false);
  };

  const recentMilestones = [...(tracking.milestones || [])].slice(-3).reverse();

  return (
    <div className="rounded-2xl bg-[#090e17]/90 border border-white/10 p-4 space-y-3.5">
      {/* Top Bar: Identity & Live Unrealized P&L */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`px-2 py-0.5 rounded-md text-[11px] font-bold font-mono ${
              trade.direction === 'BUY'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                : 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
            }`}
          >
            {trade.direction}
          </span>
          <span className="text-sm font-bold text-white font-mono">{trade.pair}</span>
          {isScoutTestTrade(trade) && (
            <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/40 text-[10px] font-mono font-semibold text-sky-200 uppercase">
              Research Lab
            </span>
          )}
          <span className="text-[11px] font-mono text-slate-400">
            {trade.timeframeLTF} · {trade.poiType}
          </span>
          <span className="text-[11px] font-mono text-slate-400 inline-flex items-center gap-1">
            <Clock className="w-3 h-3 text-amber-400" />
            {holdDuration}
          </span>
          {tracking.breakevenMoved && (
            <span className="text-[10px] font-mono font-semibold text-amber-300 bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 rounded-md inline-flex items-center gap-1">
              <ShieldCheck className="w-3 h-3" />
              BE Protected
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right font-mono tabular-nums">
            <div
              className={`text-sm font-bold ${
                currentR > 0 ? 'text-emerald-400' : currentR < 0 ? 'text-rose-400' : 'text-slate-300'
              }`}
            >
              {currentR > 0 ? `+${currentR}R` : `${currentR}R`}
              <span className="text-xs ml-1.5 font-semibold">
                ({unrealizedUsd >= 0 ? `+$${unrealizedUsd.toLocaleString()}` : `-$${Math.abs(unrealizedUsd).toLocaleString()}`})
              </span>
            </div>
            <div className="text-[10px] text-slate-400">
              Plan 1:{trade.projectedRR} · Progress {tracking.progressToTpPct ?? 0}%
            </div>
          </div>

          <button
            type="button"
            onClick={() => openEditTradeModal(trade)}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[11px] font-medium text-slate-300 hover:text-white cursor-pointer transition-colors"
          >
            Edit
          </button>
        </div>
      </div>

      {/* Price Trajectory Bar */}
      <div className="space-y-2">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
          <div className="bg-black/40 border border-white/[0.06] rounded-lg px-2.5 py-1.5">
            <span className="text-slate-400 block text-[10px]">
              {tracking.breakevenMoved ? 'Stop Loss (BE)' : 'Stop Loss'}
            </span>
            <span className="text-rose-300 font-semibold">{formatPriceByPair(trade.pair, trade.stopLossPrice)}</span>
          </div>
          <div className="bg-black/40 border border-white/[0.06] rounded-lg px-2.5 py-1.5">
            <span className="text-slate-400 block text-[10px]">Entry</span>
            <span className="text-slate-200 font-semibold">{formatPriceByPair(trade.pair, trade.entryPrice)}</span>
          </div>
          <div className="bg-black/40 border border-amber-500/25 rounded-lg px-2.5 py-1.5">
            <span className="text-amber-400/90 block text-[10px]">Tracked Price</span>
            <span className="text-amber-300 font-bold">{formatPriceByPair(trade.pair, currentPrice)}</span>
          </div>
          <div className="bg-black/40 border border-white/[0.06] rounded-lg px-2.5 py-1.5">
            <span className="text-slate-400 block text-[10px]">Take Profit</span>
            <span className="text-emerald-300 font-semibold">{formatPriceByPair(trade.pair, trade.takeProfitPrice)}</span>
          </div>
        </div>

        {/* Visual SL -> Entry -> TP Progress Bar */}
        <div className="relative h-2.5 w-full rounded-full bg-slate-900 border border-white/10 overflow-hidden">
          <div
            className={`absolute top-0 bottom-0 transition-all duration-300 ${
              isFavorable ? 'bg-emerald-500/75' : 'bg-rose-500/75'
            }`}
            style={{
              left: `${fillLeftPct}%`,
              width: `${Math.max(1.5, fillWidthPct)}%`,
            }}
          />
          <div
            title={`Entry: ${formatPriceByPair(trade.pair, trade.entryPrice)}`}
            className="absolute top-0 bottom-0 w-0.5 bg-white/80 z-10"
            style={{ left: `${entryPosPct}%` }}
          />
          <div
            title={`Current: ${formatPriceByPair(trade.pair, currentPrice)}`}
            className="absolute top-0 bottom-0 w-1.5 -ml-0.5 bg-amber-400 rounded-full z-20"
            style={{ left: `${currentPosPct}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-400 tabular-nums">
          <div className="flex items-center gap-3">
            <span>
              MFE: <strong className="text-emerald-400">+{tracking.mfeR ?? 0}R</strong>
            </span>
            <span>
              MAE: <strong className="text-rose-400">{tracking.maeR ?? 0}R</strong>
            </span>
            <span>
              Risk: <strong className="text-slate-200">${(trade.riskAmountUSD || 0).toLocaleString()}</strong>
            </span>
          </div>
          <span>
            Last check:{' '}
            {tracking.lastCheckedAt
              ? new Date(tracking.lastCheckedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
              : 'On open'}
          </span>
        </div>
      </div>

      {/* Milestone Timeline */}
      {recentMilestones.length > 0 && (
        <div className="bg-black/35 border border-white/[0.06] rounded-xl p-2.5 space-y-1">
          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-semibold">
            Progress Log
          </div>
          <div className="space-y-1">
            {recentMilestones.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-2 text-[11px] font-mono">
                <span className="text-slate-300 truncate">{m.message}</span>
                <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">
                  {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {actionNotice && (
        <div className="text-[11px] font-mono text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5">
          {actionNotice}
        </div>
      )}

      {/* Interactive Controls: Checkpoint, Move BE, Quick Close */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <form onSubmit={handleCheckpointSubmit} className="flex items-center gap-1.5">
          <input
            type="number"
            step="0.00001"
            aria-label={`Checkpoint price for ${trade.pair}`}
            value={checkpointInput}
            onChange={(e) => setCheckpointInput(e.target.value)}
            className="w-28 bg-black/50 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-amber-400/60 tabular-nums"
          />
          <button
            type="submit"
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] border border-white/15 text-[11px] font-semibold text-slate-200 cursor-pointer transition-colors whitespace-nowrap"
          >
            Update Price
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={tracking.breakevenMoved}
            onClick={() => moveTradeStopToBreakeven(trade.id)}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
              tracking.breakevenMoved
                ? 'bg-amber-500/10 border-amber-500/20 text-amber-400/60 cursor-default'
                : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/35 text-amber-300 cursor-pointer'
            }`}
          >
            {tracking.breakevenMoved ? 'SL @ BE' : 'Move SL to BE'}
          </button>

          <button
            type="button"
            onClick={() =>
              autoLogTradeOutcome(trade.id, 'WIN', trade.takeProfitPrice, undefined, {
                exitReason: 'TP_HIT',
              })
            }
            className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold font-mono cursor-pointer transition-colors inline-flex items-center gap-1"
            title="Close at Take Profit and log WIN to journal"
          >
            <CheckCircle2 className="w-3 h-3" />
            <span>+TP</span>
          </button>

          <button
            type="button"
            onClick={() =>
              autoLogTradeOutcome(
                trade.id,
                tracking.breakevenMoved ? 'BREAKEVEN' : 'LOSS',
                trade.stopLossPrice,
                undefined,
                { exitReason: tracking.breakevenMoved ? 'BE_HIT' : 'SL_HIT' }
              )
            }
            className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/40 text-rose-300 text-[11px] font-bold font-mono cursor-pointer transition-colors inline-flex items-center gap-1"
            title="Close at Stop Loss and log outcome to journal"
          >
            <XCircle className="w-3 h-3" />
            <span>{tracking.breakevenMoved ? 'Hit BE' : '-SL'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              autoLogTradeOutcome(trade.id, 'BREAKEVEN', trade.entryPrice, undefined, {
                exitReason: 'BE_HIT',
              })
            }
            className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/10 text-slate-300 text-[11px] font-semibold font-mono cursor-pointer transition-colors"
            title="Close at Entry (0R)"
          >
            BE
          </button>

          <button
            type="button"
            onClick={() => {
              setCustomExitInput(String(currentPrice));
              setShowCustomClose((v) => !v);
            }}
            className="px-2 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-slate-300 text-[11px] font-semibold cursor-pointer transition-colors inline-flex items-center gap-1"
            title="Close at a custom exit price"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Close @</span>
          </button>
        </div>
      </div>

      {showCustomClose && (
        <form
          onSubmit={handleCustomCloseSubmit}
          className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06] text-xs font-mono"
        >
          <span className="text-slate-400 text-[11px]">Custom Exit Price:</span>
          <div className="flex items-center gap-2">
            <input
              type="number"
              step="0.00001"
              required
              aria-label={`Custom exit price for ${trade.pair}`}
              value={customExitInput}
              onChange={(e) => setCustomExitInput(e.target.value)}
              className="w-32 bg-black/60 border border-amber-400/40 rounded-lg px-2.5 py-1 text-white tabular-nums focus:outline-none"
            />
            <button
              type="submit"
              className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer"
            >
              Confirm Close &amp; Log
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

export interface ActiveTradesTrackerProps {
  scope?: 'REGULAR' | 'SCOUT_LAB';
}

export const ActiveTradesTracker: React.FC<ActiveTradesTrackerProps> = ({ scope = 'REGULAR' }) => {
  const {
    activeOpenTrades,
    isTrackingPolling,
    lastTrackerPollAt,
    trackerFeedStatus,
    trackerError,
    isLabTrackingPolling,
    lastLabPollAt,
    labFeedStatus,
    labFeedError,
    syncActiveTradesNow,
    syncScoutLabTradesNow,
    setActiveTab,
    openSettingsSection,
  } = useTrading();

  const scopedOpenTrades = activeOpenTrades.filter((t) =>
    scope === 'SCOUT_LAB' ? isScoutTestTrade(t) : !isScoutTestTrade(t)
  );

  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (scopedOpenTrades.length === 0) return;
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [scopedOpenTrades.length]);

  if (scopedOpenTrades.length === 0) return null;

  const totalUnrealizedUsd = scopedOpenTrades.reduce(
    (sum, t) => sum + (t.tracking?.unrealizedPnLUSD ?? 0),
    0
  );
  const isLab = scope === 'SCOUT_LAB';
  const effPolling = isLab && isLabTrackingPolling !== undefined ? isLabTrackingPolling : isTrackingPolling;
  const effLastPollAt = isLab && lastLabPollAt !== undefined ? lastLabPollAt : lastTrackerPollAt;
  const effFeedStatus = isLab && labFeedStatus !== undefined ? labFeedStatus : trackerFeedStatus;
  const effError = isLab && labFeedError !== undefined ? labFeedError : trackerError;
  const effSyncNow =
    isLab && typeof syncScoutLabTradesNow === 'function' ? syncScoutLabTradesNow : syncActiveTradesNow;

  return (
    <section
      aria-label={isLab ? 'Scout Research Lab Live Tracker' : 'Active Trade Lifecycle Tracker'}
      className={`glass-tile rounded-2xl p-4 sm:p-5 border space-y-4 ${
        isLab ? 'border-sky-400/30' : 'border-amber-500/25'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/[0.08]">
        <div className="flex items-center gap-2.5 min-w-0">
          <Activity className={`w-4 h-4 shrink-0 ${isLab ? 'text-sky-300' : 'text-amber-400'}`} />
          <div>
            <h2 className="text-xs sm:text-sm font-bold text-white uppercase tracking-wider font-mono flex items-center gap-2">
              <span>{isLab ? 'Scout Lab Live Tracker' : 'Active Trade Tracker'}</span>
              <span className={`tabular-nums ${isLab ? 'text-sky-300' : 'text-amber-300'}`}>
                ({scopedOpenTrades.length} Live)
              </span>
            </h2>
            <p className="text-[11px] text-slate-400">
              {isLab
                ? 'Monitoring auto-logged Scout Research Lab setups every 1m on its dedicated key — outcomes auto-log to Scout Journal'
                : 'Monitoring active positions until TP, SL, or manual close — outcomes auto-log to your Journal'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
          <span className="text-slate-300 tabular-nums">
            Open P&amp;L:{' '}
            <strong className={totalUnrealizedUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
              {totalUnrealizedUsd >= 0
                ? `+$${Math.round(totalUnrealizedUsd).toLocaleString()}`
                : `-$${Math.abs(Math.round(totalUnrealizedUsd)).toLocaleString()}`}
            </strong>
          </span>

          {effFeedStatus === 'LIVE' && (
            <span className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1 rounded-lg">
              Live Feed{effLastPollAt ? ` · ${new Date(effLastPollAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : ''}
            </span>
          )}

          {effFeedStatus === 'UNCONFIGURED' && (
            <button
              type="button"
              onClick={() => {
                if (typeof openSettingsSection === 'function') {
                  openSettingsSection('ai_keys');
                } else {
                  setActiveTab('settings');
                }
              }}
              className="inline-flex items-center gap-1.5 text-[11px] text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 px-2.5 py-1 rounded-lg cursor-pointer transition-colors"
            >
              <SettingsIcon className="w-3 h-3" />
              <span>Connect Market Feed</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void effSyncNow()}
            disabled={effPolling}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-200 text-[11px] font-semibold cursor-pointer disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`w-3 h-3 ${isLab ? 'text-sky-300' : 'text-amber-400'} ${effPolling ? 'animate-spin' : ''}`} />
            <span>{effPolling ? 'Syncing...' : 'Sync Live Prices'}</span>
          </button>
        </div>
      </div>

      {effError && (
        <div className="text-xs font-mono text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
          <span>{effError}</span>
          <button
            type="button"
            onClick={() => void effSyncNow()}
            className="underline text-rose-200 cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {scopedOpenTrades.map((trade) => (
          <ActiveTradeCard key={trade.id} trade={trade} nowMs={nowMs} />
        ))}
      </div>
    </section>
  );
};
