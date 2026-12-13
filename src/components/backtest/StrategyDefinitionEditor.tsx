import React, { useMemo } from 'react';
import {
  StrategyDefinition,
  DEFAULT_LONDON_SWEEP_STRATEGY,
} from '../../lib/backtest/strategySchema';
import { validateStrictStrategy } from '../../lib/backtest/validateStrictStrategy';
import { AlertTriangle, CheckCircle2, Plus, Trash2 } from 'lucide-react';

interface StrategyDefinitionEditorProps {
  strategy: StrategyDefinition;
  timeframe: string;
  hasNewsEvents: boolean;
  onChange: (next: StrategyDefinition) => void;
  onPresetSelect?: (preset: StrategyDefinition) => void;
}

const PRESETS: Array<{ label: string; value: StrategyDefinition }> = [
  {
    label: 'London FVG Displacement (Default)',
    value: DEFAULT_LONDON_SWEEP_STRATEGY,
  },
  {
    label: 'Asian Sweep + FVG + Structure Stop',
    value: {
      name: 'Asian Sweep + FVG Structure Stop',
      description: 'Sweep of causal Asian range into FVG continuation with structure swing SL and ATR trail',
      timeframes: { execution: '5m', context: ['15m'] },
      sessions: [{ name: 'London', startUTC: '07:00', endUTC: '11:00' }],
      filters: [{ type: 'maxTradesPerDay', value: 2 }],
      entry: {
        direction: 'both',
        allOf: [
          { type: 'liquiditySweep', reference: 'asianRange', minSizeAtr: 0.2 },
          { type: 'fairValueGap', minSizeAtr: 0.3 },
        ],
        orderType: 'market',
      },
      stopLoss: { type: 'structure', offsetAtr: 0.5 },
      takeProfit: { type: 'rMultiple', value: 2.5 },
      management: [{ type: 'trailingStop', trailMode: 'atr', atrMultiple: 1.5 }],
    },
  },
  {
    label: 'Order Block + Limit FVG Midpoint',
    value: {
      name: 'Order Block + Limit FVG Midpoint',
      description: 'Mitigated Order Block aligned with FVG midpoint limit entry',
      timeframes: { execution: '15m', context: ['1h'] },
      sessions: [{ name: 'London-NY Overlap', startUTC: '12:00', endUTC: '16:00' }],
      filters: [{ type: 'htfTrend', timeframe: '1h', period: 50 }],
      entry: {
        direction: 'both',
        allOf: [
          { type: 'orderBlock', lookbackBars: 20, minSizeAtr: 0.5 },
          { type: 'fairValueGap', minSizeAtr: 0.25 },
        ],
        orderType: 'limit',
        limitAt: 'fvgMidpoint',
        expireAfterBars: 10,
      },
      stopLoss: { type: 'atr', offsetAtr: 1.5 },
      takeProfit: { type: 'rMultiple', value: 2 },
      management: [
        { type: 'partialClose', atR: 1, percent: 50 },
        { type: 'moveToBreakeven', atR: 1 },
      ],
    },
  },
];

export const StrategyDefinitionEditor: React.FC<StrategyDefinitionEditorProps> = ({
  strategy,
  timeframe,
  hasNewsEvents,
  onChange,
  onPresetSelect,
}) => {
  const validation = useMemo(
    () =>
      validateStrictStrategy(strategy, {
        dataTimeframe: timeframe,
        hasNewsEvents,
        allowDisabledNewsFilter: true,
      }),
    [strategy, timeframe, hasNewsEvents]
  );

  const rules = strategy.entry.allOf || [];
  const sessions = strategy.sessions || [];
  const filters = strategy.filters || [];
  const management = strategy.management || [];

  const updateRule = (idx: number, patch: Record<string, any>) => {
    const nextRules = rules.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    onChange({
      ...strategy,
      entry: { ...strategy.entry, allOf: nextRules as any },
    });
  };

  const addRule = () => {
    onChange({
      ...strategy,
      entry: {
        ...strategy.entry,
        allOf: [...rules, { type: 'marketStructureShift', swingLeft: 2, swingRight: 1 }],
      },
    });
  };

  const removeRule = (idx: number) => {
    const next = rules.filter((_, i) => i !== idx);
    onChange({
      ...strategy,
      entry: { ...strategy.entry, allOf: next },
    });
  };

  const addSession = () => {
    onChange({
      ...strategy,
      sessions: [...sessions, { name: 'NY Session', startUTC: '13:00', endUTC: '17:00' }],
    });
  };

  const removeSession = (idx: number) => {
    onChange({ ...strategy, sessions: sessions.filter((_, i) => i !== idx) });
  };

  const updateSession = (idx: number, patch: Partial<{ name: string; startUTC: string; endUTC: string }>) => {
    onChange({
      ...strategy,
      sessions: sessions.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    });
  };

  const addManagement = (type: 'moveToBreakeven' | 'partialClose' | 'trailingStop' | 'timeStop') => {
    const base =
      type === 'moveToBreakeven'
        ? { type, atR: 1 }
        : type === 'partialClose'
          ? { type, atR: 1, percent: 50 }
          : type === 'trailingStop'
            ? { type, trailMode: 'atr' as const, atrMultiple: 1.5 }
            : { type, barsLimit: 24 };
    onChange({
      ...strategy,
      management: [...management, base],
    });
  };

  const removeManagement = (idx: number) => {
    onChange({
      ...strategy,
      management: management.filter((_, i) => i !== idx),
    });
  };

  const updateManagement = (idx: number, patch: Record<string, any>) => {
    onChange({
      ...strategy,
      management: management.map((m, i) => (i === idx ? { ...m, ...patch } : m)) as any,
    });
  };

  const htfFilter = filters.find((f) => f.type === 'htfTrend');
  const maxTradesFilter = filters.find((f) => f.type === 'maxTradesPerDay');

  const toggleHtfTrend = (enabled: boolean) => {
    const rest = filters.filter((f) => f.type !== 'htfTrend');
    if (enabled) {
      onChange({
        ...strategy,
        filters: [...rest, { type: 'htfTrend', timeframe: '1h', period: 50 }],
      });
    } else {
      onChange({ ...strategy, filters: rest });
    }
  };

  const updateHtfFilter = (patch: Partial<{ timeframe: string; period: number }>) => {
    onChange({
      ...strategy,
      filters: filters.map((f) => (f.type === 'htfTrend' ? { ...f, ...patch } : f)),
    });
  };

  const setMaxDailyTrades = (value: number) => {
    const rest = filters.filter((f) => f.type !== 'maxTradesPerDay');
    if (value > 0) {
      onChange({ ...strategy, filters: [...rest, { type: 'maxTradesPerDay', value }] });
    } else {
      onChange({ ...strategy, filters: rest });
    }
  };

  return (
    <div className="space-y-3 text-xs">
      {/* Preset Bar & Name */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1" htmlFor="strategy-preset-select">
            Strategy Template
          </label>
          <select
            id="strategy-preset-select"
            value={PRESETS.find((p) => p.value.name === strategy.name)?.value.name || '__custom__'}
            onChange={(e) => {
              const found = PRESETS.find((p) => p.value.name === e.target.value);
              if (found) {
                const cloned = structuredClone(found.value);
                if (onPresetSelect) onPresetSelect(cloned);
                else onChange(cloned);
              }
            }}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500/60"
          >
            {PRESETS.map((p) => (
              <option key={p.value.name} value={p.value.name}>
                {p.label}
              </option>
            ))}
            <option value="__custom__">Custom Strategy Definition</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1" htmlFor="strategy-name-input">
            Strategy Name
          </label>
          <input
            id="strategy-name-input"
            type="text"
            value={strategy.name}
            onChange={(e) => onChange({ ...strategy, name: e.target.value })}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500/60"
          />
        </div>
      </div>

      {/* Inline Validation Banner */}
      {!validation.valid ? (
        <div
          role="alert"
          className="p-2.5 bg-red-950/60 border border-red-800/80 rounded-lg text-red-200 space-y-1"
        >
          <div className="font-semibold flex items-center gap-1.5 text-[11px]">
            <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
            <span>Strategy validation failed ({validation.unsupportedItems.length} issue(s))</span>
          </div>
          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-red-300">
            {validation.unsupportedItems.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="px-2.5 py-1.5 bg-emerald-950/40 border border-emerald-800/50 rounded-lg text-emerald-300 text-[11px] flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>Deterministic strategy rules valid for {timeframe} execution</span>
        </div>
      )}

      {/* Entry Direction & Order Type */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1" htmlFor="entry-direction-select">
            Direction
          </label>
          <select
            id="entry-direction-select"
            value={strategy.entry.direction}
            onChange={(e) =>
              onChange({
                ...strategy,
                entry: { ...strategy.entry, direction: e.target.value as 'both' | 'long' | 'short' },
              })
            }
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
          >
            <option value="both">Both (Long & Short)</option>
            <option value="long">Long Only</option>
            <option value="short">Short Only</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1" htmlFor="entry-order-type-select">
            Order Type
          </label>
          <select
            id="entry-order-type-select"
            value={strategy.entry.orderType}
            onChange={(e) => {
              const orderType = e.target.value as 'market' | 'limit';
              onChange({
                ...strategy,
                entry: {
                  ...strategy.entry,
                  orderType,
                  limitAt: orderType === 'limit' ? 'fvgMidpoint' : undefined,
                  expireAfterBars: orderType === 'limit' ? strategy.entry.expireAfterBars ?? 8 : undefined,
                },
              });
            }}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
          >
            <option value="market">Market</option>
            <option value="limit">Limit (FVG Midpoint)</option>
          </select>
        </div>

        {strategy.entry.orderType === 'limit' && (
          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1" htmlFor="limit-expire-bars">
              Expire Bars
            </label>
            <input
              id="limit-expire-bars"
              type="number"
              min="1"
              max="100"
              value={strategy.entry.expireAfterBars ?? 8}
              onChange={(e) =>
                onChange({
                  ...strategy,
                  entry: { ...strategy.entry, expireAfterBars: Math.max(1, parseInt(e.target.value, 10) || 1) },
                })
              }
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white font-mono tabular-nums"
            />
          </div>
        )}
      </div>

      {/* Entry Rules Builder (allOf) */}
      <div className="space-y-2 border-t border-slate-800/80 pt-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-slate-300">Entry Conditions (All Required)</span>
          <button
            type="button"
            onClick={addRule}
            className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-amber-400 text-[11px] rounded font-semibold flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-3 h-3" />
            Add Rule
          </button>
        </div>

        <div className="space-y-1.5">
          {rules.map((rule, idx) => (
            <div
              key={idx}
              className="flex flex-wrap items-center gap-2 p-2 bg-slate-950 border border-slate-800 rounded-lg"
            >
              <select
                aria-label={`Entry rule ${idx + 1} type`}
                value={rule.type}
                onChange={(e) => {
                  const nextType = e.target.value as any;
                  if (nextType === 'fairValueGap') {
                    updateRule(idx, { type: nextType, minSizeAtr: 0.3, reference: undefined });
                  } else if (nextType === 'marketStructureShift') {
                    updateRule(idx, { type: nextType, swingLeft: 2, swingRight: 1 });
                  } else if (nextType === 'liquiditySweep') {
                    updateRule(idx, { type: nextType, reference: 'asianRange', minSizeAtr: 0.2 });
                  } else if (nextType === 'orderBlock') {
                    updateRule(idx, { type: nextType, lookbackBars: 20, minSizeAtr: 0.5 });
                  } else if (nextType === 'indicator') {
                    updateRule(idx, {
                      type: nextType,
                      indicatorName: 'rsi',
                      condition: '<',
                      threshold: 40,
                    });
                  }
                }}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-white"
              >
                <option value="fairValueGap">Fair Value Gap</option>
                <option value="marketStructureShift">Market Structure Shift</option>
                <option value="liquiditySweep">Liquidity Sweep (Causal)</option>
                <option value="orderBlock">Order Block Mitigation</option>
                <option value="indicator">RSI Indicator</option>
              </select>

              {rule.type === 'fairValueGap' && (
                <label className="flex items-center gap-1 text-[11px] text-slate-400">
                  <span>Min ATR:</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    value={rule.minSizeAtr ?? 0.3}
                    onChange={(e) => updateRule(idx, { minSizeAtr: parseFloat(e.target.value) || 0 })}
                    className="w-16 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-white font-mono tabular-nums"
                  />
                </label>
              )}

              {rule.type === 'marketStructureShift' && (
                <>
                  <label className="flex items-center gap-1 text-[11px] text-slate-400">
                    <span>Left:</span>
                    <input
                      type="number"
                      min="1"
                      max="10"
                      value={rule.swingLeft ?? 2}
                      onChange={(e) => updateRule(idx, { swingLeft: parseInt(e.target.value, 10) || 2 })}
                      className="w-12 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-white font-mono tabular-nums"
                    />
                  </label>
                  <label className="flex items-center gap-1 text-[11px] text-slate-400">
                    <span>Right:</span>
                    <input
                      type="number"
                      min="1"
                      max="10"
                      value={rule.swingRight ?? 1}
                      onChange={(e) => updateRule(idx, { swingRight: parseInt(e.target.value, 10) || 1 })}
                      className="w-12 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-white font-mono tabular-nums"
                    />
                  </label>
                </>
              )}

              {rule.type === 'liquiditySweep' && (
                <select
                  aria-label="Sweep Reference"
                  value={rule.reference || 'asianRange'}
                  onChange={(e) => updateRule(idx, { reference: e.target.value })}
                  className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs text-white"
                >
                  <option value="asianRange">Asian Range</option>
                  <option value="pdhl">Prev Day H/L</option>
                  <option value="pwhl">Prev Week H/L</option>
                  <option value="equalLevels">Equal H/L</option>
                  <option value="confirmedSwings">Confirmed Swings</option>
                  <option value="all">All Pools</option>
                </select>
              )}

              {rule.type === 'orderBlock' && (
                <>
                  <label className="flex items-center gap-1 text-[11px] text-slate-400">
                    <span>Lookback:</span>
                    <input
                      type="number"
                      min="2"
                      max="100"
                      value={rule.lookbackBars ?? 20}
                      onChange={(e) => updateRule(idx, { lookbackBars: parseInt(e.target.value, 10) || 20 })}
                      className="w-14 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-white font-mono tabular-nums"
                    />
                  </label>
                  <label className="flex items-center gap-1 text-[11px] text-slate-400">
                    <span>Min ATR:</span>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={rule.minSizeAtr ?? 0.5}
                      onChange={(e) => updateRule(idx, { minSizeAtr: parseFloat(e.target.value) || 0 })}
                      className="w-14 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-white font-mono tabular-nums"
                    />
                  </label>
                </>
              )}

              {rule.type === 'indicator' && (
                <>
                  <select
                    aria-label={`RSI Condition ${idx + 1}`}
                    value={
                      rule.condition === 'lt'
                        ? '<'
                        : rule.condition === 'gt'
                          ? '>'
                          : rule.condition || '<'
                    }
                    onChange={(e) => updateRule(idx, { condition: e.target.value })}
                    className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-xs text-white"
                  >
                    <option value="<">Below (&lt;)</option>
                    <option value="<=">At or Below (&lt;=)</option>
                    <option value=">">Above (&gt;)</option>
                    <option value=">=">At or Above (&gt;=)</option>
                    <option value="crossesBelow">Crosses Below</option>
                    <option value="crossesAbove">Crosses Above</option>
                  </select>
                  <input
                    type="number"
                    value={rule.threshold ?? 40}
                    onChange={(e) => updateRule(idx, { threshold: parseFloat(e.target.value) || 0 })}
                    className="w-14 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-white font-mono tabular-nums"
                  />
                </>
              )}

              <button
                type="button"
                aria-label={`Remove rule ${idx + 1}`}
                onClick={() => removeRule(idx)}
                className="ml-auto p-1 text-slate-500 hover:text-red-400 rounded"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Stop Loss & Take Profit */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 border-t border-slate-800/80 pt-2.5">
        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1" htmlFor="sl-type-select">
            Stop Loss Type
          </label>
          <select
            id="sl-type-select"
            value={strategy.stopLoss.type}
            onChange={(e) => {
              const t = e.target.value as 'atr' | 'pips' | 'structure';
              onChange({
                ...strategy,
                stopLoss:
                  t === 'pips'
                    ? { type: 'pips', pips: strategy.stopLoss.pips ?? 15 }
                    : t === 'structure'
                      ? { type: 'structure', offsetAtr: strategy.stopLoss.offsetAtr ?? 0.5 }
                      : { type: 'atr', offsetAtr: strategy.stopLoss.offsetAtr ?? 1.5 },
              });
            }}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white"
          >
            <option value="atr">ATR Multiple</option>
            <option value="pips">Fixed Pips</option>
            <option value="structure">Causal Structure</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1" htmlFor="sl-value-input">
            {strategy.stopLoss.type === 'pips' ? 'SL Pips' : 'SL Offset (ATR)'}
          </label>
          <input
            id="sl-value-input"
            type="number"
            step="0.1"
            min="0"
            value={
              strategy.stopLoss.type === 'pips'
                ? strategy.stopLoss.pips ?? 15
                : strategy.stopLoss.offsetAtr ?? 1.5
            }
            onChange={(e) => {
              const val = parseFloat(e.target.value) || 0;
              onChange({
                ...strategy,
                stopLoss:
                  strategy.stopLoss.type === 'pips'
                    ? { ...strategy.stopLoss, pips: val }
                    : { ...strategy.stopLoss, offsetAtr: val },
              });
            }}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white font-mono tabular-nums"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1" htmlFor="tp-r-input">
            Take Profit (R)
          </label>
          <input
            id="tp-r-input"
            type="number"
            step="0.25"
            min="0.25"
            value={strategy.takeProfit.value}
            onChange={(e) =>
              onChange({
                ...strategy,
                takeProfit: { type: 'rMultiple', value: Math.max(0.1, parseFloat(e.target.value) || 1) },
              })
            }
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white font-mono tabular-nums"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-slate-400 mb-1" htmlFor="max-daily-trades-input">
            Max Trades/Day
          </label>
          <input
            id="max-daily-trades-input"
            type="number"
            min="0"
            max="50"
            value={maxTradesFilter?.value ?? 0}
            onChange={(e) => setMaxDailyTrades(Math.max(0, parseInt(e.target.value, 10) || 0))}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-white font-mono tabular-nums"
          />
        </div>
      </div>

      {/* Filters & Sessions */}
      <div className="space-y-2 border-t border-slate-800/80 pt-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(htfFilter)}
              onChange={(e) => toggleHtfTrend(e.target.checked)}
            />
            <span className="text-[11px] font-semibold">Higher-Timeframe Trend Alignment (EMA)</span>
          </label>

          {htfFilter && (
            <div className="flex items-center gap-2">
              <select
                aria-label="HTF Filter Timeframe"
                value={htfFilter.timeframe || '1h'}
                onChange={(e) => updateHtfFilter({ timeframe: e.target.value })}
                className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-[11px] text-white"
              >
                <option value="15m">15m</option>
                <option value="1h">1h</option>
                <option value="4h">4h</option>
                <option value="1D">1D</option>
              </select>
              <input
                aria-label="HTF EMA Period"
                type="number"
                min="5"
                max="300"
                value={htfFilter.period ?? 50}
                onChange={(e) => updateHtfFilter({ period: parseInt(e.target.value, 10) || 50 })}
                className="w-16 bg-slate-950 border border-slate-800 rounded px-2 py-1 text-[11px] text-white font-mono tabular-nums"
              />
            </div>
          )}
        </div>

        {/* Sessions */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-400">Active UTC Sessions ({sessions.length})</span>
            <button
              type="button"
              onClick={addSession}
              className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] rounded font-medium flex items-center gap-1"
            >
              <Plus className="w-3 h-3" />
              Session
            </button>
          </div>
          {sessions.map((s, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
              <input
                type="text"
                aria-label={`Session ${idx + 1} name`}
                value={s.name}
                onChange={(e) => updateSession(idx, { name: e.target.value })}
                className="col-span-5 bg-slate-950 border border-slate-800 rounded px-2 py-1 text-[11px] text-white"
              />
              <input
                type="text"
                aria-label={`Session ${idx + 1} start UTC`}
                value={s.startUTC}
                onChange={(e) => updateSession(idx, { startUTC: e.target.value })}
                className="col-span-3 bg-slate-950 border border-slate-800 rounded px-2 py-1 text-[11px] text-white font-mono tabular-nums"
              />
              <input
                type="text"
                aria-label={`Session ${idx + 1} end UTC`}
                value={s.endUTC}
                onChange={(e) => updateSession(idx, { endUTC: e.target.value })}
                className="col-span-3 bg-slate-950 border border-slate-800 rounded px-2 py-1 text-[11px] text-white font-mono tabular-nums"
              />
              <button
                type="button"
                aria-label={`Remove session ${idx + 1}`}
                onClick={() => removeSession(idx)}
                className="col-span-1 p-1 text-slate-500 hover:text-red-400 flex justify-center"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Trade Management Rules */}
      <div className="space-y-1.5 border-t border-slate-800/80 pt-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-slate-400">Management Rules</span>
          <div className="flex flex-wrap gap-1">
            {(['moveToBreakeven', 'partialClose', 'trailingStop', 'timeStop'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => addManagement(t)}
                className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] rounded font-medium"
              >
                + {t === 'moveToBreakeven' ? 'Breakeven' : t === 'partialClose' ? 'Partial' : t === 'trailingStop' ? 'Trail' : 'Time Stop'}
              </button>
            ))}
          </div>
        </div>

        {management.map((m, idx) => (
          <div
            key={idx}
            className="flex flex-wrap items-center gap-2 p-2 bg-slate-950 border border-slate-800 rounded-lg text-[11px]"
          >
            <span className="font-semibold text-amber-300">{m.type}</span>
            {(m.type === 'moveToBreakeven' || m.type === 'partialClose') && (
              <label className="flex items-center gap-1 text-slate-400">
                <span>At R:</span>
                <input
                  type="number"
                  step="0.25"
                  value={m.atR ?? 1}
                  onChange={(e) => updateManagement(idx, { atR: parseFloat(e.target.value) || 1 })}
                  className="w-14 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-white font-mono tabular-nums"
                />
              </label>
            )}
            {m.type === 'partialClose' && (
              <label className="flex items-center gap-1 text-slate-400">
                <span>%:</span>
                <input
                  type="number"
                  min="5"
                  max="95"
                  value={m.percent ?? 50}
                  onChange={(e) => updateManagement(idx, { percent: parseInt(e.target.value, 10) || 50 })}
                  className="w-14 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-white font-mono tabular-nums"
                />
              </label>
            )}
            {m.type === 'trailingStop' && (
              <>
                <select
                  value={m.trailMode || 'atr'}
                  onChange={(e) => updateManagement(idx, { trailMode: e.target.value })}
                  className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-white"
                >
                  <option value="atr">ATR</option>
                  <option value="swing">Swing</option>
                </select>
                {(!m.trailMode || m.trailMode === 'atr') && (
                  <label className="flex items-center gap-1 text-slate-400">
                    <span>ATR x:</span>
                    <input
                      type="number"
                      step="0.25"
                      min="0.1"
                      value={m.atrMultiple ?? 1.5}
                      onChange={(e) => updateManagement(idx, { atrMultiple: parseFloat(e.target.value) || 1.5 })}
                      className="w-14 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-white font-mono tabular-nums"
                    />
                  </label>
                )}
              </>
            )}
            {m.type === 'timeStop' && (
              <label className="flex items-center gap-1 text-slate-400">
                <span>Bars:</span>
                <input
                  type="number"
                  min="1"
                  value={m.barsLimit ?? 24}
                  onChange={(e) => updateManagement(idx, { barsLimit: parseInt(e.target.value, 10) || 24 })}
                  className="w-14 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-white font-mono tabular-nums"
                />
              </label>
            )}
            <button
              type="button"
              onClick={() => removeManagement(idx)}
              className="ml-auto p-1 text-slate-500 hover:text-red-400"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
