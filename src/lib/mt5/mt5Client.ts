import { getAuthHeadersAsync } from '../aiClient';
import { resolveBackendApiUrl, isMissingBackendResponse } from '../marketData/clientMarketRouter';
import type {
  MetaApiRegion,
  Mt5ConnectionMode,
  Mt5OrderRecord,
  Mt5OrderSubmitInput,
  Mt5StatusResponse,
} from '../../types/mt5';

export interface Mt5ApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  backendMissing?: boolean;
  statusCode?: number;
}

async function mt5Fetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<Mt5ApiResult<T>> {
  const url = resolveBackendApiUrl(path);
  let authHeaders: Record<string, string> = {};
  try {
    authHeaders = await getAuthHeadersAsync();
  } catch {
    authHeaders = {};
  }

  let resp: Response;
  try {
    resp = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...authHeaders,
        ...(init.headers || {}),
      },
    });
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Unable to reach ODIN server for MT5 bridge.',
    };
  }

  const contentType = resp.headers.get('content-type') || '';
  const body = contentType.includes('application/json')
    ? await resp.json().catch(() => null)
    : null;

  if (isMissingBackendResponse(resp, body)) {
    return {
      ok: false,
      backendMissing: true,
      statusCode: resp.status,
      error:
        'MT5 Demo Bridge requires the ODIN Node.js server backend (not available on static-only hosting).',
    };
  }

  if (!resp.ok) {
    return {
      ok: false,
      statusCode: resp.status,
      error:
        (body && typeof body === 'object' && (body.error || body.message)) ||
        `MT5 request failed (HTTP ${resp.status}).`,
    };
  }

  return {
    ok: true,
    statusCode: resp.status,
    data: body as T,
  };
}

export async function fetchMt5Status(): Promise<Mt5ApiResult<Mt5StatusResponse>> {
  return mt5Fetch<Mt5StatusResponse>('/api/mt5/status', { method: 'GET' });
}

export interface SaveMt5ConfigPayload {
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

export async function saveMt5Config(
  payload: SaveMt5ConfigPayload
): Promise<Mt5ApiResult<Mt5StatusResponse>> {
  return mt5Fetch<Mt5StatusResponse>('/api/mt5/config', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function disconnectMt5(): Promise<Mt5ApiResult<Mt5StatusResponse>> {
  return mt5Fetch<Mt5StatusResponse>('/api/mt5/config', { method: 'DELETE' });
}

export async function testMt5Connection(): Promise<
  Mt5ApiResult<{ ok: boolean; message: string; status: Mt5StatusResponse }>
> {
  return mt5Fetch<{ ok: boolean; message: string; status: Mt5StatusResponse }>(
    '/api/mt5/test',
    { method: 'POST' }
  );
}

export async function issueMt5EaToken(): Promise<
  Mt5ApiResult<{
    ok: boolean;
    token: string;
    last4: string;
    issuedAt: number;
    status: Mt5StatusResponse;
  }>
> {
  return mt5Fetch('/api/mt5/token', { method: 'POST' });
}

export async function revokeMt5EaToken(): Promise<
  Mt5ApiResult<{ ok: boolean; revoked: boolean; status: Mt5StatusResponse }>
> {
  return mt5Fetch('/api/mt5/token', { method: 'DELETE' });
}

export async function syncMt5Now(): Promise<Mt5ApiResult<Mt5StatusResponse>> {
  return mt5Fetch<Mt5StatusResponse>('/api/mt5/sync', { method: 'POST' });
}

export async function submitMt5Order(
  payload: Mt5OrderSubmitInput
): Promise<
  Mt5ApiResult<{
    ok: boolean;
    duplicate: boolean;
    order: Mt5OrderRecord;
    status: Mt5StatusResponse;
  }>
> {
  return mt5Fetch('/api/mt5/orders', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function cancelMt5Order(
  tradeId: string
): Promise<Mt5ApiResult<{ ok: boolean; cancelled: boolean; status: Mt5StatusResponse }>> {
  return mt5Fetch(`/api/mt5/orders/${encodeURIComponent(tradeId)}`, {
    method: 'DELETE',
  });
}
