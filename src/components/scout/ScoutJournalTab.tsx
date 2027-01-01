import React, { useMemo, useState } from 'react';
import { formatMicrosIso, formatMicrosTimeUTC } from '../../lib/time/microseconds';
import {
  CheckCircle2,
  Download,
  Edit2,
  FlaskConical,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import type { CustomStrategy, Trade } from '../../types/trade';
import type { ScoutLabBatchInfo } from '../../types/scout';
import type { ScoutTestDemoSummary } from '../../lib/scout/scoutAutoLog';
import {
  SCOUT_TEST_DEMO_INITIAL_BALANCE,
  isScoutTestTrade,
} from '../../lib/scout/scoutAutoLog';
import { formatPriceByPair } from '../../lib/tradeTracker';
import { ActiveTradesTracker } from '../ActiveTradesTracker';
import { ConfirmDialog } from '../ConfirmDialog';
import { ScoutResearchLabPanel } from './ScoutResearchLabPanel';
import { ScoutExpectancyChart } from './ScoutExpectancyChart';
import { ScoutMt5Panel } from './ScoutMt5Panel';

export interface ScoutJournalTabProps {
  trades: Trade[];
  strategies: CustomStrategy[];
  labAccountId?: string | null;
  summary: ScoutTestDemoSummary;
  batchInfo?: ScoutLabBatchInfo;
  autoLogAllEnabled: boolean;
  onToggleAutoLogAll: () => void;
  trackerFeedStatus?: string;
  labFeedStatus?: string;
  labKeySlot?: 'PRIMARY' | 'BACKUP' | null;
  lastLabPollAt?: number | null;
  isLabPolling?: boolean;
  onSyncLabNow?: () => void;
  mt5Enabled?: boolean;
  mt5Status?: import('../../types/mt5').Mt5StatusResponse | null;
  defaultPairs?: string[];
  onMt5StatusUpdate?: (next: import('../../types/mt5').Mt5StatusResponse) => void;
  onRefreshMt5Status?: () => Promise<import('../../types/mt5').Mt5StatusResponse | null>;
  onSendTradeToMt5?: (trade: Trade) => Promise<{ ok: boolean; message: string }>;
  onEditTrade: (trade: Trade) => void;
  onDeleteTrade: (tradeId: string) => void;
  onAutoLogOutcome: (tradeId: string, outcome: 'WIN' | 'LOSS' | 'BREAKEVEN') => void;
  onResetLab?: (options?: { batchLabel?: string }) => { removedTradeCount: number; batch?: ScoutLabBatchInfo } | void;
  onClearScoutRadar?: () => void;
  scoutAlertCount?: number;
}

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

export const ScoutJournalTab: React.FC<ScoutJournalTabProps> = ({
  trades,
  strategies,
  labAccountId,
  summary,
  batchInfo,
  autoLogAllEnabled,
  onToggleAutoLogAll,
  trackerFeedStatus,
  labFeedStatus,
  labKeySlot,
  lastLabPollAt,
  isLabPolling,
  onSyncLabNow,
  mt5Enabled,
  mt5Status,
  defaultPairs,
  onMt5StatusUpdate,
  onRefreshMt5Status,
  onSendTradeToMt5,
  onEditTrade,
  onDeleteTrade,
  onAutoLogOutcome,
  onResetLab,
  onClearScoutRadar,
  scoutAlertCount = 0,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'WIN' | 'LOSS' | 'BREAKEVEN'>('ALL');
  const [pairFilter, setPairFilter] = useState('ALL');
  const [strategyFilter, setStrategyFilter] = useState('ALL');
  const [notice, setNotice] = useState<string | null>(null);
  const [sendingMt5Id, setSendingMt5Id] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Trade | null>(null);
  const [confirmResetLab, setConfirmResetLab] = useState(false);
  const [alsoClearRadar, setAlsoClearRadar] = useState(false);
  const [nextBatchLabel, setNextBatchLabel] = useState('');

  const strategyNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of strategies) map.set(s.id, s.name);
    return map;
  }, [strategies]);

  const labTrades = useMemo(
    () =>
      trades
        .filter((t) => isScoutTestTrade(t, labAccountId))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
    [trades, labAccountId]
  );

  const pairOptions = useMemo(
    () => Array.from(new Set(labTrades.map((t) => t.pair))).sort(),
    [labTrades]
  );

  const strategyOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const t of labTrades) {
      ids.add(t.strategyId || 'unassigned');
    }
    return Array.from(ids).map((id) => ({
      id,
      name: id === 'unassigned' ? 'General / Unassigned' : strategyNameById.get(id) || id,
    }));
  }, [labTrades, strategyNameById]);

  const filteredLabTrades = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return labTrades.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (pairFilter !== 'ALL' && t.pair !== pairFilter) return false;
      const sid = t.strategyId || 'unassigned';
      if (strategyFilter !== 'ALL' && sid !== strategyFilter) return false;
      if (q) {
        const stratName = t.strategyId ? (strategyNameById.get(t.strategyId) || t.strategyId).toLowerCase() : '';
        const haystack = [t.pair, t.poiType, t.session, t.notes, stratName, ...(t.tags || [])]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [labTrades, statusFilter, pairFilter, strategyFilter, searchQuery, strategyNameById]);

  const isFiltered = Boolean(
    searchQuery.trim() ||
      statusFilter !== 'ALL' ||
      pairFilter !== 'ALL' ||
      strategyFilter !== 'ALL'
  );

  const handleExportLabCsv = () => {
    if (labTrades.length === 0) return;
    const headers = [
      'TimestampUTC_Micros',
      'Date',
      'TimeUTC',
      'UpdatedAt_Micros',
      'ClosedAt_Micros',
      'Pair',
      'Direction',
      'Strategy',
      'Session',
      'POI',
      'Entry',
      'StopLoss',
      'TakeProfit',
      'ProjectedRR',
      'Status',
      'RealizedR',
      'PnL_USD',
      'Notes',
    ];
    const lines = [headers.join(',')];
    for (const t of filteredLabTrades) {
      const strat = t.strategyId ? strategyNameById.get(t.strategyId) || t.strategyId : 'General / Unassigned';
      const createdMicros = formatMicrosIso(t.createdAtMicros || t.createdAt);
      const updatedMicros = formatMicrosIso(t.updatedAtMicros || t.updatedAt);
      const closedMicros = t.closedAtMicros ? formatMicrosIso(t.closedAtMicros) : '';
      lines.push(
        [
          createdMicros,
          t.date,
          formatMicrosTimeUTC(createdMicros),
          updatedMicros,
          closedMicros,
          t.pair,
          t.direction,
          strat,
          t.session,
          t.poiType,
          t.entryPrice,
          t.stopLossPrice,
          t.takeProfitPrice,
          t.projectedRR,
          t.status,
          t.realizedR ?? '',
          t.pnlUSD ?? '',
          (t.notes || '').replace(/\r?\n/g, ' '),
        ]
          .map(csvCell)
          .join(',')
      );
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `odin-scout-journal-${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setNotice(`Exported ${filteredLabTrades.length} Scout Lab ${filteredLabTrades.length === 1 ? 'trade' : 'trades'} to CSV.`);
    setTimeout(() => setNotice(null), 4000);
  };

  return (
    <div className="space-y-4" data-testid="scout-journal-tab">
      <ScoutResearchLabPanel
        summary={summary}
        batchInfo={batchInfo}
        autoLogAllEnabled={autoLogAllEnabled}
        onToggleAutoLogAll={onToggleAutoLogAll}
        onResetLab={
          onResetLab
            ? () => {
                setAlsoClearRadar(false);
                setNextBatchLabel('');
                setConfirmResetLab(true);
              }
            : undefined
        }
        canResetLab={
          summary.total > 0 ||
          summary.balance !== SCOUT_TEST_DEMO_INITIAL_BALANCE ||
          (summary.account?.transactions?.length ?? 0) > 0 ||
          (Boolean(onClearScoutRadar) && scoutAlertCount > 0)
        }
        trackerFeedStatus={trackerFeedStatus}
        labFeedStatus={labFeedStatus}
        labKeySlot={labKeySlot}
        lastLabPollAt={lastLabPollAt}
        isLabPolling={isLabPolling}
        onSyncLabNow={onSyncLabNow}
      />

      <ScoutMt5Panel
        mt5Status={mt5Status}
        defaultPairs={defaultPairs}
        onStatusUpdate={onMt5StatusUpdate}
        onRefreshStatus={onRefreshMt5Status}
      />

      <ScoutExpectancyChart
        trades={filteredLabTrades}
        labAccountId={labAccountId}
        isFiltered={isFiltered}
      />

      {notice && (
        <div
          role="status"
          className="px-4 py-2.5 rounded-xl bg-sky-500/10 border border-sky-400/35 text-xs text-sky-100 flex items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-sky-300 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-sky-200 hover:text-white cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Live Scout Lab open position tracking */}
      <ActiveTradesTracker scope="SCOUT_LAB" />

      {/* Filter Toolbar */}
      <div className="glass-tile rounded-2xl border border-white/10 p-3.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-sky-300 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Scout setups, pairs, strategies, notes..."
            aria-label="Search Scout Journal"
            className="w-full bg-black/40 border border-white/10 rounded-xl pl-9 pr-3 py-2 text-slate-100 text-xs focus:outline-none focus:border-sky-400/50"
          />
        </div>

        <select
          aria-label="Scout Journal status filter"
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'ALL' | 'OPEN' | 'WIN' | 'LOSS' | 'BREAKEVEN')
          }
          className="bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-slate-200 font-mono text-xs cursor-pointer"
        >
          <option value="ALL">All Outcomes</option>
          <option value="OPEN">Open Only</option>
          <option value="WIN">Wins Only</option>
          <option value="LOSS">Losses Only</option>
          <option value="BREAKEVEN">Breakeven Only</option>
        </select>

        <select
          aria-label="Scout Journal pair filter"
          value={pairFilter}
          onChange={(e) => setPairFilter(e.target.value)}
          className="bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-slate-200 font-mono text-xs cursor-pointer"
        >
          <option value="ALL">All Pairs</option>
          {pairOptions.map((pair) => (
            <option key={pair} value={pair}>
              {pair}
            </option>
          ))}
        </select>

        <select
          aria-label="Scout Journal strategy filter"
          value={strategyFilter}
          onChange={(e) => setStrategyFilter(e.target.value)}
          className="bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-slate-200 font-mono text-xs cursor-pointer"
        >
          <option value="ALL">All Strategies</option>
          {strategyOptions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>

        <button
          type="button"
          disabled={filteredLabTrades.length === 0}
          onClick={handleExportLabCsv}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-sky-500/20 border border-white/15 hover:border-sky-400/40 text-xs font-semibold text-sky-200 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Export Lab CSV</span>
        </button>
      </div>

      {/* Scout Journal Ledger Table */}
      <div className="glass-tile rounded-2xl border border-white/10 overflow-hidden">
        {filteredLabTrades.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <FlaskConical className="w-7 h-7 text-sky-400/70 mx-auto" aria-hidden="true" />
            <h3 className="text-sm font-bold text-white">
              {labTrades.length === 0 ? 'No Scout Lab trades logged yet' : 'No Scout Lab trades match these filters'}
            </h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
              {labTrades.length === 0
                ? 'Run a scan in Radar & Research Lab with Auto-Log All turned ON to automatically record every Scout suggestion and track its outcome here, completely separate from your regular Trade Journal.'
                : 'Clear or adjust the filters above to inspect other Scout Research Lab trades.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-black/45 border-b border-white/10 text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="py-2.5 px-3">Date / Session</th>
                  <th className="py-2.5 px-3">Pair</th>
                  <th className="py-2.5 px-3">Setup / Strategy</th>
                  <th className="py-2.5 px-3 text-right">Entry</th>
                  <th className="py-2.5 px-3 text-right">SL / TP</th>
                  <th className="py-2.5 px-3 text-center">Plan R:R</th>
                  <th className="py-2.5 px-3 text-center">Outcome</th>
                  <th className="py-2.5 px-3 text-right">P&amp;L</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] tabular-nums">
                {filteredLabTrades.map((t) => {
                  const stratName = t.strategyId
                    ? strategyNameById.get(t.strategyId) || t.strategyId
                    : 'General / Unassigned';
                  const pnl = t.pnlUSD ?? 0;
                  return (
                    <tr
                      key={t.id}
                      onClick={() => onEditTrade(t)}
                      className="hover:bg-sky-500/[0.05] cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-3 text-slate-300">
                        <div>{t.date}</div>
                        <div className="text-[10px] text-slate-400">
                          {t.createdAtMicros ? formatMicrosTimeUTC(t.createdAtMicros) : t.timeUTC} UTC · {t.session || '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`font-bold ${
                              t.direction === 'BUY' ? 'text-emerald-400' : 'text-sky-300'
                            }`}
                          >
                            {t.direction}
                          </span>
                          <span className="font-semibold text-white">{t.pair}</span>
                        </div>
                        <div className="text-[10px] text-slate-400">{t.htfBias} Bias</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="text-slate-200 font-sans font-medium">{t.poiType}</div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="text-[10px] text-sky-300/80 font-sans truncate max-w-[160px]">
                            {stratName}
                          </span>
                          {t.mt5Execution && (
                            <span
                              title={t.mt5Execution.error || `MT5 ${t.mt5Execution.symbol} · ${t.mt5Execution.volume} lots`}
                              className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold border ${
                                t.mt5Execution.status === 'EXECUTED' || t.mt5Execution.status === 'CLOSED'
                                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                                  : t.mt5Execution.status === 'FAILED'
                                    ? 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                                    : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                              }`}
                            >
                              MT5 {t.mt5Execution.ticket ? `#${t.mt5Execution.ticket}` : t.mt5Execution.status}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-200">
                        {formatPriceByPair(t.pair, t.entryPrice)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-[11px]">
                        <div className="text-rose-300">SL {formatPriceByPair(t.pair, t.stopLossPrice)}</div>
                        <div className="text-emerald-300">TP {formatPriceByPair(t.pair, t.takeProfitPrice)}</div>
                      </td>
                      <td className="py-2.5 px-3 text-center text-slate-200">
                        1:{t.projectedRR}
                      </td>
                      <td
                        className="py-2.5 px-3 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {t.status === 'OPEN' ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onAutoLogOutcome(t.id, 'WIN');
                                setNotice(`Logged WIN for ${t.pair} in Scout Journal.`);
                                setTimeout(() => setNotice(null), 4000);
                              }}
                              className="px-2 py-0.5 text-[10px] bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 font-bold rounded border border-emerald-500/40 cursor-pointer"
                            >
                              +TP
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onAutoLogOutcome(t.id, 'LOSS');
                                setNotice(`Logged LOSS for ${t.pair} in Scout Journal.`);
                                setTimeout(() => setNotice(null), 4000);
                              }}
                              className="px-2 py-0.5 text-[10px] bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 font-bold rounded border border-rose-500/40 cursor-pointer"
                            >
                              -SL
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onAutoLogOutcome(t.id, 'BREAKEVEN');
                                setNotice(`Logged BREAKEVEN for ${t.pair} in Scout Journal.`);
                                setTimeout(() => setNotice(null), 4000);
                              }}
                              className="px-1.5 py-0.5 text-[10px] bg-slate-700/50 hover:bg-slate-700/75 text-slate-300 font-semibold rounded border border-white/10 cursor-pointer"
                            >
                              BE
                            </button>
                          </div>
                        ) : (
                          <div>
                            <span
                              className={`font-bold ${
                                t.status === 'WIN'
                                  ? 'text-emerald-400'
                                  : t.status === 'LOSS'
                                    ? 'text-rose-400'
                                    : 'text-slate-300'
                              }`}
                            >
                              {t.status}
                              {typeof t.realizedR === 'number'
                                ? ` ${t.realizedR > 0 ? '+' : ''}${t.realizedR}R`
                                : ''}
                            </span>
                            {(t.notes || '').includes('[AUTO-LOGGED') && (
                              <span className="block text-[9px] text-sky-300/90">Auto-Logged</span>
                            )}
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-semibold ${
                          t.status === 'OPEN'
                            ? 'text-slate-400'
                            : pnl >= 0
                              ? 'text-emerald-400'
                              : 'text-rose-400'
                        }`}
                      >
                        {t.status === 'OPEN'
                          ? '—'
                          : pnl >= 0
                            ? `+$${pnl.toLocaleString()}`
                            : `-$${Math.abs(pnl).toLocaleString()}`}
                      </td>
                      <td
                        className="py-2.5 px-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          {mt5Enabled &&
                            onSendTradeToMt5 &&
                            t.status === 'OPEN' &&
                            (!t.mt5Execution || t.mt5Execution.status === 'FAILED' || t.mt5Execution.status === 'CANCELLED') && (
                              <button
                                type="button"
                                disabled={sendingMt5Id === t.id}
                                aria-label={`Send Scout Lab trade ${t.pair} to MT5 Demo`}
                                title="Send to MT5 Demo"
                                onClick={async () => {
                                  setSendingMt5Id(t.id);
                                  const res = await onSendTradeToMt5(t);
                                  setSendingMt5Id(null);
                                  setNotice(res.message);
                                  setTimeout(() => setNotice(null), 5000);
                                }}
                                className="p-1.5 rounded text-emerald-300 hover:text-emerald-100 hover:bg-emerald-500/15 cursor-pointer disabled:opacity-40"
                              >
                                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          <button
                            type="button"
                            aria-label={`Edit Scout Lab trade ${t.pair}`}
                            onClick={() => onEditTrade(t)}
                            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete Scout Lab trade ${t.pair}`}
                            onClick={() => setConfirmDelete(t)}
                            className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={Boolean(confirmDelete)}
        title="Delete Scout Lab Trade"
        message={
          confirmDelete
            ? `Delete this ${confirmDelete.direction} ${confirmDelete.pair} Research Lab entry? This will recalculate Scout Research Lab effectiveness metrics.`
            : ''
        }
        confirmLabel="Delete Trade"
        onConfirm={() => {
          if (confirmDelete) {
            onDeleteTrade(confirmDelete.id);
          }
          setConfirmDelete(null);
        }}
        onCancel={() => setConfirmDelete(null)}
      />

      <ConfirmDialog
        isOpen={confirmResetLab}
        title="Reset Scout Lab Data"
        variant="danger"
        confirmLabel="Reset Lab Data"
        message={`Remove all ${summary.total} Scout Research Lab ${summary.total === 1 ? 'trade' : 'trades'}, clear Lab effectiveness metrics & chart history, and reset the separate Demo Lab balance to $${SCOUT_TEST_DEMO_INITIAL_BALANCE.toLocaleString()} so you can start a fresh test batch${batchInfo ? ` (Batch #${batchInfo.batchNumber + 1})` : ''}? Your active trading accounts, regular Trade Journal, and Scout scanner settings will not be affected.`}
        onConfirm={() => {
          const trimmedLabel = nextBatchLabel.trim();
          const result = onResetLab?.(trimmedLabel ? { batchLabel: trimmedLabel } : undefined);
          const clearedRadar = alsoClearRadar && Boolean(onClearScoutRadar);
          if (clearedRadar) {
            onClearScoutRadar?.();
          }
          setSearchQuery('');
          setStatusFilter('ALL');
          setPairFilter('ALL');
          setStrategyFilter('ALL');
          setConfirmResetLab(false);
          setAlsoClearRadar(false);
          setNextBatchLabel('');
          const removed =
            result && typeof result.removedTradeCount === 'number'
              ? result.removedTradeCount
              : summary.total;
          const startedBatch = result?.batch;
          const batchSuffix = startedBatch
            ? ` Started Batch #${startedBatch.batchNumber}${startedBatch.label ? ` (${startedBatch.label})` : ''}.`
            : trimmedLabel
              ? ` Started fresh test batch (${trimmedLabel}).`
              : '';
          setNotice(
            `Scout Lab reset: cleared ${removed} ${removed === 1 ? 'trade' : 'trades'}, restored balance to $${SCOUT_TEST_DEMO_INITIAL_BALANCE.toLocaleString()}${clearedRadar ? ', and cleared Radar alerts & cooldowns' : ''}.${batchSuffix}`
          );
          setTimeout(() => setNotice(null), 5000);
        }}
        onCancel={() => {
          setConfirmResetLab(false);
          setAlsoClearRadar(false);
          setNextBatchLabel('');
        }}
      >
        <div className="space-y-2.5">
          <label className="block space-y-1 text-xs text-slate-300">
            <span className="font-medium text-slate-200">New test batch name (optional)</span>
            <input
              type="text"
              maxLength={64}
              value={nextBatchLabel}
              onChange={(e) => setNextBatchLabel(e.target.value)}
              placeholder="e.g., Strict Sweep · London Session"
              aria-label="New test batch name"
              className="w-full bg-black/50 border border-white/15 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400/60"
            />
          </label>
          {onClearScoutRadar && scoutAlertCount > 0 && (
            <label className="flex items-start gap-2.5 rounded-xl bg-black/40 border border-white/10 px-3 py-2.5 text-xs text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={alsoClearRadar}
                onChange={(e) => setAlsoClearRadar(e.target.checked)}
                className="mt-0.5 rounded border-white/25 bg-black/50 text-sky-400 focus:ring-sky-400"
              />
              <span className="leading-snug">
                Also clear {scoutAlertCount} Scout Radar {scoutAlertCount === 1 ? 'alert' : 'alerts'} &amp; cooldowns so the next scan starts completely fresh.
              </span>
            </label>
          )}
        </div>
      </ConfirmDialog>
    </div>
  );
};
