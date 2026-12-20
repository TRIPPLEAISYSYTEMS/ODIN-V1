import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useTrading } from '../context/TradingContext';
import { useInstruments } from '../lib/instruments/useInstruments';
import { PairManager } from './PairManager';
import { StrategyDefinition } from '../lib/backtest/strategySchema';
import { validateStrictStrategy } from '../lib/backtest/validateStrictStrategy';
import {
  getRequiredConversionPair,
  BacktestCancelledError,
  BacktestResult,
  BacktestTrade,
} from '../lib/backtest/engine';
import {
  runBacktestWithWorkerProtocol,
  BacktestProgressInfo,
  BacktestWorkerHandle,
} from '../lib/backtest/workerClient';
import { formatUtcDateTime, formatLocalDateTime } from '../lib/backtest/formatters';
import { buildJournalTrades } from '../lib/backtest/journalExport';
import { exportBacktestTradesToCsv, exportBacktestRunToJson, downloadTextFile } from '../lib/backtest/runExport';
import { Candle, DataQualityReport, generateDataQualityReport } from '../lib/marketData/qualityReport';
import { parseCandleCsv } from '../lib/marketData/csvImporter';
import { fetchCandlesWithClientCache } from '../lib/marketData/cache';
import {
  getAllUserDatasetsFromIDB,
  saveUserDatasetToIDB,
  UserDataset,
  getAllBacktestRunsFromIDB,
  saveBacktestRunToIDB,
  BacktestRunRecord,
} from '../lib/db';
import { requestMarketCandles } from '../lib/marketData/clientMarketRouter';
import { EquityCurveChart } from './charts/EquityCurveChart';
import { TradeReplayModal } from './backtest/TradeReplayModal';
import { BacktestAnalyticsPanel } from './backtest/BacktestAnalyticsPanel';
import { MonteCarloPanel } from './backtest/MonteCarloPanel';
import { WalkForwardPanel } from './backtest/WalkForwardPanel';
import { RunComparisonPanel } from './backtest/RunComparisonPanel';
import { buildTradeChartFocus } from '../lib/charting/tradeMarkups';
import type { Timeframe } from '../types/trade';
import {
  Play,
  RotateCw,
  Upload,
  Download,
  Eye,
  XCircle,
  AlertTriangle,
  CheckCircle2,
  SlidersHorizontal,
  FileSpreadsheet,
  Settings,
  CandlestickChart,
} from 'lucide-react';

type EntryTriggerType =
  | 'fairValueGap'
  | 'liquiditySweep'
  | 'marketStructureShift'
  | 'orderBlock'
  | 'indicator';

type SessionPreset = 'ALL' | 'LONDON' | 'NEWYORK' | 'ASIAN';
type DateWindowPreset = 'ALL' | '3M' | '1Y' | '3Y' | 'CUSTOM';
type StopLossMode = 'atr' | 'pips' | 'structure';
type TakeProfitMode = 'rMultiple' | 'pips';

const TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h'] as const;

const TF_SECONDS_MAP: Record<string, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
};

const TF_LABEL_MAP: Record<string, string> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '1h': '1h',
  '4h': '4h',
};

function generateSampleCsvForPair(symbol: string, interval: string): string {
  const upper = symbol.toUpperCase();
  const isMetalXau = upper.includes('XAU');
  const isMetalXag = upper.includes('XAG');
  const isJpy = upper.includes('JPY');

  let basePrice = 1.092;
  let impulseDelta = 0.0012;
  let calmDelta = 0.00018;
  let wick = 0.00025;
  let decimals = 5;

  if (isMetalXau) {
    basePrice = 2640.0;
    impulseDelta = 4.2;
    calmDelta = 0.55;
    wick = 1.1;
    decimals = 2;
  } else if (isMetalXag) {
    basePrice = 31.2;
    impulseDelta = 0.095;
    calmDelta = 0.015;
    wick = 0.025;
    decimals = 3;
  } else if (isJpy) {
    basePrice = 152.4;
    impulseDelta = 0.14;
    calmDelta = 0.02;
    wick = 0.035;
    decimals = 3;
  }

  const stepSec = TF_SECONDS_MAP[interval] || 300;
  const barCount = 320;
  const now = new Date();
  const endMidnightMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const startMs = endMidnightMs - barCount * stepSec * 1000;

  const lines = ['timestamp,open,high,low,close,volume'];
  let price = basePrice;

  for (let i = 0; i < barCount; i++) {
    const ts = startMs + i * stepSec * 1000;
    const d = new Date(ts);
    const mod = i % 64;

    let delta = 0;
    let wickUp = wick;
    let wickDown = wick;

    if (mod < 16) {
      delta = Math.sin(i * 0.65) * calmDelta;
    } else if (mod === 16) {
      delta = -impulseDelta * 0.7;
      wickDown = wick * 2.2;
    } else if (mod >= 17 && mod <= 21) {
      delta = impulseDelta;
      wickUp = wick * 0.6;
      wickDown = wick * 0.4;
    } else if (mod > 21 && mod <= 34) {
      delta = calmDelta * 1.4;
    } else if (mod === 40) {
      delta = impulseDelta * 0.7;
      wickUp = wick * 2.2;
    } else if (mod >= 41 && mod <= 45) {
      delta = -impulseDelta;
      wickUp = wick * 0.4;
      wickDown = wick * 0.6;
    } else if (mod > 45 && mod <= 58) {
      delta = -calmDelta * 1.4;
    } else {
      delta = Math.cos(i * 0.45) * calmDelta;
    }

    const open = price;
    const close = Number((open + delta).toFixed(decimals));
    const high = Number((Math.max(open, close) + wickUp).toFixed(decimals));
    const low = Number((Math.min(open, close) - wickDown).toFixed(decimals));
    price = close;

    lines.push(
      `${d.toISOString()},${open.toFixed(decimals)},${high.toFixed(decimals)},${low.toFixed(decimals)},${close.toFixed(decimals)},150`
    );
  }

  return lines.join('\n');
}

function buildEntryCondition(
  type: EntryTriggerType,
  params: {
    fvgAtr: number;
    sweepRef: string;
    mssLeft: number;
    mssRight: number;
    obLookback: number;
    rsiCondition: string;
    rsiThreshold: number;
  }
) {
  switch (type) {
    case 'fairValueGap':
      return { type: 'fairValueGap' as const, minSizeAtr: params.fvgAtr };
    case 'liquiditySweep':
      return { type: 'liquiditySweep' as const, reference: params.sweepRef, minSizeAtr: 0.2 };
    case 'marketStructureShift':
      return {
        type: 'marketStructureShift' as const,
        swingLeft: params.mssLeft,
        swingRight: params.mssRight,
      };
    case 'orderBlock':
      return { type: 'orderBlock' as const, lookbackBars: params.obLookback, minSizeAtr: 0.4 };
    case 'indicator':
      return {
        type: 'indicator' as const,
        indicatorName: 'rsi',
        condition: params.rsiCondition,
        threshold: params.rsiThreshold,
      };
  }
}

export const BacktestingView: React.FC = () => {
  const {
    settings,
    batchAddTrades,
    activeAccount,
    setActiveTab,
    openSettingsSection,
    hasMarketDataConfigured,
    openScoutChartFocus,
  } = useTrading();
  const { activeInstruments, getInstrumentBySymbol } = useInstruments();

  const handleViewTradeOnTradingView = (trade: BacktestTrade) => {
    const validTfs: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1D'];
    const tf: Timeframe = validTfs.includes(timeframe as Timeframe) ? (timeframe as Timeframe) : '15m';
    const focus = buildTradeChartFocus({
      id: `bt-${trade.id}`,
      source: 'BACKTEST',
      tradeId: trade.id,
      pair: trade.symbol,
      timeframe: tf,
      direction: trade.direction === 'BUY' ? 'BULLISH' : 'BEARISH',
      candles: lastCandles,
      entryPrice: trade.entryPrice,
      stopLossPrice: trade.initialStopPrice ?? trade.stopLossPrice,
      takeProfitPrice: trade.takeProfitPrice,
      exitPrice: trade.exitPrice,
      entryTime: trade.entryTime,
      exitTime: trade.exitTime,
      primaryLabel: `Backtest ${trade.direction} · ${trade.exitReason} (${trade.realizedR}R)`,
    });
    openScoutChartFocus(focus);
  };

  const hasMarketKey = hasMarketDataConfigured;

  // 1. Currency Pair
  const [selectedPair, setSelectedPair] = useState<string>('EUR/USD');

  // 2. Timeframe
  const [timeframe, setTimeframe] = useState<string>('5m');

  // 3. Time Range & Data Source
  const [dateRangePreset, setDateRangePreset] = useState<DateWindowPreset>('ALL');
  const [customStartDate, setCustomStartDate] = useState<string>('2026-07-01');
  const [customEndDate, setCustomEndDate] = useState<string>('2026-10-30');
  const [dataSource, setDataSource] = useState<'CSV' | 'API'>(hasMarketKey ? 'API' : 'CSV');
  const [userDatasets, setUserDatasets] = useState<UserDataset[]>([]);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>('');

  // 4. Entry Criteria
  const [direction, setDirection] = useState<'both' | 'long' | 'short'>('both');
  const [entryType, setEntryType] = useState<EntryTriggerType>('fairValueGap');
  const [fvgMinAtr, setFvgMinAtr] = useState<number>(0.3);
  const [sweepRef, setSweepRef] = useState<string>('asianRange');
  const [mssLeft, setMssLeft] = useState<number>(2);
  const [mssRight, setMssRight] = useState<number>(1);
  const [obLookback, setObLookback] = useState<number>(20);
  const [rsiCondition, setRsiCondition] = useState<string>('<');
  const [rsiThreshold, setRsiThreshold] = useState<number>(40);
  const [orderType, setOrderType] = useState<'market' | 'limit'>('market');
  const [sessionPreset, setSessionPreset] = useState<SessionPreset>('ALL');
  const [useConfirmation, setUseConfirmation] = useState<boolean>(false);
  const [confirmationType, setConfirmationType] = useState<EntryTriggerType>('marketStructureShift');

  // 5. Exit Criteria & R:R
  const [rrRatio, setRrRatio] = useState<number>(2.0);
  const [stopLossMode, setStopLossMode] = useState<StopLossMode>('atr');
  const [stopLossValue, setStopLossValue] = useState<number>(1.5);
  const [takeProfitMode, setTakeProfitMode] = useState<TakeProfitMode>('rMultiple');
  const [takeProfitPips, setTakeProfitPips] = useState<number>(30);
  const [moveToBreakeven, setMoveToBreakeven] = useState<boolean>(true);
  const [trailingStop, setTrailingStop] = useState<boolean>(false);
  const [startingBalance, setStartingBalance] = useState<number>(50000);
  const [riskPercent, setRiskPercent] = useState<number>(1.0);

  // Runtime state
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [progressInfo, setProgressInfo] = useState<BacktestProgressInfo | null>(null);
  const activeWorkerRef = useRef<BacktestWorkerHandle | null>(null);
  const [runResult, setRunResult] = useState<BacktestResult | null>(null);
  const [runExecutedAt, setRunExecutedAt] = useState<number | null>(null);
  const [dataSummaryReport, setDataSummaryReport] = useState<DataQualityReport | null>(null);
  const [lastCandles, setLastCandles] = useState<Candle[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [isPairManagerOpen, setIsPairManagerOpen] = useState<boolean>(false);
  const [selectedTradeForReplay, setSelectedTradeForReplay] = useState<BacktestTrade | null>(null);
  const [savedRuns, setSavedRuns] = useState<BacktestRunRecord[]>([]);
  const [resultsTab, setResultsTab] = useState<'overview' | 'analytics' | 'montecarlo' | 'walkforward' | 'compare'>('overview');

  useEffect(() => {
    let mounted = true;
    getAllUserDatasetsFromIDB().then((ds) => {
      if (!mounted) return;
      setUserDatasets(ds);
      if (ds.length > 0) {
        setSelectedDatasetId(ds[0].id);
      }
    });
    getAllBacktestRunsFromIDB().then((runs) => {
      if (!mounted) return;
      setSavedRuns([...runs].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Build deterministic StrategyDefinition directly from the 5 user choices
  const compiledStrategy: StrategyDefinition = useMemo(() => {
    const primaryCond = buildEntryCondition(entryType, {
      fvgAtr: fvgMinAtr,
      sweepRef,
      mssLeft,
      mssRight,
      obLookback,
      rsiCondition,
      rsiThreshold,
    });

    const allConditions: any[] = [primaryCond];
    if (useConfirmation && confirmationType !== entryType) {
      allConditions.push(
        buildEntryCondition(confirmationType, {
          fvgAtr: fvgMinAtr,
          sweepRef,
          mssLeft,
          mssRight,
          obLookback,
          rsiCondition,
          rsiThreshold,
        })
      );
    }

    // Ensure Limit order has fairValueGap rule if user switched to Limit
    if (orderType === 'limit' && !allConditions.some((c) => c.type === 'fairValueGap')) {
      allConditions.push({ type: 'fairValueGap', minSizeAtr: fvgMinAtr });
    }

    const sessions =
      sessionPreset === 'LONDON'
        ? [{ name: 'London', startUTC: '07:00', endUTC: '10:00' }]
        : sessionPreset === 'NEWYORK'
          ? [{ name: 'New York', startUTC: '13:00', endUTC: '17:00' }]
          : sessionPreset === 'ASIAN'
            ? [{ name: 'Asian', startUTC: '00:00', endUTC: '06:00' }]
            : [{ name: 'All Hours', startUTC: '00:00', endUTC: '23:59' }];

    const management: StrategyDefinition['management'] = [];
    if (moveToBreakeven) {
      management.push({ type: 'moveToBreakeven', atR: 1 });
    }
    if (trailingStop) {
      management.push({ type: 'trailingStop', trailMode: 'atr', atrMultiple: 1.5 });
    }

    return {
      name: `${selectedPair} ${timeframe} (${entryType})`,
      timeframes: { execution: timeframe, context: [] },
      sessions,
      filters: [{ type: 'maxTradesPerDay', value: 3 }],
      entry: {
        direction,
        allOf: allConditions,
        orderType,
        limitAt: orderType === 'limit' ? 'fvgMidpoint' : undefined,
        expireAfterBars: orderType === 'limit' ? 8 : undefined,
      },
      stopLoss:
        stopLossMode === 'pips'
          ? { type: 'pips', pips: stopLossValue }
          : stopLossMode === 'structure'
            ? { type: 'structure', offsetAtr: stopLossValue }
            : { type: 'atr', offsetAtr: stopLossValue },
      takeProfit:
        takeProfitMode === 'pips'
          ? { type: 'pips', value: takeProfitPips }
          : { type: 'rMultiple', value: rrRatio },
      management,
    };
  }, [
    selectedPair,
    timeframe,
    entryType,
    fvgMinAtr,
    sweepRef,
    mssLeft,
    mssRight,
    obLookback,
    rsiCondition,
    rsiThreshold,
    useConfirmation,
    confirmationType,
    orderType,
    sessionPreset,
    direction,
    stopLossMode,
    stopLossValue,
    takeProfitMode,
    takeProfitPips,
    rrRatio,
    moveToBreakeven,
    trailingStop,
  ]);

  const validation = useMemo(
    () =>
      validateStrictStrategy(compiledStrategy, {
        dataTimeframe: timeframe,
        hasNewsEvents: false,
        allowDisabledNewsFilter: true,
      }),
    [compiledStrategy, timeframe]
  );

  const getDateWindowIso = () => {
    const end = new Date();
    const endStr = end.toISOString().split('T')[0];

    if (dateRangePreset === 'ALL') {
      const ds =
        userDatasets.find((d) => d.id === selectedDatasetId) ||
        userDatasets.find((d) => d.symbol === selectedPair) ||
        userDatasets[0];
      if (ds && ds.candles.length > 0) {
        return {
          start: new Date(ds.startTimestamp).toISOString().split('T')[0],
          end: new Date(ds.endTimestamp).toISOString().split('T')[0],
        };
      }
      const start = new Date();
      start.setFullYear(start.getFullYear() - 5);
      return { start: start.toISOString().split('T')[0], end: endStr };
    }

    if (dateRangePreset === '3M') {
      const start = new Date();
      start.setMonth(start.getMonth() - 3);
      return { start: start.toISOString().split('T')[0], end: endStr };
    }
    if (dateRangePreset === '1Y') {
      const start = new Date();
      start.setFullYear(start.getFullYear() - 1);
      return { start: start.toISOString().split('T')[0], end: endStr };
    }
    if (dateRangePreset === '3Y') {
      const start = new Date();
      start.setFullYear(start.getFullYear() - 3);
      return { start: start.toISOString().split('T')[0], end: endStr };
    }
    return { start: customStartDate, end: customEndDate };
  };

  const handleCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const text = String(evt.target?.result || '');
        const dataset = parseCandleCsv(text, {
          datasetName: file.name.replace(/\.[^/.]+$/, ''),
          symbol: selectedPair,
          interval: timeframe,
          timezoneOffsetHours: 0,
        });

        await saveUserDatasetToIDB(dataset);
        setUserDatasets((prev) => [dataset, ...prev.filter((d) => d.id !== dataset.id)]);
        setSelectedDatasetId(dataset.id);
        setDataSource('CSV');
        setDateRangePreset('ALL');
        setStatusMsg(
          `Loaded "${dataset.name}" (${dataset.candleCount.toLocaleString()} ${timeframe} bars). Ready to run.`
        );
      } catch (err: any) {
        setErrorMsg(err?.message || 'Failed to parse CSV file.');
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  const createAndSelectSampleDataset = async (pair: string, tf: string): Promise<UserDataset> => {
    const csvText = generateSampleCsvForPair(pair, tf);
    const dataset = parseCandleCsv(csvText, {
      datasetName: `Sample ${pair} (${tf})`,
      symbol: pair,
      interval: tf,
      timezoneOffsetHours: 0,
    });
    await saveUserDatasetToIDB(dataset);
    setUserDatasets((prev) => [dataset, ...prev.filter((d) => d.id !== dataset.id)]);
    setSelectedDatasetId(dataset.id);
    setDataSource('CSV');
    setDateRangePreset('ALL');
    return dataset;
  };

  const handleLoadSampleData = async () => {
    setErrorMsg(null);
    try {
      const dataset = await createAndSelectSampleDataset(selectedPair, timeframe);
      setStatusMsg(
        `Loaded sample ${selectedPair} ${timeframe} dataset (${dataset.candleCount} bars).`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to generate sample dataset.');
    }
  };

  const loadCandlesForRun = async (pair: string, tf: string): Promise<Candle[]> => {
    const { start, end } = getDateWindowIso();
    const parsedStart = Date.parse(start);
    const parsedEnd = Date.parse(end);
    const startMs = Number.isFinite(parsedStart) ? parsedStart : 0;
    const endMs = Number.isFinite(parsedEnd) ? parsedEnd + 86400000 : Number.MAX_SAFE_INTEGER;

    if (dataSource === 'CSV') {
      const matched =
        userDatasets.find((d) => d.id === selectedDatasetId && d.symbol === pair) ||
        userDatasets.find((d) => d.symbol === pair && d.interval === tf) ||
        userDatasets.find((d) => d.id === selectedDatasetId) ||
        userDatasets.find((d) => d.symbol === pair);

      if (!matched) {
        throw new Error(
          `No CSV dataset loaded for ${pair} (${tf}). Upload a CSV file or click "Load Sample Data".`
        );
      }
      if (dateRangePreset === 'ALL') {
        return matched.candles;
      }
      const sliced = matched.candles.filter((c) => c.timestamp >= startMs && c.timestamp <= endMs);
      if (sliced.length === 0 && matched.candles.length > 0) {
        const minDate = new Date(matched.startTimestamp).toISOString().slice(0, 10);
        const maxDate = new Date(matched.endTimestamp).toISOString().slice(0, 10);
        throw new Error(
          `Loaded CSV spans ${minDate} to ${maxDate}, outside your selected Time Range. Switch Time Range to "Full Dataset".`
        );
      }
      return sliced;
    }

    const res = await fetchCandlesWithClientCache({
      symbol: pair,
      interval: tf,
      start: new Date(startMs).toISOString(),
      end: new Date(endMs).toISOString(),
      fetchRange: async ({ symbol: reqSym, interval: reqInt, start: reqStart, end: reqEnd }) => {
        const result = await requestMarketCandles(
          { symbol: reqSym, interval: reqInt, start: reqStart, end: reqEnd },
          settings
        );
        if (!result.ok) {
          throw new Error(result.error || `Market data request failed (HTTP ${result.status})`);
        }
        return {
          candles: result.candles,
          truncated: result.truncated,
        };
      },
    });
    return res.candles;
  };

  const executeSimulationWithCandles = async (candles: Candle[]) => {
    const inst = getInstrumentBySymbol(selectedPair);
    const convSpec = getRequiredConversionPair(inst);
    const conversionCandlesBySymbol: Record<string, Candle[]> = {};

    if (convSpec) {
      if (dataSource === 'API') {
        try {
          const conv = await loadCandlesForRun(convSpec.requiredPair, timeframe);
          if (conv.length > 0) conversionCandlesBySymbol[convSpec.requiredPair] = conv;
        } catch {
          // If conversion series isn't fetched in offline mode, derive clean mid-rate approximation only when needed or use sample
        }
      }
      if (!conversionCandlesBySymbol[convSpec.requiredPair]) {
        const fallbackCsv = generateSampleCsvForPair(convSpec.requiredPair, timeframe);
        const parsedConv = parseCandleCsv(fallbackCsv, {
          datasetName: `Conv ${convSpec.requiredPair}`,
          symbol: convSpec.requiredPair,
          interval: timeframe,
          timezoneOffsetHours: 0,
        });
        conversionCandlesBySymbol[convSpec.requiredPair] = parsedConv.candles;
      }
    }

    const quality = generateDataQualityReport(selectedPair, timeframe, candles);
    setDataSummaryReport(quality);

    const handle = runBacktestWithWorkerProtocol(
      {
        strategy: compiledStrategy,
        instruments: [inst],
        candlesBySymbol: { [selectedPair]: candles },
        conversionCandlesBySymbol:
          Object.keys(conversionCandlesBySymbol).length > 0 ? conversionCandlesBySymbol : undefined,
        initialBalance: startingBalance,
        sizingModel: 'riskPercent',
        sizingValue: riskPercent,
        sameBarResolution: 'stopFirst',
        costs: {
          spreadPips: 1.0,
          commissionPerLotUSD: 7.0,
          slippagePips: 0.3,
        },
      },
      {
        onProgress: (info) => setProgressInfo(info),
      }
    );

    activeWorkerRef.current = handle;
    const result = await handle.promise;
    activeWorkerRef.current = null;

    const executedAt = Date.now();
    setLastCandles(candles);
    setRunResult(result);
    setRunExecutedAt(executedAt);

    const { start, end } = getDateWindowIso();
    const runRec: BacktestRunRecord = {
      id: `run-${executedAt}`,
      hash: result.runHash,
      strategyId: compiledStrategy.name,
      strategyName: compiledStrategy.name,
      symbols: [selectedPair],
      dateRange: { start, end },
      timeframe,
      sizingModel: 'riskPercent',
      sizingValue: riskPercent,
      costs: { spreadPips: 1.0, commissionPerLotUSD: 7.0, slippagePips: 0.3 },
      metrics: {
        netPnlUSD: result.totalNetPnlUSD,
        returnPercent: result.returnPercent,
        winRatePercent: result.winRatePercent,
        profitFactor: result.profitFactor,
        maxDrawdownPercent: result.maxDrawdownPercent,
      },
      tradesCount: result.totalTrades,
      trades: result.trades,
      sameBarAmbiguityCount: result.sameBarAmbiguityCount,
      newsFilter: result.newsFilterStatus,
      createdAt: executedAt,
    };
    await saveBacktestRunToIDB(runRec);
    setSavedRuns((prev) => [runRec, ...prev.filter((r) => r.id !== runRec.id)]);

    setStatusMsg(
      `Simulation finished: ${result.totalTrades} trade(s) on ${selectedPair} (${timeframe}) at ${formatUtcDateTime(executedAt, true)}.`
    );
  };

  const handleRunBacktest = async () => {
    setErrorMsg(null);
    setStatusMsg(null);

    if (!validation.valid) {
      setErrorMsg(validation.unsupportedItems.join('\n'));
      return;
    }

    setIsRunning(true);
    setProgressInfo({ processedBars: 0, totalBars: 0, percent: 0 });

    try {
      const candles = await loadCandlesForRun(selectedPair, timeframe);
      if (candles.length === 0) {
        throw new Error(
          `No historical bars found for ${selectedPair} (${timeframe}). Upload a CSV file, load Sample Data, or configure a Market Provider key in Settings.`
        );
      }
      await executeSimulationWithCandles(candles);
    } catch (err: any) {
      if (err instanceof BacktestCancelledError || /cancel/i.test(err?.message || '')) {
        setStatusMsg('Backtest cancelled by user.');
      } else {
        setErrorMsg(err?.message || 'Backtest simulation failed.');
      }
    } finally {
      activeWorkerRef.current = null;
      setIsRunning(false);
      setProgressInfo(null);
    }
  };

  const handleLoadSampleAndRun = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (!validation.valid) {
      setErrorMsg(validation.unsupportedItems.join('\n'));
      return;
    }
    setIsRunning(true);
    setProgressInfo({ processedBars: 0, totalBars: 0, percent: 0 });
    try {
      const ds = await createAndSelectSampleDataset(selectedPair, timeframe);
      await executeSimulationWithCandles(ds.candles);
    } catch (err: any) {
      if (err instanceof BacktestCancelledError || /cancel/i.test(err?.message || '')) {
        setStatusMsg('Backtest cancelled by user.');
      } else {
        setErrorMsg(err?.message || 'Backtest simulation failed.');
      }
    } finally {
      activeWorkerRef.current = null;
      setIsRunning(false);
      setProgressInfo(null);
    }
  };

  const handleCancelBacktest = () => {
    if (activeWorkerRef.current) {
      activeWorkerRef.current.cancel();
      activeWorkerRef.current = null;
    }
    setIsRunning(false);
    setProgressInfo(null);
    setStatusMsg('Backtest cancelled by user.');
  };

  const handleExportCsv = () => {
    if (!runResult) return;
    const csv = exportBacktestTradesToCsv(runResult.trades);
    downloadTextFile(`backtest-${selectedPair.replace('/', '-')}-${timeframe}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  const handleExportJson = () => {
    if (!runResult) return;
    const executedTs = runExecutedAt || Date.now();
    const json = exportBacktestRunToJson({
      strategy: compiledStrategy,
      pair: selectedPair,
      timeframe,
      executedAt: new Date(executedTs).toISOString(),
      backtestedWindow: dataSummaryReport
        ? {
            start: new Date(dataSummaryReport.startTimestamp).toISOString(),
            end: new Date(dataSummaryReport.endTimestamp).toISOString(),
            bars: dataSummaryReport.actualBars,
          }
        : undefined,
      result: runResult,
    });
    downloadTextFile(`backtest-${selectedPair.replace('/', '-')}-${timeframe}.json`, json, 'application/json;charset=utf-8;');
  };

  const handleSendToJournal = () => {
    if (!runResult || runResult.trades.length === 0) return;
    const exported = buildJournalTrades(runResult.trades, {
      timeframe,
      sizingValue: riskPercent,
      accountId: activeAccount?.id,
      initialBalance: runResult.initialBalance,
      runHash: runResult.runHash,
      strategyName: compiledStrategy.name,
      nowMs: Date.now(),
    });
    batchAddTrades(exported as any);
    setStatusMsg(`Sent ${exported.length} backtest trade(s) to Trade Journal.`);
  };

  const activeCsv =
    userDatasets.find((d) => d.id === selectedDatasetId) ||
    userDatasets.find((d) => d.symbol === selectedPair && d.interval === timeframe);

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="space-y-1">
          <h1 className="text-xl font-bold text-white tracking-tight">Backtest Lab</h1>
          <p className="text-xs text-slate-400">
            Pick a currency pair, timeframe, time range, entry criteria, exit criteria, and reward-to-risk ratio.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsPairManagerOpen(true)}
          className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-semibold rounded-lg border border-slate-800 flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
          <span>Manage Pairs ({activeInstruments.length})</span>
        </button>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Clean 5-Section Parameter Form */}
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-5">
          {/* 1. Currency Pair & 2. Timeframe */}
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="bt-pair-select"
                  className="block text-xs font-semibold text-slate-300 mb-1.5"
                >
                  Currency Pair
                </label>
                <select
                  id="bt-pair-select"
                  value={selectedPair}
                  onChange={(e) => setSelectedPair(e.target.value)}
                  className="w-full h-10 bg-slate-950 border border-slate-800 rounded-lg px-3 text-xs text-white font-mono focus:outline-none focus:border-amber-500"
                >
                  {activeInstruments.map((inst) => (
                    <option key={inst.symbol} value={inst.symbol}>
                      {inst.symbol}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="bt-timeframe-select"
                  className="block text-xs font-semibold text-slate-300 mb-1.5"
                >
                  Timeframe
                </label>
                <div className="grid grid-cols-5 gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
                  {TIMEFRAMES.map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setTimeframe(tf)}
                      className={`h-8 text-xs font-mono font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        timeframe === tf
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {TF_LABEL_MAP[tf]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* 3. Time Range & Candle Data */}
          <div className="pt-4 border-t border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-300">Time Range &amp; Market Data</span>
              <div className="flex items-center gap-1 p-0.5 bg-slate-950 border border-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setDataSource('CSV')}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    dataSource === 'CSV'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  CSV / Sample
                </button>
                <button
                  type="button"
                  onClick={() => setDataSource('API')}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    dataSource === 'API'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  API Provider
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="bt-daterange-select" className="sr-only">
                Time Range
              </label>
              <select
                id="bt-daterange-select"
                value={dateRangePreset}
                onChange={(e) => setDateRangePreset(e.target.value as DateWindowPreset)}
                className="w-full h-10 bg-slate-950 border border-slate-800 rounded-lg px-3 text-xs text-white focus:outline-none focus:border-amber-500"
              >
                <option value="ALL">Full Dataset Range</option>
                <option value="3M">Last 3 Months</option>
                <option value="1Y">Last 1 Year</option>
                <option value="3Y">Last 3 Years</option>
                <option value="CUSTOM">Custom UTC Date Range</option>
              </select>
            </div>

            {dateRangePreset === 'CUSTOM' && (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="bt-start-date" className="block text-[11px] text-slate-400 mb-1">
                    Start Date (UTC)
                  </label>
                  <input
                    id="bt-start-date"
                    type="date"
                    value={customStartDate}
                    onChange={(e) => setCustomStartDate(e.target.value)}
                    className="w-full h-9 bg-slate-950 border border-slate-800 rounded-lg px-2.5 text-xs text-white font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="bt-end-date" className="block text-[11px] text-slate-400 mb-1">
                    End Date (UTC)
                  </label>
                  <input
                    id="bt-end-date"
                    type="date"
                    value={customEndDate}
                    onChange={(e) => setCustomEndDate(e.target.value)}
                    className="w-full h-9 bg-slate-950 border border-slate-800 rounded-lg px-2.5 text-xs text-white font-mono"
                  />
                </div>
              </div>
            )}

            {dataSource === 'CSV' ? (
              <div className="space-y-2.5">
                {userDatasets.length > 0 && (
                  <select
                    aria-label="Loaded CSV Dataset"
                    value={selectedDatasetId}
                    onChange={(e) => setSelectedDatasetId(e.target.value)}
                    className="w-full h-9 bg-slate-950 border border-slate-800 rounded-lg px-2.5 text-xs text-white font-mono"
                  >
                    {userDatasets.map((ds) => (
                      <option key={ds.id} value={ds.id}>
                        {ds.name} ({ds.candleCount.toLocaleString()} bars)
                      </option>
                    ))}
                  </select>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleLoadSampleData}
                    className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-amber-400" />
                    <span>Load Sample Data ({selectedPair})</span>
                  </button>

                  <label className="cursor-pointer px-3 py-2 bg-slate-950 hover:bg-slate-800 text-slate-200 border border-slate-800 text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5 text-amber-400" />
                    <span>Upload CSV</span>
                    <input type="file" accept=".csv,.txt" onChange={handleCsvUpload} className="hidden" />
                  </label>
                </div>

                {activeCsv && (
                  <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                    Active: {activeCsv.name} · {activeCsv.candleCount.toLocaleString()} bars
                  </p>
                )}
              </div>
            ) : (
              <div className="text-xs text-slate-400 space-y-2">
                {!hasMarketKey ? (
                  <div className="p-3 bg-slate-950 border border-amber-500/30 rounded-lg space-y-2">
                    <p className="text-amber-200 leading-relaxed">
                      Market Provider API key skipped in Settings. Load offline sample data, upload a CSV, or configure a provider key.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleLoadSampleData}
                        className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        Load Sample Data
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (typeof openSettingsSection === 'function') {
                            openSettingsSection('ai_keys');
                          } else {
                            setActiveTab('settings');
                          }
                        }}
                        className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg flex items-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        <Settings className="w-3 h-3" />
                        <span>Open Settings</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-emerald-400">
                    Connected to {settings.marketDataConfig?.provider} market feed.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* 4. Entry Criteria */}
          <div className="pt-4 border-t border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">Entry Criteria</span>
              <div className="flex items-center gap-1 p-0.5 bg-slate-950 border border-slate-800 rounded-lg">
                {(
                  [
                    ['both', 'Both'],
                    ['long', 'Long'],
                    ['short', 'Short'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setDirection(val)}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      direction === val
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="bt-entry-signal" className="block text-[11px] text-slate-400 mb-1">
                  Primary Signal
                </label>
                <select
                  id="bt-entry-signal"
                  value={entryType}
                  onChange={(e) => setEntryType(e.target.value as EntryTriggerType)}
                  className="w-full h-9 bg-slate-950 border border-slate-800 rounded-lg px-2.5 text-xs text-white focus:outline-none focus:border-amber-500"
                >
                  <option value="fairValueGap">Fair Value Gap (FVG)</option>
                  <option value="liquiditySweep">Liquidity Sweep</option>
                  <option value="marketStructureShift">Market Structure Shift</option>
                  <option value="orderBlock">Order Block Mitigation</option>
                  <option value="indicator">RSI Momentum</option>
                </select>
              </div>

              <div>
                <label htmlFor="bt-session-select" className="block text-[11px] text-slate-400 mb-1">
                  Session Filter
                </label>
                <select
                  id="bt-session-select"
                  value={sessionPreset}
                  onChange={(e) => setSessionPreset(e.target.value as SessionPreset)}
                  className="w-full h-9 bg-slate-950 border border-slate-800 rounded-lg px-2.5 text-xs text-white focus:outline-none focus:border-amber-500"
                >
                  <option value="ALL">All Hours (00:00–23:59 UTC)</option>
                  <option value="LONDON">London (07:00–10:00 UTC)</option>
                  <option value="NEWYORK">New York (13:00–17:00 UTC)</option>
                  <option value="ASIAN">Asian (00:00–06:00 UTC)</option>
                </select>
              </div>
            </div>

            {/* Trigger-Specific Parameter */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {entryType === 'fairValueGap' && (
                <div>
                  <label htmlFor="bt-fvg-atr" className="block text-[11px] text-slate-400 mb-1">
                    Min Gap Size (ATR)
                  </label>
                  <input
                    id="bt-fvg-atr"
                    type="number"
                    step="0.05"
                    min="0"
                    value={fvgMinAtr}
                    onChange={(e) => setFvgMinAtr(Math.max(0, parseFloat(e.target.value) || 0))}
                    className="w-full h-9 bg-slate-950 border border-slate-800 rounded-lg px-2.5 text-xs text-white font-mono tabular-nums"
                  />
                </div>
              )}

              {entryType === 'liquiditySweep' && (
                <div>
                  <label htmlFor="bt-sweep-ref" className="block text-[11px] text-slate-400 mb-1">
                    Liquidity Pool
                  </label>
                  <select
                    id="bt-sweep-ref"
                    value={sweepRef}
                    onChange={(e) => setSweepRef(e.target.value)}
                    className="w-full h-9 bg-slate-950 border border-slate-800 rounded-lg px-2.5 text-xs text-white"
                  >
                    <option value="asianRange">Asian Range</option>
                    <option value="pdhl">Previous Day H/L</option>
                    <option value="pwhl">Previous Week H/L</option>
                    <option value="equalLevels">Equal Highs/Lows</option>
                    <option value="confirmedSwings">Confirmed Swings</option>
                  </select>
                </div>
              )}

              {entryType === 'marketStructureShift' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="bt-mss-left" className="block text-[11px] text-slate-400 mb-1">
                      Swing Left
                    </label>
                    <input
                      id="bt-mss-left"
                      type="number"
                      min="1"
                      max="10"
                      value={mssLeft}
                      onChange={(e) => setMssLeft(Math.max(1, parseInt(e.target.value, 10) || 2))}
                      className="w-full h-9 bg-slate-950 border border-slate-800 rounded-lg px-2 text-xs text-white font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="bt-mss-right" className="block text-[11px] text-slate-400 mb-1">
                      Swing Right
                    </label>
                    <input
                      id="bt-mss-right"
                      type="number"
                      min="1"
                      max="10"
                      value={mssRight}
                      onChange={(e) => setMssRight(Math.max(1, parseInt(e.target.value, 10) || 1))}
                      className="w-full h-9 bg-slate-950 border border-slate-800 rounded-lg px-2 text-xs text-white font-mono tabular-nums"
                    />
                  </div>
                </div>
              )}

              {entryType === 'orderBlock' && (
                <div>
                  <label htmlFor="bt-ob-lookback" className="block text-[11px] text-slate-400 mb-1">
                    Lookback Bars
                  </label>
                  <input
                    id="bt-ob-lookback"
                    type="number"
                    min="3"
                    max="100"
                    value={obLookback}
                    onChange={(e) => setObLookback(Math.max(3, parseInt(e.target.value, 10) || 20))}
                    className="w-full h-9 bg-slate-950 border border-slate-800 rounded-lg px-2.5 text-xs text-white font-mono tabular-nums"
                  />
                </div>
              )}

              {entryType === 'indicator' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="bt-rsi-op" className="block text-[11px] text-slate-400 mb-1">
                      RSI Condition
                    </label>
                    <select
                      id="bt-rsi-op"
                      value={rsiCondition}
                      onChange={(e) => setRsiCondition(e.target.value)}
                      className="w-full h-9 bg-slate-950 border border-slate-800 rounded-lg px-2 text-xs text-white"
                    >
                      <option value="<">Below (&lt;)</option>
                      <option value="<=">At/Below (&lt;=)</option>
                      <option value=">">Above (&gt;)</option>
                      <option value=">=">At/Above (&gt;=)</option>
                      <option value="crossesBelow">Crosses Below</option>
                      <option value="crossesAbove">Crosses Above</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="bt-rsi-val" className="block text-[11px] text-slate-400 mb-1">
                      Threshold
                    </label>
                    <input
                      id="bt-rsi-val"
                      type="number"
                      min="1"
                      max="99"
                      value={rsiThreshold}
                      onChange={(e) => setRsiThreshold(parseFloat(e.target.value) || 40)}
                      className="w-full h-9 bg-slate-950 border border-slate-800 rounded-lg px-2 text-xs text-white font-mono tabular-nums"
                    />
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="bt-order-type" className="block text-[11px] text-slate-400 mb-1">
                  Execution Order
                </label>
                <select
                  id="bt-order-type"
                  value={orderType}
                  onChange={(e) => setOrderType(e.target.value as 'market' | 'limit')}
                  className="w-full h-9 bg-slate-950 border border-slate-800 rounded-lg px-2.5 text-xs text-white"
                >
                  <option value="market">Market Entry</option>
                  <option value="limit">Limit (FVG Midpoint)</option>
                </select>
              </div>
            </div>

            {/* Optional 2nd Confluence */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useConfirmation}
                  onChange={(e) => setUseConfirmation(e.target.checked)}
                />
                <span>Require 2nd Confluence Filter</span>
              </label>

              {useConfirmation && (
                <select
                  aria-label="Secondary Entry Confirmation"
                  value={confirmationType}
                  onChange={(e) => setConfirmationType(e.target.value as EntryTriggerType)}
                  className="h-8 bg-slate-950 border border-slate-800 rounded-lg px-2 text-xs text-white"
                >
                  <option value="marketStructureShift">Market Structure Shift</option>
                  <option value="liquiditySweep">Liquidity Sweep</option>
                  <option value="fairValueGap">Fair Value Gap</option>
                  <option value="orderBlock">Order Block Mitigation</option>
                  <option value="indicator">RSI Momentum</option>
                </select>
              )}
            </div>
          </div>

          {/* 5. Exit Criteria & Risk-to-Reward (R:R) */}
          <div className="pt-4 border-t border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">Exit Criteria &amp; R:R Ratio</span>
              <span className="text-xs font-mono text-amber-400 tabular-nums">
                {takeProfitMode === 'rMultiple' ? `1 : ${rrRatio} R:R` : `${takeProfitPips} pips TP`}
              </span>
            </div>

            {/* Quick R:R Selector */}
            <div>
              <span className="block text-[11px] text-slate-400 mb-1.5">Reward-to-Risk Ratio (R:R)</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {[1, 1.5, 2, 3, 4].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setTakeProfitMode('rMultiple');
                      setRrRatio(preset);
                    }}
                    className={`px-3 py-1.5 text-xs font-mono font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                      takeProfitMode === 'rMultiple' && rrRatio === preset
                        ? 'bg-amber-500 text-slate-950 border-amber-500'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    1:{preset}
                  </button>
                ))}
                <input
                  id="bt-rr-input"
                  aria-label="Custom R:R Ratio"
                  type="number"
                  step="0.25"
                  min="0.25"
                  value={rrRatio}
                  onChange={(e) => {
                    setTakeProfitMode('rMultiple');
                    setRrRatio(Math.max(0.25, parseFloat(e.target.value) || 1));
                  }}
                  className="w-16 h-8 bg-slate-950 border border-slate-800 rounded-lg px-2 text-xs text-white font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="bt-sl-mode" className="block text-[11px] text-slate-400 mb-1">
                  Stop Loss Exit
                </label>
                <div className="flex gap-1.5">
                  <select
                    id="bt-sl-mode"
                    value={stopLossMode}
                    onChange={(e) => {
                      const next = e.target.value as StopLossMode;
                      setStopLossMode(next);
                      setStopLossValue(next === 'pips' ? 15 : next === 'structure' ? 0.5 : 1.5);
                    }}
                    className="flex-1 h-9 bg-slate-950 border border-slate-800 rounded-lg px-2 text-xs text-white"
                  >
                    <option value="atr">ATR x</option>
                    <option value="pips">Fixed Pips</option>
                    <option value="structure">Structure Swing</option>
                  </select>
                  <input
                    id="bt-sl-val"
                    aria-label="Stop Loss Value"
                    type="number"
                    step={stopLossMode === 'pips' ? '1' : '0.1'}
                    min="0.1"
                    value={stopLossValue}
                    onChange={(e) => setStopLossValue(Math.max(0.1, parseFloat(e.target.value) || 1))}
                    className="w-16 h-9 bg-slate-950 border border-slate-800 rounded-lg px-2 text-xs text-white font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="bt-tp-mode" className="block text-[11px] text-slate-400 mb-1">
                  Take Profit Exit
                </label>
                <div className="flex gap-1.5">
                  <select
                    id="bt-tp-mode"
                    value={takeProfitMode}
                    onChange={(e) => setTakeProfitMode(e.target.value as TakeProfitMode)}
                    className="flex-1 h-9 bg-slate-950 border border-slate-800 rounded-lg px-2 text-xs text-white"
                  >
                    <option value="rMultiple">R:R Target</option>
                    <option value="pips">Fixed Pips</option>
                  </select>
                  {takeProfitMode === 'pips' && (
                    <input
                      id="bt-tp-pips"
                      aria-label="Take Profit Pips"
                      type="number"
                      step="1"
                      min="1"
                      value={takeProfitPips}
                      onChange={(e) => setTakeProfitPips(Math.max(1, parseFloat(e.target.value) || 20))}
                      className="w-16 h-9 bg-slate-950 border border-slate-800 rounded-lg px-2 text-xs text-white font-mono tabular-nums"
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Exit Management & Account Risk */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs text-slate-300">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={moveToBreakeven}
                  onChange={(e) => setMoveToBreakeven(e.target.checked)}
                />
                <span>Move SL to Breakeven (+1R)</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={trailingStop}
                  onChange={(e) => setTrailingStop(e.target.checked)}
                />
                <span>ATR Trailing Stop</span>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div>
                <label htmlFor="bt-balance" className="block text-[11px] text-slate-400 mb-1">
                  Starting Balance ($)
                </label>
                <input
                  id="bt-balance"
                  type="number"
                  min="100"
                  step="1000"
                  value={startingBalance}
                  onChange={(e) => setStartingBalance(Math.max(100, parseFloat(e.target.value) || 50000))}
                  className="w-full h-9 bg-slate-950 border border-slate-800 rounded-lg px-2.5 text-xs text-white font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="bt-risk-pct" className="block text-[11px] text-slate-400 mb-1">
                  Risk per Trade (%)
                </label>
                <input
                  id="bt-risk-pct"
                  type="number"
                  min="0.1"
                  max="10"
                  step="0.25"
                  value={riskPercent}
                  onChange={(e) => setRiskPercent(Math.max(0.1, parseFloat(e.target.value) || 1))}
                  className="w-full h-9 bg-slate-950 border border-slate-800 rounded-lg px-2.5 text-xs text-white font-mono tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Feedback Banners */}
          {errorMsg && (
            <div
              role="alert"
              className="p-3 bg-red-950/60 border border-red-800/80 rounded-lg text-red-200 text-xs flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span className="whitespace-pre-line">{errorMsg}</span>
            </div>
          )}

          {statusMsg && (
            <div className="p-3 bg-emerald-950/40 border border-emerald-800/60 rounded-lg text-emerald-200 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{statusMsg}</span>
            </div>
          )}

          {/* Primary Action */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleRunBacktest}
                disabled={isRunning}
                className="flex-1 h-11 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-sm rounded-lg flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-colors"
              >
                {isRunning ? <RotateCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4 fill-slate-950" />}
                <span>{isRunning ? 'Running Backtest...' : 'Run Backtest'}</span>
              </button>

              {isRunning && (
                <button
                  type="button"
                  onClick={handleCancelBacktest}
                  className="h-11 px-4 bg-red-950 hover:bg-red-900 border border-red-800 text-red-200 font-semibold text-xs rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <XCircle className="w-4 h-4" />
                  <span>Cancel</span>
                </button>
              )}
            </div>

            {isRunning && progressInfo && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-400">
                  <span>Simulating bars</span>
                  <span>
                    {progressInfo.percent}% ({progressInfo.processedBars.toLocaleString()} / {progressInfo.totalBars.toLocaleString()})
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={progressInfo.percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800"
                >
                  <div
                    className="h-full bg-amber-500 transition-all duration-150"
                    style={{ width: `${Math.min(100, Math.max(0, progressInfo.percent))}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Clean Results Workspace */}
        <div className="lg:col-span-7 space-y-5 min-w-0">
          {!runResult ? (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-8 sm:p-10 text-center space-y-4">
              <div className="space-y-1.5">
                <h2 className="text-base font-bold text-white">Ready to Simulate {selectedPair}</h2>
                <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                  {selectedPair} · {timeframe} · {takeProfitMode === 'rMultiple' ? `1:${rrRatio} R:R` : `${takeProfitPips} pips TP`} · {entryType}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleLoadSampleAndRun}
                  disabled={isRunning}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-xs font-bold rounded-lg whitespace-nowrap cursor-pointer transition-colors"
                >
                  Load Sample Data &amp; Run
                </button>
                <label className="cursor-pointer px-4 py-2 bg-slate-950 hover:bg-slate-800 text-slate-200 border border-slate-800 text-xs font-semibold rounded-lg whitespace-nowrap">
                  <span>Upload CSV File</span>
                  <input type="file" accept=".csv,.txt" onChange={handleCsvUpload} className="hidden" />
                </label>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Summary Bar + 4 Metrics */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                  <div className="space-y-1">
                    <div className="text-xs text-slate-300 font-mono flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-bold text-white">{selectedPair}</span>
                      <span aria-hidden="true">·</span>
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 font-semibold">
                        {timeframe}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {takeProfitMode === 'rMultiple' ? `1:${rrRatio} R:R` : `${takeProfitPips}p TP`}
                      </span>
                      {dataSummaryReport && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{dataSummaryReport.actualBars.toLocaleString()} bars</span>
                          <span aria-hidden="true">·</span>
                          <span>{dataSummaryReport.coveragePercent}% coverage</span>
                        </>
                      )}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
                      {runExecutedAt && (
                        <span className="text-emerald-300">
                          Tested: {formatUtcDateTime(runExecutedAt, true)} ({formatLocalDateTime(runExecutedAt)})
                        </span>
                      )}
                      {dataSummaryReport && dataSummaryReport.startTimestamp > 0 && (
                        <span>
                          Window: {formatUtcDateTime(dataSummaryReport.startTimestamp)} →{' '}
                          {formatUtcDateTime(dataSummaryReport.endTimestamp)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="px-3 py-1.5 bg-slate-950 hover:bg-slate-800 text-slate-200 text-xs font-semibold rounded-lg border border-slate-800 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportJson}
                      className="px-3 py-1.5 bg-slate-950 hover:bg-slate-800 text-slate-200 text-xs font-semibold rounded-lg border border-slate-800 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export JSON</span>
                    </button>
                    {runResult.trades.length > 0 && (
                      <button
                        type="button"
                        onClick={handleSendToJournal}
                        className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        Send to Journal
                      </button>
                    )}
                  </div>
                </div>

                {/* Quantitative Suite Tabs */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {(
                    [
                      ['overview', 'Overview & Trades'],
                      ['analytics', 'Deep Analytics'],
                      ['montecarlo', 'Monte Carlo'],
                      ['walkforward', 'Walk-Forward'],
                      ['compare', `Compare Runs (${savedRuns.length})`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setResultsTab(key)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        resultsTab === key
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : 'bg-slate-950 text-slate-300 hover:text-white border border-slate-800'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-3">
                    <div className="text-[11px] text-slate-400">Net P&amp;L</div>
                    <div
                      className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${
                        runResult.totalNetPnlUSD >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      ${runResult.totalNetPnlUSD.toLocaleString()}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400">
                      {runResult.returnPercent}% return
                    </div>
                  </div>

                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-3">
                    <div className="text-[11px] text-slate-400">Win Rate</div>
                    <div className="text-lg font-bold font-mono tabular-nums text-white mt-0.5">
                      {runResult.winRatePercent}%
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400">
                      {runResult.winningTrades}W / {runResult.losingTrades}L ({runResult.totalTrades})
                    </div>
                  </div>

                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-3">
                    <div className="text-[11px] text-slate-400">Profit Factor</div>
                    <div className="text-lg font-bold font-mono tabular-nums text-amber-400 mt-0.5">
                      {runResult.profitFactor}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400">
                      Expectancy {runResult.expectancyR}R
                    </div>
                  </div>

                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-3">
                    <div className="text-[11px] text-slate-400">Max Drawdown</div>
                    <div className="text-lg font-bold font-mono tabular-nums text-red-400 mt-0.5">
                      {runResult.maxDrawdownPercent}%
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400">
                      -${runResult.maxDrawdownUSD.toLocaleString()}
                    </div>
                  </div>
                </div>
              </div>

              {resultsTab === 'overview' && (
                <>
                  {/* Equity Curve */}
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-white">
                        Equity Curve ({selectedPair} · {timeframe})
                      </h3>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400">
                        Start: ${runResult.initialBalance.toLocaleString()} · End: ${runResult.finalBalance.toLocaleString()}
                      </span>
                    </div>
                    <div className="w-full">
                      <EquityCurveChart
                        trades={runResult.trades as any}
                        initialEquity={runResult.initialBalance}
                        height={240}
                        backtestMeta={{
                          symbol: selectedPair,
                          timeframe,
                          executedAt: runExecutedAt ?? undefined,
                          startTimestamp: dataSummaryReport?.startTimestamp ?? lastCandles[0]?.timestamp,
                          endTimestamp:
                            dataSummaryReport?.endTimestamp ?? lastCandles[lastCandles.length - 1]?.timestamp,
                        }}
                      />
                    </div>
                  </div>

                  {/* Executed Trades Table */}
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-white">
                        Executed Trades ({runResult.trades.length}) · {timeframe}
                      </h3>
                      <span className="text-[11px] font-mono text-slate-400">
                        Exit Target: {takeProfitMode === 'rMultiple' ? `1:${rrRatio} R:R` : `${takeProfitPips} pips`}
                      </span>
                    </div>

                    {runResult.trades.length === 0 ? (
                      <div className="p-6 bg-slate-950 border border-slate-800 rounded-lg text-center text-xs text-slate-400">
                        No trades matched your entry criteria in this window. Try broadening Session Filter to &quot;All Hours&quot; or adjusting the entry threshold.
                      </div>
                    ) : (
                      <div className="overflow-x-auto max-h-80">
                        <table className="w-full text-left text-xs text-slate-300 min-w-[780px]">
                          <thead className="bg-slate-950 text-slate-400 text-[11px]">
                            <tr>
                              <th className="p-2.5 font-medium">Pair</th>
                              <th className="p-2.5 font-medium">TF</th>
                              <th className="p-2.5 font-medium">Dir</th>
                              <th className="p-2.5 font-medium">Entry Time</th>
                              <th className="p-2.5 font-medium">Exit Time</th>
                              <th className="p-2.5 font-medium text-right">Entry</th>
                              <th className="p-2.5 font-medium text-right">Exit</th>
                              <th className="p-2.5 font-medium text-right">Net P&amp;L</th>
                              <th className="p-2.5 font-medium text-right">R</th>
                              <th className="p-2.5 font-medium">Exit Reason</th>
                              <th className="p-2.5 font-medium text-center">Chart / Replay</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800">
                            {runResult.trades.map((t) => (
                              <tr key={t.id} className="hover:bg-slate-800/40">
                                <td className="p-2.5 font-semibold text-white font-mono whitespace-nowrap">{t.symbol}</td>
                                <td className="p-2.5 font-mono text-amber-300 whitespace-nowrap">{timeframe}</td>
                                <td className="p-2.5 font-mono whitespace-nowrap">
                                  <span className={t.direction === 'BUY' ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>
                                    {t.direction}
                                  </span>
                                </td>
                                <td className="p-2.5 font-mono text-[11px] text-slate-300 tabular-nums whitespace-nowrap">
                                  {formatUtcDateTime(t.entryTime)}
                                </td>
                                <td className="p-2.5 font-mono text-[11px] text-slate-300 tabular-nums whitespace-nowrap">
                                  {formatUtcDateTime(t.exitTime)}
                                </td>
                                <td className="p-2.5 text-right font-mono tabular-nums">{t.entryPrice.toFixed(5)}</td>
                                <td className="p-2.5 text-right font-mono tabular-nums">{t.exitPrice.toFixed(5)}</td>
                                <td
                                  className={`p-2.5 text-right font-semibold font-mono tabular-nums ${
                                    t.netPnlUSD >= 0 ? 'text-emerald-400' : 'text-red-400'
                                  }`}
                                >
                                  ${t.netPnlUSD.toLocaleString()}
                                </td>
                                <td className="p-2.5 text-right font-mono tabular-nums">{t.realizedR}R</td>
                                <td className="p-2.5 text-[11px] font-mono text-slate-400 whitespace-nowrap">{t.exitReason}</td>
                                <td className="p-2.5 text-center whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleViewTradeOnTradingView(t)}
                                      className="inline-flex items-center gap-1 px-2 py-1 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-300 text-[11px] font-semibold rounded-md cursor-pointer"
                                      title="Open trade on TradingView with full BOS, OB, FVG, IFVG, S&D, Liquidity & Fib markups"
                                    >
                                      <CandlestickChart className="w-3 h-3" />
                                      <span>View Chart</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setSelectedTradeForReplay(t)}
                                      className="p-1.5 hover:bg-slate-800 text-slate-300 hover:text-amber-300 rounded-md cursor-pointer"
                                      title="Replay trade on candles"
                                      aria-label={`Replay ${t.symbol} trade`}
                                    >
                                      <Eye className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}

              {resultsTab === 'analytics' && (
                <BacktestAnalyticsPanel
                  trades={runResult.trades}
                  initialBalance={runResult.initialBalance}
                  sessions={compiledStrategy.sessions}
                  timeframe={timeframe}
                  executedAt={runExecutedAt ?? undefined}
                  dateWindow={{
                    startTimestamp: dataSummaryReport?.startTimestamp ?? lastCandles[0]?.timestamp,
                    endTimestamp:
                      dataSummaryReport?.endTimestamp ?? lastCandles[lastCandles.length - 1]?.timestamp,
                  }}
                />
              )}

              {resultsTab === 'montecarlo' && (
                <MonteCarloPanel trades={runResult.trades} initialBalance={runResult.initialBalance} />
              )}

              {resultsTab === 'walkforward' && (
                <WalkForwardPanel
                  strategy={compiledStrategy}
                  instruments={activeInstruments}
                  candlesBySymbol={{ [selectedPair]: lastCandles }}
                  initialBalance={startingBalance}
                  sizingModel="riskPercent"
                  sizingValue={riskPercent}
                  sameBarResolution="stopFirst"
                  costs={{ spreadPips: 1.0, commissionPerLotUSD: 7.0, slippagePips: 0.3 }}
                />
              )}

              {resultsTab === 'compare' && (
                <RunComparisonPanel runs={savedRuns} />
              )}
            </div>
          )}
        </div>
      </div>

      {/* Trade Replay Modal */}
      {selectedTradeForReplay && (
        <TradeReplayModal
          trade={selectedTradeForReplay}
          candles={lastCandles}
          timeframe={timeframe}
          executedAt={runExecutedAt ?? undefined}
          onClose={() => setSelectedTradeForReplay(null)}
          onOpenTradingView={(tr) => {
            setSelectedTradeForReplay(null);
            handleViewTradeOnTradingView(tr);
          }}
        />
      )}

      {/* Pair Manager Modal */}
      {isPairManagerOpen && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto bg-black/80 backdrop-blur-sm p-3 sm:p-4">
          <PairManager onClose={() => setIsPairManagerOpen(false)} />
        </div>
      )}
    </div>
  );
};
