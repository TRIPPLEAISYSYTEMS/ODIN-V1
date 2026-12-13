// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import {
  isPrivateIp,
  safeFetch,
  SafeFetchError,
  redactSecrets,
  sanitizeSnippet,
} from '../safeFetch';
import { deliverSignedWebhook } from '../alertService';
import { createApp, CreateAppOptions } from '../app';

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

describe('Phase 1: safeFetch SSRF closure, pinning, redirects, timeouts & size caps', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.ECONOMIC_CALENDAR_PROVIDER;
    delete process.env.ECONOMIC_CALENDAR_URL;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('exhaustively detects private, reserved, CGNAT, loopback, IPv4-mapped hex/dotted, decimal, hex, and octal IPs', () => {
    const blocked = [
      '0.0.0.0',
      '10.0.0.1',
      '100.64.0.1',
      '127.0.0.1',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.254',
      '192.0.0.1',
      '192.168.1.1',
      '198.18.0.1',
      '224.0.0.1',
      '240.0.0.1',
      '::',
      '::1',
      '[::1]',
      'fc00::1',
      'fd12:3456:789a::1',
      'fe80::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:a9fe:a9fe',
      '0:0:0:0:0:ffff:7f00:0001',
      'localhost',
      'sub.localhost',
      'metadata.google.internal',
      '2130706433', // 127.0.0.1 decimal
      '2852039166', // 169.254.169.254 decimal
      '0x7f000001', // 127.0.0.1 hex
      '0177.0.0.1', // 127.0.0.1 octal
      '0177.0000.0000.0001',
    ];

    for (const target of blocked) {
      expect(isPrivateIp(target), `expected isPrivateIp(${target}) to be true`).toBe(true);
    }

    const allowedPublic = ['8.8.8.8', '1.1.1.1', '93.184.216.34', '2606:4700:4700::1111', '100.128.0.1', '172.32.0.1'];
    for (const pub of allowedPublic) {
      expect(isPrivateIp(pub), `expected isPrivateIp(${pub}) to be false`).toBe(false);
    }
  });

  it('blocks private IP URLs, obfuscated encodings, http://, credentials, and non-443 ports', async () => {
    const publicLookup = async () => ['93.184.216.34'];
    let fetchCalled = false;
    const spyFetch = (async () => {
      fetchCalled = true;
      return new Response('should not run', { status: 200 });
    }) as typeof fetch;

    const blockedUrls = [
      'https://169.254.169.254/latest/meta-data/',
      'https://localhost/secret',
      'https://[::1]/secret',
      'https://[::ffff:7f00:1]/secret',
      'https://100.64.0.1/internal',
      'https://2130706433/admin',
      'https://0x7f000001/admin',
      'https://0177.0.0.1/admin',
      'http://example.com/insecure',
      'https://user:pass@example.com/auth',
      'https://example.com:8443/custom-port',
    ];

    for (const url of blockedUrls) {
      await expect(
        safeFetch(url, {}, { fetchImpl: spyFetch, lookupFn: publicLookup })
      ).rejects.toBeInstanceOf(SafeFetchError);
    }
    expect(fetchCalled).toBe(false);
  });

  it('allows http://localhost only with explicit allowHttpLoopback in local mode and never in cloud mode', async () => {
    const mockFetch = (async () => new Response('ok', { status: 200 })) as typeof fetch;
    const loopbackLookup = async () => ['127.0.0.1'];

    const resLocal = await safeFetch(
      'http://localhost:11434/v1/chat/completions',
      { method: 'POST' },
      { allowHttpLoopback: true, isCloudMode: false, fetchImpl: mockFetch, lookupFn: loopbackLookup }
    );
    expect(resLocal.status).toBe(200);

    await expect(
      safeFetch(
        'http://localhost:11434/v1/chat/completions',
        { method: 'POST' },
        { allowHttpLoopback: true, isCloudMode: true, fetchImpl: mockFetch, lookupFn: loopbackLookup }
      )
    ).rejects.toThrow(/https|loopback|blocked/i);
  });

  it('blocks a public hostname whose DNS returns a private IP and pins the resolved IP for DNS-rebinding defense', async () => {
    await expect(
      safeFetch(
        'https://rebind.attacker.example/hook',
        {},
        {
          lookupFn: async () => ['93.184.216.34', '10.0.0.8'],
          fetchImpl: (async () => new Response('never')) as typeof fetch,
        }
      )
    ).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });

    // Start a real local server only to assert pinned connection lookup behavior without touching OS network:
    let dnsCalls = 0;
    const lookupSpy = async () => {
      dnsCalls += 1;
      // First lookup returns public IP; even if subsequent DNS would rebind to 127.0.0.1, safeFetch resolves once
      return dnsCalls === 1 ? ['93.184.216.34'] : ['127.0.0.1'];
    };

    const res = await safeFetch(
      'https://api.example.com/v1/test',
      {},
      {
        lookupFn: lookupSpy,
        fetchImpl: (async () => new Response('ok', { status: 200 })) as typeof fetch,
      }
    );
    expect(res.status).toBe(200);
    expect(dnsCalls).toBe(1);
  });

  it('validates every redirect hop, blocks redirects to private hosts, caps at 3 redirects, and strips cross-origin auth headers', async () => {
    const lookupFn = async (host: string) =>
      host === 'internal.target.test' ? ['169.254.169.254'] : ['93.184.216.34'];

    // Redirect to private host blocked
    const redirectPrivateFetch = (async () =>
      new Response(null, { status: 302, headers: { Location: 'https://169.254.169.254/latest/meta-data' } })) as typeof fetch;

    await expect(
      safeFetch('https://public.example.com/start', {}, { lookupFn, fetchImpl: redirectPrivateFetch })
    ).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });

    // Redirect to hostname resolving to private IP blocked
    const redirectRebindFetch = (async () =>
      new Response(null, { status: 302, headers: { Location: 'https://internal.target.test/secret' } })) as typeof fetch;

    await expect(
      safeFetch('https://public.example.com/start', {}, { lookupFn, fetchImpl: redirectRebindFetch })
    ).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });

    // >3 redirects blocked
    let count = 0;
    const loopFetch = (async () => {
      count += 1;
      return new Response(null, { status: 302, headers: { Location: `https://public.example.com/hop/${count}` } });
    }) as typeof fetch;

    await expect(
      safeFetch('https://public.example.com/hop/0', {}, { lookupFn, fetchImpl: loopFetch, maxRedirects: 3 })
    ).rejects.toMatchObject({ code: 'REDIRECT_BLOCKED' });

    // Cross-origin redirect strips Authorization and x-api-key
    let capturedSecondHeaders: Headers | null = null;
    const crossOriginFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = input.toString();
      if (u.includes('origin-a.example')) {
        return new Response(null, { status: 302, headers: { Location: 'https://origin-b.example/dest' } });
      }
      capturedSecondHeaders = new Headers(init?.headers);
      return new Response('done', { status: 200 });
    }) as typeof fetch;

    const okRes = await safeFetch(
      'https://origin-a.example/start',
      { headers: { Authorization: 'Bearer super-secret', 'x-api-key': 'secret-key', 'X-Trace': 'ok' } },
      { lookupFn, fetchImpl: crossOriginFetch }
    );
    expect(okRes.status).toBe(200);
    expect(capturedSecondHeaders!.get('authorization')).toBeNull();
    expect(capturedSecondHeaders!.get('x-api-key')).toBeNull();
    expect(capturedSecondHeaders!.get('x-trace')).toBe('ok');
  });

  it('enforces timeout and response byte cap (both declared and streaming)', async () => {
    const publicLookup = async () => ['93.184.216.34'];

    // Timeout enforcement
    const slowFetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
      await new Promise<void>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err: any = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
      return new Response('never');
    }) as typeof fetch;

    await expect(
      safeFetch('https://public.example.com/slow', {}, { timeoutMs: 40, lookupFn: publicLookup, fetchImpl: slowFetch })
    ).rejects.toMatchObject({ code: 'TIMEOUT' });

    // Content-Length over maxBytes rejected eagerly
    const bigHeaderFetch = (async () =>
      new Response('tiny', { status: 200, headers: { 'Content-Length': '5000' } })) as typeof fetch;

    await expect(
      safeFetch('https://public.example.com/big-hdr', {}, { maxBytes: 100, lookupFn: publicLookup, fetchImpl: bigHeaderFetch })
    ).rejects.toMatchObject({ code: 'BODY_TOO_LARGE' });

    // Streaming body over maxBytes (without Content-Length) rejected mid-stream
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(80));
        controller.enqueue(new Uint8Array(80));
        controller.close();
      },
    });
    const bigStreamFetch = (async () => new Response(stream, { status: 200 })) as typeof fetch;

    const streamedRes = await safeFetch(
      'https://public.example.com/big-stream',
      {},
      { maxBytes: 100, lookupFn: publicLookup, fetchImpl: bigStreamFetch }
    );
    await expect(streamedRes.text()).rejects.toMatchObject({ code: 'BODY_TOO_LARGE' });
  });

  it('redacts secret-looking strings and caps webhook retry attempts at 3 with backoff & deadline', async () => {
    const leaked = 'Upstream rejected sk-ant-api03-SECRETVALUE12345 and AIzaSyDummySecretKey12345 and ?apikey=mysecret99';
    const clean = redactSecrets(leaked);
    expect(clean).not.toContain('SECRETVALUE12345');
    expect(clean).not.toContain('AIzaSyDummySecretKey12345');
    expect(clean).not.toContain('mysecret99');

    expect(sanitizeSnippet('ok   ' + 'sk-live-secret123456789', 'OK', 40)).not.toContain('secret123456789');

    let attempts = 0;
    const alwaysFailFetch = (async () => {
      attempts += 1;
      return new Response('error token Bearer supersecrettoken123456', { status: 500 });
    }) as typeof fetch;

    const log = await deliverSignedWebhook({
      url: 'https://hooks.example.com/webhook',
      alertId: 'a1',
      symbol: 'EUR/USD',
      price: 1.1,
      payload: { event: 'TEST' },
      secretToken: 'hook-sec',
      retryCount: 10, // should be hard-capped to 3 retries => 4 attempts max
      retryBaseDelayMs: 5,
      fetchFn: alwaysFailFetch,
      lookupFn: async () => ['93.184.216.34'],
    });

    expect(log.status).toBe('FAILED');
    expect(log.attempts).toBe(4);
    expect(log.responseSnippet).not.toContain('supersecrettoken123456');
  });

  it('webhook-test against metadata URLs fails with 400 and returns zero upstream response content', async () => {
    let outboundCalled = false;
    const spyFetch = (async () => {
      outboundCalled = true;
      return new Response('ami-id: i-1234567890 secret-iam-creds', { status: 200 });
    }) as typeof fetch;

    await withServer({ fetchImpl: spyFetch, lookupImpl: async () => ['93.184.216.34'] }, async (baseUrl) => {
      for (const metadataUrl of [
        'http://169.254.169.254/latest/meta-data/',
        'https://169.254.169.254/latest/meta-data/',
        'https://metadata.google.internal/computeMetadata/v1/',
      ]) {
        const res = await fetch(`${baseUrl}/api/alerts/webhook-test`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ webhookUrl: metadataUrl, secretToken: 'test' }),
        });
        expect(res.status).toBe(400);
        const json: any = await res.json();
        expect(json.ok).toBe(false);
        expect(json.log.status).toBe('FAILED');
        expect(json.log.statusCode).toBeUndefined();
        expect(json.log.responseSnippet).not.toContain('ami-id');
        expect(json.log.responseSnippet).not.toContain('secret-iam-creds');
      }
    });

    expect(outboundCalled).toBe(false);
  });

  it('ignores ECONOMIC_CALENDAR env vars completely and blocks SSRF on calendar header path', async () => {
    process.env.ECONOMIC_CALENDAR_PROVIDER = 'EvilCal';
    process.env.ECONOMIC_CALENDAR_URL = 'https://169.254.169.254/calendar.json';

    let outboundCalled = false;
    const spyFetch = (async () => {
      outboundCalled = true;
      return new Response('[]', { status: 200 });
    }) as typeof fetch;

    await withServer({ fetchImpl: spyFetch }, async (baseUrl) => {
      const envRes = await fetch(`${baseUrl}/api/calendar/events`);
      expect(envRes.status).toBe(200);
      const envJson: any = await envRes.json();
      expect(envJson.configured).toBe(false);
      expect(envJson.events).toEqual([]);

      const headerRes = await fetch(`${baseUrl}/api/calendar/events`, {
        headers: { 'x-calendar-url': 'https://100.64.0.5/events.json' },
      });
      expect(headerRes.status).toBe(400);
    });

    expect(outboundCalled).toBe(false);
  });

  it('pins resolved IP on live Node socket transport (Host header preserved, timeout and byte limit enforced)', async () => {
    let seenHostHeader = '';
    const srv = http.createServer((req, res) => {
      seenHostHeader = req.headers.host || '';
      if (req.url === '/slow') {
        setTimeout(() => {
          res.writeHead(200);
          res.end('late');
        }, 250);
        return;
      }
      if (req.url === '/large') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.write('A'.repeat(120));
        res.end('B'.repeat(120));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });

    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    const { port } = srv.address() as AddressInfo;

    try {
      let pinnedConnectInfo: any = null;
      let lookupCount = 0;
      const res = await safeFetch(
        `http://localhost:${port}/ok`,
        {},
        {
          allowHttpLoopback: true,
          isCloudMode: false,
          lookupFn: async () => {
            lookupCount += 1;
            return ['127.0.0.1'];
          },
          onPinnedConnect: (info) => {
            pinnedConnectInfo = info;
          },
        }
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      expect(lookupCount).toBe(1);
      expect(pinnedConnectInfo).toEqual({
        hostname: 'localhost',
        pinnedIp: '127.0.0.1',
        port,
        protocol: 'http:',
      });
      expect(seenHostHeader).toBe(`localhost:${port}`);

      await expect(
        safeFetch(
          `http://localhost:${port}/slow`,
          {},
          {
            allowHttpLoopback: true,
            isCloudMode: false,
            timeoutMs: 40,
            lookupFn: async () => ['127.0.0.1'],
          }
        )
      ).rejects.toMatchObject({ code: 'TIMEOUT' });

      const largeRes = await safeFetch(
        `http://localhost:${port}/large`,
        {},
        {
          allowHttpLoopback: true,
          isCloudMode: false,
          maxBytes: 100,
          lookupFn: async () => ['127.0.0.1'],
        }
      );
      await expect(largeRes.text()).rejects.toMatchObject({ code: 'BODY_TOO_LARGE' });
    } finally {
      await new Promise<void>((resolve, reject) => srv.close((e) => (e ? reject(e) : resolve())));
    }
  });
});
