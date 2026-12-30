export type Mt5ConnectionMode = 'NONE' | 'EA_BRIDGE' | 'METAAPI';

export type MetaApiRegion = 'new-york' | 'london' | 'singapore' | 'vint-hill';

export type Mt5OrderStatus =
  | 'QUEUED'
  | 'DISPATCHED'
  | 'EXECUTED'
  | 'CLOSED'
  | 'FAILED'
  | 'CANCELLED';

export interface TradeMt5Execution {
  mode: Exclude<Mt5ConnectionMode, 'NONE'>;
  status: Mt5OrderStatus;
  symbol: string;
  volume: number;
  orderId?: string;
  ticket?: string;
  positionId?: string;
  entryPrice?: number;
  exitPrice?: number;
  profitUSD?: number;
  error?: string;
  comment?: string;
  queuedAt: number;
  executedAt?: number;
  closedAt?: number;
  lastSyncAt: number;
}

export interface Mt5ConfigPublic {
  mode: Mt5ConnectionMode;
  enabled: boolean;
  autoDispatchScoutTrades: boolean;
  demoOnlyLocked: boolean;
  symbolSuffix: string;
  symbolOverrides: Record<string, string>;
  useRiskSizing: boolean;
  riskPercent: number;
  defaultLotSize: number;
  maxOpenPositions: number;
  magicNumber: number;
  pollIntervalSec: number;
  maxSlippagePoints: number;
  metaApiRegion: MetaApiRegion;
  metaApiAccountId: string;
  metaApiTokenConfigured: boolean;
  metaApiTokenLast4: string | null;
  eaTokenConfigured: boolean;
  eaTokenLast4: string | null;
  eaTokenIssuedAt: number | null;
  updatedAt: number;
}

export interface Mt5AccountSnapshot {
  login: string;
  broker: string;
  server: string;
  currency: string;
  tradeMode: 'DEMO' | 'REAL' | 'CONTEST' | 'UNKNOWN';
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  leverage: number;
  tradeAllowed: boolean;
  updatedAt: number;
}

export interface Mt5PositionSnapshot {
  positionId: string;
  ticket: string;
  symbol: string;
  direction: 'BUY' | 'SELL';
  volume: number;
  openPrice: number;
  currentPrice: number;
  stopLoss: number;
  takeProfit: number;
  profit: number;
  swap: number;
  commission: number;
  comment: string;
  magic?: number;
  openTime: string;
}

export interface Mt5ClosedDealSnapshot {
  dealId: string;
  positionId: string;
  orderId?: string;
  symbol: string;
  direction: 'BUY' | 'SELL';
  volume: number;
  openPrice?: number;
  closePrice: number;
  profit: number;
  swap: number;
  commission: number;
  comment: string;
  closeTime: string;
}

export interface Mt5OrderRecord {
  id: string;
  tradeId: string;
  pair: string;
  symbol: string;
  direction: 'BUY' | 'SELL';
  volume: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  comment: string;
  magicNumber: number;
  status: Mt5OrderStatus;
  mode: Exclude<Mt5ConnectionMode, 'NONE'>;
  ticket?: string;
  orderId?: string;
  positionId?: string;
  executedPrice?: number;
  error?: string;
  createdAt: number;
  updatedAt: number;
}

export interface Mt5StatusResponse {
  ok: boolean;
  config: Mt5ConfigPublic;
  connected: boolean;
  lastHeartbeatAt: number | null;
  account: Mt5AccountSnapshot | null;
  positions: Mt5PositionSnapshot[];
  recentDeals: Mt5ClosedDealSnapshot[];
  orders: Mt5OrderRecord[];
  lastError: string | null;
}

export interface Mt5OrderSubmitInput {
  tradeId: string;
  pair: string;
  direction: 'BUY' | 'SELL';
  entryPrice: number;
  stopLossPrice: number;
  takeProfitPrice: number;
  riskPercent?: number;
  accountBalance?: number;
  volume?: number;
  comment?: string;
}
