// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DEFAULT_USER_SETTINGS, type UserSettings } from '../../types/trade';
import { postAiEndpointWithFallback } from '../clientAiRouter';
import { isMissingBackendResponse } from '../marketData/clientMarketRouter';
import { setServerVaultEnabled } from '../aiClient';
import { clearLocalVault } from '../localVault';
import { subscribeKeyFailover, type KeyFailoverEvent } from '../keyFailover';

describe('Client AI Router, Non-JSON Gateway Errors & Static Host Fallback', () => {
  beforeEach(() => {
    localStorage.clear();
    clearLocalVault();
    setServerVaultEnabled(false);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    setServerVaultEnabled(false);
    vi.unstubAllGlobals();
  });

  it('detects 404, 405, and text/html SPA fallback responses without misclassifying JSON errors or plain 200s', () => {
    expect(isMissingBackendResponse(new Response('ok', { status: 200 }), {})).toBe(false);
    expect(
      isMissingBackendResponse(
        new Response('<html><body>405 Not Allowed</body></html>', {
          status: 405,
          headers: { 'Content-Type': 'text/html' },
        }),
        null
      )
    ).toBe(true);
    expect(
      isMissingBackendResponse(
        new Response('<!doctype html><html><div id="root"></div></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
        null
      )
    ).toBe(true);
    expect(
      isMissingBackendResponse(
        new Response(JSON.stringify({ error: 'Not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        }),
        { error: 'Not found' }
      )
    ).toBe(false);
    expect(
      isMissingBackendResponse(
        new Response('<html><title>504 Gateway Timeout</title></html>', {
          status: 504,
          headers: { 'Content-Type': 'text/html' },
        }),
        null
      )
    ).toBe(false);
  });

  it('reports HTTP 504 HTML gateway responses explicitly instead of blaming API key or model', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (input.toString().includes('/api/ai/chat')) {
          return new Response('<html><title>504 Gateway Timeout</title></html>', {
            status: 504,
            headers: { 'Content-Type': 'text/html' },
          });
        }
        throw new Error(`Unexpected direct fetch to ${input.toString()}`);
      })
    );

    const settings: UserSettings = {
      ...DEFAULT_USER_SETTINGS,
      aiConfig: {
        provider: 'NVIDIA',
        apiKey: 'nvapi-test-1234',
        model: 'nvidia/nemotron-3.5-decision-8b',
        baseUrl: '',
      },
    };

    const res = await postAiEndpointWithFallback({
      endpoint: '/api/ai/chat',
      body: { userMessage: 'Reply with OK.', testConnection: true },
      settings,
      directFallback: {
        params: { prompt: 'Reply with OK.', temperature: 0, maxTokens: 1024 },
        buildResponseData: (text) => ({ reply: text }),
      },
    });

    expect(res.ok).toBe(false);
    expect(res.status).toBe(504);
    expect(res.error).toContain('HTTP 504');
    expect(res.error).not.toContain('Check API Key and model');
  });

  it('falls back to direct CORS AI call with primary->backup failover when static host returns 405 HTML', async () => {
    const events: KeyFailoverEvent[] = [];
    const unsubscribe = subscribeKeyFailover((ev) => events.push(ev));

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        if (url.includes('/api/ai/chat')) {
          return new Response('<html>405 Not Allowed</html>', {
            status: 405,
            headers: { 'Content-Type': 'text/html' },
          });
        }
        if (url === 'https://api.groq.com/openai/v1/chat/completions') {
          const auth = new Headers(init?.headers).get('Authorization');
          if (auth === 'Bearer gsk_primary_1') {
            return new Response(
              JSON.stringify({ error: { message: 'Rate limit reached for RPM', code: 429 } }),
              { status: 429, headers: { 'Content-Type': 'application/json' } }
            );
          }
          if (auth === 'Bearer gsk_backup_2') {
            return new Response(
              JSON.stringify({ choices: [{ message: { content: 'OK' } }] }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
        }
        return new Response('not found', { status: 404 });
      })
    );

    const settings: UserSettings = {
      ...DEFAULT_USER_SETTINGS,
      aiConfig: {
        provider: 'GROQ',
        apiKey: 'gsk_primary_1',
        backupApiKey: 'gsk_backup_2',
        model: 'llama-3.3-70b-versatile',
        baseUrl: '',
      },
    };

    const res = await postAiEndpointWithFallback<{ reply?: string }>({
      endpoint: '/api/ai/chat',
      body: { userMessage: 'Reply with OK.', testConnection: true },
      settings,
      directFallback: {
        params: { prompt: 'Reply with OK.', temperature: 0, maxTokens: 1024 },
        buildResponseData: (text) => ({ reply: text || 'OK' }),
      },
    });

    expect(res.ok).toBe(true);
    expect(res.source).toBe('direct');
    expect(res.usedBackupKey).toBe(true);
    expect(res.data?.reply).toBe('OK');
    expect(events.some((e) => e.kind === 'AI' && e.provider === 'GROQ')).toBe(true);

    unsubscribe();
  });

  it('explains NVIDIA NIM CORS limitation clearly if run on a static host without Express backend', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input.toString();
        if (url.includes('/api/ai/chat')) {
          return new Response('<html>404 Not Found</html>', {
            status: 404,
            headers: { 'Content-Type': 'text/html' },
          });
        }
        throw new TypeError('Failed to fetch');
      })
    );

    const settings: UserSettings = {
      ...DEFAULT_USER_SETTINGS,
      aiConfig: {
        provider: 'NVIDIA',
        apiKey: 'nvapi-valid-key-MAA0',
        backupApiKey: 'nvapi-backup-key-4bRi',
        model: 'nvidia/nemotron-3.5-decision-8b',
        baseUrl: '',
      },
    };

    const res = await postAiEndpointWithFallback({
      endpoint: '/api/ai/chat',
      body: { userMessage: 'Reply with OK.', testConnection: true },
      settings,
      directFallback: {
        params: { prompt: 'Reply with OK.', temperature: 0, maxTokens: 1024 },
        buildResponseData: (text) => ({ reply: text || 'OK' }),
      },
    });

    expect(res.ok).toBe(false);
    expect(res.error).toContain('CORS');
    expect(res.error).toContain('NVIDIA NIM');
  });
});
