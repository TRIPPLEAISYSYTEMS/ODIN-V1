/**
 * Execution, Order Fill, Cost Attribution, Provenance, and Audit Trail Types
 *
 * Strictly separates:
 * - signal / planned setup intent
 * - broker-confirmed order & fill executions
 * - historical quote replay / simulation
 * - estimated-cost stress-test scenarios
 *
 * Missing actual broker records are represented explicitly as UNKNOWN or UNVERIFIED,
 * never inferred from row update timestamps, planned Entry/SL/TP levels, or legacy P&L.
 */

export type ExecutionEnvironment = 'LIVE' | 'DEMO' | 'BACKTEST';

export type ExecutionProvenance =
  | 'BROKER_CONFIRMED'
  | 'QUOTE_REPLAY'
  | 'SIMULATED'
  | 'UNVERIFIED'
  | 'LEGACY_IMPORT';

export type ExecutionOrderType = 'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT' | 'OTHER';

export type QuantityUnit = 'LOTS' | 'CONTRACTS' | 'BASE_UNITS';

export type OrderExecutionState =
  | 'UNVERIFIED'
  | 'UNFILLED'
  | 'PARTIALLY_FILLED'
  | 'FILLED'
  | 'OPEN'
  | 'CLOSED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'REJECTED'
  | 'AMBIGUOUS';

export type CostAssumptionTier = 'OFF' | 'LOW' | 'BASE' | 'HIGH';

export type CostSource = 'BROKER_ACTUAL' | 'STATEMENT_IMPORT' | 'ESTIMATED' | 'UNKNOWN';

export type ResultClassification =
  | 'SIGNAL_PLANNED'
  | 'BROKER_CONFIRMED'
  | 'QUOTE_REPLAY'
  | 'ESTIMATED_SCENARIO'
  | 'UNKNOWN';

export interface ExecutionTimestamps {
  /** UTC ISO-8601 (ms/µs) when the signal or trade idea was created */
  signalCreatedAt?: string;
  /** UTC ISO-8601 (ms/µs) when an order request was submitted */
  orderSubmittedAt?: string;
  /** UTC ISO-8601 (ms/µs) when the broker acknowledged the order */
  brokerAcknowledgedAt?: string;
  /** UTC ISO-8601 (ms/µs) when the order was cancelled */
  orderCancelledAt?: string;
  /** UTC ISO-8601 (ms/µs) when the order expired */
  orderExpiredAt?: string;
  /** UTC ISO-8601 (ms/µs) metadata timestamp — NEVER treated as execution or close time */
  recordUpdatedAt?: string;
}

export interface ReferenceQuote {
  price: number;
  side: 'BID' | 'ASK' | 'MID';
  timestamp: string; // ISO-8601 UTC
  source: string;
}

export interface MonetaryCostComponent {
  amount: number;
  currency: string;
  source: CostSource;
  note?: string;
  timestamp?: string;
}

export interface ExecutionFill {
  id: string;
  orderId: string;
  tradeId?: string;
  brokerExecutionId?: string;
  role: 'ENTRY' | 'EXIT';
  side: 'BUY' | 'SELL';
  price: number;
  quantity: number;
  unit: QuantityUnit;
  /** Exact UTC ISO-8601 (ms/µs) timestamp confirmed by broker/execution source */
  executedAt: string;
  quoteBid?: number;
  quoteAsk?: number;
  referenceQuote?: ReferenceQuote;
  commission?: MonetaryCostComponent;
  otherFees?: MonetaryCostComponent;
  financingSwap?: MonetaryCostComponent;
  provenance: ExecutionProvenance;
  rawEventId?: string;
}

export interface SpreadCostRecord {
  status: 'KNOWN' | 'UNKNOWN';
  bid?: number;
  ask?: number;
  spreadPrice?: number;
  spreadCostAmount?: number;
  currency?: string;
  /** True when actual fill prices already reflect bid/ask spread (prevents double counting) */
  includedInFillPrice: boolean;
  source: CostSource;
  timestamp?: string;
  quoteSource?: string;
}

export interface SlippageCostRecord {
  status: 'KNOWN' | 'UNKNOWN';
  referenceQuote?: ReferenceQuote;
  actualFillPrice?: number;
  /** Signed price difference against reference quote (positive = adverse slippage) */
  slippagePrice?: number;
  slippageCostAmount?: number;
  currency?: string;
  /** True when actual fill prices already include slippage (prevents double counting) */
  includedInFillPrice: boolean;
  source: CostSource;
}

export interface CostFieldRecord {
  status: 'KNOWN' | 'UNKNOWN';
  amount?: number;
  currency?: string;
  source: CostSource;
  note?: string;
  timestamp?: string;
}

export interface RecordedExecutionCosts {
  commission: CostFieldRecord;
  otherFees: CostFieldRecord;
  spread: SpreadCostRecord;
  slippage: SlippageCostRecord;
  financingSwap: CostFieldRecord;
}

export interface CurrencyConversionRecord {
  fromCurrency: string;
  toCurrency: string;
  rate: number;
  timestamp: string; // ISO-8601 UTC
  source: string;
}

export interface CostTierAssumptions {
  low: number;
  base: number;
  high: number;
}

export interface CostAssumptionProfile {
  id: string;
  label: string;
  /** Broker name or '*' for wildcard default */
  broker: string;
  /** Instrument symbol (e.g. 'EUR/USD') or '*' for wildcard default */
  instrument: string;
  currency: string;
  /** Commission round-turn per 1 unit (e.g. per lot) */
  commissionPerUnit: CostTierAssumptions;
  /** Spread assumption in pips/points (used only when spread is not already in fill price) */
  spreadPips: CostTierAssumptions;
  /** Slippage assumption in pips/points (used only when slippage is not already in fill price) */
  slippagePips: CostTierAssumptions;
  /** Financing / swap charge per unit per rollover night */
  swapPerNightPerUnit: CostTierAssumptions;
  /** Optional pip size override; otherwise derived from instrument */
  pipSize?: number;
  updatedAt?: string;
}

export interface BrokerOrderRecord {
  tradeId: string;
  orderId: string;
  brokerExecutionId?: string;
  environment: ExecutionEnvironment;
  brokerPlatform?: string;
  instrument: string;
  orderType: ExecutionOrderType;
  side: 'BUY' | 'SELL';
  requestedEntry?: number;
  requestedStop?: number;
  requestedTarget?: number;
  requestedQuantity?: number;
  quantityUnit?: QuantityUnit;
  contractMultiplier?: number;
  accountCurrency?: string;
  quoteCurrency?: string;
  state: OrderExecutionState;
  provenance: ExecutionProvenance;
  /** Visible origin tag (e.g. "Test Demo", "Scout Auto-Log", "Manual Entry", "Broker Statement") */
  originLabel?: string;
  timestamps: ExecutionTimestamps;
  entryFills: ExecutionFill[];
  exitFills: ExecutionFill[];
  /** Explicit remaining unfilled quantity when partially filled */
  pendingRemainingQty?: number;
  /** Explicit broker confirmation flag — never inferred from price touches */
  brokerConfirmed?: boolean;
  /** Documented FX conversion when quote currency differs from account currency */
  conversion?: CurrencyConversionRecord;
  /** Number of rollover nights held (if known) */
  nightsHeld?: number;
  costs: RecordedExecutionCosts;
  /** Statement or market data provenance metadata */
  sourceMetadata?: {
    sourceName?: string;
    sourceType?: 'BROKER_API' | 'BROKER_STATEMENT_CSV' | 'MANUAL_ENTRY' | 'MARKET_FEED' | 'SCOUT_SIGNAL' | 'LEGACY';
    importedAt?: string;
    statementRef?: string;
    marketDataSource?: string;
    marketDataResolution?: string;
  };
  /** Optional note explaining UNVERIFIED/AMBIGUOUS/SIMULATED state */
  stateReason?: string;
}

export interface RawBrokerEvent {
  eventId: string;
  dedupeKey: string;
  tradeId?: string;
  orderId?: string;
  brokerExecutionId?: string;
  eventType: string;
  source: string;
  eventTimestamp?: string; // ISO-8601 UTC
  ingestedAt: string; // ISO-8601 UTC
  payload: Record<string, unknown>;
}

export interface JournalAuditEntry {
  auditId: string;
  tradeId: string;
  action: 'IMPORT_LEGACY' | 'FILL_RECORDED' | 'COST_UPDATED' | 'STATE_CORRECTION' | 'MANUAL_NOTE' | 'SIMULATION_RUN' | 'CREATED';
  field?: string;
  previousValue?: unknown;
  newValue?: unknown;
  reason: string;
  actor: string;
  createdAt: string; // ISO-8601 UTC
}

export interface QuoteEvent {
  timestamp: string; // ISO-8601 UTC (or parseable with offset)
  bid: number;
  ask: number;
  source?: string;
}

export interface SimulationOrderInput {
  orderId: string;
  tradeId?: string;
  instrument: string;
  side: 'BUY' | 'SELL';
  orderType: ExecutionOrderType;
  requestedEntry: number;
  stopLoss?: number;
  takeProfit?: number;
  requestedQuantity: number;
  quantityUnit: QuantityUnit;
  /** Explicit uniform replay quantity (forces SIMULATED provenance) */
  uniformReplayQuantity?: number;
  signalCreatedAt: string;
  orderSubmittedAt?: string;
  orderCancelledAt?: string;
  orderExpiredAt?: string;
  /** Actual broker execution confirmations — external price touches alone do NOT fill orders */
  brokerConfirmedFills?: ExecutionFill[];
  /** Historical bid/ask quotes for explicit quote replay simulation */
  quotes?: QuoteEvent[];
  /** Timestamp resolution label (e.g. '1m', '1s', 'tick') */
  timestampResolution?: string;
  /** Explicit simulation mode — required to treat quote touches as simulated fills */
  simulateFillsFromQuotes?: boolean;
  environment?: ExecutionEnvironment;
}

export interface SimulationResult {
  state: OrderExecutionState;
  resultKind: ResultClassification;
  provenance: ExecutionProvenance;
  filledEntryQuantity: number;
  filledExitQuantity: number;
  pendingRemainingQty: number;
  entryFills: ExecutionFill[];
  exitFills: ExecutionFill[];
  exitReason?: 'TP_HIT' | 'SL_HIT' | 'AMBIGUOUS' | 'CANCELLED' | 'EXPIRED' | 'STILL_OPEN' | 'NO_FILL';
  isSimulated: boolean;
  isBrokerConfirmed: boolean;
  warnings: string[];
  /** Never overwrites actual broker quantity/P&L when uniformReplayQuantity is used */
  uniformReplayQuantityUsed?: number;
}

export interface ReconciledPnLBreakdown {
  resultKind: ResultClassification;
  provenance: ExecutionProvenance;
  orderState: OrderExecutionState;
  accountCurrency: string;
  quoteCurrency: string;
  originLabel: string;
  filledEntryQuantity: number | null;
  filledExitQuantity: number | null;
  matchedClosedQuantity: number | null;
  openQuantity: number | null;
  pendingQuantity: number | null;
  avgEntryFillPrice: number | null;
  avgExitFillPrice: number | null;
  contractMultiplier: number | null;
  conversion?: CurrencyConversionRecord;
  grossPnL: {
    status: 'KNOWN' | 'UNKNOWN';
    value: number | null;
    currency: string;
  };
  actualFees: {
    status: 'KNOWN' | 'UNKNOWN';
    value: number | null;
    currency: string;
    source: CostSource;
    breakdown: {
      commission: number | null;
      otherFees: number | null;
      financingSwap: number | null;
    };
  };
  recordedSpreadCost: {
    status: 'KNOWN' | 'UNKNOWN';
    value: number | null;
    currency: string;
    includedInFillPrice: boolean;
    note?: string;
  };
  recordedSlippageCost: {
    status: 'KNOWN' | 'UNKNOWN';
    value: number | null;
    currency: string;
    includedInFillPrice: boolean;
    note?: string;
  };
  estimatedCosts: {
    status: 'OFF' | 'ESTIMATED';
    tier: CostAssumptionTier;
    value: number | null;
    currency: string;
    profileId?: string;
    profileLabel?: string;
    breakdown?: {
      commission: number;
      spread: number;
      slippage: number;
      financingSwap: number;
    };
  };
  netPnL: {
    status: 'KNOWN' | 'ESTIMATED' | 'UNKNOWN';
    value: number | null;
    currency: string;
    label: string;
  };
  warnings: string[];
  missingFields: string[];
}

export interface LegacyClassification {
  isLegacy: boolean;
  provenance: ExecutionProvenance;
  orderState: OrderExecutionState;
  originLabel: string;
  missingFields: string[];
  /** Metadata only — never substituted as execution/close time */
  recordUpdatedAt?: string;
  signalCreatedAt?: string;
  plannedStatus?: string;
  plannedPnLUSD?: number;
  warnings: string[];
}
