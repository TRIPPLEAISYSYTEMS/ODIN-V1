import React, { useState } from 'react';
import { IndicatorType, ActiveIndicator } from '../types/charting';
import { X, Search, Plus, Check, Layers, Sparkles, Sliders } from 'lucide-react';

interface IndicatorCatalogModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeIndicators: ActiveIndicator[];
  onAddIndicator: (type: IndicatorType, name: string, category: ActiveIndicator['category'], isSubPane: boolean) => void;
}

interface CatalogItem {
  type: IndicatorType;
  name: string;
  category: ActiveIndicator['category'];
  description: string;
  isSubPane: boolean;
  defaultColor: string;
}

export const INDICATOR_CATALOG: CatalogItem[] = [
  {
    type: 'EMA',
    name: 'Exponential Moving Average (EMA)',
    category: 'Trend',
    description: 'Smooth moving average giving greater weight to recent price data.',
    isSubPane: false,
    defaultColor: '#f59e0b',
  },
  {
    type: 'SMA',
    name: 'Simple Moving Average (SMA)',
    category: 'Trend',
    description: 'Standard arithmetic average price over chosen period.',
    isSubPane: false,
    defaultColor: '#3b82f6',
  },
  {
    type: 'WMA',
    name: 'Weighted Moving Average (WMA)',
    category: 'Trend',
    description: 'Linearly weighted moving average emphasizing recent closes.',
    isSubPane: false,
    defaultColor: '#14b8a6',
  },
  {
    type: 'VWAP',
    name: 'Volume Weighted Average Price (VWAP)',
    category: 'Trend',
    description: 'Volume-weighted intraday institutional benchmark price level.',
    isSubPane: false,
    defaultColor: '#a855f7',
  },
  {
    type: 'SUPERTREND',
    name: 'Supertrend Strategy Indicator',
    category: 'Trend',
    description: 'ATR-based trailing stop & directional trend tracking envelope.',
    isSubPane: false,
    defaultColor: '#10b981',
  },
  {
    type: 'BB',
    name: 'Bollinger Bands (BB)',
    category: 'Volatility',
    description: 'Volatility bands placed 2 standard deviations above/below SMA.',
    isSubPane: false,
    defaultColor: '#38bdf8',
  },
  {
    type: 'RSI',
    name: 'Relative Strength Index (RSI)',
    category: 'Momentum',
    description: 'Oscillator tracking speed & magnitude of directional price movements (0–100).',
    isSubPane: true,
    defaultColor: '#ec4899',
  },
  {
    type: 'MACD',
    name: 'Moving Average Convergence Divergence (MACD)',
    category: 'Momentum',
    description: 'Trend-following momentum indicator showing relationship between 2 EMAs.',
    isSubPane: true,
    defaultColor: '#06b6d4',
  },
  {
    type: 'STOCH',
    name: 'Stochastic Oscillator',
    category: 'Momentum',
    description: 'Momentum indicator comparing closing price to price range over period.',
    isSubPane: true,
    defaultColor: '#f97316',
  },
  {
    type: 'VOLUME_PROFILE',
    name: 'Volume Profile (VPVR - Point of Control)',
    category: 'Institutional',
    description: 'Horizontal volume distribution displaying Point of Control (POC) & Value Area High/Low.',
    isSubPane: false,
    defaultColor: '#f59e0b',
  },
  {
    type: 'SMC_SWINGS',
    name: 'Swing Highs & Swing Lows (Confirmed)',
    category: 'SMC / ICT',
    description: 'Marks strictly confirmed structural swing highs and swing lows.',
    isSubPane: false,
    defaultColor: '#38bdf8',
  },
  {
    type: 'SMC_MSS',
    name: 'Market Structure Shifts (MSS)',
    category: 'SMC / ICT',
    description: 'Identifies causal close breaks above confirmed swing highs or below swing lows.',
    isSubPane: false,
    defaultColor: '#a855f7',
  },
  {
    type: 'SMC_FVG',
    name: 'Smart Money Fair Value Gaps (FVG)',
    category: 'SMC / ICT',
    description: 'Highlights 3-bar imbalance gaps engineered by institutional order flow.',
    isSubPane: false,
    defaultColor: '#eab308',
  },
  {
    type: 'SMC_OB',
    name: 'Smart Money Order Blocks (OB)',
    category: 'SMC / ICT',
    description: 'Renders institutional supply and demand accumulation zones.',
    isSubPane: false,
    defaultColor: '#3b82f6',
  },
  {
    type: 'SMC_LIQUIDITY',
    name: 'Liquidity Pools & Asian Range Sweeps',
    category: 'SMC / ICT',
    description: 'Tracks buy-side & sell-side stop clusters and session high/low purges.',
    isSubPane: false,
    defaultColor: '#f43f5e',
  },
];

export const IndicatorCatalogModal: React.FC<IndicatorCatalogModalProps> = ({
  isOpen,
  onClose,
  activeIndicators,
  onAddIndicator,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const categories = ['ALL', 'Trend', 'Momentum', 'Volatility', 'SMC / ICT', 'Institutional'];

  const filteredItems = INDICATOR_CATALOG.filter((item) => {
    const matchesSearch = item.name.toLowerCase().includes(searchTerm.toLowerCase()) || item.description.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory = selectedCategory === 'ALL' || item.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Indicator Engine Catalog"
      className="fixed inset-0 z-[999999] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
    >
      <div className="relative w-full max-w-2xl glass-tile rounded-3xl p-6 shadow-2xl border border-white/15 max-h-[85vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/15 text-amber-400 border border-amber-500/30">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-wide">
                High-Capacity Indicator Engine Catalog
              </h2>
              <p className="text-xs text-slate-400">
                Stack up to 50 concurrent technical indicators & institutional overlays
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Indicator Catalog"
            className="p-1.5 text-slate-400 hover:text-white rounded-xl hover:bg-white/10 transition-all cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Category Filter */}
        <div className="py-4 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3.5 top-3 text-slate-400" />
            <input
              type="text"
              aria-label="Search indicators"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search indicators (e.g., EMA, RSI, Volume Profile, FVG, Order Blocks)..."
              className="w-full bg-black/40 border border-white/15 rounded-xl pl-10 pr-4 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-400/50 backdrop-blur-md"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`text-xs px-3 py-1 rounded-xl font-medium transition-all cursor-pointer border ${
                  selectedCategory === cat
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 shadow-[0_0_10px_rgba(245,158,11,0.2)]'
                    : 'bg-white/[0.04] text-slate-400 border-white/10 hover:text-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Indicator List */}
        <div className="overflow-y-auto flex-1 space-y-2 pr-1">
          {filteredItems.map((item) => {
            const activeCount = activeIndicators.filter((i) => i.type === item.type).length;
            const isLimitReached = activeIndicators.length >= 50;

            return (
              <div
                key={item.type}
                className="p-3.5 rounded-2xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/10 transition-all flex items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-xs text-white">{item.name}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-md font-mono bg-white/10 text-amber-300">
                      {item.category}
                    </span>
                    {activeCount > 0 && (
                      <span className="text-[10px] px-2 py-0.5 rounded-md font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                        {activeCount} Active
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">{item.description}</p>
                </div>

                <button
                  onClick={() => {
                    onAddIndicator(item.type, item.name, item.category, item.isSubPane);
                  }}
                  disabled={isLimitReached}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 hover:border-amber-400 transition-all cursor-pointer shrink-0 flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            );
          })}
        </div>

        {/* Footer Active Indicator Counter */}
        <div className="pt-4 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
          <div className="flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-amber-400" />
            <span>Currently Active Indicators: <strong className="text-white font-mono">{activeIndicators.length} / 50</strong></span>
          </div>

          <button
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
