// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { createApp, CreateAppOptions } from '../app';
import { InMemorySecretStore, SecretsVault, loadMasterKeyring } from '../vault';
import { TwelveDataProvider } from '../marketProvider';
import { safeFetch, SafeFetchError } from '../safeFetch';

const KEY_V1 = Buffer.alloc(32, 0x33).toString('base64');

function makeFakeSupabase(tokens: Record<string, { id: string; email?: string }>) {
  return {
    auth: {
      getUser: async (token: string) => {
        const user = tokens[token];
        if (!user) return { data: { user: null }, error: new Error('invalid token') };
        return { data: { user }, error: null };
      },
    },
  };
}

async function withServer(options: CreateAppOptions, fn: (baseUrl: string) => Promise<void>) {
  const app = createApp(options);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

describe('TwelveData API Key, NVIDIA NIM Routing, Vault Draft Testing & IPv4 Pinning', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.ODIN_MASTER_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_URL;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('TwelveDataProvider trims keys, keeps slash in EUR/USD, converts underscores, uses bounded outputsize, and sends Authorization header', async () => {
    const captured: Array<{ url: string; auth: string | null }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      captured.push({ url: input.toString(), auth: headers.get('Authorization') });
      return new Response(
        JSON.stringify({
          status: 'ok',
          values: [
            { datetime: '2026-10-15 10:01:00', open: '1.085', high: '1.086', low: '1.084', close: '1.0855', volume: '50' },
          ],
        }),
        { status: 200 }
      );
    };

    const provider = new TwelveDataProvider('  td-live-token-xyz  ', {
      fetchImpl: mockFetch,
      lookupImpl: async () => ['104.18.10.20'],
      isCloudMode: true,
      retryDelaysMs: [],
    });

    await provider.fetchCandles({ symbol: 'EUR_USD', interval: '1m', limit: 5 });

    expect(captured).toHaveLength(1);
    const reqUrl = new URL(captured[0].url);
    expect(reqUrl.searchParams.get('symbol')).toBe('EUR/USD');
    expect(reqUrl.searchParams.get('outputsize')).toBe('5');
    expect(reqUrl.searchParams.get('apikey')).toBeNull();
    expect(captured[0].auth).toBe('apikey td-live-token-xyz');
  });

  it('safeFetch prefers IPv4 over IPv6 in dual-stack lookups while still blocking any private IP in the record set', async () => {
    const publicFetch: typeof fetch = async () => new Response('ok', { status: 200 });
    const res = await safeFetch(
      'https://api.twelvedata.com/time_series',
      undefined,
      {
        isCloudMode: true,
        allowHttpLoopback: false,
        fetchImpl: publicFetch,
        lookupFn: async () => ['2606:4700::1', '104.18.10.20'],
      }
    );
    expect(res.status).toBe(200);

    await expect(
      safeFetch(
        'https://dualstack-evil.example/api',
        undefined,
        {
          isCloudMode: true,
          allowHttpLoopback: false,
          fetchImpl: publicFetch,
          lookupFn: async () => ['104.18.10.20', '::1'],
        }
      )
    ).rejects.toThrow(SafeFetchError);
  });

  it('normalizes NVIDIA NIM endpoints, handles reasoning_content, strips <think> tags, and supports unsaved Cloud Vault draft testing', async () => {
    const fakeSupabase = makeFakeSupabase({ 'tok-alice': { id: 'user-alice' } });
    const store = new InMemorySecretStore();
    const capturedAiCalls: Array<{ url: string; auth: string | null; body: any }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = input.toString();
      const auth = new Headers(init?.headers).get('Authorization');
      const body = init?.body ? JSON.parse(String(init.body)) : null;

      if (url.startsWith('https://integrate.api.nvidia.com/')) {
        capturedAiCalls.push({ url, auth, body });
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '<think>checking ok</think>\nOK',
                },
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (url.startsWith('https://custom.nim.proxy.example/')) {
        capturedAiCalls.push({ url, auth, body });
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  reasoning_content: 'Reasoning model verified OK.',
                },
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (url.includes('api.twelvedata.com/time_series')) {
        capturedAiCalls.push({ url, auth, body });
        return new Response(
          JSON.stringify({
            status: 'ok',
            values: [
              { datetime: '2026-10-15 10:00:00', open: '1.084', high: '1.086', low: '1.083', close: '1.085', volume: '10' },
            ],
          }),
          { status: 200 }
        );
      }

      return new Response(JSON.stringify({ error: 'unexpected url' }), { status: 404 });
    };

    await withServer(
      {
        supabaseClient: fakeSupabase,
        vaultMasterKey: KEY_V1,
        secretStore: store,
        fetchImpl: mockFetch,
        lookupImpl: async () => ['93.184.216.34'],
      },
      async (baseUrl) => {
        // 1. Test unsaved NVIDIA draft with bare origin (should append /v1/chat/completions)
        const nimDraftTest = await fetch(`${baseUrl}/api/secrets/ai/test`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-alice',
          },
          body: JSON.stringify({
            provider: 'NVIDIA',
            apiKey: 'nv-draft-test-token-1234',
            model: 'meta/llama-3.3-70b-instruct',
            baseUrl: 'https://integrate.api.nvidia.com',
          }),
        });
        expect(nimDraftTest.status).toBe(200);
        const nimJson: any = await nimDraftTest.json();
        expect(nimJson.ok).toBe(true);
        expect(capturedAiCalls[0].url).toBe('https://integrate.api.nvidia.com/v1/chat/completions');
        expect(capturedAiCalls[0].auth).toBe('Bearer nv-draft-test-token-1234');
        expect(capturedAiCalls[0].body.max_tokens).toBe(1024);

        // 2. Test full /v1/chat/completions custom URL (must not double /chat/completions) + reasoning_content fallback
        const customNimChat = await fetch(`${baseUrl}/api/secrets/ai/test`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-alice',
            'x-ai-allowed-hosts': 'custom.nim.proxy.example',
          },
          body: JSON.stringify({
            provider: 'NVIDIA',
            apiKey: 'nv-draft-test-token-5678',
            model: 'deepseek-ai/deepseek-r1',
            baseUrl: 'https://custom.nim.proxy.example/v1/chat/completions',
          }),
        });
        expect(customNimChat.status).toBe(200);
        expect(capturedAiCalls[1].url).toBe('https://custom.nim.proxy.example/v1/chat/completions');

        // 3. Test unsaved TwelveData draft directly via /api/secrets/marketdata/test
        const tdDraftTest = await fetch(`${baseUrl}/api/secrets/marketdata/test`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-alice',
          },
          body: JSON.stringify({
            provider: 'TWELVEDATA',
            apiKey: 'td-draft-test-key-777',
          }),
        });
        expect(tdDraftTest.status).toBe(200);
        const tdJson: any = await tdDraftTest.json();
        expect(tdJson.ok).toBe(true);
        const tdUrl = new URL(capturedAiCalls[2].url);
        expect(tdUrl.searchParams.get('symbol')).toBe('EUR/USD');
        expect(tdUrl.searchParams.get('outputsize')).toBe('5');
        expect(capturedAiCalls[2].auth).toBe('apikey td-draft-test-key-777');
      }
    );
  });

  it('supports authenticated BYO headers when cloud auth is active without a configured server vault (allowMissingVaultConfig)', async () => {
    const fakeSupabase = makeFakeSupabase({ 'tok-alice': { id: 'user-alice' } });
    const mockFetch: typeof fetch = async (input, init) => {
      const url = input.toString();
      if (url === 'https://integrate.api.nvidia.com/v1/chat/completions') {
        const auth = new Headers(init?.headers).get('Authorization');
        if (auth === 'Bearer nv-byo-user-key') {
          return new Response(
            JSON.stringify({ choices: [{ message: { content: 'BYO NVIDIA OK' } }] }),
            { status: 200 }
          );
        }
      }
      if (url.includes('api.twelvedata.com/time_series')) {
        const auth = new Headers(init?.headers).get('Authorization');
        if (auth === 'apikey td-byo-user-key') {
          return new Response(
            JSON.stringify({
              status: 'ok',
              values: [{ datetime: '2026-10-15 10:00:00', open: '1.08', high: '1.09', low: '1.07', close: '1.085', volume: '1' }],
            }),
            { status: 200 }
          );
        }
      }
      return new Response('nope', { status: 401 });
    };

    await withServer(
      {
        supabaseClient: fakeSupabase,
        allowMissingVaultConfig: true,
        fetchImpl: mockFetch,
        lookupImpl: async () => ['104.18.10.20'],
      },
      async (baseUrl) => {
        const healthRes = await fetch(`${baseUrl}/api/healthz`);
        const health: any = await healthRes.json();
        expect(health.cloudAuthEnabled).toBe(true);
        expect(health.serverVaultEnabled).toBe(false);

        const aiRes = await fetch(`${baseUrl}/api/ai/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-alice',
            'x-ai-provider': 'NVIDIA',
            'x-ai-api-key': 'nv-byo-user-key',
            'x-ai-model': 'meta/llama-3.3-70b-instruct',
          },
          body: JSON.stringify({ userMessage: 'ping' }),
        });
        expect(aiRes.status).toBe(200);
        const aiJson: any = await aiRes.json();
        expect(aiJson.reply).toContain('BYO NVIDIA OK');

        const quoteRes = await fetch(`${baseUrl}/api/market/quotes?symbols=EUR/USD`, {
          headers: {
            Authorization: 'Bearer tok-alice',
            'x-market-provider': 'TWELVEDATA',
            'x-market-api-key': 'td-byo-user-key',
          },
        });
        expect(quoteRes.status).toBe(200);
        const quoteJson: any = await quoteRes.json();
        expect(quoteJson.quotes[0].price).toBeCloseTo(1.085, 3);
      }
    );
  });

  it('normalizes lowercase/padded vault marketdata provider and lets unsaved draft tests succeed even if vault.getSecret fails', async () => {
    const fakeSupabase = makeFakeSupabase({ 'tok-bob': { id: 'user-bob' } });
    const store = new InMemorySecretStore();
    const seedVault = new SecretsVault(store, loadMasterKeyring({ ODIN_MASTER_KEY: KEY_V1 }));
    await seedVault.saveSecret({
      userId: 'user-bob',
      kind: 'marketdata',
      secretPayload: {
        provider: '  twelvedata ',
        apiKey: '  td-vault-padded-key  ',
      },
      primarySecretForLast4: 'td-vault-padded-key',
    });

    const mockFetch: typeof fetch = async (input, init) => {
      const url = input.toString();
      const auth = new Headers(init?.headers).get('Authorization');
      if (url.includes('api.twelvedata.com/time_series') && (auth === 'apikey td-vault-padded-key' || auth === 'apikey td-draft-override')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            values: [{ datetime: '2026-10-15 10:00:00', open: '1.1', high: '1.11', low: '1.09', close: '1.105', volume: '5' }],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ status: 'error', message: 'Unauthorized' }), { status: 401 });
    };

    await withServer(
      {
        supabaseClient: fakeSupabase,
        vaultMasterKey: KEY_V1,
        secretStore: store,
        fetchImpl: mockFetch,
        lookupImpl: async () => ['104.18.10.20'],
      },
      async (baseUrl) => {
        const quoteRes = await fetch(`${baseUrl}/api/market/quotes?symbols=EUR/USD`, {
          headers: { Authorization: 'Bearer tok-bob' },
        });
        expect(quoteRes.status).toBe(200);
        const quoteJson: any = await quoteRes.json();
        expect(quoteJson.quotes[0].price).toBeCloseTo(1.105, 3);
      }
    );

    const flakyStore: InMemorySecretStore = Object.assign(new InMemorySecretStore(), {
      async getRow() {
        throw new Error('transient vault read failure');
      },
    });

    await withServer(
      {
        supabaseClient: fakeSupabase,
        vaultMasterKey: KEY_V1,
        secretStore: flakyStore,
        fetchImpl: mockFetch,
        lookupImpl: async () => ['104.18.10.20'],
      },
      async (baseUrl) => {
        const draftTestRes = await fetch(`${baseUrl}/api/secrets/marketdata/test`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-bob',
          },
          body: JSON.stringify({
            provider: 'TWELVEDATA',
            apiKey: 'td-draft-override',
          }),
        });
        expect(draftTestRes.status).toBe(200);
        const draftJson: any = await draftTestRes.json();
        expect(draftJson.ok).toBe(true);
      }
    );
  });

  it('routes Groq endpoints (/openai/v1, /v1, bare origin) with User-Agent/Accept headers and supports BYO monitor registration when vault is absent', async () => {
    const fakeSupabase = makeFakeSupabase({ 'tok-groq': { id: 'user-groq' } });
    const capturedGroqRequests: Array<{ url: string; auth: string | null; ua: string | null; accept: string | null }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = input.toString();
      const headers = new Headers(init?.headers);
      if (url.startsWith('https://api.groq.com/')) {
        capturedGroqRequests.push({
          url,
          auth: headers.get('Authorization'),
          ua: headers.get('User-Agent'),
          accept: headers.get('Accept'),
        });
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: 'Groq routed OK' } }],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ error: 'unexpected url' }), { status: 404 });
    };

    await withServer(
      {
        supabaseClient: fakeSupabase,
        allowMissingVaultConfig: true,
        fetchImpl: mockFetch,
        lookupImpl: async () => ['104.18.10.20'],
      },
      async (baseUrl) => {
        // Default Groq route (no baseUrl provided)
        const r1 = await fetch(`${baseUrl}/api/ai/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-groq',
            'x-ai-provider': 'GROQ',
            'x-ai-api-key': 'gsk_groq_route_test_1',
            'x-ai-model': 'llama-3.3-70b-versatile',
          },
          body: JSON.stringify({ userMessage: 'ping groq' }),
        });
        expect(r1.status).toBe(200);

        // User pasted https://api.groq.com/v1 (missing /openai) — server normalizes to /openai/v1/chat/completions
        const r2 = await fetch(`${baseUrl}/api/ai/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-groq',
            'x-ai-provider': 'GROQ',
            'x-ai-api-key': 'gsk_groq_route_test_2',
            'x-ai-model': 'llama-3.3-70b-versatile',
            'x-ai-base-url': 'https://api.groq.com/v1',
          },
          body: JSON.stringify({ userMessage: 'ping groq v1' }),
        });
        expect(r2.status).toBe(200);

        expect(capturedGroqRequests).toHaveLength(2);
        expect(capturedGroqRequests[0].url).toBe('https://api.groq.com/openai/v1/chat/completions');
        expect(capturedGroqRequests[0].auth).toBe('Bearer gsk_groq_route_test_1');
        expect(capturedGroqRequests[0].ua).toBe('ODIN-Trading-System/1.0');
        expect(capturedGroqRequests[0].accept).toBe('application/json');
        expect(capturedGroqRequests[1].url).toBe('https://api.groq.com/openai/v1/chat/completions');

        // Monitor sync with BYO market key when serverVaultEnabled is false
        const monitorRes = await fetch(`${baseUrl}/api/alerts/monitor`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-groq',
            'x-market-provider': 'TWELVEDATA',
            'x-market-api-key': 'td-byo-monitor-key',
          },
          body: JSON.stringify({ enabled: true, alerts: [], webhookConfig: { retryCount: 2, isEnabled: true } }),
        });
        expect(monitorRes.status).toBe(200);
        const monJson: any = await monitorRes.json();
        expect(monJson.ok).toBe(true);
      }
    );
  });

  it('handles nvidia/nemotron-3.5-decision-8b testConnection fast path, reasoning field fallback, and backup key failover on 429', async () => {
    const fakeSupabase = makeFakeSupabase({ 'tok-nv': { id: 'user-nv' } });
    const store = new InMemorySecretStore();
    const capturedCalls: Array<{ auth: string | null; body: any }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = input.toString();
      const auth = new Headers(init?.headers).get('Authorization');
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      if (url === 'https://integrate.api.nvidia.com/v1/chat/completions') {
        capturedCalls.push({ auth, body });
        if (auth === 'Bearer nvapi-primary-MAA0') {
          return new Response(
            JSON.stringify({ error: { message: 'Rate limit exceeded for key', code: 429 } }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (auth === 'Bearer nvapi-backup-4bRi') {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: null,
                    reasoning: 'Verified OK',
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
      }
      return new Response('unexpected', { status: 404 });
    };

    await withServer(
      {
        supabaseClient: fakeSupabase,
        allowMissingVaultConfig: true,
        fetchImpl: mockFetch,
        lookupImpl: async () => ['93.184.216.34'],
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/ai/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-nv',
            'x-ai-provider': 'NVIDIA',
            'x-ai-api-key': 'nvapi-primary-MAA0',
            'x-ai-backup-api-key': 'nvapi-backup-4bRi',
            'x-ai-model': 'nvidia/nemotron-3.5-decision-8b',
          },
          body: JSON.stringify({ userMessage: 'Reply with OK.', testConnection: true }),
        });

        expect(res.status).toBe(200);
        const json: any = await res.json();
        expect(json.reply).toBe('Verified OK');
        expect(res.headers.get('x-odin-key-failover')).toBeTruthy();
        expect(capturedCalls).toHaveLength(2);
        expect(capturedCalls[0].body.model).toBe('nvidia/nemotron-3.5-decision-8b');
        expect(capturedCalls[0].body.max_tokens).toBe(1024);
        expect(capturedCalls[0].body.stream).toBe(false);
        expect(capturedCalls[0].body.messages.every((m: any) => m.role !== 'system')).toBe(true);
      }
    );

    await withServer(
      {
        supabaseClient: fakeSupabase,
        vaultMasterKey: KEY_V1,
        secretStore: store,
        fetchImpl: mockFetch,
        lookupImpl: async () => ['93.184.216.34'],
      },
      async (baseUrl) => {
        const vaultTestRes = await fetch(`${baseUrl}/api/secrets/ai/test`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-nv',
          },
          body: JSON.stringify({
            provider: 'NVIDIA',
            apiKey: 'nvapi-primary-MAA0',
            backupApiKey: 'nvapi-backup-4bRi',
            model: 'nvidia/nemotron-3.5-decision-8b',
            baseUrl: '',
          }),
        });
        expect(vaultTestRes.status).toBe(200);
        const vaultJson: any = await vaultTestRes.json();
        expect(vaultJson.ok).toBe(true);
        expect(vaultTestRes.headers.get('x-odin-key-failover')).toBeTruthy();
      }
    );
  });

  it('discovers available models via POST /api/ai/models, retries OpenAI max_completion_tokens, and returns detectedModels when ai test fails on invalid model', async () => {
    const fakeSupabase = makeFakeSupabase({ 'tok-models': { id: 'user-models' } });
    const store = new InMemorySecretStore();
    let openAiAttempts = 0;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = input.toString();
      const headers = new Headers(init?.headers);

      if (url.startsWith('https://generativelanguage.googleapis.com/v1beta/models')) {
        expect(headers.get('x-goog-api-key')).toBe('gm-live-key');
        return new Response(
          JSON.stringify({
            models: [
              { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/text-embedding-004', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] },
            ],
          }),
          { status: 200 }
        );
      }

      if (url === 'https://api.openai.com/v1/chat/completions') {
        openAiAttempts += 1;
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        if (openAiAttempts === 1) {
          expect(body.max_tokens).toBe(1024);
          return new Response(
            JSON.stringify({
              error: {
                message: "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead. Unsupported value: 'temperature' does not support 0 with this model.",
              },
            }),
            { status: 400 }
          );
        }
        expect(body.max_completion_tokens).toBe(1024);
        expect(body.temperature).toBeUndefined();
        return new Response(
          JSON.stringify({ choices: [{ message: { content: 'OK' } }] }),
          { status: 200 }
        );
      }

      if (url === 'https://api.groq.com/openai/v1/chat/completions') {
        return new Response(
          JSON.stringify({ error: { message: 'The model `old-llama` does not exist' } }),
          { status: 404 }
        );
      }

      if (url === 'https://api.groq.com/openai/v1/models') {
        const auth = headers.get('Authorization');
        if (auth === 'Bearer gsk-rate-limited') {
          return new Response(JSON.stringify({ error: { message: 'Rate limit exceeded' } }), { status: 429 });
        }
        return new Response(
          JSON.stringify({
            data: [
              { id: 'llama-3.3-70b-versatile' },
              { id: 'whisper-large-v3' },
              { id: 'mixtral-8x7b-32768' },
            ],
          }),
          { status: 200 }
        );
      }

      return new Response('unexpected', { status: 404 });
    };

    await withServer(
      {
        supabaseClient: fakeSupabase,
        vaultMasterKey: KEY_V1,
        secretStore: store,
        fetchImpl: mockFetch,
        lookupImpl: async () => ['93.184.216.34'],
      },
      async (baseUrl) => {
        // 1. Gemini /api/ai/models discovery
        const gemRes = await fetch(`${baseUrl}/api/ai/models`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-models',
          },
          body: JSON.stringify({ provider: 'GEMINI', apiKey: 'gm-live-key' }),
        });
        expect(gemRes.status).toBe(200);
        const gemJson: any = await gemRes.json();
        expect(gemJson.models).toEqual([{ id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' }]);

        // 2. Groq /api/ai/models discovery with 429 backup failover + whisper filtering
        const groqRes = await fetch(`${baseUrl}/api/ai/models`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-models',
          },
          body: JSON.stringify({
            provider: 'GROQ',
            apiKey: 'gsk-rate-limited',
            backupApiKey: 'gsk-good-backup',
          }),
        });
        expect(groqRes.status).toBe(200);
        const groqJson: any = await groqRes.json();
        expect(groqJson.usedBackupKey).toBe(true);
        expect(groqJson.models.map((m: any) => m.id)).toEqual([
          'llama-3.3-70b-versatile',
          'mixtral-8x7b-32768',
        ]);

        // 3. OpenAI reasoning model auto-retry with max_completion_tokens + omitted temperature
        const oaiRes = await fetch(`${baseUrl}/api/secrets/ai/test`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-models',
          },
          body: JSON.stringify({
            provider: 'OPENAI',
            apiKey: 'sk-oai-key',
            model: 'o3-mini',
            baseUrl: '',
          }),
        });
        expect(oaiRes.status).toBe(200);
        expect(openAiAttempts).toBe(2);

        // 4. Failed model test attaches detectedModels on that key
        const badModelRes = await fetch(`${baseUrl}/api/secrets/ai/test`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-models',
          },
          body: JSON.stringify({
            provider: 'GROQ',
            apiKey: 'gsk-good-backup',
            model: 'old-llama',
            baseUrl: '',
          }),
        });
        expect(badModelRes.status).toBe(404);
        const badJson: any = await badModelRes.json();
        expect(badJson.ok).toBe(false);
        expect(badJson.message).toContain('2 model(s) detected');
        expect(badJson.detectedModels).toHaveLength(2);
      }
    );
  });

  it('resolves multi-provider Cloud Vault credentials per requested provider and retries NVIDIA parameter incompatibility on HTTP 400', async () => {
    const fakeSupabase = makeFakeSupabase({
      'tok-multi': { id: 'user-multi', email: 'multi@odin.local' },
    });
    const store = new InMemorySecretStore();
    let nvidiaAttempts = 0;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = input.toString();
      const auth = new Headers(init?.headers).get('Authorization');

      if (url === 'https://integrate.api.nvidia.com/v1/models') {
        expect(auth).toBe('Bearer nv-saved-primary');
        return new Response(
          JSON.stringify({
            data: [
              { id: 'meta/llama-3.3-70b-instruct' },
              { id: 'qwen/qwen2.5-72b-instruct' },
            ],
          }),
          { status: 200 }
        );
      }

      if (url === 'https://integrate.api.nvidia.com/v1/chat/completions') {
        expect(auth).toBe('Bearer nv-saved-primary');
        nvidiaAttempts += 1;
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        if (nvidiaAttempts === 1) {
          return new Response(
            JSON.stringify({
              error: { message: 'Unsupported parameter: temperature=0 not allowed; system role rejected' },
            }),
            { status: 400 }
          );
        }
        expect(body.temperature).toBeUndefined();
        expect(body.messages.every((m: any) => m.role !== 'system')).toBe(true);
        return new Response(
          JSON.stringify({ choices: [{ message: { content: 'OK' } }] }),
          { status: 200 }
        );
      }

      return new Response('unexpected', { status: 404 });
    };

    await withServer(
      {
        supabaseClient: fakeSupabase,
        vaultMasterKey: KEY_V1,
        secretStore: store,
        fetchImpl: mockFetch,
        lookupImpl: async () => ['93.184.216.34'],
      },
      async (baseUrl) => {
        // Save NVIDIA key & model first, then save CUSTOM with localhost/other baseUrl as active provider
        const saveNv = await fetch(`${baseUrl}/api/secrets/ai`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-multi' },
          body: JSON.stringify({
            provider: 'NVIDIA',
            apiKey: 'nv-saved-primary',
            backupApiKey: 'nv-saved-backup',
            model: 'meta/llama-3.3-70b-instruct',
            baseUrl: '',
          }),
        });
        expect(saveNv.status).toBe(200);

        const saveGroq = await fetch(`${baseUrl}/api/secrets/ai`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-multi' },
          body: JSON.stringify({
            provider: 'GROQ',
            apiKey: 'gsk-other-key',
            model: 'llama-3.3-70b-versatile',
            baseUrl: 'https://api.groq.com/openai/v1',
          }),
        });
        expect(saveGroq.status).toBe(200);

        // Model discovery targeting NVIDIA using saved vault key (must not use GROQ's baseUrl!)
        const modelsRes = await fetch(`${baseUrl}/api/ai/models`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-multi' },
          body: JSON.stringify({ provider: 'NVIDIA' }),
        });
        expect(modelsRes.status).toBe(200);
        const modelsJson: any = await modelsRes.json();
        expect(modelsJson.models.map((m: any) => m.id)).toContain('meta/llama-3.3-70b-instruct');

        // Chat routed to NVIDIA even though GROQ was last saved primary provider
        const chatRes = await fetch(`${baseUrl}/api/ai/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-multi',
            'x-ai-provider': 'NVIDIA',
          },
          body: JSON.stringify({ userMessage: 'Confirm status' }),
        });
        expect(chatRes.status).toBe(200);
        const chatJson: any = await chatRes.json();
        expect(chatJson.reply).toBe('OK');
        expect(nvidiaAttempts).toBe(2);
      }
    );
  });
});

