import React, { useEffect, useMemo, useRef } from 'react';
import { useConsent } from '../context/ConsentContext';
import { useTrading } from '../context/TradingContext';
import {
  buildTradingViewWidgetStudies,
  resolveTradingViewStudyKeys,
} from '../lib/charting/tradingViewStudies';

interface TradingViewPaneProps {
  paneId: string;
  pair: string;
  timeframe: string;
  hideSideToolbar?: boolean;
  studyKeys?: string[];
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
  'EUR/JPY': 'FX:EURJPY',
  'AUD/NZD': 'FX:AUDNZD',
  'BTC/USD': 'BINANCE:BTCUSDT',
  'ETH/USD': 'BINANCE:ETHUSDT',
  'NZD/USD': 'FX:NZDUSD',
  'CAD/JPY': 'FX:CADJPY',
};

export const getTVSymbol = (pair: string): string => {
  if (PAIR_TV_SYMBOLS[pair]) return PAIR_TV_SYMBOLS[pair];
  const clean = pair.replace('/', '');
  if (pair.startsWith('XAU')) return `OANDA:${clean}`;
  if (pair.startsWith('XAG')) return `OANDA:${clean}`;
  if (pair.startsWith('BTC') || pair.startsWith('ETH')) return `BINANCE:${clean}T`;
  return `FX:${clean}`;
};

const TF_RESOLUTIONS: Record<string, string> = {
  '1s': '1',
  '5s': '1',
  '15s': '1',
  '30s': '1',
  '1m': '1',
  '3m': '3',
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '1h': '60',
  '4h': '240',
  '1D': 'D',
  '1W': 'W',
};

export const TradingViewPane: React.FC<TradingViewPaneProps> = ({
  paneId,
  pair,
  timeframe,
  hideSideToolbar = true,
  studyKeys,
}) => {
  const containerId = useRef(`tv_grid_pane_${paneId.replace(/[^a-zA-Z0-9_]/g, '_')}`);
  const { consent, updateThirdPartyEmbeds } = useConsent();
  const { settings } = useTrading();

  const resolvedStudyKeys = useMemo(
    () => (studyKeys !== undefined ? studyKeys : resolveTradingViewStudyKeys(settings)),
    [studyKeys, settings]
  );
  const studiesSignature = resolvedStudyKeys.join(',');

  useEffect(() => {
    if (!consent.thirdPartyEmbeds) return;

    let script: HTMLScriptElement | null = null;
    let isCancelled = false;

    const renderWidget = () => {
      if (isCancelled) return;
      const el = document.getElementById(containerId.current);
      if (!el || !window.TradingView) return;

      el.innerHTML = '';

      try {
        new window.TradingView.widget({
          autosize: true,
          symbol: getTVSymbol(pair),
          interval: TF_RESOLUTIONS[timeframe] || '15',
          timezone: 'Etc/UTC',
          theme: 'dark',
          style: '1',
          locale: 'en',
          toolbar_bg: '#0e1420',
          enable_publishing: false,
          hide_side_toolbar: hideSideToolbar,
          allow_symbol_change: true,
          container_id: containerId.current,
          save_image: false,
          studies: buildTradingViewWidgetStudies(resolvedStudyKeys),
          enabled_features: ['study_templates'],
          overrides: {
            'paneProperties.background': '#0b0f17',
            'paneProperties.vertGridProperties.color': '#161f30',
            'paneProperties.horzGridProperties.color': '#161f30',
            'scalesProperties.textColor': '#94a3b8',
          },
        });
      } catch (err) {
        console.error('TradingView grid pane creation error:', err);
      }
    };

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
          document.head.appendChild(script);
        } else {
          existingScript.addEventListener('load', renderWidget);
        }
      }
    }, 50);

    return () => {
      isCancelled = true;
      clearTimeout(mountTimer);
    };
  }, [consent.thirdPartyEmbeds, paneId, pair, timeframe, hideSideToolbar, studiesSignature]);

  return (
    <div className="relative w-full h-full min-h-[220px] rounded-xl overflow-hidden bg-[#0b0f17] border border-white/15 shadow-[0_4px_20px_rgba(0,0,0,0.5)]">
      {!consent.thirdPartyEmbeds ? (
        <div className="w-full h-full min-h-[220px] flex flex-col items-center justify-center p-4 text-center space-y-2.5">
          <div className="text-xs font-mono font-bold text-amber-300">
            {pair} · TradingView Embed Blocked
          </div>
          <p className="text-[11px] text-slate-300 max-w-xs">
            Enable third-party chart embeds to load external TradingView scripts.
          </p>
          <button
            type="button"
            onClick={() => updateThirdPartyEmbeds(true)}
            className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
          >
            Enable TradingView
          </button>
        </div>
      ) : (
        <div id={containerId.current} className="w-full h-full min-h-[220px]" />
      )}
    </div>
  );
};
