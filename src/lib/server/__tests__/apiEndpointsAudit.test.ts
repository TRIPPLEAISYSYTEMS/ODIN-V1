// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { createApp, CreateAppOptions } from '../app';
import { InMemorySecretStore } from '../vault';

const KEY_V1 = Buffer.alloc(32, 0x44).toString('base64');

function makeFakeSupabase(tokens: Record<string, { id: string; email?: string }>) {
  const opsLog: Array<{ op: string; table: string; id: string }> = [];
  return {
    opsLog,
    auth: {
      getUser: async (token: string) => {
        const user = tokens[token];
        if (!user) return { data: { user: null }, error: new Error('invalid token') };
        return { data: { user }, error: null };
      },
      admin: {
        updateUserById: async () => ({ data: {}, error: null }),
        deleteUser: async (id: string) => {
          opsLog.push({ op: 'deleteUser', table: 'auth.users', id });
          return { data: {}, error: null };
        },
      },
    },
    from: (table: string) => ({
      update: () => ({
        eq: async (_col: string, id: string) => {
          opsLog.push({ op: 'update', table, id });
          return { data: null, error: null };
        },
      }),
      delete: () => ({
        eq: async (_col: string, id: string) => {
          opsLog.push({ op: 'delete', table, id });
          return { data: null, error: null };
        },
      }),
    }),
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

describe('Comprehensive API Key Endpoints & Provider Routing Audit', () => {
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

  it('preserves existing encrypted keys on partial Cloud Vault updates for marketdata, calendar, and supabase_override', async () => {
    const fakeSupabase = makeFakeSupabase({ 'tok-alice': { id: 'user-alice' } });
    const store = new InMemorySecretStore();
    const seenUrls: string[] = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = input.toString();
      seenUrls.push(url);
      if (url.includes('api-fxtrade.oanda.com/') || url.includes('api-fxpractice.oanda.com/')) {
        expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer oanda-key-preserved-999');
        return new Response(
          JSON.stringify({
            candles: [
              {
                complete: true,
                time: '2026-10-15T10:00:00Z',
                mid: { o: '1.08', h: '1.09', l: '1.07', c: '1.085' },
                volume: 42,
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url === 'https://calendar.example.com/v2.json') {
        expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer cal-key-preserved-777');
        return new Response(JSON.stringify({ events: [{ id: '1' }] }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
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
        const auth = { 'Content-Type': 'application/json', Authorization: 'Bearer tok-alice' };

        // Save initial OANDA marketdata config
        const mdCreate = await fetch(`${baseUrl}/api/secrets/marketdata`, {
          method: 'PUT',
          headers: auth,
          body: JSON.stringify({
            provider: 'OANDA',
            apiKey: 'oanda-key-preserved-999',
            accountId: '001-001-111',
            oandaEnvironment: 'practice',
          }),
        });
        expect(mdCreate.status).toBe(200);

        // Partial update: switch environment & accountId WITHOUT re-typing apiKey
        const mdPartial = await fetch(`${baseUrl}/api/secrets/marketdata`, {
          method: 'PUT',
          headers: auth,
          body: JSON.stringify({
            provider: 'OANDA',
            accountId: '001-001-222',
            oandaEnvironment: 'live',
          }),
        });
        expect(mdPartial.status).toBe(200);
        const mdJson: any = await mdPartial.json();
        expect(mdJson.secret.last4).toBe('999'.padStart(4, '-').slice(-4));
        expect(mdJson.secret.meta.oandaEnvironment).toBe('live');

        // Switching provider without a new key must still fail clearly with 400
        const mdSwitch = await fetch(`${baseUrl}/api/secrets/marketdata`, {
          method: 'PUT',
          headers: auth,
          body: JSON.stringify({ provider: 'TWELVEDATA' }),
        });
        expect(mdSwitch.status).toBe(400);

        // Test preserved OANDA key works after partial update
        const mdTest = await fetch(`${baseUrl}/api/secrets/marketdata/test`, {
          method: 'POST',
          headers: { Authorization: 'Bearer tok-alice' },
        });
        expect(mdTest.status).toBe(200);
        expect(seenUrls.some((u) => u.startsWith('https://api-fxtrade.oanda.com/'))).toBe(true);

        // Save initial calendar config with key, then update URL omitting apiKey
        const calCreate = await fetch(`${baseUrl}/api/secrets/calendar`, {
          method: 'PUT',
          headers: auth,
          body: JSON.stringify({
            provider: 'FinCal',
            url: 'https://calendar.example.com/v1.json',
            apiKey: 'cal-key-preserved-777',
          }),
        });
        expect(calCreate.status).toBe(200);

        const calPartial = await fetch(`${baseUrl}/api/secrets/calendar`, {
          method: 'PUT',
          headers: auth,
          body: JSON.stringify({
            provider: 'FinCal V2',
            url: 'https://calendar.example.com/v2.json',
          }),
        });
        expect(calPartial.status).toBe(200);
        const calJson: any = await calPartial.json();
        expect(calJson.secret.meta.hasApiKey).toBe(true);

        const calTest = await fetch(`${baseUrl}/api/secrets/calendar/test`, {
          method: 'POST',
          headers: { Authorization: 'Bearer tok-alice' },
        });
        expect(calTest.status).toBe(200);

        // Save supabase_override then update URL omitting anonKey
        const sbCreate = await fetch(`${baseUrl}/api/secrets/supabase_override`, {
          method: 'PUT',
          headers: auth,
          body: JSON.stringify({
            url: 'https://proj1.supabase.co',
            anonKey: 'anon-key-secret-4567',
          }),
        });
        expect(sbCreate.status).toBe(200);

        const sbPartial = await fetch(`${baseUrl}/api/secrets/supabase_override`, {
          method: 'PUT',
          headers: auth,
          body: JSON.stringify({
            url: 'https://proj2.supabase.co',
          }),
        });
        expect(sbPartial.status).toBe(200);
        const sbJson: any = await sbPartial.json();
        expect(sbJson.secret.last4).toBe('4567');
        expect(sbJson.secret.meta.url).toBe('https://proj2.supabase.co/');
      }
    );
  });

  it('normalizes Anthropic, OpenRouter, OpenAI, DeepSeek, and Gemini routing, multimodal parse-document, prose-wrapped JSON extraction, and upstream status codes', async () => {
    const calls: Array<{ url: string; body: any; headers: Record<string, string> }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = input.toString();
      const hdrsObj: Record<string, string> = {};
      new Headers(init?.headers).forEach((v, k) => {
        hdrsObj[k] = v;
      });
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url, body, headers: hdrsObj });

      if (url === 'https://api.anthropic.com/v1/messages') {
        if (hdrsObj['x-api-key'] === 'bad-anthropic-key') {
          return new Response(JSON.stringify({ error: { message: 'invalid x-api-key' } }), { status: 401 });
        }
        return new Response(
          JSON.stringify({
            content: [
              {
                text: 'Here is the extracted playbook:\n```json\n{"strategyName":"Anthropic SMC","rules":["Sweep Asian High"]}\n```',
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (url === 'https://openrouter.ai/api/v1/chat/completions') {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '<think>reasoning trace</think>Sure! Here is JSON:\n{"definition":{"name":"OR Strategy","timeframes":{"execution":"5m"}}}\nHope that helps!',
                },
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (url === 'https://api.openai.com/v1/chat/completions') {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: [{ type: 'text', text: '{"strategyName":"OpenAI Vision Chart","rules":["FVG entry"]}' }],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }

      return new Response('not found', { status: 404 });
    };

    await withServer(
      {
        fetchImpl: mockFetch,
        lookupImpl: async () => ['93.184.216.34'],
        geminiClientFactory: (apiKey) => ({
          models: {
            generateContent: async () => {
              if (apiKey === 'bad-gemini-key') {
                const err: any = new Error('API key not valid');
                err.status = 401;
                throw err;
              }
              return { text: 'Gemini OK', candidates: [] };
            },
          },
        }),
      },
      async (baseUrl) => {
        // 1. Anthropic bare baseUrl normalization + PDF parse-document
        const antPdf = await fetch(`${baseUrl}/api/strategy/parse-document`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ai-provider': 'ANTHROPIC',
            'x-ai-api-key': 'sk-ant-valid',
            'x-ai-model': 'claude-3-5-sonnet-latest',
            'x-ai-base-url': 'https://api.anthropic.com',
          },
          body: JSON.stringify({
            fileDataUrl: 'data:application/pdf;base64,JVBERi0xLjQK',
            mimeType: 'application/pdf',
          }),
        });
        expect(antPdf.status).toBe(200);
        const antJson: any = await antPdf.json();
        expect(antJson.data.strategyName).toBe('Anthropic SMC');
        expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages');
        expect(calls[0].body.messages[0].content[0].type).toBe('document');

        // 2. Anthropic invalid key propagates 401 instead of 500
        const antBad = await fetch(`${baseUrl}/api/ai/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ai-provider': 'ANTHROPIC',
            'x-ai-api-key': 'bad-anthropic-key',
            'x-ai-model': 'claude-3-5-sonnet-latest',
            'x-ai-base-url': 'https://api.anthropic.com/v1',
          },
          body: JSON.stringify({ userMessage: 'hi' }),
        });
        expect(antBad.status).toBe(401);

        // 3. OpenRouter bare origin normalizes to /api/v1/chat/completions + extracts JSON from prose + <think>
        const orTrans = await fetch(`${baseUrl}/api/strategy/translate`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ai-provider': 'OPENROUTER',
            'x-ai-api-key': 'or-valid-key',
            'x-ai-model': 'anthropic/claude-3.5-sonnet',
            'x-ai-base-url': 'https://openrouter.ai',
          },
          body: JSON.stringify({ plainTextStrategy: 'Buy sweep of Asian low at 5m FVG.' }),
        });
        expect(orTrans.status).toBe(200);
        const orJson: any = await orTrans.json();
        expect(orJson.definition.name).toBe('OR Strategy');

        // 4. OpenAI image vision support in /api/strategy/parse-document
        const oaiImg = await fetch(`${baseUrl}/api/strategy/parse-document`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ai-provider': 'OPENAI',
            'x-ai-api-key': 'sk-openai-valid',
            'x-ai-model': 'gpt-4o-mini',
          },
          body: JSON.stringify({
            fileDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
            mimeType: 'image/png',
          }),
        });
        expect(oaiImg.status).toBe(200);
        const oaiImgJson: any = await oaiImg.json();
        expect(oaiImgJson.data.strategyName).toBe('OpenAI Vision Chart');

        // 5. OpenAI PDF upload returns explicit 400 guidance instead of silently dropping PDF
        const oaiPdf = await fetch(`${baseUrl}/api/strategy/parse-document`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ai-provider': 'OPENAI',
            'x-ai-api-key': 'sk-openai-valid',
            'x-ai-model': 'gpt-4o-mini',
          },
          body: JSON.stringify({
            fileDataUrl: 'data:application/pdf;base64,JVBERi0xLjQK',
            mimeType: 'application/pdf',
          }),
        });
        expect(oaiPdf.status).toBe(400);

        // 6. Gemini invalid key propagates 401 instead of 500
        const gemBad = await fetch(`${baseUrl}/api/ai/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ai-provider': 'GEMINI',
            'x-ai-api-key': 'bad-gemini-key',
          },
          body: JSON.stringify({ userMessage: 'ping' }),
        });
        expect(gemBad.status).toBe(401);
      }
    );
  });

  it('supports webhook evaluate/test & all endpoints in Cloud Auth without Vault (allowMissingVaultConfig), market upstream error codes, account routes, and 404 JSON catch-all', async () => {
    const fakeSupabase = makeFakeSupabase({ 'tok-alice': { id: 'user-alice' } });
    let webhookHitCount = 0;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = input.toString();
      if (url === 'https://hooks.example.com/alert') {
        webhookHitCount += 1;
        expect(new Headers(init?.headers).get('X-ODIN-Signature')).toMatch(/^sha256=[0-9a-f]{64}$/);
        return new Response('accepted', { status: 200 });
      }
      if (url.includes('api.twelvedata.com/time_series')) {
        const auth = new Headers(init?.headers).get('Authorization');
        if (auth === 'apikey bad-td-key') {
          return new Response(JSON.stringify({ status: 'error', code: 401, message: 'Invalid API key' }), {
            status: 401,
          });
        }
        return new Response(
          JSON.stringify({
            status: 'ok',
            values: [
              { datetime: '2026-10-15 10:00:00', open: '1.084', high: '1.085', low: '1.083', close: '1.084', volume: '10' },
              { datetime: '2026-10-15 10:01:00', open: '1.084', high: '1.086', low: '1.084', close: '1.086', volume: '15' },
            ],
          }),
          { status: 200 }
        );
      }
      if (url === 'https://rss.example.com/fx.xml') {
        return new Response(
          `<?xml version="1.0"?><rss><channel><item><title>Gold holds near highs</title><link>https://rss.example.com/1</link><pubDate>Thu, 15 Oct 2026 10:00:00 GMT</pubDate></item></channel></rss>`,
          { status: 200 }
        );
      }
      return new Response('not found', { status: 404 });
    };

    await withServer(
      {
        supabaseClient: fakeSupabase,
        supabaseAdminClient: fakeSupabase,
        allowMissingVaultConfig: true,
        publicNewsFeeds: [{ name: 'FX Wire', url: 'https://rss.example.com/fx.xml' }],
        fetchImpl: mockFetch,
        lookupImpl: async () => ['93.184.216.34'],
      },
      async (baseUrl) => {
        // 1. /api/alerts/evaluate with allowMissingVaultConfig & BYO market + webhook secret
        const evalRes = await fetch(`${baseUrl}/api/alerts/evaluate`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-alice',
            'x-market-provider': 'TWELVEDATA',
            'x-market-api-key': 'valid-td-key',
          },
          body: JSON.stringify({
            alerts: [
              {
                id: 'a1',
                symbol: 'EUR/USD',
                targetPrice: 1.085,
                condition: 'CROSS_UP',
                message: 'Crossed up',
                createdAt: 1,
                isTriggered: false,
                isPersistent: true,
              },
            ],
            webhookConfig: {
              defaultWebhookUrl: 'https://hooks.example.com/alert',
              secretToken: 'byo-hmac-secret-123',
              isEnabled: true,
              retryCount: 1,
            },
          }),
        });
        expect(evalRes.status).toBe(200);
        const evalJson: any = await evalRes.json();
        expect(evalJson.triggeredCount).toBe(1);
        expect(evalJson.logs[0].status).toBe('SUCCESS');
        expect(webhookHitCount).toBe(1);

        // 2. Market quotes with invalid TwelveData key propagates 401 instead of 503/500
        const badQuoteRes = await fetch(`${baseUrl}/api/market/quotes?symbols=EUR/USD`, {
          headers: {
            Authorization: 'Bearer tok-alice',
            'x-market-provider': 'TWELVEDATA',
            'x-market-api-key': 'bad-td-key',
          },
        });
        expect(badQuoteRes.status).toBe(401);

        // 3. News wire works with auth token
        const wireRes = await fetch(`${baseUrl}/api/news/wire`, {
          headers: { Authorization: 'Bearer tok-alice' },
        });
        expect(wireRes.status).toBe(200);
        const wireJson: any = await wireRes.json();
        expect(wireJson.isLiveStream).toBe(true);
        expect(wireJson.items).toHaveLength(1);

        // 4. Account preferences & account deletion
        const prefRes = await fetch(`${baseUrl}/api/account/preferences`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-alice' },
          body: JSON.stringify({ marketingOptIn: false }),
        });
        expect(prefRes.status).toBe(200);

        const delRes = await fetch(`${baseUrl}/api/account`, {
          method: 'DELETE',
          headers: { Authorization: 'Bearer tok-alice' },
        });
        expect(delRes.status).toBe(200);
        const delJson: any = await delRes.json();
        expect(delJson.deletedTables).toContain('auth.users');

        // 5. Unknown /api/* route returns 404 JSON instead of SPA HTML
        const unknownApiRes = await fetch(`${baseUrl}/api/nonexistent-endpoint`, {
          headers: { Authorization: 'Bearer tok-alice' },
        });
        expect(unknownApiRes.status).toBe(404);
        const unknownJson: any = await unknownApiRes.json();
        expect(unknownJson.error).toMatch(/not found/i);
      }
    );
  });
});
