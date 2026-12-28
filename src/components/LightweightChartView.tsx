import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  createChart,
  createSeriesMarkers,
  CandlestickSeries,
  LineSeries,
  HistogramSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type CandlestickData,
  type LineData,
  type HistogramData,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { useTrading } from '../context/TradingContext';
import { requestMarketCandles } from '../lib/marketData/clientMarketRouter';
import { getAllUserDatasetsFromIDB } from '../lib/db';
import { calculateEMA } from '../lib/indicators/index';
import {
  computeFibRetracementLevels,
  detectMajorSwingHighLow,
  getPriceDecimalsForPair,
} from '../lib/scout/scoutEngine';
import type { Candle } from '../lib/marketData/qualityReport';
import type { ScoutChartOverlay } from '../types/scout';
import {
  CandlestickChart,
  RefreshCw,
  SlidersHorizontal,
  Database,
  Upload,
  TrendingUp,
  Ruler,
  ArrowLeft,
  X,
} from 'lucide-react';

const INTERVALS = ['1m', '5m', '15m', '30m', '1h', '4h', '1D'] as const;
type ChartInterval = (typeof INTERVALS)[number];

interface LoadedSeriesState {
  candles: Candle[];
  sourceLabel: string;
  isLive: boolean;
  error: string | null;
}

interface ManualFibAnchor {
  price: number;
  time?: number;
}

export const LightweightChartView: React.FC = () => {
  const {
    selectedPair,
    setSelectedPair,
    availablePairs,
    settings,
    trades,
    setActiveTab,
    openSettingsSection,
    openCreateTradeModal,
    scoutChartFocus,
    clearScoutChartFocus,
  } = useTrading();

  const [interval, setIntervalValue] = useState<ChartInterval>('15m');
  const [showEma20, setShowEma20] = useState(true);
  const [showEma50, setShowEma50] = useState(true);
  const [showVolume, setShowVolume] = useState(true);
  const [showTradeLevels, setShowTradeLevels] = useState(true);
  const [showSwings, setShowSwings] = useState(true);
  const [showAutoFib, setShowAutoFib] = useState(true);
  const [showZones, setShowZones] = useState(true);
  const [fibToolActive, setFibToolActive] = useState(false);
  const [fibAnchorA, setFibAnchorA] = useState<ManualFibAnchor | null>(null);
  const [fibAnchorB, setFibAnchorB] = useState<ManualFibAnchor | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [loaded, setLoaded] = useState<LoadedSeriesState>({
    candles: [],
    sourceLabel: 'Unconfigured',
    isLive: false,
    error: null,
  });

  const lastScoutFocusKeyRef = useRef<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const ema20SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema50SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const drawOverlayRef = useRef<() => void>(() => {});

  // Sync to Scout alert pair & timeframe when present
  useEffect(() => {
    if (!scoutChartFocus) {
      lastScoutFocusKeyRef.current = null;
      return;
    }
    const key = `${scoutChartFocus.alertId}:${scoutChartFocus.createdAt}`;
    if (lastScoutFocusKeyRef.current === key) return;
    lastScoutFocusKeyRef.current = key;

    if (scoutChartFocus.pair && scoutChartFocus.pair !== selectedPair) {
      setSelectedPair(scoutChartFocus.pair);
    }
    if ((INTERVALS as readonly string[]).includes(scoutChartFocus.timeframe)) {
      setIntervalValue(scoutChartFocus.timeframe as ChartInterval);
    }
    setShowSwings(true);
    setShowAutoFib(true);
  }, [scoutChartFocus, selectedPair, setSelectedPair]);

  // Normalize & sort candles cleanly into unique UTC second bars
  const normalizedCandles = useMemo(() => {
    const bySec = new Map<number, Candle>();
    for (const c of loaded.candles) {
      if (
        !c ||
        !Number.isFinite(c.timestamp) ||
        !Number.isFinite(c.open) ||
        !Number.isFinite(c.high) ||
        !Number.isFinite(c.low) ||
        !Number.isFinite(c.close)
      ) {
        continue;
      }
      const sec = Math.floor(c.timestamp > 1e12 ? c.timestamp / 1000 : c.timestamp);
      if (!Number.isFinite(sec) || sec <= 0) continue;
      bySec.set(sec, {
        timestamp: sec * 1000,
        open: c.open,
        high: Math.max(c.high, c.open, c.close),
        low: Math.min(c.low, c.open, c.close),
        close: c.close,
        volume: Number.isFinite(c.volume) && c.volume >= 0 ? c.volume : 0,
      });
    }
    return Array.from(bySec.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, candle]) => candle);
  }, [loaded.candles]);

  const activePairTrades = useMemo(() => {
    const normSelected = selectedPair.trim().toUpperCase();
    const matching = trades.filter((t) => t.pair.trim().toUpperCase() === normSelected);
    const openOnes = matching.filter((t) => t.status === 'OPEN');
    if (openOnes.length > 0) return openOnes.slice(0, 3);
    return matching.slice(0, 1);
  }, [trades, selectedPair]);

  const latestBar = normalizedCandles.length > 0 ? normalizedCandles[normalizedCandles.length - 1] : null;
  const prevBar = normalizedCandles.length > 1 ? normalizedCandles[normalizedCandles.length - 2] : null;
  const pctChange =
    latestBar && prevBar && prevBar.close > 0
      ? ((latestBar.close - prevBar.close) / prevBar.close) * 100
      : null;

  const priceDecimals = useMemo(
    () => getPriceDecimalsForPair(selectedPair, latestBar?.close),
    [selectedPair, latestBar?.close]
  );

  const activeScoutForPair = useMemo(() => {
    if (!scoutChartFocus) return null;
    return scoutChartFocus.pair.trim().toUpperCase() === selectedPair.trim().toUpperCase()
      ? scoutChartFocus
      : null;
  }, [scoutChartFocus, selectedPair]);

  const detectedSwings = useMemo(() => {
    const sh = activeScoutForPair?.htfSwingHigh ?? activeScoutForPair?.swingHigh;
    const sl = activeScoutForPair?.htfSwingLow ?? activeScoutForPair?.swingLow;
    if (sh && sl) {
      return {
        swingHigh: sh,
        swingLow: sl,
        direction: activeScoutForPair!.direction,
        isHtf: Boolean(activeScoutForPair?.htfSwingHigh),
        htfTimeframe: activeScoutForPair?.htfTimeframe,
      };
    }
    if (normalizedCandles.length >= 5) {
      const sw = detectMajorSwingHighLow(normalizedCandles, priceDecimals);
      if (sw) {
        const dir: 'BULLISH' | 'BEARISH' =
          sw.swingLow.timestamp <= sw.swingHigh.timestamp ? 'BULLISH' : 'BEARISH';
        return { swingHigh: sw.swingHigh, swingLow: sw.swingLow, direction: dir, isHtf: false };
      }
    }
    return null;
  }, [activeScoutForPair, normalizedCandles, priceDecimals]);

  const activeFibComputation = useMemo(() => {
    if (fibAnchorA && fibAnchorB && fibAnchorA.price !== fibAnchorB.price) {
      const dir: 'BULLISH' | 'BEARISH' = fibAnchorA.price < fibAnchorB.price ? 'BULLISH' : 'BEARISH';
      const hi = Math.max(fibAnchorA.price, fibAnchorB.price);
      const lo = Math.min(fibAnchorA.price, fibAnchorB.price);
      return {
        mode: 'MANUAL' as const,
        high: hi,
        low: lo,
        direction: dir,
        levels: computeFibRetracementLevels(hi, lo, dir, priceDecimals),
      };
    }
    if (showAutoFib && detectedSwings) {
      const scoutFibs =
        activeScoutForPair?.htfFibLevels && activeScoutForPair.htfFibLevels.length > 0
          ? activeScoutForPair.htfFibLevels
          : activeScoutForPair?.fibLevels;
      return {
        mode: 'AUTO' as const,
        high: detectedSwings.swingHigh.price,
        low: detectedSwings.swingLow.price,
        direction: detectedSwings.direction,
        levels:
          scoutFibs && scoutFibs.length > 0
            ? scoutFibs
            : computeFibRetracementLevels(
                detectedSwings.swingHigh.price,
                detectedSwings.swingLow.price,
                detectedSwings.direction,
                priceDecimals
              ),
      };
    }
    return null;
  }, [fibAnchorA, fibAnchorB, showAutoFib, detectedSwings, activeScoutForPair, priceDecimals]);

  useEffect(() => {
    let cancelled = false;

    const loadData = async () => {
      setIsLoading(true);
      try {
        const provider = settings.marketDataConfig?.provider || 'NONE';
        if (provider !== 'NONE') {
          const res = await requestMarketCandles({ symbol: selectedPair, interval }, settings);
          if (!cancelled && res.ok && res.candles.length > 0) {
            setLoaded({
              candles: res.candles,
              sourceLabel: `${res.provider} (${res.interval})`,
              isLive: true,
              error: null,
            });
            setIsLoading(false);
            return;
          }
        }

        // Fallback to local cached IndexedDB datasets (never fabricated candles)
        const datasets = await getAllUserDatasetsFromIDB();
        if (cancelled) return;
        const normPair = selectedPair.replace(/[^A-Z0-9]/gi, '').toUpperCase();
        const exactMatch =
          datasets.find(
            (ds) =>
              ds.symbol.replace(/[^A-Z0-9]/gi, '').toUpperCase() === normPair &&
              ds.interval.toLowerCase() === interval.toLowerCase() &&
              ds.candles.length > 0
          ) ||
          datasets.find(
            (ds) =>
              ds.symbol.replace(/[^A-Z0-9]/gi, '').toUpperCase() === normPair &&
              ds.candles.length > 0
          );

        if (exactMatch) {
          setLoaded({
            candles: exactMatch.candles,
            sourceLabel: `Cached CSV · ${exactMatch.name || exactMatch.symbol} (${exactMatch.interval})`,
            isLive: false,
            error: null,
          });
        } else if (activeScoutForPair?.candles && activeScoutForPair.candles.length > 0) {
          setLoaded({
            candles: activeScoutForPair.candles.map((c) => ({ ...c, volume: c.volume ?? 0 })),
            sourceLabel: `Scout Snapshot · ${activeScoutForPair.timeframe}`,
            isLive: false,
            error: null,
          });
        } else {
          setLoaded({
            candles: [],
            sourceLabel: provider === 'NONE' ? 'No Market Provider Configured' : `${provider} Unavailable`,
            isLive: false,
            error:
              provider === 'NONE'
                ? 'Connect TwelveData / OANDA in Settings or import a CSV dataset in Backtest Lab to render native Lightweight candlesticks.'
                : `No candles returned for ${selectedPair} (${interval}).`,
          });
        }
      } catch (err: any) {
        if (!cancelled) {
          if (activeScoutForPair?.candles && activeScoutForPair.candles.length > 0) {
            setLoaded({
              candles: activeScoutForPair.candles.map((c) => ({ ...c, volume: c.volume ?? 0 })),
              sourceLabel: `Scout Snapshot · ${activeScoutForPair.timeframe}`,
              isLive: false,
              error: null,
            });
          } else {
            setLoaded({
              candles: [],
              sourceLabel: 'Feed Error',
              isLive: false,
              error: err?.message || 'Unable to load candles.',
            });
          }
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void loadData();
    return () => {
      cancelled = true;
    };
  }, [selectedPair, interval, settings, reloadNonce, activeScoutForPair?.alertId, activeScoutForPair?.candles?.length]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(container.clientWidth || 640, 280);
    const height = Math.max(container.clientHeight || 460, 360);

    const chart = createChart(container, {
      width,
      height,
      layout: {
        background: { type: ColorType.Solid, color: '#060911' },
        textColor: '#94a3b8',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(255, 255, 255, 0.04)' },
        horzLines: { color: 'rgba(255, 255, 255, 0.04)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: 'rgba(245, 158, 11, 0.45)', width: 1, style: LineStyle.Dashed },
        horzLine: { color: 'rgba(245, 158, 11, 0.45)', width: 1, style: LineStyle.Dashed },
      },
      rightPriceScale: {
        borderColor: 'rgba(255, 255, 255, 0.1)',
      },
      timeScale: {
        borderColor: 'rgba(255, 255, 255, 0.1)',
        timeVisible: true,
        secondsVisible: false,
      },
    });

    const isJpyOrLarge = /JPY|XAU|XAG|BTC|US30|NAS100|SPX/i.test(selectedPair);
    const precision = /XAU|BTC|US30|NAS100|SPX/i.test(selectedPair) ? 2 : isJpyOrLarge ? 3 : 5;

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10b981',
      downColor: '#f43f5e',
      borderVisible: false,
      wickUpColor: '#34d399',
      wickDownColor: '#fb7185',
      priceFormat: {
        type: 'price',
        precision,
        minMove: Number((1 / Math.pow(10, precision)).toFixed(precision)),
      },
    });

    if (typeof createSeriesMarkers === 'function') {
      try {
        markersPluginRef.current = createSeriesMarkers(candleSeries, []);
      } catch {
        markersPluginRef.current = null;
      }
    }

    const ema20Series = chart.addSeries(LineSeries, {
      color: '#f59e0b',
      lineWidth: 2,
      title: 'EMA 20',
      visible: showEma20,
    });

    const ema50Series = chart.addSeries(LineSeries, {
      color: '#38bdf8',
      lineWidth: 2,
      title: 'EMA 50',
      visible: showEma50,
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      color: 'rgba(56, 189, 248, 0.25)',
      priceFormat: { type: 'volume' },
      priceScaleId: '',
      visible: showVolume,
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    ema20SeriesRef.current = ema20Series;
    ema50SeriesRef.current = ema50Series;
    volumeSeriesRef.current = volumeSeries;

    const timeScale = chart.timeScale();
    const handleRangeChange = () => {
      drawOverlayRef.current();
    };
    timeScale?.subscribeVisibleLogicalRangeChange?.(handleRangeChange);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (!rect || !chartRef.current) return;
        chartRef.current.applyOptions({
          width: Math.max(Math.floor(rect.width), 280),
          height: Math.max(Math.floor(rect.height), 360),
        });
        drawOverlayRef.current();
      });
      observer.observe(container);
    }

    return () => {
      timeScale?.unsubscribeVisibleLogicalRangeChange?.(handleRangeChange);
      observer?.disconnect();
      markersPluginRef.current = null;
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      ema20SeriesRef.current = null;
      ema50SeriesRef.current = null;
      volumeSeriesRef.current = null;
    };
  }, [selectedPair]);

  // Interactive 2-click Fib Retracement Drawing Tool
  useEffect(() => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    if (!chart || !candleSeries || !fibToolActive || typeof chart.subscribeClick !== 'function') {
      return;
    }

    const handleClick = (param: { point?: { x: number; y: number }; time?: Time }) => {
      if (!param.point) return;
      const clickedPrice = candleSeries.coordinateToPrice(param.point.y);
      if (clickedPrice === null || !Number.isFinite(Number(clickedPrice))) return;

      const rounded = Number(Number(clickedPrice).toFixed(priceDecimals));
      const clickTime = typeof param.time === 'number' ? param.time : undefined;

      if (!fibAnchorA || (fibAnchorA && fibAnchorB)) {
        setFibAnchorA({ price: rounded, time: clickTime });
        setFibAnchorB(null);
      } else {
        setFibAnchorB({ price: rounded, time: clickTime });
        setFibToolActive(false);
      }
    };

    chart.subscribeClick(handleClick);
    return () => {
      chart.unsubscribeClick?.(handleClick);
    };
  }, [fibToolActive, fibAnchorA, fibAnchorB, priceDecimals]);

  // Update series visibility without recreating chart
  useEffect(() => {
    ema20SeriesRef.current?.applyOptions({ visible: showEma20 });
  }, [showEma20]);

  useEffect(() => {
    ema50SeriesRef.current?.applyOptions({ visible: showEma50 });
  }, [showEma50]);

  useEffect(() => {
    volumeSeriesRef.current?.applyOptions({ visible: showVolume });
  }, [showVolume]);

  // Update data, Swing High/Low markers, Fib Retracement lines, and trade/Scout levels
  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    const ema20Series = ema20SeriesRef.current;
    const ema50Series = ema50SeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    if (!candleSeries || !ema20Series || !ema50Series || !volumeSeries) return;

    if (normalizedCandles.length === 0) {
      candleSeries.setData([]);
      ema20Series.setData([]);
      ema50Series.setData([]);
      volumeSeries.setData([]);
      markersPluginRef.current?.setMarkers([]);
      return;
    }

    const candleData: CandlestickData<UTCTimestamp>[] = normalizedCandles.map((c) => ({
      time: Math.floor(c.timestamp / 1000) as UTCTimestamp,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
    }));

    const closes = normalizedCandles.map((c) => c.close);
    const ema20Vals = calculateEMA(closes, 20);
    const ema50Vals = calculateEMA(closes, 50);

    const ema20Data: LineData<UTCTimestamp>[] = [];
    const ema50Data: LineData<UTCTimestamp>[] = [];
    const volData: HistogramData<UTCTimestamp>[] = [];

    normalizedCandles.forEach((c, idx) => {
      const t = Math.floor(c.timestamp / 1000) as UTCTimestamp;
      if (ema20Vals[idx] !== null) {
        ema20Data.push({ time: t, value: ema20Vals[idx] as number });
      }
      if (ema50Vals[idx] !== null) {
        ema50Data.push({ time: t, value: ema50Vals[idx] as number });
      }
      volData.push({
        time: t,
        value: c.volume,
        color: c.close >= c.open ? 'rgba(16, 185, 129, 0.28)' : 'rgba(244, 63, 94, 0.28)',
      });
    });

    candleSeries.setData(candleData);
    ema20Series.setData(ema20Data);
    ema50Series.setData(ema50Data);
    volumeSeries.setData(volData);

    // Swing High (SH) & Swing Low (SL) markers via v5 markers plugin
    if (markersPluginRef.current) {
      if (showSwings && detectedSwings && candleData.length > 0) {
        const firstSec = candleData[0].time;
        const lastSec = candleData[candleData.length - 1].time;
        const clampTime = (tsMs: number): UTCTimestamp => {
          const sec = Math.floor((tsMs > 1e12 ? tsMs / 1000 : tsMs));
          // Find nearest candle timestamp so marker aligns cleanly on series
          let best = candleData[0].time;
          let bestDist = Math.abs(best - sec);
          for (const bar of candleData) {
            const dist = Math.abs(bar.time - sec);
            if (dist < bestDist) {
              bestDist = dist;
              best = bar.time;
            }
          }
          if (best < firstSec) return firstSec;
          if (best > lastSec) return lastSec;
          return best;
        };

        const shPrefix = detectedSwings.isHtf ? 'HTF SH' : 'SH';
        const slPrefix = detectedSwings.isHtf ? 'HTF SL' : 'SL';
        const markers: SeriesMarker<Time>[] = [
          {
            time: clampTime(detectedSwings.swingHigh.timestamp),
            position: 'aboveBar',
            color: '#f43f5e',
            shape: 'arrowDown',
            text: `${shPrefix} ${detectedSwings.swingHigh.price.toFixed(priceDecimals)}`,
          } satisfies SeriesMarker<Time>,
          {
            time: clampTime(detectedSwings.swingLow.timestamp),
            position: 'belowBar',
            color: '#10b981',
            shape: 'arrowUp',
            text: `${slPrefix} ${detectedSwings.swingLow.price.toFixed(priceDecimals)}`,
          } satisfies SeriesMarker<Time>,
        ];
        if (activeScoutForPair) {
          for (const ov of activeScoutForPair.overlays) {
            if (ov.kind === 'marker' && (ov.category === 'SWING' || ov.category === 'LIQUIDITY')) {
              markers.push({
                time: clampTime(ov.timestamp),
                position: ov.position === 'below' ? 'belowBar' : 'aboveBar',
                color: ov.color,
                shape: ov.position === 'below' ? 'arrowUp' : 'arrowDown',
                text: ov.label.slice(0, 14),
              } satisfies SeriesMarker<Time>);
            }
          }
        }
        markers.sort((a, b) => Number(a.time) - Number(b.time));
        markersPluginRef.current.setMarkers(markers);
      } else {
        markersPluginRef.current.setMarkers([]);
      }
    }

    const createdLines: Array<ReturnType<typeof candleSeries.createPriceLine>> = [];

    if (showSwings && detectedSwings) {
      createdLines.push(
        candleSeries.createPriceLine({
          price: detectedSwings.swingHigh.price,
          color: '#f43f5e',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: detectedSwings.isHtf ? 'HTF SH' : 'SH',
        }),
        candleSeries.createPriceLine({
          price: detectedSwings.swingLow.price,
          color: '#10b981',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: detectedSwings.isHtf ? 'HTF SL' : 'SL',
        })
      );
    }

    if (!activeFibComputation && fibAnchorA && !fibAnchorB) {
      createdLines.push(
        candleSeries.createPriceLine({
          price: fibAnchorA.price,
          color: '#f59e0b',
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'Fib Anchor 1',
        })
      );
    }

    if (activeScoutForPair) {
      for (const ov of activeScoutForPair.overlays) {
        if (ov.kind === 'zone') {
          createdLines.push(
            candleSeries.createPriceLine({
              price: ov.top,
              color: ov.color,
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: ov.category === 'HTF_ZONE',
              title: `${ov.label} Top`,
            }),
            candleSeries.createPriceLine({
              price: ov.bottom,
              color: ov.color,
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: ov.category === 'HTF_ZONE',
              title: `${ov.label} Base`,
            })
          );
        } else if (
          ov.kind === 'line' &&
          (ov.id === 'ov-entry' || ov.id === 'ov-sl' || ov.id === 'ov-tp' || ov.category === 'LIQUIDITY')
        ) {
          createdLines.push(
            candleSeries.createPriceLine({
              price: ov.price,
              color: ov.color,
              lineWidth: ov.category === 'LIQUIDITY' ? 1 : 2,
              lineStyle: ov.dashed ? LineStyle.Dashed : LineStyle.Solid,
              axisLabelVisible: true,
              title: ov.category === 'LIQUIDITY' ? ov.label : `Scout ${ov.label}`,
            })
          );
        }
      }
    }

    if (showTradeLevels) {
      for (const trade of activePairTrades) {
        if (Number.isFinite(trade.entryPrice) && trade.entryPrice > 0) {
          createdLines.push(
            candleSeries.createPriceLine({
              price: trade.entryPrice,
              color: '#f59e0b',
              lineWidth: 1,
              lineStyle: LineStyle.Solid,
              axisLabelVisible: true,
              title: `${trade.direction} Entry`,
            })
          );
        }
        if (Number.isFinite(trade.stopLossPrice) && trade.stopLossPrice > 0) {
          createdLines.push(
            candleSeries.createPriceLine({
              price: trade.stopLossPrice,
              color: '#f43f5e',
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: 'SL',
            })
          );
        }
        if (Number.isFinite(trade.takeProfitPrice) && trade.takeProfitPrice > 0) {
          createdLines.push(
            candleSeries.createPriceLine({
              price: trade.takeProfitPrice,
              color: '#10b981',
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: 'TP',
            })
          );
        }
      }
    }

    chartRef.current?.timeScale().fitContent();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => drawOverlayRef.current());
    } else {
      drawOverlayRef.current();
    }

    return () => {
      for (const line of createdLines) {
        try {
          candleSeries.removePriceLine(line);
        } catch {}
      }
    };
  }, [
    normalizedCandles,
    activePairTrades,
    showTradeLevels,
    showSwings,
    detectedSwings,
    activeFibComputation,
    fibAnchorA,
    fibAnchorB,
    activeScoutForPair,
    priceDecimals,
  ]);

  // Synchronized pixel-accurate shaded OB / FVG / HTF Prem-Disc / Golden OTE overlay canvas
  useEffect(() => {
    const drawOverlay = () => {
      const canvas = overlayCanvasRef.current;
      const container = containerRef.current;
      const chart = chartRef.current;
      const series = candleSeriesRef.current;
      if (!canvas || !container || !chart || !series) return;

      const width = Math.max(container.clientWidth || 640, 280);
      const height = Math.max(container.clientHeight || 460, 360);
      const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr);
      if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      if (!showZones || normalizedCandles.length === 0 || typeof series.priceToCoordinate !== 'function') {
        return;
      }

      const plotRight = Math.max(width - 68, 120);
      const plotBottom = Math.max(height - 26, 120);
      const candleSecs = normalizedCandles.map((c) => Math.floor(c.timestamp / 1000));
      const firstSec = candleSecs[0];
      const lastSec = candleSecs[candleSecs.length - 1];
      const timeScale = chart.timeScale();

      const snapTimestampToX = (tsMs: number | undefined, fallbackX: number): number => {
        if (!tsMs || typeof timeScale?.timeToCoordinate !== 'function') return fallbackX;
        const sec = Math.floor(tsMs > 1e12 ? tsMs / 1000 : tsMs);
        let best = firstSec;
        let bestDist = Math.abs(best - sec);
        for (const s of candleSecs) {
          const dist = Math.abs(s - sec);
          if (dist < bestDist) {
            bestDist = dist;
            best = s;
          }
        }
        const coord = timeScale.timeToCoordinate(best as UTCTimestamp);
        if (coord === null || !Number.isFinite(Number(coord))) return fallbackX;
        return Math.max(0, Math.min(plotRight, Number(coord)));
      };

      const fillAlpha = (hex: string, alpha: number): string => {
        const clean = hex.replace('#', '');
        if (clean.length === 6) {
          const r = parseInt(clean.slice(0, 2), 16);
          const g = parseInt(clean.slice(2, 4), 16);
          const b = parseInt(clean.slice(4, 6), 16);
          if ([r, g, b].every((n) => Number.isFinite(n))) {
            return `rgba(${r}, ${g}, ${b}, ${alpha})`;
          }
        }
        return `rgba(245, 158, 11, ${alpha})`;
      };

      // 1. HTF Premium / Discount background shading
      if (activeScoutForPair) {
        for (const ov of activeScoutForPair.overlays) {
          if (ov.kind !== 'zone' || ov.category !== 'HTF_ZONE') continue;
          const yTop = series.priceToCoordinate(ov.top);
          const yBot = series.priceToCoordinate(ov.bottom);
          if (yTop === null || yBot === null) continue;
          const topPx = Math.max(0, Math.min(Number(yTop), Number(yBot)));
          const botPx = Math.min(plotBottom, Math.max(Number(yTop), Number(yBot)));
          const hPx = botPx - topPx;
          if (hPx < 3) continue;
          ctx.fillStyle = fillAlpha(ov.color || '#f59e0b', 0.065);
          ctx.fillRect(0, topPx, plotRight, hPx);
          ctx.font = 'bold 10px ui-monospace, monospace';
          ctx.textBaseline = 'top';
          ctx.fillStyle = fillAlpha(ov.color || '#f59e0b', 0.72);
          ctx.fillText(ov.label.slice(0, 24), 8, topPx + 4);
        }
      }

      // 2. Fib Retracement Tool (0, 0.5 green, 1; thin solid lines; Don't extend; dashed grey Trendline; green fill)
      if (activeFibComputation && activeFibComputation.levels.length > 0) {
        const displayFibs = activeFibComputation.levels.filter(
          (l) =>
            Math.abs(l.ratio) < 0.001 ||
            Math.abs(l.ratio - 0.5) < 0.001 ||
            Math.abs(l.ratio - 1) < 0.001
        );
        const fibSet = displayFibs.length > 0 ? displayFibs : activeFibComputation.levels;
        const lvl0 = fibSet.find((l) => Math.abs(l.ratio) < 0.001) ?? fibSet[0];
        const lvl1 =
          fibSet.find((l) => Math.abs(l.ratio - 1) < 0.001) ?? fibSet[fibSet.length - 1];

        let ts0: number | undefined;
        let ts1: number | undefined;
        if (
          activeFibComputation.mode === 'MANUAL' &&
          fibAnchorA &&
          fibAnchorB &&
          fibAnchorA.time !== undefined &&
          fibAnchorB.time !== undefined
        ) {
          const d0ToA = lvl0 ? Math.abs(lvl0.price - fibAnchorA.price) : 0;
          const d0ToB = lvl0 ? Math.abs(lvl0.price - fibAnchorB.price) : 1;
          ts0 = (d0ToA <= d0ToB ? fibAnchorA.time : fibAnchorB.time) * 1000;
          ts1 = (d0ToA <= d0ToB ? fibAnchorB.time : fibAnchorA.time) * 1000;
        } else if (detectedSwings) {
          const d0ToHi = lvl0 ? Math.abs(lvl0.price - detectedSwings.swingHigh.price) : 0;
          const d0ToLo = lvl0 ? Math.abs(lvl0.price - detectedSwings.swingLow.price) : 1;
          ts0 = d0ToHi <= d0ToLo ? detectedSwings.swingHigh.timestamp : detectedSwings.swingLow.timestamp;
          ts1 = d0ToHi <= d0ToLo ? detectedSwings.swingLow.timestamp : detectedSwings.swingHigh.timestamp;
        }

        const rawX0 = snapTimestampToX(ts0, Math.round(plotRight * 0.72));
        const rawX1 = snapTimestampToX(ts1, Math.round(plotRight * 0.28));
        let xLeft = Math.max(8, Math.min(rawX0, rawX1));
        let xRight = Math.min(plotRight - 8, Math.max(rawX0, rawX1));
        if (xRight - xLeft < 96) {
          const mid = Math.max(60, Math.min(plotRight - 60, (xLeft + xRight) / 2));
          xLeft = Math.max(8, Math.round(mid - 70));
          xRight = Math.min(plotRight - 8, Math.round(mid + 70));
        }

        if (lvl0 && lvl1) {
          const y0Raw = series.priceToCoordinate(lvl0.price);
          const y1Raw = series.priceToCoordinate(lvl1.price);
          if (y0Raw !== null && y1Raw !== null) {
            const y0 = Math.max(0, Math.min(plotBottom, Number(y0Raw)));
            const y1 = Math.max(0, Math.min(plotBottom, Number(y1Raw)));
            const topPx = Math.min(y0, y1);
            const hPx = Math.abs(y1 - y0);
            if (hPx >= 2) {
              ctx.fillStyle = 'rgba(34, 197, 94, 0.09)';
              ctx.fillRect(xLeft, topPx, xRight - xLeft, hPx);
            }
            const trendX0 = rawX0 <= rawX1 ? xLeft : xRight;
            const trendX1 = rawX0 <= rawX1 ? xRight : xLeft;
            ctx.strokeStyle = '#94a3b8';
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(trendX0, y0);
            ctx.lineTo(trendX1, y1);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }

        for (const lvl of fibSet) {
          const yRaw = series.priceToCoordinate(lvl.price);
          if (yRaw === null) continue;
          const y = Math.round(Number(yRaw)) + 0.5;
          if (y < 2 || y > plotBottom - 2) continue;
          const isEq = Math.abs(lvl.ratio - 0.5) < 0.001;
          ctx.strokeStyle = isEq ? '#22c55e' : '#94a3b8';
          ctx.lineWidth = 1;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(xLeft, y);
          ctx.lineTo(xRight, y);
          ctx.stroke();

          const ratioLabel = isEq ? '0.5' : Math.abs(lvl.ratio) < 0.001 ? '0' : '1';
          const tag = `${ratioLabel} (${lvl.price.toFixed(priceDecimals)})`;
          ctx.font = '10px ui-monospace, monospace';
          ctx.textBaseline = 'middle';
          const tw = Math.ceil(ctx.measureText(tag).width) + 4;
          const prefLeftX = xLeft - tw - 4;
          const lx = prefLeftX >= 4 ? prefLeftX : Math.min(plotRight - tw - 4, xLeft + 4);
          ctx.fillStyle = isEq ? '#22c55e' : '#94a3b8';
          ctx.fillText(tag, lx, y);
        }
      }

      // 3. Shaded OB / FVG / iFVG / Supply-Demand structural boxes (collision-checked labels)
      if (activeScoutForPair) {
        const occupiedLabelRects: Array<{ x: number; y: number; w: number; h: number }> = [];
        const zoneBoxes = activeScoutForPair.overlays.filter(
          (ov): ov is Extract<ScoutChartOverlay, { kind: 'zone' }> =>
            ov.kind === 'zone' &&
            (ov.category === 'OB' ||
              ov.category === 'FVG' ||
              ov.category === 'IFVG' ||
              ov.category === 'SUPPLY_DEMAND')
        );

        const lastX = snapTimestampToX(lastSec * 1000, plotRight - 8);
        for (const box of zoneBoxes.slice(0, 12)) {
          const yTop = series.priceToCoordinate(box.top);
          const yBot = series.priceToCoordinate(box.bottom);
          if (yTop === null || yBot === null) continue;
          const topPx = Math.max(0, Math.min(Number(yTop), Number(yBot)));
          const botPx = Math.min(plotBottom, Math.max(Number(yTop), Number(yBot)));
          if (botPx <= 0 || topPx >= plotBottom) continue;

          const xStart = snapTimestampToX(box.startTs, 8);
          const xEnd = Math.max(xStart + 28, Math.min(plotRight, lastX + 12));
          const boxW = Math.max(18, xEnd - xStart);
          const boxH = Math.max(4, botPx - topPx);

          ctx.fillStyle = fillAlpha(box.color || '#38bdf8', box.category === 'OB' ? 0.17 : 0.14);
          ctx.fillRect(xStart, topPx, boxW, boxH);
          ctx.strokeStyle = fillAlpha(box.color || '#38bdf8', 0.72);
          ctx.lineWidth = 1;
          ctx.strokeRect(xStart, topPx, boxW, boxH);

          const tagText = box.label
            .replace(/Bullish Pivot Order Block/i, 'Bull OB')
            .replace(/Bearish Pivot Order Block/i, 'Bear OB')
            .replace(/Bullish Order Block/i, 'Bull OB')
            .replace(/Bearish Order Block/i, 'Bear OB')
            .slice(0, 22);
          ctx.font = 'bold 10px ui-monospace, monospace';
          const tw = ctx.measureText(tagText).width + 8;
          const th = 14;
          const lx = Math.max(4, Math.min(plotRight - tw - 4, xStart + 4));
          const ly = Math.max(2, Math.min(plotBottom - th - 2, topPx + 2));
          const overlaps = occupiedLabelRects.some(
            (r) => !(lx + tw + 3 < r.x || lx > r.x + r.w + 3 || ly + th + 2 < r.y || ly > r.y + r.h + 2)
          );
          if (!overlaps) {
            occupiedLabelRects.push({ x: lx, y: ly, w: tw, h: th });
            ctx.fillStyle = 'rgba(2, 6, 23, 0.84)';
            ctx.fillRect(lx, ly, tw, th);
            ctx.strokeStyle = fillAlpha(box.color || '#38bdf8', 0.65);
            ctx.strokeRect(lx, ly, tw, th);
            ctx.textBaseline = 'middle';
            ctx.fillStyle = box.color || '#e2e8f0';
            ctx.fillText(tagText, lx + 4, ly + th / 2);
          }
        }
      }
    };

    drawOverlayRef.current = drawOverlay;
    drawOverlay();
  }, [normalizedCandles, activeScoutForPair, activeFibComputation, showZones]);

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="glass-tile rounded-2xl p-3 sm:p-4 border border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <CandlestickChart className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <label htmlFor="lw-pair-select" className="sr-only">
              Select Pair
            </label>
            <select
              id="lw-pair-select"
              value={selectedPair}
              onChange={(e) => setSelectedPair(e.target.value)}
              className="bg-black/50 border border-white/15 rounded-xl px-3 py-1.5 text-white font-mono font-bold text-xs cursor-pointer focus:outline-none focus:border-amber-400/60"
            >
              {availablePairs.map((pair) => (
                <option key={pair} value={pair} className="bg-slate-900 text-white">
                  {pair}
                </option>
              ))}
            </select>
          </div>

          <div className="inline-flex items-center gap-0.5 bg-black/50 border border-white/10 rounded-xl p-0.5">
            {INTERVALS.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setIntervalValue(tf)}
                className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  interval === tf
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowEma20((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] cursor-pointer whitespace-nowrap shrink-0 ${
              showEma20
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                : 'bg-black/40 border-white/10 text-slate-400'
            }`}
          >
            EMA 20
          </button>
          <button
            type="button"
            onClick={() => setShowEma50((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] cursor-pointer whitespace-nowrap shrink-0 ${
              showEma50
                ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                : 'bg-black/40 border-white/10 text-slate-400'
            }`}
          >
            EMA 50
          </button>
          <button
            type="button"
            onClick={() => setShowVolume((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] cursor-pointer whitespace-nowrap shrink-0 ${
              showVolume
                ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                : 'bg-black/40 border-white/10 text-slate-400'
            }`}
          >
            Volume
          </button>
          <button
            type="button"
            onClick={() => setShowTradeLevels((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] cursor-pointer whitespace-nowrap shrink-0 ${
              showTradeLevels
                ? 'bg-white/10 border-white/25 text-white'
                : 'bg-black/40 border-white/10 text-slate-400'
            }`}
          >
            Entry/SL/TP
          </button>
          <button
            type="button"
            onClick={() => setShowSwings((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] cursor-pointer whitespace-nowrap shrink-0 ${
              showSwings
                ? 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                : 'bg-black/40 border-white/10 text-slate-400'
            }`}
          >
            Swings (SH/SL)
          </button>
          <button
            type="button"
            onClick={() => setShowAutoFib((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] cursor-pointer whitespace-nowrap shrink-0 ${
              showAutoFib
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                : 'bg-black/40 border-white/10 text-slate-400'
            }`}
          >
            Auto-Fib
          </button>
          <button
            type="button"
            onClick={() => setShowZones((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] cursor-pointer whitespace-nowrap shrink-0 ${
              showZones
                ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                : 'bg-black/40 border-white/10 text-slate-400'
            }`}
          >
            OB/FVG Boxes
          </button>
          <button
            type="button"
            onClick={() => {
              if (fibToolActive) {
                setFibToolActive(false);
              } else {
                setFibAnchorA(null);
                setFibAnchorB(null);
                setFibToolActive(true);
              }
            }}
            className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
              fibToolActive
                ? 'bg-amber-500 text-slate-950 font-bold border-amber-400'
                : 'bg-black/40 border-white/15 text-slate-200 hover:border-amber-400/40'
            }`}
          >
            <Ruler className="w-3 h-3" aria-hidden="true" />
            <span>Fib Tool</span>
          </button>

          {(fibAnchorA || fibAnchorB) && (
            <button
              type="button"
              onClick={() => {
                setFibAnchorA(null);
                setFibAnchorB(null);
                setFibToolActive(false);
              }}
              className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-slate-200 font-mono text-[11px] cursor-pointer"
            >
              Clear Fib
            </button>
          )}

          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            disabled={isLoading}
            className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-slate-200 font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => openCreateTradeModal()}
            className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Log Setup</span>
          </button>
        </div>
      </div>

      {/* Active Scout or Fib Tool Banner */}
      {(activeScoutForPair || fibToolActive || (fibAnchorA && fibAnchorB)) && (
        <div className="px-4 py-2 rounded-xl bg-amber-500/10 border border-amber-400/30 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
          <div className="flex flex-wrap items-center gap-2.5">
            {fibToolActive && (
              <span className="text-amber-200 font-bold">
                {fibAnchorA
                  ? `Fib Tool: Anchor 1 @ ${fibAnchorA.price.toFixed(priceDecimals)} — Click Swing Point 2 on chart`
                  : 'Fib Tool Active: Click Swing Point 1 on chart'}
              </span>
            )}
            {!fibToolActive && activeScoutForPair && (
              <span className="text-amber-200">
                <strong>Scout:</strong> {activeScoutForPair.primaryLabel} ({activeScoutForPair.direction})
              </span>
            )}
            {detectedSwings && (
              <span className="text-slate-300 tabular-nums">
                {detectedSwings.isHtf ? `${detectedSwings.htfTimeframe || 'HTF'} ` : ''}SH{' '}
                <strong className="text-rose-300">{detectedSwings.swingHigh.price.toFixed(priceDecimals)}</strong> ·{' '}
                {detectedSwings.isHtf ? `${detectedSwings.htfTimeframe || 'HTF'} ` : ''}SL{' '}
                <strong className="text-emerald-300">{detectedSwings.swingLow.price.toFixed(priceDecimals)}</strong>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {activeScoutForPair && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab('scout')}
                  className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/15 text-white text-[11px] flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                  <span>Scout</span>
                </button>
                <button
                  type="button"
                  onClick={clearScoutChartFocus}
                  aria-label="Dismiss Scout Focus"
                  className="p-0.5 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Quote Strip */}
      <div className="px-4 py-2 rounded-xl bg-black/40 border border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
        <div className="flex flex-wrap items-center gap-4 tabular-nums">
          <span className="font-bold text-white">{selectedPair}</span>
          {latestBar ? (
            <>
              <span className="text-slate-400">
                O <strong className="text-slate-200">{latestBar.open.toFixed(priceDecimals)}</strong>
              </span>
              <span className="text-slate-400">
                H <strong className="text-emerald-300">{latestBar.high.toFixed(priceDecimals)}</strong>
              </span>
              <span className="text-slate-400">
                L <strong className="text-rose-300">{latestBar.low.toFixed(priceDecimals)}</strong>
              </span>
              <span className="text-slate-400">
                C <strong className="text-white">{latestBar.close.toFixed(priceDecimals)}</strong>
              </span>
              {pctChange !== null && (
                <span className={pctChange >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                  {pctChange >= 0 ? '+' : ''}
                  {pctChange.toFixed(2)}%
                </span>
              )}
            </>
          ) : (
            <span className="text-slate-400">Awaiting OHLCV series</span>
          )}
        </div>

        <div className="text-[11px] text-slate-400 tabular-nums">
          Source: <span className="text-amber-300">{loaded.sourceLabel}</span> · {normalizedCandles.length} bars
        </div>
      </div>

      {/* Canvas Container */}
      <div className="relative glass-tile rounded-2xl border border-white/10 overflow-hidden">
        <div
          ref={containerRef}
          data-testid="lightweight-chart-canvas"
          className={`w-full h-[480px] sm:h-[560px] ${fibToolActive ? 'cursor-crosshair' : ''}`}
        />
        <canvas
          ref={overlayCanvasRef}
          data-testid="lightweight-overlay-canvas"
          className="pointer-events-none absolute inset-0 z-[2]"
        />

        {normalizedCandles.length === 0 && (
          <div className="absolute inset-0 bg-[#060911]/90 backdrop-blur-sm flex items-center justify-center p-6">
            <div className="max-w-md w-full rounded-2xl bg-slate-950/90 border border-white/15 p-5 text-center space-y-3">
              <div className="mx-auto w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300">
                <Database className="w-5 h-5" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-bold text-white">
                {isLoading ? 'Loading Candlestick Series...' : `No OHLCV Series Loaded for ${selectedPair}`}
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                {loaded.error ||
                  'Connect a market data provider in Settings or import a CSV dataset in Backtest Lab to inspect Lightweight Charts with EMA 20/50, Swing High/Low markers, and Fib Retracement levels.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => openSettingsSection('ai_keys')}
                  className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Connect Market Feed</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('backtest')}
                  className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                  <span>Import CSV in Backtest Lab</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
