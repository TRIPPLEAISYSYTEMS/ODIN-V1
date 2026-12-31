// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import {
  formatTimestampMicros,
  normalizeIsoMicros,
  nowMicros,
  nowMicrosIso,
  resolveRecordMicros,
  formatTimeUtcMicros,
  toEpochMicrosString,
} from '../timestamps';
import { buildSafeExportPayload, exportToCSV, validateAndParseImportData } from '../importExport';
import { exportBacktestTradesToCsv } from '../backtest/runExport';
import {
  tradeToDbRecord,
  dbRecordToTrade,
  accountToDbRecord,
  dbRecordToAccount,
  strategyToDbRecord,
  dbRecordToStrategy,
} from '../tradeMappers';
import { createInitialTrackingState, finalizeTrackingOnClose } from '../tradeTracker';
import { ScoutJournalTab } from '../../components/scout/ScoutJournalTab';
import { computeScoutTestDemoSummary } from '../scout/scoutAutoLog';
import { TradingProvider } from '../../context/TradingContext';
import type { CustomStrategy, Trade, TradingAccount } from '../../types/trade';

const MICRO_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

function makeSampleTrade(overrides: Partial<Trade> = {}): Trade {
  return {
    id: 'tr-micro-1',
    accountId: 'acc-scout-lab',
    isBacktest: false,
    source: 'SCOUT_TEST',
    date: '2026-12-30',
    timeUTC: '08:15',
    session: 'London Kill Zone',
    pair: 'EUR/USD',
    direction: 'BUY',
    htfBias: 'Bullish',
    zone: 'Discount',
    poiType: 'Order Block',
    timeframeLTF: '5m',
    timeframeMTF: '15m',
    timeframeHTF: '4h',
    entryPrice: 1.085,
    stopLossPrice: 1.083,
    takeProfitPrice: 1.089,
    riskPercentage: 1,
    accountEquity: 50000,
    riskAmountUSD: 500,
    projectedRR: 2,
    status: 'OPEN',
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
    ruleComplianceScore: 10,
    screenshots: [],
    mindset: 'Calm & Objective',
    notes: 'Microsecond test trade',
    createdAt: 1767111300123,
    updatedAt: 1767111305456,
    createdAtMicros: '2025-12-30T16:15:00.123456Z',
    updatedAtMicros: '2025-12-30T16:15:05.456789Z',
    ...overrides,
  };
}

describe('Microsecond-precision UTC ISO-8601 timestamps in CSVs and records', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('formats, normalizes, and captures microsecond UTC ISO timestamps accurately', () => {
    expect(formatTimestampMicros(1760515200123)).toBe('2025-10-15T08:00:00.123000Z');
    expect(formatTimestampMicros(1760515200123.456)).toBe('2025-10-15T08:00:00.123456Z');
    expect(formatTimestampMicros(1760515200999, 1001)).toBe('2025-10-15T08:00:01.000001Z');
    expect(formatTimestampMicros(Number.NaN)).toBe('');

    expect(normalizeIsoMicros('2026-12-30T16:04:07.123456Z')).toBe('2026-12-30T16:04:07.123456Z');
    expect(normalizeIsoMicros('2026-12-30T16:04:07.987654+00:00')).toBe('2026-12-30T16:04:07.987654Z');
    expect(normalizeIsoMicros('2026-12-30T18:04:07.222333+02:00')).toBe('2026-12-30T16:04:07.222333Z');
    expect(normalizeIsoMicros('2026-12-30T16:04:07.5Z')).toBe('2026-12-30T16:04:07.500000Z');
    expect(normalizeIsoMicros('2026-12-30T16:04:07Z')).toBe('2026-12-30T16:04:07.000000Z');

    const captured = nowMicros();
    expect(captured.isoMicros).toMatch(MICRO_ISO_RE);
    expect(nowMicrosIso()).toMatch(MICRO_ISO_RE);

    expect(resolveRecordMicros('2026-12-30T16:04:07.654321Z', 1000)).toBe('2026-12-30T16:04:07.654321Z');
    expect(resolveRecordMicros(undefined, 1760515200123)).toBe('2025-10-15T08:00:00.123000Z');
    expect(formatTimeUtcMicros('2026-12-30T16:04:07.654321Z')).toBe('16:04:07.654321');
    expect(toEpochMicrosString('1970-01-01T00:00:02.123456Z')).toBe('2123456');
  });

  it('exports microsecond UTC timestamps in journal CSV, backtest CSV, and JSON backups', async () => {
    const capturedBlobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((obj: Blob | MediaSource) => {
      if (obj instanceof Blob) capturedBlobs.push(obj);
      return 'blob:micro-csv';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const trade = makeSampleTrade({
      status: 'WIN',
      exitPrice: 1.089,
      realizedR: 2,
      pnlUSD: 1000,
      tracking: {
        initialStopLossPrice: 1.083,
        openedAt: 1767111300123,
        openedAtMicros: '2025-12-30T16:15:00.123456Z',
        closedAt: 1767111600987,
        closedAtMicros: '2025-12-30T16:20:00.987654Z',
        milestones: [],
      },
    });

    exportToCSV([trade]);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    const csvText = await capturedBlobs[0].text();
    expect(csvText).toContain('Timestamp_UTC_Micros,UpdatedAt_Micros,ClosedAt_Micros');
    expect(csvText).toContain('"2025-12-30T16:15:00.123456Z"');
    expect(csvText).toContain('"2025-12-30T16:15:05.456789Z"');
    expect(csvText).toContain('"2025-12-30T16:20:00.987654Z"');

    const backtestCsv = exportBacktestTradesToCsv([
      {
        id: 'bt-1',
        positionId: 'bt-1',
        symbol: 'EUR/USD',
        direction: 'BUY',
        entryTime: 1760515200123.456,
        exitTime: 1760515500789.321,
        entryPrice: 1.085,
        exitPrice: 1.087,
        initialStopPrice: 1.084,
        stopLossPrice: 1.084,
        takeProfitPrice: 1.087,
        lots: 1,
        riskUSD: 100,
        grossPnlUSD: 200,
        costsUSD: 5,
        netPnlUSD: 195,
        realizedR: 1.95,
        maeR: 0.1,
        mfeR: 2,
        barsHeld: 2,
        exitReason: 'TAKE_PROFIT',
        sameBarAmbiguity: false,
        ruleTriggers: ['FVG'],
      },
    ]);
    expect(backtestCsv).toContain('2025-10-15T08:00:00.123456Z');
    expect(backtestCsv).toContain('2025-10-15T08:05:00.789321Z');

    const backup = buildSafeExportPayload({ trades: [trade], accounts: [], strategies: [] });
    expect(backup.exportedAt).toMatch(MICRO_ISO_RE);
    const parsed = validateAndParseImportData(JSON.stringify(backup));
    expect(parsed.validTrades[0].createdAtMicros).toBe('2025-12-30T16:15:00.123456Z');
    expect(parsed.validTrades[0].updatedAtMicros).toBe('2025-12-30T16:15:05.456789Z');
  });

  it('preserves exact microsecond digits across DB mappers and trade lifecycle tracking', () => {
    const trade = makeSampleTrade();
    const tradeRow = tradeToDbRecord(trade, 'user-1');
    expect(tradeRow.created_at).toBe('2025-12-30T16:15:00.123456Z');
    expect(tradeRow.updated_at).toBe('2025-12-30T16:15:05.456789Z');
    const restoredTrade = dbRecordToTrade(tradeRow);
    expect(restoredTrade.createdAtMicros).toBe('2025-12-30T16:15:00.123456Z');
    expect(restoredTrade.updatedAtMicros).toBe('2025-12-30T16:15:05.456789Z');

    const account: TradingAccount = {
      id: 'acc-1',
      name: 'Main Live',
      type: 'LIVE',
      initialBalance: 10000,
      currentBalance: 10000,
      currency: 'USD',
      transactions: [],
      createdAt: 1767111300123,
      updatedAt: 1767111305456,
      createdAtMicros: '2025-12-30T16:15:00.111222Z',
      updatedAtMicros: '2025-12-30T16:15:05.333444Z',
    };
    const accRow = accountToDbRecord(account, 'user-1');
    expect(accRow.created_at).toBe('2025-12-30T16:15:00.111222Z');
    expect(dbRecordToAccount(accRow).updatedAtMicros).toBe('2025-12-30T16:15:05.333444Z');

    const strategy: CustomStrategy = {
      id: 'strat-1',
      name: 'ICT Core',
      category: 'ICT / SMC',
      description: 'Test',
      preferredTimeframes: ['5m'],
      minTargetRR: 2,
      rules: [],
      createdAt: 1767111300123,
      updatedAt: 1767111305456,
      createdAtMicros: '2025-12-30T16:15:00.555666Z',
      updatedAtMicros: '2025-12-30T16:15:05.777888Z',
    };
    const stratRow = strategyToDbRecord(strategy, 'user-1');
    expect(stratRow.created_at).toBe('2025-12-30T16:15:00.555666Z');
    expect(dbRecordToStrategy(stratRow).updatedAtMicros).toBe('2025-12-30T16:15:05.777888Z');

    const opened = createInitialTrackingState(trade, 1767111300123, '2025-12-30T16:15:00.123456Z');
    expect(opened.openedAtMicros).toBe('2025-12-30T16:15:00.123456Z');
    const closed = finalizeTrackingOnClose(
      { ...trade, tracking: opened },
      {
        outcome: 'WIN',
        exitPrice: 1.089,
        realizedR: 2,
        nowMs: 1767111600987,
        closedAtMicros: '2025-12-30T16:20:00.987654Z',
      }
    );
    expect(closed.closedAtMicros).toBe('2025-12-30T16:20:00.987654Z');
  });

  it('exports and displays microsecond UTC timestamps in ScoutJournalTab', async () => {
    const capturedBlobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((obj: Blob | MediaSource) => {
      if (obj instanceof Blob) capturedBlobs.push(obj);
      return 'blob:scout-micro-csv';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const labTrade = makeSampleTrade({
      createdAtMicros: '2025-12-30T16:15:00.123456Z',
      updatedAtMicros: '2025-12-30T16:15:05.654321Z',
    });

    const labAccount: TradingAccount = {
      id: 'acc-scout-lab',
      name: 'Scout Research Lab (Test Demo)',
      type: 'DEMO',
      initialBalance: 50000,
      currentBalance: 50000,
      currency: 'USD',
      transactions: [],
      createdAt: 1767111300123,
      updatedAt: 1767111300123,
    };
    const summary = computeScoutTestDemoSummary([labTrade], [labAccount]);

    render(
      <TradingProvider>
        <ScoutJournalTab
          trades={[labTrade]}
          strategies={[]}
          labAccountId="acc-scout-lab"
          summary={summary}
          autoLogAllEnabled={false}
          onToggleAutoLogAll={vi.fn()}
          onEditTrade={vi.fn()}
          onDeleteTrade={vi.fn()}
          onAutoLogOutcome={vi.fn()}
        />
      </TradingProvider>
    );

    expect(screen.getByText(/16:15:00\.123456 UTC/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Export Lab CSV/i }));
    const csvText = await capturedBlobs[0].text();
    expect(csvText).toContain('TimestampUTC_Micros,Date,TimeUTC,UpdatedAt_Micros,ClosedAt_Micros');
    expect(csvText).toContain('2025-12-30T16:15:00.123456Z');
    expect(csvText).toContain('2025-12-30T16:15:05.654321Z');
  });
});
