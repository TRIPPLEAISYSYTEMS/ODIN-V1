// @vitest-environment node
import { describe, it, expect } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../server/app';
import { InMemorySecretStore } from '../server/vault';
import {
  SessionPolicyTracker,
  validateUploadedDocument,
  resolveUserRole,
  MAX_SESSION_AGE_MS,
  IDLE_SESSION_TIMEOUT_MS,
  LOG_RETENTION_DAYS,
} from '../server/governance';
import { GOVERNANCE_POLICY, SDK_DISCLOSURE_INVENTORY } from '../compliance/legalConfig';

async function startTestServer(app: any) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

describe('Five-Document Governance & Security Enforcement', () => {
  it('validates uploaded file magic bytes and rejects spoofed or unsupported files', () => {
    const validPdf = `data:application/pdf;base64,${Buffer.from('%PDF-1.7\nhello').toString('base64')}`;
    expect(validateUploadedDocument(validPdf).valid).toBe(true);

    const validPng = `data:image/png;base64,${Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
    ]).toString('base64')}`;
    expect(validateUploadedDocument(validPng).valid).toBe(true);

    const spoofedHtmlAsPdf = `data:application/pdf;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}`;
    expect(validateUploadedDocument(spoofedHtmlAsPdf).valid).toBe(false);

    const unsupportedSvg = `data:image/svg+xml;base64,${Buffer.from('<svg onload="alert(1)"/>').toString('base64')}`;
    expect(validateUploadedDocument(unsupportedSvg).valid).toBe(false);

    const oversized = `data:application/pdf;base64,${Buffer.concat([
      Buffer.from('%PDF-1.7'),
      Buffer.alloc(6 * 1024 * 1024),
    ]).toString('base64')}`;
    expect(validateUploadedDocument(oversized).valid).toBe(false);
  });

  it('enforces server-side trader vs owner_admin separation and ignores user_metadata role spoofing', async () => {
    expect(
      resolveUserRole(
        { id: 'u1', email: 'attacker@example.com', user_metadata: { role: 'owner_admin' } } as any,
        ['owner@example.com']
      )
    ).toBe('trader');

    expect(
      resolveUserRole(
        { id: 'u2', email: 'owner@example.com', app_metadata: {} },
        ['owner@example.com']
      )
    ).toBe('owner_admin');

    const masterKey = Buffer.alloc(32, 0x21).toString('base64');
    const app = createApp({
      ownerAdminEmails: ['owner@example.com'],
      vaultMasterKey: masterKey,
      secretStore: new InMemorySecretStore(),
      supabaseClient: {
        auth: {
          getUser: async (token: string) => {
            if (token === 'trader-tok') {
              return {
                data: {
                  user: {
                    id: 'trader-1',
                    email: 'trader@example.com',
                    user_metadata: { role: 'owner_admin' },
                  },
                },
                error: null,
              };
            }
            if (token === 'owner-tok') {
              return {
                data: {
                  user: { id: 'owner-1', email: 'owner@example.com', app_metadata: {} },
                },
                error: null,
              };
            }
            return { data: { user: null }, error: new Error('bad token') };
          },
        },
      },
    });

    const srv = await startTestServer(app);
    try {
      const traderAdmin = await fetch(`${srv.baseUrl}/api/admin/status`, {
        headers: { Authorization: 'Bearer trader-tok' },
      });
      expect(traderAdmin.status).toBe(403);

      const ownerAdmin = await fetch(`${srv.baseUrl}/api/admin/status`, {
        headers: { Authorization: 'Bearer owner-tok' },
      });
      expect(ownerAdmin.status).toBe(200);
      const json = await ownerAdmin.json();
      expect(json.sessionPolicy.maxAgeHours).toBe(24);
      expect(json.sessionPolicy.idleTimeoutMinutes).toBe(60);
      expect(json.logRetentionDays).toBe(30);
    } finally {
      await srv.close();
    }
  });

  it('enforces 24h max session lifetime and 1h idle timeout on the server', async () => {
    let clock = 1_700_000_000_000;
    const tracker = new SessionPolicyTracker({
      maxAgeMs: MAX_SESSION_AGE_MS,
      idleTimeoutMs: IDLE_SESSION_TIMEOUT_MS,
    });
    const masterKey = Buffer.alloc(32, 0x33).toString('base64');
    const app = createApp({
      vaultMasterKey: masterKey,
      secretStore: new InMemorySecretStore(),
      sessionTracker: tracker,
      nowFn: () => clock,
      supabaseClient: {
        auth: {
          getUser: async (token: string) =>
            token === 'sess-tok'
              ? { data: { user: { id: 'u-sess', email: 'trader@example.com' } }, error: null }
              : { data: { user: null }, error: new Error('invalid') },
        },
      },
    });

    const srv = await startTestServer(app);
    try {
      const first = await fetch(`${srv.baseUrl}/api/secrets`, {
        headers: { Authorization: 'Bearer sess-tok' },
      });
      expect(first.status).toBe(200);

      // Advance 61 minutes without activity -> idle timeout (401)
      clock += IDLE_SESSION_TIMEOUT_MS + 60_000;
      const idleRes = await fetch(`${srv.baseUrl}/api/secrets`, {
        headers: { Authorization: 'Bearer sess-tok' },
      });
      expect(idleRes.status).toBe(401);
      const idleJson = await idleRes.json();
      expect(idleJson.code).toBe('idle_timeout');

      // Direct tracker check for 24h max lifetime even with regular activity (<1h apart)
      const start = 1_800_000_000_000;
      const thirtyMin = 30 * 60 * 1000;
      for (let t = 0; t <= 47; t += 1) {
        expect(tracker.evaluateAndTouch('k2', 'u2', { nowMs: start + t * thirtyMin }).allowed).toBe(
          true
        );
      }
      const expired = tracker.evaluateAndTouch('k2', 'u2', {
        nowMs: start + MAX_SESSION_AGE_MS + 1000,
      });
      expect(expired.allowed).toBe(false);
      expect(expired.reason).toBe('max_age_exceeded');

      // POST /api/auth/logout revokes only the signing-out session
      const logoutRes = await fetch(`${srv.baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: 'Bearer sess-tok' },
      });
      expect(logoutRes.status).toBe(200);
      const logoutBody = await logoutRes.json();
      expect(logoutBody.ok).toBe(true);
    } finally {
      await srv.close();
    }
  });

  it('purges DB, vault, alert monitor, widget state, and active sessions on DELETE /api/account with non-PII receipt', async () => {
    const deletedFrom: string[] = [];
    const deletedUsers: string[] = [];
    const masterKey = Buffer.alloc(32, 0x44).toString('base64');
    const fakeSupabase = {
      auth: {
        getUser: async (token: string) =>
          token === 'del-tok'
            ? { data: { user: { id: 'u-del', email: 'leaving@example.com' } }, error: null }
            : { data: { user: null }, error: new Error('unauthorized') },
        admin: {
          deleteUser: async (id: string) => {
            deletedUsers.push(id);
            return { error: null };
          },
        },
      },
      from: (table: string) => ({
        delete: () => ({
          eq: async () => {
            deletedFrom.push(table);
            return { error: null };
          },
        }),
      }),
    };

    const app = createApp({
      vaultMasterKey: masterKey,
      secretStore: new InMemorySecretStore(),
      supabaseClient: fakeSupabase,
      supabaseAdminClient: fakeSupabase,
    });
    const srv = await startTestServer(app);
    try {
      const delRes = await fetch(`${srv.baseUrl}/api/account`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer del-tok' },
      });
      expect(delRes.status).toBe(200);
      const body = await delRes.json();
      expect(body.ok).toBe(true);
      expect(body.deletedUserId).toBeUndefined();
      expect(body.logRetentionDays).toBe(LOG_RETENTION_DAYS);
      expect(typeof body.purgedAt).toBe('string');
      expect(body.deletedTables).toContain('background_alert_monitors');
      expect(body.deletedTables).toContain('widget_state_and_tokens');
      expect(body.deletedTables).toContain('active_sessions');
      expect(body.deletedTables).toContain('auth.users');
      expect(deletedUsers).toEqual(['u-del']);
      expect(deletedFrom).toContain('trades');
      expect(deletedFrom).toContain('user_client_vault');
    } finally {
      await srv.close();
    }
  });

  it('rejects spoofed uploads on /api/strategy/parse-document and documents Sentry + policy rules', async () => {
    const app = createApp({ supabaseClient: null, marketProvider: null });
    const srv = await startTestServer(app);
    try {
      const fakeRes = await fetch(`${srv.baseUrl}/api/strategy/parse-document`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileDataUrl: `data:application/pdf;base64,${Buffer.from('<html>not a pdf</html>').toString('base64')}`,
          mimeType: 'application/pdf',
        }),
      });
      expect(fakeRes.status).toBe(400);
    } finally {
      await srv.close();
    }

    expect(GOVERNANCE_POLICY.maxSessionHours).toBe(24);
    expect(GOVERNANCE_POLICY.idleTimeoutMinutes).toBe(60);
    expect(GOVERNANCE_POLICY.logRetentionDays).toBe(30);
    expect(GOVERNANCE_POLICY.paymentDataStored).toBe(false);
    expect(SDK_DISCLOSURE_INVENTORY.some((sdk) => sdk.name.includes('Sentry'))).toBe(true);
  });
});
