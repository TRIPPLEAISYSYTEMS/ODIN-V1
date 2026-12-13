import React, { useState, useEffect } from 'react';
import { useTrading } from '../context/TradingContext';
import { AccountType } from '../types/trade';
import { X, Wallet, Check, Sliders, Shield, BookOpen, DollarSign } from 'lucide-react';

interface AccountCustomizerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AccountCustomizerModal: React.FC<AccountCustomizerModalProps> = ({ isOpen, onClose }) => {
  const { activeAccount, updateAccount, strategies } = useTrading();

  const [name, setName] = useState(activeAccount.name);
  const [type, setType] = useState<AccountType>(activeAccount.type);
  const [initialBalance, setInitialBalance] = useState(activeAccount.initialBalance.toString());
  const [currentBalance, setCurrentBalance] = useState(activeAccount.currentBalance.toString());
  const [strategyId, setStrategyId] = useState(activeAccount.strategyId || strategies[0]?.id || '');

  // Prop firm details
  const [propName, setPropName] = useState(activeAccount.propFirmConfig?.propFirmName || 'FTMO 100K Challenge');
  const [targetProfitPct, setTargetProfitPct] = useState((activeAccount.propFirmConfig?.targetProfitPct || 10).toString());
  const [maxDailyLossPct, setMaxDailyLossPct] = useState((activeAccount.propFirmConfig?.maxDailyLossPct || 5).toString());
  const [maxTotalDrawdownPct, setMaxTotalDrawdownPct] = useState((activeAccount.propFirmConfig?.maxTotalDrawdownPct || 10).toString());

  const [savedSuccess, setSavedSuccess] = useState(false);

  useEffect(() => {
    setName(activeAccount.name);
    setType(activeAccount.type);
    setInitialBalance(activeAccount.initialBalance.toString());
    setCurrentBalance(activeAccount.currentBalance.toString());
    setStrategyId(activeAccount.strategyId || strategies[0]?.id || '');

    if (activeAccount.propFirmConfig) {
      setPropName(activeAccount.propFirmConfig.propFirmName || 'FTMO 100K Challenge');
      setTargetProfitPct((activeAccount.propFirmConfig.targetProfitPct || 10).toString());
      setMaxDailyLossPct((activeAccount.propFirmConfig.maxDailyLossPct || 5).toString());
      setMaxTotalDrawdownPct((activeAccount.propFirmConfig.maxTotalDrawdownPct || 10).toString());
    }
  }, [activeAccount, strategies]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const parsedInit = parseFloat(initialBalance);
    const initBal = Number.isFinite(parsedInit) ? parsedInit : 50000;
    const parsedCurr = parseFloat(currentBalance);
    const currBal = Number.isFinite(parsedCurr) ? parsedCurr : initBal;
    const targetPct = parseFloat(targetProfitPct) || 10;
    const dailyLossPct = parseFloat(maxDailyLossPct) || 5;
    const totalDrawdownPct = parseFloat(maxTotalDrawdownPct) || 10;

    updateAccount(activeAccount.id, {
      name: name.trim() || 'Trading Account',
      type,
      initialBalance: initBal,
      currentBalance: currBal,
      strategyId,
      propFirmConfig: type === 'PROP_FIRM' ? {
        propFirmName: propName.trim() || name.trim(),
        targetEquity: initBal + (initBal * targetPct) / 100,
        targetProfitPct: targetPct,
        maxDailyLossPct: dailyLossPct,
        maxTotalDrawdownPct: totalDrawdownPct,
        trailingDrawdown: false,
        status: activeAccount.propFirmConfig?.status || 'ACTIVE',
      } : undefined,
    });

    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
      onClose();
    }, 500);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Account Details and Parameters"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in"
    >
      <div className="relative w-full max-w-lg glass-tile rounded-3xl border border-white/15 shadow-[0_25px_70px_rgba(0,0,0,0.9)] flex flex-col max-h-[90vh] overflow-hidden">
        {/* Top Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-black/40 backdrop-blur-xl shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-400">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white uppercase tracking-wider font-mono">
                Account Details & Parameters
              </h2>
              <p className="text-[11px] text-slate-400 font-mono">
                Customize balance, trading mode, and strategy for {activeAccount.name}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Account Customizer"
            className="p-2 rounded-xl text-slate-400 hover:text-white bg-white/[0.04] hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5 overflow-y-auto font-mono text-xs">
          {/* Account Name & Mode */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-slate-300 font-bold block">Account Display Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Demo Account / FTMO Challenge"
                className="w-full p-2.5 rounded-xl bg-black/50 border border-white/10 text-white focus:outline-none focus:border-amber-400"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-slate-300 font-bold block">Account Mode</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as AccountType)}
                className="w-full p-2.5 rounded-xl bg-black/50 border border-white/10 text-amber-300 font-bold focus:outline-none focus:border-amber-400 cursor-pointer"
              >
                <option value="DEMO" className="bg-slate-900 text-white">🎮 Demo Account</option>
                <option value="LIVE" className="bg-slate-900 text-white">⚡ Live Account</option>
                <option value="PROP_FIRM" className="bg-slate-900 text-white">🏆 Prop Account</option>
              </select>
            </div>
          </div>

          {/* Balance Customization */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-2xl bg-white/[0.03] border border-white/10">
            <div className="space-y-1.5">
              <label className="text-slate-300 font-bold block flex items-center gap-1.5">
                <DollarSign className="w-3.5 h-3.5 text-amber-400" />
                <span>Initial Balance ($ USD)</span>
              </label>
              <input
                type="number"
                required
                step="500"
                value={initialBalance}
                onChange={(e) => setInitialBalance(e.target.value)}
                className="w-full p-2.5 rounded-xl bg-black/50 border border-white/10 text-white font-bold text-sm focus:outline-none focus:border-amber-400"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-slate-300 font-bold block flex items-center gap-1.5">
                <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                <span>Current Balance ($ USD)</span>
              </label>
              <input
                type="number"
                required
                step="100"
                value={currentBalance}
                onChange={(e) => setCurrentBalance(e.target.value)}
                className="w-full p-2.5 rounded-xl bg-black/50 border border-white/10 text-emerald-400 font-bold text-sm focus:outline-none focus:border-amber-400"
              />
            </div>
          </div>

          {/* Associated Strategy Selection */}
          <div className="space-y-1.5">
            <label className="text-slate-300 font-bold block flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-amber-400" />
              <span>Associated Strategy Playbook</span>
            </label>
            <select
              value={strategyId}
              onChange={(e) => setStrategyId(e.target.value)}
              className="w-full p-2.5 rounded-xl bg-black/50 border border-white/10 text-white focus:outline-none focus:border-amber-400 cursor-pointer"
            >
              {strategies.map((s) => (
                <option key={s.id} value={s.id} className="bg-slate-900 text-slate-200">
                  {s.name} ({s.category}) — Min 1:{s.minTargetRR} RR
                </option>
              ))}
            </select>
          </div>

          {/* Prop Firm Rule Customizations */}
          {type === 'PROP_FIRM' && (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-3">
              <span className="text-amber-300 font-bold uppercase tracking-wider block flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-amber-400" />
                <span>Prop Firm Challenge Rules</span>
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-slate-400 block mb-1 text-[10px]">Target Profit %</label>
                  <input
                    type="number"
                    step="0.5"
                    value={targetProfitPct}
                    onChange={(e) => setTargetProfitPct(e.target.value)}
                    className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white font-bold focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label className="text-slate-400 block mb-1 text-[10px]">Max Daily Loss %</label>
                  <input
                    type="number"
                    step="0.5"
                    value={maxDailyLossPct}
                    onChange={(e) => setMaxDailyLossPct(e.target.value)}
                    className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white font-bold focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label className="text-slate-400 block mb-1 text-[10px]">Max Total Loss %</label>
                  <input
                    type="number"
                    step="0.5"
                    value={maxTotalDrawdownPct}
                    onChange={(e) => setMaxTotalDrawdownPct(e.target.value)}
                    className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white font-bold focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Footer controls */}
          <div className="pt-4 border-t border-white/10 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 font-semibold"
            >
              Cancel
            </button>

            <button
              type="submit"
              className="px-6 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold flex items-center gap-2 shadow-[0_0_15px_rgba(245,158,11,0.3)] transition-all cursor-pointer"
            >
              {savedSuccess ? <Check className="w-4 h-4" /> : <Sliders className="w-4 h-4" />}
              <span>{savedSuccess ? 'Saved!' : 'Save Account Settings'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
