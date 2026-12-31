import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { createSafeMeasureElement, observeVirtualRectWithFallback } from '../lib/virtualRectObserver';
import { useTrading } from '../context/TradingContext';
import { Trade, Pair, TradeStatus } from '../types/trade';
import {
  Search,
  PlusCircle,
  Download,
  Upload,
  Eye,
  Trash2,
  Edit2,
  CheckCircle2,
  LayoutGrid,
  List,
  ShieldCheck,
  Brain,
  FileSearch,
  Zap,
} from 'lucide-react';
import { ImportBackupModal } from './ImportBackupModal';
import { ConfirmDialog } from './ConfirmDialog';
import { ResolvedMediaImage } from './MediaElements';
import { runFullSystemAudit, downloadAuditReport } from '../lib/auditRunner';
import { exportToCSV as exportToCSVUtil, type ImportPreview } from '../lib/importExport';
import { ActiveTradesTracker } from './ActiveTradesTracker';
import { isScoutTestTrade } from '../lib/scout/scoutAutoLog';
import { ExecutionBreakdownModal } from './journal/ExecutionBreakdownModal';
import { NativeExecutionModal } from './journal/NativeExecutionModal';
import { listBrokerConnections } from '../lib/brokerClient';
import type { BrokerConnectionPublic } from '../types/broker';
import {
  classifyLegacyTradeRecord,
  getDefaultCostProfiles,
  reconcileTradePnL,
} from '../lib/executionEngine';
import type { CostAssumptionProfile, CostAssumptionTier } from '../types/execution';

export const JournalView: React.FC = () => {
  const {
    trades,
    openCreateTradeModal,
    openEditTradeModal,
    deleteTrade,
    openScreenshotModal,
    exportCSV,
    previewImportJSON,
    importJSON,
    autoLogTradeOutcome,
    availablePairs,
    activeAccount,
    settings,
    metrics,
    openCoachForTrade,
    openScoutJournal,
    pendingJournalScope,
    clearPendingJournalScope,
  } = useTrading();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [selectedPair, setSelectedPair] = useState<string>('ALL');
  const [selectedType, setSelectedType] = useState<'ALL' | 'LIVE' | 'BACKTEST' | 'ACTIVE_ACCOUNT'>('ALL');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [autoLogMessage, setAutoLogMessage] = useState<string | null>(null);
  const [confirmDeleteTrade, setConfirmDeleteTrade] = useState<Trade | null>(null);
  const [pendingImport, setPendingImport] = useState<{ file: File; preview: ImportPreview } | null>(null);
  const [costEstimateTier, setCostEstimateTier] = useState<CostAssumptionTier>('OFF');
  const [costProfiles, setCostProfiles] = useState<CostAssumptionProfile[]>(() =>
    getDefaultCostProfiles()
  );
  const [inspectExecutionTrade, setInspectExecutionTrade] = useState<Trade | null>(null);
  const [brokerTicketOpen, setBrokerTicketOpen] = useState(false);
  const [brokerConnections, setBrokerConnections] = useState<BrokerConnectionPublic[]>([]);

  const handleOpenBrokerTicket = async () => {
    setBrokerTicketOpen(true);
    try {
      const res = await listBrokerConnections();
      setBrokerConnections(res.connections || []);
    } catch {
      setBrokerConnections([]);
    }
  };

  const handleUpdateCostProfile = (updated: CostAssumptionProfile) => {
    setCostProfiles((prev) => {
      const idx = prev.findIndex((p) => p.id === updated.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = updated;
        return next;
      }
      return [...prev, updated];
    });
  };

  useEffect(() => {
    if (!pendingJournalScope) return;
    if (pendingJournalScope === 'RESEARCH_LAB') {
      if (typeof openScoutJournal === 'function') openScoutJournal();
    } else {
      setSelectedType(pendingJournalScope);
    }
    if (typeof clearPendingJournalScope === 'function') {
      clearPendingJournalScope();
    }
  }, [pendingJournalScope, clearPendingJournalScope, openScoutJournal]);

  const regularTrades = useMemo(
    () => trades.filter((t) => !isScoutTestTrade(t)),
    [trades]
  );

  const openTradesCount = useMemo(
    () => regularTrades.filter((t) => t.status === 'OPEN').length,
    [regularTrades]
  );

  const filteredTrades = useMemo(() => {
    return regularTrades.filter((t) => {
      if (selectedStatus !== 'ALL' && t.status !== selectedStatus) return false;
      if (selectedPair !== 'ALL' && t.pair !== selectedPair) return false;
      if (selectedType === 'LIVE' && t.isBacktest) return false;
      if (selectedType === 'BACKTEST' && !t.isBacktest) return false;
      if (selectedType === 'ACTIVE_ACCOUNT' && t.accountId && t.accountId !== activeAccount.id) {
        return false;
      }

      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const inPair = t.pair.toLowerCase().includes(query);
        const inNotes = (t.notes || '').toLowerCase().includes(query);
        const inPoi = t.poiType.toLowerCase().includes(query);
        const inTags = (t.tags || []).some((tag) => tag.toLowerCase().includes(query));
        const inLessons = (t.lessonsLearned || '').toLowerCase().includes(query);
        if (!inPair && !inNotes && !inPoi && !inTags && !inLessons) return false;
      }

      return true;
    });
  }, [regularTrades, selectedStatus, selectedPair, selectedType, searchQuery, activeAccount.id]);

  const provenanceCounts = useMemo(() => {
    let brokerConfirmed = 0;
    let simulated = 0;
    let unverifiedLegacy = 0;
    for (const t of filteredTrades) {
      const cls = classifyLegacyTradeRecord(t);
      if (cls.provenance === 'BROKER_CONFIRMED') brokerConfirmed += 1;
      else if (cls.provenance === 'QUOTE_REPLAY' || cls.provenance === 'SIMULATED') simulated += 1;
      else unverifiedLegacy += 1;
    }
    return { brokerConfirmed, simulated, unverifiedLegacy };
  }, [filteredTrades]);

  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const cardsScrollRef = useRef<HTMLDivElement | null>(null);

  const tableVirtualizer = useVirtualizer({
    count: viewMode === 'table' ? filteredTrades.length : 0,
    getScrollElement: () => tableScrollRef.current,
    estimateSize: () => 58,
    overscan: 10,
    initialRect: { width: 1200, height: 600 },
    observeElementRect: observeVirtualRectWithFallback,
    measureElement: createSafeMeasureElement(58),
  });

  const cardRows = useMemo(() => {
    const rows: Trade[][] = [];
    for (let i = 0; i < filteredTrades.length; i += 3) {
      rows.push(filteredTrades.slice(i, i + 3));
    }
    return rows;
  }, [filteredTrades]);

  const cardsVirtualizer = useVirtualizer({
    count: viewMode === 'cards' ? cardRows.length : 0,
    getScrollElement: () => cardsScrollRef.current,
    estimateSize: () => 340,
    overscan: 3,
    initialRect: { width: 1200, height: 640 },
    observeElementRect: (inst, cb) => observeVirtualRectWithFallback(inst, cb, { width: 1200, height: 640 }),
    measureElement: createSafeMeasureElement(340),
  });

  const virtualTableItems = tableVirtualizer.getVirtualItems();
  const tablePaddingTop = virtualTableItems.length > 0 ? virtualTableItems[0].start : 0;
  const tablePaddingBottom =
    virtualTableItems.length > 0
      ? Math.max(0, tableVirtualizer.getTotalSize() - virtualTableItems[virtualTableItems.length - 1].end)
      : 0;

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      try {
        const preview = await previewImportJSON(file);
        setPendingImport({ file, preview });
      } catch (err: any) {
        setAutoLogMessage(`Import error: ${err?.message || err}`);
      }
    }
  };

  return (
    <div className="space-y-5">
      {/* Journal Header Bar */}
      <div className="glass-tile rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-sm sm:text-base font-bold text-white tracking-wide uppercase">
            Trade Journal &amp; Execution Log
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Setups, entry confluences, screenshots, rule adherence, and execution outcomes
          </p>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 overflow-x-auto scroll-strip max-w-full pb-1 sm:pb-0 sm:flex-wrap">
          {/* View Mode Toggle */}
          <div className="inline-flex rounded-xl bg-black/40 p-0.5 border border-white/10 backdrop-blur-md shrink-0">
            <button
              onClick={() => setViewMode('table')}
              className={`p-2 rounded-lg cursor-pointer transition-all ${
                viewMode === 'table' ? 'bg-white/15 text-white shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
              title="Table View"
            >
              <List className="w-4 h-4" />
            </button>
            <button
              onClick={() => setViewMode('cards')}
              className={`p-2 rounded-lg cursor-pointer transition-all ${
                viewMode === 'cards' ? 'bg-white/15 text-white shadow-sm' : 'text-slate-400 hover:text-white'
              }`}
              title="Visual Cards View"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
          </div>

          <button
            onClick={() => {
              if (costEstimateTier === 'OFF') {
                exportCSV();
              } else {
                exportToCSVUtil(filteredTrades, { costAssumptionTier: costEstimateTier });
              }
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-white/[0.05] hover:bg-white/[0.1] text-slate-200 font-medium text-xs rounded-xl border border-white/10 backdrop-blur-md transition-all cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-amber-400" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={handleOpenBrokerTicket}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 font-medium text-xs rounded-xl border border-emerald-400/35 transition-all cursor-pointer whitespace-nowrap shrink-0"
            title="Open native order ticket for connected Live or Prop Firm brokers"
          >
            <Zap className="w-3.5 h-3.5 text-emerald-400" />
            <span>Trade Live / Prop</span>
          </button>

          <button
            type="button"
            onClick={() => openScoutJournal?.()}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200 font-medium text-xs rounded-xl border border-sky-400/30 transition-all cursor-pointer whitespace-nowrap shrink-0"
            title="Open sandboxed Scout Lab wing under Scout"
          >
            <span>Scout Lab</span>
          </button>

          <button
            onClick={() => {
              const report = runFullSystemAudit(regularTrades, activeAccount, settings, metrics);
              downloadAuditReport(report);
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-white/[0.05] hover:bg-white/[0.1] text-slate-200 font-medium text-xs rounded-xl border border-white/10 backdrop-blur-md transition-all cursor-pointer whitespace-nowrap shrink-0"
            title="Download full system verification audit report"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
            <span>Audit Report</span>
          </button>

          <label className="flex items-center gap-1.5 px-3.5 py-2 bg-white/[0.05] hover:bg-white/[0.1] text-slate-200 font-medium text-xs rounded-xl border border-white/10 backdrop-blur-md transition-all cursor-pointer whitespace-nowrap shrink-0">
            <Upload className="w-3.5 h-3.5 text-amber-400" />
            <span>Import JSON</span>
            <input type="file" accept=".json" onChange={handleFileUpload} className="hidden" />
          </label>
        </div>
      </div>

      {pendingImport && (
        <ImportBackupModal
          file={pendingImport.file}
          preview={pendingImport.preview}
          existingCount={trades.length}
          onConfirm={async (mode, confirmReplace) => {
            const res = await importJSON(pendingImport.file, { mode, confirmReplace });
            setAutoLogMessage(res.message);
            setPendingImport(null);
          }}
          onClose={() => setPendingImport(null)}
        />
      )}

      {autoLogMessage && (
        <div className="p-3.5 bg-emerald-500/15 border border-emerald-500/35 rounded-2xl flex items-center justify-between text-xs text-emerald-200 shadow-[0_0_20px_rgba(16,185,129,0.15)] animate-fadeIn">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{autoLogMessage}</span>
          </div>
          <button
            onClick={() => setAutoLogMessage(null)}
            className="text-emerald-400 hover:text-white cursor-pointer text-xs"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Active Trade Lifecycle Tracker (Regular Account Trades Only) */}
      {openTradesCount > 0 && <ActiveTradesTracker scope="REGULAR" />}

      {/* Filter and Search Bar */}
      <div className="glass-tile rounded-2xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        {/* Search */}
        <div className="relative w-full sm:flex-1 sm:min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-amber-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search notes, tags, POI, lessons..."
            className="w-full bg-black/40 border border-white/10 rounded-xl pl-9 pr-3 py-2 text-slate-200 text-xs backdrop-blur-md focus:outline-none focus:border-amber-400/50 shadow-inner"
          />
        </div>

        {/* Status Filter */}
        <div className="flex items-center gap-1.5">
          <span className="text-slate-400 font-mono text-[11px]">Status:</span>
          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-slate-200 font-mono text-xs cursor-pointer focus:outline-none focus:border-amber-400/50 backdrop-blur-md"
          >
            <option value="ALL">All Outcomes</option>
            <option value="WIN">Wins Only</option>
            <option value="LOSS">Losses Only</option>
            <option value="BREAKEVEN">Breakeven Only</option>
            <option value="OPEN">Open Only</option>
          </select>
        </div>

        {/* Pair Filter */}
        <div className="flex items-center gap-1.5">
          <span className="text-slate-400 font-mono text-[11px]">Pair:</span>
          <select
            value={selectedPair}
            onChange={(e) => setSelectedPair(e.target.value)}
            className="bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-slate-200 font-mono text-xs cursor-pointer focus:outline-none focus:border-amber-400/50 backdrop-blur-md"
          >
            <option value="ALL">All Pairs / Metals</option>
            {availablePairs.map((p) => (
              <option key={p} value={p}>
                {p} {p === 'XAU/USD' ? '(Gold)' : p === 'XAG/USD' ? '(Silver)' : ''}
              </option>
            ))}
          </select>
        </div>

        {/* Dataset Type */}
        <div className="flex items-center gap-1.5">
          <span className="text-slate-400 font-mono text-[11px]">Type:</span>
          <select
            aria-label="Journal trade scope"
            value={selectedType}
            onChange={(e) =>
              setSelectedType(e.target.value as 'ALL' | 'LIVE' | 'BACKTEST' | 'ACTIVE_ACCOUNT')
            }
            className="bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-slate-200 font-mono text-xs cursor-pointer focus:outline-none focus:border-amber-400/50 backdrop-blur-md"
          >
            <option value="ALL">Live &amp; Backtest</option>
            <option value="ACTIVE_ACCOUNT">Current Account ({activeAccount.name})</option>
            <option value="LIVE">Live Trades Only</option>
            <option value="BACKTEST">Backtests Only</option>
          </select>
        </div>
      </div>

      {/* Execution Provenance & Cost Scenario Bar */}
      <div className="glass-tile rounded-2xl px-3.5 py-2.5 border border-white/[0.08] flex flex-wrap items-center justify-between gap-2.5 text-[11px] font-mono">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-slate-400 uppercase tracking-wider text-[10px]">Provenance:</span>
          <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-emerald-200">
            Broker-Confirmed: {provenanceCounts.brokerConfirmed}
          </span>
          <span className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-400/30 text-sky-200">
            Simulated / Replay: {provenanceCounts.simulated}
          </span>
          <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/30 text-amber-200">
            Unverified / Legacy: {provenanceCounts.unverifiedLegacy}
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-slate-400 uppercase tracking-wider text-[10px]">Cost Scenario:</span>
          <div
            className="inline-flex rounded-lg bg-black/50 p-0.5 border border-white/10"
            role="group"
            aria-label="Journal estimated cost scenario"
          >
            {(['OFF', 'LOW', 'BASE', 'HIGH'] as CostAssumptionTier[]).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => setCostEstimateTier(tier)}
                className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer transition-colors ${
                  costEstimateTier === tier
                    ? tier === 'OFF'
                      ? 'bg-emerald-500/25 text-emerald-200'
                      : 'bg-amber-500/25 text-amber-200'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tier === 'OFF' ? 'OFF (Actual)' : tier}
              </button>
            ))}
          </div>
          {costEstimateTier !== 'OFF' && (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[9px] uppercase">
              ESTIMATED
            </span>
          )}
        </div>
      </div>

      {/* Trades Content: Empty State / Table View vs Card View */}
      {filteredTrades.length === 0 ? (
        <div className="glass-tile rounded-2xl p-8 border border-white/10 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-200">
            {regularTrades.length === 0 ? 'No trades logged yet' : 'No trades match the active filters'}
          </p>
          <p className="text-xs text-slate-400">
            {regularTrades.length === 0
              ? 'Log your first trade setup or import a JSON backup to populate your journal.'
              : 'Clear or adjust search and filter selections above.'}
          </p>
          {regularTrades.length === 0 && (
            <button
              type="button"
              onClick={() => openCreateTradeModal()}
              className="inline-flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs rounded-xl cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Log First Trade</span>
            </button>
          )}
        </div>
      ) : viewMode === 'table' ? (
        <div className="glass-tile rounded-2xl overflow-hidden border border-white/[0.08]">
          <div className="px-4 py-2 bg-black/35 border-b border-white/[0.06] flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>Showing {filteredTrades.length.toLocaleString()} trade(s)</span>
            <span className="tabular-nums">Virtualized Table ({virtualTableItems.length} rendered)</span>
          </div>
          <div
            ref={tableScrollRef}
            data-testid="journal-virtual-table-scroll"
            className="overflow-auto max-h-[620px] min-h-[260px] scroll-strip"
          >
            <table className="w-full min-w-[820px] text-xs text-left">
              <thead className="sticky top-0 z-10 bg-slate-950/95 backdrop-blur-md text-slate-400 font-mono border-b border-white/[0.08]">
                <tr>
                  <th className="py-3 px-3.5">Date / UTC</th>
                  <th className="py-3 px-3.5">Pair / Dir</th>
                  <th className="py-3 px-3.5">POI & Zone</th>
                  <th className="py-3 px-3.5">TF</th>
                  <th className="py-3 px-3.5 text-right">Entry / SL / TP</th>
                  <th className="py-3 px-3.5 text-right">Plan RR</th>
                  <th className="py-3 px-3.5 text-right">Result</th>
                  <th className="py-3 px-3.5 text-right">PnL ($)</th>
                  <th className="py-3 px-3.5 text-center">Rules (10)</th>
                  <th className="py-3 px-3.5 text-center">Screenshots</th>
                  <th className="py-3 px-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] font-mono">
                {tablePaddingTop > 0 && (
                  <tr aria-hidden="true">
                    <td colSpan={11} style={{ height: `${tablePaddingTop}px`, padding: 0 }} />
                  </tr>
                )}
                {virtualTableItems.map((virtualRow) => {
                  const t = filteredTrades[virtualRow.index];
                  if (!t) return null;
                  const cls = classifyLegacyTradeRecord(t);
                  const recon = reconcileTradePnL(t, {
                    costAssumptionTier: costEstimateTier,
                    costProfiles,
                  });
                  const badgeLabel =
                    cls.orderState === 'AMBIGUOUS'
                      ? 'AMBIGUOUS'
                      : cls.provenance === 'BROKER_CONFIRMED'
                        ? 'BROKER CONFIRMED'
                        : cls.provenance === 'SIMULATED'
                          ? 'SIMULATED'
                          : cls.provenance === 'QUOTE_REPLAY'
                            ? 'QUOTE REPLAY'
                            : cls.provenance === 'UNVERIFIED'
                              ? 'UNVERIFIED'
                              : 'LEGACY';
                  const badgeTone =
                    cls.orderState === 'AMBIGUOUS'
                      ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                      : cls.provenance === 'BROKER_CONFIRMED'
                        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                        : cls.provenance === 'SIMULATED' || cls.provenance === 'QUOTE_REPLAY'
                          ? 'bg-sky-500/20 border-sky-400/40 text-sky-200'
                          : 'bg-amber-500/15 border-amber-400/35 text-amber-200';
                  return (
                  <tr
                    key={t.id}
                    data-index={virtualRow.index}
                    ref={tableVirtualizer.measureElement}
                    onClick={() => openEditTradeModal(t)}
                    className="hover:bg-white/[0.04] hover:shadow-[0_0_20px_rgba(245,158,11,0.08)] cursor-pointer transition-all"
                  >
                    <td className="py-2.5 px-3 text-slate-300">
                      <div>{t.date}</div>
                      <div className="text-[10px] text-slate-400">
                        {t.timeUTC} UTC · {t.isBacktest ? 'Backtest' : 'Live'}
                      </div>
                    </td>

                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`font-bold ${
                            t.direction === 'BUY' ? 'text-emerald-400' : 'text-blue-400'
                          }`}
                        >
                          {t.direction}
                        </span>
                        <span className="font-semibold text-white">{t.pair}</span>
                        {isScoutTestTrade(t) && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/40 text-[9px] font-mono text-sky-200 uppercase">
                            Test Demo
                          </span>
                        )}
                        <span className={`px-1.5 py-0.5 rounded border text-[9px] font-mono uppercase ${badgeTone}`}>
                          {badgeLabel}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {t.htfBias} Bias · {cls.originLabel}
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-slate-300">
                      <div>{t.poiType}</div>
                      <div className="text-[10px] text-slate-400">{t.zone}</div>
                    </td>

                    <td className="py-2.5 px-3 text-slate-400">
                      <div>LTF: {t.timeframeLTF}</div>
                      <div className="text-[10px] text-slate-400">MTF: {t.timeframeMTF}</div>
                    </td>

                    <td className="py-2.5 px-3 text-right tabular-nums text-slate-300">
                      <div>{t.entryPrice.toFixed(4)}</div>
                      <div className="text-[10px] text-slate-400">
                        SL: {t.stopLossPrice.toFixed(4)} · TP: {t.takeProfitPrice.toFixed(4)}
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-right text-slate-200 tabular-nums">
                      {t.projectedRR.toFixed(2)}R
                    </td>

                    <td className="py-2.5 px-3 text-right">
                      {t.status === 'OPEN' ? (
                        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => {
                              autoLogTradeOutcome(t.id, 'WIN');
                              setAutoLogMessage(`Auto-logged Take Profit WIN for ${t.pair} into journal!`);
                              setTimeout(() => setAutoLogMessage(null), 4500);
                            }}
                            className="px-2 py-0.5 text-[10px] bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 font-bold rounded-lg border border-emerald-500/40 cursor-pointer shadow-sm transition-all"
                            title="Auto-Log Win (Hit Target Profit)"
                          >
                            +TP
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              autoLogTradeOutcome(t.id, 'LOSS');
                              setAutoLogMessage(`Auto-logged Stop Loss for ${t.pair} into journal!`);
                              setTimeout(() => setAutoLogMessage(null), 4500);
                            }}
                            className="px-2 py-0.5 text-[10px] bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 font-bold rounded-lg border border-rose-500/40 cursor-pointer shadow-sm transition-all"
                            title="Auto-Log Loss (Hit Stop Loss)"
                          >
                            -SL
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              autoLogTradeOutcome(t.id, 'BREAKEVEN');
                              setAutoLogMessage(`Auto-logged Breakeven for ${t.pair} into journal!`);
                              setTimeout(() => setAutoLogMessage(null), 4500);
                            }}
                            className="px-1.5 py-0.5 text-[10px] bg-slate-700/50 hover:bg-slate-700/75 text-slate-300 font-semibold rounded-lg border border-white/10 cursor-pointer transition-all"
                            title="Auto-Log Breakeven Exit"
                          >
                            BE
                          </button>
                        </div>
                      ) : (
                        <div>
                          <span
                            className={`font-bold tabular-nums ${
                              t.status === 'WIN'
                                ? 'text-emerald-400'
                                : t.status === 'LOSS'
                                ? 'text-rose-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {t.realizedR !== undefined
                              ? `${t.realizedR > 0 ? '+' : ''}${t.realizedR}R`
                              : t.status === 'WIN'
                              ? `+${t.projectedRR}R`
                              : t.status === 'LOSS'
                              ? '-1.0R'
                              : '0R'}
                          </span>
                          {(t.notes || '').includes('[AUTO-LOGGED') && (
                            <span className="block text-[9px] text-emerald-400/90 font-mono tracking-tighter">
                              ✓ Auto-Logged
                            </span>
                          )}
                          {t.tracking && (
                            <span className="block text-[9px] text-slate-400 font-mono">
                              MFE +{t.tracking.mfeR}R · MAE {t.tracking.maeR}R
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    <td
                      className={`py-2.5 px-3 text-right tabular-nums font-semibold ${
                        recon.netPnL.value !== null
                          ? recon.netPnL.value >= 0
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                          : (t.pnlUSD || 0) >= 0
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                      }`}
                    >
                      {recon.netPnL.value !== null ? (
                        <div>
                          <div>
                            {recon.netPnL.value >= 0
                              ? `+$${Math.abs(recon.netPnL.value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                              : `-$${Math.abs(recon.netPnL.value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                          </div>
                          <div className="text-[9px] font-normal text-amber-200/90">
                            {recon.netPnL.label}
                          </div>
                        </div>
                      ) : (
                        <div>
                          <div>
                            {(t.pnlUSD || 0) >= 0
                              ? `+$${Math.abs(t.pnlUSD || 0).toLocaleString()}`
                              : `-$${Math.abs(t.pnlUSD || 0).toLocaleString()}`}
                          </div>
                          <div className="text-[9px] font-normal text-amber-300/90">
                            {recon.provenance === 'LEGACY_IMPORT' || recon.provenance === 'UNVERIFIED'
                              ? 'Plan/Legacy · Fees UNKNOWN'
                              : `Fees ${recon.actualFees.status}`}
                          </div>
                        </div>
                      )}
                    </td>

                    <td className="py-2.5 px-3 text-center">
                      <span
                        className={`font-bold tabular-nums ${
                          t.ruleComplianceScore === 10
                            ? 'text-emerald-400'
                            : t.ruleComplianceScore >= 8
                            ? 'text-amber-400'
                            : 'text-rose-400'
                        }`}
                      >
                        {t.ruleComplianceScore}/10
                      </span>
                    </td>

                    <td className="py-2.5 px-3 text-center">
                      {t.screenshots && t.screenshots.length > 0 ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openScreenshotModal(t.screenshots[0]);
                          }}
                          className="text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{t.screenshots.length}</span>
                        </button>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    <td className="py-2.5 px-3 text-right">
                      <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          aria-label={`Inspect execution and costs for ${t.pair} (${t.date})`}
                          onClick={() => setInspectExecutionTrade(t)}
                          className="p-1 text-sky-300 hover:text-sky-200 rounded hover:bg-sky-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 cursor-pointer"
                          title="Inspect execution fills, timestamps, and cost breakdown"
                        >
                          <FileSearch className="w-3.5 h-3.5" />
                        </button>
                        {t.status !== 'OPEN' && typeof openCoachForTrade === 'function' && (
                          <button
                            type="button"
                            aria-label={`AI Coach debrief for ${t.pair} (${t.date})`}
                            onClick={() => openCoachForTrade(t.id)}
                            className="p-1 text-amber-300 hover:text-amber-200 rounded hover:bg-amber-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 cursor-pointer"
                            title="AI Post-Trade Coach Debrief"
                          >
                            <Brain className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`Edit trade ${t.pair} (${t.date})`}
                          onClick={() => openEditTradeModal(t)}
                          className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-700/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 cursor-pointer"
                          title="Edit Trade"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete trade ${t.pair} (${t.date})`}
                          onClick={() => setConfirmDeleteTrade(t)}
                          className="p-1 text-slate-400 hover:text-rose-400 rounded hover:bg-slate-700/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 cursor-pointer"
                          title="Delete Trade"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
                {tablePaddingBottom > 0 && (
                  <tr aria-hidden="true">
                    <td colSpan={11} style={{ height: `${tablePaddingBottom}px`, padding: 0 }} />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Virtualized Visual Cards View */
        <div
          ref={cardsScrollRef}
          data-testid="journal-virtual-cards-scroll"
          className="overflow-y-auto max-h-[680px] pr-1 scroll-strip"
        >
          <div
            style={{
              height: `${cardsVirtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {cardsVirtualizer.getVirtualItems().map((virtualRow) => {
              const rowTrades = cardRows[virtualRow.index] || [];
              return (
                <div
                  key={virtualRow.key}
                  data-index={virtualRow.index}
                  ref={cardsVirtualizer.measureElement}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                  className="pb-4"
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {rowTrades.map((t) => (
                      <div
                        key={t.id}
                        onClick={() => openEditTradeModal(t)}
                        className="glass-tile rounded-2xl p-5 cursor-pointer flex flex-col justify-between"
                      >
              <div>
                <div className="flex items-center justify-between pb-2.5 border-b border-white/[0.08] text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-bold font-mono px-2 py-0.5 rounded-lg text-xs ${
                        t.direction === 'BUY'
                          ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                          : 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                      }`}
                    >
                      {t.direction}
                    </span>
                    <span className="font-bold text-white text-sm">{t.pair}</span>
                    <span className="text-slate-400 font-mono text-[11px]">
                      {t.timeframeLTF}
                    </span>
                  </div>

                  {t.status === 'OPEN' ? (
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => {
                          autoLogTradeOutcome(t.id, 'WIN');
                          setAutoLogMessage(`Auto-logged Take Profit WIN for ${t.pair} into journal!`);
                          setTimeout(() => setAutoLogMessage(null), 4500);
                        }}
                        className="px-2 py-0.5 text-[10px] bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 font-bold rounded-lg border border-emerald-500/40 cursor-pointer transition-all"
                        title="Auto-Log Win"
                      >
                        +TP
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          autoLogTradeOutcome(t.id, 'LOSS');
                          setAutoLogMessage(`Auto-logged Stop Loss for ${t.pair} into journal!`);
                          setTimeout(() => setAutoLogMessage(null), 4500);
                        }}
                        className="px-2 py-0.5 text-[10px] bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 font-bold rounded-lg border border-rose-500/40 cursor-pointer transition-all"
                        title="Auto-Log Loss"
                      >
                        -SL
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          autoLogTradeOutcome(t.id, 'BREAKEVEN');
                          setAutoLogMessage(`Auto-logged Breakeven for ${t.pair} into journal!`);
                          setTimeout(() => setAutoLogMessage(null), 4500);
                        }}
                        className="px-1.5 py-0.5 text-[10px] bg-slate-700/50 hover:bg-slate-700/75 text-slate-300 font-semibold rounded-lg border border-white/10 cursor-pointer transition-all"
                        title="Auto-Log Breakeven"
                      >
                        BE
                      </button>
                    </div>
                  ) : (
                    <div className="text-right">
                      <span
                        className={`font-bold font-mono text-sm tabular-nums ${
                          t.status === 'WIN'
                            ? 'text-emerald-400'
                            : t.status === 'LOSS'
                            ? 'text-rose-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {t.realizedR !== undefined
                          ? `${t.realizedR > 0 ? '+' : ''}${t.realizedR}R`
                          : t.status === 'WIN'
                          ? `+${t.projectedRR}R`
                          : t.status === 'LOSS'
                          ? '-1.0R'
                          : 'BE'}
                      </span>
                      {(t.notes || '').includes('[AUTO-LOGGED') && (
                        <span className="block text-[9px] text-emerald-400/90 font-mono tracking-tighter">
                          ✓ Auto-Logged
                        </span>
                      )}
                      {t.tracking && (
                        <span className="block text-[9px] text-slate-400 font-mono">
                          MFE +{t.tracking.mfeR}R · MAE {t.tracking.maeR}R
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] font-mono text-slate-400 my-3">
                  <div>
                    <span className="text-slate-400 block">POI / Zone</span>
                    <span className="text-slate-200 font-medium">{t.poiType} ({t.zone})</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Date / UTC</span>
                    <span className="text-slate-200">{t.date} {t.timeUTC}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Planned RR</span>
                    <span className="text-slate-200">{t.projectedRR}R</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Rule Score</span>
                    <span
                      className={
                        t.ruleComplianceScore === 10
                          ? 'text-emerald-400 font-bold'
                          : t.ruleComplianceScore >= 8
                          ? 'text-amber-400'
                          : 'text-rose-400'
                      }
                    >
                      {t.ruleComplianceScore}/10 Rules Met
                    </span>
                  </div>
                </div>

                {t.notes && (
                  <p className="text-xs text-slate-300 line-clamp-2 italic mb-3 bg-[#090d14] p-2 rounded border border-slate-800/80">
                    "{t.notes}"
                  </p>
                )}

                {/* Screenshot Preview */}
                {t.screenshots && t.screenshots.length > 0 && (
                  <div
                    className="relative rounded overflow-hidden border border-slate-800 group h-36 bg-slate-950 mb-3"
                    onClick={(e) => {
                      e.stopPropagation();
                      openScreenshotModal(t.screenshots[0]);
                    }}
                  >
                    <ResolvedMediaImage
                      src={t.screenshots[0].url}
                      alt={t.screenshots[0].label}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex items-end p-2 justify-between">
                      <span className="text-[11px] font-mono text-white font-medium">
                        {t.screenshots[0].label}
                      </span>
                      <span className="text-[10px] text-emerald-400 bg-black/60 px-1.5 py-0.5 rounded">
                        View ({t.screenshots.length})
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2 text-xs text-slate-400 font-mono">
                <div className="flex flex-col">
                  <span>
                    P&L:{' '}
                    <strong className={t.pnlUSD && t.pnlUSD >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {t.pnlUSD && t.pnlUSD >= 0 ? `+$${t.pnlUSD}` : `-$${Math.abs(t.pnlUSD || 0)}`}
                    </strong>
                  </span>
                  <span className="text-[9px] text-amber-300/90">
                    {classifyLegacyTradeRecord(t).provenance.replace(/_/g, ' ')} ·{' '}
                    {reconcileTradePnL(t, { costAssumptionTier: costEstimateTier, costProfiles }).actualFees.status === 'KNOWN'
                      ? 'Fees Known'
                      : 'Fees UNKNOWN'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={`Inspect execution and costs for ${t.pair} (${t.date})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setInspectExecutionTrade(t);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-[10px] text-sky-200 font-bold cursor-pointer"
                    title="Inspect execution fills, timestamps, and cost breakdown"
                  >
                    <FileSearch className="w-3 h-3" />
                    <span>Audit</span>
                  </button>
                  {t.status !== 'OPEN' && typeof openCoachForTrade === 'function' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openCoachForTrade(t.id);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-[10px] text-amber-300 font-bold cursor-pointer"
                      title="Open AI Post-Trade Coach"
                    >
                      <Brain className="w-3 h-3" />
                      <span>Coach</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(confirmDeleteTrade)}
        title="Delete Trade Entry"
        message={confirmDeleteTrade ? `Delete trade ${confirmDeleteTrade.pair} (${confirmDeleteTrade.date})?` : ''}
        confirmLabel="Delete Trade"
        onCancel={() => setConfirmDeleteTrade(null)}
        onConfirm={() => {
          if (confirmDeleteTrade) {
            deleteTrade(confirmDeleteTrade.id);
          }
          setConfirmDeleteTrade(null);
        }}
      />

      <ExecutionBreakdownModal
        trade={inspectExecutionTrade}
        costAssumptionTier={costEstimateTier}
        onChangeTier={setCostEstimateTier}
        costProfiles={costProfiles}
        onUpdateCostProfile={handleUpdateCostProfile}
        onClose={() => setInspectExecutionTrade(null)}
      />

      <NativeExecutionModal
        isOpen={brokerTicketOpen}
        connections={brokerConnections}
        onClose={() => setBrokerTicketOpen(false)}
      />
    </div>
  );
};
