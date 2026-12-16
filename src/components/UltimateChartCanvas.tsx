import React, { useEffect, useRef, useState, useMemo } from 'react';
import {
  Candle,
  ExtendedTimeframe,
  ActiveIndicator,
  BarReplayConfig,
} from '../types/charting';
import {
  computeIndicators,
  computeVolumeProfile,
  computeSMCOverlays,
} from '../utils/marketDataGenerator';
import {
  Sliders,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  Download,
  Trash2,
  Bell,
  BarChart2,
  X,
  Plus,
  AlertTriangle,
} from 'lucide-react';
import { useOptionalTrading } from '../context/TradingContext';
import { getMarketHeadersAsync } from '../lib/aiClient';

interface UltimateChartCanvasProps {
  id: string;
  pair: string;
  timeframe: ExtendedTimeframe;
  indicators: ActiveIndicator[];
  candles?: Candle[];
  showVolumeProfile?: boolean;
  onUpdateIndicators?: (indicators: ActiveIndicator[]) => void;
  onOpenCatalog?: () => void;
  onOpenAlerts?: () => void;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
}

function formatCandleTime(ts: number): string {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return String(ts);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

export const UltimateChartCanvas: React.FC<UltimateChartCanvasProps> = ({
  id: _id,
  pair,
  timeframe,
  indicators,
  candles: suppliedCandles,
  showVolumeProfile = true,
  onUpdateIndicators,
  onOpenCatalog,
  onOpenAlerts,
  isMaximized,
  onToggleMaximize,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tradingCtx = useOptionalTrading();
  const marketConfigKey = JSON.stringify({
    cfg: tradingCtx?.settings?.marketDataConfig || {},
    cloud: Boolean(tradingCtx?.isCloudVaultMode),
    metaTs: tradingCtx?.secretsMetadata?.marketdata?.updatedAt || '',
  });
  const [fetchedCandles, setFetchedCandles] = useState<Candle[]>([]);
  const [feedUnavailableReason, setFeedUnavailableReason] = useState<string | null>(null);
  const [isLoadingFeed, setIsLoadingFeed] = useState<boolean>(false);

  // Load real candles from /api/market/candles when candles prop is not explicitly supplied
  useEffect(() => {
    if (Array.isArray(suppliedCandles)) {
      setFeedUnavailableReason(null);
      return;
    }

    let cancelled = false;
    setIsLoadingFeed(true);
    setFeedUnavailableReason(null);

    const apiInterval = ['1m', '5m', '15m', '1h', '4h', '1D'].includes(timeframe) ? timeframe : '15m';
    getMarketHeadersAsync(tradingCtx?.settings)
      .then((headers) =>
        fetch(`/api/market/candles?symbol=${encodeURIComponent(pair)}&interval=${encodeURIComponent(apiInterval)}`, {
          headers,
        })
      )
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || `Market data provider returned HTTP ${res.status}`);
        }
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        const bars = Array.isArray(data?.candles) ? data.candles : [];
        if (bars.length === 0) {
          setFetchedCandles([]);
          setFeedUnavailableReason('No historical market candles returned for this symbol and timeframe.');
        } else {
          setFetchedCandles(
            bars.map((b: any) => ({
              timestamp: Number(b.timestamp),
              formattedTime: b.formattedTime || formatCandleTime(Number(b.timestamp)),
              open: Number(b.open),
              high: Number(b.high),
              low: Number(b.low),
              close: Number(b.close),
              volume: Number(b.volume ?? 0),
            }))
          );
        }
      })
      .catch((err: any) => {
        if (cancelled) return;
        setFetchedCandles([]);
        setFeedUnavailableReason(
          err?.message || 'No market data provider configured. Connect a market data provider or load CSV data in Backtest Lab.'
        );
      })
      .finally(() => {
        if (!cancelled) setIsLoadingFeed(false);
      });

    return () => {
      cancelled = true;
    };
  }, [pair, timeframe, suppliedCandles, marketConfigKey]);

  const rawCandles = useMemo(() => {
    if (Array.isArray(suppliedCandles)) return suppliedCandles;
    return fetchedCandles;
  }, [suppliedCandles, fetchedCandles]);

  // Compute technical indicators using validated indicator library
  const computedCandles = useMemo(() => {
    return computeIndicators(rawCandles, indicators);
  }, [rawCandles, indicators]);

  // Compute real Volume Profile & SMC Overlays (swings, MSS, FVGs, Order Blocks, Sweeps)
  const hasVolumeProfileOverlay =
    showVolumeProfile &&
    (indicators.length === 0 || indicators.some((i) => i.visible && i.type === 'VOLUME_PROFILE'));

  const volumeProfile = useMemo(() => {
    if (!hasVolumeProfileOverlay) return [];
    return computeVolumeProfile(computedCandles, 24);
  }, [computedCandles, hasVolumeProfileOverlay]);

  const smcOverlays = useMemo(() => {
    return computeSMCOverlays(computedCandles, indicators);
  }, [computedCandles, indicators]);

  // Bar Replay State
  const [replay, setReplay] = useState<BarReplayConfig>({
    active: false,
    currentBarIndex: Math.max(0, Math.floor(computedCandles.length * 0.7)),
    speedMs: 1000,
    isPlaying: false,
  });

  useEffect(() => {
    setReplay((prev) => ({
      ...prev,
      currentBarIndex: Math.max(0, Math.floor(computedCandles.length * 0.7)),
    }));
  }, [computedCandles.length]);

  const [viewWindow] = useState({
    visibleCount: 75,
    offsetRight: 0,
  });

  const [crosshair, setCrosshair] = useState<{ x: number; y: number; candle: Candle | null } | null>(null);
  const [editingIndicator, setEditingIndicator] = useState<ActiveIndicator | null>(null);

  const activeDataset = useMemo(() => {
    if (replay.active) {
      return computedCandles.slice(0, replay.currentBarIndex + 1);
    }
    return computedCandles;
  }, [computedCandles, replay.active, replay.currentBarIndex]);

  useEffect(() => {
    if (!replay.active || !replay.isPlaying) return;

    const timer = setInterval(() => {
      setReplay((prev) => {
        if (prev.currentBarIndex >= computedCandles.length - 1) {
          return { ...prev, isPlaying: false };
        }
        return { ...prev, currentBarIndex: prev.currentBarIndex + 1 };
      });
    }, replay.speedMs);

    return () => clearInterval(timer);
  }, [replay.active, replay.isPlaying, replay.speedMs, computedCandles.length]);

  // Canvas High-Performance Renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;

    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, width, height);

    if (activeDataset.length === 0) return;

    const visibleCount = Math.min(viewWindow.visibleCount, activeDataset.length);
    const endIndex = activeDataset.length - 1 - viewWindow.offsetRight;
    const startIndex = Math.max(0, endIndex - visibleCount + 1);
    const visibleCandles = activeDataset.slice(startIndex, endIndex + 1);

    if (visibleCandles.length === 0) return;

    let minPrice = Infinity;
    let maxPrice = -Infinity;

    visibleCandles.forEach((c) => {
      if (c.low < minPrice) minPrice = c.low;
      if (c.high > maxPrice) maxPrice = c.high;
    });

    const priceRange = maxPrice - minPrice || 1;
    const hasSubPane = indicators.some((i) => i.visible && i.isSubPane);
    const chartHeight = hasSubPane ? height * 0.7 : height - 30;
    const subPaneHeight = hasSubPane ? height * 0.25 : 0;
    const paddingRight = 65;
    const candleWidth = (width - paddingRight) / visibleCandles.length;

    const getY = (price: number) => {
      return chartHeight - ((price - minPrice) / priceRange) * (chartHeight - 30) - 15;
    };

    // Grid Lines & Price Scale
    ctx.strokeStyle = '#162032';
    ctx.lineWidth = 1;
    const gridSteps = 6;
    for (let i = 0; i <= gridSteps; i++) {
      const p = minPrice + (priceRange / gridSteps) * i;
      const y = getY(p);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width - paddingRight, y);
      ctx.stroke();

      ctx.fillStyle = '#64748b';
      ctx.font = '10px monospace';
      ctx.fillText(p.toFixed(p > 100 ? 2 : 5), width - paddingRight + 6, y + 3);
    }

    // Volume Profile (VPVR)
    if (hasVolumeProfileOverlay && volumeProfile.length > 0) {
      let maxVol = 1;
      volumeProfile.forEach((b) => {
        if (b.totalVolume > maxVol) maxVol = b.totalVolume;
      });
      const maxHistoWidth = 110;
      volumeProfile.forEach((b) => {
        const yTop = getY(b.priceMax);
        const yBot = getY(b.priceMin);
        const barH = Math.max(2, Math.abs(yBot - yTop));
        const barW = (b.totalVolume / maxVol) * maxHistoWidth;
        ctx.fillStyle = b.isPOC ? 'rgba(245, 158, 11, 0.45)' : 'rgba(59, 130, 246, 0.22)';
        ctx.fillRect(width - paddingRight - barW, yTop, barW, barH);
        if (b.isPOC) {
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(0, yTop + barH / 2);
          ctx.lineTo(width - paddingRight, yTop + barH / 2);
          ctx.stroke();
          ctx.fillStyle = '#f59e0b';
          ctx.font = 'bold 9px monospace';
          ctx.fillText('POC', width - paddingRight - 35, yTop + 3);
        }
      });
    }

    // Draw SMC Fair Value Gaps (FVG)
    smcOverlays.fvgs.forEach((fvg) => {
      if (fvg.endIndex < startIndex || fvg.startIndex > endIndex) return;
      const relStart = Math.max(0, fvg.startIndex - startIndex);
      const xStart = relStart * candleWidth;
      const boxW = width - paddingRight - xStart;
      const yTop = getY(fvg.top);
      const yBot = getY(fvg.bottom);
      ctx.fillStyle = fvg.type === 'BULLISH' ? 'rgba(234, 179, 8, 0.16)' : 'rgba(244, 63, 94, 0.16)';
      ctx.fillRect(xStart, Math.min(yTop, yBot), boxW, Math.max(2, Math.abs(yBot - yTop)));
    });

    // Draw SMC Order Blocks (OB)
    smcOverlays.orderBlocks.forEach((ob) => {
      if (ob.confirmationBarIndex < startIndex || ob.candleIndex > endIndex) return;
      const relStart = Math.max(0, ob.candleIndex - startIndex);
      const xStart = relStart * candleWidth;
      const boxW = width - paddingRight - xStart;
      const yTop = getY(ob.top);
      const yBot = getY(ob.bottom);
      ctx.strokeStyle = ob.type === 'BULLISH' ? '#3b82f6' : '#f97316';
      ctx.fillStyle = ob.type === 'BULLISH' ? 'rgba(59, 130, 246, 0.14)' : 'rgba(249, 115, 22, 0.14)';
      const boxH = Math.max(2, Math.abs(yBot - yTop));
      ctx.fillRect(xStart, Math.min(yTop, yBot), boxW, boxH);
      ctx.strokeRect(xStart, Math.min(yTop, yBot), boxW, boxH);
    });

    // Candlesticks
    visibleCandles.forEach((c, idx) => {
      const x = idx * candleWidth + candleWidth / 2;
      const yOpen = getY(c.open);
      const yClose = getY(c.close);
      const yHigh = getY(c.high);
      const yLow = getY(c.low);
      const isBullish = c.close >= c.open;
      const color = isBullish ? '#10b981' : '#f43f5e';

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, yHigh);
      ctx.lineTo(x, yLow);
      ctx.stroke();

      ctx.fillStyle = color;
      const bodyTop = Math.min(yOpen, yClose);
      const bodyHeight = Math.max(2, Math.abs(yOpen - yClose));
      ctx.fillRect(x - candleWidth * 0.38, bodyTop, candleWidth * 0.76, bodyHeight);
    });

    // Draw Overlay Technical Indicators (SMA, EMA, WMA, VWAP, BB, Supertrend)
    indicators.forEach((ind) => {
      if (!ind.visible || ind.isSubPane) return;

      if (ind.type === 'SMA' || ind.type === 'EMA' || ind.type === 'WMA' || ind.type === 'VWAP' || ind.type === 'SUPERTREND') {
        const field = `${ind.type}_${ind.id}`;
        ctx.strokeStyle = ind.color || '#f59e0b';
        ctx.lineWidth = ind.params.lineWidth || 1.8;
        ctx.beginPath();

        let started = false;
        visibleCandles.forEach((c, idx) => {
          const val = c[field];
          if (val !== undefined) {
            const x = idx * candleWidth + candleWidth / 2;
            const y = getY(val);
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              ctx.lineTo(x, y);
            }
          }
        });
        ctx.stroke();
      } else if (ind.type === 'BB') {
        const upperF = `BB_UPPER_${ind.id}`;
        const midF = `BB_MIDDLE_${ind.id}`;
        const lowerF = `BB_LOWER_${ind.id}`;

        [upperF, midF, lowerF].forEach((fieldKey, bandIdx) => {
          ctx.strokeStyle = bandIdx === 1 ? 'rgba(56, 189, 248, 0.4)' : 'rgba(56, 189, 248, 0.8)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          let started = false;
          visibleCandles.forEach((c, idx) => {
            const val = c[fieldKey];
            if (val !== undefined) {
              const x = idx * candleWidth + candleWidth / 2;
              const y = getY(val);
              if (!started) {
                ctx.moveTo(x, y);
                started = true;
              } else {
                ctx.lineTo(x, y);
              }
            }
          });
          ctx.stroke();
        });
      }
    });

    // Draw Swing Points (SH / SL)
    smcOverlays.swings.forEach((sw) => {
      const relIdx = sw.index - startIndex;
      if (relIdx < 0 || relIdx >= visibleCandles.length) return;
      const x = relIdx * candleWidth + candleWidth / 2;
      const y = getY(sw.price);
      ctx.fillStyle = sw.type === 'HIGH' ? '#f43f5e' : '#10b981';
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = 'bold 9px monospace';
      ctx.fillText(sw.type === 'HIGH' ? 'SH' : 'SL', x - 6, sw.type === 'HIGH' ? y - 6 : y + 12);
    });

    // Draw Market Structure Shifts (MSS)
    smcOverlays.mss.forEach((shift) => {
      const relIdx = shift.index - startIndex;
      if (relIdx < 0 || relIdx >= visibleCandles.length) return;
      const x = relIdx * candleWidth + candleWidth / 2;
      const y = getY(shift.price);
      ctx.strokeStyle = shift.type === 'BULLISH' ? '#10b981' : '#f43f5e';
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(Math.max(0, (shift.brokenSwing.index - startIndex) * candleWidth + candleWidth / 2), getY(shift.brokenSwing.price));
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#a855f7';
      ctx.font = 'bold 9px monospace';
      ctx.fillText(`MSS ${shift.type === 'BULLISH' ? '↑' : '↓'}`, x - 14, y - 6);
    });

    // Draw Causal Liquidity Sweeps
    smcOverlays.sweeps.forEach((sweep) => {
      const relIdx = sweep.index - startIndex;
      if (relIdx < 0 || relIdx >= visibleCandles.length) return;
      const x = relIdx * candleWidth + candleWidth / 2;
      const y = getY(sweep.sweptPrice);
      ctx.fillStyle = '#f43f5e';
      ctx.font = 'bold 9px monospace';
      ctx.fillText(`⚡ ${sweep.referenceLevelName}`, x - 18, sweep.type === 'BULLISH_SWEEP' ? y + 12 : y - 6);
    });

    // Draw Sub-Panes (RSI / MACD / STOCH)
    if (hasSubPane) {
      const subTop = chartHeight + 10;
      ctx.fillStyle = '#0b0f17';
      ctx.fillRect(0, subTop, width - paddingRight, subPaneHeight);
      ctx.strokeStyle = '#1e293b';
      ctx.strokeRect(0, subTop, width - paddingRight, subPaneHeight);

      const rsiInd = indicators.find((i) => i.visible && i.type === 'RSI');
      if (rsiInd) {
        const field = `RSI_${rsiInd.id}`;
        const y70 = subTop + subPaneHeight * 0.3;
        const y30 = subTop + subPaneHeight * 0.7;
        ctx.strokeStyle = 'rgba(236, 72, 153, 0.3)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(0, y70);
        ctx.lineTo(width - paddingRight, y70);
        ctx.moveTo(0, y30);
        ctx.lineTo(width - paddingRight, y30);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = rsiInd.color || '#ec4899';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        let started = false;
        visibleCandles.forEach((c, idx) => {
          const rsiVal = c[field];
          if (rsiVal !== undefined) {
            const x = idx * candleWidth + candleWidth / 2;
            const y = subTop + subPaneHeight - (rsiVal / 100) * subPaneHeight;
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              ctx.lineTo(x, y);
            }
          }
        });
        ctx.stroke();
      }

      const macdInd = indicators.find((i) => i.visible && i.type === 'MACD');
      if (macdInd) {
        const lineF = `MACD_LINE_${macdInd.id}`;
        const sigF = `MACD_SIGNAL_${macdInd.id}`;
        const histF = `MACD_HIST_${macdInd.id}`;
        let maxAbs = 0.0001;
        visibleCandles.forEach((c) => {
          if (typeof c[lineF] === 'number') maxAbs = Math.max(maxAbs, Math.abs(c[lineF]));
          if (typeof c[sigF] === 'number') maxAbs = Math.max(maxAbs, Math.abs(c[sigF]));
          if (typeof c[histF] === 'number') maxAbs = Math.max(maxAbs, Math.abs(c[histF]));
        });
        const zeroY = subTop + subPaneHeight / 2;
        visibleCandles.forEach((c, idx) => {
          const h = c[histF];
          if (typeof h === 'number') {
            const x = idx * candleWidth + candleWidth * 0.2;
            const barH = (h / maxAbs) * (subPaneHeight * 0.4);
            ctx.fillStyle = h >= 0 ? 'rgba(16, 185, 129, 0.45)' : 'rgba(244, 63, 94, 0.45)';
            ctx.fillRect(x, h >= 0 ? zeroY - barH : zeroY, Math.max(2, candleWidth * 0.6), Math.abs(barH));
          }
        });
        [lineF, sigF].forEach((fk, sIdx) => {
          ctx.strokeStyle = sIdx === 0 ? (macdInd.color || '#06b6d4') : '#f59e0b';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          let started = false;
          visibleCandles.forEach((c, idx) => {
            const val = c[fk];
            if (typeof val === 'number') {
              const x = idx * candleWidth + candleWidth / 2;
              const y = zeroY - (val / maxAbs) * (subPaneHeight * 0.4);
              if (!started) {
                ctx.moveTo(x, y);
                started = true;
              } else {
                ctx.lineTo(x, y);
              }
            }
          });
          ctx.stroke();
        });
      }

      const stochInd = indicators.find((i) => i.visible && i.type === 'STOCH');
      if (stochInd) {
        const kF = `STOCH_K_${stochInd.id}`;
        const dF = `STOCH_D_${stochInd.id}`;
        [kF, dF].forEach((fk, sIdx) => {
          ctx.strokeStyle = sIdx === 0 ? (stochInd.color || '#f97316') : '#38bdf8';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          let started = false;
          visibleCandles.forEach((c, idx) => {
            const val = c[fk];
            if (typeof val === 'number') {
              const x = idx * candleWidth + candleWidth / 2;
              const y = subTop + subPaneHeight - (val / 100) * subPaneHeight;
              if (!started) {
                ctx.moveTo(x, y);
                started = true;
              } else {
                ctx.lineTo(x, y);
              }
            }
          });
          ctx.stroke();
        });
      }
    }

    if (crosshair) {
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.6)';
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(crosshair.x, 0);
      ctx.lineTo(crosshair.x, height);
      ctx.moveTo(0, crosshair.y);
      ctx.lineTo(width - paddingRight, crosshair.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [activeDataset, viewWindow, indicators, hasVolumeProfileOverlay, volumeProfile, smcOverlays, crosshair]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || activeDataset.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const paddingRight = 65;
    const visibleCount = Math.min(viewWindow.visibleCount, activeDataset.length);
    const endIndex = activeDataset.length - 1 - viewWindow.offsetRight;
    const startIndex = Math.max(0, endIndex - visibleCount + 1);
    const visibleCandles = activeDataset.slice(startIndex, endIndex + 1);

    const candleWidth = (rect.width - paddingRight) / visibleCandles.length;
    const candleIdx = Math.floor(x / candleWidth);
    const candle = visibleCandles[candleIdx] || null;
    setCrosshair({ x, y, candle });
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    const canvas = canvasRef.current;
    if (!canvas || activeDataset.length === 0) return;

    const rect = canvas.getBoundingClientRect();
    const x = touch.clientX - rect.left;
    const y = touch.clientY - rect.top;
    const paddingRight = 65;
    if (x < 0 || x > rect.width - paddingRight) {
      setCrosshair(null);
      return;
    }

    const visibleCount = Math.min(viewWindow.visibleCount, activeDataset.length);
    const endIndex = activeDataset.length - 1 - viewWindow.offsetRight;
    const startIndex = Math.max(0, endIndex - visibleCount + 1);
    const visibleCandles = activeDataset.slice(startIndex, endIndex + 1);

    const candleWidth = (rect.width - paddingRight) / visibleCandles.length;
    const candleIdx = Math.floor(x / candleWidth);
    const candle = visibleCandles[candleIdx] || null;
    setCrosshair({ x, y, candle });
  };

  const handleExportCSV = () => {
    if (activeDataset.length === 0) return;
    const headers = ['Timestamp', 'Time', 'Open', 'High', 'Low', 'Close', 'Volume'];
    const rows = activeDataset.map((c) => [
      c.timestamp,
      `"${c.formattedTime}"`,
      c.open,
      c.high,
      c.low,
      c.close,
      c.volume,
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${pair.replace('/', '_')}_${timeframe}_Data.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="relative w-full h-full flex flex-col bg-[#090d14] rounded-xl overflow-hidden border border-white/10 group">
      {/* Pane Header Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 sm:px-3 py-1.5 bg-black/60 border-b border-white/10 text-xs select-none">
        <div className="flex items-center gap-2 min-w-0 max-w-full flex-wrap">
          <span className="font-bold text-white font-mono text-xs shrink-0">{pair}</span>
          <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 font-mono text-[10px] font-bold shrink-0">
            {timeframe}
          </span>
          {computedCandles.length > 0 && (
            <span className="text-[10px] font-mono text-emerald-400 shrink-0">
              {computedCandles.length} real bars
            </span>
          )}

          {/* Indicators badges */}
          <div className="flex items-center gap-1 overflow-x-auto scroll-strip max-w-full sm:max-w-[280px]">
            {indicators.map((ind) => (
              <span
                key={ind.id}
                onClick={() => setEditingIndicator(ind)}
                className="px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer transition-all border flex items-center gap-1 hover:brightness-125 whitespace-nowrap shrink-0"
                style={{ backgroundColor: `${ind.color}20`, borderColor: `${ind.color}60`, color: ind.color }}
              >
                <span>{ind.name}</span>
                <Sliders className="w-2.5 h-2.5 opacity-70" />
              </span>
            ))}
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-1.5 overflow-x-auto scroll-strip max-w-full shrink-0">
          {computedCandles.length > 0 && (
            <button
              onClick={() => setReplay((prev) => ({ ...prev, active: !prev.active }))}
              className={`p-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                replay.active
                  ? 'bg-amber-500 text-slate-950 border-amber-400 font-bold shadow-[0_0_10px_rgba(245,158,11,0.4)]'
                  : 'bg-white/5 text-slate-300 border-white/10 hover:text-white'
              }`}
              title="Bar Replay Mode"
            >
              <Play className="w-3 h-3" />
              <span className="hidden sm:inline">Bar Replay</span>
            </button>
          )}

          {onOpenCatalog && (
            <button
              onClick={onOpenCatalog}
              className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-all whitespace-nowrap shrink-0"
              title="Add Indicators (Up to 50)"
            >
              <Plus className="w-3 h-3 text-amber-400" />
              <span>Indicators</span>
            </button>
          )}

          {onOpenAlerts && (
            <button
              onClick={onOpenAlerts}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-amber-400 border border-white/10 cursor-pointer transition-all shrink-0"
              title="Create Alert / Webhook"
            >
              <Bell className="w-3.5 h-3.5" />
            </button>
          )}

          {computedCandles.length > 0 && (
            <button
              onClick={handleExportCSV}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 cursor-pointer transition-all shrink-0"
              title="Download Candle Dataset as CSV"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}

          {onToggleMaximize && (
            <button
              onClick={onToggleMaximize}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 cursor-pointer transition-all shrink-0"
              title={isMaximized ? 'Restore Grid' : 'Maximize Pane'}
            >
              <BarChart2 className="w-3.5 h-3.5 text-amber-400" />
            </button>
          )}
        </div>
      </div>

      {/* Bar Replay Floating Controller */}
      {replay.active && computedCandles.length > 0 && (
        <div className="px-3 sm:px-4 py-2 bg-black/90 border-b border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200">
          <div className="flex items-center gap-2">
            <span className="font-bold text-amber-400 font-mono">BAR REPLAY ACTIVE</span>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span className="text-slate-300 font-mono text-[11px]">
              Bar {replay.currentBarIndex + 1} / {computedCandles.length}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setReplay((prev) => ({ ...prev, currentBarIndex: Math.max(0, prev.currentBarIndex - 1) }))}
              className="p-1 bg-white/10 hover:bg-white/20 rounded cursor-pointer"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => setReplay((prev) => ({ ...prev, isPlaying: !prev.isPlaying }))}
              className="px-3 py-1 bg-amber-500 text-slate-950 font-bold rounded flex items-center gap-1 cursor-pointer"
            >
              {replay.isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{replay.isPlaying ? 'Pause' : 'Play'}</span>
            </button>

            <button
              onClick={() => setReplay((prev) => ({ ...prev, currentBarIndex: Math.min(computedCandles.length - 1, prev.currentBarIndex + 1) }))}
              className="p-1 bg-white/10 hover:bg-white/20 rounded cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => setReplay((prev) => ({ ...prev, currentBarIndex: Math.floor(computedCandles.length * 0.7) }))}
              className="p-1 bg-white/10 hover:bg-white/20 rounded cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-rose-400" />
            </button>
          </div>
        </div>
      )}

      {/* Main Canvas Area or Unavailable Banner */}
      <div className="relative flex-1 w-full h-full min-h-[220px]">
        {computedCandles.length > 0 ? (
          <canvas
            ref={canvasRef}
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setCrosshair(null)}
            onTouchStart={handleTouchMove}
            onTouchMove={handleTouchMove}
            onTouchEnd={() => setCrosshair(null)}
            className="w-full h-full block cursor-crosshair touch-pan-y"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-2">
            <AlertTriangle className="w-7 h-7 text-amber-400" />
            <div className="text-xs font-bold text-white uppercase tracking-wider font-mono">
              {isLoadingFeed ? 'Loading Real Market Candles...' : 'Live Market Data Unavailable'}
            </div>
            <p className="text-[11px] text-slate-400 max-w-md font-mono">
              {isLoadingFeed
                ? `Fetching ${pair} (${timeframe}) OHLCV series...`
                : feedUnavailableReason || 'No market data provider configured. Synthetic candles have been disabled.'}
            </p>
          </div>
        )}

        {/* Floating Crosshair Info Badge */}
        {crosshair && crosshair.candle && (
          <div className="absolute top-2 left-2 z-20 px-3 py-1.5 rounded-lg bg-black/85 border border-amber-500/40 text-[11px] font-mono text-slate-200 pointer-events-none backdrop-blur-md flex items-center gap-3">
            <span>{crosshair.candle.formattedTime}</span>
            <span>O: <strong className="text-white">{crosshair.candle.open}</strong></span>
            <span>H: <strong className="text-emerald-400">{crosshair.candle.high}</strong></span>
            <span>L: <strong className="text-rose-400">{crosshair.candle.low}</strong></span>
            <span>C: <strong className="text-amber-400">{crosshair.candle.close}</strong></span>
            <span>Vol: <strong className="text-slate-300">{crosshair.candle.volume}</strong></span>
          </div>
        )}
      </div>

      {/* Indicator Settings Modal */}
      {editingIndicator && (
        <div className="fixed inset-0 z-[9999999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-sm glass-tile rounded-2xl p-5 border border-amber-500/30 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <span className="font-bold text-xs text-white">{editingIndicator.name} Settings</span>
              <button onClick={() => setEditingIndicator(null)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-slate-400 block mb-1">Period Length</label>
                <input
                  type="number"
                  value={editingIndicator.params.period || 14}
                  onChange={(e) => {
                    const val = parseInt(e.target.value) || 14;
                    const updated = indicators.map((i) => (i.id === editingIndicator.id ? { ...i, params: { ...i.params, period: val } } : i));
                    if (onUpdateIndicators) onUpdateIndicators(updated);
                  }}
                  className="w-full bg-black/40 border border-white/15 rounded-xl p-2 text-white font-mono"
                />
              </div>

              <div>
                <label className="text-slate-400 block mb-1">Color Style</label>
                <input
                  type="color"
                  value={editingIndicator.color}
                  onChange={(e) => {
                    const updated = indicators.map((i) => (i.id === editingIndicator.id ? { ...i, color: e.target.value } : i));
                    if (onUpdateIndicators) onUpdateIndicators(updated);
                  }}
                  className="w-full h-8 bg-transparent cursor-pointer rounded border border-white/10"
                />
              </div>
            </div>

            <div className="pt-2 flex items-center justify-between border-t border-white/10">
              <button
                onClick={() => {
                  const updated = indicators.filter((i) => i.id !== editingIndicator.id);
                  if (onUpdateIndicators) onUpdateIndicators(updated);
                  setEditingIndicator(null);
                }}
                className="px-3 py-1.5 rounded-xl bg-rose-500/20 text-rose-300 text-xs font-semibold hover:bg-rose-500/30 transition-all cursor-pointer flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove</span>
              </button>

              <button
                onClick={() => setEditingIndicator(null)}
                className="px-4 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs cursor-pointer"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
