import { getAuthHeadersAsync } from './aiClient';
import { appendAuditEntry, EMPTY_UNKNOWN_COSTS, inferContractMultiplier, inferQuoteCurrency } from './executionEngine';
import { normalizeIsoMicros, nowMicros, nowMicrosIso } from './timestamps';
import type {
  BrokerAccountSnapshot,
  BrokerBridgeCommand,
  BrokerClosedDeal,
  BrokerConnectionPublic,
  CreateBrokerConnectionInput,
  ExecuteBrokerOrderInput,
  ExecuteBrokerOrderResponse,
} from '../types/broker';
import type { Pair, Trade } from '../types/trade';
import type { BrokerOrderRecord, RecordedExecutionCosts } from '../types/execution';

async function brokerFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const authHeaders = await getAuthHeadersAsync();
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
      ...(init.headers || {}),
    },
  });

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(
      res.status === 404 || res.status === 405
        ? 'Broker API routes are unavailable on static hosting. Run ODIN with its Express backend to connect live brokers.'
        : `Unexpected server response (${res.status}) while reaching broker endpoint.`
    );
  }

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || data?.message || `Broker request failed (${res.status})`);
  }
  return data as T;
}

export function listBrokerConnections(): Promise<{
  connections: BrokerConnectionPublic[];
  snapshots: Record<string, BrokerAccountSnapshot>;
}> {
  return brokerFetch('/api/brokers/connections', { method: 'GET' });
}

export function createBrokerConnection(input: CreateBrokerConnectionInput): Promise<{
  connection: BrokerConnectionPublic;
  oneTimeBridgeToken?: string;
}> {
  return brokerFetch('/api/brokers/connections', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateBrokerConnection(
  id: string,
  patch: {
    label?: string;
    brokerAccountId?: string;
    serverName?: string;
    apiToken?: string;
    executionEnabled?: boolean;
    autoSyncEnabled?: boolean;
    rotateBridgeToken?: boolean;
  }
): Promise<{
  connection: BrokerConnectionPublic;
  oneTimeBridgeToken?: string;
}> {
  return brokerFetch(`/api/brokers/connections/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export function deleteBrokerConnection(id: string): Promise<{ ok: boolean }> {
  return brokerFetch(`/api/brokers/connections/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function testBrokerConnection(id: string): Promise<{
  ok: boolean;
  status: BrokerConnectionPublic['status'];
  message: string;
  snapshot?: BrokerAccountSnapshot;
}> {
  return brokerFetch(`/api/brokers/connections/${encodeURIComponent(id)}/test`, {
    method: 'POST',
  });
}

export function syncBrokerConnection(id: string): Promise<{
  ok: boolean;
  status: BrokerConnectionPublic['status'];
  message: string;
  snapshot?: BrokerAccountSnapshot;
}> {
  return brokerFetch(`/api/brokers/connections/${encodeURIComponent(id)}/sync`, {
    method: 'POST',
  });
}

export function listBrokerCommands(id: string): Promise<{ commands: BrokerBridgeCommand[] }> {
  return brokerFetch(`/api/brokers/connections/${encodeURIComponent(id)}/commands`, {
    method: 'GET',
  });
}

export function executeBrokerOrder(
  connectionId: string,
  input: ExecuteBrokerOrderInput
): Promise<ExecuteBrokerOrderResponse> {
  return brokerFetch(`/api/brokers/connections/${encodeURIComponent(connectionId)}/orders`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function fetchMtEaScript(connectionId: string): Promise<{ filename: string; content: string }> {
  return brokerFetch(`/api/brokers/connections/${encodeURIComponent(connectionId)}/ea-script`, {
    method: 'GET',
  });
}

export function generateClientOrderId(prefix = 'odin-ord'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

/**
 * Converts a REAL broker-confirmed closed deal into an honest ODIN Trade record
 * with complete execution fills, provenance, raw broker event, and transparent costs.
 * Missing broker fees/swaps stay explicitly UNKNOWN (never invented as 0).
 */
export function mapBrokerDealToTrade(
  deal: BrokerClosedDeal,
  conn: BrokerConnectionPublic,
  accountEquity: number
): Trade {
  const now = nowMicros();
  const entryIso = normalizeIsoMicros(deal.entryExecutedAt) || now.isoMicros;
  const exitIso = normalizeIsoMicros(deal.exitExecutedAt) || now.isoMicros;
  const entryDate = entryIso.slice(0, 10);
  const entryTime = entryIso.slice(11, 16);
  const tradeId = `tr-brk-${conn.platform.toLowerCase()}-${deal.brokerExecutionId}`;
  const exitSide: 'BUY' | 'SELL' = deal.side === 'BUY' ? 'SELL' : 'BUY';

  const costs: RecordedExecutionCosts = {
    ...EMPTY_UNKNOWN_COSTS,
    commission:
      typeof deal.commission === 'number' && Number.isFinite(deal.commission)
        ? { status: 'KNOWN', amount: Math.abs(deal.commission), currency: conn.currency || 'USD', source: 'BROKER_ACTUAL' }
        : { status: 'UNKNOWN', source: 'UNKNOWN' },
    otherFees:
      typeof deal.otherFees === 'number' && Number.isFinite(deal.otherFees)
        ? { status: 'KNOWN', amount: Math.abs(deal.otherFees), currency: conn.currency || 'USD', source: 'BROKER_ACTUAL' }
        : { status: 'UNKNOWN', source: 'UNKNOWN' },
    financingSwap:
      typeof deal.swap === 'number' && Number.isFinite(deal.swap)
        ? { status: 'KNOWN', amount: deal.swap < 0 ? Math.abs(deal.swap) : -deal.swap, currency: conn.currency || 'USD', source: 'BROKER_ACTUAL' }
        : { status: 'UNKNOWN', source: 'UNKNOWN' },
    spread:
      typeof deal.quoteBid === 'number' && typeof deal.quoteAsk === 'number'
        ? {
            status: 'KNOWN',
            bid: deal.quoteBid,
            ask: deal.quoteAsk,
            spreadPrice: Math.abs(deal.quoteAsk - deal.quoteBid),
            currency: conn.currency || 'USD',
            includedInFillPrice: true,
            source: 'BROKER_ACTUAL',
            timestamp: entryIso,
          }
        : { status: 'UNKNOWN', includedInFillPrice: false, source: 'UNKNOWN' },
  };

  const execution: BrokerOrderRecord = {
    tradeId,
    orderId: deal.orderId,
    brokerExecutionId: deal.brokerExecutionId,
    environment: conn.accountMode === 'DEMO' ? 'DEMO' : 'LIVE',
    brokerPlatform: `${conn.brokerName} (${conn.platform})`,
    instrument: deal.symbol,
    orderType: 'OTHER',
    side: deal.side,
    requestedEntry: deal.entryPrice,
    requestedQuantity: deal.quantity,
    quantityUnit: deal.unit,
    contractMultiplier: inferContractMultiplier(deal.symbol),
    accountCurrency: conn.currency || 'USD',
    quoteCurrency: inferQuoteCurrency(deal.symbol),
    state: 'CLOSED',
    provenance: 'BROKER_CONFIRMED',
    originLabel: `${conn.accountMode === 'PROP_FIRM' ? 'Prop Firm' : conn.accountMode} · ${conn.platform}`,
    brokerConfirmed: true,
    timestamps: {
      signalCreatedAt: undefined,
      recordUpdatedAt: now.isoMicros,
    },
    entryFills: [
      {
        id: `fill-in-${deal.brokerExecutionId}`,
        orderId: deal.orderId,
        tradeId,
        brokerExecutionId: deal.brokerExecutionId,
        role: 'ENTRY',
        side: deal.side,
        price: deal.entryPrice,
        quantity: deal.quantity,
        unit: deal.unit,
        executedAt: entryIso,
        quoteBid: deal.quoteBid,
        quoteAsk: deal.quoteAsk,
        provenance: 'BROKER_CONFIRMED',
      },
    ],
    exitFills: [
      {
        id: `fill-out-${deal.brokerExecutionId}`,
        orderId: deal.orderId,
        tradeId,
        brokerExecutionId: deal.brokerExecutionId,
        role: 'EXIT',
        side: exitSide,
        price: deal.exitPrice,
        quantity: deal.quantity,
        unit: deal.unit,
        executedAt: exitIso,
        provenance: 'BROKER_CONFIRMED',
      },
    ],
    pendingRemainingQty: 0,
    costs,
    sourceMetadata: {
      sourceName: conn.brokerName,
      sourceType: 'BROKER_API',
      importedAt: now.isoMicros,
    },
  };

  const priceDiff = deal.side === 'BUY' ? deal.exitPrice - deal.entryPrice : deal.entryPrice - deal.exitPrice;
  const approxGross =
    typeof deal.grossPnL === 'number'
      ? deal.grossPnL
      : priceDiff * deal.quantity * inferContractMultiplier(deal.symbol);

  return {
    id: tradeId,
    accountId: conn.accountId,
    isBacktest: false,
    source: 'MANUAL',
    date: entryDate,
    timeUTC: entryTime,
    pair: deal.symbol as Pair,
    direction: deal.side,
    htfBias: deal.side === 'BUY' ? 'Bullish' : 'Bearish',
    zone: deal.side === 'BUY' ? 'Discount' : 'Premium',
    poiType: 'Order Block',
    timeframeLTF: '5m',
    timeframeMTF: '1h',
    timeframeHTF: '4h',
    entryPrice: deal.entryPrice,
    stopLossPrice: deal.entryPrice,
    takeProfitPrice: deal.exitPrice,
    exitPrice: deal.exitPrice,
    riskPercentage: 0,
    accountEquity,
    riskAmountUSD: 0,
    projectedRR: 0,
    pnlUSD: Number.isFinite(approxGross) ? Number(approxGross.toFixed(2)) : undefined,
    status: approxGross > 0 ? 'WIN' : approxGross < 0 ? 'LOSS' : 'BREAKEVEN',
    rules: {
      notRangingAlignedHTF: false,
      validPOI: false,
      volumeAndZoneConfirmation: false,
      liquiditySweep: false,
      mssConfirmed: false,
      inKillZone: false,
      noNewsBlackout: false,
      minRRMet: false,
      fixedRiskSizing: false,
      heldPerPlan: false,
    },
    ruleComplianceScore: 0,
    screenshots: [],
    mindset: 'Calm & Objective',
    notes: `[BROKER SYNC · ${conn.brokerName}] ${deal.comment || `Execution #${deal.brokerExecutionId}`}`,
    tags: ['broker-synced', conn.platform.toLowerCase(), conn.accountMode.toLowerCase()],
    createdAt: Date.parse(entryIso) || now.ms,
    createdAtMicros: entryIso,
    updatedAt: now.ms,
    updatedAtMicros: now.isoMicros,
    execution,
    rawBrokerEvents: [
      {
        eventId: `raw-${deal.brokerExecutionId}`,
        dedupeKey: `${conn.platform}:${deal.brokerExecutionId}`,
        tradeId,
        orderId: deal.orderId,
        brokerExecutionId: deal.brokerExecutionId,
        eventType: 'CLOSED_DEAL',
        source: deal.source || conn.platform,
        eventTimestamp: exitIso,
        ingestedAt: nowMicrosIso(),
        payload: deal.rawPayload || { ...deal },
      },
    ],
    auditTrail: appendAuditEntry([], {
      tradeId,
      action: 'FILL_RECORDED',
      reason: `Imported confirmed broker deal #${deal.brokerExecutionId} from ${conn.brokerName} (${conn.platform}).`,
      actor: 'broker-sync',
    }),
  };
}
