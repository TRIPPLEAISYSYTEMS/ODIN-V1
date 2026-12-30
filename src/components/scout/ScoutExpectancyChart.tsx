import React, { useMemo, useState } from 'react';
import { TrendingUp, Activity } from 'lucide-react';
import type { Trade } from '../../types/trade';
import {
  computeScoutExpectancySeries,
  type ScoutExpectancyPoint,
} from '../../lib/scout/scoutAutoLog';

export interface ScoutExpectancyChartProps {
  trades: Trade[];
  labAccountId?: string | null;
  isFiltered?: boolean;
}

type ChartMode = 'EXPECTANCY' | 'CUMULATIVE_R';

const SVG_WIDTH = 820;
const SVG_HEIGHT = 232;
const PAD_LEFT = 54;
const PAD_RIGHT = 52;
const PAD_TOP = 20;
const PAD_BOTTOM = 34;

function formatSignedR(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const clean = Number(val.toFixed(2));
  return `${clean > 0 ? '+' : ''}${clean}R`;
}

function formatPct(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return `${val.toFixed(1).replace(/\.0$/, '')}%`;
}

function outcomeDotColor(status: ScoutExpectancyPoint['status']): string {
  if (status === 'WIN') return '#34d399';
  if (status === 'LOSS') return '#fb7185';
  return '#94a3b8';
}

function outcomeBadgeClass(status: ScoutExpectancyPoint['status']): string {
  if (status === 'WIN') return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
  if (status === 'LOSS') return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
  return 'bg-slate-700/50 text-slate-300 border-white/15';
}

export const ScoutExpectancyChart: React.FC<ScoutExpectancyChartProps> = ({
  trades,
  labAccountId,
  isFiltered = false,
}) => {
  const [mode, setMode] = useState<ChartMode>('EXPECTANCY');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const series = useMemo(
    () => computeScoutExpectancySeries(trades, labAccountId),
    [trades, labAccountId]
  );

  const latest = series.length > 0 ? series[series.length - 1] : null;
  const activePoint =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < series.length
      ? series[hoveredIdx]
      : null;

  const chartMath = useMemo(() => {
    const plotW = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
    const plotH = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

    const primaryValues = series.map((p) =>
      mode === 'EXPECTANCY' ? (p.expectancyR ?? 0) : p.cumulativeR
    );
    const minRaw = primaryValues.length > 0 ? Math.min(0, ...primaryValues) : -1;
    const maxRaw = primaryValues.length > 0 ? Math.max(0, ...primaryValues) : 1;
    const spanRaw = maxRaw - minRaw;
    const padY = spanRaw > 0 ? spanRaw * 0.16 : 1;
    const minY = minRaw - (minRaw < 0 ? padY : padY * 0.35);
    const maxY = maxRaw + padY;
    const rangeY = Math.max(0.5, maxY - minY);

    const xFor = (idx: number) => {
      if (series.length <= 1) return PAD_LEFT + plotW / 2;
      return PAD_LEFT + (idx / (series.length - 1)) * plotW;
    };
    const yForR = (val: number) => PAD_TOP + plotH - ((val - minY) / rangeY) * plotH;
    const yForPct = (pct: number) => PAD_TOP + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH;
    const zeroY = yForR(0);

    const leftTicks: number[] = [];
    const tickCount = 4;
    for (let i = 0; i <= tickCount; i += 1) {
      leftTicks.push(minY + (rangeY * i) / tickCount);
    }

    const primaryPoints = series.map((p, idx) => ({
      point: p,
      x: xFor(idx),
      y: yForR(mode === 'EXPECTANCY' ? (p.expectancyR ?? 0) : p.cumulativeR),
      wrY: p.winRatePct !== null ? yForPct(p.winRatePct) : null,
    }));

    const linePath = primaryPoints
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ');

    const areaPath =
      primaryPoints.length >= 2
        ? `${linePath} L ${primaryPoints[primaryPoints.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${primaryPoints[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`
        : '';

    const wrPoints = primaryPoints.filter((pt) => pt.wrY !== null);
    const winRatePath = wrPoints
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${(pt.wrY as number).toFixed(1)}`)
      .join(' ');

    const xTickIndices =
      series.length <= 5
        ? series.map((_, i) => i)
        : Array.from(
            new Set([
              0,
              Math.floor((series.length - 1) * 0.25),
              Math.floor((series.length - 1) * 0.5),
              Math.floor((series.length - 1) * 0.75),
              series.length - 1,
            ])
          );

    const latestPrimaryVal =
      latest !== null
        ? mode === 'EXPECTANCY'
          ? (latest.expectancyR ?? 0)
          : latest.cumulativeR
        : 0;

    return {
      plotW,
      plotH,
      zeroY,
      leftTicks,
      primaryPoints,
      linePath,
      areaPath,
      winRatePath,
      xTickIndices,
      yForPct,
      latestPrimaryVal,
      isPositive: latestPrimaryVal >= 0,
    };
  }, [series, mode, latest]);

  const strokeColor = chartMath.isPositive ? '#34d399' : '#fb7185';
  const areaFillId = chartMath.isPositive ? 'scout-exp-fill-pos' : 'scout-exp-fill-neg';

  const expectancyTone =
    latest && latest.expectancyR !== null
      ? latest.expectancyR > 0
        ? 'text-emerald-300'
        : latest.expectancyR < 0
          ? 'text-rose-300'
          : 'text-slate-100'
      : 'text-slate-400';

  const tooltipLeftPct =
    activePoint !== null && hoveredIdx !== null
      ? (chartMath.primaryPoints[hoveredIdx].x / SVG_WIDTH) * 100
      : 50;
  const flipTooltipLeft = tooltipLeftPct > 68;

  return (
    <section
      aria-label="Scout Win/Loss Expectancy Over Time"
      data-testid="scout-expectancy-chart"
      className="glass-tile rounded-2xl border border-white/10 p-4 space-y-3"
    >
      {/* Header & Mode Switch */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <TrendingUp className="w-4 h-4 text-sky-300 shrink-0" aria-hidden="true" />
            <h3 className="text-xs sm:text-sm font-bold text-white tracking-tight">
              Win/Loss Expectancy Over Time
            </h3>
            {isFiltered && (
              <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/30 text-[10px] font-mono text-sky-200">
                Filtered
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400">
            {mode === 'EXPECTANCY'
              ? 'Running per-trade expectancy (R) alongside rolling win rate (%) across closed Scout Lab trades.'
              : 'Cumulative net R curve with individual win, loss, and breakeven outcomes.'}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Expectancy chart view"
          className="inline-flex rounded-xl bg-black/45 p-0.5 border border-white/10 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'EXPECTANCY'}
            onClick={() => setMode('EXPECTANCY')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              mode === 'EXPECTANCY'
                ? 'bg-sky-500/25 text-sky-100 border border-sky-400/40'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            Expectancy &amp; W/L
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'CUMULATIVE_R'}
            onClick={() => setMode('CUMULATIVE_R')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
              mode === 'CUMULATIVE_R'
                ? 'bg-sky-500/25 text-sky-100 border border-sky-400/40'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            Cumulative R
          </button>
        </div>
      </div>

      {/* Compact Metric Summary Strip */}
      {latest && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono tabular-nums">
          <div className="rounded-xl bg-black/35 border border-white/[0.06] px-2.5 py-1.5">
            <div className="text-[10px] font-sans text-slate-400">Expectancy</div>
            <div className={`font-bold ${expectancyTone}`}>
              {formatSignedR(latest.expectancyR)}
            </div>
          </div>
          <div className="rounded-xl bg-black/35 border border-white/[0.06] px-2.5 py-1.5">
            <div className="text-[10px] font-sans text-slate-400">Win Rate</div>
            <div className="font-bold text-sky-300">{formatPct(latest.winRatePct)}</div>
          </div>
          <div className="rounded-xl bg-black/35 border border-white/[0.06] px-2.5 py-1.5">
            <div className="text-[10px] font-sans text-slate-400">Loss Rate</div>
            <div className="font-bold text-rose-300">{formatPct(latest.lossRatePct)}</div>
          </div>
          <div className="rounded-xl bg-black/35 border border-white/[0.06] px-2.5 py-1.5">
            <div className="text-[10px] font-sans text-slate-400">W / L / BE</div>
            <div className="font-bold text-slate-100">
              <span className="text-emerald-300">{latest.wins}</span>
              {' / '}
              <span className="text-rose-300">{latest.losses}</span>
              {' / '}
              <span className="text-slate-400">{latest.breakevens}</span>
            </div>
          </div>
          <div className="rounded-xl bg-black/35 border border-white/[0.06] px-2.5 py-1.5 col-span-2 sm:col-span-1">
            <div className="text-[10px] font-sans text-slate-400">Cumulative R</div>
            <div
              className={`font-bold ${
                latest.cumulativeR > 0
                  ? 'text-emerald-300'
                  : latest.cumulativeR < 0
                    ? 'text-rose-300'
                    : 'text-slate-100'
              }`}
            >
              {formatSignedR(latest.cumulativeR)}
            </div>
          </div>
        </div>
      )}

      {/* Chart Area or Empty State */}
      {series.length === 0 ? (
        <div className="rounded-xl bg-black/30 border border-dashed border-white/10 py-8 px-4 text-center space-y-1.5">
          <Activity className="w-6 h-6 text-sky-400/60 mx-auto" aria-hidden="true" />
          <p className="text-xs font-semibold text-slate-200">
            No closed Scout Lab trades to plot yet
          </p>
          <p className="text-[11px] text-slate-400 max-w-md mx-auto">
            Resolve open test trades via live TP/SL tracking or the quick +TP / -SL / BE buttons below to visualize win/loss expectancy over time.
          </p>
        </div>
      ) : (
        <div
          className="relative w-full"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          <svg
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            role="img"
            aria-label={
              mode === 'EXPECTANCY'
                ? `Scout expectancy curve across ${series.length} closed trades`
                : `Scout cumulative R curve across ${series.length} closed trades`
            }
            className="w-full h-[210px] sm:h-[232px] overflow-visible select-none"
          >
            <defs>
              <linearGradient id="scout-exp-fill-pos" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#34d399" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#34d399" stopOpacity="0.01" />
              </linearGradient>
              <linearGradient id="scout-exp-fill-neg" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fb7185" stopOpacity="0.02" />
                <stop offset="100%" stopColor="#fb7185" stopOpacity="0.24" />
              </linearGradient>
            </defs>

            {/* Horizontal gridlines + left R axis labels */}
            {chartMath.leftTicks.map((tick, i) => {
              const y =
                PAD_TOP +
                chartMath.plotH -
                ((i / (chartMath.leftTicks.length - 1)) * chartMath.plotH);
              return (
                <g key={`ltick-${i}`}>
                  <line
                    x1={PAD_LEFT}
                    x2={SVG_WIDTH - PAD_RIGHT}
                    y1={y}
                    y2={y}
                    stroke="rgba(148,163,184,0.12)"
                    strokeWidth="1"
                  />
                  <text
                    x={PAD_LEFT - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fill="#94a3b8"
                    fontSize="10"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {tick >= 0 ? `+${tick.toFixed(1)}` : tick.toFixed(1)}R
                  </text>
                </g>
              );
            })}

            {/* Right % axis labels for Win Rate in EXPECTANCY mode */}
            {mode === 'EXPECTANCY' &&
              [0, 50, 100].map((pct) => {
                const y = chartMath.yForPct(pct);
                return (
                  <text
                    key={`rtick-${pct}`}
                    x={SVG_WIDTH - PAD_RIGHT + 8}
                    y={y + 3.5}
                    textAnchor="start"
                    fill="#7dd3fc"
                    fontSize="10"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    opacity="0.85"
                  >
                    {pct}%
                  </text>
                );
              })}

            {/* Zero baseline */}
            {chartMath.zeroY >= PAD_TOP && chartMath.zeroY <= SVG_HEIGHT - PAD_BOTTOM && (
              <line
                x1={PAD_LEFT}
                x2={SVG_WIDTH - PAD_RIGHT}
                y1={chartMath.zeroY}
                y2={chartMath.zeroY}
                stroke="rgba(226,232,240,0.35)"
                strokeDasharray="4 4"
                strokeWidth="1"
              />
            )}

            {/* Area fill under primary line */}
            {chartMath.areaPath && (
              <path d={chartMath.areaPath} fill={`url(#${areaFillId})`} />
            )}

            {/* Win rate dashed overlay line (Expectancy mode) */}
            {mode === 'EXPECTANCY' && chartMath.winRatePath && series.length >= 2 && (
              <path
                d={chartMath.winRatePath}
                fill="none"
                stroke="#38bdf8"
                strokeWidth="1.75"
                strokeDasharray="5 4"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.9"
              />
            )}

            {/* Primary Expectancy / Cumulative R line */}
            {series.length >= 2 && (
              <path
                d={chartMath.linePath}
                fill="none"
                stroke={strokeColor}
                strokeWidth="2.25"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Active vertical guide */}
            {hoveredIdx !== null && chartMath.primaryPoints[hoveredIdx] && (
              <line
                x1={chartMath.primaryPoints[hoveredIdx].x}
                x2={chartMath.primaryPoints[hoveredIdx].x}
                y1={PAD_TOP}
                y2={SVG_HEIGHT - PAD_BOTTOM}
                stroke="rgba(125,211,252,0.45)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            )}

            {/* X-axis trade/date labels */}
            {chartMath.xTickIndices.map((idx) => {
              const pt = chartMath.primaryPoints[idx];
              if (!pt) return null;
              return (
                <text
                  key={`xtick-${idx}`}
                  x={pt.x}
                  y={SVG_HEIGHT - 10}
                  textAnchor="middle"
                  fill="#94a3b8"
                  fontSize="10"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  #{pt.point.index} · {pt.point.dateLabel}
                </text>
              );
            })}

            {/* Per-trade outcome dots + accessible hit targets */}
            {chartMath.primaryPoints.map((pt, idx) => {
              const isHovered = hoveredIdx === idx;
              const dotColor = outcomeDotColor(pt.point.status);
              return (
                <g key={pt.point.tradeId}>
                  {mode === 'EXPECTANCY' && pt.wrY !== null && isHovered && (
                    <circle
                      cx={pt.x}
                      cy={pt.wrY}
                      r={4}
                      fill="#38bdf8"
                      stroke="#0f172a"
                      strokeWidth="1.5"
                    />
                  )}
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isHovered ? 6 : 4}
                    fill={dotColor}
                    stroke="#0f172a"
                    strokeWidth="1.5"
                  />
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={14}
                    fill="transparent"
                    className="cursor-pointer outline-none"
                    tabIndex={0}
                    role="button"
                    aria-label={`Trade ${pt.point.index}: ${pt.point.pair} ${pt.point.status} ${formatSignedR(pt.point.realizedR)}, expectancy ${formatSignedR(pt.point.expectancyR)}`}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onFocus={() => setHoveredIdx(idx)}
                    onBlur={() => setHoveredIdx(null)}
                  />
                </g>
              );
            })}
          </svg>

          {/* Interactive Tooltip */}
          {activePoint && (
            <div
              role="tooltip"
              style={{
                left: `${Math.min(Math.max(tooltipLeftPct, 12), 88)}%`,
                transform: flipTooltipLeft ? 'translate(-100%, 0)' : 'translate(-12%, 0)',
              }}
              className="pointer-events-none absolute top-2 z-20 w-56 rounded-xl bg-slate-950/95 border border-sky-400/35 shadow-xl p-2.5 text-[11px] font-mono backdrop-blur-md space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-white truncate">
                  #{activePoint.index} · {activePoint.pair}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded border text-[9px] font-bold shrink-0 ${outcomeBadgeClass(activePoint.status)}`}
                >
                  {activePoint.status} {formatSignedR(activePoint.realizedR)}
                </span>
              </div>
              <div className="text-[10px] text-slate-400 font-sans">
                {activePoint.date} {activePoint.timeUTC} UTC · {activePoint.poiType}
              </div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 pt-1 border-t border-white/10 tabular-nums">
                <span className="text-slate-400 font-sans">Expectancy</span>
                <span
                  className={`text-right font-bold ${
                    (activePoint.expectancyR ?? 0) > 0
                      ? 'text-emerald-300'
                      : (activePoint.expectancyR ?? 0) < 0
                        ? 'text-rose-300'
                        : 'text-slate-200'
                  }`}
                >
                  {formatSignedR(activePoint.expectancyR)}
                </span>
                <span className="text-slate-400 font-sans">Win Rate</span>
                <span className="text-right text-sky-300">
                  {formatPct(activePoint.winRatePct)}
                </span>
                <span className="text-slate-400 font-sans">Loss Rate</span>
                <span className="text-right text-rose-300">
                  {formatPct(activePoint.lossRatePct)}
                </span>
                <span className="text-slate-400 font-sans">Net R</span>
                <span className="text-right text-slate-100">
                  {formatSignedR(activePoint.cumulativeR)}
                </span>
                <span className="text-slate-400 font-sans">Record</span>
                <span className="text-right text-slate-200">
                  {activePoint.wins}W-{activePoint.losses}L-{activePoint.breakevens}BE
                </span>
              </div>
            </div>
          )}

          {/* Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06] text-[10px] font-sans text-slate-400">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-3 h-0.5 rounded-full inline-block"
                  style={{ backgroundColor: strokeColor }}
                />
                {mode === 'EXPECTANCY' ? 'Expectancy (R)' : 'Cumulative R'}
              </span>
              {mode === 'EXPECTANCY' && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 border-t border-dashed border-sky-400 inline-block" />
                  Win Rate (%)
                </span>
              )}
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
                Win
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-rose-400 inline-block" />
                Loss
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-slate-400 inline-block" />
                BE
              </span>
            </div>
            <span className="font-mono tabular-nums text-slate-500">
              {series.length} closed {series.length === 1 ? 'trade' : 'trades'}
            </span>
          </div>
        </div>
      )}
    </section>
  );
};
