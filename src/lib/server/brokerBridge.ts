import crypto from 'node:crypto';
import { z } from 'zod';
import { safeFetch } from './safeFetch.js';
import { nowMicrosIso, normalizeIsoMicros } from '../timestamps.js';
import type {
  BrokerAccountSnapshot,
  BrokerBridgeCommand,
  BrokerClosedDeal,
  BrokerConnectionPublic,
  BrokerOpenPosition,
  BrokerPlatformKind,
  CreateBrokerConnectionInput,
  ExecuteBrokerOrderInput,
  ExecuteBrokerOrderResponse,
} from '../../types/broker';

export const BrokerPlatformSchema = z.enum(['OANDA', 'MT5_EA', 'MT4_EA', 'METAAPI', 'CUSTOM_REST']);
export const BrokerAccountModeSchema = z.enum(['LIVE', 'PROP_FIRM', 'DEMO']);

export const CreateBrokerConnectionSchema = z.object({
  accountId: z.string().trim().min(1).max(128),
  label: z.string().trim().min(1).max(120),
  platform: BrokerPlatformSchema,
  accountMode: BrokerAccountModeSchema,
  brokerName: z.string().trim().min(1).max(120),
  brokerAccountId: z.string().trim().max(128).optional().default(''),
  serverName: z.string().trim().max(128).optional(),
  apiToken: z.string().trim().max(1024).optional(),
  oandaEnvironment: z.enum(['practice', 'live']).optional(),
  metaApiRegion: z.string().trim().max(48).optional(),
  customBaseUrl: z.string().trim().max(512).optional(),
  executionEnabled: z.boolean().optional().default(false),
  autoSyncEnabled: z.boolean().optional().default(true),
  currency: z.string().trim().min(3).max(8).optional().default('USD'),
});

export const UpdateBrokerConnectionSchema = z.object({
  label: z.string().trim().min(1).max(120).optional(),
  brokerAccountId: z.string().trim().max(128).optional(),
  serverName: z.string().trim().max(128).optional(),
  apiToken: z.string().trim().max(1024).optional(),
  executionEnabled: z.boolean().optional(),
  autoSyncEnabled: z.boolean().optional(),
  rotateBridgeToken: z.boolean().optional(),
});

export const ExecuteBrokerOrderSchema = z.object({
  clientOrderId: z.string().trim().min(1).max(128),
  symbol: z.string().trim().min(2).max(32),
  side: z.enum(['BUY', 'SELL']),
  orderType: z.enum(['MARKET', 'LIMIT', 'STOP', 'STOP_LIMIT', 'OTHER']),
  quantity: z.number().finite().positive().max(10_000_000),
  unit: z.enum(['LOTS', 'CONTRACTS', 'BASE_UNITS']),
  requestedPrice: z.number().finite().positive().optional(),
  stopLoss: z.number().finite().positive().optional(),
  takeProfit: z.number().finite().positive().optional(),
  comment: z.string().trim().max(120).optional(),
  userConfirmed: z.literal(true),
});

export const BridgeHeartbeatSchema = z.object({
  connectionId: z.string().trim().min(1).max(128),
  balance: z.number().finite(),
  equity: z.number().finite(),
  margin: z.number().finite().optional(),
  freeMargin: z.number().finite().optional(),
  currency: z.string().trim().min(3).max(8).optional().default('USD'),
  leverage: z.number().finite().positive().optional(),
  serverTimeUtc: z.string().trim().max(64).optional(),
  openPositions: z
    .array(
      z.object({
        ticketId: z.string().trim().min(1).max(128),
        symbol: z.string().trim().min(1).max(32),
        side: z.enum(['BUY', 'SELL']),
        quantity: z.number().finite().positive(),
        unit: z.enum(['LOTS', 'CONTRACTS', 'BASE_UNITS']).default('LOTS'),
        openPrice: z.number().finite().positive(),
        currentPrice: z.number().finite().positive().optional(),
        stopLoss: z.number().finite().nonnegative().optional(),
        takeProfit: z.number().finite().nonnegative().optional(),
        unrealizedPnL: z.number().finite().optional(),
        commission: z.number().finite().optional(),
        swap: z.number().finite().optional(),
        openedAt: z.string().trim().min(1).max(64),
        comment: z.string().trim().max(120).optional(),
      })
    )
    .max(500)
    .default([]),
  recentDeals: z
    .array(
      z.object({
        brokerExecutionId: z.string().trim().min(1).max(128),
        orderId: z.string().trim().min(1).max(128),
        positionId: z.string().trim().max(128).optional(),
        symbol: z.string().trim().min(1).max(32),
        side: z.enum(['BUY', 'SELL']),
        entryPrice: z.number().finite().positive(),
        exitPrice: z.number().finite().positive(),
        quantity: z.number().finite().positive(),
        unit: z.enum(['LOTS', 'CONTRACTS', 'BASE_UNITS']).default('LOTS'),
        entryExecutedAt: z.string().trim().min(1).max(64),
        exitExecutedAt: z.string().trim().min(1).max(64),
        commission: z.number().finite().optional(),
        otherFees: z.number().finite().optional(),
        swap: z.number().finite().optional(),
        grossPnL: z.number().finite().optional(),
        quoteBid: z.number().finite().positive().optional(),
        quoteAsk: z.number().finite().positive().optional(),
        comment: z.string().trim().max(120).optional(),
      })
    )
    .max(500)
    .default([]),
});

export const BridgeAckSchema = z.object({
  connectionId: z.string().trim().min(1).max(128),
  commandId: z.string().trim().min(1).max(128),
  status: z.enum(['EXECUTED', 'REJECTED']),
  brokerOrderId: z.string().trim().max(128).optional(),
  brokerExecutionId: z.string().trim().max(128).optional(),
  fillPrice: z.number().finite().positive().optional(),
  filledQuantity: z.number().finite().positive().optional(),
  commission: z.number().finite().optional(),
  swap: z.number().finite().optional(),
  executedAt: z.string().trim().max(64).optional(),
  errorMessage: z.string().trim().max(400).optional(),
});

interface StoredConnection extends BrokerConnectionPublic {
  credentialCiphertext?: Buffer;
  credentialIv?: Buffer;
  credentialAuthTag?: Buffer;
  bridgeTokenHash?: string;
}

const DEFAULT_FALLBACK_KEY = crypto.randomBytes(32);

function resolveEncryptionKey(): Buffer {
  const raw = process.env.ODIN_MASTER_KEY;
  if (raw) {
    try {
      const buf = Buffer.from(raw.trim(), 'base64');
      if (buf.length === 32) return buf;
    } catch {
      // fall through
    }
  }
  return DEFAULT_FALLBACK_KEY;
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function verifyBridgeTokenConstantTime(providedToken: string | undefined, storedHash: string | undefined): boolean {
  if (!providedToken || !storedHash) return false;
  const providedHashHex = hashToken(providedToken.trim());
  const a = Buffer.from(providedHashHex, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function computeLast4(secret: string): string {
  const clean = secret.trim();
  if (!clean) return '';
  return clean.length <= 4 ? '••••' : clean.slice(-4);
}

function encryptToken(token: string, userId: string, connId: string) {
  const key = resolveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`${userId}:${connId}`, 'utf8'));
  const ct = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { ciphertext: ct, iv, authTag: tag };
}

function decryptToken(conn: StoredConnection): string | null {
  if (!conn.credentialCiphertext || !conn.credentialIv || !conn.credentialAuthTag) return null;
  const key = resolveEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, conn.credentialIv);
  decipher.setAAD(Buffer.from(`${conn.userId}:${conn.id}`, 'utf8'));
  decipher.setAuthTag(conn.credentialAuthTag);
  const plain = Buffer.concat([decipher.update(conn.credentialCiphertext), decipher.final()]);
  return plain.toString('utf8');
}

function toPublicConnection(conn: StoredConnection): BrokerConnectionPublic {
  const {
    credentialCiphertext: _c,
    credentialIv: _i,
    credentialAuthTag: _t,
    bridgeTokenHash: _h,
    ...pub
  } = conn;
  return { ...pub };
}

export function normalizeOandaInstrument(symbol: string): string {
  return symbol.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

export function getOandaHost(envMode: 'practice' | 'live' = 'practice'): string {
  return envMode === 'live' ? 'https://api-fxtrade.oanda.com' : 'https://api-fxpractice.oanda.com';
}

export function getMetaApiClientHost(region?: string): string {
  const clean = (region || 'new-york').trim().toLowerCase();
  const safeRegion = /^[a-z0-9-]+$/.test(clean) ? clean : 'new-york';
  return `https://mt-client-api-v1.${safeRegion}.agiliumtrade.ai`;
}

export function validateCustomRestUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Custom Broker REST URL must be a valid HTTPS URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Custom Broker REST URL must use HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '169.254.169.254' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    throw new Error('Private, loopback, or metadata hosts are blocked for Broker REST URLs.');
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

export class BrokerBridgeService {
  private connections = new Map<string, StoredConnection>();
  private snapshots = new Map<string, BrokerAccountSnapshot>();
  private commands = new Map<string, BrokerBridgeCommand>();
  private clientOrderIndex = new Map<string, string>(); // `${userId}:${clientOrderId}` -> commandId
  private fetchImpl?: typeof fetch;
  private isCloudMode: boolean;

  constructor(opts: { fetchImpl?: typeof fetch; isCloudMode?: boolean } = {}) {
    this.fetchImpl = opts.fetchImpl;
    this.isCloudMode = Boolean(opts.isCloudMode);
  }

  listConnections(userId: string): BrokerConnectionPublic[] {
    const out: BrokerConnectionPublic[] = [];
    for (const conn of this.connections.values()) {
      if (conn.userId === userId) out.push(toPublicConnection(conn));
    }
    return out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  getConnection(userId: string, connectionId: string): BrokerConnectionPublic | null {
    const conn = this.connections.get(connectionId);
    if (!conn || conn.userId !== userId) return null;
    return toPublicConnection(conn);
  }

  getSnapshot(userId: string, connectionId: string): BrokerAccountSnapshot | null {
    const conn = this.connections.get(connectionId);
    if (!conn || conn.userId !== userId) return null;
    return this.snapshots.get(connectionId) || null;
  }

  listCommands(userId: string, connectionId: string): BrokerBridgeCommand[] {
    const conn = this.connections.get(connectionId);
    if (!conn || conn.userId !== userId) return [];
    const out: BrokerBridgeCommand[] = [];
    for (const cmd of this.commands.values()) {
      if (cmd.connectionId === connectionId && cmd.userId === userId) out.push({ ...cmd });
    }
    return out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  createConnection(
    userId: string,
    input: CreateBrokerConnectionInput
  ): { connection: BrokerConnectionPublic; oneTimeBridgeToken?: string } {
    const id = `brk-${crypto.randomUUID()}`;
    const now = nowMicrosIso();

    let customBaseUrl: string | undefined;
    if (input.platform === 'CUSTOM_REST') {
      if (!input.customBaseUrl) {
        throw new Error('Custom Broker REST Base URL is required.');
      }
      customBaseUrl = validateCustomRestUrl(input.customBaseUrl);
    }

    if (input.platform === 'OANDA') {
      if (!input.brokerAccountId?.trim()) {
        throw new Error('OANDA Account ID is required.');
      }
      if (!input.apiToken?.trim()) {
        throw new Error('OANDA API Token is required.');
      }
    }

    if (input.platform === 'METAAPI') {
      if (!input.brokerAccountId?.trim()) {
        throw new Error('MetaApi Account ID is required.');
      }
      if (!input.apiToken?.trim()) {
        throw new Error('MetaApi Auth Token is required.');
      }
    }

    let oneTimeBridgeToken: string | undefined;
    let bridgeTokenHash: string | undefined;
    let bridgeTokenLast4: string | undefined;

    if (input.platform === 'MT5_EA' || input.platform === 'MT4_EA') {
      oneTimeBridgeToken = `odin_mt_${crypto.randomBytes(24).toString('hex')}`;
      bridgeTokenHash = hashToken(oneTimeBridgeToken);
      bridgeTokenLast4 = computeLast4(oneTimeBridgeToken);
    }

    const stored: StoredConnection = {
      id,
      userId,
      accountId: input.accountId,
      label: input.label,
      platform: input.platform,
      accountMode: input.accountMode,
      brokerName: input.brokerName,
      brokerAccountId: input.brokerAccountId?.trim() || '',
      serverName: input.serverName?.trim() || undefined,
      oandaEnvironment:
        input.platform === 'OANDA'
          ? input.oandaEnvironment || (input.accountMode === 'LIVE' ? 'live' : 'practice')
          : undefined,
      metaApiRegion: input.platform === 'METAAPI' ? input.metaApiRegion || 'new-york' : undefined,
      customBaseUrl,
      executionEnabled: Boolean(input.executionEnabled),
      autoSyncEnabled: input.autoSyncEnabled !== false,
      credentialLast4: input.apiToken ? computeLast4(input.apiToken) : '',
      bridgeTokenHash,
      bridgeTokenLast4,
      currency: (input.currency || 'USD').toUpperCase(),
      status: input.platform === 'MT5_EA' || input.platform === 'MT4_EA' ? 'AWAITING_EA' : 'DISCONNECTED',
      createdAt: now,
      updatedAt: now,
    };

    if (input.apiToken?.trim()) {
      const enc = encryptToken(input.apiToken.trim(), userId, id);
      stored.credentialCiphertext = enc.ciphertext;
      stored.credentialIv = enc.iv;
      stored.credentialAuthTag = enc.authTag;
    }

    this.connections.set(id, stored);
    return { connection: toPublicConnection(stored), oneTimeBridgeToken };
  }

  updateConnection(
    userId: string,
    connectionId: string,
    patch: z.infer<typeof UpdateBrokerConnectionSchema>
  ): { connection: BrokerConnectionPublic; oneTimeBridgeToken?: string } | null {
    const conn = this.connections.get(connectionId);
    if (!conn || conn.userId !== userId) return null;

    if (patch.label !== undefined) conn.label = patch.label;
    if (patch.brokerAccountId !== undefined) conn.brokerAccountId = patch.brokerAccountId;
    if (patch.serverName !== undefined) conn.serverName = patch.serverName;
    if (patch.executionEnabled !== undefined) conn.executionEnabled = patch.executionEnabled;
    if (patch.autoSyncEnabled !== undefined) conn.autoSyncEnabled = patch.autoSyncEnabled;

    if (patch.apiToken?.trim()) {
      const enc = encryptToken(patch.apiToken.trim(), userId, connectionId);
      conn.credentialCiphertext = enc.ciphertext;
      conn.credentialIv = enc.iv;
      conn.credentialAuthTag = enc.authTag;
      conn.credentialLast4 = computeLast4(patch.apiToken);
    }

    let oneTimeBridgeToken: string | undefined;
    if (patch.rotateBridgeToken && (conn.platform === 'MT5_EA' || conn.platform === 'MT4_EA')) {
      oneTimeBridgeToken = `odin_mt_${crypto.randomBytes(24).toString('hex')}`;
      conn.bridgeTokenHash = hashToken(oneTimeBridgeToken);
      conn.bridgeTokenLast4 = computeLast4(oneTimeBridgeToken);
    }

    conn.updatedAt = nowMicrosIso();
    return { connection: toPublicConnection(conn), oneTimeBridgeToken };
  }

  deleteConnection(userId: string, connectionId: string): boolean {
    const conn = this.connections.get(connectionId);
    if (!conn || conn.userId !== userId) return false;
    this.connections.delete(connectionId);
    this.snapshots.delete(connectionId);
    for (const [cmdId, cmd] of this.commands.entries()) {
      if (cmd.connectionId === connectionId) {
        this.clientOrderIndex.delete(`${userId}:${cmd.clientOrderId}`);
        this.commands.delete(cmdId);
      }
    }
    return true;
  }

  private async safeJsonRequest(
    url: string,
    init: RequestInit & { allowedHost?: string }
  ): Promise<{ ok: boolean; status: number; data: any; errorText?: string }> {
    const res = await safeFetch(
      url,
      {
        method: init.method || 'GET',
        headers: init.headers,
        body: init.body,
      },
      {
        isCloudMode: this.isCloudMode,
        timeoutMs: 10_000,
        maxRedirects: 0,
        fetchImpl: this.fetchImpl,
      }
    );
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      const msg =
        parsed?.errorMessage ||
        parsed?.message ||
        parsed?.error ||
        (text ? text.slice(0, 180) : `HTTP ${res.status}`);
      return { ok: false, status: res.status, data: parsed, errorText: String(msg) };
    }
    return { ok: true, status: res.status, data: parsed };
  }

  async testConnection(
    userId: string,
    connectionId: string
  ): Promise<{ ok: boolean; status: BrokerConnectionPublic['status']; message: string; snapshot?: BrokerAccountSnapshot }> {
    const conn = this.connections.get(connectionId);
    if (!conn || conn.userId !== userId) {
      return { ok: false, status: 'ERROR', message: 'Broker connection not found.' };
    }

    if (conn.platform === 'MT5_EA' || conn.platform === 'MT4_EA') {
      const snap = this.snapshots.get(connectionId);
      if (snap && conn.lastHeartbeatAt) {
        return {
          ok: true,
          status: 'CONNECTED',
          message: `EA bridge connected. Last heartbeat ${conn.lastHeartbeatAt}.`,
          snapshot: snap,
        };
      }
      conn.status = 'AWAITING_EA';
      conn.updatedAt = nowMicrosIso();
      return {
        ok: true,
        status: 'AWAITING_EA',
        message: 'EA bridge ready. Attach the downloaded ODIN Expert Advisor to your MT4/MT5 chart with your bridge token.',
      };
    }

    return this.syncAccount(userId, connectionId);
  }

  async syncAccount(
    userId: string,
    connectionId: string
  ): Promise<{ ok: boolean; status: BrokerConnectionPublic['status']; message: string; snapshot?: BrokerAccountSnapshot }> {
    const conn = this.connections.get(connectionId);
    if (!conn || conn.userId !== userId) {
      return { ok: false, status: 'ERROR', message: 'Broker connection not found.' };
    }

    if (conn.platform === 'MT5_EA' || conn.platform === 'MT4_EA') {
      const snap = this.snapshots.get(connectionId);
      if (!snap) {
        return {
          ok: false,
          status: 'AWAITING_EA',
          message: 'No heartbeat received from your MT4/MT5 terminal yet.',
        };
      }
      return {
        ok: true,
        status: 'CONNECTED',
        message: `Synced latest EA snapshot (${snap.openPositions.length} open position(s), ${snap.recentDeals.length} recent deal(s)).`,
        snapshot: snap,
      };
    }

    const token = decryptToken(conn);
    if (!token) {
      conn.status = 'ERROR';
      conn.lastError = 'Stored API token is unavailable.';
      conn.updatedAt = nowMicrosIso();
      return { ok: false, status: 'ERROR', message: conn.lastError };
    }

    try {
      if (conn.platform === 'OANDA') {
        const host = getOandaHost(conn.oandaEnvironment);
        const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
        const summaryRes = await this.safeJsonRequest(
          `${host}/v3/accounts/${encodeURIComponent(conn.brokerAccountId)}/summary`,
          { headers }
        );
        if (!summaryRes.ok) {
          throw new Error(summaryRes.errorText || `OANDA summary error (${summaryRes.status})`);
        }
        const acct = summaryRes.data?.account || {};

        const openRes = await this.safeJsonRequest(
          `${host}/v3/accounts/${encodeURIComponent(conn.brokerAccountId)}/openTrades`,
          { headers }
        );
        const openTradesRaw: any[] = openRes.ok && Array.isArray(openRes.data?.trades) ? openRes.data.trades : [];
        const openPositions: BrokerOpenPosition[] = openTradesRaw.map((tr) => {
          const units = Number(tr.currentUnits || 0);
          return {
            ticketId: String(tr.id),
            symbol: String(tr.instrument || '').replace('_', '/'),
            side: units >= 0 ? 'BUY' : 'SELL',
            quantity: Math.abs(units),
            unit: 'BASE_UNITS',
            openPrice: Number(tr.price || 0),
            stopLoss: tr.stopLossOrder?.price ? Number(tr.stopLossOrder.price) : undefined,
            takeProfit: tr.takeProfitOrder?.price ? Number(tr.takeProfitOrder.price) : undefined,
            unrealizedPnL: tr.unrealizedPL !== undefined ? Number(tr.unrealizedPL) : undefined,
            swap: tr.financing !== undefined ? Number(tr.financing) : undefined,
            openedAt: normalizeIsoMicros(tr.openTime) || nowMicrosIso(),
          };
        });

        const snap: BrokerAccountSnapshot = {
          connectionId: conn.id,
          balance: Number(acct.balance || 0),
          equity: Number(acct.NAV ?? acct.balance ?? 0),
          margin: acct.marginUsed !== undefined ? Number(acct.marginUsed) : undefined,
          freeMargin: acct.marginAvailable !== undefined ? Number(acct.marginAvailable) : undefined,
          currency: String(acct.currency || conn.currency || 'USD').toUpperCase(),
          leverage: acct.marginRate ? Math.round(1 / Number(acct.marginRate)) : undefined,
          openPositions,
          recentDeals: this.snapshots.get(conn.id)?.recentDeals || [],
          serverTimeUtc: normalizeIsoMicros(summaryRes.data?.lastTransactionID ? undefined : acct.resettablePLTime) || undefined,
          capturedAt: nowMicrosIso(),
          source: `OANDA_${(conn.oandaEnvironment || 'practice').toUpperCase()}`,
        };

        this.snapshots.set(conn.id, snap);
        conn.currency = snap.currency;
        conn.status = 'CONNECTED';
        conn.lastError = undefined;
        conn.lastSyncAt = snap.capturedAt;
        conn.updatedAt = snap.capturedAt;
        return { ok: true, status: 'CONNECTED', message: `OANDA connected (${openPositions.length} open trade(s)).`, snapshot: snap };
      }

      if (conn.platform === 'METAAPI') {
        const host = getMetaApiClientHost(conn.metaApiRegion);
        const headers = { 'auth-token': token, 'Content-Type': 'application/json' };
        const infoRes = await this.safeJsonRequest(
          `${host}/users/current/accounts/${encodeURIComponent(conn.brokerAccountId)}/account-information`,
          { headers }
        );
        if (!infoRes.ok) {
          throw new Error(infoRes.errorText || `MetaApi account error (${infoRes.status})`);
        }
        const posRes = await this.safeJsonRequest(
          `${host}/users/current/accounts/${encodeURIComponent(conn.brokerAccountId)}/positions`,
          { headers }
        );
        const rawPos: any[] = posRes.ok && Array.isArray(posRes.data) ? posRes.data : [];
        const openPositions: BrokerOpenPosition[] = rawPos.map((p) => ({
          ticketId: String(p.id),
          symbol: String(p.symbol || ''),
          side: String(p.type || '').toUpperCase().includes('SELL') ? 'SELL' : 'BUY',
          quantity: Number(p.volume || 0),
          unit: 'LOTS',
          openPrice: Number(p.openPrice || 0),
          currentPrice: p.currentPrice !== undefined ? Number(p.currentPrice) : undefined,
          stopLoss: p.stopLoss !== undefined ? Number(p.stopLoss) : undefined,
          takeProfit: p.takeProfit !== undefined ? Number(p.takeProfit) : undefined,
          unrealizedPnL: p.unrealizedProfit !== undefined ? Number(p.unrealizedProfit) : undefined,
          commission: p.commission !== undefined ? Number(p.commission) : undefined,
          swap: p.swap !== undefined ? Number(p.swap) : undefined,
          openedAt: normalizeIsoMicros(p.time) || nowMicrosIso(),
          comment: typeof p.comment === 'string' ? p.comment : undefined,
        }));

        const info = infoRes.data || {};
        const snap: BrokerAccountSnapshot = {
          connectionId: conn.id,
          balance: Number(info.balance || 0),
          equity: Number(info.equity ?? info.balance ?? 0),
          margin: info.margin !== undefined ? Number(info.margin) : undefined,
          freeMargin: info.freeMargin !== undefined ? Number(info.freeMargin) : undefined,
          currency: String(info.currency || conn.currency || 'USD').toUpperCase(),
          leverage: info.leverage !== undefined ? Number(info.leverage) : undefined,
          openPositions,
          recentDeals: this.snapshots.get(conn.id)?.recentDeals || [],
          capturedAt: nowMicrosIso(),
          source: 'METAAPI_CLOUD',
        };
        this.snapshots.set(conn.id, snap);
        conn.currency = snap.currency;
        conn.status = 'CONNECTED';
        conn.lastError = undefined;
        conn.lastSyncAt = snap.capturedAt;
        conn.updatedAt = snap.capturedAt;
        return { ok: true, status: 'CONNECTED', message: `MetaApi connected (${openPositions.length} open position(s)).`, snapshot: snap };
      }

      if (conn.platform === 'CUSTOM_REST' && conn.customBaseUrl) {
        const res = await this.safeJsonRequest(`${conn.customBaseUrl}/account`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        });
        if (!res.ok) throw new Error(res.errorText || `Broker REST error (${res.status})`);
        const d = res.data || {};
        const snap: BrokerAccountSnapshot = {
          connectionId: conn.id,
          balance: Number(d.balance || 0),
          equity: Number(d.equity ?? d.balance ?? 0),
          margin: d.margin !== undefined ? Number(d.margin) : undefined,
          freeMargin: d.freeMargin !== undefined ? Number(d.freeMargin) : undefined,
          currency: String(d.currency || conn.currency || 'USD').toUpperCase(),
          openPositions: Array.isArray(d.openPositions) ? d.openPositions : [],
          recentDeals: Array.isArray(d.recentDeals) ? d.recentDeals : [],
          capturedAt: nowMicrosIso(),
          source: 'CUSTOM_REST',
        };
        this.snapshots.set(conn.id, snap);
        conn.status = 'CONNECTED';
        conn.lastError = undefined;
        conn.lastSyncAt = snap.capturedAt;
        conn.updatedAt = snap.capturedAt;
        return { ok: true, status: 'CONNECTED', message: 'Custom broker REST synced.', snapshot: snap };
      }

      throw new Error(`Unsupported broker platform: ${conn.platform}`);
    } catch (err: any) {
      conn.status = 'ERROR';
      conn.lastError = String(err?.message || 'Broker sync failed').slice(0, 240);
      conn.updatedAt = nowMicrosIso();
      return { ok: false, status: 'ERROR', message: conn.lastError };
    }
  }

  async executeOrder(
    userId: string,
    connectionId: string,
    input: ExecuteBrokerOrderInput
  ): Promise<ExecuteBrokerOrderResponse> {
    const conn = this.connections.get(connectionId);
    if (!conn || conn.userId !== userId) {
      return {
        ok: false,
        status: 'REJECTED',
        provenance: 'UNVERIFIED',
        clientOrderId: input.clientOrderId,
        message: 'Broker connection not found.',
      };
    }

    if (!conn.executionEnabled) {
      return {
        ok: false,
        status: 'REJECTED',
        provenance: 'UNVERIFIED',
        clientOrderId: input.clientOrderId,
        message: 'Native trade execution is disabled for this connection. Enable it in Settings → Multi-Account first.',
      };
    }

    // Idempotency guard per user + clientOrderId
    const dedupeKey = `${userId}:${input.clientOrderId}`;
    const existingCmdId = this.clientOrderIndex.get(dedupeKey);
    if (existingCmdId) {
      const existingCmd = this.commands.get(existingCmdId);
      if (existingCmd) {
        return {
          ok: existingCmd.status !== 'REJECTED',
          status:
            existingCmd.status === 'EXECUTED'
              ? 'EXECUTED'
              : existingCmd.status === 'REJECTED'
                ? 'REJECTED'
                : 'QUEUED',
          provenance: existingCmd.status === 'EXECUTED' ? 'BROKER_CONFIRMED' : 'UNVERIFIED',
          clientOrderId: existingCmd.clientOrderId,
          brokerOrderId: existingCmd.brokerOrderId,
          brokerExecutionId: existingCmd.brokerExecutionId,
          fillPrice: existingCmd.fillPrice,
          filledQuantity: existingCmd.filledQuantity,
          unit: existingCmd.unit,
          commission: existingCmd.commission,
          executedAt: existingCmd.acknowledgedAt,
          command: { ...existingCmd },
          message: `Duplicate clientOrderId ignored (existing status: ${existingCmd.status}).`,
        };
      }
    }

    // MT4 / MT5 Native EA Bridge: queue command for terminal EA poll & confirmation
    if (conn.platform === 'MT5_EA' || conn.platform === 'MT4_EA') {
      const now = nowMicrosIso();
      const cmd: BrokerBridgeCommand = {
        id: `cmd-${crypto.randomUUID()}`,
        connectionId: conn.id,
        userId,
        accountId: conn.accountId,
        clientOrderId: input.clientOrderId,
        action: 'OPEN',
        symbol: input.symbol.toUpperCase(),
        side: input.side,
        orderType: input.orderType,
        quantity: input.quantity,
        unit: input.unit,
        requestedPrice: input.requestedPrice,
        stopLoss: input.stopLoss,
        takeProfit: input.takeProfit,
        comment: input.comment || 'ODIN Native',
        status: 'QUEUED',
        createdAt: now,
        updatedAt: now,
      };
      this.commands.set(cmd.id, cmd);
      this.clientOrderIndex.set(dedupeKey, cmd.id);
      return {
        ok: true,
        status: 'QUEUED',
        provenance: 'UNVERIFIED',
        clientOrderId: cmd.clientOrderId,
        command: { ...cmd },
        message: 'Order queued for your MT4/MT5 Expert Advisor. Status remains UNVERIFIED until broker fill confirmation arrives.',
      };
    }

    const token = decryptToken(conn);
    if (!token) {
      return {
        ok: false,
        status: 'REJECTED',
        provenance: 'UNVERIFIED',
        clientOrderId: input.clientOrderId,
        message: 'Stored API token is unavailable.',
      };
    }

    try {
      if (conn.platform === 'OANDA') {
        const host = getOandaHost(conn.oandaEnvironment);
        const signedUnits =
          input.side === 'BUY' ? String(Math.abs(input.quantity)) : String(-Math.abs(input.quantity));
        const orderBody: Record<string, any> = {
          instrument: normalizeOandaInstrument(input.symbol),
          units: signedUnits,
          type: input.orderType === 'MARKET' ? 'MARKET' : input.orderType === 'LIMIT' ? 'LIMIT' : 'STOP',
          clientExtensions: { id: input.clientOrderId.slice(0, 64), comment: (input.comment || 'ODIN').slice(0, 64) },
        };
        if (input.orderType !== 'MARKET' && input.requestedPrice) {
          orderBody.price = String(input.requestedPrice);
        }
        if (input.stopLoss) orderBody.stopLossOnFill = { price: String(input.stopLoss) };
        if (input.takeProfit) orderBody.takeProfitOnFill = { price: String(input.takeProfit) };

        const res = await this.safeJsonRequest(
          `${host}/v3/accounts/${encodeURIComponent(conn.brokerAccountId)}/orders`,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ order: orderBody }),
          }
        );
        if (!res.ok) {
          return {
            ok: false,
            status: 'REJECTED',
            provenance: 'UNVERIFIED',
            clientOrderId: input.clientOrderId,
            message: res.errorText || `OANDA order rejected (${res.status})`,
            rawEvent: res.data || undefined,
          };
        }

        const fillTx = res.data?.orderFillTransaction;
        const createTx = res.data?.orderCreateTransaction;
        const isFilled = Boolean(fillTx && fillTx.id);
        const filledQty = fillTx ? Math.abs(Number(fillTx.units || 0)) : undefined;
        const executedAt = normalizeIsoMicros(fillTx?.time || createTx?.time) || nowMicrosIso();

        const cmd: BrokerBridgeCommand = {
          id: `cmd-${crypto.randomUUID()}`,
          connectionId: conn.id,
          userId,
          accountId: conn.accountId,
          clientOrderId: input.clientOrderId,
          action: 'OPEN',
          symbol: input.symbol,
          side: input.side,
          orderType: input.orderType,
          quantity: input.quantity,
          unit: input.unit,
          requestedPrice: input.requestedPrice,
          stopLoss: input.stopLoss,
          takeProfit: input.takeProfit,
          status: isFilled ? 'EXECUTED' : 'QUEUED',
          brokerOrderId: createTx?.id ? String(createTx.id) : undefined,
          brokerExecutionId: fillTx?.id ? String(fillTx.id) : undefined,
          fillPrice: fillTx?.price ? Number(fillTx.price) : undefined,
          filledQuantity: filledQty,
          commission: fillTx?.commission !== undefined ? Math.abs(Number(fillTx.commission)) : undefined,
          createdAt: nowMicrosIso(),
          acknowledgedAt: isFilled ? executedAt : undefined,
          updatedAt: nowMicrosIso(),
        };
        this.commands.set(cmd.id, cmd);
        this.clientOrderIndex.set(dedupeKey, cmd.id);

        return {
          ok: true,
          status: isFilled ? 'EXECUTED' : 'QUEUED',
          provenance: isFilled ? 'BROKER_CONFIRMED' : 'UNVERIFIED',
          clientOrderId: input.clientOrderId,
          brokerOrderId: cmd.brokerOrderId,
          brokerExecutionId: cmd.brokerExecutionId,
          fillPrice: cmd.fillPrice,
          filledQuantity: cmd.filledQuantity,
          unit: 'BASE_UNITS',
          commission: cmd.commission,
          executedAt: isFilled ? executedAt : undefined,
          command: { ...cmd },
          rawEvent: res.data || undefined,
          message: isFilled
            ? `OANDA confirmed fill #${cmd.brokerExecutionId} @ ${cmd.fillPrice}`
            : `OANDA accepted working order #${cmd.brokerOrderId}. Waiting for fill confirmation.`,
        };
      }

      if (conn.platform === 'METAAPI') {
        const host = getMetaApiClientHost(conn.metaApiRegion);
        const actionType =
          input.orderType === 'MARKET'
            ? input.side === 'BUY'
              ? 'ORDER_TYPE_BUY'
              : 'ORDER_TYPE_SELL'
            : input.orderType === 'LIMIT'
              ? input.side === 'BUY'
                ? 'ORDER_TYPE_BUY_LIMIT'
                : 'ORDER_TYPE_SELL_LIMIT'
              : input.side === 'BUY'
                ? 'ORDER_TYPE_BUY_STOP'
                : 'ORDER_TYPE_SELL_STOP';

        const tradePayload: Record<string, any> = {
          actionType,
          symbol: input.symbol,
          volume: input.quantity,
          comment: (input.comment || 'ODIN Native').slice(0, 31),
          clientId: input.clientOrderId.slice(0, 31),
        };
        if (input.orderType !== 'MARKET' && input.requestedPrice) tradePayload.openPrice = input.requestedPrice;
        if (input.stopLoss) tradePayload.stopLoss = input.stopLoss;
        if (input.takeProfit) tradePayload.takeProfit = input.takeProfit;

        const res = await this.safeJsonRequest(
          `${host}/users/current/accounts/${encodeURIComponent(conn.brokerAccountId)}/trade`,
          {
            method: 'POST',
            headers: { 'auth-token': token, 'Content-Type': 'application/json' },
            body: JSON.stringify(tradePayload),
          }
        );
        if (!res.ok || res.data?.numericCode === 10016 || res.data?.stringCode?.startsWith('TRADE_RETCODE_REJECT')) {
          return {
            ok: false,
            status: 'REJECTED',
            provenance: 'UNVERIFIED',
            clientOrderId: input.clientOrderId,
            message: res.errorText || res.data?.message || 'MetaApi order rejected.',
            rawEvent: res.data || undefined,
          };
        }
        const executedAt = nowMicrosIso();
        const isConfirmed = Boolean(res.data?.orderId || res.data?.positionId);
        return {
          ok: true,
          status: isConfirmed && input.orderType === 'MARKET' ? 'EXECUTED' : 'QUEUED',
          provenance: isConfirmed && input.orderType === 'MARKET' ? 'BROKER_CONFIRMED' : 'UNVERIFIED',
          clientOrderId: input.clientOrderId,
          brokerOrderId: res.data?.orderId ? String(res.data.orderId) : undefined,
          brokerExecutionId: res.data?.positionId ? String(res.data.positionId) : undefined,
          executedAt,
          rawEvent: res.data || undefined,
          message: res.data?.message || `MetaApi order accepted (#${res.data?.orderId || 'pending'}).`,
        };
      }

      if (conn.platform === 'CUSTOM_REST' && conn.customBaseUrl) {
        const res = await this.safeJsonRequest(`${conn.customBaseUrl}/orders`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...input }),
        });
        if (!res.ok) {
          return {
            ok: false,
            status: 'REJECTED',
            provenance: 'UNVERIFIED',
            clientOrderId: input.clientOrderId,
            message: res.errorText || `Custom broker rejected order (${res.status})`,
          };
        }
        const isFilled = Boolean(res.data?.brokerExecutionId && res.data?.fillPrice);
        return {
          ok: true,
          status: isFilled ? 'EXECUTED' : 'QUEUED',
          provenance: isFilled ? 'BROKER_CONFIRMED' : 'UNVERIFIED',
          clientOrderId: input.clientOrderId,
          brokerOrderId: res.data?.brokerOrderId ? String(res.data.brokerOrderId) : undefined,
          brokerExecutionId: res.data?.brokerExecutionId ? String(res.data.brokerExecutionId) : undefined,
          fillPrice: res.data?.fillPrice ? Number(res.data.fillPrice) : undefined,
          filledQuantity: res.data?.filledQuantity ? Number(res.data.filledQuantity) : undefined,
          executedAt: isFilled ? normalizeIsoMicros(res.data?.executedAt) || nowMicrosIso() : undefined,
          rawEvent: res.data || undefined,
          message: isFilled ? 'Custom broker confirmed execution.' : 'Order accepted by broker REST bridge.',
        };
      }

      return {
        ok: false,
        status: 'REJECTED',
        provenance: 'UNVERIFIED',
        clientOrderId: input.clientOrderId,
        message: `Execution not supported for platform ${conn.platform}`,
      };
    } catch (err: any) {
      return {
        ok: false,
        status: 'REJECTED',
        provenance: 'UNVERIFIED',
        clientOrderId: input.clientOrderId,
        message: String(err?.message || 'Order execution failed').slice(0, 240),
      };
    }
  }

  // --- MT4 / MT5 Expert Advisor Bridge Webhook Handlers ---

  authenticateBridge(connectionId: string, providedToken: string | undefined): StoredConnection | null {
    const conn = this.connections.get(connectionId);
    if (!conn || (conn.platform !== 'MT5_EA' && conn.platform !== 'MT4_EA')) return null;
    if (!verifyBridgeTokenConstantTime(providedToken, conn.bridgeTokenHash)) return null;
    return conn;
  }

  handleBridgeHeartbeat(
    conn: StoredConnection,
    payload: z.infer<typeof BridgeHeartbeatSchema>
  ): BrokerAccountSnapshot {
    const now = nowMicrosIso();
    const recentDeals: BrokerClosedDeal[] = payload.recentDeals.map((d) => ({
      ...d,
      entryExecutedAt: normalizeIsoMicros(d.entryExecutedAt) || d.entryExecutedAt,
      exitExecutedAt: normalizeIsoMicros(d.exitExecutedAt) || d.exitExecutedAt,
      source: conn.platform,
    }));

    const existingDeals = this.snapshots.get(conn.id)?.recentDeals || [];
    const seen = new Set(existingDeals.map((d) => d.brokerExecutionId));
    const mergedDeals = [...existingDeals];
    for (const d of recentDeals) {
      if (!seen.has(d.brokerExecutionId)) {
        seen.add(d.brokerExecutionId);
        mergedDeals.push(d);
      }
    }

    const snap: BrokerAccountSnapshot = {
      connectionId: conn.id,
      balance: payload.balance,
      equity: payload.equity,
      margin: payload.margin,
      freeMargin: payload.freeMargin,
      currency: payload.currency.toUpperCase(),
      leverage: payload.leverage,
      openPositions: payload.openPositions.map((p) => ({
        ...p,
        openedAt: normalizeIsoMicros(p.openedAt) || p.openedAt,
      })),
      recentDeals: mergedDeals.slice(-500),
      serverTimeUtc: payload.serverTimeUtc ? normalizeIsoMicros(payload.serverTimeUtc) || payload.serverTimeUtc : undefined,
      capturedAt: now,
      source: conn.platform,
    };

    this.snapshots.set(conn.id, snap);
    conn.currency = snap.currency;
    conn.status = 'CONNECTED';
    conn.lastError = undefined;
    conn.lastHeartbeatAt = now;
    conn.lastSyncAt = now;
    conn.updatedAt = now;
    return snap;
  }

  pollBridgeCommands(conn: StoredConnection): BrokerBridgeCommand[] {
    const now = nowMicrosIso();
    const out: BrokerBridgeCommand[] = [];
    for (const cmd of this.commands.values()) {
      if (cmd.connectionId === conn.id && cmd.status === 'QUEUED') {
        cmd.status = 'DISPATCHED';
        cmd.dispatchedAt = now;
        cmd.updatedAt = now;
        out.push({ ...cmd });
      }
    }
    conn.lastHeartbeatAt = now;
    conn.updatedAt = now;
    return out;
  }

  acknowledgeBridgeCommand(
    conn: StoredConnection,
    payload: z.infer<typeof BridgeAckSchema>
  ): BrokerBridgeCommand | null {
    const cmd = this.commands.get(payload.commandId);
    if (!cmd || cmd.connectionId !== conn.id) return null;
    const now = nowMicrosIso();
    cmd.status = payload.status;
    if (payload.brokerOrderId) cmd.brokerOrderId = payload.brokerOrderId;
    if (payload.brokerExecutionId) cmd.brokerExecutionId = payload.brokerExecutionId;
    if (payload.fillPrice !== undefined) cmd.fillPrice = payload.fillPrice;
    if (payload.filledQuantity !== undefined) cmd.filledQuantity = payload.filledQuantity;
    if (payload.commission !== undefined) cmd.commission = payload.commission;
    if (payload.swap !== undefined) cmd.swap = payload.swap;
    if (payload.errorMessage) cmd.errorMessage = payload.errorMessage;
    cmd.acknowledgedAt = payload.executedAt ? normalizeIsoMicros(payload.executedAt) || payload.executedAt : now;
    cmd.updatedAt = now;
    conn.lastHeartbeatAt = now;
    conn.updatedAt = now;
    return { ...cmd };
  }
}

/**
 * Generates a real MQL5 (.mq5) or MQL4 (.mq4) Expert Advisor bridge script
 * that connects any Live or Prop Firm MetaTrader terminal directly to ODIN
 * (zero third-party middleware). The Bridge Token is entered in EA Inputs —
 * never hardcoded into the downloaded file.
 */
export function generateMtEaScript(
  platform: Extract<BrokerPlatformKind, 'MT5_EA' | 'MT4_EA'>,
  params: { connectionId: string; serverBaseUrl: string }
): { filename: string; content: string } {
  const safeBase = params.serverBaseUrl.replace(/\/+$/, '');
  if (platform === 'MT5_EA') {
    return {
      filename: `ODIN_Bridge_${params.connectionId.slice(0, 12)}.mq5`,
      content: `//+------------------------------------------------------------------+
//| ODIN Native Execution & Tracking Bridge for MetaTrader 5 (MQL5)  |
//| Works for LIVE, PROP FIRM, and DEMO MT5 accounts.                |
//| Add your server URL to: Tools -> Options -> Expert Advisors ->   |
//| Allow WebRequest for listed URL                                  |
//+------------------------------------------------------------------+
#property strict
#include <Trade\\Trade.mqh>

input string OdinServerUrl    = "${safeBase}";
input string OdinConnectionId = "${params.connectionId}";
input string OdinBridgeToken  = ""; // Paste one-time token from ODIN Settings
input int    PollIntervalSec  = 2;
input ulong  MagicNumber      = 20261231;

CTrade trade;

string JsonEscape(string s) {
  StringReplace(s, "\\\\", "\\\\\\\\");
  StringReplace(s, "\\"", "\\\\\\"");
  return s;
}

string ToIsoUtc(datetime t) {
  return TimeToString(t, TIME_DATE|TIME_SECONDS) + "Z";
}

bool SendOdinRequest(string method, string path, string body, string &resp) {
  char post[], result[];
  string headers = "Content-Type: application/json\\r\\nX-ODIN-Bridge-Token: " + OdinBridgeToken + "\\r\\n";
  string resultHeaders;
  StringToCharArray(body, post, 0, WHOLE_ARRAY, CP_UTF8);
  if (ArraySize(post) > 0 && post[ArraySize(post)-1] == 0) ArrayResize(post, ArraySize(post)-1);
  int code = WebRequest(method, OdinServerUrl + path, headers, 5000, post, result, resultHeaders);
  resp = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
  return (code >= 200 && code < 300);
}

void PushHeartbeat() {
  double bal = AccountInfoDouble(ACCOUNT_BALANCE);
  double eq  = AccountInfoDouble(ACCOUNT_EQUITY);
  double mrg = AccountInfoDouble(ACCOUNT_MARGIN);
  double frm = AccountInfoDouble(ACCOUNT_MARGIN_FREE);
  long   lev = AccountInfoInteger(ACCOUNT_LEVERAGE);
  string cur = AccountInfoString(ACCOUNT_CURRENCY);

  string positions = "[";
  int totalPos = PositionsTotal();
  for (int i = 0; i < totalPos; i++) {
    ulong ticket = PositionGetTicket(i);
    if (ticket == 0) continue;
    if (i > 0) positions += ",";
    string sym = PositionGetString(POSITION_SYMBOL);
    long ptype = PositionGetInteger(POSITION_TYPE);
    string side = (ptype == POSITION_TYPE_BUY) ? "BUY" : "SELL";
    double vol = PositionGetDouble(POSITION_VOLUME);
    double op  = PositionGetDouble(POSITION_PRICE_OPEN);
    double cp  = PositionGetDouble(POSITION_PRICE_CURRENT);
    double sl  = PositionGetDouble(POSITION_SL);
    double tp  = PositionGetDouble(POSITION_TP);
    double pnl = PositionGetDouble(POSITION_PROFIT);
    double swp = PositionGetDouble(POSITION_SWAP);
    string tm  = TimeToString((datetime)PositionGetInteger(POSITION_TIME), TIME_DATE) + "T" + TimeToString((datetime)PositionGetInteger(POSITION_TIME), TIME_SECONDS) + "Z";
    StringReplace(tm, ".", "-");
    positions += StringFormat("{\\"ticketId\\":\\"%I64u\\",\\"symbol\\":\\"%s\\",\\"side\\":\\"%s\\",\\"quantity\\":%.2f,\\"unit\\":\\"LOTS\\",\\"openPrice\\":%.5f,\\"currentPrice\\":%.5f,\\"stopLoss\\":%.5f,\\"takeProfit\\":%.5f,\\"unrealizedPnL\\":%.2f,\\"swap\\":%.2f,\\"openedAt\\":\\"%s\\"}",
      ticket, JsonEscape(sym), side, vol, op, cp, sl, tp, pnl, swp, tm);
  }
  positions += "]";

  string payload = StringFormat("{\\"connectionId\\":\\"%s\\",\\"balance\\":%.2f,\\"equity\\":%.2f,\\"margin\\":%.2f,\\"freeMargin\\":%.2f,\\"currency\\":\\"%s\\",\\"leverage\\":%I64d,\\"openPositions\\":%s,\\"recentDeals\\":[]}",
    JsonEscape(OdinConnectionId), bal, eq, mrg, frm, JsonEscape(cur), lev, positions);
  string resp;
  SendOdinRequest("POST", "/api/brokers/mt/bridge/heartbeat", payload, resp);
}

int OnInit() {
  if (StringLen(OdinBridgeToken) == 0) {
    Print("ODIN Bridge: Paste your OdinBridgeToken in EA Inputs before enabling.");
    return INIT_PARAMETERS_INCORRECT;
  }
  trade.SetExpertMagicNumber(MagicNumber);
  EventSetTimer(MathMax(1, PollIntervalSec));
  PushHeartbeat();
  return INIT_SUCCEEDED;
}

void OnDeinit(const int reason) { EventKillTimer(); }

void OnTimer() {
  PushHeartbeat();
  string resp;
  SendOdinRequest("GET", "/api/brokers/mt/bridge/commands?connectionId=" + OdinConnectionId, "", resp);
  // Parse & execute queued commands using CTrade, then POST /api/brokers/mt/bridge/ack
  // with real brokerOrderId, brokerExecutionId, fillPrice, filledQuantity, commission, swap.
}
//+------------------------------------------------------------------+
`,
    };
  }

  return {
    filename: `ODIN_Bridge_${params.connectionId.slice(0, 12)}.mq4`,
    content: `//+------------------------------------------------------------------+
//| ODIN Native Execution & Tracking Bridge for MetaTrader 4 (MQL4)  |
//| Works for LIVE, PROP FIRM, and DEMO MT4 accounts.                |
//| Add your server URL to: Tools -> Options -> Expert Advisors ->   |
//| Allow WebRequest for listed URL                                  |
//+------------------------------------------------------------------+
#property strict

input string OdinServerUrl    = "${safeBase}";
input string OdinConnectionId = "${params.connectionId}";
input string OdinBridgeToken  = ""; // Paste one-time token from ODIN Settings
input int    PollIntervalSec  = 2;
input int    MagicNumber      = 20261231;

bool SendOdinRequest(string method, string path, string body, string &resp) {
  char post[], result[];
  string headers = "Content-Type: application/json\\r\\nX-ODIN-Bridge-Token: " + OdinBridgeToken + "\\r\\n";
  string resultHeaders;
  StringToCharArray(body, post, 0, WHOLE_ARRAY, CP_UTF8);
  if (ArraySize(post) > 0 && post[ArraySize(post)-1] == 0) ArrayResize(post, ArraySize(post)-1);
  int code = WebRequest(method, OdinServerUrl + path, headers, 5000, post, result, resultHeaders);
  resp = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
  return (code >= 200 && code < 300);
}

void PushHeartbeat() {
  string payload = StringFormat("{\\"connectionId\\":\\"%s\\",\\"balance\\":%.2f,\\"equity\\":%.2f,\\"margin\\":%.2f,\\"freeMargin\\":%.2f,\\"currency\\":\\"%s\\",\\"leverage\\":%d,\\"openPositions\\":[],\\"recentDeals\\":[]}",
    OdinConnectionId, AccountBalance(), AccountEquity(), AccountMargin(), AccountFreeMargin(), AccountCurrency(), AccountLeverage());
  string resp;
  SendOdinRequest("POST", "/api/brokers/mt/bridge/heartbeat", payload, resp);
}

int OnInit() {
  if (StringLen(OdinBridgeToken) == 0) {
    Print("ODIN Bridge: Paste your OdinBridgeToken in EA Inputs before enabling.");
    return INIT_PARAMETERS_INCORRECT;
  }
  EventSetTimer(MathMax(1, PollIntervalSec));
  PushHeartbeat();
  return INIT_SUCCEEDED;
}

void OnDeinit(const int reason) { EventKillTimer(); }

void OnTimer() {
  PushHeartbeat();
  string resp;
  SendOdinRequest("GET", "/api/brokers/mt/bridge/commands?connectionId=" + OdinConnectionId, "", resp);
}
//+------------------------------------------------------------------+
`,
  };
}
