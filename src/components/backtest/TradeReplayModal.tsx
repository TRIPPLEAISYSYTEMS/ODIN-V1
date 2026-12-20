import React, { useMemo, useState, useRef } from 'react';
import { BacktestTrade } from '../../lib/backtest/engine';
import { Candle } from '../../lib/marketData/qualityReport';
import { detectFairValueGap, detectSwings } from '../../lib/detectors';
import { calculateEMA } from '../../lib/indicators';
import { formatUtcDateTime, formatUtcAxisTick } from '../../lib/backtest/formatters';
import { X, CandlestickChart } from 'lucide-react';
import { useFocusTrap } from '../../lib/useFocusTrap';

interface TradeReplayModalProps {
  trade: BacktestTrade;
  candles: Candle[];
  timeframe: string;
  executedAt?: number;
  onClose: () => void;
  onOpenTradingView?: (trade: BacktestTrade) => void;
}

export const TradeReplayModal: React.FC<TradeReplayModalProps> = ({
  trade,
  candles,
  timeframe,
  executedAt,
  onClose,
  onOpenTradingView,
}) => {
  const [showFvg, setShowFvg] = useState(true);
  const [showEma, setShowEma] = useState(true);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(dialogRef, true, onClose);

  const replayWindow = useMemo(() => {
    if (!candles || candles.length === 0) return { slice: [] as Candle[], entryOffset: -1, exitOffset: -1 };
    let entryIdx = candles.findIndex((c) => c.timestamp >= trade.entryTime);
    if (entryIdx < 0) entryIdx = Math.max(0, candles.length - 1);
    let exitIdx = candles.findIndex((c) => c.timestamp >= trade.exitTime);
    if (exitIdx < 0) exitIdx = Math.min(candles.length - 1, entryIdx + Math.max(1, trade.barsHeld));

    const startIdx = Math.max(0, entryIdx - 20);
    const endIdx = Math.min(candles.length, Math.max(exitIdx + 15, entryIdx + 20));
    const slice = candles.slice(startIdx, endIdx);
    return {
      slice,
      entryOffset: entryIdx - startIdx,
      exitOffset: exitIdx - startIdx,
    };
  }, [candles, trade]);

  const overlayData = useMemo(() => {
    const slice = replayWindow.slice;
    if (slice.length === 0) {
      return { fvgs: [], swings: [], ema20: [] as (number | null)[] };
    }
    return {
      fvgs: detectFairValueGap(slice, 0.2),
      swings: detectSwings(slice, 2, 1),
      ema20: calculateEMA(
        slice.map((c) => c.close),
        Math.min(20, Math.max(3, Math.floor(slice.length / 2)))
      ),
    };
  }, [replayWindow.slice]);

  const stopPrice = trade.initialStopPrice ?? trade.stopLossPrice;

  const renderSvg = () => {
    const bars = replayWindow.slice;
    if (bars.length === 0) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center bg-slate-950 border border-slate-800 rounded-xl p-8 text-center space-y-2">
          <div className="text-sm font-semibold text-white">No historical candles cached for {trade.symbol}</div>
          <p className="text-xs text-slate-400 max-w-md">
            Re-run this backtest with market data or CSV candles loaded to inspect bar-by-bar real candle replay. Synthetic candles are never substituted.
          </p>
        </div>
      );
    }

    const svgW = 860;
    const svgH = 408;
    const padLeft = 16;
    const padRight = 96;
    const padTop = 30;
    const padBottom = 42;
    const plotW = svgW - padLeft - padRight;
    const plotH = svgH - padTop - padBottom;

    const prices = bars.flatMap((b) => [b.high, b.low]);
    prices.push(trade.entryPrice, trade.exitPrice, stopPrice, trade.takeProfitPrice);
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const padP = Math.max((maxP - minP) * 0.08, 0.0001);
    const lo = minP - padP;
    const hi = maxP + padP;
    const span = hi - lo;

    const toX = (i: number) => padLeft + ((i + 0.5) / bars.length) * plotW;
    const toY = (p: number) => padTop + (1 - (p - lo) / span) * plotH;
    const candleW = Math.max(3, Math.min(14, (plotW / bars.length) * 0.65));

    const levelLines = [
      { label: `TP ${trade.takeProfitPrice.toFixed(5)}`, price: trade.takeProfitPrice, color: '#10b981' },
      { label: `Entry ${trade.entryPrice.toFixed(5)}`, price: trade.entryPrice, color: '#f59e0b' },
      { label: `Exit ${trade.exitPrice.toFixed(5)}`, price: trade.exitPrice, color: '#38bdf8' },
      { label: `SL ${stopPrice.toFixed(5)}`, price: stopPrice, color: '#ef4444' },
    ];

    const emaPoints = overlayData.ema20
      .map((v, i) => (v !== null ? `${toX(i).toFixed(1)},${toY(v).toFixed(1)}` : null))
      .filter(Boolean) as string[];

    const timeTickCount = Math.min(5, bars.length);
    const timeTicks = Array.from({ length: timeTickCount }, (_, i) => {
      const idx = timeTickCount === 1 ? 0 : Math.round((i / (timeTickCount - 1)) * (bars.length - 1));
      return { idx, x: toX(idx), ts: bars[idx].timestamp };
    });

    const entryTimeShort = formatUtcAxisTick(trade.entryTime);
    const exitTimeShort = formatUtcAxisTick(trade.exitTime);

    return (
      <svg
        data-testid="trade-replay-svg"
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="w-full h-full bg-slate-950 rounded-xl border border-slate-800"
      >
        {/* Top Timeframe & Trade Date/Time Header directly on Chart */}
        <text x={padLeft} y={16} fill="#e2e8f0" fontSize="10" fontWeight="bold" fontFamily="monospace">
          {trade.symbol} · TF: {timeframe} · IN {formatUtcDateTime(trade.entryTime)} → OUT {formatUtcDateTime(trade.exitTime)}
        </text>
        {executedAt && (
          <text
            x={svgW - padRight}
            y={16}
            textAnchor="end"
            fill="#6ee7b7"
            fontSize="9"
            fontFamily="monospace"
          >
            Test Done: {formatUtcDateTime(executedAt, true)}
          </text>
        )}

        {/* X-axis timestamp grid & bottom time axis */}
        <line
          x1={padLeft}
          y1={svgH - padBottom}
          x2={svgW - padRight}
          y2={svgH - padBottom}
          stroke="rgba(148, 163, 184, 0.2)"
        />
        {timeTicks.map((tick, idx) => {
          const anchor = idx === 0 ? 'start' : idx === timeTicks.length - 1 ? 'end' : 'middle';
          return (
            <g key={`replay-tick-${tick.idx}-${idx}`}>
              <line
                x1={tick.x}
                y1={padTop}
                x2={tick.x}
                y2={svgH - padBottom + 4}
                stroke="rgba(148, 163, 184, 0.12)"
                strokeDasharray="2 3"
              />
              <text
                x={tick.x}
                y={svgH - padBottom + 16}
                textAnchor={anchor}
                fill="#94a3b8"
                fontSize="9"
                fontFamily="monospace"
              >
                {formatUtcAxisTick(tick.ts)} UTC
              </text>
            </g>
          );
        })}

        {/* Real FVG zones */}
        {showFvg &&
          overlayData.fvgs.map((fvg, idx) => (
            <rect
              key={`fvg-${idx}`}
              x={toX(fvg.startIndex)}
              y={toY(fvg.top)}
              width={Math.max(12, toX(Math.min(bars.length - 1, fvg.endIndex + 4)) - toX(fvg.startIndex))}
              height={Math.max(2, toY(fvg.bottom) - toY(fvg.top))}
              fill={fvg.type === 'BULLISH' ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)'}
              stroke={fvg.type === 'BULLISH' ? 'rgba(16, 185, 129, 0.45)' : 'rgba(239, 68, 68, 0.45)'}
              strokeWidth="0.75"
            />
          ))}

        {/* Horizontal Entry / SL / TP / Exit reference levels */}
        {levelLines.map((lvl) => {
          const y = toY(lvl.price);
          return (
            <g key={lvl.label}>
              <line
                x1={padLeft}
                y1={y}
                x2={svgW - padRight}
                y2={y}
                stroke={lvl.color}
                strokeDasharray="4 3"
                strokeWidth="1"
              />
              <text
                x={svgW - padRight + 6}
                y={y + 3}
                fill={lvl.color}
                fontSize="9"
                fontFamily="monospace"
              >
                {lvl.label}
              </text>
            </g>
          );
        })}

        {/* Candlesticks from REAL OHLC bars */}
        {bars.map((bar, idx) => {
          const cx = toX(idx);
          const isBull = bar.close >= bar.open;
          const fill = isBull ? '#10b981' : '#ef4444';
          const bodyTop = toY(Math.max(bar.open, bar.close));
          const bodyBot = toY(Math.min(bar.open, bar.close));
          const bodyH = Math.max(1.5, bodyBot - bodyTop);
          return (
            <g key={bar.timestamp}>
              <line x1={cx} y1={toY(bar.high)} x2={cx} y2={toY(bar.low)} stroke={fill} strokeWidth="1" />
              <rect
                x={cx - candleW / 2}
                y={bodyTop}
                width={candleW}
                height={bodyH}
                fill={fill}
              />
            </g>
          );
        })}

        {/* Real EMA overlay */}
        {showEma && emaPoints.length > 1 && (
          <path d={`M ${emaPoints.join(' L ')}`} fill="none" stroke="#a78bfa" strokeWidth="1.25" />
        )}

        {/* Entry and Exit markers + vertical time guides */}
        {replayWindow.entryOffset >= 0 && replayWindow.entryOffset < bars.length && (
          <g>
            <line
              x1={toX(replayWindow.entryOffset)}
              y1={padTop}
              x2={toX(replayWindow.entryOffset)}
              y2={svgH - padBottom}
              stroke="rgba(245, 158, 11, 0.35)"
              strokeDasharray="3 3"
            />
            <circle
              cx={toX(replayWindow.entryOffset)}
              cy={toY(trade.entryPrice)}
              r="5"
              fill="#f59e0b"
              stroke="#0f172a"
              strokeWidth="1.5"
            />
            <text
              x={toX(replayWindow.entryOffset)}
              y={toY(trade.entryPrice) - 9}
              textAnchor="middle"
              fill="#fbbf24"
              fontSize="9"
              fontWeight="bold"
              fontFamily="monospace"
            >
              IN ({trade.direction}) {entryTimeShort}
            </text>
          </g>
        )}

        {replayWindow.exitOffset >= 0 && replayWindow.exitOffset < bars.length && (
          <g>
            <line
              x1={toX(replayWindow.exitOffset)}
              y1={padTop}
              x2={toX(replayWindow.exitOffset)}
              y2={svgH - padBottom}
              stroke="rgba(56, 189, 248, 0.35)"
              strokeDasharray="3 3"
            />
            <circle
              cx={toX(replayWindow.exitOffset)}
              cy={toY(trade.exitPrice)}
              r="5"
              fill="#38bdf8"
              stroke="#0f172a"
              strokeWidth="1.5"
            />
            <text
              x={toX(replayWindow.exitOffset)}
              y={toY(trade.exitPrice) + 14}
              textAnchor="middle"
              fill="#38bdf8"
              fontSize="9"
              fontWeight="bold"
              fontFamily="monospace"
            >
              OUT ({trade.exitReason}) {exitTimeShort}
            </text>
          </g>
        )}
      </svg>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Trade Replay ${trade.symbol}`}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto bg-black/85 backdrop-blur-sm p-3 sm:p-4"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="my-auto bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 max-w-5xl w-full max-h-[92dvh] overflow-y-auto flex flex-col shadow-2xl space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between border-b border-slate-800 pb-3 gap-3">
          <div>
            <h3 className="text-sm font-bold text-white">
              Historical Candle Trade Replay — {trade.symbol} ({timeframe})
            </h3>
            <p className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
              {trade.direction} · Lots {trade.lots} · Net ${trade.netPnlUSD} ({trade.realizedR}R) · {trade.exitReason} · {trade.barsHeld} bars
            </p>
            <p className="text-[11px] text-slate-400 font-mono tabular-nums mt-1">
              Entry: {formatUtcDateTime(trade.entryTime)} · Exit: {formatUtcDateTime(trade.exitTime)}
              {executedAt ? ` · Test Run: ${formatUtcDateTime(executedAt, true)}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
              <input type="checkbox" checked={showFvg} onChange={(e) => setShowFvg(e.target.checked)} />
              <span>Real FVG Zones</span>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
              <input type="checkbox" checked={showEma} onChange={(e) => setShowEma(e.target.checked)} />
              <span>EMA 20</span>
            </label>
            {onOpenTradingView && (
              <button
                type="button"
                onClick={() => onOpenTradingView(trade)}
                className="px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <CandlestickChart className="w-3.5 h-3.5 text-amber-400" />
                <span>View on TradingView</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-lg font-semibold flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Close Replay
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-[300px] sm:min-h-[360px] flex flex-col">{renderSvg()}</div>
      </div>
    </div>
  );
};
