import type { ExecutionOrderType, QuantityUnit } from './execution';

export type BrokerPlatformKind = 'OANDA' | 'MT5_EA' | 'MT4_EA' | 'METAAPI' | 'CUSTOM_REST';

export type BrokerAccountMode = 'LIVE' | 'PROP_FIRM' | 'DEMO';

export interface BrokerConnectionPublic {
  id: string;
  userId: string;
  accountId: string; // Links to ODIN TradingAccount.id
  label: string;
  platform: BrokerPlatformKind;
  accountMode: BrokerAccountMode;
  brokerName: string;
  brokerAccountId: string;
  serverName?: string; // e.g. "FTMO-Server2" or "ICMarketsSC-Live"
  oandaEnvironment?: 'practice' | 'live';
  metaApiRegion?: string;
  customBaseUrl?: string;
  executionEnabled: boolean;
  autoSyncEnabled: boolean;
  credentialLast4: string;
  bridgeTokenLast4?: string;
  currency: string;
  status: 'CONNECTED' | 'AWAITING_EA' | 'DISCONNECTED' | 'ERROR';
  lastError?: string;
  lastHeartbeatAt?: string; // ISO-8601 UTC
  lastSyncAt?: string; // ISO-8601 UTC
  createdAt: string;
  updatedAt: string;
}

export interface BrokerOpenPosition {
  ticketId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  unit: QuantityUnit;
  openPrice: number;
  currentPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
  unrealizedPnL?: number;
  commission?: number;
  swap?: number;
  openedAt: string; // ISO-8601 UTC
  comment?: string;
}

export interface BrokerClosedDeal {
  brokerExecutionId: string;
  orderId: string;
  positionId?: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  entryPrice: number;
  exitPrice: number;
  quantity: number;
  unit: QuantityUnit;
  entryExecutedAt: string; // ISO-8601 UTC
  exitExecutedAt: string; // ISO-8601 UTC
  commission?: number;
  otherFees?: number;
  swap?: number;
  grossPnL?: number;
  quoteBid?: number;
  quoteAsk?: number;
  comment?: string;
  source: string;
  rawPayload?: Record<string, unknown>;
}

export interface BrokerAccountSnapshot {
  connectionId: string;
  balance: number;
  equity: number;
  margin?: number;
  freeMargin?: number;
  currency: string;
  leverage?: number;
  openPositions: BrokerOpenPosition[];
  recentDeals: BrokerClosedDeal[];
  serverTimeUtc?: string;
  capturedAt: string; // ISO-8601 UTC
  source: string;
}

export type BridgeCommandAction = 'OPEN' | 'CLOSE' | 'MODIFY' | 'CANCEL';

export type BridgeCommandStatus =
  | 'QUEUED'
  | 'DISPATCHED'
  | 'EXECUTED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'EXPIRED';

export interface BrokerBridgeCommand {
  id: string;
  connectionId: string;
  userId: string;
  accountId: string;
  clientOrderId: string;
  action: BridgeCommandAction;
  symbol: string;
  side?: 'BUY' | 'SELL';
  orderType?: ExecutionOrderType;
  quantity?: number;
  unit?: QuantityUnit;
  requestedPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
  ticketId?: string;
  comment?: string;
  status: BridgeCommandStatus;
  brokerOrderId?: string;
  brokerExecutionId?: string;
  fillPrice?: number;
  filledQuantity?: number;
  commission?: number;
  swap?: number;
  errorMessage?: string;
  createdAt: string;
  dispatchedAt?: string;
  acknowledgedAt?: string;
  updatedAt: string;
}

export interface CreateBrokerConnectionInput {
  accountId: string;
  label: string;
  platform: BrokerPlatformKind;
  accountMode: BrokerAccountMode;
  brokerName: string;
  brokerAccountId?: string;
  serverName?: string;
  apiToken?: string; // OANDA API key, MetaApi token, or Custom REST bearer token
  oandaEnvironment?: 'practice' | 'live';
  metaApiRegion?: string;
  customBaseUrl?: string;
  executionEnabled?: boolean;
  autoSyncEnabled?: boolean;
  currency?: string;
}

export interface ExecuteBrokerOrderInput {
  clientOrderId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  orderType: ExecutionOrderType;
  quantity: number;
  unit: QuantityUnit;
  requestedPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
  comment?: string;
  /** Must be explicitly true — prevents accidental submissions */
  userConfirmed: boolean;
}

export interface ExecuteBrokerOrderResponse {
  ok: boolean;
  status: 'EXECUTED' | 'QUEUED' | 'REJECTED';
  provenance: 'BROKER_CONFIRMED' | 'UNVERIFIED';
  clientOrderId: string;
  brokerOrderId?: string;
  brokerExecutionId?: string;
  fillPrice?: number;
  filledQuantity?: number;
  unit?: QuantityUnit;
  commission?: number;
  executedAt?: string;
  message: string;
  command?: BrokerBridgeCommand;
  rawEvent?: Record<string, unknown>;
}
