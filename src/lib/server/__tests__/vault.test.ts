// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { createApp, CreateAppOptions } from '../app';
import {
  InMemorySecretStore,
  SecretsVault,
  VaultConfigError,
  decryptSecretPayload,
  loadMasterKeyring,
} from '../vault';
import { TwelveDataProvider, getMarketDataProvider } from '../marketProvider';
import { signWebhookPayload } from '../alertService';

const KEY_V1 = Buffer.alloc(32, 0x11).toString('base64');
const KEY_V2 = Buffer.alloc(32, 0x22).toString('base64');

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

describe('Phase 3: Server-Side Encrypted Secrets Vault & Env Fallback Removal', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.ODIN_MASTER_KEY;
    delete process.env.ODIN_MASTER_KEY_PREV;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.SUPABASE_URL;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('refuses to start in cloud mode when ODIN_MASTER_KEY is missing or wrong length', () => {
    const fakeSupabase = makeFakeSupabase({ 'tok-a': { id: 'user-a' } });

    expect(() =>
      createApp({
        supabaseClient: fakeSupabase,
        secretStore: new InMemorySecretStore(),
      })
    ).toThrow(VaultConfigError);

    expect(() =>
      createApp({
        supabaseClient: fakeSupabase,
        secretStore: new InMemorySecretStore(),
        vaultMasterKey: Buffer.alloc(16, 0x01).toString('base64'),
      })
    ).toThrow(VaultConfigError);

    expect(() =>
      createApp({
        supabaseClient: fakeSupabase,
        vaultMasterKey: KEY_V1,
        // No secretStore and no SUPABASE_SERVICE_ROLE_KEY
      })
    ).toThrow(VaultConfigError);
  });

  it('enforces AES-256-GCM encryption, AAD user binding, tamper detection, and master key rotation', async () => {
    const store = new InMemorySecretStore();
    const vaultV1 = new SecretsVault(store, loadMasterKeyring({ ODIN_MASTER_KEY: KEY_V1 }));

    await vaultV1.saveSecret({
      userId: 'user-alice',
      kind: 'ai',
      secretPayload: { provider: 'OPENAI', apiKey: 'sk-alice-super-secret-9999', model: 'gpt-4.1-mini', baseUrl: '' },
      primarySecretForLast4: 'sk-alice-super-secret-9999',
      meta: { provider: 'OPENAI', model: 'gpt-4.1-mini' },
    });

    const rawRow = store.inspectRawRow('user-alice', 'ai')!;
    expect(rawRow).toBeTruthy();
    expect(Buffer.isBuffer(rawRow.iv) && rawRow.iv.length).toBe(12);
    expect(Buffer.isBuffer(rawRow.auth_tag) && rawRow.auth_tag.length).toBe(16);
    expect(rawRow.last4).toBe('9999');
    expect(Buffer.from(rawRow.ciphertext as Buffer).toString('utf8')).not.toContain('sk-alice-super-secret-9999');

    // Cross-user AAD binding rejects decryption for another user
    const forgedRow = { ...rawRow, user_id: 'user-bob' };
    expect(() =>
      decryptSecretPayload(forgedRow, 'user-bob', 'ai', loadMasterKeyring({ ODIN_MASTER_KEY: KEY_V1 }))
    ).toThrow();

    // Tampered ciphertext rejected
    const tamperedBuf = Buffer.from(rawRow.ciphertext as Buffer);
    tamperedBuf[0] ^= 0xff;
    expect(() =>
      decryptSecretPayload({ ...rawRow, ciphertext: tamperedBuf }, 'user-alice', 'ai', loadMasterKeyring({ ODIN_MASTER_KEY: KEY_V1 }))
    ).toThrow();

    // Key rotation: KEY_V2 primary + KEY_V1 prev reads & re-encrypts
    const vaultV2 = new SecretsVault(
      store,
      loadMasterKeyring({ ODIN_MASTER_KEY: KEY_V2, ODIN_MASTER_KEY_PREV: KEY_V1 })
    );
    const loadedBefore = await vaultV2.getSecret('user-alice', 'ai');
    expect(loadedBefore?.payload.apiKey).toBe('sk-alice-super-secret-9999');

    const rotated = await vaultV2.rotateMasterKeyForRecord('user-alice', 'ai');
    expect(rotated).toBe(true);

    // After rotation, KEY_V2 alone decrypts without KEY_V1
    const vaultV2Only = new SecretsVault(store, loadMasterKeyring({ ODIN_MASTER_KEY: KEY_V2 }));
    const loadedAfter = await vaultV2Only.getSecret('user-alice', 'ai');
    expect(loadedAfter?.payload.apiKey).toBe('sk-alice-super-secret-9999');
  });

  it('stores, masks, rotates, tests, and deletes all secret kinds via /api/secrets without ever returning plaintext on GET', async () => {
    const fakeSupabase = makeFakeSupabase({
      'tok-alice': { id: 'user-alice', email: 'alice@example.com' },
      'tok-bob': { id: 'user-bob', email: 'bob@example.com' },
    });
    const store = new InMemorySecretStore();
    const capturedRequests: Array<{ url: string; auth: string | null; sig: string | null }> = [];

    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      const hdrs = new Headers(init?.headers);
      capturedRequests.push({
        url,
        auth: hdrs.get('authorization'),
        sig: hdrs.get('x-odin-signature'),
      });

      if (url.includes('api.openai.com/v1/chat/completions')) {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: 'OK' } }] }),
          { status: 200 }
        );
      }
      if (url.includes('api.twelvedata.com/time_series')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            values: [{ datetime: '2026-11-25 10:00:00', open: '1.1', high: '1.2', low: '1.0', close: '1.15', volume: '50' }],
          }),
          { status: 200 }
        );
      }
      if (url.includes('calendar.example.com/feed.json')) {
        return new Response(
          JSON.stringify({ events: [{ id: 'c1', date: '2026-11-25', currency: 'USD', title: 'CPI', impact: 'HIGH', timeUTC: '13:30', isMajor: true }] }),
          { status: 200 }
        );
      }
      if (url.includes('hooks.example.com/odin')) {
        return new Response('received', { status: 200 });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    await withServer(
      {
        supabaseClient: fakeSupabase,
        vaultMasterKey: KEY_V1,
        secretStore: store,
        fetchImpl: mockFetch,
        lookupImpl: async () => ['93.184.216.34'],
      },
      async (baseUrl) => {
        // 1. PUT AI secret
        const putAi = await fetch(`${baseUrl}/api/secrets/ai`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-alice' },
          body: JSON.stringify({
            provider: 'OPENAI',
            apiKey: 'sk-proj-aliceSecretKey7788',
            model: 'gpt-4.1-mini',
            baseUrl: 'https://api.openai.com/v1',
          }),
        });
        expect(putAi.status).toBe(200);
        const putAiJson: any = await putAi.json();
        expect(putAiJson.secret.configured).toBe(true);
        expect(putAiJson.secret.last4).toBe('7788');
        expect(JSON.stringify(putAiJson)).not.toContain('aliceSecretKey');

        // 2. PUT Market Data (TwelveData) secret
        const putMd = await fetch(`${baseUrl}/api/secrets/marketdata`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-alice' },
          body: JSON.stringify({ provider: 'TWELVEDATA', apiKey: 'td-secret-key-4321' }),
        });
        expect(putMd.status).toBe(200);

        // 3. PUT Calendar secret (rejects SSRF, accepts valid HTTPS)
        const ssrfCal = await fetch(`${baseUrl}/api/secrets/calendar`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-alice' },
          body: JSON.stringify({ provider: 'BadCal', url: 'https://169.254.169.254/latest' }),
        });
        expect(ssrfCal.status).toBe(400);

        const putCal = await fetch(`${baseUrl}/api/secrets/calendar`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-alice' },
          body: JSON.stringify({ provider: 'FinCal', url: 'https://calendar.example.com/feed.json', apiKey: 'cal-key-5678' }),
        });
        expect(putCal.status).toBe(200);

        // 4. PUT Webhook auto-generates 32-byte hex secret returned ONCE
        const putHook = await fetch(`${baseUrl}/api/secrets/webhook`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-alice' },
          body: JSON.stringify({ defaultWebhookUrl: 'https://hooks.example.com/odin', retryCount: 2, isEnabled: true }),
        });
        expect(putHook.status).toBe(200);
        const putHookJson: any = await putHook.json();
        expect(putHookJson.generatedSecret).toMatch(/^[0-9a-f]{64}$/);
        const generatedOnce = putHookJson.generatedSecret;

        // 5. GET /api/secrets never returns plaintext or generatedSecret
        const listRes = await fetch(`${baseUrl}/api/secrets`, {
          headers: { Authorization: 'Bearer tok-alice' },
        });
        expect(listRes.status).toBe(200);
        const listText = await listRes.text();
        expect(listText).not.toContain('aliceSecretKey');
        expect(listText).not.toContain('td-secret-key-4321');
        expect(listText).not.toContain('cal-key-5678');
        expect(listText).not.toContain(generatedOnce);

        // Bob has empty metadata (strict isolation)
        const bobListRes = await fetch(`${baseUrl}/api/secrets`, {
          headers: { Authorization: 'Bearer tok-bob' },
        });
        const bobListJson: any = await bobListRes.json();
        expect(bobListJson.secrets.every((s: any) => s.configured === false)).toBe(true);

        // Bob cannot use BYO headers in cloud mode to access AI
        const bobBypassRes = await fetch(`${baseUrl}/api/ai/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer tok-bob',
            'x-ai-provider': 'OPENAI',
            'x-ai-api-key': 'sk-injected',
            'x-ai-model': 'gpt-4.1-mini',
          },
          body: JSON.stringify({ userMessage: 'hi' }),
        });
        expect(bobBypassRes.status).toBe(401);

        // 6. Test all 4 vault integrations
        for (const kind of ['ai', 'marketdata', 'calendar', 'webhook']) {
          const testRes = await fetch(`${baseUrl}/api/secrets/${kind}/test`, {
            method: 'POST',
            headers: { Authorization: 'Bearer tok-alice' },
          });
          expect(testRes.status, `test ${kind} failed`).toBe(200);
          const testJson: any = await testRes.json();
          expect(testJson.ok).toBe(true);
          expect(testJson.status).toBe('PASSED');
        }

        // TwelveData must send key via Authorization: apikey <key>, NEVER in URL query string
        const tdReq = capturedRequests.find((r) => r.url.includes('api.twelvedata.com'));
        expect(tdReq).toBeTruthy();
        expect(tdReq!.url).not.toContain('td-secret-key-4321');
        expect(tdReq!.url).not.toContain('apikey=');
        expect(tdReq!.auth).toBe('apikey td-secret-key-4321');

        // Webhook test used the vault-generated secret
        const hookReq = capturedRequests.find((r) => r.url.includes('hooks.example.com'));
        expect(hookReq?.sig).toMatch(/^sha256=[0-9a-f]{64}$/);

        // 7. DELETE /api/secrets/ai clears it
        const delRes = await fetch(`${baseUrl}/api/secrets/ai`, {
          method: 'DELETE',
          headers: { Authorization: 'Bearer tok-alice' },
        });
        expect(delRes.status).toBe(200);
        expect(store.inspectRawRow('user-alice', 'ai')).toBeNull();
      }
    );
  });

  it('enforces tight rate limit on /api/secrets endpoints', async () => {
    const fakeSupabase = makeFakeSupabase({ 'tok-a': { id: 'user-a' } });
    await withServer(
      {
        supabaseClient: fakeSupabase,
        vaultMasterKey: KEY_V1,
        secretStore: new InMemorySecretStore(),
        rateLimitMax: 100,
        secretsRateLimitMax: 3,
      },
      async (baseUrl) => {
        const statuses: number[] = [];
        for (let i = 0; i < 4; i++) {
          const res = await fetch(`${baseUrl}/api/secrets`, {
            headers: { Authorization: 'Bearer tok-a' },
          });
          statuses.push(res.status);
        }
        expect(statuses).toEqual([200, 200, 200, 429]);
      }
    );
  });

  it('isolates DiskMonthCandleCache files per credential fingerprint', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'odin-cache-iso-'));
    try {
      let fetchCalls = 0;
      const mockFetch = (async () => {
        fetchCalls += 1;
        return new Response(
          JSON.stringify({
            status: 'ok',
            values: [
              { datetime: '2026-10-02 10:00:00', open: '1.1', high: '1.1', low: '1.1', close: '1.1', volume: '10' },
            ],
          }),
          { status: 200 }
        );
      }) as typeof fetch;

      const pA = new TwelveDataProvider('key-alpha-111', { fetchImpl: mockFetch, cacheDir: tmpDir, retryDelaysMs: [] });
      const pB = new TwelveDataProvider('key-beta-222', { fetchImpl: mockFetch, cacheDir: tmpDir, retryDelaysMs: [] });

      await pA.fetchCandles({ symbol: 'EUR/USD', interval: '1D', start: '2026-10-01T00:00:00Z', end: '2026-10-05T00:00:00Z' });
      // Same key hits cache
      const rA2 = await pA.fetchCandles({ symbol: 'EUR/USD', interval: '1D', start: '2026-10-01T00:00:00Z', end: '2026-10-05T00:00:00Z' });
      expect(rA2.cacheHits).toBeGreaterThan(0);
      const callsAfterA = fetchCalls;

      // Different key MUST NOT reuse key A's cache file
      await pB.fetchCandles({ symbol: 'EUR/USD', interval: '1D', start: '2026-10-01T00:00:00Z', end: '2026-10-05T00:00:00Z' });
      expect(fetchCalls).toBeGreaterThan(callsAfterA);

      const files = fs.readdirSync(tmpDir);
      expect(files.length).toBe(2);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('removes getMarketDataProvider env fallback, removes default signing secret, and hardens SQL migration', () => {
    process.env.MARKET_DATA_PROVIDER = 'TWELVEDATA';
    process.env.TWELVEDATA_API_KEY = 'should-be-ignored';
    expect(getMarketDataProvider()).toBeNull();

    expect(() => signWebhookPayload('{"a":1}', '')).toThrow(/signing secret is required/i);

    const migrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261126_user_secrets.sql'),
      'utf8'
    );
    expect(migrationSql).toContain('REVOKE ALL ON public.user_secrets FROM PUBLIC, anon, authenticated');
    expect(migrationSql).toContain('CREATE OR REPLACE VIEW public.user_secrets_public');
    expect(migrationSql).toContain("ai_config - 'apiKey'");
  });
});
