import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Clock,
  FlaskConical,
  LineChart,
  Play,
  PlusCircle,
  Radar,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Square,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useTrading } from '../context/TradingContext';
import type { CandleData } from '../lib/indicators';
import { getAllUserDatasetsFromIDB } from '../lib/db';
import { extractJsonFromAiTextClient, postAiEndpointWithFallback } from '../lib/clientAiRouter';
import { classifyTradeSession } from '../lib/tradingDay';
import {
  buildChartFocusFromScoutAlert,
  buildTradePrefillFromScoutAlert,
  evaluatePairScout,
  getPriceDecimalsForPair,
  resolvePresetTimeframes,
} from '../lib/scout/scoutEngine';
import { loadScoutCandlesForPair } from '../lib/scout/scoutMarketLoader';
import {
  formatMarketKeySlotLabel,
  getScoutLabKeySlot,
  getScoutScanKeySlot,
  isTwelveDataDedicatedDualKeyActive,
} from '../lib/marketData/keyRouting';
import {
  getStrategyIndicatorOption,
  resolveStrategyIndicatorKeys,
} from '../lib/scout/strategyIndicators';
import {
  advanceScoutLabBatch,
  createDefaultScoutLabBatch,
  loadScoutAlerts,
  loadScoutConfig,
  loadScoutCooldowns,
  loadScoutLabBatch,
  saveScoutAlerts,
  saveScoutConfig,
  saveScoutCooldowns,
  saveScoutLabBatch,
} from '../lib/scout/scoutStorage';
import type {
  ScoutAiBrief,
  ScoutAlert,
  ScoutAutoInterval,
  ScoutCooldownMap,
  ScoutDetectorConfig,
  ScoutDetectorFamily,
  ScoutLabBatchInfo,
  ScoutScanSummary,
  ScoutTimeframePreset,
} from '../types/scout';
import { ScoutSetupDrawer } from './scout/ScoutSetupDrawer';
import { ScoutAutoLogButton } from './scout/ScoutAutoLogButton';
import { ScoutJournalTab } from './scout/ScoutJournalTab';
import {
  computeScoutTestDemoSummary,
  findScoutLoggedTradesForAlert,
  type ScoutAutoLogMode,
} from '../lib/scout/scoutAutoLog';
import { USER_SESSION_RESET_EVENT } from '../lib/userSessionIsolation';

const DETECTOR_LABELS: Array<{ key: ScoutDetectorFamily; label: string }> = [
  { key: 'fvg', label: 'FVG' },
  { key: 'supplyDemand', label: 'Supply / Demand' },
  { key: 'mss', label: 'MSS' },
  { key: 'liquiditySweep', label: 'Liquidity Sweeps' },
  { key: 'orderBlock', label: 'Order Blocks' },
  { key: 'patterns', label: 'Patterns' },
];

const TIMEFRAME_PRESETS: Array<{ id: ScoutTimeframePreset; label: string }> = [
  { id: '4h/15m', label: '4H → 15m' },
  { id: '1h/5m', label: '1H → 5m' },
  { id: '15m/1m', label: '15m → 1m' },
];

const AUTO_INTERVALS: Array<{ id: ScoutAutoInterval; label: string; ms: number }> = [
  { id: 'OFF', label: 'Manual', ms: 0 },
  { id: '1m', label: 'Every 1m', ms: 60_000 },
  { id: '5m', label: 'Every 5m', ms: 300_000 },
  { id: '15m', label: 'Every 15m', ms: 900_000 },
];

const COOLDOWN_OPTIONS = [15, 30, 60, 240];

type LifecycleFilter = 'ALL' | 'FIRST_TAP' | 'FORMATION' | 'PASSED_ONLY';
type DirectionFilter = 'ALL' | 'BULLISH' | 'BEARISH';
type SortField = 'newest' | 'pair' | 'rr' | 'confluence';

export const ScoutAgentView: React.FC = () => {
  const {
    settings,
    updateSettings,
    strategies,
    availablePairs,
    accountEquity,
    defaultRiskPercent,
    setActiveTab,
    openSettingsSection,
    openCreateTradeModal,
    pushNotification,
    openScoutChartFocus,
    pendingScoutAlertId,
    clearPendingScoutAlertId,
    trades,
    accounts,
    activeAccount,
    autoLogScoutTrade,
    autoLogScoutBatchToLab,
    resetScoutLabData,
    pendingScoutTab,
    clearPendingScoutTab,
    openEditTradeModal,
    deleteTrade,
    autoLogTradeOutcome,
    trackerFeedStatus,
    labFeedStatus,
    lastLabPollAt,
    lastLabKeySlot,
    isLabTrackingPolling,
    syncScoutLabTradesNow,
    mt5Status,
    applyMt5StatusUpdate,
    refreshMt5Status,
    dispatchTradeToMt5,
  } = useTrading();

  const isDualKeyActive = isTwelveDataDedicatedDualKeyActive(settings);
  const assignedScanSlot = getScoutScanKeySlot(settings);
  const assignedLabSlot = getScoutLabKeySlot(settings);

  const selectedStrategy = useMemo(() => {
    const list = Array.isArray(strategies) ? strategies : [];
    if (list.length === 0) return undefined;
    if (settings.activeScoutStrategyId) {
      const matched = list.find((s) => s.id === settings.activeScoutStrategyId);
      if (matched) return matched;
    }
    return list.find((s) => s.isDefault) || list[0];
  }, [strategies, settings.activeScoutStrategyId]);

  const selectedStrategyIndicatorKeys = useMemo(
    () => resolveStrategyIndicatorKeys(selectedStrategy, settings),
    [selectedStrategy, settings]
  );

  const pairPool = useMemo(() => {
    const merged = Array.from(new Set([...(settings.activePairs || []), ...(availablePairs || [])]));
    return merged.length > 0 ? merged : ['EUR/USD', 'GBP/USD', 'USD/JPY', 'XAU/USD'];
  }, [settings.activePairs, availablePairs]);

  const [config, setConfig] = useState<ScoutDetectorConfig>(() => loadScoutConfig(pairPool));
  const [alerts, setAlerts] = useState<ScoutAlert[]>(() => loadScoutAlerts());
  const [cooldowns, setCooldowns] = useState<ScoutCooldownMap>(() => loadScoutCooldowns());
  const [labBatch, setLabBatch] = useState<ScoutLabBatchInfo>(() => loadScoutLabBatch());
  const [selectedAlertId, setSelectedAlertId] = useState<string | null>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [scoutTab, setScoutTab] = useState<'RADAR' | 'JOURNAL'>('RADAR');
  const [scanSummary, setScanSummary] = useState<ScoutScanSummary | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  const [lifecycleFilter, setLifecycleFilter] = useState<LifecycleFilter>('ALL');
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortField>('newest');

  const [isGeneratingBrief, setIsGeneratingBrief] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  const [autoLogNotice, setAutoLogNotice] = useState<{
    type: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  const scoutTestSummary = useMemo(
    () =>
      computeScoutTestDemoSummary(
        Array.isArray(trades) ? trades : [],
        Array.isArray(accounts) ? accounts : [],
        Array.isArray(strategies) ? strategies : []
      ),
    [trades, accounts, strategies]
  );

  const autoLogAllToLab = config.autoLogAllToLab !== false;
  const alertsRef = useRef<ScoutAlert[]>(alerts);
  alertsRef.current = alerts;
  const cooldownsRef = useRef<ScoutCooldownMap>(cooldowns);
  cooldownsRef.current = cooldowns;
  const scanningRef = useRef(false);
  const autoLoggedAttemptedIdsRef = useRef<Set<string>>(new Set());
  const scannedCandlesRef = useRef<Map<string, { htfCandles: CandleData[]; ltfCandles: CandleData[] }>>(
    new Map()
  );

  // Persist config, alerts, cooldowns
  useEffect(() => {
    saveScoutConfig(config);
  }, [config]);

  useEffect(() => {
    saveScoutAlerts(alerts);
  }, [alerts]);

  // Automatically log ALL Scout trade suggestions into the separate Research Lab demo account
  useEffect(() => {
    if (!autoLogAllToLab || alerts.length === 0 || typeof autoLogScoutBatchToLab !== 'function') {
      return;
    }
    const unattempted = alerts.filter((a) => !autoLoggedAttemptedIdsRef.current.has(a.id));
    if (unattempted.length === 0) return;
    for (const a of unattempted) {
      autoLoggedAttemptedIdsRef.current.add(a.id);
    }
    autoLogScoutBatchToLab(unattempted);
  }, [alerts, autoLogAllToLab, autoLogScoutBatchToLab]);

  useEffect(() => {
    saveScoutCooldowns(cooldowns);
  }, [cooldowns]);

  useEffect(() => {
    saveScoutLabBatch(labBatch);
  }, [labBatch]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleReset = () => {
      setConfig(loadScoutConfig(pairPool));
      setAlerts([]);
      setCooldowns({});
      setLabBatch(createDefaultScoutLabBatch());
      setSelectedAlertId(null);
      setScanSummary(null);
      setScanError(null);
      setBriefError(null);
      scannedCandlesRef.current.clear();
      autoLoggedAttemptedIdsRef.current.clear();
    };
    window.addEventListener(USER_SESSION_RESET_EVENT, handleReset);
    return () => window.removeEventListener(USER_SESSION_RESET_EVENT, handleReset);
  }, [pairPool]);

  // Honor deep-link to a specific Scout sub-tab (e.g. from Settings → Accounts or notifications)
  useEffect(() => {
    if (!pendingScoutTab) return;
    setScoutTab(pendingScoutTab);
    if (typeof clearPendingScoutTab === 'function') {
      clearPendingScoutTab();
    }
  }, [pendingScoutTab, clearPendingScoutTab]);

  // Honor notification click deep-link to a specific alert
  useEffect(() => {
    if (pendingScoutAlertId) {
      setSelectedAlertId(pendingScoutAlertId);
      clearPendingScoutAlertId?.();
    }
  }, [pendingScoutAlertId, clearPendingScoutAlertId]);

  const currentSessionLabel = useMemo(() => {
    const now = new Date();
    const hhmm = `${String(now.getUTCHours()).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')}`;
    return classifyTradeSession(hhmm, settings);
  }, [settings]);

  const isInKillZone = currentSessionLabel !== 'Off-Session';

  const runScan = useCallback(async () => {
    if (scanningRef.current) return;
    const pairs = config.selectedPairs.length > 0 ? config.selectedPairs : pairPool.slice(0, 4);
    if (pairs.length === 0) return;

    scanningRef.current = true;
    setIsScanning(true);
    setScanError(null);

    const { htf, ltf } = resolvePresetTimeframes(config.timeframePreset);
    const nowMs = Date.now();
    const nextCooldowns: ScoutCooldownMap = { ...cooldownsRef.current };
    const foundBatch: ScoutAlert[] = [];
    const pairStatuses: ScoutScanSummary['pairStatuses'] = [];
    let blockedBySession = 0;
    let blockedByCooldown = 0;
    let pairsWithData = 0;

    let cachedDatasets: Awaited<ReturnType<typeof getAllUserDatasetsFromIDB>> = [];
    try {
      cachedDatasets = await getAllUserDatasetsFromIDB();
    } catch {
      cachedDatasets = [];
    }

    for (const pair of pairs) {
      const loaded = await loadScoutCandlesForPair({
        pair,
        htfTimeframe: htf,
        ltfTimeframe: ltf,
        settings,
        cachedDatasets,
      });

      if (loaded.ltfCandles.length < 10) {
        pairStatuses.push({
          pair,
          ok: false,
          htfBars: loaded.htfCandles.length,
          ltfBars: loaded.ltfCandles.length,
          alertsFound: 0,
          error: loaded.error,
        });
        continue;
      }

      pairsWithData++;
      scannedCandlesRef.current.set(pair.trim().toUpperCase(), {
        htfCandles: loaded.htfCandles,
        ltfCandles: loaded.ltfCandles,
      });
      const evaluated = evaluatePairScout({
        pair,
        htfCandles: loaded.htfCandles,
        ltfCandles: loaded.ltfCandles,
        htfTimeframe: htf,
        ltfTimeframe: ltf,
        config,
        settings,
        dataSource: loaded.dataSource,
        nowMs,
        cooldownMap: nextCooldowns,
        strategy: selectedStrategy
          ? {
              id: selectedStrategy.id,
              name: selectedStrategy.name,
              indicatorKeys: selectedStrategyIndicatorKeys,
            }
          : undefined,
      });

      for (const a of evaluated) {
        if (a.gateResult === 'BLOCKED_SESSION') blockedBySession++;
        if (a.gateResult === 'BLOCKED_COOLDOWN') blockedByCooldown++;
      }

      foundBatch.push(...evaluated);
      pairStatuses.push({
        pair,
        ok: true,
        dataSource: loaded.dataSource,
        htfBars: loaded.htfCandles.length,
        ltfBars: loaded.ltfCandles.length,
        alertsFound: evaluated.length,
      });
    }

    // Merge deduplicated alerts preserving existing AI briefs and user state
    const existingById = new Map(alertsRef.current.map((a) => [a.id, a]));
    let newAlertsCount = 0;
    const newlyTriggered: ScoutAlert[] = [];

    for (const candidate of foundBatch) {
      const existing = existingById.get(candidate.id);
      if (existing) {
        existingById.set(candidate.id, {
          ...candidate,
          userState: existing.userState,
          aiBrief: existing.aiBrief,
          detectedAt: existing.detectedAt,
        });
      } else {
        existingById.set(candidate.id, candidate);
        newAlertsCount++;
        if (candidate.gateResult === 'PASSED') {
          newlyTriggered.push(candidate);
          nextCooldowns[`${candidate.pair}:${candidate.direction}`] = nowMs;
        }
      }
    }

    const mergedAlerts = Array.from(existingById.values())
      .sort((a, b) => b.detectedAt - a.detectedAt)
      .slice(0, 120);

    setAlerts(mergedAlerts);
    setCooldowns(nextCooldowns);

    // Immediately auto-log all Scout trade suggestions into the separate Research Lab account
    if (autoLogAllToLab && mergedAlerts.length > 0 && typeof autoLogScoutBatchToLab === 'function') {
      for (const a of mergedAlerts) {
        autoLoggedAttemptedIdsRef.current.add(a.id);
      }
      autoLogScoutBatchToLab(mergedAlerts);
    }

    // Push gated alerts to ODIN's unified Notification Center
    if (newlyTriggered.length > 0 && typeof pushNotification === 'function') {
      const minGrade = settings.notificationPreferences?.scout?.minGrade || 'ANY';
      const gradeRank = (g?: string): number => {
        if (g === 'A+') return 4;
        if (g === 'A') return 3;
        if (g === 'B') return 2;
        if (g === 'C') return 1;
        return 0;
      };
      const minRank = minGrade === 'ANY' ? 0 : gradeRank(minGrade);
      const eligible =
        minRank === 0
          ? newlyTriggered
          : newlyTriggered.filter((a) => gradeRank((a as { grade?: string; setupGrade?: string }).grade || (a as { grade?: string; setupGrade?: string }).setupGrade) >= minRank);

      if (eligible.length > 0) {
        const lead = eligible[0];
        const title =
          eligible.length === 1
            ? `Scout: ${lead.direction === 'BULLISH' ? 'Bullish' : 'Bearish'} ${lead.pair}`
            : `Scout: ${eligible.length} new setups detected`;
        const message =
          eligible.length === 1
            ? `${lead.primaryLabel} (${lead.triggerEvent === 'FIRST_TAP' ? 'First fresh tap' : 'Formation'}) · ${lead.htfTimeframe}/${lead.ltfTimeframe} · 1:${lead.geometry.projectedRR}R`
            : `${eligible.slice(0, 3).map((a) => a.pair).join(', ')} passed session & cooldown gates.`;
        pushNotification({
          category: 'SCOUT',
          scoutEvent: 'NEW_SETUP',
          severity: 'info',
          title,
          message,
          dedupeKey: `scout:${lead.id}`,
          actionLabel: 'Inspect Setup',
          actionTab: 'scout',
          actionScoutAlertId: lead.id,
        });
      }
    }

    if (pairsWithData === 0) {
      const firstErr = pairStatuses.find((s) => s.error)?.error;
      setScanError(
        firstErr ||
          'No live market feed or cached candle datasets available. Connect TwelveData/OANDA in Settings or import CSV data in Backtest Lab.'
      );
    }

    setScanSummary({
      scannedAt: nowMs,
      pairsScanned: pairs.length,
      pairsWithData,
      pairStatuses,
      newAlertsCount,
      blockedBySession,
      blockedByCooldown,
    });

    if (!selectedAlertId && mergedAlerts.length > 0) {
      const firstVisible = mergedAlerts.find((a) => a.userState !== 'DISMISSED');
      if (firstVisible) setSelectedAlertId(firstVisible.id);
    }

    scanningRef.current = false;
    setIsScanning(false);
  }, [
    config,
    pairPool,
    pushNotification,
    selectedAlertId,
    selectedStrategy,
    selectedStrategyIndicatorKeys,
    settings,
  ]);

  // Auto-scan interval timer (synchronized with Scout Lab 1m performance poll when dual-key mode is active)
  useEffect(() => {
    const entry = AUTO_INTERVALS.find((i) => i.id === config.autoScanInterval);
    if (!entry || entry.ms <= 0) return;
    const id = window.setInterval(() => {
      void runScan();
      if (isDualKeyActive && config.autoScanInterval === '1m' && typeof syncScoutLabTradesNow === 'function') {
        void syncScoutLabTradesNow();
      }
    }, entry.ms);
    return () => window.clearInterval(id);
  }, [config.autoScanInterval, isDualKeyActive, runScan, syncScoutLabTradesNow]);

  const togglePair = (pair: string) => {
    setConfig((prev) => {
      const exists = prev.selectedPairs.includes(pair);
      if (exists && prev.selectedPairs.length === 1) return prev;
      return {
        ...prev,
        selectedPairs: exists
          ? prev.selectedPairs.filter((p) => p !== pair)
          : [...prev.selectedPairs, pair],
      };
    });
  };

  const toggleDetector = (family: ScoutDetectorFamily) => {
    setConfig((prev) => ({
      ...prev,
      detectors: {
        ...prev.detectors,
        [family]: !prev.detectors[family],
      },
    }));
  };

  const handleOpenChart = (alert: ScoutAlert) => {
    setAlerts((prev) =>
      prev.map((a) => (a.id === alert.id && a.userState === 'NEW' ? { ...a, userState: 'REVIEWED' } : a))
    );
    const pairKey = alert.pair.trim().toUpperCase();
    const cached = scannedCandlesRef.current.get(pairKey);
    const alertWithStrategy: ScoutAlert =
      alert.strategyIndicatorKeys !== undefined
        ? alert
        : {
            ...alert,
            strategyId: alert.strategyId ?? selectedStrategy?.id,
            strategyName: alert.strategyName ?? selectedStrategy?.name,
            strategyIndicatorKeys: selectedStrategyIndicatorKeys,
          };
    const focus = buildChartFocusFromScoutAlert(
      alertWithStrategy,
      cached?.ltfCandles,
      cached?.htfCandles
    );
    if (typeof openScoutChartFocus === 'function') {
      openScoutChartFocus(focus);
      const lastCachedTs = cached?.ltfCandles?.[cached.ltfCandles.length - 1]?.timestamp ?? 0;
      const hasLiveProvider = Boolean(
        settings.marketDataConfig?.provider && settings.marketDataConfig.provider !== 'NONE'
      );
      const isStaleLiveCache = hasLiveProvider && (!lastCachedTs || Date.now() - lastCachedTs > 120_000);
      if (!cached || cached.ltfCandles.length < 10 || isStaleLiveCache) {
        void (async () => {
          try {
            const cachedDatasets = await getAllUserDatasetsFromIDB().catch(() => []);
            const loaded = await loadScoutCandlesForPair({
              pair: alert.pair,
              htfTimeframe: alert.htfTimeframe,
              ltfTimeframe: alert.ltfTimeframe,
              settings,
              cachedDatasets,
            });
            if (loaded.ltfCandles.length >= 10) {
              scannedCandlesRef.current.set(pairKey, {
                htfCandles: loaded.htfCandles,
                ltfCandles: loaded.ltfCandles,
              });
              openScoutChartFocus(
                buildChartFocusFromScoutAlert(alertWithStrategy, loaded.ltfCandles, loaded.htfCandles)
              );
            }
          } catch {
            // Keep baseline focus that already opened synchronously
          }
        })();
      }
    } else {
      setActiveTab('charts');
    }
  };

  const handleOpenTradeTicket = (alert: ScoutAlert) => {
    setAlerts((prev) =>
      prev.map((a) => (a.id === alert.id && a.userState === 'NEW' ? { ...a, userState: 'REVIEWED' } : a))
    );
    const prefill = buildTradePrefillFromScoutAlert(alert, accountEquity, defaultRiskPercent);
    openCreateTradeModal(prefill);
  };

  const handleAutoLogTrade = (alert: ScoutAlert, mode: ScoutAutoLogMode) => {
    if (typeof autoLogScoutTrade !== 'function') {
      setAutoLogNotice({
        type: 'error',
        message: 'Auto-log is unavailable in the current workspace state.',
      });
      return;
    }
    setAlerts((prev) =>
      prev.map((a) => (a.id === alert.id && a.userState === 'NEW' ? { ...a, userState: 'REVIEWED' } : a))
    );
    try {
      const result = autoLogScoutTrade(alert, mode);
      if (result.duplicate) {
        setAutoLogNotice({
          type: 'info',
          message:
            mode === 'TEST'
              ? `${alert.pair} is already logged on ${result.account.name} (${result.trade.status}).`
              : `${alert.pair} is already logged on ${result.account.name} (${result.trade.status}).`,
        });
        return;
      }
      if (mode === 'TEST') {
        const feedHint =
          trackerFeedStatus === 'UNCONFIGURED'
            ? ' Connect a live market data feed in Settings to auto-close on TP/SL.'
            : ' Outcome (WIN/LOSS/BE) will be auto-logged by the system.';
        setAutoLogNotice({
          type: 'success',
          message: `Test trade logged for ${alert.pair} on separate demo account "${result.account.name}".${feedHint}`,
        });
      } else {
        setAutoLogNotice({
          type: 'success',
          message: `Actual trade logged for ${alert.pair} on "${result.account.name}" with full live tracking.`,
        });
      }
    } catch (err: any) {
      setAutoLogNotice({
        type: 'error',
        message: err?.message || `Could not auto-log ${mode === 'TEST' ? 'test' : 'actual'} trade.`,
      });
    }
  };

  const handleGenerateAiBrief = async (alert: ScoutAlert) => {
    setIsGeneratingBrief(true);
    setBriefError(null);
    try {
      const payload = {
        pair: alert.pair,
        direction: alert.direction,
        htfTimeframe: alert.htfTimeframe,
        ltfTimeframe: alert.ltfTimeframe,
        triggerEvent: alert.triggerEvent,
        primaryLabel: alert.primaryLabel,
        zoneStatus: alert.zoneStatus,
        zoneTop: alert.zoneTop,
        zoneBottom: alert.zoneBottom,
        currentPrice: alert.currentPrice,
        sessionLabel: alert.sessionLabel,
        htfEvidence: alert.htfEvidence.map((e) => ({
          label: e.label,
          detail: e.detail,
          freshness: e.freshness,
        })),
        ltfEvidence: alert.ltfEvidence.map((e) => ({
          label: e.label,
          detail: e.detail,
          triggerEvent: e.triggerEvent,
          freshness: e.freshness,
        })),
        geometry: {
          entryPrice: alert.geometry.entryPrice,
          stopLossPrice: alert.geometry.stopLossPrice,
          takeProfitPrice: alert.geometry.takeProfitPrice,
          projectedRR: alert.geometry.projectedRR,
          invalidationNote: alert.geometry.invalidationNote,
          zoneType: alert.geometry.zoneType,
          primaryPoiType: alert.geometry.primaryPoiType,
        },
      };
      const result = await postAiEndpointWithFallback<{ brief?: ScoutAiBrief }>({
        endpoint: '/api/ai/scout-brief',
        body: payload,
        settings,
        directFallback: {
          params: {
            systemInstruction:
              'You are ODIN ICT Trade Desk Analyst. Respond strictly as JSON with keys: summary, confluenceStrength ("HIGH"|"MODERATE"|"CAUTIOUS"), keyRisks (string[]), entryConfirmationPlan, invalidationNote without altering Entry, SL, or TP.',
            prompt: JSON.stringify(payload),
            temperature: 0.2,
            maxTokens: 1024,
            responseMimeType: 'application/json',
          },
          buildResponseData: (text) => {
            const parsed = extractJsonFromAiTextClient(text);
            const strength =
              parsed?.confluenceStrength === 'HIGH' ||
              parsed?.confluenceStrength === 'MODERATE' ||
              parsed?.confluenceStrength === 'CAUTIOUS'
                ? parsed.confluenceStrength
                : 'MODERATE';
            return {
              brief: {
                summary: typeof parsed?.summary === 'string' && parsed.summary ? parsed.summary : text,
                confluenceStrength: strength,
                keyRisks: Array.isArray(parsed?.keyRisks) ? parsed.keyRisks.map(String) : [],
                entryConfirmationPlan:
                  typeof parsed?.entryConfirmationPlan === 'string' && parsed.entryConfirmationPlan
                    ? parsed.entryConfirmationPlan
                    : `Execute ${alert.direction} limit/confirmation at ${alert.geometry.entryPrice}.`,
                invalidationNote:
                  typeof parsed?.invalidationNote === 'string' && parsed.invalidationNote
                    ? parsed.invalidationNote
                    : alert.geometry.invalidationNote,
                generatedAt: Date.now(),
                provider: settings.aiConfig?.provider,
              },
            };
          },
        },
      });
      if (!result.ok || !result.data?.brief) {
        setBriefError(
          result.error || 'Could not generate AI brief. Check your AI provider configuration in Settings.'
        );
        return;
      }
      setAlerts((prev) =>
        prev.map((a) => (a.id === alert.id ? { ...a, aiBrief: result.data!.brief } : a))
      );
    } catch (err: any) {
      setBriefError(err?.message || 'Network error while requesting AI brief.');
    } finally {
      setIsGeneratingBrief(false);
    }
  };

  const handleDismissAlert = (alertId: string) => {
    setAlerts((prev) =>
      prev.map((a) => (a.id === alertId ? { ...a, userState: 'DISMISSED' } : a))
    );
    if (selectedAlertId === alertId) {
      setSelectedAlertId(null);
    }
  };

  const handleClearAlerts = () => {
    setAlerts([]);
    setSelectedAlertId(null);
  };

  const activeAlerts = useMemo(() => alerts.filter((a) => a.userState !== 'DISMISSED'), [alerts]);

  const filteredAlerts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = activeAlerts.filter((a) => {
      if (lifecycleFilter === 'FIRST_TAP' && a.triggerEvent !== 'FIRST_TAP') return false;
      if (lifecycleFilter === 'FORMATION' && a.triggerEvent !== 'FORMATION') return false;
      if (lifecycleFilter === 'PASSED_ONLY' && a.gateResult !== 'PASSED') return false;
      if (directionFilter !== 'ALL' && a.direction !== directionFilter) return false;
      if (
        q &&
        !a.pair.toLowerCase().includes(q) &&
        !a.primaryLabel.toLowerCase().includes(q) &&
        !a.ltfEvidence.some((e) => e.label.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'pair') return a.pair.localeCompare(b.pair);
      if (sortBy === 'rr') return b.geometry.projectedRR - a.geometry.projectedRR;
      if (sortBy === 'confluence') return b.confluenceCount - a.confluenceCount;
      return b.detectedAt - a.detectedAt;
    });
    return sorted;
  }, [activeAlerts, directionFilter, lifecycleFilter, searchQuery, sortBy]);

  const selectedAlert = useMemo(
    () => activeAlerts.find((a) => a.id === selectedAlertId) ?? null,
    [activeAlerts, selectedAlertId]
  );

  const counts = useMemo(() => {
    let taps = 0;
    let passed = 0;
    for (const a of activeAlerts) {
      if (a.triggerEvent === 'FIRST_TAP') taps++;
      if (a.gateResult === 'PASSED') passed++;
    }
    return { total: activeAlerts.length, taps, passed };
  }, [activeAlerts]);

  const enabledDetectorCount = Object.values(config.detectors).filter(Boolean).length;

  return (
    <div className="space-y-4">
      {/* Header Toolbar */}
      <div className="glass-tile rounded-2xl border border-white/10 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2">
            <Radar className="w-5 h-5 text-amber-400 shrink-0" aria-hidden="true" />
            <h1 className="text-lg font-bold text-white tracking-tight">Scout Agent</h1>
          </div>
          <p className="text-xs text-slate-400">
            Deterministic multi-timeframe setup scanner with session gating, cooldowns, and optional on-tap AI briefs
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {scoutTab === 'RADAR' && (
            <>
              <button
                type="button"
                onClick={() => setShowControls((prev) => !prev)}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/15 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                <span>{showControls ? 'Hide Playbook' : 'Configure Playbook'}</span>
              </button>

              <button
                type="button"
                onClick={() => void runScan()}
                disabled={isScanning}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
              >
                {isScanning ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>Scanning...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Scan Now</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Scout Sub-Tabs: Main Radar & Setups vs Sandboxed Scout Lab Wing */}
      <div
        role="tablist"
        aria-label="Scout sections"
        className="inline-flex rounded-2xl bg-black/45 border border-white/10 p-1 gap-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={scoutTab === 'RADAR'}
          onClick={() => setScoutTab('RADAR')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
            scoutTab === 'RADAR'
              ? 'bg-amber-500/20 border border-amber-400/45 text-amber-200'
              : 'border border-transparent text-slate-400 hover:text-white hover:bg-white/[0.05]'
          }`}
        >
          <Radar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Radar &amp; Setups</span>
          <span className="font-mono text-[11px] tabular-nums opacity-80">({counts.total})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={scoutTab === 'JOURNAL'}
          onClick={() => setScoutTab('JOURNAL')}
          className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
            scoutTab === 'JOURNAL'
              ? 'bg-sky-500/20 border border-sky-400/45 text-sky-100'
              : 'border border-transparent text-slate-400 hover:text-white hover:bg-white/[0.05]'
          }`}
        >
          <FlaskConical className="w-3.5 h-3.5 shrink-0 text-sky-300" aria-hidden="true" />
          <span>Scout Lab</span>
          <span className="font-mono text-[11px] tabular-nums opacity-80">({scoutTestSummary.total})</span>
        </button>
      </div>

      {scoutTab === 'JOURNAL' ? (
        <ScoutJournalTab
          trades={Array.isArray(trades) ? trades : []}
          strategies={Array.isArray(strategies) ? strategies : []}
          labAccountId={scoutTestSummary.account?.id ?? null}
          summary={scoutTestSummary}
          batchInfo={labBatch}
          autoLogAllEnabled={autoLogAllToLab}
          onToggleAutoLogAll={() => {
            setConfig((prev) => {
              const nextEnabled = prev.autoLogAllToLab === false;
              if (nextEnabled) {
                autoLoggedAttemptedIdsRef.current.clear();
              }
              return { ...prev, autoLogAllToLab: nextEnabled };
            });
          }}
          trackerFeedStatus={trackerFeedStatus}
          labFeedStatus={labFeedStatus}
          labKeySlot={isDualKeyActive ? lastLabKeySlot || assignedLabSlot : null}
          lastLabPollAt={lastLabPollAt}
          isLabPolling={isLabTrackingPolling}
          onSyncLabNow={typeof syncScoutLabTradesNow === 'function' ? () => void syncScoutLabTradesNow() : undefined}
          mt5Enabled={Boolean(mt5Status?.config.enabled && mt5Status?.config.mode !== 'NONE')}
          mt5Status={mt5Status}
          defaultPairs={
            config.selectedPairs.length > 0 ? config.selectedPairs : pairPool.slice(0, 4)
          }
          onMt5StatusUpdate={applyMt5StatusUpdate}
          onRefreshMt5Status={refreshMt5Status}
          onSendTradeToMt5={dispatchTradeToMt5}
          onEditTrade={(trade) => openEditTradeModal?.(trade)}
          onDeleteTrade={(tradeId) => deleteTrade?.(tradeId)}
          onAutoLogOutcome={(tradeId, outcome) => autoLogTradeOutcome?.(tradeId, outcome)}
          scoutAlertCount={alerts.length}
          onResetLab={(options) => {
            const res = resetScoutLabData?.();
            const nextBatch = advanceScoutLabBatch(
              labBatch,
              scoutTestSummary,
              options?.batchLabel
            );
            setLabBatch(nextBatch);
            saveScoutLabBatch(nextBatch);
            // Keep existing alert IDs marked so Auto-Log All does not immediately re-log them
            for (const a of alertsRef.current) {
              autoLoggedAttemptedIdsRef.current.add(a.id);
            }
            return {
              removedTradeCount: res?.removedTradeCount ?? scoutTestSummary.total,
              batch: nextBatch,
            };
          }}
          onClearScoutRadar={() => {
            setAlerts([]);
            setCooldowns({});
            setSelectedAlertId(null);
            setScanSummary(null);
            setScanError(null);
            setBriefError(null);
            scannedCandlesRef.current.clear();
            autoLoggedAttemptedIdsRef.current.clear();
          }}
        />
      ) : (
      <>
      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="glass-tile rounded-xl border border-white/10 px-4 py-3">
          <div className="text-[11px] text-slate-400">Active Setups</div>
          <div className="text-lg font-bold font-mono tabular-nums text-white mt-0.5">{counts.total}</div>
        </div>
        <div className="glass-tile rounded-xl border border-white/10 px-4 py-3">
          <div className="text-[11px] text-slate-400">Fresh Retest Taps</div>
          <div className="text-lg font-bold font-mono tabular-nums text-amber-300 mt-0.5">{counts.taps}</div>
        </div>
        <div className="glass-tile rounded-xl border border-white/10 px-4 py-3">
          <div className="text-[11px] text-slate-400">Passed Gates</div>
          <div className="text-lg font-bold font-mono tabular-nums text-emerald-300 mt-0.5">{counts.passed}</div>
        </div>
        <div className="glass-tile rounded-xl border border-white/10 px-4 py-3">
          <div className="text-[11px] text-slate-400">Session Gate</div>
          <div className="text-sm font-semibold text-white mt-1 truncate">
            {isInKillZone ? currentSessionLabel : 'Off-Session'}
          </div>
        </div>
        <div className="glass-tile rounded-xl border border-white/10 px-4 py-3 col-span-2 lg:col-span-1">
          <div className="text-[11px] text-slate-400">Last Scan</div>
          <div className="text-sm font-mono tabular-nums text-slate-200 mt-1">
            {scanSummary
              ? `${new Date(scanSummary.scannedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} · ${scanSummary.pairsWithData}/${scanSummary.pairsScanned} pairs`
              : 'Not run yet'}
          </div>
        </div>
      </div>

      {/* Playbook Configuration Drawer */}
      {showControls && (
        <section
          aria-label="Scout Playbook Controls"
          className="glass-tile rounded-2xl border border-white/10 p-4 space-y-4"
        >
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Detectors */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-200">
                Detectors ({enabledDetectorCount} / 6)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {DETECTOR_LABELS.map((d) => {
                  const active = config.detectors[d.key];
                  return (
                    <button
                      key={d.key}
                      type="button"
                      onClick={() => toggleDetector(d.key)}
                      aria-pressed={active}
                      className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-medium border cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                          : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Timeframe, Confluence & Scan Cadence */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-200">Confluence & Cadence</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <select
                  aria-label="Timeframe preset"
                  value={config.timeframePreset}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, timeframePreset: e.target.value as ScoutTimeframePreset }))
                  }
                  className="bg-slate-950/70 border border-white/15 rounded-lg px-2.5 py-2 text-xs text-slate-100 font-mono"
                >
                  {TIMEFRAME_PRESETS.map((p) => (
                    <option key={p.id} value={p.id} className="bg-slate-900">
                      {p.label}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Confluence strictness"
                  value={config.strictness}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, strictness: e.target.value as ScoutDetectorConfig['strictness'] }))
                  }
                  className="bg-slate-950/70 border border-white/15 rounded-lg px-2.5 py-2 text-xs text-slate-100"
                >
                  <option value="STANDARD" className="bg-slate-900">Standard Stack</option>
                  <option value="STRICT" className="bg-slate-900">Strict Sweep/MSS</option>
                </select>

                <select
                  aria-label="Auto scan interval"
                  value={config.autoScanInterval}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, autoScanInterval: e.target.value as ScoutAutoInterval }))
                  }
                  className="bg-slate-950/70 border border-white/15 rounded-lg px-2.5 py-2 text-xs text-slate-100 col-span-2 sm:col-span-1"
                >
                  {AUTO_INTERVALS.map((opt) => (
                    <option key={opt.id} value={opt.id} className="bg-slate-900">
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              {isDualKeyActive && (
                <div
                  data-testid="scout-dual-key-status"
                  className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-emerald-200 bg-emerald-500/[0.08] border border-emerald-400/25 rounded-lg px-2.5 py-1.5"
                >
                  <span>
                    Scan: {formatMarketKeySlotLabel(assignedScanSlot)} (1m) · Lab Perf: {formatMarketKeySlotLabel(assignedLabSlot)} (1m)
                  </span>
                  {config.autoScanInterval !== '1m' && (
                    <button
                      type="button"
                      onClick={() => {
                        setConfig((prev) => ({ ...prev, autoScanInterval: '1m' }));
                        void runScan();
                        if (typeof syncScoutLabTradesNow === 'function') {
                          void syncScoutLabTradesNow();
                        }
                      }}
                      className="text-amber-300 hover:text-amber-200 font-semibold cursor-pointer underline"
                    >
                      Start 1m Parallel
                    </button>
                  )}
                </div>
              )}
              {config.autoScanInterval !== 'OFF' && (
                <div className="flex items-center justify-between text-[11px] text-amber-300">
                  <span>Auto-scan active ({config.autoScanInterval})</span>
                  <button
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, autoScanInterval: 'OFF' }))}
                    className="inline-flex items-center gap-1 hover:underline cursor-pointer"
                  >
                    <Square className="w-3 h-3" aria-hidden="true" />
                    <span>Pause</span>
                  </button>
                </div>
              )}
            </div>

            {/* Gates */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-200">Alert Gates</div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="inline-flex items-center gap-2 text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.killZoneOnly}
                    onChange={(e) => setConfig((prev) => ({ ...prev, killZoneOnly: e.target.checked }))}
                    className="w-4 h-4 accent-amber-400 rounded cursor-pointer"
                  />
                  <span>Kill Zone only</span>
                </label>

                <label className="inline-flex items-center gap-2 text-slate-300">
                  <span>Cooldown</span>
                  <select
                    aria-label="Per-pair cooldown minutes"
                    value={config.cooldownMinutes}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, cooldownMinutes: Number(e.target.value) }))
                    }
                    className="bg-slate-950/70 border border-white/15 rounded-lg px-2 py-1 text-xs font-mono text-white"
                  >
                    {COOLDOWN_OPTIONS.map((m) => (
                      <option key={m} value={m} className="bg-slate-900">
                        {m >= 60 ? `${m / 60}h` : `${m}m`}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="text-[11px] text-slate-400">
                Alerts outside session windows or within cooldown stay visible in the radar feed without firing toast notifications.
              </p>
            </div>
          </div>

          {/* Strategy Playbook & Chart Indicators */}
          {Array.isArray(strategies) && strategies.length > 0 && (
            <div className="pt-3 border-t border-white/10 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                  <label htmlFor="scout-strategy-select" className="font-semibold text-slate-200 whitespace-nowrap">
                    Strategy Playbook
                  </label>
                  <select
                    id="scout-strategy-select"
                    aria-label="Scout Strategy Playbook"
                    value={selectedStrategy?.id || ''}
                    onChange={(e) => updateSettings?.({ activeScoutStrategyId: e.target.value })}
                    className="bg-slate-950/70 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 max-w-[260px]"
                  >
                    {strategies.map((s) => (
                      <option key={s.id} value={s.id} className="bg-slate-900">
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => openSettingsSection?.('strategies')}
                  className="text-[11px] text-amber-300 hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Settings className="w-3 h-3" aria-hidden="true" />
                  <span>Customize in Settings</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {selectedStrategyIndicatorKeys.length > 0 ? (
                  selectedStrategyIndicatorKeys.map((key) => {
                    const opt = getStrategyIndicatorOption(key);
                    const isNative = opt?.nativeTradingView !== false;
                    return (
                      <span
                        key={key}
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-mono ${
                          isNative
                            ? 'bg-emerald-500/12 border-emerald-400/35 text-emerald-200'
                            : 'bg-amber-500/12 border-amber-400/35 text-amber-200'
                        }`}
                      >
                        {opt?.shortLabel || key}
                        {!isNative ? ' · Pine/Scout' : ''}
                      </span>
                    );
                  })
                ) : (
                  <span className="text-[11px] text-slate-400">
                    No indicators selected for this strategy. Add indicators in Settings → Strategies.
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Watchlist Pairs */}
          <div className="pt-3 border-t border-white/10 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-200">
                Watchlist Pairs ({config.selectedPairs.length})
              </span>
              <button
                type="button"
                onClick={() => openSettingsSection?.('ai_keys')}
                className="text-[11px] text-amber-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Settings className="w-3 h-3" aria-hidden="true" />
                <span>Market Data Provider</span>
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {pairPool.slice(0, 20).map((pair) => {
                const selected = config.selectedPairs.includes(pair);
                return (
                  <button
                    key={pair}
                    type="button"
                    onClick={() => togglePair(pair)}
                    aria-pressed={selected}
                    className={`px-2.5 py-1 min-h-[32px] rounded-lg text-[11px] font-mono border cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                      selected
                        ? 'bg-white/[0.12] border-amber-400/50 text-white font-semibold'
                        : 'bg-transparent border-white/10 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {pair}
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Feed Error Banner */}
      {scanError && (
        <div className="px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="leading-relaxed">{scanError}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openSettingsSection?.('ai_keys')}
              className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs cursor-pointer whitespace-nowrap"
            >
              Connect Feed
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('backtest')}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white font-semibold text-xs cursor-pointer whitespace-nowrap"
            >
              Import CSV
            </button>
          </div>
        </div>
      )}

      {/* Auto-Log Feedback & Scout Test Demo Summary */}
      {autoLogNotice && (
        <div
          role="status"
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            autoLogNotice.type === 'error'
              ? 'bg-rose-500/10 border-rose-500/35 text-rose-100'
              : autoLogNotice.type === 'info'
                ? 'bg-sky-500/10 border-sky-400/35 text-sky-100'
                : 'bg-emerald-500/10 border-emerald-400/35 text-emerald-100'
          }`}
        >
          <span className="leading-relaxed">{autoLogNotice.message}</span>
          <button
            type="button"
            onClick={() => setAutoLogNotice(null)}
            className="text-xs text-slate-300 hover:text-white cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split: Original Radar Feed + Detail Drawer (Scout Lab lives in its own wing tab) */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px] gap-4 items-start">
        <div className="space-y-3 min-w-0">
          {/* Filter Bar */}
          <div className="glass-tile rounded-2xl border border-white/10 p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex items-center gap-1 bg-slate-950/60 border border-white/10 rounded-xl p-1 overflow-x-auto">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'FIRST_TAP', label: 'Fresh Taps' },
                  { id: 'FORMATION', label: 'Formations' },
                  { id: 'PASSED_ONLY', label: 'Gate Passed' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLifecycleFilter(tab.id)}
                  className={`px-3 py-1.5 min-h-[34px] rounded-lg font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    lifecycleFilter === tab.id
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 flex-1 justify-end min-w-[220px]">
              <div className="relative flex-1 min-w-[150px] max-w-[240px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" aria-hidden="true" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search pair or setup..."
                  aria-label="Search Scout alerts"
                  className="w-full bg-slate-950/70 border border-white/15 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500"
                />
              </div>

              <select
                aria-label="Direction filter"
                value={directionFilter}
                onChange={(e) => setDirectionFilter(e.target.value as DirectionFilter)}
                className="bg-slate-950/70 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="ALL" className="bg-slate-900">All Bias</option>
                <option value="BULLISH" className="bg-slate-900">Bullish</option>
                <option value="BEARISH" className="bg-slate-900">Bearish</option>
              </select>

              <button
                type="button"
                onClick={() =>
                  setSortBy((prev) =>
                    prev === 'newest' ? 'confluence' : prev === 'confluence' ? 'rr' : prev === 'rr' ? 'pair' : 'newest'
                  )
                }
                className="px-2.5 py-1.5 min-h-[34px] rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-slate-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowUpDown className="w-3 h-3 text-amber-300" aria-hidden="true" />
                <span>
                  Sort: {sortBy === 'newest' ? 'Newest' : sortBy === 'confluence' ? 'Confluence' : sortBy === 'rr' ? 'R:R' : 'Pair'}
                </span>
              </button>

              {activeAlerts.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAlerts}
                  aria-label="Clear Scout alerts"
                  title="Clear all stored Scout alerts"
                  className="p-2 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 border border-transparent hover:border-rose-500/30 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* Radar Table */}
          <div className="glass-tile rounded-2xl border border-white/10 overflow-hidden">
            {isScanning && activeAlerts.length === 0 ? (
              <div className="divide-y divide-white/5">
                {[0, 1, 2, 3].map((rowIdx) => (
                  <div key={rowIdx} className="px-4 py-4 flex items-center justify-between gap-4 animate-pulse">
                    <div className="h-4 w-28 bg-white/10 rounded" />
                    <div className="h-4 w-44 bg-white/10 rounded hidden sm:block" />
                    <div className="h-4 w-16 bg-white/10 rounded" />
                  </div>
                ))}
              </div>
            ) : filteredAlerts.length === 0 ? (
              <div className="px-6 py-12 text-center space-y-3">
                <Radar className="w-7 h-7 text-slate-500 mx-auto" aria-hidden="true" />
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-white">
                    {activeAlerts.length === 0 ? 'No Scout Setups Yet' : 'No Setups Match Filters'}
                  </h2>
                  <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                    {activeAlerts.length === 0
                      ? 'Run a scan to inspect your selected pairs for stacked HTF + LTF setups across FVG, Supply & Demand zones, MSS, sweeps, Order Blocks, and patterns.'
                      : 'Try switching back to All lifecycle events or clearing your search query.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => (activeAlerts.length === 0 ? void runScan() : (setLifecycleFilter('ALL'), setDirectionFilter('ALL'), setSearchQuery('')))}
                  className="px-4 py-2 min-h-[40px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  {activeAlerts.length === 0 ? 'Run First Scan' : 'Reset Filters'}
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/60 border-b border-white/10 text-[11px] font-medium text-slate-400">
                    <tr>
                      <th className="py-2.5 px-4">Pair / Bias</th>
                      <th className="py-2.5 px-4">Primary Setup</th>
                      <th className="py-2.5 px-4 text-right">Zone</th>
                      <th className="py-2.5 px-4 text-right">R:R</th>
                      <th className="py-2.5 px-4">Gate</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {filteredAlerts.map((alert) => {
                      const isSelected = alert.id === selectedAlertId;
                      const isBull = alert.direction === 'BULLISH';
                      const dec = getPriceDecimalsForPair(alert.pair, alert.currentPrice);
                      const logged = findScoutLoggedTradesForAlert(
                        Array.isArray(trades) ? trades : [],
                        alert.id
                      );
                      return (
                        <tr
                          key={alert.id}
                          onClick={() => setSelectedAlertId(alert.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-amber-500/12' : 'hover:bg-white/[0.04]'
                          }`}
                        >
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              {isBull ? (
                                <TrendingUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                              ) : (
                                <TrendingDown className="w-3.5 h-3.5 text-rose-400 shrink-0" aria-hidden="true" />
                              )}
                              <span className="font-mono font-bold text-white">{alert.pair}</span>
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono pl-5">
                              {isBull ? 'Bull' : 'Bear'} · {alert.htfTimeframe}/{alert.ltfTimeframe}
                            </div>
                          </td>

                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-100">{alert.primaryLabel}</div>
                            <div className="text-[11px] text-slate-400">
                              {alert.triggerEvent === 'FIRST_TAP' ? 'First Fresh Tap' : 'Formation'}
                              <span aria-hidden="true"> · </span>
                              <span className="font-mono tabular-nums">{alert.confluenceCount} aligned</span>
                              {alert.strategyName && (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  <span className="text-slate-300">{alert.strategyName}</span>
                                </>
                              )}
                            </div>
                            {alert.indicatorSignals && alert.indicatorSignals.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1">
                                {alert.indicatorSignals.slice(0, 4).map((sig) => (
                                  <span
                                    key={sig.key}
                                    title={sig.summary}
                                    className={`px-1.5 py-0.5 rounded border text-[10px] font-mono leading-none ${
                                      sig.direction === 'BULLISH'
                                        ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                                        : sig.direction === 'BEARISH'
                                          ? 'bg-rose-500/15 border-rose-400/35 text-rose-300'
                                          : 'bg-white/[0.05] border-white/10 text-slate-300'
                                    }`}
                                  >
                                    {sig.label} {sig.direction === 'BULLISH' ? '↑' : sig.direction === 'BEARISH' ? '↓' : '•'}
                                  </span>
                                ))}
                                {alert.indicatorSignals.length > 4 && (
                                  <span className="px-1 py-0.5 text-[10px] font-mono text-slate-400">
                                    +{alert.indicatorSignals.length - 4}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                            {alert.zoneBottom.toFixed(dec)} – {alert.zoneTop.toFixed(dec)}
                          </td>

                          <td className="py-3 px-4 text-right font-mono tabular-nums text-white font-semibold whitespace-nowrap">
                            1:{alert.geometry.projectedRR.toFixed(1)}
                          </td>

                          <td className="py-3 px-4 whitespace-nowrap text-[11px]">
                            {alert.gateResult === 'PASSED' ? (
                              <span className="text-emerald-300 font-medium">Passed</span>
                            ) : alert.gateResult === 'BLOCKED_SESSION' ? (
                              <span className="text-amber-300 inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" aria-hidden="true" />
                                <span>Off-Session</span>
                              </span>
                            ) : (
                              <span className="text-slate-400 inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" aria-hidden="true" />
                                <span>Cooldown</span>
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div
                              className="inline-flex items-center gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => handleOpenChart(alert)}
                                aria-label={`Open ${alert.pair} chart at zone`}
                                title="Open Chart at Zone"
                                className="p-2 rounded-lg text-slate-300 hover:text-amber-300 hover:bg-white/10 cursor-pointer"
                              >
                                <LineChart className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <ScoutAutoLogButton
                                alert={alert}
                                compact
                                activeAccountName={activeAccount?.name || 'Active Account'}
                                loggedTestTrade={logged.testTrade}
                                loggedActualTrade={logged.actualTrade}
                                onAutoLog={handleAutoLogTrade}
                              />
                              <button
                                type="button"
                                onClick={() => handleOpenTradeTicket(alert)}
                                aria-label={`Prefill trade ticket for ${alert.pair}`}
                                title="Prefill Trade Ticket"
                                className="p-2 rounded-lg text-amber-300 hover:text-slate-950 hover:bg-amber-400 cursor-pointer transition-colors"
                              >
                                <PlusCircle className="w-3.5 h-3.5" aria-hidden="true" />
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
        </div>

        {/* Setup Detail Drawer */}
        {(() => {
          const selectedLogged = selectedAlert
            ? findScoutLoggedTradesForAlert(Array.isArray(trades) ? trades : [], selectedAlert.id)
            : {};
          return (
            <ScoutSetupDrawer
              alert={selectedAlert}
              accountEquity={accountEquity}
              defaultRiskPercent={defaultRiskPercent}
              isGeneratingBrief={isGeneratingBrief}
              briefError={briefError}
              onClose={() => setSelectedAlertId(null)}
              onOpenChart={handleOpenChart}
              onOpenTradeTicket={handleOpenTradeTicket}
              onGenerateAiBrief={(a) => void handleGenerateAiBrief(a)}
              onDismissAlert={handleDismissAlert}
              onOpenAiSettings={() => openSettingsSection?.('ai_keys')}
              onAutoLogTrade={handleAutoLogTrade}
              activeAccountName={activeAccount?.name || 'Active Account'}
              loggedTestTrade={selectedLogged.testTrade}
              loggedActualTrade={selectedLogged.actualTrade}
            />
          );
        })()}
      </div>
      </>
      )}
    </div>
  );
};
