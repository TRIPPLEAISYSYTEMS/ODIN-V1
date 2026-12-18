// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

const { authState } = vi.hoisted(() => ({
  authState: {
    session: null as any,
  },
}));

vi.mock('../../lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: authState.session } })),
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
  getAuthCallbackUrl: () => 'https://example.com/',
  getOAuthCallbackUrl: () => 'https://example.com/auth-callback.html',
  isEmbeddedIframe: () => false,
  initSupabaseRuntime: vi.fn(async () => ({ configured: true, url: 'https://proj.supabase.co' })),
  subscribeSupabaseConfig: vi.fn(() => () => {}),
}));

vi.mock('../../lib/db', () => ({
  getAllTradesFromIDB: vi.fn().mockResolvedValue([]),
  saveTradeToIDB: vi.fn().mockResolvedValue(undefined),
  saveTradesBatchToIDB: vi.fn().mockResolvedValue(undefined),
  deleteTradeFromIDB: vi.fn().mockResolvedValue(undefined),
  clearAllTradesFromIDB: vi.fn().mockResolvedValue(undefined),
  getAllAccountsFromIDB: vi.fn().mockResolvedValue([]),
  saveAccountToIDB: vi.fn().mockResolvedValue(undefined),
  saveAccountsBatchToIDB: vi.fn().mockResolvedValue(undefined),
  getAllStrategiesFromIDB: vi.fn().mockResolvedValue([]),
  saveStrategyToIDB: vi.fn().mockResolvedValue(undefined),
}));

import { TradingProvider, useTrading } from '../../context/TradingContext';
import { IntegrationsSection } from '../../components/settings/IntegrationsSection';
import { clearLocalVault, getLocalSecrets } from '../localVault';
import { requestMarketCandles, requestMarketQuotes } from '../marketData/clientMarketRouter';

describe('TwelveData API Key Routing & Static/Backend Fallback', () => {
  beforeEach(() => {
    localStorage.clear();
    clearLocalVault();
    authState.session = null;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('falls back to direct TwelveData CORS with Authorization header when /api/market/quotes returns static HTML 404', async () => {
    const tdRequests: Array<{ url: string; auth: string | null }> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        if (url === '/api/healthz') {
          return new Response('<html>404 Not Found</html>', {
            status: 404,
            headers: { 'Content-Type': 'text/html' },
          });
        }
        if (url.startsWith('/api/market/quotes')) {
          return new Response('<html>404 Not Found</html>', {
            status: 404,
            headers: { 'Content-Type': 'text/html' },
          });
        }
        if (url.startsWith('https://api.twelvedata.com/time_series')) {
          const auth = new Headers(init?.headers).get('Authorization');
          tdRequests.push({ url, auth });
          return new Response(
            JSON.stringify({
              status: 'ok',
              values: [
                {
                  datetime: '2026-10-15 10:00:00',
                  open: '1.0840',
                  high: '1.0860',
                  low: '1.0835',
                  close: '1.0852',
                  volume: '120',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 });
      })
    );

    render(
      <TradingProvider>
        <IntegrationsSection />
      </TradingProvider>
    );

    fireEvent.change(screen.getByLabelText(/Market Data Provider/i), {
      target: { value: 'TWELVEDATA' },
    });
    fireEvent.change(screen.getByLabelText(/TWELVEDATA API Key/i), {
      target: { value: 'td-static-key-999' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Test Market Feed/i }));

    await waitFor(() => {
      expect(screen.getByText(/Market feed active \(TWELVEDATA\): EUR\/USD = 1.0852/i)).toBeDefined();
    });

    expect(tdRequests.length).toBe(1);
    const parsedUrl = new URL(tdRequests[0].url);
    expect(parsedUrl.searchParams.get('apikey')).toBeNull();
    expect(parsedUrl.searchParams.get('symbol')).toBe('EUR/USD');
    expect(tdRequests[0].auth).toBe('apikey td-static-key-999');
  });

  it('gracefully disables cloud vault when /api/secrets/marketdata/test returns missing-backend 404 and routes signed-in user to direct TwelveData', async () => {
    authState.session = {
      access_token: 'sb-jwt-token',
      user: { id: 'user-static-cloud', email: 'trader@example.com' },
    };

    const tdRequests: Array<{ url: string; auth: string | null }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        if (url === '/api/healthz') {
          // Simulate slow/missing response resolved before, or even a 200 edge case followed by 404 on /api/secrets
          return new Response(JSON.stringify({ ok: true, cloudAuthEnabled: true, serverVaultEnabled: true }), {
            status: 200,
          });
        }
        if (url === '/api/secrets') {
          return new Response(JSON.stringify({ secrets: [] }), { status: 200 });
        }
        if (url.startsWith('/api/secrets/marketdata/test')) {
          return new Response('Not Found', { status: 404 });
        }
        if (url.startsWith('/api/market/quotes')) {
          return new Response('{}', { status: 404 });
        }
        if (url.startsWith('https://api.twelvedata.com/time_series')) {
          tdRequests.push({ url, auth: new Headers(init?.headers).get('Authorization') });
          return new Response(
            JSON.stringify({
              status: 'ok',
              values: [
                {
                  datetime: '2026-10-15 10:05:00',
                  open: '1.0890',
                  high: '1.0910',
                  low: '1.0885',
                  close: '1.0904',
                  volume: '40',
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 });
      })
    );

    render(
      <TradingProvider>
        <IntegrationsSection />
      </TradingProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Encrypted Server Vault Active/i)).toBeDefined();
    });

    fireEvent.change(screen.getByLabelText(/Market Data Provider/i), {
      target: { value: 'TWELVEDATA' },
    });
    fireEvent.change(screen.getByLabelText(/TWELVEDATA API Key/i), {
      target: { value: 'td-cloud-static-key-42' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Test Market Feed/i }));

    await waitFor(() => {
      expect(screen.getByText(/Market feed active \(TWELVEDATA\): EUR\/USD = 1.0904/i)).toBeDefined();
    });

    expect(screen.getByText(/Persistent Local Credential Vault/i)).toBeDefined();
    expect(tdRequests).toHaveLength(1);
    expect(tdRequests[0].auth).toBe('apikey td-cloud-static-key-42');
    expect(new URL(tdRequests[0].url).searchParams.get('apikey')).toBeNull();
  });

  it('does not treat Express JSON 404 errors as missing backend and clears old provider API key when switching local providers', async () => {
    const directCalls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input.toString();
        if (url.startsWith('/api/market/quotes')) {
          return new Response(
            JSON.stringify({ error: 'Market quotes error: invalid API key from upstream' }),
            { status: 404, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.startsWith('https://api.twelvedata.com/')) {
          directCalls.push(url);
        }
        return new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 });
      })
    );

    const quoteRes = await requestMarketQuotes(['EUR/USD'], {
      marketDataConfig: { provider: 'TWELVEDATA', apiKey: 'td-key-1' },
    } as any);

    expect(quoteRes.ok).toBe(false);
    expect(quoteRes.status).toBe(404);
    expect(quoteRes.error).toBe('Market quotes error: invalid API key from upstream');
    expect(directCalls).toHaveLength(0);

    // Switching local provider from TWELVEDATA to OANDA must not reuse TWELVEDATA's key
    let latestCtx!: ReturnType<typeof useTrading>;
    const Probe: React.FC = () => {
      latestCtx = useTrading();
      return null;
    };

    render(
      <TradingProvider>
        <Probe />
      </TradingProvider>
    );

    await latestCtx.saveIntegrationSecret('marketdata', {
      provider: 'TWELVEDATA',
      apiKey: 'td-key-secret-abc',
    });
    expect(getLocalSecrets().marketApiKey).toBe('td-key-secret-abc');

    await latestCtx.saveIntegrationSecret('marketdata', {
      provider: 'OANDA',
      accountId: '101-001-1234',
      oandaEnvironment: 'practice',
    });
    await waitFor(() => {
      expect(getLocalSecrets().marketApiKey).toBeUndefined();
      expect(latestCtx.settings.marketDataConfig?.provider).toBe('OANDA');
      expect(latestCtx.settings.marketDataConfig?.apiKey).toBe('');
    });
  });

  it('routes requestMarketCandles directly to TwelveData with Authorization header when backend proxy returns 404 HTML', async () => {
    const capturedUrls: Array<{ url: string; auth: string | null }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        if (url.startsWith('/api/market/candles')) {
          return new Response('<html>Not Found</html>', { status: 404 });
        }
        if (url.startsWith('https://api.twelvedata.com/time_series')) {
          capturedUrls.push({ url, auth: new Headers(init?.headers).get('Authorization') });
          return new Response(
            JSON.stringify({
              status: 'ok',
              values: [
                { datetime: '2026-10-15 09:00:00', open: '1.080', high: '1.082', low: '1.079', close: '1.081', volume: '10' },
                { datetime: '2026-10-15 09:05:00', open: '1.081', high: '1.083', low: '1.080', close: '1.0825', volume: '12' },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response('{}', { status: 404 });
      })
    );

    const candleRes = await requestMarketCandles(
      { symbol: 'EUR/USD', interval: '5m' },
      { marketDataConfig: { provider: 'TWELVEDATA', apiKey: 'td-candle-key-55' } } as any
    );

    expect(candleRes.ok).toBe(true);
    expect(candleRes.source).toBe('twelvedata-direct');
    expect(candleRes.candles).toHaveLength(2);
    expect(candleRes.candles[1].close).toBeCloseTo(1.0825, 4);
    expect(capturedUrls).toHaveLength(1);
    expect(capturedUrls[0].auth).toBe('apikey td-candle-key-55');
    expect(new URL(capturedUrls[0].url).searchParams.get('apikey')).toBeNull();
  });

  it('routes unauthenticated local TwelveData test directly to TwelveData when server returns 401 Bearer token required', async () => {
    const tdRequests: Array<{ url: string; auth: string | null }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        if (url === '/api/healthz') {
          return new Response(
            JSON.stringify({ status: 'ok', cloudAuthEnabled: true, serverVaultEnabled: true }),
            { status: 200 }
          );
        }
        if (url.startsWith('/api/market/quotes')) {
          return new Response(JSON.stringify({ error: 'Unauthorized: Bearer token required' }), { status: 401 });
        }
        if (url.startsWith('https://api.twelvedata.com/time_series')) {
          tdRequests.push({ url, auth: new Headers(init?.headers).get('Authorization') });
          return new Response(
            JSON.stringify({
              status: 'ok',
              values: [
                {
                  datetime: '2026-10-15 11:00:00',
                  open: '1.0870',
                  high: '1.0885',
                  low: '1.0865',
                  close: '1.0881',
                  volume: '85',
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 });
      })
    );

    render(
      <TradingProvider>
        <IntegrationsSection />
      </TradingProvider>
    );

    fireEvent.change(screen.getByLabelText(/Market Data Provider/i), {
      target: { value: 'TWELVEDATA' },
    });
    fireEvent.change(screen.getByLabelText(/TWELVEDATA API Key/i), {
      target: { value: 'td-guest-mode-key-123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Test Market Feed/i }));

    await waitFor(() => {
      expect(screen.getByText(/Market feed active \(TWELVEDATA\): EUR\/USD = 1.0881/i)).toBeDefined();
    });

    expect(tdRequests).toHaveLength(1);
    expect(tdRequests[0].auth).toBe('apikey td-guest-mode-key-123');
    expect(new URL(tdRequests[0].url).searchParams.get('apikey')).toBeNull();
  });
});
