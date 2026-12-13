import { BacktestTrade } from './engine';

export interface PercentileSummary {
  p5: number;
  p50: number;
  p95: number;
  mean: number;
}

export interface MonteCarloResult {
  seed: number;
  iterations: number;
  positionCount: number;
  finalEquity: PercentileSummary;
  maxDrawdownUSD: PercentileSummary;
  maxDrawdownPercent: PercentileSummary;
  percentilePaths: {
    steps: number[];
    p5: number[];
    p50: number[];
    p95: number[];
  };
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function nextRandom() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function computePercentileSummary(values: number[]): PercentileSummary {
  if (values.length === 0) {
    return { p5: 0, p50: 0, p95: 0, mean: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const quantile = (q: number) => {
    const pos = q * (sorted.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  };
  const mean = sorted.reduce((s, v) => s + v, 0) / sorted.length;
  return {
    p5: Number(quantile(0.05).toFixed(2)),
    p50: Number(quantile(0.5).toFixed(2)),
    p95: Number(quantile(0.95).toFixed(2)),
    mean: Number(mean.toFixed(2)),
  };
}

/**
 * Seeded Monte Carlo simulation (Phase 6C).
 * Groups split partial-close rows by `positionId` so resampling is strictly per position.
 * Iterations must be between 100 and 5,000.
 */
export function runMonteCarloSimulation(
  trades: BacktestTrade[],
  initialBalance: number,
  options: { iterations: number; seed: number }
): MonteCarloResult {
  const iterations = Math.floor(options.iterations);
  if (!Number.isFinite(iterations) || iterations < 100 || iterations > 5000) {
    throw new Error(`Monte Carlo iterations must be between 100 and 5,000 (received ${options.iterations}).`);
  }
  const seed = Math.floor(options.seed ?? 1) >>> 0;

  // Group by positionId deterministically
  const posMap = new Map<string, { pnl: number; entryTime: number }>();
  for (const t of trades) {
    const pid = t.positionId || t.id;
    const prev = posMap.get(pid);
    if (!prev) {
      posMap.set(pid, { pnl: t.netPnlUSD, entryTime: t.entryTime });
    } else {
      prev.pnl += t.netPnlUSD;
    }
  }

  const positionPnls = Array.from(posMap.entries())
    .sort((a, b) => a[1].entryTime - b[1].entryTime || a[0].localeCompare(b[0]))
    .map((e) => e[1].pnl);

  const m = positionPnls.length;
  if (m === 0) {
    return {
      seed,
      iterations,
      positionCount: 0,
      finalEquity: {
        p5: initialBalance,
        p50: initialBalance,
        p95: initialBalance,
        mean: initialBalance,
      },
      maxDrawdownUSD: { p5: 0, p50: 0, p95: 0, mean: 0 },
      maxDrawdownPercent: { p5: 0, p50: 0, p95: 0, mean: 0 },
      percentilePaths: { steps: [0], p5: [initialBalance], p50: [initialBalance], p95: [initialBalance] },
    };
  }

  const rand = createMulberry32(seed);
  const finalEquities: number[] = new Array(iterations);
  const maxDdUsds: number[] = new Array(iterations);
  const maxDdPcts: number[] = new Array(iterations);

  // Track ~20 evenly spaced steps for fan chart quantile paths
  const stepResolution = Math.min(m, 25);
  const sampleIndices: number[] = [];
  for (let s = 1; s <= stepResolution; s++) {
    sampleIndices.push(Math.min(m, Math.max(1, Math.round((s * m) / stepResolution))));
  }
  const uniqueSampleSteps = Array.from(new Set(sampleIndices));
  const stepEquities: number[][] = uniqueSampleSteps.map(() => new Array(iterations));

  for (let it = 0; it < iterations; it++) {
    let eq = initialBalance;
    let peak = initialBalance;
    let maxDdUSD = 0;
    let maxDdPct = 0;
    let stepPtr = 0;

    for (let j = 1; j <= m; j++) {
      const idx = Math.floor(rand() * m);
      eq += positionPnls[idx];
      if (eq > peak) {
        peak = eq;
      } else {
        const ddUSD = peak - eq;
        const ddPct = peak > 0 ? (ddUSD / peak) * 100 : 0;
        if (ddUSD > maxDdUSD) maxDdUSD = ddUSD;
        if (ddPct > maxDdPct) maxDdPct = ddPct;
      }
      if (stepPtr < uniqueSampleSteps.length && j === uniqueSampleSteps[stepPtr]) {
        stepEquities[stepPtr][it] = eq;
        stepPtr++;
      }
    }

    finalEquities[it] = eq;
    maxDdUsds[it] = maxDdUSD;
    maxDdPcts[it] = maxDdPct;
  }

  const p5Path: number[] = [initialBalance];
  const p50Path: number[] = [initialBalance];
  const p95Path: number[] = [initialBalance];
  for (let k = 0; k < uniqueSampleSteps.length; k++) {
    const stats = computePercentileSummary(stepEquities[k]);
    p5Path.push(stats.p5);
    p50Path.push(stats.p50);
    p95Path.push(stats.p95);
  }

  return {
    seed,
    iterations,
    positionCount: m,
    finalEquity: computePercentileSummary(finalEquities),
    maxDrawdownUSD: computePercentileSummary(maxDdUsds),
    maxDrawdownPercent: computePercentileSummary(maxDdPcts),
    percentilePaths: {
      steps: [0, ...uniqueSampleSteps],
      p5: p5Path,
      p50: p50Path,
      p95: p95Path,
    },
  };
}
