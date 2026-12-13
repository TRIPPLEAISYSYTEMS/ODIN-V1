// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { createApp, CreateAppOptions } from '../app';
import { InMemorySecretStore, SecretsVault, loadMasterKeyring } from '../vault';

const TEST_MASTER_KEY = Buffer.alloc(32, 0x33).toString('base64');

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

describe('Phase 2: Mandatory Cloud Auth, Per-User Rate Limiting, CSP & AI Concurrency Guards', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.SUPABASE_URL;
    delete process.env.VITE_SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.TRUST_PROXY_HOPS;
    delete process.env.RATE_LIMIT_MAX;
    process.env.GEMINI_MODEL = 'gemini-4-hydrogen';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('requires valid Bearer token on all /api/* routes in cloud mode except /api/healthz', async () => {
    const fakeSupabase = makeFakeSupabase({
      'tok-alice': { id: 'user-alice', email: 'alice@example.com' },
    });

    await withServer(
      {
        supabaseClient: fakeSupabase,
        vaultMasterKey: TEST_MASTER_KEY,
        secretStore: new InMemorySecretStore(),
      },
      async (baseUrl) => {
      // Health checks remain accessible
      expect((await fetch(`${baseUrl}/healthz`)).status).toBe(200);
      expect((await fetch(`${baseUrl}/api/healthz`)).status).toBe(200);

      // Every other /api/* route fails 401 when unauthenticated
      const endpoints: Array<{ path: string; method?: string; body?: any }> = [
        { path: '/api/market/symbols' },
        { path: '/api/market/quotes?symbols=EUR/USD' },
        { path: '/api/news/wire' },
        { path: '/api/calendar/events' },
        { path: '/api/ai/chat', method: 'POST', body: { userMessage: 'hi' } },
        { path: '/api/alerts/evaluate', method: 'POST', body: { alerts: [] } },
      ];

      for (const ep of endpoints) {
        const res = await fetch(`${baseUrl}${ep.path}`, {
          method: ep.method || 'GET',
          headers: ep.body ? { 'Content-Type': 'application/json' } : undefined,
          body: ep.body ? JSON.stringify(ep.body) : undefined,
        });
        expect(res.status, `expected 401 for unauthenticated ${ep.path}`).toBe(401);
      }

      // Valid Bearer token succeeds
      const authed = await fetch(`${baseUrl}/api/market/symbols`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(authed.status).toBe(200);
    });
  });

  it('keys rate limiter by req.user.id when authenticated so users do not share IP buckets or bypass via IP headers', async () => {
    const fakeSupabase = makeFakeSupabase({
      'tok-alice': { id: 'user-alice' },
      'tok-bob': { id: 'user-bob' },
    });

    await withServer(
      {
        supabaseClient: fakeSupabase,
        vaultMasterKey: TEST_MASTER_KEY,
        secretStore: new InMemorySecretStore(),
        rateLimitMax: 2,
        trustProxyHops: 1,
      },
      async (baseUrl) => {
        // Alice exhausts her 2-request bucket even while changing X-Forwarded-For IP
        const a1 = await fetch(`${baseUrl}/api/market/symbols`, {
          headers: { Authorization: 'Bearer tok-alice', 'X-Forwarded-For': '198.51.100.1' },
        });
        const a2 = await fetch(`${baseUrl}/api/market/symbols`, {
          headers: { Authorization: 'Bearer tok-alice', 'X-Forwarded-For': '198.51.100.2' },
        });
        const a3 = await fetch(`${baseUrl}/api/market/symbols`, {
          headers: { Authorization: 'Bearer tok-alice', 'X-Forwarded-For': '198.51.100.3' },
        });

        expect(a1.status).toBe(200);
        expect(a2.status).toBe(200);
        expect(a3.status).toBe(429);

        // Bob on the exact same IP still has his own fresh bucket
        const b1 = await fetch(`${baseUrl}/api/market/symbols`, {
          headers: { Authorization: 'Bearer tok-bob', 'X-Forwarded-For': '198.51.100.1' },
        });
        expect(b1.status).toBe(200);
      }
    );
  });

  it('rejects X-Forwarded-For: 127.0.0.1 spoof from a non-loopback peer when TRUST_PROXY_HOPS=0 in local mode', async () => {
    process.env.TRUST_PROXY_HOPS = '0';
    const app = createApp();

    // Wrap server to simulate a non-loopback remote socket IP on IncomingMessage
    const server = http.createServer((req, res) => {
      Object.defineProperty(req.socket, 'remoteAddress', {
        value: '203.0.113.50',
        configurable: true,
      });
      app(req, res);
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as AddressInfo;

    try {
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/market/symbols`, {
        headers: { 'X-Forwarded-For': '127.0.0.1' },
      });
      expect(res.status).toBe(403);
      const body: any = await res.json();
      expect(body.error).toMatch(/loopback/i);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });

  it('sets a strict Content-Security-Policy header including runtime Supabase origin', async () => {
    process.env.SUPABASE_URL = 'https://xyzproj.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'anon-key-placeholder';

    await withServer(
      {
        supabaseClient: makeFakeSupabase({ 'tok-1': { id: 'u1' } }),
        vaultMasterKey: TEST_MASTER_KEY,
        secretStore: new InMemorySecretStore(),
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/healthz`);
        expect(res.status).toBe(200);
        const csp = res.headers.get('content-security-policy') || '';
        expect(csp).toContain("default-src 'self'");
        expect(csp).toContain("script-src 'self' https://s3.tradingview.com");
        expect(csp).toContain("style-src 'self' 'unsafe-inline' https://fonts.googleapis.com");
        expect(csp).toContain('https://fonts.gstatic.com');
        expect(csp).toContain("connect-src 'self' https://xyzproj.supabase.co");
        expect(csp).toContain('frame-src https://*.tradingview.com');
        expect(csp).toContain("img-src 'self' data: blob: https://xyzproj.supabase.co");
        expect(csp).toContain("object-src 'none'");
        expect(csp).toContain("base-uri 'self'");
        expect(csp).toContain(
          "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com https://*.usercontent.goog"
        );
        expect(res.headers.get('x-frame-options')).toBeNull();
      }
    );
  });

  it('enforces per-user concurrency limits and timeouts on AI routes without leaking slots', async () => {
    const fakeSupabase = makeFakeSupabase({
      'tok-alice': { id: 'user-alice' },
      'tok-bob': { id: 'user-bob' },
    });

    let releasePending!: () => void;
    let firstStarted!: () => void;
    const firstStartedPromise = new Promise<void>((r) => (firstStarted = r));
    const pendingGate = new Promise<void>((r) => (releasePending = r));

    let callIndex = 0;
    const mockGeminiFactory = () => ({
      models: {
        generateContent: async () => {
          callIndex += 1;
          if (callIndex === 1) {
            firstStarted();
            await pendingGate;
          }
          return { text: 'ai ok', candidates: [] };
        },
      },
    });

    const secretStore = new InMemorySecretStore();
    const vault = new SecretsVault(
      secretStore,
      loadMasterKeyring({ ODIN_MASTER_KEY: TEST_MASTER_KEY })
    );
    await vault.saveSecret({
      userId: 'user-alice',
      kind: 'ai',
      secretPayload: { provider: 'GEMINI', apiKey: 'alice-vault-key', model: 'gemini-4-hydrogen', baseUrl: '' },
      primarySecretForLast4: 'alice-vault-key',
    });
    await vault.saveSecret({
      userId: 'user-bob',
      kind: 'ai',
      secretPayload: { provider: 'GEMINI', apiKey: 'bob-vault-key', model: 'gemini-4-hydrogen', baseUrl: '' },
      primarySecretForLast4: 'bob-vault-key',
    });

    await withServer(
      {
        supabaseClient: fakeSupabase,
        vaultMasterKey: TEST_MASTER_KEY,
        secretStore,
        geminiClientFactory: mockGeminiFactory,
        aiMaxConcurrency: 1,
        aiRouteTimeoutMs: 5000,
      },
      async (baseUrl) => {
        // Start Alice's in-flight request (uses vault credentials, not headers)
        const p1 = fetch(`${baseUrl}/api/ai/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-alice',
          },
          body: JSON.stringify({ userMessage: 'first' }),
        });

        await firstStartedPromise;

        // Second concurrent request from Alice -> 429
        const p2 = await fetch(`${baseUrl}/api/ai/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-alice',
          },
          body: JSON.stringify({ userMessage: 'second' }),
        });
        expect(p2.status).toBe(429);

        // Bob is NOT blocked by Alice's concurrency slot
        const pBob = await fetch(`${baseUrl}/api/ai/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-bob',
          },
          body: JSON.stringify({ userMessage: 'bob' }),
        });
        expect(pBob.status).toBe(200);

        // Release Alice's first request -> slot frees and next request succeeds
        releasePending();
        const r1 = await p1;
        expect(r1.status).toBe(200);

        const p3 = await fetch(`${baseUrl}/api/ai/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-alice',
          },
          body: JSON.stringify({ userMessage: 'third' }),
        });
        expect(p3.status).toBe(200);
      }
    );

    // Timeout enforcement returns 504
    const hangingGeminiFactory = () => ({
      models: {
        generateContent: () => new Promise(() => {}),
      },
    });
    await withServer(
      {
        supabaseClient: fakeSupabase,
        vaultMasterKey: TEST_MASTER_KEY,
        secretStore,
        geminiClientFactory: hangingGeminiFactory,
        aiMaxConcurrency: 1,
        aiRouteTimeoutMs: 60,
      },
      async (baseUrl) => {
        const timeoutRes = await fetch(`${baseUrl}/api/ai/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-alice',
          },
          body: JSON.stringify({ userMessage: 'hang' }),
        });
        expect(timeoutRes.status).toBe(504);
      }
    );
  });
});
