import React, { useEffect, useRef, useState } from 'react';
import { Calendar, RefreshCw, Shield } from 'lucide-react';
import { useConsent } from '../context/ConsentContext';

type ImportanceMode = 'high' | 'med' | 'all';

const IMPORTANCE_FILTER_MAP: Record<ImportanceMode, string> = {
  high: '1',
  med: '0,1',
  all: '-1,0,1',
};

const TV_EVENTS_SCRIPT_URL = 'https://s3.tradingview.com/external-embedding/embed-widget-events.js';

interface TradingViewCalendarWidgetProps {
  heightClass?: string;
  compact?: boolean;
  defaultImportance?: ImportanceMode;
}

export const TradingViewCalendarWidget: React.FC<TradingViewCalendarWidgetProps> = ({
  heightClass = 'h-[460px]',
  compact = false,
  defaultImportance = 'med',
}) => {
  const { consent, updateThirdPartyEmbeds, openPreferences } = useConsent();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [importance, setImportance] = useState<ImportanceMode>(defaultImportance);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }

    if (!consent.thirdPartyEmbeds) {
      setLoadError(null);
      return;
    }

    setLoadError(null);

    const widgetDiv = document.createElement('div');
    widgetDiv.className = 'tradingview-widget-container__widget w-full h-full';

    const script = document.createElement('script');
    script.type = 'text/javascript';
    script.src = TV_EVENTS_SCRIPT_URL;
    script.async = true;
    script.textContent = JSON.stringify({
      width: '100%',
      height: '100%',
      colorTheme: 'dark',
      isTransparent: true,
      locale: 'en',
      importanceFilter: IMPORTANCE_FILTER_MAP[importance],
      countryFilter: 'us,eu,gb,jp,ca,au,nz,ch',
    });

    script.onerror = () => {
      setLoadError('Unable to load TradingView Economic Calendar (check network or ad blocker).');
    };

    container.appendChild(widgetDiv);
    container.appendChild(script);

    return () => {
      while (container.firstChild) {
        container.removeChild(container.firstChild);
      }
    };
  }, [consent.thirdPartyEmbeds, importance, reloadNonce]);

  return (
    <section
      aria-label="TradingView Economic Calendar"
      className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden flex flex-col"
    >
      <div className="px-3.5 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-950/60">
        <div className="flex items-center gap-2 min-w-0">
          <Calendar className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
          <h3 className="text-xs font-semibold text-white truncate">
            {compact ? 'Economic Calendar' : 'TradingView Economic Calendar'}
          </h3>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {(
            [
              { id: 'high', label: 'High' },
              { id: 'med', label: 'Med+' },
              { id: 'all', label: 'All' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setImportance(opt.id)}
              aria-pressed={importance === opt.id}
              className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold cursor-pointer transition-colors ${
                importance === opt.id
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-900 border border-slate-700/80 text-slate-300 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
          {consent.thirdPartyEmbeds && (
            <button
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              aria-label="Reload economic calendar"
              title="Reload calendar"
              className="p-1 rounded text-slate-400 hover:text-amber-300 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {!consent.thirdPartyEmbeds ? (
        <div className="p-5 text-center space-y-3 bg-black/40">
          <div className="w-9 h-9 mx-auto rounded-xl bg-amber-500/15 border border-amber-400/35 text-amber-300 flex items-center justify-center">
            <Shield className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="space-y-1 max-w-xs mx-auto">
            <p className="text-xs font-semibold text-white">TradingView Calendar Embed Paused</p>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Loads live economic events from{' '}
              <code className="text-amber-300 font-mono">s3.tradingview.com</code>. Enable third-party embeds to view
              upcoming releases (free, no API key needed).
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => updateThirdPartyEmbeds(true)}
              className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer"
            >
              Enable TradingView Calendar
            </button>
            <button
              type="button"
              onClick={openPreferences}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-slate-200 font-semibold text-[11px] cursor-pointer"
            >
              Cookie Preferences
            </button>
          </div>
        </div>
      ) : loadError ? (
        <div className="p-5 text-center space-y-2.5 bg-black/40">
          <p className="text-[11px] font-mono text-amber-300">{loadError}</p>
          <button
            type="button"
            onClick={() => {
              setLoadError(null);
              setReloadNonce((n) => n + 1);
            }}
            className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : (
        <div className={`relative w-full bg-black/30 ${heightClass}`}>
          <div ref={containerRef} className="tradingview-widget-container w-full h-full" />
        </div>
      )}

      <div className="px-3.5 py-1.5 border-t border-slate-800/80 bg-slate-950/50 text-[10px] text-slate-400 flex items-center justify-between gap-2">
        <span>Live view via TradingView · Visual reference only</span>
        <span className="font-mono text-slate-500">US · EU · GB · JP · CA · AU · NZ · CH</span>
      </div>
    </section>
  );
};
