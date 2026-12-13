import crypto from 'node:crypto';
import type { PriceAlert, WebhookExecutionLog } from '../../types/charting';
import { safeFetch, SafeFetchError, sanitizeSnippet } from './safeFetch.js';

const PERMANENT_SSRF_ERRORS = new Set([
  'INVALID_URL',
  'PROTOCOL_BLOCKED',
  'CREDENTIALS_BLOCKED',
  'PORT_BLOCKED',
  'SSRF_BLOCKED',
]);

/**
 * Signs a serialized webhook JSON body with HMAC-SHA256.
 */
export function signWebhookPayload(rawBody: string, secret: string): string {
  const key = (secret || '').trim();
  if (!key) {
    throw new Error('Webhook signing secret is required. Configure a webhook secret in Settings → Integrations.');
  }
  const digest = crypto.createHmac('sha256', key).update(rawBody).digest('hex');
  return `sha256=${digest}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function deliverSignedWebhook(params: {
  url: string;
  alertId: string;
  symbol: string;
  price: number;
  payload: Record<string, any>;
  secretToken?: string;
  retryCount?: number;
  fetchFn?: typeof fetch;
  lookupFn?: (hostname: string) => Promise<string[]>;
  isCloudMode?: boolean;
  overallDeadlineMs?: number;
  attemptTimeoutMs?: number;
  retryBaseDelayMs?: number;
}): Promise<WebhookExecutionLog & { blockedBySecurityPolicy?: boolean }> {
  const secretToken = (params.secretToken || '').trim();
  if (!secretToken) {
    return {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      alertId: params.alertId,
      symbol: params.symbol,
      price: params.price,
      timestamp: Date.now(),
      url: params.url,
      payload: params.payload,
      status: 'FAILED',
      responseSnippet: 'Webhook signing secret is required. Save or rotate a secret in Settings → Integrations.',
      signature: '',
      attempts: 0,
      blockedBySecurityPolicy: true,
    };
  }

  // Hard cap of 3 retries (max 4 total attempts)
  const maxRetries = Math.max(0, Math.min(3, params.retryCount ?? 3));
  const overallDeadlineMs = params.overallDeadlineMs ?? 15_000;
  const attemptTimeoutMs = params.attemptTimeoutMs ?? 5_000;
  const baseDelayMs = params.retryBaseDelayMs ?? 200;
  const startedAt = Date.now();
  const deadlineAt = startedAt + overallDeadlineMs;

  const rawBody = JSON.stringify(params.payload);
  const signature = signWebhookPayload(rawBody, secretToken);

  let attempts = 0;
  let lastStatusCode: number | undefined;
  let lastSnippet = '';
  let blockedBySecurityPolicy = false;

  for (let i = 0; i <= maxRetries; i++) {
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs <= 0) {
      if (!lastSnippet) lastSnippet = 'Webhook delivery exceeded overall deadline';
      break;
    }

    attempts++;
    try {
      const response = await safeFetch(
        params.url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-ODIN-Signature': signature,
          },
          body: rawBody,
        },
        {
          timeoutMs: Math.min(attemptTimeoutMs, remainingMs),
          maxBytes: 1024 * 1024, // 1 MB max upstream webhook response
          maxRedirects: 3,
          allowedPorts: [443],
          allowHttpLoopback: false,
          isCloudMode: params.isCloudMode,
          fetchImpl: params.fetchFn,
          lookupFn: params.lookupFn,
        }
      );

      lastStatusCode = response.status;
      const rawText = await response.text().catch(() => '');
      // Never return unredacted or long upstream bodies beyond status + capped sanitized snippet
      lastSnippet = sanitizeSnippet(
        rawText,
        response.ok ? 'OK' : `HTTP ${response.status}`,
        120
      );

      if (response.ok) {
        return {
          id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          alertId: params.alertId,
          symbol: params.symbol,
          price: params.price,
          timestamp: Date.now(),
          url: params.url,
          payload: params.payload,
          status: 'SUCCESS',
          statusCode: response.status,
          responseSnippet: lastSnippet,
          signature,
          attempts,
        };
      }
    } catch (err: any) {
      if (err instanceof SafeFetchError && PERMANENT_SSRF_ERRORS.has(err.code)) {
        blockedBySecurityPolicy = true;
        lastStatusCode = undefined;
        lastSnippet = sanitizeSnippet(err.message, 'Blocked outbound webhook target', 120);
        break;
      }
      lastSnippet = sanitizeSnippet(err?.message, 'Network delivery failure', 120);
    }

    if (i < maxRetries) {
      const remainingAfterAttempt = deadlineAt - Date.now();
      if (remainingAfterAttempt <= 0) {
        break;
      }
      const exp = baseDelayMs * Math.pow(2, i);
      const jitter = Math.floor(Math.random() * Math.max(1, Math.floor(exp * 0.35)));
      const delayMs = Math.min(remainingAfterAttempt, exp + jitter);
      if (delayMs > 0) {
        await sleep(delayMs);
      }
    }
  }

  return {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    alertId: params.alertId,
    symbol: params.symbol,
    price: params.price,
    timestamp: Date.now(),
    url: params.url,
    payload: params.payload,
    status: 'FAILED',
    statusCode: lastStatusCode,
    responseSnippet: lastSnippet || 'Webhook delivery failed after retries',
    signature,
    attempts,
    ...(blockedBySecurityPolicy ? { blockedBySecurityPolicy: true } : {}),
  };
}

export function buildAlertWebhookPayload(alert: PriceAlert, price: number): Record<string, any> {
  return {
    event: 'PRICE_ALERT',
    alertId: alert.id,
    symbol: alert.symbol,
    condition: alert.condition,
    targetPrice: alert.targetPrice,
    price,
    message: alert.message,
    timestamp: new Date().toISOString(),
  };
}
