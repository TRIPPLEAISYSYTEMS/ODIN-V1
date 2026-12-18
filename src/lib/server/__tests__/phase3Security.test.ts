// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { createApp, CreateAppOptions } from '../app';
import { InMemorySecretStore } from '../vault';
import { DEFAULT_AI_MODELS, AiProviderId } from '../../config/defaults';
import groundingFixture from './fixtures/geminiGroundingFixture.json';
import { resolveRedirectSafely } from '../grounding';

const TEST_MASTER_KEY = Buffer.alloc(32, 0x42).toString('base64');

async function withServer(
  options: CreateAppOptions,
  fn: (baseUrl: string) => Promise<void>
) {
  const app = createApp(options);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

describe('Phase 3 Server Security & Honesty (S1-S4)', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.SUPABASE_URL;
    delete process.env.VITE_SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.ALLOW_SERVER_KEY_FALLBACK;
    delete process.env.TRUST_PROXY_HOPS;
    delete process.env.GEMINI_MODEL;
    delete process.env.ANTHROPIC_MODEL;
    delete process.env.OPENAI_MODEL;
    delete process.env.OPENROUTER_MODEL;
    delete process.env.DEEPSEEK_MODEL;
    delete process.env.GROQ_MODEL;
    delete process.env.NVIDIA_MODEL;
    delete process.env.CUSTOM_MODEL;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('S1.1: with TRUST_PROXY_HOPS=0, requests spoofing different X-Forwarded-For headers share socket IP limit', async () => {
    process.env.TRUST_PROXY_HOPS = '0';
    await withServer({ rateLimitMax: 5 }, async (baseUrl) => {
      const statuses: number[] = [];
      for (let i = 0; i < 10; i++) {
        const res = await fetch(`${baseUrl}/api/market/symbols`, {
          headers: { 'X-Forwarded-For': `198.51.100.${i + 1}` },
        });
        statuses.push(res.status);
      }
      expect(statuses.slice(0, 5).every((s) => s === 200)).toBe(true);
      expect(statuses.slice(5).every((s) => s === 429)).toBe(true);
    });
  });

  it('S1.2: with TRUST_PROXY_HOPS=1, right-most X-Forwarded-For IP is used by both rate limiter and local loopback check', async () => {
    process.env.TRUST_PROXY_HOPS = '1';
    process.env.NODE_ENV = 'production';

    await withServer({ rateLimitMax: 2 }, async (baseUrl) => {
      // Right-most forwarded IP is non-loopback -> rejected 403 in local production mode
      const extRes = await fetch(`${baseUrl}/api/market/symbols`, {
        headers: { 'X-Forwarded-For': '127.0.0.1, 203.0.113.9' },
      });
      expect(extRes.status).toBe(403);

      // Right-most forwarded IP is loopback -> allowed (until rate limit of 2 hits for that right-most IP)
      const r1 = await fetch(`${baseUrl}/api/market/symbols`, {
        headers: { 'X-Forwarded-For': '203.0.113.1, 127.0.0.1' },
      });
      const r2 = await fetch(`${baseUrl}/api/market/symbols`, {
        headers: { 'X-Forwarded-For': '203.0.113.2, 127.0.0.1' },
      });
      const r3 = await fetch(`${baseUrl}/api/market/symbols`, {
        headers: { 'X-Forwarded-For': '203.0.113.3, 127.0.1, 127.0.0.1'.replace('127.0.1,', '127.0.0.1,') },
      });
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(r3.status).toBe(429);
    });
  });

  it('S2: uses Settings-selected models or verified DEFAULT_AI_MODELS and ignores *_MODEL env overrides across all providers', async () => {
    const providerSpecs: Array<{ provider: AiProviderId; envVar: string; customModel: string }> = [
      { provider: 'GEMINI', envVar: 'GEMINI_MODEL', customModel: 'gemini-4-neon' },
      { provider: 'ANTHROPIC', envVar: 'ANTHROPIC_MODEL', customModel: 'claude-opus-5-5' },
      { provider: 'OPENAI', envVar: 'OPENAI_MODEL', customModel: 'gpt-6.2-astra' },
      { provider: 'OPENROUTER', envVar: 'OPENROUTER_MODEL', customModel: 'deepseek/deepseek-r1' },
      { provider: 'DEEPSEEK', envVar: 'DEEPSEEK_MODEL', customModel: 'deepseek-reasoner' },
      { provider: 'GROQ', envVar: 'GROQ_MODEL', customModel: 'llama-3.1-8b-instant' },
      { provider: 'NVIDIA', envVar: 'NVIDIA_MODEL', customModel: 'meta/llama-3.3-70b-instruct' },
      { provider: 'CUSTOM', envVar: 'CUSTOM_MODEL', customModel: 'qwen2.5:14b' },
    ];

    const recordedCalls: Array<{ url: string; model: string }> = [];

    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      const body = init?.body ? JSON.parse(init.body.toString()) : {};
      recordedCalls.push({ url, model: body.model });
      if (url.includes('anthropic.com')) {
        return new Response(JSON.stringify({ content: [{ text: 'anthropic ok' }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: 'openai-compat ok' } }] }), { status: 200 });
    }) as typeof fetch;

    const mockGeminiFactory = () => ({
      models: {
        generateContent: async (params: any) => {
          recordedCalls.push({ url: 'gemini-sdk', model: params.model });
          return { text: 'gemini ok', candidates: [] };
        },
      },
    });

    await withServer(
      { fetchImpl: mockFetch, geminiClientFactory: mockGeminiFactory },
      async (baseUrl) => {
        for (const spec of providerSpecs) {
          // Env overrides must be ignored when resolving default model
          process.env[spec.envVar] = 'ignored-env-model';

          const defaultRes = await fetch(`${baseUrl}/api/ai/chat`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-ai-provider': spec.provider,
              'x-ai-api-key': 'test-key-123',
            },
            body: JSON.stringify({ userMessage: 'ping' }),
          });
          expect(defaultRes.status).toBe(200);

          const customRes = await fetch(`${baseUrl}/api/ai/chat`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-ai-provider': spec.provider,
              'x-ai-api-key': 'test-key-123',
              'x-ai-model': spec.customModel,
            },
            body: JSON.stringify({ userMessage: 'ping' }),
          });
          expect(customRes.status).toBe(200);
          const okJson: any = await customRes.json();
          expect(okJson.reply).toBeTruthy();
        }
      }
    );

    const expectedModels = providerSpecs.flatMap((p) => [DEFAULT_AI_MODELS[p.provider], p.customModel]);
    expect(recordedCalls.map((c) => c.model)).toEqual(expectedModels);
  });

  it('S3.1: verifies title-domain and bounded HTTPS redirect chunks against recorded Gemini fixture, rejecting fabricated hosts', async () => {
    process.env.GEMINI_MODEL = 'gemini-4-hydrogen';

    const redirectFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      expect(init?.method).toBe('HEAD');
      expect(init?.redirect).toBe('manual');
      if (url === 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQH_bloomberg_redirect_002') {
        return new Response(null, {
          status: 302,
          headers: { Location: 'https://bloomberg.com/redirect-step-1' },
        });
      }
      if (url === 'https://bloomberg.com/redirect-step-1') {
        return new Response(null, {
          status: 301,
          headers: { Location: 'https://www.bloomberg.com/news/articles/eurusd-pmi-2026' },
        });
      }
      return new Response(null, { status: 200 });
    }) as typeof fetch;

    const publicLookup = async () => ['93.184.216.34'];

    const textPayload = groundingFixture.candidates[0].content.parts[0].text;
    const groundingChunks = groundingFixture.candidates[0].groundingMetadata.groundingChunks;

    await withServer(
      {
        fetchImpl: redirectFetch,
        lookupImpl: publicLookup,
        geminiClientFactory: () => ({
          models: {
            generateContent: async () => ({
              text: textPayload,
              candidates: [{ groundingMetadata: { groundingChunks } }],
            }),
          },
        }),
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/news/live`, {
          headers: {
            'x-ai-provider': 'GEMINI',
            'x-ai-api-key': 'client-gemini-key',
          },
        });
        expect(res.status).toBe(200);
        const body: any = await res.json();
        expect(body.news).toHaveLength(3);

        const reuters = body.news.find((n: any) => n.id === 'news-reuters-1');
        const bloomberg = body.news.find((n: any) => n.id === 'news-bloomberg-2');
        const fake = body.news.find((n: any) => n.id === 'news-fake-3');

        expect(reuters.sourceFacts.verificationStatus).toBe('VERIFIED_ORIGINAL_SOURCE');
        expect(bloomberg.sourceFacts.verificationStatus).toBe('VERIFIED_ORIGINAL_SOURCE');
        expect(fake.sourceFacts.verificationStatus).toBe('UNVERIFIED_AI_ANALYSIS');
      }
    );
  });

  it('S3.2: safe redirect resolver blocks non-HTTPS targets, private IPs, DNS rebinding, and >3 hops', async () => {
    const publicLookup = async () => ['93.184.216.34'];

    // Non-HTTPS redirect rejected
    const httpRedirectFetch = (async () =>
      new Response(null, { status: 302, headers: { Location: 'http://reuters.com/insecure' } })) as typeof fetch;
    const resHttp = await resolveRedirectSafely(
      'https://vertexaisearch.cloud.google.com/grounding-api-redirect/test',
      { fetchFn: httpRedirectFetch, lookupFn: publicLookup }
    );
    expect(resHttp.resolvedUri).toBeNull();

    // Private IP target rejected
    const ssrfFetch = (async () =>
      new Response(null, { status: 302, headers: { Location: 'https://169.254.169.254/latest/meta-data/' } })) as typeof fetch;
    const resSsrf = await resolveRedirectSafely(
      'https://vertexaisearch.cloud.google.com/grounding-api-redirect/test',
      { fetchFn: ssrfFetch, lookupFn: publicLookup }
    );
    expect(resSsrf.resolvedUri).toBeNull();

    // DNS rebinding to private IP rejected
    const dnsRebindLookup = async (host: string) => (host === 'evil.rebind.test' ? ['10.0.0.5'] : ['93.184.216.34']);
    const rebindFetch = (async () =>
      new Response(null, { status: 302, headers: { Location: 'https://evil.rebind.test/secret' } })) as typeof fetch;
    const resRebind = await resolveRedirectSafely(
      'https://vertexaisearch.cloud.google.com/grounding-api-redirect/test',
      { fetchFn: rebindFetch, lookupFn: dnsRebindLookup }
    );
    expect(resRebind.resolvedUri).toBeNull();

    // >3 redirect hops rejected
    let hop = 0;
    const tooManyHopsFetch = (async () => {
      hop += 1;
      return new Response(null, { status: 302, headers: { Location: `https://example.com/hop/${hop}` } });
    }) as typeof fetch;
    const resHops = await resolveRedirectSafely(
      'https://vertexaisearch.cloud.google.com/grounding-api-redirect/test',
      { fetchFn: tooManyHopsFetch, lookupFn: publicLookup, maxHops: 3 }
    );
    expect(resHops.resolvedUri).toBeNull();
  });

  it('S4.1: ignores GEMINI_API_KEY and ALLOW_SERVER_KEY_FALLBACK completely and directs users to Settings', async () => {
    process.env.GEMINI_API_KEY = 'SERVER_SECRET_KEY';
    process.env.ALLOW_SERVER_KEY_FALLBACK = 'true';
    process.env.GEMINI_MODEL = 'gemini-4-hydrogen';

    const mockGeminiFactory = () => ({
      models: {
        generateContent: async () => ({ text: 'should never run', candidates: [] }),
      },
    });

    await withServer({ geminiClientFactory: mockGeminiFactory }, async (baseUrl) => {
      const blockedChat = await fetch(`${baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userMessage: 'hello' }),
      });
      expect(blockedChat.status).toBe(401);
      const blockedJson: any = await blockedChat.json();
      expect(blockedJson.error).toContain('Settings');

      const blockedNews = await fetch(`${baseUrl}/api/news/live`);
      expect(blockedNews.status).toBe(200);
      const newsJson: any = await blockedNews.json();
      expect(newsJson.isLiveGrounded).toBe(false);
      expect(newsJson.watchdogStatus).toContain('Settings');

      // Explicit client key succeeds in local mode
      const okChat = await fetch(`${baseUrl}/api/ai/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-ai-provider': 'GEMINI',
          'x-ai-api-key': 'client-key-abc',
        },
        body: JSON.stringify({ userMessage: 'hello' }),
      });
      expect(okChat.status).toBe(200);
    });
  });

  it('S4.2: validates /api/market/* inputs with Zod (400 field-level errors) and enforces per-route body limits (413)', async () => {
    await withServer({}, async (baseUrl) => {
      // Bad symbol
      const rSym = await fetch(`${baseUrl}/api/market/candles?symbol=../etc/passwd&interval=5m`);
      expect(rSym.status).toBe(400);
      const bSym: any = await rSym.json();
      expect(JSON.stringify(bSym)).toMatch(/symbol/i);

      // Disallowed interval
      const rInt = await fetch(`${baseUrl}/api/market/candles?symbol=EUR/USD&interval=2m`);
      expect(rInt.status).toBe(400);
      const bInt: any = await rInt.json();
      expect(JSON.stringify(bInt)).toMatch(/interval/i);

      // start >= end
      const rOrder = await fetch(
        `${baseUrl}/api/market/candles?symbol=EUR/USD&interval=5m&start=2026-05-10&end=2026-05-01`
      );
      expect(rOrder.status).toBe(400);
      const bOrder: any = await rOrder.json();
      expect(JSON.stringify(bOrder)).toMatch(/start/i);

      // Excess date range (> 1100 days)
      const rRange = await fetch(
        `${baseUrl}/api/market/candles?symbol=EUR/USD&interval=1h&start=2015-01-01&end=2026-01-01`
      );
      expect(rRange.status).toBe(400);
      const bRange: any = await rRange.json();
      expect(JSON.stringify(bRange)).toMatch(/range|maximum/i);

      // Bad quotes symbol param
      const rQuotes = await fetch(`${baseUrl}/api/market/quotes?symbols=BAD$PAIR`);
      expect(rQuotes.status).toBe(400);

      // Per-route body limits -> 413
      const hugeTranslate = await fetch(`${baseUrl}/api/strategy/translate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plainTextStrategy: 'A'.repeat(80 * 1024) }),
      });
      expect(hugeTranslate.status).toBe(413);

      const hugeVerify = await fetch(`${baseUrl}/api/news/verify-source`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://reuters.com', headline: 'X'.repeat(40 * 1024) }),
      });
      expect(hugeVerify.status).toBe(413);
    });
  });

  it('S5: enforces strict Bearer authentication (401 on anonymous or invalid tokens) when Supabase is active', async () => {
    const fakeSupabase = {
      auth: {
        getUser: async (token: string) =>
          token === 'valid-jwt'
            ? { data: { user: { id: 'user-s5', email: 's5@example.com' } }, error: null }
            : { data: { user: null }, error: new Error('invalid token') },
      },
    } as any;

    await withServer(
      {
        supabaseClient: fakeSupabase,
        vaultMasterKey: TEST_MASTER_KEY,
        secretStore: new InMemorySecretStore(),
      },
      async (baseUrl) => {
      const anonRes = await fetch(`${baseUrl}/api/market/symbols`);
      expect(anonRes.status).toBe(401);

      const badHeaderRes = await fetch(`${baseUrl}/api/market/symbols`, {
        headers: { Authorization: 'Basic abc123' },
      });
      expect(badHeaderRes.status).toBe(401);

      const badBearerRes = await fetch(`${baseUrl}/api/market/symbols`, {
        headers: { Authorization: 'Bearer not-a-valid-jwt' },
      });
      expect(badBearerRes.status).toBe(401);

      const validRes = await fetch(`${baseUrl}/api/market/symbols`, {
        headers: { Authorization: 'Bearer valid-jwt' },
      });
      expect(validRes.status).toBe(200);
    });
  });

  it('S6: GET /api/news/wire streams and normalizes public RSS feeds without API keys', async () => {
    const sampleRss = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0">
        <channel>
          <item>
            <title><![CDATA[Gold XAU breaks higher ahead of Fed CPI decision - Reuters]]></title>
            <link>https://example.com/gold-cpi</link>
            <pubDate>Mon, 23 Nov 2026 12:30:00 GMT</pubDate>
            <description><![CDATA[Spot gold &amp; EUR/USD react to U.S. inflation expectations.]]></description>
          </item>
          <item>
            <title><![CDATA[Gold XAU breaks higher ahead of Fed CPI decision - Reuters]]></title>
            <link>https://example.com/gold-cpi-dup</link>
            <pubDate>Mon, 23 Nov 2026 12:30:00 GMT</pubDate>
            <description><![CDATA[Duplicate item should be deduplicated.]]></description>
          </item>
          <item>
            <title>Tokyo equities edge steady on calmer yen trading</title>
            <link>https://example.com/tokyo</link>
            <pubDate>Mon, 23 Nov 2026 10:00:00 GMT</pubDate>
            <description>USD/JPY consolidates quietly.</description>
          </item>
        </channel>
      </rss>`;

    const mockRssFetch = (async () =>
      new Response(sampleRss, {
        status: 200,
        headers: { 'Content-Type': 'application/rss+xml' },
      })) as typeof fetch;

    await withServer(
      {
        fetchImpl: mockRssFetch,
        publicNewsFeeds: [{ name: 'Mock Macro Wire', url: 'https://feeds.example.com/rss' }],
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/news/wire`);
        expect(res.status).toBe(200);
        const body: any = await res.json();
        expect(body.success).toBe(true);
        expect(body.isLiveStream).toBe(true);
        expect(body.items).toHaveLength(2);
        expect(body.items[0].title).toBe('Gold XAU breaks higher ahead of Fed CPI decision');
        expect(body.items[0].publisher).toBe('Reuters');
        expect(body.items[0].impact).toBe('HIGH');
        expect(body.items[0].affectedAssets).toEqual(expect.arrayContaining(['XAU/USD', 'EUR/USD']));
        expect(body.items[1].affectedAssets).toContain('USD/JPY');
      }
    );
  });

  it('S6b: GET /api/news/wire works from non-loopback proxy/LAN in local mode and decodes hex XML entities & Atom feeds', async () => {
    const atomAndHexFeed = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <title>Gold&#x2019;s rally accelerates &amp; EUR/USD steadies</title>
          <link href="https://example.com/atom-gold" />
          <updated>2026-12-17T14:20:00Z</updated>
          <summary>Macro update&nbsp;on gold.</summary>
        </entry>
      </feed>`;

    const app = createApp({
      fetchImpl: (async () => new Response(atomAndHexFeed, { status: 200 })) as typeof fetch,
      publicNewsFeeds: [{ name: 'Atom Macro', url: 'https://feeds.example.com/atom' }],
    });

    const server = http.createServer((req, res) => {
      Object.defineProperty(req.socket, 'remoteAddress', {
        value: '192.168.1.44',
        configurable: true,
      });
      app(req, res);
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as AddressInfo;

    try {
      const wireRes = await fetch(`http://127.0.0.1:${addr.port}/api/news/wire`);
      expect(wireRes.status).toBe(200);
      const wireJson: any = await wireRes.json();
      expect(wireJson.isLiveStream).toBe(true);
      expect(wireJson.items).toHaveLength(1);
      expect(wireJson.items[0].title).toBe('Gold’s rally accelerates & EUR/USD steadies');
      expect(wireJson.items[0].url).toBe('https://example.com/atom-gold');
      expect(wireJson.items[0].summary).toBe('Macro update on gold.');
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });
});
