import React, { useState } from 'react';
import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  PauseCircle,
  PlayCircle,
  ExternalLink,
  RotateCcw,
} from 'lucide-react';
import {
  SCOUT_TEST_DEMO_INITIAL_BALANCE,
  type ScoutLabBreakdownRow,
  type ScoutTestDemoSummary,
} from '../../lib/scout/scoutAutoLog';
import type { ScoutLabBatchInfo } from '../../types/scout';

export interface ScoutResearchLabPanelProps {
  summary: ScoutTestDemoSummary;
  batchInfo?: ScoutLabBatchInfo;
  autoLogAllEnabled: boolean;
  onToggleAutoLogAll: () => void;
  onViewLabInJournal?: () => void;
  onResetLab?: () => void;
  canResetLab?: boolean;
  trackerFeedStatus?: string;
  labFeedStatus?: string;
  labKeySlot?: 'PRIMARY' | 'BACKUP' | null;
  lastLabPollAt?: number | null;
  isLabPolling?: boolean;
  onSyncLabNow?: () => void;
}

type BreakdownTab = 'pair' | 'strategy' | 'session' | 'poi';

export const ScoutResearchLabPanel: React.FC<ScoutResearchLabPanelProps> = ({
  summary,
  batchInfo,
  autoLogAllEnabled,
  onToggleAutoLogAll,
  onViewLabInJournal,
  onResetLab,
  canResetLab,
  trackerFeedStatus,
  labFeedStatus,
  labKeySlot,
  lastLabPollAt,
  isLabPolling,
  onSyncLabNow,
}) => {
  const hasResettableState =
    canResetLab ??
    (summary.total > 0 ||
      summary.balance !== SCOUT_TEST_DEMO_INITIAL_BALANCE ||
      (summary.account?.transactions?.length ?? 0) > 0);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [activeTab, setActiveTab] = useState<BreakdownTab>('pair');

  const rowsByTab: Record<BreakdownTab, ScoutLabBreakdownRow[]> = {
    pair: summary.byPair,
    strategy: summary.byStrategy,
    session: summary.bySession,
    poi: summary.byPoi,
  };
  const activeRows = rowsByTab[activeTab];

  const formatSignedR = (val: number | null) => {
    if (val === null || !Number.isFinite(val)) return '—';
    return `${val > 0 ? '+' : ''}${val}R`;
  };

  const netRClass =
    summary.netR > 0
      ? 'text-emerald-300'
      : summary.netR < 0
        ? 'text-rose-300'
        : 'text-slate-100';

  return (
    <section
      aria-label="Scout Research and Refinement Lab"
      data-testid="scout-research-lab-panel"
      className="rounded-2xl bg-sky-950/20 border border-sky-400/25 p-4 space-y-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-400/35 flex items-center justify-center text-sky-300 shrink-0">
              <FlaskConical className="w-4 h-4" aria-hidden="true" />
            </div>
            <h2 className="text-sm font-bold text-white tracking-tight">
              Scout Research &amp; Refinement Lab
            </h2>
            <span className="px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-400/35 text-[10px] font-mono font-semibold text-sky-200 uppercase tracking-wider">
              Separate Demo Ledger
            </span>
            {batchInfo && (
              <span
                data-testid="scout-lab-batch-badge"
                title={`Started ${new Date(batchInfo.startedAt).toISOString().replace('T', ' ').slice(0, 19)} UTC`}
                className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/35 text-[10px] font-mono font-semibold text-amber-200"
              >
                Batch #{batchInfo.batchNumber}
                {batchInfo.label ? ` · ${batchInfo.label}` : ''}
              </span>
            )}
            {batchInfo?.previousBatchSummary && (
              <span
                data-testid="scout-lab-prev-batch"
                className="text-[10px] font-mono text-slate-400 tabular-nums"
              >
                Prev: #{batchInfo.previousBatchSummary.batchNumber}
                {batchInfo.previousBatchSummary.label ? ` (${batchInfo.previousBatchSummary.label})` : ''}
                {' · '}
                {batchInfo.previousBatchSummary.total}T · {batchInfo.previousBatchSummary.wins}W/{batchInfo.previousBatchSummary.losses}L · {batchInfo.previousBatchSummary.netR > 0 ? '+' : ''}{batchInfo.previousBatchSummary.netR}R
              </span>
            )}
            {labKeySlot && (
              <span
                data-testid="scout-lab-key-badge"
                className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-mono font-semibold text-emerald-200"
              >
                {labKeySlot === 'PRIMARY' ? 'Key 1' : 'Key 2'} · 1m Perf
                {labFeedStatus && labFeedStatus !== 'IDLE' ? ` (${labFeedStatus})` : ''}
              </span>
            )}
            {lastLabPollAt && (
              <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                Last poll {new Date(lastLabPollAt).toISOString().slice(11, 19)} UTC
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed max-w-2xl">
            Isolated from your active trading account, equity curve, and risk gates. Auto-logs Scout trade suggestions and tracks live TP/SL outcomes to measure edge across pairs, strategies, sessions, and setup types.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            aria-pressed={autoLogAllEnabled}
            onClick={onToggleAutoLogAll}
            className={`px-3 py-1.5 min-h-[34px] rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              autoLogAllEnabled
                ? 'bg-sky-500/20 border-sky-400/45 text-sky-100 hover:bg-sky-500/30'
                : 'bg-white/[0.04] border-white/15 text-slate-300 hover:bg-white/[0.08]'
            }`}
          >
            {autoLogAllEnabled ? (
              <PlayCircle className="w-3.5 h-3.5 text-sky-300 shrink-0" aria-hidden="true" />
            ) : (
              <PauseCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            )}
            <span>Auto-Log All: {autoLogAllEnabled ? 'ON' : 'OFF'}</span>
          </button>

          {onSyncLabNow && (
            <button
              type="button"
              disabled={isLabPolling}
              onClick={onSyncLabNow}
              className="px-3 py-1.5 min-h-[34px] rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-xs font-semibold text-emerald-200 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              {isLabPolling ? 'Syncing Lab...' : 'Sync Lab Perf'}
            </button>
          )}

          {summary.total > 0 && (
            <button
              type="button"
              aria-expanded={showBreakdown}
              onClick={() => setShowBreakdown((prev) => !prev)}
              className="px-3 py-1.5 min-h-[34px] rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/15 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <BarChart3 className="w-3.5 h-3.5 text-sky-300 shrink-0" aria-hidden="true" />
              <span>Effectiveness</span>
              {showBreakdown ? (
                <ChevronUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
            </button>
          )}

          {onViewLabInJournal && (
            <button
              type="button"
              onClick={onViewLabInJournal}
              className="px-3 py-1.5 min-h-[34px] rounded-xl bg-white/[0.05] hover:bg-sky-500/20 border border-white/15 hover:border-sky-400/40 text-xs font-semibold text-sky-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <span>Scout Lab</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </button>
          )}

          {onResetLab && (
            <button
              type="button"
              disabled={!hasResettableState}
              onClick={onResetLab}
              title={
                hasResettableState
                  ? 'Reset Scout Lab data and start a fresh test batch'
                  : 'No Scout Lab data to reset'
              }
              className="px-3 py-1.5 min-h-[34px] rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/40 hover:border-rose-400/60 text-xs font-semibold text-rose-200 hover:text-rose-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:bg-white/[0.04] disabled:border-white/15 disabled:text-slate-400"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Reset Lab &amp; New Batch</span>
            </button>
          )}
        </div>
      </div>

      {/* Effectiveness Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-1 border-t border-white/10">
        <div className="rounded-xl bg-black/35 border border-white/[0.06] px-3 py-2">
          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Lab Balance</div>
          <div className="text-sm font-bold font-mono text-white tabular-nums mt-0.5">
            ${summary.balance.toLocaleString(undefined, { maximumFractionDigits: 2 })}
          </div>
          <div className="text-[10px] font-mono text-slate-400 tabular-nums">
            {summary.netPnlUSD >= 0 ? `+$${summary.netPnlUSD.toLocaleString()}` : `-$${Math.abs(summary.netPnlUSD).toLocaleString()}`} PnL
          </div>
        </div>

        <div className="rounded-xl bg-black/35 border border-white/[0.06] px-3 py-2">
          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Logged Setups</div>
          <div className="text-sm font-bold font-mono text-white tabular-nums mt-0.5">
            {summary.total}
          </div>
          <div className="text-[10px] font-mono text-slate-400 tabular-nums">
            {summary.open} Open · {summary.closed} Closed
          </div>
        </div>

        <div className="rounded-xl bg-black/35 border border-white/[0.06] px-3 py-2">
          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Win Rate</div>
          <div className="text-sm font-bold font-mono text-white tabular-nums mt-0.5">
            {summary.winRatePct !== null ? `${summary.winRatePct}%` : '—'}
          </div>
          <div className="text-[10px] font-mono text-slate-400 tabular-nums">
            {summary.wins}W / {summary.losses}L / {summary.breakevens}BE
          </div>
        </div>

        <div className="rounded-xl bg-black/35 border border-white/[0.06] px-3 py-2">
          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Expectancy</div>
          <div className="text-sm font-bold font-mono text-white tabular-nums mt-0.5">
            {formatSignedR(summary.expectancyR)}
          </div>
          <div className="text-[10px] font-mono text-slate-400 tabular-nums">
            Avg {formatSignedR(summary.avgR)}
          </div>
        </div>

        <div className="rounded-xl bg-black/35 border border-white/[0.06] px-3 py-2">
          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Profit Factor</div>
          <div className="text-sm font-bold font-mono text-white tabular-nums mt-0.5">
            {summary.profitFactor !== null ? summary.profitFactor.toFixed(2) : '—'}
          </div>
          <div className="text-[10px] font-mono text-slate-400">Closed R Ratio</div>
        </div>

        <div className="rounded-xl bg-black/35 border border-white/[0.06] px-3 py-2">
          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Net R</div>
          <div className={`text-sm font-bold font-mono tabular-nums mt-0.5 ${netRClass}`}>
            {summary.netR > 0 ? '+' : ''}{summary.netR}R
          </div>
          <div className="text-[10px] font-mono text-slate-400">
            {trackerFeedStatus === 'UNCONFIGURED' ? 'Feed needed for auto-close' : 'Live outcome tracking'}
          </div>
        </div>
      </div>

      {/* Expandable Refinement Breakdown */}
      {showBreakdown && summary.total > 0 && (
        <div className="pt-3 border-t border-white/10 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl bg-black/45 border border-white/10 p-0.5 text-[11px] font-mono">
              {(
                [
                  { id: 'pair', label: 'By Pair' },
                  { id: 'strategy', label: 'By Strategy' },
                  { id: 'session', label: 'By Session' },
                  { id: 'poi', label: 'By Setup' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                    activeTab === tab.id
                      ? 'bg-sky-500/25 text-sky-100 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-slate-400">
              Sorted by Net R to highlight strongest &amp; weakest Scout edges
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-white/10 bg-black/35">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-white/[0.03] text-[10px] uppercase tracking-wider text-slate-400 border-b border-white/10">
                <tr>
                  <th className="py-2 px-3">Segment</th>
                  <th className="py-2 px-3 text-right">Total</th>
                  <th className="py-2 px-3 text-right">Open</th>
                  <th className="py-2 px-3 text-right">W / L / BE</th>
                  <th className="py-2 px-3 text-right">Win %</th>
                  <th className="py-2 px-3 text-right">Net R</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] tabular-nums">
                {activeRows.map((row) => (
                  <tr key={row.key} className="hover:bg-white/[0.03]">
                    <td className="py-2 px-3 text-slate-100 font-sans font-medium">{row.label}</td>
                    <td className="py-2 px-3 text-right text-slate-300">{row.total}</td>
                    <td className="py-2 px-3 text-right text-sky-300">{row.open}</td>
                    <td className="py-2 px-3 text-right text-slate-300">
                      {row.wins}/{row.losses}/{row.breakevens}
                    </td>
                    <td className="py-2 px-3 text-right text-slate-200">
                      {row.winRatePct !== null ? `${row.winRatePct}%` : '—'}
                    </td>
                    <td
                      className={`py-2 px-3 text-right font-semibold ${
                        row.netR > 0
                          ? 'text-emerald-300'
                          : row.netR < 0
                            ? 'text-rose-300'
                            : 'text-slate-300'
                      }`}
                    >
                      {row.netR > 0 ? '+' : ''}{row.netR}R
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
