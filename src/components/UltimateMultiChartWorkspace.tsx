import React, { useState, useEffect, useRef } from 'react';
import {
  GridMode,
  ExtendedTimeframe,
  ActiveIndicator,
  ChartPaneConfig,
  GridSyncSettings,
  ChartLayout,
  IndicatorType,
  IndicatorParamConfig,
  ChartType,
  DrawingObject,
  ObjectTreeGroup,
} from '../types/charting';
import {
  UltimateChartCanvas,
  CrosshairSyncPayload,
  ViewWindowState,
} from './UltimateChartCanvas';
import { TradingViewPane } from './TradingViewPane';
import { IndicatorCatalogModal } from './IndicatorCatalogModal';
import { AlertAndWebhookCenter } from './AlertAndWebhookCenter';
import { useTrading } from '../context/TradingContext';
import {
  Grid,
  FolderOpen,
  Bell,
  Layers,
  X,
  Wrench,
  Tv,
  ChevronDown,
  Maximize2,
  Minimize2,
  ExternalLink,
  Search,
  FlaskConical,
  Radar,
} from 'lucide-react';
import { OdinSigil } from './OdinSigil';
import { USER_SESSION_RESET_EVENT } from '../lib/userSessionIsolation';

interface UltimateMultiChartWorkspaceProps {
  onToggleTradingViewEmbedded?: () => void;
  isEmbeddedMode?: boolean;
}

const STORAGE_KEY_LAYOUTS = 'odin_chart_layouts_v1';

export const UltimateMultiChartWorkspace: React.FC<UltimateMultiChartWorkspaceProps> = ({
  onToggleTradingViewEmbedded,
  isEmbeddedMode = false,
}) => {
  const {
    selectedPair,
    availablePairs,
    openCreateTradeModal,
    setActiveTab,
    scoutChartFocus,
    clearScoutChartFocus,
  } = useTrading();

  // Grid Mode
  const [gridMode, setGridMode] = useState<GridMode>('4');

  // Renderer mode per workspace: native ODIN Supercharts vs external TV embed
  const [useNativeCanvas, setUseNativeCanvas] = useState<boolean>(true);

  // Sync Settings
  const [syncSettings, setSyncSettings] = useState<GridSyncSettings>({
    syncSymbol: false,
    syncTimeframe: false,
    syncCrosshair: true,
    syncDateRange: false,
  });

  // Crosshair & Date-Range Sync state
  const [syncedCrosshair, setSyncedCrosshair] = useState<CrosshairSyncPayload | null>(null);
  const [syncedViewWindow, setSyncedViewWindow] = useState<ViewWindowState | null>(null);

  // Active & Pop-out Pane
  const [activePaneId, setActivePaneId] = useState<string>('pane-1');
  const [maximizedPaneId, setMaximizedPaneId] = useState<string | null>(null);
  const [popoutPaneId, setPopoutPaneId] = useState<string | null>(null);

  // Custom interval input
  const [customIntervalPaneId, setCustomIntervalPaneId] = useState<string | null>(null);
  const [customIntervalDraft, setCustomIntervalDraft] = useState<string>('45m');

  // Active Panes State
  const [panes, setPanes] = useState<ChartPaneConfig[]>(() => [
    {
      id: 'pane-1',
      pair: 'XAU/USD',
      timeframe: '15m',
      chartType: 'Candles',
      indicators: [
        { id: 'ind-ema20', type: 'EMA', name: 'EMA 20', category: 'Trend', color: '#f59e0b', visible: true, isSubPane: false, params: { period: 20 } },
        { id: 'ind-rsi', type: 'RSI', name: 'RSI 14', category: 'Momentum', color: '#ec4899', visible: true, isSubPane: true, params: { period: 14 } },
      ],
      showVolumeProfile: true,
      barReplay: { active: false, currentBarIndex: 100, speedMs: 1000, isPlaying: false },
      drawings: [],
      objectGroups: [],
      extendedHours: true,
      compareSymbols: [],
    },
    {
      id: 'pane-2',
      pair: 'EUR/USD',
      timeframe: '5m',
      chartType: 'Candles',
      indicators: [
        { id: 'ind-ema50', type: 'EMA', name: 'EMA 50', category: 'Trend', color: '#3b82f6', visible: true, isSubPane: false, params: { period: 50 } },
      ],
      showVolumeProfile: true,
      barReplay: { active: false, currentBarIndex: 100, speedMs: 1000, isPlaying: false },
      drawings: [],
      objectGroups: [],
      extendedHours: true,
      compareSymbols: [],
    },
    {
      id: 'pane-3',
      pair: 'GBP/USD',
      timeframe: '1h',
      chartType: 'Candles',
      indicators: [],
      showVolumeProfile: true,
      barReplay: { active: false, currentBarIndex: 100, speedMs: 1000, isPlaying: false },
      drawings: [],
      objectGroups: [],
      extendedHours: true,
      compareSymbols: [],
    },
    {
      id: 'pane-4',
      pair: 'BTC/USD',
      timeframe: '1m',
      chartType: 'Candles',
      indicators: [
        { id: 'ind-vwap', type: 'VWAP', name: 'VWAP', category: 'Trend', color: '#a855f7', visible: true, isSubPane: false, params: {} },
      ],
      showVolumeProfile: false,
      barReplay: { active: false, currentBarIndex: 100, speedMs: 1000, isPlaying: false },
      drawings: [],
      objectGroups: [],
      extendedHours: true,
      compareSymbols: [],
    },
  ]);

  // Modals & Menu Dropdown states
  const [catalogTargetPaneId, setCatalogTargetPaneId] = useState<string | null>(null);
  const [isAlertsOpen, setIsAlertsOpen] = useState(false);
  const [alertPrefill, setAlertPrefill] = useState<{
    symbol?: string;
    price?: number;
    drawingPoints?: Array<{ timestamp: number; price: number }>;
  } | null>(null);
  const [showToolsDropdown, setShowToolsDropdown] = useState(false);
  const [showSyncDropdown, setShowSyncDropdown] = useState(false);
  const [showLayoutsDropdown, setShowLayoutsDropdown] = useState(false);

  // Persist savedLayouts
  const [savedLayouts, setSavedLayouts] = useState<ChartLayout[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY_LAYOUTS);
      if (stored) return JSON.parse(stored);
    } catch {}
    return [];
  });
  const [layoutNameInput, setLayoutNameInput] = useState('');
  const [showLayoutSaveModal, setShowLayoutSaveModal] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_LAYOUTS, JSON.stringify(savedLayouts));
    } catch {}
  }, [savedLayouts]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleReset = () => {
      setSavedLayouts([]);
    };
    window.addEventListener(USER_SESSION_RESET_EVENT, handleReset);
    return () => window.removeEventListener(USER_SESSION_RESET_EVENT, handleReset);
  }, []);

  // Close dropdowns on outside click or Escape key
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.dropdown-container')) {
        setShowSyncDropdown(false);
        setShowLayoutsDropdown(false);
        setShowToolsDropdown(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowSyncDropdown(false);
        setShowLayoutsDropdown(false);
        setShowToolsDropdown(false);
        setPopoutPaneId(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Sync panes when grid mode changes
  useEffect(() => {
    const count = parseInt(gridMode, 10);
    setPanes((prev) => {
      if (prev.length === count) return prev;
      if (prev.length < count) {
        const extra: ChartPaneConfig[] = [];
        for (let i = prev.length; i < count; i++) {
          const pair = availablePairs[i % availablePairs.length] || 'EUR/USD';
          extra.push({
            id: `pane-${i + 1}-${Date.now()}`,
            pair,
            timeframe: '15m',
            chartType: 'Candles',
            indicators: [],
            showVolumeProfile: true,
            barReplay: { active: false, currentBarIndex: 100, speedMs: 1000, isPlaying: false },
            drawings: [],
            objectGroups: [],
            extendedHours: true,
            compareSymbols: [],
          });
        }
        return [...prev, ...extra];
      }
      return prev.slice(0, count);
    });
  }, [gridMode, availablePairs]);

  const appliedScoutAlertRef = useRef<string | null>(null);
  const firstPaneIdRef = useRef<string>('pane-1');

  useEffect(() => {
    if (panes[0]?.id) {
      firstPaneIdRef.current = panes[0].id;
    }
  }, [panes]);

  useEffect(() => {
    if (!scoutChartFocus) {
      appliedScoutAlertRef.current = null;
      return;
    }
    if (appliedScoutAlertRef.current === scoutChartFocus.alertId) return;
    appliedScoutAlertRef.current = scoutChartFocus.alertId;
    setUseNativeCanvas(true);
    const targetId = firstPaneIdRef.current || 'pane-1';
    setPanes((prev) =>
      prev.map((p, idx) =>
        idx === 0
          ? {
              ...p,
              pair: scoutChartFocus.pair,
              timeframe: scoutChartFocus.timeframe,
              formulaExpression: undefined,
            }
          : p
      )
    );
    setActivePaneId(targetId);
    setMaximizedPaneId(targetId);
  }, [scoutChartFocus]);

  const updatePane = (paneId: string, updater: (p: ChartPaneConfig) => ChartPaneConfig) => {
    setPanes((prev) => prev.map((p) => (p.id === paneId ? updater(p) : p)));
  };

  // Handle symbol change with sync
  const handleUpdatePanePair = (paneId: string, newPair: string) => {
    if (syncSettings.syncSymbol) {
      setPanes((prev) => prev.map((p) => ({ ...p, pair: newPair, formulaExpression: undefined })));
    } else {
      updatePane(paneId, (p) => ({ ...p, pair: newPair, formulaExpression: undefined }));
    }
  };

  // Handle timeframe change with sync
  const handleUpdatePaneTimeframe = (paneId: string, newTf: ExtendedTimeframe) => {
    if (syncSettings.syncTimeframe) {
      setPanes((prev) => prev.map((p) => ({ ...p, timeframe: newTf })));
    } else {
      updatePane(paneId, (p) => ({ ...p, timeframe: newTf }));
    }
  };

  // Add Indicator to target pane (supports custom scripts & indicator-on-indicator source)
  const handleAddIndicatorToPane = (
    type: IndicatorType,
    name: string,
    category: ActiveIndicator['category'],
    isSubPane: boolean,
    params?: IndicatorParamConfig
  ) => {
    if (!catalogTargetPaneId) return;

    const newInd: ActiveIndicator = {
      id: `ind-${type}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      type,
      name,
      category,
      color:
        params?.color ||
        (type === 'RSI' ? '#ec4899' : type === 'EMA' ? '#f59e0b' : '#3b82f6'),
      visible: true,
      isSubPane,
      params: params || { period: 14 },
      source: params?.source || 'close',
    };

    updatePane(catalogTargetPaneId, (p) => {
      if (p.indicators.length >= 50) return p;
      return { ...p, indicators: [...p.indicators, newInd] };
    });
  };

  const handleSaveLayout = () => {
    if (!layoutNameInput.trim()) return;
    const newLayout: ChartLayout = {
      id: `layout-${Date.now()}`,
      name: layoutNameInput.trim(),
      gridMode,
      syncSettings,
      panes,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    setSavedLayouts((prev) => [newLayout, ...prev]);
    setLayoutNameInput('');
    setShowLayoutSaveModal(false);
  };

  const handleLoadLayout = (layout: ChartLayout) => {
    setGridMode(layout.gridMode);
    setSyncSettings(layout.syncSettings);
    setPanes(layout.panes);
    setShowLayoutsDropdown(false);
  };

  const getGridCss = () => {
    if (maximizedPaneId) return 'grid-cols-1 grid-rows-1';
    switch (gridMode) {
      case '1': return 'grid-cols-1 grid-rows-1';
      case '2': return 'grid-cols-1 md:grid-cols-2 grid-rows-1';
      case '4': return 'grid-cols-1 sm:grid-cols-2 grid-rows-2';
      case '6': return 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3';
      case '8': return 'grid-cols-1 sm:grid-cols-2 md:grid-cols-4';
      case '9': return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';
      case '12': return 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4';
      case '16': return 'grid-cols-1 sm:grid-cols-2 md:grid-cols-4';
      default: return 'grid-cols-1 sm:grid-cols-2 grid-rows-2';
    }
  };

  const timeframesList: ExtendedTimeframe[] = [
    '1s', '5s', '15s', '30s', '1m', '3m', '5m', '10m', '15m', '30m', '1h', '2h', '4h', '1D', '1W', '1M', '5T',
  ];

  const visiblePanes = maximizedPaneId
    ? panes.filter((p) => p.id === maximizedPaneId)
    : panes;

  const popoutPane = popoutPaneId ? panes.find((p) => p.id === popoutPaneId) : null;

  return (
    <div className="space-y-3">
      {/* Workspace Toolbar */}
      <div className="glass-tile rounded-2xl px-3 sm:px-4 py-2.5 border border-white/10 flex flex-wrap items-center justify-between gap-2.5 text-xs relative z-[100]">
        {/* Left: Brand + Grid Layout Dropdown + Canvas Mode Switch */}
        <div className="flex flex-wrap items-center gap-2.5">
          <OdinSigil size="xs" className="border border-amber-400/40" />
          <span className="font-bold text-white tracking-wide uppercase font-mono text-xs hidden sm:inline">
            ODIN Supercharts
          </span>

          <div className="flex items-center gap-1 bg-black/50 border border-white/15 rounded-xl px-2.5 py-1">
            <Grid className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <select
              aria-label="Multi-Chart Grid Layout"
              value={gridMode}
              onChange={(e) => {
                setMaximizedPaneId(null);
                setGridMode(e.target.value as GridMode);
              }}
              className="bg-transparent text-amber-300 font-mono font-bold text-xs focus:outline-none cursor-pointer"
            >
              <option value="1" className="bg-slate-900 text-white">1 Pane (Full Screen)</option>
              <option value="2" className="bg-slate-900 text-white">2 Panes (Split)</option>
              <option value="4" className="bg-slate-900 text-white">4 Panes (Quad Grid)</option>
              <option value="6" className="bg-slate-900 text-white">6 Panes (Matrix)</option>
              <option value="8" className="bg-slate-900 text-white">8 Panes (Desk)</option>
              <option value="9" className="bg-slate-900 text-white">9 Panes (3x3)</option>
              <option value="12" className="bg-slate-900 text-white">12 Panes (Extended Grid)</option>
              <option value="16" className="bg-slate-900 text-white">16 Panes (Ultra Desk)</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => setUseNativeCanvas((v) => !v)}
            className="px-2.5 py-1 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-[11px] font-mono text-slate-200 cursor-pointer whitespace-nowrap shrink-0"
            title="Switch pane renderer between ODIN Native Supercharts Canvas and TradingView Embed"
          >
            {useNativeCanvas ? 'Engine: ODIN Native' : 'Engine: TV Embed'}
          </button>
        </div>

        {/* Center: Sync & Workspaces */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Sync Dropdown */}
          <div className="relative dropdown-container">
            <button
              type="button"
              onClick={() => {
                setShowSyncDropdown(!showSyncDropdown);
                setShowLayoutsDropdown(false);
                setShowToolsDropdown(false);
              }}
              className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap shrink-0"
            >
              <Layers className="w-3.5 h-3.5 text-amber-400" />
              <span>Sync</span>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>

            {showSyncDropdown && (
              <div className="absolute top-full mt-1.5 left-0 z-[99999] w-52 bg-[#0b0f17] rounded-2xl p-3 border border-amber-500/40 space-y-2 shadow-[0_20px_50px_rgba(0,0,0,0.9)] backdrop-blur-2xl">
                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider pb-1 border-b border-white/10">
                  Cross-Pane Sync
                </div>
                <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                  <span>Symbol Sync</span>
                  <input
                    type="checkbox"
                    checked={syncSettings.syncSymbol}
                    onChange={(e) => setSyncSettings({ ...syncSettings, syncSymbol: e.target.checked })}
                    className="rounded text-amber-500"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                  <span>Timeframe Sync</span>
                  <input
                    type="checkbox"
                    checked={syncSettings.syncTimeframe}
                    onChange={(e) => setSyncSettings({ ...syncSettings, syncTimeframe: e.target.checked })}
                    className="rounded text-amber-500"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                  <span>Crosshair Sync</span>
                  <input
                    type="checkbox"
                    checked={syncSettings.syncCrosshair}
                    onChange={(e) => setSyncSettings({ ...syncSettings, syncCrosshair: e.target.checked })}
                    className="rounded text-amber-500"
                  />
                </label>
                <label className="flex items-center justify-between text-xs text-slate-200 cursor-pointer">
                  <span>Date / Time Scroll Sync</span>
                  <input
                    type="checkbox"
                    checked={Boolean(syncSettings.syncDateRange)}
                    onChange={(e) => setSyncSettings({ ...syncSettings, syncDateRange: e.target.checked })}
                    className="rounded text-amber-500"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Workspaces Dropdown */}
          <div className="relative dropdown-container">
            <button
              type="button"
              onClick={() => {
                setShowLayoutsDropdown(!showLayoutsDropdown);
                setShowSyncDropdown(false);
                setShowToolsDropdown(false);
              }}
              className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
              <span>Workspaces ({savedLayouts.length})</span>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>

            {showLayoutsDropdown && (
              <div className="absolute top-full mt-1.5 left-0 sm:left-auto sm:right-0 z-[99999] w-60 bg-[#0b0f17] rounded-2xl p-3 border border-amber-500/40 space-y-2 shadow-[0_20px_50px_rgba(0,0,0,0.9)] backdrop-blur-2xl">
                <div className="flex items-center justify-between pb-1 border-b border-white/10 text-[10px] font-bold text-slate-400 uppercase">
                  <span>Saved Layouts</span>
                  <button
                    type="button"
                    onClick={() => setShowLayoutSaveModal(true)}
                    className="text-amber-400 hover:underline cursor-pointer"
                  >
                    + Save Current
                  </button>
                </div>

                {savedLayouts.length === 0 ? (
                  <p className="text-[11px] text-slate-400 py-2 text-center">No saved layouts.</p>
                ) : (
                  <div className="space-y-1 max-h-44 overflow-y-auto">
                    {savedLayouts.map((l) => (
                      <button
                        type="button"
                        key={l.id}
                        onClick={() => handleLoadLayout(l)}
                        className="w-full text-left p-2 rounded-xl bg-white/5 hover:bg-amber-500/20 text-xs text-slate-200 hover:text-amber-300 font-mono transition-all cursor-pointer flex items-center justify-between"
                      >
                        <span className="truncate">{l.name}</span>
                        <span className="text-[10px] text-slate-400 font-bold">{l.gridMode}P</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Actions Dropdown & Quick Launchers */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('screener')}
            className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Search className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden md:inline">Screener</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('backtest')}
            className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <FlaskConical className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden md:inline">Strategy Tester</span>
          </button>

          <div className="relative dropdown-container">
            <button
              type="button"
              onClick={() => {
                setShowToolsDropdown(!showToolsDropdown);
                setShowSyncDropdown(false);
                setShowLayoutsDropdown(false);
              }}
              className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-all shadow-[0_0_15px_rgba(245,158,11,0.35)] active:scale-95 whitespace-nowrap shrink-0"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>Tools & Actions</span>
              <ChevronDown className="w-3 h-3 text-slate-950" />
            </button>

            {showToolsDropdown && (
              <div className="absolute top-full mt-1.5 right-0 z-[99999] w-60 bg-[#0b0f17] rounded-2xl p-2 border border-amber-500/40 space-y-1 shadow-[0_20px_50px_rgba(0,0,0,0.9)] backdrop-blur-2xl">
                <button
                  type="button"
                  onClick={() => {
                    setAlertPrefill(null);
                    setIsAlertsOpen(true);
                    setShowToolsDropdown(false);
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-slate-200 flex items-center gap-2 font-medium cursor-pointer"
                >
                  <Bell className="w-4 h-4 text-amber-400" />
                  <span>Alerts & Webhooks</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCatalogTargetPaneId(activePaneId || panes[0]?.id || null);
                    setShowToolsDropdown(false);
                  }}
                  className="w-full text-left px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-slate-200 flex items-center gap-2 font-medium cursor-pointer"
                >
                  <Layers className="w-4 h-4 text-cyan-400" />
                  <span>Add Indicator to Active Pane</span>
                </button>

                {onToggleTradingViewEmbedded && (
                  <button
                    type="button"
                    onClick={() => {
                      onToggleTradingViewEmbedded();
                      setShowToolsDropdown(false);
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-slate-200 flex items-center gap-2 font-medium cursor-pointer"
                  >
                    <Tv className="w-4 h-4 text-amber-400" />
                    <span>{isEmbeddedMode ? 'ODIN Multi-Chart Canvas' : 'Full-Screen TV Widget'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {scoutChartFocus && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Radar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="font-semibold text-amber-200 truncate">
              {scoutChartFocus.primaryLabel} · {scoutChartFocus.pair} ({scoutChartFocus.timeframe})
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('scout')}
              className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              Back to Scout
            </button>
            <button
              type="button"
              onClick={clearScoutChartFocus}
              className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 text-[11px] font-semibold cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <X className="w-3 h-3" />
              <span>Clear Overlay</span>
            </button>
          </div>
        </div>
      )}

      {/* Multi-Chart Grid Container */}
      <div className={`grid ${getGridCss()} gap-2.5 min-h-[calc(100vh-210px)] w-full`}>
        {visiblePanes.map((pane) => (
          <div key={pane.id} className="flex flex-col h-full space-y-1 min-w-0">
            {/* Pane Header */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 px-2 py-1.5 bg-black/60 border border-white/10 rounded-lg text-xs">
              <div className="flex items-center gap-1.5 flex-wrap">
                <select
                  aria-label={`Symbol for ${pane.id}`}
                  value={pane.pair}
                  onChange={(e) => handleUpdatePanePair(pane.id, e.target.value)}
                  className="bg-black/60 border border-white/15 rounded px-2 py-0.5 font-bold text-amber-300 font-mono text-xs cursor-pointer focus:outline-none"
                >
                  {availablePairs.map((p) => (
                    <option key={p} value={p} className="bg-slate-900 text-white">
                      {p}
                    </option>
                  ))}
                </select>

                <select
                  aria-label={`Interval for ${pane.id}`}
                  value={timeframesList.includes(pane.timeframe) ? pane.timeframe : 'CUSTOM'}
                  onChange={(e) => {
                    if (e.target.value === 'CUSTOM') {
                      setCustomIntervalPaneId(pane.id);
                      setCustomIntervalDraft(pane.timeframe);
                    } else {
                      handleUpdatePaneTimeframe(pane.id, e.target.value as ExtendedTimeframe);
                    }
                  }}
                  className="bg-black/60 border border-white/15 rounded px-2 py-0.5 text-slate-200 font-mono text-xs cursor-pointer focus:outline-none"
                >
                  {timeframesList.map((tf) => (
                    <option key={tf} value={tf} className="bg-slate-900 text-white">
                      {tf}
                    </option>
                  ))}
                  <option value="CUSTOM" className="bg-slate-900 text-amber-300">
                    Custom ({pane.timeframe})...
                  </option>
                </select>

                {customIntervalPaneId === pane.id && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const val = customIntervalDraft.trim();
                      if (/^\d+(s|m|h|D|W|M|T)$/.test(val)) {
                        handleUpdatePaneTimeframe(pane.id, val as ExtendedTimeframe);
                        setCustomIntervalPaneId(null);
                      }
                    }}
                    className="flex items-center gap-1"
                  >
                    <input
                      type="text"
                      value={customIntervalDraft}
                      onChange={(e) => setCustomIntervalDraft(e.target.value)}
                      placeholder="45m, 12h, 10T"
                      className="w-20 bg-black/80 border border-amber-500/40 rounded px-1.5 py-0.5 text-[11px] font-mono text-white"
                    />
                    <button type="submit" className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-bold text-[10px]">
                      Set
                    </button>
                  </form>
                )}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    openCreateTradeModal({
                      pair: pane.pair,
                      date: new Date().toISOString().split('T')[0],
                      timeUTC: new Date().toISOString().substring(11, 16),
                    });
                  }}
                  className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 border border-emerald-500/40 text-[10px] font-bold cursor-pointer transition-all whitespace-nowrap shrink-0"
                  title="Log Trade Setup for this Pair"
                >
                  + Setup
                </button>

                <button
                  type="button"
                  onClick={() => setPopoutPaneId(pane.id)}
                  className="p-1 rounded bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 cursor-pointer shrink-0"
                  title="Pop-Out Focus View"
                >
                  <ExternalLink className="w-3 h-3" />
                </button>

                <button
                  type="button"
                  onClick={() => setMaximizedPaneId(maximizedPaneId === pane.id ? null : pane.id)}
                  className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-bold cursor-pointer hover:bg-amber-500/25 flex items-center gap-1 whitespace-nowrap shrink-0"
                  title={maximizedPaneId === pane.id ? 'Restore Grid' : 'Maximize Pane'}
                >
                  {maximizedPaneId === pane.id ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
                  <span>{maximizedPaneId === pane.id ? 'Grid' : 'Expand'}</span>
                </button>
              </div>
            </div>

            {/* Chart Renderer */}
            <div className="flex-1 min-h-[280px] w-full">
              {useNativeCanvas ? (
                <UltimateChartCanvas
                  id={pane.id}
                  pair={pane.pair}
                  timeframe={pane.timeframe}
                  chartType={pane.chartType || 'Candles'}
                  onChangeChartType={(ct: ChartType) => updatePane(pane.id, (p) => ({ ...p, chartType: ct }))}
                  indicators={pane.indicators}
                  onUpdateIndicators={(inds) => updatePane(pane.id, (p) => ({ ...p, indicators: inds }))}
                  showVolumeProfile={pane.showVolumeProfile}
                  drawings={pane.drawings || []}
                  onUpdateDrawings={(drws: DrawingObject[]) => updatePane(pane.id, (p) => ({ ...p, drawings: drws }))}
                  objectGroups={pane.objectGroups || []}
                  onUpdateObjectGroups={(grps: ObjectTreeGroup[]) => updatePane(pane.id, (p) => ({ ...p, objectGroups: grps }))}
                  formulaExpression={pane.formulaExpression}
                  onChangeFormulaExpression={(expr) => updatePane(pane.id, (p) => ({ ...p, formulaExpression: expr }))}
                  extendedHours={pane.extendedHours ?? true}
                  onToggleExtendedHours={(eth) => updatePane(pane.id, (p) => ({ ...p, extendedHours: eth }))}
                  compareSymbols={pane.compareSymbols || []}
                  onUpdateCompareSymbols={(syms) => updatePane(pane.id, (p) => ({ ...p, compareSymbols: syms }))}
                  onOpenCatalog={() => setCatalogTargetPaneId(pane.id)}
                  onOpenAlerts={(prefill) => {
                    setAlertPrefill(prefill || { symbol: pane.pair });
                    setIsAlertsOpen(true);
                  }}
                  onOpenStrategyTester={() => setActiveTab('backtest')}
                  isMaximized={maximizedPaneId === pane.id}
                  onToggleMaximize={() => setMaximizedPaneId(maximizedPaneId === pane.id ? null : pane.id)}
                  isActivePane={activePaneId === pane.id}
                  onFocusPane={() => setActivePaneId(pane.id)}
                  syncedCrosshair={syncSettings.syncCrosshair ? syncedCrosshair : null}
                  onCrosshairSync={(payload) => {
                    if (syncSettings.syncCrosshair) setSyncedCrosshair(payload);
                  }}
                  syncedViewWindow={syncSettings.syncDateRange ? syncedViewWindow : null}
                  onViewWindowSync={(win) => {
                    if (syncSettings.syncDateRange) setSyncedViewWindow(win);
                  }}
                  scoutOverlay={
                    scoutChartFocus &&
                    pane.pair === scoutChartFocus.pair &&
                    pane.timeframe === scoutChartFocus.timeframe
                      ? scoutChartFocus
                      : null
                  }
                />
              ) : (
                <TradingViewPane
                  paneId={pane.id}
                  pair={pane.pair}
                  timeframe={pane.timeframe}
                />
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Pop-Out Modal Pane */}
      {popoutPane && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pop-Out Chart View"
          className="fixed inset-0 z-[999990] bg-black/90 backdrop-blur-md p-3 sm:p-5 flex flex-col"
        >
          <div className="flex items-center justify-between pb-2">
            <span className="font-mono font-bold text-amber-300 text-xs">
              POP-OUT PANE · {popoutPane.pair} ({popoutPane.timeframe})
            </span>
            <button
              type="button"
              onClick={() => setPopoutPaneId(null)}
              className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs cursor-pointer flex items-center gap-1"
            >
              <X className="w-4 h-4" />
              <span>Close Pop-Out</span>
            </button>
          </div>
          <div className="flex-1 min-h-0">
            <UltimateChartCanvas
              id={`${popoutPane.id}-popout`}
              pair={popoutPane.pair}
              timeframe={popoutPane.timeframe}
              chartType={popoutPane.chartType || 'Candles'}
              onChangeChartType={(ct) => updatePane(popoutPane.id, (p) => ({ ...p, chartType: ct }))}
              indicators={popoutPane.indicators}
              onUpdateIndicators={(inds) => updatePane(popoutPane.id, (p) => ({ ...p, indicators: inds }))}
              showVolumeProfile={popoutPane.showVolumeProfile}
              drawings={popoutPane.drawings || []}
              onUpdateDrawings={(drws) => updatePane(popoutPane.id, (p) => ({ ...p, drawings: drws }))}
              objectGroups={popoutPane.objectGroups || []}
              onUpdateObjectGroups={(grps) => updatePane(popoutPane.id, (p) => ({ ...p, objectGroups: grps }))}
              formulaExpression={popoutPane.formulaExpression}
              onChangeFormulaExpression={(expr) => updatePane(popoutPane.id, (p) => ({ ...p, formulaExpression: expr }))}
              extendedHours={popoutPane.extendedHours ?? true}
              onToggleExtendedHours={(eth) => updatePane(popoutPane.id, (p) => ({ ...p, extendedHours: eth }))}
              compareSymbols={popoutPane.compareSymbols || []}
              onUpdateCompareSymbols={(syms) => updatePane(popoutPane.id, (p) => ({ ...p, compareSymbols: syms }))}
              onOpenCatalog={() => setCatalogTargetPaneId(popoutPane.id)}
              onOpenAlerts={(prefill) => {
                setAlertPrefill(prefill || { symbol: popoutPane.pair });
                setIsAlertsOpen(true);
              }}
              onOpenStrategyTester={() => {
                setPopoutPaneId(null);
                setActiveTab('backtest');
              }}
              isActivePane
              scoutOverlay={
                scoutChartFocus &&
                popoutPane.pair === scoutChartFocus.pair &&
                popoutPane.timeframe === scoutChartFocus.timeframe
                  ? scoutChartFocus
                  : null
              }
            />
          </div>
        </div>
      )}

      {/* Catalog Modal */}
      <IndicatorCatalogModal
        isOpen={Boolean(catalogTargetPaneId)}
        onClose={() => setCatalogTargetPaneId(null)}
        activeIndicators={
          panes.find((p) => p.id === catalogTargetPaneId)?.indicators || []
        }
        onAddIndicator={handleAddIndicatorToPane}
      />

      {/* Alert & Webhook Center Modal */}
      <AlertAndWebhookCenter
        isOpen={isAlertsOpen}
        onClose={() => setIsAlertsOpen(false)}
        currentSymbol={alertPrefill?.symbol || selectedPair}
        currentPrice={alertPrefill?.price}
        prefillDrawingPoints={alertPrefill?.drawingPoints}
      />

      {/* Save Layout Modal */}
      {showLayoutSaveModal && (
        <div className="fixed inset-0 z-[9999999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md glass-tile rounded-2xl p-5 border border-amber-500/30 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <span className="font-bold text-xs text-white">Save Custom Multi-Chart Workspace</span>
              <button type="button" onClick={() => setShowLayoutSaveModal(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="text-slate-400 block text-xs mb-1">Layout Name</label>
              <input
                type="text"
                value={layoutNameInput}
                onChange={(e) => setLayoutNameInput(e.target.value)}
                placeholder="e.g. Gold Multi-TF Matrix, 16-Chart Scalp Desk..."
                className="w-full bg-black/40 border border-white/15 rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-amber-400/50"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setShowLayoutSaveModal(false)}
                className="px-4 py-1.5 rounded-xl bg-white/10 text-slate-300 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveLayout}
                disabled={!layoutNameInput.trim()}
                className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 font-bold text-xs cursor-pointer shadow-[0_0_15px_rgba(245,158,11,0.3)]"
              >
                Save Layout
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
