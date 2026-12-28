import type { UserSettings } from '../../types/trade';

export const FAVORITE_INDICATORS_STORAGE_KEY = 'odin_favorite_indicators_v1';

export type TradingViewStudyCategory = 'Trend' | 'Volatility' | 'Momentum' | 'Volume';

export interface TradingViewStudyPreset {
  /** Stable internal preset key stored in settings.tradingViewStudies */
  key: string;
  /** Human-readable label shown in the TradingView Indicators selector */
  label: string;
  /** Short chip label */
  shortLabel: string;
  category: TradingViewStudyCategory;
  /** Exact built-in study id supported by TradingView's free tv.js embed */
  tvStudyId: string;
  /** Optional custom study inputs (e.g., MA length) */
  inputs?: Record<string, number>;
  /** Local IndicatorCatalogModal IndicatorType equivalent, when one exists */
  catalogType?: string;
}

export type TradingViewWidgetStudyEntry =
  | string
  | {
      id: string;
      inputs: Record<string, number>;
    };

/**
 * Built-in studies supported directly by TradingView's public tv.js widget.
 * Note: Custom ICT/SMC shapes (OB, FVG, iFVG, S&D, BOS/MSS, Liquidity, auto-Fib)
 * and Volume Profile scripts cannot be injected into TradingView's cross-origin iframe.
 */
export const TRADINGVIEW_STUDY_CATALOG: TradingViewStudyPreset[] = [
  {
    key: 'volume',
    label: 'Volume',
    shortLabel: 'Vol',
    category: 'Volume',
    tvStudyId: 'Volume@tv-basicstudies',
  },
  {
    key: 'ema_9',
    label: 'EMA 9',
    shortLabel: 'EMA 9',
    category: 'Trend',
    tvStudyId: 'MAExp@tv-basicstudies',
    inputs: { length: 9 },
  },
  {
    key: 'ema_20',
    label: 'EMA 20',
    shortLabel: 'EMA 20',
    category: 'Trend',
    tvStudyId: 'MAExp@tv-basicstudies',
    inputs: { length: 20 },
    catalogType: 'EMA',
  },
  {
    key: 'ema_50',
    label: 'EMA 50',
    shortLabel: 'EMA 50',
    category: 'Trend',
    tvStudyId: 'MAExp@tv-basicstudies',
    inputs: { length: 50 },
  },
  {
    key: 'ema_200',
    label: 'EMA 200',
    shortLabel: 'EMA 200',
    category: 'Trend',
    tvStudyId: 'MAExp@tv-basicstudies',
    inputs: { length: 200 },
  },
  {
    key: 'sma_20',
    label: 'SMA 20',
    shortLabel: 'SMA 20',
    category: 'Trend',
    tvStudyId: 'MASimple@tv-basicstudies',
    inputs: { length: 20 },
    catalogType: 'SMA',
  },
  {
    key: 'sma_50',
    label: 'SMA 50',
    shortLabel: 'SMA 50',
    category: 'Trend',
    tvStudyId: 'MASimple@tv-basicstudies',
    inputs: { length: 50 },
  },
  {
    key: 'sma_200',
    label: 'SMA 200',
    shortLabel: 'SMA 200',
    category: 'Trend',
    tvStudyId: 'MASimple@tv-basicstudies',
    inputs: { length: 200 },
  },
  {
    key: 'vwap',
    label: 'VWAP',
    shortLabel: 'VWAP',
    category: 'Trend',
    tvStudyId: 'VWAP@tv-basicstudies',
    catalogType: 'VWAP',
  },
  {
    key: 'ichimoku',
    label: 'Ichimoku Cloud',
    shortLabel: 'Ichimoku',
    category: 'Trend',
    tvStudyId: 'IchimokuCloud@tv-basicstudies',
    catalogType: 'ICHIMOKU',
  },
  {
    key: 'pivots',
    label: 'Pivot Points Standard',
    shortLabel: 'Pivots',
    category: 'Trend',
    tvStudyId: 'PivotPointsStandard@tv-basicstudies',
    catalogType: 'PIVOTS',
  },
  {
    key: 'psar',
    label: 'Parabolic SAR',
    shortLabel: 'PSAR',
    category: 'Trend',
    tvStudyId: 'PSAR@tv-basicstudies',
    catalogType: 'PSAR',
  },
  {
    key: 'bb',
    label: 'Bollinger Bands',
    shortLabel: 'BB',
    category: 'Volatility',
    tvStudyId: 'BB@tv-basicstudies',
    catalogType: 'BB',
  },
  {
    key: 'atr',
    label: 'Average True Range (ATR)',
    shortLabel: 'ATR',
    category: 'Volatility',
    tvStudyId: 'ATR@tv-basicstudies',
    catalogType: 'ATR',
  },
  {
    key: 'rsi',
    label: 'RSI (14)',
    shortLabel: 'RSI',
    category: 'Momentum',
    tvStudyId: 'RSI@tv-basicstudies',
    catalogType: 'RSI',
  },
  {
    key: 'macd',
    label: 'MACD',
    shortLabel: 'MACD',
    category: 'Momentum',
    tvStudyId: 'MACD@tv-basicstudies',
    catalogType: 'MACD',
  },
  {
    key: 'stoch',
    label: 'Stochastic Oscillator',
    shortLabel: 'Stoch',
    category: 'Momentum',
    tvStudyId: 'Stochastic@tv-basicstudies',
    catalogType: 'STOCH',
  },
  {
    key: 'cci',
    label: 'Commodity Channel Index (CCI)',
    shortLabel: 'CCI',
    category: 'Momentum',
    tvStudyId: 'CCI@tv-basicstudies',
    catalogType: 'CCI',
  },
  {
    key: 'obv',
    label: 'On-Balance Volume (OBV)',
    shortLabel: 'OBV',
    category: 'Volume',
    tvStudyId: 'OBV@tv-basicstudies',
    catalogType: 'OBV',
  },
  {
    key: 'mfi',
    label: 'Money Flow Index (MFI)',
    shortLabel: 'MFI',
    category: 'Volume',
    tvStudyId: 'MF@tv-basicstudies',
    catalogType: 'MFI',
  },
  {
    key: 'wma_20',
    label: 'WMA 20',
    shortLabel: 'WMA 20',
    category: 'Trend',
    tvStudyId: 'MAWeighted@tv-basicstudies',
    inputs: { length: 20 },
    catalogType: 'WMA',
  },
  {
    key: 'vwma',
    label: 'VWMA (Volume Weighted MA)',
    shortLabel: 'VWMA',
    category: 'Trend',
    tvStudyId: 'VWMA@tv-basicstudies',
  },
  {
    key: 'adx',
    label: 'Directional Movement / ADX',
    shortLabel: 'ADX',
    category: 'Trend',
    tvStudyId: 'DM@tv-basicstudies',
    catalogType: 'ADX',
  },
  {
    key: 'keltner',
    label: 'Keltner Channels',
    shortLabel: 'Keltner',
    category: 'Volatility',
    tvStudyId: 'KeltnerChannels@tv-basicstudies',
    catalogType: 'KELTNER',
  },
  {
    key: 'donchian',
    label: 'Donchian Channels',
    shortLabel: 'Donchian',
    category: 'Volatility',
    tvStudyId: 'DonchianChannels@tv-basicstudies',
    catalogType: 'DONCHIAN',
  },
  {
    key: 'roc',
    label: 'Rate of Change (ROC)',
    shortLabel: 'ROC',
    category: 'Momentum',
    tvStudyId: 'ROC@tv-basicstudies',
  },
  {
    key: 'momentum',
    label: 'Momentum (MOM)',
    shortLabel: 'MOM',
    category: 'Momentum',
    tvStudyId: 'MOM@tv-basicstudies',
  },
  {
    key: 'williams_r',
    label: 'Williams %R',
    shortLabel: 'Will %R',
    category: 'Momentum',
    tvStudyId: 'WilliamR@tv-basicstudies',
  },
  {
    key: 'cmf',
    label: 'Chaikin Money Flow (CMF)',
    shortLabel: 'CMF',
    category: 'Volume',
    tvStudyId: 'CMF@tv-basicstudies',
  },
];

const STUDY_PRESET_BY_KEY = new Map<string, TradingViewStudyPreset>(
  TRADINGVIEW_STUDY_CATALOG.map((item) => [item.key, item])
);

const CATALOG_TYPE_TO_STUDY_KEY = new Map<string, string>(
  TRADINGVIEW_STUDY_CATALOG.filter((item) => Boolean(item.catalogType)).map((item) => [
    item.catalogType!,
    item.key,
  ])
);

const CATALOG_TYPE_LABELS: Record<string, string> = {
  VOLUME_PROFILE: 'Volume Profile',
  SESSION_VP: 'Session VP',
  FRVP: 'Fixed Range VP',
  ANCHORED_VWAP: 'Anchored VWAP',
  SUPERTREND: 'Supertrend',
  SMC_SWINGS: 'SMC Swings',
  SMC_MSS: 'SMC MSS/BOS',
  SMC_FVG: 'SMC FVG',
  SMC_OB: 'SMC Order Blocks',
  SMC_LIQUIDITY: 'SMC Liquidity',
  CHART_PATTERNS: 'Chart Patterns',
  CANDLE_PATTERNS: 'Candle Patterns',
};

export const DEFAULT_TRADINGVIEW_STUDY_KEYS: string[] = [];

export const MAX_TRADINGVIEW_STUDIES = 12;

export function sanitizeTradingViewStudies(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const valid: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const key = item.trim();
    if (!STUDY_PRESET_BY_KEY.has(key) || seen.has(key)) continue;
    seen.add(key);
    valid.push(key);
    if (valid.length >= MAX_TRADINGVIEW_STUDIES) break;
  }
  return valid;
}

export function readSavedCatalogFavorites(): string[] | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(FAVORITE_INDICATORS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
  } catch {
    return null;
  }
}

export function mapCatalogFavoritesToTradingViewStudies(favorites: string[]): {
  studyKeys: string[];
  unsupportedFavorites: string[];
} {
  const studyKeys: string[] = [];
  const unsupportedFavorites: string[] = [];
  const seen = new Set<string>();

  for (const fav of favorites) {
    const key = fav.trim().toUpperCase();
    const mapped = CATALOG_TYPE_TO_STUDY_KEY.get(key);
    if (mapped) {
      if (!seen.has(mapped)) {
        seen.add(mapped);
        studyKeys.push(mapped);
      }
    } else if (key.length > 0) {
      unsupportedFavorites.push(CATALOG_TYPE_LABELS[key] || fav);
    }
  }

  return { studyKeys, unsupportedFavorites };
}

/**
 * Resolves the user's preferred TradingView study keys.
 * Precedence:
 *   1. Explicit settings.tradingViewStudies (including an empty array if the user cleared all studies)
 *   2. Any TradingView-compatible favorites explicitly saved in local Indicator Catalog
 *   3. DEFAULT_TRADINGVIEW_STUDY_KEYS (['volume'])
 */
export function resolveTradingViewStudyKeys(
  settings?: Pick<UserSettings, 'tradingViewStudies'> | null
): string[] {
  const explicit = sanitizeTradingViewStudies(settings?.tradingViewStudies);
  if (explicit !== undefined) return explicit;

  const savedFavorites = readSavedCatalogFavorites();
  if (savedFavorites && savedFavorites.length > 0) {
    const { studyKeys } = mapCatalogFavoritesToTradingViewStudies(savedFavorites);
    if (studyKeys.length > 0) {
      return Array.from(new Set(['volume', ...studyKeys])).slice(0, MAX_TRADINGVIEW_STUDIES);
    }
  }

  return [...DEFAULT_TRADINGVIEW_STUDY_KEYS];
}

/**
 * Converts internal preset keys into the `studies` array expected by `new TradingView.widget(...)`.
 */
export function buildTradingViewWidgetStudies(studyKeys: string[]): TradingViewWidgetStudyEntry[] {
  const safeKeys = sanitizeTradingViewStudies(studyKeys) ?? DEFAULT_TRADINGVIEW_STUDY_KEYS;
  return safeKeys.map((key) => {
    const preset = STUDY_PRESET_BY_KEY.get(key)!;
    if (preset.inputs && Object.keys(preset.inputs).length > 0) {
      return {
        id: preset.tvStudyId,
        inputs: { ...preset.inputs },
      };
    }
    return preset.tvStudyId;
  });
}

export function getTradingViewStudyPreset(key: string): TradingViewStudyPreset | undefined {
  return STUDY_PRESET_BY_KEY.get(key);
}

/**
 * Resolves native TradingView built-in studies to apply when viewing a Scout setup.
 * Always preserves the user's preferred studies, then layers either:
 *   1. The explicit strategy-selected indicators (`strategyIndicatorKeys` / `focus.strategyIndicatorKeys`), OR
 *   2. Context-matched native TradingView defaults when no strategy selection is supplied.
 */
export function buildScoutTradingViewStudies(
  focus: {
    timeframe?: string;
    primaryLabel?: string;
    entryZone?: string;
    strategyIndicatorKeys?: string[];
    overlays?: Array<{ kind?: string; category?: string; id?: string }>;
  } | null | undefined,
  preferredStudyKeys: string[],
  autoApplyScoutStudies = true,
  strategyIndicatorKeys?: string[]
): { studyKeys: string[]; autoAddedKeys: string[]; nonNativeKeys: string[] } {
  const baseKeys = sanitizeTradingViewStudies(preferredStudyKeys) ?? [...DEFAULT_TRADINGVIEW_STUDY_KEYS];
  if (!focus || !autoApplyScoutStudies) {
    return { studyKeys: baseKeys, autoAddedKeys: [], nonNativeKeys: [] };
  }

  const combined = [...baseKeys];
  const existing = new Set(baseKeys);
  const autoAddedKeys: string[] = [];
  const nonNativeKeys: string[] = [];

  const addIfMissing = (key: string) => {
    if (existing.has(key) || combined.length >= MAX_TRADINGVIEW_STUDIES) return;
    if (!STUDY_PRESET_BY_KEY.has(key)) {
      if (!nonNativeKeys.includes(key)) nonNativeKeys.push(key);
      return;
    }
    existing.add(key);
    combined.push(key);
    autoAddedKeys.push(key);
  };

  const explicitStrategyKeys =
    strategyIndicatorKeys !== undefined
      ? strategyIndicatorKeys
      : focus.strategyIndicatorKeys;

  if (Array.isArray(explicitStrategyKeys)) {
    for (const rawKey of explicitStrategyKeys) {
      if (typeof rawKey === 'string' && rawKey.trim()) {
        addIfMissing(rawKey.trim());
      }
    }
    return { studyKeys: combined, autoAddedKeys, nonNativeKeys };
  }

  addIfMissing('volume');

  const overlays = Array.isArray(focus.overlays) ? focus.overlays : [];
  const hasTrendMa = baseKeys.some((k) => k.startsWith('ema_') || k.startsWith('sma_'));
  if (!hasTrendMa) {
    addIfMissing('ema_20');
    addIfMissing('ema_50');
  }

  const hasStructureOrLiquidity = overlays.some((ov) =>
    ov.category === 'BOS' ||
    ov.category === 'MSS' ||
    ov.category === 'SWING' ||
    ov.category === 'LIQUIDITY'
  );
  if (hasStructureOrLiquidity) {
    addIfMissing('pivots');
  }

  const isIntraday = ['1m', '5m', '15m', '1h'].includes(focus.timeframe || '');
  if (isIntraday) {
    addIfMissing('vwap');
  }

  const hasTradePlan = overlays.some(
    (ov) => ov.category === 'PLAN' || ov.id === 'ov-sl' || ov.id === 'ov-tp'
  );
  if (hasTradePlan) {
    addIfMissing('atr');
  }

  const labelLower = (focus.primaryLabel || '').toLowerCase();
  const hasZoneConfluence =
    Boolean(focus.entryZone) ||
    overlays.some((ov) => ov.category === 'HTF_ZONE' || ov.category === 'OB' || ov.category === 'FVG') ||
    /sweep|diverg|reversal|exhaust/.test(labelLower);
  if (hasZoneConfluence) {
    addIfMissing('rsi');
  }

  return { studyKeys: combined, autoAddedKeys, nonNativeKeys };
}

/**
 * Dark-theme TradingView study styling overrides passed directly to TradingView.widget.
 */
export function buildTradingViewStudyOverrides(): Record<string, unknown> {
  return {
    'volume.volume.color.0': 'rgba(244, 63, 94, 0.45)',
    'volume.volume.color.1': 'rgba(16, 185, 129, 0.45)',
    'volume.volume ma.color': '#f59e0b',
    'relative strength index.plot.color': '#38bdf8',
    'relative strength index.upper band.value': 70,
    'relative strength index.lower band.value': 30,
    'bollinger bands.median.color': '#f59e0b',
    'bollinger bands.upper.color': 'rgba(56, 189, 248, 0.7)',
    'bollinger bands.lower.color': 'rgba(56, 189, 248, 0.7)',
    'bollinger bands.plots background.color': 'rgba(56, 189, 248, 0.06)',
    'moving average exponential.plot.color': '#f59e0b',
    'moving average.plot.color': '#38bdf8',
    'moving average weighted.plot.color': '#2dd4bf',
    'vwma.vwma.color': '#f472b6',
    'vwap.vwap.color': '#a855f7',
    'keltner channels.upper.color': 'rgba(16, 185, 129, 0.65)',
    'keltner channels.lower.color': 'rgba(16, 185, 129, 0.65)',
    'donchian channels.upper.color': 'rgba(245, 158, 11, 0.7)',
    'donchian channels.lower.color': 'rgba(245, 158, 11, 0.7)',
    'chaikin money flow.plot.color': '#34d399',
  };
}

/**
 * Builds a direct TradingView.com chart URL for opening the exact symbol & interval externally.
 */
export function buildTradingViewChartUrl(symbol: string, interval: string): string {
  const params = new URLSearchParams({
    symbol: symbol || 'FX:EURUSD',
    interval: interval || '15',
  });
  return `https://www.tradingview.com/chart/?${params.toString()}`;
}

