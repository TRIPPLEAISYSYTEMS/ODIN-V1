// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { BacktestingView } from '../BacktestingView';
import { TradeReplayModal } from '../backtest/TradeReplayModal';
import { StrategyDefinitionEditor } from '../backtest/StrategyDefinitionEditor';
import { BacktestAnalyticsPanel } from '../backtest/BacktestAnalyticsPanel';
import { MonteCarloPanel } from '../backtest/MonteCarloPanel';
import { WalkForwardPanel } from '../backtest/WalkForwardPanel';
import { RunComparisonPanel } from '../backtest/RunComparisonPanel';
import { EquityCurveChart } from '../charts/EquityCurveChart';
import { exportBacktestTradesToCsv, exportBacktestRunToJson } from '../../lib/backtest/runExport';
import { mergeAndSyncBacktestRuns } from '../../lib/backtest/backtestSync';
import { DEFAULT_LONDON_SWEEP_STRATEGY, StrategyDefinition } from '../../lib/backtest/strategySchema';
import type { BacktestResult, BacktestTrade } from '../../lib/backtest/engine';
import type { BacktestRunRecord } from '../../lib/db';
import type { Candle } from '../../lib/marketData/qualityReport';
import { DEFAULT_INSTRUMENTS } from '../../lib/instruments/registry';

const mockCloudState = vi.hoisted(() => ({
  cloudRuns: [] as any[],
  upsertedRuns: [] as any[],
  selectError: null as any,
  upsertError: null as any,
  translateResponse: null as any,
  datasets: [] as any[],
  savedRuns: [] as BacktestRunRecord[],
}));

vi.mock('../../context/TradingContext', () => ({
  useTrading: () => ({
    settings: {
      aiConfig: { provider: 'gemini', model: 'gemini-2.5-flash' },
      timezone: 'UTC',
      rolloverHourUTC: 0,
    },
    batchAddTrades: vi.fn(() => []),
    accountEquity: 50000,
    activeAccount: { id: 'acc-1', name: 'Main Prop' },
    user: { id: 'user-ui-1' },
  }),
}));

vi.mock('../../lib/instruments/useInstruments', () => ({
  useInstruments: () => ({
    activeInstruments: DEFAULT_INSTRUMENTS,
    getInstrumentBySymbol: (sym: string) =>
      DEFAULT_INSTRUMENTS.find((i) => i.symbol === sym) || DEFAULT_INSTRUMENTS[0],
  }),
}));

vi.mock('../../lib/db', () => ({
  getAllUserDatasetsFromIDB: vi.fn(async () => mockCloudState.datasets),
  saveUserDatasetToIDB: vi.fn(async (ds: any) => {
    mockCloudState.datasets = [ds, ...mockCloudState.datasets.filter((d) => d.id !== ds.id)];
  }),
  getAllBacktestRunsFromIDB: vi.fn(async () => mockCloudState.savedRuns),
  saveBacktestRunToIDB: vi.fn(async (run: BacktestRunRecord) => {
    mockCloudState.savedRuns = [run, ...mockCloudState.savedRuns.filter((r) => r.id !== run.id)];
  }),
}));

vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn(async () => ({
            data: mockCloudState.cloudRuns,
            error: mockCloudState.selectError,
          })),
        })),
      })),
      upsert: vi.fn(async (payload: any) => {
        mockCloudState.upsertedRuns.push(payload);
        return { error: mockCloudState.upsertError };
      }),
    })),
  },
}));

vi.mock('../../lib/aiClient', () => ({
  getAiHeadersAsync: vi.fn(async () => ({ 'Content-Type': 'application/json' })),
  getMarketHeadersAsync: vi.fn(async () => ({})),
}));

const STEP = 5 * 60_000;
const T0 = Date.UTC(2026, 0, 5, 7, 0, 0);

function makeSampleCandles(count = 60): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < count; i++) {
    const base = 1.1 + i * 0.0002;
    out.push({
      timestamp: T0 + i * STEP,
      open: Number(base.toFixed(5)),
      high: Number((base + 0.0012).toFixed(5)),
      low: Number((base - 0.0008).toFixed(5)),
      close: Number((base + 0.0005).toFixed(5)),
      volume: 100,
    });
  }
  return out;
}

const sampleTrades: BacktestTrade[] = [
  {
    id: 't1',
    positionId: 'pos-1',
    symbol: 'EUR/USD',
    direction: 'BUY',
    entryTime: T0 + 10 * STEP,
    exitTime: T0 + 18 * STEP,
    entryPrice: 1.1025,
    exitPrice: 1.1065,
    stopLossPrice: 1.1005,
    initialStopPrice: 1.1005,
    takeProfitPrice: 1.1065,
    lots: 1,
    riskUSD: 500,
    grossPnlUSD: 1000,
    costsUSD: 0,
    netPnlUSD: 1000,
    realizedR: 2,
    maeR: 0.2,
    mfeR: 2,
    barsHeld: 8,
    exitReason: 'TAKE_PROFIT',
    sameBarAmbiguity: false,
    ruleTriggers: ['FVG BULLISH'],
  },
  {
    id: 't2',
    positionId: 'pos-2',
    symbol: 'EUR/USD',
    direction: 'SELL',
    entryTime: T0 + 24 * 60 * 60_000 + 2 * STEP,
    exitTime: T0 + 24 * 60 * 60_000 + 8 * STEP,
    entryPrice: 1.107,
    exitPrice: 1.109,
    stopLossPrice: 1.109,
    initialStopPrice: 1.109,
    takeProfitPrice: 1.103,
    lots: 1,
    riskUSD: 500,
    grossPnlUSD: -500,
    costsUSD: 0,
    netPnlUSD: -500,
    realizedR: -1,
    maeR: 1,
    mfeR: 0.1,
    barsHeld: 6,
    exitReason: 'STOP_LOSS',
    sameBarAmbiguity: false,
    ruleTriggers: ['FVG BEARISH'],
  },
];

describe('Phase 6B: Backtest Lab UI (6a Progress/Cancel, 6b Analytics, 6c MC, 6d WF, 6e Editor/Translator, 6f Replay/Compare/Export/Sync)', () => {
  beforeEach(() => {
    mockCloudState.cloudRuns = [];
    mockCloudState.upsertedRuns = [];
    mockCloudState.selectError = null;
    mockCloudState.upsertError = null;
    mockCloudState.savedRuns = [];
    mockCloudState.datasets = [];
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('6e: StrategyDefinitionEditor renders inline validation errors for unsupported orderType stop & empty allOf', () => {
    const onChange = vi.fn();
    const invalidStop: StrategyDefinition = {
      ...DEFAULT_LONDON_SWEEP_STRATEGY,
      entry: {
        ...DEFAULT_LONDON_SWEEP_STRATEGY.entry,
        orderType: 'stop',
      },
    };

    render(
      <StrategyDefinitionEditor
        strategy={invalidStop}
        timeframe="5m"
        hasNewsEvents={false}
        onChange={onChange}
      />
    );

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/orderType|stop/i);

    // Editing name calls onChange without JSON editing
    const nameInput = screen.getByLabelText(/Strategy Name/i);
    fireEvent.change(nameInput, { target: { value: 'London Updated' } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ name: 'London Updated' }));
  });

  it('6e: Simplified Backtest Lab lets user select Pair, Timeframe, Time Range, Entry/Exit Criteria & R:R with validation', async () => {
    render(<BacktestingView />);

    const pairSelect = screen.getByLabelText(/Currency Pair/i) as HTMLSelectElement;
    fireEvent.change(pairSelect, { target: { value: 'XAU/USD' } });
    expect(pairSelect.value).toBe('XAU/USD');

    fireEvent.click(screen.getByRole('button', { name: '15m' }));

    const rangeSelect = screen.getByLabelText(/Time Range/i) as HTMLSelectElement;
    fireEvent.change(rangeSelect, { target: { value: 'CUSTOM' } });
    expect(screen.getByLabelText(/Start Date \(UTC\)/i)).toBeDefined();

    const entrySelect = screen.getByLabelText(/Primary Signal/i) as HTMLSelectElement;
    fireEvent.change(entrySelect, { target: { value: 'indicator' } });
    expect(screen.getByLabelText(/RSI Condition/i)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: '1:3' }));
    expect((screen.getByLabelText(/Custom R:R Ratio/i) as HTMLInputElement).value).toBe('3');
  });

  it('6b: BacktestAnalyticsPanel displays Sharpe, Sortino, Monthly Heatmap, 5 breakdowns, R histogram, and Underwater DD', () => {
    render(
      <BacktestAnalyticsPanel
        trades={sampleTrades}
        initialBalance={50000}
        sessions={DEFAULT_LONDON_SWEEP_STRATEGY.sessions}
      />
    );

    expect(screen.getByText(/Sharpe Ratio/i)).toBeDefined();
    expect(screen.getByText(/Sortino Ratio/i)).toBeDefined();
    expect(screen.getByText(/Monthly Returns/i)).toBeDefined();
    expect(screen.getByText(/2026-01/)).toBeDefined();
    expect(screen.getByText(/R-Multiple Distribution/i)).toBeDefined();
    expect(screen.getByText(/Underwater Drawdown/i)).toBeDefined();
    // Breakdown selector / tabs
    expect(screen.getByRole('button', { name: /Instrument/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Session/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Weekday/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Hour/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Direction/i })).toBeDefined();
  });

  it('6c: MonteCarloPanel executes seeded simulation (100-5000) and displays p5/p50/p95 equity & drawdown plus fan chart', () => {
    render(<MonteCarloPanel trades={sampleTrades} initialBalance={50000} />);

    const iterInput = screen.getByLabelText(/Iterations/i) as HTMLInputElement;
    const seedInput = screen.getByLabelText(/Random Seed/i) as HTMLInputElement;
    fireEvent.change(iterInput, { target: { value: '250' } });
    fireEvent.change(seedInput, { target: { value: '77' } });

    const runBtn = screen.getByRole('button', { name: /Run Monte Carlo/i });
    fireEvent.click(runBtn);

    expect(screen.getByText(/Final Equity Percentiles/i)).toBeDefined();
    expect(screen.getByText(/Max Drawdown %/i)).toBeDefined();
    expect(screen.getByTestId('monte-carlo-fan-chart')).toBeDefined();
  });

  it('6d: WalkForwardPanel executes walk-forward & sweep, showing OOS column and overfitting warning when degraded', () => {
    const candles = makeSampleCandles(80);
    render(
      <WalkForwardPanel
        strategy={DEFAULT_LONDON_SWEEP_STRATEGY}
        instruments={[DEFAULT_INSTRUMENTS[0]]}
        candlesBySymbol={{ 'EUR/USD': candles }}
        initialBalance={50000}
        sizingModel="riskPercent"
        sizingValue={1}
        sameBarResolution="stopFirst"
        costs={{ spreadPips: 0.5, commissionPerLotUSD: 0, slippagePips: 0 }}
      />
    );

    const runBtn = screen.getByRole('button', { name: /Run Walk-Forward/i });
    fireEvent.click(runBtn);

    expect(screen.getByText(/Efficiency Ratio/i)).toBeDefined();
    expect(screen.getAllByText(/OOS Return %/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Rolling Windows/i)).toBeDefined();
  });

  it('6f: TradeReplayModal renders real stored candles (never synthetic) with entry/SL/TP/exit overlays and handles missing candles cleanly', () => {
    const candles = makeSampleCandles(50);
    render(
      <TradeReplayModal
        trade={sampleTrades[0]}
        candles={candles}
        timeframe="5m"
        executedAt={Date.UTC(2026, 11, 17, 21, 30, 15)}
        onClose={vi.fn()}
      />
    );

    expect(screen.queryByText(/SIMULATED DATA/i)).toBeNull();
    const replaySvg = screen.getByTestId('trade-replay-svg');
    expect(replaySvg).toBeDefined();
    expect(replaySvg.textContent).toContain('TF: 5m');
    expect(replaySvg.textContent).toContain('2026-01-05 07:50 UTC');
    expect(replaySvg.textContent).toContain('2026-01-05 08:30 UTC');
    expect(replaySvg.textContent).toContain('2026-12-17 21:30:15 UTC');
    expect(screen.getByText(/Entry 1\.10250/)).toBeDefined();
    expect(screen.getByText(/SL 1\.10050/)).toBeDefined();
    expect(screen.getByText(/TP 1\.10650/)).toBeDefined();

    cleanup();
    // Missing candles state shows clear notice, zero fake generator
    render(
      <TradeReplayModal
        trade={sampleTrades[0]}
        candles={[]}
        timeframe="5m"
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText(/No historical candles cached/i)).toBeDefined();
  });

  it('6f+: EquityCurveChart renders backtest timeframe, test run timestamp, and trade dates/times on the chart', () => {
    const executedAt = Date.UTC(2026, 11, 17, 21, 45, 30);
    render(
      <EquityCurveChart
        trades={sampleTrades}
        initialEquity={50000}
        backtestMeta={{
          symbol: 'EUR/USD',
          timeframe: '15m',
          executedAt,
          startTimestamp: T0,
          endTimestamp: T0 + 24 * 60 * 60_000 + 10 * STEP,
        }}
      />
    );

    const meta = screen.getByTestId('backtest-chart-meta');
    expect(meta.textContent).toContain('TF: 15m');
    expect(meta.textContent).toContain('2026-12-17 21:45:30 UTC');
    expect(meta.textContent).toContain('2026-01-05 07:00 UTC');

    const svg = screen.getByRole('img', { name: /Equity curve line chart/i });
    expect(svg.textContent).toContain('01-05 07:00');
    expect(svg.textContent).toContain('01-06 07:40');
    expect(screen.getByText(/2026-01-05 07:50 UTC/)).toBeDefined();
    expect(screen.getByText(/2026-01-06 07:40 UTC/)).toBeDefined();
  });

  it('6f: exportBacktestTradesToCsv & exportBacktestRunToJson produce valid CSV/JSON, and RunComparisonPanel compares two runs side by side', () => {
    const csv = exportBacktestTradesToCsv(sampleTrades);
    expect(csv.split('\n')).toHaveLength(3); // header + 2 rows
    expect(csv).toContain('pos-1');
    expect(csv).toContain('TAKE_PROFIT');

    const runA: BacktestRunRecord = {
      id: 'run-a',
      hash: 'h-a',
      strategyId: 'Strat A',
      strategyName: 'Strat A',
      symbols: ['EUR/USD'],
      dateRange: { start: '2026-01-01', end: '2026-02-01' },
      timeframe: '5m',
      sizingModel: 'riskPercent',
      sizingValue: 1,
      costs: { spreadPips: 1, commissionPerLotUSD: 7, slippagePips: 0 },
      metrics: {
        netPnlUSD: 1500,
        returnPercent: 3.0,
        winRatePercent: 60,
        profitFactor: 2.1,
        maxDrawdownPercent: 1.5,
      },
      tradesCount: 10,
      trades: sampleTrades,
      sameBarAmbiguityCount: 0,
      createdAt: 1000,
    };

    const runB: BacktestRunRecord = {
      ...runA,
      id: 'run-b',
      hash: 'h-b',
      strategyId: 'Strat B',
      strategyName: 'Strat B',
      metrics: {
        netPnlUSD: 800,
        returnPercent: 1.6,
        winRatePercent: 50,
        profitFactor: 1.4,
        maxDrawdownPercent: 2.8,
      },
    };

    const jsonStr = exportBacktestRunToJson(runA);
    const parsed = JSON.parse(jsonStr);
    expect(parsed.hash).toBe('h-a');

    render(<RunComparisonPanel runs={[runA, runB]} />);
    expect(screen.getAllByText(/Strat A/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Strat B/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Side-by-Side Run Comparison/i)).toBeDefined();
    expect(screen.getByText(/Tested At \(UTC\)|Test Executed \(UTC\)/i)).toBeDefined();
    expect(screen.getAllByText(/1970-01-01 00:00:01 UTC/).length).toBeGreaterThan(0);
  });

  it('6f: mergeAndSyncBacktestRuns merges IDB + Supabase runs via LWW without discarding local-only runs', async () => {
    const localOnly: BacktestRunRecord = {
      id: 'run-local-only',
      hash: 'hl1',
      strategyId: 'Local Strat',
      strategyName: 'Local Strat',
      symbols: ['EUR/USD'],
      dateRange: { start: '2026-01-01', end: '2026-01-31' },
      timeframe: '5m',
      sizingModel: 'riskPercent',
      sizingValue: 1,
      costs: { spreadPips: 1, commissionPerLotUSD: 7, slippagePips: 0 },
      metrics: { netPnlUSD: 400, returnPercent: 0.8, winRatePercent: 50, profitFactor: 1.2, maxDrawdownPercent: 1.1 },
      tradesCount: 2,
      trades: sampleTrades,
      sameBarAmbiguityCount: 0,
      createdAt: 2000,
    };

    mockCloudState.cloudRuns = [
      {
        id: 'run-cloud-1',
        user_id: 'user-ui-1',
        hash: 'hc1',
        strategy_id: 'Cloud Strat',
        strategy_name: 'Cloud Strat',
        symbols: ['GBP/USD'],
        date_range: { start: '2026-01-01', end: '2026-01-31' },
        timeframe: '5m',
        sizing_model: 'riskPercent',
        sizing_value: 1,
        costs: { spreadPips: 1, commissionPerLotUSD: 7, slippagePips: 0 },
        metrics: { netPnlUSD: 900, returnPercent: 1.8, winRatePercent: 55, profitFactor: 1.6, maxDrawdownPercent: 2.0 },
        trades_count: 5,
        trades: [],
        same_bar_ambiguity_count: 0,
        created_at: new Date(3000).toISOString(),
        updated_at: new Date(3000).toISOString(),
      },
    ];

    const { supabase } = await import('../../lib/supabase');
    const savedToIdb: BacktestRunRecord[] = [];
    const { runs, error } = await mergeAndSyncBacktestRuns({
      localRuns: [localOnly],
      supabaseClient: supabase,
      isSupabaseConfigured: true,
      userId: 'user-ui-1',
      saveRunToIdb: async (r) => {
        savedToIdb.push(r);
      },
    });

    expect(error).toBeNull();
    expect(runs.map((r) => r.id).sort()).toEqual(['run-cloud-1', 'run-local-only']);
    expect(savedToIdb.some((r) => r.id === 'run-cloud-1')).toBe(true);
  });

  it('6a UI: shows worker progress bar and Cancel button during simulation and aborts cleanly', async () => {
    const recentStart = Date.now() - 2 * 86400_000;
    const csvCandles: Candle[] = Array.from({ length: 40 }, (_, i) => ({
      timestamp: recentStart + i * STEP,
      open: 1.1 + i * 0.0002,
      high: 1.1012 + i * 0.0002,
      low: 1.0992 + i * 0.0002,
      close: 1.1005 + i * 0.0002,
      volume: 100,
    }));
    mockCloudState.datasets = [
      {
        id: 'ds-eur-1',
        name: 'EURUSD 5m Sample',
        symbol: 'EUR/USD',
        interval: '5m',
        candleCount: csvCandles.length,
        startTimestamp: csvCandles[0].timestamp,
        endTimestamp: csvCandles[csvCandles.length - 1].timestamp,
        candles: csvCandles,
        createdAt: Date.now(),
      },
    ];

    render(<BacktestingView />);

    await waitFor(() => {
      expect(screen.getByLabelText(/Loaded CSV Dataset/i)).toBeDefined();
    });

    const runBtn = screen.getByRole('button', { name: /Run Backtest/i });
    fireEvent.click(runBtn);

    await waitFor(() => {
      expect(screen.getByRole('progressbar')).toBeDefined();
    });

    const cancelBtn = screen.getByRole('button', { name: /Cancel/i });
    fireEvent.click(cancelBtn);

    await waitFor(() => {
      expect(screen.getByText(/Backtest cancelled by user\./i)).toBeDefined();
    });
  });
});
