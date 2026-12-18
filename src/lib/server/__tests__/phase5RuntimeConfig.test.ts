// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { createApp, CreateAppOptions } from '../app';
import { InMemorySecretStore } from '../vault';
import { parseAllowedAiHostsHeader } from '../security';
import { redactSecrets, sanitizeSnippet } from '../safeFetch';
import {
  initSupabaseRuntime,
  reinitializeSupabase,
  resetSupabaseRuntimeForTests,
  getIsSupabaseConfigured,
  activeSupabaseUrl,
  getAuthCallbackUrl,
} from '../../supabase';

const TEST_MASTER_KEY = Buffer.alloc(32, 0x55).toString('base64');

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

describe('Phase 5: Runtime Public Config, Settings Headers, Gemini AbortController & Redaction', () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;
  const originalWindow = (globalThis as any).window;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.VITE_SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    resetSupabaseRuntimeForTests();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = originalWindow;
    }
    resetSupabaseRuntimeForTests();
  });

  it('serves GET /api/public-config without auth and never leaks service-role or master keys', async () => {
    process.env.SUPABASE_URL = 'https://odin-runtime.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'anon-runtime-key-public';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'super-secret-service-role-key';

    await withServer(
      {
        supabaseClient: makeFakeSupabase({ 'tok-1': { id: 'u1' } }),
        vaultMasterKey: TEST_MASTER_KEY,
        secretStore: new InMemorySecretStore(),
      },
      async (baseUrl) => {
        const res = await originalFetch(`${baseUrl}/api/public-config`);
        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('no-store');
        const body: any = await res.json();
        expect(body).toEqual({
          supabaseUrl: 'https://odin-runtime.supabase.co',
          supabaseAnonKey: 'anon-runtime-key-public',
          cloudAuthEnabled: true,
        });
        expect(JSON.stringify(body)).not.toContain('super-secret-service-role-key');
        expect(JSON.stringify(body)).not.toContain(TEST_MASTER_KEY);
      }
    );
  });

  it('omits placeholder SUPABASE_URL / SUPABASE_ANON_KEY from /api/public-config', async () => {
    process.env.SUPABASE_URL = 'https://your-project.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'your-anon-key';

    await withServer({}, async (baseUrl) => {
      const res = await originalFetch(`${baseUrl}/api/public-config`);
      expect(res.status).toBe(200);
      const body: any = await res.json();
      expect(body).toEqual({
        supabaseUrl: '',
        supabaseAnonKey: '',
        cloudAuthEnabled: false,
      });
    });
  });

  it('hydrates Supabase client lazily from /api/public-config and supports Settings overrides', async () => {
    (globalThis as any).window = {
      location: { origin: 'https://odin-app.example.com' },
      localStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
      },
    };

    let fetchCalls = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      expect(input.toString()).toBe('/api/public-config');
      fetchCalls += 1;
      return new Response(
        JSON.stringify({
          supabaseUrl: 'https://runtime-loaded.supabase.co',
          supabaseAnonKey: 'runtime-anon-key-123',
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const runtimeResult = await initSupabaseRuntime();
    expect(runtimeResult).toEqual({
      configured: true,
      url: 'https://runtime-loaded.supabase.co',
    });
    expect(getIsSupabaseConfigured()).toBe(true);
    expect(activeSupabaseUrl).toBe('https://runtime-loaded.supabase.co');
    expect(fetchCalls).toBe(1);

    // Settings override replaces client without fetching /api/public-config again
    const overrideResult = await reinitializeSupabase({
      url: 'https://custom-user-project.supabase.co/',
      anonKey: 'user-override-anon-key',
    });
    expect(overrideResult).toEqual({
      configured: true,
      url: 'https://custom-user-project.supabase.co',
    });
    expect(activeSupabaseUrl).toBe('https://custom-user-project.supabase.co');
    expect(fetchCalls).toBe(1);
    expect(getAuthCallbackUrl()).toBe('https://odin-app.example.com/');
  });

  it('falls back to static build Supabase public config on GitHub Pages when /api/public-config returns 404, but respects server cloudAuthEnabled: false', async () => {
    (globalThis as any).window = {
      location: { origin: 'https://trippleaisysytems.github.io' },
      localStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
      },
    };
    (globalThis as any).__ODIN_STATIC_PUBLIC_CONFIG__ = {
      supabaseUrl: 'https://static-ghpages.supabase.co',
      supabaseAnonKey: 'sb_publishable_static_pages_key',
      cloudAuthEnabled: true,
    };

    try {
      // Static host returns 404 HTML for /api/public-config
      globalThis.fetch = (async () =>
        new Response('<!doctype html><html><body>Not Found</body></html>', { status: 404 })) as typeof fetch;

      const staticRes = await initSupabaseRuntime(undefined, { forceRefresh: true });
      expect(staticRes).toEqual({
        configured: true,
        url: 'https://static-ghpages.supabase.co',
      });
      expect(getIsSupabaseConfigured()).toBe(true);

      // Express server explicitly reporting cloudAuthEnabled: false must not be overridden
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({ supabaseUrl: '', supabaseAnonKey: '', cloudAuthEnabled: false }),
          { status: 200 }
        )) as typeof fetch;

      const disabledRes = await initSupabaseRuntime(undefined, { forceRefresh: true });
      expect(disabledRes).toEqual({
        configured: false,
        url: '',
      });
      expect(getIsSupabaseConfigured()).toBe(false);
    } finally {
      delete (globalThis as any).__ODIN_STATIC_PUBLIC_CONFIG__;
    }
  });

  it('parses x-ai-allowed-hosts safely and enforces SSRF / host checks across local and cloud modes', async () => {
    expect(
      parseAllowedAiHostsHeader(
        'gateway.myfirm.com, http://127.0.0.1, localhost, 169.254.169.254, bad/path, valid-2.ai.org'
      )
    ).toEqual(['gateway.myfirm.com', 'valid-2.ai.org']);

    const mockFetch = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: 'custom host ok' } }] }), {
        status: 200,
      })) as typeof fetch;

    const secretStore = new InMemorySecretStore();
    await withServer(
      {
        supabaseClient: makeFakeSupabase({ 'tok-alice': { id: 'alice' } }),
        vaultMasterKey: TEST_MASTER_KEY,
        secretStore,
        fetchImpl: mockFetch,
        lookupImpl: async () => ['93.184.216.34'],
      },
      async (baseUrl) => {
        // Without x-ai-allowed-hosts, custom HTTPS host fails 400
        const deniedRes = await originalFetch(`${baseUrl}/api/secrets/ai`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-alice',
          },
          body: JSON.stringify({
            provider: 'OPENAI',
            apiKey: 'sk-test-allowed-1234',
            model: 'gpt-6.2-sol',
            baseUrl: 'https://gateway.myfirm.com/v1',
          }),
        });
        expect(deniedRes.status).toBe(400);

        // With x-ai-allowed-hosts from Settings, save succeeds and AI chat succeeds
        const saveRes = await originalFetch(`${baseUrl}/api/secrets/ai`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-alice',
            'x-ai-allowed-hosts': 'gateway.myfirm.com',
          },
          body: JSON.stringify({
            provider: 'OPENAI',
            apiKey: 'sk-test-allowed-1234',
            model: 'gpt-6.2-sol',
            baseUrl: 'https://gateway.myfirm.com/v1',
          }),
        });
        expect(saveRes.status).toBe(200);

        const chatRes = await originalFetch(`${baseUrl}/api/ai/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-alice',
            'x-ai-allowed-hosts': 'gateway.myfirm.com',
          },
          body: JSON.stringify({ userMessage: 'ping' }),
        });
        expect(chatRes.status).toBe(200);
        const chatJson: any = await chatRes.json();
        expect(chatJson.reply).toBe('custom host ok');

        // Loopback CUSTOM endpoint forbidden in Cloud mode
        const loopbackSave = await originalFetch(`${baseUrl}/api/secrets/ai`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-alice',
          },
          body: JSON.stringify({
            provider: 'CUSTOM',
            model: 'llama3',
            baseUrl: 'http://localhost:11434/v1',
          }),
        });
        expect(loopbackSave.status).toBe(400);
      }
    );
  });

  it('supports user-configured x-news-feeds in GET /api/news/wire and blocks SSRF feed URLs', async () => {
    const sampleRss = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel>
        <item>
          <title>ECB signals steady rates ahead of CPI</title>
          <link>https://macro.example.com/ecb</link>
          <pubDate>Tue, 24 Nov 2026 09:00:00 GMT</pubDate>
          <description>EUR/USD steadies.</description>
        </item>
      </channel></rss>`;

    const fetchedUrls: string[] = [];
    const mockFetch = (async (input: RequestInfo | URL) => {
      fetchedUrls.push(input.toString());
      return new Response(sampleRss, { status: 200 });
    }) as typeof fetch;

    await withServer(
      {
        fetchImpl: mockFetch,
        lookupImpl: async () => ['93.184.216.34'],
      },
      async (baseUrl) => {
        const okRes = await originalFetch(`${baseUrl}/api/news/wire`, {
          headers: {
            'x-news-feeds': JSON.stringify([
              { name: 'Custom Macro Wire', url: 'https://feeds.custom-macro.example/rss' },
            ]),
          },
        });
        expect(okRes.status).toBe(200);
        const okJson: any = await okRes.json();
        expect(okJson.items).toHaveLength(1);
        expect(okJson.items[0].publisher).toBe('Custom Macro Wire');
        expect(fetchedUrls).toEqual(['https://feeds.custom-macro.example/rss']);

        // Private metadata SSRF attempt rejected with 400
        const ssrfRes = await originalFetch(`${baseUrl}/api/news/wire`, {
          headers: {
            'x-news-feeds': JSON.stringify([
              { name: 'Metadata', url: 'https://169.254.169.254/latest/meta-data/' },
            ]),
          },
        });
        expect(ssrfRes.status).toBe(400);
      }
    );
  });

  it('aborts Gemini requests cleanly with AbortController on timeout and redacts HTML/secrets in errors', async () => {
    let sawAbortSignal: AbortSignal | undefined;
    let abortedObserved = false;

    const abortingGeminiFactory = () => ({
      models: {
        generateContent: (params: any) => {
          sawAbortSignal = params?.config?.abortSignal;
          return new Promise((_resolve, reject) => {
            sawAbortSignal?.addEventListener('abort', () => {
              abortedObserved = true;
              reject(new Error('Aborted by controller with secret AIzaSySecretKey123456789'));
            });
          });
        },
      },
    });

    await withServer(
      {
        geminiClientFactory: abortingGeminiFactory,
        aiRouteTimeoutMs: 50,
      },
      async (baseUrl) => {
        const res = await originalFetch(`${baseUrl}/api/ai/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-ai-provider': 'GEMINI',
            'x-ai-api-key': 'AIzaSyClientSecretKey12345',
          },
          body: JSON.stringify({ userMessage: 'timeout test' }),
        });
        expect(res.status).toBe(504);
        const body: any = await res.json();
        expect(body.error).toContain('timed out');
        expect(body.error).not.toContain('AIzaSy');
        expect(sawAbortSignal).toBeDefined();
        expect(abortedObserved).toBe(true);
      }
    );

    // Direct unit checks for enhanced redactSecrets / sanitizeSnippet
    const leaked =
      'Error x-ai-api-key=secret-abc Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.sig999 gsk_abcd12345678 xai-secret987654';
    const cleaned = redactSecrets(leaked);
    expect(cleaned).not.toContain('eyJhbGci');
    expect(cleaned).not.toContain('gsk_abcd12345678');
    expect(cleaned).not.toContain('xai-secret987654');
    expect(cleaned).toContain('[REDACTED_JWT]');
    expect(cleaned).toContain('[REDACTED_KEY]');

    const htmlErr = '<!DOCTYPE html><html><body><h1>502 Bad Gateway</h1><p>Secret sk-proj-99999999</p></body></html>';
    expect(sanitizeSnippet(htmlErr, 'Upstream error')).toBe('[HTML error response omitted]');
  });
});
