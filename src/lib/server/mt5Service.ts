import crypto from 'node:crypto';
import type {
  MetaApiRegion,
  Mt5AccountSnapshot,
  Mt5ClosedDealSnapshot,
  Mt5ConfigPublic,
  Mt5ConnectionMode,
  Mt5OrderRecord,
  Mt5OrderSubmitInput,
  Mt5PositionSnapshot,
  Mt5StatusResponse,
} from '../../types/mt5.js';
import {
  DEFAULT_MT5_MAGIC_NUMBER,
  buildMt5TradeComment,
  calculateMt5LotSize,
  isMt5BridgeConnected,
  normalizeMt5Symbol,
  validateMt5OrderGeometry,
} from '../mt5/mt5Helpers.js';
import { sanitizeSnippet } from './safeFetch.js';

export const ALLOWED_METAAPI_REGIONS: readonly MetaApiRegion[] = [
  'new-york',
  'london',
  'singapore',
  'vint-hill',
] as const;

const METAAPI_REGION_HOSTS: Record<MetaApiRegion, string> = {
  'new-york': 'https://mt-client-api-v1.new-york.agiliumtrade.ai',
  london: 'https://mt-client-api-v1.london.agiliumtrade.ai',
  singapore: 'https://mt-client-api-v1.singapore.agiliumtrade.ai',
  'vint-hill': 'https://mt-client-api-v1.vint-hill.agiliumtrade.ai',
};

const METAAPI_ACCOUNT_ID_REGEX = /^[A-Za-z0-9-]{8,64}$/;
const MAX_ORDERS_PER_USER = 100;
const MAX_DEALS_PER_USER = 100;

interface EncryptedSecretBlob {
  iv: Buffer;
  authTag: Buffer;
  ciphertext: Buffer;
  last4: string;
}

interface StoredEaToken {
  tokenHash: string;
  last4: string;
  issuedAt: number;
}

interface UserMt5State {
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
  encryptedMetaApiToken: EncryptedSecretBlob | null;
  eaToken: StoredEaToken | null;
  account: Mt5AccountSnapshot | null;
  positions: Mt5PositionSnapshot[];
  recentDeals: Mt5ClosedDealSnapshot[];
  orders: Mt5OrderRecord[];
  lastHeartbeatAt: number | null;
  lastError: string | null;
  updatedAt: number;
}

export class Mt5BridgeError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'Mt5BridgeError';
    this.statusCode = statusCode;
  }
}

export interface Mt5ManagerOptions {
  fetchImpl?: typeof fetch;
  nowFn?: () => number;
  encryptionKey?: Buffer;
}

export interface Mt5ConfigUpdateInput {
  mode?: Mt5ConnectionMode;
  enabled?: boolean;
  autoDispatchScoutTrades?: boolean;
  symbolSuffix?: string;
  symbolOverrides?: Record<string, string>;
  useRiskSizing?: boolean;
  riskPercent?: number;
  defaultLotSize?: number;
  maxOpenPositions?: number;
  magicNumber?: number;
  pollIntervalSec?: number;
  maxSlippagePoints?: number;
  metaApiRegion?: MetaApiRegion;
  metaApiAccountId?: string;
  metaApiToken?: string;
  clearMetaApiToken?: boolean;
}

export interface EaReportInput {
  account?: {
    login?: string | number;
    broker?: string;
    server?: string;
    currency?: string;
    tradeMode?: string;
    balance?: number;
    equity?: number;
    margin?: number;
    freeMargin?: number;
    leverage?: number;
    tradeAllowed?: boolean;
  };
  positions?: Array<{
    positionId?: string | number;
    ticket?: string | number;
    symbol?: string;
    direction?: string;
    volume?: number;
    openPrice?: number;
    currentPrice?: number;
    stopLoss?: number;
    takeProfit?: number;
    profit?: number;
    swap?: number;
    commission?: number;
    comment?: string;
    magic?: number;
    openTime?: string;
  }>;
  deals?: Array<{
    dealId?: string | number;
    positionId?: string | number;
    orderId?: string | number;
    symbol?: string;
    direction?: string;
    volume?: number;
    openPrice?: number;
    closePrice?: number;
    profit?: number;
    swap?: number;
    commission?: number;
    comment?: string;
    closeTime?: string;
  }>;
  receipts?: Array<{
    id?: string;
    tradeId?: string;
    status?: string;
    orderId?: string | number;
    ticket?: string | number;
    positionId?: string | number;
    executedPrice?: number;
    error?: string;
  }>;
}

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function safeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function computeLast4(secret: string): string {
  const s = secret.trim();
  if (!s) return '';
  if (s.length <= 4) return '••••';
  return s.slice(-4);
}

function mapMetaApiTradeMode(rawType: unknown): Mt5AccountSnapshot['tradeMode'] {
  const s = String(rawType || '').toUpperCase();
  if (s === 'ACCOUNT_TRADE_MODE_DEMO' || s === 'DEMO') return 'DEMO';
  if (s === 'ACCOUNT_TRADE_MODE_REAL' || s === 'REAL' || s === 'LIVE') return 'REAL';
  if (s === 'ACCOUNT_TRADE_MODE_CONTEST' || s === 'CONTEST') return 'CONTEST';
  return 'UNKNOWN';
}

function deriveRuntimeKey(explicit?: Buffer): Buffer {
  if (explicit && explicit.length === 32) {
    return Buffer.from(explicit);
  }
  const envKey = process.env.ODIN_MASTER_KEY;
  if (envKey) {
    try {
      const decoded = Buffer.from(envKey.trim(), 'base64');
      if (decoded.length === 32) {
        return crypto.createHash('sha256').update(decoded).update('odin-mt5-runtime-v1').digest();
      }
    } catch {
      // fall through to ephemeral key
    }
  }
  return crypto.randomBytes(32);
}

export class Mt5Manager {
  private readonly states = new Map<string, UserMt5State>();
  private readonly fetchImpl: typeof fetch;
  private readonly nowFn: () => number;
  private readonly runtimeKey: Buffer;

  constructor(options: Mt5ManagerOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.runtimeKey = deriveRuntimeKey(options.encryptionKey);
  }

  private getOrCreateState(userId: string): UserMt5State {
    let state = this.states.get(userId);
    if (!state) {
      state = {
        mode: 'NONE',
        enabled: false,
        autoDispatchScoutTrades: true,
        demoOnlyLocked: true,
        symbolSuffix: '',
        symbolOverrides: {},
        useRiskSizing: true,
        riskPercent: 1.0,
        defaultLotSize: 0.05,
        maxOpenPositions: 10,
        magicNumber: DEFAULT_MT5_MAGIC_NUMBER,
        pollIntervalSec: 5,
        maxSlippagePoints: 30,
        metaApiRegion: 'new-york',
        metaApiAccountId: '',
        encryptedMetaApiToken: null,
        eaToken: null,
        account: null,
        positions: [],
        recentDeals: [],
        orders: [],
        lastHeartbeatAt: null,
        lastError: null,
        updatedAt: this.nowFn(),
      };
      this.states.set(userId, state);
    }
    return state;
  }

  private encryptSecret(userId: string, secret: string): EncryptedSecretBlob {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.runtimeKey, iv);
    cipher.setAAD(Buffer.from(`mt5:${userId}`, 'utf8'));
    const plain = Buffer.from(secret.trim(), 'utf8');
    try {
      const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
      const authTag = cipher.getAuthTag();
      return {
        iv,
        authTag,
        ciphertext,
        last4: computeLast4(secret),
      };
    } finally {
      plain.fill(0);
    }
  }

  private decryptSecret(userId: string, blob: EncryptedSecretBlob | null): string | null {
    if (!blob) return null;
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.runtimeKey, blob.iv);
      decipher.setAAD(Buffer.from(`mt5:${userId}`, 'utf8'));
      decipher.setAuthTag(blob.authTag);
      const plain = Buffer.concat([decipher.update(blob.ciphertext), decipher.final()]);
      try {
        return plain.toString('utf8');
      } finally {
        plain.fill(0);
      }
    } catch {
      return null;
    }
  }

  private buildPublicConfig(state: UserMt5State): Mt5ConfigPublic {
    return {
      mode: state.mode,
      enabled: state.enabled,
      autoDispatchScoutTrades: state.autoDispatchScoutTrades,
      demoOnlyLocked: true,
      symbolSuffix: state.symbolSuffix,
      symbolOverrides: { ...state.symbolOverrides },
      useRiskSizing: state.useRiskSizing,
      riskPercent: state.riskPercent,
      defaultLotSize: state.defaultLotSize,
      maxOpenPositions: state.maxOpenPositions,
      magicNumber: state.magicNumber,
      pollIntervalSec: state.pollIntervalSec,
      maxSlippagePoints: state.maxSlippagePoints,
      metaApiRegion: state.metaApiRegion,
      metaApiAccountId: state.metaApiAccountId,
      metaApiTokenConfigured: Boolean(state.encryptedMetaApiToken),
      metaApiTokenLast4: state.encryptedMetaApiToken?.last4 ?? null,
      eaTokenConfigured: Boolean(state.eaToken),
      eaTokenLast4: state.eaToken?.last4 ?? null,
      eaTokenIssuedAt: state.eaToken?.issuedAt ?? null,
      updatedAt: state.updatedAt,
    };
  }

  getStatus(userId: string): Mt5StatusResponse {
    const state = this.getOrCreateState(userId);
    const now = this.nowFn();
    return {
      ok: true,
      config: this.buildPublicConfig(state),
      connected: isMt5BridgeConnected({
        mode: state.mode,
        enabled: state.enabled,
        lastHeartbeatAt: state.lastHeartbeatAt,
        nowMs: now,
      }),
      lastHeartbeatAt: state.lastHeartbeatAt,
      account: state.account,
      positions: state.positions,
      recentDeals: state.recentDeals,
      orders: state.orders,
      lastError: state.lastError,
    };
  }

  issueEaToken(userId: string): { token: string; last4: string; issuedAt: number } {
    const state = this.getOrCreateState(userId);
    const rawToken = crypto.randomBytes(24).toString('hex');
    const issuedAt = this.nowFn();
    const last4 = rawToken.slice(-4);
    state.eaToken = {
      tokenHash: sha256Hex(rawToken),
      last4,
      issuedAt,
    };
    if (state.mode === 'NONE') {
      state.mode = 'EA_BRIDGE';
      state.enabled = true;
    }
    state.updatedAt = issuedAt;
    return { token: rawToken, last4, issuedAt };
  }

  revokeEaToken(userId: string): boolean {
    const state = this.getOrCreateState(userId);
    const had = Boolean(state.eaToken);
    state.eaToken = null;
    if (state.mode === 'EA_BRIDGE') {
      state.lastHeartbeatAt = null;
    }
    state.updatedAt = this.nowFn();
    return had;
  }

  resolveUserIdByEaToken(rawToken: string): string | null {
    const trimmed = String(rawToken || '').trim();
    if (trimmed.length < 16) return null;
    const candidateHash = sha256Hex(trimmed);
    for (const [userId, state] of this.states.entries()) {
      if (state.eaToken && safeHexEqual(candidateHash, state.eaToken.tokenHash)) {
        return userId;
      }
    }
    return null;
  }

  clearUser(userId: string): void {
    this.states.delete(userId);
  }

  async updateConfig(userId: string, input: Mt5ConfigUpdateInput): Promise<Mt5StatusResponse> {
    const state = this.getOrCreateState(userId);
    const nextMode = input.mode ?? state.mode;
    const nextRegion = input.metaApiRegion ?? state.metaApiRegion;
    const nextAccountId =
      input.metaApiAccountId !== undefined
        ? input.metaApiAccountId.trim()
        : state.metaApiAccountId;

    if (!ALLOWED_METAAPI_REGIONS.includes(nextRegion)) {
      throw new Mt5BridgeError(400, 'Invalid MetaApi region.');
    }

    if (nextAccountId && !METAAPI_ACCOUNT_ID_REGEX.test(nextAccountId)) {
      throw new Mt5BridgeError(
        400,
        'MetaApi Account ID must be 8–64 alphanumeric/hyphen characters.'
      );
    }

    const nextToken = input.clearMetaApiToken
      ? null
      : typeof input.metaApiToken === 'string' && input.metaApiToken.trim()
        ? input.metaApiToken.trim()
        : this.decryptSecret(userId, state.encryptedMetaApiToken);

    // If enabling MetaApi with credentials, verify connection + enforce DEMO-only lock BEFORE committing
    let verifiedAccount: Mt5AccountSnapshot | null = null;
    if (nextMode === 'METAAPI' && input.enabled !== false && nextAccountId && nextToken) {
      verifiedAccount = await this.fetchMetaApiAccountInfo(nextRegion, nextAccountId, nextToken);
      if (verifiedAccount.tradeMode !== 'DEMO') {
        throw new Mt5BridgeError(
          403,
          `Demo-only safety lock blocked this account (${verifiedAccount.tradeMode}). Connect an MT5 DEMO account for Scout test trades.`
        );
      }
    }

    state.mode = nextMode;
    if (typeof input.enabled === 'boolean') state.enabled = input.enabled;
    if (typeof input.autoDispatchScoutTrades === 'boolean') {
      state.autoDispatchScoutTrades = input.autoDispatchScoutTrades;
    }
    if (typeof input.symbolSuffix === 'string') {
      state.symbolSuffix = input.symbolSuffix.trim().slice(0, 16);
    }
    if (input.symbolOverrides && typeof input.symbolOverrides === 'object') {
      const cleaned: Record<string, string> = {};
      for (const [k, v] of Object.entries(input.symbolOverrides)) {
        const key = String(k || '').trim().toUpperCase().slice(0, 24);
        const val = String(v || '').trim().slice(0, 32);
        if (key && val) cleaned[key] = val;
      }
      state.symbolOverrides = cleaned;
    }
    if (typeof input.useRiskSizing === 'boolean') state.useRiskSizing = input.useRiskSizing;
    if (typeof input.riskPercent === 'number' && Number.isFinite(input.riskPercent)) {
      state.riskPercent = Math.min(10, Math.max(0.05, Number(input.riskPercent.toFixed(2))));
    }
    if (typeof input.defaultLotSize === 'number' && Number.isFinite(input.defaultLotSize)) {
      state.defaultLotSize = Math.min(50, Math.max(0.01, Number(input.defaultLotSize.toFixed(2))));
    }
    if (typeof input.maxOpenPositions === 'number' && Number.isInteger(input.maxOpenPositions)) {
      state.maxOpenPositions = Math.min(50, Math.max(1, input.maxOpenPositions));
    }
    if (typeof input.magicNumber === 'number' && Number.isInteger(input.magicNumber)) {
      state.magicNumber = Math.min(2_147_483_647, Math.max(1, input.magicNumber));
    }
    if (typeof input.pollIntervalSec === 'number' && Number.isInteger(input.pollIntervalSec)) {
      state.pollIntervalSec = Math.min(120, Math.max(2, input.pollIntervalSec));
    }
    if (typeof input.maxSlippagePoints === 'number' && Number.isInteger(input.maxSlippagePoints)) {
      state.maxSlippagePoints = Math.min(500, Math.max(1, input.maxSlippagePoints));
    }

    state.metaApiRegion = nextRegion;
    state.metaApiAccountId = nextAccountId;

    if (input.clearMetaApiToken) {
      state.encryptedMetaApiToken = null;
    } else if (typeof input.metaApiToken === 'string' && input.metaApiToken.trim()) {
      state.encryptedMetaApiToken = this.encryptSecret(userId, input.metaApiToken.trim());
    }

    if (verifiedAccount) {
      state.account = verifiedAccount;
      state.lastHeartbeatAt = this.nowFn();
      state.lastError = null;
    }

    if (state.mode === 'NONE') {
      state.enabled = false;
    }

    state.updatedAt = this.nowFn();
    return this.getStatus(userId);
  }

  private async metaApiRequest<T = any>(
    region: MetaApiRegion,
    accountId: string,
    token: string,
    apiPath: string,
    init?: RequestInit
  ): Promise<T> {
    const baseHost = METAAPI_REGION_HOSTS[region];
    if (!baseHost) {
      throw new Mt5BridgeError(400, 'Unsupported MetaApi region.');
    }
    if (!METAAPI_ACCOUNT_ID_REGEX.test(accountId)) {
      throw new Mt5BridgeError(400, 'Invalid MetaApi account ID format.');
    }
    const url = `${baseHost}/users/current/accounts/${encodeURIComponent(accountId)}${apiPath}`;
    let resp: Response;
    try {
      resp = await this.fetchImpl(url, {
        ...init,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'auth-token': token,
          ...(init?.headers || {}),
        },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err: any) {
      const msg = sanitizeSnippet(err?.message, 'MetaApi connection failed', 180);
      if (/abort|timeout/i.test(msg)) {
        throw new Mt5BridgeError(504, `MetaApi timed out (${region}). Verify account is deployed & connected.`);
      }
      throw new Mt5BridgeError(502, `Could not reach MetaApi (${region}): ${msg}`);
    }

    const contentType = resp.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    const body = isJson ? await resp.json().catch(() => null) : await resp.text().catch(() => '');

    if (!resp.ok) {
      const detail =
        (isJson && body && typeof body === 'object'
          ? body.message || body.error || body.stringCode
          : typeof body === 'string'
            ? body
            : '') || `HTTP ${resp.status}`;
      const cleanDetail = sanitizeSnippet(detail, `HTTP ${resp.status}`, 180);
      if (resp.status === 401 || resp.status === 403) {
        throw new Mt5BridgeError(resp.status, `MetaApi authentication rejected: ${cleanDetail}`);
      }
      if (resp.status === 404) {
        throw new Mt5BridgeError(
          404,
          `MetaApi account not found in region "${region}". Check Account ID and region.`
        );
      }
      if (resp.status === 429) {
        throw new Mt5BridgeError(429, `MetaApi rate limit hit: ${cleanDetail}`);
      }
      throw new Mt5BridgeError(502, `MetaApi error (${resp.status}): ${cleanDetail}`);
    }

    return body as T;
  }

  private async fetchMetaApiAccountInfo(
    region: MetaApiRegion,
    accountId: string,
    token: string
  ): Promise<Mt5AccountSnapshot> {
    const info = await this.metaApiRequest<any>(
      region,
      accountId,
      token,
      '/account-information?refreshTerminalState=true'
    );
    const now = this.nowFn();
    return {
      login: String(info?.login ?? ''),
      broker: String(info?.broker ?? ''),
      server: String(info?.server ?? ''),
      currency: String(info?.currency ?? 'USD'),
      tradeMode: mapMetaApiTradeMode(info?.type),
      balance: Number.isFinite(Number(info?.balance)) ? Number(info.balance) : 0,
      equity: Number.isFinite(Number(info?.equity)) ? Number(info.equity) : 0,
      margin: Number.isFinite(Number(info?.margin)) ? Number(info.margin) : 0,
      freeMargin: Number.isFinite(Number(info?.freeMargin)) ? Number(info.freeMargin) : 0,
      leverage: Number.isFinite(Number(info?.leverage)) ? Number(info.leverage) : 0,
      tradeAllowed: Boolean(info?.tradeAllowed),
      updatedAt: now,
    };
  }

  async testConnection(userId: string): Promise<{
    ok: boolean;
    message: string;
    status: Mt5StatusResponse;
  }> {
    const state = this.getOrCreateState(userId);
    if (state.mode === 'NONE') {
      throw new Mt5BridgeError(400, 'Choose EA Bridge or MetaApi Cloud first.');
    }

    if (state.mode === 'EA_BRIDGE') {
      const now = this.nowFn();
      const connected = isMt5BridgeConnected({
        mode: 'EA_BRIDGE',
        enabled: state.enabled,
        lastHeartbeatAt: state.lastHeartbeatAt,
        nowMs: now,
      });
      if (!state.eaToken) {
        return {
          ok: false,
          message: 'Generate an EA Bridge token, paste it into ODIN_Scout_Bridge.mq5 on MT5, and enable WebRequest.',
          status: this.getStatus(userId),
        };
      }
      if (!connected) {
        return {
          ok: false,
          message: state.lastHeartbeatAt
            ? 'EA heartbeat is stale (>45s). Make sure MT5 is open with AutoTrading/Algo Trading enabled.'
            : 'Waiting for first heartbeat from ODIN_Scout_Bridge.mq5 in your MT5 terminal.',
          status: this.getStatus(userId),
        };
      }
      return {
        ok: true,
        message: `Connected to MT5 DEMO #${state.account?.login || '—'} (${state.account?.server || 'EA Bridge'}).`,
        status: this.getStatus(userId),
      };
    }

    // METAAPI mode
    const token = this.decryptSecret(userId, state.encryptedMetaApiToken);
    if (!state.metaApiAccountId || !token) {
      throw new Mt5BridgeError(400, 'MetaApi Account ID and Auth Token are required.');
    }
    const account = await this.fetchMetaApiAccountInfo(
      state.metaApiRegion,
      state.metaApiAccountId,
      token
    );
    if (account.tradeMode !== 'DEMO') {
      state.lastError = `Demo-only lock blocked ${account.tradeMode} account.`;
      throw new Mt5BridgeError(
        403,
        `Demo-only safety lock blocked this account (${account.tradeMode}). Only MT5 DEMO accounts are allowed.`
      );
    }
    state.account = account;
    state.lastHeartbeatAt = this.nowFn();
    state.lastError = null;
    state.updatedAt = this.nowFn();
    return {
      ok: true,
      message: `Connected to MT5 DEMO #${account.login} (${account.broker} · ${account.server}) — $${account.balance.toLocaleString()} ${account.currency}.`,
      status: this.getStatus(userId),
    };
  }

  async syncState(userId: string): Promise<Mt5StatusResponse> {
    const state = this.getOrCreateState(userId);
    if (state.mode !== 'METAAPI' || !state.enabled) {
      return this.getStatus(userId);
    }

    const token = this.decryptSecret(userId, state.encryptedMetaApiToken);
    if (!state.metaApiAccountId || !token) {
      throw new Mt5BridgeError(400, 'MetaApi Account ID and Auth Token are required to sync.');
    }

    const account = await this.fetchMetaApiAccountInfo(
      state.metaApiRegion,
      state.metaApiAccountId,
      token
    );
    if (account.tradeMode !== 'DEMO') {
      state.lastError = `Demo-only lock blocked ${account.tradeMode} account.`;
      throw new Mt5BridgeError(403, `Demo-only safety lock blocked non-demo account (${account.tradeMode}).`);
    }

    const now = this.nowFn();
    const rawPositions = await this.metaApiRequest<any[]>(
      state.metaApiRegion,
      state.metaApiAccountId,
      token,
      '/positions'
    ).catch(() => []);

    const endIso = encodeURIComponent(new Date(now + 60_000).toISOString());
    const startIso = encodeURIComponent(new Date(now - 7 * 24 * 3600_000).toISOString());
    const rawDeals = await this.metaApiRequest<any[]>(
      state.metaApiRegion,
      state.metaApiAccountId,
      token,
      `/history-deals/time/${startIso}/${endIso}`
    ).catch(() => []);

    state.account = account;
    state.positions = Array.isArray(rawPositions)
      ? rawPositions.map((p: any) => ({
          positionId: String(p?.id ?? ''),
          ticket: String(p?.id ?? ''),
          symbol: String(p?.symbol ?? ''),
          direction: String(p?.type || '').includes('SELL') ? 'SELL' : 'BUY',
          volume: Number(p?.volume) || 0,
          openPrice: Number(p?.openPrice) || 0,
          currentPrice: Number(p?.currentPrice) || 0,
          stopLoss: Number(p?.stopLoss) || 0,
          takeProfit: Number(p?.takeProfit) || 0,
          profit: Number(p?.profit) || 0,
          swap: Number(p?.swap) || 0,
          commission: Number(p?.commission) || 0,
          comment: String(p?.comment ?? ''),
          magic: typeof p?.magic === 'number' ? p.magic : undefined,
          openTime: String(p?.time ?? ''),
        }))
      : [];

    state.recentDeals = Array.isArray(rawDeals)
      ? rawDeals
          .filter((d: any) => String(d?.entryType || '').toUpperCase().includes('OUT'))
          .slice(-MAX_DEALS_PER_USER)
          .reverse()
          .map((d: any) => ({
            dealId: String(d?.id ?? ''),
            positionId: String(d?.positionId ?? ''),
            orderId: d?.orderId ? String(d.orderId) : undefined,
            symbol: String(d?.symbol ?? ''),
            direction: String(d?.type || '').includes('SELL') ? 'BUY' : 'SELL',
            volume: Number(d?.volume) || 0,
            closePrice: Number(d?.price) || 0,
            profit: Number(d?.profit) || 0,
            swap: Number(d?.swap) || 0,
            commission: Number(d?.commission) || 0,
            comment: String(d?.comment ?? ''),
            closeTime: String(d?.time ?? ''),
          }))
      : [];

    // Reconcile executed orders against closed deals
    for (const order of state.orders) {
      if (order.status === 'EXECUTED' || order.status === 'DISPATCHED') {
        const closed = state.recentDeals.find(
          (d) =>
            (order.positionId && d.positionId === order.positionId) ||
            (order.orderId && d.orderId === order.orderId) ||
            (order.comment && d.comment === order.comment)
        );
        if (closed) {
          order.status = 'CLOSED';
          order.updatedAt = now;
        }
      }
    }

    state.lastHeartbeatAt = now;
    state.lastError = null;
    state.updatedAt = now;
    return this.getStatus(userId);
  }

  async submitOrder(userId: string, input: Mt5OrderSubmitInput): Promise<{
    duplicate: boolean;
    order: Mt5OrderRecord;
    status: Mt5StatusResponse;
  }> {
    const state = this.getOrCreateState(userId);
    if (!state.enabled || state.mode === 'NONE') {
      throw new Mt5BridgeError(400, 'MT5 Demo bridge is not connected or disabled.');
    }

    const existing = state.orders.find(
      (o) =>
        o.tradeId === input.tradeId &&
        o.status !== 'FAILED' &&
        o.status !== 'CANCELLED'
    );
    if (existing) {
      return { duplicate: true, order: existing, status: this.getStatus(userId) };
    }

    const geomCheck = validateMt5OrderGeometry({
      direction: input.direction,
      entryPrice: input.entryPrice,
      stopLossPrice: input.stopLossPrice,
      takeProfitPrice: input.takeProfitPrice,
    });
    if (!geomCheck.ok) {
      throw new Mt5BridgeError(400, geomCheck.error || 'Invalid order price geometry.');
    }

    const activeCount =
      state.positions.length +
      state.orders.filter((o) => o.status === 'QUEUED' || o.status === 'DISPATCHED').length;
    if (activeCount >= state.maxOpenPositions) {
      throw new Mt5BridgeError(
        409,
        `MT5 max open positions limit reached (${state.maxOpenPositions}).`
      );
    }

    const symbol = normalizeMt5Symbol(input.pair, state.symbolSuffix, state.symbolOverrides);
    if (!symbol) {
      throw new Mt5BridgeError(400, 'Could not resolve a valid MT5 symbol.');
    }

    const balance =
      state.account?.balance && state.account.balance > 0
        ? state.account.balance
        : input.accountBalance || 10_000;
    const riskPct =
      typeof input.riskPercent === 'number' && input.riskPercent > 0
        ? input.riskPercent
        : state.riskPercent;

    const volume =
      typeof input.volume === 'number' && Number.isFinite(input.volume) && input.volume > 0
        ? Number(Math.max(0.01, Math.min(50, input.volume)).toFixed(2))
        : state.useRiskSizing
          ? calculateMt5LotSize({
              pair: input.pair,
              accountBalance: balance,
              riskPercent: riskPct,
              entryPrice: input.entryPrice,
              stopLossPrice: input.stopLossPrice,
            })
          : state.defaultLotSize;

    const now = this.nowFn();
    const comment = (input.comment || buildMt5TradeComment(input.tradeId)).slice(0, 31);
    const orderRecord: Mt5OrderRecord = {
      id: `mt5ord-${now.toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
      tradeId: input.tradeId,
      pair: input.pair,
      symbol,
      direction: input.direction,
      volume,
      entryPrice: input.entryPrice,
      stopLoss: input.stopLossPrice,
      takeProfit: input.takeProfitPrice,
      comment,
      magicNumber: state.magicNumber,
      status: 'QUEUED',
      mode: state.mode,
      createdAt: now,
      updatedAt: now,
    };

    if (state.mode === 'EA_BRIDGE') {
      state.orders = [orderRecord, ...state.orders].slice(0, MAX_ORDERS_PER_USER);
      state.updatedAt = now;
      return { duplicate: false, order: orderRecord, status: this.getStatus(userId) };
    }

    // METAAPI direct execution
    const token = this.decryptSecret(userId, state.encryptedMetaApiToken);
    if (!state.metaApiAccountId || !token) {
      throw new Mt5BridgeError(400, 'MetaApi credentials are missing. Reconnect in Scout Lab.');
    }

    // Always re-verify demo mode before executing a trade
    const accountInfo = await this.fetchMetaApiAccountInfo(
      state.metaApiRegion,
      state.metaApiAccountId,
      token
    );
    state.account = accountInfo;
    if (accountInfo.tradeMode !== 'DEMO') {
      orderRecord.status = 'FAILED';
      orderRecord.error = `Demo-only safety lock blocked ${accountInfo.tradeMode} account.`;
      state.orders = [orderRecord, ...state.orders].slice(0, MAX_ORDERS_PER_USER);
      state.lastError = orderRecord.error;
      throw new Mt5BridgeError(403, orderRecord.error);
    }

    const actionType = input.direction === 'BUY' ? 'ORDER_TYPE_BUY' : 'ORDER_TYPE_SELL';
    try {
      const execResult = await this.metaApiRequest<any>(
        state.metaApiRegion,
        state.metaApiAccountId,
        token,
        '/trade',
        {
          method: 'POST',
          body: JSON.stringify({
            actionType,
            symbol,
            volume,
            stopLoss: input.stopLossPrice,
            takeProfit: input.takeProfitPrice,
            stopLossUnits: 'ABSOLUTE_PRICE',
            takeProfitUnits: 'ABSOLUTE_PRICE',
            comment,
          }),
        }
      );

      const retCode = String(execResult?.stringCode || '');
      const ok =
        execResult?.numericCode === 10009 ||
        execResult?.numericCode === 10008 ||
        retCode === 'TRADE_RETCODE_DONE' ||
        retCode === 'TRADE_RETCODE_PLACED';

      if (ok) {
        orderRecord.status = 'EXECUTED';
        orderRecord.orderId = execResult?.orderId ? String(execResult.orderId) : undefined;
        orderRecord.positionId = execResult?.positionId
          ? String(execResult.positionId)
          : orderRecord.orderId;
        orderRecord.ticket = orderRecord.positionId || orderRecord.orderId;
        state.lastError = null;
      } else {
        orderRecord.status = 'FAILED';
        orderRecord.error = sanitizeSnippet(
          execResult?.message || retCode || 'Order rejected by broker',
          'Order rejected by broker',
          180
        );
        state.lastError = orderRecord.error;
      }
      orderRecord.updatedAt = this.nowFn();
      state.lastHeartbeatAt = this.nowFn();
    } catch (err: any) {
      orderRecord.status = 'FAILED';
      orderRecord.error = sanitizeSnippet(err?.message, 'MetaApi order execution failed', 180);
      orderRecord.updatedAt = this.nowFn();
      state.lastError = orderRecord.error;
    }

    state.orders = [orderRecord, ...state.orders].slice(0, MAX_ORDERS_PER_USER);
    state.updatedAt = this.nowFn();
    return { duplicate: false, order: orderRecord, status: this.getStatus(userId) };
  }

  cancelOrder(userId: string, tradeId: string): { cancelled: boolean; status: Mt5StatusResponse } {
    const state = this.getOrCreateState(userId);
    const target = state.orders.find(
      (o) => o.tradeId === tradeId && o.status === 'QUEUED'
    );
    if (!target) {
      return { cancelled: false, status: this.getStatus(userId) };
    }
    target.status = 'CANCELLED';
    target.updatedAt = this.nowFn();
    state.updatedAt = this.nowFn();
    return { cancelled: true, status: this.getStatus(userId) };
  }

  pollOrdersForEa(userId: string, tradeModeHeader?: string): {
    orders: Array<{
      id: string;
      tradeId: string;
      symbol: string;
      direction: 'BUY' | 'SELL';
      volume: number;
      stopLoss: number;
      takeProfit: number;
      comment: string;
      magicNumber: number;
    }>;
  } {
    const modeHeader = String(tradeModeHeader || 'DEMO').trim().toUpperCase();
    if (modeHeader && modeHeader !== 'DEMO') {
      throw new Mt5BridgeError(
        403,
        `Demo-only safety lock rejected non-DEMO MT5 terminal (${modeHeader}).`
      );
    }

    const state = this.getOrCreateState(userId);
    const now = this.nowFn();
    state.lastHeartbeatAt = now;

    if (!state.enabled || state.mode !== 'EA_BRIDGE') {
      return { orders: [] };
    }

    const pending = state.orders.filter((o) => o.status === 'QUEUED').slice(-10);
    for (const order of pending) {
      order.status = 'DISPATCHED';
      order.updatedAt = now;
    }

    return {
      orders: pending.map((o) => ({
        id: o.id,
        tradeId: o.tradeId,
        symbol: o.symbol,
        direction: o.direction,
        volume: o.volume,
        stopLoss: o.stopLoss,
        takeProfit: o.takeProfit,
        comment: o.comment,
        magicNumber: o.magicNumber,
      })),
    };
  }

  applyEaReport(userId: string, report: EaReportInput): Mt5StatusResponse {
    const state = this.getOrCreateState(userId);
    const now = this.nowFn();

    if (report.account) {
      const mode = mapMetaApiTradeMode(report.account.tradeMode);
      if (mode !== 'DEMO') {
        state.lastError = `Demo-only lock blocked ${mode} MT5 terminal.`;
        throw new Mt5BridgeError(
          403,
          `Demo-only safety lock rejected non-DEMO MT5 account (${mode}).`
        );
      }
      state.account = {
        login: String(report.account.login ?? ''),
        broker: sanitizeSnippet(report.account.broker, '', 100),
        server: sanitizeSnippet(report.account.server, '', 100),
        currency: sanitizeSnippet(report.account.currency, 'USD', 12),
        tradeMode: mode,
        balance: Number.isFinite(Number(report.account.balance)) ? Number(report.account.balance) : 0,
        equity: Number.isFinite(Number(report.account.equity)) ? Number(report.account.equity) : 0,
        margin: Number.isFinite(Number(report.account.margin)) ? Number(report.account.margin) : 0,
        freeMargin: Number.isFinite(Number(report.account.freeMargin)) ? Number(report.account.freeMargin) : 0,
        leverage: Number.isFinite(Number(report.account.leverage)) ? Number(report.account.leverage) : 0,
        tradeAllowed: Boolean(report.account.tradeAllowed),
        updatedAt: now,
      };
    }

    if (Array.isArray(report.positions)) {
      state.positions = report.positions.slice(0, 100).map((p) => ({
        positionId: String(p.positionId ?? ''),
        ticket: String(p.ticket ?? ''),
        symbol: sanitizeSnippet(p.symbol, '', 32),
        direction: String(p.direction || '').toUpperCase() === 'SELL' ? 'SELL' : 'BUY',
        volume: Number.isFinite(Number(p.volume)) ? Number(p.volume) : 0,
        openPrice: Number.isFinite(Number(p.openPrice)) ? Number(p.openPrice) : 0,
        currentPrice: Number.isFinite(Number(p.currentPrice)) ? Number(p.currentPrice) : 0,
        stopLoss: Number.isFinite(Number(p.stopLoss)) ? Number(p.stopLoss) : 0,
        takeProfit: Number.isFinite(Number(p.takeProfit)) ? Number(p.takeProfit) : 0,
        profit: Number.isFinite(Number(p.profit)) ? Number(p.profit) : 0,
        swap: Number.isFinite(Number(p.swap)) ? Number(p.swap) : 0,
        commission: Number.isFinite(Number(p.commission)) ? Number(p.commission) : 0,
        comment: sanitizeSnippet(p.comment, '', 64),
        magic: typeof p.magic === 'number' && Number.isFinite(p.magic) ? p.magic : undefined,
        openTime: sanitizeSnippet(p.openTime, '', 48),
      }));
    }

    if (Array.isArray(report.deals)) {
      state.recentDeals = report.deals.slice(0, MAX_DEALS_PER_USER).map((d) => ({
        dealId: String(d.dealId ?? ''),
        positionId: String(d.positionId ?? ''),
        orderId: d.orderId ? String(d.orderId) : undefined,
        symbol: sanitizeSnippet(d.symbol, '', 32),
        direction: String(d.direction || '').toUpperCase() === 'SELL' ? 'SELL' : 'BUY',
        volume: Number.isFinite(Number(d.volume)) ? Number(d.volume) : 0,
        openPrice: Number.isFinite(Number(d.openPrice)) ? Number(d.openPrice) : undefined,
        closePrice: Number.isFinite(Number(d.closePrice)) ? Number(d.closePrice) : 0,
        profit: Number.isFinite(Number(d.profit)) ? Number(d.profit) : 0,
        swap: Number.isFinite(Number(d.swap)) ? Number(d.swap) : 0,
        commission: Number.isFinite(Number(d.commission)) ? Number(d.commission) : 0,
        comment: sanitizeSnippet(d.comment, '', 64),
        closeTime: sanitizeSnippet(d.closeTime, '', 48),
      }));
    }

    if (Array.isArray(report.receipts)) {
      for (const r of report.receipts) {
        const order = state.orders.find(
          (o) => (r.id && o.id === r.id) || (r.tradeId && o.tradeId === r.tradeId)
        );
        if (!order) continue;
        const st = String(r.status || '').toUpperCase();
        if (st === 'EXECUTED') {
          order.status = 'EXECUTED';
          if (r.orderId) order.orderId = String(r.orderId);
          if (r.ticket) order.ticket = String(r.ticket);
          if (r.positionId) order.positionId = String(r.positionId);
          if (typeof r.executedPrice === 'number' && Number.isFinite(r.executedPrice)) {
            order.executedPrice = r.executedPrice;
          }
          order.error = r.error ? sanitizeSnippet(r.error, '', 180) : undefined;
        } else if (st === 'FAILED') {
          order.status = 'FAILED';
          order.error = sanitizeSnippet(r.error, 'Execution failed on MT5 terminal', 180);
          state.lastError = order.error;
        }
        order.updatedAt = now;
      }
    }

    // Mark executed orders as CLOSED when matching closed deal appears
    for (const order of state.orders) {
      if (order.status === 'EXECUTED' || order.status === 'DISPATCHED') {
        const closed = state.recentDeals.find(
          (d) =>
            (order.positionId && d.positionId === order.positionId) ||
            (order.orderId && d.orderId === order.orderId) ||
            (order.comment && d.comment === order.comment)
        );
        if (closed) {
          order.status = 'CLOSED';
          order.updatedAt = now;
        }
      }
    }

    state.lastHeartbeatAt = now;
    if (!report.receipts?.some((r) => String(r.status || '').toUpperCase() === 'FAILED')) {
      state.lastError = null;
    }
    state.updatedAt = now;
    return this.getStatus(userId);
  }
}
