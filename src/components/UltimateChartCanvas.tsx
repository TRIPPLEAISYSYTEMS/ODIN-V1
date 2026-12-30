import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { formatMicrosIso } from '../lib/time/microseconds';
import {
  Candle,
  ChartType,
  ExtendedTimeframe,
  ActiveIndicator,
  BarReplayConfig,
  DrawingObject,
  DrawingToolType,
  ObjectTreeGroup,
  CHART_TYPES_METADATA,
} from '../types/charting';
import type { ScoutChartFocus } from '../types/scout';
import {
  computeIndicators,
  computeVolumeProfile,
  computeSMCOverlays,
  computePatternOverlays,
} from '../utils/marketDataGenerator';
import {
  transformCandlesForChartType,
  toKagi,
  toPointAndFigure,
} from '../lib/marketData/chartTransforms';
import {
  resampleCandles,
  resampleTickBars,
  filterExtendedHoursCandles,
} from '../lib/marketData/resampler';
import {
  extractFormulaSymbols,
  computeFormulaCandles,
  validateSpreadExpression,
} from '../lib/marketData/formulaParser';
import {
  computeSessionVolumeProfiles,
  computeVolumeFootprint,
  computeTPOProfiles,
  computeAnchoredVWAP,
  computeFixedRangeVolumeProfile,
} from '../lib/marketData/institutionalAnalytics';
import {
  DRAWING_TOOLS_METADATA,
  createDrawingObject,
  renderDrawingsOnCanvas,
  hitTestDrawing,
  CanvasCoordHelpers,
} from '../lib/charting/drawings';
import { DrawingToolbar } from './charts/DrawingToolbar';
import { ObjectTreePanel } from './charts/ObjectTreePanel';
import { PaperTradingPanel } from './charts/PaperTradingPanel';
import { getManualCalendarEvents } from '../lib/calendar/economicCalendar';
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
  Layers,
  Pencil,
  Wallet,
  Eye,
  EyeOff,
  Clock,
  GitCompare,
  FunctionSquare,
  FastForward,
  Target,
} from 'lucide-react';
import { useOptionalTrading } from '../context/TradingContext';
import { requestMarketCandles } from '../lib/marketData/clientMarketRouter';

export interface CrosshairSyncPayload {
  sourcePaneId: string;
  xRatio: number;
  timestamp?: number;
}

export interface ViewWindowState {
  visibleCount: number;
  offsetRight: number;
}

interface UltimateChartCanvasProps {
  id: string;
  pair: string;
  timeframe: ExtendedTimeframe;
  indicators: ActiveIndicator[];
  candles?: Candle[];
  chartType?: ChartType;
  onChangeChartType?: (chartType: ChartType) => void;
  showVolumeProfile?: boolean;
  drawings?: DrawingObject[];
  onUpdateDrawings?: (drawings: DrawingObject[]) => void;
  objectGroups?: ObjectTreeGroup[];
  onUpdateObjectGroups?: (groups: ObjectTreeGroup[]) => void;
  formulaExpression?: string;
  onChangeFormulaExpression?: (expr: string) => void;
  extendedHours?: boolean;
  onToggleExtendedHours?: (enabled: boolean) => void;
  compareSymbols?: string[];
  onUpdateCompareSymbols?: (symbols: string[]) => void;
  onUpdateIndicators?: (indicators: ActiveIndicator[]) => void;
  onOpenCatalog?: () => void;
  onOpenAlerts?: (prefill?: { symbol?: string; price?: number; drawingPoints?: Array<{ timestamp: number; price: number }> }) => void;
  onOpenStrategyTester?: () => void;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
  isActivePane?: boolean;
  onFocusPane?: () => void;
  syncedCrosshair?: CrosshairSyncPayload | null;
  onCrosshairSync?: (payload: CrosshairSyncPayload | null) => void;
  syncedViewWindow?: ViewWindowState | null;
  onViewWindowSync?: (win: ViewWindowState) => void;
  scoutOverlay?: ScoutChartFocus | null;
}

function formatCandleTime(ts: number): string {
  const d = new Date(ts);
  if (isNaN(d.getTime())) return String(ts);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

function chooseBaseApiInterval(tf: ExtendedTimeframe): '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1D' {
  if (['1m', '5m', '15m', '30m', '1h', '4h', '1D'].includes(tf)) {
    return tf as '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1D';
  }
  if (tf.endsWith('s') || tf.endsWith('T')) return '1m';
  if (tf.endsWith('m')) {
    const n = parseInt(tf, 10);
    if (n >= 30) return '15m';
    if (n >= 10) return '5m';
    return '1m';
  }
  if (tf.endsWith('h')) return '1h';
  if (tf.endsWith('W') || tf.endsWith('M') || tf.endsWith('D')) return '1D';
  return '15m';
}

function normalizeFetchedBars(bars: any[]): Candle[] {
  return bars.map((b: any) => ({
    timestamp: Number(b.timestamp),
    formattedTime: b.formattedTime || formatCandleTime(Number(b.timestamp)),
    open: Number(b.open),
    high: Number(b.high),
    low: Number(b.low),
    close: Number(b.close),
    volume: Number(b.volume ?? 0),
  }));
}

const COMPARE_COLORS = ['#38bdf8', '#a855f7', '#ec4899', '#22d3ee', '#f97316'];

export const UltimateChartCanvas: React.FC<UltimateChartCanvasProps> = ({
  id,
  pair,
  timeframe,
  indicators,
  candles: suppliedCandles,
  chartType: propChartType,
  onChangeChartType,
  showVolumeProfile = true,
  drawings: propDrawings,
  onUpdateDrawings,
  objectGroups: propObjectGroups,
  onUpdateObjectGroups,
  formulaExpression: propFormula,
  onChangeFormulaExpression,
  extendedHours: propExtendedHours,
  onToggleExtendedHours,
  compareSymbols: propCompareSymbols,
  onUpdateCompareSymbols,
  onUpdateIndicators,
  onOpenCatalog,
  onOpenAlerts,
  onOpenStrategyTester,
  isMaximized,
  onToggleMaximize,
  isActivePane,
  onFocusPane,
  syncedCrosshair,
  onCrosshairSync,
  syncedViewWindow,
  onViewWindowSync,
  scoutOverlay,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tradingCtx = useOptionalTrading();
  const marketConfigKey = JSON.stringify({
    cfg: tradingCtx?.settings?.marketDataConfig || {},
    cloud: Boolean(tradingCtx?.isCloudVaultMode),
    metaTs: tradingCtx?.secretsMetadata?.marketdata?.updatedAt || '',
  });

  // Local fallbacks when uncontrolled
  const [localChartType, setLocalChartType] = useState<ChartType>(propChartType || 'Candles');
  const activeChartType = propChartType || localChartType;
  const setActiveChartType = (ct: ChartType) => {
    setLocalChartType(ct);
    onChangeChartType?.(ct);
  };

  const [localDrawings, setLocalDrawings] = useState<DrawingObject[]>(propDrawings || []);
  const activeDrawings = propDrawings ?? localDrawings;
  const setActiveDrawings = useCallback(
    (next: DrawingObject[]) => {
      setLocalDrawings(next);
      onUpdateDrawings?.(next);
    },
    [onUpdateDrawings]
  );

  const [localGroups, setLocalGroups] = useState<ObjectTreeGroup[]>(propObjectGroups || []);
  const activeGroups = propObjectGroups ?? localGroups;
  const setActiveGroups = useCallback(
    (next: ObjectTreeGroup[]) => {
      setLocalGroups(next);
      onUpdateObjectGroups?.(next);
    },
    [onUpdateObjectGroups]
  );

  const [localExtendedHours, setLocalExtendedHours] = useState<boolean>(propExtendedHours ?? true);
  const activeExtendedHours = propExtendedHours ?? localExtendedHours;
  const toggleExtendedHours = () => {
    const next = !activeExtendedHours;
    setLocalExtendedHours(next);
    onToggleExtendedHours?.(next);
  };

  const [localFormula, setLocalFormula] = useState<string>(propFormula || '');
  const activeFormula = propFormula !== undefined ? propFormula : localFormula;
  const [showFormulaInput, setShowFormulaInput] = useState(false);
  const [formulaDraft, setFormulaDraft] = useState(activeFormula);
  const [formulaError, setFormulaError] = useState<string | null>(null);

  const [localCompare, setLocalCompare] = useState<string[]>(propCompareSymbols || []);
  const activeCompareSymbols = propCompareSymbols ?? localCompare;
  const [showComparePopover, setShowComparePopover] = useState(false);
  const [compareInput, setCompareInput] = useState('');
  const [compareSeriesMap, setCompareSeriesMap] = useState<Record<string, Candle[]>>({});

  // Docked side toolbars & panels
  const [showDrawingsBar, setShowDrawingsBar] = useState(false);
  const [showObjectTree, setShowObjectTree] = useState(false);
  const [showPaperPanel, setShowPaperPanel] = useState(false);

  // Drawing interaction state
  const [activeTool, setActiveTool] = useState<DrawingToolType>('CURSOR');
  const [pendingPoints, setPendingPoints] = useState<DrawingObject['points']>([]);
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [draggingDrawing, setDraggingDrawing] = useState<{
    drawingId: string;
    pointIndex: number | 'body';
    startX: number;
    startY: number;
    originalPoints: DrawingObject['points'];
  } | null>(null);
  const [panningDrag, setPanningDrag] = useState<{
    startX: number;
    startOffsetRight: number;
  } | null>(null);
  const [textModalPrompt, setTextModalPrompt] = useState<{
    tool: DrawingToolType;
    points: DrawingObject['points'];
  } | null>(null);
  const [textDraft, setTextDraft] = useState('');

  // Data fetching state
  const [fetchedCandles, setFetchedCandles] = useState<Candle[]>([]);
  const [feedUnavailableReason, setFeedUnavailableReason] = useState<string | null>(null);
  const [isLoadingFeed, setIsLoadingFeed] = useState<boolean>(false);

  // Load real candles from /api/market/candles (or direct TwelveData CORS when backend proxy is absent)
  useEffect(() => {
    if (Array.isArray(suppliedCandles)) {
      setFeedUnavailableReason(null);
      return;
    }

    let cancelled = false;
    setIsLoadingFeed(true);
    setFeedUnavailableReason(null);
    const apiInterval = chooseBaseApiInterval(timeframe);

    const trimmedFormula = activeFormula.trim();
    if (trimmedFormula) {
      const valid = validateSpreadExpression(trimmedFormula);
      if (!valid.valid) {
        setFetchedCandles([]);
        setFeedUnavailableReason(`Invalid formula: ${valid.error}`);
        setIsLoadingFeed(false);
        return;
      }
      const symbols = extractFormulaSymbols(trimmedFormula);
      Promise.all(
        symbols.map(async (sym) => {
          const result = await requestMarketCandles(
            { symbol: sym, interval: apiInterval },
            tradingCtx?.settings
          );
          if (!result.ok) {
            throw new Error(result.error || `Market feed unavailable for ${sym}`);
          }
          return [sym, normalizeFetchedBars(result.candles)] as const;
        })
      )
        .then((entries) => {
          if (cancelled) return;
          const seriesBySymbol: Record<string, Candle[]> = {};
          for (const [sym, bars] of entries) {
            seriesBySymbol[sym] = bars;
          }
          const synthetic = computeFormulaCandles(trimmedFormula, seriesBySymbol);
          if (synthetic.length === 0) {
            setFetchedCandles([]);
            setFeedUnavailableReason('No aligned bars returned for spread expression.');
          } else {
            setFetchedCandles(synthetic);
          }
        })
        .catch((err: any) => {
          if (cancelled) return;
          setFetchedCandles([]);
          setFeedUnavailableReason(err?.message || 'Unable to compute spread series from market provider.');
        })
        .finally(() => {
          if (!cancelled) setIsLoadingFeed(false);
        });
      return () => {
        cancelled = true;
      };
    }

    requestMarketCandles({ symbol: pair, interval: apiInterval }, tradingCtx?.settings)
      .then((result) => {
        if (cancelled) return;
        if (!result.ok) {
          throw new Error(result.error || `Market data provider returned HTTP ${result.status}`);
        }
        if (result.candles.length === 0) {
          setFetchedCandles([]);
          setFeedUnavailableReason('No historical market candles returned for this symbol and timeframe.');
        } else {
          setFetchedCandles(normalizeFetchedBars(result.candles));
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
  }, [pair, timeframe, suppliedCandles, marketConfigKey, activeFormula]);

  // Fetch comparison overlay series
  useEffect(() => {
    if (activeCompareSymbols.length === 0) {
      setCompareSeriesMap({});
      return;
    }
    let cancelled = false;
    const apiInterval = chooseBaseApiInterval(timeframe);
    Promise.all(
      activeCompareSymbols.map(async (sym) => {
        try {
          const result = await requestMarketCandles(
            { symbol: sym, interval: apiInterval },
            tradingCtx?.settings
          );
          if (result.ok && result.candles.length > 0) {
            return [sym, normalizeFetchedBars(result.candles)] as const;
          }
        } catch {}
        return null;
      })
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, Candle[]> = {};
      for (const entry of entries) {
        if (entry) next[entry[0]] = entry[1];
      }
      setCompareSeriesMap(next);
    });
    return () => {
      cancelled = true;
    };
  }, [activeCompareSymbols, timeframe, marketConfigKey]);

  // Resample & extended-hours filter
  const baseCandles: Candle[] = useMemo(() => {
    const raw = Array.isArray(suppliedCandles) ? suppliedCandles : fetchedCandles;
    if (raw.length === 0) return [];
    const filtered = activeExtendedHours ? raw : filterExtendedHoursCandles(raw);
    const apiInterval = chooseBaseApiInterval(timeframe);
    type ResampledBar = {
      timestamp: number;
      open: number;
      high: number;
      low: number;
      close: number;
      volume: number;
      formattedTime?: string;
      [key: string]: any;
    };
    let out: ResampledBar[] = filtered;
    if (timeframe.endsWith('T')) {
      const ticksPerBar = Math.max(2, parseInt(timeframe, 10) || 5);
      out = resampleTickBars(filtered, ticksPerBar);
    } else if (timeframe !== apiInterval && !Array.isArray(suppliedCandles)) {
      out = resampleCandles(filtered, timeframe);
    }
    return out.map((b) => ({
      ...b,
      formattedTime: b.formattedTime || formatCandleTime(b.timestamp),
    }));
  }, [suppliedCandles, fetchedCandles, activeExtendedHours, timeframe]);

  // Chart Type Structural Transform (Heikin Ashi, Renko, Line Break, Kagi, PnF, Range)
  const transformedCandles = useMemo(() => {
    if (baseCandles.length === 0) return [];
    return transformCandlesForChartType(baseCandles, activeChartType);
  }, [baseCandles, activeChartType]);

  // Compute technical indicators (including indicator-on-indicator & Custom Scripts)
  const computedCandles = useMemo(() => {
    return computeIndicators(transformedCandles, indicators);
  }, [transformedCandles, indicators]);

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
      currentBarIndex: Math.max(0, Math.min(computedCandles.length - 1, Math.floor(computedCandles.length * 0.7))),
    }));
  }, [computedCandles.length]);

  const [viewWindow, setViewWindow] = useState<ViewWindowState>({
    visibleCount: 75,
    offsetRight: 0,
  });

  useEffect(() => {
    if (syncedViewWindow) {
      setViewWindow(syncedViewWindow);
    }
  }, [syncedViewWindow]);

  const updateViewWindow = useCallback(
    (updater: (prev: ViewWindowState) => ViewWindowState) => {
      setViewWindow((prev) => {
        const next = updater(prev);
        onViewWindowSync?.(next);
        return next;
      });
    },
    [onViewWindowSync]
  );

  const [crosshair, setCrosshair] = useState<{ x: number; y: number; candle: Candle | null } | null>(null);
  const [editingIndicator, setEditingIndicator] = useState<ActiveIndicator | null>(null);

  const activeDataset = useMemo(() => {
    if (replay.active && computedCandles.length > 0) {
      return computedCandles.slice(0, Math.min(computedCandles.length, replay.currentBarIndex + 1));
    }
    return computedCandles;
  }, [computedCandles, replay.active, replay.currentBarIndex]);

  const currentReplayCandle = activeDataset[activeDataset.length - 1];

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

  // Compute institutional overlays
  const hasVolumeProfileOverlay =
    showVolumeProfile &&
    (indicators.length === 0 || indicators.some((i) => i.visible && (i.type === 'VOLUME_PROFILE' || i.type === 'FRVP')));

  const volumeProfile = useMemo(() => {
    if (!hasVolumeProfileOverlay) return [];
    const frvpInd = indicators.find((i) => i.visible && i.type === 'FRVP');
    if (frvpInd && activeDataset.length >= 10) {
      const start = Math.max(0, activeDataset.length - Math.min(60, activeDataset.length));
      return computeFixedRangeVolumeProfile(activeDataset, start, activeDataset.length - 1, 24).buckets;
    }
    return computeVolumeProfile(activeDataset, 24);
  }, [activeDataset, hasVolumeProfileOverlay, indicators]);

  const sessionProfiles = useMemo(() => {
    const enabled = activeChartType === 'Session Volume Profile' || indicators.some((i) => i.visible && i.type === 'SESSION_VP');
    if (!enabled) return [];
    return computeSessionVolumeProfiles(activeDataset, 18);
  }, [activeDataset, activeChartType, indicators]);

  const tpoProfiles = useMemo(() => {
    if (activeChartType !== 'TPO') return [];
    return computeTPOProfiles(activeDataset);
  }, [activeDataset, activeChartType]);

  const footprintBars = useMemo(() => {
    if (activeChartType !== 'Volume Footprint') return [];
    return computeVolumeFootprint(activeDataset, 6);
  }, [activeDataset, activeChartType]);

  const smcOverlays = useMemo(() => {
    return computeSMCOverlays(activeDataset, indicators);
  }, [activeDataset, indicators]);

  const patternOverlays = useMemo(() => {
    return computePatternOverlays(activeDataset, indicators);
  }, [activeDataset, indicators]);

  // Auto-zoom chart viewport around Scout alert setup window when loaded
  const lastFocusedScoutIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!scoutOverlay || activeDataset.length < 10) return;
    if (lastFocusedScoutIdRef.current === scoutOverlay.alertId) return;
    lastFocusedScoutIdRef.current = scoutOverlay.alertId;
    const startIdx = activeDataset.findIndex((b) => b.timestamp >= scoutOverlay.windowStartTs);
    const resolvedStart = startIdx >= 0 ? startIdx : Math.max(0, activeDataset.length - 60);
    const desiredCount = Math.min(activeDataset.length, Math.max(30, activeDataset.length - resolvedStart + 8));
    setViewWindow({
      visibleCount: Math.min(200, desiredCount),
      offsetRight: 0,
    });
  }, [scoutOverlay, activeDataset]);

  // Helper to get coordinate geometry for both rendering and mouse interaction
  const getCoordHelpers = useCallback(
    (width: number, height: number): CanvasCoordHelpers | null => {
      if (activeDataset.length === 0) return null;
      const visibleCount = Math.min(viewWindow.visibleCount, activeDataset.length);
      const maxOffset = Math.max(0, activeDataset.length - visibleCount);
      const safeOffset = Math.min(viewWindow.offsetRight, maxOffset);
      const endIndex = activeDataset.length - 1 - safeOffset;
      const startIndex = Math.max(0, endIndex - visibleCount + 1);
      const visibleCandles = activeDataset.slice(startIndex, endIndex + 1);
      if (visibleCandles.length === 0) return null;

      let minPrice = Infinity;
      let maxPrice = -Infinity;
      visibleCandles.forEach((c) => {
        if (c.low < minPrice) minPrice = c.low;
        if (c.high > maxPrice) maxPrice = c.high;
      });
      const priceRange = maxPrice - minPrice || 1;
      const hasSubPane = indicators.some((i) => i.visible && i.isSubPane);
      const chartHeight = hasSubPane ? height * 0.68 : height - 26;
      const paddingRight = 68;
      const plotWidth = Math.max(60, width - paddingRight);
      const candleWidth = plotWidth / visibleCandles.length;

      const getY = (price: number) =>
        chartHeight - ((price - minPrice) / priceRange) * (chartHeight - 30) - 15;
      const getPriceFromY = (y: number) =>
        minPrice + ((chartHeight - 15 - y) / Math.max(1, chartHeight - 30)) * priceRange;

      const findIndexByTimestamp = (ts: number): number => {
        let bestIdx = 0;
        let bestDiff = Infinity;
        for (let i = 0; i < activeDataset.length; i++) {
          const diff = Math.abs(activeDataset[i].timestamp - ts);
          if (diff < bestDiff) {
            bestDiff = diff;
            bestIdx = i;
          }
        }
        return bestIdx;
      };

      const getXForTimestamp = (ts: number, fallbackIdx?: number): number => {
        const idx = fallbackIdx !== undefined ? fallbackIdx : findIndexByTimestamp(ts);
        return (idx - startIndex) * candleWidth + candleWidth / 2;
      };

      return {
        width,
        plotWidth,
        chartHeight,
        startIndex,
        endIndex,
        candleWidth,
        visibleCandles,
        allCandles: activeDataset,
        getY,
        getPriceFromY,
        getXForTimestamp,
        findIndexByTimestamp,
      };
    },
    [activeDataset, viewWindow, indicators]
  );

  // Canvas High-Performance Renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    canvas.width = Math.max(1, rect.width * dpr);
    canvas.height = Math.max(1, rect.height * dpr);
    ctx.setTransform?.(dpr, 0, 0, dpr, 0, 0);

    const width = rect.width;
    const height = rect.height;
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, width, height);

    const helpers = getCoordHelpers(width, height);
    if (!helpers) return;

    const { plotWidth, chartHeight, startIndex, endIndex, candleWidth, visibleCandles, getY } = helpers;
    const hasSubPane = indicators.some((i) => i.visible && i.isSubPane);
    const subPaneHeight = hasSubPane ? height * 0.25 : 0;

    let minPrice = Infinity;
    let maxPrice = -Infinity;
    visibleCandles.forEach((c) => {
      if (c.low < minPrice) minPrice = c.low;
      if (c.high > maxPrice) maxPrice = c.high;
    });
    const priceRange = maxPrice - minPrice || 1;

    // Grid Lines & Price Scale
    ctx.strokeStyle = '#162032';
    ctx.lineWidth = 1;
    const gridSteps = 6;
    for (let i = 0; i <= gridSteps; i++) {
      const p = minPrice + (priceRange / gridSteps) * i;
      const y = getY(p);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(plotWidth, y);
      ctx.stroke();

      ctx.fillStyle = '#64748b';
      ctx.font = '10px monospace';
      ctx.fillText(p.toFixed(p > 100 ? 2 : 5), plotWidth + 6, y + 3);
    }

    // Volume Profile (VPVR / FRVP)
    if (hasVolumeProfileOverlay && volumeProfile.length > 0) {
      let maxVol = 1;
      volumeProfile.forEach((b) => {
        if (b.totalVolume > maxVol) maxVol = b.totalVolume;
      });
      const maxHistoWidth = 105;
      volumeProfile.forEach((b) => {
        const yTop = getY(b.priceMax);
        const yBot = getY(b.priceMin);
        const barH = Math.max(2, Math.abs(yBot - yTop));
        const barW = (b.totalVolume / maxVol) * maxHistoWidth;
        ctx.fillStyle = b.isPOC ? 'rgba(245, 158, 11, 0.45)' : 'rgba(59, 130, 246, 0.22)';
        ctx.fillRect(plotWidth - barW, yTop, barW, barH);
        if (b.isPOC) {
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(0, yTop + barH / 2);
          ctx.lineTo(plotWidth, yTop + barH / 2);
          ctx.stroke();
          ctx.fillStyle = '#f59e0b';
          ctx.font = 'bold 9px monospace';
          ctx.fillText('POC', plotWidth - 32, yTop + 3);
        }
      });
    }

    // Session Volume Profile overlays
    if (sessionProfiles.length > 0) {
      sessionProfiles.forEach((sp) => {
        if (sp.endIndex < startIndex || sp.startIndex > endIndex) return;
        const xLeft = Math.max(0, (sp.startIndex - startIndex) * candleWidth);
        const xRight = Math.min(plotWidth, (sp.endIndex - startIndex + 1) * candleWidth);
        const maxSessionVol = Math.max(1, ...sp.buckets.map((b) => b.totalVolume));
        const maxW = Math.min(48, Math.max(14, (xRight - xLeft) * 0.45));

        sp.buckets.forEach((b) => {
          const yTop = getY(b.priceMax);
          const yBot = getY(b.priceMin);
          const barH = Math.max(1.5, Math.abs(yBot - yTop));
          const w = (b.totalVolume / maxSessionVol) * maxW;
          ctx.fillStyle = b.isPOC ? 'rgba(245, 158, 11, 0.55)' : 'rgba(56, 189, 248, 0.28)';
          ctx.fillRect(xLeft, Math.min(yTop, yBot), w, barH);
        });

        // VAH / VAL dashed lines
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
        ctx.setLineDash?.([3, 3]);
        ctx.beginPath();
        ctx.moveTo(xLeft, getY(sp.vahPrice));
        ctx.lineTo(xRight, getY(sp.vahPrice));
        ctx.moveTo(xLeft, getY(sp.valPrice));
        ctx.lineTo(xRight, getY(sp.valPrice));
        ctx.stroke();
        ctx.setLineDash([]);
      });
    }

    // TPO Market Profile overlays
    if (tpoProfiles.length > 0) {
      tpoProfiles.forEach((tp) => {
        if (tp.endIndex < startIndex || tp.startIndex > endIndex) return;
        const xLeft = Math.max(0, (tp.startIndex - startIndex) * candleWidth);
        const xRight = Math.min(plotWidth, (tp.endIndex - startIndex + 1) * candleWidth);
        ctx.fillStyle = 'rgba(168, 85, 247, 0.14)';
        const yVah = getY(tp.vahPrice);
        const yVal = getY(tp.valPrice);
        ctx.fillRect(xLeft, Math.min(yVah, yVal), xRight - xLeft, Math.max(2, Math.abs(yVal - yVah)));

        ctx.font = 'bold 8px monospace';
        tp.levels.forEach((row) => {
          if (!row.letters) return;
          const ry = getY(row.priceMid);
          ctx.fillStyle = row.isPOC ? '#f59e0b' : 'rgba(192, 132, 252, 0.85)';
          ctx.fillText(row.letters.slice(0, 6), xLeft + 2, ry + 3);
        });

        // Initial Balance vertical bracket
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(xLeft + 1, getY(tp.ibHigh));
        ctx.lineTo(xLeft + 1, getY(tp.ibLow));
        ctx.stroke();
      });
    }

    // Draw SMC Fair Value Gaps (FVG)
    smcOverlays.fvgs.forEach((fvg) => {
      if (fvg.endIndex < startIndex || fvg.startIndex > endIndex) return;
      const relStart = Math.max(0, fvg.startIndex - startIndex);
      const xStart = relStart * candleWidth;
      const boxW = plotWidth - xStart;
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
      const boxW = plotWidth - xStart;
      const yTop = getY(ob.top);
      const yBot = getY(ob.bottom);
      ctx.strokeStyle = ob.type === 'BULLISH' ? '#3b82f6' : '#f97316';
      ctx.fillStyle = ob.type === 'BULLISH' ? 'rgba(59, 130, 246, 0.14)' : 'rgba(249, 115, 22, 0.14)';
      const boxH = Math.max(2, Math.abs(yBot - yTop));
      ctx.fillRect(xStart, Math.min(yTop, yBot), boxW, boxH);
      ctx.strokeRect(xStart, Math.min(yTop, yBot), boxW, boxH);
    });

    // Chart Type Series Renderer (all 21 modes)
    const maxVisibleVol = Math.max(1, ...visibleCandles.map((c) => c.volume || 1));

    if (activeChartType === 'Line' || activeChartType === 'Line with Markers' || activeChartType === 'Step Line') {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      visibleCandles.forEach((c, idx) => {
        const x = idx * candleWidth + candleWidth / 2;
        const y = getY(c.close);
        if (idx === 0) ctx.moveTo(x, y);
        else if (activeChartType === 'Step Line') {
          const prevX = (idx - 1) * candleWidth + candleWidth / 2;
          const prevY = getY(visibleCandles[idx - 1].close);
          ctx.lineTo(x, prevY);
          ctx.lineTo(x, y);
          void prevX;
        } else {
          ctx.lineTo(x, y);
        }
      });
      ctx.stroke();

      if (activeChartType === 'Line with Markers') {
        visibleCandles.forEach((c, idx) => {
          const x = idx * candleWidth + candleWidth / 2;
          const y = getY(c.close);
          ctx.fillStyle = '#fbbf24';
          ctx.beginPath();
          ctx.arc(x, y, 2.8, 0, Math.PI * 2);
          ctx.fill();
        });
      }
    } else if (activeChartType === 'Area') {
      const grad = ctx.createLinearGradient(0, 0, 0, chartHeight);
      grad.addColorStop(0, 'rgba(245, 158, 11, 0.35)');
      grad.addColorStop(1, 'rgba(245, 158, 11, 0.02)');
      ctx.beginPath();
      visibleCandles.forEach((c, idx) => {
        const x = idx * candleWidth + candleWidth / 2;
        const y = getY(c.close);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      const lastX = (visibleCandles.length - 1) * candleWidth + candleWidth / 2;
      ctx.lineTo(lastX, chartHeight);
      ctx.lineTo(candleWidth / 2, chartHeight);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      visibleCandles.forEach((c, idx) => {
        const x = idx * candleWidth + candleWidth / 2;
        const y = getY(c.close);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    } else if (activeChartType === 'HLC Area') {
      ctx.beginPath();
      visibleCandles.forEach((c, idx) => {
        const x = idx * candleWidth + candleWidth / 2;
        if (idx === 0) ctx.moveTo(x, getY(c.high));
        else ctx.lineTo(x, getY(c.high));
      });
      for (let idx = visibleCandles.length - 1; idx >= 0; idx--) {
        const x = idx * candleWidth + candleWidth / 2;
        ctx.lineTo(x, getY(visibleCandles[idx].low));
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.fill();

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      visibleCandles.forEach((c, idx) => {
        const x = idx * candleWidth + candleWidth / 2;
        if (idx === 0) ctx.moveTo(x, getY(c.close));
        else ctx.lineTo(x, getY(c.close));
      });
      ctx.stroke();
    } else if (activeChartType === 'Baseline') {
      const baseLevel = (visibleCandles[0].close + (maxPrice + minPrice) / 2) / 2;
      const baseY = getY(baseLevel);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.6)';
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(0, baseY);
      ctx.lineTo(plotWidth, baseY);
      ctx.stroke();
      ctx.setLineDash([]);

      for (let i = 1; i < visibleCandles.length; i++) {
        const x1 = (i - 1) * candleWidth + candleWidth / 2;
        const x2 = i * candleWidth + candleWidth / 2;
        const y1 = getY(visibleCandles[i - 1].close);
        const y2 = getY(visibleCandles[i].close);
        const above = visibleCandles[i].close >= baseLevel;
        ctx.strokeStyle = above ? '#10b981' : '#f43f5e';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    } else if (activeChartType === 'Columns') {
      visibleCandles.forEach((c, idx) => {
        const x = idx * candleWidth + candleWidth * 0.15;
        const yClose = getY(c.close);
        const colW = Math.max(2, candleWidth * 0.7);
        ctx.fillStyle = c.close >= c.open ? 'rgba(16, 185, 129, 0.65)' : 'rgba(244, 63, 94, 0.65)';
        ctx.fillRect(x, yClose, colW, Math.max(2, chartHeight - yClose));
      });
    } else if (activeChartType === 'Bars') {
      visibleCandles.forEach((c, idx) => {
        const x = idx * candleWidth + candleWidth / 2;
        const tick = Math.max(2, candleWidth * 0.35);
        const color = c.close >= c.open ? '#10b981' : '#f43f5e';
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x, getY(c.high));
        ctx.lineTo(x, getY(c.low));
        ctx.moveTo(x - tick, getY(c.open));
        ctx.lineTo(x, getY(c.open));
        ctx.moveTo(x, getY(c.close));
        ctx.lineTo(x + tick, getY(c.close));
        ctx.stroke();
      });
    } else if (activeChartType === 'High-Low') {
      visibleCandles.forEach((c, idx) => {
        const x = idx * candleWidth + candleWidth * 0.25;
        const yHigh = getY(c.high);
        const yLow = getY(c.low);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.7)';
        ctx.fillRect(x, yHigh, Math.max(2, candleWidth * 0.5), Math.max(2, yLow - yHigh));
      });
    } else if (activeChartType === 'Kagi') {
      const kagiLines = toKagi(baseCandles);
      kagiLines.forEach((seg, idx) => {
        const x1 = idx * (plotWidth / Math.max(1, kagiLines.length));
        const x2 = (idx + 1) * (plotWidth / Math.max(1, kagiLines.length));
        ctx.strokeStyle = seg.yang ? '#10b981' : '#f43f5e';
        ctx.lineWidth = seg.yang ? 2.8 : 1.3;
        ctx.beginPath();
        ctx.moveTo(x1, getY(seg.startPrice));
        ctx.lineTo(x1, getY(seg.endPrice));
        ctx.lineTo(x2, getY(seg.endPrice));
        ctx.stroke();
      });
    } else if (activeChartType === 'Point & Figure') {
      const pnfCols = toPointAndFigure(baseCandles);
      const colW = plotWidth / Math.max(1, pnfCols.length);
      ctx.font = 'bold 10px monospace';
      pnfCols.forEach((col, cIdx) => {
        const x = cIdx * colW + colW / 2;
        ctx.fillStyle = col.kind === 'X' ? '#10b981' : '#f43f5e';
        const boxes = Math.max(1, Math.round(Math.abs(col.endPrice - col.startPrice) / Math.max(0.0001, (maxPrice - minPrice) / 25)));
        for (let b = 0; b < Math.min(18, boxes); b++) {
          const ratio = boxes > 1 ? b / (boxes - 1) : 0;
          const p = col.startPrice + (col.endPrice - col.startPrice) * ratio;
          ctx.fillText(col.kind, x - 3, getY(p));
        }
      });
    } else {
      // Standard & structural candlesticks: Candles, Hollow Candles, Volume Candles, Heikin Ashi, Renko, Line Break, Range, Session Volume Profile, Volume Footprint, TPO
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

        const volFactor =
          activeChartType === 'Volume Candles'
            ? 0.35 + 0.55 * ((c.volume || 0) / maxVisibleVol)
            : 0.76;
        const bodyW = Math.max(2, candleWidth * volFactor);
        const bodyTop = Math.min(yOpen, yClose);
        const bodyHeight = Math.max(2, Math.abs(yOpen - yClose));

        if (activeChartType === 'Hollow Candles' && isBullish) {
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.4;
          ctx.strokeRect(x - bodyW / 2, bodyTop, bodyW, bodyHeight);
        } else {
          ctx.fillStyle = color;
          ctx.fillRect(x - bodyW / 2, bodyTop, bodyW, bodyHeight);
        }

        // Volume Footprint bid/ask cell overlay when zoomed in
        if (activeChartType === 'Volume Footprint' && candleWidth >= 14) {
          const fp = footprintBars[startIndex + idx];
          if (fp) {
            ctx.font = '8px monospace';
            fp.levels.forEach((row) => {
              const ry = getY(row.price);
              if (row.isImbalanceBuy) {
                ctx.fillStyle = 'rgba(16, 185, 129, 0.35)';
                ctx.fillRect(x + 1, ry - 4, candleWidth * 0.42, 8);
              } else if (row.isImbalanceSell) {
                ctx.fillStyle = 'rgba(244, 63, 94, 0.35)';
                ctx.fillRect(x - candleWidth * 0.42, ry - 4, candleWidth * 0.42, 8);
              }
              ctx.fillStyle = '#cbd5e1';
              ctx.fillText(`${Math.round(row.buyVolume)}|${Math.round(row.sellVolume)}`, x - candleWidth * 0.4, ry + 2);
            });
          }
        }
      });
    }

    // Comparison Symbols Overlays (normalized to start price scale)
    Object.entries(compareSeriesMap).forEach(([sym, series], sIdx) => {
      if (series.length < 2 || visibleCandles.length < 2) return;
      const baseMain = visibleCandles[0].close || 1;
      const sliced = series.slice(-visibleCandles.length);
      const baseCmp = sliced[0]?.close || 1;
      ctx.strokeStyle = COMPARE_COLORS[sIdx % COMPARE_COLORS.length];
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      sliced.forEach((bar, idx) => {
        const mappedPrice = baseMain * (bar.close / baseCmp);
        const x = idx * candleWidth + candleWidth / 2;
        const y = getY(mappedPrice);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.fillStyle = COMPARE_COLORS[sIdx % COMPARE_COLORS.length];
      ctx.font = 'bold 9px monospace';
      ctx.fillText(sym, 8, 16 + sIdx * 12);
    });

    // Helper for drawing line indicators cleanly
    const drawOverlayLine = (fieldKey: string, color: string, lineWidth = 1.6, dashed = false) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      if (dashed) ctx.setLineDash([4, 3]);
      ctx.beginPath();
      let started = false;
      visibleCandles.forEach((c, idx) => {
        const val = c[fieldKey];
        if (typeof val === 'number' && Number.isFinite(val)) {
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
      ctx.setLineDash([]);
    };

    // Draw Overlay Technical Indicators
    indicators.forEach((ind) => {
      if (!ind.visible || ind.isSubPane) return;
      const color = ind.color || '#f59e0b';
      const lw = ind.params.lineWidth || 1.7;

      if (
        ind.type === 'SMA' ||
        ind.type === 'EMA' ||
        ind.type === 'WMA' ||
        ind.type === 'VWAP' ||
        ind.type === 'ANCHORED_VWAP' ||
        ind.type === 'SUPERTREND' ||
        ind.type === 'CUSTOM_SCRIPT'
      ) {
        drawOverlayLine(`${ind.type}_${ind.id}`, color, lw);
      } else if (ind.type === 'BB') {
        drawOverlayLine(`BB_UPPER_${ind.id}`, color, 1.2);
        drawOverlayLine(`BB_MIDDLE_${ind.id}`, color, 1, true);
        drawOverlayLine(`BB_LOWER_${ind.id}`, color, 1.2);
      } else if (ind.type === 'DONCHIAN' || ind.type === 'KELTNER') {
        const prefix = ind.type;
        drawOverlayLine(`${prefix}_UPPER_${ind.id}`, color, 1.2);
        drawOverlayLine(`${prefix}_MID_${ind.id}`, color, 1, true);
        drawOverlayLine(`${prefix}_LOWER_${ind.id}`, color, 1.2);
      } else if (ind.type === 'ICHIMOKU') {
        drawOverlayLine(`ICHI_TENKAN_${ind.id}`, '#38bdf8', 1.4);
        drawOverlayLine(`ICHI_KIJUN_${ind.id}`, '#f43f5e', 1.4);
        drawOverlayLine(`ICHI_SA_${ind.id}`, 'rgba(16, 185, 129, 0.75)', 1, true);
        drawOverlayLine(`ICHI_SB_${ind.id}`, 'rgba(244, 63, 94, 0.75)', 1, true);
      } else if (ind.type === 'PSAR') {
        ctx.fillStyle = color;
        visibleCandles.forEach((c, idx) => {
          const val = c[`PSAR_${ind.id}`];
          if (typeof val === 'number') {
            const x = idx * candleWidth + candleWidth / 2;
            const y = getY(val);
            ctx.beginPath();
            ctx.arc(x, y, 2, 0, Math.PI * 2);
            ctx.fill();
          }
        });
      } else if (ind.type === 'PIVOTS') {
        drawOverlayLine(`PIVOT_PP_${ind.id}`, '#f59e0b', 1.2);
        drawOverlayLine(`PIVOT_R1_${ind.id}`, '#10b981', 1, true);
        drawOverlayLine(`PIVOT_S1_${ind.id}`, '#f43f5e', 1, true);
      }
    });

    // Draw Anchored VWAPs created as drawing objects
    activeDrawings
      .filter((d) => d.visible && d.tool === 'ANCHORED_VWAP' && d.points[0])
      .forEach((d) => {
        const avwap = computeAnchoredVWAP(activeDataset, d.points[0].timestamp);
        ctx.strokeStyle = d.color;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        let started = false;
        visibleCandles.forEach((_, idx) => {
          const val = avwap[startIndex + idx];
          if (val !== null && val !== undefined) {
            const x = idx * candleWidth + candleWidth / 2;
            const y = getY(val);
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else ctx.lineTo(x, y);
          }
        });
        ctx.stroke();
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

    // Draw Automated Chart Patterns & Candlestick Patterns
    patternOverlays.chartPatterns.forEach((cp) => {
      if (cp.points.length === 0) return;
      const minPatIdx = Math.min(...cp.points.map((p) => p.index));
      const maxPatIdx = Math.max(...cp.points.map((p) => p.index));
      if (maxPatIdx < startIndex || minPatIdx > endIndex) return;
      const patColor = cp.direction === 'BULLISH' ? '#10b981' : cp.direction === 'BEARISH' ? '#f43f5e' : '#38bdf8';
      ctx.strokeStyle = patColor;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 3]);
      ctx.beginPath();
      cp.points.forEach((pt, idx) => {
        const x = (pt.index - startIndex) * candleWidth + candleWidth / 2;
        const y = getY(pt.price);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      const lastPt = cp.points[cp.points.length - 1];
      if (lastPt) {
        const lx = (lastPt.index - startIndex) * candleWidth + candleWidth / 2;
        const ly = getY(lastPt.price);
        ctx.fillStyle = patColor;
        ctx.font = 'bold 9px monospace';
        ctx.fillText(`${cp.name} (${Math.round(cp.confidence)}%)`, Math.max(4, lx - 40), ly - 8);
      }
    });

    patternOverlays.candlePatterns.forEach((cp) => {
      const relIdx = cp.index - startIndex;
      if (relIdx < 0 || relIdx >= visibleCandles.length) return;
      const c = visibleCandles[relIdx];
      const x = relIdx * candleWidth + candleWidth / 2;
      const y = cp.direction === 'BULLISH' ? getY(c.low) + 12 : getY(c.high) - 6;
      ctx.fillStyle = cp.direction === 'BULLISH' ? '#34d399' : cp.direction === 'BEARISH' ? '#fb7185' : '#cbd5e1';
      ctx.font = 'bold 8px monospace';
      ctx.fillText(cp.name.slice(0, 12), Math.max(2, x - 14), y);
    });

    // Draw Smart Drawings (and in-progress preview points)
    renderDrawingsOnCanvas(ctx, activeDrawings, helpers, selectedDrawingId);
    if (pendingPoints.length > 0) {
      ctx.fillStyle = '#fbbf24';
      pendingPoints.forEach((pt) => {
        const x = helpers.getXForTimestamp(pt.timestamp, pt.index);
        const y = getY(pt.price);
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // Draw Scout Agent Setup Overlay (HTF Zones, HTF Fibs, Shaded OB/FVG Boxes, Liquidity Lines, HH/HL/LH/LL Markers)
    if (scoutOverlay && scoutOverlay.overlays.length > 0) {
      ctx.save();
      for (const ov of scoutOverlay.overlays) {
        if (ov.kind === 'zone') {
          const isHtfZone = ov.category === 'HTF_ZONE';
          const x1 = isHtfZone ? 0 : Math.max(0, helpers.getXForTimestamp(ov.startTs));
          const x2 = plotWidth;
          const yTop = getY(ov.top);
          const yBot = getY(ov.bottom);
          const rectH = Math.max(4, Math.abs(yBot - yTop));
          const rectY = Math.min(yTop, yBot);
          ctx.globalAlpha = isHtfZone ? 0.08 : 0.22;
          ctx.fillStyle = ov.color;
          ctx.fillRect(x1, rectY, Math.max(20, x2 - x1), rectH);
          ctx.globalAlpha = isHtfZone ? 0.45 : 0.88;
          ctx.strokeStyle = ov.color;
          ctx.lineWidth = isHtfZone ? 1 : 1.25;
          if (isHtfZone) ctx.setLineDash([4, 4]);
          else ctx.setLineDash([]);
          ctx.strokeRect(x1, rectY, Math.max(20, x2 - x1), rectH);
          ctx.setLineDash([]);
          ctx.globalAlpha = 0.95;
          ctx.font = 'bold 9px monospace';
          const pillW = Math.min(plotWidth - x1 - 10, ov.label.length * 5.8 + 10);
          ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
          ctx.fillRect(x1 + 4, Math.max(2, rectY + 2), pillW, 13);
          ctx.fillStyle = ov.color;
          ctx.fillText(ov.label, x1 + 9, Math.max(11, rectY + 11));
        } else if (ov.kind === 'fib') {
          const displayFibs = ov.levels.filter(
            (l) =>
              Math.abs(l.ratio) < 0.001 ||
              Math.abs(l.ratio - 0.5) < 0.001 ||
              Math.abs(l.ratio - 1) < 0.001
          );
          const fibSet = displayFibs.length > 0 ? displayFibs : ov.levels;
          const lvl0 = fibSet.find((l) => Math.abs(l.ratio) < 0.001) ?? fibSet[0];
          const lvl1 = fibSet.find((l) => Math.abs(l.ratio - 1) < 0.001) ?? fibSet[fibSet.length - 1];
          const xLeft = Math.max(8, Math.round(plotWidth * 0.2));
          const xRight = Math.max(xLeft + 90, Math.round(plotWidth * 0.85));

          if (lvl0 && lvl1) {
            const y0 = getY(lvl0.price);
            const y1 = getY(lvl1.price);
            ctx.globalAlpha = 0.09;
            ctx.fillStyle = '#22c55e';
            ctx.fillRect(xLeft, Math.min(y0, y1), xRight - xLeft, Math.abs(y1 - y0));

            ctx.globalAlpha = 0.85;
            ctx.strokeStyle = '#94a3b8';
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(xLeft, y1);
            ctx.lineTo(xRight, y0);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          for (const lvl of fibSet) {
            const y = getY(lvl.price);
            if (y < 0 || y > chartHeight) continue;
            const isEq = Math.abs(lvl.ratio - 0.5) < 0.001;
            ctx.globalAlpha = 0.9;
            ctx.strokeStyle = isEq ? '#22c55e' : '#94a3b8';
            ctx.lineWidth = 1;
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.moveTo(xLeft, y);
            ctx.lineTo(xRight, y);
            ctx.stroke();
            ctx.globalAlpha = 0.95;
            ctx.fillStyle = isEq ? '#22c55e' : '#94a3b8';
            ctx.font = 'bold 9px monospace';
            const ratioLabel = isEq ? '0.5' : Math.abs(lvl.ratio) < 0.001 ? '0' : '1';
            const fibText = `${ratioLabel} (${lvl.price})`;
            ctx.fillText(fibText, Math.max(6, xLeft + 4), Math.max(10, y - 3));
          }
        } else if (ov.kind === 'line') {
          const y = getY(ov.price);
          if (y < 0 || y > chartHeight) continue;
          const x1 = ov.startTs ? Math.max(0, helpers.getXForTimestamp(ov.startTs)) : 0;
          ctx.globalAlpha = 0.9;
          ctx.strokeStyle = ov.color;
          ctx.lineWidth = 1.25;
          if (ov.dashed) ctx.setLineDash([5, 4]);
          else ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(x1, y);
          ctx.lineTo(plotWidth, y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = ov.color;
          ctx.font = 'bold 9px monospace';
          ctx.fillText(ov.label, Math.max(6, plotWidth - Math.min(200, ov.label.length * 6.2 + 8)), Math.max(10, y - 4));
        } else if (ov.kind === 'marker') {
          const x = helpers.getXForTimestamp(ov.timestamp);
          if (x < 0 || x > plotWidth) continue;
          const baseY = getY(ov.price);
          const isSwingTag = ov.category === 'SWING';
          const y = baseY + (ov.position === 'below' ? (isSwingTag ? 18 : 14) : isSwingTag ? -10 : -10);
          ctx.globalAlpha = 0.95;
          ctx.fillStyle = ov.color;
          ctx.beginPath();
          ctx.arc(x, baseY, isSwingTag ? 3 : 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.font = 'bold 9px monospace';
          if (isSwingTag) {
            const tw = ov.label.length * 6 + 8;
            const bx = Math.max(2, Math.min(plotWidth - tw - 2, x - tw / 2));
            ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
            ctx.fillRect(bx, y - 9, tw, 12);
            ctx.strokeStyle = ov.color;
            ctx.lineWidth = 0.9;
            ctx.strokeRect(bx, y - 9, tw, 12);
            ctx.fillStyle = ov.color;
            ctx.fillText(ov.label.slice(0, 22), bx + 4, y);
          } else {
            ctx.fillText(ov.label.slice(0, 22), Math.max(4, Math.min(plotWidth - 110, x - 18)), y);
          }
        }
      }
      ctx.restore();
    }

    // Draw Sub-Panes (RSI, MACD, STOCH, ATR, ADX, CCI, OBV, MFI, Sub-pane Custom Script)
    if (hasSubPane) {
      const subTop = chartHeight + 10;
      ctx.fillStyle = '#0b0f17';
      ctx.fillRect(0, subTop, plotWidth, subPaneHeight);
      ctx.strokeStyle = '#1e293b';
      ctx.strokeRect(0, subTop, plotWidth, subPaneHeight);

      const activeSubInds = indicators.filter((i) => i.visible && i.isSubPane);

      const drawNormalizedSub = (fieldKey: string, color: string, fixedMin?: number, fixedMax?: number) => {
        let lo = fixedMin ?? Infinity;
        let hi = fixedMax ?? -Infinity;
        if (fixedMin === undefined || fixedMax === undefined) {
          visibleCandles.forEach((c) => {
            const v = c[fieldKey];
            if (typeof v === 'number' && Number.isFinite(v)) {
              if (v < lo) lo = v;
              if (v > hi) hi = v;
            }
          });
        }
        const range = hi - lo || 1;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        let started = false;
        visibleCandles.forEach((c, idx) => {
          const val = c[fieldKey];
          if (typeof val === 'number' && Number.isFinite(val)) {
            const x = idx * candleWidth + candleWidth / 2;
            const y = subTop + subPaneHeight - ((val - lo) / range) * (subPaneHeight - 8) - 4;
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              ctx.lineTo(x, y);
            }
          }
        });
        ctx.stroke();
      };

      activeSubInds.forEach((ind, idx) => {
        if (ind.type === 'RSI') {
          const y70 = subTop + subPaneHeight * 0.3;
          const y30 = subTop + subPaneHeight * 0.7;
          ctx.strokeStyle = 'rgba(236, 72, 153, 0.3)';
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(0, y70);
          ctx.lineTo(plotWidth, y70);
          ctx.moveTo(0, y30);
          ctx.lineTo(plotWidth, y30);
          ctx.stroke();
          ctx.setLineDash([]);
          drawNormalizedSub(`RSI_${ind.id}`, ind.color || '#ec4899', 0, 100);
        } else if (ind.type === 'MACD') {
          const lineF = `MACD_LINE_${ind.id}`;
          const sigF = `MACD_SIGNAL_${ind.id}`;
          const histF = `MACD_HIST_${ind.id}`;
          let maxAbs = 0.0001;
          visibleCandles.forEach((c) => {
            if (typeof c[lineF] === 'number') maxAbs = Math.max(maxAbs, Math.abs(c[lineF]));
            if (typeof c[sigF] === 'number') maxAbs = Math.max(maxAbs, Math.abs(c[sigF]));
            if (typeof c[histF] === 'number') maxAbs = Math.max(maxAbs, Math.abs(c[histF]));
          });
          const zeroY = subTop + subPaneHeight / 2;
          visibleCandles.forEach((c, cIdx) => {
            const h = c[histF];
            if (typeof h === 'number') {
              const x = cIdx * candleWidth + candleWidth * 0.2;
              const barH = (h / maxAbs) * (subPaneHeight * 0.4);
              ctx.fillStyle = h >= 0 ? 'rgba(16, 185, 129, 0.45)' : 'rgba(244, 63, 94, 0.45)';
              ctx.fillRect(x, h >= 0 ? zeroY - barH : zeroY, Math.max(2, candleWidth * 0.6), Math.abs(barH));
            }
          });
          drawNormalizedSub(lineF, ind.color || '#06b6d4', -maxAbs, maxAbs);
          drawNormalizedSub(sigF, '#f59e0b', -maxAbs, maxAbs);
        } else if (ind.type === 'STOCH') {
          drawNormalizedSub(`STOCH_K_${ind.id}`, ind.color || '#f97316', 0, 100);
          drawNormalizedSub(`STOCH_D_${ind.id}`, '#38bdf8', 0, 100);
        } else if (ind.type === 'MFI') {
          drawNormalizedSub(`MFI_${ind.id}`, ind.color || '#22d3ee', 0, 100);
        } else if (ind.type === 'ADX') {
          drawNormalizedSub(`ADX_${ind.id}`, ind.color || '#f59e0b', 0, 100);
          drawNormalizedSub(`ADX_PDI_${ind.id}`, '#10b981', 0, 100);
          drawNormalizedSub(`ADX_MDI_${ind.id}`, '#f43f5e', 0, 100);
        } else if (ind.type === 'ATR' || ind.type === 'CCI' || ind.type === 'OBV' || ind.type === 'CUSTOM_SCRIPT') {
          drawNormalizedSub(`${ind.type}_${ind.id}`, ind.color || '#38bdf8');
        }

        ctx.fillStyle = ind.color || '#94a3b8';
        ctx.font = 'bold 9px monospace';
        ctx.fillText(ind.name, 6 + idx * 82, subTop + 11);
      });
    }

    // Active Crosshair or Synced Crosshair
    const chX = crosshair
      ? crosshair.x
      : syncedCrosshair && syncedCrosshair.sourcePaneId !== id
        ? syncedCrosshair.xRatio * plotWidth
        : null;
    if (chX !== null) {
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.6)';
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(chX, 0);
      ctx.lineTo(chX, height);
      if (crosshair) {
        ctx.moveTo(0, crosshair.y);
        ctx.lineTo(plotWidth, crosshair.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [
    id,
    activeDataset,
    viewWindow,
    indicators,
    hasVolumeProfileOverlay,
    volumeProfile,
    sessionProfiles,
    tpoProfiles,
    footprintBars,
    smcOverlays,
    patternOverlays,
    activeChartType,
    compareSeriesMap,
    activeDrawings,
    selectedDrawingId,
    pendingPoints,
    crosshair,
    syncedCrosshair,
    getCoordHelpers,
  ]);

  const toCanvasCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const helpers = getCoordHelpers(rect.width, rect.height);
    if (!helpers) return null;
    const candleIdx = Math.max(0, Math.min(helpers.visibleCandles.length - 1, Math.floor(x / helpers.candleWidth)));
    const candle = helpers.visibleCandles[candleIdx] || null;
    const price = helpers.getPriceFromY(y);
    return { x, y, rect, helpers, candleIdx, candle, price };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    onFocusPane?.();
    const pos = toCanvasCoords(e.clientX, e.clientY);
    if (!pos) return;
    const { x, y, helpers, candleIdx, candle, price } = pos;
    if (!candle) return;

    if (activeTool === 'CURSOR') {
      const hit = hitTestDrawing(activeDrawings, x, y, helpers);
      const hitDrawing = hit ? activeDrawings.find((d) => d.id === hit.drawingId) : undefined;
      if (hit && hitDrawing) {
        setSelectedDrawingId(hitDrawing.id);
        if (!hitDrawing.locked) {
          setDraggingDrawing({
            drawingId: hitDrawing.id,
            pointIndex: hit.pointIndex,
            startX: x,
            startY: y,
            originalPoints: hitDrawing.points.map((p) => ({ ...p })),
          });
        }
      } else {
        setSelectedDrawingId(null);
        setPanningDrag({ startX: x, startOffsetRight: viewWindow.offsetRight });
      }
      return;
    }

    const meta = DRAWING_TOOLS_METADATA.find((m) => m.tool === activeTool);
    const reqPts = meta?.pointsRequired ?? 2;
    const pt = {
      timestamp: candle.timestamp,
      price,
      index: helpers.startIndex + candleIdx,
    };

    if (activeTool === 'TEXT' || activeTool === 'CALLOUT') {
      const nextPts = [...pendingPoints, pt];
      if (nextPts.length >= reqPts) {
        setTextModalPrompt({ tool: activeTool, points: nextPts });
        setTextDraft('');
        setPendingPoints([]);
      } else {
        setPendingPoints(nextPts);
      }
      return;
    }

    const nextPts = [...pendingPoints, pt];
    if (nextPts.length >= reqPts) {
      const created = createDrawingObject(activeTool, nextPts);
      setActiveDrawings([...activeDrawings, created]);
      setSelectedDrawingId(created.id);
      setPendingPoints([]);
      setActiveTool('CURSOR');
    } else {
      setPendingPoints(nextPts);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pos = toCanvasCoords(e.clientX, e.clientY);
    if (!pos) return;
    const { x, y, helpers, candle } = pos;

    setCrosshair({ x, y, candle });
    if (onCrosshairSync && helpers.plotWidth > 0) {
      onCrosshairSync({
        sourcePaneId: id,
        xRatio: Math.max(0, Math.min(1, x / helpers.plotWidth)),
        timestamp: candle?.timestamp,
      });
    }

    if (draggingDrawing) {
      const dxBars = Math.round((x - draggingDrawing.startX) / Math.max(1, helpers.candleWidth));
      const dPrice = helpers.getPriceFromY(y) - helpers.getPriceFromY(draggingDrawing.startY);
      const updated = activeDrawings.map((d) => {
        if (d.id !== draggingDrawing.drawingId || d.locked) return d;
        return {
          ...d,
          points: draggingDrawing.originalPoints.map((pt, ptIdx) => {
            if (typeof draggingDrawing.pointIndex === 'number' && draggingDrawing.pointIndex !== ptIdx) {
              return pt;
            }
            const origIdx = pt.index ?? helpers.findIndexByTimestamp(pt.timestamp);
            const newIdx = Math.max(0, Math.min(activeDataset.length - 1, origIdx + dxBars));
            return {
              timestamp: activeDataset[newIdx]?.timestamp ?? pt.timestamp,
              price: pt.price + dPrice,
              index: newIdx,
            };
          }),
        };
      });
      setActiveDrawings(updated);
    } else if (panningDrag) {
      const dxBars = Math.round((x - panningDrag.startX) / Math.max(1, helpers.candleWidth));
      const maxOffset = Math.max(0, activeDataset.length - Math.min(viewWindow.visibleCount, activeDataset.length));
      const nextOffset = Math.max(0, Math.min(maxOffset, panningDrag.startOffsetRight + dxBars));
      updateViewWindow((prev) => ({ ...prev, offsetRight: nextOffset }));
    }
  };

  const handleMouseUp = () => {
    setDraggingDrawing(null);
    setPanningDrag(null);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (activeDataset.length === 0) return;
    const delta = e.deltaY > 0 ? 10 : -10;
    updateViewWindow((prev) => ({
      ...prev,
      visibleCount: Math.max(15, Math.min(400, prev.visibleCount + delta)),
    }));
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    const pos = toCanvasCoords(touch.clientX, touch.clientY);
    if (!pos || pos.x < 0 || pos.x > pos.helpers.plotWidth) {
      setCrosshair(null);
      return;
    }
    setCrosshair({ x: pos.x, y: pos.y, candle: pos.candle });
  };

  const handleJumpNextSession = () => {
    if (computedCandles.length === 0) return;
    for (let i = replay.currentBarIndex + 1; i < computedCandles.length; i++) {
      const hr = new Date(computedCandles[i].timestamp).getUTCHours();
      const prevHr = new Date(computedCandles[i - 1]?.timestamp || 0).getUTCHours();
      if ((hr === 7 || hr === 13 || hr === 0) && hr !== prevHr) {
        setReplay((prev) => ({ ...prev, currentBarIndex: i, isPlaying: false }));
        return;
      }
    }
    setReplay((prev) => ({ ...prev, currentBarIndex: Math.min(computedCandles.length - 1, prev.currentBarIndex + 16), isPlaying: false }));
  };

  const handleJumpNextCalendarEvent = () => {
    if (computedCandles.length === 0) return;
    const events = getManualCalendarEvents();
    const curTs = computedCandles[replay.currentBarIndex]?.timestamp || 0;
    const eventTimestamps = events
      .map((ev) => Date.parse(`${ev.date}T${ev.timeUTC || '12:00'}:00Z`))
      .filter((ts) => Number.isFinite(ts) && ts > curTs)
      .sort((a, b) => a - b);

    if (eventTimestamps.length > 0) {
      const targetTs = eventTimestamps[0];
      const idx = computedCandles.findIndex((c) => c.timestamp >= targetTs);
      if (idx >= 0) {
        setReplay((prev) => ({ ...prev, currentBarIndex: idx, isPlaying: false }));
        return;
      }
    }
    handleJumpNextSession();
  };

  const handleExportCSV = () => {
    if (activeDataset.length === 0) return;
    const headers = ['Timestamp', 'TimestampUTC_Micros', 'Time', 'Open', 'High', 'Low', 'Close', 'Volume'];
    const rows = activeDataset.map((c) => [
      c.timestamp,
      `"${formatMicrosIso(c.timestamp)}"`,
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

  const handleApplyFormula = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = formulaDraft.trim();
    if (!trimmed) {
      setLocalFormula('');
      onChangeFormulaExpression?.('');
      setFormulaError(null);
      setShowFormulaInput(false);
      return;
    }
    const v = validateSpreadExpression(trimmed);
    if (!v.valid) {
      setFormulaError(v.error || 'Invalid formula');
      return;
    }
    setFormulaError(null);
    setLocalFormula(trimmed);
    onChangeFormulaExpression?.(trimmed);
    setShowFormulaInput(false);
  };

  const handleAddCompareSymbol = (e: React.FormEvent) => {
    e.preventDefault();
    const sym = compareInput.trim().toUpperCase();
    if (!sym || activeCompareSymbols.includes(sym)) return;
    const next = [...activeCompareSymbols, sym];
    setLocalCompare(next);
    onUpdateCompareSymbols?.(next);
    setCompareInput('');
    setShowComparePopover(false);
  };

  return (
    <div
      onClick={() => onFocusPane?.()}
      className={`relative w-full h-full flex flex-col bg-[#090d14] rounded-xl overflow-hidden border transition-colors group ${
        isActivePane ? 'border-amber-400/70 shadow-[0_0_20px_rgba(245,158,11,0.12)]' : 'border-white/10'
      }`}
    >
      {/* Pane Header Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 sm:px-3 py-1.5 bg-black/70 border-b border-white/10 text-xs select-none">
        <div className="flex items-center gap-1.5 min-w-0 max-w-full flex-wrap">
          <span className="font-bold text-white font-mono text-xs shrink-0">
            {activeFormula ? `fx(${activeFormula})` : pair}
          </span>
          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-mono text-[10px] font-bold shrink-0">
            {timeframe}
          </span>

          {/* Chart Type Selector (All 21 Chart Modes) */}
          <select
            aria-label="Chart Type"
            value={activeChartType}
            onChange={(e) => setActiveChartType(e.target.value as ChartType)}
            className="bg-black/60 border border-white/15 rounded px-1.5 py-0.5 text-[10px] font-mono text-slate-200 cursor-pointer focus:outline-none"
          >
            {CHART_TYPES_METADATA.map((ct) => (
              <option key={ct.type} value={ct.type} className="bg-slate-900 text-white">
                {ct.label}
              </option>
            ))}
          </select>

          {computedCandles.length > 0 && (
            <span className="text-[10px] font-mono text-emerald-400 shrink-0 tabular-nums">
              {computedCandles.length} real bars
            </span>
          )}

          {/* Indicators badges with visibility quick toggle */}
          <div className="flex items-center gap-1 overflow-x-auto scroll-strip max-w-full sm:max-w-[260px]">
            {indicators.map((ind) => (
              <span
                key={ind.id}
                onClick={() => setEditingIndicator(ind)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono cursor-pointer transition-all border flex items-center gap-1 hover:brightness-125 whitespace-nowrap shrink-0 ${
                  ind.visible ? '' : 'opacity-45'
                }`}
                style={{ backgroundColor: `${ind.color}20`, borderColor: `${ind.color}60`, color: ind.color }}
              >
                <button
                  type="button"
                  aria-label={`Toggle ${ind.name} visibility`}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    const updated = indicators.map((i) => (i.id === ind.id ? { ...i, visible: !i.visible } : i));
                    onUpdateIndicators?.(updated);
                  }}
                  className="hover:text-white"
                >
                  {ind.visible ? <Eye className="w-2.5 h-2.5" /> : <EyeOff className="w-2.5 h-2.5" />}
                </button>
                <span>{ind.name}</span>
                <Sliders className="w-2.5 h-2.5 opacity-70" />
              </span>
            ))}
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-1 overflow-x-auto scroll-strip max-w-full shrink-0">
          <button
            type="button"
            onClick={() => setShowDrawingsBar((v) => !v)}
            className={`p-1.5 rounded-lg border text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
              showDrawingsBar || activeTool !== 'CURSOR'
                ? 'bg-amber-500/20 text-amber-300 border-amber-400/50'
                : 'bg-white/5 text-slate-300 border-white/10 hover:text-white'
            }`}
            title="Smart Drawing Tools"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowObjectTree((v) => !v)}
            className={`p-1.5 rounded-lg border text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
              showObjectTree
                ? 'bg-amber-500/20 text-amber-300 border-amber-400/50'
                : 'bg-white/5 text-slate-300 border-white/10 hover:text-white'
            }`}
            title="Object Tree & Layer Manager"
          >
            <Layers className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setFormulaDraft(activeFormula);
              setShowFormulaInput((v) => !v);
            }}
            className={`p-1.5 rounded-lg border text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
              activeFormula
                ? 'bg-amber-500/20 text-amber-300 border-amber-400/50'
                : 'bg-white/5 text-slate-300 border-white/10 hover:text-white'
            }`}
            title="Custom Spread / Formula Parser"
          >
            <FunctionSquare className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowComparePopover((v) => !v)}
            className={`p-1.5 rounded-lg border text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
              activeCompareSymbols.length > 0
                ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400/50'
                : 'bg-white/5 text-slate-300 border-white/10 hover:text-white'
            }`}
            title="Compare Symbol Overlays"
          >
            <GitCompare className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleExtendedHours}
            className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono cursor-pointer whitespace-nowrap shrink-0 ${
              activeExtendedHours
                ? 'bg-white/5 text-slate-300 border-white/10'
                : 'bg-amber-500/20 text-amber-300 border-amber-400/40'
            }`}
            title="Toggle Extended / Off-Session Hours"
          >
            <Clock className="w-3 h-3 inline mr-0.5" />
            {activeExtendedHours ? 'ETH' : 'RTH'}
          </button>

          <button
            type="button"
            onClick={() => setShowPaperPanel((v) => !v)}
            className={`px-2 py-1 rounded-lg border text-[10px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
              showPaperPanel
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                : 'bg-white/5 text-slate-300 border-white/10 hover:text-white'
            }`}
            title="Paper Trading & DOM Ladder"
          >
            <Wallet className="w-3 h-3" />
            <span className="hidden lg:inline">Paper</span>
          </button>

          {computedCandles.length > 0 && (
            <button
              type="button"
              onClick={() => setReplay((prev) => ({ ...prev, active: !prev.active }))}
              className={`p-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                replay.active
                  ? 'bg-amber-500 text-slate-950 border-amber-400 font-bold'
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
              type="button"
              onClick={onOpenCatalog}
              className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-all whitespace-nowrap shrink-0"
              title="Add Indicators (Up to 50)"
            >
              <Plus className="w-3 h-3 text-amber-400" />
              <span>Indicators</span>
            </button>
          )}

          {onOpenStrategyTester && (
            <button
              type="button"
              onClick={onOpenStrategyTester}
              className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 text-[10px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              title="Open Strategy Tester / Backtesting"
            >
              <Target className="w-3 h-3 text-amber-400" />
              <span className="hidden xl:inline">Tester</span>
            </button>
          )}

          {onOpenAlerts && (
            <button
              type="button"
              onClick={() =>
                onOpenAlerts({
                  symbol: pair,
                  price: currentReplayCandle?.close,
                })
              }
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-amber-400 border border-white/10 cursor-pointer transition-all shrink-0"
              title="Create Alert / Webhook"
            >
              <Bell className="w-3.5 h-3.5" />
            </button>
          )}

          {computedCandles.length > 0 && (
            <button
              type="button"
              onClick={handleExportCSV}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 cursor-pointer transition-all shrink-0"
              title="Download Candle Dataset as CSV"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}

          {onToggleMaximize && (
            <button
              type="button"
              onClick={onToggleMaximize}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 cursor-pointer transition-all shrink-0"
              title={isMaximized ? 'Restore Grid' : 'Maximize Pane'}
            >
              <BarChart2 className="w-3.5 h-3.5 text-amber-400" />
            </button>
          )}
        </div>
      </div>

      {/* Inline Formula Spread Parser Popover */}
      {showFormulaInput && (
        <form
          onSubmit={handleApplyFormula}
          className="px-3 py-2 bg-slate-950/95 border-b border-amber-500/30 flex flex-wrap items-center gap-2 text-xs"
        >
          <span className="text-amber-300 font-mono font-bold">Spread / Formula:</span>
          <input
            type="text"
            value={formulaDraft}
            onChange={(e) => setFormulaDraft(e.target.value)}
            placeholder="e.g. EURUSD*GBPUSD or XAUUSD/USDJPY or (EURUSD+GBPUSD)/2"
            className="flex-1 min-w-[200px] bg-black/60 border border-white/15 rounded-lg px-2.5 py-1 text-white font-mono text-xs"
          />
          <button
            type="submit"
            className="px-3 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs cursor-pointer"
          >
            Compute
          </button>
          {activeFormula && (
            <button
              type="button"
              onClick={() => {
                setFormulaDraft('');
                setLocalFormula('');
                onChangeFormulaExpression?.('');
                setShowFormulaInput(false);
              }}
              className="px-2.5 py-1 rounded-lg bg-white/10 text-slate-300 text-xs cursor-pointer"
            >
              Clear
            </button>
          )}
          {formulaError && <span className="text-rose-400 text-[11px] font-mono">{formulaError}</span>}
        </form>
      )}

      {/* Inline Compare Symbols Bar */}
      {showComparePopover && (
        <div className="px-3 py-2 bg-slate-950/95 border-b border-cyan-500/30 flex flex-wrap items-center gap-2 text-xs">
          <form onSubmit={handleAddCompareSymbol} className="flex items-center gap-1.5">
            <input
              type="text"
              value={compareInput}
              onChange={(e) => setCompareInput(e.target.value)}
              placeholder="Overlay symbol (e.g. GBP/USD)"
              className="bg-black/60 border border-white/15 rounded-lg px-2 py-1 text-white font-mono text-xs"
            />
            <button type="submit" className="px-2.5 py-1 rounded-lg bg-cyan-500 text-slate-950 font-bold text-xs cursor-pointer">
              + Overlay
            </button>
          </form>
          {activeCompareSymbols.map((sym, idx) => (
            <span
              key={sym}
              className="px-2 py-0.5 rounded border text-[11px] font-mono flex items-center gap-1"
              style={{
                borderColor: COMPARE_COLORS[idx % COMPARE_COLORS.length],
                color: COMPARE_COLORS[idx % COMPARE_COLORS.length],
              }}
            >
              {sym}
              <button
                type="button"
                onClick={() => {
                  const next = activeCompareSymbols.filter((s) => s !== sym);
                  setLocalCompare(next);
                  onUpdateCompareSymbols?.(next);
                }}
                className="hover:text-white cursor-pointer"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Bar Replay Controller */}
      {replay.active && computedCandles.length > 0 && (
        <div className="px-3 py-2 bg-black/90 border-b border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-bold text-amber-400 font-mono">BAR REPLAY ACTIVE</span>
            <span className="text-slate-300 font-mono text-[11px] tabular-nums">
              Bar {replay.currentBarIndex + 1} / {computedCandles.length}
            </span>
            <input
              type="range"
              aria-label="Replay bar position"
              min={1}
              max={computedCandles.length - 1}
              value={replay.currentBarIndex}
              onChange={(e) => setReplay((prev) => ({ ...prev, currentBarIndex: Number(e.target.value), isPlaying: false }))}
              className="w-28 accent-amber-500"
            />
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <select
              aria-label="Replay speed"
              value={replay.speedMs}
              onChange={(e) => setReplay((prev) => ({ ...prev, speedMs: Number(e.target.value) }))}
              className="bg-white/10 border border-white/15 rounded px-1.5 py-1 text-[11px] font-mono text-slate-200"
            >
              <option value={2000} className="bg-slate-900">0.5x</option>
              <option value={1000} className="bg-slate-900">1x</option>
              <option value={500} className="bg-slate-900">2x</option>
              <option value={200} className="bg-slate-900">5x</option>
            </select>

            <button
              type="button"
              onClick={() => setReplay((prev) => ({ ...prev, currentBarIndex: Math.max(0, prev.currentBarIndex - 1) }))}
              className="p-1 bg-white/10 hover:bg-white/20 rounded cursor-pointer"
              title="Step Back 1 Bar"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setReplay((prev) => ({ ...prev, isPlaying: !prev.isPlaying }))}
              className="px-3 py-1 bg-amber-500 text-slate-950 font-bold rounded flex items-center gap-1 cursor-pointer"
            >
              {replay.isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{replay.isPlaying ? 'Pause' : 'Play'}</span>
            </button>

            <button
              type="button"
              onClick={() => setReplay((prev) => ({ ...prev, currentBarIndex: Math.min(computedCandles.length - 1, prev.currentBarIndex + 1) }))}
              className="p-1 bg-white/10 hover:bg-white/20 rounded cursor-pointer"
              title="Step Forward 1 Bar"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleJumpNextSession}
              className="px-2 py-1 bg-white/10 hover:bg-white/20 rounded text-[10px] font-mono cursor-pointer flex items-center gap-1"
              title="Jump to Next Session"
            >
              <FastForward className="w-3 h-3 text-cyan-400" />
              <span>Next Session</span>
            </button>

            <button
              type="button"
              onClick={handleJumpNextCalendarEvent}
              className="px-2 py-1 bg-white/10 hover:bg-white/20 rounded text-[10px] font-mono cursor-pointer"
              title="Jump to Next Calendar Event"
            >
              Next Event
            </button>

            <button
              type="button"
              onClick={() => setReplay((prev) => ({ ...prev, currentBarIndex: Math.floor(computedCandles.length * 0.7), isPlaying: false }))}
              className="p-1 bg-white/10 hover:bg-white/20 rounded cursor-pointer"
              title="Reset Replay Start"
            >
              <RotateCcw className="w-3.5 h-3.5 text-rose-400" />
            </button>

            <button
              type="button"
              onClick={() => setReplay((prev) => ({ ...prev, active: false, isPlaying: false }))}
              className="px-2 py-1 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 rounded text-[10px] font-bold cursor-pointer"
            >
              Exit
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area: Drawings Strip + Canvas + Object Tree + Paper Trading */}
      <div className="flex-1 flex min-h-[220px] overflow-hidden">
        {showDrawingsBar && (
          <DrawingToolbar
            activeTool={activeTool}
            onSelectTool={(t) => {
              setActiveTool(t);
              setPendingPoints([]);
            }}
            drawingCount={activeDrawings.length}
            onToggleShowAll={() => {
              const anyVisible = activeDrawings.some((d) => d.visible);
              setActiveDrawings(activeDrawings.map((d) => ({ ...d, visible: !anyVisible })));
            }}
            showAllDrawings={activeDrawings.some((d) => d.visible)}
            onClearDrawings={() => {
              setActiveDrawings([]);
              setSelectedDrawingId(null);
            }}
          />
        )}

        <div className="relative flex-1 min-w-0 h-full">
          {computedCandles.length > 0 ? (
            <canvas
              ref={canvasRef}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={() => {
                setCrosshair(null);
                setDraggingDrawing(null);
                setPanningDrag(null);
                onCrosshairSync?.(null);
              }}
              onWheel={handleWheel}
              onTouchStart={handleTouchMove}
              onTouchMove={handleTouchMove}
              onTouchEnd={() => setCrosshair(null)}
              className={`w-full h-full block touch-pan-y ${
                activeTool === 'CURSOR' ? 'cursor-crosshair' : 'cursor-cell'
              }`}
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

          {/* Pending Drawing Hint */}
          {activeTool !== 'CURSOR' && (
            <div className="absolute bottom-2 left-2 z-20 px-2.5 py-1 rounded-lg bg-amber-500/90 text-slate-950 font-mono text-[10px] font-bold flex items-center gap-2">
              <span>
                Tool: {DRAWING_TOOLS_METADATA.find((m) => m.tool === activeTool)?.label} ({pendingPoints.length} pts)
              </span>
              <button
                type="button"
                onClick={() => {
                  setActiveTool('CURSOR');
                  setPendingPoints([]);
                }}
                className="underline cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Floating Crosshair Info Badge */}
          {crosshair && crosshair.candle && (
            <div className="absolute top-2 left-2 z-20 px-3 py-1.5 rounded-lg bg-black/85 border border-amber-500/40 text-[11px] font-mono text-slate-200 pointer-events-none backdrop-blur-md flex items-center gap-3 tabular-nums">
              <span>{crosshair.candle.formattedTime}</span>
              <span>O: <strong className="text-white">{crosshair.candle.open}</strong></span>
              <span>H: <strong className="text-emerald-400">{crosshair.candle.high}</strong></span>
              <span>L: <strong className="text-rose-400">{crosshair.candle.low}</strong></span>
              <span>C: <strong className="text-amber-400">{crosshair.candle.close}</strong></span>
              <span>Vol: <strong className="text-slate-300">{crosshair.candle.volume}</strong></span>
            </div>
          )}
        </div>

        {showObjectTree && (
          <ObjectTreePanel
            isOpen={showObjectTree}
            drawings={activeDrawings}
            groups={activeGroups}
            indicators={indicators}
            selectedDrawingId={selectedDrawingId}
            onSelectDrawing={setSelectedDrawingId}
            onUpdateDrawings={setActiveDrawings}
            onUpdateGroups={setActiveGroups}
            onUpdateIndicators={(next) => onUpdateIndicators?.(next)}
            onCreateAlertFromDrawing={(drw) => {
              onOpenAlerts?.({
                symbol: pair,
                price: drw.points[0]?.price,
                drawingPoints: drw.points.map((p) => ({ timestamp: p.timestamp, price: p.price })),
              });
            }}
            onClose={() => setShowObjectTree(false)}
          />
        )}

        {showPaperPanel && (
          <PaperTradingPanel
            isOpen={showPaperPanel}
            symbol={pair}
            currentPrice={currentReplayCandle?.close ?? 0}
            candleHigh={currentReplayCandle?.high}
            candleLow={currentReplayCandle?.low}
            isReplayActive={replay.active}
            onClose={() => setShowPaperPanel(false)}
          />
        )}
      </div>

      {/* Text / Callout Input Modal */}
      {textModalPrompt && (
        <div className="fixed inset-0 z-[9999999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const created = createDrawingObject(
                textModalPrompt.tool,
                textModalPrompt.points,
                undefined,
                textDraft.trim() || 'Note'
              );
              setActiveDrawings([...activeDrawings, created]);
              setTextModalPrompt(null);
              setActiveTool('CURSOR');
            }}
            className="w-full max-w-sm glass-tile rounded-2xl p-4 border border-amber-500/30 space-y-3"
          >
            <div className="text-xs font-bold text-white">Chart Annotation Text</div>
            <input
              autoFocus
              type="text"
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              placeholder="Enter annotation or callout label..."
              className="w-full bg-black/50 border border-white/15 rounded-xl p-2 text-xs text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTextModalPrompt(null)}
                className="px-3 py-1 rounded-lg bg-white/10 text-slate-300 text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button type="submit" className="px-3 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs cursor-pointer">
                Place
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Indicator Settings Modal (Period, Source Stacking, Visibility, Color, Remove) */}
      {editingIndicator && (
        <div className="fixed inset-0 z-[9999999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-sm glass-tile rounded-2xl p-5 border border-amber-500/30 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <span className="font-bold text-xs text-white">{editingIndicator.name} Settings</span>
              <button
                type="button"
                onClick={() => setEditingIndicator(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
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
                    const val = parseInt(e.target.value, 10) || 14;
                    const updated = indicators.map((i) =>
                      i.id === editingIndicator.id ? { ...i, params: { ...i.params, period: val } } : i
                    );
                    setEditingIndicator({ ...editingIndicator, params: { ...editingIndicator.params, period: val } });
                    onUpdateIndicators?.(updated);
                  }}
                  className="w-full bg-black/40 border border-white/15 rounded-xl p-2 text-white font-mono"
                />
              </div>

              <div>
                <label className="text-slate-400 block mb-1">Input Source (Price or Indicator)</label>
                <select
                  value={(editingIndicator.source ?? editingIndicator.params.source) || 'close'}
                  onChange={(e) => {
                    const src = e.target.value;
                    const updated = indicators.map((i) =>
                      i.id === editingIndicator.id
                        ? { ...i, source: src, params: { ...i.params, source: src } }
                        : i
                    );
                    setEditingIndicator({
                      ...editingIndicator,
                      source: src,
                      params: { ...editingIndicator.params, source: src },
                    });
                    onUpdateIndicators?.(updated);
                  }}
                  className="w-full bg-black/40 border border-white/15 rounded-xl p-2 text-white font-mono"
                >
                  <option value="close" className="bg-slate-900">Close</option>
                  <option value="open" className="bg-slate-900">Open</option>
                  <option value="high" className="bg-slate-900">High</option>
                  <option value="low" className="bg-slate-900">Low</option>
                  <option value="hl2" className="bg-slate-900">HL/2</option>
                  <option value="hlc3" className="bg-slate-900">HLC/3</option>
                  <option value="ohlc4" className="bg-slate-900">OHLC/4</option>
                  {indicators
                    .filter((other) => other.id !== editingIndicator.id)
                    .map((other) => (
                      <option key={other.id} value={`ind:${other.id}`} className="bg-slate-900">
                        Indicator: {other.name}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="text-slate-400 block mb-1">Color Style</label>
                <input
                  type="color"
                  value={editingIndicator.color}
                  onChange={(e) => {
                    const updated = indicators.map((i) =>
                      i.id === editingIndicator.id ? { ...i, color: e.target.value } : i
                    );
                    setEditingIndicator({ ...editingIndicator, color: e.target.value });
                    onUpdateIndicators?.(updated);
                  }}
                  className="w-full h-8 bg-transparent cursor-pointer rounded border border-white/10"
                />
              </div>
            </div>

            <div className="pt-2 flex items-center justify-between border-t border-white/10">
              <button
                type="button"
                onClick={() => {
                  const updated = indicators.filter((i) => i.id !== editingIndicator.id);
                  onUpdateIndicators?.(updated);
                  setEditingIndicator(null);
                }}
                className="px-3 py-1.5 rounded-xl bg-rose-500/20 text-rose-300 text-xs font-semibold hover:bg-rose-500/30 transition-all cursor-pointer flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove</span>
              </button>

              <button
                type="button"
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
