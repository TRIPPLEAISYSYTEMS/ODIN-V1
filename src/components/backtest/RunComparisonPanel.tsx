import React, { useMemo, useState } from 'react';
import { BacktestRunRecord } from '../../lib/db';

interface RunComparisonPanelProps {
  runs: BacktestRunRecord[];
  onLoadRun?: (run: BacktestRunRecord) => void;
}

function buildEquityPoints(run: BacktestRunRecord): number[] {
  const trades = Array.isArray(run.trades) ? [...run.trades] : [];
  trades.sort((a, b) => (a.exitTime || 0) - (b.exitTime || 0));
  let cum = 0;
  const pts = [0];
  for (const t of trades) {
    cum += Number(t.netPnlUSD || 0);
    pts.push(cum);
  }
  return pts;
}

export const RunComparisonPanel: React.FC<RunComparisonPanelProps> = ({ runs, onLoadRun }) => {
  const [leftId, setLeftId] = useState<string>(runs[0]?.id || '');
  const [rightId, setRightId] = useState<string>(runs[1]?.id || runs[0]?.id || '');

  const leftRun = useMemo(() => runs.find((r) => r.id === leftId) || runs[0], [runs, leftId]);
  const rightRun = useMemo(() => runs.find((r) => r.id === rightId) || runs[1] || runs[0], [runs, rightId]);

  if (runs.length === 0) {
    return (
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-8 text-center text-xs text-slate-400">
        No saved backtest runs yet. Execute a simulation to save runs locally and sync with Supabase.
      </div>
    );
  }

  const leftSeries = leftRun ? buildEquityPoints(leftRun) : [0];
  const rightSeries = rightRun ? buildEquityPoints(rightRun) : [0];
  const allVals = [...leftSeries, ...rightSeries];
  const minVal = Math.min(0, ...allVals);
  const maxVal = Math.max(1, ...allVals);
  const span = Math.max(1, maxVal - minVal);
  const svgW = 640;
  const svgH = 160;

  const toPolyline = (pts: number[]) =>
    pts
      .map((v, idx) => {
        const x = pts.length > 1 ? 40 + (idx / (pts.length - 1)) * (svgW - 56) : 40;
        const y = 14 + (1 - (v - minVal) / span) * (svgH - 28);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' L ');

  const rows: Array<{ label: string; left: string; right: string }> =
    leftRun && rightRun
      ? [
          { label: 'Strategy', left: leftRun.strategyName, right: rightRun.strategyName },
          { label: 'Symbols', left: leftRun.symbols.join(', '), right: rightRun.symbols.join(', ') },
          { label: 'Timeframe', left: leftRun.timeframe, right: rightRun.timeframe },
          {
            label: 'Net P&L ($)',
            left: `$${Number(leftRun.metrics?.netPnlUSD ?? 0).toLocaleString()}`,
            right: `$${Number(rightRun.metrics?.netPnlUSD ?? 0).toLocaleString()}`,
          },
          {
            label: 'Return (%)',
            left: `${Number(leftRun.metrics?.returnPercent ?? 0).toFixed(2)}%`,
            right: `${Number(rightRun.metrics?.returnPercent ?? 0).toFixed(2)}%`,
          },
          {
            label: 'Win Rate (%)',
            left: `${Number(leftRun.metrics?.winRatePercent ?? 0).toFixed(2)}%`,
            right: `${Number(rightRun.metrics?.winRatePercent ?? 0).toFixed(2)}%`,
          },
          {
            label: 'Profit Factor',
            left: `${leftRun.metrics?.profitFactor ?? 0}`,
            right: `${rightRun.metrics?.profitFactor ?? 0}`,
          },
          {
            label: 'Max Drawdown (%)',
            left: `${Number(leftRun.metrics?.maxDrawdownPercent ?? 0).toFixed(2)}%`,
            right: `${Number(rightRun.metrics?.maxDrawdownPercent ?? 0).toFixed(2)}%`,
          },
          { label: 'Positions', left: `${leftRun.tradesCount}`, right: `${rightRun.tradesCount}` },
          { label: 'Run Hash', left: `#${leftRun.hash}`, right: `#${rightRun.hash}` },
        ]
      : [];

  return (
    <div className="space-y-4">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-semibold text-white">Side-by-Side Run Comparison</h4>
          <span className="text-[11px] text-slate-400">{runs.length} saved run(s)</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block text-[11px] text-amber-400 mb-1" htmlFor="compare-run-left">
              Run A (Amber Curve)
            </label>
            <select
              id="compare-run-left"
              value={leftRun?.id || ''}
              onChange={(e) => setLeftId(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-white"
            >
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.strategyName} · #{r.hash} ({new Date(r.createdAt).toLocaleDateString()})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-sky-400 mb-1" htmlFor="compare-run-right">
              Run B (Sky Curve)
            </label>
            <select
              id="compare-run-right"
              value={rightRun?.id || ''}
              onChange={(e) => setRightId(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-white"
            >
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.strategyName} · #{r.hash} ({new Date(r.createdAt).toLocaleDateString()})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Comparison Overlay Chart */}
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-40 bg-slate-950 rounded-lg border border-slate-800">
          <path d={`M ${toPolyline(leftSeries)}`} fill="none" stroke="#f59e0b" strokeWidth="2" />
          <path d={`M ${toPolyline(rightSeries)}`} fill="none" stroke="#38bdf8" strokeWidth="2" strokeDasharray="4 2" />
        </svg>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300 min-w-[360px]">
            <thead className="bg-slate-950 text-slate-400 text-[11px]">
              <tr>
                <th className="p-2">Metric</th>
                <th className="p-2 text-right text-amber-300">Run A</th>
                <th className="p-2 text-right text-sky-300">Run B</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {rows.map((r) => (
                <tr key={r.label}>
                  <td className="p-2 text-slate-400">{r.label}</td>
                  <td className="p-2 text-right font-mono tabular-nums text-white">{r.left}</td>
                  <td className="p-2 text-right font-mono tabular-nums text-white">{r.right}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {onLoadRun && leftRun && (
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => onLoadRun(leftRun)}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-semibold rounded-lg"
            >
              Inspect Run A Details
            </button>
            {rightRun && rightRun.id !== leftRun.id && (
              <button
                type="button"
                onClick={() => onLoadRun(rightRun)}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-sky-300 text-xs font-semibold rounded-lg"
              >
                Inspect Run B Details
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
