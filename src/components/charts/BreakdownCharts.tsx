import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Trade, POIType } from '../../types/trade';
import { useInstruments } from '../../lib/instruments/useInstruments';
import { Maximize2, Minimize2 } from 'lucide-react';

interface BreakdownChartsProps {
  trades: Trade[];
}

export const BreakdownCharts: React.FC<BreakdownChartsProps> = ({ trades }) => {
  const { activeInstruments } = useInstruments();
  const [isFullscreen, setIsFullscreen] = useState(false);
  const closed = trades.filter((t) => t.status !== 'OPEN');

  useEffect(() => {
    if (!isFullscreen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.code === 'Escape') {
        e.preventDefault();
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isFullscreen]);

  // 1. Group by Pair (registry instruments + any custom pairs present in trades)
  const pairs: string[] = Array.from(
    new Set([
      ...activeInstruments.map((inst) => inst.symbol),
      ...trades.map((t) => t.pair).filter(Boolean),
    ])
  );
  const pairStats = pairs.map((pair) => {
    const pairTrades = closed.filter((t) => t.pair === pair);
    const wins = pairTrades.filter((t) => t.status === 'WIN').length;
    const losses = pairTrades.filter((t) => t.status === 'LOSS').length;
    const winRate = pairTrades.length > 0 ? (wins / pairTrades.length) * 100 : 0;
    const netR = pairTrades.reduce((acc, t) => acc + (t.realizedR || 0), 0);
    return { name: pair, total: pairTrades.length, wins, losses, winRate, netR };
  });

  // 2. Group by POI Type
  const pois: POIType[] = ['Order Block', 'FVG', 'IFVG', 'Flip Zone / Breaker', 'Supply / Demand Zone'];
  const poiStats = pois.map((poi) => {
    const poiTrades = closed.filter((t) => t.poiType === poi);
    const wins = poiTrades.filter((t) => t.status === 'WIN').length;
    const winRate = poiTrades.length > 0 ? (wins / poiTrades.length) * 100 : 0;
    const netR = poiTrades.reduce((acc, t) => acc + (t.realizedR || 0), 0);
    return { name: poi, total: poiTrades.length, wins, winRate, netR };
  });

  // 3. Group by LTF Timeframe (1m vs 5m)
  const ltfStats = (['1m', '5m'] as const).map((tf) => {
    const tfTrades = closed.filter((t) => t.timeframeLTF === tf);
    const wins = tfTrades.filter((t) => t.status === 'WIN').length;
    const winRate = tfTrades.length > 0 ? (wins / tfTrades.length) * 100 : 0;
    const netR = tfTrades.reduce((acc, t) => acc + (t.realizedR || 0), 0);
    return { name: tf, total: tfTrades.length, wins, winRate, netR };
  });

  // 4. Group by Rule Compliance (10/10 vs 8-9 vs <8)
  const complianceBuckets = [
    { label: '10/10 Pure Confluence', min: 10, max: 10 },
    { label: '8-9/10 Minor Deviation', min: 8, max: 9 },
    { label: '<8/10 Rule Violations', min: 0, max: 7 },
  ].map((b) => {
    const bTrades = closed.filter((t) => t.ruleComplianceScore >= b.min && t.ruleComplianceScore <= b.max);
    const wins = bTrades.filter((t) => t.status === 'WIN').length;
    const winRate = bTrades.length > 0 ? (wins / bTrades.length) * 100 : 0;
    const netR = bTrades.reduce((acc, t) => acc + (t.realizedR || 0), 0);
    return { ...b, total: bTrades.length, wins, winRate, netR };
  });

  const content = (
    <div
      className={`${
        isFullscreen
          ? 'fixed inset-0 z-[999999] bg-[#070a12] p-4 sm:p-8 overflow-y-auto w-screen h-screen space-y-4'
          : 'space-y-2.5 sm:space-y-3 min-w-0'
      }`}
    >
      <div className="flex items-center justify-between gap-2 pb-1">
        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider font-mono truncate">
          Edge Distribution &amp; Asset Breakdown
        </span>
        <button
          type="button"
          onClick={() => setIsFullscreen(!isFullscreen)}
          className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl border text-[11px] sm:text-xs font-semibold transition-all cursor-pointer shrink-0 whitespace-nowrap ${
            isFullscreen
              ? 'bg-amber-500/25 text-amber-300 border-amber-400/60 shadow-[0_0_15px_rgba(245,158,11,0.35)]'
              : 'text-slate-300 hover:text-white bg-white/[0.05] hover:bg-white/[0.1] border-white/10'
          }`}
          title={isFullscreen ? 'Exit Fullscreen (ESC)' : 'Expand Breakdown Charts to Fullscreen'}
        >
          {isFullscreen ? (
            <>
              <Minimize2 className="w-3.5 h-3.5 text-amber-400" />
              <span>Exit (ESC)</span>
            </>
          ) : (
            <>
              <Maximize2 className="w-3.5 h-3.5 text-amber-400" />
              <span>Fullscreen</span>
            </>
          )}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
        {/* Pair Performance Matrix */}
        <div className="glass-tile rounded-2xl p-3.5 sm:p-5 min-w-0">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-3 flex items-center justify-between gap-2">
            <span className="text-amber-200 truncate">Currency Pair Edge</span>
            <span className="text-[10px] sm:text-[11px] font-normal text-slate-400 shrink-0">Win Rate / Net R</span>
          </h3>
          <div className="space-y-2.5 sm:space-y-3">
            {pairStats.map((stat) => (
              <div key={stat.name} className="flex flex-col gap-1.5 text-xs min-w-0">
                <div className="flex justify-between items-center gap-2 text-slate-300 font-mono min-w-0">
                  <span className="font-semibold text-white truncate">{stat.name}</span>
                  <div className="flex items-center gap-2 sm:gap-3 shrink-0 tabular-nums whitespace-nowrap text-[11px] sm:text-xs">
                    <span className="text-slate-400">{stat.total} trades</span>
                    <span className="text-slate-300">{stat.winRate.toFixed(0)}% WR</span>
                    <span
                      className={`font-semibold ${
                        stat.netR >= 0 ? 'text-amber-400 drop-shadow-[0_0_8px_rgba(245,158,11,0.3)]' : 'text-rose-400'
                      }`}
                    >
                      {stat.netR >= 0 ? `+${stat.netR.toFixed(1)}R` : `${stat.netR.toFixed(1)}R`}
                    </span>
                  </div>
                </div>
                <div className="w-full bg-white/[0.06] h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-gradient-to-r from-amber-500 to-amber-300 h-full rounded-full transition-all shadow-[0_0_8px_rgba(245,158,11,0.5)]"
                    style={{ width: `${Math.min(stat.winRate, 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* POI Setup Type Edge */}
        <div className="glass-tile rounded-2xl p-3.5 sm:p-5 min-w-0">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-3 flex items-center justify-between gap-2">
            <span className="text-amber-200 truncate">POI Pattern Expectancy</span>
            <span className="text-[10px] sm:text-[11px] font-normal text-slate-400 shrink-0">Win Rate &amp; Profit</span>
          </h3>
          <div className="space-y-2.5 sm:space-y-3">
            {poiStats.map((stat) => (
              <div key={stat.name} className="flex flex-col gap-1.5 text-xs min-w-0">
                <div className="flex justify-between items-center gap-2 text-slate-300 font-mono min-w-0">
                  <span className="font-semibold text-slate-200 truncate">{stat.name}</span>
                  <div className="flex items-center gap-2 sm:gap-3 shrink-0 tabular-nums whitespace-nowrap text-[11px] sm:text-xs">
                    <span className="text-slate-400">{stat.total} setups</span>
                    <span className="text-slate-300">{stat.winRate.toFixed(0)}% WR</span>
                    <span
                      className={`font-semibold ${
                        stat.netR >= 0 ? 'text-amber-400' : 'text-rose-400'
                      }`}
                    >
                      {stat.netR >= 0 ? `+${stat.netR.toFixed(1)}R` : `${stat.netR.toFixed(1)}R`}
                    </span>
                  </div>
                </div>
                <div className="w-full bg-white/[0.06] h-1.5 rounded-full overflow-hidden">
                  <div
                    className="bg-gradient-to-r from-amber-400 to-yellow-300 h-full rounded-full transition-all"
                    style={{ width: `${Math.min(stat.winRate, 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* LTF Execution Timeframe (1m vs 5m) */}
        <div className="glass-tile rounded-2xl p-3.5 sm:p-5 min-w-0">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-3 flex items-center justify-between gap-2">
            <span className="text-amber-200 truncate">Execution Timeframe</span>
            <span className="text-[10px] sm:text-[11px] font-normal text-slate-400 shrink-0">1m vs 5m Trigger</span>
          </h3>
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            {ltfStats.map((stat) => (
              <div key={stat.name} className="glass-tile-subtle p-3 sm:p-3.5 rounded-xl min-w-0">
                <div className="text-xs font-mono font-bold text-slate-400">{stat.name} Trigger</div>
                <div className="text-xl sm:text-2xl font-bold font-mono text-white mt-1 tabular-nums">
                  {stat.winRate.toFixed(0)}% <span className="text-[11px] sm:text-xs text-slate-400 font-normal">WR</span>
                </div>
                <div className="mt-2 text-[11px] sm:text-xs text-slate-400 flex justify-between gap-1 font-mono tabular-nums">
                  <span>Trades: {stat.total}</span>
                  <span className={stat.netR >= 0 ? 'text-amber-400 font-semibold' : 'text-rose-400 font-semibold'}>
                    {stat.netR >= 0 ? `+${stat.netR.toFixed(1)}R` : `${stat.netR.toFixed(1)}R`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Rule Compliance Proof (§6 Reinforcement) */}
        <div className="glass-tile rounded-2xl p-3.5 sm:p-5 min-w-0">
          <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300 mb-3 flex items-center justify-between gap-2">
            <span className="truncate">Rule Compliance Impact</span>
            <span className="text-[10px] sm:text-[11px] font-normal text-slate-400 shrink-0">System Discipline</span>
          </h3>
          <div className="space-y-2 sm:space-y-2.5">
            {complianceBuckets.map((bucket, idx) => (
              <div key={bucket.label} className="glass-tile-subtle p-2.5 sm:p-3 rounded-xl text-xs min-w-0">
                <div className="flex justify-between items-center gap-2 font-mono min-w-0">
                  <span
                    className={`truncate ${
                      idx === 0 ? 'text-amber-300 font-bold' : idx === 1 ? 'text-slate-300' : 'text-rose-300 font-medium'
                    }`}
                  >
                    {bucket.label}
                  </span>
                  <div className="flex items-center gap-2 sm:gap-3 shrink-0 tabular-nums whitespace-nowrap text-[11px] sm:text-xs">
                    <span className="text-slate-400">{bucket.total} trades</span>
                    <span className="font-bold text-white">{bucket.winRate.toFixed(0)}% WR</span>
                    <span
                      className={`font-bold ${
                        bucket.netR >= 0 ? 'text-amber-400' : 'text-rose-400'
                      }`}
                    >
                      {bucket.netR >= 0 ? `+${bucket.netR.toFixed(1)}R` : `${bucket.netR.toFixed(1)}R`}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );

  if (isFullscreen) {
    return createPortal(content, document.body);
  }

  return content;
};
