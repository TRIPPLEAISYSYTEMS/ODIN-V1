import React from 'react';
import { useTrading } from '../context/TradingContext';
import { ShieldAlert, Trophy, AlertTriangle, Target, Activity, Flame, ShieldCheck, ArrowRight } from 'lucide-react';

export const PropFirmEngineView: React.FC = () => {
  const { activeAccount, propFirmMetrics, openCashFlowModal } = useTrading();

  if (!propFirmMetrics || activeAccount.type !== 'PROP_FIRM') {
    return (
      <div className="p-6 rounded-3xl glass-tile border border-white/10 space-y-3 text-center">
        <div className="flex justify-center">
          <div className="p-3 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-400">
            <Activity className="w-6 h-6" />
          </div>
        </div>
        <h3 className="text-sm font-bold text-white uppercase tracking-wider">Demo Account Active</h3>
        <p className="text-xs text-slate-400 max-w-md mx-auto">
          Currently running in Sandbox Demo mode. Switch to a Prop Firm account in the top bar to activate prop firm challenge compliance tracking.
        </p>
      </div>
    );
  }

  const {
    targetEquity,
    targetProfitUSD,
    targetProfitPct,
    currentProfitPct,
    profitTargetProgressPct,
    maxDailyLossUSD,
    dailyLossUsedUSD,
    dailyLossRemainingUSD,
    isDailyLossBreached,
    maxTotalDrawdownUSD,
    totalDrawdownUsedUSD,
    totalDrawdownRemainingUSD,
    isTotalDrawdownBreached,
    status,
    breachReason,
  } = propFirmMetrics;

  const currentBalance = activeAccount.currentBalance;
  const initialBalance = activeAccount.initialBalance || 100000;
  const netPnL = currentBalance - initialBalance;

  return (
    <div className="p-3.5 sm:p-6 rounded-3xl glass-tile border border-amber-500/30 shadow-[0_10px_40px_rgba(0,0,0,0.6)] space-y-4 sm:space-y-6 min-w-0">
      {/* Top Banner & Status */}
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 border-b border-white/10 pb-4 sm:pb-5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2.5 sm:p-3 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-400 shrink-0">
            <Trophy className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-base font-extrabold text-white tracking-wide uppercase truncate">
                {activeAccount.propFirmConfig?.propFirmName || activeAccount.name}
              </h3>
              <span className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full border shrink-0 ${
                status === 'PASSED'
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : status === 'BREACHED'
                  ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 animate-pulse'
                  : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
              }`}>
                {status === 'PASSED' ? 'EVALUATION PASSED' : status === 'BREACHED' ? 'BREACHED' : 'CHALLENGE ACTIVE'}
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-400 font-mono mt-0.5 tabular-nums">
              Initial Capital: ${initialBalance.toLocaleString()} · Target: ${targetEquity.toLocaleString()} (+{targetProfitPct}%)
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openCashFlowModal}
          className="px-3.5 sm:px-4 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-bold transition-all cursor-pointer shrink-0"
        >
          + Cash Deposit / Withdraw
        </button>
      </div>

      {/* Breach Alert Banner if applicable */}
      {status === 'BREACHED' && (
        <div className="p-3.5 sm:p-4 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs flex items-center gap-3 animate-pulse">
          <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />
          <div className="min-w-0">
            <strong className="block text-rose-200 uppercase font-bold">Evaluation Breach Warning:</strong>
            <span>{breachReason}</span>
          </div>
        </div>
      )}

      {/* 3 Metrics Cards: Profit Target Progress, Daily Loss Limit, Total Drawdown Limit */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-5">
        {/* 1. Target Progress */}
        <div className="p-3.5 sm:p-5 rounded-2xl bg-black/40 border border-white/10 space-y-2.5 sm:space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-mono text-slate-400 flex items-center gap-1.5 truncate">
              <Target className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="truncate">Profit Target (+{targetProfitPct}%)</span>
            </span>
            <span className="text-xs font-mono font-bold text-amber-300 tabular-nums shrink-0">
              ${netPnL >= 0 ? `+${netPnL.toLocaleString()}` : netPnL.toLocaleString()} / ${targetProfitUSD.toLocaleString()}
            </span>
          </div>

          {/* Progress Bar */}
          <div className="w-full bg-slate-800 h-2.5 rounded-full overflow-hidden p-0.5 border border-white/5">
            <div
              className="bg-gradient-to-r from-amber-500 to-emerald-400 h-full rounded-full transition-all duration-500"
              style={{
                width: `${Math.min(100, Math.max(0, Number.isFinite(profitTargetProgressPct) ? profitTargetProgressPct : 0))}%`,
              }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>Progress: {profitTargetProgressPct}%</span>
            <span>Target: ${targetEquity.toLocaleString()}</span>
          </div>
        </div>

        {/* 2. Daily Loss Limit */}
        <div className={`p-5 rounded-2xl bg-black/40 border space-y-3 ${
          isDailyLossBreached ? 'border-rose-500/50' : 'border-white/10'
        }`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-slate-400 flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-rose-400" />
              <span>Daily Loss Limit ({activeAccount.propFirmConfig?.maxDailyLossPct || 5}%)</span>
            </span>
            <span className={`text-xs font-mono font-bold ${isDailyLossBreached ? 'text-rose-400' : 'text-slate-200'}`}>
              ${dailyLossUsedUSD.toLocaleString()} / ${maxDailyLossUSD.toLocaleString()}
            </span>
          </div>

          {/* Progress Bar */}
          <div className="w-full bg-slate-800 h-2.5 rounded-full overflow-hidden p-0.5 border border-white/5">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                isDailyLossBreached ? 'bg-rose-500' : 'bg-amber-400'
              }`}
              style={{
                width: `${
                  maxDailyLossUSD > 0 && Number.isFinite(dailyLossUsedUSD)
                    ? Math.min(100, Math.max(0, (dailyLossUsedUSD / maxDailyLossUSD) * 100))
                    : 0
                }%`,
              }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>Safe Daily Cushion:</span>
            <span className="text-emerald-400 font-bold">${dailyLossRemainingUSD.toLocaleString()}</span>
          </div>
        </div>

        {/* 3. Max Total Drawdown Limit */}
        <div className={`p-5 rounded-2xl bg-black/40 border space-y-3 ${
          isTotalDrawdownBreached ? 'border-rose-500/50' : 'border-white/10'
        }`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-slate-400 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-amber-400" />
              <span>Max Drawdown ({activeAccount.propFirmConfig?.maxTotalDrawdownPct || 10}%)</span>
            </span>
            <span className={`text-xs font-mono font-bold ${isTotalDrawdownBreached ? 'text-rose-400' : 'text-slate-200'}`}>
              ${totalDrawdownUsedUSD.toLocaleString()} / ${maxTotalDrawdownUSD.toLocaleString()}
            </span>
          </div>

          {/* Progress Bar */}
          <div className="w-full bg-slate-800 h-2.5 rounded-full overflow-hidden p-0.5 border border-white/5">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                isTotalDrawdownBreached ? 'bg-rose-500' : 'bg-emerald-400'
              }`}
              style={{
                width: `${
                  maxTotalDrawdownUSD > 0 && Number.isFinite(totalDrawdownUsedUSD)
                    ? Math.min(100, Math.max(0, (totalDrawdownUsedUSD / maxTotalDrawdownUSD) * 100))
                    : 0
                }%`,
              }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>Drawdown Buffer:</span>
            <span className="text-emerald-400 font-bold">${totalDrawdownRemainingUSD.toLocaleString()}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
