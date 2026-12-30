import React, { useMemo, useState } from 'react';
import { useTrading } from '../context/TradingContext';
import { isScoutTestTrade } from '../lib/scout/scoutAutoLog';
import { EquityCurveChart } from './charts/EquityCurveChart';
import { BreakdownCharts } from './charts/BreakdownCharts';
import { AiPostTradeCoach } from './AiPostTradeCoach';
import {
  TrendingUp,
  BarChart3,
  Award,
  ShieldCheck,
  Percent,
  Download,
  Calendar,
  Layers,
  ArrowUpRight,
  ArrowDownRight,
  Sparkles,
  PieChart,
} from 'lucide-react';

export const AnalyticsView: React.FC = () => {
  const { trades, metrics, accountEquity, exportCSV, exportJSON, activeAccount } = useTrading();
  const [filterPeriod, setFilterPeriod] = useState<'ALL' | '30D' | '90D'>('ALL');
  const [selectedPairFilter, setSelectedPairFilter] = useState<string>('ALL');

  // Strictly sandbox Scout Research Lab trades out of main Analytics
  const accountTrades = useMemo(
    () =>
      trades.filter(
        (t) => !isScoutTestTrade(t) && (!t.accountId || t.accountId === activeAccount.id)
      ),
    [trades, activeAccount.id]
  );

  // Filter trades based on selected controls
  const filteredTrades = accountTrades.filter((t) => {
    if (selectedPairFilter !== 'ALL' && t.pair !== selectedPairFilter) return false;
    if (filterPeriod === 'ALL') return true;
    const tradeDate = new Date(t.date).getTime();
    const daysAgo = (Date.now() - tradeDate) / (1000 * 3600 * 24);
    if (filterPeriod === '30D' && daysAgo > 30) return false;
    if (filterPeriod === '90D' && daysAgo > 90) return false;
    return true;
  });

  const closedTrades = filteredTrades.filter((t) => t.status !== 'OPEN');
  const winTrades = closedTrades.filter((t) => t.status === 'WIN');
  const lossTrades = closedTrades.filter((t) => t.status === 'LOSS');
  const beTrades = closedTrades.filter((t) => t.status === 'BREAKEVEN');

  const totalClosed = closedTrades.length;
  const winRate = totalClosed > 0 ? ((winTrades.length / totalClosed) * 100).toFixed(1) : '0.0';
  const totalNetR = closedTrades.reduce((acc, t) => acc + (t.realizedR || 0), 0);
  const totalNetUSD = closedTrades.reduce((acc, t) => acc + (t.pnlUSD || 0), 0);

  const availablePairsInFiltered = Array.from(new Set(accountTrades.map((t) => t.pair)));

  return (
    <div className="space-y-5 max-w-[1400px] mx-auto animate-in fade-in duration-200">
      {/* Top Header & Filter Bar */}
      <div className="glass-tile rounded-2xl px-3 sm:px-5 py-3 border border-white/10 flex flex-wrap items-center justify-between gap-3 sm:gap-4 text-xs">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 shrink-0">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold text-white tracking-wide uppercase font-mono flex flex-wrap items-center gap-2">
              <span>Quantitative Performance Analytics</span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30 whitespace-nowrap">
                {activeAccount.name}
              </span>
            </h1>
            <p className="text-[11px] text-slate-400">
              Deterministic R-Multiple expectancy, peak-to-trough drawdown sequences, and confluence attribution
            </p>
          </div>
        </div>

        {/* Filter Controls & Exporters */}
        <div className="flex items-center gap-2 sm:gap-2.5 overflow-x-auto scroll-strip max-w-full pb-0.5 sm:pb-0">
          {/* Pair Filter */}
          <div className="flex items-center gap-1.5 bg-black/50 border border-white/10 rounded-xl px-2.5 py-1 shrink-0">
            <span className="text-[10px] font-bold text-slate-400 uppercase">Pair:</span>
            <select
              value={selectedPairFilter}
              onChange={(e) => setSelectedPairFilter(e.target.value)}
              className="bg-transparent text-amber-300 font-mono font-bold text-xs focus:outline-none cursor-pointer"
            >
              <option value="ALL" className="bg-slate-900 text-white">All Pairs ({accountTrades.length})</option>
              {availablePairsInFiltered.map((p) => (
                <option key={p} value={p} className="bg-slate-900 text-white">
                  {p}
                </option>
              ))}
            </select>
          </div>

          {/* Time Filter */}
          <div className="flex items-center bg-black/50 border border-white/10 rounded-xl p-0.5 font-mono text-[11px] shrink-0">
            {(['ALL', '90D', '30D'] as const).map((period) => (
              <button
                key={period}
                onClick={() => setFilterPeriod(period)}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer font-bold whitespace-nowrap ${
                  filterPeriod === period
                    ? 'bg-amber-500 text-slate-950 shadow-[0_0_10px_rgba(245,158,11,0.3)]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {period === 'ALL' ? 'All Time' : period}
              </button>
            ))}
          </div>

          {/* Export Actions */}
          <button
            onClick={exportCSV}
            title="Export trades as CSV spreadsheet"
            className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-amber-400" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Primary Mathematical KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="glass-tile rounded-2xl p-4 border border-white/10">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Net Realized R</span>
          <div className={`text-xl font-bold font-mono tabular-nums mt-1 ${totalNetR >= 0 ? 'text-amber-400' : 'text-rose-400'}`}>
            {totalNetR >= 0 ? `+${totalNetR.toFixed(2)}R` : `${totalNetR.toFixed(2)}R`}
          </div>
          <div className="text-[11px] font-mono text-slate-400 mt-1 flex justify-between">
            <span>Expectancy:</span>
            <span className="text-amber-300 font-bold">+{metrics.expectancyR}R / trade</span>
          </div>
        </div>

        <div className="glass-tile rounded-2xl p-4 border border-white/10">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Net Realized P&L</span>
          <div className={`text-xl font-bold font-mono tabular-nums mt-1 ${totalNetUSD >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            {totalNetUSD >= 0 ? `+$${totalNetUSD.toLocaleString()}` : `-$${Math.abs(totalNetUSD).toLocaleString()}`}
          </div>
          <div className="text-[11px] font-mono text-slate-400 mt-1 flex justify-between">
            <span>Capital:</span>
            <span className="text-white font-bold">${accountEquity.toLocaleString()}</span>
          </div>
        </div>

        <div className="glass-tile rounded-2xl p-4 border border-white/10">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Win Rate %</span>
          <div className="text-xl font-bold font-mono tabular-nums text-white mt-1">
            {winRate}%
          </div>
          <div className="text-[11px] font-mono text-slate-400 mt-1 flex gap-1.5">
            <span className="text-emerald-400 font-bold">{winTrades.length}W</span>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span className="text-rose-400 font-bold">{lossTrades.length}L</span>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span className="text-slate-300">{beTrades.length}BE</span>
          </div>
        </div>

        <div className="glass-tile rounded-2xl p-4 border border-white/10">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Profit Factor</span>
          <div className="text-xl font-bold font-mono tabular-nums text-white mt-1">
            {metrics.profitFactor}
          </div>
          <div className="text-[11px] font-mono text-slate-400 mt-1 flex justify-between">
            <span>Avg Win/Loss:</span>
            <span className="text-amber-300 font-bold font-mono">{metrics.avgWinR}R / {metrics.avgLossR}R</span>
          </div>
        </div>

        <div className="glass-tile rounded-2xl p-4 border border-white/10">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Peak-to-Trough DD</span>
          <div className="text-xl font-bold font-mono tabular-nums text-rose-400 mt-1">
            -{metrics.maxDrawdownR}R
          </div>
          <div className="text-[11px] font-mono text-slate-400 mt-1 flex justify-between">
            <span>Equity DD:</span>
            <span className="text-rose-400 font-bold">-{metrics.maxDrawdownPercent}%</span>
          </div>
        </div>

        <div className="glass-tile rounded-2xl p-4 border border-white/10">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Confluence Pass</span>
          <div className="text-xl font-bold font-mono tabular-nums text-white mt-1">
            {metrics.ruleComplianceRate}%
          </div>
          <div className="text-[11px] font-mono text-slate-400 mt-1">
            {closedTrades.filter(t => t.ruleComplianceScore >= 8).length} / {totalClosed} Followed Plan
          </div>
        </div>
      </div>

      {/* Main Equity Curve & Growth Chart */}
      <div className="glass-tile rounded-2xl p-5 border border-white/10 space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-white/10 text-xs">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-amber-400" />
            <span className="font-bold text-white uppercase tracking-wider font-mono">
              Deterministic Cumulative Equity & R-Multiple Growth
            </span>
          </div>
          <span className="text-[11px] text-slate-400 font-mono">
            {closedTrades.length} Closed Trades Indexed
          </span>
        </div>

        <EquityCurveChart
          trades={filteredTrades}
          transactions={activeAccount.transactions}
          initialEquity={activeAccount.initialBalance}
          height={280}
        />
      </div>

      {/* Deep Factor Breakdowns (Pair, POI, Timeframe, Compliance) */}
      <BreakdownCharts trades={filteredTrades} />

      {/* AI Post-Trade Coach: Tilt & Checklist Edge */}
      <AiPostTradeCoach trades={filteredTrades} />
    </div>
  );
};
