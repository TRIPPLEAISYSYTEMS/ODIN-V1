import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DbTradeBaseSchema,
  DbAccountBaseSchema,
  decodeValidatedRows,
  getDbSanitizationReport,
  resetDbSanitizationStats,
} from '../src/lib/validation/dbRowSchemas.js';
import {
  buildWidgetSnapshot,
  filterSnapshotByFeatures,
  resolveWidgetPreferences,
} from '../src/lib/widgets/widgetSnapshot.js';
import { WidgetRegistry } from '../src/lib/server/widgetRegistry.js';
import { BackgroundAlertManager } from '../src/lib/server/backgroundAlertLoop.js';
import {
  buildChartFocusFromScoutAlert,
  computeFibRetracementLevels,
  detectMajorSwingHighLow,
} from '../src/lib/scout/scoutEngine.js';
import { DEFAULT_USER_SETTINGS, type Trade, type TradingAccount } from '../src/types/trade.js';
import type { ScoutAlert } from '../src/types/scout.js';

describe('Pure Logic — Zod DB Validation & Quarantine', () => {
  it('coerces valid string numerics and quarantines corrupt rows without throwing', () => {
    resetDbSanitizationStats();

    const rows = [
      {
        id: 'tr-1',
        pair: 'EUR/USD',
        direction: 'BUY',
        entry_price: '1.0850',
        stop_loss_price: '1.0800',
        take_profit_price: '1.0950',
        projected_rr: '2.0',
        pnl_usd: '500',
        status: 'WIN',
      },
      {
        id: '', // Missing primary ID -> invalid
        pair: 'GBP/USD',
      },
      null, // Null row -> quarantined
    ];

    const decoded = decodeValidatedRows(rows, DbTradeBaseSchema, 'trades');
    assert.equal(decoded.items.length, 1);
    assert.equal(decoded.quarantinedCount, 2);
    assert.equal(decoded.items[0].entry_price, 1.085);
    assert.equal(decoded.items[0].pnl_usd, 500);

    const report = getDbSanitizationReport();
    assert.equal(report.totalQuarantined, 2);
    assert.equal(report.byTable.trades, 2);
  });

  it('defaults invalid account numeric strings cleanly', () => {
    const parsed = DbAccountBaseSchema.parse({
      id: 'acc-1',
      name: 'FTMO 100K',
      type: 'PROP_FIRM',
      initial_balance: '100000',
      current_balance: 'not-a-number',
      currency: 'USD',
    });
    assert.equal(parsed.initial_balance, 100000);
    assert.equal(parsed.current_balance, 50000);
  });
});

describe('Pure Logic — Widget Snapshot & Feature Filtering', () => {
  const account: TradingAccount = {
    id: 'acc-prop-1',
    name: 'Apex 100K',
    type: 'PROP_FIRM',
    initialBalance: 100000,
    currentBalance: 102400,
    currency: 'USD',
    propFirmConfig: {
      propFirmName: 'Apex 100K',
      targetEquity: 106000,
      targetProfitPct: 6,
      maxTotalDrawdownPct: 10,
      maxDailyLossPct: 5,
      trailingDrawdown: false,
      status: 'ACTIVE',
    },
    transactions: [],
    createdAt: 1_760_000_000_000,
    updatedAt: 1_760_000_000_000,
  };

  const now = new Date('2026-12-19T07:30:00Z');
  const trades: Trade[] = [
    {
      id: 't-open',
      accountId: 'acc-prop-1',
      isBacktest: false,
      date: '2026-12-19',
      timeUTC: '07:00',
      pair: 'XAU/USD',
      direction: 'BUY',
      htfBias: 'Bullish',
      zone: 'Discount',
      poiType: 'Order Block',
      timeframeLTF: '5m',
      timeframeMTF: '15m',
      timeframeHTF: '4h',
      entryPrice: 2650,
      stopLossPrice: 2640,
      takeProfitPrice: 2680,
      riskPercentage: 1,
      accountEquity: 102400,
      riskAmountUSD: 1024,
      projectedRR: 3,
      status: 'OPEN',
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
      createdAt: now.getTime(),
      updatedAt: now.getTime(),
    },
    {
      id: 't-closed',
      accountId: 'acc-prop-1',
      isBacktest: false,
      date: '2026-12-19',
      timeUTC: '06:15',
      pair: 'EUR/USD',
      direction: 'SELL',
      htfBias: 'Bearish',
      zone: 'Premium',
      poiType: 'FVG',
      timeframeLTF: '5m',
      timeframeMTF: '15m',
      timeframeHTF: '4h',
      entryPrice: 1.09,
      stopLossPrice: 1.092,
      takeProfitPrice: 1.084,
      riskPercentage: 1,
      accountEquity: 100000,
      riskAmountUSD: 1000,
      projectedRR: 3,
      realizedR: 2.4,
      pnlUSD: 2400,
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
      createdAt: now.getTime() - 3600_000,
      updatedAt: now.getTime() - 1800_000,
    },
  ];

  it('builds accurate non-secret widget snapshots and strictly filters by selected features', () => {
    const snap = buildWidgetSnapshot({
      activeAccount: account,
      trades,
      settings: {
        ...DEFAULT_USER_SETTINGS,
        sessionName: 'London Kill Zone',
        sessionStartUTC: '06:00',
        sessionEndUTC: '09:00',
        timezone: 'UTC',
      },
      now,
    });

    assert.equal(snap.equity, 102400);
    assert.equal(snap.dailyPnlUSD, 2400);
    assert.equal(snap.openTradesCount, 1);
    assert.equal(snap.activeKillZone, 'London Kill Zone');
    assert.equal(snap.propCushionPct, 12.4);

    const onlyEquityAndQuick = filterSnapshotByFeatures(snap, ['account_equity', 'quick_log']);
    assert.ok('equityFormatted' in onlyEquityAndQuick);
    assert.ok('quickLogUrl' in onlyEquityAndQuick);
    assert.equal('activeKillZone' in onlyEquityAndQuick, false);
    assert.equal('propCushionFormatted' in onlyEquityAndQuick, false);

    const prefs = resolveWidgetPreferences(DEFAULT_USER_SETTINGS);
    assert.equal(prefs.preferredPlatform, 'windows');
  });
});

describe('Pure Logic — WidgetRegistry & BackgroundAlertManager', () => {
  it('hashes feed tokens, verifies timing-safely, and supports immediate revocation', () => {
    const registry = new WidgetRegistry();
    const issued = registry.issueToken('user-alpha');
    assert.ok(issued.token.length >= 32);
    assert.equal(registry.resolveUserIdByToken(issued.token), 'user-alpha');
    assert.equal(registry.resolveUserIdByToken('wrong-token-value-123456'), null);

    registry.revokeToken('user-alpha');
    assert.equal(registry.resolveUserIdByToken(issued.token), null);
  });

  it('isolates alert loops per user and de-duplicates symbol quote fetches', async () => {
    const fetchedSymbolsByUser: Record<string, string[]> = { u1: [], u2: [] };
    const manager = new BackgroundAlertManager({
      intervalMs: 30_000,
      resolveProviderForUser: async (userId) => ({
        name: 'MockProvider',
        fetchSymbols: async () => [],
        fetchCandles: async ({ symbol }) => {
          fetchedSymbolsByUser[userId].push(symbol);
          return {
            provider: 'MockProvider',
            symbol,
            interval: '1m',
            truncated: false,
            windowsFetched: 1,
            cacheHits: 0,
            candles: [
              { timestamp: 1, open: 1.08, high: 1.085, low: 1.079, close: 1.084, volume: 10 },
              { timestamp: 2, open: 1.084, high: 1.095, low: 1.084, close: 1.092, volume: 10 },
            ],
          };
        },
      }),
      resolveWebhookForUser: async () => null,
    });

    manager.upsertMonitor({
      userId: 'u1',
      enabled: true,
      alerts: [
        {
          id: 'a1',
          symbol: 'EUR/USD',
          targetPrice: 1.09,
          condition: 'ABOVE',
          message: 'EUR broke 1.09',
          createdAt: 1,
          isTriggered: false,
          isPersistent: false,
        },
        {
          id: 'a2',
          symbol: 'EUR/USD',
          targetPrice: 1.085,
          condition: 'ABOVE',
          message: 'EUR broke 1.085',
          createdAt: 1,
          isTriggered: false,
          isPersistent: false,
        },
      ],
    });
    manager.upsertMonitor({
      userId: 'u2',
      enabled: false,
      alerts: [
        {
          id: 'b1',
          symbol: 'XAU/USD',
          targetPrice: 2700,
          condition: 'ABOVE',
          message: 'Gold',
          createdAt: 1,
          isTriggered: false,
          isPersistent: false,
        },
      ],
    });

    const cycle = await manager.runCycleNow();
    assert.equal(cycle.checkedUsers, 1);
    assert.equal(cycle.triggeredTotal, 2);
    assert.deepEqual(fetchedSymbolsByUser.u1, ['EUR/USD']);
    assert.deepEqual(fetchedSymbolsByUser.u2, []);
    manager.stop();
  });
});

describe('Pure Logic — Scout Swing High/Low & Fib Retracement', () => {
  it('computes accurate bullish and bearish Fib retracement ratios and golden zone flags', () => {
    const bullFibs = computeFibRetracementLevels(1.1, 1.0, 'BULLISH', 4);
    const fib50 = bullFibs.find((f) => f.ratio === 0.5);
    const fib618 = bullFibs.find((f) => f.ratio === 0.618);
    const fibExt = bullFibs.find((f) => f.ratio === -0.272);

    assert.equal(fib50?.price, 1.05);
    assert.equal(fib618?.price, 1.0382);
    assert.equal(fib618?.isGoldenZone, true);
    assert.equal(fibExt?.price, 1.1272);

    const bearFibs = computeFibRetracementLevels(1.1, 1.0, 'BEARISH', 4);
    const bear618 = bearFibs.find((f) => f.ratio === 0.618);
    assert.equal(bear618?.price, 1.0618);
  });

  it('detects major Swing High / Swing Low anchors and attaches Fib levels to ScoutChartFocus', () => {
    const baseTs = 1_760_000_000_000;
    const candles = Array.from({ length: 20 }, (_, i) => ({
      timestamp: baseTs + i * 300_000,
      open: 1.08 + i * 0.0005,
      high: i === 12 ? 1.095 : 1.081 + i * 0.0005,
      low: i === 4 ? 1.072 : 1.079 + i * 0.0005,
      close: 1.0805 + i * 0.0005,
      volume: 100,
    }));

    const swings = detectMajorSwingHighLow(candles, 5);
    assert.ok(swings);
    assert.equal(swings.swingHigh.price, 1.095);
    assert.equal(swings.swingLow.price, 1.072);

    const sampleAlert: ScoutAlert = {
      id: 'scout-test-1',
      pair: 'EUR/USD',
      direction: 'BULLISH',
      htfTimeframe: '1h',
      ltfTimeframe: '5m',
      triggerEvent: 'FORMATION',
      primaryLabel: 'Bullish FVG',
      primaryFamily: 'fvg',
      zoneStatus: 'FRESH',
      zoneTop: 1.084,
      zoneBottom: 1.082,
      currentPrice: 1.085,
      htfEvidence: [],
      ltfEvidence: [],
      confluenceCount: 2,
      geometry: {
        entryPrice: 1.083,
        stopLossPrice: 1.08,
        takeProfitPrice: 1.091,
        projectedRR: 2.67,
        invalidationNote: 'Close below 1.08',
        zoneType: 'Discount',
        primaryPoiType: 'FVG',
        htfBias: 'Bullish',
        direction: 'BUY',
      },
      sessionLabel: 'London Kill Zone',
      gateResult: 'PASSED',
      dataSource: 'LIVE',
      detectedAt: baseTs,
      barTimestamp: baseTs + 600_000,
      windowStartTs: baseTs,
      windowEndTs: baseTs + 3_600_000,
      userState: 'NEW',
      overlays: [],
    };

    const focus = buildChartFocusFromScoutAlert(sampleAlert);
    assert.ok(focus.swingHigh);
    assert.ok(focus.swingLow);
    assert.ok(Array.isArray(focus.fibLevels) && focus.fibLevels.length >= 8);
    assert.ok(focus.overlays.some((ov) => ov.kind === 'fib'));
    assert.ok(focus.overlays.some((ov) => ov.id === 'ov-swing-high-line'));
    assert.ok(focus.overlays.some((ov) => ov.id === 'ov-swing-low-line'));
  });
});
