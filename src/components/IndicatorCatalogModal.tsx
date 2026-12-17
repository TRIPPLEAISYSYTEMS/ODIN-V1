import React, { useState, useRef, useMemo } from 'react';
import {
  IndicatorType,
  ActiveIndicator,
  CustomScriptDefinition,
  IndicatorParamConfig,
} from '../types/charting';
import {
  loadCustomScripts,
  saveCustomScripts,
  evaluateCustomScript,
} from '../lib/indicators/customScript';
import { X, Search, Plus, Layers, Sliders, Star, Code2, Trash2 } from 'lucide-react';
import { useFocusTrap } from '../lib/useFocusTrap';

interface IndicatorCatalogModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeIndicators: ActiveIndicator[];
  onAddIndicator: (
    type: IndicatorType,
    name: string,
    category: ActiveIndicator['category'],
    isSubPane: boolean,
    params?: IndicatorParamConfig
  ) => void;
}

interface CatalogItem {
  type: IndicatorType;
  name: string;
  category: ActiveIndicator['category'];
  description: string;
  isSubPane: boolean;
  defaultColor: string;
  defaultPeriod?: number;
}

const STORAGE_KEY_FAVORITES = 'odin_favorite_indicators_v1';

export const INDICATOR_CATALOG: CatalogItem[] = [
  { type: 'EMA', name: 'Exponential Moving Average (EMA)', category: 'Trend', description: 'Smooth moving average giving greater weight to recent data.', isSubPane: false, defaultColor: '#f59e0b', defaultPeriod: 20 },
  { type: 'SMA', name: 'Simple Moving Average (SMA)', category: 'Trend', description: 'Standard arithmetic average price or source series over chosen period.', isSubPane: false, defaultColor: '#3b82f6', defaultPeriod: 20 },
  { type: 'WMA', name: 'Weighted Moving Average (WMA)', category: 'Trend', description: 'Linearly weighted moving average emphasizing recent closes.', isSubPane: false, defaultColor: '#14b8a6', defaultPeriod: 20 },
  { type: 'VWAP', name: 'Volume Weighted Average Price (VWAP)', category: 'Trend', description: 'Volume-weighted intraday benchmark price level (UTC daily reset).', isSubPane: false, defaultColor: '#a855f7' },
  { type: 'ANCHORED_VWAP', name: 'Anchored VWAP (AVWAP)', category: 'Institutional', description: 'Volume-weighted price anchored from a custom timestamp or midpoint.', isSubPane: false, defaultColor: '#22d3ee' },
  { type: 'SUPERTREND', name: 'Supertrend Strategy Indicator', category: 'Trend', description: 'ATR-based trailing stop & directional trend tracking envelope.', isSubPane: false, defaultColor: '#10b981', defaultPeriod: 10 },
  { type: 'ICHIMOKU', name: 'Ichimoku Cloud (Tenkan/Kijun/Kumo)', category: 'Trend', description: 'Equilibrium cloud momentum and multi-horizon trend baseline.', isSubPane: false, defaultColor: '#38bdf8' },
  { type: 'PSAR', name: 'Parabolic SAR', category: 'Trend', description: 'Step-accelerating stop and reverse dots.', isSubPane: false, defaultColor: '#eab308' },
  { type: 'PIVOTS', name: 'Daily Pivot Points (PP / R1 / S1)', category: 'Institutional', description: 'Classic floor-trader support and resistance pivots from prior UTC day.', isSubPane: false, defaultColor: '#94a3b8' },
  { type: 'BB', name: 'Bollinger Bands (BB)', category: 'Volatility', description: 'Volatility bands placed 2 standard deviations above/below SMA.', isSubPane: false, defaultColor: '#38bdf8', defaultPeriod: 20 },
  { type: 'KELTNER', name: 'Keltner Channels', category: 'Volatility', description: 'EMA midline bounded by ATR volatility channels.', isSubPane: false, defaultColor: '#0ea5e9', defaultPeriod: 20 },
  { type: 'DONCHIAN', name: 'Donchian Channels', category: 'Volatility', description: 'N-period highest high & lowest low breakout envelope.', isSubPane: false, defaultColor: '#818cf8', defaultPeriod: 20 },
  { type: 'ATR', name: 'Average True Range (ATR)', category: 'Volatility', description: 'Wilder-smoothed true range volatility oscillator.', isSubPane: true, defaultColor: '#f59e0b', defaultPeriod: 14 },
  { type: 'RSI', name: 'Relative Strength Index (RSI)', category: 'Momentum', description: 'Oscillator tracking speed & magnitude of price moves (0–100).', isSubPane: true, defaultColor: '#ec4899', defaultPeriod: 14 },
  { type: 'MACD', name: 'Moving Average Convergence Divergence (MACD)', category: 'Momentum', description: 'Trend-following momentum histogram & signal lines.', isSubPane: true, defaultColor: '#06b6d4' },
  { type: 'STOCH', name: 'Stochastic Oscillator (%K / %D)', category: 'Momentum', description: 'Momentum oscillator comparing close to period range.', isSubPane: true, defaultColor: '#f97316', defaultPeriod: 14 },
  { type: 'ADX', name: 'Average Directional Index (ADX / DI)', category: 'Momentum', description: 'Trend strength (ADX) paired with +DI / -DI directional lines.', isSubPane: true, defaultColor: '#a855f7', defaultPeriod: 14 },
  { type: 'CCI', name: 'Commodity Channel Index (CCI)', category: 'Momentum', description: 'Cyclical deviation from statistical mean price.', isSubPane: true, defaultColor: '#22c55e', defaultPeriod: 20 },
  { type: 'OBV', name: 'On-Balance Volume (OBV)', category: 'Volume', description: 'Cumulative directional volume flow.', isSubPane: true, defaultColor: '#38bdf8' },
  { type: 'MFI', name: 'Money Flow Index (MFI)', category: 'Volume', description: 'Volume-weighted RSI measuring buying & selling pressure.', isSubPane: true, defaultColor: '#f43f5e', defaultPeriod: 14 },
  { type: 'VOLUME_PROFILE', name: 'Volume Profile (VPVR - POC / VAH / VAL)', category: 'Institutional', description: 'Visible range horizontal volume histogram with POC & 70% Value Area.', isSubPane: false, defaultColor: '#f59e0b' },
  { type: 'SESSION_VP', name: 'Session Volume Profile', category: 'Institutional', description: 'Per-UTC session volume distribution and daily POC levels.', isSubPane: false, defaultColor: '#06b6d4' },
  { type: 'FRVP', name: 'Fixed Range Volume Profile (FRVP)', category: 'Institutional', description: 'Fixed-window volume profile with POC, VAH & VAL.', isSubPane: false, defaultColor: '#fbbf24' },
  { type: 'SMC_SWINGS', name: 'Swing Highs & Swing Lows (Confirmed)', category: 'SMC / ICT', description: 'Marks strictly confirmed structural swing highs and swing lows.', isSubPane: false, defaultColor: '#38bdf8' },
  { type: 'SMC_MSS', name: 'Market Structure Shifts (MSS)', category: 'SMC / ICT', description: 'Causal close breaks above confirmed swing highs or below swing lows.', isSubPane: false, defaultColor: '#a855f7' },
  { type: 'SMC_FVG', name: 'Smart Money Fair Value Gaps (FVG)', category: 'SMC / ICT', description: 'Highlights 3-bar imbalance gaps derived from candle OHLC structure.', isSubPane: false, defaultColor: '#eab308' },
  { type: 'SMC_OB', name: 'Smart Money Order Blocks (OB)', category: 'SMC / ICT', description: 'Highlights structural supply and demand reference zones.', isSubPane: false, defaultColor: '#3b82f6' },
  { type: 'SMC_LIQUIDITY', name: 'Liquidity Pools & Asian Range Sweeps', category: 'SMC / ICT', description: 'Tracks buy-side & sell-side stop clusters and session high/low sweeps.', isSubPane: false, defaultColor: '#f43f5e' },
  { type: 'CHART_PATTERNS', name: 'Automated Chart Patterns (H&S, Triangles, Double Top/Bottom)', category: 'Patterns', description: 'Causal structural detection of H&S, Double Tops/Bottoms, Wedges, Flags & Triangles.', isSubPane: false, defaultColor: '#38bdf8' },
  { type: 'CANDLE_PATTERNS', name: 'Automated Candlestick Patterns (Engulfing, Hammer, Pin Bar)', category: 'Patterns', description: 'Causal candlestick reversal & continuation labels with confidence.', isSubPane: false, defaultColor: '#f59e0b' },
];

export const IndicatorCatalogModal: React.FC<IndicatorCatalogModalProps> = ({
  isOpen,
  onClose,
  activeIndicators,
  onAddIndicator,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_FAVORITES);
      return raw ? JSON.parse(raw) : ['EMA', 'RSI', 'VOLUME_PROFILE', 'SMC_FVG'];
    } catch {
      return ['EMA', 'RSI', 'VOLUME_PROFILE', 'SMC_FVG'];
    }
  });
  const [customScripts, setCustomScripts] = useState<CustomScriptDefinition[]>(() => loadCustomScripts());
  const [scriptName, setScriptName] = useState('');
  const [scriptFormula, setScriptFormula] = useState('r = rsi(close, period)\nsma(r, 5)');
  const [scriptSubPane, setScriptSubPane] = useState(true);
  const [scriptColor, setScriptColor] = useState('#22d3ee');
  const [scriptError, setScriptError] = useState<string | null>(null);
  const [selectedSource, setSelectedSource] = useState<string>('close');
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(dialogRef, isOpen, onClose);

  const stackableSources = useMemo(() => {
    const base = [
      { value: 'close', label: 'Close Price' },
      { value: 'open', label: 'Open Price' },
      { value: 'high', label: 'High Price' },
      { value: 'low', label: 'Low Price' },
      { value: 'hl2', label: 'HL/2' },
      { value: 'hlc3', label: 'HLC/3' },
      { value: 'volume', label: 'Volume' },
    ];
    const indSources = activeIndicators
      .filter((i) => ['SMA', 'EMA', 'WMA', 'RSI', 'MACD', 'STOCH', 'ATR', 'CCI', 'MFI', 'OBV', 'VWAP', 'CUSTOM_SCRIPT'].includes(i.type))
      .map((i) => {
        const field =
          i.type === 'MACD'
            ? `MACD_LINE_${i.id}`
            : i.type === 'STOCH'
            ? `STOCH_K_${i.id}`
            : `${i.type}_${i.id}`;
        return {
          value: `ind:${i.id}:${field}`,
          label: `Indicator: ${i.name}`,
        };
      });
    return [...base, ...indSources];
  }, [activeIndicators]);

  if (!isOpen) return null;

  const toggleFavorite = (type: string) => {
    setFavorites((prev) => {
      const next = prev.includes(type) ? prev.filter((x) => x !== type) : [...prev, type];
      try {
        localStorage.setItem(STORAGE_KEY_FAVORITES, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const handleSaveCustomScript = (e: React.FormEvent) => {
    e.preventDefault();
    const testBars = Array.from({ length: 30 }, (_, i) => ({
      timestamp: 1_700_000_000_000 + i * 60_000,
      formattedTime: `${i}`,
      open: 100 + i * 0.1,
      high: 101 + i * 0.1,
      low: 99 + i * 0.1,
      close: 100.5 + i * 0.1,
      volume: 100,
    }));
    const check = evaluateCustomScript(scriptFormula, testBars, { period: 14 });
    if (check.error) {
      setScriptError(check.error);
      return;
    }
    setScriptError(null);
    const created: CustomScriptDefinition = {
      id: `script-${Date.now()}`,
      name: scriptName.trim() || 'Custom Script',
      description: scriptFormula.split('\n')[0].slice(0, 64),
      formula: scriptFormula.trim(),
      isSubPane: scriptSubPane,
      color: scriptColor,
      defaultPeriod: 14,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const next = [created, ...customScripts];
    setCustomScripts(next);
    saveCustomScripts(next);
    setScriptName('');
  };

  const handleDeleteScript = (id: string) => {
    const next = customScripts.filter((s) => s.id !== id);
    setCustomScripts(next);
    saveCustomScripts(next);
  };

  const categories = [
    'ALL',
    'Favorites',
    'Trend',
    'Momentum',
    'Volatility',
    'Volume',
    'SMC / ICT',
    'Institutional',
    'Patterns',
    'Custom',
  ];

  const filteredItems = INDICATOR_CATALOG.filter((item) => {
    const matchesSearch =
      item.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.description.toLowerCase().includes(searchTerm.toLowerCase());
    if (!matchesSearch) return false;
    if (selectedCategory === 'Favorites') return favorites.includes(item.type);
    if (selectedCategory === 'Custom') return false;
    return selectedCategory === 'ALL' || item.category === selectedCategory;
  });

  const filteredScripts = customScripts.filter(
    (s) =>
      s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.formula.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Indicator Engine Catalog"
      onClick={onClose}
      className="fixed inset-0 z-[999999] flex items-start sm:items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-3xl glass-tile rounded-3xl p-4 sm:p-6 my-auto shadow-2xl border border-white/15 max-h-[92dvh] sm:max-h-[88dvh] flex flex-col"
      >
        <div className="flex items-center justify-between pb-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30">
              <Layers className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-wide">
                Indicator &amp; Script Catalog
              </h2>
              <p className="text-xs text-slate-400">
                Stack up to 50 indicators, choose indicator-on-indicator sources, or author custom formulas
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Indicator Catalog"
            className="p-1.5 text-slate-400 hover:text-white rounded-xl hover:bg-white/10 transition-all cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="py-3 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="relative sm:col-span-7">
              <Search className="w-4 h-4 absolute left-3.5 top-2.5 text-slate-400" aria-hidden="true" />
              <input
                type="text"
                aria-label="Search indicators"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search EMA, RSI, Anchored VWAP, Patterns, Scripts..."
                className="w-full bg-black/40 border border-white/15 rounded-xl pl-10 pr-4 py-2 text-xs text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-amber-400/50"
              />
            </div>

            <div className="sm:col-span-5">
              <select
                aria-label="Input Source for New Indicator"
                value={selectedSource}
                onChange={(e) => setSelectedSource(e.target.value)}
                className="w-full bg-black/40 border border-white/15 rounded-xl px-3 py-2 text-xs text-amber-300 font-mono focus:outline-none"
                title="Select Price or Another Indicator Output as Input Source"
              >
                {stackableSources.map((src) => (
                  <option key={src.value} value={src.value} className="bg-slate-900 text-white">
                    Source: {src.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`text-xs px-2.5 py-1 rounded-xl font-medium transition-all cursor-pointer border whitespace-nowrap ${
                  selectedCategory === cat
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                    : 'bg-white/[0.04] text-slate-400 border-white/10 hover:text-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-y-auto flex-1 space-y-2 pr-1">
          {selectedCategory === 'Custom' && (
            <div className="space-y-4">
              <form onSubmit={handleSaveCustomScript} className="p-4 rounded-2xl bg-black/50 border border-amber-500/30 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                    <Code2 className="w-4 h-4" />
                    Custom Script Studio (Sandboxed Formula)
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">
                    sma, ema, wma, rsi, atr, stdev, highest, lowest, crossover, iff
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="Script Name (e.g. Smoothed RSI)"
                    value={scriptName}
                    onChange={(e) => setScriptName(e.target.value)}
                    className="sm:col-span-2 bg-slate-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white"
                  />
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={scriptSubPane}
                        onChange={(e) => setScriptSubPane(e.target.checked)}
                      />
                      Sub-pane
                    </label>
                    <input
                      type="color"
                      value={scriptColor}
                      onChange={(e) => setScriptColor(e.target.value)}
                      className="w-8 h-7 bg-transparent border border-white/15 rounded cursor-pointer"
                    />
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={scriptFormula}
                  onChange={(e) => setScriptFormula(e.target.value)}
                  className="w-full bg-slate-950 border border-white/15 rounded-xl p-2.5 text-xs font-mono text-cyan-300"
                  placeholder="fast = ema(close, 9)&#10;slow = ema(close, 21)&#10;fast - slow"
                />
                {scriptError && (
                  <div className="text-xs text-rose-400 font-mono">{scriptError}</div>
                )}
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    Save Script
                  </button>
                </div>
              </form>

              {filteredScripts.map((script) => (
                <div
                  key={script.id}
                  className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-xs text-white">{script.name}</span>
                      <span className="text-[10px] font-mono text-cyan-300">
                        {script.isSubPane ? 'Sub-Pane' : 'Overlay'}
                      </span>
                    </div>
                    <pre className="text-[10px] font-mono text-slate-400 truncate">{script.formula.replace(/\n/g, ' ; ')}</pre>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleDeleteScript(script.id)}
                      aria-label={`Delete script ${script.name}`}
                      className="p-1.5 text-rose-400 hover:bg-rose-500/20 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={activeIndicators.length >= 50}
                      onClick={() =>
                        onAddIndicator('CUSTOM_SCRIPT', script.name, 'Custom', script.isSubPane, {
                          period: script.defaultPeriod,
                          source: selectedSource,
                          scriptId: script.id,
                          scriptFormula: script.formula,
                          color: script.color,
                        })
                      }
                      className="px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 cursor-pointer flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {filteredItems.map((item) => {
            const activeCount = activeIndicators.filter((i) => i.type === item.type).length;
            const isLimitReached = activeIndicators.length >= 50;
            const isFav = favorites.includes(item.type);

            return (
              <div
                key={item.type}
                className="p-3.5 rounded-2xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/10 transition-all flex items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => toggleFavorite(item.type)}
                      aria-label={`Favorite ${item.name}`}
                      className="cursor-pointer text-slate-400 hover:text-amber-300"
                    >
                      <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-amber-400 text-amber-400' : ''}`} />
                    </button>
                    <span className="font-semibold text-xs text-white">{item.name}</span>
                    <span className="text-[10px] font-mono text-amber-300">{item.category}</span>
                    {activeCount > 0 && (
                      <span className="text-[10px] font-mono text-emerald-300">
                        · {activeCount} active
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">{item.description}</p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onAddIndicator(item.type, item.name, item.category, item.isSubPane, {
                      period: item.defaultPeriod ?? 14,
                      source: selectedSource,
                      color: item.defaultColor,
                    });
                  }}
                  disabled={isLimitReached}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 transition-all cursor-pointer shrink-0 flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            );
          })}
        </div>

        <div className="pt-4 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
          <div className="flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-amber-400" />
            <span>
              Active Indicators: <strong className="text-white font-mono">{activeIndicators.length} / 50</strong>
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-xs transition-all cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
