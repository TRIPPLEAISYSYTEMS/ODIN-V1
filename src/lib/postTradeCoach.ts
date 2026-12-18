import {
  DEFAULT_PRE_TRADING_CHECKLIST,
  MindsetState,
  PreTradingChecklistItem,
  Trade,
} from '../types/trade';

export type TiltRiskLevel = 'COMPOSED' | 'ELEVATED' | 'TILT_WARNING';

export interface ChecklistItemEdgeStat {
  id: string;
  label: string;
  required: boolean;
  checkedCount: number;
  uncheckedCount: number;
  checkedWinRate: number;
  uncheckedWinRate: number;
  checkedAvgR: number;
  uncheckedAvgR: number;
  deltaAvgR: number;
}

export interface MindsetBreakdownStat {
  mindset: MindsetState;
  count: number;
  wins: number;
  losses: number;
  winRate: number;
  netR: number;
  avgR: number;
  avgCompliance: number;
  isTiltProne: boolean;
}

export interface TiltSignal {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
}

export interface CoachTelemetryReport {
  totalClosedTrades: number;
  tiltRiskScore: number; // 0 (calm) to 100 (high tilt)
  tiltStatus: TiltRiskLevel;
  checklistTrackedCount: number;
  fullChecklistStats: {
    count: number;
    winRate: number;
    avgR: number;
    netR: number;
  };
  incompleteChecklistStats: {
    count: number;
    winRate: number;
    avgR: number;
    netR: number;
  };
  checklistEdgeDeltaR: number;
  perItemEdge: ChecklistItemEdgeStat[];
  mindsetBreakdown: MindsetBreakdownStat[];
  postLossCluster: {
    count: number;
    winRate: number;
    avgR: number;
    netR: number;
  };
  freshOrPostWinCluster: {
    count: number;
    winRate: number;
    avgR: number;
    netR: number;
  };
  disciplineErosionScore: number; // Drop in rule compliance on tilt trades
  earlyExitLeaksCount: number;
  signals: TiltSignal[];
}

export interface AiCoachResponse {
  headlineSummary: string;
  tiltDiagnosis: {
    riskLevel: string;
    triggerPatterns: string[];
    correctiveProtocol: string;
  };
  checklistEdgeInsights: {
    strongestHabit: string;
    costliestSkip: string;
    recommendation: string;
  };
  actionableDrills: string[];
  tradeDebrief?: string;
}

const TILT_MINDSETS: ReadonlySet<MindsetState> = new Set([
  'FOMO / Rushed',
  'Revenge Bias',
  'Hesitant',
]);

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function tradeTimestampMs(t: Trade): number {
  const iso = `${t.date}T${t.timeUTC || '00:00'}:00Z`;
  const parsed = Date.parse(iso);
  if (Number.isFinite(parsed)) return parsed;
  return Number(t.createdAt || 0);
}

function realizedRValue(t: Trade): number {
  if (typeof t.realizedR === 'number' && Number.isFinite(t.realizedR)) {
    return t.realizedR;
  }
  if (t.status === 'WIN') return Number(t.projectedRR || 0);
  if (t.status === 'LOSS') return -1.0;
  return 0;
}

function summarizeBucket(trades: Trade[]) {
  const count = trades.length;
  if (count === 0) {
    return { count: 0, winRate: 0, avgR: 0, netR: 0 };
  }
  const wins = trades.filter((t) => t.status === 'WIN').length;
  const netR = trades.reduce((sum, t) => sum + realizedRValue(t), 0);
  return {
    count,
    winRate: round2((wins / count) * 100),
    avgR: round2(netR / count),
    netR: round2(netR),
  };
}

/**
 * Pure quantitative analyzer computing checklist expectancy edge, mindset breakdown,
 * post-loss tilt clusters, and rule erosion directly from real logged trades.
 */
export function analyzeCoachTelemetry(
  trades: Trade[],
  checklistItems: PreTradingChecklistItem[] = DEFAULT_PRE_TRADING_CHECKLIST
): CoachTelemetryReport {
  const closed = [...trades]
    .filter((t) => t.status !== 'OPEN')
    .sort((a, b) => tradeTimestampMs(a) - tradeTimestampMs(b));

  const items = Array.isArray(checklistItems) ? checklistItems : DEFAULT_PRE_TRADING_CHECKLIST;
  const requiredIds = items.filter((i) => i.required).map((i) => i.id);

  // 1. Pre-trade checklist compliance comparison
  const checklistTracked = closed.filter(
    (t) => t.preTradingChecklist && typeof t.preTradingChecklist === 'object'
  );

  const isChecklistComplete = (t: Trade): boolean => {
    const map = t.preTradingChecklist;
    if (!map || typeof map !== 'object') return false;
    if (items.length === 0) return true;
    const keysToCheck = requiredIds.length > 0 ? requiredIds : items.map((i) => i.id);
    return keysToCheck.every((id) => Boolean(map[id]));
  };

  const fullChecklistTrades = checklistTracked.filter(isChecklistComplete);
  const incompleteChecklistTrades = closed.filter(
    (t) =>
      (t.preTradingChecklist && !isChecklistComplete(t)) ||
      (!t.preTradingChecklist && t.ruleComplianceScore < 8)
  );

  const fullChecklistStats = summarizeBucket(fullChecklistTrades);
  const incompleteChecklistStats = summarizeBucket(incompleteChecklistTrades);
  const checklistEdgeDeltaR =
    fullChecklistStats.count > 0 && incompleteChecklistStats.count > 0
      ? round2(fullChecklistStats.avgR - incompleteChecklistStats.avgR)
      : 0;

  // Per-item checklist edge across trades that recorded checklist data
  const perItemEdge: ChecklistItemEdgeStat[] = items
    .map((item) => {
      const checkedTrades = checklistTracked.filter((t) => Boolean(t.preTradingChecklist?.[item.id]));
      const uncheckedTrades = checklistTracked.filter((t) => !t.preTradingChecklist?.[item.id]);
      const checkedStats = summarizeBucket(checkedTrades);
      const uncheckedStats = summarizeBucket(uncheckedTrades);
      return {
        id: item.id,
        label: item.label,
        required: Boolean(item.required),
        checkedCount: checkedStats.count,
        uncheckedCount: uncheckedStats.count,
        checkedWinRate: checkedStats.winRate,
        uncheckedWinRate: uncheckedStats.winRate,
        checkedAvgR: checkedStats.avgR,
        uncheckedAvgR: uncheckedStats.avgR,
        deltaAvgR:
          checkedStats.count > 0 && uncheckedStats.count > 0
            ? round2(checkedStats.avgR - uncheckedStats.avgR)
            : 0,
      };
    })
    .sort((a, b) => Math.abs(b.deltaAvgR) - Math.abs(a.deltaAvgR));

  // 2. Mindset & emotional tilt breakdown
  const mindsetOrder: MindsetState[] = [
    'Calm & Objective',
    'Focused',
    'Hesitant',
    'FOMO / Rushed',
    'Revenge Bias',
  ];
  const mindsetBreakdown: MindsetBreakdownStat[] = mindsetOrder
    .map((mindset) => {
      const group = closed.filter((t) => t.mindset === mindset);
      if (group.length === 0) return null;
      const wins = group.filter((t) => t.status === 'WIN').length;
      const losses = group.filter((t) => t.status === 'LOSS').length;
      const netR = group.reduce((sum, t) => sum + realizedRValue(t), 0);
      const avgCompliance =
        group.reduce((sum, t) => sum + (t.ruleComplianceScore || 0), 0) / group.length;
      return {
        mindset,
        count: group.length,
        wins,
        losses,
        winRate: round2((wins / group.length) * 100),
        netR: round2(netR),
        avgR: round2(netR / group.length),
        avgCompliance: round2(avgCompliance),
        isTiltProne: TILT_MINDSETS.has(mindset),
      };
    })
    .filter((entry): entry is MindsetBreakdownStat => Boolean(entry));

  // 3. Post-loss cluster (entered on same day or within 90m after a prior LOSS)
  const postLossTrades: Trade[] = [];
  const cleanStateTrades: Trade[] = [];
  for (let i = 0; i < closed.length; i++) {
    const curr = closed[i];
    const prev = i > 0 ? closed[i - 1] : null;
    if (prev && prev.status === 'LOSS') {
      const deltaMs = tradeTimestampMs(curr) - tradeTimestampMs(prev);
      const sameDay = curr.date === prev.date;
      if (sameDay && deltaMs >= 0 && deltaMs <= 120 * 60_000) {
        postLossTrades.push(curr);
        continue;
      }
    }
    cleanStateTrades.push(curr);
  }

  const postLossCluster = summarizeBucket(postLossTrades);
  const freshOrPostWinCluster = summarizeBucket(cleanStateTrades);

  // 4. Rule compliance erosion under tilt
  const composedTrades = closed.filter((t) => !TILT_MINDSETS.has(t.mindset));
  const tiltedTrades = closed.filter((t) => TILT_MINDSETS.has(t.mindset));
  const composedComplianceAvg =
    composedTrades.length > 0
      ? composedTrades.reduce((s, t) => s + (t.ruleComplianceScore || 0), 0) / composedTrades.length
      : 0;
  const tiltedComplianceAvg =
    tiltedTrades.length > 0
      ? tiltedTrades.reduce((s, t) => s + (t.ruleComplianceScore || 0), 0) / tiltedTrades.length
      : composedComplianceAvg;
  const disciplineErosionScore =
    composedTrades.length > 0 && tiltedTrades.length > 0
      ? round2(Math.max(0, composedComplianceAvg - tiltedComplianceAvg))
      : 0;

  // 5. Early exit / plan variance leaks
  const earlyExitLeaksCount = closed.filter(
    (t) =>
      t.rules?.heldPerPlan === false ||
      (t.tracking?.mfeR !== undefined &&
        t.tracking.mfeR >= 1.5 &&
        realizedRValue(t) < t.tracking.mfeR * 0.45 &&
        t.status !== 'WIN')
  ).length;

  // 6. Compute current Tilt Risk Score (0-100) weighted toward recent 5 trades + active signals
  const recentFive = closed.slice(-5);
  const recentTiltCount = recentFive.filter((t) => TILT_MINDSETS.has(t.mindset)).length;
  const recentLowRuleCount = recentFive.filter((t) => t.ruleComplianceScore < 8).length;
  let consecutiveLossesEnd = 0;
  for (let i = closed.length - 1; i >= 0; i--) {
    if (closed[i].status === 'LOSS') consecutiveLossesEnd++;
    else break;
  }

  let rawScore = 10;
  rawScore += recentTiltCount * 16;
  rawScore += recentLowRuleCount * 9;
  rawScore += Math.min(3, consecutiveLossesEnd) * 12;
  if (postLossCluster.count > 0 && postLossCluster.avgR < 0) {
    rawScore += 14;
  }
  const tiltRiskScore = closed.length === 0 ? 0 : Math.min(100, Math.max(0, Math.round(rawScore)));
  const tiltStatus: TiltRiskLevel =
    tiltRiskScore >= 60 ? 'TILT_WARNING' : tiltRiskScore >= 32 ? 'ELEVATED' : 'COMPOSED';

  const signals: TiltSignal[] = [];

  if (consecutiveLossesEnd >= 2) {
    signals.push({
      id: 'sig-loss-streak',
      severity: consecutiveLossesEnd >= 3 ? 'critical' : 'warning',
      title: `${consecutiveLossesEnd} Consecutive Losses`,
      detail: 'Slow down execution cadence and require full pre-trade checklist sign-off before next entry.',
    });
  }

  if (recentTiltCount > 0) {
    signals.push({
      id: 'sig-tilt-mindset',
      severity: recentTiltCount >= 2 ? 'critical' : 'warning',
      title: `${recentTiltCount} of last ${recentFive.length} setups logged under emotional pressure`,
      detail: 'FOMO, hesitation, or revenge bias logged recently — monitor position sizing and cooldowns.',
    });
  }

  if (postLossCluster.count >= 2 && postLossCluster.avgR < freshOrPostWinCluster.avgR) {
    signals.push({
      id: 'sig-post-loss-decay',
      severity: 'warning',
      title: `Post-Loss Re-entry Leak (${postLossCluster.avgR >= 0 ? '+' : ''}${postLossCluster.avgR}R avg)`,
      detail: `Quick re-entries within 2h of a stop-out average ${postLossCluster.winRate}% WR vs ${freshOrPostWinCluster.winRate}% WR when composed.`,
    });
  }

  if (checklistEdgeDeltaR > 0.15) {
    signals.push({
      id: 'sig-checklist-edge',
      severity: 'info',
      title: `Checklist Edge: +${checklistEdgeDeltaR}R per trade`,
      detail: `Full checklist setups return ${fullChecklistStats.avgR >= 0 ? '+' : ''}${fullChecklistStats.avgR}R vs ${incompleteChecklistStats.avgR >= 0 ? '+' : ''}${incompleteChecklistStats.avgR}R when skipped.`,
    });
  }

  if (earlyExitLeaksCount > 0) {
    signals.push({
      id: 'sig-early-exits',
      severity: 'warning',
      title: `${earlyExitLeaksCount} Early Exit / Plan Invariance Leak(s)`,
      detail: 'Trades closed prematurely or deviated from original TP/SL structure after reaching favorable MFE.',
    });
  }

  if (signals.length === 0 && closed.length > 0) {
    signals.push({
      id: 'sig-composed',
      severity: 'info',
      title: 'Execution Discipline Stable',
      detail: 'No acute tilt signatures detected across your recent closed setups.',
    });
  }

  return {
    totalClosedTrades: closed.length,
    tiltRiskScore,
    tiltStatus,
    checklistTrackedCount: checklistTracked.length,
    fullChecklistStats,
    incompleteChecklistStats,
    checklistEdgeDeltaR,
    perItemEdge,
    mindsetBreakdown,
    postLossCluster,
    freshOrPostWinCluster,
    disciplineErosionScore,
    earlyExitLeaksCount,
    signals,
  };
}

/**
 * Evaluates a newly logged or updated trade for immediate tilt / checklist warning notifications.
 */
export function evaluateImmediateTiltWarning(
  trade: Trade,
  allTrades: Trade[],
  checklistItems: PreTradingChecklistItem[] = DEFAULT_PRE_TRADING_CHECKLIST
): { title: string; message: string; severity: 'warning' | 'critical' } | null {
  if (trade.isBacktest) return null;

  const isTiltedMindset = trade.mindset === 'FOMO / Rushed' || trade.mindset === 'Revenge Bias';
  if (isTiltedMindset) {
    return {
      title: `Tilt Alert: ${trade.mindset} (${trade.pair})`,
      message: `${trade.pair} was logged with "${trade.mindset}". Step away for a 15-minute reset before placing another order.`,
      severity: trade.mindset === 'Revenge Bias' ? 'critical' : 'warning',
    };
  }

  const requiredItems = (checklistItems || []).filter((i) => i.required);
  if (requiredItems.length > 0 && trade.preTradingChecklist) {
    const missed = requiredItems.filter((i) => !trade.preTradingChecklist?.[i.id]);
    if (missed.length > 0) {
      return {
        title: `Checklist Gap on ${trade.pair}`,
        message: `${missed.length} required pre-trading check(s) skipped (${missed[0].label}). Review your checklist edge in Analytics.`,
        severity: 'warning',
      };
    }
  }

  if (trade.status === 'LOSS') {
    const sameDayLosses = allTrades.filter(
      (t) => !t.isBacktest && t.date === trade.date && t.status === 'LOSS'
    ).length;
    if (sameDayLosses >= 2) {
      return {
        title: `Tilt Guardrail: ${sameDayLosses} Losses Today`,
        message: `Post-loss tilt risk is elevated. Run the AI Post-Trade Coach before taking another setup.`,
        severity: sameDayLosses >= 3 ? 'critical' : 'warning',
      };
    }
  }

  return null;
}
