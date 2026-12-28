import React, { useState } from 'react';
import { ChevronDown, ChevronUp, RotateCcw, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { CustomStrategy, UserSettings } from '../../types/trade';
import { MAX_TRADINGVIEW_STUDIES } from '../../lib/charting/tradingViewStudies';
import {
  STRATEGY_INDICATOR_CATALOG,
  getDefaultIndicatorsForStrategy,
  resolveStrategyIndicatorKeys,
  type StrategyIndicatorCategory,
} from '../../lib/scout/strategyIndicators';

export interface StrategyIndicatorsCardProps {
  strategies: CustomStrategy[];
  settings: UserSettings;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
}

const CATEGORIES: StrategyIndicatorCategory[] = [
  'ICT / SMC',
  'Trend',
  'Volatility',
  'Momentum',
  'Volume',
];

export const StrategyIndicatorsCard: React.FC<StrategyIndicatorsCardProps> = ({
  strategies,
  settings,
  onUpdateSettings,
}) => {
  const activeStrategyId =
    settings.activeScoutStrategyId && strategies.some((s) => s.id === settings.activeScoutStrategyId)
      ? settings.activeScoutStrategyId
      : (strategies.find((s) => s.isDefault) || strategies[0])?.id || '';

  const [expandedId, setExpandedId] = useState<string>(activeStrategyId);
  const [limitNotice, setLimitNotice] = useState<string | null>(null);

  const autoApply = settings.autoApplyScoutStudies ?? true;

  const handleToggleAutoApply = () => {
    const next = !autoApply;
    try {
      localStorage.setItem('odin_tv_auto_scout_studies_v1', String(next));
    } catch {
      // Ignore storage access errors
    }
    onUpdateSettings({ autoApplyScoutStudies: next });
  };

  const handleToggleIndicator = (strategy: CustomStrategy, indicatorKey: string) => {
    const currentKeys = resolveStrategyIndicatorKeys(strategy, settings);
    const exists = currentKeys.includes(indicatorKey);
    let nextKeys: string[];

    if (exists) {
      nextKeys = currentKeys.filter((k) => k !== indicatorKey);
      setLimitNotice(null);
    } else if (currentKeys.length >= MAX_TRADINGVIEW_STUDIES) {
      setLimitNotice(`Select up to ${MAX_TRADINGVIEW_STUDIES} indicators per strategy for TradingView charts.`);
      return;
    } else {
      nextKeys = [...currentKeys, indicatorKey];
      setLimitNotice(null);
    }

    onUpdateSettings({
      strategyIndicators: {
        ...(settings.strategyIndicators || {}),
        [strategy.id]: nextKeys,
      },
    });
  };

  const handleResetStrategy = (strategy: CustomStrategy) => {
    const nextMap = { ...(settings.strategyIndicators || {}) };
    delete nextMap[strategy.id];
    setLimitNotice(null);
    onUpdateSettings({
      strategyIndicators: nextMap,
    });
  };

  const handleClearStrategy = (strategy: CustomStrategy) => {
    setLimitNotice(null);
    onUpdateSettings({
      strategyIndicators: {
        ...(settings.strategyIndicators || {}),
        [strategy.id]: [],
      },
    });
  };

  return (
    <section
      aria-label="Scout Strategy Chart Indicators"
      className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-3">
        <div className="space-y-1">
          <h4 className="text-xs font-bold text-amber-300 uppercase tracking-wider font-mono flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Scout Chart Indicators by Strategy</span>
          </h4>
          <p className="text-[11px] text-slate-400 leading-relaxed max-w-2xl">
            ICT / SMC defaults strictly to <span className="text-amber-200 font-medium">Fib Tool (Premium &amp; Discount), Nearby Liquidity, FVG, iFVG, OB, SZ, and DZ</span>. Items tagged <span className="text-amber-300 font-mono">Pine/Scout</span> run directly inside Scout and the generated Pine Script v5 overlay.
          </p>
        </div>

        <button
          type="button"
          aria-pressed={autoApply}
          onClick={handleToggleAutoApply}
          className={`px-3 py-1.5 min-h-[34px] rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
            autoApply
              ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
              : 'bg-white/5 border-white/10 text-slate-300 hover:text-white'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{autoApply ? 'Auto-load on Scout Charts: ON' : 'Auto-load on Scout Charts: OFF'}</span>
        </button>
      </div>

      {strategies.length > 0 && (
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <label htmlFor="settings-active-scout-strategy" className="text-slate-300 font-medium">
            Active Scout Strategy:
          </label>
          <select
            id="settings-active-scout-strategy"
            aria-label="Active Scout Strategy"
            value={activeStrategyId}
            onChange={(e) => {
              const id = e.target.value;
              onUpdateSettings({ activeScoutStrategyId: id });
              setExpandedId(id);
            }}
            className="bg-slate-950/70 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
          >
            {strategies.map((s) => (
              <option key={s.id} value={s.id} className="bg-slate-900">
                {s.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {limitNotice && (
        <div
          role="status"
          className="rounded-lg bg-amber-500/10 border border-amber-400/35 px-3 py-2 text-[11px] text-amber-200"
        >
          {limitNotice}
        </div>
      )}

      <div className="space-y-2.5">
        {strategies.map((strategy) => {
          const isExpanded = expandedId === strategy.id;
          const isCustom = Boolean(
            settings.strategyIndicators &&
              Object.prototype.hasOwnProperty.call(settings.strategyIndicators, strategy.id)
          );
          const selectedKeys = resolveStrategyIndicatorKeys(strategy, settings);
          const recommendedKeys = getDefaultIndicatorsForStrategy(strategy);

          return (
            <div
              key={strategy.id}
              data-testid={`strategy-indicators-${strategy.id}`}
              className={`rounded-xl border transition-colors ${
                isExpanded
                  ? 'bg-slate-950/60 border-amber-400/35'
                  : 'bg-black/30 border-white/10 hover:border-white/20'
              }`}
            >
              <button
                type="button"
                aria-expanded={isExpanded}
                onClick={() => setExpandedId(isExpanded ? '' : strategy.id)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-xs text-white truncate">{strategy.name}</span>
                    {strategy.category && (
                      <span className="text-[10px] font-mono text-slate-400 uppercase">{strategy.category}</span>
                    )}
                    {strategy.id === activeStrategyId && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-[10px] font-mono text-amber-200">
                        Active in Scout
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
                    {selectedKeys.length} / {MAX_TRADINGVIEW_STUDIES} indicators · {isCustom ? 'Custom' : 'Recommended'}
                  </div>
                </div>
                {isExpanded ? (
                  <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                )}
              </button>

              {isExpanded && (
                <div className="px-3.5 pb-3.5 pt-2 border-t border-white/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">
                      Recommended: {recommendedKeys.length} indicator{recommendedKeys.length === 1 ? '' : 's'}
                    </span>
                    <div className="flex items-center gap-2">
                      {selectedKeys.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleClearStrategy(strategy)}
                          className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-slate-300 cursor-pointer"
                        >
                          Clear All
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleResetStrategy(strategy)}
                        className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-[11px] text-amber-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        <span>Reset to Recommended</span>
                      </button>
                    </div>
                  </div>

                  {CATEGORIES.map((category) => (
                    <div key={category} className="space-y-1.5">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                        {category}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {STRATEGY_INDICATOR_CATALOG.filter((item) => item.category === category).map((item) => {
                          const isSelected = selectedKeys.includes(item.key);
                          return (
                            <button
                              key={item.key}
                              type="button"
                              title={item.description}
                              aria-pressed={isSelected}
                              onClick={() => handleToggleIndicator(strategy, item.key)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-colors cursor-pointer ${
                                isSelected
                                  ? item.nativeTradingView
                                    ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-100 font-semibold'
                                    : 'bg-amber-500/25 border-amber-400/60 text-amber-100 font-semibold'
                                  : 'bg-black/45 border-white/10 text-slate-300 hover:border-white/25 hover:text-white'
                              }`}
                            >
                              {item.label}
                              {!item.nativeTradingView ? ' · Pine/Scout' : ''}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
