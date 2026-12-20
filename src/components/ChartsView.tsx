import React, { useEffect, useRef, useState } from 'react';
import { TradingViewWidget } from './TradingViewWidget';
import { UltimateMultiChartWorkspace } from './UltimateMultiChartWorkspace';
import { LightweightChartView } from './LightweightChartView';
import { useTrading } from '../context/TradingContext';
import { Tv, Grid, CandlestickChart } from 'lucide-react';

export type ChartWorkspaceMode = 'LIVE_FEED' | 'MULTI_CHART' | 'LIGHTWEIGHT';

export const ChartsView: React.FC = () => {
  const { scoutChartFocus } = useTrading();
  const [chartMode, setChartMode] = useState<ChartWorkspaceMode>('LIVE_FEED');
  const lastFocusKeyRef = useRef<string | null>(null);

  // Route Scout alerts directly to TradingView Charts (LIVE_FEED) so TradingView opens with Scout markups
  useEffect(() => {
    if (!scoutChartFocus) {
      lastFocusKeyRef.current = null;
      return;
    }
    const key = `${scoutChartFocus.alertId}:${scoutChartFocus.createdAt}`;
    if (lastFocusKeyRef.current !== key) {
      lastFocusKeyRef.current = key;
      setChartMode('LIVE_FEED');
    }
  }, [scoutChartFocus]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5 glass-tile rounded-xl text-xs border border-white/10">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-bold text-amber-300 font-mono uppercase tracking-wider truncate">
            {chartMode === 'LIVE_FEED'
              ? 'LIVE MARKET FEED (TradingView Interactive Chart)'
              : chartMode === 'MULTI_CHART'
              ? 'ODIN SUPERCHARTS WORKSPACE (Multi-Chart Grid)'
              : 'NATIVE LIGHTWEIGHT CHARTS (Candles · EMA 20/50 · Swings & Fib)'}
          </span>
        </div>

        <div
          role="group"
          aria-label="Chart engine mode"
          className="inline-flex items-center gap-1 bg-black/50 border border-white/15 rounded-xl p-1 overflow-x-auto scroll-strip max-w-full"
        >
          <button
            type="button"
            aria-pressed={chartMode === 'LIVE_FEED'}
            onClick={() => setChartMode('LIVE_FEED')}
            className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              chartMode === 'LIVE_FEED'
                ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Tv className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Live Feed</span>
          </button>

          <button
            type="button"
            aria-pressed={chartMode === 'MULTI_CHART'}
            aria-label="Multi-Chart ODIN Supercharts Workspace"
            onClick={() => setChartMode('MULTI_CHART')}
            className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              chartMode === 'MULTI_CHART'
                ? 'bg-amber-500 text-slate-950 font-bold'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Grid className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Multi-Chart Grid</span>
          </button>

          <button
            type="button"
            aria-pressed={chartMode === 'LIGHTWEIGHT'}
            onClick={() => setChartMode('LIGHTWEIGHT')}
            className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              chartMode === 'LIGHTWEIGHT'
                ? 'bg-amber-500 text-slate-950 font-bold'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <CandlestickChart className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Lightweight Chart</span>
          </button>
        </div>
      </div>

      {chartMode === 'LIVE_FEED' && (
        <TradingViewWidget
          height="calc(100dvh - 220px)"
          onSwitchToLightweight={() => setChartMode('LIGHTWEIGHT')}
        />
      )}

      {chartMode === 'MULTI_CHART' && (
        <UltimateMultiChartWorkspace
          onToggleTradingViewEmbedded={() => setChartMode('LIVE_FEED')}
          isEmbeddedMode={false}
        />
      )}

      {chartMode === 'LIGHTWEIGHT' && <LightweightChartView />}
    </div>
  );
};
