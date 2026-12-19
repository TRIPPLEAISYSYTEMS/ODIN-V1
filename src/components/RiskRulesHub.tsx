import React, { useState } from 'react';
import { useTrading } from '../context/TradingContext';
import { DEFAULT_TRADE_PLAN, Pair } from '../types/trade';
import { runFullSystemAudit, downloadAuditReport } from '../lib/auditRunner';
import { formatSessionWindowInTimezone, NAIROBI_TIMEZONE } from '../lib/tradingDay';
import {
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  Clock,
  Calculator,
  Sliders,
} from 'lucide-react';

import { useInstruments } from '../lib/instruments/useInstruments';

export const RiskRulesHub: React.FC = () => {
  const {
    accountEquity,
    activeAccount,
    settings,
    defaultRiskPercent,
    setDefaultRiskPercent,
    trades,
    metrics,
    setActiveTab,
    openSettingsSection,
  } = useTrading();
  const { activeInstruments, getInstrumentBySymbol } = useInstruments();
  const [auditSuccessMsg, setAuditSuccessMsg] = useState<string | null>(null);

  const plan = {
    ...DEFAULT_TRADE_PLAN,
    ...(settings.tradePlan || {}),
    entryRules:
      settings.tradePlan?.entryRules && settings.tradePlan.entryRules.length > 0
        ? settings.tradePlan.entryRules
        : DEFAULT_TRADE_PLAN.entryRules,
  };

  const handleRunAudit = () => {
    const report = runFullSystemAudit(trades, activeAccount, settings, metrics);
    downloadAuditReport(report);
    setAuditSuccessMsg(`System Audit complete! Verified ${report.totalChecks} subsystems (${report.passedCount} Passed). Download started.`);
    setTimeout(() => setAuditSuccessMsg(null), 6000);
  };

  const navigateSettingsSection = (section: 'risk' | 'sessions' | 'pairs') => {
    if (typeof openSettingsSection === 'function') {
      openSettingsSection(section);
    } else {
      setActiveTab('settings');
    }
  };

  const handleEditRulesInSettings = () => {
    navigateSettingsSection('risk');
  };

  // Position Size Calculator State
  const [calcPair, setCalcPair] = useState<string>('EUR/USD');
  const [calcEquity, setCalcEquity] = useState<number>(accountEquity);
  const [calcRiskPct, setCalcRiskPct] = useState<number>(defaultRiskPercent);
  const [calcEntry, setCalcEntry] = useState<string>('1.08500');
  const [calcSL, setCalcSL] = useState<string>('1.08350');

  const rawEntry = Number.parseFloat(calcEntry);
  const rawSL = Number.parseFloat(calcSL);
  const numEntry = Number.isFinite(rawEntry) && rawEntry > 0 ? rawEntry : 0;
  const numSL = Number.isFinite(rawSL) && rawSL > 0 ? rawSL : 0;
  const safeEquity = Number.isFinite(calcEquity) && calcEquity > 0 ? calcEquity : 0;
  const safeRiskPct = Number.isFinite(calcRiskPct) && calcRiskPct > 0 ? calcRiskPct : 0;

  // Read instrument parameters dynamically from Instrument Registry
  const inst = getInstrumentBySymbol(calcPair);
  const pipSize = inst.pipSize || 0.0001;
  const priceDecimals = inst.decimals || 5;
  const pipValuePerLot = inst.contractSize * pipSize;

  const hasValidStop = numEntry > 0 && numSL > 0 && Math.abs(numEntry - numSL) > 1e-9;
  const pipsAtRisk = hasValidStop && pipSize > 0 ? Math.abs(numEntry - numSL) / pipSize : 0;
  const riskAmount = Math.round(safeEquity * (safeRiskPct / 100) * 100) / 100;
  const rawLots =
    hasValidStop && pipsAtRisk > 0 && pipValuePerLot > 0
      ? riskAmount / (pipsAtRisk * pipValuePerLot)
      : 0;
  const lotSize = Number.isFinite(rawLots) && rawLots > 0 ? rawLots.toFixed(2) : '0.00';

  const targetRR = plan.minTargetRR || 2.0;
  const rawMinTP =
    hasValidStop
      ? numEntry >= numSL
        ? numEntry + Math.abs(numEntry - numSL) * targetRR
        : numEntry - Math.abs(numEntry - numSL) * targetRR
      : NaN;
  const minTPPrice = Number.isFinite(rawMinTP) && rawMinTP > 0 ? rawMinTP.toFixed(priceDecimals) : '—';

  const monitoredCurrencies = Array.from(
    new Set(
      activeInstruments
        .flatMap((i) => i.symbol.split('/'))
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean)
    )
  );

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="glass-tile rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            <h1 className="text-base font-bold text-white tracking-wide uppercase">
              Rules &amp; Risk Architecture
            </h1>
            <span className="text-xs px-2.5 py-0.5 bg-amber-500/15 text-amber-300 font-mono font-semibold rounded-xl border border-amber-500/30 backdrop-blur-md">
              {plan.planTitle}
            </span>
          </div>
          <p className="text-xs text-slate-300 mt-1 max-w-3xl leading-relaxed">
            {plan.thesis}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleEditRulesInSettings}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-100 text-xs font-semibold backdrop-blur-md transition-all cursor-pointer active:scale-95"
          >
            <Sliders className="w-3.5 h-3.5 text-amber-300" />
            <span>Edit Plan &amp; Rules in Settings</span>
          </button>

          <button
            type="button"
            onClick={handleRunAudit}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 text-amber-300 text-xs font-semibold backdrop-blur-md transition-all cursor-pointer shadow-[0_0_15px_rgba(245,158,11,0.15)] shrink-0 active:scale-95"
            title="Run complete system audit and download detailed certification checklist report"
          >
            <ShieldCheck className="w-4 h-4 text-amber-400" />
            <span>Audit System & Download Report</span>
          </button>
        </div>
      </div>

      {auditSuccessMsg && (
        <div className="p-3.5 bg-emerald-500/15 border border-emerald-500/35 rounded-2xl flex items-center justify-between text-xs text-emerald-200 shadow-[0_0_20px_rgba(16,185,129,0.15)] animate-in fade-in">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{auditSuccessMsg}</span>
          </div>
          <button
            type="button"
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
            <span className="text-[11px] text-amber-400 font-mono">Target 1:{targetRR} RR</span>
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
                {activeInstruments.map((item) => (
                  <option key={item.symbol} value={item.symbol} className="bg-slate-900 text-slate-200">
                    {item.symbol} — {item.displayName}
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
              <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                Risk % ({plan.minRiskPercent}%–{plan.maxRiskPercent}%)
              </label>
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
                <option value={1.0}>1.0% (Standard)</option>
                <option value={1.5}>1.5% (Aggressive)</option>
                <option value={2.0}>2.0% (Max Ceiling)</option>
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
              <div className="text-[10px] text-slate-400 uppercase">Min TP for 1:{targetRR} RR</div>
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
              <span>Section 2: Risk Hard Gates (Live Settings)</span>
            </h2>
            <button
              type="button"
              onClick={() => navigateSettingsSection('risk')}
              className="text-[11px] text-amber-300 hover:text-amber-200 underline decoration-amber-400/50 underline-offset-2 font-mono cursor-pointer transition-colors"
            >
              Editable in Settings
            </button>
          </div>

          <div className="space-y-2.5 text-xs text-slate-300">
            <div className="p-3 glass-tile-subtle rounded-xl flex items-center justify-between gap-2">
              <div>
                <span className="font-bold text-white block">Risk Per Trade</span>
                <span className="text-slate-400 text-[11px]">
                  {plan.minRiskPercent}%–{plan.maxRiskPercent}% of account equity (default {settings.defaultRiskPercent}%).
                </span>
              </div>
              <span className="font-mono text-amber-400 font-bold shrink-0">Fixed Sizing</span>
            </div>

            <div className="p-3 glass-tile-subtle rounded-xl flex items-center justify-between gap-2">
              <div>
                <span className="font-bold text-white block">Max Trades Per Day</span>
                <span className="text-slate-400 text-[11px]">
                  Strict ceiling of {settings.maxDailyTrades} setups per trading day.
                </span>
              </div>
              <span className="font-mono text-amber-400 font-bold shrink-0">{settings.maxDailyTrades} Trades Max</span>
            </div>

            <div className="p-3 glass-tile-subtle rounded-xl flex items-center justify-between gap-2">
              <div>
                <span className="font-bold text-rose-400 block">Daily Loss Lockout</span>
                <span className="text-slate-400 text-[11px]">
                  Stop trading for the day after {settings.maxDailyLosses} losses.
                </span>
              </div>
              <span className="font-mono text-rose-400 font-bold shrink-0">{settings.maxDailyLosses} Losses Cap</span>
            </div>

            <div className="p-3 glass-tile-subtle rounded-xl flex items-center justify-between gap-2">
              <div>
                <span className="font-bold text-white block">Revenge Trading Ban</span>
                <span className="text-slate-400 text-[11px]">
                  {plan.banRevengeTrading
                    ? 'Zero re-entries after stop-outs outside kill zone.'
                    : 'Advisory only — manual discretion permitted.'}
                </span>
              </div>
              <span className={`font-mono font-bold shrink-0 ${plan.banRevengeTrading ? 'text-amber-300' : 'text-slate-400'}`}>
                {plan.banRevengeTrading ? 'Prohibited' : 'Advisory'}
              </span>
            </div>

            <div className="p-3 glass-tile-subtle rounded-xl flex items-center justify-between gap-2">
              <div>
                <span className="font-bold text-white block">Trade Plan Invariance</span>
                <span className="text-slate-400 text-[11px]">
                  {plan.enforcePlanInvariance
                    ? 'Hold per original plan — no emotion-driven exits.'
                    : 'Flexible exit management enabled.'}
                </span>
              </div>
              <span className={`font-mono font-bold shrink-0 ${plan.enforcePlanInvariance ? 'text-amber-400' : 'text-slate-400'}`}>
                {plan.enforcePlanInvariance ? 'Enforced' : 'Optional'}
              </span>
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
            <div className="flex items-center gap-3 shrink-0">
              <span className="text-[11px] text-slate-400 font-mono">
                Min {settings.minConfluenceRequired}/10 Score
              </span>
              <button
                type="button"
                onClick={() => navigateSettingsSection('risk')}
                className="text-[11px] text-amber-300 hover:text-amber-200 underline decoration-amber-400/50 underline-offset-2 font-mono cursor-pointer transition-colors"
              >
                Editable in Settings
              </button>
            </div>
          </div>

          <div className="space-y-2 text-xs text-slate-300 font-mono">
            {plan.entryRules.map((rule, idx) => (
              <div key={idx} className="p-2.5 glass-tile-subtle rounded-xl flex items-start gap-2.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  {idx + 1}. {rule}
                </span>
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
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-bold text-white block">
                  {settings.sessionName || 'London Kill Zone'} Window (§7)
                </span>
                <button
                  type="button"
                  onClick={() => navigateSettingsSection('sessions')}
                  className="text-[11px] text-amber-300 hover:text-amber-200 underline decoration-amber-400/50 underline-offset-2 font-mono cursor-pointer transition-colors shrink-0"
                >
                  Editable in Settings
                </button>
              </div>
              <p className="text-slate-400 text-[11px] leading-relaxed">
                <strong className="text-amber-400">
                  {formatSessionWindowInTimezone(settings.sessionStartUTC, settings.sessionEndUTC, settings.timezone || NAIROBI_TIMEZONE)}
                </strong>{' '}
                ({settings.timezone || NAIROBI_TIMEZONE}).
                {settings.enableNYSession
                  ? ` NY Session also active (${formatSessionWindowInTimezone(settings.nySessionStartUTC, settings.nySessionEndUTC, settings.timezone || NAIROBI_TIMEZONE)}).`
                  : ' Single primary kill zone enforced.'}
              </p>
            </div>

            <div className="p-3.5 glass-tile-subtle rounded-xl">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-bold text-amber-300 block">Economic News Blackout Windows (§8)</span>
                <button
                  type="button"
                  onClick={() => navigateSettingsSection('risk')}
                  className="text-[11px] text-amber-300 hover:text-amber-200 underline decoration-amber-400/50 underline-offset-2 font-mono cursor-pointer transition-colors shrink-0"
                >
                  Editable in Settings
                </button>
              </div>
              <div className="space-y-1.5 text-slate-400 text-[11px]">
                <div>
                  • <strong>Standard Red Folder:</strong> {plan.standardNewsBlackoutMin} min before → {plan.standardNewsBlackoutMin} min after
                </div>
                <div>
                  • <strong>Major Events (NFP, FOMC, CPI):</strong>{' '}
                  <span className="text-amber-300 font-bold">
                    {plan.majorNewsBlackoutMin} min before → {plan.majorNewsBlackoutMin} min after
                  </span>
                </div>
                <div>• <strong>Open Trades:</strong> Flatten/close before blackout window begins.</div>
                <div>
                  • <strong>Currencies Monitored:</strong> {monitoredCurrencies.join(', ') || 'USD, EUR, GBP, JPY, CAD, AUD'}.
                </div>
              </div>
            </div>

            <div className="p-3.5 glass-tile-subtle rounded-xl">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-bold text-white block">Active Pairs Traded (§10)</span>
                <button
                  type="button"
                  onClick={() => navigateSettingsSection('pairs')}
                  className="text-[11px] text-amber-300 hover:text-amber-200 underline decoration-amber-400/50 underline-offset-2 font-mono cursor-pointer transition-colors shrink-0"
                >
                  Editable in Settings
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono text-amber-400 font-semibold text-xs mt-1">
                {activeInstruments.map((item) => (
                  <span key={item.symbol} className="px-2 py-0.5 rounded-lg bg-white/[0.04] border border-white/10">
                    {item.symbol}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

