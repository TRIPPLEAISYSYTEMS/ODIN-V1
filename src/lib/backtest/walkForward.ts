import { Candle } from '../marketData/qualityReport';
import { BacktestConfig, runDeterministicBacktest } from './engine';
import { StrategyDefinition } from './strategySchema';
import { computeBacktestAnalytics } from '../metrics';

export type WalkForwardObjective = 'netPnlUSD' | 'profitFactor' | 'expectancyR' | 'sharpe';

export interface GridSweepCandidateParams {
  stopLossValue: number;
  takeProfitValue: number;
}

export interface GridSweepRow {
  params: GridSweepCandidateParams;
  inSamplePnlUSD: number;
  inSampleReturnPercent: number;
  inSampleProfitFactor: number;
  inSampleExpectancyR: number;
  inSampleSharpe: number;
  inSampleTrades: number;
  outOfSamplePnlUSD: number;
  outOfSampleReturnPercent: number;
  outOfSampleProfitFactor: number;
  outOfSampleExpectancyR: number;
  outOfSampleSharpe: number;
  outOfSampleTrades: number;
  score: number;
}

export interface WalkForwardWindowResult {
  windowIndex: number;
  inSampleStart: number;
  inSampleEnd: number;
  outOfSampleStart: number;
  outOfSampleEnd: number;
  selectedParams: GridSweepCandidateParams;
  inSampleReturnPercent: number;
  outOfSampleReturnPercent: number;
  inSampleTrades: number;
  outOfSampleTrades: number;
}

export interface WalkForwardConfig {
  baseConfig: BacktestConfig;
  inSampleEndTs?: number;
  windowCount?: number;
  inSampleRatio?: number;
  objective: WalkForwardObjective;
  grid: {
    stopLossValues: number[];
    takeProfitValues: number[];
  };
}

export interface WalkForwardResult {
  splitTimestamp: number;
  gridRows: GridSweepRow[];
  bestInSampleCandidate: GridSweepRow;
  windows: WalkForwardWindowResult[];
  overallOosReturnPercent: number;
  efficiencyRatio: number;
  overfittingWarning: string | null;
}

/**
 * Strictly slices a candle record map by [startTs, endTs) (inclusive end when inclusiveEnd=true).
 * Ensures ZERO future bars can cross window boundaries into in-sample evaluation.
 */
export function sliceCandlesByWindow(
  candlesBySymbol: Record<string, Candle[]> | undefined,
  startTs: number,
  endTs: number,
  inclusiveEnd: boolean = false
): Record<string, Candle[]> | undefined {
  if (!candlesBySymbol) return undefined;
  const out: Record<string, Candle[]> = {};
  for (const sym of Object.keys(candlesBySymbol)) {
    const src = candlesBySymbol[sym] || [];
    out[sym] = src.filter((c) =>
      inclusiveEnd ? c.timestamp >= startTs && c.timestamp <= endTs : c.timestamp >= startTs && c.timestamp < endTs
    );
  }
  return out;
}

function buildSlicedConfig(
  baseConfig: BacktestConfig,
  strategy: StrategyDefinition,
  startTs: number,
  endTs: number,
  inclusiveEnd: boolean
): BacktestConfig {
  const slicedCandles = sliceCandlesByWindow(baseConfig.candlesBySymbol, startTs, endTs, inclusiveEnd) || {};
  const slicedConv = sliceCandlesByWindow(baseConfig.conversionCandlesBySymbol, startTs, endTs, inclusiveEnd);
  const slicedLtf = sliceCandlesByWindow(baseConfig.ltfCandlesBySymbol, startTs, endTs, inclusiveEnd);
  const slicedNews = baseConfig.newsFilterEvents
    ? baseConfig.newsFilterEvents.filter((e) =>
        inclusiveEnd ? e.timestamp >= startTs && e.timestamp <= endTs : e.timestamp >= startTs && e.timestamp < endTs
      )
    : undefined;

  return {
    ...baseConfig,
    strategy,
    candlesBySymbol: slicedCandles,
    conversionCandlesBySymbol: slicedConv,
    ltfCandlesBySymbol: slicedLtf,
    newsFilterEvents: slicedNews,
  };
}

function applyCandidateParams(
  baseStrategy: StrategyDefinition,
  params: GridSweepCandidateParams
): StrategyDefinition {
  const nextStopLoss =
    baseStrategy.stopLoss.type === 'pips'
      ? { ...baseStrategy.stopLoss, pips: params.stopLossValue }
      : { ...baseStrategy.stopLoss, offsetAtr: params.stopLossValue };

  const nextTakeProfit = {
    ...baseStrategy.takeProfit,
    value: params.takeProfitValue,
  };

  return {
    ...baseStrategy,
    stopLoss: nextStopLoss,
    takeProfit: nextTakeProfit,
  };
}

function scoreResult(
  objective: WalkForwardObjective,
  pnlUSD: number,
  pf: number,
  expR: number,
  sharpe: number
): number {
  switch (objective) {
    case 'sharpe':
      return sharpe;
    case 'profitFactor':
      return pf;
    case 'expectancyR':
      return expR;
    case 'netPnlUSD':
    default:
      return pnlUSD;
  }
}

function evaluateCandidateOnSlice(
  baseConfig: BacktestConfig,
  strategy: StrategyDefinition,
  startTs: number,
  endTs: number,
  inclusiveEnd: boolean
) {
  const cfg = buildSlicedConfig(baseConfig, strategy, startTs, endTs, inclusiveEnd);
  const usableCount = Object.values(cfg.candlesBySymbol).filter((c) => c.length >= 30).length;
  if (usableCount === 0) {
    return {
      pnlUSD: 0,
      returnPercent: 0,
      profitFactor: 0,
      expectancyR: 0,
      sharpe: 0,
      trades: 0,
    };
  }
  const res = runDeterministicBacktest(cfg);
  const analytics = computeBacktestAnalytics(res.trades, res.initialBalance, strategy.sessions);
  return {
    pnlUSD: res.totalNetPnlUSD,
    returnPercent: res.returnPercent,
    profitFactor: res.profitFactor,
    expectancyR: res.expectancyR,
    sharpe: analytics.sharpeRatio,
    trades: res.totalTrades,
  };
}

/**
 * Walk-Forward Analysis & Grid Parameter Sweep (Phase 6D).
 * Parameter selection ONLY ever touches strictly closed IS candles `< splitTs`.
 * Out-of-sample data `[splitTs, endTs]` is evaluated strictly after IS candidate ranking.
 */
export function runWalkForwardAndSweep(config: WalkForwardConfig): WalkForwardResult {
  const allTimestamps: number[] = [];
  for (const sym of Object.keys(config.baseConfig.candlesBySymbol)) {
    const arr = config.baseConfig.candlesBySymbol[sym] || [];
    if (arr.length > 0) {
      allTimestamps.push(arr[0].timestamp, arr[arr.length - 1].timestamp);
    }
  }
  if (allTimestamps.length === 0) {
    throw new Error('Walk-forward analysis requires candle data.');
  }
  const minTs = Math.min(...allTimestamps);
  const maxTs = Math.max(...allTimestamps);
  const totalSpan = Math.max(1, maxTs - minTs);

  const inSampleRatio = Math.min(0.85, Math.max(0.4, config.inSampleRatio ?? 0.65));
  const splitTimestamp = config.inSampleEndTs ?? Math.floor(minTs + totalSpan * inSampleRatio);

  const slVals = config.grid.stopLossValues.length > 0 ? config.grid.stopLossValues : [1.5];
  const tpVals = config.grid.takeProfitValues.length > 0 ? config.grid.takeProfitValues : [2.0];
  const candidates: GridSweepCandidateParams[] = [];
  for (const sl of slVals) {
    for (const tp of tpVals) {
      candidates.push({ stopLossValue: sl, takeProfitValue: tp });
    }
  }

  // 1. Evaluate all grid candidates on IS (`< splitTimestamp`) strictly isolated from OOS
  const isMetricsByCandidate = candidates.map((cand) => {
    const strat = applyCandidateParams(config.baseConfig.strategy, cand);
    const isEval = evaluateCandidateOnSlice(config.baseConfig, strat, minTs, splitTimestamp, false);
    const score = scoreResult(
      config.objective,
      isEval.pnlUSD,
      isEval.profitFactor,
      isEval.expectancyR,
      isEval.sharpe
    );
    return { cand, strat, isEval, score };
  });

  // Select best IS candidate BEFORE touching OOS
  let bestIdx = 0;
  for (let i = 1; i < isMetricsByCandidate.length; i++) {
    if (isMetricsByCandidate[i].score > isMetricsByCandidate[bestIdx].score) {
      bestIdx = i;
    }
  }

  // 2. Evaluate OOS column purely for reporting & verification (no influence on bestIdx)
  const gridRows: GridSweepRow[] = isMetricsByCandidate.map(({ cand, strat, isEval, score }) => {
    const oosEval = evaluateCandidateOnSlice(config.baseConfig, strat, splitTimestamp, maxTs, true);
    return {
      params: cand,
      inSamplePnlUSD: isEval.pnlUSD,
      inSampleReturnPercent: isEval.returnPercent,
      inSampleProfitFactor: isEval.profitFactor,
      inSampleExpectancyR: isEval.expectancyR,
      inSampleSharpe: isEval.sharpe,
      inSampleTrades: isEval.trades,
      outOfSamplePnlUSD: oosEval.pnlUSD,
      outOfSampleReturnPercent: oosEval.returnPercent,
      outOfSampleProfitFactor: oosEval.profitFactor,
      outOfSampleExpectancyR: oosEval.expectancyR,
      outOfSampleSharpe: oosEval.sharpe,
      outOfSampleTrades: oosEval.trades,
      score: Number(score.toFixed(4)),
    };
  });

  const bestInSampleCandidate = gridRows[bestIdx];

  // 3. Rolling Walk-Forward Windows
  const windowCount = Math.max(1, Math.min(6, Math.floor(config.windowCount ?? 3)));
  const windows: WalkForwardWindowResult[] = [];
  const foldSpan = Math.floor(totalSpan / windowCount);

  for (let w = 0; w < windowCount; w++) {
    const wStart = minTs + w * foldSpan;
    const wEnd = w === windowCount - 1 ? maxTs : wStart + foldSpan;
    const wSplit = Math.floor(wStart + (wEnd - wStart) * inSampleRatio);
    const isFinalFold = w === windowCount - 1;

    let bestFoldCand = candidates[0];
    let bestFoldScore = -Infinity;
    let bestFoldIs = { returnPercent: 0, trades: 0 };

    for (const cand of candidates) {
      const strat = applyCandidateParams(config.baseConfig.strategy, cand);
      const isEval = evaluateCandidateOnSlice(config.baseConfig, strat, wStart, wSplit, false);
      const s = scoreResult(config.objective, isEval.pnlUSD, isEval.profitFactor, isEval.expectancyR, isEval.sharpe);
      if (s > bestFoldScore) {
        bestFoldScore = s;
        bestFoldCand = cand;
        bestFoldIs = { returnPercent: isEval.returnPercent, trades: isEval.trades };
      }
    }

    const bestFoldStrat = applyCandidateParams(config.baseConfig.strategy, bestFoldCand);
    const oosEval = evaluateCandidateOnSlice(config.baseConfig, bestFoldStrat, wSplit, wEnd, isFinalFold);

    windows.push({
      windowIndex: w + 1,
      inSampleStart: wStart,
      inSampleEnd: wSplit,
      outOfSampleStart: wSplit,
      outOfSampleEnd: wEnd,
      selectedParams: bestFoldCand,
      inSampleReturnPercent: bestFoldIs.returnPercent,
      outOfSampleReturnPercent: oosEval.returnPercent,
      inSampleTrades: bestFoldIs.trades,
      outOfSampleTrades: oosEval.trades,
    });
  }

  const avgIsRet =
    windows.reduce((acc, w) => acc + w.inSampleReturnPercent, 0) / Math.max(1, windows.length);
  const overallOosReturnPercent = Number(
    (windows.reduce((acc, w) => acc + w.outOfSampleReturnPercent, 0)).toFixed(2)
  );
  const efficiencyRatio =
    avgIsRet > 0
      ? Number(((overallOosReturnPercent / windows.length) / avgIsRet).toFixed(2))
      : 0;

  let overfittingWarning: string | null = null;
  if (bestInSampleCandidate.inSampleReturnPercent > 0 && bestInSampleCandidate.outOfSampleReturnPercent <= 0) {
    overfittingWarning = `Overfitting warning: Best in-sample configuration (${bestInSampleCandidate.inSampleReturnPercent}%) turned negative out-of-sample (${bestInSampleCandidate.outOfSampleReturnPercent}%).`;
  } else if (avgIsRet > 0 && efficiencyRatio < 0.4) {
    overfittingWarning = `Overfitting warning: Rolling OOS efficiency ratio is ${(efficiencyRatio * 100).toFixed(0)}% (< 40% of in-sample return).`;
  } else if (gridRows.length >= 9 && bestInSampleCandidate.outOfSampleTrades < 10) {
    overfittingWarning = `Overfitting caution: ${gridRows.length} parameter combinations evaluated with fewer than 10 out-of-sample trades (${bestInSampleCandidate.outOfSampleTrades}).`;
  }

  return {
    splitTimestamp,
    gridRows,
    bestInSampleCandidate,
    windows,
    overallOosReturnPercent,
    efficiencyRatio,
    overfittingWarning,
  };
}
