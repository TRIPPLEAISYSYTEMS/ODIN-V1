import React, { useState, useEffect, useRef } from 'react';
import { useTrading } from '../context/TradingContext';
import { AccountType } from '../types/trade';
import type { BrokerConnectionPublic } from '../types/broker';
import { X, Wallet, Check, Sliders, Shield, BookOpen, DollarSign, FlaskConical } from 'lucide-react';
import { useFocusTrap } from '../lib/useFocusTrap';
import { BrokerConnectionsCard } from './settings/BrokerConnectionsCard';
import { NativeExecutionModal } from './journal/NativeExecutionModal';
import { listBrokerConnections, mapBrokerDealToTrade } from '../lib/brokerClient';
import { isScoutTestDemoAccount } from '../lib/scout/scoutAutoLog';

interface AccountCustomizerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AccountCustomizerModal: React.FC<AccountCustomizerModalProps> = ({ isOpen, onClose }) => {
  const { activeAccount, accounts, updateAccount, strategies, trades, addTrade } = useTrading();
  const dialogRef = useRef<HTMLDivElement | null>(null);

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
  const [brokerSyncNotice, setBrokerSyncNotice] = useState<string | null>(null);
  const [brokerTicketState, setBrokerTicketState] = useState<{
    open: boolean;
    connections: BrokerConnectionPublic[];
    initialConnectionId?: string;
  }>({ open: false, connections: [] });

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
    setBrokerSyncNotice(null);
  }, [activeAccount.id]);

  useFocusTrap(dialogRef, isOpen && !brokerTicketState.open, onClose);

  if (!isOpen) return null;

  const isScoutLabAccount = isScoutTestDemoAccount(activeAccount);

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
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Account Details and Parameters"
        onClick={onClose}
        className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md overflow-y-auto animate-in fade-in"
      >
        <div
          ref={dialogRef}
          onClick={(e) => e.stopPropagation()}
          className="relative w-full max-w-2xl glass-tile rounded-3xl border border-white/15 shadow-[0_25px_70px_rgba(0,0,0,0.9)] flex flex-col my-auto max-h-[92dvh] overflow-hidden"
        >
          {/* Top Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-black/40 backdrop-blur-xl shrink-0">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-400">
                <Wallet className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white uppercase tracking-wider font-mono">
                  Account Details &amp; Parameters
                </h2>
                <p className="text-[11px] text-slate-400 font-mono">
                  Customize balance, strategy, and broker/MT5 connections for {activeAccount.name}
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

          {/* Scrollable Content: Account Form + Sibling Broker/MT5 Section (no nested forms) */}
          <div className="overflow-y-auto">
            <form onSubmit={handleSubmit} className="p-6 space-y-5 font-mono text-xs">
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
                  className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 font-semibold cursor-pointer"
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

            {/* Sibling Broker & MT4/MT5 Connection Section (strictly outside account form) */}
            <div className="px-6 pb-6 space-y-3">
              {brokerSyncNotice && (
                <div className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-xs flex items-center justify-between gap-2">
                  <span>{brokerSyncNotice}</span>
                  <button
                    type="button"
                    onClick={() => setBrokerSyncNotice(null)}
                    className="text-[11px] underline cursor-pointer shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {isScoutLabAccount ? (
                <div className="p-4 rounded-2xl bg-sky-500/10 border border-sky-400/25 text-xs text-sky-100 flex items-start gap-2.5">
                  <FlaskConical className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
                  <span>
                    This is the sandboxed Scout Research Lab test-demo account. Connect live or prop firm brokers inside a regular Live, Prop Firm, or Demo account, or manage Scout MT5 bots under <strong>Scout → Scout Lab</strong>.
                  </span>
                </div>
              ) : (
                <BrokerConnectionsCard
                  accounts={accounts}
                  filterAccountId={activeAccount.id}
                  compact
                  onOpenTradeTicket={async (connection) => {
                    try {
                      const res = await listBrokerConnections();
                      setBrokerTicketState({
                        open: true,
                        connections: res.connections.length > 0 ? res.connections : [connection],
                        initialConnectionId: connection.id,
                      });
                    } catch {
                      setBrokerTicketState({
                        open: true,
                        connections: [connection],
                        initialConnectionId: connection.id,
                      });
                    }
                  }}
                  onSyncDeals={(connection, snapshot) => {
                    if (
                      typeof addTrade !== 'function' ||
                      !Array.isArray(snapshot.recentDeals) ||
                      snapshot.recentDeals.length === 0
                    ) {
                      return;
                    }
                    const existingExecIds = new Set(
                      trades.flatMap((t) => [
                        ...(t.rawBrokerEvents || []).flatMap((ev) =>
                          [ev.brokerExecutionId, ev.eventId].filter((v): v is string => Boolean(v))
                        ),
                        ...(t.execution?.brokerExecutionId ? [t.execution.brokerExecutionId] : []),
                      ])
                    );
                    let importedCount = 0;
                    for (const deal of snapshot.recentDeals) {
                      if (existingExecIds.has(deal.brokerExecutionId)) continue;
                      const mapped = mapBrokerDealToTrade(deal, connection, snapshot.equity);
                      addTrade(mapped, { overrideReason: `Broker-confirmed deal sync (${connection.label})` });
                      existingExecIds.add(deal.brokerExecutionId);
                      importedCount += 1;
                    }
                    if (importedCount > 0) {
                      setBrokerSyncNotice(
                        `Synced ${importedCount} broker-confirmed deal${importedCount === 1 ? '' : 's'} from ${connection.label}.`
                      );
                    }
                  }}
                />
              )}
            </div>
          </div>
        </div>
      </div>

      <NativeExecutionModal
        isOpen={brokerTicketState.open}
        connections={brokerTicketState.connections}
        initialConnectionId={brokerTicketState.initialConnectionId}
        onClose={() => setBrokerTicketState((prev) => ({ ...prev, open: false }))}
      />
    </>
  );
};
