// @vitest-environment jsdom
import React from 'react';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

vi.mock('../db', () => ({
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
  getAllUserDatasetsFromIDB: vi.fn().mockResolvedValue([]),
  getAllInstrumentsFromIDB: vi.fn().mockResolvedValue([]),
  saveInstrumentToIDB: vi.fn().mockResolvedValue(undefined),
  saveInstrumentsBatchToIDB: vi.fn().mockResolvedValue(undefined),
  deleteInstrumentFromIDB: vi.fn().mockResolvedValue(undefined),
  getAppStateFromIDB: vi.fn().mockResolvedValue(null),
  saveAppStateToIDB: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('lightweight-charts', () => ({
  ColorType: { Solid: 'solid' },
  CrosshairMode: { Normal: 0 },
  LineStyle: { Solid: 0, Dashed: 2 },
  CandlestickSeries: 'CandlestickSeries',
  LineSeries: 'LineSeries',
  HistogramSeries: 'HistogramSeries',
  createSeriesMarkers: vi.fn(() => ({ setMarkers: vi.fn() })),
  createChart: vi.fn(() => ({
    addSeries: vi.fn(() => ({
      setData: vi.fn(),
      applyOptions: vi.fn(),
      priceScale: () => ({ applyOptions: vi.fn() }),
      createPriceLine: vi.fn(() => ({})),
      removePriceLine: vi.fn(),
      coordinateToPrice: vi.fn(() => 1.085),
    })),
    timeScale: () => ({ fitContent: vi.fn() }),
    subscribeClick: vi.fn(),
    unsubscribeClick: vi.fn(),
    applyOptions: vi.fn(),
    remove: vi.fn(),
  })),
}));

import { TradingProvider, useTrading } from '../../context/TradingContext';
import { ConsentProvider } from '../../context/ConsentContext';
import { ChartsView } from '../../components/ChartsView';
import { JournalView } from '../../components/JournalView';
import { MarketScreenerView } from '../../components/MarketScreenerView';
import { SettingsPanel } from '../../components/SettingsPanel';
import { WidgetStandaloneView } from '../../components/WidgetStandaloneView';
import { createApp } from '../server/app';
import { WidgetRegistry } from '../server/widgetRegistry';
import { BackgroundAlertManager } from '../server/backgroundAlertLoop';
import {
  coerceArray,
  coerceEnum,
  coerceFiniteNumber,
  coerceOptionalFiniteNumber,
  coerceRecord,
  coerceTimestampMs,
  DbAccountBaseSchema,
  DbTradeBaseSchema,
  decodeSafeBatch,
  decodeValidatedRows,
  getDbSanitizationReport,
  resetDbSanitizationStats,
  sanitizeStringArray,
  sanitizeWidgetPreferences,
} from '../validation/dbRowSchemas';
import {
  buildWidgetSnapshot,
  filterSnapshotByFeatures,
  resolveWidgetPreferences,
} from '../widgets/widgetSnapshot';
import {
  DEFAULT_USER_SETTINGS,
  type Trade,
  type TradingAccount,
} from '../../types/trade';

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

function makeSampleTrade(idx: number): Trade {
  return {
    id: `virt-trade-${idx}`,
    accountId: 'acc-demo-primary',
    isBacktest: false,
    date: '2026-12-19',
    timeUTC: '07:15',
    pair: idx % 2 === 0 ? 'EUR/USD' : 'XAU/USD',
    direction: idx % 2 === 0 ? 'BUY' : 'SELL',
    htfBias: 'Bullish',
    zone: 'Discount',
    poiType: 'Order Block',
    timeframeLTF: '5m',
    timeframeMTF: '15m',
    timeframeHTF: '4h',
    entryPrice: idx % 2 === 0 ? 1.085 : 2650,
    stopLossPrice: idx % 2 === 0 ? 1.08 : 2640,
    takeProfitPrice: idx % 2 === 0 ? 1.095 : 2675,
    riskPercentage: 1.0,
    accountEquity: 50000,
    riskAmountUSD: 500,
    projectedRR: 2.5,
    realizedR: 2.0,
    pnlUSD: 1000,
    status: 'WIN',
    rules: {
      notRangingAlignedHTF: true,
      validPOI: true,
      volumeAndZoneConfirmation: true,
      liquiditySweep: true,
      mssConfirmed: true,
      inKillZone: true,
      noNewsBlackout: true,
      minRRMet: true,
      fixedRiskSizing: true,
      heldPerPlan: true,
    },
    ruleComplianceScore: 10,
    screenshots: [],
    mindset: 'Calm & Objective',
    notes: `Trade batch item ${idx}`,
    createdAt: 1_760_000_000_000 + idx * 1000,
    updatedAt: 1_760_000_000_000 + idx * 1000,
  };
}

describe('Phase 10: Self-Contained Upgrades & Windows/Android Widgets', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('mounts /api/alerts/monitor and /api/widget/* endpoints securely with token gating and no-store headers', async () => {
    const srv = await startTestServer({
      allowMissingVaultConfig: true,
      marketProvider: {
        name: 'MockFeed',
        fetchSymbols: async () => [{ symbol: 'EUR/USD', name: 'EUR/USD' }],
        fetchCandles: async ({ symbol }) => ({
          provider: 'MockFeed',
          symbol,
          interval: '1m',
          truncated: false,
          windowsFetched: 1,
          cacheHits: 0,
          candles: [
            { timestamp: 1, open: 1.08, high: 1.085, low: 1.079, close: 1.082, volume: 10 },
            { timestamp: 2, open: 1.082, high: 1.095, low: 1.081, close: 1.092, volume: 12 },
          ],
        }),
      },
    });

    try {
      // 1. Sync background alert monitor
      const putRes = await fetch(`${srv.baseUrl}/api/alerts/monitor`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: true,
          alerts: [
            {
              id: 'alt-bg-1',
              symbol: 'EUR/USD',
              targetPrice: 1.09,
              condition: 'ABOVE',
              message: 'Breakout',
              createdAt: Date.now(),
              isTriggered: false,
              isPersistent: false,
            },
          ],
        }),
      });
      expect(putRes.status).toBe(200);
      const putJson = await putRes.json();
      expect(putJson.monitor.enabled).toBe(true);
      expect(putJson.monitor.totalAlertCount).toBe(1);

      const cycle = await srv.app.locals.backgroundAlertLoop.runCycleNow();
      expect(cycle.checkedUsers).toBe(1);
      expect(cycle.triggeredTotal).toBe(1);

      // 2. Push widget snapshot & issue token
      const snapRes = await fetch(`${srv.baseUrl}/api/widget/snapshot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform: 'windows',
          features: ['account_equity', 'kill_zone'],
          compactMode: false,
          refreshIntervalSec: 60,
          snapshot: {
            generatedAt: Date.now(),
            accountName: 'Main Live',
            currency: 'USD',
            equity: 52500,
            dailyPnlUSD: 1250,
            dailyPnlPct: 2.44,
            activeKillZone: 'London Kill Zone',
            killZoneWindow: '09:00–12:00 EAT',
            openTradesCount: 1,
            openTrades: [],
            armedAlertsCount: 2,
            triggeredAlertsCount: 0,
            quickLogUrl: '/?action=new-trade',
          },
        }),
      });
      expect(snapRes.status).toBe(200);
      const snapJson = await snapRes.json();
      expect(snapJson.data.equityFormatted).toBe('$52,500.00');
      expect(snapJson.data.alertsSummary).toBeUndefined();

      // Feed without token fails 401
      const unauthFeed = await fetch(`${srv.baseUrl}/api/widget/feed`);
      expect(unauthFeed.status).toBe(401);
      expect(unauthFeed.headers.get('cache-control')).toContain('no-store');

      // Issue feed token
      const tokRes = await fetch(`${srv.baseUrl}/api/widget/token`, { method: 'POST' });
      expect(tokRes.status).toBe(200);
      const tokJson = await tokRes.json();
      expect(typeof tokJson.token).toBe('string');

      const queryTokFeed = await fetch(`${srv.baseUrl}/api/widget/feed?token=${tokJson.token}`);
      expect(queryTokFeed.status).toBe(401);

      const feedRes = await fetch(`${srv.baseUrl}/api/widget/feed`, {
        headers: { Authorization: `Bearer ${tokJson.token}` },
      });
      expect(feedRes.status).toBe(200);
      expect(feedRes.headers.get('cache-control')).toContain('no-store');
      const feedJson = await feedRes.json();
      expect(feedJson.equity).toBe(52500);
      expect(feedJson.activeKillZone).toBe('London Kill Zone');

      // Revoke token -> 401
      await fetch(`${srv.baseUrl}/api/widget/token`, { method: 'DELETE' });
      const revokedFeed = await fetch(`${srv.baseUrl}/api/widget/feed`, {
        headers: { Authorization: `Bearer ${tokJson.token}` },
      });
      expect(revokedFeed.status).toBe(401);

      // Clear background monitor cleanly
      const delMon = await fetch(`${srv.baseUrl}/api/alerts/monitor`, { method: 'DELETE' });
      expect(delMon.status).toBe(200);
    } finally {
      await srv.close();
    }
  });

  it('renders ChartsView strictly with TradingView and Multi-Chart TradingView Grid (no local Lightweight tab)', async () => {
    render(
      <ConsentProvider>
        <TradingProvider>
          <ChartsView />
        </TradingProvider>
      </ConsentProvider>
    );

    expect(await screen.findByRole('button', { name: /^TradingView$/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Multi-Chart ODIN Supercharts Workspace/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Lightweight Chart/i })).toBeNull();
  });

  it('routes Scout Open Chart directly to TradingView Live Feed with Swing High/Low and Fib Retracement markup', async () => {
    const ScoutToTvHarness: React.FC = () => {
      const { openScoutChartFocus, selectedPair } = useTrading();
      return (
        <div>
          <span data-testid="selected-pair-name">{selectedPair}</span>
          <button
            type="button"
            onClick={() =>
              openScoutChartFocus({
                alertId: 'scout-tv-1',
                pair: 'GBP/USD',
                timeframe: '5m',
                direction: 'BULLISH',
                primaryLabel: '5m Bullish Order Block',
                windowStartTs: 1_760_000_000_000,
                windowEndTs: 1_760_003_600_000,
                swingHigh: { type: 'HIGH', price: 1.275, timestamp: 1_760_000_600_000 },
                swingLow: { type: 'LOW', price: 1.265, timestamp: 1_760_001_800_000 },
                fibLevels: [
                  { ratio: 0.5, label: '0.5', price: 1.27, isGoldenZone: true },
                ],
                overlays: [
                  {
                    kind: 'line',
                    id: 'ov-entry',
                    label: 'Entry 1.2688',
                    color: '#f59e0b',
                    price: 1.2688,
                  },
                ],
                createdAt: Date.now(),
              })
            }
          >
            Trigger Scout Chart
          </button>
          <ChartsView />
        </div>
      );
    };

    render(
      <ConsentProvider>
        <TradingProvider>
          <ScoutToTvHarness />
        </TradingProvider>
      </ConsentProvider>
    );

    // Start in Multi-Chart Grid first, then trigger Scout Open Chart -> must route to TradingView (LIVE_FEED)
    fireEvent.click(await screen.findByRole('button', { name: /Multi-Chart ODIN Supercharts Workspace/i }));
    fireEvent.click(screen.getByRole('button', { name: /Trigger Scout Chart/i }));

    await waitFor(() => {
      expect(screen.getByText(/LIVE MARKET FEED \(TradingView Interactive Chart\)/i)).toBeTruthy();
      expect(screen.getByTestId('tv-scout-markup-dock')).toBeTruthy();
    });

    expect(screen.getAllByText(/1\.27500/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/1\.26500/).length).toBeGreaterThan(0);
    expect(screen.getByText(/^0\.5$/)).toBeTruthy();
    expect(screen.getAllByText(/1\.27000/).length).toBeGreaterThan(0);
    expect(screen.getByTestId('selected-pair-name').textContent).toBe('GBP/USD');
  });

  it('virtualizes large JournalView trade datasets without rendering all 1,200 DOM rows', async () => {
    const hugeTrades = Array.from({ length: 1200 }, (_, i) => makeSampleTrade(i));
    localStorage.setItem('odin_trading_system_trades_v10', JSON.stringify(hugeTrades));

    render(
      <ConsentProvider>
        <TradingProvider>
          <JournalView />
        </TradingProvider>
      </ConsentProvider>
    );

    expect(await screen.findByText(/Showing 1,200 trade\(s\)/i)).toBeTruthy();
    const scrollBox = screen.getByTestId('journal-virtual-table-scroll');
    const renderedRows = scrollBox.querySelectorAll('tbody tr[data-index]');
    expect(renderedRows.length).toBeGreaterThan(0);
    expect(renderedRows.length).toBeLessThan(60);
  });

  it('virtualizes MarketScreenerView table cleanly', async () => {
    render(
      <ConsentProvider>
        <TradingProvider>
          <MarketScreenerView />
        </TradingProvider>
      </ConsentProvider>
    );

    expect(await screen.findByTestId('screener-virtual-table-scroll')).toBeTruthy();
  });

  it('lets users choose widget features in Settings -> Widgets, click Add Widget, and render standalone ?mode=widget view', async () => {
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      if (urlStr.includes('/api/widget/snapshot')) {
        return new Response(
          JSON.stringify({ ok: true, data: {}, token: { configured: false, last4: null, issuedAt: null } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchSpy);

    const SettingsAndStandaloneHarness: React.FC = () => {
      const { settings } = useTrading();
      const [standalone, setStandalone] = React.useState(false);
      return (
        <div>
          <div data-testid="selected-widget-features">
            {(settings.widgetPreferences?.enabledFeatures || []).join(',')}
          </div>
          {standalone ? (
            <WidgetStandaloneView
              onExitWidgetMode={() => setStandalone(false)}
              onQuickLog={() => {}}
              onCustomizeWidgets={() => setStandalone(false)}
            />
          ) : (
            <SettingsPanel mode="page" />
          )}
          <button type="button" onClick={() => setStandalone((s) => !s)}>
            Toggle Standalone
          </button>
        </div>
      );
    };

    render(
      <ConsentProvider>
        <TradingProvider>
          <SettingsAndStandaloneHarness />
        </TradingProvider>
      </ConsentProvider>
    );

    const widgetsTab = await screen.findByRole('button', { name: /^Widgets$/i });
    fireEvent.click(widgetsTab);

    // Uncheck Active Kill Zone feature (enabled by default)
    const killZoneCheckbox = await screen.findByLabelText(/Include Active Kill Zone/i);
    fireEvent.click(killZoneCheckbox);

    // Click Add Widget
    const addWidgetBtn = screen.getByRole('button', { name: /^Add Widget$/i });
    fireEvent.click(addWidgetBtn);

    await waitFor(() => {
      const featureText = screen.getByTestId('selected-widget-features').textContent || '';
      expect(featureText).not.toContain('kill_zone');
      expect(featureText).toContain('account_equity');
    });

    // Switch into standalone widget mode and confirm Kill Zone is hidden while Equity & Quick Action render
    fireEvent.click(screen.getByRole('button', { name: /Toggle Standalone/i }));
    expect(await screen.findByTestId('odin-standalone-widget')).toBeTruthy();
    expect(screen.queryByText(/Session/i)).toBeNull();
    expect(screen.getByRole('button', { name: /\+ Log Setup/i })).toBeTruthy();
  });

  it('validates & quarantines malformed DB rows via dbRowSchemas without throwing', () => {
    resetDbSanitizationStats();

    expect(coerceFiniteNumber('not-a-num', 42, 'trades', 'entry')).toBe(42);
    expect(coerceOptionalFiniteNumber('bad', 'trades', 'pnl')).toBeUndefined();
    expect(coerceOptionalFiniteNumber('')).toBeUndefined();
    expect(coerceTimestampMs('2026-12-20T00:00:00Z', 0)).toBeGreaterThan(0);
    expect(coerceTimestampMs('invalid-date', 999, 'trades', 'created')).toBe(999);
    expect(coerceEnum('BAD', ['BUY', 'SELL'] as const, 'BUY', 'trades', 'dir')).toBe('BUY');
    expect(coerceRecord(['bad'], 'settings', 'ai')).toEqual({});
    expect(coerceArray('bad', 'trades', 'tags')).toEqual([]);
    expect(sanitizeStringArray([1, 'valid', ''], [], 'trades', 'tags')).toEqual(['valid']);
    expect(sanitizeStringArray('bad', ['fallback'], 'trades', 'tags')).toEqual(['fallback']);

    const prefs = sanitizeWidgetPreferences({
      enabledFeatures: ['account_equity', 'unknown_feature'],
      platformTarget: 'android',
      compactDensity: true,
      refreshSeconds: 120,
    });
    expect(prefs?.preferredPlatform).toBe('android');
    expect(prefs?.enabledFeatures).toEqual(['account_equity']);
    expect(prefs?.compactMode).toBe(true);
    expect(prefs?.refreshIntervalSec).toBe(120);
    expect(sanitizeWidgetPreferences(null)).toBeUndefined();

    const decoded = decodeValidatedRows(
      [
        { id: 't1', entry_price: '1.085', stop_loss_price: '1.080', take_profit_price: '1.095' },
        { id: '', entry_price: '1.085' },
        'corrupt-string',
      ],
      DbTradeBaseSchema,
      'trades'
    );
    expect(decoded.items).toHaveLength(1);
    expect(decoded.quarantinedCount).toBe(2);

    const safeBatch = decodeSafeBatch(
      [
        { id: 'a1', initial_balance: '100000', current_balance: 'bad' },
        { id: null },
      ],
      'accounts',
      (row) => row,
      DbAccountBaseSchema
    );
    expect(safeBatch).toHaveLength(1);
    expect(safeBatch[0].initial_balance).toBe(100000);
    expect(safeBatch[0].current_balance).toBe(50000);

    const report = getDbSanitizationReport();
    expect(report.totalQuarantined).toBeGreaterThanOrEqual(3);
    expect(report.totalRepaired).toBeGreaterThanOrEqual(5);
  });

  it('builds prop-firm widget snapshots, filters all features, and runs WidgetRegistry + BackgroundAlertManager cycles', async () => {
    const propAccount: TradingAccount = {
      id: 'acc-prop-vitest',
      name: 'FTMO 100K',
      type: 'PROP_FIRM',
      initialBalance: 100000,
      currentBalance: 103500,
      currency: 'USD',
      propFirmConfig: {
        propFirmName: 'FTMO 100K',
        targetEquity: 110000,
        targetProfitPct: 10,
        maxTotalDrawdownPct: 10,
        maxDailyLossPct: 5,
        trailingDrawdown: false,
        status: 'ACTIVE',
      },
      transactions: [],
      createdAt: 1_760_000_000_000,
      updatedAt: 1_760_000_000_000,
    };

    const snap = buildWidgetSnapshot({
      activeAccount: propAccount,
      trades: [
        { ...makeSampleTrade(0), accountId: 'acc-prop-vitest', status: 'OPEN', date: '2026-12-20' },
        { ...makeSampleTrade(1), accountId: 'acc-prop-vitest', status: 'WIN', pnlUSD: 1500, date: '2026-12-20' },
      ],
      settings: DEFAULT_USER_SETTINGS,
      alerts: [
        {
          id: 'al-1',
          symbol: 'EUR/USD',
          targetPrice: 1.09,
          condition: 'ABOVE',
          message: 'Alert',
          createdAt: 1,
          isTriggered: false,
          isPersistent: false,
        },
      ],
      now: new Date('2026-12-20T07:30:00Z'),
    });
    expect(snap.propCushionPct).toBe(13.5);
    expect(snap.openTradesCount).toBe(1);
    expect(snap.armedAlertsCount).toBe(1);

    const allFiltered = filterSnapshotByFeatures(snap, [
      'account_equity',
      'prop_cushion',
      'kill_zone',
      'open_trades',
      'price_alerts',
      'quick_log',
    ]);
    expect(allFiltered.propCushionFormatted).toBe('13.50% DD Cushion');
    expect(allFiltered.alertsSummary).toBe('1 Armed · 0 Triggered');
    expect(allFiltered.openTradesCount).toBe(1);

    const resolved = resolveWidgetPreferences(DEFAULT_USER_SETTINGS);
    expect(resolved.preferredPlatform).toBe('windows');

    const reg = new WidgetRegistry();
    const tok = reg.issueToken('user-cov');
    expect(reg.getTokenMetadata('user-cov').configured).toBe(true);
    expect(reg.resolveUserIdByToken(tok.token)).toBe('user-cov');
    reg.revokeToken('user-cov');
    expect(reg.getTokenMetadata('user-cov').configured).toBe(false);

    const loop = new BackgroundAlertManager({
      intervalMs: 60_000,
      resolveProviderForUser: async () => ({
        name: 'MockFeed',
        fetchSymbols: async () => [],
        fetchCandles: async ({ symbol }) => ({
          provider: 'MockFeed',
          symbol,
          interval: '1m',
          truncated: false,
          windowsFetched: 1,
          cacheHits: 0,
          candles: [
            { timestamp: 1, open: 1.08, high: 1.085, low: 1.079, close: 1.081, volume: 5 },
            { timestamp: 2, open: 1.081, high: 1.095, low: 1.08, close: 1.092, volume: 8 },
          ],
        }),
      }),
      resolveWebhookForUser: async () => null,
    });
    loop.upsertMonitor({
      userId: 'user-cov',
      enabled: true,
      alerts: [
        {
          id: 'al-loop',
          symbol: 'EUR/USD',
          targetPrice: 1.09,
          condition: 'ABOVE',
          message: 'Fired',
          createdAt: 1,
          isTriggered: false,
          isPersistent: false,
        },
      ],
    });
    const cycleRes = await loop.runCycleNow();
    expect(cycleRes.triggeredTotal).toBe(1);
    expect(loop.getStatus('user-cov').activeAlertCount).toBe(0);
    loop.clearMonitor('user-cov');
    expect(loop.getStatus('user-cov').enabled).toBe(false);
    loop.stop();
  });

  it('supports interactive Fib Retracement inputs and Bearish flip inside TradingView Markup Dock', async () => {
    render(
      <ConsentProvider>
        <TradingProvider>
          <ChartsView />
        </TradingProvider>
      </ConsentProvider>
    );

    const fibBtn = await screen.findByRole('button', { name: /Fib & Swings/i });
    fireEvent.click(fibBtn);
    expect(await screen.findByTestId('tv-scout-markup-dock')).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Fib Swing High/i), { target: { value: '2700' } });
    fireEvent.change(screen.getByLabelText(/Fib Swing Low/i), { target: { value: '2600' } });
    fireEvent.click(screen.getByRole('button', { name: /^Bear$/i }));

    expect(screen.getByText(/^0\.5$/)).toBeTruthy();
    expect(screen.getAllByText(/2650\.00000|2650\.00/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/61\.8% Golden/i)).toBeNull();
  });
});
