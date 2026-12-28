import {
  calculateSMA,
  calculateEMA,
  calculateWMA,
  calculateRSI,
  calculateMACD,
  calculateBollingerBands,
  calculateATR,
  calculateStochastic,
  calculateDonchian,
  calculateSupertrend,
  calculateVWAP,
  calculateKeltnerChannels,
  calculateADX,
  calculateCCI,
  calculateOBV,
  calculateMFI,
  calculateIchimoku,
  calculatePSAR,
  calculatePivotPoints,
  type CandleData,
} from '../indicators';
import {
  detectFairValueGap,
  detectInverseFairValueGaps,
  detectNearbyLiquidityLevels,
  detectOrderBlocks,
  detectPivotOrderBlocks,
  detectSupplyDemandZones,
  detectSwings,
  evaluateZoneFreshness,
} from '../detectors';
import {
  classifyPriceDiscountPremium,
  findMajorSwingAnchors,
} from '../charting/tradeMarkups';
import {
  TRADINGVIEW_STUDY_CATALOG,
  MAX_TRADINGVIEW_STUDIES,
  type TradingViewStudyCategory,
} from '../charting/tradingViewStudies';
import type { CustomStrategy, UserSettings } from '../../types/trade';
import type { ScoutIndicatorSignal } from '../../types/scout';

export type StrategyIndicatorCategory = 'ICT / SMC' | TradingViewStudyCategory;

export const ICT_SMC_DEFAULT_INDICATOR_KEYS: string[] = [
  'fib_pd',
  'liquidity',
  'fvg',
  'ifvg',
  'ob',
  'sz',
  'dz',
];

export interface StrategyIndicatorOption {
  key: string;
  label: string;
  shortLabel: string;
  category: StrategyIndicatorCategory;
  /** True when directly supported as a built-in study inside TradingView's free iframe */
  nativeTradingView: boolean;
  /** Brief description of how Scout evaluates this indicator */
  description: string;
}

const INDICATOR_DESCRIPTIONS: Record<string, string> = {
  volume: 'Detects volume expansion above its 20-bar average',
  ema_9: 'Fast short-term momentum trend alignment (EMA 9)',
  ema_20: 'Dynamic pullback & trend direction filter (EMA 20)',
  ema_50: 'Intermediate trend structure bias (EMA 50)',
  ema_200: 'Major macro trend filter (EMA 200)',
  sma_20: '20-period simple mean reversion baseline',
  sma_50: '50-period institutional trend baseline',
  sma_200: '200-period secular trend filter',
  wma_20: 'Weighted moving average sensitive to recent closes',
  vwma: 'Volume-weighted moving average trend bias',
  vwap: 'Intraday fair-value anchor above/below VWAP',
  ichimoku: 'Tenkan/Kijun cross and cloud trend regime',
  pivots: 'Classic floor pivot levels (P / R1 / S1) context',
  psar: 'Parabolic SAR stop-and-reverse trend side',
  adx: 'Trend strength (ADX >= 25) and +DI / -DI bias',
  supertrend: 'ATR-based trend flip line (Scout + Pine Script v5)',
  bb: '2.0 SD Bollinger Band overextension & mean reversion',
  atr: '14-period volatility regime and stop sizing gauge',
  keltner: 'EMA + ATR volatility channel breakout/retest',
  donchian: '20-bar high/low channel breakout confirmation',
  rsi: 'RSI (14) overbought/oversold & momentum shift',
  macd: 'MACD line vs signal & histogram momentum',
  stoch: 'Stochastic %K/%D overbought/oversold crossover',
  cci: 'Commodity Channel Index extremes (+/-100)',
  roc: '12-bar Rate of Change percentage momentum',
  momentum: '10-bar price velocity momentum reading',
  williams_r: 'Williams %R (-20/-80) oscillator extremes',
  obv: 'On-Balance Volume accumulation/distribution slope',
  mfi: 'Volume-weighted Money Flow Index (14)',
  cmf: 'Chaikin Money Flow (20) buying/selling pressure',
};

export const ICT_SMC_INDICATOR_OPTIONS: StrategyIndicatorOption[] = [
  {
    key: 'fib_pd',
    label: 'Fib Tool (Premium & Discount)',
    shortLabel: 'Fib P/D',
    category: 'ICT / SMC',
    nativeTradingView: false,
    description: 'Swing High/Low Fib tool (0 / 0.5 / 1) marking Premium & Discount zones',
  },
  {
    key: 'liquidity',
    label: 'Nearby Liquidity (BSL / SSL)',
    shortLabel: 'Liq',
    category: 'ICT / SMC',
    nativeTradingView: false,
    description: 'Nearby buy-side/sell-side liquidity pools, equal highs/lows, and sweeps',
  },
  {
    key: 'fvg',
    label: 'Fair Value Gap (FVG)',
    shortLabel: 'FVG',
    category: 'ICT / SMC',
    nativeTradingView: false,
    description: 'Unmitigated 3-candle bullish and bearish Fair Value Gaps',
  },
  {
    key: 'ifvg',
    label: 'Inverse Fair Value Gap (iFVG)',
    shortLabel: 'iFVG',
    category: 'ICT / SMC',
    nativeTradingView: false,
    description: 'Inverted Fair Value Gaps acting as flipped support/resistance',
  },
  {
    key: 'ob',
    label: 'Order Block (OB)',
    shortLabel: 'OB',
    category: 'ICT / SMC',
    nativeTradingView: false,
    description: 'Active pivot-method Bullish & Bearish Order Blocks',
  },
  {
    key: 'sz',
    label: 'Supply Zone (SZ)',
    shortLabel: 'SZ',
    category: 'ICT / SMC',
    nativeTradingView: false,
    description: 'Fresh bearish Supply Zones created by displacement away from base',
  },
  {
    key: 'dz',
    label: 'Demand Zone (DZ)',
    shortLabel: 'DZ',
    category: 'ICT / SMC',
    nativeTradingView: false,
    description: 'Fresh bullish Demand Zones created by displacement away from base',
  },
];

/**
 * Full catalog of indicators available for Scout strategy configuration:
 * the 7 core ICT/SMC overlays first, then all verified native TradingView
 * studies plus Scout/Pine-only Supertrend.
 */
export const STRATEGY_INDICATOR_CATALOG: StrategyIndicatorOption[] = [
  ...ICT_SMC_INDICATOR_OPTIONS,
  ...TRADINGVIEW_STUDY_CATALOG.map((item) => ({
    key: item.key,
    label: item.label,
    shortLabel: item.shortLabel,
    category: item.category,
    nativeTradingView: true,
    description: INDICATOR_DESCRIPTIONS[item.key] || `${item.label} indicator signal`,
  })),
  {
    key: 'supertrend',
    label: 'Supertrend (10, 3)',
    shortLabel: 'Supertrend',
    category: 'Trend',
    nativeTradingView: false,
    description: INDICATOR_DESCRIPTIONS.supertrend,
  },
];

const OPTION_BY_KEY = new Map<string, StrategyIndicatorOption>(
  STRATEGY_INDICATOR_CATALOG.map((opt) => [opt.key, opt])
);

export function getStrategyIndicatorOption(key: string): StrategyIndicatorOption | undefined {
  return OPTION_BY_KEY.get(key);
}

export function sanitizeStrategyIndicatorKeys(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const key = item.trim();
    if (!OPTION_BY_KEY.has(key) || seen.has(key)) continue;
    seen.add(key);
    result.push(key);
    if (result.length >= MAX_TRADINGVIEW_STUDIES) break;
  }
  return result;
}

export function sanitizeStrategyIndicatorsMap(
  raw: unknown
): Record<string, string[]> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string[]> = {};
  for (const [stratId, list] of Object.entries(raw as Record<string, unknown>)) {
    const cleanId = stratId.trim();
    if (!cleanId) continue;
    const cleanList = sanitizeStrategyIndicatorKeys(list);
    if (cleanList !== undefined) {
      out[cleanId] = cleanList;
    }
  }
  return out;
}

/**
 * Deterministic recommended indicator preset for any built-in or custom strategy.
 */
export function getDefaultIndicatorsForStrategy(
  strategy?: Pick<CustomStrategy, 'id' | 'name' | 'category' | 'description' | 'rules'> | null
): string[] {
  if (!strategy) return [...ICT_SMC_DEFAULT_INDICATOR_KEYS];

  if (strategy.id === 'strat-ict-smc' || strategy.id === 'strat-general') {
    return [...ICT_SMC_DEFAULT_INDICATOR_KEYS];
  }
  if (strategy.id === 'strat-trend-following') {
    return ['volume', 'ema_20', 'ema_50', 'adx', 'macd', 'supertrend'];
  }
  if (strategy.id === 'strat-breakout') {
    return ['volume', 'donchian', 'atr', 'vwap', 'adx', 'roc'];
  }
  if (strategy.id === 'strat-mean-reversion') {
    return ['volume', 'bb', 'rsi', 'stoch', 'ema_20'];
  }

  // Custom strategy keyword inference from name, category, description, and rules
  const blob = [
    strategy.name || '',
    strategy.category || '',
    strategy.description || '',
    ...(Array.isArray(strategy.rules) ? strategy.rules.map((r) => r.label || '') : []),
  ]
    .join(' ')
    .toLowerCase();

  const isIctSmcStrategy = /\bict\b|\bsmc\b|smart money|order\s*block|\bifvg\b|\bfvg\b|fair value gap|liquidity sweep|premium.*discount/.test(
    blob
  );

  const inferred: string[] = [];
  const add = (key: string) => {
    if (!inferred.includes(key) && inferred.length < MAX_TRADINGVIEW_STUDIES) inferred.push(key);
  };

  if (/\bvolume\b|\bbreakout\b|\bexpansion\b/.test(blob)) add('volume');
  if (/\bsupertrend\b/.test(blob)) add('supertrend');
  if (/\bema[\s_-]*9\b|\b9[\s_-]*ema\b/.test(blob)) add('ema_9');
  if (/\bema[\s_-]*20\b|\b20[\s_-]*ema\b/.test(blob)) add('ema_20');
  if (/\bema[\s_-]*50\b|\b50[\s_-]*ema\b/.test(blob)) add('ema_50');
  if (/\bema[\s_-]*200\b|\b200[\s_-]*ema\b/.test(blob)) add('ema_200');
  if (/\bsma[\s_-]*20\b|\b20[\s_-]*sma\b/.test(blob)) add('sma_20');
  if (/\bsma[\s_-]*50\b|\b50[\s_-]*sma\b/.test(blob)) add('sma_50');
  if (/\bsma[\s_-]*200\b|\b200[\s_-]*sma\b/.test(blob)) add('sma_200');
  if (/\bwma\b/.test(blob)) add('wma_20');
  if (/\bvwma\b/.test(blob)) add('vwma');
  if (/\bvwap\b/.test(blob)) add('vwap');
  if (/\bichimoku\b|\bkumo\b|\btenkan\b/.test(blob)) add('ichimoku');
  if (/\bpsar\b|\bparabolic\b/.test(blob)) add('psar');
  if (/\bpivot/.test(blob)) add('pivots');
  if (/\badx\b|\bdi\+\b|\bdirectional\b/.test(blob)) add('adx');
  if (/\bbollinger\b|\bbb\b/.test(blob)) add('bb');
  if (/\bkeltner\b/.test(blob)) add('keltner');
  if (/\bdonchian\b/.test(blob)) add('donchian');
  if (/\batr\b|\bvolatility\b/.test(blob)) add('atr');
  if (/\brsi\b|\bdiverg/.test(blob)) add('rsi');
  if (/\bmacd\b/.test(blob)) add('macd');
  if (/\bstoch/.test(blob)) add('stoch');
  if (/\bcci\b/.test(blob)) add('cci');
  if (/\broc\b|\brate of change\b/.test(blob)) add('roc');
  if (/\bmomentum\b|\bmom\b/.test(blob)) add('momentum');
  if (/\bwilliams\b/.test(blob)) add('williams_r');
  if (/\bobv\b/.test(blob)) add('obv');
  if (/\bmfi\b|\bmoney flow\b/.test(blob)) add('mfi');
  if (/\bcmf\b|\bchaikin\b/.test(blob)) add('cmf');

  if (isIctSmcStrategy && inferred.length === 0) {
    return [...ICT_SMC_DEFAULT_INDICATOR_KEYS];
  }

  if (inferred.length > 0) return inferred;

  if (/trend|pullback|continuation/.test(blob)) {
    return ['volume', 'ema_20', 'ema_50', 'adx', 'macd', 'supertrend'];
  }
  if (/breakout|opening range|orb/.test(blob)) {
    return ['volume', 'donchian', 'atr', 'vwap', 'adx'];
  }
  if (/reversion|mean|oversold|overbought/.test(blob)) {
    return ['volume', 'bb', 'rsi', 'stoch', 'ema_20'];
  }

  return [...ICT_SMC_DEFAULT_INDICATOR_KEYS];
}

/**
 * Resolves the active Scout indicator keys for a given strategy:
 *   1. User override saved in `settings.strategyIndicators[strategy.id]` (even if empty `[]`)
 *   2. Recommended preset from `getDefaultIndicatorsForStrategy(strategy)`
 */
export function resolveStrategyIndicatorKeys(
  strategy: Pick<CustomStrategy, 'id' | 'name' | 'category' | 'description' | 'rules'> | null | undefined,
  settings?: Pick<UserSettings, 'strategyIndicators'> | null
): string[] {
  const map = settings?.strategyIndicators;
  if (strategy?.id && map && Object.prototype.hasOwnProperty.call(map, strategy.id)) {
    const clean = sanitizeStrategyIndicatorKeys(map[strategy.id]);
    if (clean !== undefined) return clean;
  }
  return getDefaultIndicatorsForStrategy(strategy);
}

function lastFinite(arr: Array<number | null | undefined>): { value: number | null; index: number } {
  for (let i = arr.length - 1; i >= 0; i -= 1) {
    const v = arr[i];
    if (typeof v === 'number' && Number.isFinite(v)) {
      return { value: v, index: i };
    }
  }
  return { value: null, index: -1 };
}

function calculateVWMAValue(candles: CandleData[], period = 20): number | null {
  if (candles.length < period) return null;
  const slice = candles.slice(-period);
  let pv = 0;
  let volSum = 0;
  for (const c of slice) {
    const v = c.volume ?? 0;
    pv += c.close * v;
    volSum += v;
  }
  if (volSum <= 0) return null;
  return pv / volSum;
}

function calculateCMFValue(candles: CandleData[], period = 20): number | null {
  if (candles.length < period) return null;
  const slice = candles.slice(-period);
  let mfvSum = 0;
  let volSum = 0;
  for (const c of slice) {
    const range = c.high - c.low;
    const v = c.volume ?? 0;
    const mfm = range > 0 ? (c.close - c.low - (c.high - c.close)) / range : 0;
    mfvSum += mfm * v;
    volSum += v;
  }
  if (volSum <= 0) return null;
  return mfvSum / volSum;
}

function calculateWilliamsRValue(candles: CandleData[], period = 14): number | null {
  if (candles.length < period) return null;
  const slice = candles.slice(-period);
  const highest = Math.max(...slice.map((c) => c.high));
  const lowest = Math.min(...slice.map((c) => c.low));
  if (highest === lowest) return -50;
  const lastClose = slice[slice.length - 1].close;
  return ((highest - lastClose) / (highest - lowest)) * -100;
}

/**
 * Computes deterministic, real-candle indicator readings for the user's selected
 * strategy indicators inside Scout. Never fabricates data when candles are insufficient.
 */
export function evaluateStrategyIndicators(
  candles: CandleData[],
  indicatorKeys: string[],
  decimals = 5
): ScoutIndicatorSignal[] {
  if (!Array.isArray(candles) || candles.length < 5 || !Array.isArray(indicatorKeys)) {
    return [];
  }

  const cleanKeys = sanitizeStrategyIndicatorKeys(indicatorKeys) ?? [];
  if (cleanKeys.length === 0) return [];

  const closes = candles.map((c) => c.close);
  const lastBar = candles[candles.length - 1];
  const lastIdx = candles.length - 1;
  const fmt = (n: number) => (Math.abs(n) >= 100 ? n.toFixed(2) : n.toFixed(Math.min(5, decimals)));

  const signals: ScoutIndicatorSignal[] = [];

  // Lazily compute shared SMC structures only when any ICT/SMC key is selected
  const needsSmc = cleanKeys.some((k) => ICT_SMC_DEFAULT_INDICATOR_KEYS.includes(k));
  const sharedSwings = needsSmc ? detectSwings(candles, 2, 2) : [];
  const sharedAtr = needsSmc ? calculateATR(candles, 14) : [];
  const sharedFvgs =
    cleanKeys.includes('fvg') || cleanKeys.includes('ifvg') ? detectFairValueGap(candles, 0.2) : [];
  const sharedSdZones =
    cleanKeys.includes('sz') || cleanKeys.includes('dz')
      ? detectSupplyDemandZones(candles, { minImpulseAtr: 1.0, atrSeries: sharedAtr })
      : [];

  for (const key of cleanKeys) {
    const option = OPTION_BY_KEY.get(key);
    if (!option) continue;

    try {
      if (key === 'fib_pd') {
        const anchors = findMajorSwingAnchors(candles, decimals);
        if (anchors && anchors.swingHigh.price > anchors.swingLow.price) {
          const eq = (anchors.swingHigh.price + anchors.swingLow.price) / 2;
          const zone = classifyPriceDiscountPremium(
            lastBar.close,
            anchors.swingHigh.price,
            anchors.swingLow.price
          );
          const dir = zone === 'DISCOUNT' ? 'BULLISH' : zone === 'PREMIUM' ? 'BEARISH' : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: `${zone === 'DISCOUNT' ? 'Discount' : zone === 'PREMIUM' ? 'Premium' : 'EQ'} · ${fmt(eq)}`,
            summary: `Fib 0.5 at ${fmt(eq)} (Range ${fmt(anchors.swingLow.price)}–${fmt(anchors.swingHigh.price)})`,
          });
        } else {
          signals.push({
            key,
            label: option.shortLabel,
            direction: 'NEUTRAL',
            valueText: 'No swing',
            summary: 'Waiting for clear swing high/low anchors',
          });
        }
        continue;
      }

      if (key === 'liquidity') {
        const levels = detectNearbyLiquidityLevels(candles, {
          referencePrice: lastBar.close,
          swings: sharedSwings,
          atrSeries: sharedAtr,
          timeframeRole: 'LTF',
          maxLevels: 4,
        });
        if (levels.length > 0) {
          const nearest = levels[0];
          const dir =
            nearest.side === 'SELL_SIDE' ? 'BULLISH' : nearest.side === 'BUY_SIDE' ? 'BEARISH' : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: `${nearest.label} @ ${fmt(nearest.price)}`,
            summary: nearest.swept
              ? `Swept ${nearest.label} near ${fmt(nearest.price)}`
              : `Nearest pool ${nearest.label} at ${fmt(nearest.price)}`,
          });
        } else {
          signals.push({
            key,
            label: option.shortLabel,
            direction: 'NEUTRAL',
            valueText: 'None nearby',
            summary: 'No equal highs/lows or nearby liquidity pools detected',
          });
        }
        continue;
      }

      if (key === 'fvg') {
        const active = sharedFvgs
          .map((f) => ({
            f,
            fresh: evaluateZoneFreshness(candles, f.top, f.bottom, f.type, f.confirmationBarIndex),
          }))
          .filter(({ fresh }) => fresh.status !== 'MITIGATED');
        if (active.length > 0) {
          const latest = active[active.length - 1];
          signals.push({
            key,
            label: option.shortLabel,
            direction: latest.f.type === 'BULLISH' ? 'BULLISH' : 'BEARISH',
            valueText: `${fmt(latest.f.bottom)}–${fmt(latest.f.top)}`,
            summary: `${active.length} active FVG(s) · Latest ${latest.f.type.toLowerCase()} (${latest.fresh.status})`,
          });
        } else {
          signals.push({
            key,
            label: option.shortLabel,
            direction: 'NEUTRAL',
            valueText: 'None active',
            summary: 'No unmitigated Fair Value Gaps in current window',
          });
        }
        continue;
      }

      if (key === 'ifvg') {
        const ifvgs = detectInverseFairValueGaps(candles, sharedFvgs);
        const active = ifvgs.filter((z) => z.status !== 'MITIGATED');
        const chosen = active.length > 0 ? active[active.length - 1] : ifvgs[ifvgs.length - 1];
        if (chosen) {
          signals.push({
            key,
            label: option.shortLabel,
            direction: chosen.type === 'BULLISH' ? 'BULLISH' : 'BEARISH',
            valueText: `${fmt(chosen.bottom)}–${fmt(chosen.top)}`,
            summary: `${chosen.type === 'BULLISH' ? 'Bullish' : 'Bearish'} iFVG (${chosen.status})`,
          });
        } else {
          signals.push({
            key,
            label: option.shortLabel,
            direction: 'NEUTRAL',
            valueText: 'None active',
            summary: 'No inverted Fair Value Gaps detected yet',
          });
        }
        continue;
      }

      if (key === 'ob') {
        const pivotObs = detectPivotOrderBlocks(candles, {
          minImpulseAtr: 0.6,
          swings: sharedSwings,
          atrSeries: sharedAtr,
        }).filter((o) => o.status !== 'MITIGATED');
        if (pivotObs.length > 0) {
          const latest = pivotObs[pivotObs.length - 1];
          signals.push({
            key,
            label: option.shortLabel,
            direction: latest.type === 'BULLISH' ? 'BULLISH' : 'BEARISH',
            valueText: `${fmt(latest.bottom)}–${fmt(latest.top)}`,
            summary: `${latest.type === 'BULLISH' ? 'Bullish' : 'Bearish'} Pivot OB (${latest.status})`,
          });
        } else {
          const fallback = detectOrderBlocks(candles, { minSizeAtr: 0.7, atrSeries: sharedAtr })
            .map((o) => ({
              o,
              fresh: evaluateZoneFreshness(candles, o.top, o.bottom, o.type, o.confirmationBarIndex),
            }))
            .filter(({ fresh }) => fresh.status !== 'MITIGATED');
          if (fallback.length > 0) {
            const latest = fallback[fallback.length - 1];
            signals.push({
              key,
              label: option.shortLabel,
              direction: latest.o.type === 'BULLISH' ? 'BULLISH' : 'BEARISH',
              valueText: `${fmt(latest.o.bottom)}–${fmt(latest.o.top)}`,
              summary: `${latest.o.type === 'BULLISH' ? 'Bullish' : 'Bearish'} OB (${latest.fresh.status})`,
            });
          } else {
            signals.push({
              key,
              label: option.shortLabel,
              direction: 'NEUTRAL',
              valueText: 'None active',
              summary: 'No unmitigated Order Blocks detected',
            });
          }
        }
        continue;
      }

      if (key === 'sz' || key === 'dz') {
        const targetType = key === 'sz' ? 'SUPPLY' : 'DEMAND';
        const zones = sharedSdZones.filter((z) => z.type === targetType && z.status !== 'MITIGATED');
        if (zones.length > 0) {
          const latest = zones[zones.length - 1];
          signals.push({
            key,
            label: option.shortLabel,
            direction: targetType === 'DEMAND' ? 'BULLISH' : 'BEARISH',
            valueText: `${fmt(latest.bottom)}–${fmt(latest.top)}`,
            summary: `${targetType === 'DEMAND' ? 'Demand' : 'Supply'} ${latest.pattern} (${latest.status})`,
          });
        } else {
          signals.push({
            key,
            label: option.shortLabel,
            direction: 'NEUTRAL',
            valueText: 'None active',
            summary: `No fresh ${targetType === 'DEMAND' ? 'Demand' : 'Supply'} Zones detected`,
          });
        }
        continue;
      }

      if (key === 'volume') {
        const recentVols = candles.slice(-21, -1).map((c) => c.volume ?? 0);
        const avgVol = recentVols.length > 0 ? recentVols.reduce((a, b) => a + b, 0) / recentVols.length : 0;
        const currVol = lastBar.volume ?? 0;
        if (avgVol > 0) {
          const ratio = currVol / avgVol;
          const dir =
            ratio >= 1.25
              ? lastBar.close >= lastBar.open
                ? 'BULLISH'
                : 'BEARISH'
              : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: `${ratio.toFixed(2)}x avg`,
            summary: ratio >= 1.25 ? `Volume spike (${ratio.toFixed(2)}x 20-bar avg)` : 'Normal volume regime',
          });
        }
        continue;
      }

      if (key.startsWith('ema_') || key.startsWith('sma_') || key === 'wma_20') {
        const period = key === 'wma_20' ? 20 : Number(key.split('_')[1] || '20');
        const series = key.startsWith('ema_')
          ? calculateEMA(closes, period)
          : key.startsWith('sma_')
            ? calculateSMA(closes, period)
            : calculateWMA(closes, period);
        const curr = lastFinite(series);
        if (curr.value !== null) {
          const prev = series[Math.max(0, curr.index - 2)] ?? curr.value;
          const dir =
            lastBar.close > curr.value && curr.value >= (prev ?? curr.value)
              ? 'BULLISH'
              : lastBar.close < curr.value && curr.value <= (prev ?? curr.value)
                ? 'BEARISH'
                : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: fmt(curr.value),
            summary:
              dir === 'BULLISH'
                ? `Price above rising ${option.shortLabel}`
                : dir === 'BEARISH'
                  ? `Price below falling ${option.shortLabel}`
                  : `Price testing ${option.shortLabel}`,
          });
        }
        continue;
      }

      if (key === 'vwma') {
        const val = calculateVWMAValue(candles, 20);
        if (val !== null) {
          const dir = lastBar.close > val ? 'BULLISH' : lastBar.close < val ? 'BEARISH' : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: fmt(val),
            summary: dir === 'BULLISH' ? 'Above 20-bar VWMA' : 'Below 20-bar VWMA',
          });
        }
        continue;
      }

      if (key === 'vwap') {
        const curr = lastFinite(calculateVWAP(candles));
        if (curr.value !== null) {
          const dir = lastBar.close > curr.value ? 'BULLISH' : lastBar.close < curr.value ? 'BEARISH' : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: fmt(curr.value),
            summary: dir === 'BULLISH' ? 'Trading above session VWAP' : 'Trading below session VWAP',
          });
        }
        continue;
      }

      if (key === 'rsi') {
        const curr = lastFinite(calculateRSI(closes, 14));
        if (curr.value !== null) {
          const v = curr.value;
          const dir = v <= 32 ? 'BULLISH' : v >= 68 ? 'BEARISH' : v > 55 ? 'BULLISH' : v < 45 ? 'BEARISH' : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: v.toFixed(1),
            summary:
              v <= 32
                ? `Oversold RSI (${v.toFixed(1)})`
                : v >= 68
                  ? `Overbought RSI (${v.toFixed(1)})`
                  : `RSI momentum ${v.toFixed(1)}`,
          });
        }
        continue;
      }

      if (key === 'macd') {
        const macd = calculateMACD(closes);
        const hist = lastFinite(macd.histogram);
        const line = lastFinite(macd.line);
        const sig = lastFinite(macd.signal);
        if (hist.value !== null && line.value !== null && sig.value !== null) {
          const dir = hist.value > 0 ? 'BULLISH' : hist.value < 0 ? 'BEARISH' : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: hist.value.toFixed(decimals >= 4 ? 5 : 2),
            summary:
              dir === 'BULLISH'
                ? 'MACD bullish above signal line'
                : dir === 'BEARISH'
                  ? 'MACD bearish below signal line'
                  : 'MACD flat at signal line',
          });
        }
        continue;
      }

      if (key === 'bb') {
        const bb = calculateBollingerBands(closes, 20, 2);
        const upper = lastFinite(bb.upper).value;
        const lower = lastFinite(bb.lower).value;
        const middle = lastFinite(bb.middle).value;
        if (upper !== null && lower !== null && middle !== null) {
          const dir =
            lastBar.low <= lower
              ? 'BULLISH'
              : lastBar.high >= upper
                ? 'BEARISH'
                : lastBar.close > middle
                  ? 'BULLISH'
                  : 'BEARISH';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: `${fmt(lower)}–${fmt(upper)}`,
            summary:
              lastBar.low <= lower
                ? 'Touching lower Bollinger Band (mean-reversion zone)'
                : lastBar.high >= upper
                  ? 'Touching upper Bollinger Band (overextended)'
                  : lastBar.close > middle
                    ? 'Upper half of Bollinger Bands'
                    : 'Lower half of Bollinger Bands',
          });
        }
        continue;
      }

      if (key === 'atr') {
        const curr = lastFinite(calculateATR(candles, 14));
        if (curr.value !== null && lastBar.close > 0) {
          const pct = (curr.value / lastBar.close) * 100;
          signals.push({
            key,
            label: option.shortLabel,
            direction: 'NEUTRAL',
            valueText: fmt(curr.value),
            summary: `Volatility ATR ${fmt(curr.value)} (${pct.toFixed(2)}% of price)`,
          });
        }
        continue;
      }

      if (key === 'stoch') {
        const stoch = calculateStochastic(candles, 14, 3);
        const k = lastFinite(stoch.k).value;
        const d = lastFinite(stoch.d).value;
        if (k !== null && d !== null) {
          const dir = k <= 25 || (k > d && k < 70) ? 'BULLISH' : k >= 75 || (k < d && k > 30) ? 'BEARISH' : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: `K:${k.toFixed(0)} D:${d.toFixed(0)}`,
            summary:
              k <= 25
                ? `Oversold Stochastic (%K ${k.toFixed(0)})`
                : k >= 75
                  ? `Overbought Stochastic (%K ${k.toFixed(0)})`
                  : `%K ${k >= d ? 'above' : 'below'} %D`,
          });
        }
        continue;
      }

      if (key === 'adx') {
        const adxRes = calculateADX(candles, 14);
        const adxVal = lastFinite(adxRes.adx).value;
        const plusDI = lastFinite(adxRes.plusDI).value;
        const minusDI = lastFinite(adxRes.minusDI).value;
        if (adxVal !== null && plusDI !== null && minusDI !== null) {
          const strong = adxVal >= 25;
          const dir = strong ? (plusDI > minusDI ? 'BULLISH' : 'BEARISH') : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: `ADX ${adxVal.toFixed(1)}`,
            summary: strong
              ? `Strong ${plusDI > minusDI ? 'bullish' : 'bearish'} trend (+DI ${plusDI.toFixed(0)} / -DI ${minusDI.toFixed(0)})`
              : `Weak/ranging trend (ADX ${adxVal.toFixed(1)})`,
          });
        }
        continue;
      }

      if (key === 'supertrend') {
        const st = calculateSupertrend(candles, 10, 3);
        const trendVal = st.direction[lastIdx];
        const lineVal = st.supertrend[lastIdx];
        if (trendVal === 1 || trendVal === -1) {
          const dir = trendVal === 1 ? 'BULLISH' : 'BEARISH';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: lineVal !== null ? fmt(lineVal) : dir,
            summary: dir === 'BULLISH' ? 'Supertrend bullish support active' : 'Supertrend bearish resistance active',
          });
        }
        continue;
      }

      if (key === 'keltner') {
        const kc = calculateKeltnerChannels(candles, 20, 2);
        const upper = lastFinite(kc.upper).value;
        const lower = lastFinite(kc.lower).value;
        if (upper !== null && lower !== null) {
          const dir =
            lastBar.close > upper
              ? 'BULLISH'
              : lastBar.close < lower
                ? 'BEARISH'
                : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: `${fmt(lower)}–${fmt(upper)}`,
            summary:
              dir === 'BULLISH'
                ? 'Breakout above upper Keltner Channel'
                : dir === 'BEARISH'
                  ? 'Breakdown below lower Keltner Channel'
                  : 'Price inside Keltner Channel',
          });
        }
        continue;
      }

      if (key === 'donchian') {
        const dc = calculateDonchian(candles, 20);
        const prevUpper = dc.upper[Math.max(0, lastIdx - 1)];
        const prevLower = dc.lower[Math.max(0, lastIdx - 1)];
        const upper = lastFinite(dc.upper).value;
        const lower = lastFinite(dc.lower).value;
        if (upper !== null && lower !== null) {
          const dir =
            prevUpper !== null && lastBar.close >= prevUpper
              ? 'BULLISH'
              : prevLower !== null && lastBar.close <= prevLower
                ? 'BEARISH'
                : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: `${fmt(lower)}–${fmt(upper)}`,
            summary:
              dir === 'BULLISH'
                ? 'Donchian 20-bar high breakout'
                : dir === 'BEARISH'
                  ? 'Donchian 20-bar low breakdown'
                  : 'Consolidating inside Donchian range',
          });
        }
        continue;
      }

      if (key === 'cci') {
        const cciVal = lastFinite(calculateCCI(candles, 20)).value;
        if (cciVal !== null) {
          const dir = cciVal > 100 ? 'BULLISH' : cciVal < -100 ? 'BEARISH' : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: cciVal.toFixed(0),
            summary:
              cciVal > 100
                ? `CCI bullish breakout (+${cciVal.toFixed(0)})`
                : cciVal < -100
                  ? `CCI bearish extension (${cciVal.toFixed(0)})`
                  : `CCI neutral (${cciVal.toFixed(0)})`,
          });
        }
        continue;
      }

      if (key === 'roc') {
        const lookback = 12;
        if (candles.length > lookback && candles[lastIdx - lookback].close > 0) {
          const prevClose = candles[lastIdx - lookback].close;
          const roc = ((lastBar.close - prevClose) / prevClose) * 100;
          const dir = roc > 0.15 ? 'BULLISH' : roc < -0.15 ? 'BEARISH' : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: `${roc >= 0 ? '+' : ''}${roc.toFixed(2)}%`,
            summary: `12-bar ROC ${roc >= 0 ? 'positive' : 'negative'} (${roc.toFixed(2)}%)`,
          });
        }
        continue;
      }

      if (key === 'momentum') {
        const lookback = 10;
        if (candles.length > lookback) {
          const diff = lastBar.close - candles[lastIdx - lookback].close;
          const dir = diff > 0 ? 'BULLISH' : diff < 0 ? 'BEARISH' : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: `${diff >= 0 ? '+' : ''}${fmt(diff)}`,
            summary: `10-bar momentum ${dir.toLowerCase()}`,
          });
        }
        continue;
      }

      if (key === 'williams_r') {
        const wr = calculateWilliamsRValue(candles, 14);
        if (wr !== null) {
          const dir = wr <= -80 ? 'BULLISH' : wr >= -20 ? 'BEARISH' : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: wr.toFixed(0),
            summary:
              wr <= -80
                ? `Oversold Williams %R (${wr.toFixed(0)})`
                : wr >= -20
                  ? `Overbought Williams %R (${wr.toFixed(0)})`
                  : `Williams %R ${wr.toFixed(0)}`,
          });
        }
        continue;
      }

      if (key === 'obv') {
        const obv = calculateOBV(candles);
        if (obv.length >= 6) {
          const currObv = obv[obv.length - 1];
          const prevObv = obv[obv.length - 6];
          const dir = currObv > prevObv ? 'BULLISH' : currObv < prevObv ? 'BEARISH' : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: dir === 'BULLISH' ? 'Rising' : dir === 'BEARISH' ? 'Falling' : 'Flat',
            summary: `OBV ${dir.toLowerCase()} over last 5 bars`,
          });
        }
        continue;
      }

      if (key === 'mfi') {
        const mfi = lastFinite(calculateMFI(candles, 14)).value;
        if (mfi !== null) {
          const dir = mfi <= 25 ? 'BULLISH' : mfi >= 75 ? 'BEARISH' : mfi > 55 ? 'BULLISH' : mfi < 45 ? 'BEARISH' : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: mfi.toFixed(0),
            summary: mfi <= 25 ? `Oversold MFI (${mfi.toFixed(0)})` : mfi >= 75 ? `Overbought MFI (${mfi.toFixed(0)})` : `Money Flow ${mfi.toFixed(0)}`,
          });
        }
        continue;
      }

      if (key === 'cmf') {
        const cmf = calculateCMFValue(candles, 20);
        if (cmf !== null) {
          const dir = cmf > 0.05 ? 'BULLISH' : cmf < -0.05 ? 'BEARISH' : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: `${cmf >= 0 ? '+' : ''}${cmf.toFixed(2)}`,
            summary: cmf > 0.05 ? 'Positive CMF accumulation' : cmf < -0.05 ? 'Negative CMF distribution' : 'Neutral money flow',
          });
        }
        continue;
      }

      if (key === 'psar') {
        const psar = calculatePSAR(candles);
        const val = lastFinite(psar).value;
        if (val !== null) {
          const dir = lastBar.close > val ? 'BULLISH' : 'BEARISH';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: fmt(val),
            summary: dir === 'BULLISH' ? 'PSAR dots below price (bullish)' : 'PSAR dots above price (bearish)',
          });
        }
        continue;
      }

      if (key === 'ichimoku') {
        const ichi = calculateIchimoku(candles);
        const tenkan = lastFinite(ichi.tenkan).value;
        const kijun = lastFinite(ichi.kijun).value;
        if (tenkan !== null && kijun !== null) {
          const dir =
            lastBar.close > tenkan && tenkan >= kijun
              ? 'BULLISH'
              : lastBar.close < tenkan && tenkan <= kijun
                ? 'BEARISH'
                : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: fmt(kijun),
            summary: dir === 'BULLISH' ? 'Tenkan above Kijun (bullish)' : dir === 'BEARISH' ? 'Tenkan below Kijun (bearish)' : 'Ichimoku consolidation',
          });
        }
        continue;
      }

      if (key === 'pivots') {
        const pivots = calculatePivotPoints(candles);
        const pVal = lastFinite(pivots.pp).value;
        if (pVal !== null) {
          const dir = lastBar.close > pVal ? 'BULLISH' : lastBar.close < pVal ? 'BEARISH' : 'NEUTRAL';
          signals.push({
            key,
            label: option.shortLabel,
            direction: dir,
            valueText: fmt(pVal),
            summary: dir === 'BULLISH' ? `Above central pivot (${fmt(pVal)})` : `Below central pivot (${fmt(pVal)})`,
          });
        }
      }
    } catch {
      // Skip individual indicator calculation failures cleanly on sparse inputs
    }
  }

  return signals;
}
