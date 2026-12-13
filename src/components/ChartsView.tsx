import React, { useState } from 'react';
import { TradingViewWidget } from './TradingViewWidget';
import { UltimateMultiChartWorkspace } from './UltimateMultiChartWorkspace';

export const ChartsView: React.FC = () => {
  // Default to real TradingView live market feed widget (§ P0-4 & User Directive)
  const [useEmbeddedTradingView, setUseEmbeddedTradingView] = useState(true);

  return (
    <div className="space-y-4">
      {useEmbeddedTradingView ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5 glass-tile rounded-xl text-xs border border-emerald-500/30 bg-emerald-950/20 shadow-[0_0_15px_rgba(16,185,129,0.1)]">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span className="font-bold text-emerald-300 font-mono truncate">
                LIVE MARKET FEED (TradingView Interactive Chart)
              </span>
            </div>
            <button
              type="button"
              onClick={() => setUseEmbeddedTradingView(false)}
              className="px-3 py-1.5 bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 font-bold rounded-lg border border-amber-500/40 transition-all cursor-pointer shadow-[0_0_10px_rgba(245,158,11,0.2)] whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">Multi-Chart Grid (16 Feeds)</span>
              <span className="hidden sm:inline">Switch to Multi-Chart Workspace (Real TradingView Grid - Up to 16 Feeds)</span>
            </button>
          </div>
          <TradingViewWidget height="calc(100dvh - 220px)" />
        </div>
      ) : (
        <UltimateMultiChartWorkspace
          onToggleTradingViewEmbedded={() => setUseEmbeddedTradingView(true)}
          isEmbeddedMode={useEmbeddedTradingView}
        />
      )}
    </div>
  );
};
