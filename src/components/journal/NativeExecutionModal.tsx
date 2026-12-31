import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, X } from 'lucide-react';
import type { BrokerConnectionPublic, ExecuteBrokerOrderResponse } from '../../types/broker';
import type { ExecutionOrderType, QuantityUnit } from '../../types/execution';
import { executeBrokerOrder, generateClientOrderId } from '../../lib/brokerClient';

interface NativeExecutionModalProps {
  isOpen: boolean;
  connections: BrokerConnectionPublic[];
  initialConnectionId?: string;
  onClose: () => void;
  onExecuted?: (conn: BrokerConnectionPublic, response: ExecuteBrokerOrderResponse) => void;
}

export const NativeExecutionModal: React.FC<NativeExecutionModalProps> = ({
  isOpen,
  connections,
  initialConnectionId,
  onClose,
  onExecuted,
}) => {
  const executableConnections = connections.filter((c) => c.executionEnabled);

  const [connectionId, setConnectionId] = useState(initialConnectionId || executableConnections[0]?.id || '');
  const [symbol, setSymbol] = useState('EUR/USD');
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<ExecutionOrderType>('MARKET');
  const [quantity, setQuantity] = useState('0.1');
  const [unit, setUnit] = useState<QuantityUnit>('LOTS');
  const [requestedPrice, setRequestedPrice] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [takeProfit, setTakeProfit] = useState('');
  const [comment, setComment] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ExecuteBrokerOrderResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setConfirmed(false);
    setResult(null);
    setErrorMsg(null);
    const chosen =
      executableConnections.find((c) => c.id === initialConnectionId) || executableConnections[0];
    if (chosen) {
      setConnectionId(chosen.id);
      setUnit(chosen.platform === 'OANDA' ? 'BASE_UNITS' : 'LOTS');
      setQuantity(chosen.platform === 'OANDA' ? '1000' : '0.1');
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, initialConnectionId, onClose]);

  if (!isOpen) return null;

  const activeConn = executableConnections.find((c) => c.id === connectionId);
  const isLiveOrProp = activeConn?.accountMode === 'LIVE' || activeConn?.accountMode === 'PROP_FIRM';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConn) {
      setErrorMsg('Select a connected broker account with execution enabled.');
      return;
    }
    if (!confirmed) {
      setErrorMsg('Please explicitly confirm this execution before submitting.');
      return;
    }
    const qtyNum = Number(quantity);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      setErrorMsg('Quantity must be a positive number.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setResult(null);
    try {
      const response = await executeBrokerOrder(activeConn.id, {
        clientOrderId: generateClientOrderId('odin'),
        symbol: symbol.trim().toUpperCase(),
        side,
        orderType,
        quantity: qtyNum,
        unit,
        requestedPrice: requestedPrice.trim() ? Number(requestedPrice) : undefined,
        stopLoss: stopLoss.trim() ? Number(stopLoss) : undefined,
        takeProfit: takeProfit.trim() ? Number(takeProfit) : undefined,
        comment: comment.trim() || undefined,
        userConfirmed: true,
      });
      setResult(response);
      setConfirmed(false);
      if (response.ok && onExecuted) {
        onExecuted(activeConn, response);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Execution request failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Native broker order ticket"
        className="w-full max-w-lg rounded-2xl bg-slate-950/95 border border-white/15 shadow-2xl p-5 space-y-4 text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/10">
          <div>
            <h2 className="text-base font-bold text-white font-mono">Native Broker Execution Ticket</h2>
            <p className="text-[11px] text-slate-400">
              Submit directly to your connected broker or queue for your MT4/MT5 EA terminal
            </p>
          </div>
          <button
            type="button"
            aria-label="Close order ticket"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {executableConnections.length === 0 ? (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-400/35 text-amber-100 space-y-1">
            <div className="font-semibold">No broker account enabled for execution</div>
            <p className="text-[11px] text-slate-300">
              Open <strong>Settings → Multi-Account</strong>, connect your broker or MetaTrader terminal, and toggle <strong>Exec: ON</strong>.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3 font-mono">
            <div>
              <label className="text-slate-400 block mb-1">Target Account</label>
              <select
                value={connectionId}
                onChange={(e) => {
                  const next = executableConnections.find((c) => c.id === e.target.value);
                  setConnectionId(e.target.value);
                  if (next) setUnit(next.platform === 'OANDA' ? 'BASE_UNITS' : 'LOTS');
                }}
                className="w-full p-2.5 rounded-xl bg-black/50 border border-white/15 text-white"
              >
                {executableConnections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label} [{c.accountMode} · {c.platform}]
                  </option>
                ))}
              </select>
            </div>

            {isLiveOrProp && activeConn && (
              <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-100 text-[11px] flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                <span>
                  <strong>{activeConn.accountMode === 'PROP_FIRM' ? 'PROP FIRM ACCOUNT' : 'LIVE CAPITAL'}:</strong>{' '}
                  Orders route directly to {activeConn.brokerName}. Verify lot size and stop loss rules.
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-slate-400 block mb-1">Symbol</label>
                <input
                  type="text"
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                  className="w-full p-2 rounded-xl bg-black/50 border border-white/15 text-white uppercase"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Order Type</label>
                <select
                  value={orderType}
                  onChange={(e) => setOrderType(e.target.value as ExecutionOrderType)}
                  className="w-full p-2 rounded-xl bg-black/50 border border-white/15 text-white"
                >
                  <option value="MARKET">MARKET</option>
                  <option value="LIMIT">LIMIT</option>
                  <option value="STOP">STOP</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSide('BUY')}
                className={`py-2 rounded-xl font-bold border cursor-pointer ${
                  side === 'BUY'
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                    : 'bg-black/40 text-slate-300 border-white/10'
                }`}
              >
                BUY
              </button>
              <button
                type="button"
                onClick={() => setSide('SELL')}
                className={`py-2 rounded-xl font-bold border cursor-pointer ${
                  side === 'SELL'
                    ? 'bg-rose-500 text-white border-rose-400'
                    : 'bg-black/40 text-slate-300 border-white/10'
                }`}
              >
                SELL
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-slate-400 block mb-1">Quantity</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-full p-2 rounded-xl bg-black/50 border border-white/15 text-white"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Unit</label>
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as QuantityUnit)}
                  className="w-full p-2 rounded-xl bg-black/50 border border-white/15 text-white"
                >
                  <option value="LOTS">LOTS</option>
                  <option value="BASE_UNITS">BASE_UNITS</option>
                  <option value="CONTRACTS">CONTRACTS</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {orderType !== 'MARKET' && (
                <div>
                  <label className="text-slate-400 block mb-1">Entry Price</label>
                  <input
                    type="number"
                    step="any"
                    value={requestedPrice}
                    onChange={(e) => setRequestedPrice(e.target.value)}
                    className="w-full p-2 rounded-xl bg-black/50 border border-white/15 text-white"
                  />
                </div>
              )}
              <div>
                <label className="text-slate-400 block mb-1">Stop Loss</label>
                <input
                  type="number"
                  step="any"
                  value={stopLoss}
                  onChange={(e) => setStopLoss(e.target.value)}
                  placeholder="Optional"
                  className="w-full p-2 rounded-xl bg-black/50 border border-white/15 text-white"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Take Profit</label>
                <input
                  type="number"
                  step="any"
                  value={takeProfit}
                  onChange={(e) => setTakeProfit(e.target.value)}
                  placeholder="Optional"
                  className="w-full p-2 rounded-xl bg-black/50 border border-white/15 text-white"
                />
              </div>
            </div>

            <div>
              <label className="text-slate-400 block mb-1">Order Comment (optional)</label>
              <input
                type="text"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Setup / playbook tag"
                className="w-full p-2 rounded-xl bg-black/50 border border-white/15 text-white"
              />
            </div>

            <label className="flex items-start gap-2 p-2.5 rounded-xl bg-white/5 border border-white/10 text-[11px] text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I confirm sending <strong>{side} {quantity} {unit} {symbol.toUpperCase()}</strong> ({orderType}) to{' '}
                <strong>{activeConn?.label}</strong>. Orders are only marked FILLED after broker confirmation.
              </span>
            </label>

            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-200 flex items-center gap-2 text-[11px]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {result && (
              <div
                className={`p-3 rounded-xl border text-[11px] space-y-1 ${
                  result.status === 'EXECUTED'
                    ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                    : result.status === 'QUEUED'
                      ? 'bg-sky-500/15 border-sky-400/35 text-sky-200'
                      : 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {result.status} · Provenance: {result.provenance}
                  </span>
                </div>
                <div>{result.message}</div>
                {result.brokerExecutionId && (
                  <div className="text-[10px]">
                    Exec #{result.brokerExecutionId}
                    {result.fillPrice !== undefined ? ` @ ${result.fillPrice}` : ''}
                    {result.commission !== undefined ? ` · Comm: ${result.commission}` : ''}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl bg-white/5 text-slate-300 cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={submitting || !confirmed}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold cursor-pointer disabled:opacity-50"
              >
                {submitting
                  ? 'Sending...'
                  : activeConn?.platform === 'MT5_EA' || activeConn?.platform === 'MT4_EA'
                    ? 'Queue MT Order'
                    : 'Submit Broker Order'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
