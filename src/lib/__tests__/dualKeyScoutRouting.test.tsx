// @vitest-environment jsdom
import React from 'react';
import http from 'http';
import type { AddressInfo } from 'net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  SCOUT_DUAL_KEY_INTERVAL_MS,
  MARKET_KEY_ROLE_HEADER,
  MARKET_KEY_SLOT_HEADER,
  MARKET_KEY_STRICT_HEADER,
  MARKET_KEY_SLOT_RESPONSE_HEADER,
  formatMarketKeySlotLabel,
  getScoutKeyRoutingMode,
  getScoutLabKeySlot,
  getScoutScanKeySlot,
  isTwelveDataDedicatedDualKeyActive,
  normalizeMarketKeyRole,
  normalizeMarketKeySlot,
  pickTwelveDataKeyForDirective,
  resolveTwelveDataKeySlotForRole,
} from '../marketData/keyRouting';
import { getMarketHeaders, setServerVaultEnabled } from '../aiClient';
import { requestMarketCandles, requestMarketQuotes } from '../marketData/clientMarketRouter';
import { dbRecordToSettings, stripSecretsFromSettings } from '../tradeMappers';
import { hydrateSettingsWithDefaults } from '../settingsMigration';
import { createApp } from '../server/app';
import { ScoutResearchLabPanel } from '../../components/scout/ScoutResearchLabPanel';
import { DEFAULT_USER_SETTINGS, type UserSettings } from '../../types/trade';

function makeDualKeySettings(overrides: Partial<NonNullable<UserSettings['marketDataConfig']>> = {}): UserSettings {
  return {
    ...DEFAULT_USER_SETTINGS,
    marketDataConfig: {
      provider: 'TWELVEDATA',
      apiKey: 'td_key_one_scan',
      backupApiKey: 'td_key_two_lab',
      oandaAccountId: '',
      oandaEnv: 'practice',
      scoutKeyRouting: 'DEDICATED',
      scoutScanKeySlot: 'PRIMARY',
      ...overrides,
    },
  };
}

async function startTestServer(opts: Parameters<typeof createApp>[0] = {}) {
  const app = createApp(opts);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    app,
    baseUrl: `http://127.0.0.1:${port}`,
    close: async () => {
      app.locals.stopBackgroundServices?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

describe('Dedicated TwelveData Dual-Key Routing (1m Parallel Scan & Lab)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setServerVaultEnabled(false);
  });

  afterEach(() => {
    setServerVaultEnabled(false);
    vi.unstubAllGlobals();
  });

  it('normalizes roles, slots, routing mode, and enforces 1-minute cadence constant', () => {
    expect(SCOUT_DUAL_KEY_INTERVAL_MS).toBe(60_000);
    expect(normalizeMarketKeyRole('scout_scan')).toBe('scout_scan');
    expect(normalizeMarketKeyRole('scout-scan')).toBe('scout_scan');
    expect(normalizeMarketKeyRole('scout_lab')).toBe('scout_lab');
    expect(normalizeMarketKeyRole('scout-lab')).toBe('scout_lab');
    expect(normalizeMarketKeyRole('something-else')).toBe('auto');

    expect(normalizeMarketKeySlot('KEY1')).toBe('PRIMARY');
    expect(normalizeMarketKeySlot('primary')).toBe('PRIMARY');
    expect(normalizeMarketKeySlot('secondary')).toBe('BACKUP');
    expect(normalizeMarketKeySlot('key2')).toBe('BACKUP');
    expect(normalizeMarketKeySlot('unknown')).toBe('AUTO');

    expect(formatMarketKeySlotLabel('PRIMARY')).toBe('Key 1');
    expect(formatMarketKeySlotLabel('BACKUP')).toBe('Key 2');
    expect(formatMarketKeySlotLabel('AUTO')).toBe('Auto');
    expect(formatMarketKeySlotLabel(null)).toBe('Auto');
  });

  it('resolves strict opposite slots in DEDICATED mode and swaps cleanly', () => {
    const defaultSettings = makeDualKeySettings();
    expect(getScoutKeyRoutingMode(defaultSettings)).toBe('DEDICATED');
    expect(getScoutScanKeySlot(defaultSettings)).toBe('PRIMARY');
    expect(getScoutLabKeySlot(defaultSettings)).toBe('BACKUP');
    expect(isTwelveDataDedicatedDualKeyActive(defaultSettings)).toBe(true);

    expect(resolveTwelveDataKeySlotForRole(defaultSettings, 'scout_scan')).toEqual({
      role: 'scout_scan',
      slot: 'PRIMARY',
      strict: true,
    });
    expect(resolveTwelveDataKeySlotForRole(defaultSettings, 'scout_lab')).toEqual({
      role: 'scout_lab',
      slot: 'BACKUP',
      strict: true,
    });
    expect(resolveTwelveDataKeySlotForRole(defaultSettings, 'auto')).toEqual({
      role: 'auto',
      slot: 'AUTO',
      strict: false,
    });

    const swapped = makeDualKeySettings({ scoutScanKeySlot: 'BACKUP' });
    expect(getScoutScanKeySlot(swapped)).toBe('BACKUP');
    expect(getScoutLabKeySlot(swapped)).toBe('PRIMARY');
    expect(resolveTwelveDataKeySlotForRole(swapped, 'scout_scan').slot).toBe('BACKUP');
    expect(resolveTwelveDataKeySlotForRole(swapped, 'scout_lab').slot).toBe('PRIMARY');

    const failover = makeDualKeySettings({ scoutKeyRouting: 'FAILOVER' });
    expect(getScoutKeyRoutingMode(failover)).toBe('FAILOVER');
    expect(isTwelveDataDedicatedDualKeyActive(failover)).toBe(false);
    expect(resolveTwelveDataKeySlotForRole(failover, 'scout_scan')).toEqual({
      role: 'scout_scan',
      slot: 'AUTO',
      strict: false,
    });

    const oanda = makeDualKeySettings({ provider: 'OANDA' });
    expect(isTwelveDataDedicatedDualKeyActive(oanda)).toBe(false);
  });

  it('picks keys strictly with zero spillover when both exist, and falls back gracefully for single-key users', () => {
    const scanDir = { role: 'scout_scan' as const, slot: 'PRIMARY' as const, strict: true };
    const labDir = { role: 'scout_lab' as const, slot: 'BACKUP' as const, strict: true };
    const autoDir = { role: 'auto' as const, slot: 'AUTO' as const, strict: false };

    // Both keys configured: strict isolation
    expect(pickTwelveDataKeyForDirective('k1', 'k2', scanDir)).toEqual({
      primary: 'k1',
      fallback: '',
      slotUsed: 'PRIMARY',
      allowFailover: false,
    });
    expect(pickTwelveDataKeyForDirective('k1', 'k2', labDir)).toEqual({
      primary: 'k2',
      fallback: '',
      slotUsed: 'BACKUP',
      allowFailover: false,
    });

    // Only one key configured: graceful single-key fallback
    expect(pickTwelveDataKeyForDirective('k1', '', labDir)).toEqual({
      primary: 'k1',
      fallback: '',
      slotUsed: 'PRIMARY',
      allowFailover: false,
    });
    expect(pickTwelveDataKeyForDirective('', 'k2', scanDir)).toEqual({
      primary: 'k2',
      fallback: '',
      slotUsed: 'BACKUP',
      allowFailover: false,
    });

    // Neither key
    expect(pickTwelveDataKeyForDirective('', '', scanDir)).toEqual({
      primary: '',
      fallback: '',
      slotUsed: 'NONE',
      allowFailover: false,
    });

    // AUTO mode keeps classic primary -> backup failover
    expect(pickTwelveDataKeyForDirective('k1', 'k2', autoDir)).toEqual({
      primary: 'k1',
      fallback: 'k2',
      slotUsed: 'PRIMARY',
      allowFailover: true,
    });
    expect(pickTwelveDataKeyForDirective('', 'k2', autoDir)).toEqual({
      primary: 'k2',
      fallback: '',
      slotUsed: 'BACKUP',
      allowFailover: false,
    });
    // Duplicate backup key ignored
    expect(pickTwelveDataKeyForDirective('k1', 'k1', autoDir)).toEqual({
      primary: 'k1',
      fallback: '',
      slotUsed: 'PRIMARY',
      allowFailover: false,
    });
  });

  it('emits non-secret routing headers even in cloud vault mode', () => {
    const settings = makeDualKeySettings();
    setServerVaultEnabled(true);

    const scanHeaders = getMarketHeaders(settings, 'jwt-token', { keyRole: 'scout_scan' });
    expect(scanHeaders['x-market-api-key']).toBeUndefined();
    expect(scanHeaders['x-market-backup-api-key']).toBeUndefined();
    expect(scanHeaders[MARKET_KEY_ROLE_HEADER]).toBe('scout_scan');
    expect(scanHeaders[MARKET_KEY_SLOT_HEADER]).toBe('PRIMARY');
    expect(scanHeaders[MARKET_KEY_STRICT_HEADER]).toBe('true');

    const labHeaders = getMarketHeaders(settings, 'jwt-token', { keyRole: 'scout_lab' });
    expect(labHeaders[MARKET_KEY_ROLE_HEADER]).toBe('scout_lab');
    expect(labHeaders[MARKET_KEY_SLOT_HEADER]).toBe('BACKUP');
    expect(labHeaders[MARKET_KEY_STRICT_HEADER]).toBe('true');
  });

  it('round-trips scoutKeyRouting and scoutScanKeySlot through migration and cloud mappers', () => {
    const hydrated = hydrateSettingsWithDefaults({
      marketDataConfig: {
        provider: 'TWELVEDATA',
        apiKey: '',
        oandaAccountId: '',
        oandaEnv: 'practice',
        scoutKeyRouting: 'FAILOVER',
        scoutScanKeySlot: 'BACKUP',
      },
    });
    expect(hydrated.marketDataConfig?.scoutKeyRouting).toBe('FAILOVER');
    expect(hydrated.marketDataConfig?.scoutScanKeySlot).toBe('BACKUP');

    const raw = makeDualKeySettings({ scoutKeyRouting: 'DEDICATED', scoutScanKeySlot: 'BACKUP' });
    const stripped = stripSecretsFromSettings(raw);
    expect(stripped.marketDataConfig?.apiKey).toBe('');
    expect(stripped.marketDataConfig?.backupApiKey).toBe('');
    expect(stripped.marketDataConfig?.scoutKeyRouting).toBe('DEDICATED');
    expect(stripped.marketDataConfig?.scoutScanKeySlot).toBe('BACKUP');

    const decoded = dbRecordToSettings({
      user_id: 'user-1',
      preferences_meta: {
        marketDataConfig: {
          provider: 'TWELVEDATA',
          oandaAccountId: '',
          oandaEnv: 'practice',
          scoutKeyRouting: 'DEDICATED',
          scoutScanKeySlot: 'BACKUP',
        },
      },
    });
    expect(decoded.marketDataConfig?.scoutKeyRouting).toBe('DEDICATED');
    expect(decoded.marketDataConfig?.scoutScanKeySlot).toBe('BACKUP');
  });

  it('prevents cross-key spillover on 429 during direct TwelveData fallback for both Scan and Lab roles', async () => {
    const usedKeys: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/market/')) {
        // Simulate static hosting / unreachable backend so client hits direct TwelveData fallback
        return new Response('Not Found', { status: 404 });
      }
      const hdrs = new Headers(init?.headers);
      const auth = hdrs.get('authorization') || '';
      const key = auth.replace(/^apikey\s+/i, '').trim() || new URL(url).searchParams.get('apikey') || '';
      usedKeys.push(key);
      return new Response(
        JSON.stringify({ code: 429, status: 'error', message: 'You have run out of API credits for the current minute' }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const settings = makeDualKeySettings();

    // Scout Scan must hit ONLY Key 1 even when rate-limited (never spills onto Key 2)
    await requestMarketCandles(
      { symbol: 'EUR/USD', interval: '1h' },
      settings,
      { keyRole: 'scout_scan' }
    ).catch(() => null);
    expect(usedKeys).toEqual(['td_key_one_scan']);

    // Scout Lab must hit ONLY Key 2 even when rate-limited (never spills onto Key 1)
    usedKeys.length = 0;
    await requestMarketQuotes(['EUR/USD'], settings, { keyRole: 'scout_lab' }).catch(() => null);
    expect(usedKeys).toEqual(['td_key_two_lab']);

    // Swapping roles flips which key each role hits strictly
    usedKeys.length = 0;
    const swapped = makeDualKeySettings({ scoutScanKeySlot: 'BACKUP' });
    await requestMarketCandles(
      { symbol: 'EUR/USD', interval: '1h' },
      swapped,
      { keyRole: 'scout_scan' }
    ).catch(() => null);
    expect(usedKeys).toEqual(['td_key_two_lab']);

    usedKeys.length = 0;
    await requestMarketQuotes(['EUR/USD'], swapped, { keyRole: 'scout_lab' }).catch(() => null);
    expect(usedKeys).toEqual(['td_key_one_scan']);
  });

  it('enforces strict key slot isolation in Express /api/market/candles and /api/market/quotes', async () => {
    const seenApiKeys: Array<{ path: string; key: string }> = [];
    const origFetch = globalThis.fetch;
    const providerFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const parsed = new URL(url);
      const hdrs = new Headers(init?.headers);
      const auth = hdrs.get('authorization') || '';
      const key = auth.replace(/^apikey\s+/i, '').trim() || parsed.searchParams.get('apikey') || '';
      seenApiKeys.push({ path: parsed.pathname, key });

      if (parsed.pathname.includes('/time_series')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            values: [
              {
                datetime: '2026-12-31 12:00:00',
                open: '1.1000',
                high: '1.1020',
                low: '1.0990',
                close: '1.1010',
                volume: '100',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      if (parsed.pathname.includes('/price') || parsed.pathname.includes('/quote')) {
        return new Response(
          JSON.stringify({
            symbol: 'EUR/USD',
            price: '1.1015',
            close: '1.1015',
            high: '1.1025',
            low: '1.0995',
            timestamp: 1798718400,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ status: 'error' }), { status: 404 });
    });

    const server = await startTestServer({
      supabaseClient: null,
      allowMissingVaultConfig: true,
      fetchImpl: providerFetch as typeof fetch,
      lookupImpl: async () => ['93.184.216.34'],
    });
    try {
      // Scout Scan -> Key 1 strictly
      const candleRes = await origFetch(`${server.baseUrl}/api/market/candles?symbol=EUR%2FUSD&interval=1h`, {
        headers: {
          'x-market-provider': 'TWELVEDATA',
          'x-market-api-key': 'td_key_one_scan',
          'x-market-backup-api-key': 'td_key_two_lab',
          [MARKET_KEY_ROLE_HEADER]: 'scout_scan',
          [MARKET_KEY_SLOT_HEADER]: 'PRIMARY',
          [MARKET_KEY_STRICT_HEADER]: 'true',
        },
      });
      const candleText = await candleRes.clone().text();
      expect(candleRes.status, candleText).toBe(200);
      expect(candleRes.headers.get(MARKET_KEY_SLOT_RESPONSE_HEADER)).toBe('PRIMARY');
      const candleBody = (await candleRes.json()) as { keySlot?: string };
      expect(candleBody.keySlot).toBe('PRIMARY');
      expect(seenApiKeys.length).toBeGreaterThan(0);
      expect(seenApiKeys.map((c) => c.key)).toEqual(seenApiKeys.map(() => 'td_key_one_scan'));

      seenApiKeys.length = 0;

      // Scout Lab -> Key 2 strictly
      const quoteRes = await origFetch(`${server.baseUrl}/api/market/quotes?symbols=EUR%2FUSD`, {
        headers: {
          'x-market-provider': 'TWELVEDATA',
          'x-market-api-key': 'td_key_one_scan',
          'x-market-backup-api-key': 'td_key_two_lab',
          [MARKET_KEY_ROLE_HEADER]: 'scout_lab',
          [MARKET_KEY_SLOT_HEADER]: 'BACKUP',
          [MARKET_KEY_STRICT_HEADER]: 'true',
        },
      });
      expect(quoteRes.status).toBe(200);
      expect(quoteRes.headers.get(MARKET_KEY_SLOT_RESPONSE_HEADER)).toBe('BACKUP');
      const quoteBody = (await quoteRes.json()) as { keySlot?: string };
      expect(quoteBody.keySlot).toBe('BACKUP');
      expect(seenApiKeys.length).toBeGreaterThan(0);
      expect(seenApiKeys.map((c) => c.key)).toEqual(seenApiKeys.map(() => 'td_key_two_lab'));
    } finally {
      await server.close();
    }
  });

  it('renders live Key 2 badge and fires Sync Lab Perf in ScoutResearchLabPanel', () => {
    const onSyncLabNow = vi.fn();
    render(
      <ScoutResearchLabPanel
        summary={{
          balance: 10150,
          total: 2,
          open: 1,
          closed: 1,
          wins: 1,
          losses: 0,
          breakevens: 0,
          winRatePct: 100,
          avgR: 1.5,
          expectancyR: 1.5,
          profitFactor: null,
          netR: 1.5,
          netPnlUSD: 150,
          byPair: [],
          byStrategy: [],
          bySession: [],
          byPoi: [],
        }}
        autoLogAllEnabled={true}
        onToggleAutoLogAll={vi.fn()}
        labKeySlot="BACKUP"
        labFeedStatus="LIVE"
        lastLabPollAt={Date.UTC(2026, 11, 31, 14, 30, 15)}
        isLabPolling={false}
        onSyncLabNow={onSyncLabNow}
      />
    );

    const badge = screen.getByTestId('scout-lab-key-badge');
    expect(badge.textContent).toContain('Key 2 · 1m Perf (LIVE)');
    expect(screen.getByText(/Last poll 14:30:15 UTC/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Sync Lab Perf' }));
    expect(onSyncLabNow).toHaveBeenCalledTimes(1);
  });
});
