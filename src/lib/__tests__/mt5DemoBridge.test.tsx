// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import {
  buildMt5TradeComment,
  calculateMt5LotSize,
  generateMt5BridgeEaSource,
  isMt5BridgeConnected,
  matchTradeByMt5Comment,
  normalizeMt5Symbol,
  validateMt5OrderGeometry,
} from '../mt5/mt5Helpers';
import {
  DEFAULT_SCOUT_MT5_BOT_CONFIG,
  generateStandaloneScoutMt5Bot,
} from '../mt5/scoutMt5BotGenerator';
import {
  cancelMt5Order,
  disconnectMt5,
  fetchMt5Status,
  issueMt5EaToken,
  revokeMt5EaToken,
  saveMt5Config,
  submitMt5Order,
  syncMt5Now,
  testMt5Connection,
} from '../mt5/mt5Client';
import { Mt5BridgeError, Mt5Manager } from '../server/mt5Service';
import { ScoutMt5Panel } from '../../components/scout/ScoutMt5Panel';
import type { Mt5StatusResponse } from '../../types/mt5';

describe('MT5 Helpers', () => {
  it('normalizes symbols with optional broker suffix and custom overrides', () => {
    expect(normalizeMt5Symbol('EUR/USD')).toBe('EURUSD');
    expect(normalizeMt5Symbol('EUR/USD', 'm')).toBe('EURUSDm');
    expect(normalizeMt5Symbol('XAU/USD', '.pro')).toBe('XAUUSD.pro');
    expect(normalizeMt5Symbol('XAU/USD', 'm', { 'XAU/USD': 'GOLD.raw' })).toBe('GOLD.raw');
  });

  it('calculates realistic MT5 lot sizes across FX and metals', () => {
    // EUR/USD: $10,000 * 1% = $100 risk, 20 pips (0.0020) = $200/lot -> 0.50 lots
    expect(
      calculateMt5LotSize({
        pair: 'EUR/USD',
        accountBalance: 10_000,
        riskPercent: 1,
        entryPrice: 1.1,
        stopLossPrice: 1.098,
      })
    ).toBe(0.5);

    // XAU/USD: $10,000 * 1% = $100 risk, $5 move = $500/lot -> 0.20 lots
    expect(
      calculateMt5LotSize({
        pair: 'XAU/USD',
        accountBalance: 10_000,
        riskPercent: 1,
        entryPrice: 2650,
        stopLossPrice: 2645,
      })
    ).toBe(0.2);

    // Invalid SL distance falls back cleanly to minLot
    expect(
      calculateMt5LotSize({
        pair: 'EUR/USD',
        accountBalance: 10_000,
        riskPercent: 1,
        entryPrice: 1.1,
        stopLossPrice: 1.1,
      })
    ).toBe(0.01);
  });

  it('builds compact MT5-safe comments and matches trades by ticket, positionId, or comment', () => {
    const comment = buildMt5TradeComment('tr-scout-test-m4abc12345678901234567890');
    expect(comment.startsWith('ODIN:')).toBe(true);
    expect(comment.length).toBeLessThanOrEqual(31);

    const trades = [
      {
        id: 'tr-scout-test-alpha1',
        mt5Execution: {
          mode: 'EA_BRIDGE' as const,
          status: 'EXECUTED' as const,
          symbol: 'EURUSD',
          volume: 0.2,
          ticket: '777001',
          positionId: '888001',
          comment: 'ODIN:alpha1',
          queuedAt: 1,
          lastSyncAt: 1,
        },
      },
    ];
    expect(matchTradeByMt5Comment(trades, 'ODIN:alpha1')?.id).toBe('tr-scout-test-alpha1');
    expect(matchTradeByMt5Comment(trades, '', '777001')?.id).toBe('tr-scout-test-alpha1');
    expect(matchTradeByMt5Comment(trades, '', '', '888001')?.id).toBe('tr-scout-test-alpha1');
    expect(matchTradeByMt5Comment(trades, 'ODIN:other')).toBeUndefined();
  });

  it('validates BUY and SELL order geometry strictly', () => {
    expect(
      validateMt5OrderGeometry({
        direction: 'BUY',
        entryPrice: 1.1,
        stopLossPrice: 1.095,
        takeProfitPrice: 1.11,
      }).ok
    ).toBe(true);
    expect(
      validateMt5OrderGeometry({
        direction: 'BUY',
        entryPrice: 1.1,
        stopLossPrice: 1.105,
        takeProfitPrice: 1.11,
      }).ok
    ).toBe(false);
    expect(
      validateMt5OrderGeometry({
        direction: 'SELL',
        entryPrice: 1.1,
        stopLossPrice: 1.105,
        takeProfitPrice: 1.09,
      }).ok
    ).toBe(true);
    expect(
      validateMt5OrderGeometry({
        direction: 'SELL',
        entryPrice: 1.1,
        stopLossPrice: 1.095,
        takeProfitPrice: 1.09,
      }).ok
    ).toBe(false);
  });

  it('generates compile-ready MQL5 EA source with demo lock and blank token input', () => {
    const src = generateMt5BridgeEaSource({
      baseUrl: 'https://odin.example.com/',
      symbolSuffix: 'm',
      pollIntervalSec: 5,
    });
    expect(src).toContain('ACCOUNT_TRADE_MODE_DEMO');
    expect(src).toContain('input string BridgeToken       = "";');
    expect(src).toContain('https://odin.example.com');
    expect(src).toContain('/api/mt5/ea/poll');
    expect(src).toContain('/api/mt5/ea/report');
    expect(src).toContain('g_trade.Buy(');
    expect(src).toContain('g_trade.Sell(');
  });

  it('computes connection staleness accurately for EA_BRIDGE and METAAPI', () => {
    const now = 1_000_000;
    expect(isMt5BridgeConnected({ mode: 'EA_BRIDGE', enabled: true, lastHeartbeatAt: now - 10_000, nowMs: now })).toBe(true);
    expect(isMt5BridgeConnected({ mode: 'EA_BRIDGE', enabled: true, lastHeartbeatAt: now - 60_000, nowMs: now })).toBe(false);
    expect(isMt5BridgeConnected({ mode: 'METAAPI', enabled: true, lastHeartbeatAt: now - 60_000, nowMs: now })).toBe(true);
    expect(isMt5BridgeConnected({ mode: 'NONE', enabled: true, lastHeartbeatAt: now, nowMs: now })).toBe(false);
  });
});

describe('Mt5Manager (EA Bridge + MetaApi Cloud)', () => {
  it('supports EA Bridge token lifecycle, deduplicated queueing, execution receipt, and closed deal sync', async () => {
    let now = 1_700_000_000_000;
    const manager = new Mt5Manager({ nowFn: () => now });
    const userId = 'user-demo-1';

    const issued = manager.issueEaToken(userId);
    expect(issued.token.length).toBe(48);
    expect(manager.resolveUserIdByEaToken(issued.token)).toBe(userId);
    expect(manager.resolveUserIdByEaToken('invalid-token-123456')).toBeNull();

    // Queue order for Scout Lab trade
    const sub1 = await manager.submitOrder(userId, {
      tradeId: 'tr-scout-test-101',
      pair: 'EUR/USD',
      direction: 'BUY',
      entryPrice: 1.1,
      stopLossPrice: 1.098,
      takeProfitPrice: 1.106,
      accountBalance: 10_000,
      riskPercent: 1,
    });
    expect(sub1.duplicate).toBe(false);
    expect(sub1.order.status).toBe('QUEUED');
    expect(sub1.order.symbol).toBe('EURUSD');

    // Duplicate submission is ignored idempotently
    const subDup = await manager.submitOrder(userId, {
      tradeId: 'tr-scout-test-101',
      pair: 'EUR/USD',
      direction: 'BUY',
      entryPrice: 1.1,
      stopLossPrice: 1.098,
      takeProfitPrice: 1.106,
    });
    expect(subDup.duplicate).toBe(true);

    // Reject non-DEMO terminal header
    expect(() => manager.pollOrdersForEa(userId, 'REAL')).toThrow(Mt5BridgeError);

    // Poll dispatches order to EA
    const polled = manager.pollOrdersForEa(userId, 'DEMO');
    expect(polled.orders).toHaveLength(1);
    expect(polled.orders[0].symbol).toBe('EURUSD');

    // Report non-DEMO account is rejected
    expect(() =>
      manager.applyEaReport(userId, {
        account: { login: '999', tradeMode: 'REAL', balance: 5000, equity: 5000 },
      })
    ).toThrow(Mt5BridgeError);

    // Report DEMO account + EXECUTED receipt + open position
    now += 2000;
    const afterExec = manager.applyEaReport(userId, {
      account: {
        login: '50123456',
        broker: 'DemoBroker',
        server: 'DemoBroker-Demo',
        currency: 'USD',
        tradeMode: 'DEMO',
        balance: 10_000,
        equity: 10_045,
        leverage: 100,
        tradeAllowed: true,
      },
      positions: [
        {
          positionId: '44001',
          ticket: '44001',
          symbol: 'EURUSD',
          direction: 'BUY',
          volume: 0.5,
          openPrice: 1.1001,
          currentPrice: 1.101,
          stopLoss: 1.098,
          takeProfit: 1.106,
          profit: 45,
          comment: sub1.order.comment,
        },
      ],
      receipts: [
        {
          id: sub1.order.id,
          tradeId: 'tr-scout-test-101',
          status: 'EXECUTED',
          orderId: '44001',
          ticket: '44001',
          positionId: '44001',
          executedPrice: 1.1001,
        },
      ],
    });
    expect(afterExec.connected).toBe(true);
    expect(afterExec.orders[0].status).toBe('EXECUTED');
    expect(afterExec.orders[0].ticket).toBe('44001');

    // Report closed deal marks order CLOSED
    const afterClose = manager.applyEaReport(userId, {
      deals: [
        {
          dealId: '99001',
          positionId: '44001',
          symbol: 'EURUSD',
          direction: 'BUY',
          volume: 0.5,
          closePrice: 1.106,
          profit: 295,
          swap: 0,
          commission: -3.5,
          comment: sub1.order.comment,
          closeTime: '2026-12-30 12:00:00',
        },
      ],
    });
    expect(afterClose.orders[0].status).toBe('CLOSED');

    // Revoke token stops access
    expect(manager.revokeEaToken(userId)).toBe(true);
    expect(manager.resolveUserIdByEaToken(issued.token)).toBeNull();
  });

  it('blocks REAL MetaApi accounts and executes DEMO orders via MetaApi Cloud REST', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/account-information')) {
        const isReal = url.includes('acct-real-1234');
        return new Response(
          JSON.stringify({
            login: isReal ? 111 : 222,
            broker: 'ICMarkets',
            server: isReal ? 'ICMarketsSC-Live' : 'ICMarketsSC-Demo',
            currency: 'USD',
            type: isReal ? 'ACCOUNT_TRADE_MODE_REAL' : 'ACCOUNT_TRADE_MODE_DEMO',
            balance: 10_000,
            equity: 10_000,
            margin: 0,
            freeMargin: 10_000,
            leverage: 100,
            tradeAllowed: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/trade') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            numericCode: 10009,
            stringCode: 'TRADE_RETCODE_DONE',
            orderId: '551122',
            positionId: '551122',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const manager = new Mt5Manager({ fetchImpl: fetchMock as unknown as typeof fetch });

    // Real account must be rejected
    await expect(
      manager.updateConfig('u1', {
        mode: 'METAAPI',
        enabled: true,
        metaApiRegion: 'new-york',
        metaApiAccountId: 'acct-real-1234',
        metaApiToken: 'secret-token-real-9999',
      })
    ).rejects.toThrow(/Demo-only safety lock/);

    // Demo account succeeds and token is masked
    const status = await manager.updateConfig('u2', {
      mode: 'METAAPI',
      enabled: true,
      metaApiRegion: 'london',
      metaApiAccountId: 'acct-demo-5678',
      metaApiToken: 'secret-token-demo-4321',
    });
    expect(status.config.metaApiTokenConfigured).toBe(true);
    expect(status.config.metaApiTokenLast4).toBe('4321');
    expect(JSON.stringify(status)).not.toContain('secret-token-demo-4321');

    // Execute trade
    const exec = await manager.submitOrder('u2', {
      tradeId: 'tr-scout-test-meta1',
      pair: 'GBP/USD',
      direction: 'SELL',
      entryPrice: 1.27,
      stopLossPrice: 1.273,
      takeProfitPrice: 1.261,
    });
    expect(exec.order.status).toBe('EXECUTED');
    expect(exec.order.ticket).toBe('551122');
  });
});

describe('ScoutMt5Panel UI', () => {
  it('displays demo-only lock, expands setup modes, and renders live MT5 account & positions', () => {
    const sampleStatus: Mt5StatusResponse = {
      ok: true,
      connected: true,
      lastHeartbeatAt: Date.now(),
      lastError: null,
      config: {
        mode: 'EA_BRIDGE',
        enabled: true,
        autoDispatchScoutTrades: true,
        demoOnlyLocked: true,
        symbolSuffix: '',
        symbolOverrides: {},
        useRiskSizing: true,
        riskPercent: 1,
        defaultLotSize: 0.05,
        maxOpenPositions: 10,
        magicNumber: 20261230,
        pollIntervalSec: 5,
        maxSlippagePoints: 30,
        metaApiRegion: 'new-york',
        metaApiAccountId: '',
        metaApiTokenConfigured: false,
        metaApiTokenLast4: null,
        eaTokenConfigured: true,
        eaTokenLast4: 'abcd',
        eaTokenIssuedAt: Date.now(),
        updatedAt: Date.now(),
      },
      account: {
        login: '50123456',
        broker: 'DemoBroker',
        server: 'DemoBroker-Demo',
        currency: 'USD',
        tradeMode: 'DEMO',
        balance: 10_000,
        equity: 10_120.5,
        margin: 120,
        freeMargin: 10_000.5,
        leverage: 100,
        tradeAllowed: true,
        updatedAt: Date.now(),
      },
      positions: [
        {
          positionId: '44001',
          ticket: '44001',
          symbol: 'EURUSD',
          direction: 'BUY',
          volume: 0.5,
          openPrice: 1.1,
          currentPrice: 1.1024,
          stopLoss: 1.098,
          takeProfit: 1.106,
          profit: 120.5,
          swap: 0,
          commission: 0,
          comment: 'ODIN:test1',
          openTime: '2026-12-30 10:00:00',
        },
      ],
      recentDeals: [],
      orders: [],
    };

    render(<ScoutMt5Panel mt5Status={sampleStatus} />);
    expect(screen.getByText(/Live MT5 Demo Bridge/i)).toBeTruthy();
    expect(screen.getByText(/Demo-Only Lock/i)).toBeTruthy();
    expect(screen.getByText(/Connected · #50123456/i)).toBeTruthy();
    expect(screen.getByText(/Live MT5 Positions \(1\)/i)).toBeTruthy();
    expect(screen.getByText('EURUSD')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Manage MT5/i }));
    // When EA_BRIDGE is already configured, panel opens on EA_BRIDGE
    expect(screen.getByText(/Self-Hosted MT5 EA Bridge Setup/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Standalone MT5 Bot/i }));
    expect(screen.getByText(/Standalone ODIN Scout MT5 Bot/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Download ODIN_Scout_Bot\.mq5/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Copy MQL5 Code/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /MetaApi Cloud REST/i }));
    expect(screen.getByText(/MetaApi Cloud Credentials/i)).toBeTruthy();
  });

  afterEach(() => {
    cleanup();
  });

  it('defaults to Standalone MT5 Bot when no MT5 bridge is configured', () => {
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-bot');
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn(async () => {}) },
      configurable: true,
    });

    render(<ScoutMt5Panel mt5Status={null} defaultPairs={['EUR/USD', 'XAU/USD']} />);
    fireEvent.click(screen.getByRole('button', { name: /Get MT5 Bot \/ Connect/i }));
    expect(screen.getByText(/Standalone ODIN Scout MT5 Bot/i)).toBeTruthy();
    expect(screen.getByDisplayValue('EURUSD,XAUUSD')).toBeTruthy();

    fireEvent.change(screen.getByDisplayValue('EURUSD,XAUUSD'), {
      target: { value: 'EURUSD,GBPUSD,XAUUSD' },
    });
    fireEvent.change(screen.getByLabelText(/Timeframes/i), {
      target: { value: '4h/15m' },
    });
    fireEvent.click(screen.getByLabelText(/Kill Zones Only/i));
    fireEvent.click(screen.getByLabelText(/Draw Fib\/POI/i));
    fireEvent.click(screen.getByRole('button', { name: /Download ODIN_Scout_Bot\.mq5/i }));
    fireEvent.click(screen.getByRole('button', { name: /Copy MQL5 Code/i }));
    expect(screen.getByText(/Downloaded ODIN_Scout_Bot\.mq5/i)).toBeTruthy();

    createUrlSpy.mockRestore();
    revokeUrlSpy.mockRestore();
  });
});

describe('Standalone MQL5 Scout Bot Generator', () => {
  it('generates an offline compile-ready ODIN_Scout_Bot.mq5 with zero WebRequest/API keys', () => {
    expect(DEFAULT_SCOUT_MT5_BOT_CONFIG.demoOnlyLock).toBe(true);

    const src = generateStandaloneScoutMt5Bot({
      pairs: ['eur/usd', 'XAUUSD', 'GBPUSD'],
      symbolSuffix: 'm"',
      timeframePreset: '4h/15m',
      riskPercent: 0.75,
      targetRR: 2.5,
      minConfluences: 3,
      cooldownMinutes: 45,
      moveToBEAtR: 1.0,
      requireKillZone: true,
    });

    expect(src).toContain('input ENUM_TIMEFRAMES HtfTimeframe        = PERIOD_H4;');
    expect(src).toContain('input ENUM_TIMEFRAMES LtfTimeframe        = PERIOD_M15;');
    expect(src).toContain('input string         WatchlistPairs       = "EURUSD,XAUUSD,GBPUSD";');
    expect(src).toContain('input string         SymbolSuffix         = "m";');
    expect(src).toContain('input bool           DemoOnlyLock         = true;');
    expect(src).toContain('ACCOUNT_TRADE_MODE_DEMO');
    expect(src).toContain('input double         RiskPercent          = 0.75;');
    expect(src).toContain('input double         TargetRR             = 2.50;');
    expect(src).toContain('input int            MinConfluences       = 3;');
    expect(src).toContain('input int            CooldownMinutes      = 45;');
    expect(src).toContain('input double         MoveToBEAtR          = 1.00;');
    expect(src).toContain('input bool           RequireKillZone      = true;');
    expect(src).toContain('DetectMss(');
    expect(src).toContain('DrawScoutMarkups(');
    expect(src).toContain('CalcRiskLots(');
    expect(src).toContain('LogTradeCsv(');

    // Must be 100% standalone with no external bridge calls or credentials
    expect(src).not.toContain('WebRequest(');
    expect(src).not.toContain('BridgeToken');
    expect(src).not.toContain('/api/mt5/');
  });

  it('maps all Scout timeframe presets to accurate MT5 PERIOD_* enums', () => {
    const h1m5 = generateStandaloneScoutMt5Bot({ timeframePreset: '1h/5m' });
    expect(h1m5).toContain('PERIOD_H1');
    expect(h1m5).toContain('PERIOD_M5');

    const m15m1 = generateStandaloneScoutMt5Bot({ timeframePreset: '15m/1m' });
    expect(m15m1).toContain('PERIOD_M15');
    expect(m15m1).toContain('PERIOD_M1');
  });
});

describe('Mt5Manager extended branches & mt5Client wrappers', () => {
  it('covers EA Bridge testConnection states, config validations, order cancel, and MetaApi sync/errors', async () => {
    let now = 1_700_000_000_000;
    const manager = new Mt5Manager({ nowFn: () => now });

    // NONE mode rejects testConnection and submitOrder
    await expect(manager.testConnection('u-empty')).rejects.toThrow(/Choose EA Bridge or MetaApi/i);
    await expect(
      manager.submitOrder('u-empty', {
        tradeId: 't-none',
        pair: 'EUR/USD',
        direction: 'BUY',
        entryPrice: 1.1,
        stopLossPrice: 1.095,
        takeProfitPrice: 1.11,
      })
    ).rejects.toThrow(/not connected or disabled/i);

    // Config validation checks
    await expect(
      manager.updateConfig('u-val', { metaApiAccountId: 'bad' })
    ).rejects.toThrow(/Account ID must be/i);

    await manager.updateConfig('u-ea', {
      mode: 'EA_BRIDGE',
      enabled: true,
      symbolSuffix: 'm',
      symbolOverrides: { 'XAU/USD': 'GOLDm' },
      useRiskSizing: false,
      defaultLotSize: 0.25,
      riskPercent: 1.5,
      maxOpenPositions: 1,
      magicNumber: 12345,
      pollIntervalSec: 10,
      maxSlippagePoints: 25,
    });

    // No token yet
    const t1 = await manager.testConnection('u-ea');
    expect(t1.ok).toBe(false);
    expect(t1.message).toMatch(/Generate an EA Bridge token/i);

    // Token issued, waiting for heartbeat
    manager.issueEaToken('u-ea');
    const t2 = await manager.testConnection('u-ea');
    expect(t2.ok).toBe(false);
    expect(t2.message).toMatch(/Waiting for first heartbeat/i);

    // Apply heartbeat -> connected
    manager.applyEaReport('u-ea', {
      account: {
        login: '777',
        broker: 'Demo',
        server: 'Demo-1',
        currency: 'USD',
        tradeMode: 'DEMO',
        balance: 5000,
        equity: 5000,
        leverage: 100,
        tradeAllowed: true,
      },
    });
    const t3 = await manager.testConnection('u-ea');
    expect(t3.ok).toBe(true);

    // Submit 1 order with fixed lot size, hit maxOpenPositions=1, then cancel
    const ord = await manager.submitOrder('u-ea', {
      tradeId: 'tr-cancel-1',
      pair: 'XAU/USD',
      direction: 'BUY',
      entryPrice: 2650,
      stopLossPrice: 2645,
      takeProfitPrice: 2660,
    });
    expect(ord.order.symbol).toBe('GOLDm');
    expect(ord.order.volume).toBe(0.25);

    await expect(
      manager.submitOrder('u-ea', {
        tradeId: 'tr-overflow-1',
        pair: 'EUR/USD',
        direction: 'BUY',
        entryPrice: 1.1,
        stopLossPrice: 1.095,
        takeProfitPrice: 1.11,
      })
    ).rejects.toThrow(/max open positions/i);

    expect(manager.cancelOrder('u-ea', 'tr-missing').cancelled).toBe(false);
    expect(manager.cancelOrder('u-ea', 'tr-cancel-1').cancelled).toBe(true);

    // Stale heartbeat
    now += 60_000;
    const t4 = await manager.testConnection('u-ea');
    expect(t4.ok).toBe(false);
    expect(t4.message).toMatch(/stale/i);

    // Failed receipt + clearUser
    const subFail = await manager.submitOrder('u-ea', {
      tradeId: 'tr-fail-1',
      pair: 'EUR/USD',
      direction: 'BUY',
      entryPrice: 1.1,
      stopLossPrice: 1.095,
      takeProfitPrice: 1.11,
    });
    manager.applyEaReport('u-ea', {
      receipts: [
        {
          id: subFail.order.id,
          tradeId: 'tr-fail-1',
          status: 'FAILED',
          error: 'No money',
        },
      ],
    });
    expect(manager.getStatus('u-ea').orders[0].status).toBe('FAILED');
    manager.clearUser('u-ea');
    expect(manager.getStatus('u-ea').config.mode).toBe('NONE');

    // Bad geometry rejected
    await manager.updateConfig('u-geom', { mode: 'EA_BRIDGE', enabled: true });
    await expect(
      manager.submitOrder('u-geom', {
        tradeId: 'tr-bad-geom',
        pair: 'EUR/USD',
        direction: 'BUY',
        entryPrice: 1.1,
        stopLossPrice: 1.11,
        takeProfitPrice: 1.12,
      })
    ).rejects.toThrow(Mt5BridgeError);
  });

  it('covers MetaApi sync reconciliation and error statuses (401/404/429/502/timeout)', async () => {
    let scenario: 'ok' | 'reject' | '401' | '404' | '429' | '500' | 'timeout' = 'ok';
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (scenario === 'timeout') {
        throw new Error('Request abort timeout');
      }
      if (scenario === '401') {
        return new Response(JSON.stringify({ message: 'Bad token' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (scenario === '404') {
        return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain' } });
      }
      if (scenario === '429') {
        return new Response(JSON.stringify({ error: 'Rate limit' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (scenario === '500') {
        return new Response('Server error', { status: 500, headers: { 'Content-Type': 'text/plain' } });
      }
      if (url.includes('/account-information')) {
        return new Response(
          JSON.stringify({
            login: 999,
            broker: 'DemoBroker',
            server: 'DemoBroker-Demo',
            currency: 'USD',
            type: 'ACCOUNT_TRADE_MODE_DEMO',
            balance: 10000,
            equity: 10100,
            leverage: 100,
            tradeAllowed: true,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/positions')) {
        return new Response(
          JSON.stringify([
            {
              id: 'pos-1',
              symbol: 'EURUSD',
              type: 'POSITION_TYPE_BUY',
              volume: 0.2,
              openPrice: 1.1,
              currentPrice: 1.102,
              stopLoss: 1.098,
              takeProfit: 1.106,
              profit: 40,
              comment: 'ODIN:meta-sync',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/history-deals/time/')) {
        return new Response(
          JSON.stringify([
            {
              id: 'deal-1',
              entryType: 'DEAL_ENTRY_OUT',
              positionId: 'pos-closed',
              orderId: 'ord-closed',
              symbol: 'EURUSD',
              type: 'DEAL_TYPE_SELL',
              volume: 0.2,
              price: 1.106,
              profit: 120,
              comment: 'ODIN:closed',
              time: '2026-12-30T12:00:00Z',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/trade') && init?.method === 'POST') {
        return new Response(
          JSON.stringify(
            scenario === 'reject'
              ? { numericCode: 10019, stringCode: 'TRADE_RETCODE_NO_MONEY', message: 'Insufficient margin' }
              : { numericCode: 10009, stringCode: 'TRADE_RETCODE_DONE', orderId: 'ord-closed', positionId: 'pos-closed' }
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });

    const manager = new Mt5Manager({ fetchImpl: fetchMock as unknown as typeof fetch });
    await manager.updateConfig('u-m', {
      mode: 'METAAPI',
      enabled: true,
      metaApiRegion: 'new-york',
      metaApiAccountId: 'acct-demo-sync1',
      metaApiToken: 'valid-token-1234',
    });

    // Execute order then sync closed deal
    await manager.submitOrder('u-m', {
      tradeId: 'tr-sync-1',
      pair: 'EUR/USD',
      direction: 'BUY',
      entryPrice: 1.1,
      stopLossPrice: 1.098,
      takeProfitPrice: 1.106,
    });
    const synced = await manager.syncState('u-m');
    expect(synced.positions).toHaveLength(1);
    expect(synced.recentDeals).toHaveLength(1);
    expect(synced.orders[0].status).toBe('CLOSED');

    const tc = await manager.testConnection('u-m');
    expect(tc.ok).toBe(true);

    // Broker rejection path
    scenario = 'reject';
    const rej = await manager.submitOrder('u-m', {
      tradeId: 'tr-sync-rej',
      pair: 'GBP/USD',
      direction: 'SELL',
      entryPrice: 1.27,
      stopLossPrice: 1.273,
      takeProfitPrice: 1.261,
    });
    expect(rej.order.status).toBe('FAILED');
    expect(rej.order.error).toMatch(/Insufficient margin/i);

    // Error status mappings
    for (const errCase of ['401', '404', '429', '500', 'timeout'] as const) {
      scenario = errCase;
      await expect(manager.syncState('u-m')).rejects.toThrow(Mt5BridgeError);
    }

    // Trade execution network error records FAILED order safely
    scenario = 'timeout';
    const netFail = await manager.submitOrder('u-m', {
      tradeId: 'tr-sync-netfail',
      pair: 'EUR/USD',
      direction: 'BUY',
      entryPrice: 1.1,
      stopLossPrice: 1.098,
      takeProfitPrice: 1.106,
    }).catch(() => null);
    expect(netFail).toBeNull();

    // Clear token & disabled EA poll returns empty
    scenario = 'ok';
    const cleared = await manager.updateConfig('u-m', { clearMetaApiToken: true, mode: 'NONE' });
    expect(cleared.config.metaApiTokenConfigured).toBe(false);
    expect(cleared.config.enabled).toBe(false);
    expect(manager.pollOrdersForEa('u-m', 'DEMO').orders).toEqual([]);
  });

  it('wraps all /api/mt5 client endpoints and handles HTTP/network errors cleanly', async () => {
    const origFetch = globalThis.fetch;
    const mockFetch = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    try {
      expect((await fetchMt5Status()).ok).toBe(true);
      expect((await saveMt5Config({ mode: 'EA_BRIDGE', enabled: true })).ok).toBe(true);
      expect((await testMt5Connection()).ok).toBe(true);
      expect((await issueMt5EaToken()).ok).toBe(true);
      expect((await revokeMt5EaToken()).ok).toBe(true);
      expect((await syncMt5Now()).ok).toBe(true);
      expect(
        (
          await submitMt5Order({
            tradeId: 't1',
            pair: 'EUR/USD',
            direction: 'BUY',
            entryPrice: 1.1,
            stopLossPrice: 1.095,
            takeProfitPrice: 1.11,
          })
        ).ok
      ).toBe(true);
      expect((await cancelMt5Order('t1')).ok).toBe(true);
      expect((await disconnectMt5()).ok).toBe(true);

      // HTTP error JSON
      mockFetch.mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      );
      const errRes = await fetchMt5Status();
      expect(errRes.ok).toBe(false);
      expect(errRes.error).toBe('Unauthorized');

      // Missing backend HTML
      mockFetch.mockResolvedValueOnce(
        new Response('<!doctype html><html></html>', {
          status: 404,
          headers: { 'Content-Type': 'text/html' },
        })
      );
      const missRes = await fetchMt5Status();
      expect(missRes.ok).toBe(false);
      expect(missRes.backendMissing).toBe(true);

      // Network throw
      mockFetch.mockRejectedValueOnce(new Error('Network down'));
      const netRes = await fetchMt5Status();
      expect(netRes.ok).toBe(false);
      expect(netRes.error).toBe('Network down');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
