// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  EMPTY_UNKNOWN_COSTS,
  appendAuditEntry,
  classifyLegacyTradeRecord,
  dedupeRawBrokerEvents,
  evaluateOrderAndExitSimulation,
  getDefaultCostProfiles,
  parseUtcIsoStrict,
  reconcileTradePnL,
  roundCurrency,
} from '../executionEngine';
import { exportToCSV } from '../importExport';
import { dbRecordToTrade, tradeToDbRecord } from '../tradeMappers';
import type { Trade } from '../../types/trade';
import type { BrokerOrderRecord, RawBrokerEvent } from '../../types/execution';
import { JournalView } from '../../components/JournalView';

const mockExportCSV = vi.fn();
let mockTrades: Trade[] = [];

vi.mock('../../context/TradingContext', () => ({
  useTrading: () => ({
    trades: mockTrades,
    openCreateTradeModal: vi.fn(),
    openEditTradeModal: vi.fn(),
    deleteTrade: vi.fn(),
    openScreenshotModal: vi.fn(),
    exportCSV: mockExportCSV,
    previewImportJSON: vi.fn(),
    importJSON: vi.fn(),
    autoLogTradeOutcome: vi.fn(),
    availablePairs: ['EUR/USD', 'USD/JPY', 'XAU/USD'],
    activeAccount: {
      id: 'acc-demo-primary',
      name: 'Demo Primary',
      type: 'DEMO',
      initialBalance: 50000,
      currentBalance: 50000,
      currency: 'USD',
      createdAt: 1700000000000,
    },
    settings: {
      riskPercentage: 1,
      maxDailyTrades: 5,
      maxDailyLosses: 3,
      defaultPair: 'EUR/USD',
      defaultSession: 'LONDON',
      timezone: 'UTC',
    },
    metrics: {
      totalTrades: mockTrades.length,
      winRate: 0,
      profitFactor: 0,
      netPnL: 0,
      totalR: 0,
      expectancyR: 0,
      wins: 0,
      losses: 0,
      breakevens: 0,
      maxDrawdown: 0,
      currentStreak: 0,
      averageRR: 0,
      ruleAdherence: 100,
      equityCurve: [],
    },
    openCoachForTrade: vi.fn(),
    openScoutJournal: vi.fn(),
    pendingJournalScope: null,
    clearPendingJournalScope: vi.fn(),
  }),
}));

function makeBaseTrade(overrides: Partial<Trade> = {}): Trade {
  return {
    id: 'tr-exec-1',
    accountId: 'acc-demo-primary',
    date: '2026-12-31',
    timeUTC: '10:00',
    pair: 'EUR/USD',
    direction: 'BUY',
    htfBias: 'Bullish',
    poiType: 'Order Block',
    zone: 'Discount',
    timeframeLTF: '5m',
    timeframeMTF: '1h',
    timeframeHTF: '4h',
    entryPrice: 1.1,
    stopLossPrice: 1.098,
    takeProfitPrice: 1.106,
    riskPercentage: 1,
    accountEquity: 50000,
    riskAmountUSD: 200,
    projectedRR: 3,
    status: 'WIN',
    realizedR: 3,
    pnlUSD: 600,
    ruleComplianceScore: 10,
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
    notes: 'Signal created cleanly',
    screenshots: [],
    tags: [],
    isBacktest: false,
    createdAt: Date.parse('2026-12-31T10:00:00.123Z'),
    createdAtMicros: '2026-12-31T10:00:00.123456Z',
    updatedAt: Date.parse('2026-12-31T14:55:00.000Z'),
    updatedAtMicros: '2026-12-31T14:55:00.654321Z',
    ...overrides,
  };
}

function makeConfirmedExecution(overrides: Partial<BrokerOrderRecord> = {}): BrokerOrderRecord {
  return {
    tradeId: 'tr-exec-1',
    orderId: 'ord-1001',
    brokerExecutionId: 'brk-exec-9001',
    environment: 'LIVE',
    brokerPlatform: 'OANDA',
    instrument: 'EUR/USD',
    orderType: 'LIMIT',
    side: 'BUY',
    requestedEntry: 1.1,
    requestedStop: 1.098,
    requestedTarget: 1.106,
    requestedQuantity: 1,
    quantityUnit: 'LOTS',
    contractMultiplier: 100000,
    accountCurrency: 'USD',
    quoteCurrency: 'USD',
    state: 'CLOSED',
    provenance: 'BROKER_CONFIRMED',
    originLabel: 'Broker API',
    brokerConfirmed: true,
    timestamps: {
      signalCreatedAt: '2026-12-31T09:59:00.111222Z',
      orderSubmittedAt: '2026-12-31T10:00:00.100000Z',
      brokerAcknowledgedAt: '2026-12-31T10:00:00.150000Z',
      recordUpdatedAt: '2026-12-31T14:55:00.654321Z',
    },
    entryFills: [
      {
        id: 'fill-in-1',
        orderId: 'ord-1001',
        tradeId: 'tr-exec-1',
        brokerExecutionId: 'exec-in-1',
        role: 'ENTRY',
        side: 'BUY',
        price: 1.1,
        quantity: 1,
        unit: 'LOTS',
        executedAt: '2026-12-31T10:05:00.250000Z',
        quoteBid: 1.0999,
        quoteAsk: 1.1,
        provenance: 'BROKER_CONFIRMED',
      },
    ],
    exitFills: [
      {
        id: 'fill-out-1',
        orderId: 'ord-1001',
        tradeId: 'tr-exec-1',
        brokerExecutionId: 'exec-out-1',
        role: 'EXIT',
        side: 'SELL',
        price: 1.105,
        quantity: 1,
        unit: 'LOTS',
        executedAt: '2026-12-31T12:00:00.500000Z',
        quoteBid: 1.105,
        quoteAsk: 1.1051,
        provenance: 'BROKER_CONFIRMED',
      },
    ],
    pendingRemainingQty: 0,
    costs: {
      commission: { status: 'KNOWN', amount: 7, currency: 'USD', source: 'BROKER_ACTUAL' },
      otherFees: { status: 'KNOWN', amount: 1.5, currency: 'USD', source: 'BROKER_ACTUAL' },
      financingSwap: { status: 'KNOWN', amount: 2, currency: 'USD', source: 'BROKER_ACTUAL' },
      spread: {
        status: 'KNOWN',
        bid: 1.0999,
        ask: 1.1,
        spreadPrice: 0.0001,
        spreadCostAmount: 10,
        currency: 'USD',
        includedInFillPrice: true,
        source: 'BROKER_ACTUAL',
      },
      slippage: {
        status: 'KNOWN',
        actualFillPrice: 1.1,
        slippagePrice: 0.00005,
        slippageCostAmount: 5,
        currency: 'USD',
        includedInFillPrice: true,
        source: 'BROKER_ACTUAL',
      },
    },
    ...overrides,
  };
}

describe('Execution, Fill, Cost Honesty & Audit Trail', () => {
  beforeEach(() => {
    mockTrades = [];
    mockExportCSV.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. target touched BEFORE limit entry fills is NOT recorded as a win', () => {
    const res = evaluateOrderAndExitSimulation({
      orderId: 'ord-pre-tp',
      instrument: 'EUR/USD',
      side: 'BUY',
      orderType: 'LIMIT',
      requestedEntry: 1.1,
      stopLoss: 1.098,
      takeProfit: 1.106,
      requestedQuantity: 1,
      quantityUnit: 'LOTS',
      signalCreatedAt: '2026-12-31T10:00:00Z',
      simulateFillsFromQuotes: true,
      quotes: [
        // Price rallies past TP before touching BUY limit entry
        { timestamp: '2026-12-31T10:01:00Z', bid: 1.1065, ask: 1.1066 },
        { timestamp: '2026-12-31T10:02:00Z', bid: 1.107, ask: 1.1071 },
      ],
    });

    expect(res.state).toBe('UNFILLED');
    expect(res.exitReason).toBe('NO_FILL');
    expect(res.filledEntryQuantity).toBe(0);
    expect(res.exitFills).toHaveLength(0);
    expect(res.isBrokerConfirmed).toBe(false);

    // Even if filled AFTER TP was touched earlier, that prior TP touch is NOT counted
    const resFilledLater = evaluateOrderAndExitSimulation({
      orderId: 'ord-pre-tp-later',
      instrument: 'EUR/USD',
      side: 'BUY',
      orderType: 'LIMIT',
      requestedEntry: 1.1,
      stopLoss: 1.098,
      takeProfit: 1.106,
      requestedQuantity: 1,
      quantityUnit: 'LOTS',
      signalCreatedAt: '2026-12-31T10:00:00Z',
      simulateFillsFromQuotes: true,
      quotes: [
        { timestamp: '2026-12-31T10:01:00Z', bid: 1.1065, ask: 1.1066 }, // prior TP touch ignored
        { timestamp: '2026-12-31T10:05:00Z', bid: 1.0999, ask: 1.1 }, // now enters
        { timestamp: '2026-12-31T10:06:00Z', bid: 1.101, ask: 1.1011 }, // still open
      ],
    });
    expect(resFilledLater.state).toBe('OPEN');
    expect(resFilledLater.exitReason).toBe('STILL_OPEN');
    expect(resFilledLater.exitFills).toHaveLength(0);
  });

  it('2. external price touch on limit order without broker execution remains UNVERIFIED', () => {
    const res = evaluateOrderAndExitSimulation({
      orderId: 'ord-unverified',
      instrument: 'EUR/USD',
      side: 'BUY',
      orderType: 'LIMIT',
      requestedEntry: 1.1,
      stopLoss: 1.098,
      takeProfit: 1.106,
      requestedQuantity: 1,
      quantityUnit: 'LOTS',
      signalCreatedAt: '2026-12-31T10:00:00Z',
      simulateFillsFromQuotes: false,
      quotes: [
        { timestamp: '2026-12-31T10:05:00Z', bid: 1.0998, ask: 1.0999 },
        { timestamp: '2026-12-31T10:15:00Z', bid: 1.1065, ask: 1.1066 },
      ],
    });

    expect(res.state).toBe('UNVERIFIED');
    expect(res.provenance).toBe('UNVERIFIED');
    expect(res.isBrokerConfirmed).toBe(false);
    expect(res.filledEntryQuantity).toBe(0);
    expect(res.exitFills).toHaveLength(0);
  });

  it('3. BUY uses ask for entry & bid for exit; SELL uses bid for entry & ask for exit', () => {
    const buySim = evaluateOrderAndExitSimulation({
      orderId: 'ord-buy-side',
      instrument: 'EUR/USD',
      side: 'BUY',
      orderType: 'MARKET',
      requestedEntry: 1.1,
      stopLoss: 1.098,
      takeProfit: 1.105,
      requestedQuantity: 1,
      quantityUnit: 'LOTS',
      signalCreatedAt: '2026-12-31T10:00:00Z',
      simulateFillsFromQuotes: true,
      quotes: [
        { timestamp: '2026-12-31T10:00:01Z', bid: 1.1, ask: 1.1003 },
        // ask hits 1.1051, but bid is only 1.1048 -> must NOT close BUY yet
        { timestamp: '2026-12-31T10:01:00Z', bid: 1.1048, ask: 1.1051 },
        // now bid hits 1.1050 -> BUY exits at bid
        { timestamp: '2026-12-31T10:02:00Z', bid: 1.105, ask: 1.1053 },
      ],
    });
    expect(buySim.entryFills[0].price).toBe(1.1003); // ASK
    expect(buySim.exitFills[0].price).toBe(1.105); // BID
    expect(buySim.exitFills[0].executedAt).toBe('2026-12-31T10:02:00.000000Z');

    const sellSim = evaluateOrderAndExitSimulation({
      orderId: 'ord-sell-side',
      instrument: 'EUR/USD',
      side: 'SELL',
      orderType: 'MARKET',
      requestedEntry: 1.1,
      stopLoss: 1.102,
      takeProfit: 1.095,
      requestedQuantity: 1,
      quantityUnit: 'LOTS',
      signalCreatedAt: '2026-12-31T10:00:00Z',
      simulateFillsFromQuotes: true,
      quotes: [
        { timestamp: '2026-12-31T10:00:01Z', bid: 1.0998, ask: 1.1001 },
        // bid hits 1.0949, but ask is 1.0952 -> must NOT close SELL yet
        { timestamp: '2026-12-31T10:01:00Z', bid: 1.0949, ask: 1.0952 },
        // now ask hits 1.0950 -> SELL exits at ask
        { timestamp: '2026-12-31T10:02:00Z', bid: 1.0947, ask: 1.095 },
      ],
    });
    expect(sellSim.entryFills[0].price).toBe(1.0998); // BID
    expect(sellSim.exitFills[0].price).toBe(1.095); // ASK
    expect(sellSim.exitFills[0].executedAt).toBe('2026-12-31T10:02:00.000000Z');
  });

  it('4. record_updated_at never silently becomes actual close timestamp in CSV or reconciliation', () => {
    const legacyTrade = makeBaseTrade({ status: 'WIN', execution: undefined, tracking: undefined });
    const cls = classifyLegacyTradeRecord(legacyTrade);
    expect(cls.recordUpdatedAt).toBe('2026-12-31T14:55:00.654321Z');
    const recon = reconcileTradePnL(legacyTrade);
    expect(recon.grossPnL.status).toBe('UNKNOWN');
    expect(recon.netPnL.status).toBe('UNKNOWN');

    let capturedCsv = '';
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const originalBlob = globalThis.Blob;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:mock-csv');
    URL.revokeObjectURL = vi.fn();
    globalThis.Blob = class MockBlob {
      constructor(parts: any[]) {
        capturedCsv = parts.join('');
      }
    } as any;

    try {
      exportToCSV([legacyTrade], { costAssumptionTier: 'OFF' });
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
      globalThis.Blob = originalBlob;
    }

    const lines = capturedCsv.split('\n');
    const headers = lines[0].split(',');
    const values = lines[1].split(',');
    const idx = (name: string) => headers.indexOf(name);

    expect(values[idx('Closed_At_UTC')]).toBe('"UNKNOWN"');
    expect(values[idx('Exit_Fill_At_UTC')]).toBe('"UNKNOWN"');
    expect(values[idx('Entry_Fill_At_UTC')]).toBe('"UNKNOWN"');
    expect(values[idx('Record_Updated_At_UTC')]).toBe('"2026-12-31T14:55:00.654321Z"');
    expect(values[idx('Actual_Fees')]).toBe('"UNKNOWN"');
    expect(values[idx('Gross_PnL_Reconciled')]).toBe('"UNKNOWN"');
    expect(values[idx('Net_PnL_Reconciled')]).toBe('"UNKNOWN"');
  });

  it('5. partial fills calculate P&L only on matched filled quantity and track remainder', () => {
    const partialSim = evaluateOrderAndExitSimulation({
      orderId: 'ord-partial',
      instrument: 'EUR/USD',
      side: 'BUY',
      orderType: 'LIMIT',
      requestedEntry: 1.1,
      requestedQuantity: 2.0,
      quantityUnit: 'LOTS',
      signalCreatedAt: '2026-12-31T10:00:00Z',
      brokerConfirmedFills: [
        {
          id: 'p-in-1',
          orderId: 'ord-partial',
          brokerExecutionId: 'exec-p-1',
          role: 'ENTRY',
          side: 'BUY',
          price: 1.1,
          quantity: 0.5,
          unit: 'LOTS',
          executedAt: '2026-12-31T10:02:00Z',
          provenance: 'BROKER_CONFIRMED',
        },
        {
          id: 'p-out-1',
          orderId: 'ord-partial',
          brokerExecutionId: 'exec-p-2',
          role: 'EXIT',
          side: 'SELL',
          price: 1.102,
          quantity: 0.5,
          unit: 'LOTS',
          executedAt: '2026-12-31T10:15:00Z',
          provenance: 'BROKER_CONFIRMED',
        },
      ],
    });

    expect(partialSim.filledEntryQuantity).toBe(0.5);
    expect(partialSim.filledExitQuantity).toBe(0.5);
    expect(partialSim.pendingRemainingQty).toBe(1.5);

    const partialTrade = makeBaseTrade({
      execution: makeConfirmedExecution({
        requestedQuantity: 2.0,
        pendingRemainingQty: 1.5,
        state: 'PARTIALLY_FILLED',
        entryFills: partialSim.entryFills,
        exitFills: partialSim.exitFills,
        costs: {
          ...EMPTY_UNKNOWN_COSTS,
          commission: { status: 'KNOWN', amount: 3.5, currency: 'USD', source: 'BROKER_ACTUAL' },
        },
      }),
    });
    const recon = reconcileTradePnL(partialTrade);
    // 0.0020 * 0.5 lots * 100,000 = $100 gross; minus $3.50 comm = $96.50 net
    expect(recon.matchedClosedQuantity).toBe(0.5);
    expect(recon.pendingQuantity).toBe(1.5);
    expect(recon.grossPnL.value).toBe(100);
    expect(recon.netPnL.value).toBe(96.5);
  });

  it('6 & 7. missing broker fees stay UNKNOWN until an ESTIMATED cost scenario (LOW/BASE/HIGH) is applied', () => {
    const tradeMissingFees = makeBaseTrade({
      execution: makeConfirmedExecution({
        costs: EMPTY_UNKNOWN_COSTS,
        nightsHeld: 1,
      }),
    });

    const actualOnly = reconcileTradePnL(tradeMissingFees, { costAssumptionTier: 'OFF' });
    expect(actualOnly.grossPnL.value).toBe(500);
    expect(actualOnly.actualFees.status).toBe('UNKNOWN');
    expect(actualOnly.actualFees.value).toBeNull();
    expect(actualOnly.netPnL.status).toBe('UNKNOWN');
    expect(actualOnly.netPnL.value).toBeNull();

    const profiles = getDefaultCostProfiles();
    const low = reconcileTradePnL(tradeMissingFees, { costAssumptionTier: 'LOW', costProfiles: profiles });
    const base = reconcileTradePnL(tradeMissingFees, { costAssumptionTier: 'BASE', costProfiles: profiles });
    const high = reconcileTradePnL(tradeMissingFees, { costAssumptionTier: 'HIGH', costProfiles: profiles });

    // Actual fees MUST never be overwritten by estimates
    expect(low.actualFees.status).toBe('UNKNOWN');
    expect(base.actualFees.status).toBe('UNKNOWN');
    expect(high.actualFees.status).toBe('UNKNOWN');

    expect(low.estimatedCosts.status).toBe('ESTIMATED');
    expect(base.estimatedCosts.status).toBe('ESTIMATED');
    expect(high.estimatedCosts.status).toBe('ESTIMATED');
    expect(low.estimatedCosts.value!).toBeLessThanOrEqual(base.estimatedCosts.value!);
    expect(base.estimatedCosts.value!).toBeLessThanOrEqual(high.estimatedCosts.value!);
    expect(high.netPnL.status).toBe('ESTIMATED');
    expect(high.netPnL.label).toContain('ESTIMATED');
    expect(high.netPnL.value!).toBeLessThan(low.netPnL.value!);
  });

  it('8. gross P&L, actual fees, spread/slippage, and net P&L reconcile WITHOUT double-counting', () => {
    const trade = makeBaseTrade({
      execution: makeConfirmedExecution(), // gross=500, comm=7, other=1.5, swap=2, spread=10 (includedInFillPrice), slippage=5 (includedInFillPrice)
    });

    const recon = reconcileTradePnL(trade, { costAssumptionTier: 'OFF' });
    expect(recon.grossPnL.value).toBe(500);
    expect(recon.actualFees.value).toBe(10.5);
    expect(recon.recordedSpreadCost.includedInFillPrice).toBe(true);
    expect(recon.recordedSlippageCost.includedInFillPrice).toBe(true);
    // Spread ($10) & slippage ($5) MUST NOT be subtracted again!
    expect(recon.netPnL.value).toBe(489.5);

    // Even when enabling BASE estimates, spread & slippage already in fill price are NOT double-counted
    const withEstimate = reconcileTradePnL(trade, { costAssumptionTier: 'BASE' });
    expect(withEstimate.estimatedCosts.breakdown?.spread).toBe(0);
    expect(withEstimate.estimatedCosts.breakdown?.slippage).toBe(0);
    expect(withEstimate.estimatedCosts.breakdown?.commission).toBe(0);
  });

  it('9. legacy rows remain intact, flag missing fields, and preserve Test Demo / Scout Auto-Log origin labels', () => {
    const oldRow = makeBaseTrade({
      source: 'SCOUT_TEST',
      execution: undefined,
      pnlUSD: 450,
      realizedR: 2.25,
    });
    const cls = classifyLegacyTradeRecord(oldRow);
    expect(cls.isLegacy).toBe(true);
    expect(cls.provenance).toBe('LEGACY_IMPORT');
    expect(cls.orderState).toBe('UNVERIFIED');
    expect(cls.originLabel).toContain('Test Demo');
    expect(cls.missingFields).toEqual(
      expect.arrayContaining(['brokerOrderId', 'entryFills', 'exitFills', 'filledQuantity', 'commission'])
    );
    // Original record not mutated
    expect(oldRow.pnlUSD).toBe(450);
    expect(oldRow.realizedR).toBe(2.25);

    // Legacy round-trip through tradeMappers stays lossless and doesn't synthesize execution
    const dbRec = tradeToDbRecord(oldRow, 'user-1');
    expect((dbRec as Record<string, unknown>).order_id).toBeUndefined();
    const restored = dbRecordToTrade(dbRec);
    expect(restored.execution).toBeUndefined();
  });

  it('10. timezone parsing, duplicate raw events, AMBIGUOUS same-time SL/TP, FX conversion, rounding, and uniform SIMULATED replay', () => {
    // Timezone offset parsing + invalid calendar rejection
    const parsedPlus = parseUtcIsoStrict('2026-12-31T12:00:00.123456+02:00');
    expect(parsedPlus?.isoMicros).toBe('2026-12-31T10:00:00.123456Z');
    const parsedMinus = parseUtcIsoStrict('2026-12-31T05:00:00.000Z'.replace('Z', '-05:00'));
    expect(parsedMinus?.isoMicros).toBe('2026-12-31T10:00:00.000000Z');
    expect(parseUtcIsoStrict('2026-02-30T10:00:00Z')).toBeNull();
    expect(parseUtcIsoStrict('not-a-timestamp')).toBeNull();

    // Rounding (half away from zero & no -0)
    expect(roundCurrency(1.005, 2)).toBe(1.01);
    expect(Object.is(roundCurrency(-0.0001, 2), 0)).toBe(true);

    // Append-only duplicate raw broker event deduplication
    const ev1: RawBrokerEvent = {
      eventId: 'ev-1',
      dedupeKey: 'brk:exec-1',
      eventType: 'FILL',
      source: 'OANDA',
      ingestedAt: '2026-12-31T10:00:00Z',
      payload: { price: 1.1 },
    };
    const deduped = dedupeRawBrokerEvents([ev1], [ev1, { ...ev1, eventId: 'ev-2', dedupeKey: 'brk:exec-2' }]);
    expect(deduped.events).toHaveLength(2);
    expect(deduped.duplicateCount).toBe(1);
    expect(deduped.addedCount).toBe(1);

    // Append-only audit entries preserve history
    const trail1 = appendAuditEntry([], { tradeId: 'tr-1', action: 'CREATED', reason: 'Initial', actor: 'system' });
    const trail2 = appendAuditEntry(trail1, {
      tradeId: 'tr-1',
      action: 'COST_UPDATED',
      field: 'commission',
      previousValue: 'UNKNOWN',
      newValue: 7,
      reason: 'Broker statement imported',
      actor: 'user',
    });
    expect(trail2).toHaveLength(2);
    expect(trail2[0].action).toBe('CREATED');

    // Same-timestamp SL & TP hit => AMBIGUOUS (never picks favorable outcome)
    const ambig = evaluateOrderAndExitSimulation({
      orderId: 'ord-ambig',
      instrument: 'EUR/USD',
      side: 'BUY',
      orderType: 'MARKET',
      requestedEntry: 1.1,
      stopLoss: 1.102,
      takeProfit: 1.101,
      requestedQuantity: 1,
      quantityUnit: 'LOTS',
      signalCreatedAt: '2026-12-31T10:00:00Z',
      simulateFillsFromQuotes: true,
      timestampResolution: '1m',
      quotes: [
        { timestamp: '2026-12-31T10:00:00Z', bid: 1.0999, ask: 1.1 },
        { timestamp: '2026-12-31T10:01:00Z', bid: 1.1015, ask: 1.1016 }, // satisfies both SL (<=1.102) & TP (>=1.101)
      ],
    });
    expect(ambig.state).toBe('AMBIGUOUS');
    expect(ambig.exitReason).toBe('AMBIGUOUS');

    // FX conversion: JPY quote -> USD account
    const jpyNoFx = makeBaseTrade({
      pair: 'USD/JPY',
      execution: makeConfirmedExecution({
        instrument: 'USD/JPY',
        quoteCurrency: 'JPY',
        accountCurrency: 'USD',
        conversion: undefined,
        entryFills: [
          {
            id: 'jpy-in',
            orderId: 'ord-jpy',
            role: 'ENTRY',
            side: 'BUY',
            price: 150.0,
            quantity: 1,
            unit: 'LOTS',
            executedAt: '2026-12-31T10:00:00Z',
            provenance: 'BROKER_CONFIRMED',
          },
        ],
        exitFills: [
          {
            id: 'jpy-out',
            orderId: 'ord-jpy',
            role: 'EXIT',
            side: 'SELL',
            price: 150.5,
            quantity: 1,
            unit: 'LOTS',
            executedAt: '2026-12-31T11:00:00Z',
            provenance: 'BROKER_CONFIRMED',
          },
        ],
      }),
    });
    expect(reconcileTradePnL(jpyNoFx).grossPnL.status).toBe('UNKNOWN');

    const jpyWithFx = makeBaseTrade({
      pair: 'USD/JPY',
      execution: {
        ...jpyNoFx.execution!,
        conversion: {
          fromCurrency: 'JPY',
          toCurrency: 'USD',
          rate: 1 / 150.5,
          timestamp: '2026-12-31T11:00:00Z',
          source: 'OANDA',
        },
      },
    });
    const jpyRecon = reconcileTradePnL(jpyWithFx);
    expect(jpyRecon.grossPnL.status).toBe('KNOWN');
    expect(jpyRecon.grossPnL.value).toBe(roundCurrency(0.5 * 100000 * (1 / 150.5), 2));

    // Uniform replay quantity forces SIMULATED provenance
    const uniformSim = evaluateOrderAndExitSimulation({
      orderId: 'ord-uniform',
      instrument: 'EUR/USD',
      side: 'BUY',
      orderType: 'MARKET',
      requestedEntry: 1.1,
      requestedQuantity: 3,
      uniformReplayQuantity: 1,
      quantityUnit: 'LOTS',
      signalCreatedAt: '2026-12-31T10:00:00Z',
      simulateFillsFromQuotes: true,
      quotes: [{ timestamp: '2026-12-31T10:00:01Z', bid: 1.0999, ask: 1.1 }],
    });
    expect(uniformSim.provenance).toBe('SIMULATED');
    expect(uniformSim.isSimulated).toBe(true);
    expect(uniformSim.isBrokerConfirmed).toBe(false);
    expect(uniformSim.uniformReplayQuantityUsed).toBe(1);
    expect(uniformSim.filledEntryQuantity).toBe(1);
  });

  it('JournalView displays provenance bar, ESTIMATED cost toggle, and ExecutionBreakdownModal audit dialog', () => {
    const confirmedTrade = makeBaseTrade({
      id: 'tr-conf',
      pair: 'EUR/USD',
      execution: makeConfirmedExecution({
        costs: EMPTY_UNKNOWN_COSTS,
      }),
    });
    const legacyTrade = makeBaseTrade({
      id: 'tr-legacy',
      pair: 'XAU/USD',
      execution: undefined,
    });
    mockTrades = [confirmedTrade, legacyTrade];

    render(<JournalView />);

    expect(screen.getByText(/Broker-Confirmed:\s*1/i)).toBeTruthy();
    expect(screen.getByText(/Unverified \/ Legacy:\s*1/i)).toBeTruthy();

    // Switch journal cost scenario to HIGH -> ESTIMATED badge appears
    fireEvent.click(screen.getByRole('button', { name: 'HIGH' }));
    expect(screen.getAllByText(/ESTIMATED/i).length).toBeGreaterThan(0);

    // Open ExecutionBreakdownModal for the confirmed trade (which has missing broker fees)
    fireEvent.click(
      screen.getByRole('button', { name: /Inspect execution and costs for EUR\/USD/i })
    );
    expect(screen.getByRole('dialog', { name: /Execution and cost audit for EUR\/USD/i })).toBeTruthy();
    expect(
      screen.getByText(/Performance is NOT broker-verified until confirmed execution fills and fee records are attached/i)
    ).toBeTruthy();
    expect(screen.getByText(/Metadata only — NOT an execution or close time/i)).toBeTruthy();
    expect(screen.getAllByText(/UNKNOWN/i).length).toBeGreaterThan(0);

    // Close modal with Escape
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
