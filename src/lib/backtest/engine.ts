import { StrategyDefinition } from './strategySchema';
import { validateStrictStrategy } from './validateStrictStrategy';
import { hashCandles } from './hash';
import { Instrument } from '../instruments/registry';
import { Candle } from '../marketData/qualityReport';
import { resampleCandles } from '../marketData/resampler';
import {
  detectSwings,
  detectFairValueGap,
  detectMarketStructureShift,
  detectOrderBlocks,
  detectCausalLiquiditySweeps,
  SweepReferenceMode,
} from '../detectors';
import { calculateEMA, calculateATR, calculateRSI } from '../indicators';

export class BacktestCancelledError extends Error {
  constructor(message: string = 'Backtest execution cancelled') {
    super(message);
    this.name = 'BacktestCancelledError';
  }
}

export interface BacktestRuntimeOptions {
  onProgress?: (info: { processedBars: number; totalBars: number; percent: number }) => void;
  shouldCancel?: () => boolean;
}

export interface BacktestConfig {
  strategy: StrategyDefinition;
  instruments: Instrument[];
  candlesBySymbol: Record<string, Candle[]>;
  conversionCandlesBySymbol?: Record<string, Candle[]>;
  ltfCandlesBySymbol?: Record<string, Candle[]>;
  initialBalance: number;
  sizingModel: 'riskPercent' | 'riskUSD' | 'fixedLots' | 'percentInitial';
  sizingValue: number;
  sameBarResolution: 'stopFirst' | 'targetFirst' | 'lowerTimeframe';
  costs: {
    spreadPips: number;
    commissionPerLotUSD: number;
    slippagePips: number;
    swapPerNightUSD?: number;
  };
  propMode?: {
    enabled: boolean;
    dailyLossLimitPercent: number;
    maxDrawdownPercent: number;
    trailingDrawdown: boolean;
    profitTargetUSD: number;
    minTradingDays: number;
  };
  newsFilterEvents?: Array<{ timestamp: number; currency: string; impact: string }>;
  newsFilterConfig?: {
    fileName?: string;
    windowMinutes?: number;
    impacts?: string[];
  };
}

export interface BacktestTrade {
  id: string;
  symbol: string;
  direction: 'BUY' | 'SELL';
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  exitPrice: number;
  stopLossPrice: number;
  takeProfitPrice: number;
  lots: number;
  riskUSD: number;
  grossPnlUSD: number;
  costsUSD: number;
  netPnlUSD: number;
  realizedR: number;
  maeR: number;
  mfeR: number;
  barsHeld: number;
  exitReason: 'TAKE_PROFIT' | 'STOP_LOSS' | 'TRAILING_STOP' | 'BREAKEVEN' | 'TIME_STOP' | 'PARTIAL_CLOSE' | 'PROP_BREACH' | 'END_OF_DATA';
  sameBarAmbiguity: boolean;
  ruleTriggers: string[];
  positionId: string;
  initialStopPrice: number;
}

export type PropStatus = 'DISABLED' | 'IN_PROGRESS' | 'PASSED' | 'FAILED_DAILY_LOSS' | 'FAILED_MAX_DRAWDOWN';

export interface PropStepInput {
  status: PropStatus;
  propMode: NonNullable<BacktestConfig['propMode']>;
  initialBalance: number;
  dailyStartBalance: number;
  peakClosedBalance: number;
  currentBalance: number;
  tradingDays: number;
  timestamp: number;
}

export interface PropStepResult {
  status: PropStatus;
  propPass: boolean;
  propEventDate?: number;
  reason?: string;
}

export interface BacktestResult {
  runHash: string;
  dataFingerprint: string;
  config: BacktestConfig;
  initialBalance: number;
  finalBalance: number;
  totalNetPnlUSD: number;
  returnPercent: number;
  totalTrades: number;
  totalRows: number;
  winningTrades: number;
  losingTrades: number;
  winRatePercent: number;
  profitFactor: number;
  expectancyR: number;
  expectancyUSD: number;
  maxDrawdownUSD: number;
  maxDrawdownPercent: number;
  sameBarAmbiguityCount: number;
  propPass: boolean;
  propStatus: PropStatus;
  propEventDate?: number;
  tradingDays: number;
  propBreachReason?: string;
  newsFilterStatus: {
    enabled: boolean;
    fileName?: string;
    eventCount: number;
    blockedEntriesCount: number;
    windowMinutes: number;
    reason: string;
  };
  skippedInstruments: Array<{ symbol: string; reason: string }>;
  trades: BacktestTrade[];
  equityCurve: Array<{ timestamp: number; equity: number; drawdownUSD: number }>;
}

function normalizePairSymbol(sym: string): string {
  const cleaned = sym.trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (cleaned.length === 6) {
    return `${cleaned.slice(0, 3)}/${cleaned.slice(3, 6)}`;
  }
  return sym.trim().toUpperCase();
}

function getQuoteCurrency(inst: Instrument): string {
  const explicit = inst.quoteCurrency?.trim().toUpperCase();
  if (explicit) return explicit;
  const upper = inst.symbol.trim().toUpperCase();
  if (upper.includes('/')) {
    return upper.split('/')[1].trim() || 'USD';
  }
  const cleaned = upper.replace(/[^A-Z]/g, '');
  if (cleaned.length === 6) return cleaned.slice(3, 6);
  return 'USD';
}

export interface ConversionPairSpec {
  requiredPair: string;
  operation: 'divide' | 'multiply';
}

export function getRequiredConversionPair(inst: Instrument): ConversionPairSpec | null {
  const quote = getQuoteCurrency(inst);
  if (quote === 'USD') return null;
  if (quote === 'GBP' || quote === 'EUR' || quote === 'AUD' || quote === 'NZD') {
    return { requiredPair: `${quote}/USD`, operation: 'multiply' };
  }
  // JPY, CAD, CHF and other USD/Q pairs divide by the USD/Q exchange rate
  return { requiredPair: `USD/${quote}`, operation: 'divide' };
}

/**
 * Pure state-machine transition evaluator for Prop Firm mode.
 * Closed-trade balance only. Evaluates failures before target pass.
 */
export function evaluatePropStep(input: PropStepInput): PropStepResult {
  const {
    status,
    propMode,
    initialBalance,
    dailyStartBalance,
    peakClosedBalance,
    currentBalance,
    tradingDays,
    timestamp,
  } = input;

  if (!propMode.enabled || status === 'DISABLED') {
    return { status: 'DISABLED', propPass: true };
  }
  if (status === 'FAILED_DAILY_LOSS' || status === 'FAILED_MAX_DRAWDOWN') {
    return { status, propPass: false };
  }
  if (status === 'PASSED') {
    return { status: 'PASSED', propPass: true };
  }

  // 1. Daily loss limit check (loss relative to UTC start-of-day balance)
  const dailyLossUSD = dailyStartBalance - currentBalance;
  const dailyLossPct = dailyStartBalance > 0 ? (dailyLossUSD / dailyStartBalance) * 100 : 0;
  if (dailyLossPct >= propMode.dailyLossLimitPercent - 1e-9) {
    return {
      status: 'FAILED_DAILY_LOSS',
      propPass: false,
      propEventDate: timestamp,
      reason: `Daily Loss Limit breached: ${dailyLossPct.toFixed(2)}% >= ${propMode.dailyLossLimitPercent}% limit`,
    };
  }

  // 2. Max drawdown check (static floor vs trailing peak closed-trade balance floor)
  const staticFloor = initialBalance * ((100 - propMode.maxDrawdownPercent) / 100);
  const trailingFloor = peakClosedBalance * ((100 - propMode.maxDrawdownPercent) / 100);
  const activeFloor = propMode.trailingDrawdown ? trailingFloor : staticFloor;
  if (currentBalance <= activeFloor + 1e-6) {
    const refBalance = propMode.trailingDrawdown ? peakClosedBalance : initialBalance;
    const ddPct = refBalance > 0 ? ((refBalance - currentBalance) / refBalance) * 100 : 0;
    return {
      status: 'FAILED_MAX_DRAWDOWN',
      propPass: false,
      propEventDate: timestamp,
      reason: `Max Drawdown breached (${propMode.trailingDrawdown ? 'trailing' : 'static'}): balance $${currentBalance.toFixed(2)} <= floor $${activeFloor.toFixed(2)} (${ddPct.toFixed(2)}% >= ${propMode.maxDrawdownPercent}% limit)`,
    };
  }

  // 3. Profit target & min trading days check
  const netPnlUSD = currentBalance - initialBalance;
  if (netPnlUSD >= propMode.profitTargetUSD - 1e-6 && tradingDays >= propMode.minTradingDays) {
    return {
      status: 'PASSED',
      propPass: true,
      propEventDate: timestamp,
    };
  }

  return { status: 'IN_PROGRESS', propPass: true };
}

/**
 * Accurately calculate pip value in USD for USD-quote and converted non-USD quote instruments.
 */
export function calculatePipValueUSD(inst: Instrument, conversionRate?: number): number {
  const rawQuotePipVal = inst.contractSize * inst.pipSize;
  const spec = getRequiredConversionPair(inst);
  if (!spec) {
    return rawQuotePipVal;
  }
  if (!conversionRate || conversionRate <= 0 || !Number.isFinite(conversionRate)) {
    throw new Error(`Missing or invalid conversion rate for required pair "${spec.requiredPair}" (${inst.symbol}).`);
  }
  return spec.operation === 'multiply' ? rawQuotePipVal * conversionRate : rawQuotePipVal / conversionRate;
}

function findLatestCandleIndexAtOrBefore(candles: Candle[], targetTs: number): number {
  let lo = 0;
  let hi = candles.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].timestamp <= targetTs) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

function findFirstCandleIndexAtOrAfter(candles: Candle[], targetTs: number): number {
  let lo = 0;
  let hi = candles.length - 1;
  let ans = candles.length;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].timestamp >= targetTs) {
      ans = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return ans;
}

/**
 * Hash Generator for Determinism including candle rolling hash and full instrument specs
 */
export function generateRunHash(config: BacktestConfig, dataFingerprint: string): string {
  const str = JSON.stringify({
    strat: config.strategy,
    instSpecs: config.instruments,
    bal: config.initialBalance,
    sizing: config.sizingModel,
    sVal: config.sizingValue,
    res: config.sameBarResolution,
    costs: config.costs,
    prop: config.propMode,
    fp: dataFingerprint,
    engineVersion: 'v6.1',
  });

  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

const DAY_MS = 86_400_000;

interface ParsedSessionRange {
  startMinutes: number;
  endMinutes: number;
}

function parseSessions(sessions?: Array<{ startUTC: string; endUTC: string }>): ParsedSessionRange[] {
  if (!sessions || sessions.length === 0) return [];
  return sessions.map((s) => {
    const [startH, startM] = s.startUTC.split(':').map(Number);
    const [endH, endM] = s.endUTC.split(':').map(Number);
    return {
      startMinutes: (startH || 0) * 60 + (startM || 0),
      endMinutes: (endH || 0) * 60 + (endM || 0),
    };
  });
}

function isTimestampInSessionFast(timestamp: number, parsed: ParsedSessionRange[]): boolean {
  if (parsed.length === 0) return true;
  const msIntoDay = ((timestamp % DAY_MS) + DAY_MS) % DAY_MS;
  const currentMinutes = Math.floor(msIntoDay / 60_000);
  for (let i = 0; i < parsed.length; i++) {
    const { startMinutes, endMinutes } = parsed[i];
    if (startMinutes <= endMinutes) {
      if (currentMinutes >= startMinutes && currentMinutes <= endMinutes) return true;
    } else {
      if (currentMinutes >= startMinutes || currentMinutes <= endMinutes) return true;
    }
  }
  return false;
}

const HTF_DURATION_MS: Record<string, number> = {
  '5m': 300_000,
  '15m': 900_000,
  '30m': 1_800_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1D': 86_400_000,
};

export function runDeterministicBacktest(
  config: BacktestConfig,
  runtimeOptions?: BacktestRuntimeOptions
): BacktestResult {
  const hasNewsEvents = Boolean(config.newsFilterEvents && config.newsFilterEvents.length > 0);
  // Validate Strategy Capabilities
  const valRes = validateStrictStrategy(config.strategy, {
    hasNewsEvents,
    allowDisabledNewsFilter: true,
  });
  if (!valRes.valid) {
    const msg = valRes.unsupportedItems.map((item) => `Unsupported feature: ${item}`).join('; ');
    throw new Error(`Strategy validation failed: ${msg}`);
  }

  const {
    strategy,
    instruments,
    candlesBySymbol,
    initialBalance,
    sizingModel,
    sizingValue,
    sameBarResolution,
    costs,
    propMode,
  } = config;

  let currentBalance = initialBalance;
  let peakBalance = initialBalance;
  let dailyStartBalance = initialBalance;
  let currentDayKey = -1;

  let maxDrawdownUSD = 0;
  let maxDrawdownPercent = 0;
  let sameBarAmbiguityCount = 0;
  let propPass = true;
  let propStatus: PropStatus = propMode?.enabled ? 'IN_PROGRESS' : 'DISABLED';
  let propEventDate: number | undefined;
  let propBreachReason: string | undefined;
  const closedTradingDayKeys = new Set<number>();
  const isPropFailed = () => propStatus === 'FAILED_DAILY_LOSS' || propStatus === 'FAILED_MAX_DRAWDOWN';
  const isPropHaltedForNewEntries = () => propStatus !== 'DISABLED' && propStatus !== 'IN_PROGRESS';

  const trades: BacktestTrade[] = [];
  const skippedInstruments: Array<{ symbol: string; reason: string }> = [];

  // Normalized lookup for optional conversion & lower-timeframe candle series
  const normalizedConvCandles = new Map<string, Candle[]>();
  if (config.conversionCandlesBySymbol) {
    for (const key of Object.keys(config.conversionCandlesBySymbol).sort()) {
      const series = config.conversionCandlesBySymbol[key];
      if (series && series.length > 0) {
        normalizedConvCandles.set(
          normalizePairSymbol(key),
          [...series].sort((a, b) => a.timestamp - b.timestamp)
        );
      }
    }
  }

  const normalizedLtfCandles = new Map<string, Candle[]>();
  if (config.ltfCandlesBySymbol) {
    for (const key of Object.keys(config.ltfCandlesBySymbol).sort()) {
      const series = config.ltfCandlesBySymbol[key];
      if (series && series.length > 0) {
        normalizedLtfCandles.set(
          normalizePairSymbol(key),
          [...series].sort((a, b) => a.timestamp - b.timestamp)
        );
      }
    }
  }

  // Compute data fingerprint with full candle OHLCV rolling checksum via hashCandles
  const dataFpParts: string[] = [];
  for (const inst of instruments) {
    const candles = candlesBySymbol[inst.symbol] || [];
    if (candles.length < 30) {
      skippedInstruments.push({
        symbol: inst.symbol,
        reason: `Insufficient candles (${candles.length} bars provided; minimum 30 required)`,
      });
      continue;
    }

    const rollingHash = hashCandles(candles);
    dataFpParts.push(`${inst.symbol}:${candles.length}:${candles[0].timestamp}:${candles[candles.length - 1].timestamp}:${rollingHash}`);
  }

  if (dataFpParts.length === 0) {
    throw new Error('Zero usable instruments available for backtesting. Please select instruments with valid candle data.');
  }

  // Upfront validation of required conversion pairs and lower-timeframe series (no silent fallback)
  const instConversionMap = new Map<string, { spec: ConversionPairSpec | null; candles: Candle[] | null }>();
  const instLtfMap = new Map<string, Candle[] | null>();

  for (const inst of instruments) {
    const candles = candlesBySymbol[inst.symbol] || [];
    if (candles.length < 30) continue;

    const spec = getRequiredConversionPair(inst);
    if (spec) {
      const explicitSeries = normalizedConvCandles.get(spec.requiredPair);
      const selfMatches = normalizePairSymbol(inst.symbol) === spec.requiredPair;
      const convSeries = explicitSeries || (selfMatches ? candles : null);
      if (!convSeries || convSeries.length === 0) {
        throw new Error(
          `Missing required conversion candle series "${spec.requiredPair}" for non-USD quote instrument "${inst.symbol}".`
        );
      }
      instConversionMap.set(inst.symbol, { spec, candles: convSeries });
    } else {
      instConversionMap.set(inst.symbol, { spec: null, candles: null });
    }

    if (sameBarResolution === 'lowerTimeframe') {
      const ltfSeries =
        config.ltfCandlesBySymbol?.[inst.symbol] && config.ltfCandlesBySymbol[inst.symbol].length > 0
          ? [...config.ltfCandlesBySymbol[inst.symbol]].sort((a, b) => a.timestamp - b.timestamp)
          : normalizedLtfCandles.get(normalizePairSymbol(inst.symbol)) || null;
      if (!ltfSeries || ltfSeries.length === 0) {
        throw new Error(
          `lowerTimeframe same-bar resolution requires lower-timeframe candles in ltfCandlesBySymbol for "${inst.symbol}".`
        );
      }
      instLtfMap.set(inst.symbol, ltfSeries);
    } else {
      instLtfMap.set(inst.symbol, null);
    }
  }

  if (normalizedConvCandles.size > 0) {
    for (const convKey of Array.from(normalizedConvCandles.keys()).sort()) {
      const convSeries = normalizedConvCandles.get(convKey)!;
      const rollingHash = hashCandles(convSeries);
      dataFpParts.push(`conv:${convKey}:${convSeries.length}:${convSeries[0].timestamp}:${convSeries[convSeries.length - 1].timestamp}:${rollingHash}`);
    }
  }
  if (normalizedLtfCandles.size > 0) {
    for (const ltfKey of Array.from(normalizedLtfCandles.keys()).sort()) {
      const ltfSeries = normalizedLtfCandles.get(ltfKey)!;
      const rollingHash = hashCandles(ltfSeries);
      dataFpParts.push(`ltf:${ltfKey}:${ltfSeries.length}:${ltfSeries[0].timestamp}:${ltfSeries[ltfSeries.length - 1].timestamp}:${rollingHash}`);
    }
  }

  if (hasNewsEvents && config.newsFilterEvents) {
    const evs = [...config.newsFilterEvents].sort((a, b) => a.timestamp - b.timestamp);
    dataFpParts.push(
      `news:${evs.length}:${evs[0].timestamp}:${evs[evs.length - 1].timestamp}:${config.newsFilterConfig?.windowMinutes ?? ''}:${config.newsFilterConfig?.fileName || ''}`
    );
  }

  const dataFingerprint = dataFpParts.join('|');
  const runHash = generateRunHash(config, dataFingerprint);

  const strategyNewsFilter = strategy.filters?.find((f) => f.type === 'newsFilter');
  const newsWindowMinutes = Math.max(
    0,
    config.newsFilterConfig?.windowMinutes ?? strategyNewsFilter?.value ?? 30
  );
  const newsWindowMs = newsWindowMinutes * 60_000;
  const allowedNewsImpacts = new Set(
    (config.newsFilterConfig?.impacts && config.newsFilterConfig.impacts.length > 0
      ? config.newsFilterConfig.impacts
      : ['HIGH']
    ).map((x) => x.toUpperCase())
  );
  const newsEventsList = hasNewsEvents ? config.newsFilterEvents! : [];
  let newsBlockedEntriesCount = 0;

  function isBlockedByHistoricalNews(inst: Instrument, ts: number): boolean {
    if (!hasNewsEvents || newsEventsList.length === 0) return false;
    const norm = normalizePairSymbol(inst.symbol);
    const [pairBase, pairQuote] = norm.includes('/') ? norm.split('/') : [norm, 'USD'];
    const baseCcy = (pairBase || '').toUpperCase();
    const quoteCcy = (inst.quoteCurrency || pairQuote || '').toUpperCase();

    for (const evt of newsEventsList) {
      if (!allowedNewsImpacts.has(String(evt.impact || 'HIGH').toUpperCase())) continue;
      const evtCcy = String(evt.currency || '').toUpperCase();
      if (evtCcy !== 'ALL' && evtCcy !== baseCcy && evtCcy !== quoteCcy) continue;
      if (Math.abs(ts - evt.timestamp) <= newsWindowMs) {
        return true;
      }
    }
    return false;
  }

  const htfFilters = (strategy.filters || []).filter((f) => f.type === 'htfTrend');

  // Equity Curve initialized deterministically at first candle timestamp
  const firstTimestamp = instruments.map((i) => candlesBySymbol[i.symbol]?.[0]?.timestamp).filter(Boolean)[0] || 0;
  const equityCurve: Array<{ timestamp: number; equity: number; drawdownUSD: number }> = [
    { timestamp: firstTimestamp, equity: initialBalance, drawdownUSD: 0 },
  ];

  // Feature activation flags derived from strategy rules (skip unnecessary detectors on huge datasets)
  const entryConditions = strategy.entry.allOf || [];
  const needFvg =
    entryConditions.length === 0 ||
    strategy.entry.orderType === 'limit' ||
    entryConditions.some((c) => c.type === 'fairValueGap');
  const fvgMinAtr = entryConditions.find((c) => c.type === 'fairValueGap')?.minSizeAtr ?? 0.2;
  const needMss = entryConditions.length === 0 || entryConditions.some((c) => c.type === 'marketStructureShift');
  const obCond = entryConditions.find((c) => c.type === 'orderBlock');
  const needOb = Boolean(obCond);
  const sweepCond = entryConditions.find((c) => c.type === 'liquiditySweep');
  const needSweep = Boolean(sweepCond);
  const needRsi = entryConditions.some((c) => c.type === 'indicator' && (c.indicatorName || '').toUpperCase() === 'RSI');
  const trailingMgmt = strategy.management?.find((m) => m.type === 'trailingStop');
  const needSwings =
    needMss ||
    needSweep ||
    strategy.stopLoss.type === 'structure' ||
    trailingMgmt?.trailMode === 'swing';

  const parsedSessions = parseSessions(strategy.sessions);
  const maxTradesLimit = strategy.filters?.find((f) => f.type === 'maxTradesPerDay')?.value ?? 0;

  // Pre-calculate indicators & indexed detectors per instrument
  interface InstRuntimeData {
    inst: Instrument;
    candles: Candle[];
    swings: ReturnType<typeof detectSwings>;
    fvgByConfirmBar: Array<ReturnType<typeof detectFairValueGap>[number] | undefined>;
    mssByConfirmBar: Array<ReturnType<typeof detectMarketStructureShift>[number] | undefined>;
    sweepByBar: Array<ReturnType<typeof detectCausalLiquiditySweeps>[number] | undefined>;
    orderBlocks: ReturnType<typeof detectOrderBlocks>;
    mitigatedObIndices: Set<number>;
    atrSeries: (number | null)[];
    rsiSeries: (number | null)[];
    htfSeriesList: Array<{
      durationMs: number;
      directionMode: 'withTrend' | 'counterTrend';
      candles: Candle[];
      emaSeries: (number | null)[];
    }>;
  }

  const instDataMap = new Map<string, InstRuntimeData>();
  const instDataList: InstRuntimeData[] = [];

  for (const inst of instruments) {
    const candles = candlesBySymbol[inst.symbol] || [];
    if (candles.length < 30) continue;

    const atrSeries = calculateATR(candles, 14);
    const swings = needSwings ? detectSwings(candles, 3, 3) : [];
    const mssList = needMss ? detectMarketStructureShift(candles, swings) : [];
    const fvgList = needFvg ? detectFairValueGap(candles, fvgMinAtr) : [];
    const orderBlocks = needOb
      ? detectOrderBlocks(candles, {
          lookbackBars: obCond?.lookbackBars ?? 10,
          minSizeAtr: obCond?.minSizeAtr ?? 1.0,
          atrSeries,
        })
      : [];
    const sweepList = needSweep
      ? detectCausalLiquiditySweeps(candles, {
          reference: (sweepCond?.reference as SweepReferenceMode) || 'all',
          toleranceAtr: sweepCond?.minSizeAtr ?? 0.2,
          swings,
          atrSeries,
        })
      : [];

    const fvgByConfirmBar = new Array(candles.length);
    for (let k = 0; k < fvgList.length; k++) {
      const f = fvgList[k];
      if (fvgByConfirmBar[f.confirmationBarIndex] === undefined) {
        fvgByConfirmBar[f.confirmationBarIndex] = f;
      }
    }

    const mssByConfirmBar = new Array(candles.length);
    for (let k = 0; k < mssList.length; k++) {
      const m = mssList[k];
      if (mssByConfirmBar[m.confirmationBarIndex] === undefined) {
        mssByConfirmBar[m.confirmationBarIndex] = m;
      }
    }

    const sweepByBar = new Array(candles.length);
    for (let k = 0; k < sweepList.length; k++) {
      const swp = sweepList[k];
      if (sweepByBar[swp.index] === undefined) {
        sweepByBar[swp.index] = swp;
      }
    }

    let rsiSeries: (number | null)[] = [];
    if (needRsi) {
      const closes = new Array<number>(candles.length);
      for (let k = 0; k < candles.length; k++) closes[k] = candles[k].close;
      rsiSeries = calculateRSI(closes, 14);
    }

    const htfSeriesList = htfFilters.map((f) => {
      const tf = f.timeframe || '4h';
      const period = f.period || 50;
      const durationMs = HTF_DURATION_MS[tf] || 14_400_000;
      const resampled = resampleCandles(candles, tf);
      const htfEma = calculateEMA(
        resampled.map((c) => c.close),
        period
      );
      return {
        durationMs,
        directionMode: (f.direction === 'counterTrend' ? 'counterTrend' : 'withTrend') as 'withTrend' | 'counterTrend',
        candles: resampled,
        emaSeries: htfEma,
      };
    });

    const dataObj: InstRuntimeData = {
      inst,
      candles,
      swings,
      fvgByConfirmBar,
      mssByConfirmBar,
      sweepByBar,
      orderBlocks,
      mitigatedObIndices: new Set<number>(),
      atrSeries,
      rsiSeries,
      htfSeriesList,
    };
    instDataMap.set(inst.symbol, dataObj);
    instDataList.push(dataObj);
  }

  // Active positions & Pending limit orders state per symbol
  interface ActivePosition {
    id: string;
    symbol: string;
    direction: 'BUY' | 'SELL';
    entryBarIndex: number;
    entryTime: number;
    entryPrice: number;
    initialStopPrice: number;
    initialStopDist: number;
    stopLossPrice: number;
    takeProfitPrice: number;
    lots: number;
    riskUSD: number;
    originalLots: number;
    originalRiskUSD: number;
    highestPrice: number;
    lowestPrice: number;
    ruleTriggers: string[];
    isBreakevenSet?: boolean;
    isPartialClosed?: boolean;
    isTrailingStopActive?: boolean;
  }

  interface PendingLimitOrder {
    id: string;
    symbol: string;
    direction: 'BUY' | 'SELL';
    limitPrice: number;
    expiresAtIndex: number;
    ruleTriggers: string[];
  }

  const activePositionsMap = new Map<string, ActivePosition>();
  const pendingLimitOrdersMap = new Map<string, PendingLimitOrder>();
  let dailyAccountTradesCount = 0;

  // Per-instrument cursors for zero-allocation k-way chronological iteration
  const numInsts = instDataList.length;
  const cursors = new Int32Array(numInsts);
  const swingLowPointers = new Int32Array(numInsts);
  const swingHighPointers = new Int32Array(numInsts);
  const lastConfirmedSwingLow: Array<{ price: number; index: number } | null> = new Array(numInsts).fill(null);
  const lastConfirmedSwingHigh: Array<{ price: number; index: number } | null> = new Array(numInsts).fill(null);
  let totalBarsToProcess = 0;
  for (let k = 0; k < numInsts; k++) {
    cursors[k] = 10;
    if (instDataList[k].candles.length > 10) {
      totalBarsToProcess += instDataList[k].candles.length - 10;
    }
  }

  function getPipValueUSDAtPrevBar(inst: Instrument, candles: Candle[], barIndex: number): number {
    const convInfo = instConversionMap.get(inst.symbol);
    if (!convInfo || !convInfo.spec || !convInfo.candles) {
      return calculatePipValueUSD(inst);
    }
    const prevIdx = Math.max(0, barIndex - 1);
    const prevExecTs = candles[prevIdx].timestamp;
    const convIdx = findLatestCandleIndexAtOrBefore(convInfo.candles, prevExecTs);
    if (convIdx < 0) {
      throw new Error(
        `No closed conversion bar for "${convInfo.spec.requiredPair}" at or before bar timestamp ${prevExecTs} for "${inst.symbol}".`
      );
    }
    return calculatePipValueUSD(inst, convInfo.candles[convIdx].close);
  }

  // Writes ONE trade row for `closedLots` lots and updates balance, drawdown, equity curve and prop checks.
  function recordClosedTrade(
    pos: ActivePosition,
    inst: Instrument,
    bar: Candle,
    i: number,
    candles: Candle[],
    exitPrice: number,
    closedLots: number,
    exitReason: BacktestTrade['exitReason'],
    ambiguity: boolean,
    suppressPropTransition: boolean = false
  ) {
    const { direction, entryPrice, stopLossPrice, takeProfitPrice, initialStopDist } = pos;
    const pipsDiff = direction === 'BUY' ? (exitPrice - entryPrice) / inst.pipSize : (entryPrice - exitPrice) / inst.pipSize;
    const pipValueUSD = getPipValueUSDAtPrevBar(inst, candles, i);
    const grossPnlUSD = pipsDiff * pipValueUSD * closedLots;

    const spreadCostUSD = costs.spreadPips * pipValueUSD * closedLots;
    const commissionUSD = costs.commissionPerLotUSD * closedLots;
    const totalCostsUSD = spreadCostUSD + commissionUSD;

    const netPnlUSD = grossPnlUSD - totalCostsUSD;
    const realizedR = pos.originalRiskUSD > 0 ? netPnlUSD / pos.originalRiskUSD : 0;
    const rowRiskUSD = pos.originalRiskUSD * (closedLots / pos.originalLots);

    const barsHeld = i - pos.entryBarIndex;
    const maePrice = direction === 'BUY' ? pos.lowestPrice : pos.highestPrice;
    const mfePrice = direction === 'BUY' ? pos.highestPrice : pos.lowestPrice;
    const maeR = initialStopDist > 0 ? Math.abs(entryPrice - maePrice) / initialStopDist : 0;
    const mfeR = initialStopDist > 0 ? Math.abs(mfePrice - entryPrice) / initialStopDist : 0;

    trades.push({
      id: closedLots === pos.originalLots ? pos.id : `${pos.id}-${trades.length}`,
      symbol: inst.symbol,
      direction,
      entryTime: pos.entryTime,
      exitTime: bar.timestamp,
      entryPrice: Number(entryPrice.toFixed(inst.decimals)),
      exitPrice: Number(exitPrice.toFixed(inst.decimals)),
      stopLossPrice: Number(stopLossPrice.toFixed(inst.decimals)),
      takeProfitPrice: Number(takeProfitPrice.toFixed(inst.decimals)),
      lots: closedLots,
      riskUSD: Number(rowRiskUSD.toFixed(2)),
      grossPnlUSD: Number(grossPnlUSD.toFixed(2)),
      costsUSD: Number(totalCostsUSD.toFixed(2)),
      netPnlUSD: Number(netPnlUSD.toFixed(2)),
      realizedR: Number(realizedR.toFixed(2)),
      maeR: Number(maeR.toFixed(2)),
      mfeR: Number(mfeR.toFixed(2)),
      barsHeld,
      exitReason,
      sameBarAmbiguity: ambiguity,
      ruleTriggers: pos.ruleTriggers,
      positionId: pos.id,
      initialStopPrice: Number(pos.initialStopPrice.toFixed(inst.decimals)),
    });
    currentBalance += netPnlUSD;

    const closedDayKey = Math.floor(bar.timestamp / DAY_MS);
    closedTradingDayKeys.add(closedDayKey);

    if (currentBalance > peakBalance) {
      peakBalance = currentBalance;
    } else {
      const ddUSD = peakBalance - currentBalance;
      const ddPct = (ddUSD / peakBalance) * 100;
      if (ddUSD > maxDrawdownUSD) maxDrawdownUSD = ddUSD;
      if (ddPct > maxDrawdownPercent) maxDrawdownPercent = ddPct;
    }

    equityCurve.push({
      timestamp: bar.timestamp,
      equity: Number(currentBalance.toFixed(2)),
      drawdownUSD: Number((peakBalance - currentBalance).toFixed(2)),
    });

    // Prop Firm State Machine
    if (propMode?.enabled && !suppressPropTransition) {
      const step = evaluatePropStep({
        status: propStatus,
        propMode,
        initialBalance,
        dailyStartBalance,
        peakClosedBalance: peakBalance,
        currentBalance,
        tradingDays: closedTradingDayKeys.size,
        timestamp: bar.timestamp,
      });
      if (step.status !== propStatus) {
        propStatus = step.status;
        propPass = step.propPass;
        propEventDate = step.propEventDate;
        if (step.reason) propBreachReason = step.reason;
        if (step.status === 'PASSED') {
          pendingLimitOrdersMap.clear();
        }
      }
    }
  }

  function closeAllOpenPositionsOnPropBreach(breachTimestamp: number) {
    pendingLimitOrdersMap.clear();
    const openEntries = Array.from(activePositionsMap.entries());
    for (const [sym, openPos] of openEntries) {
      activePositionsMap.delete(sym);
      const symData = instDataMap.get(sym);
      if (!symData) continue;
      const closeIdx = findLatestCandleIndexAtOrBefore(symData.candles, breachTimestamp);
      if (closeIdx < 0) continue;
      const closeBar = symData.candles[closeIdx];
      recordClosedTrade(
        openPos,
        symData.inst,
        closeBar,
        closeIdx,
        symData.candles,
        closeBar.close,
        openPos.lots,
        'PROP_BREACH',
        false,
        true
      );
    }
  }

  function resolveSameBarWithLtf(
    pos: ActivePosition,
    inst: Instrument,
    bar: Candle,
    i: number,
    candles: Candle[],
    spreadOffset: number,
    allowTargetHit: boolean
  ): { outcome: 'STOP_LOSS' | 'TAKE_PROFIT'; hitBarOpen?: number } {
    const ltfSeries = instLtfMap.get(inst.symbol);
    if (!ltfSeries || ltfSeries.length === 0) {
      throw new Error(
        `lowerTimeframe same-bar resolution requires lower-timeframe candles in ltfCandlesBySymbol for "${inst.symbol}".`
      );
    }
    const barStart = bar.timestamp;
    const barEnd = i + 1 < candles.length
      ? candles[i + 1].timestamp
      : bar.timestamp + (i > 0 ? candles[i].timestamp - candles[i - 1].timestamp : 60_000);

    const startIdx = findFirstCandleIndexAtOrAfter(ltfSeries, barStart);
    for (let k = startIdx; k < ltfSeries.length; k++) {
      const sub = ltfSeries[k];
      if (sub.timestamp >= barEnd) break;
      let subHitSL = false;
      let subHitTP = false;
      if (pos.direction === 'BUY') {
        if (sub.low <= pos.stopLossPrice) subHitSL = true;
        if (allowTargetHit && sub.high >= pos.takeProfitPrice) subHitTP = true;
      } else {
        if (sub.high + spreadOffset >= pos.stopLossPrice) subHitSL = true;
        if (allowTargetHit && sub.low + spreadOffset <= pos.takeProfitPrice) subHitTP = true;
      }
      if (subHitSL) {
        return { outcome: 'STOP_LOSS', hitBarOpen: sub.open };
      }
      if (subHitTP) {
        return { outcome: 'TAKE_PROFIT', hitBarOpen: sub.open };
      }
    }
    return { outcome: 'STOP_LOSS', hitBarOpen: bar.open };
  }

  // Helper function to manage active position SL/TP/Management. Returns true when the position was fully closed.
  function managePosition(
    pos: ActivePosition,
    inst: Instrument,
    bar: Candle,
    i: number,
    candles: Candle[],
    atrSeries: (number | null)[],
    instIdx: number,
    allowTargetHit: boolean = true
  ): boolean {
    const { direction, entryPrice, stopLossPrice, takeProfitPrice, initialStopDist, isBreakevenSet } = pos;
    const isEntryBar = i === pos.entryBarIndex;
    let isHitSL = false;
    let isHitTP = false;
    let ambiguity = false;
    let ltfHitBarOpen: number | undefined;

    const spreadOffset = costs.spreadPips * inst.pipSize;

    if (direction === 'BUY') {
      if (bar.low <= stopLossPrice) isHitSL = true;
      if (bar.high >= takeProfitPrice) isHitTP = true;
    } else {
      const askHigh = bar.high + spreadOffset;
      const askLow = bar.low + spreadOffset;
      if (askHigh >= stopLossPrice) isHitSL = true;
      if (askLow <= takeProfitPrice) isHitTP = true;
    }

    if (!allowTargetHit) isHitTP = false;

    let isTimeStopHit = false;
    if (!isEntryBar && strategy.management) {
      for (const mgmt of strategy.management) {
        if (mgmt.type === 'timeStop') {
          const barsHeld = i - pos.entryBarIndex;
          if (barsHeld >= (mgmt.barsLimit || 20)) {
            isTimeStopHit = true;
          }
        }
      }
    }

    if (isHitSL && isHitTP && !isTimeStopHit) {
      ambiguity = true;
      sameBarAmbiguityCount++;
      if (sameBarResolution === 'stopFirst') {
        isHitTP = false;
      } else if (sameBarResolution === 'targetFirst') {
        isHitSL = false;
      } else {
        const ltfResult = resolveSameBarWithLtf(pos, inst, bar, i, candles, spreadOffset, allowTargetHit);
        ltfHitBarOpen = ltfResult.hitBarOpen;
        if (ltfResult.outcome === 'TAKE_PROFIT') {
          isHitSL = false;
          isHitTP = true;
        } else {
          isHitSL = true;
          isHitTP = false;
        }
      }
    }

    if (isHitSL || isHitTP || isTimeStopHit || i === candles.length - 1) {
      let exitReason: BacktestTrade['exitReason'] = 'END_OF_DATA';
      if (isTimeStopHit) {
        exitReason = 'TIME_STOP';
      } else if (isHitSL) {
        exitReason = pos.isTrailingStopActive ? 'TRAILING_STOP' : isBreakevenSet ? 'BREAKEVEN' : 'STOP_LOSS';
      } else if (isHitTP) {
        exitReason = 'TAKE_PROFIT';
      }

      const refOpen = ltfHitBarOpen !== undefined ? ltfHitBarOpen : bar.open;
      let rawExitPrice = bar.close;
      if (isTimeStopHit) {
        rawExitPrice = bar.close;
      } else if (isHitSL) {
        if (direction === 'BUY') {
          rawExitPrice = Math.min(stopLossPrice, refOpen);
        } else {
          rawExitPrice = Math.max(stopLossPrice, refOpen + spreadOffset);
        }
      } else if (isHitTP) {
        if (direction === 'BUY') {
          rawExitPrice = Math.max(takeProfitPrice, refOpen);
        } else {
          rawExitPrice = Math.min(takeProfitPrice, refOpen + spreadOffset);
        }
      }

      const slippageVal = (isHitSL || isTimeStopHit) ? costs.slippagePips * inst.pipSize : 0;
      const exitPrice = direction === 'BUY' ? rawExitPrice - slippageVal : rawExitPrice + slippageVal;

      recordClosedTrade(pos, inst, bar, i, candles, exitPrice, pos.lots, exitReason, ambiguity);
      activePositionsMap.delete(inst.symbol);
      return true;
    }

    if (bar.high > pos.highestPrice) pos.highestPrice = bar.high;
    if (bar.low < pos.lowestPrice) pos.lowestPrice = bar.low;

    // Management rules: breakeven, partialClose & trailingStop (never on the entry bar)
    if (!isEntryBar && strategy.management) {
      for (const mgmt of strategy.management) {
        const currentProfitDist = direction === 'BUY'
          ? bar.high - entryPrice
          : entryPrice - (bar.low + spreadOffset);
        const triggerDist = (mgmt.atR || 1.0) * initialStopDist;

        if (mgmt.type === 'moveToBreakeven' && !pos.isBreakevenSet) {
          if (currentProfitDist >= triggerDist) {
            pos.stopLossPrice = entryPrice;
            pos.isBreakevenSet = true;
          }
        }
        if (mgmt.type === 'partialClose' && !pos.isPartialClosed) {
          if (currentProfitDist >= triggerDist) {
            pos.isPartialClosed = true;
            const closeLots = Math.floor((pos.lots * (mgmt.percent || 50)) / 100 / inst.stepLot + 1e-9) * inst.stepLot;
            const remainingLots = pos.lots - closeLots;
            if (closeLots >= inst.minLot - 1e-9 && remainingLots >= inst.minLot - 1e-9) {
              const triggerPrice = direction === 'BUY' ? entryPrice + triggerDist : entryPrice - triggerDist;
              const partialExit = direction === 'BUY'
                ? Math.max(triggerPrice, bar.open)
                : Math.min(triggerPrice, bar.open + spreadOffset);
              recordClosedTrade(pos, inst, bar, i, candles, partialExit, closeLots, 'PARTIAL_CLOSE', false);
              pos.lots = Number(remainingLots.toFixed(8));
              if (isPropFailed()) {
                return false;
              }
            }
          }
        }
        if (mgmt.type === 'trailingStop') {
          if (mgmt.trailMode === 'atr') {
            const curAtr = atrSeries[i] ?? atrSeries[i - 1] ?? 10 * inst.pipSize;
            const mult = mgmt.atrMultiple ?? 1.5;
            if (direction === 'BUY') {
              const candidate = pos.highestPrice - mult * curAtr;
              if (candidate > pos.stopLossPrice && candidate < bar.close) {
                pos.stopLossPrice = candidate;
                pos.isTrailingStopActive = true;
              }
            } else {
              const candidate = pos.lowestPrice + mult * curAtr;
              if (candidate < pos.stopLossPrice && candidate > bar.close + spreadOffset) {
                pos.stopLossPrice = candidate;
                pos.isTrailingStopActive = true;
              }
            }
          } else if (mgmt.trailMode === 'swing') {
            if (direction === 'BUY') {
              const sw = lastConfirmedSwingLow[instIdx];
              if (sw && sw.price > pos.stopLossPrice && sw.price < bar.close) {
                pos.stopLossPrice = sw.price;
                pos.isTrailingStopActive = true;
              }
            } else {
              const sw = lastConfirmedSwingHigh[instIdx];
              if (sw && sw.price < pos.stopLossPrice && sw.price > bar.close + spreadOffset) {
                pos.stopLossPrice = sw.price;
                pos.isTrailingStopActive = true;
              }
            }
          }
        }
      }
    }
    return false;
  }

  // Opens a position at `rawEntryPrice` (bid price). Stop, target and lots are measured from the real entry price.
  // Returns the new position, or null when the trade is skipped (e.g., no structure swing or lot size below minimum).
  function openPosition(
    inst: Instrument,
    i: number,
    bar: Candle,
    candles: Candle[],
    atrSeries: (number | null)[],
    instIdx: number,
    direction: 'BUY' | 'SELL',
    rawEntryPrice: number,
    triggersList: string[],
    isLimitFill: boolean = false
  ): ActivePosition | null {
    const spreadOffset = costs.spreadPips * inst.pipSize;
    const slippageOffset = isLimitFill ? 0 : costs.slippagePips * inst.pipSize;
    const entryPrice = direction === 'BUY'
      ? rawEntryPrice + spreadOffset + slippageOffset
      : rawEntryPrice - slippageOffset;

    const currentAtr = atrSeries[i - 1] || 10 * inst.pipSize;
    let stopLossPrice = 0;
    let stopDistancePips = 20;

    if (strategy.stopLoss.type === 'structure') {
      const offsetAtr = strategy.stopLoss.offsetAtr ?? 0.2;
      if (direction === 'BUY') {
        const swLow = lastConfirmedSwingLow[instIdx];
        if (!swLow) return null; // Skip cleanly when no confirmed swing low exists
        stopLossPrice = swLow.price - offsetAtr * currentAtr;
        if (stopLossPrice >= entryPrice) return null;
        stopDistancePips = (entryPrice - stopLossPrice) / inst.pipSize;
      } else {
        const swHigh = lastConfirmedSwingHigh[instIdx];
        if (!swHigh) return null; // Skip cleanly when no confirmed swing high exists
        stopLossPrice = swHigh.price + offsetAtr * currentAtr;
        if (stopLossPrice <= entryPrice) return null;
        stopDistancePips = (stopLossPrice - entryPrice) / inst.pipSize;
      }
    } else if (strategy.stopLoss.type === 'atr') {
      const offsetAtr = strategy.stopLoss.offsetAtr || 1.5;
      stopDistancePips = (currentAtr * offsetAtr) / inst.pipSize;
      stopLossPrice = direction === 'BUY'
        ? entryPrice - stopDistancePips * inst.pipSize
        : entryPrice + stopDistancePips * inst.pipSize;
    } else {
      stopDistancePips = strategy.stopLoss.pips || 20;
      stopLossPrice = direction === 'BUY'
        ? entryPrice - stopDistancePips * inst.pipSize
        : entryPrice + stopDistancePips * inst.pipSize;
    }

    let takeProfitPrice = 0;
    if (strategy.takeProfit.type === 'pips') {
      const tpPips = strategy.takeProfit.value || 30;
      takeProfitPrice = direction === 'BUY' ? entryPrice + tpPips * inst.pipSize : entryPrice - tpPips * inst.pipSize;
    } else {
      const tpMultiple = strategy.takeProfit.value || 2.5;
      takeProfitPrice = direction === 'BUY'
        ? entryPrice + stopDistancePips * tpMultiple * inst.pipSize
        : entryPrice - stopDistancePips * tpMultiple * inst.pipSize;
    }

    const pipValueUSD = getPipValueUSDAtPrevBar(inst, candles, i);
    let riskUSD = 500;
    let rawLots = 0.01;
    if (sizingModel === 'fixedLots') {
      rawLots = sizingValue;
      riskUSD = rawLots * stopDistancePips * pipValueUSD;
    } else {
      if (sizingModel === 'riskPercent') {
        riskUSD = (currentBalance * sizingValue) / 100;
      } else if (sizingModel === 'percentInitial') {
        riskUSD = (initialBalance * sizingValue) / 100;
      } else if (sizingModel === 'riskUSD') {
        riskUSD = sizingValue;
      }
      const riskPerPip = riskUSD / Math.max(1, stopDistancePips);
      rawLots = riskPerPip / Math.max(0.0001, pipValueUSD);
    }

    const stepLots = Number((Math.round(rawLots / inst.stepLot) * inst.stepLot).toFixed(8));
    if (stepLots < inst.minLot) return null;
    const lots = Math.min(inst.maxLot, stepLots);

    const newPos: ActivePosition = {
      id: `tr-${inst.symbol}-${i}-${trades.length}`,
      symbol: inst.symbol,
      direction,
      entryBarIndex: i,
      entryTime: bar.timestamp,
      entryPrice,
      initialStopPrice: stopLossPrice,
      initialStopDist: Math.abs(entryPrice - stopLossPrice),
      stopLossPrice,
      takeProfitPrice,
      lots,
      riskUSD: Number(riskUSD.toFixed(2)),
      originalLots: lots,
      originalRiskUSD: Number(riskUSD.toFixed(2)),
      highestPrice: bar.high,
      lowestPrice: bar.low,
      ruleTriggers: triggersList,
    };
    activePositionsMap.set(inst.symbol, newPos);
    dailyAccountTradesCount += 1;
    return newPos;
  }

  // Pending limit order lifecycle for one instrument on bar i: expire, fill (then open + entry-bar management), or keep waiting.
  function processPending(
    inst: Instrument,
    i: number,
    bar: Candle,
    candles: Candle[],
    atrSeries: (number | null)[],
    instIdx: number
  ) {
    const order = pendingLimitOrdersMap.get(inst.symbol);
    if (!order) return;
    if (i > order.expiresAtIndex) {
      pendingLimitOrdersMap.delete(inst.symbol);
      return;
    }
    if (maxTradesLimit > 0 && dailyAccountTradesCount >= maxTradesLimit) {
      return;
    }
    if (isBlockedByHistoricalNews(inst, bar.timestamp)) {
      newsBlockedEntriesCount += 1;
      return;
    }
    const spreadOffset = costs.spreadPips * inst.pipSize;
    let fillRaw: number | null = null;
    if (order.direction === 'BUY') {
      if (bar.low + spreadOffset <= order.limitPrice) {
        fillRaw = Math.min(order.limitPrice, bar.open + spreadOffset) - spreadOffset;
      }
    } else {
      if (bar.high >= order.limitPrice) fillRaw = Math.max(order.limitPrice, bar.open);
    }
    if (fillRaw === null) return;
    pendingLimitOrdersMap.delete(inst.symbol);
    const pos = openPosition(inst, i, bar, candles, atrSeries, instIdx, order.direction, fillRaw, order.ruleTriggers, true);
    if (pos) managePosition(pos, inst, bar, i, candles, atrSeries, instIdx, false);
  }

  let processedBars = 0;
  const progressStep = Math.max(2000, Math.floor(totalBarsToProcess / 50));

  while (true) {
    if (isPropFailed()) break;

    let bestInstIdx = -1;
    let bestTs = Infinity;
    for (let k = 0; k < numInsts; k++) {
      const idx = cursors[k];
      const cLen = instDataList[k].candles.length;
      if (idx < cLen) {
        const ts = instDataList[k].candles[idx].timestamp;
        if (ts < bestTs) {
          bestTs = ts;
          bestInstIdx = k;
        }
      }
    }
    if (bestInstIdx === -1) break;

    const i = cursors[bestInstIdx];
    cursors[bestInstIdx] = i + 1;
    processedBars++;

    if (processedBars % progressStep === 0 || processedBars === totalBarsToProcess) {
      if (runtimeOptions?.shouldCancel?.()) {
        throw new BacktestCancelledError();
      }
      if (runtimeOptions?.onProgress) {
        runtimeOptions.onProgress({
          processedBars,
          totalBars: totalBarsToProcess,
          percent: totalBarsToProcess > 0 ? Math.min(100, Math.round((processedBars / totalBarsToProcess) * 100)) : 100,
        });
      }
    }

    const data = instDataList[bestInstIdx];
    const {
      inst,
      candles,
      swings,
      fvgByConfirmBar,
      mssByConfirmBar,
      sweepByBar,
      orderBlocks,
      mitigatedObIndices,
      atrSeries,
      rsiSeries,
    } = data;
    const bar = candles[i];

    // Advance confirmed swing cursors strictly up to bar i - 1
    if (needSwings) {
      let sp = swingLowPointers[bestInstIdx];
      while (sp < swings.length && swings[sp].confirmationBarIndex <= i - 1) {
        const sw = swings[sp];
        if (sw.type === 'LOW') lastConfirmedSwingLow[bestInstIdx] = sw;
        else lastConfirmedSwingHigh[bestInstIdx] = sw;
        sp++;
      }
      swingLowPointers[bestInstIdx] = sp;
      swingHighPointers[bestInstIdx] = sp;
    }

    // Reset daily starting balance & per-account trade counter on UTC date rollover
    const dayKey = Math.floor(bar.timestamp / DAY_MS);
    if (dayKey !== currentDayKey) {
      currentDayKey = dayKey;
      dailyStartBalance = currentBalance;
      dailyAccountTradesCount = 0;
    }

    // 1. Manage Active Position on this symbol
    const activePosition = activePositionsMap.get(inst.symbol);
    if (activePosition) {
      const closed = managePosition(activePosition, inst, bar, i, candles, atrSeries, bestInstIdx);
      if (isPropFailed()) {
        closeAllOpenPositionsOnPropBreach(bar.timestamp);
        break;
      }
      if (closed) continue;
    }

    if (isPropHaltedForNewEntries()) continue;

    // 2. Pending limit order: expire, fill, or keep waiting
    if (pendingLimitOrdersMap.has(inst.symbol)) {
      processPending(inst, i, bar, candles, atrSeries, bestInstIdx);
      if (isPropFailed()) {
        closeAllOpenPositionsOnPropBreach(bar.timestamp);
        break;
      }
      if (pendingLimitOrdersMap.has(inst.symbol) || activePositionsMap.has(inst.symbol)) continue;
    }

    if (isPropHaltedForNewEntries()) continue;

    // 3. Evaluate Strategy Entry Rules on Closed Bars (bar i-1)
    if (activePositionsMap.has(inst.symbol)) continue;

    const allowedDir = strategy.entry.direction;

    if (!isTimestampInSessionFast(bar.timestamp, parsedSessions)) {
      continue;
    }

    if (maxTradesLimit > 0 && dailyAccountTradesCount >= maxTradesLimit) {
      continue;
    }

    let isSignalValid = true;
    let signalDirection: 'BUY' | 'SELL' | null = null;
    const triggersList: string[] = [];

    const recentFvg = needFvg ? fvgByConfirmBar[i - 1] : undefined;
    const recentMss = needMss ? mssByConfirmBar[i - 1] : undefined;
    const recentSweep = needSweep ? sweepByBar[i - 1] : undefined;
    const currentRsi = needRsi ? rsiSeries[i - 1] : null;
    const prevRsi = needRsi && i >= 2 ? rsiSeries[i - 2] : null;

    if (entryConditions.length > 0) {
      for (const cond of entryConditions) {
        if (cond.type === 'fairValueGap') {
          if (!recentFvg) { isSignalValid = false; break; }
          const condDir = recentFvg.type === 'BULLISH' ? 'BUY' : 'SELL';
          if (signalDirection && signalDirection !== condDir) { isSignalValid = false; break; }
          signalDirection = condDir;
          triggersList.push(`FVG ${recentFvg.type}`);
        } else if (cond.type === 'marketStructureShift') {
          if (!recentMss) { isSignalValid = false; break; }
          const condDir = recentMss.type === 'BULLISH' ? 'BUY' : 'SELL';
          if (signalDirection && signalDirection !== condDir) { isSignalValid = false; break; }
          signalDirection = condDir;
          triggersList.push(`MSS ${recentMss.type}`);
        } else if (cond.type === 'liquiditySweep') {
          if (!recentSweep) { isSignalValid = false; break; }
          const condDir = recentSweep.type === 'BULLISH_SWEEP' ? 'BUY' : 'SELL';
          if (signalDirection && signalDirection !== condDir) { isSignalValid = false; break; }
          signalDirection = condDir;
          triggersList.push(`Sweep ${recentSweep.referenceLevelName}`);
        } else if (cond.type === 'orderBlock') {
          const prevClosedBar = candles[i - 1];
          const maxAge = cond.lookbackBars ?? 15;
          let matchedObIdx = -1;
          let matchedDir: 'BUY' | 'SELL' | null = null;
          for (let k = orderBlocks.length - 1; k >= 0; k--) {
            const ob = orderBlocks[k];
            if (ob.confirmationBarIndex > i - 2) continue;
            if ((i - 1) - ob.confirmationBarIndex > maxAge) break;
            if (mitigatedObIndices.has(ob.candleIndex)) continue;
            if (ob.type === 'BULLISH' && prevClosedBar.low <= ob.top && prevClosedBar.close >= ob.bottom) {
              matchedObIdx = ob.candleIndex;
              matchedDir = 'BUY';
              break;
            }
            if (ob.type === 'BEARISH' && prevClosedBar.high >= ob.bottom && prevClosedBar.close <= ob.top) {
              matchedObIdx = ob.candleIndex;
              matchedDir = 'SELL';
              break;
            }
          }
          if (!matchedDir) { isSignalValid = false; break; }
          if (signalDirection && signalDirection !== matchedDir) { isSignalValid = false; break; }
          signalDirection = matchedDir;
          mitigatedObIndices.add(matchedObIdx);
          triggersList.push(`OrderBlock ${matchedDir === 'BUY' ? 'BULLISH' : 'BEARISH'}`);
        } else if (cond.type === 'indicator') {
          const indName = (cond.indicatorName || '').toUpperCase();
          if (indName === 'RSI') {
            const threshold = cond.threshold ?? 50;
            if (currentRsi === null) { isSignalValid = false; break; }

            const op = (cond.condition || '').toLowerCase().trim();
            let condDir: 'BUY' | 'SELL' | null = null;

            if (op === '<' || op === '<=') {
              if (currentRsi >= threshold) { isSignalValid = false; break; }
              condDir = 'BUY';
            } else if (op === '>' || op === '>=') {
              if (currentRsi <= threshold) { isSignalValid = false; break; }
              condDir = 'SELL';
            } else if (op === 'crossesabove') {
              if (prevRsi === null || prevRsi >= threshold || currentRsi < threshold) { isSignalValid = false; break; }
              condDir = 'BUY';
            } else if (op === 'crossesbelow') {
              if (prevRsi === null || prevRsi <= threshold || currentRsi > threshold) { isSignalValid = false; break; }
              condDir = 'SELL';
            } else {
              isSignalValid = false;
              break;
            }

            if (condDir) {
              if (signalDirection && signalDirection !== condDir) { isSignalValid = false; break; }
              signalDirection = condDir;
              triggersList.push(`RSI ${op} ${threshold}`);
            }
          }
        }
      }
    } else {
      if (recentFvg || recentMss) {
        signalDirection = recentFvg?.type === 'BULLISH' || recentMss?.type === 'BULLISH' ? 'BUY' : 'SELL';
        triggersList.push('Default Confluence');
      }
    }

    if (!isSignalValid || !signalDirection) continue;

    if (allowedDir === 'long' && signalDirection !== 'BUY') continue;
    if (allowedDir === 'short' && signalDirection !== 'SELL') continue;

    // Higher-timeframe EMA trend filter: only reads HTF buckets closed at or before bar.timestamp
    if (data.htfSeriesList.length > 0) {
      let htfAligned = true;
      for (const htf of data.htfSeriesList) {
        const closedIdx = findLatestClosedHtfIndex(htf.candles, bar.timestamp, htf.durationMs);
        if (closedIdx < 0) {
          htfAligned = false;
          break;
        }
        const htfEmaVal = htf.emaSeries[closedIdx];
        if (htfEmaVal === null || htfEmaVal === undefined) {
          htfAligned = false;
          break;
        }
        const htfClose = htf.candles[closedIdx].close;
        if (htfClose === htfEmaVal) {
          htfAligned = false;
          break;
        }
        const htfBullish = htfClose > htfEmaVal;
        const allowedSignalDir =
          htf.directionMode === 'counterTrend'
            ? (htfBullish ? 'SELL' : 'BUY')
            : (htfBullish ? 'BUY' : 'SELL');
        if (signalDirection !== allowedSignalDir) {
          htfAligned = false;
          break;
        }
      }
      if (!htfAligned) continue;
    }

    if (isBlockedByHistoricalNews(inst, bar.timestamp)) {
      newsBlockedEntriesCount += 1;
      continue;
    }

    const direction = signalDirection;

    if (strategy.entry.orderType === 'limit') {
      if (!recentFvg) continue;
      pendingLimitOrdersMap.set(inst.symbol, {
        id: `lim-${inst.symbol}-${i}-${trades.length}`,
        symbol: inst.symbol,
        direction,
        limitPrice: (recentFvg.top + recentFvg.bottom) / 2,
        expiresAtIndex: i + (strategy.entry.expireAfterBars as number) - 1,
        ruleTriggers: triggersList,
      });
      processPending(inst, i, bar, candles, atrSeries, bestInstIdx);
      continue;
    }

    const newPos = openPosition(inst, i, bar, candles, atrSeries, bestInstIdx, direction, bar.open, triggersList);
    if (newPos) {
      managePosition(newPos, inst, bar, i, candles, atrSeries, bestInstIdx);
      if (isPropFailed()) {
        closeAllOpenPositionsOnPropBreach(bar.timestamp);
        break;
      }
    }
  }

  // Summary Metrics. Statistics are per POSITION: a position closed in several rows (partial close) counts once.
  const positionMap = new Map<string, { netPnlUSD: number; realizedR: number }>();
  for (const t of trades) {
    const entry = positionMap.get(t.positionId) || { netPnlUSD: 0, realizedR: 0 };
    entry.netPnlUSD += t.netPnlUSD;
    entry.realizedR += t.realizedR;
    positionMap.set(t.positionId, entry);
  }
  const positions = Array.from(positionMap.values());
  const totalRows = trades.length;
  const totalTrades = positions.length;
  const winningTrades = positions.filter((p) => p.netPnlUSD > 0).length;
  const losingTrades = positions.filter((p) => p.netPnlUSD < 0).length;
  const winRatePercent = totalTrades > 0 ? Number(((winningTrades / totalTrades) * 100).toFixed(1)) : 0;

  const totalWinsUSD = positions.filter((p) => p.netPnlUSD > 0).reduce((a, b) => a + b.netPnlUSD, 0);
  const totalLossesUSD = Math.abs(positions.filter((p) => p.netPnlUSD < 0).reduce((a, b) => a + b.netPnlUSD, 0));
  const profitFactor = totalLossesUSD > 0 ? Number((totalWinsUSD / totalLossesUSD).toFixed(2)) : totalWinsUSD > 0 ? 99 : 0;

  const totalNetPnlUSD = currentBalance - initialBalance;
  const returnPercent = Number(((totalNetPnlUSD / initialBalance) * 100).toFixed(2));

  const totalR = positions.reduce((acc, p) => acc + p.realizedR, 0);
  const expectancyR = totalTrades > 0 ? Number((totalR / totalTrades).toFixed(2)) : 0;
  const expectancyUSD = totalTrades > 0 ? Number((totalNetPnlUSD / totalTrades).toFixed(2)) : 0;

  return {
    runHash,
    dataFingerprint,
    config,
    initialBalance,
    finalBalance: Number(currentBalance.toFixed(2)),
    totalNetPnlUSD: Number(totalNetPnlUSD.toFixed(2)),
    returnPercent,
    totalTrades,
    totalRows,
    winningTrades,
    losingTrades,
    winRatePercent,
    profitFactor,
    expectancyR,
    expectancyUSD,
    maxDrawdownUSD: Number(maxDrawdownUSD.toFixed(2)),
    maxDrawdownPercent: Number(maxDrawdownPercent.toFixed(2)),
    sameBarAmbiguityCount,
    propPass,
    propStatus,
    propEventDate,
    tradingDays: closedTradingDayKeys.size,
    propBreachReason,
    newsFilterStatus: {
      enabled: hasNewsEvents,
      fileName: config.newsFilterConfig?.fileName,
      eventCount: newsEventsList.length,
      blockedEntriesCount: newsBlockedEntriesCount,
      windowMinutes: newsWindowMinutes,
      reason: hasNewsEvents
        ? `Historical CSV active (${newsEventsList.length} events, +/-${newsWindowMinutes}m window)`
        : 'No historical news CSV supplied; news filter disabled',
    },
    skippedInstruments,
    trades,
    equityCurve,
  };
}

function findLatestClosedHtfIndex(htfCandles: Candle[], execTimestamp: number, htfDurationMs: number): number {
  let lo = 0;
  let hi = htfCandles.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    // A bucket starting at bucketTs closes at bucketTs + htfDurationMs
    if (htfCandles[mid].timestamp + htfDurationMs <= execTimestamp) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}
