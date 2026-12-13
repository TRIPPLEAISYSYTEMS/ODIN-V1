import React, { useState } from 'react';
import { Candle } from '../../lib/marketData/qualityReport';
import { Instrument } from '../../lib/instruments/registry';
import { StrategyDefinition } from '../../lib/backtest/strategySchema';
import {
  runWalkForwardAndSweep,
  WalkForwardObjective,
  WalkForwardResult,
} from '../../lib/backtest/walkForward';
import { BacktestConfig } from '../../lib/backtest/engine';
import { AlertTriangle, Play } from 'lucide-react';

interface WalkForwardPanelProps {
  strategy: StrategyDefinition;
  instruments: Instrument[];
  candlesBySymbol: Record<string, Candle[]>;
  conversionCandlesBySymbol?: Record<string, Candle[]>;
  ltfCandlesBySymbol?: Record<string, Candle[]>;
  initialBalance: number;
  sizingModel: BacktestConfig['sizingModel'];
  sizingValue: number;
  sameBarResolution: BacktestConfig['sameBarResolution'];
  costs: BacktestConfig['costs'];
}

function parseNumberList(input: string, fallback: number[]): number[] {
  const nums = input
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  return nums.length > 0 ? nums : fallback;
}

export const WalkForwardPanel: React.FC<WalkForwardPanelProps> = ({
  strategy,
  instruments,
  candlesBySymbol,
  conversionCandlesBySymbol,
  ltfCandlesBySymbol,
  initialBalance,
  sizingModel,
  sizingValue,
  sameBarResolution,
  costs,
}) => {
  const [inSampleRatioPct, setInSampleRatioPct] = useState<number>(70);
  const [windowCount, setWindowCount] = useState<number>(3);
  const [objective, setObjective] = useState<WalkForwardObjective>('netPnlUSD');
  const [slGridInput, setSlGridInput] = useState<string>('1.0, 1.5, 2.0');
  const [tpGridInput, setTpGridInput] = useState<string>('1.5, 2.0, 3.0');
  const [wfResult, setWfResult] = useState<WalkForwardResult | null>(null);
  const [wfError, setWfError] = useState<string | null>(null);

  const hasCandles = Object.values(candlesBySymbol).some((arr) => arr && arr.length >= 20);

  const handleRunWalkForward = () => {
    setWfError(null);
    try {
      const res = runWalkForwardAndSweep({
        baseConfig: {
          strategy,
          instruments,
          candlesBySymbol,
          conversionCandlesBySymbol,
          ltfCandlesBySymbol,
          initialBalance,
          sizingModel,
          sizingValue,
          sameBarResolution,
          costs,
        },
        inSampleRatio: Math.min(0.85, Math.max(0.5, inSampleRatioPct / 100)),
        windowCount: Math.max(2, Math.min(6, windowCount)),
        objective,
        grid: {
          stopLossValues: parseNumberList(slGridInput, [1.0, 1.5, 2.0]),
          takeProfitValues: parseNumberList(tpGridInput, [1.5, 2.0, 3.0]),
        },
      });
      setWfResult(res);
    } catch (err: any) {
      setWfError(err?.message || 'Walk-forward optimization failed');
    }
  };

  if (!hasCandles) {
    return (
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-8 text-center text-xs text-slate-400">
        Run a deterministic backtest with loaded market candles first to unlock Walk-Forward Analysis &amp; Grid Parameter Sweeps.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-semibold text-white">Walk-Forward Optimization &amp; Grid Sweep</h4>
            <p className="text-[11px] text-slate-400">
              Parameters are selected strictly on In-Sample slices (&lt; split) and validated Out-of-Sample.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunWalkForward}
            className="px-4 py-1.5 bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold rounded-lg flex items-center gap-1.5 whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-black" />
            Run Walk-Forward
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1" htmlFor="wf-is-ratio">
              In-Sample (%)
            </label>
            <input
              id="wf-is-ratio"
              type="number"
              min="50"
              max="85"
              value={inSampleRatioPct}
              onChange={(e) => setInSampleRatioPct(parseInt(e.target.value, 10) || 70)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-white font-mono tabular-nums"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1" htmlFor="wf-windows">
              Windows
            </label>
            <input
              id="wf-windows"
              type="number"
              min="2"
              max="6"
              value={windowCount}
              onChange={(e) => setWindowCount(parseInt(e.target.value, 10) || 3)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-white font-mono tabular-nums"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1" htmlFor="wf-objective">
              Objective
            </label>
            <select
              id="wf-objective"
              value={objective}
              onChange={(e) => setObjective(e.target.value as WalkForwardObjective)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-white"
            >
              <option value="netPnlUSD">Net P&amp;L ($)</option>
              <option value="sharpe">Sharpe Ratio</option>
              <option value="profitFactor">Profit Factor</option>
              <option value="expectancyR">Expectancy (R)</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1" htmlFor="wf-sl-grid">
              SL Grid ({strategy.stopLoss.type === 'pips' ? 'pips' : 'ATR'})
            </label>
            <input
              id="wf-sl-grid"
              type="text"
              value={slGridInput}
              onChange={(e) => setSlGridInput(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-white font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1" htmlFor="wf-tp-grid">
              TP Grid (R)
            </label>
            <input
              id="wf-tp-grid"
              type="text"
              value={tpGridInput}
              onChange={(e) => setTpGridInput(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-white font-mono"
            />
          </div>
        </div>

        {wfError && (
          <div role="alert" className="p-2.5 bg-red-950/70 border border-red-800 rounded-lg text-xs text-red-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{wfError}</span>
          </div>
        )}
      </div>

      {wfResult && (
        <div className="space-y-4">
          {wfResult.overfittingWarning && (
            <div
              role="alert"
              className="p-3 bg-amber-950/60 border border-amber-700/80 rounded-xl text-amber-200 text-xs flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{wfResult.overfittingWarning}</span>
            </div>
          )}

          {/* Summary Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-400">Best In-Sample Params</div>
              <div className="text-sm font-bold font-mono text-amber-300 mt-1">
                SL {wfResult.bestInSampleCandidate.params.stopLossValue} / TP{' '}
                {wfResult.bestInSampleCandidate.params.takeProfitValue}R
              </div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-400">Overall OOS Return %</div>
              <div
                className={`text-sm font-bold font-mono tabular-nums mt-1 ${
                  wfResult.overallOosReturnPercent >= 0 ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                {wfResult.overallOosReturnPercent.toFixed(2)}%
              </div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-400">Efficiency Ratio (OOS / IS)</div>
              <div className="text-sm font-bold font-mono tabular-nums text-white mt-1">
                {wfResult.efficiencyRatio.toFixed(2)}
              </div>
            </div>
          </div>

          {/* Grid Sweep Table with Explicit OOS Column */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
            <h4 className="text-xs font-semibold text-white">Parameter Sweep: In-Sample vs Out-of-Sample</h4>
            <div className="overflow-x-auto max-h-60">
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="bg-slate-950 text-slate-400 text-[11px]">
                  <tr>
                    <th className="p-2">SL / TP</th>
                    <th className="p-2 text-right">IS Trades</th>
                    <th className="p-2 text-right">IS Net P&amp;L</th>
                    <th className="p-2 text-right">IS Return %</th>
                    <th className="p-2 text-right">OOS Trades</th>
                    <th className="p-2 text-right">OOS Net P&amp;L</th>
                    <th className="p-2 text-right">OOS Return %</th>
                    <th className="p-2 text-right">OOS PF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {wfResult.gridRows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-800/40">
                      <td className="p-2 font-mono text-white">
                        {row.params.stopLossValue} / {row.params.takeProfitValue}R
                      </td>
                      <td className="p-2 text-right font-mono tabular-nums">{row.inSampleTrades}</td>
                      <td className="p-2 text-right font-mono tabular-nums">${row.inSamplePnlUSD.toLocaleString()}</td>
                      <td className="p-2 text-right font-mono tabular-nums">{row.inSampleReturnPercent.toFixed(2)}%</td>
                      <td className="p-2 text-right font-mono tabular-nums">{row.outOfSampleTrades}</td>
                      <td
                        className={`p-2 text-right font-mono tabular-nums font-semibold ${
                          row.outOfSamplePnlUSD >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        ${row.outOfSamplePnlUSD.toLocaleString()}
                      </td>
                      <td className="p-2 text-right font-mono tabular-nums">{row.outOfSampleReturnPercent.toFixed(2)}%</td>
                      <td className="p-2 text-right font-mono tabular-nums">{row.outOfSampleProfitFactor.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Rolling Windows Table */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
            <h4 className="text-xs font-semibold text-white">Rolling Windows ({wfResult.windows.length})</h4>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="bg-slate-950 text-slate-400 text-[11px]">
                  <tr>
                    <th className="p-2">Window</th>
                    <th className="p-2">Selected Params</th>
                    <th className="p-2 text-right">IS Return %</th>
                    <th className="p-2 text-right">OOS Return %</th>
                    <th className="p-2 text-right">IS Trades</th>
                    <th className="p-2 text-right">OOS Trades</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {wfResult.windows.map((w) => (
                    <tr key={w.windowIndex}>
                      <td className="p-2 font-mono">W{w.windowIndex + 1}</td>
                      <td className="p-2 font-mono text-amber-300">
                        SL {w.selectedParams.stopLossValue} / TP {w.selectedParams.takeProfitValue}R
                      </td>
                      <td className="p-2 text-right font-mono tabular-nums">{w.inSampleReturnPercent.toFixed(2)}%</td>
                      <td
                        className={`p-2 text-right font-mono tabular-nums font-semibold ${
                          w.outOfSampleReturnPercent >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {w.outOfSampleReturnPercent.toFixed(2)}%
                      </td>
                      <td className="p-2 text-right font-mono tabular-nums">{w.inSampleTrades}</td>
                      <td className="p-2 text-right font-mono tabular-nums">{w.outOfSampleTrades}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
