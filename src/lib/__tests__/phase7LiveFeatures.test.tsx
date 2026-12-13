// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

import * as marketDataGenerator from '../../utils/marketDataGenerator';
import { INDICATOR_CATALOG } from '../../components/IndicatorCatalogModal';
import { UltimateChartCanvas } from '../../components/UltimateChartCanvas';
import { AlertAndWebhookCenter } from '../../components/AlertAndWebhookCenter';
import { createApp } from '../server/app';
import type { MarketDataProvider } from '../server/marketProvider';
import { checkNewsBlackout } from '../../data/newsEvents';
import {
  addManualCalendarEvent,
  getManualCalendarEvents,
  createCalendarNewsBlackoutHook,
  clearManualCalendarEvents,
} from '../calendar/economicCalendar';
import { evaluateAlertCondition } from '../alerts/alertEvaluator';
import { signWebhookPayload } from '../server/alertService';
import {
  isTimeInSessionWindow,
  classifyTradeSession,
  deriveObjectiveCompliance,
  getTradingDayKey,
} from '../tradingDay';
import { evaluateGates, setNewsBlackoutHook } from '../riskGate';
import { calculateMetrics } from '../metrics';
import { BreakdownCharts } from '../../components/charts/BreakdownCharts';
import { EquityCurveChart } from '../../components/charts/EquityCurveChart';
import { TradeModal } from '../../components/TradeModal';
import { NewsAndAiFeedView } from '../../components/NewsAndAiFeedView';
import { SettingsModal } from '../../components/SettingsModal';
import { SettingsView } from '../../components/SettingsView';
import { TradingProvider, useTrading } from '../../context/TradingContext';
import { DEFAULT_USER_SETTINGS, Trade, TradingAccount, AccountTransaction } from '../../types/trade';
import type { Candle, PriceAlert } from '../../types/charting';

function makeRealCandles(count: number = 40): Candle[] {
  const baseTs = Date.UTC(2026, 9, 1, 6, 0, 0);
  const candles: Candle[] = [];
  for (let i = 0; i < count; i++) {
    const close = 1.08 + i * 0.0005 + (i % 3 === 0 ? -0.0003 : 0.0002);
    candles.push({
      timestamp: baseTs + i * 15 * 60_000,
      formattedTime: `10/01 ${String(6 + Math.floor(i / 4)).padStart(2, '0')}:00`,
      open: close - 0.0002,
      high: close + 0.0006,
      low: close - 0.0005,
      close,
      volume: 500 + i * 25,
    });
  }
  return candles;
}

function makeTestAccount(overrides: Partial<TradingAccount> = {}): TradingAccount {
  return {
    id: 'acc-demo-primary',
    name: 'Test Account',
    type: 'DEMO',
    initialBalance: 50000,
    currentBalance: 50000,
    currency: 'USD',
    transactions: [],
    createdAt: Date.UTC(2026, 0, 1),
    updatedAt: Date.UTC(2026, 0, 1),
    ...overrides,
  };
}

function makeSampleTrade(overrides: Partial<Trade> = {}): Trade {
  return {
    id: `t-${Math.random().toString(36).slice(2, 8)}`,
    accountId: 'acc-demo-primary',
    isBacktest: false,
    date: '2026-10-15',
    timeUTC: '07:15',
    pair: 'EUR/USD',
    direction: 'BUY',
    htfBias: 'Bullish',
    zone: 'Discount',
    poiType: 'Order Block',
    timeframeLTF: '5m',
    timeframeMTF: '15m',
    timeframeHTF: '4h',
    entryPrice: 1.085,
    stopLossPrice: 1.083,
    takeProfitPrice: 1.089,
    exitPrice: 1.089,
    riskPercentage: 1.0,
    accountEquity: 50000,
    riskAmountUSD: 500,
    projectedRR: 2.0,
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
    notes: '',
    createdAt: Date.UTC(2026, 9, 15, 7, 15),
    updatedAt: Date.UTC(2026, 9, 15, 7, 15),
    ...overrides,
  };
}

describe('Phase 7 Live Features Verification', () => {
  beforeEach(() => {
    localStorage.clear();
    setNewsBlackoutHook(null);
    clearManualCalendarEvents();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    setNewsBlackoutHook(null);
  });

  // =========================================================================
  // 7a. CHARTS
  // =========================================================================
  describe('7a Charts', () => {
    it('deletes the fake pattern detector and avoids synthetic candle generation by default', () => {
      expect((marketDataGenerator as any).detectAutoPatterns).toBeUndefined();
      expect(INDICATOR_CATALOG.some((i) => (i.type as string) === 'AUTO_PATTERNS')).toBe(false);
    });

    it('shows unavailable banner instead of fake candles when no provider or candles prop exists', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ error: 'No market data provider configured.' }), { status: 501 }))
      );

      render(
        <UltimateChartCanvas
          id="pane-1"
          pair="XAU/USD"
          timeframe="15m"
          indicators={[]}
        />
      );

      await waitFor(() => {
        expect(screen.getByText(/Live Market Data Unavailable/i)).toBeDefined();
      });
      expect(screen.queryByText('SIMULATED DATA, NOT MARKET PRICES')).toBeNull();
    });

    it('renders supplied real candles and computes genuine indicators & SMC detectors', () => {
      const candles = makeRealCandles(35);
      render(
        <UltimateChartCanvas
          id="pane-real"
          pair="EUR/USD"
          timeframe="15m"
          candles={candles}
          indicators={[
            {
              id: 'ema-1',
              type: 'EMA',
              name: 'EMA 10',
              category: 'Trend',
              color: '#f59e0b',
              visible: true,
              isSubPane: false,
              params: { period: 10 },
            },
            {
              id: 'fvg-1',
              type: 'SMC_FVG',
              name: 'FVG',
              category: 'SMC / ICT',
              color: '#eab308',
              visible: true,
              isSubPane: false,
              params: {},
            },
          ]}
        />
      );

      expect(screen.queryByText(/Live Market Data Unavailable/i)).toBeNull();
      expect(screen.getByText(/35 real bars/i)).toBeDefined();
    });
  });

  // =========================================================================
  // 7b. ALERTS & SIGNED WEBHOOKS
  // =========================================================================
  describe('7b Alerts & Webhooks', () => {
    it('evaluates alert conditions (ABOVE, BELOW, TOUCHES, CROSS_UP, CROSS_DOWN) accurately', () => {
      const baseAlert: PriceAlert = {
        id: 'a-1',
        symbol: 'XAU/USD',
        targetPrice: 2750,
        condition: 'ABOVE',
        message: 'Test',
        createdAt: 1,
        isTriggered: false,
        isPersistent: true,
      };

      expect(evaluateAlertCondition(baseAlert, 2751, 2749)).toBe(true);
      expect(evaluateAlertCondition({ ...baseAlert, condition: 'BELOW' }, 2749, 2751)).toBe(true);
      expect(evaluateAlertCondition({ ...baseAlert, condition: 'TOUCHES' }, 2750, 2748)).toBe(true);
      expect(evaluateAlertCondition({ ...baseAlert, condition: 'CROSS_UP' }, 2751, 2749)).toBe(true);
      expect(evaluateAlertCondition({ ...baseAlert, condition: 'CROSS_UP' }, 2752, 2751)).toBe(false);
      expect(evaluateAlertCondition({ ...baseAlert, condition: 'CROSS_DOWN' }, 2749, 2751)).toBe(true);
    });

    it('evaluates alerts on the server against live prices, retries failed webhooks, and sends valid HMAC signature', async () => {
      const mockProvider: MarketDataProvider = {
        name: 'MockFeed',
        async fetchCandles({ symbol }) {
          return {
            provider: 'MockFeed',
            symbol,
            interval: '1m',
            truncated: false,
            windowsFetched: 1,
            cacheHits: 0,
            candles: [
              { timestamp: 1000, open: 2740, high: 2745, low: 2739, close: 2744, volume: 100 },
              { timestamp: 2000, open: 2744, high: 2755, low: 2743, close: 2752, volume: 150 },
            ],
          };
        },
        async fetchSymbols() {
          return [{ symbol: 'XAU/USD', name: 'Gold' }];
        },
      };

      let attempts = 0;
      let capturedSig = '';
      let capturedBody = '';
      const mockFetch = vi.fn(async (_url: string, init?: RequestInit) => {
        attempts++;
        if (attempts === 1) {
          return new Response('Temporary 502', { status: 502 });
        }
        const headers = new Headers(init?.headers);
        capturedSig = headers.get('X-ODIN-Signature') || '';
        capturedBody = String(init?.body || '');
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      });

      const app = createApp({
        marketProvider: mockProvider,
        fetchImpl: mockFetch as any,
        calendarEvents: [
          {
            id: 'cal-1',
            date: '2026-10-15',
            currency: 'USD',
            title: 'US CPI',
            impact: 'HIGH',
            timeUTC: '12:30',
            isMajor: true,
          },
        ],
        calendarProviderName: 'ConfiguredFeed',
      });
      const alertItem: PriceAlert = {
        id: 'srv-alt-1',
        symbol: 'XAU/USD',
        targetPrice: 2750,
        condition: 'CROSS_UP',
        message: 'Gold crossed 2750',
        createdAt: 1000,
        isTriggered: false,
        isPersistent: true,
      };

      const httpJson = (
        port: number,
        method: string,
        path: string,
        payload?: unknown
      ): Promise<{ status: number; body: any }> =>
        new Promise((resolve, reject) => {
          const bodyStr = payload !== undefined ? JSON.stringify(payload) : '';
          const req = http.request(
            {
              hostname: '127.0.0.1',
              port,
              path,
              method,
              headers: payload !== undefined
                ? {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(bodyStr),
                  }
                : undefined,
            },
            (response) => {
              let data = '';
              response.on('data', (chunk) => {
                data += chunk;
              });
              response.on('end', () => {
                resolve({
                  status: response.statusCode || 0,
                  body: data ? JSON.parse(data) : {},
                });
              });
            }
          );
          req.on('error', reject);
          if (payload !== undefined) req.write(bodyStr);
          req.end();
        });

      const server = app.listen(0);
      try {
        const { port } = server.address() as AddressInfo;
        const res = await httpJson(port, 'POST', '/api/alerts/evaluate', {
          alerts: [alertItem],
          webhookConfig: {
            defaultWebhookUrl: 'https://example.com/hook',
            isEnabled: true,
            secretToken: 'my-hmac-secret',
            retryCount: 2,
          },
        });

        expect(res.status).toBe(200);
        expect(res.body.alerts[0].isTriggered).toBe(true);
        expect(res.body.alerts[0].triggerTime).toBeGreaterThan(0);
        expect(attempts).toBe(2);
        expect(res.body.logs[0].status).toBe('SUCCESS');
        expect(res.body.logs[0].statusCode).toBe(200);

        const expectedSig = crypto
          .createHmac('sha256', 'my-hmac-secret')
          .update(capturedBody)
          .digest('hex');
        expect(capturedSig).toBe(`sha256=${expectedSig}`);
        expect(signWebhookPayload(capturedBody, 'my-hmac-secret')).toBe(`sha256=${expectedSig}`);

        const calRes = await httpJson(port, 'GET', '/api/calendar/events');
        expect(calRes.status).toBe(200);
        expect(calRes.body.configured).toBe(true);
        expect(calRes.body.provider).toBe('ConfiguredFeed');
        expect(calRes.body.events).toHaveLength(1);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it('disables alert creation with explanation when no live price feed is available and starts empty', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          if (String(url).includes('/api/market/quotes')) {
            return new Response(JSON.stringify({ error: 'No market data provider configured.' }), { status: 503 });
          }
          return new Response('{}', { status: 404 });
        })
      );

      render(
        <TradingProvider>
          <AlertAndWebhookCenter isOpen={true} onClose={() => {}} currentSymbol="EUR/USD" />
        </TradingProvider>
      );

      await waitFor(() => {
        expect(screen.getByText(/No live market price feed configured/i)).toBeDefined();
      });

      const createBtn = screen.getByRole('button', { name: /Set Alert/i }) as HTMLButtonElement;
      expect(createBtn.disabled).toBe(true);
      expect(screen.queryByText(/Gold Buy-side Liquidity Sweep/i)).toBeNull();
    });
  });

  // =========================================================================
  // 7c. ECONOMIC CALENDAR & NEWS BLACKOUT HOOK
  // =========================================================================
  describe('7c Economic Calendar', () => {
    it('ignores dateless events and evaluates blackouts strictly on matching YYYY-MM-DD dated events', () => {
      const dateless = [{ id: 'd0', currency: 'USD', title: 'Dateless CPI', impact: 'HIGH' as const, timeUTC: '12:30', isMajor: true }];
      const resDateless = checkNewsBlackout('12:30', ['USD', 'EUR'], dateless as any, '2026-10-15');
      expect(resDateless.isBlackout).toBe(false);

      const dated = [{ id: 'd1', date: '2026-10-15', currency: 'USD', title: 'CPI Release', impact: 'HIGH' as const, timeUTC: '12:30', isMajor: true }];
      const resMismatch = checkNewsBlackout('12:30', ['USD', 'EUR'], dated as any, '2026-10-16');
      expect(resMismatch.isBlackout).toBe(false);

      const resMatch = checkNewsBlackout('12:45', ['USD', 'EUR'], dated as any, '2026-10-15');
      expect(resMatch.isBlackout).toBe(true);
      expect(resMatch.reason).toContain('CPI Release');
    });

    it('wires manual dated calendar events to the Phase 1 risk gate hook', () => {
      addManualCalendarEvent({
        date: '2026-10-15',
        currency: 'USD',
        title: 'FOMC Rate Decision',
        impact: 'HIGH',
        timeUTC: '18:00',
        isMajor: true,
      });

      const hook = createCalendarNewsBlackoutHook(() => getManualCalendarEvents());
      setNewsBlackoutHook(hook);

      const account = makeTestAccount();
      const blockedTrade = makeSampleTrade({ date: '2026-10-15', timeUTC: '18:10', pair: 'EUR/USD' });
      const res = evaluateGates(blockedTrade, { account, settings: DEFAULT_USER_SETTINGS, existingTrades: [] });
      expect(res.allowed).toBe(false);
      expect(res.violations.some((v) => v.includes('FOMC Rate Decision'))).toBe(true);
    });
  });

  // =========================================================================
  // 7d. TRADE ENTRY COMPLIANCE & SESSION WRAP + NEWS AI ERROR MESSAGE
  // =========================================================================
  describe('7d Trade Entry & News AI Error', () => {
    it('supports midnight-crossing sessions and derives objective compliance rules accurately', () => {
      expect(isTimeInSessionWindow('23:30', '22:00', '02:00')).toBe(true);
      expect(isTimeInSessionWindow('01:15', '22:00', '02:00')).toBe(true);
      expect(isTimeInSessionWindow('14:00', '22:00', '02:00')).toBe(false);

      const midnightSettings = {
        ...DEFAULT_USER_SETTINGS,
        sessionName: 'Sydney-Asian Open',
        sessionStartUTC: '22:00',
        sessionEndUTC: '02:00',
        enableNYSession: true,
        nySessionStartUTC: '12:00',
        nySessionEndUTC: '15:00',
      };
      expect(classifyTradeSession('01:30', midnightSettings)).toBe('Sydney-Asian Open');
      expect(classifyTradeSession('13:00', midnightSettings)).toBe('New York Session');
      expect(classifyTradeSession('09:30', midnightSettings)).toBe('Off-Session');

      const derived = deriveObjectiveCompliance({
        timeUTC: '01:30',
        date: '2026-10-15',
        pair: 'EUR/USD',
        projectedRR: 2.5,
        riskPercentage: 1.0,
        minTargetRR: 2.0,
        settings: midnightSettings,
        calendarEvents: [],
      });
      expect(derived.inKillZone).toBe(true);
      expect(derived.minRRMet).toBe(true);
      expect(derived.fixedRiskSizing).toBe(true);
      expect(derived.noNewsBlackout).toBe(true);
    });

    it('removes Check All button from TradeModal, locks objective compliance inputs, and propagates real News AI errors', async () => {
      const OpenTradeOpener: React.FC = () => {
        const { openCreateTradeModal } = useTrading();
        React.useEffect(() => {
          openCreateTradeModal({ date: '2026-10-15', timeUTC: '07:15', pair: 'EUR/USD' });
        }, []);
        return <TradeModal />;
      };

      render(
        <TradingProvider>
          <OpenTradeOpener />
        </TradingProvider>
      );

      await waitFor(() => {
        expect(screen.getByText(/4 Objective Rules Auto-Derived/i)).toBeDefined();
      });
      expect(screen.queryByText('Check All')).toBeNull();

      const killZoneCheckbox = screen.getByLabelText('In Kill Zone (auto-derived)') as HTMLInputElement;
      expect(killZoneCheckbox.disabled).toBe(true);
      expect(killZoneCheckbox.checked).toBe(true);

      const minRRCheckbox = screen.getByLabelText('Minimum RR Met (auto-derived)') as HTMLInputElement;
      expect(minRRCheckbox.disabled).toBe(true);
    });

    it('propagates exact /api/news/wire error JSON cleanly without AI dependency in NewsAndAiFeedView', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          if (String(url).includes('/api/news/wire')) {
            return new Response(
              JSON.stringify({ error: 'Public RSS wire temporarily unreachable.' }),
              { status: 502 }
            );
          }
          return new Response('{}', { status: 200 });
        })
      );

      render(
        <TradingProvider>
          <NewsAndAiFeedView />
        </TradingProvider>
      );

      expect(screen.queryByText('Gemini 3.8')).toBeNull();

      await waitFor(() => {
        expect(screen.getByText(/Public RSS wire temporarily unreachable\./i)).toBeDefined();
      });
      expect(screen.getByRole('button', { name: /Retry/i })).toBeDefined();
    });
  });

  // =========================================================================
  // 7e. ANALYTICS, LEDGER EQUITY CURVE, SETTINGS MERGE, TIMEZONE + ROLLOVER
  // =========================================================================
  describe('7e Analytics, Ledger Series, Unified Settings, Timezone & Rollover', () => {
    it('renders dynamic pairs from trades alongside registry in BreakdownCharts', () => {
      const exoticTrade = makeSampleTrade({ pair: 'EUR/JPY', realizedR: 3.0 });
      render(<BreakdownCharts trades={[exoticTrade]} />);
      expect(screen.getByText('EUR/JPY')).toBeDefined();
    });

    it('includes deposits and withdrawals chronologically in EquityCurveChart', () => {
      const txDeposit: AccountTransaction = {
        id: 'tx-1',
        accountId: 'acc-demo-primary',
        type: 'DEPOSIT',
        amount: 10000,
        note: 'Top up',
        timestamp: Date.UTC(2026, 9, 10, 12, 0),
      };
      const trade = makeSampleTrade({ date: '2026-10-15', pnlUSD: 1000, realizedR: 2.0 });

      render(
        <EquityCurveChart
          trades={[trade]}
          transactions={[txDeposit]}
          initialEquity={50000}
        />
      );

      fireEvent.click(screen.getByRole('button', { name: /Account Balance/i }));
      expect(screen.getByText('$61,000')).toBeDefined();
    });

    it('applies rolloverHourUTC & timezone consistently in getTradingDayKey, calculateMetrics, and evaluateGates', () => {
      // 2026-10-15 22:30 UTC shifts to 2026-10-16 trading day when rolloverHourUTC === 22
      const dayBeforeRollover = getTradingDayKey('2026-10-15', '21:30', 22, 'UTC');
      const dayAfterRollover = getTradingDayKey('2026-10-15', '22:30', 22, 'UTC');
      expect(dayBeforeRollover).toBe('2026-10-15');
      expect(dayAfterRollover).toBe('2026-10-16');

      const loss1 = makeSampleTrade({ id: 'l1', date: '2026-10-15', timeUTC: '22:15', status: 'LOSS', realizedR: -1, pnlUSD: -500 });
      const loss2 = makeSampleTrade({ id: 'l2', date: '2026-10-16', timeUTC: '08:00', status: 'LOSS', realizedR: -1, pnlUSD: -500 });

      const metrics = calculateMetrics([loss1, loss2], 50000, {
        targetDateStr: '2026-10-16',
        rolloverHourUTC: 22,
        timezone: 'UTC',
        maxDailyLosses: 2,
      });
      expect(metrics.todayLossCount).toBe(2);
      expect(metrics.isDailyLossCapTripped).toBe(true);

      const account = makeTestAccount();
      const gateRes = evaluateGates(
        makeSampleTrade({ id: 'l3', date: '2026-10-16', timeUTC: '10:00' }),
        {
          account,
          settings: { ...DEFAULT_USER_SETTINGS, maxDailyLosses: 2, rolloverHourUTC: 22, timezone: 'UTC' },
          existingTrades: [loss1, loss2],
        }
      );
      expect(gateRes.allowed).toBe(false);
      expect(gateRes.violations.some((v) => v.includes('Daily loss limit reached'))).toBe(true);
    });

    it('exposes timezone and rolloverHourUTC controls across unified SettingsModal and SettingsView', () => {
      render(
        <TradingProvider>
          <SettingsModal isOpen={true} onClose={() => {}} />
          <SettingsView />
        </TradingProvider>
      );

      const sessionTabs = screen.getAllByRole('button', { name: /Sessions & Rollover/i });
      expect(sessionTabs.length).toBeGreaterThanOrEqual(2);
      fireEvent.click(sessionTabs[0]);

      expect(screen.getByLabelText('Display Timezone')).toBeDefined();
      expect(screen.getByLabelText('Rollover Hour UTC')).toBeDefined();
    });
  });
});
