import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  KEY_FAILOVER_HEADER,
  encodeKeyFailoverHeader,
  isRateLimitOrQuotaError,
  notifyFailoverFromResponse,
  parseKeyFailoverHeader,
  subscribeKeyFailover,
  type KeyFailoverEvent,
} from '../keyFailover';
import { getAiHeaders, getMarketHeaders, setServerVaultEnabled } from '../aiClient';
import { stripSecretsFromSettings, dbRecordToSettings } from '../tradeMappers';
import { requestMarketCandles, requestMarketQuotes } from '../marketData/clientMarketRouter';
import { DEFAULT_USER_SETTINGS, type UserSettings } from '../../types/trade';

describe('Backup API Keys & Smart Rate-Limit Failover', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setServerVaultEnabled(false);
  });

  afterEach(() => {
    setServerVaultEnabled(false);
    vi.unstubAllGlobals();
  });

  it('identifies HTTP 429 and quota/rate-limit errors without matching unrelated failures', () => {
    expect(isRateLimitOrQuotaError(429, 'Too many requests')).toBe(true);
    expect(isRateLimitOrQuotaError(200, 'You have run out of API credits for the current minute')).toBe(true);
    expect(isRateLimitOrQuotaError(403, 'RESOURCE_EXHAUSTED: Quota exceeded')).toBe(true);
    expect(isRateLimitOrQuotaError(400, 'rate limit exceeded')).toBe(true);
    expect(isRateLimitOrQuotaError(401, 'Invalid API key')).toBe(false);
    expect(isRateLimitOrQuotaError(404, 'Symbol not found')).toBe(false);
  });

  it('encodes, parses, and dispatches failover header events cleanly', () => {
    const events: KeyFailoverEvent[] = [];
    const unsubscribe = subscribeKeyFailover((ev) => events.push(ev));

    const headerValue = encodeKeyFailoverHeader({
      kind: 'MARKET',
      provider: 'TWELVEDATA',
      reason: 'API credits exhausted',
    });
    const parsed = parseKeyFailoverHeader(headerValue);
    expect(parsed).toMatchObject({
      kind: 'MARKET',
      provider: 'TWELVEDATA',
      reason: 'API credits exhausted',
    });

    const mockResponse = new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { [KEY_FAILOVER_HEADER]: headerValue },
    });
    const emitted = notifyFailoverFromResponse(mockResponse, 'MARKET', 'TWELVEDATA', '/api/market/quotes');
    expect(emitted).toBe(true);
    expect(events).toHaveLength(1);
    expect(events[0].provider).toBe('TWELVEDATA');
    expect(events[0].kind).toBe('MARKET');

    unsubscribe();
  });

  it('emits backup key headers in aiClient only when distinct and server vault is inactive', () => {
    const settings: UserSettings = {
      ...DEFAULT_USER_SETTINGS,
      aiConfig: {
        provider: 'GROQ',
        apiKey: 'gsk_primary_1234',
        backupApiKey: 'gsk_backup_5678',
        model: 'llama-3.3-70b-versatile',
        baseUrl: '',
      },
      marketDataConfig: {
        provider: 'TWELVEDATA',
        apiKey: 'td_primary_1111',
        backupApiKey: 'td_backup_2222',
        oandaAccountId: '',
        oandaEnv: 'practice',
      },
    };

    const aiHeaders = getAiHeaders(settings);
    expect(aiHeaders['x-ai-api-key']).toBe('gsk_primary_1234');
    expect(aiHeaders['x-ai-backup-api-key']).toBe('gsk_backup_5678');

    setServerVaultEnabled(true);
    const aiOmitted = getAiHeaders(settings, 'jwt-token');
    expect(aiOmitted['x-ai-api-key']).toBe('');
    expect(aiOmitted['x-ai-backup-api-key']).toBeUndefined();
    setServerVaultEnabled(false);

    const marketHeaders = getMarketHeaders(settings);
    expect(marketHeaders['x-market-api-key']).toBe('td_primary_1111');
    expect(marketHeaders['x-market-backup-api-key']).toBe('td_backup_2222');

    // Identical backup key should not emit redundant backup header
    const sameBackup = getMarketHeaders({
      ...settings,
      marketDataConfig: {
        ...settings.marketDataConfig!,
        backupApiKey: 'td_primary_1111',
      },
    });
    expect(sameBackup['x-market-backup-api-key']).toBeUndefined();
  });

  it('strips backupApiKey on both serialization and cloud row decoding', () => {
    const raw: UserSettings = {
      ...DEFAULT_USER_SETTINGS,
      aiConfig: {
        provider: 'OPENAI',
        apiKey: 'sk-primary',
        backupApiKey: 'sk-backup',
        model: 'gpt-4o',
        baseUrl: '',
      },
      marketDataConfig: {
        provider: 'TWELVEDATA',
        apiKey: 'td-primary',
        backupApiKey: 'td-backup',
        oandaAccountId: '',
        oandaEnv: 'practice',
      },
    };

    const stripped = stripSecretsFromSettings(raw);
    expect(stripped.aiConfig.apiKey).toBe('');
    expect(stripped.aiConfig.backupApiKey).toBe('');
    expect(stripped.marketDataConfig?.apiKey).toBe('');
    expect(stripped.marketDataConfig?.backupApiKey).toBe('');

    const decoded = dbRecordToSettings({
      user_id: 'u-1',
      ai_config: { provider: 'OPENAI', apiKey: 'leaked', backupApiKey: 'leaked-backup', model: 'gpt-4o' },
      preferences_meta: {
        marketDataConfig: { provider: 'TWELVEDATA', apiKey: 'leaked-td', backupApiKey: 'leaked-td-backup' },
      },
    } as any);
    expect(decoded.aiConfig.apiKey).toBe('');
    expect(decoded.aiConfig.backupApiKey).toBe('');
    expect(decoded.marketDataConfig?.apiKey).toBe('');
    expect(decoded.marketDataConfig?.backupApiKey).toBe('');
  });

  it('switches TwelveData direct candle requests to backup key on rate limit and notifies listeners', async () => {
    const events: KeyFailoverEvent[] = [];
    const unsubscribe = subscribeKeyFailover((ev) => events.push(ev));

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/market/candles')) {
        // Return static HTML-like 404 (no JSON error field) so router falls back to direct TwelveData
        return new Response('<html>404</html>', { status: 404, headers: { 'Content-Type': 'text/html' } });
      }
      if (url.includes('api.twelvedata.com')) {
        const authHeader = new Headers(init?.headers).get('Authorization') || '';
        if (authHeader.includes('td_primary')) {
          return new Response(
            JSON.stringify({
              status: 'error',
              code: 429,
              message: 'You have run out of API credits for the current minute.',
            }),
            { status: 429, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (authHeader.includes('td_backup')) {
          return new Response(
            JSON.stringify({
              values: [
                { datetime: '2026-12-10 10:00:00', open: '1.0800', high: '1.0820', low: '1.0790', close: '1.0810', volume: '100' },
                { datetime: '2026-12-10 10:05:00', open: '1.0810', high: '1.0830', low: '1.0805', close: '1.0825', volume: '120' },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const settings: UserSettings = {
      ...DEFAULT_USER_SETTINGS,
      marketDataConfig: {
        provider: 'TWELVEDATA',
        apiKey: 'td_primary',
        backupApiKey: 'td_backup',
        oandaAccountId: '',
        oandaEnv: 'practice',
      },
    };

    const res = await requestMarketCandles(
      { symbol: 'EUR/USD', interval: '5m' },
      settings
    );

    expect(res.ok).toBe(true);
    expect(res.candles.length).toBe(2);
    expect(res.usedBackupKey).toBe(true);
    expect(events.some((e) => e.kind === 'MARKET' && e.provider === 'TWELVEDATA')).toBe(true);

    unsubscribe();
  });

  it('switches TwelveData direct quote requests to backup key on credit exhaustion', async () => {
    const events: KeyFailoverEvent[] = [];
    const unsubscribe = subscribeKeyFailover((ev) => events.push(ev));

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/market/quotes')) {
        return new Response('<html>404</html>', { status: 404, headers: { 'Content-Type': 'text/html' } });
      }
      if (url.includes('api.twelvedata.com')) {
        const authHeader = new Headers(init?.headers).get('Authorization') || '';
        if (authHeader.includes('td_primary')) {
          return new Response(
            JSON.stringify({ status: 'error', code: 429, message: 'API credits exhausted' }),
            { status: 429, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (authHeader.includes('td_backup')) {
          return new Response(
            JSON.stringify({
              values: [
                { datetime: '2026-12-10 10:00:00', open: '1.0840', high: '1.0846', low: '1.0838', close: '1.0842', volume: '50' },
                { datetime: '2026-12-10 10:01:00', open: '1.0842', high: '1.0848', low: '1.0841', close: '1.08450', volume: '60' },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const settings: UserSettings = {
      ...DEFAULT_USER_SETTINGS,
      marketDataConfig: {
        provider: 'TWELVEDATA',
        apiKey: 'td_primary',
        backupApiKey: 'td_backup',
        oandaAccountId: '',
        oandaEnv: 'practice',
      },
    };

    const res = await requestMarketQuotes(['EUR/USD'], settings);

    expect(res.ok).toBe(true);
    expect(res.quotes.find((q) => q.symbol === 'EUR/USD')?.price).toBeCloseTo(1.0845, 4);
    expect(res.usedBackupKey).toBe(true);
    expect(events.length).toBeGreaterThanOrEqual(1);

    unsubscribe();
  });
});
