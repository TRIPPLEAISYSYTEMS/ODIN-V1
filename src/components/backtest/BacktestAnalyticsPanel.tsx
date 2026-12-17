import React, { useMemo, useState } from 'react';
import { BacktestTrade } from '../../lib/backtest/engine';
import { computeBacktestAnalytics } from '../../lib/metrics';
import { StrategyDefinition } from '../../lib/backtest/strategySchema';
import { formatUtcDateTime, formatUtcAxisTick } from '../../lib/backtest/formatters';

interface BacktestAnalyticsPanelProps {
  trades: BacktestTrade[];
  initialBalance: number;
  sessions?: StrategyDefinition['sessions'];
  timeframe?: string;
  executedAt?: number;
  dateWindow?: { startTimestamp?: number; endTimestamp?: number };
}

type BreakdownTab = 'byInstrument' | 'bySession' | 'byWeekday' | 'byHour' | 'byDirection';

export const BacktestAnalyticsPanel: React.FC<BacktestAnalyticsPanelProps> = ({
  trades,
  initialBalance,
  sessions,
  timeframe,
  executedAt,
  dateWindow,
}) => {
  const [breakdownTab, setBreakdownTab] = useState<BreakdownTab>('byInstrument');

  const analytics = useMemo(
    () => computeBacktestAnalytics(trades, initialBalance, sessions),
    [trades, initialBalance, sessions]
  );

  if (trades.length === 0) {
    return (
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-8 text-center text-xs text-slate-400">
        No executed trades available for quantitative analytics. Run a simulation with qualifying signals first.
      </div>
    );
  }

  const activeRows = analytics.breakdowns[breakdownTab];
  const maxHistCount = Math.max(1, ...analytics.rHistogram.map((b) => b.count));

  // Underwater SVG path
  const svgW = 640;
  const svgH = 172;
  const plotLeft = 36;
  const plotRight = svgW - 12;
  const plotTop = 14;
  const plotBottom = svgH - 28;
  const minDd = Math.min(-0.5, ...analytics.underwaterCurve.map((p) => p.underwaterPercent));
  const underwaterPoints = analytics.underwaterCurve.map((p, idx) => {
    const x =
      analytics.underwaterCurve.length > 1
        ? (idx / (analytics.underwaterCurve.length - 1)) * (plotRight - plotLeft) + plotLeft
        : plotLeft;
    const y = plotTop + (Math.abs(p.underwaterPercent) / Math.abs(minDd)) * (plotBottom - plotTop);
    return { x, y, timestamp: p.timestamp };
  });
  const linePath =
    underwaterPoints.length > 1
      ? `M ${underwaterPoints.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' L ')}`
      : `M ${plotLeft},${plotTop} L ${plotRight},${plotTop}`;
  const areaPath =
    underwaterPoints.length > 1
      ? `M ${plotLeft},${plotTop} L ${underwaterPoints.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' L ')} L ${underwaterPoints[underwaterPoints.length - 1].x.toFixed(1)},${plotTop} Z`
      : '';

  const uwTickCount = Math.min(4, underwaterPoints.length);
  const uwTicks = Array.from({ length: uwTickCount }, (_, i) => {
    const idx =
      uwTickCount === 1
        ? 0
        : Math.round((i / (uwTickCount - 1)) * (underwaterPoints.length - 1));
    return underwaterPoints[idx];
  });

  const sortedEntryMin = trades.reduce((m, t) => Math.min(m, t.entryTime), Number.POSITIVE_INFINITY);
  const sortedExitMax = trades.reduce((m, t) => Math.max(m, t.exitTime), 0);
  const windowStart = dateWindow?.startTimestamp ?? (Number.isFinite(sortedEntryMin) ? sortedEntryMin : undefined);
  const windowEnd = dateWindow?.endTimestamp ?? (sortedExitMax > 0 ? sortedExitMax : undefined);
  const showMetaBanner = Boolean(timeframe || executedAt || (dateWindow?.startTimestamp && dateWindow?.endTimestamp));

  return (
    <div className="space-y-5">
      {showMetaBanner && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 text-[11px] font-mono text-slate-300 tabular-nums">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {timeframe && <span className="text-amber-300 font-semibold">Timeframe: {timeframe}</span>}
            {windowStart && windowEnd && (
              <span className="text-slate-400">
                Trades &amp; Window: {formatUtcDateTime(windowStart)} → {formatUtcDateTime(windowEnd)}
              </span>
            )}
          </div>
          {executedAt && <span className="text-emerald-300">Test Done: {formatUtcDateTime(executedAt, true)}</span>}
        </div>
      )}

      {/* Ratio Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-400">Sharpe Ratio (Ann.)</div>
          <div className="text-xl font-bold text-white font-mono tabular-nums mt-1">
            {analytics.sharpeRatio.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Daily UTC returns · rf = 0</div>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-400">Sortino Ratio (Ann.)</div>
          <div className="text-xl font-bold text-amber-400 font-mono tabular-nums mt-1">
            {analytics.sortinoRatio.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Downside deviation &lt; 0%</div>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] font-medium text-slate-400">Positions Analyzed</div>
          <div className="text-xl font-bold text-slate-100 font-mono tabular-nums mt-1">
            {analytics.positionCount}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {analytics.dailyReturns.length} active UTC day(s)
          </div>
        </div>
      </div>

      {/* Monthly Returns Matrix */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-white">Monthly Returns Heatmap</h4>
          <span className="text-[11px] text-slate-400">{analytics.monthlyReturns.length} month(s)</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
          {analytics.monthlyReturns.map((m) => (
            <div
              key={m.key}
              className={`p-2.5 rounded-lg border text-left ${
                m.netPnlUSD >= 0
                  ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-200'
                  : 'bg-red-950/40 border-red-800/60 text-red-200'
              }`}
            >
              <div className="text-[11px] font-mono text-slate-300">{m.key}</div>
              <div className="text-sm font-bold font-mono tabular-nums mt-0.5">
                {m.returnPercent >= 0 ? '+' : ''}
                {m.returnPercent.toFixed(2)}%
              </div>
              <div className="text-[10px] font-mono tabular-nums text-slate-400">
                ${m.netPnlUSD.toLocaleString()} · {m.tradesCount}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Underwater Drawdown Chart */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-semibold text-white">
            Underwater Drawdown Curve (%){timeframe ? ` · ${timeframe}` : ''}
          </h4>
          <span className="text-[11px] font-mono tabular-nums text-red-400">
            Worst: {minDd.toFixed(2)}%
          </span>
        </div>
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-40 bg-slate-950 rounded-lg border border-slate-800">
          <line x1={plotLeft} y1={plotTop} x2={plotRight} y2={plotTop} stroke="#334155" strokeDasharray="3 3" />
          <line x1={plotLeft} y1={plotBottom} x2={plotRight} y2={plotBottom} stroke="#1e293b" />
          <text x="6" y={plotTop + 4} fill="#94a3b8" fontSize="9" fontFamily="monospace">
            0%
          </text>
          <text x="4" y={plotBottom - 2} fill="#f87171" fontSize="9" fontFamily="monospace">
            {minDd.toFixed(1)}%
          </text>
          {uwTicks.map((pt, idx) => {
            const anchor = idx === 0 ? 'start' : idx === uwTicks.length - 1 ? 'end' : 'middle';
            return (
              <g key={`uw-tick-${idx}`}>
                <line
                  x1={pt.x}
                  y1={plotTop}
                  x2={pt.x}
                  y2={plotBottom + 4}
                  stroke="rgba(148,163,184,0.12)"
                  strokeDasharray="2 3"
                />
                <text
                  x={pt.x}
                  y={plotBottom + 16}
                  textAnchor={anchor}
                  fill="#94a3b8"
                  fontSize="9"
                  fontFamily="monospace"
                >
                  {formatUtcAxisTick(pt.timestamp)} UTC
                </text>
              </g>
            );
          })}
          {areaPath && <path d={areaPath} fill="rgba(239, 68, 68, 0.22)" />}
          <path d={linePath} fill="none" stroke="#ef4444" strokeWidth="1.75" />
        </svg>
      </div>

      {/* R-Multiple Histogram */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <h4 className="text-xs font-semibold text-white">R-Multiple Distribution</h4>
        <div className="overflow-x-auto scroll-strip pb-1">
          <div className="grid grid-cols-9 gap-1.5 items-end h-28 pt-2 min-w-[420px]">
            {analytics.rHistogram.map((bucket) => {
              const pctHeight = Math.round((bucket.count / maxHistCount) * 100);
              const isPositive = bucket.minR >= 0;
              return (
                <div key={bucket.label} className="flex flex-col items-center h-full justify-end gap-1">
                  <span className="text-[10px] font-mono tabular-nums text-slate-300">{bucket.count}</span>
                  <div className="w-full bg-slate-950 rounded-t h-16 flex items-end overflow-hidden border border-slate-800/80">
                    <div
                      style={{ height: `${Math.max(bucket.count > 0 ? 12 : 0, pctHeight)}%` }}
                      className={`w-full ${isPositive ? 'bg-emerald-500/80' : 'bg-red-500/80'}`}
                    />
                  </div>
                  <span className="text-[9px] font-mono text-slate-400 truncate max-w-full" title={bucket.label}>
                    {bucket.label.replace(' to ', '..')}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 5 Breakdowns Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-semibold text-white">Performance Breakdowns</h4>
          <div className="flex items-center gap-1 p-1 bg-slate-950 rounded-lg border border-slate-800 overflow-x-auto scroll-strip max-w-full">
            {(
              [
                ['byInstrument', 'Instrument'],
                ['bySession', 'Session'],
                ['byWeekday', 'Weekday'],
                ['byHour', 'Hour'],
                ['byDirection', 'Direction'],
              ] as Array<[BreakdownTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setBreakdownTab(key)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap transition-colors ${
                  breakdownTab === key
                    ? 'bg-amber-500 text-black font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-slate-950 text-slate-400 text-[11px]">
              <tr>
                <th className="p-2 font-medium">Segment</th>
                <th className="p-2 font-medium text-right">Positions</th>
                <th className="p-2 font-medium text-right">Win Rate</th>
                <th className="p-2 font-medium text-right">Expectancy</th>
                <th className="p-2 font-medium text-right">Net P&amp;L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {activeRows.map((row) => (
                <tr key={row.key} className="hover:bg-slate-800/40">
                  <td className="p-2 font-semibold text-white">{row.key}</td>
                  <td className="p-2 text-right font-mono tabular-nums">{row.tradesCount}</td>
                  <td className="p-2 text-right font-mono tabular-nums">{row.winRatePercent.toFixed(1)}%</td>
                  <td className="p-2 text-right font-mono tabular-nums">
                    {(row.tradesCount > 0 ? row.netR / row.tradesCount : 0).toFixed(2)}R
                  </td>
                  <td
                    className={`p-2 text-right font-mono tabular-nums font-semibold ${
                      row.netPnlUSD >= 0 ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    ${row.netPnlUSD.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
