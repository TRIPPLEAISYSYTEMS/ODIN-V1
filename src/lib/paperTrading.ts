import {
  PaperAccountState,
  PaperOrder,
  PaperOrderSide,
  PaperOrderType,
  PaperPosition,
} from '../types/charting';

export const STORAGE_KEY_PAPER_ACCOUNT = 'odin_paper_trading_v1';

export function getPaperContractMultiplier(symbol: string): number {
  const s = (symbol || '').toUpperCase();
  if (s.includes('XAU')) return 100;
  if (s.includes('XAG')) return 5000;
  if (s.includes('BTC') || s.includes('ETH') || s.includes('SOL')) return 1;
  if (s.includes('JPY')) return 1000; // per unit price quote approximation for P&L USD normalization
  if (s.includes('/') && !s.includes('BTC') && !s.includes('ETH')) return 100000;
  return 100;
}

export function createInitialPaperAccount(startingBalanceUSD: number = 100_000): PaperAccountState {
  return {
    balanceUSD: startingBalanceUSD,
    startingBalanceUSD,
    orders: [],
    positions: [],
    updatedAt: Date.now(),
  };
}

export function loadPaperAccount(): PaperAccountState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PAPER_ACCOUNT);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.balanceUSD === 'number' && Array.isArray(parsed.positions)) {
        return parsed;
      }
    }
  } catch {}
  return createInitialPaperAccount(100_000);
}

export function savePaperAccount(state: PaperAccountState): void {
  try {
    localStorage.setItem(STORAGE_KEY_PAPER_ACCOUNT, JSON.stringify(state));
  } catch {}
}

export function computeUnrealizedPnlUSD(position: PaperPosition, markPrice: number): number {
  if (!Number.isFinite(markPrice) || markPrice <= 0) return 0;
  const mult = getPaperContractMultiplier(position.symbol);
  const diff =
    position.side === 'BUY'
      ? markPrice - position.entryPrice
      : position.entryPrice - markPrice;
  const raw = diff * position.quantity * mult;
  // Normalize JPY pairs roughly to USD when quote is JPY
  if (position.symbol.toUpperCase().endsWith('JPY') && markPrice > 10) {
    return Number(((diff * position.quantity * 100000) / markPrice).toFixed(2));
  }
  return Number(raw.toFixed(2));
}

export function placePaperOrder(
  state: PaperAccountState,
  params: {
    symbol: string;
    side: PaperOrderSide;
    type: PaperOrderType;
    quantity: number;
    currentPrice: number;
    limitPrice?: number;
    stopPrice?: number;
    stopLoss?: number;
    takeProfit?: number;
    note?: string;
  },
  nowMs: number = Date.now()
): PaperAccountState {
  const qty = Math.max(0.01, Number(params.quantity) || 0.1);
  const orderId = `pord-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;

  if (params.type === 'MARKET') {
    const fillPrice = params.currentPrice;
    const order: PaperOrder = {
      id: orderId,
      symbol: params.symbol,
      side: params.side,
      type: 'MARKET',
      quantity: qty,
      stopLoss: params.stopLoss,
      takeProfit: params.takeProfit,
      status: 'FILLED',
      filledPrice: fillPrice,
      createdAt: nowMs,
      filledAt: nowMs,
      note: params.note,
    };
    const pos: PaperPosition = {
      id: `ppos-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      symbol: params.symbol,
      side: params.side,
      quantity: qty,
      entryPrice: fillPrice,
      stopLoss: params.stopLoss,
      takeProfit: params.takeProfit,
      openedAt: nowMs,
      status: 'OPEN',
    };
    return {
      ...state,
      orders: [order, ...state.orders].slice(0, 100),
      positions: [pos, ...state.positions],
      updatedAt: nowMs,
    };
  }

  const workingOrder: PaperOrder = {
    id: orderId,
    symbol: params.symbol,
    side: params.side,
    type: params.type,
    quantity: qty,
    limitPrice: params.type === 'LIMIT' ? params.limitPrice : undefined,
    stopPrice: params.type === 'STOP' ? params.stopPrice : undefined,
    stopLoss: params.stopLoss,
    takeProfit: params.takeProfit,
    status: 'WORKING',
    createdAt: nowMs,
    note: params.note,
  };

  return {
    ...state,
    orders: [workingOrder, ...state.orders].slice(0, 100),
    updatedAt: nowMs,
  };
}

export function cancelPaperOrder(state: PaperAccountState, orderId: string, nowMs: number = Date.now()): PaperAccountState {
  return {
    ...state,
    orders: state.orders.map((o) =>
      o.id === orderId && o.status === 'WORKING' ? { ...o, status: 'CANCELLED' } : o
    ),
    updatedAt: nowMs,
  };
}

export function closePaperPosition(
  state: PaperAccountState,
  positionId: string,
  exitPrice: number,
  nowMs: number = Date.now()
): PaperAccountState {
  const target = state.positions.find((p) => p.id === positionId && p.status === 'OPEN');
  if (!target) return state;

  const pnl = computeUnrealizedPnlUSD(target, exitPrice);
  return {
    ...state,
    balanceUSD: Number((state.balanceUSD + pnl).toFixed(2)),
    positions: state.positions.map((p) =>
      p.id === positionId
        ? {
            ...p,
            status: 'CLOSED',
            closedAt: nowMs,
            exitPrice,
            realizedPnlUSD: pnl,
          }
        : p
    ),
    updatedAt: nowMs,
  };
}

export function evaluatePaperTriggers(
  state: PaperAccountState,
  symbol: string,
  bar: { price: number; high?: number; low?: number },
  nowMs: number = Date.now()
): PaperAccountState {
  const high = bar.high ?? bar.price;
  const low = bar.low ?? bar.price;
  let nextState = state;
  let changed = false;

  // 1. Check working limit/stop orders
  const updatedOrders: PaperOrder[] = [];
  const newlyOpened: PaperPosition[] = [];

  for (const ord of nextState.orders) {
    if (ord.symbol === symbol && ord.status === 'WORKING') {
      let triggeredPrice: number | null = null;
      if (ord.type === 'LIMIT' && ord.limitPrice !== undefined) {
        if (ord.side === 'BUY' && low <= ord.limitPrice) triggeredPrice = ord.limitPrice;
        if (ord.side === 'SELL' && high >= ord.limitPrice) triggeredPrice = ord.limitPrice;
      } else if (ord.type === 'STOP' && ord.stopPrice !== undefined) {
        if (ord.side === 'BUY' && high >= ord.stopPrice) triggeredPrice = ord.stopPrice;
        if (ord.side === 'SELL' && low <= ord.stopPrice) triggeredPrice = ord.stopPrice;
      }

      if (triggeredPrice !== null) {
        changed = true;
        updatedOrders.push({
          ...ord,
          status: 'FILLED',
          filledPrice: triggeredPrice,
          filledAt: nowMs,
        });
        newlyOpened.push({
          id: `ppos-${ord.id}`,
          symbol: ord.symbol,
          side: ord.side,
          quantity: ord.quantity,
          entryPrice: triggeredPrice,
          stopLoss: ord.stopLoss,
          takeProfit: ord.takeProfit,
          openedAt: nowMs,
          status: 'OPEN',
        });
        continue;
      }
    }
    updatedOrders.push(ord);
  }

  if (changed) {
    nextState = {
      ...nextState,
      orders: updatedOrders,
      positions: [...newlyOpened, ...nextState.positions],
      updatedAt: nowMs,
    };
  }

  // 2. Check open positions SL/TP (conservative SL-first)
  for (const pos of nextState.positions) {
    if (pos.symbol !== symbol || pos.status !== 'OPEN') continue;
    const hitSl =
      pos.stopLoss !== undefined &&
      (pos.side === 'BUY' ? low <= pos.stopLoss : high >= pos.stopLoss);
    const hitTp =
      pos.takeProfit !== undefined &&
      (pos.side === 'BUY' ? high >= pos.takeProfit : low <= pos.takeProfit);

    if (hitSl && pos.stopLoss !== undefined) {
      nextState = closePaperPosition(nextState, pos.id, pos.stopLoss, nowMs);
    } else if (hitTp && pos.takeProfit !== undefined) {
      nextState = closePaperPosition(nextState, pos.id, pos.takeProfit, nowMs);
    }
  }

  return nextState;
}

export interface DOMLevel {
  price: number;
  bidSize: number;
  askSize: number;
  side: 'BID' | 'ASK' | 'SPREAD';
}

export function buildDomLadder(midPrice: number, symbol: string, levelsPerSide: number = 6): DOMLevel[] {
  if (!Number.isFinite(midPrice) || midPrice <= 0) return [];
  const s = symbol.toUpperCase();
  const step = s.includes('JPY') ? 0.01 : s.includes('XAU') ? 0.5 : s.includes('BTC') ? 25 : 0.0002;
  const out: DOMLevel[] = [];

  for (let i = levelsPerSide; i >= 1; i--) {
    const price = Number((midPrice + i * step).toFixed(midPrice > 100 ? 2 : 5));
    out.push({
      price,
      bidSize: 0,
      askSize: Math.round(10 + (levelsPerSide - i + 1) * 7),
      side: 'ASK',
    });
  }
  out.push({
    price: Number(midPrice.toFixed(midPrice > 100 ? 2 : 5)),
    bidSize: 5,
    askSize: 5,
    side: 'SPREAD',
  });
  for (let i = 1; i <= levelsPerSide; i++) {
    const price = Number((midPrice - i * step).toFixed(midPrice > 100 ? 2 : 5));
    out.push({
      price,
      bidSize: Math.round(10 + (levelsPerSide - i + 1) * 7),
      askSize: 0,
      side: 'BID',
    });
  }
  return out;
}
