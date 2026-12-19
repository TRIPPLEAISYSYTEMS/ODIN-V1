import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useTrading } from '../context/TradingContext';
import { useFocusTrap } from '../lib/useFocusTrap';
import {
  Trade,
  Pair,
  Direction,
  POIType,
  ZoneType,
  HTFBias,
  TradeStatus,
  MindsetState,
  ConfluenceChecklist,
  TradeScreenshot,
  DEFAULT_PRE_TRADING_CHECKLIST,
} from '../types/trade';
import {
  X,
  CheckCircle2,
  AlertCircle,
  Camera,
  Layers,
  DollarSign,
  TrendingUp,
  Brain,
  Trash2,
  Plus,
  FileText,
  ClipboardCheck,
  Sliders,
} from 'lucide-react';
import { OdinSigil } from './OdinSigil';
import { useInstruments } from '../lib/instruments/useInstruments';
import { deriveObjectiveCompliance } from '../lib/tradingDay';
import { storeMediaFile, removeMediaUrl } from '../lib/mediaStorage';
import { ResolvedMediaImage, ResolvedMediaLink } from './MediaElements';
import {
  computeRAtPrice,
  finalizeTrackingOnClose,
  formatHoldDuration,
  formatPriceByPair,
} from '../lib/tradeTracker';

export const TradeModal: React.FC = () => {
  const { activeInstruments } = useInstruments();
  const {
    isTradeModalOpen,
    closeTradeModal,
    editingTrade,
    tradeModalPrefill,
    addTrade,
    updateTrade,
    accountEquity,
    defaultRiskPercent,
    availablePairs,
    strategies,
    activeStrategyId,
    openStrategyBuilder,
    propFirmMetrics,
    settings,
    calendarEvents,
    user,
    openSettingsSection,
  } = useTrading();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  // Form states
  const [selectedStrategyId, setSelectedStrategyId] = useState<string>(activeStrategyId);
  const [customRules, setCustomRules] = useState<Record<string, boolean>>({});
  const [isBacktest, setIsBacktest] = useState(false);
  const [date, setDate] = useState('');
  const [timeUTC, setTimeUTC] = useState('');
  const [pair, setPair] = useState<Pair>('EUR/USD');
  const [direction, setDirection] = useState<Direction>('BUY');
  const [htfBias, setHtfBias] = useState<HTFBias>('Bullish');
  const [zone, setZone] = useState<ZoneType>('Discount');
  const [poiType, setPoiType] = useState<POIType>('Order Block');
  const [timeframeLTF, setTimeframeLTF] = useState<'1m' | '5m'>('5m');
  const [timeframeMTF, setTimeframeMTF] = useState<'15m' | '1h'>('15m');
  const [timeframeHTF] = useState<'4h'>('4h');

  const [entryPrice, setEntryPrice] = useState<string>('1.08500');
  const [stopLossPrice, setStopLossPrice] = useState<string>('1.08350');
  const [takeProfitPrice, setTakeProfitPrice] = useState<string>('1.08900');
  const [exitPrice, setExitPrice] = useState<string>('');

  const [riskPercentage, setRiskPercentage] = useState<number>(defaultRiskPercent);
  const [status, setStatus] = useState<TradeStatus>('OPEN');
  const [realizedR, setRealizedR] = useState<string>('');

  const [rules, setRules] = useState<ConfluenceChecklist>({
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
  });

  const [screenshots, setScreenshots] = useState<TradeScreenshot[]>([]);
  const [newImageUrl, setNewImageUrl] = useState('');
  const [newImageLabel, setNewImageLabel] = useState<TradeScreenshot['label']>('LTF Entry / MSS (1m/5m)');
  const [newImageCaption, setNewImageCaption] = useState('');

  const [mindset, setMindset] = useState<MindsetState>('Calm & Objective');
  const [notes, setNotes] = useState('');
  const [lessonsLearned, setLessonsLearned] = useState('');
  const [gateError, setGateError] = useState<string | null>(null);
  const [overrideReason, setOverrideReason] = useState('');
  const [preTradeChecked, setPreTradeChecked] = useState<Record<string, boolean>>({});

  const preTradingChecklistItems = useMemo(
    () =>
      Array.isArray(settings.preTradingChecklist)
        ? settings.preTradingChecklist
        : DEFAULT_PRE_TRADING_CHECKLIST,
    [settings.preTradingChecklist]
  );

  // Pre-populate or reset form on open
  useEffect(() => {
    if (!isTradeModalOpen) return;

    if (editingTrade) {
      setIsBacktest(editingTrade.isBacktest);
      setDate(editingTrade.date);
      setTimeUTC(editingTrade.timeUTC);
      setPair(editingTrade.pair);
      setDirection(editingTrade.direction);
      setHtfBias(editingTrade.htfBias);
      setZone(editingTrade.zone);
      setPoiType(editingTrade.poiType);
      setTimeframeLTF(editingTrade.timeframeLTF);
      setTimeframeMTF(editingTrade.timeframeMTF);
      setEntryPrice(String(editingTrade.entryPrice));
      setStopLossPrice(String(editingTrade.stopLossPrice));
      setTakeProfitPrice(String(editingTrade.takeProfitPrice));
      setExitPrice(editingTrade.exitPrice ? String(editingTrade.exitPrice) : '');
      setRiskPercentage(editingTrade.riskPercentage);
      setStatus(editingTrade.status);
      setRealizedR(editingTrade.realizedR !== undefined ? String(editingTrade.realizedR) : '');
      setRules(editingTrade.rules);
      setScreenshots(editingTrade.screenshots || []);
      setMindset(editingTrade.mindset);
      setNotes(editingTrade.notes || '');
      setLessonsLearned(editingTrade.lessonsLearned || '');
      setPreTradeChecked(editingTrade.preTradingChecklist ? { ...editingTrade.preTradingChecklist } : {});
    } else {
      // Default new trade
      const today = new Date();
      const todayDate = today.toISOString().split('T')[0];
      const todayTime = today.toISOString().substring(11, 16);

      const prefillBacktest = Boolean(tradeModalPrefill?.isBacktest);
      const defaultStatus: TradeStatus =
        tradeModalPrefill?.status || (prefillBacktest ? 'WIN' : 'OPEN');

      setIsBacktest(prefillBacktest);
      setDate(tradeModalPrefill?.date || todayDate);
      setTimeUTC(tradeModalPrefill?.timeUTC || todayTime);
      setPair(tradeModalPrefill?.pair || 'EUR/USD');
      setDirection(tradeModalPrefill?.direction || 'BUY');
      setHtfBias(tradeModalPrefill?.htfBias || 'Bullish');
      setZone(tradeModalPrefill?.zone || 'Discount');
      setPoiType(tradeModalPrefill?.poiType || 'Order Block');
      setTimeframeLTF(tradeModalPrefill?.timeframeLTF || '5m');
      setTimeframeMTF(tradeModalPrefill?.timeframeMTF || '15m');
      setEntryPrice(
        typeof tradeModalPrefill?.entryPrice === 'number' && Number.isFinite(tradeModalPrefill.entryPrice)
          ? String(tradeModalPrefill.entryPrice)
          : '1.08500'
      );
      setStopLossPrice(
        typeof tradeModalPrefill?.stopLossPrice === 'number' && Number.isFinite(tradeModalPrefill.stopLossPrice)
          ? String(tradeModalPrefill.stopLossPrice)
          : '1.08350'
      );
      setTakeProfitPrice(
        typeof tradeModalPrefill?.takeProfitPrice === 'number' && Number.isFinite(tradeModalPrefill.takeProfitPrice)
          ? String(tradeModalPrefill.takeProfitPrice)
          : '1.08900'
      );
      setExitPrice('');
      setRiskPercentage(
        typeof tradeModalPrefill?.riskPercentage === 'number' && Number.isFinite(tradeModalPrefill.riskPercentage)
          ? tradeModalPrefill.riskPercentage
          : defaultRiskPercent
      );
      setStatus(defaultStatus);
      setRealizedR(defaultStatus === 'WIN' ? '2.67' : '');
      setRules({
        notRangingAlignedHTF: tradeModalPrefill?.rules?.notRangingAlignedHTF ?? true,
        validPOI: tradeModalPrefill?.rules?.validPOI ?? true,
        volumeAndZoneConfirmation: tradeModalPrefill?.rules?.volumeAndZoneConfirmation ?? true,
        liquiditySweep: tradeModalPrefill?.rules?.liquiditySweep ?? true,
        mssConfirmed: tradeModalPrefill?.rules?.mssConfirmed ?? true,
        inKillZone: tradeModalPrefill?.rules?.inKillZone ?? true,
        noNewsBlackout: tradeModalPrefill?.rules?.noNewsBlackout ?? true,
        minRRMet: tradeModalPrefill?.rules?.minRRMet ?? true,
        fixedRiskSizing: tradeModalPrefill?.rules?.fixedRiskSizing ?? true,
        heldPerPlan: tradeModalPrefill?.rules?.heldPerPlan ?? true,
      });
      setScreenshots([]);
      setMindset('Calm & Objective');
      setNotes(tradeModalPrefill?.notes || '');
      setLessonsLearned('');
      setPreTradeChecked({});
    }
    setGateError(null);
    setOverrideReason('');
  }, [isTradeModalOpen, editingTrade, tradeModalPrefill, defaultRiskPercent]);

  const rawEntry = Number.parseFloat(entryPrice);
  const rawSL = Number.parseFloat(stopLossPrice);
  const rawTP = Number.parseFloat(takeProfitPrice);
  const numEntry = Number.isFinite(rawEntry) && rawEntry > 0 ? rawEntry : 0;
  const numSL = Number.isFinite(rawSL) && rawSL > 0 ? rawSL : 0;
  const numTP = Number.isFinite(rawTP) && rawTP > 0 ? rawTP : 0;

  const slDistance = numEntry > 0 && numSL > 0 ? Math.abs(numEntry - numSL) : 0;
  const tpDistance = numEntry > 0 && numTP > 0 ? Math.abs(numTP - numEntry) : 0;
  const calculatedProjectedRR =
    slDistance > 1e-9 && Number.isFinite(tpDistance / slDistance)
      ? Number((tpDistance / slDistance).toFixed(2))
      : 0;

  const selectedStrategy = strategies.find((s) => s.id === selectedStrategyId);
  const minTargetRR = selectedStrategy?.minTargetRR || 2.0;

  const derivedCompliance = useMemo(
    () =>
      deriveObjectiveCompliance({
        timeUTC,
        date,
        pair,
        projectedRR: calculatedProjectedRR,
        riskPercentage,
        minTargetRR,
        settings,
        calendarEvents,
      }),
    [timeUTC, date, pair, calculatedProjectedRR, riskPercentage, minTargetRR, settings, calendarEvents]
  );

  useFocusTrap(dialogRef, isTradeModalOpen, closeTradeModal);

  if (!isTradeModalOpen) return null;

  const isMinRRMet = derivedCompliance.minRRMet;
  const riskUSD =
    Number.isFinite(accountEquity) && Number.isFinite(riskPercentage)
      ? Math.round(Math.max(0, accountEquity) * (Math.max(0, riskPercentage) / 100) * 100) / 100
      : 0;

  const effectiveRules: ConfluenceChecklist = {
    ...rules,
    inKillZone: derivedCompliance.inKillZone,
    noNewsBlackout: derivedCompliance.noNewsBlackout,
    minRRMet: derivedCompliance.minRRMet,
    fixedRiskSizing: derivedCompliance.fixedRiskSizing,
  };
  const activeComplianceScore = Object.values(effectiveRules).filter(Boolean).length;

  const handleAddScreenshotUrl = () => {
    if (!newImageUrl.trim()) return;
    const newSc: TradeScreenshot = {
      id: `sc-${Date.now()}`,
      url: newImageUrl.trim(),
      label: newImageLabel,
      caption: newImageCaption.trim() || undefined,
    };
    setScreenshots((prev) => [...prev, newSc]);
    setNewImageUrl('');
    setNewImageCaption('');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isPdf = file.type === 'application/pdf' || file.name.endsWith('.pdf');
    try {
      const mediaUrl = await storeMediaFile(file, {
        prefix: 'sc',
        fileName: file.name,
        userId: user?.id ?? null,
      });
      const newSc: TradeScreenshot = {
        id: `sc-${Date.now()}`,
        url: mediaUrl,
        label: newImageLabel,
        caption: newImageCaption.trim() || file.name,
        isPdf,
        fileName: file.name,
      };
      setScreenshots((prev) => [...prev, newSc]);
      setNewImageCaption('');
    } catch (err: any) {
      setGateError(err?.message || 'Failed to store screenshot attachment.');
    }
  };

  const preTradeCompletedCount = preTradingChecklistItems.filter((item) => Boolean(preTradeChecked[item.id])).length;
  const missingRequiredPreTrade = preTradingChecklistItems.filter(
    (item) => item.required && !preTradeChecked[item.id]
  );
  const isStrictPreTradeBlocked =
    !editingTrade &&
    !isBacktest &&
    Boolean(settings.strictPreTradeChecklist) &&
    missingRequiredPreTrade.length > 0;

  const handleNavigateToSettingsSection = (section: string) => {
    closeTradeModal();
    openSettingsSection(section);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (numEntry <= 0 || numSL <= 0 || numTP <= 0) {
      setGateError('Entry, Stop Loss, and Take Profit prices must all be finite positive numbers.');
      return;
    }

    if (Math.abs(numEntry - numSL) <= 1e-9) {
      setGateError('Stop Loss cannot equal Entry Price (stop distance must be greater than zero).');
      return;
    }

    if (!Number.isFinite(riskPercentage) || riskPercentage <= 0 || riskPercentage > 100) {
      setGateError('Risk percentage must be between 0% and 100%.');
      return;
    }

    if (isStrictPreTradeBlocked) {
      setGateError(
        `Pre-Trading Checklist incomplete: check all required items before logging this trade (${missingRequiredPreTrade.length} remaining).`
      );
      return;
    }

    const parsedCustomExit = exitPrice ? Number.parseFloat(exitPrice) : NaN;
    const hasCustomExit = Number.isFinite(parsedCustomExit) && parsedCustomExit > 0;
    const parsedCustomRealizedR = realizedR ? Number.parseFloat(realizedR) : NaN;
    if (status === 'WIN' && realizedR.trim() && !Number.isFinite(parsedCustomRealizedR)) {
      setGateError('Realized R override must be a valid finite number.');
      return;
    }

    const resolvedExitPrice = hasCustomExit
      ? parsedCustomExit
      : status === 'WIN'
      ? numTP
      : status === 'LOSS'
      ? numSL
      : status === 'BREAKEVEN'
      ? numEntry
      : undefined;

    let computedRealizedR: number | undefined = undefined;
    let computedPnLUSD: number | undefined = undefined;

    if (status === 'WIN') {
      const rawWinR = Number.isFinite(parsedCustomRealizedR)
        ? parsedCustomRealizedR
        : hasCustomExit
        ? computeRAtPrice({ direction, entryPrice: numEntry, stopLossPrice: numSL, tracking: editingTrade?.tracking }, parsedCustomExit)
        : calculatedProjectedRR;
      computedRealizedR = Number.isFinite(rawWinR) ? rawWinR : calculatedProjectedRR;
      computedPnLUSD = Math.round(riskUSD * computedRealizedR * 100) / 100;
    } else if (status === 'LOSS') {
      const rawLossR = hasCustomExit
        ? computeRAtPrice({ direction, entryPrice: numEntry, stopLossPrice: numSL, tracking: editingTrade?.tracking }, parsedCustomExit)
        : -1.0;
      computedRealizedR = Number.isFinite(rawLossR) ? rawLossR : -1.0;
      computedPnLUSD = Math.round(riskUSD * computedRealizedR * 100) / 100;
    } else if (status === 'BREAKEVEN') {
      const rawBeR =
        hasCustomExit && Math.abs(parsedCustomExit - numEntry) > 1e-9
          ? computeRAtPrice({ direction, entryPrice: numEntry, stopLossPrice: numSL, tracking: editingTrade?.tracking }, parsedCustomExit)
          : 0;
      computedRealizedR = Number.isFinite(rawBeR) ? rawBeR : 0;
      computedPnLUSD = Math.round(riskUSD * computedRealizedR * 100) / 100;
    }

    let finalNotes = (notes || '').trim();
    if (status !== 'OPEN' && !finalNotes.includes('[AUTO-LOGGED')) {
      const nowISO = new Date().toISOString().substring(0, 16).replace('T', ' ');
      const autoOutcomeLog = `\n\n[AUTO-LOGGED OUTCOME - ${nowISO} UTC]:\nStatus: ${status} | Realized: ${computedRealizedR && computedRealizedR > 0 ? '+' : ''}${computedRealizedR}R | P&L: ${(computedPnLUSD || 0) >= 0 ? '+$' : '-$'}${Math.abs(computedPnLUSD || 0)} | Exit: ${resolvedExitPrice}.`;
      finalNotes = (finalNotes ? `${finalNotes}${autoOutcomeLog}` : autoOutcomeLog).trim();
    }

    const updatedTracking =
      editingTrade?.tracking && editingTrade.status === 'OPEN' && status !== 'OPEN'
        ? finalizeTrackingOnClose(editingTrade, {
            outcome: status,
            exitPrice: resolvedExitPrice ?? numEntry,
            realizedR: computedRealizedR ?? 0,
            exitReason: 'MANUAL_CLOSE',
          })
        : editingTrade?.tracking;

    const tradeData = {
      isBacktest,
      date,
      timeUTC,
      session: derivedCompliance.sessionLabel,
      pair,
      direction,
      htfBias,
      zone,
      poiType,
      timeframeLTF,
      timeframeMTF,
      timeframeHTF,
      entryPrice: numEntry,
      stopLossPrice: numSL,
      takeProfitPrice: numTP,
      exitPrice: resolvedExitPrice,
      riskPercentage,
      accountEquity,
      riskAmountUSD: riskUSD,
      projectedRR: calculatedProjectedRR,
      realizedR: computedRealizedR,
      pnlUSD: computedPnLUSD,
      status,
      ...(updatedTracking ? { tracking: updatedTracking } : {}),
      rules: effectiveRules,
      preTradingChecklist: preTradeChecked,
      screenshots,
      mindset,
      notes: finalNotes,
      lessonsLearned,
      tags: [poiType, zone, isBacktest ? 'Backtest' : 'Live'],
    };

    try {
      setGateError(null);
      if (editingTrade) {
        updateTrade(editingTrade.id, tradeData);
      } else {
        addTrade(
          tradeData,
          overrideReason.trim() ? { overrideReason: overrideReason.trim() } : undefined
        );
      }
      closeTradeModal();
    } catch (err: any) {
      setGateError(err?.message || 'Trade blocked by Risk Gate.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={editingTrade ? 'Edit Trade Setup' : 'Log New ODIN Trade'}
      onClick={closeTradeModal}
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-4xl glass-tile rounded-3xl shadow-[0_25px_60px_rgba(0,0,0,0.85),0_0_35px_rgba(245,158,11,0.18)] overflow-hidden my-auto max-h-[92dvh] sm:max-h-[90dvh] flex flex-col border border-white/15"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-3 sm:px-6 py-3 sm:py-4 border-b border-white/[0.08] bg-black/40 backdrop-blur-xl shrink-0">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
            <OdinSigil size="sm" className="border border-amber-400/40 shrink-0" />
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">
              {editingTrade ? 'Edit Trade Setup' : 'Log New ODIN Trade'}
            </h2>
            <div className="inline-flex rounded-xl bg-black/40 p-0.5 border border-white/10 backdrop-blur-md text-xs">
              <button
                type="button"
                onClick={() => setIsBacktest(false)}
                className={`px-3 py-1 rounded-lg cursor-pointer font-medium transition-all ${
                  !isBacktest ? 'bg-amber-500 text-slate-950 font-bold shadow-[0_0_10px_rgba(245,158,11,0.4)]' : 'text-slate-400'
                }`}
              >
                Forward / Live
              </button>
              <button
                type="button"
                onClick={() => setIsBacktest(true)}
                className={`px-3 py-1 rounded-lg cursor-pointer font-medium transition-all ${
                  isBacktest ? 'bg-amber-500 text-slate-950 font-bold shadow-[0_0_10px_rgba(245,158,11,0.4)]' : 'text-slate-400'
                }`}
              >
                Manual Backtest (§13)
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={closeTradeModal}
            aria-label="Close trade modal"
            className="p-1.5 text-slate-400 hover:text-white rounded-xl hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 transition-all cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-3 sm:p-6 space-y-5 sm:space-y-6 flex-1">
          {/* Section 0: Pre-Trading Checklist (Editable in Settings) */}
          <section
            aria-label="Pre-Trading Checklist"
            className="bg-[#090d14] border border-amber-500/30 rounded-xl p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                  <ClipboardCheck className="w-3.5 h-3.5 text-amber-400" />
                  <span>Pre-Trading Checklist</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Verify your pre-entry routine before logging this setup.
                  {settings.strictPreTradeChecklist && !isBacktest && !editingTrade
                    ? ' Required items are enforced.'
                    : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {preTradingChecklistItems.length > 0 && preTradeCompletedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setPreTradeChecked({})}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 border border-white/15 hover:border-rose-500/40 text-[11px] font-mono font-bold text-slate-300 hover:text-rose-200 transition-colors cursor-pointer"
                  >
                    Clear Routine
                  </button>
                )}

                <span
                  className={`text-[11px] font-mono font-bold px-2.5 py-1 rounded-lg border tabular-nums ${
                    preTradingChecklistItems.length > 0 && missingRequiredPreTrade.length === 0
                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                      : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                  }`}
                >
                  {preTradeCompletedCount}/{preTradingChecklistItems.length} Checked
                </span>

                <button
                  type="button"
                  onClick={() => handleNavigateToSettingsSection('checklist')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-amber-500/20 border border-white/15 hover:border-amber-400/50 text-[11px] font-mono text-amber-300 hover:text-amber-200 transition-colors cursor-pointer"
                >
                  <Sliders className="w-3 h-3" />
                  <span>Editable in Settings</span>
                </button>
              </div>
            </div>

            {preTradingChecklistItems.length === 0 ? (
              <div className="p-3 rounded-lg bg-black/40 border border-white/10 text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2">
                <span>No pre-trading checklist items configured.</span>
                <button
                  type="button"
                  onClick={() => handleNavigateToSettingsSection('checklist')}
                  className="text-amber-300 hover:underline font-mono font-semibold cursor-pointer"
                >
                  Configure in Settings →
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                {preTradingChecklistItems.map((item) => {
                  const isChecked = Boolean(preTradeChecked[item.id]);
                  return (
                    <label
                      key={item.id}
                      className={`flex items-start justify-between gap-2.5 p-2.5 rounded-lg border transition-colors cursor-pointer ${
                        isChecked
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-slate-100'
                          : 'bg-[#141d2e]/60 hover:bg-[#141d2e] border-white/5 text-slate-300'
                      }`}
                    >
                      <span className="flex items-start gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) =>
                            setPreTradeChecked((prev) => ({ ...prev, [item.id]: e.target.checked }))
                          }
                          className="mt-0.5 rounded accent-amber-400 cursor-pointer shrink-0"
                        />
                        <span className="leading-snug">{item.label}</span>
                      </span>
                      <span
                        className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded shrink-0 ${
                          item.required
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            : 'bg-slate-800 text-slate-400 border border-white/10'
                        }`}
                      >
                        {item.required ? 'Required' : 'Optional'}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </section>

          {/* Section 1: Execution Context */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 text-xs font-mono">
            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Date</label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full bg-black/40 border border-white/10 rounded-xl p-2.5 text-slate-200 focus:outline-none focus:border-amber-400/50 backdrop-blur-md"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                Time (UTC) · <span className="text-amber-300">{derivedCompliance.sessionLabel}</span>
              </label>
              <input
                type="text"
                required
                value={timeUTC}
                onChange={(e) => setTimeUTC(e.target.value)}
                placeholder="07:30"
                className="w-full bg-black/40 border border-white/10 rounded-xl p-2.5 text-slate-200 focus:outline-none focus:border-amber-400/50 backdrop-blur-md"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Asset / Pair</label>
              <select
                value={pair}
                onChange={(e) => setPair(e.target.value as any)}
                className="w-full bg-black/40 border border-white/10 rounded-xl p-2.5 text-slate-200 focus:outline-none focus:border-amber-400/50 backdrop-blur-md cursor-pointer font-mono text-xs"
              >
                {activeInstruments.map((inst) => (
                  <option key={inst.symbol} value={inst.symbol} className="bg-slate-900 text-slate-200">
                    {inst.symbol} — {inst.displayName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Direction</label>
              <div className="grid grid-cols-2 gap-1 bg-black/40 p-1 rounded-xl border border-white/10 backdrop-blur-md">
                <button
                  type="button"
                  onClick={() => {
                    setDirection('BUY');
                    setZone('Discount');
                  }}
                  className={`py-1.5 text-xs font-bold rounded-lg cursor-pointer transition-all ${
                    direction === 'BUY' ? 'bg-amber-400 text-slate-950 shadow-[0_0_10px_rgba(251,191,36,0.4)]' : 'text-slate-400'
                  }`}
                >
                  BUY
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDirection('SELL');
                    setZone('Premium');
                  }}
                  className={`py-1.5 text-xs font-bold rounded-lg cursor-pointer transition-all ${
                    direction === 'SELL' ? 'bg-amber-400 text-slate-950 shadow-[0_0_10px_rgba(251,191,36,0.4)]' : 'text-slate-400'
                  }`}
                >
                  SELL
                </button>
              </div>
            </div>
          </div>

          {/* Section 2: Strategy POI & Timeframe Architecture */}
          <div className="bg-[#090d14] border border-slate-800 rounded-lg p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-emerald-400" />
              <span>Setup &amp; Strategy Parameters</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3 text-xs">
              <div>
                <label className="text-[11px] font-semibold text-amber-400 block mb-1">Strategy Playbook</label>
                <select
                  value={selectedStrategyId}
                  onChange={(e) => setSelectedStrategyId(e.target.value)}
                  className="w-full bg-[#141d2e] border border-amber-500/40 rounded p-2 text-amber-300 font-bold focus:outline-none focus:border-amber-400 cursor-pointer"
                >
                  {strategies.map((s) => (
                    <option key={s.id} value={s.id} className="bg-slate-900 text-slate-200">
                      {s.name} (Min 1:{s.minTargetRR} RR)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">Entry Setup / POI</label>
                <select
                  value={poiType}
                  onChange={(e) => setPoiType(e.target.value as POIType)}
                  className="w-full bg-[#141d2e] border border-slate-700 rounded p-2 text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  <option value="Order Block">Order Block (OB)</option>
                  <option value="FVG">Fair Value Gap (FVG)</option>
                  <option value="IFVG">Inverse FVG (IFVG)</option>
                  <option value="Flip Zone / Breaker">Flip Zone / Breaker</option>
                  <option value="Supply / Demand Zone">Supply / Demand Zone</option>
                  <option value="Liquidity Pool">Key Level / Liquidity Sweep</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">Entry Zone</label>
                <select
                  value={zone}
                  onChange={(e) => setZone(e.target.value as ZoneType)}
                  className="w-full bg-[#141d2e] border border-slate-700 rounded p-2 text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer font-mono"
                >
                  <option value="Discount">Discount / Lower Range (&lt;50%)</option>
                  <option value="Premium">Premium / Upper Range (&gt;50%)</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">HTF Bias</label>
                <select
                  value={htfBias}
                  onChange={(e) => setHtfBias(e.target.value as HTFBias)}
                  className="w-full bg-[#141d2e] border border-slate-700 rounded p-2 text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer font-mono"
                >
                  <option value="Bullish">Bullish (Long Bias)</option>
                  <option value="Bearish">Bearish (Short Bias)</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">LTF Trigger</label>
                <select
                  value={timeframeLTF}
                  onChange={(e) => setTimeframeLTF(e.target.value as '1m' | '5m')}
                  className="w-full bg-[#141d2e] border border-slate-700 rounded p-2 text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer font-mono"
                >
                  <option value="1m">1m (LTF Entry Trigger)</option>
                  <option value="5m">5m (LTF Entry Trigger)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section 3: Risk & Execution Pricing (Calculates RR and Enforces §9 Hard Gate) */}
          <div className="bg-[#090d14] border border-slate-800 rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                <span>Price Levels & Risk Sizing (§2 & §9)</span>
              </h3>
              <div className="text-xs font-mono">
                Projected RR:{' '}
                <span className={`font-bold ${isMinRRMet ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {calculatedProjectedRR}:1 {isMinRRMet ? '✓ (Min 1:2 Met)' : '✗ (Violation < 1:2)'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono">
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">Entry Price</label>
                <input
                  type="number"
                  step="0.00001"
                  required
                  value={entryPrice}
                  onChange={(e) => setEntryPrice(e.target.value)}
                  className="w-full bg-[#141d2e] border border-slate-700 rounded p-2 text-slate-200 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">Stop Loss (Beyond POI)</label>
                <input
                  type="number"
                  step="0.00001"
                  required
                  value={stopLossPrice}
                  onChange={(e) => setStopLossPrice(e.target.value)}
                  className="w-full bg-[#141d2e] border border-slate-700 rounded p-2 text-slate-200 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">Take Profit (Target)</label>
                <input
                  type="number"
                  step="0.00001"
                  required
                  value={takeProfitPrice}
                  onChange={(e) => setTakeProfitPrice(e.target.value)}
                  className="w-full bg-[#141d2e] border border-slate-700 rounded p-2 text-slate-200 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">Risk % (0.5%–1.0% Fixed)</label>
                <select
                  value={riskPercentage}
                  onChange={(e) => setRiskPercentage(Number(e.target.value))}
                  className="w-full bg-[#141d2e] border border-slate-700 rounded p-2 text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  <option value={0.5}>0.5% (${(accountEquity * 0.005).toFixed(0)})</option>
                  <option value={0.75}>0.75% (${(accountEquity * 0.0075).toFixed(0)})</option>
                  <option value={1.0}>1.0% (${(accountEquity * 0.01).toFixed(0)}) - Maximum Cap</option>
                </select>
              </div>
            </div>

            {/* Outcome Status Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono pt-2 border-t border-slate-800">
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">Trade Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TradeStatus)}
                  className="w-full bg-[#141d2e] border border-slate-700 rounded p-2 text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer font-bold"
                >
                  <option value="WIN">WIN (Hit Target / Target Met)</option>
                  <option value="LOSS">LOSS (Stopped Out)</option>
                  <option value="BREAKEVEN">BREAKEVEN (0R)</option>
                  <option value="OPEN">OPEN (Currently Active)</option>
                </select>
              </div>

              {status === 'WIN' && (
                <div>
                  <label className="text-[11px] font-semibold text-slate-400 block mb-1">Realized R Multiple</label>
                  <input
                    type="number"
                    step="0.01"
                    value={realizedR}
                    onChange={(e) => setRealizedR(e.target.value)}
                    placeholder={String(calculatedProjectedRR)}
                    className="w-full bg-[#141d2e] border border-slate-700 rounded p-2 text-emerald-400 font-bold focus:outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">Exit Price (Optional)</label>
                <input
                  type="number"
                  step="0.00001"
                  value={exitPrice}
                  onChange={(e) => setExitPrice(e.target.value)}
                  placeholder={status === 'WIN' ? takeProfitPrice : status === 'LOSS' ? stopLossPrice : ''}
                  className="w-full bg-[#141d2e] border border-slate-700 rounded p-2 text-slate-200 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex flex-col justify-end">
                <div className="text-[11px] text-slate-400">Total Dollar Risk:</div>
                <div className="font-bold text-slate-200 text-sm mt-0.5">
                  ${riskUSD.toLocaleString()} USD ({riskPercentage}%)
                </div>
              </div>
            </div>

            {status === 'OPEN' && !isBacktest && (
              <p className="text-[11px] font-mono text-amber-300/90 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2">
                Active Trade Mode: ODIN tracks price progress, MFE/MAE, and milestones until this trade hits TP, SL, or is closed, then auto-logs the final outcome to your Journal.
              </p>
            )}

            {editingTrade?.tracking && (
              <div className="rounded-lg bg-black/40 border border-white/10 p-3 space-y-1.5 text-[11px] font-mono">
                <div className="flex flex-wrap items-center justify-between gap-2 text-slate-300">
                  <span className="font-bold text-amber-300 uppercase">Tracked Lifecycle Telemetry</span>
                  <span className="text-slate-400">
                    Hold: {formatHoldDuration(editingTrade.tracking.openedAt, editingTrade.tracking.closedAt || Date.now())}
                  </span>
                </div>
                <div className="flex flex-wrap gap-4 text-slate-400 tabular-nums">
                  <span>
                    Last Price:{' '}
                    <strong className="text-slate-200">
                      {editingTrade.tracking.currentPrice !== undefined
                        ? formatPriceByPair(pair, editingTrade.tracking.currentPrice)
                        : '—'}
                    </strong>
                  </span>
                  <span>
                    MFE: <strong className="text-emerald-400">+{editingTrade.tracking.mfeR}R</strong>
                  </span>
                  <span>
                    MAE: <strong className="text-rose-400">{editingTrade.tracking.maeR}R</strong>
                  </span>
                  <span>
                    Milestones: <strong className="text-slate-200">{editingTrade.tracking.milestones.length}</strong>
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Section 4: Mandatory Confluence Ticklist (§6 & §2 Hard Gates) */}
          <div className="bg-[#090d14] border border-slate-800 rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>ODIN Confluence & System Rules Checklist (§6)</span>
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Every trade must be audited against the 10 core execution rules.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleNavigateToSettingsSection('risk')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-amber-500/20 border border-white/15 hover:border-amber-400/50 text-[11px] font-mono text-amber-300 hover:text-amber-200 transition-colors cursor-pointer"
                >
                  <Sliders className="w-3 h-3" />
                  <span>Editable in Settings</span>
                </button>
                <span className="text-[10px] font-mono text-amber-300 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded">
                  4 Objective Rules Auto-Derived
                </span>
                <span className="text-xs font-mono font-bold text-white bg-slate-800 px-2 py-1 rounded">
                  Score: {activeComplianceScore}/10
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs text-slate-300">
              <label className="flex items-start gap-2 p-2 rounded bg-[#141d2e]/60 hover:bg-[#141d2e] cursor-pointer transition-colors">
                <input
                  type="checkbox"
                  checked={rules.notRangingAlignedHTF}
                  onChange={(e) => setRules({ ...rules, notRangingAlignedHTF: e.target.checked })}
                  className="mt-0.5 rounded text-emerald-500 focus:ring-0"
                />
                <span>Market structure &amp; trend align with higher-timeframe bias</span>
              </label>

              <label className="flex items-start gap-2 p-2 rounded bg-[#141d2e]/60 hover:bg-[#141d2e] cursor-pointer transition-colors">
                <input
                  type="checkbox"
                  checked={rules.validPOI}
                  onChange={(e) => setRules({ ...rules, validPOI: e.target.checked })}
                  className="mt-0.5 rounded text-emerald-500 focus:ring-0"
                />
                <span>Entry setup matches a valid playbook zone or pattern</span>
              </label>

              <label className="flex items-start gap-2 p-2 rounded bg-[#141d2e]/60 hover:bg-[#141d2e] cursor-pointer transition-colors">
                <input
                  type="checkbox"
                  checked={rules.volumeAndZoneConfirmation}
                  onChange={(e) => setRules({ ...rules, volumeAndZoneConfirmation: e.target.checked })}
                  className="mt-0.5 rounded text-emerald-500 focus:ring-0"
                />
                <span>Zone confluence &amp; volume / momentum confirmation present</span>
              </label>

              <label className="flex items-start gap-2 p-2 rounded bg-[#141d2e]/60 hover:bg-[#141d2e] cursor-pointer transition-colors">
                <input
                  type="checkbox"
                  checked={rules.liquiditySweep}
                  onChange={(e) => setRules({ ...rules, liquiditySweep: e.target.checked })}
                  className="mt-0.5 rounded text-emerald-500 focus:ring-0"
                />
                <span>Key level reaction, breakout, or liquidity sweep confirmed</span>
              </label>

              <label className="flex items-start gap-2 p-2 rounded bg-[#141d2e]/60 hover:bg-[#141d2e] cursor-pointer transition-colors">
                <input
                  type="checkbox"
                  checked={rules.mssConfirmed}
                  onChange={(e) => setRules({ ...rules, mssConfirmed: e.target.checked })}
                  className="mt-0.5 rounded text-emerald-500 focus:ring-0"
                />
                <span>Lower-timeframe entry trigger confirmed per playbook</span>
              </label>

              <label className="flex items-start gap-2 p-2 rounded bg-[#0c1320] border border-white/5 text-slate-400">
                <input
                  type="checkbox"
                  checked={derivedCompliance.inKillZone}
                  disabled
                  readOnly
                  aria-label="In Kill Zone (auto-derived)"
                  className="mt-0.5 rounded text-emerald-500 opacity-80"
                />
                <span>
                  Setup falls within configured session window ({derivedCompliance.sessionLabel}) · <strong className="text-amber-300">Auto-derived</strong>
                </span>
              </label>

              <label className="flex items-start gap-2 p-2 rounded bg-[#0c1320] border border-white/5 text-slate-400">
                <input
                  type="checkbox"
                  checked={derivedCompliance.noNewsBlackout}
                  disabled
                  readOnly
                  aria-label="No News Blackout (auto-derived)"
                  className="mt-0.5 rounded text-emerald-500 opacity-80"
                />
                <span>
                  {derivedCompliance.noNewsBlackout
                    ? 'No dated high-impact news blackout active · '
                    : `${derivedCompliance.blackoutReason || 'News blackout active'} · `}
                  <strong className="text-amber-300">Auto-derived</strong>
                </span>
              </label>

              <label className="flex items-start gap-2 p-2 rounded bg-[#0c1320] border border-white/5 text-slate-400">
                <input
                  type="checkbox"
                  checked={derivedCompliance.minRRMet}
                  disabled
                  readOnly
                  aria-label="Minimum RR Met (auto-derived)"
                  className="mt-0.5 rounded text-emerald-500 opacity-80"
                />
                <span>
                  Structural Risk-to-Reward ratio ≥ 1:{minTargetRR} · <strong className="text-amber-300">Auto-derived</strong>
                </span>
              </label>

              <label className="flex items-start gap-2 p-2 rounded bg-[#0c1320] border border-white/5 text-slate-400">
                <input
                  type="checkbox"
                  checked={derivedCompliance.fixedRiskSizing}
                  disabled
                  readOnly
                  aria-label="Fixed Risk Sizing (auto-derived)"
                  className="mt-0.5 rounded text-emerald-500 opacity-80"
                />
                <span>
                  Risk strictly 0.5%–1.0% fixed · <strong className="text-amber-300">Auto-derived</strong>
                </span>
              </label>

              <label className="flex items-start gap-2 p-2 rounded bg-[#141d2e]/60 hover:bg-[#141d2e] cursor-pointer transition-colors">
                <input
                  type="checkbox"
                  checked={rules.heldPerPlan}
                  onChange={(e) => setRules({ ...rules, heldPerPlan: e.target.checked })}
                  className="mt-0.5 rounded text-emerald-500 focus:ring-0"
                />
                <span>Held per original plan — no emotion-driven or early exits (§2)</span>
              </label>
            </div>
          </div>

          {/* Section 5: Chart Screenshots & Strategy PDF Attachments */}
          <div className="bg-[#090d14] border border-slate-800 rounded-lg p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5 text-blue-400" />
              <span>Chart Screenshots & Strategy Playbook Documents (PDF / Images)</span>
            </h3>

            {/* Screenshots list */}
            {screenshots.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {screenshots.map((sc, i) => (
                  <div key={sc.id} className="relative rounded border border-slate-700 bg-slate-900 overflow-hidden group">
                    {sc.isPdf ? (
                      <div className="w-full h-28 bg-slate-950 flex flex-col items-center justify-center p-3 text-center border-b border-slate-800">
                        <FileText className="w-8 h-8 text-amber-400 mb-1" />
                        <span className="text-[10px] font-mono text-amber-300 truncate max-w-full font-semibold">
                          {sc.fileName || 'PDF Document'}
                        </span>
                        <ResolvedMediaLink
                          href={sc.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[9px] text-blue-400 hover:underline mt-1"
                        >
                          View PDF
                        </ResolvedMediaLink>
                      </div>
                    ) : (
                      <ResolvedMediaImage src={sc.url} alt={sc.label} className="w-full h-28 object-cover" />
                    )}
                    <div className="p-1.5 text-[11px] font-mono text-slate-300 bg-[#0e1420]">
                      <div className="font-semibold truncate">{sc.label}</div>
                      {sc.caption && <div className="text-[10px] text-slate-400 truncate">{sc.caption}</div>}
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove screenshot ${sc.label}`}
                      onClick={() => {
                        void removeMediaUrl(sc.url);
                        setScreenshots((prev) => prev.filter((_, idx) => idx !== i));
                      }}
                      className="absolute top-1 right-1 p-1 bg-rose-600/90 text-white rounded opacity-0 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Add screenshot/PDF row */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2 text-xs pt-2">
              <div className="md:col-span-2 flex gap-2">
                <input
                  type="text"
                  aria-label="Chart image or PDF URL"
                  value={newImageUrl}
                  onChange={(e) => setNewImageUrl(e.target.value)}
                  placeholder="Paste chart image or PDF URL..."
                  className="flex-1 bg-[#141d2e] border border-slate-700 rounded px-2.5 py-1.5 text-slate-200 text-xs focus:outline-none focus:border-emerald-500"
                />
                <label className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded border border-slate-700 cursor-pointer text-xs flex items-center shrink-0">
                  <span>Upload File</span>
                  <input type="file" aria-label="Upload chart image or PDF" accept="image/*,.pdf,application/pdf" onChange={handleFileUpload} className="hidden" />
                </label>
              </div>

              <div>
                <select
                  value={newImageLabel}
                  onChange={(e) => setNewImageLabel(e.target.value as TradeScreenshot['label'])}
                  className="w-full bg-[#141d2e] border border-slate-700 rounded px-2 py-1.5 text-slate-200 text-xs cursor-pointer"
                >
                  <option value="LTF Entry / MSS (1m/5m)">LTF Entry Trigger (1m/5m)</option>
                  <option value="MTF POI (1H/15m)">MTF Setup Zone (1H/15m)</option>
                  <option value="HTF Bias (4H)">HTF Bias (4H)</option>
                  <option value="Outcome / Exit">Outcome / Exit</option>
                  <option value="General">General Markup / Strategy</option>
                </select>
              </div>

              <button
                type="button"
                onClick={handleAddScreenshotUrl}
                disabled={!newImageUrl.trim()}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded text-xs font-semibold cursor-pointer"
              >
                Add Link
              </button>
            </div>
          </div>

          {/* Section 6: Mindset, Trade Notes & Retrospective */}
          <div className="bg-[#090d14] border border-slate-800 rounded-lg p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Brain className="w-3.5 h-3.5 text-purple-400" />
              <span>Trader Psychology & Post-Trade Retrospective</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">Psychological State</label>
                <select
                  value={mindset}
                  onChange={(e) => setMindset(e.target.value as MindsetState)}
                  className="w-full bg-[#141d2e] border border-slate-700 rounded p-2 text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  <option value="Calm & Objective">Calm & Objective</option>
                  <option value="Focused">Focused</option>
                  <option value="Hesitant">Hesitant (Second Guessing)</option>
                  <option value="FOMO / Rushed">FOMO / Rushed (Fear of Missing Out)</option>
                  <option value="Revenge Bias">Revenge Bias (After a Loss)</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="text-[11px] font-semibold text-slate-400 block mb-1">Lessons Learned / Feedback Loop</label>
                <input
                  type="text"
                  value={lessonsLearned}
                  onChange={(e) => setLessonsLearned(e.target.value)}
                  placeholder="e.g. Waiting for confirmation prevented an early stop-out."
                  className="w-full bg-[#141d2e] border border-slate-700 rounded p-2 text-slate-200 focus:outline-none focus:border-emerald-500 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Trade Notes & Execution Context</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Describe setup context, confirmation trigger quality, key levels, and target rationale..."
                className="w-full bg-[#141d2e] border border-slate-700 rounded p-2 text-slate-200 focus:outline-none focus:border-emerald-500 text-xs"
              />
            </div>
          </div>

          {/* Gate Violation & Override Reason Panel */}
          {gateError && (
            <div role="alert" className="p-4 rounded-xl bg-rose-500/15 border border-rose-500/40 space-y-3 text-xs font-mono">
              <div className="flex items-start gap-2 text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span>{gateError}</span>
              </div>
              {!editingTrade && (
                <div className="space-y-1.5 pt-2 border-t border-rose-500/20">
                  <label className="block text-[11px] text-amber-300 font-semibold">
                    Override Reason (required to log despite overridable gate violation)
                  </label>
                  <input
                    type="text"
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="Enter mandatory non-empty reason for audit log..."
                    className="w-full bg-black/50 border border-amber-400/40 rounded-lg p-2 text-slate-200 focus:outline-none focus:border-amber-400"
                  />
                </div>
              )}
            </div>
          )}

          {/* Footer Save Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={closeTradeModal}
              className="px-5 py-2.5 text-xs font-semibold text-slate-400 hover:text-white rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 transition-all cursor-pointer"
            >
              Cancel
            </button>

            <button
              type="submit"
              className="px-7 py-2.5 text-xs font-bold text-slate-950 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 rounded-xl transition-all cursor-pointer shadow-[0_0_20px_rgba(245,158,11,0.35)] active:scale-95"
            >
              {editingTrade
                ? 'Update Trade Setup'
                : gateError && overrideReason.trim()
                ? 'Override & Save Trade'
                : 'Save & Sync Trade'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
