import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pair, Timeframe } from '../types/trade';
import { useTrading } from '../context/TradingContext';
import { useConsent } from '../context/ConsentContext';
import {
  computeFibRetracementLevels,
  getPriceDecimalsForPair,
} from '../lib/scout/scoutEngine';
import { getStrategyIndicatorOption } from '../lib/scout/strategyIndicators';
import { classifyPriceDiscountPremium } from '../lib/charting/tradeMarkups';
import {
  buildScoutTradingViewStudies,
  buildTradingViewChartUrl,
  buildTradingViewStudyOverrides,
  buildTradingViewWidgetStudies,
  mapCatalogFavoritesToTradingViewStudies,
  MAX_TRADINGVIEW_STUDIES,
  readSavedCatalogFavorites,
  resolveTradingViewStudyKeys,
  TRADINGVIEW_STUDY_CATALOG,
  type TradingViewStudyCategory,
} from '../lib/charting/tradingViewStudies';
import {
  generateOdinLiveSmcPineScript,
  generateScoutSetupPineScript,
} from '../lib/charting/pineScriptGenerator';
import {
  applyScoutMarkupsToChartingLibrary,
  hasChartingLibraryDrawingApi,
} from '../lib/charting/tradingViewLibraryAdapter';
import {
  Maximize2,
  Minimize2,
  PlusCircle,
  CheckSquare,
  Layers,
  Clock,
  Shield,
  Ruler,
  Copy,
  Check,
  ArrowLeft,
  X,
  TrendingUp,
  TrendingDown,
  RotateCcw,
  SlidersHorizontal,
  FileCode2,
  Download,
  ExternalLink,
  Sparkles,
} from 'lucide-react';
import { OdinSigil } from './OdinSigil';

interface TradingViewWidgetProps {
  initialPair?: Pair;
  height?: string;
  showQuickLog?: boolean;
  onSwitchToLightweight?: () => void;
}

const PAIR_TV_SYMBOLS: Record<string, string> = {
  'EUR/USD': 'FX:EURUSD',
  'GBP/USD': 'FX:GBPUSD',
  'USD/JPY': 'FX:USDJPY',
  'USD/CAD': 'FX:USDCAD',
  'AUD/USD': 'FX:AUDUSD',
  'XAU/USD': 'OANDA:XAUUSD',
  'XAG/USD': 'OANDA:XAGUSD',
  'GBP/JPY': 'FX:GBPJPY',
  'USD/CHF': 'FX:USDCHF',
  'EUR/GBP': 'FX:EURGBP',
  'AUD/NZD': 'FX:AUDNZD',
  'BTC/USD': 'BINANCE:BTCUSDT',
};

const getTVSymbol = (pair: string): string => {
  if (PAIR_TV_SYMBOLS[pair]) return PAIR_TV_SYMBOLS[pair];
  const clean = pair.replace('/', '');
  if (pair.startsWith('XAU')) return `OANDA:${clean}`;
  if (pair.startsWith('XAG')) return `OANDA:${clean}`;
  if (pair.startsWith('BTC')) return `BINANCE:${clean}T`;
  return `FX:${clean}`;
};

const TF_RESOLUTIONS: Record<Timeframe, string> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '1h': '60',
  '4h': '240',
  '1D': 'D',
};

const VALID_TFS: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1D'];

function formatUtcTimestamp(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return 'Recent Swing';
  try {
    return new Date(ts).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  } catch {
    return 'Recent Swing';
  }
}

declare global {
  interface Window {
    TradingView?: {
      widget: new (config: Record<string, unknown>) => unknown;
    };
  }
}

export const TradingViewWidget: React.FC<TradingViewWidgetProps> = ({
  initialPair,
  height = 'calc(100vh - 170px)',
  showQuickLog = true,
}) => {
  const {
    selectedPair,
    setSelectedPair,
    availablePairs,
    openAddPairModal,
    openCreateTradeModal,
    settings,
    updateSettings,
    scoutChartFocus,
    clearScoutChartFocus,
    setActiveTab,
  } = useTrading();
  const { consent, updateThirdPartyEmbeds, openPreferences } = useConsent();

  const [activeTimeframe, setActiveTimeframe] = useState<Timeframe>('15m');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showRuleHelper, setShowRuleHelper] = useState(false);
  const [showIndicatorsMenu, setShowIndicatorsMenu] = useState(false);
  const [indicatorsNotice, setIndicatorsNotice] = useState<string | null>(null);
  const [showMarkupDock, setShowMarkupDock] = useState(Boolean(scoutChartFocus));
  const [autoApplyScoutStudies, setAutoApplyScoutStudies] = useState<boolean>(() => {
    if (typeof settings?.autoApplyScoutStudies === 'boolean') {
      return settings.autoApplyScoutStudies;
    }
    try {
      const saved = localStorage.getItem('odin_tv_auto_scout_studies_v1');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    if (typeof settings?.autoApplyScoutStudies === 'boolean') {
      setAutoApplyScoutStudies(settings.autoApplyScoutStudies);
    }
  }, [settings?.autoApplyScoutStudies]);
  const [pineMode, setPineMode] = useState<'SETUP' | 'LIVE'>('SETUP');
  const [showPinePreview, setShowPinePreview] = useState(false);
  const [fibScope, setFibScope] = useState<'HTF' | 'LTF'>('HTF');
  const [widgetLoadError, setWidgetLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const tvEntityIdsRef = useRef<string[]>([]);

  const currentPairForStudies = initialPair || selectedPair;
  const activeScoutForPair = useMemo(() => {
    if (!scoutChartFocus) return null;
    return scoutChartFocus.pair.trim().toUpperCase() === currentPairForStudies.trim().toUpperCase()
      ? scoutChartFocus
      : null;
  }, [scoutChartFocus, currentPairForStudies]);

  const preferredStudyKeys = useMemo(() => resolveTradingViewStudyKeys(settings), [settings]);
  const {
    studyKeys: activeStudyKeys,
    autoAddedKeys: scoutAutoAddedKeys,
    nonNativeKeys: scoutNonNativeKeys,
  } = useMemo(
    () =>
      buildScoutTradingViewStudies(
        activeScoutForPair,
        preferredStudyKeys,
        autoApplyScoutStudies,
        activeScoutForPair?.strategyIndicatorKeys
      ),
    [activeScoutForPair, preferredStudyKeys, autoApplyScoutStudies]
  );
  const studiesSignature = activeStudyKeys.join(',');

  const toggleAutoApplyScoutStudies = () => {
    const next = !autoApplyScoutStudies;
    setAutoApplyScoutStudies(next);
    try {
      localStorage.setItem('odin_tv_auto_scout_studies_v1', String(next));
    } catch {
      // Ignore storage restrictions
    }
    updateSettings?.({ autoApplyScoutStudies: next });
  };

  const toggleTradingViewStudy = (key: string) => {
    const exists = preferredStudyKeys.includes(key);
    let next: string[];
    if (exists) {
      next = preferredStudyKeys.filter((k) => k !== key);
      setIndicatorsNotice(null);
    } else if (preferredStudyKeys.length >= MAX_TRADINGVIEW_STUDIES) {
      setIndicatorsNotice(`TradingView toolbar supports up to ${MAX_TRADINGVIEW_STUDIES} preset studies.`);
      return;
    } else {
      next = [...preferredStudyKeys, key];
      setIndicatorsNotice(null);
    }
    updateSettings?.({ tradingViewStudies: next });
  };

  const handleSyncCatalogFavorites = () => {
    const saved = readSavedCatalogFavorites();
    if (!saved || saved.length === 0) {
      setIndicatorsNotice('No saved favorites found in the local Indicator Catalog yet.');
      return;
    }
    const { studyKeys, unsupportedFavorites } = mapCatalogFavoritesToTradingViewStudies(saved);
    if (studyKeys.length === 0) {
      setIndicatorsNotice(
        `Saved favorites (${unsupportedFavorites.join(', ')}) are local-only ICT/profile overlays. Use the Pine Script v5 generator in the dock to run them natively inside TradingView.`
      );
      return;
    }
    const merged = Array.from(new Set([...preferredStudyKeys, ...studyKeys])).slice(
      0,
      MAX_TRADINGVIEW_STUDIES
    );
    updateSettings?.({ tradingViewStudies: merged });
    setIndicatorsNotice(
      unsupportedFavorites.length > 0
        ? `Added ${studyKeys.length} TradingView indicator(s). Use Pine Script v5 for: ${unsupportedFavorites.join(', ')}.`
        : `Synced ${studyKeys.length} favorite indicator(s) onto TradingView.`
    );
  };

  // Interactive Fib Retracement Tool inputs
  const [fibHighInput, setFibHighInput] = useState<string>('');
  const [fibLowInput, setFibLowInput] = useState<string>('');
  const [fibDirection, setFibDirection] = useState<'BULLISH' | 'BEARISH'>('BULLISH');

  const lastAppliedFocusKeyRef = useRef<string | null>(null);
  const containerId = useRef(`tradingview_${Math.random().toString(36).substring(2, 9)}`);

  const currentPair = initialPair || selectedPair;
  const decimals = useMemo(() => {
    const sample =
      scoutChartFocus?.htfSwingHigh?.price ??
      scoutChartFocus?.swingHigh?.price ??
      (Number.isFinite(Number(fibHighInput)) && Number(fibHighInput) > 0
        ? Number(fibHighInput)
        : undefined);
    return getPriceDecimalsForPair(currentPair, sample);
  }, [currentPair, scoutChartFocus?.htfSwingHigh?.price, scoutChartFocus?.swingHigh?.price, fibHighInput]);

  // Sync TradingView symbol, timeframe, and Scout HTF Swing High / Swing Low / Fib markup whenever Scout opens a chart
  useEffect(() => {
    if (!scoutChartFocus) {
      lastAppliedFocusKeyRef.current = null;
      return;
    }

    const focusKey = `${scoutChartFocus.alertId}:${scoutChartFocus.createdAt}`;
    if (lastAppliedFocusKeyRef.current === focusKey) return;
    lastAppliedFocusKeyRef.current = focusKey;

    if (!initialPair && scoutChartFocus.pair && scoutChartFocus.pair !== selectedPair) {
      setSelectedPair(scoutChartFocus.pair);
    }
    if (VALID_TFS.includes(scoutChartFocus.timeframe)) {
      setActiveTimeframe(scoutChartFocus.timeframe);
    }

    const targetHigh = scoutChartFocus.htfSwingHigh ?? scoutChartFocus.swingHigh;
    const targetLow = scoutChartFocus.htfSwingLow ?? scoutChartFocus.swingLow;
    const d = getPriceDecimalsForPair(
      scoutChartFocus.pair,
      targetHigh?.price ?? targetLow?.price
    );
    if (targetHigh) {
      setFibHighInput(targetHigh.price.toFixed(d));
    }
    if (targetLow) {
      setFibLowInput(targetLow.price.toFixed(d));
    }
    setFibScope('HTF');
    setFibDirection(scoutChartFocus.direction);
    setPineMode('SETUP');
    setShowMarkupDock(true);
  }, [scoutChartFocus, initialPair, selectedPair, setSelectedPair]);

  const computedFibLevels = useMemo(() => {
    const hi = Number.parseFloat(fibHighInput);
    const lo = Number.parseFloat(fibLowInput);
    if (Number.isFinite(hi) && Number.isFinite(lo) && hi > 0 && lo > 0 && hi !== lo) {
      return computeFibRetracementLevels(hi, lo, fibDirection, decimals);
    }
    if (fibScope === 'HTF' && activeScoutForPair?.htfFibLevels && activeScoutForPair.htfFibLevels.length > 0) {
      return activeScoutForPair.htfFibLevels;
    }
    return activeScoutForPair?.fibLevels ?? [];
  }, [fibHighInput, fibLowInput, fibDirection, decimals, fibScope, activeScoutForPair]);

  const categorizedMarkups = useMemo(() => {
    const empty = {
      bosMss: [] as Array<{ id: string; label: string; price: number; color: string; isBos: boolean }>,
      orderBlocks: [] as Array<{ id: string; label: string; bottom: number; top: number; status?: string; color: string }>,
      fvgs: [] as Array<{ id: string; label: string; bottom: number; top: number; status?: string; color: string }>,
      ifvgs: [] as Array<{ id: string; label: string; bottom: number; top: number; status?: string; color: string }>,
      supplyDemand: [] as Array<{ id: string; label: string; bottom: number; top: number; status?: string; color: string }>,
      htfZones: [] as Array<{ id: string; label: string; bottom: number; top: number; color: string }>,
      swings: [] as Array<{ id: string; label: string; price: number; color: string }>,
      liquidity: [] as Array<{ id: string; label: string; price: number; color: string }>,
      plan: [] as Array<{ id: string; label: string; price: number }>,
    };
    if (!activeScoutForPair) return empty;

    for (const ov of activeScoutForPair.overlays) {
      if (ov.kind === 'line') {
        const lowerLabel = ov.label.toLowerCase();
        if (ov.category === 'BOS' || ov.category === 'MSS' || ov.id.includes('mss') || ov.id.includes('bos')) {
          empty.bosMss.push({
            id: ov.id,
            label: ov.label,
            price: ov.price,
            color: ov.color,
            isBos: ov.category === 'BOS' || ov.id.includes('bos'),
          });
        } else if (ov.category === 'LIQUIDITY' || ov.id.includes('liq') || lowerLabel.includes('sweep')) {
          empty.liquidity.push({ id: ov.id, label: ov.label, price: ov.price, color: ov.color });
        } else if (
          ov.category === 'PLAN' ||
          ov.id === 'ov-entry' ||
          ov.id === 'ov-sl' ||
          ov.id === 'ov-tp' ||
          ov.id === 'ov-exit'
        ) {
          empty.plan.push({ id: ov.id, label: ov.label, price: ov.price });
        }
      } else if (ov.kind === 'zone') {
        const lowerLabel = ov.label.toLowerCase();
        if (ov.category === 'HTF_ZONE') {
          empty.htfZones.push({ id: ov.id, label: ov.label, bottom: ov.bottom, top: ov.top, color: ov.color });
        } else if (ov.category === 'IFVG' || lowerLabel.includes('ifvg')) {
          empty.ifvgs.push({ id: ov.id, label: ov.label, bottom: ov.bottom, top: ov.top, status: ov.status, color: ov.color });
        } else if (ov.category === 'FVG' || lowerLabel.includes('fvg')) {
          empty.fvgs.push({ id: ov.id, label: ov.label, bottom: ov.bottom, top: ov.top, status: ov.status, color: ov.color });
        } else if (ov.category === 'OB' || lowerLabel.includes('order block') || lowerLabel.includes(' ob')) {
          empty.orderBlocks.push({ id: ov.id, label: ov.label, bottom: ov.bottom, top: ov.top, status: ov.status, color: ov.color });
        } else if (
          ov.category === 'SUPPLY_DEMAND' ||
          lowerLabel.includes('supply') ||
          lowerLabel.includes('demand')
        ) {
          empty.supplyDemand.push({ id: ov.id, label: ov.label, bottom: ov.bottom, top: ov.top, status: ov.status, color: ov.color });
        }
      } else if (ov.kind === 'marker') {
        if (ov.category === 'LIQUIDITY' || ov.label.toLowerCase().includes('sweep')) {
          empty.liquidity.push({ id: ov.id, label: ov.label, price: ov.price, color: ov.color });
        } else if (ov.category === 'SWING' || /^(HH|HL|LH|LL|SH|SL)\b/.test(ov.label)) {
          empty.swings.push({ id: ov.id, label: ov.label, price: ov.price, color: ov.color });
        }
      }
    }

    return empty;
  }, [activeScoutForPair]);

  const fibRangeBounds = useMemo(() => {
    const hi = Number.parseFloat(fibHighInput);
    const lo = Number.parseFloat(fibLowInput);
    if (Number.isFinite(hi) && Number.isFinite(lo) && hi > 0 && lo > 0 && hi !== lo) {
      const high = Math.max(hi, lo);
      const low = Math.min(hi, lo);
      return { high, low, eq: (high + low) / 2 };
    }
    const refHi = fibScope === 'HTF' ? (activeScoutForPair?.htfSwingHigh ?? activeScoutForPair?.swingHigh) : (activeScoutForPair?.ltfSwingHigh ?? activeScoutForPair?.swingHigh);
    const refLo = fibScope === 'HTF' ? (activeScoutForPair?.htfSwingLow ?? activeScoutForPair?.swingLow) : (activeScoutForPair?.ltfSwingLow ?? activeScoutForPair?.swingLow);
    if (refHi && refLo) {
      const high = Math.max(refHi.price, refLo.price);
      const low = Math.min(refHi.price, refLo.price);
      return { high, low, eq: (high + low) / 2 };
    }
    return null;
  }, [fibHighInput, fibLowInput, fibScope, activeScoutForPair]);

  const handleCopyPrice = (id: string, value: number | string) => {
    const text = String(value);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedId(id);
    setTimeout(() => {
      setCopiedId((prev) => (prev === id ? null : prev));
    }, 1400);
  };

  const applyFibScope = (scope: 'HTF' | 'LTF') => {
    setFibScope(scope);
    if (!activeScoutForPair) return;
    const targetHi =
      scope === 'HTF'
        ? activeScoutForPair.htfSwingHigh ?? activeScoutForPair.swingHigh
        : activeScoutForPair.ltfSwingHigh ?? activeScoutForPair.swingHigh;
    const targetLo =
      scope === 'HTF'
        ? activeScoutForPair.htfSwingLow ?? activeScoutForPair.swingLow
        : activeScoutForPair.ltfSwingLow ?? activeScoutForPair.swingLow;
    if (targetHi) setFibHighInput(targetHi.price.toFixed(decimals));
    if (targetLo) setFibLowInput(targetLo.price.toFixed(decimals));
    setFibDirection(activeScoutForPair.direction);
  };

  const handleResetFibToScout = () => {
    applyFibScope(fibScope);
  };

  // Fullscreen escape key & window resize dispatch
  useEffect(() => {
    if (!isFullscreen) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Immediately focus parent window so ESC works without requiring a click first
    window.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setIsFullscreen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('keydown', handleKeyDown, true);

    const handleMouseMove = () => {
      if (document.activeElement?.tagName === 'IFRAME') {
        window.focus();
      }
    };
    window.addEventListener('mousemove', handleMouseMove);

    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('mousemove', handleMouseMove);
    };
  }, [isFullscreen]);

  useEffect(() => {
    const timer = setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
    }, 100);
    return () => clearTimeout(timer);
  }, [isFullscreen, showMarkupDock]);

  useEffect(() => {
    if (!consent.thirdPartyEmbeds) {
      return;
    }

    let script: HTMLScriptElement | null = null;
    let existingScriptRef: HTMLScriptElement | null = null;
    let isCancelled = false;

    const renderWidget = () => {
      if (isCancelled) return;
      const el = document.getElementById(containerId.current);
      if (!el || !window.TradingView) return;

      el.innerHTML = '';
      setWidgetLoadError(null);

      try {
        const widget = new window.TradingView.widget({
          autosize: true,
          symbol: getTVSymbol(currentPair),
          interval: TF_RESOLUTIONS[activeTimeframe] || '15',
          timezone: 'Etc/UTC',
          theme: 'dark',
          style: '1',
          locale: 'en',
          toolbar_bg: '#0e1420',
          enable_publishing: false,
          // Keep TradingView's left-rail drawing tools (including Fib Retracement) always visible
          hide_side_toolbar: false,
          allow_symbol_change: true,
          container_id: containerId.current,
          save_image: true,
          studies: buildTradingViewWidgetStudies(activeStudyKeys),
          studies_overrides: buildTradingViewStudyOverrides(),
          enabled_features: ['study_templates'],
          overrides: {
            'paneProperties.background': '#0b0f17',
            'paneProperties.vertGridProperties.color': '#161f30',
            'paneProperties.horzGridProperties.color': '#161f30',
            'scalesProperties.textColor': '#94a3b8',
          },
        });

        // If a licensed TradingView Charting Library SDK is loaded, draw Scout shapes natively inside the chart
        if (activeScoutForPair && hasChartingLibraryDrawingApi(widget)) {
          widget.onChartReady?.(() => {
            if (isCancelled) return;
            void applyScoutMarkupsToChartingLibrary(
              widget,
              activeScoutForPair,
              activeStudyKeys,
              tvEntityIdsRef.current
            ).then((ids) => {
              if (!isCancelled) tvEntityIdsRef.current = ids;
            });
          });
        }
      } catch (err: any) {
        console.error('TradingView widget creation error:', err);
        setWidgetLoadError(err?.message || 'Unable to initialize TradingView widget.');
      }
    };

    const handleScriptError = () => {
      if (!isCancelled) {
        setWidgetLoadError(
          'TradingView external chart script could not be loaded. Check connectivity or switch to Multi-Chart Grid.'
        );
      }
    };

    // Use a small delay so portalled layout and container dimensions are computed
    const mountTimer = setTimeout(() => {
      if (window.TradingView) {
        renderWidget();
      } else {
        const existingScript = document.getElementById('tradingview-widget-script') as HTMLScriptElement | null;
        if (!existingScript) {
          script = document.createElement('script');
          script.id = 'tradingview-widget-script';
          script.src = 'https://s3.tradingview.com/tv.js';
          script.type = 'text/javascript';
          script.async = true;
          script.onload = () => {
            if (!isCancelled) renderWidget();
          };
          script.onerror = handleScriptError;
          document.head.appendChild(script);
        } else {
          existingScriptRef = existingScript;
          existingScript.addEventListener('load', renderWidget);
          existingScript.addEventListener('error', handleScriptError);
        }
      }
    }, 60);

    return () => {
      isCancelled = true;
      clearTimeout(mountTimer);
      if (existingScriptRef) {
        existingScriptRef.removeEventListener('load', renderWidget);
        existingScriptRef.removeEventListener('error', handleScriptError);
      }
    };
  }, [consent.thirdPartyEmbeds, currentPair, activeTimeframe, isFullscreen, reloadNonce, studiesSignature, activeScoutForPair?.alertId]);

  const handleQuickLog = () => {
    const isLtf = activeTimeframe === '1m' || activeTimeframe === '5m';
    const isMtf = activeTimeframe === '15m' || activeTimeframe === '1h';
    openCreateTradeModal({
      pair: currentPair,
      timeframeLTF: isLtf ? (activeTimeframe as '1m' | '5m') : '5m',
      timeframeMTF: isMtf ? (activeTimeframe as '15m' | '1h') : '15m',
      timeframeHTF: '4h',
      date: new Date().toISOString().split('T')[0],
      timeUTC: new Date().toISOString().substring(11, 16),
    });
  };

  const timeframes: { tf: Timeframe; tier: string }[] = [
    { tf: '1m', tier: 'LTF Entry' },
    { tf: '5m', tier: 'LTF Entry' },
    { tf: '15m', tier: 'MTF POI' },
    { tf: '1h', tier: 'MTF POI' },
    { tf: '4h', tier: 'HTF Bias' },
    { tf: '1D', tier: 'Macro' },
  ];

  const chartContent = (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-[99999999] w-screen h-screen bg-[#070a12] flex flex-col m-0 p-0 shadow-none overflow-hidden select-none'
          : 'relative w-full glass-tile rounded-2xl flex flex-col overflow-hidden transition-all duration-150'
      }
      style={
        isFullscreen
          ? {
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              width: '100vw',
              height: '100vh',
              zIndex: 99999999,
              margin: 0,
              padding: 0,
            }
          : { minHeight: '520px', height }
      }
    >
      {/* Chart Control Toolbar */}
      <div
        onMouseEnter={() => window.focus()}
        onClick={() => window.focus()}
        className={`flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 px-3 sm:px-5 py-2.5 sm:py-3 border-b border-white/[0.08] ${
          isFullscreen ? 'bg-black/95 backdrop-blur-2xl' : 'bg-black/40 backdrop-blur-xl'
        }`}
      >
        {/* Left: Horizontally Scrollable Pair Switcher */}
        <div className="flex items-center gap-2 min-w-0 max-w-full overflow-x-auto scroll-strip pb-0.5 sm:pb-0">
          <OdinSigil size="xs" className="border border-amber-400/40 shrink-0" />
          <span className="text-xs font-semibold text-slate-300 font-mono shrink-0">Pairs:</span>
          <div className="inline-flex rounded-xl bg-black/40 p-0.5 border border-white/10 backdrop-blur-md overflow-x-auto scroll-strip max-w-full sm:max-w-[550px]">
            {availablePairs.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setSelectedPair(p)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  currentPair === p
                    ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 shadow-[0_0_12px_rgba(245,158,11,0.4)]'
                    : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                {p}
                {p === 'XAU/USD' && <span className="ml-1 text-[10px] text-amber-200">Gold</span>}
                {p === 'XAG/USD' && <span className="ml-1 text-[10px] text-slate-300">Silver</span>}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={openAddPairModal}
            className="px-2.5 py-1.5 text-xs rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-400/30 font-semibold flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0"
            title="Add Gold, Silver, or custom pairs"
          >
            <PlusCircle className="w-3.5 h-3.5 text-amber-400" />
            <span>Add Pair</span>
          </button>
        </div>

        {/* Center: Horizontally Scrollable Timeframe Toggles */}
        <div className="flex items-center gap-2 min-w-0 max-w-full overflow-x-auto scroll-strip pb-0.5 sm:pb-0">
          <div className="glass-icon-box w-7 h-7 text-amber-400 shrink-0">
            <Clock className="w-3.5 h-3.5" />
          </div>
          <span className="text-xs font-semibold text-slate-300 font-mono shrink-0">TF:</span>
          <div className="inline-flex rounded-xl bg-black/40 p-0.5 border border-white/10 backdrop-blur-md shrink-0">
            {timeframes.map(({ tf, tier }) => (
              <button
                key={tf}
                type="button"
                onClick={() => setActiveTimeframe(tf)}
                title={`${tf} (${tier})`}
                className={`px-2.5 py-1.5 text-xs font-mono transition-all whitespace-nowrap shrink-0 cursor-pointer rounded-lg ${
                  activeTimeframe === tf
                    ? 'bg-amber-400 text-slate-950 font-bold shadow-[0_0_10px_rgba(251,191,36,0.5)]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>

        {/* Right: Actions & Helpers */}
        <div className="flex items-center gap-2 overflow-x-auto scroll-strip max-w-full">
          <button
            type="button"
            aria-pressed={showIndicatorsMenu}
            onClick={() => {
              setShowIndicatorsMenu((v) => !v);
              setShowRuleHelper(false);
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border transition-all cursor-pointer backdrop-blur-md whitespace-nowrap shrink-0 ${
              showIndicatorsMenu
                ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50 shadow-[0_0_12px_rgba(16,185,129,0.25)]'
                : 'bg-white/[0.05] text-slate-300 border-white/10 hover:text-white hover:bg-white/[0.1]'
            }`}
            title="Select preferred indicators to load directly on TradingView charts"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>TV Indicators</span>
            {activeStudyKeys.length > 0 && (
              <span className="px-1.5 py-0.2 rounded bg-emerald-500/25 text-emerald-200 text-[10px] font-mono tabular-nums">
                {activeStudyKeys.length}
              </span>
            )}
          </button>

          {scoutAutoAddedKeys.length > 0 && (
            <span
              data-testid="tv-scout-autostudy-badge"
              className="hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-200 text-[10px] font-mono whitespace-nowrap shrink-0"
              title={`Auto-loaded native TradingView indicators for this Scout setup: ${scoutAutoAddedKeys.join(', ')}`}
            >
              <Sparkles className="w-3 h-3 text-amber-300" aria-hidden="true" />
              <span>+{scoutAutoAddedKeys.length} Scout</span>
            </span>
          )}

          <button
            type="button"
            onClick={() => setShowMarkupDock((v) => !v)}
            aria-pressed={showMarkupDock}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border transition-all cursor-pointer backdrop-blur-md whitespace-nowrap shrink-0 ${
              showMarkupDock
                ? 'bg-amber-500/20 text-amber-200 border-amber-400/50 shadow-[0_0_12px_rgba(245,158,11,0.25)]'
                : 'bg-white/[0.05] text-slate-300 border-white/10 hover:text-white hover:bg-white/[0.1]'
            }`}
            title="Toggle Swing High/Low & Fib Retracement Tool"
          >
            <Ruler className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
            <span>Fib &amp; Swings</span>
            {activeScoutForPair && (
              <span className="ml-0.5 px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-200 text-[10px] font-mono">
                {activeScoutForPair.source === 'BACKTEST' ? 'BACKTEST' : 'SCOUT'}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setShowRuleHelper(!showRuleHelper);
              setShowIndicatorsMenu(false);
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl border transition-all cursor-pointer backdrop-blur-md whitespace-nowrap shrink-0 ${
              showRuleHelper
                ? 'bg-amber-500/20 text-amber-300 border-amber-400/50 shadow-[0_0_12px_rgba(245,158,11,0.25)]'
                : 'bg-white/[0.05] text-slate-300 border-white/10 hover:text-white hover:bg-white/[0.1]'
            }`}
            title="Toggle POI & Rule Confluence Quick Card"
          >
            <CheckSquare className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Confluence Guide</span>
          </button>

          {showQuickLog && (
            <button
              type="button"
              onClick={handleQuickLog}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs rounded-xl shadow-[0_0_15px_rgba(245,158,11,0.35)] transition-all cursor-pointer active:scale-95 whitespace-nowrap shrink-0"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>Log Setup</span>
            </button>
          )}

          {isFullscreen ? (
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs shadow-[0_0_20px_rgba(245,158,11,0.5)] transition-all cursor-pointer active:scale-95 whitespace-nowrap shrink-0"
              title="Exit Fullscreen (or press ESC)"
            >
              <Minimize2 className="w-3.5 h-3.5 text-slate-950" />
              <span>Exit Fullscreen</span>
              <kbd className="px-1.5 py-0.5 bg-black/30 text-slate-950 rounded font-mono text-[10px] font-bold hidden sm:inline">
                ESC
              </kbd>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsFullscreen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold text-slate-300 hover:text-white bg-white/[0.05] hover:bg-white/[0.1] border-white/10 transition-all cursor-pointer whitespace-nowrap shrink-0"
              title="Cover entire tab in Fullscreen View"
            >
              <Maximize2 className="w-3.5 h-3.5 text-amber-400" />
              <span>Fullscreen</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Pure TradingView Chart + Integrated Pine Script v5 & Fib Dock */}
      <div className="relative flex-1 min-h-0 flex flex-col lg:flex-row w-full bg-black/60">
        <div className="relative flex-1 min-h-[340px] w-full h-full flex flex-col">
          <div className="relative flex-1 min-h-[260px] w-full">
            {!consent.thirdPartyEmbeds ? (
                <div className="w-full h-full min-h-[260px] flex flex-col items-center justify-center p-6 text-center space-y-4">
                  <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-400/35 text-amber-300">
                    <Shield className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <div className="space-y-1.5 max-w-md">
                    <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono">
                      TradingView External Embed Paused
                    </h3>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      External TradingView charts load scripts and cookies from{' '}
                      <code className="text-amber-300 font-mono">s3.tradingview.com</code>. Grant Third-Party Embed consent
                      to enable live TradingView charts with your indicators.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => updateThirdPartyEmbeds(true)}
                      className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                    >
                      Enable TradingView Charts
                    </button>
                    <button
                      type="button"
                      onClick={openPreferences}
                      className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-slate-100 font-semibold text-xs cursor-pointer"
                    >
                      Cookie Preferences
                    </button>
                  </div>
                </div>
              ) : widgetLoadError ? (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-3">
                  <p className="text-xs font-mono text-amber-300 max-w-md">{widgetLoadError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setWidgetLoadError(null);
                      setReloadNonce((n) => n + 1);
                    }}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    Retry Chart Load
                  </button>
                </div>
              ) : (
                <div id={containerId.current} data-testid="tradingview-widget-container" className="w-full h-full" />
              )}
            </div>

          {/* Floating ESC Exit Badge in Fullscreen */}
          {isFullscreen && (
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              onMouseEnter={() => window.focus()}
              className="absolute bottom-5 right-5 z-40 px-3.5 py-2 rounded-xl bg-black/90 hover:bg-black text-slate-200 hover:text-amber-300 border border-amber-500/40 text-xs font-mono shadow-[0_4px_30px_rgba(0,0,0,0.85)] backdrop-blur-2xl flex items-center gap-2.5 cursor-pointer transition-all hover:scale-105 active:scale-95"
              title="Click or press ESC to exit full screen mode"
            >
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
              <span className="font-semibold text-white">Exit Fullscreen</span>
              <span className="text-slate-400 hidden sm:inline">·</span>
              <kbd className="hidden sm:inline px-1.5 py-0.5 bg-amber-500/20 text-amber-300 border border-amber-500/40 rounded text-[10px] font-bold">
                ESC
              </kbd>
            </button>
          )}

          {/* Preferred TradingView Indicators Popover */}
          {showIndicatorsMenu && (
            <div
              data-testid="tv-indicators-popover"
              role="dialog"
              aria-label="Preferred TradingView Indicators"
              className="absolute top-3 right-3 z-30 w-[calc(100%-1.5rem)] sm:w-96 max-h-[82%] overflow-y-auto glass-tile rounded-2xl p-4 text-xs text-slate-200 shadow-2xl border border-emerald-400/35 space-y-3"
            >
              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                  TradingView Preferred Indicators
                </span>
                <button
                  type="button"
                  aria-label="Close TradingView Indicators"
                  onClick={() => setShowIndicatorsMenu(false)}
                  className="text-slate-400 hover:text-white text-base leading-none cursor-pointer"
                >
                  ×
                </button>
              </div>

              <p className="text-[11px] text-slate-300 leading-relaxed">
                Selected indicators load automatically inside all TradingView charts and persist across sessions.
                Changes you make directly inside TradingView (drawings, Fib style, extra studies) are also remembered.
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  aria-pressed={autoApplyScoutStudies}
                  onClick={toggleAutoApplyScoutStudies}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1 ${
                    autoApplyScoutStudies
                      ? 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                      : 'bg-white/5 border-white/10 text-slate-300'
                  }`}
                >
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  <span>Auto-load Scout Indicators</span>
                </button>
                <button
                  type="button"
                  onClick={handleSyncCatalogFavorites}
                  className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-slate-200 font-semibold text-[11px] cursor-pointer"
                >
                  Sync Catalog Favorites
                </button>
                {preferredStudyKeys.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      updateSettings?.({ tradingViewStudies: [] });
                      setIndicatorsNotice('Cleared preferred indicators from TradingView.');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 text-[11px] cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>

              {activeScoutForPair && (activeScoutForPair.strategyName || scoutNonNativeKeys.length > 0) && (
                <div className="rounded-lg bg-amber-500/10 border border-amber-400/30 px-2.5 py-1.5 text-[11px] text-amber-100 space-y-0.5">
                  {activeScoutForPair.strategyName && (
                    <div>
                      Scout Strategy: <span className="font-semibold text-amber-200">{activeScoutForPair.strategyName}</span>
                    </div>
                  )}
                  {scoutNonNativeKeys.length > 0 && (
                    <div className="text-[10px] text-amber-200/90">
                      Runs in Scout + Pine Script v5 (not a free TradingView built-in):{' '}
                      {scoutNonNativeKeys
                        .map((k) => getStrategyIndicatorOption(k)?.shortLabel || k)
                        .join(', ')}.
                    </div>
                  )}
                </div>
              )}

              {indicatorsNotice && (
                <div
                  role="status"
                  className="rounded-lg bg-emerald-500/10 border border-emerald-400/30 px-2.5 py-1.5 text-[11px] text-emerald-200"
                >
                  {indicatorsNotice}
                </div>
              )}

              {(['Trend', 'Volatility', 'Momentum', 'Volume'] as TradingViewStudyCategory[]).map((category) => (
                <div key={category} className="space-y-1.5">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                    {category}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {TRADINGVIEW_STUDY_CATALOG.filter((item) => item.category === category).map((item) => {
                      const isPreferred = preferredStudyKeys.includes(item.key);
                      const isScoutAuto = scoutAutoAddedKeys.includes(item.key);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          aria-pressed={isPreferred || isScoutAuto}
                          onClick={() => toggleTradingViewStudy(item.key)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-colors cursor-pointer ${
                            isPreferred
                              ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-100 font-bold'
                              : isScoutAuto
                                ? 'bg-amber-500/20 border-amber-400/50 text-amber-100 font-semibold'
                                : 'bg-black/45 border-white/10 text-slate-300 hover:border-white/25 hover:text-white'
                          }`}
                        >
                          {item.label}
                          {isScoutAuto ? ' · Scout' : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              <p className="text-[10px] text-slate-400 leading-snug pt-2 border-t border-white/10">
                Emerald = your saved TradingView indicators · Amber = auto-loaded for the active Scout setup. For OB,
                FVG/iFVG, S&amp;D, BOS/MSS, Liquidity, and Fib 0/0.5/1 directly inside TradingView, copy the generated
                <strong> Pine Script v5</strong> in the <strong>Fib &amp; Swings</strong> dock.
              </p>
            </div>
          )}

          {/* Confluence Floating Guide Overlay */}
          {showRuleHelper && (
            <div className="absolute top-3 right-3 z-20 w-[calc(100%-1.5rem)] sm:w-80 max-h-[82%] overflow-y-auto glass-tile rounded-2xl p-4 text-xs text-slate-200 shadow-2xl animate-in fade-in border border-amber-400/30">
              <div className="flex items-center justify-between pb-2 border-b border-white/10 mb-2.5">
                <span className="font-bold text-amber-400 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5" />
                  ODIN Entry Checklist (§6)
                </span>
                <button
                  type="button"
                  onClick={() => setShowRuleHelper(false)}
                  className="text-slate-400 hover:text-white text-base leading-none cursor-pointer"
                >
                  ×
                </button>
              </div>
              <ul className="space-y-1.5 text-[11px] leading-relaxed text-slate-300">
                <li className="flex items-start gap-2">
                  <span className="text-amber-400 font-bold">1.</span>
                  <span>Market structure &amp; trend align with HTF bias</span>
                </li>
                <li className="flex items-start gap-1.5">
                  <span className="text-emerald-400 font-bold">2.</span>
                  <span>Entry setup matches your active playbook</span>
                </li>
                <li className="flex items-start gap-1.5">
                  <span className="text-emerald-400 font-bold">3.</span>
                  <span>Zone confluence &amp; volume / momentum confirmation</span>
                </li>
                <li className="flex items-start gap-1.5">
                  <span className="text-emerald-400 font-bold">4.</span>
                  <span>Key level reaction, breakout, or sweep confirmed</span>
                </li>
                <li className="flex items-start gap-1.5">
                  <span className="text-emerald-400 font-bold">5.</span>
                  <span>Lower-timeframe entry trigger confirmed</span>
                </li>
                <li className="flex items-start gap-1.5">
                  <span className="text-emerald-400 font-bold">6.</span>
                  <span>Inside your configured trading session window</span>
                </li>
                <li className="flex items-start gap-1.5">
                  <span className="text-emerald-400 font-bold">7.</span>
                  <span>No high-impact news blackout active</span>
                </li>
                <li className="flex items-start gap-1.5">
                  <span className="text-emerald-400 font-bold">8.</span>
                  <span>Risk-to-Reward ≥ 1:{settings.tradePlan?.minTargetRR ?? 2}</span>
                </li>
              </ul>
              <div className="mt-3 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[10px] text-slate-400">
                <span>
                  Risk: {settings.tradePlan?.minRiskPercent ?? 0.5}%–{settings.tradePlan?.maxRiskPercent ?? 1.0}%
                </span>
                <span className="text-rose-400 font-medium">Max {settings.maxDailyLosses} losses / day</span>
              </div>
            </div>
          )}
        </div>

        {/* Scout Swing High/Low Markup & Fib Retracement Tool Dock */}
        {showMarkupDock && (
          <aside
            data-testid="tv-scout-markup-dock"
            className="w-full lg:w-88 xl:w-96 shrink-0 border-t lg:border-t-0 lg:border-l border-white/10 bg-[#080d17]/95 backdrop-blur-xl overflow-y-auto p-3.5 space-y-3 text-xs max-h-[360px] lg:max-h-none"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
              <div className="flex items-center gap-2 min-w-0">
                <Ruler className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                <span className="font-bold text-white uppercase tracking-wider font-mono truncate">
                  TradingView Markup &amp; Fib
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {scoutChartFocus && (
                  <button
                    type="button"
                    onClick={() =>
                      setActiveTab(scoutChartFocus.source === 'BACKTEST' ? 'backtest' : 'scout')
                    }
                    className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowLeft className="w-3 h-3" aria-hidden="true" />
                    <span>{scoutChartFocus.source === 'BACKTEST' ? 'Backtest' : 'Scout'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowMarkupDock(false)}
                  aria-label="Close Markup Dock"
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {activeScoutForPair ? (
              <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-amber-200 font-mono">
                    {activeScoutForPair.pair} · {activeScoutForPair.timeframe}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                      activeScoutForPair.direction === 'BULLISH'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                        : 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                    }`}
                  >
                    {activeScoutForPair.direction}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-200 font-medium truncate">
                    {activeScoutForPair.primaryLabel}
                  </p>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {activeScoutForPair.entryZone && (
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[9px] font-bold border ${
                          activeScoutForPair.entryZone === 'DISCOUNT'
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                            : activeScoutForPair.entryZone === 'PREMIUM'
                              ? 'bg-rose-500/20 text-rose-300 border-rose-400/40'
                              : 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                        }`}
                      >
                        {activeScoutForPair.entryZone}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={clearScoutChartFocus}
                      className="text-[10px] text-slate-400 hover:text-white underline cursor-pointer shrink-0"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {/* Marked Swing High (SH) & Swing Low (SL) */}
                {(activeScoutForPair.swingHigh || activeScoutForPair.swingLow) && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    {activeScoutForPair.swingHigh && (
                      <div className="rounded-lg bg-black/50 border border-rose-500/30 p-2 space-y-0.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-mono text-rose-300 font-bold">
                            Swing High (SH)
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyPrice('sh', activeScoutForPair.swingHigh!.price.toFixed(decimals))
                            }
                            aria-label="Copy Swing High price"
                            className="text-slate-400 hover:text-white cursor-pointer"
                          >
                            {copiedId === 'sh' ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                        <div className="font-mono font-bold text-white tabular-nums text-xs">
                          {activeScoutForPair.swingHigh.price.toFixed(decimals)}
                        </div>
                        <div className="text-[9px] text-slate-400 font-mono truncate">
                          {formatUtcTimestamp(activeScoutForPair.swingHigh.timestamp)}
                        </div>
                      </div>
                    )}

                    {activeScoutForPair.swingLow && (
                      <div className="rounded-lg bg-black/50 border border-emerald-500/30 p-2 space-y-0.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-mono text-emerald-300 font-bold">
                            Swing Low (SL)
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyPrice('sl', activeScoutForPair.swingLow!.price.toFixed(decimals))
                            }
                            aria-label="Copy Swing Low price"
                            className="text-slate-400 hover:text-white cursor-pointer"
                          >
                            {copiedId === 'sl' ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                        <div className="font-mono font-bold text-white tabular-nums text-xs">
                          {activeScoutForPair.swingLow.price.toFixed(decimals)}
                        </div>
                        <div className="text-[9px] text-slate-400 font-mono truncate">
                          {formatUtcTimestamp(activeScoutForPair.swingLow.timestamp)}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Categorized Full ICT/SMC Trade Markup Coordinates */}
                <div className="space-y-2 pt-1">
                  {/* Trade Plan Levels */}
                  {categorizedMarkups.plan.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-amber-300 font-bold">
                        Trade Plan Levels
                      </div>
                      {categorizedMarkups.plan.map((ov) => (
                        <div
                          key={ov.id}
                          className="flex items-center justify-between px-2 py-1 rounded bg-black/45 border border-white/10 text-[11px] font-mono"
                        >
                          <span className="text-slate-300 truncate">{ov.label}</span>
                          <button
                            type="button"
                            onClick={() => handleCopyPrice(ov.id, ov.price.toFixed(decimals))}
                            className="inline-flex items-center gap-1 text-white hover:text-amber-300 tabular-nums shrink-0 cursor-pointer"
                          >
                            <span>{ov.price.toFixed(decimals)}</span>
                            {copiedId === ov.id ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3 text-slate-400" />
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* 1. Break of Structure (BOS) & MSS */}
                  <div className="space-y-1" data-testid="markup-section-bos">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-cyan-300 font-bold">
                      BOS &amp; MSS Lines ({categorizedMarkups.bosMss.length})
                    </div>
                    {categorizedMarkups.bosMss.length === 0 ? (
                      <div className="text-[10px] text-slate-500 font-mono px-2 py-1">No confirmed BOS/MSS in window.</div>
                    ) : (
                      categorizedMarkups.bosMss.slice(0, 4).map((ov) => (
                        <div
                          key={ov.id}
                          className="flex items-center justify-between px-2 py-1 rounded bg-black/45 border border-cyan-500/20 text-[11px] font-mono"
                        >
                          <span className="text-slate-200 truncate">{ov.label}</span>
                          <button
                            type="button"
                            onClick={() => handleCopyPrice(ov.id, ov.price.toFixed(decimals))}
                            className="inline-flex items-center gap-1 text-cyan-200 hover:text-white tabular-nums shrink-0 cursor-pointer"
                          >
                            <span>{ov.price.toFixed(decimals)}</span>
                            {copiedId === ov.id ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3 text-slate-400" />
                            )}
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  {/* 2. Pivot-Method Order Blocks (OB) */}
                  <div className="space-y-1" data-testid="markup-section-ob">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-sky-300 font-bold">
                      Pivot Order Blocks ({categorizedMarkups.orderBlocks.length})
                    </div>
                    {categorizedMarkups.orderBlocks.length === 0 ? (
                      <div className="text-[10px] text-slate-500 font-mono px-2 py-1">No active pivot order blocks in window.</div>
                    ) : (
                      categorizedMarkups.orderBlocks.slice(0, 4).map((z) => (
                        <div
                          key={z.id}
                          className="flex items-center justify-between px-2 py-1 rounded bg-black/45 border border-sky-500/25 text-[11px] font-mono"
                        >
                          <span className="flex items-center gap-1.5 min-w-0 text-slate-200">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0 border"
                              style={{ backgroundColor: `${z.color}44`, borderColor: z.color }}
                            />
                            <span className="truncate">{z.label}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyPrice(z.id, `${z.bottom.toFixed(decimals)}-${z.top.toFixed(decimals)}`)
                            }
                            className="inline-flex items-center gap-1 text-sky-200 hover:text-white tabular-nums shrink-0 ml-2 cursor-pointer"
                          >
                            <span>
                              {z.bottom.toFixed(decimals)}–{z.top.toFixed(decimals)}
                            </span>
                            {copiedId === z.id ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3 text-slate-400" />
                            )}
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  {/* 3. Fair Value Gaps (FVG) */}
                  <div className="space-y-1" data-testid="markup-section-fvg">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-300 font-bold">
                      Fair Value Gaps ({categorizedMarkups.fvgs.length})
                    </div>
                    {categorizedMarkups.fvgs.length === 0 ? (
                      <div className="text-[10px] text-slate-500 font-mono px-2 py-1">No active FVGs in window.</div>
                    ) : (
                      categorizedMarkups.fvgs.slice(0, 4).map((z) => (
                        <div
                          key={z.id}
                          className="flex items-center justify-between px-2 py-1 rounded bg-black/45 border border-emerald-500/25 text-[11px] font-mono"
                        >
                          <span className="flex items-center gap-1.5 min-w-0 text-slate-200">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0 border"
                              style={{ backgroundColor: `${z.color}44`, borderColor: z.color }}
                            />
                            <span className="truncate">{z.label}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyPrice(z.id, `${z.bottom.toFixed(decimals)}-${z.top.toFixed(decimals)}`)
                            }
                            className="inline-flex items-center gap-1 text-emerald-200 hover:text-white tabular-nums shrink-0 ml-2 cursor-pointer"
                          >
                            <span>
                              {z.bottom.toFixed(decimals)}–{z.top.toFixed(decimals)}
                            </span>
                            {copiedId === z.id ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3 text-slate-400" />
                            )}
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  {/* 4. Inverse Fair Value Gaps (IFVG) */}
                  <div className="space-y-1" data-testid="markup-section-ifvg">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-fuchsia-300 font-bold">
                      Inverse FVGs (IFVG) ({categorizedMarkups.ifvgs.length})
                    </div>
                    {categorizedMarkups.ifvgs.length === 0 ? (
                      <div className="text-[10px] text-slate-500 font-mono px-2 py-1">No inverted FVGs in window.</div>
                    ) : (
                      categorizedMarkups.ifvgs.slice(0, 3).map((z) => (
                        <div
                          key={z.id}
                          className="flex items-center justify-between px-2 py-1 rounded bg-black/45 border border-fuchsia-500/20 text-[11px] font-mono"
                        >
                          <span className="flex items-center gap-1.5 min-w-0 text-slate-200">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0 border"
                              style={{ backgroundColor: `${z.color}44`, borderColor: z.color }}
                            />
                            <span className="truncate">{z.label}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyPrice(z.id, `${z.bottom.toFixed(decimals)}-${z.top.toFixed(decimals)}`)
                            }
                            className="inline-flex items-center gap-1 text-fuchsia-200 hover:text-white tabular-nums shrink-0 ml-2 cursor-pointer"
                          >
                            <span>
                              {z.bottom.toFixed(decimals)}–{z.top.toFixed(decimals)}
                            </span>
                            {copiedId === z.id ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3 text-slate-400" />
                            )}
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  {/* 5. Supply & Demand Zones */}
                  <div className="space-y-1" data-testid="markup-section-sd">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-rose-300 font-bold">
                      Supply &amp; Demand Zones ({categorizedMarkups.supplyDemand.length})
                    </div>
                    {categorizedMarkups.supplyDemand.length === 0 ? (
                      <div className="text-[10px] text-slate-500 font-mono px-2 py-1">No active S&amp;D zones in window.</div>
                    ) : (
                      categorizedMarkups.supplyDemand.slice(0, 3).map((z) => (
                        <div
                          key={z.id}
                          className="flex items-center justify-between px-2 py-1 rounded bg-black/45 border border-rose-500/20 text-[11px] font-mono"
                        >
                          <span className="flex items-center gap-1.5 min-w-0 text-slate-200">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0 border"
                              style={{ backgroundColor: `${z.color}44`, borderColor: z.color }}
                            />
                            <span className="truncate">{z.label}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyPrice(z.id, `${z.bottom.toFixed(decimals)}-${z.top.toFixed(decimals)}`)
                            }
                            className="inline-flex items-center gap-1 text-rose-200 hover:text-white tabular-nums shrink-0 ml-2 cursor-pointer"
                          >
                            <span>
                              {z.bottom.toFixed(decimals)}–{z.top.toFixed(decimals)}
                            </span>
                            {copiedId === z.id ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3 text-slate-400" />
                            )}
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  {/* 6. Swing Structure (HH / HL / LH / LL) */}
                  <div className="space-y-1" data-testid="markup-section-swings">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-amber-300 font-bold">
                      Swing Structure (HH / HL / LH / LL) ({categorizedMarkups.swings.length})
                    </div>
                    {categorizedMarkups.swings.length === 0 ? (
                      <div className="text-[10px] text-slate-500 font-mono px-2 py-1">No confirmed swings in window.</div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {categorizedMarkups.swings.slice(-8).map((sw) => (
                          <button
                            key={sw.id}
                            type="button"
                            onClick={() => handleCopyPrice(sw.id, sw.price.toFixed(decimals))}
                            className="px-2 py-0.5 rounded bg-black/50 border text-[10px] font-mono font-bold tabular-nums cursor-pointer hover:brightness-125"
                            style={{ borderColor: `${sw.color}66`, color: sw.color }}
                            title="Copy swing price"
                          >
                            {sw.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 7. Nearby Liquidity Pools & Sweeps */}
                  <div className="space-y-1" data-testid="markup-section-liquidity">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-teal-300 font-bold">
                      Nearby Liquidity ({categorizedMarkups.liquidity.length})
                    </div>
                    {categorizedMarkups.liquidity.length === 0 ? (
                      <div className="text-[10px] text-slate-500 font-mono px-2 py-1">No nearby liquidity levels in window.</div>
                    ) : (
                      categorizedMarkups.liquidity.slice(0, 6).map((ov) => (
                        <div
                          key={ov.id}
                          className="flex items-center justify-between px-2 py-1 rounded bg-black/45 border border-teal-500/20 text-[11px] font-mono"
                        >
                          <span className="flex items-center gap-1.5 min-w-0 text-slate-200">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: ov.color }}
                            />
                            <span className="truncate">{ov.label}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyPrice(ov.id, ov.price.toFixed(decimals))}
                            className="inline-flex items-center gap-1 text-teal-200 hover:text-white tabular-nums shrink-0 ml-2 cursor-pointer"
                          >
                            <span>{ov.price.toFixed(decimals)}</span>
                            {copiedId === ov.id ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3 text-slate-400" />
                            )}
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Enter Swing High &amp; Swing Low coordinates below—or click{' '}
                <strong className="text-amber-300">Open Chart at Zone</strong> from Scout Agent or{' '}
                <strong className="text-amber-300">View Chart</strong> in Backtesting Lab—to plot shaded Pivot Order Blocks,
                FVGs, HTF Premium/Discount Fib zones, HH/HL/LH/LL swings, and Nearby Liquidity.
              </p>
            )}

            {/* Fib Retracement Tool Calculator */}
            <div className="rounded-xl bg-black/50 border border-white/10 p-2.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-200 font-mono text-[11px] uppercase tracking-wider">
                  Fib Retracement ({fibScope})
                </span>
                <div className="flex items-center gap-1">
                  {activeScoutForPair && (
                    <div className="inline-flex items-center rounded bg-black/60 border border-white/10 p-0.5 mr-1">
                      <button
                        type="button"
                        onClick={() => applyFibScope('HTF')}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer ${
                          fibScope === 'HTF' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        HTF {activeScoutForPair.htfTimeframe?.toUpperCase() || ''}
                      </button>
                      <button
                        type="button"
                        onClick={() => applyFibScope('LTF')}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer ${
                          fibScope === 'LTF' ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        LTF
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setFibDirection('BULLISH')}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold flex items-center gap-1 cursor-pointer ${
                      fibDirection === 'BULLISH'
                        ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/40'
                        : 'bg-white/5 text-slate-400 border border-white/10'
                    }`}
                  >
                    <TrendingUp className="w-3 h-3" aria-hidden="true" />
                    <span>Bull</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFibDirection('BEARISH')}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold flex items-center gap-1 cursor-pointer ${
                      fibDirection === 'BEARISH'
                        ? 'bg-rose-500/25 text-rose-300 border border-rose-400/40'
                        : 'bg-white/5 text-slate-400 border border-white/10'
                    }`}
                  >
                    <TrendingDown className="w-3 h-3" aria-hidden="true" />
                    <span>Bear</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[10px] font-mono text-rose-300">
                    {fibScope === 'HTF' ? 'HTF Swing High (SH)' : 'Swing High (SH)'}
                  </span>
                  <input
                    type="number"
                    step="any"
                    aria-label="Fib Swing High"
                    value={fibHighInput}
                    onChange={(e) => setFibHighInput(e.target.value)}
                    placeholder="e.g. 1.09200"
                    className="w-full px-2 py-1.5 rounded-lg bg-black/70 border border-white/15 text-white font-mono text-xs tabular-nums focus:outline-none focus:border-amber-400/60"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] font-mono text-emerald-300">
                    {fibScope === 'HTF' ? 'HTF Swing Low (SL)' : 'Swing Low (SL)'}
                  </span>
                  <input
                    type="number"
                    step="any"
                    aria-label="Fib Swing Low"
                    value={fibLowInput}
                    onChange={(e) => setFibLowInput(e.target.value)}
                    placeholder="e.g. 1.08000"
                    className="w-full px-2 py-1.5 rounded-lg bg-black/70 border border-white/15 text-white font-mono text-xs tabular-nums focus:outline-none focus:border-amber-400/60"
                  />
                </label>
              </div>

              {activeScoutForPair && (
                <button
                  type="button"
                  onClick={handleResetFibToScout}
                  className="w-full py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 text-[11px] font-mono flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3 text-amber-400" aria-hidden="true" />
                  <span>Reset to Scout {fibScope} Swings</span>
                </button>
              )}

              {fibRangeBounds && (
                <div
                  data-testid="markup-section-fib-zones"
                  className="grid grid-cols-2 gap-1.5 text-[10px] font-mono"
                >
                  <div className="rounded-lg bg-rose-500/12 border border-rose-500/35 px-2 py-1 text-rose-200">
                    <div className="font-bold uppercase">{fibScope} Premium (&gt;50%)</div>
                    <div className="tabular-nums text-white">
                      {fibRangeBounds.eq.toFixed(decimals)}–{fibRangeBounds.high.toFixed(decimals)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-emerald-500/12 border border-emerald-500/35 px-2 py-1 text-emerald-200">
                    <div className="font-bold uppercase">{fibScope} Discount (&lt;50%)</div>
                    <div className="tabular-nums text-white">
                      {fibRangeBounds.low.toFixed(decimals)}–{fibRangeBounds.eq.toFixed(decimals)}
                    </div>
                  </div>
                </div>
              )}

              {computedFibLevels.length > 0 ? (
                <div className="space-y-1 max-h-60 overflow-y-auto pr-0.5">
                  {computedFibLevels.map((lvl) => {
                    const isEq = Math.abs(lvl.ratio - 0.5) < 0.001;
                    const zoneTag =
                      lvl.zone ??
                      (fibRangeBounds
                        ? classifyPriceDiscountPremium(lvl.price, fibRangeBounds.high, fibRangeBounds.low)
                        : undefined);
                    return (
                      <div
                        key={lvl.label}
                        className={`flex items-center justify-between gap-2 px-2 py-1 rounded-lg font-mono text-[11px] border ${
                          isEq
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                            : 'bg-black/40 border-white/10 text-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className={isEq ? 'font-bold text-emerald-400 truncate' : 'text-slate-400 truncate'}>
                            {lvl.label}
                          </span>
                          {zoneTag && (
                            <span
                              className={`text-[9px] px-1 rounded font-bold shrink-0 ${
                                zoneTag === 'PREMIUM'
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : zoneTag === 'DISCOUNT'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-emerald-500/20 text-emerald-300'
                              }`}
                            >
                              {zoneTag === 'EQUILIBRIUM' ? 'EQ' : zoneTag}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyPrice(`fib-${lvl.label}`, lvl.price.toFixed(decimals))}
                          className="inline-flex items-center gap-1.5 font-bold text-white hover:text-emerald-300 tabular-nums shrink-0 cursor-pointer"
                          title="Click to copy exact price for TradingView"
                        >
                          <span>{lvl.price.toFixed(decimals)}</span>
                          {copiedId === `fib-${lvl.label}` ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3 text-slate-400" />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-[11px] text-slate-400 font-mono text-center py-2">
                  Enter valid Swing High &amp; Swing Low to plot Fib ratios.
                </div>
              )}

              <p className="text-[10px] text-slate-400 leading-snug">
                Built-in TradingView indicators load automatically inside the chart. Use the Pine Script v5 generator
                below to plot native OB, FVG/iFVG, S&amp;D, BOS/MSS, Liquidity, and Fib 0/0.5/1 directly inside TradingView.
              </p>
            </div>

            {/* TradingView Native Pine Script v5 Panel */}
            <div
              data-testid="tv-pinescript-panel"
              className="rounded-xl bg-black/55 border border-emerald-500/30 p-2.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-emerald-300 font-mono text-[11px] uppercase tracking-wider flex items-center gap-1.5">
                  <FileCode2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Pine Script v5 (TradingView)
                </span>
                <div className="inline-flex rounded bg-black/60 border border-white/10 p-0.5">
                  {activeScoutForPair && (
                    <button
                      type="button"
                      onClick={() => setPineMode('SETUP')}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer ${
                        pineMode === 'SETUP' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      This Setup
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPineMode('LIVE')}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer ${
                      pineMode === 'LIVE' || !activeScoutForPair
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Live Auto-SMC
                  </button>
                </div>
              </div>

              {(() => {
                const useSetup = pineMode === 'SETUP' && Boolean(activeScoutForPair);
                const pineCode = useSetup
                  ? generateScoutSetupPineScript(activeScoutForPair!, { decimals })
                  : generateOdinLiveSmcPineScript();
                const fileName = useSetup
                  ? `odin-scout-${activeScoutForPair!.pair.replace(/[^a-zA-Z0-9]/g, '')}-${activeScoutForPair!.timeframe}.pine`
                  : 'odin-smc-live-suite.pine';
                const tvExternalUrl = buildTradingViewChartUrl(
                  getTVSymbol(currentPair),
                  TF_RESOLUTIONS[activeTimeframe] || '15'
                );

                return (
                  <>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopyPrice('pine-copy', pineCode)}
                        className="py-1.5 px-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 font-semibold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {copiedId === 'pine-copy' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{copiedId === 'pine-copy' ? 'Copied!' : 'Copy Pine Script'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const blob = new Blob([pineCode], { type: 'text/plain;charset=utf-8' });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = fileName;
                          document.body.appendChild(a);
                          a.click();
                          document.body.removeChild(a);
                          setTimeout(() => URL.revokeObjectURL(url), 1000);
                        }}
                        className="py-1.5 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-slate-200 font-semibold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Download .pine</span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setShowPinePreview((v) => !v)}
                        className="text-[11px] font-mono text-slate-300 hover:text-white underline cursor-pointer"
                      >
                        {showPinePreview ? 'Hide Script Preview' : 'Preview Script'}
                      </button>
                      <a
                        href={tvExternalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 hover:text-amber-200"
                      >
                        <span>Open in TradingView</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    </div>

                    {showPinePreview && (
                      <pre
                        data-testid="tv-pinescript-preview"
                        className="max-h-48 overflow-auto rounded-lg bg-[#05080f] border border-white/10 p-2 text-[10px] leading-relaxed font-mono text-emerald-100 select-all"
                      >
                        {pineCode}
                      </pre>
                    )}

                    <p className="text-[10px] text-slate-400 leading-snug">
                      Paste in TradingView → <strong>Pine Editor</strong> → <strong>Add to chart</strong>. Exact Scout
                      coordinates plot natively on TradingView with your 0/0.5/1 solid Fib style.
                    </p>
                  </>
                );
              })()}
            </div>
          </aside>
        )}
      </div>
    </div>
  );

  if (isFullscreen) {
    return createPortal(chartContent, document.body);
  }

  return chartContent;
};
