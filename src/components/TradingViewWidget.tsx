import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pair, Timeframe } from '../types/trade';
import { useTrading } from '../context/TradingContext';
import { useConsent } from '../context/ConsentContext';
import { Maximize2, Minimize2, PlusCircle, CheckSquare, Layers, Clock, TrendingUp, Shield } from 'lucide-react';
import { OdinSigil } from './OdinSigil';

interface TradingViewWidgetProps {
  initialPair?: Pair;
  height?: string;
  showQuickLog?: boolean;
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
  const { selectedPair, setSelectedPair, availablePairs, openAddPairModal, openCreateTradeModal, settings } = useTrading();
  const { consent, updateThirdPartyEmbeds, openPreferences } = useConsent();
  const [activeTimeframe, setActiveTimeframe] = useState<Timeframe>('15m');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showRuleHelper, setShowRuleHelper] = useState(false);
  const [widgetLoadError, setWidgetLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const containerId = useRef(`tradingview_${Math.random().toString(36).substring(2, 9)}`);

  const currentPair = initialPair || selectedPair;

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
  }, [isFullscreen]);

  useEffect(() => {
    if (!consent.thirdPartyEmbeds) {
      return;
    }

    let script: HTMLScriptElement | null = null;
    let isCancelled = false;

    const renderWidget = () => {
      if (isCancelled) return;
      const el = document.getElementById(containerId.current);
      if (!el || !window.TradingView) return;

      el.innerHTML = '';
      setWidgetLoadError(null);
      const isNarrow = typeof window !== 'undefined' && window.innerWidth < 640;

      try {
        new window.TradingView.widget({
          autosize: true,
          symbol: getTVSymbol(currentPair),
          interval: TF_RESOLUTIONS[activeTimeframe] || '15',
          timezone: 'Etc/UTC',
          theme: 'dark',
          style: '1',
          locale: 'en',
          toolbar_bg: '#0e1420',
          enable_publishing: false,
          hide_side_toolbar: isNarrow,
          allow_symbol_change: true,
          container_id: containerId.current,
          save_image: true,
          studies: ['Volume@tv-basicstudies'],
          disabled_features: ['use_localstorage_for_settings'],
          enabled_features: ['study_templates'],
          overrides: {
            'paneProperties.background': '#0b0f17',
            'paneProperties.vertGridProperties.color': '#161f30',
            'paneProperties.horzGridProperties.color': '#161f30',
            'scalesProperties.textColor': '#94a3b8',
          },
        });
      } catch (err: any) {
        console.error('TradingView widget creation error:', err);
        setWidgetLoadError(err?.message || 'Unable to initialize TradingView widget.');
      }
    };

    const handleScriptError = () => {
      if (!isCancelled) {
        setWidgetLoadError('TradingView external chart script could not be loaded. Check connectivity or switch to Multi-Chart Grid.');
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
          existingScript.addEventListener('load', renderWidget);
          existingScript.addEventListener('error', handleScriptError);
        }
      }
    }, 60);

    return () => {
      isCancelled = true;
      clearTimeout(mountTimer);
    };
  }, [consent.thirdPartyEmbeds, currentPair, activeTimeframe, isFullscreen, reloadNonce]);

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
          : { height, minHeight: '460px' }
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
            onClick={() => setShowRuleHelper(!showRuleHelper)}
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

      {/* Main Chart Area */}
      <div className="relative flex-1 min-h-0 w-full h-full bg-black/60">
        {!consent.thirdPartyEmbeds ? (
          <div className="w-full h-full min-h-[340px] flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-400/35 text-amber-300">
              <Shield className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="space-y-1.5 max-w-md">
              <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono">
                TradingView External Embed Paused
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                External TradingView charts load scripts and cookies from{' '}
                <code className="text-amber-300 font-mono">s3.tradingview.com</code>. Grant Third-Party Embed consent to
                enable live embeds, or switch to Multi-Chart Canvas.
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
          <div id={containerId.current} className="w-full h-full" />
        )}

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

        {/* Confluence Floating Guide Overlay */}
        {showRuleHelper && (
          <div className="absolute top-3 right-3 z-20 w-[calc(100%-1.5rem)] sm:w-80 max-h-[82%] overflow-y-auto glass-tile rounded-2xl p-4 text-xs text-slate-200 shadow-2xl animate-in fade-in border border-amber-400/30">
            <div className="flex items-center justify-between pb-2 border-b border-white/10 mb-2.5">
              <span className="font-bold text-amber-400 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" />
                ODIN Entry Checklist (§6)
              </span>
              <button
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
              <span>Risk: {settings.tradePlan?.minRiskPercent ?? 0.5}%–{settings.tradePlan?.maxRiskPercent ?? 1.0}%</span>
              <span className="text-rose-400 font-medium">Max {settings.maxDailyLosses} losses / day</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (isFullscreen) {
    return createPortal(chartContent, document.body);
  }

  return chartContent;
};
