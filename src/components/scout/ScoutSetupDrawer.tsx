import React from 'react';
import {
  ArrowUpRight,
  Brain,
  CheckCircle2,
  Clock,
  LineChart,
  Loader2,
  PlusCircle,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type { ScoutAlert } from '../../types/scout';
import type { Trade } from '../../types/trade';
import type { ScoutAutoLogMode } from '../../lib/scout/scoutAutoLog';
import { getPriceDecimalsForPair } from '../../lib/scout/scoutEngine';
import { ScoutAutoLogButton } from './ScoutAutoLogButton';

interface ScoutSetupDrawerProps {
  alert: ScoutAlert | null;
  accountEquity: number;
  defaultRiskPercent: number;
  isGeneratingBrief: boolean;
  briefError: string | null;
  onClose: () => void;
  onOpenChart: (alert: ScoutAlert) => void;
  onOpenTradeTicket: (alert: ScoutAlert) => void;
  onGenerateAiBrief: (alert: ScoutAlert) => void;
  onDismissAlert: (alertId: string) => void;
  onOpenAiSettings: () => void;
  onAutoLogTrade?: (alert: ScoutAlert, mode: ScoutAutoLogMode) => void;
  activeAccountName?: string;
  loggedTestTrade?: Trade;
  loggedActualTrade?: Trade;
}

export const ScoutSetupDrawer: React.FC<ScoutSetupDrawerProps> = ({
  alert,
  accountEquity,
  defaultRiskPercent,
  isGeneratingBrief,
  briefError,
  onClose,
  onOpenChart,
  onOpenTradeTicket,
  onGenerateAiBrief,
  onDismissAlert,
  onOpenAiSettings,
  onAutoLogTrade,
  activeAccountName,
  loggedTestTrade,
  loggedActualTrade,
}) => {
  if (!alert) {
    return (
      <aside className="glass-tile rounded-2xl border border-white/10 p-6 flex flex-col items-center justify-center text-center min-h-[320px] space-y-2">
        <LineChart className="w-6 h-6 text-slate-500" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-white">Select a Setup</h2>
        <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
          Choose any row from the radar feed to inspect its HTF/LTF confluence evidence, jump to the chart zoomed to the zone, generate an on-tap AI brief, or prefill a trade ticket.
        </p>
      </aside>
    );
  }

  const decimals = getPriceDecimalsForPair(alert.pair, alert.currentPrice);
  const fmt = (n: number) => (Number.isFinite(n) ? n.toFixed(decimals) : '—');
  const riskUSD = Math.round((accountEquity * defaultRiskPercent) / 100);
  const isBull = alert.direction === 'BULLISH';

  return (
    <aside
      aria-label={`Setup details for ${alert.pair}`}
      className="glass-tile rounded-2xl border border-white/10 p-5 space-y-5"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-4">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            {isBull ? (
              <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            ) : (
              <TrendingDown className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
            )}
            <h2 className="text-base font-bold text-white tracking-tight font-mono truncate">
              {alert.pair}
            </h2>
            <span
              className={`text-xs font-semibold ${isBull ? 'text-emerald-300' : 'text-rose-300'}`}
            >
              {isBull ? 'Bullish' : 'Bearish'}
            </span>
          </div>
          <p className="text-xs text-slate-300">{alert.primaryLabel}</p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-slate-400">
            <span>{alert.htfTimeframe} / {alert.ltfTimeframe}</span>
            <span aria-hidden="true">·</span>
            <span>{alert.triggerEvent === 'FIRST_TAP' ? 'First Fresh Tap' : 'Formation'}</span>
            <span aria-hidden="true">·</span>
            <span>{alert.zoneStatus}</span>
            <span aria-hidden="true">·</span>
            <span>{alert.dataSource}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close setup details"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary Action Triad */}
      <div className="space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onOpenChart(alert)}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
          >
            <LineChart className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
            <span>Open Chart at Zone</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenTradeTicket(alert)}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
          >
            <PlusCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Prefill Trade Ticket</span>
          </button>
        </div>

        {onAutoLogTrade && (
          <ScoutAutoLogButton
            alert={alert}
            activeAccountName={activeAccountName}
            loggedTestTrade={loggedTestTrade}
            loggedActualTrade={loggedActualTrade}
            onAutoLog={onAutoLogTrade}
          />
        )}

        {(loggedTestTrade || loggedActualTrade) && (
          <div className="flex flex-wrap gap-2 text-[11px] font-mono">
            {loggedTestTrade && (
              <span className="px-2 py-1 rounded-lg bg-sky-500/15 border border-sky-400/35 text-sky-200">
                Test Demo: {loggedTestTrade.status}
                {loggedTestTrade.status !== 'OPEN' && typeof loggedTestTrade.realizedR === 'number'
                  ? ` (${loggedTestTrade.realizedR > 0 ? '+' : ''}${loggedTestTrade.realizedR}R)`
                  : ' (auto-tracking)'}
              </span>
            )}
            {loggedActualTrade && (
              <span className="px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-200">
                Actual: {loggedActualTrade.status}
                {loggedActualTrade.status !== 'OPEN' && typeof loggedActualTrade.realizedR === 'number'
                  ? ` (${loggedActualTrade.realizedR > 0 ? '+' : ''}${loggedActualTrade.realizedR}R)`
                  : ''}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Gate Status */}
      {alert.gateResult !== 'PASSED' && (
        <div className="text-xs text-amber-200 flex items-start gap-2 border-b border-white/10 pb-3">
          <Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <span className="font-semibold">
              {alert.gateResult === 'BLOCKED_SESSION' ? 'Session Gate Held Alert' : 'Cooldown Held Alert'}
            </span>
            <span className="block text-[11px] text-slate-400 mt-0.5">
              {alert.gateReason || 'Logged to radar for manual review without pushing a toast notification.'}
            </span>
          </div>
        </div>
      )}

      {/* Deterministic Entry / SL / TP Geometry */}
      <div className="space-y-2.5 border-b border-white/10 pb-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-200">Reference Levels</h3>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            {alert.geometry.zoneType} · {alert.geometry.primaryPoiType}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs font-mono tabular-nums">
          <div className="flex items-center justify-between">
            <span className="text-slate-400 font-sans">Zone</span>
            <span className="text-slate-200">
              {fmt(alert.zoneBottom)} – {fmt(alert.zoneTop)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400 font-sans">Last Price</span>
            <span className="text-white">{fmt(alert.currentPrice)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400 font-sans">Entry</span>
            <span className="text-amber-300 font-semibold">{fmt(alert.geometry.entryPrice)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400 font-sans">Stop Loss</span>
            <span className="text-rose-300">{fmt(alert.geometry.stopLossPrice)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400 font-sans">Take Profit</span>
            <span className="text-emerald-300">{fmt(alert.geometry.takeProfitPrice)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400 font-sans">Projected R:R</span>
            <span className="text-white font-semibold">1 : {alert.geometry.projectedRR.toFixed(2)}</span>
          </div>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          {alert.geometry.invalidationNote} · Sizing at {defaultRiskPercent}% risk (${riskUSD.toLocaleString()}).
        </p>
      </div>

      {/* Stacked HTF + LTF Evidence */}
      <div className="space-y-3 border-b border-white/10 pb-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-200">Stacked Confluence</h3>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            {alert.confluenceCount} aligned signals
          </span>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-slate-400">
            Higher Timeframe ({alert.htfTimeframe})
          </div>
          <ul className="space-y-1">
            {alert.htfEvidence.map((ev) => (
              <li key={ev.id} className="flex items-start justify-between gap-2 text-xs">
                <span className="flex items-start gap-1.5 text-slate-200 min-w-0">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="truncate">{ev.label}</span>
                </span>
                <span className="text-[11px] text-slate-400 shrink-0 font-mono">
                  {ev.freshness || 'Aligned'}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-1.5 pt-1">
          <div className="text-[11px] font-medium text-slate-400">
            Lower Timeframe ({alert.ltfTimeframe})
          </div>
          <ul className="space-y-1.5">
            {alert.ltfEvidence.map((ev) => (
              <li key={ev.id} className="text-xs space-y-0.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="flex items-start gap-1.5 text-white min-w-0">
                    <CheckCircle2 className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <span className="truncate">{ev.label}</span>
                  </span>
                  <span className="text-[11px] text-slate-400 shrink-0 font-mono">
                    {ev.triggerEvent === 'FIRST_TAP' ? 'Tap' : 'New'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 pl-5">
                  {ev.detail} · {new Date(ev.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Strategy Indicator Signals */}
      {(alert.strategyName || (alert.indicatorSignals && alert.indicatorSignals.length > 0)) && (
        <div className="space-y-2.5 border-b border-white/10 pb-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-200">
              {alert.strategyName ? `${alert.strategyName} Indicators` : 'Strategy Indicators'}
            </h3>
            {alert.indicatorSignals && alert.indicatorSignals.length > 0 && (
              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                {alert.indicatorSignals.length} evaluated
              </span>
            )}
          </div>
          {alert.indicatorSignals && alert.indicatorSignals.length > 0 ? (
            <ul className="space-y-1.5">
              {alert.indicatorSignals.map((sig) => {
                const badgeClass =
                  sig.direction === 'BULLISH'
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                    : sig.direction === 'BEARISH'
                      ? 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                      : 'bg-white/[0.06] border-white/15 text-slate-300';
                return (
                  <li key={sig.key} className="flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-semibold ${badgeClass}`}>
                          {sig.label} · {sig.direction === 'BULLISH' ? 'Bull' : sig.direction === 'BEARISH' ? 'Bear' : 'Neutral'}
                        </span>
                        <span className="font-mono text-[11px] text-slate-200 tabular-nums">{sig.valueText}</span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">{sig.summary}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-[11px] text-slate-400">
              No chart indicators selected for this strategy. Customize in Settings → Strategies.
            </p>
          )}
        </div>
      )}

      {/* Optional On-Tap AI Brief */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            <Brain className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
            <span>AI Confluence Brief</span>
          </h3>
          <button
            type="button"
            disabled={isGeneratingBrief}
            onClick={() => onGenerateAiBrief(alert)}
            className="px-3 py-1.5 min-h-[34px] rounded-lg bg-white/[0.06] hover:bg-amber-500/20 border border-white/15 hover:border-amber-400/40 text-[11px] font-semibold text-amber-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
          >
            {isGeneratingBrief ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Analyzing...</span>
              </>
            ) : (
              <span>{alert.aiBrief ? 'Refresh Brief' : 'Generate AI Brief'}</span>
            )}
          </button>
        </div>

        {briefError && (
          <div className="text-xs text-rose-200 space-y-2 border border-rose-500/30 rounded-xl p-3 bg-rose-500/10">
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="leading-relaxed">{briefError}</span>
            </div>
            <button
              type="button"
              onClick={onOpenAiSettings}
              className="text-[11px] font-semibold text-amber-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Check AI Provider Settings</span>
              <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
        )}

        {alert.aiBrief ? (
          <div className="space-y-2.5 text-xs">
            <div className="flex items-center gap-2 text-[11px] font-mono text-slate-400">
              <span
                className={`font-semibold ${
                  alert.aiBrief.confluenceStrength === 'HIGH'
                    ? 'text-emerald-300'
                    : alert.aiBrief.confluenceStrength === 'CAUTIOUS'
                    ? 'text-amber-300'
                    : 'text-slate-200'
                }`}
              >
                Strength: {alert.aiBrief.confluenceStrength}
              </span>
              {alert.aiBrief.provider && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{alert.aiBrief.provider}</span>
                </>
              )}
            </div>
            <p className="text-slate-200 leading-relaxed">{alert.aiBrief.summary}</p>
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-slate-400">Execution Trigger</div>
              <p className="text-slate-300 leading-relaxed">{alert.aiBrief.entryConfirmationPlan}</p>
            </div>
            {alert.aiBrief.keyRisks.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-slate-400">Key Risks</div>
                <ul className="space-y-1 list-disc pl-4 text-slate-300">
                  {alert.aiBrief.keyRisks.map((risk, idx) => (
                    <li key={idx} className="leading-snug">{risk}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <p className="text-[11px] text-slate-400 leading-relaxed">
            No AI tokens are spent during scanning. Tap Generate AI Brief for an on-demand summary of this setup's alignment, execution trigger, and risks.
          </p>
        )}
      </div>

      {/* Footer Actions */}
      <div className="pt-3 border-t border-white/10 flex items-center justify-between text-[11px]">
        <span className="font-mono text-slate-400">
          {alert.sessionLabel} · {new Date(alert.detectedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </span>
        <button
          type="button"
          onClick={() => onDismissAlert(alert.id)}
          className="text-slate-400 hover:text-rose-300 cursor-pointer transition-colors"
        >
          Dismiss Alert
        </button>
      </div>
    </aside>
  );
};
