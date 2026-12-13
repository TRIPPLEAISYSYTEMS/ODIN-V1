// @vitest-environment node
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { createApp } from '../server/app';
import { InMemorySecretStore } from '../server/vault';

const REPO_ROOT = path.resolve(__dirname, '../../..');

const ALLOWED_INFRA_ENV_VARS = new Set([
  'PORT',
  'NODE_ENV',
  'TRUST_PROXY_HOPS',
  'RATE_LIMIT_MAX',
  'ODIN_MASTER_KEY',
  'ODIN_MASTER_KEY_PREV',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'ODIN_CANDLE_CACHE_DIR',
]);

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        entry.name === 'node_modules' ||
        entry.name === 'dist' ||
        entry.name === 'coverage' ||
        entry.name === '__tests__'
      ) {
        continue;
      }
      walkSourceFiles(full, out);
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs|html)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('Phase 6 Guardrails: Zero Hardcoded Secrets, Zero VITE_ Env Reads, Infra-Only .env.example & E2E Smoke', () => {
  it('contains no hardcoded API keys, JWTs, private keys, default signing secrets, or .run.app URLs in non-test source files', () => {
    const files = [
      ...walkSourceFiles(path.join(REPO_ROOT, 'src')),
      path.join(REPO_ROOT, 'server.ts'),
      path.join(REPO_ROOT, 'index.html'),
      path.join(REPO_ROOT, 'vite.config.ts'),
      path.join(REPO_ROOT, 'Dockerfile'),
    ].filter((f) => fs.existsSync(f));

    const forbiddenPatterns: Array<{ name: string; regex: RegExp }> = [
      { name: 'Google API key literal', regex: /\bAIzaSy[0-9A-Za-z\-_]{8,}/ },
      { name: 'OpenAI project key literal', regex: /\bsk-proj-[0-9A-Za-z\-_]{8,}/ },
      { name: 'Anthropic key literal', regex: /\bsk-ant-[0-9A-Za-z\-_]{8,}/ },
      { name: 'JWT literal', regex: /\beyJhbGci[0-9A-Za-z\-_.]{10,}/ },
      { name: 'Supabase access token literal', regex: /\bsbp_[0-9A-Za-z\-_]{8,}/ },
      { name: 'PEM private key block', regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
      { name: 'Legacy default webhook secret', regex: /odin-default-signing-secret/ },
      { name: 'Hardcoded Cloud Run URL', regex: /https?:\/\/[^\s'"]+\.run\.app\b/i },
    ];

    const violations: string[] = [];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const rel = path.relative(REPO_ROOT, file);
      for (const { name, regex } of forbiddenPatterns) {
        if (regex.test(content)) {
          violations.push(`${rel}: matched ${name}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('contains zero VITE_* environment variable reads in source or build entry files', () => {
    const files = [
      ...walkSourceFiles(path.join(REPO_ROOT, 'src')),
      path.join(REPO_ROOT, 'server.ts'),
      path.join(REPO_ROOT, 'index.html'),
      path.join(REPO_ROOT, 'vite.config.ts'),
      path.join(REPO_ROOT, 'Dockerfile'),
    ].filter((f) => fs.existsSync(f));

    const violations: string[] = [];
    const viteEnvRegex = /(?:import\.meta\.env|process\.env)\s*(?:\.\s*|\[\s*['"`])VITE_[A-Z0-9_]+/g;

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const rel = path.relative(REPO_ROOT, file);
      const matches = content.match(viteEnvRegex);
      if (matches) {
        violations.push(`${rel}: ${matches.join(', ')}`);
      }
    }

    expect(violations).toEqual([]);
  });

  it('uses zero deprecated Gemini models (1.5, 2.0, bare gemini-pro) in non-test source files', () => {
    const files = walkSourceFiles(path.join(REPO_ROOT, 'src'));
    const deprecatedRegex = /['"`](?:gemini-1\.5-[a-z0-9-]+|gemini-2\.0-[a-z0-9-]+|gemini-pro)['"`]/gi;
    const violations: string[] = [];

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const rel = path.relative(REPO_ROOT, file);
      const matches = content.match(deprecatedRegex);
      if (matches) {
        violations.push(`${rel}: ${matches.join(', ')}`);
      }
    }

    expect(violations).toEqual([]);
  });

  it('documents only approved infrastructure environment variables in .env.example', () => {
    const envExamplePath = path.join(REPO_ROOT, '.env.example');
    const raw = fs.readFileSync(envExamplePath, 'utf8');
    const declaredKeys = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
      .map((line) => line.split('=')[0].trim());

    expect(declaredKeys.length).toBeGreaterThan(0);
    for (const key of declaredKeys) {
      expect(ALLOWED_INFRA_ENV_VARS.has(key)).toBe(true);
    }
    expect(raw).not.toMatch(/^VITE_/m);
  });

  it('enforces .gitignore protection for .env files and .aistudio artifacts', () => {
    const gitignore = fs.readFileSync(path.join(REPO_ROOT, '.gitignore'), 'utf8');
    const lines = gitignore.split(/\r?\n/).map((l) => l.trim());
    expect(lines).toContain('.env*');
    expect(lines).toContain('!.env.example');
    expect(lines).toContain('.aistudio/');
    expect(lines).toContain('dist/');
  });

  it('passes end-to-end Express server smoke verification for /healthz, /api/public-config, CSP, and cloud auth', async () => {
    // 1. Local mode server (no Supabase env keys required)
    const localApp = createApp({
      supabaseClient: null,
      marketProvider: null,
    });
    const localServer = http.createServer(localApp);
    await new Promise<void>((resolve) => localServer.listen(0, '127.0.0.1', () => resolve()));
    const localPort = (localServer.address() as AddressInfo).port;

    try {
      const healthRes = await fetch(`http://127.0.0.1:${localPort}/healthz`);
      expect(healthRes.status).toBe(200);
      const healthJson: any = await healthRes.json();
      expect(healthJson.status).toBe('ok');
      expect(healthRes.headers.get('content-security-policy')).toContain("default-src 'self'");

      const pubRes = await fetch(`http://127.0.0.1:${localPort}/api/public-config`);
      expect(pubRes.status).toBe(200);
      expect(pubRes.headers.get('cache-control')).toBe('no-store');
      const pubJson: any = await pubRes.json();
      expect(pubJson.cloudAuthEnabled).toBe(false);
    } finally {
      await new Promise<void>((resolve, reject) =>
        localServer.close((err) => (err ? reject(err) : resolve()))
      );
    }

    // 2. Cloud mode server with in-memory vault and fake Supabase client
    const masterKey = Buffer.alloc(32, 0x77).toString('base64');
    const cloudApp = createApp({
      supabaseClient: {
        auth: {
          getUser: async (token: string) =>
            token === 'valid-tok'
              ? { data: { user: { id: 'user-e2e' } }, error: null }
              : { data: { user: null }, error: new Error('unauthorized') },
        },
      },
      vaultMasterKey: masterKey,
      secretStore: new InMemorySecretStore(),
    });
    const cloudServer = http.createServer(cloudApp);
    await new Promise<void>((resolve) => cloudServer.listen(0, '127.0.0.1', () => resolve()));
    const cloudPort = (cloudServer.address() as AddressInfo).port;

    try {
      // Unauthenticated secret/API call rejected with 401
      const unauthRes = await fetch(`http://127.0.0.1:${cloudPort}/api/secrets`);
      expect(unauthRes.status).toBe(401);

      // /api/public-config remains accessible without auth
      const cloudPubRes = await fetch(`http://127.0.0.1:${cloudPort}/api/public-config`);
      expect(cloudPubRes.status).toBe(200);

      // Authenticated caller receives masked metadata array only
      const authRes = await fetch(`http://127.0.0.1:${cloudPort}/api/secrets`, {
        headers: { Authorization: 'Bearer valid-tok' },
      });
      expect(authRes.status).toBe(200);
      const authJson: any = await authRes.json();
      expect(Array.isArray(authJson.secrets)).toBe(true);
      const aiMeta = authJson.secrets.find((s: any) => s.kind === 'ai');
      expect(aiMeta?.configured).toBe(false);

      // Save an AI key and confirm GET /api/secrets only returns masked last4
      const putRes = await fetch(`http://127.0.0.1:${cloudPort}/api/secrets/ai`, {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer valid-tok',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          provider: 'OPENAI',
          apiKey: 'sk-e2e-test-value-9876',
          model: 'gpt-6.2-sol',
        }),
      });
      expect(putRes.status).toBe(200);
      const afterRes = await fetch(`http://127.0.0.1:${cloudPort}/api/secrets`, {
        headers: { Authorization: 'Bearer valid-tok' },
      });
      const afterText = await afterRes.text();
      expect(afterText).not.toContain('sk-e2e-test-value-9876');
      expect(afterText).toContain('"last4":"9876"');
    } finally {
      await new Promise<void>((resolve, reject) =>
        cloudServer.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });
});
