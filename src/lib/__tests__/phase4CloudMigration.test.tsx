// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { TradingProvider, useTrading } from '../../context/TradingContext';
import { DEFAULT_USER_SETTINGS } from '../../types/trade';
import { resetLocalVaultForTests } from '../localVault';

vi.mock('../supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { access_token: 'jwt-test-token', user: { id: 'user-vault-1', email: 'vault@example.com' } } },
      }),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
    },
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn(async () => ({ data: [], error: null })),
          single: vi.fn(async () => ({ data: null, error: { code: 'PGRST116' } })),
        })),
      })),
      upsert: vi.fn(async () => ({ error: null })),
    })),
  },
  getProductionAppUrl: () => 'https://example.com',
}));

function makeIndexedDBStub() {
  return {
    open: () => {
      const req: any = {
        result: {
          objectStoreNames: { contains: () => true },
          transaction: () => ({
            objectStore: () => ({
              getAll: () => {
                const r: any = { result: [], onsuccess: null, onerror: null };
                setTimeout(() => r.onsuccess && r.onsuccess(), 0);
                return r;
              },
              put: () => ({}),
              delete: () => ({}),
              clear: () => ({}),
            }),
            oncomplete: null,
          }),
        },
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
      };
      setTimeout(() => req.onsuccess && req.onsuccess(), 0);
      return req;
    },
  };
}

describe('Phase 4: Cloud Mode Legacy Secret Migration & Vault Metadata', () => {
  beforeEach(() => {
    localStorage.clear();
    resetLocalVaultForTests();
    vi.restoreAllMocks();
    vi.stubGlobal('indexedDB', makeIndexedDBStub());
  });

  it('uploads legacy localStorage secrets to /api/secrets/:kind on auth and scrubs local copies ONLY after 200 OK', async () => {
    localStorage.setItem(
      'odin_trading_settings_v1',
      JSON.stringify({
        ...DEFAULT_USER_SETTINGS,
        aiConfig: { provider: 'GEMINI', apiKey: 'AIza-cloud-mig-1111', model: 'gemini-3.8-flash', baseUrl: '' },
        marketDataConfig: { provider: 'TWELVEDATA', apiKey: 'td-cloud-mig-2222', oandaAccountId: '', oandaEnv: 'practice' },
      })
    );
    localStorage.setItem(
      'odin_webhook_config_v1',
      JSON.stringify({
        defaultWebhookUrl: 'https://hooks.example.com/hook',
        secretToken: 'wh-cloud-mig-3333',
        retryCount: 3,
        isEnabled: true,
      })
    );

    const putCalls: Array<{ url: string; body: any }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === '/api/healthz') {
          return new Response(JSON.stringify({ ok: true, serverVaultEnabled: true, cloudAuthEnabled: true }), {
            status: 200,
          });
        }
        if (url.startsWith('/api/secrets/') && init?.method === 'PUT') {
          putCalls.push({ url, body: JSON.parse(String(init.body || '{}')) });
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url === '/api/secrets') {
          return new Response(
            JSON.stringify({
              secrets: [
                {
                  kind: 'marketdata',
                  configured: true,
                  last4: '2222',
                  meta: { provider: 'TWELVEDATA', accountId: '', oandaEnvironment: 'practice' },
                  updatedAt: '2026-11-25T10:00:00Z',
                  lastTestedAt: null,
                  lastTestStatus: null,
                  lastTestMessage: null,
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 });
      })
    );

    let ctx!: ReturnType<typeof useTrading>;
    const Observer: React.FC = () => {
      ctx = useTrading();
      return null;
    };

    const { unmount } = render(
      <TradingProvider>
        <Observer />
      </TradingProvider>
    );

    await waitFor(() => {
      expect(putCalls.length).toBe(3);
      expect(ctx.hasMarketDataConfigured).toBe(true);
    });

    expect(putCalls.map((c) => c.url).sort()).toEqual([
      '/api/secrets/ai',
      '/api/secrets/marketdata',
      '/api/secrets/webhook',
    ]);
    expect(localStorage.getItem('odin_webhook_config_v1')).toBeNull();
    const storedAfter = localStorage.getItem('odin_trading_settings_v1') || '';
    expect(storedAfter).not.toContain('AIza-cloud-mig-1111');
    expect(storedAfter).not.toContain('td-cloud-mig-2222');
    expect(ctx.migrationNotice).toMatch(/encrypted in your server vault/i);
    unmount();
  });

  it('retains legacy local copies if /api/secrets/:kind upload fails during cloud migration', async () => {
    localStorage.setItem(
      'odin_trading_settings_v1',
      JSON.stringify({
        ...DEFAULT_USER_SETTINGS,
        aiConfig: { provider: 'GEMINI', apiKey: 'AIza-retain-on-fail', model: 'gemini-3.8-flash', baseUrl: '' },
      })
    );
    localStorage.setItem(
      'odin_webhook_config_v1',
      JSON.stringify({
        defaultWebhookUrl: 'https://hooks.example.com/hook',
        secretToken: 'wh-retain-on-fail',
      })
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === '/api/healthz') {
          return new Response(JSON.stringify({ ok: true, serverVaultEnabled: true, cloudAuthEnabled: true }), {
            status: 200,
          });
        }
        if (url.startsWith('/api/secrets/') && init?.method === 'PUT') {
          return new Response(JSON.stringify({ error: 'Vault temporarily unavailable' }), { status: 500 });
        }
        return new Response(JSON.stringify({ secrets: [], configured: false, events: [] }), { status: 200 });
      })
    );

    let ctx!: ReturnType<typeof useTrading>;
    const Observer: React.FC = () => {
      ctx = useTrading();
      return null;
    };

    render(
      <TradingProvider>
        <Observer />
      </TradingProvider>
    );

    await waitFor(() => {
      expect(ctx.migrationNotice).toMatch(/Local copies were retained/i);
    });

    expect(localStorage.getItem('odin_trading_settings_v1') || '').toContain('AIza-retain-on-fail');
    expect(localStorage.getItem('odin_webhook_config_v1') || '').toContain('wh-retain-on-fail');
  });
});
