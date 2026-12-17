import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Trade, AccountTransaction } from '../../types/trade';
import { BacktestTrade } from '../../lib/backtest/engine';
import { formatUtcDateTime, formatUtcAxisTick } from '../../lib/backtest/formatters';
import { Maximize2, Minimize2 } from 'lucide-react';

export interface BacktestChartMeta {
  timeframe?: string;
  executedAt?: number;
  startTimestamp?: number;
  endTimestamp?: number;
  symbol?: string;
}

type ChartTradeInput = Trade | BacktestTrade;

interface EquityCurveChartProps {
  trades: ChartTradeInput[];
  transactions?: AccountTransaction[];
  initialEquity?: number;
  height?: number;
  backtestMeta?: BacktestChartMeta;
}

interface NormalizedTradePoint {
  raw: ChartTradeInput;
  pair: string;
  status: 'WIN' | 'LOSS' | 'BREAKEVEN' | 'OPEN';
  isBacktest: boolean;
  entryTimestamp: number;
  exitTimestamp: number;
  dateLabel: string;
  dateTimeLabel: string;
  entryTimeLabel: string;
  exitTimeLabel: string;
  realizedR: number;
  pnlUSD: number;
  detailLabel: string;
  ruleScoreLabel?: string;
}

interface CurvePoint {
  kind: 'INITIAL' | 'TRADE' | 'TX';
  trade: NormalizedTradePoint | null;
  transaction: AccountTransaction | null;
  r: number;
  equity: number;
  timestamp: number;
  dateLabel: string;
  dateTimeLabel: string;
}

function isBacktestTradeShape(t: ChartTradeInput): t is BacktestTrade {
  return typeof (t as BacktestTrade).entryTime === 'number' && !('date' in t);
}

function normalizeTrade(t: ChartTradeInput, seq: number): NormalizedTradePoint {
  if (isBacktestTradeShape(t)) {
    const entryTs = Number.isFinite(t.entryTime) ? t.entryTime : seq;
    const exitTs = Number.isFinite(t.exitTime) ? t.exitTime : entryTs;
    const status: 'WIN' | 'LOSS' | 'BREAKEVEN' =
      t.netPnlUSD > 0 ? 'WIN' : t.netPnlUSD < 0 ? 'LOSS' : 'BREAKEVEN';
    return {
      raw: t,
      pair: t.symbol,
      status,
      isBacktest: true,
      entryTimestamp: entryTs,
      exitTimestamp: exitTs,
      dateLabel: new Date(exitTs).toISOString().slice(0, 10),
      dateTimeLabel: formatUtcDateTime(exitTs),
      entryTimeLabel: formatUtcDateTime(entryTs),
      exitTimeLabel: formatUtcDateTime(exitTs),
      realizedR: Number(t.realizedR ?? 0),
      pnlUSD: Number(t.netPnlUSD ?? 0),
      detailLabel: `${t.direction} · ${t.exitReason} (${t.barsHeld} bars)`,
    };
  }

  const parsedTs = new Date(`${t.date}T${t.timeUTC || '00:00'}:00Z`).getTime();
  const ts = !Number.isNaN(parsedTs) ? parsedTs : t.createdAt || seq;
  const r = t.realizedR ?? (t.status === 'WIN' ? t.projectedRR : t.status === 'LOSS' ? -1 : 0);
  const pnl =
    t.pnlUSD ?? (t.status === 'WIN' ? t.riskAmountUSD * r : t.status === 'LOSS' ? -t.riskAmountUSD : 0);

  return {
    raw: t,
    pair: t.pair,
    status: t.status,
    isBacktest: Boolean(t.isBacktest),
    entryTimestamp: ts,
    exitTimestamp: ts,
    dateLabel: t.date,
    dateTimeLabel: `${t.date} ${t.timeUTC || '00:00'} UTC`,
    entryTimeLabel: `${t.date} ${t.timeUTC || '00:00'} UTC`,
    exitTimeLabel: `${t.date} ${t.timeUTC || '00:00'} UTC`,
    realizedR: r,
    pnlUSD: pnl,
    detailLabel: `POI: ${t.poiType} (${t.zone})`,
    ruleScoreLabel: `Rule Score: ${t.ruleComplianceScore}/10`,
  };
}

export const EquityCurveChart: React.FC<EquityCurveChartProps> = ({
  trades,
  transactions = [],
  initialEquity = 50000,
  height = 280,
  backtestMeta,
}) => {
  const [metricType, setMetricType] = useState<'R' | 'USD'>('R');
  const [filterMode, setFilterMode] = useState<'ALL' | 'LIVE' | 'BACKTEST'>('ALL');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [hoveredPoint, setHoveredPoint] = useState<{
    index: number;
    point: CurvePoint;
    value: number;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    if (!isFullscreen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.code === 'Escape') {
        e.preventDefault();
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isFullscreen]);

  // Normalize, filter and chronologically sort trades
  const filteredSortedTrades = useMemo(() => {
    let list = trades.map((t, idx) => normalizeTrade(t, idx)).filter((t) => t.status !== 'OPEN');
    if (filterMode === 'LIVE') list = list.filter((t) => !t.isBacktest);
    if (filterMode === 'BACKTEST') list = list.filter((t) => t.isBacktest);

    return [...list].sort((a, b) => a.exitTimestamp - b.exitTimestamp);
  }, [trades, filterMode]);

  // Compute combined chronological ledger curve (trades + deposits/withdrawals/adjustments)
  const points = useMemo<CurvePoint[]>(() => {
    let currentR = 0;
    let currentEquity = initialEquity;

    const events: Array<
      | { kind: 'TRADE'; timestamp: number; order: number; trade: NormalizedTradePoint }
      | { kind: 'TX'; timestamp: number; order: number; tx: AccountTransaction }
    > = [];

    let seq = 0;
    filteredSortedTrades.forEach((t) => {
      events.push({
        kind: 'TRADE',
        timestamp: t.exitTimestamp,
        order: seq++,
        trade: t,
      });
    });

    if (filterMode !== 'BACKTEST' && Array.isArray(transactions)) {
      transactions.forEach((tx) => {
        events.push({
          kind: 'TX',
          timestamp: tx.timestamp,
          order: seq++,
          tx,
        });
      });
    }

    events.sort((a, b) => a.timestamp - b.timestamp || a.order - b.order);

    const firstStartTs =
      backtestMeta?.startTimestamp ||
      filteredSortedTrades[0]?.entryTimestamp ||
      events[0]?.timestamp ||
      0;

    const data: CurvePoint[] = [
      {
        kind: 'INITIAL',
        trade: null,
        transaction: null,
        r: 0,
        equity: initialEquity,
        timestamp: firstStartTs,
        dateLabel: firstStartTs > 0 ? new Date(firstStartTs).toISOString().slice(0, 10) : 'Day 1',
        dateTimeLabel: firstStartTs > 0 ? formatUtcDateTime(firstStartTs) : 'Start',
      },
    ];

    events.forEach((ev) => {
      if (ev.kind === 'TRADE') {
        const t = ev.trade;
        currentR += t.realizedR;
        currentEquity += t.pnlUSD;
        data.push({
          kind: 'TRADE',
          trade: t,
          transaction: null,
          r: Number(currentR.toFixed(2)),
          equity: Math.round(currentEquity),
          timestamp: ev.timestamp,
          dateLabel: t.dateLabel,
          dateTimeLabel: t.dateTimeLabel,
        });
      } else {
        const tx = ev.tx;
        const delta = tx.type === 'WITHDRAWAL' ? -tx.amount : tx.amount;
        currentEquity += delta;
        data.push({
          kind: 'TX',
          trade: null,
          transaction: tx,
          r: Number(currentR.toFixed(2)),
          equity: Math.round(currentEquity),
          timestamp: ev.timestamp,
          dateLabel: new Date(tx.timestamp).toISOString().split('T')[0],
          dateTimeLabel: formatUtcDateTime(tx.timestamp),
        });
      }
    });

    return data;
  }, [filteredSortedTrades, transactions, filterMode, initialEquity, backtestMeta?.startTimestamp]);

  if (points.length <= 1) {
    return (
      <div className="flex items-center justify-center h-44 sm:h-56 px-4 text-center text-slate-400 text-xs sm:text-sm">
        No completed trade or ledger data available for this selection.
      </div>
    );
  }

  const values = points.map((p) => (metricType === 'R' ? p.r : p.equity));
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const range = maxVal - minVal || 1;

  const paddingX = 48;
  const paddingTop = 22;
  const paddingBottom = 36;
  const width = 800;

  const chartHeight = isFullscreen ? 520 : height;

  const getY = (val: number) => {
    return (
      chartHeight -
      paddingBottom -
      ((val - minVal) / range) * (chartHeight - paddingTop - paddingBottom)
    );
  };

  const getX = (index: number) => {
    return paddingX + (index / (points.length - 1)) * (width - 2 * paddingX);
  };

  const pathD = points
    .map((p, i) => {
      const val = metricType === 'R' ? p.r : p.equity;
      const x = getX(i);
      const y = getY(val);
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');

  const firstX = getX(0);
  const lastX = getX(points.length - 1);
  const bottomY = chartHeight - paddingBottom;
  const areaD = `${pathD} L ${lastX.toFixed(1)} ${bottomY} L ${firstX.toFixed(1)} ${bottomY} Z`;

  const zeroY = metricType === 'R' ? getY(0) : getY(initialEquity);

  // Build up to 5 evenly spaced X-axis date+time ticks directly inside the SVG chart
  const tickCount = Math.min(5, points.length);
  const xAxisTicks = Array.from({ length: tickCount }, (_, i) => {
    const idx =
      tickCount === 1 ? 0 : Math.round((i / (tickCount - 1)) * (points.length - 1));
    return { idx, x: getX(idx), point: points[idx] };
  });

  const firstTradeLabel = filteredSortedTrades[0]?.entryTimeLabel || points[1]?.dateTimeLabel;
  const lastTradeLabel =
    filteredSortedTrades[filteredSortedTrades.length - 1]?.exitTimeLabel ||
    points[points.length - 1]?.dateTimeLabel;

  const chartContent = (
    <div
      className={`flex flex-col w-full min-w-0 ${
        isFullscreen
          ? 'fixed inset-0 z-[999999] bg-[#070a12] p-4 sm:p-8 overflow-y-auto w-screen h-screen'
          : ''
      }`}
    >
      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5 sm:mb-3">
        <div className="flex items-center gap-1.5 text-[11px] sm:text-xs min-w-0">
          <span className="text-slate-400 mr-0.5 font-mono text-[10px] sm:text-[11px] hidden sm:inline">Display:</span>
          <div className="inline-flex rounded-xl bg-black/40 p-0.5 border border-white/10 backdrop-blur-md">
            <button
              type="button"
              onClick={() => setMetricType('R')}
              className={`px-2 sm:px-3 py-1 rounded-lg cursor-pointer transition-all whitespace-nowrap ${
                metricType === 'R'
                  ? 'bg-amber-500/25 text-amber-300 font-semibold border border-amber-500/40 shadow-[0_0_12px_rgba(245,158,11,0.25)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Cumulative R
            </button>
            <button
              type="button"
              onClick={() => setMetricType('USD')}
              className={`px-2 sm:px-3 py-1 rounded-lg cursor-pointer transition-all whitespace-nowrap ${
                metricType === 'USD'
                  ? 'bg-amber-500/25 text-amber-300 font-semibold border border-amber-500/40 shadow-[0_0_12px_rgba(245,158,11,0.25)]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Account Balance ($)
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2.5 text-[11px] sm:text-xs">
          {!backtestMeta && (
            <div className="flex items-center gap-1">
              <span className="text-slate-400 mr-0.5 font-mono text-[10px] sm:text-[11px] hidden sm:inline">Dataset:</span>
              <div className="inline-flex rounded-xl bg-black/40 p-0.5 border border-white/10 backdrop-blur-md">
                {(['ALL', 'LIVE', 'BACKTEST'] as const).map((mode) => (
                  <button
                    type="button"
                    key={mode}
                    onClick={() => setFilterMode(mode)}
                    className={`px-2 py-1 rounded-lg cursor-pointer transition-all whitespace-nowrap ${
                      filterMode === mode
                        ? 'bg-white/15 text-white font-medium shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsFullscreen(!isFullscreen)}
            className={`flex items-center gap-1 sm:gap-1.5 px-2.5 py-1 sm:py-1.5 rounded-xl border text-[11px] sm:text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              isFullscreen
                ? 'bg-amber-500/25 text-amber-300 border-amber-400/60 shadow-[0_0_15px_rgba(245,158,11,0.35)]'
                : 'text-slate-300 hover:text-white bg-white/[0.05] hover:bg-white/[0.1] border-white/10'
            }`}
            title={isFullscreen ? 'Exit Fullscreen (ESC)' : 'Expand to Fullscreen View'}
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Exit (ESC)</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="hidden xs:inline sm:inline">Fullscreen</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Backtest Metadata Strip directly above the chart */}
      {backtestMeta && (
        <div
          data-testid="backtest-chart-meta"
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 mb-2 rounded-xl bg-slate-950/90 border border-slate-800/90 text-[11px] font-mono text-slate-300 tabular-nums"
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {backtestMeta.symbol && <span className="font-bold text-white">{backtestMeta.symbol}</span>}
            {backtestMeta.timeframe && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 font-semibold">
                TF: {backtestMeta.timeframe}
              </span>
            )}
            {(backtestMeta.startTimestamp || backtestMeta.endTimestamp) && (
              <span className="text-slate-400">
                Window: {formatUtcDateTime(backtestMeta.startTimestamp)} → {formatUtcDateTime(backtestMeta.endTimestamp)}
              </span>
            )}
          </div>
          {backtestMeta.executedAt && (
            <span className="text-emerald-300">
              Test Done: {formatUtcDateTime(backtestMeta.executedAt, true)}
            </span>
          )}
        </div>
      )}

      {/* SVG Canvas with Frosted Glass Container */}
      <div className="relative w-full overflow-hidden glass-tile-subtle rounded-2xl p-2 sm:p-3 border border-white/[0.08]">
        <svg
          role="img"
          aria-label="Equity curve line chart"
          viewBox={`0 0 ${width} ${chartHeight}`}
          className="w-full h-auto"
          preserveAspectRatio="none"
          onMouseLeave={() => setHoveredPoint(null)}
        >
          <defs>
            <linearGradient id="equityGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.32" />
              <stop offset="60%" stopColor="#d97706" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.0" />
            </linearGradient>
            <filter id="goldenGlow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feComposite in="SourceGraphic" in2="blur" operator="over" />
            </filter>
          </defs>

          <line
            x1={paddingX}
            y1={paddingTop}
            x2={width - paddingX}
            y2={paddingTop}
            stroke="rgba(255,255,255,0.08)"
            strokeDasharray="3 3"
          />
          <line
            x1={paddingX}
            y1={(paddingTop + bottomY) / 2}
            x2={width - paddingX}
            y2={(paddingTop + bottomY) / 2}
            stroke="rgba(255,255,255,0.08)"
            strokeDasharray="3 3"
          />
          <line
            x1={paddingX}
            y1={bottomY}
            x2={width - paddingX}
            y2={bottomY}
            stroke="rgba(255,255,255,0.14)"
          />

          {/* Y-axis min/max labels */}
          {(isFullscreen || backtestMeta) && (
            <>
              <text x={paddingX - 6} y={paddingTop + 4} textAnchor="end" fill="#94a3b8" fontSize="9" fontFamily="monospace">
                {metricType === 'R' ? `${maxVal.toFixed(1)}R` : `$${Math.round(maxVal).toLocaleString()}`}
              </text>
              <text x={paddingX - 6} y={bottomY + 3} textAnchor="end" fill="#94a3b8" fontSize="9" fontFamily="monospace">
                {metricType === 'R' ? `${minVal.toFixed(1)}R` : `$${Math.round(minVal).toLocaleString()}`}
              </text>
            </>
          )}

          {zeroY >= paddingTop && zeroY <= bottomY && (
            <line
              x1={paddingX}
              y1={zeroY}
              x2={width - paddingX}
              y2={zeroY}
              stroke="rgba(245, 158, 11, 0.4)"
              strokeWidth="1"
              strokeDasharray="4 4"
            />
          )}

          {/* X-axis date & time grid ticks inside the SVG */}
          {xAxisTicks.map((tick, idx) => {
            const anchor = idx === 0 ? 'start' : idx === xAxisTicks.length - 1 ? 'end' : 'middle';
            const label = formatUtcAxisTick(tick.point.timestamp);
            return (
              <g key={`xtick-${tick.idx}-${idx}`}>
                <line
                  x1={tick.x}
                  y1={paddingTop}
                  x2={tick.x}
                  y2={bottomY + 4}
                  stroke="rgba(148, 163, 184, 0.14)"
                  strokeDasharray="2 3"
                />
                <text
                  x={tick.x}
                  y={bottomY + 18}
                  textAnchor={anchor}
                  fill="#94a3b8"
                  fontSize="9"
                  fontFamily="monospace"
                >
                  {label}
                </text>
              </g>
            );
          })}

          <path d={areaD} fill="url(#equityGrad)" />

          <path
            d={pathD}
            fill="none"
            stroke="#fbbf24"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            filter="url(#goldenGlow)"
          />

          {points.map((p, i) => {
            const val = metricType === 'R' ? p.r : p.equity;
            const cx = getX(i);
            const cy = getY(val);

            return (
              <circle
                key={i}
                cx={cx}
                cy={cy}
                r={hoveredPoint?.index === i ? 5.5 : p.kind === 'TX' ? 3.2 : 2.5}
                fill={
                  hoveredPoint?.index === i
                    ? '#fef08a'
                    : p.kind === 'TX'
                    ? '#38bdf8'
                    : '#f59e0b'
                }
                stroke="#000000"
                strokeWidth={hoveredPoint?.index === i ? 2 : 1}
                className="transition-all cursor-pointer"
                onMouseEnter={() => {
                  if (p.kind !== 'INITIAL') {
                    setHoveredPoint({ index: i, point: p, value: val, x: cx, y: cy });
                  }
                }}
                onClick={() => {
                  if (p.kind !== 'INITIAL') {
                    setHoveredPoint((prev) =>
                      prev?.index === i ? null : { index: i, point: p, value: val, x: cx, y: cy }
                    );
                  }
                }}
              />
            );
          })}
        </svg>

        {/* Hover / Tap Tooltip Overlay */}
        {hoveredPoint && hoveredPoint.point.trade && (
          <div
            className="absolute z-10 pointer-events-none bg-[#0e1624] border border-slate-700 rounded p-2 text-xs text-slate-200 shadow-xl max-w-[260px]"
            style={{
              left: `${Math.min(Math.max((hoveredPoint.x / width) * 100, 5), 70)}%`,
              top: '15px',
            }}
          >
            <div className="flex items-center justify-between gap-3 font-semibold pb-1 border-b border-slate-800">
              <span className="text-white">
                {hoveredPoint.point.trade.pair}
                {backtestMeta?.timeframe ? ` (${backtestMeta.timeframe})` : ''}
              </span>
              <span
                className={`font-mono ${
                  hoveredPoint.point.trade.status === 'WIN'
                    ? 'text-emerald-400'
                    : hoveredPoint.point.trade.status === 'LOSS'
                    ? 'text-rose-400'
                    : 'text-slate-400'
                }`}
              >
                {hoveredPoint.point.trade.status} (
                {hoveredPoint.point.trade.realizedR > 0 ? '+' : ''}
                {hoveredPoint.point.trade.realizedR}R)
              </span>
            </div>
            <div className="mt-1 space-y-0.5 text-[11px] text-slate-300 font-mono">
              {hoveredPoint.point.trade.isBacktest ? (
                <>
                  <div>Entry: {hoveredPoint.point.trade.entryTimeLabel}</div>
                  <div>Exit: {hoveredPoint.point.trade.exitTimeLabel}</div>
                </>
              ) : (
                <div>Date: {hoveredPoint.point.trade.dateTimeLabel}</div>
              )}
              <div className="text-slate-400">{hoveredPoint.point.trade.detailLabel}</div>
              <div>
                Net Total:{' '}
                <span className="text-emerald-400 font-bold">
                  {metricType === 'R' ? `${hoveredPoint.value}R` : `$${hoveredPoint.value.toLocaleString()}`}
                </span>
              </div>
              {hoveredPoint.point.trade.ruleScoreLabel && (
                <div>{hoveredPoint.point.trade.ruleScoreLabel}</div>
              )}
            </div>
          </div>
        )}

        {hoveredPoint && hoveredPoint.point.transaction && (
          <div
            className="absolute z-10 pointer-events-none bg-[#0e1624] border border-cyan-500/40 rounded p-2 text-xs text-slate-200 shadow-xl"
            style={{
              left: `${Math.min(Math.max((hoveredPoint.x / width) * 100, 10), 80)}%`,
              top: '15px',
            }}
          >
            <div className="flex items-center justify-between gap-4 font-semibold pb-1 border-b border-slate-800">
              <span className="text-cyan-300">{hoveredPoint.point.transaction.type}</span>
              <span className="font-mono text-white">
                {hoveredPoint.point.transaction.type === 'WITHDRAWAL' ? '-' : '+'}$
                {Math.abs(hoveredPoint.point.transaction.amount).toLocaleString()}
              </span>
            </div>
            <div className="mt-1 space-y-0.5 text-[11px] text-slate-400 font-mono">
              <div>Date: {hoveredPoint.point.dateTimeLabel}</div>
              {hoveredPoint.point.transaction.note && <div>Note: {hoveredPoint.point.transaction.note}</div>}
              <div>
                Balance:{' '}
                <span className="text-emerald-400 font-bold">
                  ${hoveredPoint.point.equity.toLocaleString()}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Axis Labels */}
        <div className="flex flex-wrap justify-between items-center gap-x-3 gap-y-1 text-[10px] text-slate-400 font-mono mt-1.5 px-1 sm:px-3 tabular-nums">
          <span>
            Trades Range: {firstTradeLabel} → {lastTradeLabel}
          </span>
          <span>
            Current:{' '}
            <strong className="text-emerald-400 font-semibold">
              {metricType === 'R'
                ? `${values[values.length - 1] >= 0 ? '+' : ''}${values[values.length - 1]}R`
                : `$${values[values.length - 1].toLocaleString()}`}
            </strong>
          </span>
          <span>
            {backtestMeta?.timeframe ? `TF: ${backtestMeta.timeframe} · ` : ''}
            {filteredSortedTrades.length} Trade(s)
            {filterMode !== 'BACKTEST' && transactions.length > 0 ? ` · ${transactions.length} Cash Event(s)` : ''}
          </span>
        </div>
      </div>
    </div>
  );

  if (isFullscreen) {
    return createPortal(chartContent, document.body);
  }

  return chartContent;
};
