import React, { useState, useEffect, useMemo } from 'react';
import {
  PaperAccountState,
  PaperOrderSide,
  PaperOrderType,
} from '../../types/charting';
import {
  loadPaperAccount,
  savePaperAccount,
  createInitialPaperAccount,
  placePaperOrder,
  cancelPaperOrder,
  closePaperPosition,
  evaluatePaperTriggers,
  computeUnrealizedPnlUSD,
  buildDomLadder,
} from '../../lib/paperTrading';
import { X, RotateCcw, ArrowUpRight, ArrowDownRight, Layers } from 'lucide-react';

interface PaperTradingPanelProps {
  isOpen: boolean;
  onClose: () => void;
  symbol: string;
  currentPrice: number;
  candleHigh?: number;
  candleLow?: number;
  isReplayActive?: boolean;
}

export const PaperTradingPanel: React.FC<PaperTradingPanelProps> = ({
  isOpen,
  onClose,
  symbol,
  currentPrice,
  candleHigh,
  candleLow,
  isReplayActive = false,
}) => {
  const [paper, setPaper] = useState<PaperAccountState>(() => loadPaperAccount());
  const [tab, setTab] = useState<'ORDER' | 'DOM' | 'POSITIONS'>('ORDER');
  const [orderType, setOrderType] = useState<PaperOrderType>('MARKET');
  const [quantity, setQuantity] = useState<string>('0.10');
  const [limitPrice, setLimitPrice] = useState<string>('');
  const [stopLoss, setStopLoss] = useState<string>('');
  const [takeProfit, setTakeProfit] = useState<string>('');

  // Mark-to-market trigger evaluation when price/replay bar moves
  useEffect(() => {
    if (!Number.isFinite(currentPrice) || currentPrice <= 0) return;
    setPaper((prev) => {
      const next = evaluatePaperTriggers(prev, symbol, {
        price: currentPrice,
        high: candleHigh,
        low: candleLow,
      });
      if (next !== prev) savePaperAccount(next);
      return next;
    });
  }, [symbol, currentPrice, candleHigh, candleLow]);

  useEffect(() => {
    savePaperAccount(paper);
  }, [paper]);

  const openPositions = useMemo(
    () => paper.positions.filter((p) => p.status === 'OPEN'),
    [paper.positions]
  );
  const workingOrders = useMemo(
    () => paper.orders.filter((o) => o.status === 'WORKING'),
    [paper.orders]
  );

  const totalUnrealized = useMemo(
    () =>
      openPositions.reduce(
        (sum, pos) =>
          sum + computeUnrealizedPnlUSD(pos, pos.symbol === symbol ? currentPrice : pos.entryPrice),
        0
      ),
    [openPositions, symbol, currentPrice]
  );

  const equity = paper.balanceUSD + totalUnrealized;
  const domLevels = useMemo(() => buildDomLadder(currentPrice, symbol, 5), [currentPrice, symbol]);

  if (!isOpen) return null;

  const submitOrder = (side: PaperOrderSide, customPrice?: number, overrideType?: PaperOrderType) => {
    if (!Number.isFinite(currentPrice) || currentPrice <= 0) return;
    const typeToUse = overrideType ?? orderType;
    const px = customPrice ?? (parseFloat(limitPrice) || currentPrice);
    const sl = stopLoss ? parseFloat(stopLoss) : undefined;
    const tp = takeProfit ? parseFloat(takeProfit) : undefined;

    setPaper((prev) =>
      placePaperOrder(prev, {
        symbol,
        side,
        type: typeToUse,
        quantity: parseFloat(quantity) || 0.1,
        currentPrice,
        limitPrice: typeToUse === 'LIMIT' ? px : undefined,
        stopPrice: typeToUse === 'STOP' ? px : undefined,
        stopLoss: Number.isFinite(sl as number) ? sl : undefined,
        takeProfit: Number.isFinite(tp as number) ? tp : undefined,
        note: isReplayActive ? 'Replay Paper Trade' : 'Simulated Paper Trade',
      })
    );
  };

  return (
    <div
      aria-label="Paper Trading Simulator"
      className="w-80 bg-[#0b0f17] border-l border-white/10 flex flex-col h-full shrink-0 text-xs"
    >
      {/* Header */}
      <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between">
        <div className="min-w-0">
          <div className="font-bold text-amber-300 font-mono text-[11px] uppercase tracking-wider truncate">
            Paper Simulator {isReplayActive ? '· Replay' : ''}
          </div>
          <div className="text-[10px] text-slate-400 truncate">
            Isolated from Live &amp; Prop-Firm Risk Engine
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Reset Paper Account ($100k)"
            onClick={() => setPaper(createInitialPaperAccount(100_000))}
            className="p-1 text-slate-400 hover:text-amber-300 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Close Paper Trading"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Account Bar */}
      <div className="px-3 py-2 bg-black/40 border-b border-white/10 grid grid-cols-2 gap-2 font-mono text-[11px]">
        <div>
          <div className="text-[10px] text-slate-400">Paper Balance</div>
          <div className="text-white font-bold tabular-nums">${paper.balanceUSD.toLocaleString()}</div>
        </div>
        <div>
          <div className="text-[10px] text-slate-400">Open P&amp;L / Equity</div>
          <div className={`font-bold tabular-nums ${totalUnrealized >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            {totalUnrealized >= 0 ? '+' : ''}${totalUnrealized.toFixed(2)} (${equity.toLocaleString(undefined, { maximumFractionDigits: 0 })})
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-white/10 text-[11px] font-semibold">
        {(['ORDER', 'DOM', 'POSITIONS'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`flex-1 py-2 cursor-pointer transition-colors ${
              tab === t
                ? 'text-amber-300 border-b-2 border-amber-400 bg-amber-500/10'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {t === 'ORDER'
              ? 'Order Ticket'
              : t === 'DOM'
              ? 'DOM Ladder'
              : `Pos (${openPositions.length + workingOrders.length})`}
          </button>
        ))}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {tab === 'ORDER' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between font-mono text-[11px] text-slate-300">
              <span className="font-bold text-white">{symbol}</span>
              <span>Mark: {currentPrice > 0 ? currentPrice.toFixed(currentPrice > 100 ? 2 : 5) : '—'}</span>
            </div>

            <div className="grid grid-cols-3 gap-1">
              {(['MARKET', 'LIMIT', 'STOP'] as const).map((ot) => (
                <button
                  key={ot}
                  type="button"
                  onClick={() => setOrderType(ot)}
                  className={`py-1 rounded-lg text-[10px] font-bold cursor-pointer border ${
                    orderType === ot
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                      : 'bg-white/5 text-slate-400 border-white/10'
                  }`}
                >
                  {ot}
                </button>
              ))}
            </div>

            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Volume / Lots</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white"
              />
            </div>

            {orderType !== 'MARKET' && (
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">
                  {orderType === 'LIMIT' ? 'Limit Price' : 'Stop Trigger Price'}
                </label>
                <input
                  type="number"
                  step="0.00001"
                  value={limitPrice}
                  onChange={(e) => setLimitPrice(e.target.value)}
                  placeholder={String(currentPrice || '')}
                  className="w-full bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Stop Loss</label>
                <input
                  type="number"
                  step="0.00001"
                  value={stopLoss}
                  onChange={(e) => setStopLoss(e.target.value)}
                  placeholder="Optional"
                  className="w-full bg-slate-950 border border-white/15 rounded-lg px-2 py-1 text-xs font-mono text-rose-300"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Take Profit</label>
                <input
                  type="number"
                  step="0.00001"
                  value={takeProfit}
                  onChange={(e) => setTakeProfit(e.target.value)}
                  placeholder="Optional"
                  className="w-full bg-slate-950 border border-white/15 rounded-lg px-2 py-1 text-xs font-mono text-emerald-300"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={currentPrice <= 0}
                onClick={() => submitOrder('BUY')}
                className="py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                Buy {orderType}
              </button>
              <button
                type="button"
                disabled={currentPrice <= 0}
                onClick={() => submitOrder('SELL')}
                className="py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
              >
                <ArrowDownRight className="w-3.5 h-3.5" />
                Sell {orderType}
              </button>
            </div>
          </div>
        )}

        {tab === 'DOM' && (
          <div className="space-y-1.5">
            <div className="text-[10px] text-slate-400 flex items-center justify-between font-mono">
              <span className="flex items-center gap-1"><Layers className="w-3 h-3" /> Simulated DOM</span>
              <span>Click level for Limit</span>
            </div>
            {domLevels.length === 0 ? (
              <p className="text-center text-slate-500 py-6">Load market candles to view DOM ladder.</p>
            ) : (
              <div className="border border-white/10 rounded-xl overflow-hidden font-mono text-[10px]">
                {domLevels.map((lvl, idx) => (
                  <div
                    key={idx}
                    className={`grid grid-cols-3 px-2 py-1 items-center border-b border-white/5 ${
                      lvl.side === 'SPREAD' ? 'bg-amber-500/15 text-amber-300 font-bold' : 'bg-black/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => submitOrder('BUY', lvl.price, 'LIMIT')}
                      className="text-left text-emerald-400 hover:underline cursor-pointer"
                    >
                      {lvl.bidSize > 0 ? `${lvl.bidSize} BUY` : ''}
                    </button>
                    <span className="text-center text-slate-200 tabular-nums">{lvl.price}</span>
                    <button
                      type="button"
                      onClick={() => submitOrder('SELL', lvl.price, 'LIMIT')}
                      className="text-right text-rose-400 hover:underline cursor-pointer"
                    >
                      {lvl.askSize > 0 ? `SELL ${lvl.askSize}` : ''}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'POSITIONS' && (
          <div className="space-y-2">
            {openPositions.length === 0 && workingOrders.length === 0 ? (
              <p className="text-center text-slate-500 py-6">No open paper positions or working orders.</p>
            ) : (
              <>
                {openPositions.map((pos) => {
                  const pnl = computeUnrealizedPnlUSD(
                    pos,
                    pos.symbol === symbol ? currentPrice : pos.entryPrice
                  );
                  return (
                    <div
                      key={pos.id}
                      className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-1 font-mono text-[11px]"
                    >
                      <div className="flex items-center justify-between">
                        <span className={pos.side === 'BUY' ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                          {pos.side} {pos.quantity} {pos.symbol}
                        </span>
                        <span className={pnl >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                          {pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span>Entry: {pos.entryPrice}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setPaper((prev) =>
                              closePaperPosition(
                                prev,
                                pos.id,
                                pos.symbol === symbol && currentPrice > 0 ? currentPrice : pos.entryPrice
                              )
                            )
                          }
                          className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                  );
                })}
                {workingOrders.map((ord) => (
                  <div
                    key={ord.id}
                    className="p-2.5 rounded-xl bg-white/[0.02] border border-amber-500/30 space-y-1 font-mono text-[11px]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-amber-300 font-bold">
                        {ord.type} {ord.side} {ord.symbol}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPaper((prev) => cancelPaperOrder(prev, ord.id))}
                        className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Trigger: {ord.limitPrice ?? ord.stopPrice} · Qty {ord.quantity}
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
