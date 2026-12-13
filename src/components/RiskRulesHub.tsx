import React, { useState } from 'react';
import { useTrading } from '../context/TradingContext';
import { Pair } from '../types/trade';
import { OdinSigil } from './OdinSigil';
import { runFullSystemAudit, downloadAuditReport } from '../lib/auditRunner';
import {
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Calculator,
  Compass,
  Layers,
  BookOpen,
} from 'lucide-react';

import { useInstruments } from '../lib/instruments/useInstruments';

export const RiskRulesHub: React.FC = () => {
  const { accountEquity, activeAccount, settings, defaultRiskPercent, setDefaultRiskPercent, trades, metrics } = useTrading();
  const { activeInstruments, getInstrumentBySymbol } = useInstruments();
  const [auditSuccessMsg, setAuditSuccessMsg] = useState<string | null>(null);

  const handleRunAudit = () => {
    const report = runFullSystemAudit(trades, activeAccount, settings, metrics);
    downloadAuditReport(report);
    setAuditSuccessMsg(`System Audit complete! Verified ${report.totalChecks} subsystems (${report.passedCount} Passed). Download started.`);
    setTimeout(() => setAuditSuccessMsg(null), 6000);
  };

  // Position Size Calculator State
  const [calcPair, setCalcPair] = useState<string>('EUR/USD');
  const [calcEquity, setCalcEquity] = useState<number>(accountEquity);
  const [calcRiskPct, setCalcRiskPct] = useState<number>(defaultRiskPercent);
  const [calcEntry, setCalcEntry] = useState<string>('1.08500');
  const [calcSL, setCalcSL] = useState<string>('1.08350');

  const numEntry = parseFloat(calcEntry) || 0;
  const numSL = parseFloat(calcSL) || 0;

  // Read instrument parameters dynamically from Instrument Registry
  const inst = getInstrumentBySymbol(calcPair);
  const pipSize = inst.pipSize || 0.0001;
  const priceDecimals = inst.decimals || 5;
  const pipValuePerLot = inst.contractSize * pipSize; // e.g. 100000 * 0.0001 = $10 for EUR/USD

  const pipsAtRisk = pipSize > 0 ? Math.abs(numEntry - numSL) / pipSize : 0;
  const riskAmount = Math.round(calcEquity * (calcRiskPct / 100));
  const lotSize = pipsAtRisk > 0 && pipValuePerLot > 0 ? (riskAmount / (pipsAtRisk * pipValuePerLot)).toFixed(2) : '0.00';

  // Minimum TP price for 1:2 RR
  const minTPPrice =
    numEntry >= numSL
      ? (numEntry + Math.abs(numEntry - numSL) * 2).toFixed(priceDecimals)
      : (numEntry - Math.abs(numEntry - numSL) * 2).toFixed(priceDecimals);

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="glass-tile rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            <OdinSigil size="sm" className="border border-amber-400/40" />
            <h1 className="text-base font-bold text-white tracking-wide uppercase">
              ODIN — Rules & Risk Architecture
            </h1>
            <span className="text-xs px-2.5 py-0.5 bg-amber-500/15 text-amber-300 font-mono font-semibold rounded-xl border border-amber-500/30 backdrop-blur-md">
              Institutional ICT / SMC Spec
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1 max-w-3xl leading-relaxed">
            High-probability reversal entries at high-quality Points of Interest (POI) with HTF bias confluence, liquidity sweeps, and Market Structure Shifts (MSS). Enforced daily risk gates eliminate emotional drawdown.
          </p>
        </div>

        <button
          onClick={handleRunAudit}
          className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 text-amber-300 text-xs font-semibold backdrop-blur-md transition-all cursor-pointer shadow-[0_0_15px_rgba(245,158,11,0.15)] shrink-0 active:scale-95"
          title="Run complete system audit and download detailed certification checklist report"
        >
          <ShieldCheck className="w-4 h-4 text-amber-400" />
          <span>Audit System & Download Report</span>
        </button>
      </div>

      {auditSuccessMsg && (
        <div className="p-3.5 bg-emerald-500/15 border border-emerald-500/35 rounded-2xl flex items-center justify-between text-xs text-emerald-200 shadow-[0_0_20px_rgba(16,185,129,0.15)] animate-in fade-in">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{auditSuccessMsg}</span>
          </div>
          <button
            onClick={() => setAuditSuccessMsg(null)}
            className="text-emerald-400 hover:text-white cursor-pointer text-xs"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Grid: Position Size Calculator + Section 2 Hard Risk Gates */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Interactive Risk & Lot Size Calculator */}
        <div className="glass-tile rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
            <h2 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <div className="glass-icon-box w-6 h-6 text-amber-400">
                <Calculator className="w-3.5 h-3.5" />
              </div>
              <span className="text-amber-200">Interactive Position & Lot Calculator</span>
            </h2>
            <span className="text-[11px] text-amber-400 font-mono">Enforcing §2 & §9</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Asset / Pair</label>
              <select
                value={calcPair}
                onChange={(e) => {
                  const p = e.target.value as Pair;
                  setCalcPair(p);
                  if (p.startsWith('XAU')) {
                    setCalcEntry('2730.00');
                    setCalcSL('2722.00');
                  } else if (p.startsWith('XAG')) {
                    setCalcEntry('32.400');
                    setCalcSL('32.150');
                  } else if (p.includes('JPY')) {
                    setCalcEntry('149.200');
                    setCalcSL('148.950');
                  } else {
                    setCalcEntry('1.08500');
                    setCalcSL('1.08350');
                  }
                }}
                className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-slate-200 cursor-pointer backdrop-blur-md focus:outline-none focus:border-amber-400/50"
              >
                {activeInstruments.map((inst) => (
                  <option key={inst.symbol} value={inst.symbol} className="bg-slate-900 text-slate-200">
                    {inst.symbol} — {inst.displayName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Account Balance ($)</label>
              <input
                type="number"
                value={calcEquity}
                onChange={(e) => setCalcEquity(Number(e.target.value))}
                className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-slate-200 backdrop-blur-md focus:outline-none focus:border-amber-400/50"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Entry Price</label>
              <input
                type="number"
                step="0.00001"
                value={calcEntry}
                onChange={(e) => setCalcEntry(e.target.value)}
                className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-slate-200 backdrop-blur-md focus:outline-none focus:border-amber-400/50"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Stop Loss Price</label>
              <input
                type="number"
                step="0.00001"
                value={calcSL}
                onChange={(e) => setCalcSL(e.target.value)}
                className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-slate-200 backdrop-blur-md focus:outline-none focus:border-amber-400/50"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Risk % (0.5%–1.0%)</label>
              <select
                value={calcRiskPct}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setCalcRiskPct(val);
                  setDefaultRiskPercent(val);
                }}
                className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-slate-200 cursor-pointer backdrop-blur-md focus:outline-none focus:border-amber-400/50"
              >
                <option value={0.5}>0.5% (Conservative)</option>
                <option value={0.75}>0.75% (Moderate)</option>
                <option value={1.0}>1.0% (Maximum Cap)</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">Dollar Risk Cap</label>
              <div className="px-3 py-2 bg-black/40 rounded-xl border border-white/10 text-slate-200 font-bold backdrop-blur-md">
                ${riskAmount.toLocaleString()} USD
              </div>
            </div>
          </div>

          {/* Calculator Output Card */}
          <div className="glass-tile-subtle p-4 rounded-xl border border-amber-400/30 grid grid-cols-1 sm:grid-cols-3 gap-3 text-center font-mono shadow-[0_0_20px_rgba(245,158,11,0.12)]">
            <div>
              <div className="text-[10px] text-slate-400 uppercase">Stop Distance</div>
              <div className="text-base font-bold text-white mt-0.5">{pipsAtRisk.toFixed(1)} Pips</div>
            </div>

            <div>
              <div className="text-[10px] text-slate-400 uppercase">Calculated Lot Size</div>
              <div className="text-base font-bold text-amber-400 mt-0.5">{lotSize} Lots</div>
            </div>

            <div>
              <div className="text-[10px] text-slate-400 uppercase">Min TP for 1:2 RR</div>
              <div className="text-base font-bold text-amber-300 mt-0.5">{minTPPrice}</div>
            </div>
          </div>
        </div>

        {/* Section 2: Hard Risk & Execution Gates */}
        <div className="glass-tile rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
            <h2 className="text-xs font-bold uppercase tracking-wider text-rose-400 flex items-center gap-2">
              <div className="glass-icon-box w-6 h-6 text-rose-400 border-rose-500/30">
                <ShieldAlert className="w-3.5 h-3.5" />
              </div>
              <span>Section 2: Risk Hard Gates (Always Enforced)</span>
            </h2>
            <span className="text-[11px] text-slate-400 font-mono">Non-Negotiable</span>
          </div>

          <div className="space-y-2.5 text-xs text-slate-300">
            <div className="p-3 glass-tile-subtle rounded-xl flex items-center justify-between">
              <div>
                <span className="font-bold text-white block">Risk Per Trade</span>
                <span className="text-slate-400 text-[11px]">0.5%–1.0% of account equity — fixed.</span>
              </div>
              <span className="font-mono text-amber-400 font-bold">Fixed Sizing</span>
            </div>

            <div className="p-3 glass-tile-subtle rounded-xl flex items-center justify-between">
              <div>
                <span className="font-bold text-white block">Max Trades Per Day</span>
                <span className="text-slate-400 text-[11px]">Strict ceiling of 5 setups per calendar day.</span>
              </div>
              <span className="font-mono text-amber-400 font-bold">5 Trades Max</span>
            </div>

            <div className="p-3 glass-tile-subtle rounded-xl flex items-center justify-between">
              <div>
                <span className="font-bold text-rose-400 block">Daily Loss Lockout</span>
                <span className="text-slate-400 text-[11px]">Stop trading for the day after the 3rd loss.</span>
              </div>
              <span className="font-mono text-rose-400 font-bold">3 Losses Cap</span>
            </div>

            <div className="p-3 glass-tile-subtle rounded-xl flex items-center justify-between">
              <div>
                <span className="font-bold text-white block">Revenge Trading Ban</span>
                <span className="text-slate-400 text-[11px]">Zero re-entries after stop-outs outside kill zone.</span>
              </div>
              <span className="font-mono text-slate-400 font-bold">Prohibited</span>
            </div>

            <div className="p-3 glass-tile-subtle rounded-xl flex items-center justify-between">
              <div>
                <span className="font-bold text-white block">Trade Plan Invariance</span>
                <span className="text-slate-400 text-[11px]">Hold per original plan — no emotion-driven exits.</span>
              </div>
              <span className="font-mono text-amber-400 font-bold">Enforced</span>
            </div>
          </div>
        </div>
      </div>

      {/* Grid: Confluence Checklist (§6) & Kill Zone / News Filters (§7 & §8) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Section 6: Confluence Checklist */}
        <div className="glass-tile rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
            <h2 className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-2">
              <div className="glass-icon-box w-6 h-6 text-amber-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
              </div>
              <span>Section 6: Entry Confluence Checklist</span>
            </h2>
            <span className="text-[11px] text-slate-400 font-mono">Pass / Fail Gate</span>
          </div>

          <div className="space-y-2 text-xs text-slate-300 font-mono">
            {[
              '1. Market is not ranging, and not in a pullback against 4H HTF bias',
              '2. Entry POI is a valid FVG / IFVG / Order Block / Flip Zone (Breaker)',
              '3. POI is confirmed by S.Z / D.Z confluence and above-average volume',
              '4. A liquidity sweep has occurred at/near the POI (prior highs/lows)',
              '5. Market Structure Shift (MSS) confirmed on LTF (1m / 5m)',
              '6. Setup falls within London Kill Zone (06:00–09:00 UTC)',
              '7. No high-impact news blackout active for either currency in pair',
              '8. Resulting structural Risk-to-Reward (RR) ≥ 1:2',
            ].map((rule, idx) => (
              <div key={idx} className="p-2.5 glass-tile-subtle rounded-xl flex items-center gap-2.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>{rule}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Section 7 & 8: Session Kill Zone & News Blackout */}
        <div className="glass-tile rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
            <h2 className="text-xs font-bold uppercase tracking-wider text-amber-200 flex items-center gap-2">
              <div className="glass-icon-box w-6 h-6 text-amber-400">
                <Clock className="w-3.5 h-3.5" />
              </div>
              <span>Section 7 & 8: Kill Zone & News Filter</span>
            </h2>
            <span className="text-[11px] text-slate-400 font-mono">Volatility Filters</span>
          </div>

          <div className="space-y-3 text-xs text-slate-300">
            <div className="p-3.5 glass-tile-subtle rounded-xl">
              <span className="font-bold text-white block mb-1">London Kill Zone Window (§7)</span>
              <p className="text-slate-400 text-[11px] leading-relaxed">
                <strong className="text-amber-400">06:00–09:00 UTC</strong> (9:00 AM–12:00 PM Nairobi EAT, UTC+3). Constant year-round (Nairobi does not observe DST). Capitalizes on London open volatility and initial liquidity sweeps.
              </p>
            </div>

            <div className="p-3.5 glass-tile-subtle rounded-xl">
              <span className="font-bold text-amber-300 block mb-1">Economic News Blackout Windows (§8)</span>
              <div className="space-y-1.5 text-slate-400 text-[11px]">
                <div>• <strong>Standard Red Folder:</strong> 15 min before → 15 min after</div>
                <div>• <strong>Major Events (NFP, FOMC, CPI):</strong> <span className="text-amber-300 font-bold">60 min before → 60 min after</span></div>
                <div>• <strong>Open Trades:</strong> Flatten/close before blackout window begins.</div>
                <div>• <strong>Currencies Monitored:</strong> USD, EUR, GBP, JPY, CAD, AUD.</div>
              </div>
            </div>

            <div className="p-3.5 glass-tile-subtle rounded-xl">
              <span className="font-bold text-white block mb-1">Active Pairs Traded (§10)</span>
              <div className="flex flex-wrap items-center gap-2 font-mono text-amber-400 font-semibold text-xs mt-1">
                <span>EUR/USD</span> · <span>GBP/USD</span> · <span>USD/JPY</span> · <span>USD/CAD</span> · <span>AUD/USD</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
