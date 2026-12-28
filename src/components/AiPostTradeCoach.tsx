import React, { useMemo, useState, useEffect } from 'react';
import { Trade } from '../types/trade';
import { useTrading } from '../context/TradingContext';
import {
  analyzeCoachTelemetry,
  AiCoachResponse,
} from '../lib/postTradeCoach';
import { getAuthHeadersAsync } from '../lib/aiClient';
import {
  extractJsonFromAiTextClient,
  postAiEndpointWithFallback,
} from '../lib/clientAiRouter';
import {
  Brain,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Sliders,
  Sparkles,
  Flame,
  TrendingUp,
  X,
} from 'lucide-react';

interface AiPostTradeCoachProps {
  trades: Trade[];
}

export const AiPostTradeCoach: React.FC<AiPostTradeCoachProps> = ({ trades }) => {
  const {
    settings,
    openSettingsSection,
    coachFocusTradeId,
    clearCoachFocusTradeId,
    pushNotification,
  } = useTrading();

  const closedTrades = useMemo(
    () =>
      [...trades]
        .filter((t) => t.status !== 'OPEN')
        .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)),
    [trades]
  );

  const [selectedTradeId, setSelectedTradeId] = useState<string>('');
  const [customQuestion, setCustomQuestion] = useState('');
  const [aiCoaching, setAiCoaching] = useState<AiCoachResponse | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    if (coachFocusTradeId) {
      setSelectedTradeId(coachFocusTradeId);
    }
  }, [coachFocusTradeId]);

  const checklistItems = settings.preTradingChecklist;
  const telemetry = useMemo(
    () => analyzeCoachTelemetry(trades, checklistItems),
    [trades, checklistItems]
  );

  const selectedFocusTrade = useMemo(
    () => closedTrades.find((t) => t.id === selectedTradeId),
    [closedTrades, selectedTradeId]
  );

  const runAiCoachAnalysis = async () => {
    if (closedTrades.length === 0) return;
    setIsAnalyzing(true);
    setAiError(null);
    try {
      const authHeaders = await getAuthHeadersAsync();

      const payload = {
        telemetrySummary: {
          totalClosedTrades: telemetry.totalClosedTrades,
          tiltRiskScore: telemetry.tiltRiskScore,
          tiltStatus: telemetry.tiltStatus,
          checklistEdgeDeltaR: telemetry.checklistEdgeDeltaR,
          fullChecklistWinRate: telemetry.fullChecklistStats.winRate,
          fullChecklistAvgR: telemetry.fullChecklistStats.avgR,
          incompleteChecklistWinRate: telemetry.incompleteChecklistStats.winRate,
          incompleteChecklistAvgR: telemetry.incompleteChecklistStats.avgR,
          postLossWinRate: telemetry.postLossCluster.winRate,
          postLossAvgR: telemetry.postLossCluster.avgR,
          freshWinRate: telemetry.freshOrPostWinCluster.winRate,
          freshAvgR: telemetry.freshOrPostWinCluster.avgR,
          disciplineErosionScore: telemetry.disciplineErosionScore,
          earlyExitLeaksCount: telemetry.earlyExitLeaksCount,
          topChecklistEdges: telemetry.perItemEdge.slice(0, 5).map((item) => ({
            label: item.label,
            deltaAvgR: item.deltaAvgR,
            checkedCount: item.checkedCount,
          })),
          mindsetStats: telemetry.mindsetBreakdown.map((m) => ({
            mindset: m.mindset,
            count: m.count,
            winRate: m.winRate,
            avgR: m.avgR,
            avgCompliance: m.avgCompliance,
          })),
        },
        recentTrades: closedTrades.slice(0, 15).map((t) => ({
          pair: t.pair,
          direction: t.direction,
          status: t.status,
          realizedR: typeof t.realizedR === 'number' ? t.realizedR : t.status === 'LOSS' ? -1 : 0,
          mindset: t.mindset,
          ruleComplianceScore: t.ruleComplianceScore,
          date: t.date,
          poiType: t.poiType,
          notes: (t.notes || '').slice(0, 350),
          lessonsLearned: (t.lessonsLearned || '').slice(0, 350),
        })),
        ...(selectedFocusTrade
          ? {
              focusTrade: {
                pair: selectedFocusTrade.pair,
                direction: selectedFocusTrade.direction,
                status: selectedFocusTrade.status,
                realizedR:
                  typeof selectedFocusTrade.realizedR === 'number'
                    ? selectedFocusTrade.realizedR
                    : selectedFocusTrade.status === 'LOSS'
                    ? -1
                    : 0,
                mindset: selectedFocusTrade.mindset,
                ruleComplianceScore: selectedFocusTrade.ruleComplianceScore,
                date: selectedFocusTrade.date,
                timeUTC: selectedFocusTrade.timeUTC,
                poiType: selectedFocusTrade.poiType,
                notes: (selectedFocusTrade.notes || '').slice(0, 500),
                lessonsLearned: (selectedFocusTrade.lessonsLearned || '').slice(0, 500),
              },
            }
          : {}),
        ...(customQuestion.trim() ? { question: customQuestion.trim() } : {}),
      };

      const result = await postAiEndpointWithFallback<{ coaching?: AiCoachResponse }>({
        endpoint: '/api/ai/coach',
        body: payload,
        settings,
        extraHeaders: authHeaders,
        directFallback: {
          params: {
            systemInstruction:
              'You are ODIN institutional Post-Trade Performance Coach. Respond strictly as JSON with keys headlineSummary, tiltDiagnosis { riskLevel, triggerPatterns, correctiveProtocol }, checklistEdgeInsights { strongestHabit, costliestSkip, recommendation }, actionableDrills, tradeDebrief.',
            prompt: JSON.stringify(payload),
            temperature: 0.2,
            responseMimeType: 'application/json',
          },
          buildResponseData: (text) => {
            const parsed = extractJsonFromAiTextClient(text);
            if (parsed && typeof parsed === 'object') {
              return { coaching: parsed as AiCoachResponse };
            }
            return {
              coaching: {
                headlineSummary: text.slice(0, 180) || 'Coach debrief generated.',
                tiltDiagnosis: {
                  riskLevel: telemetry.tiltStatus,
                  triggerPatterns: [],
                  correctiveProtocol: text,
                },
                checklistEdgeInsights: {
                  strongestHabit: 'Verified checklist adherence',
                  costliestSkip: 'Incomplete pre-trade checks',
                  recommendation: 'Complete all required checklist items before execution.',
                },
                actionableDrills: ['Review execution checklist prior to every session'],
                tradeDebrief: '',
              },
            };
          },
        },
      });
      if (!result.ok) {
        throw new Error(result.error || `AI Coach request failed (HTTP ${result.status})`);
      }
      const data = result.data;
      if (data?.coaching) {
        setAiCoaching(data.coaching);
        pushNotification?.({
          category: 'COACH',
          severity: telemetry.tiltStatus === 'TILT_WARNING' ? 'warning' : 'info',
          title: 'AI Post-Trade Coach Report Ready',
          message: data.coaching.headlineSummary || 'Behavioral debrief and checklist review completed.',
          actionLabel: 'View Coach',
          actionTab: 'analytics',
        });
      }
    } catch (err: any) {
      setAiError(err?.message || 'Unable to generate AI Coach debrief.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const tiltBadgeClass =
    telemetry.tiltStatus === 'TILT_WARNING'
      ? 'bg-rose-500/20 text-rose-300 border-rose-500/45'
      : telemetry.tiltStatus === 'ELEVATED'
      ? 'bg-amber-500/20 text-amber-300 border-amber-500/45'
      : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/45';

  return (
    <section
      aria-label="AI Post-Trade Coach: Tilt & Checklist Edge"
      className="glass-tile rounded-2xl p-5 border border-white/10 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-400 shrink-0">
            <Brain className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-white uppercase tracking-wider font-mono flex flex-wrap items-center gap-2">
              <span>AI Post-Trade Coach · Tilt &amp; Checklist Edge</span>
              <span className={`text-[10px] px-2 py-0.5 rounded-md border font-mono font-bold ${tiltBadgeClass}`}>
                {telemetry.tiltStatus.replace('_', ' ')} ({telemetry.tiltRiskScore}/100)
              </span>
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Deterministic expectancy attribution across Pre-Trading Checklist completion, mindset states, and post-loss re-entries.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => openSettingsSection?.('checklist')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-amber-500/20 border border-white/15 hover:border-amber-400/50 text-[11px] font-mono text-amber-300 transition-colors cursor-pointer"
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>Checklist Settings</span>
        </button>
      </div>

      {telemetry.totalClosedTrades === 0 ? (
        <div className="p-5 rounded-xl bg-black/40 border border-white/10 text-center text-xs text-slate-400">
          Log at least 1 closed trade to unlock Tilt Telemetry, Pre-Trading Checklist Edge attribution, and AI Post-Trade Coaching.
        </div>
      ) : (
        <>
          {/* Core Quantitative Coach Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            {/* 1. Tilt Risk Meter */}
            <div className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-amber-400" />
                  <span>Tilt Risk Meter</span>
                </span>
                <span className="font-mono font-black text-white tabular-nums">{telemetry.tiltRiskScore}/100</span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    telemetry.tiltRiskScore >= 60
                      ? 'bg-rose-500'
                      : telemetry.tiltRiskScore >= 32
                      ? 'bg-amber-400'
                      : 'bg-emerald-400'
                  }`}
                  style={{ width: `${telemetry.tiltRiskScore}%` }}
                />
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-[11px]">
                <div className="p-2 rounded-lg bg-white/[0.03] border border-white/5">
                  <span className="text-slate-400 block text-[10px]">Rule Erosion</span>
                  <strong className="text-amber-300">-{telemetry.disciplineErosionScore} pts</strong>
                </div>
                <div className="p-2 rounded-lg bg-white/[0.03] border border-white/5">
                  <span className="text-slate-400 block text-[10px]">Plan Leaks</span>
                  <strong className="text-rose-300">{telemetry.earlyExitLeaksCount} trade(s)</strong>
                </div>
              </div>
            </div>

            {/* 2. Checklist Expectancy Edge */}
            <div className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <ClipboardCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Pre-Trade Checklist Edge</span>
                </span>
                <span
                  className={`font-mono font-black tabular-nums ${
                    telemetry.checklistEdgeDeltaR >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {telemetry.checklistEdgeDeltaR >= 0 ? `+${telemetry.checklistEdgeDeltaR}R` : `${telemetry.checklistEdgeDeltaR}R`}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25">
                  <span className="text-emerald-300 block text-[10px]">Full Checklist ({telemetry.fullChecklistStats.count})</span>
                  <strong className="text-white">
                    {telemetry.fullChecklistStats.winRate}% WR · {telemetry.fullChecklistStats.avgR >= 0 ? `+${telemetry.fullChecklistStats.avgR}` : telemetry.fullChecklistStats.avgR}R
                  </strong>
                </div>
                <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/25">
                  <span className="text-rose-300 block text-[10px]">Incomplete ({telemetry.incompleteChecklistStats.count})</span>
                  <strong className="text-white">
                    {telemetry.incompleteChecklistStats.winRate}% WR · {telemetry.incompleteChecklistStats.avgR >= 0 ? `+${telemetry.incompleteChecklistStats.avgR}` : telemetry.incompleteChecklistStats.avgR}R
                  </strong>
                </div>
              </div>
              {telemetry.perItemEdge.length > 0 && telemetry.perItemEdge[0].deltaAvgR !== 0 && (
                <div className="text-[11px] text-slate-300 truncate">
                  Top driver: <strong className="text-amber-300">{telemetry.perItemEdge[0].label}</strong> (
                  {telemetry.perItemEdge[0].deltaAvgR >= 0 ? '+' : ''}
                  {telemetry.perItemEdge[0].deltaAvgR}R)
                </div>
              )}
            </div>

            {/* 3. Post-Loss Re-entry Comparison */}
            <div className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Post-Loss Re-entry Impact</span>
                </span>
                <span className="font-mono text-[11px] text-slate-300">≤2h window</span>
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div className="p-2 rounded-lg bg-white/[0.03] border border-white/10">
                  <span className="text-slate-400 block text-[10px]">Post-Loss ({telemetry.postLossCluster.count})</span>
                  <strong className={telemetry.postLossCluster.avgR >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                    {telemetry.postLossCluster.winRate}% WR · {telemetry.postLossCluster.avgR >= 0 ? `+${telemetry.postLossCluster.avgR}` : telemetry.postLossCluster.avgR}R
                  </strong>
                </div>
                <div className="p-2 rounded-lg bg-white/[0.03] border border-white/10">
                  <span className="text-slate-400 block text-[10px]">Composed ({telemetry.freshOrPostWinCluster.count})</span>
                  <strong className={telemetry.freshOrPostWinCluster.avgR >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                    {telemetry.freshOrPostWinCluster.winRate}% WR · {telemetry.freshOrPostWinCluster.avgR >= 0 ? `+${telemetry.freshOrPostWinCluster.avgR}` : telemetry.freshOrPostWinCluster.avgR}R
                  </strong>
                </div>
              </div>
              <div className="text-[11px] text-slate-400">
                Tracks same-day re-entries within 120m of a stop-out.
              </div>
            </div>
          </div>

          {/* Mindset Breakdown & Signals */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-2xl bg-black/35 border border-white/10 space-y-2.5">
              <h3 className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-300">
                Mindset Expectancy Matrix
              </h3>
              <div className="space-y-1.5">
                {telemetry.mindsetBreakdown.map((m) => (
                  <div
                    key={m.mindset}
                    className={`flex items-center justify-between px-3 py-2 rounded-xl border font-mono text-[11px] ${
                      m.isTiltProne
                        ? 'bg-rose-500/8 border-rose-500/25 text-rose-100'
                        : 'bg-white/[0.03] border-white/10 text-slate-200'
                    }`}
                  >
                    <span className="font-semibold">
                      {m.mindset} <span className="text-slate-400">({m.count})</span>
                    </span>
                    <span className="flex items-center gap-3 tabular-nums">
                      <span>{m.winRate}% WR</span>
                      <strong className={m.avgR >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        {m.avgR >= 0 ? `+${m.avgR}R` : `${m.avgR}R`}
                      </strong>
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-black/35 border border-white/10 space-y-2.5">
              <h3 className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-300">
                Detected Behavioral Signals
              </h3>
              <div className="space-y-2">
                {telemetry.signals.map((sig) => (
                  <div
                    key={sig.id}
                    className={`p-2.5 rounded-xl border text-xs flex items-start gap-2 ${
                      sig.severity === 'critical'
                        ? 'bg-rose-500/12 border-rose-500/35 text-rose-100'
                        : sig.severity === 'warning'
                        ? 'bg-amber-500/10 border-amber-500/30 text-amber-100'
                        : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-100'
                    }`}
                  >
                    {sig.severity === 'critical' ? (
                      <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    ) : sig.severity === 'warning' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="font-bold">{sig.title}</div>
                      <p className="text-[11px] text-slate-300 mt-0.5">{sig.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Interactive AI Debrief Runner */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-500/10 via-black/45 to-cyan-500/5 border border-amber-500/30 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-mono font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4" />
                <span>Personalized AI Post-Trade Debrief</span>
              </div>
              {selectedFocusTrade && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/50 border border-amber-400/35 text-[11px] font-mono text-amber-200">
                  <span>
                    Focused: {selectedFocusTrade.pair} {selectedFocusTrade.direction} ({selectedFocusTrade.date})
                  </span>
                  <button
                    type="button"
                    aria-label="Clear focused trade"
                    onClick={() => {
                      setSelectedTradeId('');
                      clearCoachFocusTradeId?.();
                    }}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <select
                aria-label="Select trade for debrief"
                value={selectedTradeId}
                onChange={(e) => setSelectedTradeId(e.target.value)}
                className="bg-black/50 border border-white/15 rounded-xl px-3 py-2 text-slate-200 font-mono text-xs focus:outline-none focus:border-amber-400"
              >
                <option value="" className="bg-slate-900">
                  Portfolio Review (All Closed Trades)
                </option>
                {closedTrades.slice(0, 25).map((t) => (
                  <option key={t.id} value={t.id} className="bg-slate-900">
                    {t.date} · {t.direction} {t.pair} · {t.status} ({t.mindset})
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={customQuestion}
                onChange={(e) => setCustomQuestion(e.target.value)}
                placeholder="Optional focus question (e.g. Why do my NY trades lose after London?)..."
                className="bg-black/50 border border-white/15 rounded-xl px-3 py-2 text-slate-200 text-xs focus:outline-none focus:border-amber-400"
              />

              <button
                type="button"
                onClick={runAiCoachAnalysis}
                disabled={isAnalyzing}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 disabled:opacity-50 text-slate-950 font-bold text-xs cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{isAnalyzing ? 'Analyzing Telemetry...' : 'Run AI Coach Analysis'}</span>
              </button>
            </div>

            {aiError && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 flex flex-wrap items-center justify-between gap-2">
                <span>{aiError}</span>
                <button
                  type="button"
                  onClick={() => openSettingsSection?.('ai_keys')}
                  className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-amber-200 font-mono font-bold text-[11px] cursor-pointer"
                >
                  Open AI Keys in Settings →
                </button>
              </div>
            )}

            {aiCoaching && (
              <div className="p-4 rounded-xl bg-black/55 border border-white/10 space-y-3">
                <div className="font-bold text-white text-sm">{aiCoaching.headlineSummary}</div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-1.5">
                    <div className="font-mono font-bold text-rose-300 uppercase text-[10px]">
                      Tilt Protocol ({aiCoaching.tiltDiagnosis.riskLevel})
                    </div>
                    <p className="text-slate-200 leading-relaxed">{aiCoaching.tiltDiagnosis.correctiveProtocol}</p>
                    {aiCoaching.tiltDiagnosis.triggerPatterns.length > 0 && (
                      <ul className="list-disc pl-4 text-[11px] text-slate-300 space-y-0.5">
                        {aiCoaching.tiltDiagnosis.triggerPatterns.map((p, i) => (
                          <li key={i}>{p}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-1.5">
                    <div className="font-mono font-bold text-emerald-300 uppercase text-[10px]">
                      Checklist Edge Coaching
                    </div>
                    <p className="text-slate-200 leading-relaxed">{aiCoaching.checklistEdgeInsights.recommendation}</p>
                    <div className="text-[11px] text-emerald-300">
                      Strongest Habit: {aiCoaching.checklistEdgeInsights.strongestHabit}
                    </div>
                    <div className="text-[11px] text-amber-300">
                      Costliest Skip: {aiCoaching.checklistEdgeInsights.costliestSkip}
                    </div>
                  </div>
                </div>

                {aiCoaching.tradeDebrief && (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-100 leading-relaxed">
                    <strong className="font-mono text-[10px] uppercase block text-amber-300 mb-1">
                      Specific Trade Debrief
                    </strong>
                    {aiCoaching.tradeDebrief}
                  </div>
                )}

                {aiCoaching.actionableDrills.length > 0 && (
                  <div>
                    <span className="font-mono text-[10px] uppercase text-cyan-300 font-bold block mb-1">
                      Actionable Drills
                    </span>
                    <ul className="list-disc pl-4 text-[11px] text-slate-200 space-y-0.5">
                      {aiCoaching.actionableDrills.map((drill, idx) => (
                        <li key={idx}>{drill}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
};
