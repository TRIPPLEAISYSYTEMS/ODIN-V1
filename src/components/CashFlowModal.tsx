import React, { useState } from 'react';
import { useTrading } from '../context/TradingContext';
import { X, ArrowDownRight, ArrowUpRight, DollarSign, Wallet, ShieldCheck, CheckCircle2 } from 'lucide-react';

export const CashFlowModal: React.FC = () => {
  const {
    isCashFlowModalOpen,
    closeCashFlowModal,
    activeAccount,
    depositCash,
    withdrawCash,
  } = useTrading();

  const [type, setType] = useState<'DEPOSIT' | 'WITHDRAWAL'>('DEPOSIT');
  const [amount, setAmount] = useState<string>('5000');
  const [note, setNote] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  React.useEffect(() => {
    if (!isCashFlowModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeCashFlowModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCashFlowModalOpen, closeCashFlowModal]);

  if (!isCashFlowModalOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const numAmount = parseFloat(amount);

    const res =
      type === 'DEPOSIT'
        ? depositCash(numAmount, note || 'Manual Capital Deposit')
        : withdrawCash(numAmount, note || 'Capital Withdrawal');

    if (!res.success) {
      setErrorMsg(res.error || 'Transaction rejected.');
      return;
    }

    setSuccessMsg(
      type === 'DEPOSIT'
        ? `Successfully deposited $${numAmount.toLocaleString()} into ${activeAccount.name}`
        : `Successfully withdrew $${numAmount.toLocaleString()} from ${activeAccount.name}`
    );

    setTimeout(() => {
      setSuccessMsg(null);
      setNote('');
      closeCashFlowModal();
    }, 1200);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cash Flow Management"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
    >
      <div className="relative w-full max-w-md glass-tile rounded-3xl p-6 sm:p-8 space-y-6 border border-amber-400/30 shadow-[0_20px_60px_rgba(0,0,0,0.85)] animate-in fade-in zoom-in-95">
        {/* Close Button */}
        <button
          type="button"
          onClick={closeCashFlowModal}
          aria-label="Close Cash Flow Modal"
          className="absolute top-5 right-5 p-2 rounded-xl text-slate-400 hover:text-white bg-white/[0.04] hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Modal Header */}
        <div className="space-y-1.5 text-center">
          <div className="flex justify-center mb-1">
            <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
              <Wallet className="w-6 h-6" />
            </div>
          </div>
          <h2 className="text-lg font-bold text-white tracking-wide uppercase flex items-center justify-center gap-2">
            <span>Cash Flow Management</span>
          </h2>
          <p className="text-xs text-slate-400 font-mono">
            {activeAccount.name} ({activeAccount.type === 'PROP_FIRM' ? 'Prop Firm' : 'Demo'})
          </p>
        </div>

        {/* Active Account Balance Card */}
        <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 flex items-center justify-between text-xs font-mono">
          <span className="text-slate-400">Current Balance:</span>
          <span className="text-base font-black text-emerald-400">
            ${activeAccount.currentBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>

        {errorMsg && (
          <div role="alert" className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-mono">
            {errorMsg}
          </div>
        )}

        {successMsg ? (
          <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <span>{successMsg}</span>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Type selector */}
            <div className="grid grid-cols-2 p-1 rounded-2xl bg-black/50 border border-white/10 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setType('DEPOSIT');
                  setErrorMsg(null);
                }}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-xl transition-all cursor-pointer ${
                  type === 'DEPOSIT'
                    ? 'bg-emerald-500 text-slate-950 font-bold shadow-[0_0_15px_rgba(16,185,129,0.3)]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <ArrowDownRight className="w-4 h-4" />
                <span>Capital Deposit</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setType('WITHDRAWAL');
                  setErrorMsg(null);
                }}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-xl transition-all cursor-pointer ${
                  type === 'WITHDRAWAL'
                    ? 'bg-rose-500 text-slate-950 font-bold shadow-[0_0_15px_rgba(244,63,94,0.3)]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Withdrawal</span>
              </button>
            </div>

            {/* Amount input */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-300 font-mono">Transaction Amount ($ USD)</label>
              <div className="relative">
                <DollarSign className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                <input
                  type="number"
                  step="any"
                  min="1"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="5000"
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-black/50 border border-white/10 text-white font-mono text-sm placeholder:text-slate-600 focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            {/* Quick preset buttons */}
            <div className="flex items-center gap-2">
              {[1000, 5000, 10000, 25000, 50000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAmount(String(preset))}
                  className="flex-1 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[10px] font-mono text-slate-300 border border-white/10 transition-colors cursor-pointer"
                >
                  +${(preset / 1000).toFixed(0)}k
                </button>
              ))}
            </div>

            {/* Note input */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-300 font-mono">Transaction Note / Reference</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={type === 'DEPOSIT' ? 'e.g. Prop Firm Challenge Capital / Account Top Up' : 'e.g. Profit Split Withdrawal'}
                className="w-full px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs placeholder:text-slate-600 focus:outline-none focus:border-amber-400"
              />
            </div>

            <button
              type="submit"
              className={`w-full py-2.5 px-4 font-bold text-xs rounded-xl transition-all cursor-pointer ${
                type === 'DEPOSIT'
                  ? 'bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 text-slate-950 shadow-[0_0_20px_rgba(16,185,129,0.35)]'
                  : 'bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-400 hover:to-rose-500 text-white shadow-[0_0_20px_rgba(244,63,94,0.35)]'
              }`}
            >
              Confirm {type === 'DEPOSIT' ? 'Capital Deposit' : 'Withdrawal'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
