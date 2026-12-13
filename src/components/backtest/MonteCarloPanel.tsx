import React, { useState } from 'react';
import { BacktestTrade } from '../../lib/backtest/engine';
import { runMonteCarloSimulation, MonteCarloResult } from '../../lib/backtest/monteCarlo';
import { AlertTriangle, Play } from 'lucide-react';

interface MonteCarloPanelProps {
  trades: BacktestTrade[];
  initialBalance: number;
}

export const MonteCarloPanel: React.FC<MonteCarloPanelProps> = ({ trades, initialBalance }) => {
  const [iterations, setIterations] = useState<number>(1000);
  const [seed, setSeed] = useState<number>(42);
  const [mcResult, setMcResult] = useState<MonteCarloResult | null>(null);
  const [mcError, setMcError] = useState<string | null>(null);

  const handleRun = () => {
    setMcError(null);
    try {
      const res = runMonteCarloSimulation(trades, initialBalance, { iterations, seed });
      setMcResult(res);
    } catch (err: any) {
      setMcError(err?.message || 'Failed to run Monte Carlo simulation');
    }
  };

  if (trades.length === 0) {
    return (
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-8 text-center text-xs text-slate-400">
        No positions available to resample. Run a backtest simulation first.
      </div>
    );
  }

  // Fan chart geometry
  const svgW = 640;
  const svgH = 200;
  const renderChart = () => {
    if (!mcResult) return null;
    const { steps, p5, p50, p95 } = mcResult.percentilePaths;
    const allVals = [...p5, ...p50, ...p95];
    const minVal = Math.min(...allVals);
    const maxVal = Math.max(...allVals);
    const span = Math.max(1, maxVal - minVal);
    const toPoint = (idx: number, val: number) => {
      const x = steps.length > 1 ? 48 + (idx / (steps.length - 1)) * (svgW - 64) : 48;
      const y = 16 + (1 - (val - minVal) / span) * (svgH - 36);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    };

    const p5Line = p5.map((v, i) => toPoint(i, v)).join(' L ');
    const p50Line = p50.map((v, i) => toPoint(i, v)).join(' L ');
    const p95Line = p95.map((v, i) => toPoint(i, v)).join(' L ');
    const bandReverse = [...p5].reverse().map((v, idx) => toPoint(p5.length - 1 - idx, v)).join(' L ');

    return (
      <svg
        data-testid="monte-carlo-fan-chart"
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="w-full h-48 bg-slate-950 rounded-lg border border-slate-800"
      >
        <text x="6" y="22" fill="#94a3b8" fontSize="9" fontFamily="monospace">
          ${Math.round(maxVal).toLocaleString()}
        </text>
        <text x="6" y={svgH - 20} fill="#94a3b8" fontSize="9" fontFamily="monospace">
          ${Math.round(minVal).toLocaleString()}
        </text>
        <path d={`M ${p95Line} L ${bandReverse} Z`} fill="rgba(245, 158, 11, 0.14)" />
        <path d={`M ${p95Line}`} fill="none" stroke="#10b981" strokeWidth="1.5" strokeDasharray="4 2" />
        <path d={`M ${p50Line}`} fill="none" stroke="#f59e0b" strokeWidth="2" />
        <path d={`M ${p5Line}`} fill="none" stroke="#ef4444" strokeWidth="1.5" strokeDasharray="4 2" />
      </svg>
    );
  };

  return (
    <div className="space-y-4">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h4 className="text-xs font-semibold text-white">Seeded Monte Carlo Resampling (Per Position)</h4>
            <p className="text-[11px] text-slate-400">
              Resamples grouped closed positions with replacement using Mulberry32 PRNG.
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1" htmlFor="mc-iterations-input">
                Iterations (100–5,000)
              </label>
              <input
                id="mc-iterations-input"
                type="number"
                min="100"
                max="5000"
                value={iterations}
                onChange={(e) => setIterations(parseInt(e.target.value, 10) || 100)}
                className="w-28 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1" htmlFor="mc-seed-input">
                Random Seed
              </label>
              <input
                id="mc-seed-input"
                type="number"
                value={seed}
                onChange={(e) => setSeed(parseInt(e.target.value, 10) || 1)}
                className="w-24 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono tabular-nums"
              />
            </div>

            <button
              type="button"
              onClick={handleRun}
              className="px-4 py-1.5 bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold rounded-lg flex items-center gap-1.5 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 fill-black" />
              Run Monte Carlo
            </button>
          </div>
        </div>

        {mcError && (
          <div role="alert" className="p-2.5 bg-red-950/70 border border-red-800 rounded-lg text-xs text-red-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{mcError}</span>
          </div>
        )}
      </div>

      {mcResult && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-300">Final Equity Percentiles</div>
              <div className="flex justify-between text-xs font-mono tabular-nums">
                <span className="text-red-400">p5: ${mcResult.finalEquity.p5.toLocaleString()}</span>
                <span className="text-amber-300">p50: ${mcResult.finalEquity.p50.toLocaleString()}</span>
                <span className="text-emerald-400">p95: ${mcResult.finalEquity.p95.toLocaleString()}</span>
              </div>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                Mean: ${mcResult.finalEquity.mean.toLocaleString()} · {mcResult.positionCount} positions
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-300">Max Drawdown % (p5 / p50 / p95)</div>
              <div className="flex justify-between text-xs font-mono tabular-nums">
                <span className="text-emerald-400">p5: {mcResult.maxDrawdownPercent.p5.toFixed(2)}%</span>
                <span className="text-amber-300">p50: {mcResult.maxDrawdownPercent.p50.toFixed(2)}%</span>
                <span className="text-red-400">p95: {mcResult.maxDrawdownPercent.p95.toFixed(2)}%</span>
              </div>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                Mean DD: {mcResult.maxDrawdownPercent.mean.toFixed(2)}%
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-300">Max Drawdown USD</div>
              <div className="flex justify-between text-xs font-mono tabular-nums">
                <span className="text-emerald-400">p5: ${mcResult.maxDrawdownUSD.p5.toLocaleString()}</span>
                <span className="text-amber-300">p50: ${mcResult.maxDrawdownUSD.p50.toLocaleString()}</span>
                <span className="text-red-400">p95: ${mcResult.maxDrawdownUSD.p95.toLocaleString()}</span>
              </div>
              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                Seed #{mcResult.seed} · {mcResult.iterations} runs
              </div>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-white">Equity Fan Chart (p5 / p50 / p95)</span>
              <span className="text-[11px] text-slate-400 font-mono">
                Green dashed: p95 · Amber: p50 · Red dashed: p5
              </span>
            </div>
            {renderChart()}
          </div>
        </div>
      )}
    </div>
  );
};
