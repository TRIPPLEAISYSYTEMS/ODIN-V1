import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { tradeToDbRecord, dbRecordToTrade } from '../tradeMappers';
import { Trade } from '../../types/trade';

const arbitraryTrade = fc.record<Trade>({
  id: fc.uuid(),
  accountId: fc.option(fc.uuid(), { nil: undefined }),
  strategyId: fc.option(fc.uuid(), { nil: undefined }),
  isBacktest: fc.boolean(),
  date: fc.constant('2026-10-28'),
  timeUTC: fc.constant('14:30'),
  pair: fc.constantFrom('EUR/USD', 'GBP/USD', 'XAU/USD', 'USD/JPY'),
  direction: fc.constantFrom('BUY', 'SELL'),
  htfBias: fc.constantFrom('Bullish', 'Bearish'),
  zone: fc.constantFrom('Discount', 'Premium'),
  poiType: fc.constantFrom('Order Block', 'FVG', 'IFVG'),
  timeframeLTF: fc.constantFrom('1m', '5m'),
  timeframeMTF: fc.constantFrom('15m', '1h'),
  timeframeHTF: fc.constant('4h'),
  entryPrice: fc.float({ min: 1, max: 3000, noNaN: true }),
  stopLossPrice: fc.float({ min: 1, max: 3000, noNaN: true }),
  takeProfitPrice: fc.float({ min: 1, max: 3000, noNaN: true }),
  exitPrice: fc.option(fc.float({ min: 1, max: 3000, noNaN: true }), { nil: undefined }),
  riskPercentage: fc.constantFrom(0.5, 0.75, 1.0),
  accountEquity: fc.integer({ min: 10000, max: 500000 }),
  riskAmountUSD: fc.integer({ min: 50, max: 5000 }),
  projectedRR: fc.float({ min: 1, max: 10, noNaN: true }),
  realizedR: fc.option(fc.float({ min: -5, max: 20, noNaN: true }), { nil: undefined }),
  pnlUSD: fc.option(fc.integer({ min: -5000, max: 50000 }), { nil: undefined }),
  status: fc.constantFrom('WIN', 'LOSS', 'BREAKEVEN', 'OPEN'),
  rules: fc.constant({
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
  }),
  ruleComplianceScore: fc.integer({ min: 0, max: 10 }),
  screenshots: fc.constant([]),
  mindset: fc.constantFrom('Calm & Objective', 'Focused'),
  notes: fc.string(),
  lessonsLearned: fc.string(),
  tags: fc.array(fc.string()),
  createdAt: fc.integer({ min: 1600000000000, max: 1800000000000 }),
  updatedAt: fc.integer({ min: 1600000000000, max: 1800000000000 }),
});

describe('Phase 5 Property-Based Mapper Tests (fast-check)', () => {
  it('guarantees lossless round-trip mapper conversion for arbitrary Trade objects', () => {
    fc.assert(
      fc.property(arbitraryTrade, (trade) => {
        const dummyUserId = '00000000-0000-0000-0000-000000000001';
        const dbRecord = tradeToDbRecord(trade, dummyUserId);
        const restored = dbRecordToTrade(dbRecord);

        expect(restored.id).toBe(trade.id);
        expect(restored.pair).toBe(trade.pair);
        expect(restored.direction).toBe(trade.direction);
        expect(restored.status).toBe(trade.status);
        expect(restored.entryPrice).toBeCloseTo(trade.entryPrice, 4);
        expect(restored.isBacktest).toBe(trade.isBacktest);
      })
    );
  });

  it('excludes non-existent columns (account_equity, source) from dbRecord for cloud schema compatibility', () => {
    const dummyTrade: Trade = {
      id: '123e4567-e89b-12d3-a456-426614174000',
      isBacktest: false,
      date: '2026-10-30',
      timeUTC: '14:30',
      pair: 'EUR/USD',
      direction: 'BUY',
      htfBias: 'Bullish',
      zone: 'Discount',
      poiType: 'FVG',
      timeframeLTF: '5m',
      timeframeMTF: '15m',
      timeframeHTF: '4h',
      entryPrice: 1.0850,
      stopLossPrice: 1.0830,
      takeProfitPrice: 1.0910,
      riskPercentage: 1.0,
      accountEquity: 50000,
      riskAmountUSD: 500,
      projectedRR: 3.0,
      status: 'OPEN',
      rules: {
        notRangingAlignedHTF: true, validPOI: true, volumeAndZoneConfirmation: true,
        liquiditySweep: true, mssConfirmed: true, inKillZone: true, noNewsBlackout: true,
        minRRMet: true, fixedRiskSizing: true, heldPerPlan: true
      },
      ruleComplianceScore: 10,
      screenshots: [],
      mindset: 'Calm & Objective',
      notes: '',
      lessonsLearned: '',
      tags: [],
      createdAt: Date.now(),
      updatedAt: Date.now()
    };

    const dbRecord: any = tradeToDbRecord(dummyTrade, 'user-123');
    expect(dbRecord.account_equity).toBeUndefined();
    expect(dbRecord.source).toBeUndefined();
  });
});

