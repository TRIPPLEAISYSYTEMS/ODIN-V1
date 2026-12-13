import { describe, it, expect } from 'vitest';
import { calculateMetrics } from '../metrics';
import { Trade } from '../../types/trade';

function generateRandomTrade(index: number): Trade {
  const dates = ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05'];
  const times = ['08:00', '09:30', '10:15', '14:00', '16:45'];
  const statuses: ('WIN' | 'LOSS' | 'BREAKEVEN')[] = ['WIN', 'LOSS', 'WIN', 'LOSS', 'BREAKEVEN'];
  const status = statuses[index % statuses.length];
  const date = dates[index % dates.length];
  const timeUTC = times[(index * 3) % times.length];
  const realizedR = status === 'WIN' ? (index % 3 + 1) * 1.5 : status === 'LOSS' ? -1.0 : 0.0;

  return {
    id: `trade-rnd-${index}`,
    isBacktest: false,
    pair: 'EUR/USD',
    direction: 'BUY',
    htfBias: 'Bullish',
    zone: 'Discount',
    poiType: 'Order Block',
    timeframeLTF: '5m',
    timeframeMTF: '15m',
    timeframeHTF: '4h',
    entryPrice: 1.0850,
    stopLossPrice: 1.0830,
    takeProfitPrice: 1.0890,
    date,
    timeUTC,
    riskPercentage: 1.0,
    accountEquity: 50000,
    riskAmountUSD: 500,
    projectedRR: 2.0,
    realizedR,
    pnlUSD: realizedR * 500,
    status,
    rules: {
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
    },
    mindset: 'Calm & Objective',
    notes: 'Test trade',
    tags: [],
    screenshots: [],
    ruleComplianceScore: 10,
    createdAt: Date.now() + index,
    updatedAt: Date.now() + index,
  };
}

describe('Metrics Pure Function & Drawdown Invariance (Phase 2)', () => {

  it('computes maxDrawdownR = 3R for [+3, -1, -1, -1, +2] logged out of order', () => {
    // 5 trades in chronological sequence: Day 1: +3R, Day 2: -1R, Day 3: -1R, Day 4: -1R, Day 5: +2R
    const sequence: { r: number; date: string; status: 'WIN' | 'LOSS' }[] = [
      { r: 3, date: '2026-10-01', status: 'WIN' },
      { r: -1, date: '2026-10-02', status: 'LOSS' },
      { r: -1, date: '2026-10-03', status: 'LOSS' },
      { r: -1, date: '2026-10-04', status: 'LOSS' },
      { r: 2, date: '2026-10-05', status: 'WIN' },
    ];

    const baseTrades: Trade[] = sequence.map((item, idx) => ({
      ...generateRandomTrade(idx),
      date: item.date,
      timeUTC: '10:00',
      realizedR: item.r,
      pnlUSD: item.r * 500,
      status: item.status,
    }));

    // Log out of chronological order (e.g. Day 5, Day 3, Day 1, Day 4, Day 2)
    const outOfOrderTrades = [baseTrades[4], baseTrades[2], baseTrades[0], baseTrades[3], baseTrades[1]];

    const metrics = calculateMetrics(outOfOrderTrades, 50000);

    // Peak equity after Day 1: +3R (Peak = 3R). Day 2: 2R, Day 3: 1R, Day 4: 0R. Drawdown = 3R - 0R = 3R.
    expect(metrics.maxDrawdownR).toBe(3);
  });

  it('ensures backtest trades never alter live metrics', () => {
    const liveTrade = generateRandomTrade(1);
    const backtestTrade1: Trade = {
      ...generateRandomTrade(2),
      isBacktest: true,
      realizedR: 100,
      pnlUSD: 50000,
    };
    const backtestTrade2: Trade = {
      ...generateRandomTrade(3),
      source: 'AI_HYPOTHETICAL',
      realizedR: -50,
      pnlUSD: -25000,
    };

    const metricsWithBacktests = calculateMetrics([liveTrade, backtestTrade1, backtestTrade2]);
    const metricsLiveOnly = calculateMetrics([liveTrade]);

    expect(metricsWithBacktests.totalTrades).toBe(metricsLiveOnly.totalTrades);
    expect(metricsWithBacktests.netPnLUSD).toBe(metricsLiveOnly.netPnLUSD);
    expect(metricsWithBacktests.netR).toBe(metricsLiveOnly.netR);
    expect(metricsWithBacktests.maxDrawdownR).toBe(metricsLiveOnly.maxDrawdownR);
  });

  it('should compute identical max drawdown regardless of array insertion order (1,000 random shuffles)', () => {
    const baseTrades: Trade[] = [];
    for (let i = 0; i < 20; i++) {
      baseTrades.push(generateRandomTrade(i));
    }

    const baselineMetrics = calculateMetrics(baseTrades);
    const expectedMaxDrawdownR = baselineMetrics.maxDrawdownR;

    for (let shuffleIndex = 0; shuffleIndex < 1000; shuffleIndex++) {
      const shuffled = [...baseTrades];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }

      const shuffledMetrics = calculateMetrics(shuffled);
      expect(shuffledMetrics.maxDrawdownR).toBe(expectedMaxDrawdownR);
    }
  });
});
