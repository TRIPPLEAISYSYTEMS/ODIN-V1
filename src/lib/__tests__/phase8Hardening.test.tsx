// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

const { p8SupabaseState } = vi.hoisted(() => ({
  p8SupabaseState: {
    configured: false,
    session: null as any,
  },
}));

vi.mock('../supabase', () => ({
  get isSupabaseConfigured() {
    return p8SupabaseState.configured;
  },
  get supabase() {
    return p8SupabaseState.configured
      ? {
          auth: {
            getSession: vi.fn(async () => ({ data: { session: p8SupabaseState.session } })),
            onAuthStateChange: vi.fn(() => ({
              data: { subscription: { unsubscribe: vi.fn() } },
            })),
            signOut: vi.fn(async () => ({ error: null })),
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
        }
      : null;
  },
  getAuthCallbackUrl: () => 'https://example.com/',
  getOAuthCallbackUrl: () => 'https://example.com/auth-callback.html',
  isEmbeddedIframe: () => false,
  initSupabaseRuntime: vi.fn(async () => ({
    configured: p8SupabaseState.configured,
    url: p8SupabaseState.configured ? 'https://proj.supabase.co' : '',
  })),
  subscribeSupabaseConfig: vi.fn(() => () => {}),
}));

import { TradingProvider, useTrading } from '../../context/TradingContext';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ResolvedMediaImage, ResolvedMediaLink } from '../../components/MediaElements';
import { Header } from '../../components/Header';
import { SettingsModal } from '../../components/SettingsModal';
import { SettingsPanel } from '../../components/SettingsPanel';
import { AccountCustomizerModal } from '../../components/AccountCustomizerModal';
import { CashFlowModal } from '../../components/CashFlowModal';
import { AddPairModal } from '../../components/AddPairModal';
import { ImportBackupModal } from '../../components/ImportBackupModal';
import { KillZoneBar } from '../../components/KillZoneBar';
import { ChartsView } from '../../components/ChartsView';
import { DashboardView } from '../../components/DashboardView';
import { AnalyticsView } from '../../components/AnalyticsView';
import { JournalView } from '../../components/JournalView';
import { RiskRulesHub } from '../../components/RiskRulesHub';
import { PropFirmEngineView } from '../../components/PropFirmEngineView';
import { TradeModal } from '../../components/TradeModal';
import { AlertAndWebhookCenter } from '../../components/AlertAndWebhookCenter';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import App from '../../App';
import { StrategyBuilderModal } from '../../components/StrategyBuilderModal';
import { SupabaseAuthModal } from '../../components/SupabaseAuthModal';
import { PairManager } from '../../components/PairManager';
import { EditInstrumentModal } from '../../components/EditInstrumentModal';
import { ScreenshotModal } from '../../components/ScreenshotModal';
import { TradingViewPane } from '../../components/TradingViewPane';
import { UltimateChartCanvas } from '../../components/UltimateChartCanvas';
import { UltimateMultiChartWorkspace } from '../../components/UltimateMultiChartWorkspace';
import { GoldenConstellationCanvas } from '../../components/GoldenConstellationCanvas';
import { NewsAndAiFeedView } from '../../components/NewsAndAiFeedView';
import { IndicatorCatalogModal } from '../../components/IndicatorCatalogModal';
import { StrategyDefinitionEditor } from '../../components/backtest/StrategyDefinitionEditor';
import { BacktestingView } from '../../components/BacktestingView';
import { TradingViewWidget } from '../../components/TradingViewWidget';
import {
  DEFAULT_USER_SETTINGS,
  Trade,
  TradingAccount,
  CustomStrategy,
  UserSettings,
} from '../../types/trade';
import type { Candle } from '../marketData/qualityReport';
import {
  storeMediaFile,
  resolveMediaUrl,
  resolveMediaDataUrl,
  removeMediaUrl,
  sanitizeTradesForLocalStorage,
  sanitizeStrategiesForLocalStorage,
  offloadLegacyTradeMediaToIDB,
  IDB_MEDIA_PREFIX,
  SUPABASE_MEDIA_BUCKET,
} from '../mediaStorage';
import * as idbModule from '../db';
import { getAiHeaders, getMarketHeaders, getCalendarHeaders } from '../aiClient';
import { createApp } from '../server/app';
import { evaluateGates, validatePriceLevels, setNewsBlackoutHook } from '../riskGate';
import {
  runDeterministicBacktest,
  evaluatePropStep,
  calculatePipValueUSD,
  getRequiredConversionPair,
  BacktestCancelledError,
  BacktestConfig,
} from '../backtest/engine';
import { DEFAULT_LONDON_SWEEP_STRATEGY, StrategyDefinition } from '../backtest/strategySchema';
import { validateStrictStrategy } from '../backtest/validateStrictStrategy';
import { DEFAULT_INSTRUMENTS } from '../instruments/registry';
import { parseCandleCsv } from '../marketData/csvImporter';
import { exportBacktestTradesToCsv, exportBacktestRunToJson, downloadTextFile } from '../backtest/runExport';
import { runBacktestWithWorkerProtocol } from '../backtest/workerClient';
import { runFullSystemAudit } from '../auditRunner';
import { calculateMetrics } from '../metrics';
import { computeIndicators, computeVolumeProfile, computeSMCOverlays } from '../../utils/marketDataGenerator';

class FakeEventTarget {
  private listeners = new Map<string, Set<(ev: any) => void>>();
  addEventListener(type: string, cb: (ev: any) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(cb);
  }
  removeEventListener(type: string, cb: (ev: any) => void) {
    this.listeners.get(type)?.delete(cb);
  }
  dispatch(type: string, ev: any = { target: this }) {
    const handler = (this as any)[`on${type}`];
    if (typeof handler === 'function') handler(ev);
    const set = this.listeners.get(type);
    if (set) {
      for (const cb of Array.from(set)) cb(ev);
    }
  }
}

class FakeIDBRequest extends FakeEventTarget {
  result: any = undefined;
  error: any = null;
  transaction: any = null;
  onsuccess: any = null;
  onerror: any = null;
}

class FakeIDBOpenDBRequest extends FakeIDBRequest {
  onupgradeneeded: any = null;
  onblocked: any = null;
}

class FakeIDBIndex {}

class FakeIDBCursor {
  advance() {}
  continue() {}
  continuePrimaryKey() {}
}

class FakeIDBKeyRange {}

class FakeIDBObjectStore {
  constructor(private map: Map<string, any>) {}
  private makeReq<T>(fn: () => T) {
    const req = new FakeIDBRequest();
    queueMicrotask(() => {
      try {
        req.result = fn();
        req.dispatch('success', { target: req });
      } catch (err) {
        req.error = err;
        req.dispatch('error', { target: req });
      }
    });
    return req;
  }
  createIndex() {
    return new FakeIDBIndex();
  }
  put(val: any, explicitKey?: string) {
    return this.makeReq(() => {
      const k = explicitKey ?? val?.id ?? val?.symbol ?? val?.key;
      this.map.set(k, val);
      return k;
    });
  }
  add(val: any, explicitKey?: string) {
    return this.put(val, explicitKey);
  }
  get(id: string) {
    return this.makeReq(() => this.map.get(id));
  }
  getAll() {
    return this.makeReq(() => Array.from(this.map.values()));
  }
  delete(id: string) {
    return this.makeReq(() => {
      this.map.delete(id);
      return undefined;
    });
  }
  clear() {
    return this.makeReq(() => {
      this.map.clear();
      return undefined;
    });
  }
}

class FakeIDBTransaction extends FakeEventTarget {
  objectStoreNames: string[];
  error: any = null;
  oncomplete: any = null;
  onerror: any = null;
  onabort: any = null;
  constructor(
    private stores: Record<string, Map<string, any>>,
    storeNames: string | string[]
  ) {
    super();
    this.objectStoreNames = Array.isArray(storeNames) ? storeNames : [storeNames];
  }
  objectStore(name: string) {
    if (!this.stores[name]) this.stores[name] = new Map();
    return new FakeIDBObjectStore(this.stores[name]);
  }
}

class FakeIDBDatabase extends FakeEventTarget {
  objectStoreNames: string[] & { contains: (name: string) => boolean };
  constructor(private stores: Record<string, Map<string, any>>) {
    super();
    const list: any = Object.keys(stores);
    list.contains = (name: string) => name in this.stores;
    this.objectStoreNames = list;
  }
  createObjectStore(name: string) {
    if (!this.stores[name]) {
      this.stores[name] = new Map();
      if (!this.objectStoreNames.includes(name)) {
        this.objectStoreNames.push(name);
      }
    }
    return new FakeIDBObjectStore(this.stores[name]);
  }
  transaction(storeNames: string | string[]) {
    const tx = new FakeIDBTransaction(this.stores, storeNames);
    queueMicrotask(() => {
      tx.dispatch('complete', { target: tx });
    });
    return tx;
  }
  close() {}
}

function installMemoryIndexedDB() {
  const stores: Record<string, Map<string, any>> = {
    trades: new Map(),
    accounts: new Map(),
    strategies: new Map(),
    blobs: new Map(),
    instruments: new Map(),
    market_candles: new Map(),
    user_datasets: new Map(),
    backtest_runs: new Map(),
  };

  const dbObj = new FakeIDBDatabase(stores);

  const fakeIndexedDB: any = {
    open: (_name: string, version: number = 2) => {
      const req = new FakeIDBOpenDBRequest();
      req.result = dbObj;
      req.transaction = new FakeIDBTransaction(stores, Object.keys(stores));
      queueMicrotask(() => {
        req.dispatch('upgradeneeded', { target: req, oldVersion: 0, newVersion: version });
        req.dispatch('success', { target: req });
      });
      return req;
    },
  };

  vi.stubGlobal('IDBRequest', FakeIDBRequest);
  vi.stubGlobal('IDBOpenDBRequest', FakeIDBOpenDBRequest);
  vi.stubGlobal('IDBTransaction', FakeIDBTransaction);
  vi.stubGlobal('IDBDatabase', FakeIDBDatabase);
  vi.stubGlobal('IDBObjectStore', FakeIDBObjectStore);
  vi.stubGlobal('IDBIndex', FakeIDBIndex);
  vi.stubGlobal('IDBCursor', FakeIDBCursor);
  vi.stubGlobal('IDBKeyRange', FakeIDBKeyRange);
  vi.stubGlobal('indexedDB', fakeIndexedDB);
  return stores;
}

function makeTestAccount(overrides: Partial<TradingAccount> = {}): TradingAccount {
  return {
    id: 'acc-p8',
    name: 'Phase 8 Prop Account',
    type: 'PROP_FIRM',
    initialBalance: 100000,
    currentBalance: 100000,
    currency: 'USD',
    transactions: [],
    propFirmConfig: {
      propFirmName: 'FTMO 100K',
      targetEquity: 110000,
      targetProfitPct: 10,
      maxTotalDrawdownPct: 10,
      maxDailyLossPct: 5,
      trailingDrawdown: false,
      status: 'ACTIVE',
    },
    createdAt: Date.UTC(2026, 0, 1),
    updatedAt: Date.UTC(2026, 0, 1),
    ...overrides,
  };
}

function makeBaseTrade(overrides: Partial<Trade> = {}): Trade {
  return {
    id: `tr-${Math.random().toString(36).slice(2, 8)}`,
    accountId: 'acc-p8',
    isBacktest: false,
    date: new Date().toISOString().split('T')[0],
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
    riskPercentage: 1.0,
    accountEquity: 100000,
    riskAmountUSD: 1000,
    projectedRR: 2.0,
    status: 'WIN',
    realizedR: 2.0,
    pnlUSD: 2000,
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
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

function makeRichCandles(count: number = 90, baseTs: number = Date.UTC(2026, 6, 1, 7, 0, 0)): Candle[] {
  const candles: Candle[] = [];
  let price = 1.085;
  for (let i = 0; i < count; i++) {
    // Create cyclical swing highs/lows, displacement candles (FVGs), and pullbacks for limit fills & OBs
    const cycle = i % 14;
    let delta = 0.0004;
    if (cycle >= 4 && cycle <= 6) delta = -0.0011;
    if (cycle === 7) delta = 0.0028; // strong bullish impulse creating FVG & MSS
    if (cycle === 8) delta = -0.0014; // retrace into FVG midpoint
    if (cycle >= 10 && cycle <= 12) delta = -0.0022; // bearish move for sells / stops
    if (cycle === 13) delta = 0.0006;

    const open = price;
    const close = Number((price + delta).toFixed(5));
    const high = Number((Math.max(open, close) + (cycle === 8 ? 0.0018 : 0.0007)).toFixed(5));
    const low = Number((Math.min(open, close) - (cycle === 8 ? 0.0018 : 0.0007)).toFixed(5));
    candles.push({
      timestamp: baseTs + i * 300_000,
      open,
      high,
      low,
      close,
      volume: 400 + (i % 10) * 50,
    });
    price = close;
  }
  return candles;
}

describe('Phase 8 Hardening, BYO Settings Keys, Media Offloading & Coverage Thresholds', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    localStorage.clear();
    process.env = { ...originalEnv };
    delete process.env.MARKET_DATA_PROVIDER;
    delete process.env.TWELVEDATA_API_KEY;
    delete process.env.MARKET_DATA_API_KEY;
    delete process.env.OANDA_API_KEY;
    delete process.env.ECONOMIC_CALENDAR_PROVIDER;
    delete process.env.ECONOMIC_CALENDAR_URL;
    setNewsBlackoutHook(null);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    setNewsBlackoutHook(null);
    process.env = { ...originalEnv };
  });

  // =========================================================================
  // 8a. MEDIA STORAGE (IDB + SUPABASE STORAGE + LOCALSTORAGE QUOTA GUARD)
  // =========================================================================
  describe('8a Media Storage & localStorage Quota Protection', () => {
    it('stores binary media in IndexedDB, uploads to Supabase Storage when authenticated, resolves & removes cleanly', async () => {
      const stores = installMemoryIndexedDB();
      if (!URL.createObjectURL) {
        (URL as any).createObjectURL = vi.fn(() => 'blob:odin-mock-1');
        (URL as any).revokeObjectURL = vi.fn();
      } else {
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:odin-mock-1');
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      }

      const file = new File([new Uint8Array([1, 2, 3, 4])], 'setup.png', { type: 'image/png' });
      const idbRef = await storeMediaFile(file, { prefix: 'trade' });
      expect(idbRef.startsWith(IDB_MEDIA_PREFIX)).toBe(true);
      expect(stores.blobs.size).toBe(1);

      const resolved = await resolveMediaUrl(idbRef);
      expect(resolved.resolvedUrl).toBe('blob:odin-mock-1');
      resolved.revoke();

      const dataUrl = await resolveMediaDataUrl(idbRef);
      expect(dataUrl.startsWith('data:')).toBe(true);

      await removeMediaUrl(idbRef);
      expect(stores.blobs.size).toBe(0);

      // Authenticated Supabase Storage upload branch
      const uploadedPaths: string[] = [];
      const mockStorageClient: any = {
        storage: {
          from: (bucket: string) => {
            expect(bucket).toBe(SUPABASE_MEDIA_BUCKET);
            return {
              upload: vi.fn(async (objPath: string) => {
                uploadedPaths.push(objPath);
                return { error: null };
              }),
              getPublicUrl: (objPath: string) => ({
                data: { publicUrl: `https://cdn.supabase.test/storage/v1/object/public/${SUPABASE_MEDIA_BUCKET}/${objPath}` },
              }),
            };
          },
        },
      };

      const cloudUrl = await storeMediaFile(file, {
        prefix: 'strat',
        userId: 'user-p8',
        storageClient: mockStorageClient,
      });
      expect(cloudUrl).toContain('https://cdn.supabase.test/storage/v1/object/public/odin-media/user-p8/');
      expect(uploadedPaths).toHaveLength(1);
    });

    it('strips large inline base64 data URLs from localStorage trade/strategy payloads and migrates legacy blobs to IDB', async () => {
      const stores = installMemoryIndexedDB();
      const bigDataUrl = `data:image/png;base64,${'A'.repeat(2048)}`;
      const legacyTrade = makeBaseTrade({
        id: 'tr-legacy-1',
        screenshots: [
          {
            id: 'sc-legacy-1',
            url: bigDataUrl,
            label: 'HTF Bias (4H)',
            fileName: 'chart.png',
          },
        ],
      });

      const sanitized = sanitizeTradesForLocalStorage([legacyTrade]);
      expect(sanitized[0].screenshots[0].url).toBe('idb://media/sc-legacy-1');
      expect(JSON.stringify(sanitized).length).toBeLessThan(2000);

      const strat: CustomStrategy = {
        id: 'st-1',
        name: 'Playbook',
        category: 'ICT / SMC',
        description: 'Desc',
        preferredTimeframes: ['15m'],
        minTargetRR: 2,
        rules: [],
        attachments: [{ id: 'att-1', name: 'doc.pdf', type: 'pdf', url: bigDataUrl, uploadedAt: 1 }],
        createdAt: 1,
      };
      const sanitizedStrats = sanitizeStrategiesForLocalStorage([strat]);
      expect(sanitizedStrats[0].attachments?.[0].url).toBe('idb://media/att-1');

      const { updated, migratedCount } = await offloadLegacyTradeMediaToIDB([legacyTrade]);
      expect(migratedCount).toBe(1);
      expect(updated[0].screenshots[0].url).toBe('idb://media/sc-legacy-1');
      expect(stores.blobs.has('sc-legacy-1')).toBe(true);

      // Render ResolvedMediaImage & ResolvedMediaLink with IDB URL
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:idb-preview');
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      render(
        <div>
          <ResolvedMediaImage src="idb://media/sc-legacy-1" alt="Chart screenshot" />
          <ResolvedMediaLink href="idb://media/sc-legacy-1" download="chart.png">
            Download Chart
          </ResolvedMediaLink>
        </div>
      );
      await waitFor(() => {
        const img = screen.getByAltText('Chart screenshot') as HTMLImageElement;
        expect(img.src).toBe('blob:idb-preview');
      });
    });

    it('exercises IndexedDB trade, dataset, and backtest run CRUD operations cleanly', async () => {
      installMemoryIndexedDB();
      const t = makeBaseTrade({ id: 'tr-idb-1' });
      await idbModule.saveTradeToIDB(t);
      expect(await idbModule.getAllTradesFromIDB()).toHaveLength(1);
      await idbModule.deleteTradeFromIDB('tr-idb-1');
      expect(await idbModule.getAllTradesFromIDB()).toHaveLength(0);
      await idbModule.saveTradesBatchToIDB([t]);
      await idbModule.clearAllTradesFromIDB();
      expect(await idbModule.getAllTradesFromIDB()).toHaveLength(0);

      const ds: idbModule.UserDataset = {
        id: 'ds-1',
        name: 'EURUSD 5m',
        symbol: 'EUR/USD',
        interval: '5m',
        candleCount: 1,
        startTimestamp: 1000,
        endTimestamp: 1000,
        candles: [{ timestamp: 1000, open: 1, high: 1, low: 1, close: 1, volume: 10 }],
        createdAt: 1,
      };
      await idbModule.saveUserDatasetToIDB(ds);
      expect(await idbModule.getAllUserDatasetsFromIDB()).toHaveLength(1);
      await idbModule.deleteUserDatasetFromIDB('ds-1');
      expect(await idbModule.getAllUserDatasetsFromIDB()).toHaveLength(0);

      await idbModule.saveBacktestRunToIDB({
        id: 'run-1',
        hash: 'abcd1234',
        strategyId: 'st-1',
        strategyName: 'London',
        symbols: ['EUR/USD'],
        dateRange: { start: '2026-01-01', end: '2026-02-01' },
        timeframe: '5m',
        sizingModel: 'riskPercent',
        sizingValue: 1,
        costs: { spreadPips: 1, commissionPerLotUSD: 7, slippagePips: 0.5 },
        metrics: { netR: 2 },
        tradesCount: 1,
        trades: [],
        sameBarAmbiguityCount: 0,
        createdAt: 1,
      });
      expect(await idbModule.getAllBacktestRunsFromIDB()).toHaveLength(1);
    });
  });

  // =========================================================================
  // 8b. ACCESSIBLE CONFIRM DIALOG, ZERO NATIVE BROWSER MODALS, ESCAPE & FOCUS
  // =========================================================================
  describe('8b Accessible Dialogs, Keyboard Navigation & No window.confirm/alert', () => {
    it('replaces window.confirm across TradingContext destructive actions with ConfirmDialog and never invokes native dialogs', async () => {
      installMemoryIndexedDB();
      const confirmSpy = vi.spyOn(window, 'confirm');
      const alertSpy = vi.spyOn(window, 'alert');

      let ctxRef!: ReturnType<typeof useTrading>;
      const Harness: React.FC = () => {
        ctxRef = useTrading();
        return <div data-testid="count">{ctxRef.trades.length}</div>;
      };

      render(
        <TradingProvider>
          <Harness />
        </TradingProvider>
      );

      actSafe(() => {
        ctxRef.loadSampleTrades();
      });
      await waitFor(() => expect(Number(screen.getByTestId('count').textContent)).toBeGreaterThan(0));
      const initialCount = Number(screen.getByTestId('count').textContent);

      // Trigger clearAllTrades -> renders accessible ConfirmDialog
      actSafe(() => {
        ctxRef.clearAllTrades();
      });

      const dialog = await screen.findByRole('dialog');
      expect(dialog.getAttribute('aria-modal')).toBe('true');
      expect(screen.getAllByText(/Clear All Trades/i).length).toBeGreaterThan(0);

      // Pressing Escape cancels cleanly without deleting
      await waitFor(() => {
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(screen.queryByRole('dialog')).toBeNull();
      });
      expect(Number(screen.getByTestId('count').textContent)).toBe(initialCount);

      // Re-trigger and confirm
      actSafe(() => {
        ctxRef.clearAllTrades();
      });
      const confirmBtn = await screen.findByRole('button', { name: /Clear All Trades/i });
      fireEvent.click(confirmBtn);
      await waitFor(() => expect(Number(screen.getByTestId('count').textContent)).toBe(0));

      expect(confirmSpy).not.toHaveBeenCalled();
      expect(alertSpy).not.toHaveBeenCalled();
    });

    it('renders accessible Header landmarks, Modals with ARIA attributes, and Escape dismissal', async () => {
      installMemoryIndexedDB();
      const onCloseSettings = vi.fn();
      const onCloseAcc = vi.fn();

      p8SupabaseState.configured = true;
      p8SupabaseState.session = {
        access_token: 'p8-jwt',
        user: { id: 'p8-user-1', email: 'p8@odin.trade' },
      };

      try {
        render(
          <TradingProvider>
            <Header />
            <SettingsModal isOpen={true} onClose={onCloseSettings} />
            <AccountCustomizerModal isOpen={true} onClose={onCloseAcc} />
            <CashFlowModal />
            <AddPairModal />
            <ConfirmDialog
              isOpen={true}
              title="Test Dialog"
              message="Confirm action?"
              variant="warning"
              onConfirm={vi.fn()}
              onCancel={vi.fn()}
            />
            <ImportBackupModal
              file={new File(['{}'], 'backup.json', { type: 'application/json' })}
              preview={{
                validTrades: [],
                newTrades: [],
                duplicateTrades: [],
                errors: [],
                counts: { totalRows: 1, newCount: 1, duplicateCount: 0, invalidCount: 0 },
              }}
              existingCount={0}
              onConfirm={vi.fn()}
              onClose={vi.fn()}
            />
          </TradingProvider>
        );

        const dialogs = screen.getAllByRole('dialog');
        expect(dialogs.length).toBeGreaterThanOrEqual(3);
        for (const dlg of dialogs) {
          expect(dlg.getAttribute('aria-modal')).toBe('true');
        }

        // Header sets aria-current="page" on active navigation button
        await waitFor(() => {
          expect(document.querySelector('[aria-current="page"]')).not.toBeNull();
        });

        // Mobile expand downward nav toggle works and Charts tab activates cleanly
        const expandBtn = screen.getByRole('button', { name: /Expand all navigation pages/i });
        expect(expandBtn.getAttribute('aria-expanded')).toBe('false');
        fireEvent.click(expandBtn);
        expect(expandBtn.getAttribute('aria-expanded')).toBe('true');

        const chartsBtn = screen.getByRole('button', { name: /Live 16 Grid Charts/i });
        fireEvent.click(chartsBtn);
        expect(chartsBtn.getAttribute('aria-current')).toBe('page');

        // Escape closes modals listening to Escape
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(onCloseSettings).toHaveBeenCalled();
        expect(onCloseAcc).toHaveBeenCalled();
      } finally {
        p8SupabaseState.configured = false;
        p8SupabaseState.session = null;
      }
    });
  });

  // =========================================================================
  // 8c. BYO MARKET DATA & CALENDAR API KEYS VIA APP SETTINGS (NO .ENV NEEDED)
  // =========================================================================
  describe('8c BYO Market Data & Economic Calendar Keys in App Settings', () => {
    it('builds AI, Market Data, and Calendar headers from UserSettings without requiring env vars', () => {
      const settings: UserSettings = {
        ...DEFAULT_USER_SETTINGS,
        aiConfig: { provider: 'OPENAI', apiKey: 'sk-ai', model: 'gpt-4o', baseUrl: '' },
        marketDataConfig: {
          provider: 'OANDA',
          apiKey: 'oanda-secret-123',
          oandaAccountId: '101-001-999',
          oandaEnv: 'live',
        },
        calendarConfig: {
          providerName: 'FinCalendar',
          feedUrl: 'https://feeds.example.com/econ.json',
          apiKey: 'cal-token-456',
        },
      };

      const aiH = getAiHeaders(settings, 'sb-jwt');
      expect(aiH['x-ai-provider']).toBe('OPENAI');
      expect(aiH['Authorization']).toBe('Bearer sb-jwt');

      const mktH = getMarketHeaders(settings);
      expect(mktH['x-market-provider']).toBe('OANDA');
      expect(mktH['x-market-api-key']).toBe('oanda-secret-123');
      expect(mktH['x-oanda-account-id']).toBe('101-001-999');
      expect(mktH['x-oanda-env']).toBe('live');

      const calH = getCalendarHeaders(settings);
      expect(calH['x-calendar-url']).toBe('https://feeds.example.com/econ.json');
      expect(calH['x-calendar-provider']).toBe('FinCalendar');
      expect(calH['x-calendar-api-key']).toBe('cal-token-456');
    });

    it('serves live market quotes, OANDA live candles, alert evaluations, and SSRF-safe calendar events from BYO headers with zero env vars', async () => {
      const recordedUrls: Array<{ url: string; auth?: string }> = [];
      const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        const authHeader = new Headers(init?.headers).get('Authorization') || undefined;
        recordedUrls.push({ url, auth: authHeader });

        if (url.includes('api.twelvedata.com/time_series')) {
          return new Response(
            JSON.stringify({
              status: 'ok',
              values: [
                { datetime: '2026-10-15 10:00:00', open: '1.0840', high: '1.0850', low: '1.0835', close: '1.0845', volume: '100' },
                { datetime: '2026-10-15 10:01:00', open: '1.0845', high: '1.0865', low: '1.0842', close: '1.0860', volume: '120' },
              ],
            }),
            { status: 200 }
          );
        }

        if (url.includes('api-fxtrade.oanda.com/v3/instruments')) {
          return new Response(
            JSON.stringify({
              candles: [
                {
                  complete: true,
                  time: '2026-10-15T10:00:00Z',
                  volume: 200,
                  mid: { o: '1.0840', h: '1.0860', l: '1.0830', c: '1.0855' },
                },
              ],
            }),
            { status: 200 }
          );
        }

        if (url === 'https://calendar.example.com/events.json') {
          return new Response(
            JSON.stringify({
              events: [
                { id: 'ev-byo-1', date: '2026-10-15', currency: 'USD', title: 'US Retail Sales', impact: 'HIGH', timeUTC: '12:30', isMajor: true },
              ],
            }),
            { status: 200 }
          );
        }

        return new Response(JSON.stringify({ error: 'unexpected url' }), { status: 404 });
      });

      const app = createApp({
        fetchImpl: mockFetch as any,
        lookupImpl: async (host) => (host === 'evil.internal.test' ? ['10.0.0.4'] : ['93.184.216.34']),
      });

      const server = http.createServer(app);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      const { port } = server.address() as AddressInfo;
      const base = `http://127.0.0.1:${port}`;

      try {
        // 1. Quotes with BYO TwelveData headers
        const qRes = await fetch(`${base}/api/market/quotes?symbols=EUR/USD`, {
          headers: { 'x-market-provider': 'TWELVEDATA', 'x-market-api-key': 'td-user-key-999' },
        });
        expect(qRes.status).toBe(200);
        const qBody: any = await qRes.json();
        expect(qBody.quotes[0].price).toBeCloseTo(1.086, 4);

        // 2. OANDA live candles with BYO headers
        const cRes = await fetch(`${base}/api/market/candles?symbol=EUR/USD&interval=15m`, {
          headers: {
            'x-market-provider': 'OANDA',
            'x-market-api-key': 'oanda-user-key',
            'x-oanda-env': 'live',
          },
        });
        expect(cRes.status).toBe(200);
        const cBody: any = await cRes.json();
        expect(cBody.provider).toBe('OANDA');
        expect(recordedUrls.some((r) => r.url.startsWith('https://api-fxtrade.oanda.com/'))).toBe(true);

        // 3. Alerts evaluate with BYO TwelveData key
        const aRes = await fetch(`${base}/api/alerts/evaluate`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-market-provider': 'TWELVEDATA',
            'x-market-api-key': 'td-user-key-999',
          },
          body: JSON.stringify({
            alerts: [
              {
                id: 'alt-byo-1',
                symbol: 'EUR/USD',
                targetPrice: 1.085,
                condition: 'CROSS_UP',
                message: 'Crossed 1.085',
                createdAt: 1,
                isTriggered: false,
                isPersistent: true,
              },
            ],
          }),
        });
        expect(aRes.status).toBe(200);
        const aBody: any = await aRes.json();
        expect(aBody.triggeredCount).toBe(1);

        // 4. Calendar events via BYO HTTPS URL + Bearer key
        const calRes = await fetch(`${base}/api/calendar/events`, {
          headers: {
            'x-calendar-url': 'https://calendar.example.com/events.json',
            'x-calendar-provider': 'UserEconFeed',
            'x-calendar-api-key': 'cal-secret-777',
          },
        });
        expect(calRes.status).toBe(200);
        const calBody: any = await calRes.json();
        expect(calBody.configured).toBe(true);
        expect(calBody.provider).toBe('UserEconFeed');
        expect(calBody.events).toHaveLength(1);
        expect(
          recordedUrls.some((r) => r.url === 'https://calendar.example.com/events.json' && r.auth === 'Bearer cal-secret-777')
        ).toBe(true);

        // 5. SSRF guard rejects loopback, HTTP, metadata IP, and private DNS targets
        for (const badUrl of [
          'http://calendar.example.com/events.json',
          'http://127.0.0.1:8080/secret',
          'https://localhost/admin',
          'https://169.254.169.254/latest/meta-data',
          'https://evil.internal.test/feed.json',
        ]) {
          const ssrfRes = await fetch(`${base}/api/calendar/events`, {
            headers: { 'x-calendar-url': badUrl },
          });
          expect(ssrfRes.status).toBe(400);
        }
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it('lets user configure, test, and persist Market Data and Calendar keys directly inside SettingsPanel', async () => {
      installMemoryIndexedDB();
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          if (String(url).includes('/api/market/quotes')) {
            return new Response(JSON.stringify({ quotes: [{ symbol: 'EUR/USD', price: 1.0912 }] }), { status: 200 });
          }
          if (String(url).includes('/api/calendar/events')) {
            return new Response(
              JSON.stringify({ configured: true, provider: 'MyCalendar', events: [{ id: '1', date: '2026-10-15', currency: 'USD', title: 'CPI', impact: 'HIGH', timeUTC: '12:30', isMajor: true }] }),
              { status: 200 }
            );
          }
          return new Response('{}', { status: 404 });
        })
      );

      let latestSettings!: UserSettings;
      const SettingsObserver: React.FC = () => {
        const { settings } = useTrading();
        latestSettings = settings;
        return null;
      };

      render(
        <TradingProvider>
          <SettingsObserver />
          <SettingsPanel mode="page" />
        </TradingProvider>
      );

      fireEvent.click(screen.getByRole('button', { name: /Integrations & Secrets/i }));

      const providerSelect = screen.getByLabelText(/Market Data Provider/i) as HTMLSelectElement;
      fireEvent.change(providerSelect, { target: { value: 'TWELVEDATA' } });

      const keyInput = screen.getByLabelText(/TWELVEDATA API Key/i) as HTMLInputElement;
      fireEvent.change(keyInput, { target: { value: 'td-key-via-ui' } });

      fireEvent.click(screen.getByRole('button', { name: /Test Market Feed/i }));
      await waitFor(() => {
        expect(screen.getByText(/Market feed active \(TWELVEDATA\): EUR\/USD = 1.0912/i)).toBeDefined();
      });

      fireEvent.change(screen.getByLabelText(/Calendar Provider Label/i), { target: { value: 'MyCalendar' } });
      fireEvent.change(screen.getByLabelText(/Calendar Feed HTTPS URL/i), {
        target: { value: 'https://feeds.example.com/cal.json' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Test Calendar Feed/i }));
      await waitFor(() => {
        expect(screen.getByText(/Calendar feed connected \(MyCalendar\): 1 event/i)).toBeDefined();
      });

      fireEvent.click(screen.getByRole('button', { name: /Save & Apply Preferences/i }));
      await waitFor(() => {
        expect(latestSettings.marketDataConfig?.provider).toBe('TWELVEDATA');
        expect(latestSettings.marketDataConfig?.apiKey).toBe('td-key-via-ui');
        expect(latestSettings.calendarConfig?.feedUrl).toBe('https://feeds.example.com/cal.json');
      });
      expect(localStorage.getItem('odin_trading_settings_v1') || '').not.toContain('td-key-via-ui');
    });
  });

  // =========================================================================
  // 8d. COVERAGE VERIFICATION: RISKGATE (>=90%), ENGINE (>=90%) & UTILITIES
  // =========================================================================
  describe('8d RiskGate, Backtest Engine & Utility Module Hardening', () => {
    it('covers all riskGate rules, prop drawdown modes, and override validation branches', () => {
      const settings = { ...DEFAULT_USER_SETTINGS, timezone: 'UTC', rolloverHourUTC: 0, maxDailyLosses: 1, maxDailyTrades: 1 };

      expect(validatePriceLevels('BUY', 100, 100, 110)).toContain('Stop Loss');
      expect(validatePriceLevels('BUY', 100, 95, 100)).toContain('Take Profit');
      expect(validatePriceLevels('SELL', 100, 100, 90)).toContain('Stop Loss');
      expect(validatePriceLevels('SELL', 100, 105, 100)).toContain('Take Profit');

      // Breached account & zero price levels -> non-overridable even with overrideReason
      const breachedAcc = makeTestAccount({
        propFirmConfig: {
          propFirmName: 'FTMO',
          targetEquity: 110000,
          targetProfitPct: 10,
          maxTotalDrawdownPct: 10,
          maxDailyLossPct: 5,
          trailingDrawdown: false,
          status: 'BREACHED',
        },
      });
      const breachedRes = evaluateGates(
        { direction: 'BUY', entryPrice: 0, stopLossPrice: 0, takeProfitPrice: 0 },
        { account: breachedAcc, settings, existingTrades: [], overrideReason: 'forced' }
      );
      expect(breachedRes.allowed).toBe(false);
      expect(breachedRes.violatedRules?.some((r) => r.rule === 'BREACHED_ACCOUNT')).toBe(true);

      // Daily loss, daily trades, risk pct, min R:R, static drawdown, prop daily loss, backdating, news hook
      setNewsBlackoutHook(() => 'CPI blackout');
      const staticAcc = makeTestAccount();
      const losingTradeToday = makeBaseTrade({
        accountId: staticAcc.id,
        status: 'LOSS',
        pnlUSD: -11000,
        realizedR: -11,
      });
      const resMulti = evaluateGates(
        {
          direction: 'BUY',
          entryPrice: 1.1,
          stopLossPrice: 1.09,
          takeProfitPrice: 1.11,
          riskPercentage: 3.5,
          date: losingTradeToday.date,
        },
        { account: staticAcc, settings, existingTrades: [losingTradeToday], overrideReason: '   ' }
      );
      expect(resMulti.allowed).toBe(false);
      const ruleNames = resMulti.violatedRules?.map((r) => r.rule) || [];
      expect(ruleNames).toContain('MIN_RR');
      expect(ruleNames).toContain('RISK_PCT');
      expect(ruleNames).toContain('MAX_DAILY_LOSSES');
      expect(ruleNames).toContain('MAX_DAILY_TRADES');
      expect(ruleNames).toContain('PROP_DAILY_LOSS');
      expect(ruleNames).toContain('PROP_STATIC_DRAWDOWN');

      const resBackdate = evaluateGates(
        {
          direction: 'BUY',
          entryPrice: 1.1,
          stopLossPrice: 1.09,
          takeProfitPrice: 1.13,
          riskPercentage: 1.0,
          date: '2025-01-01',
        },
        { account: staticAcc, settings: { ...settings, maxDailyLosses: 10, maxDailyTrades: 10 }, existingTrades: [] }
      );
      expect(resBackdate.violatedRules?.map((r) => r.rule)).toContain('BACKDATING');

      // Trailing drawdown + pre-attached gateOverrides
      const trailingAcc = makeTestAccount({
        propFirmConfig: {
          propFirmName: 'Apex',
          targetEquity: 110000,
          targetProfitPct: 10,
          maxTotalDrawdownPct: 5,
          maxDailyLossPct: 50,
          trailingDrawdown: true,
          status: 'ACTIVE',
        },
      });
      const winThenLoss = [
        makeBaseTrade({ accountId: trailingAcc.id, status: 'WIN', pnlUSD: 10000, date: '2026-01-01' }),
        makeBaseTrade({ accountId: trailingAcc.id, status: 'LOSS', pnlUSD: -6000, date: '2026-01-02' }),
      ];
      const preBad = evaluateGates(
        {
          direction: 'BUY',
          entryPrice: 1.1,
          stopLossPrice: 1.09,
          takeProfitPrice: 1.13,
          riskPercentage: 1.0,
          gateOverrides: [{ rule: 'PROP_TRAILING_DRAWDOWN', reason: ' ', timestamp: 1 }],
        },
        { account: trailingAcc, settings: { ...settings, maxDailyLosses: 10, maxDailyTrades: 10 }, existingTrades: winThenLoss }
      );
      expect(preBad.allowed).toBe(false);

      const preOk = evaluateGates(
        {
          direction: 'BUY',
          entryPrice: 1.1,
          stopLossPrice: 1.09,
          takeProfitPrice: 1.13,
          riskPercentage: 1.0,
          gateOverrides: [
            { rule: 'PROP_TRAILING_DRAWDOWN', reason: 'Verified peak adjustment', timestamp: 1 },
            { rule: 'NEWS_BLACKOUT', reason: 'Reduced size', timestamp: 1 },
          ],
        },
        { account: trailingAcc, settings: { ...settings, maxDailyLosses: 10, maxDailyTrades: 10 }, existingTrades: winThenLoss }
      );
      expect(preOk.allowed).toBe(true);
      expect(preOk.resolvedOverrides).toHaveLength(2);
    });

    it('covers backtest engine sizing models, prop state transitions, LTF tie-breakers, and error guards', () => {
      // evaluatePropStep states
      expect(
        evaluatePropStep({
          status: 'DISABLED',
          propMode: { enabled: false, dailyLossLimitPercent: 5, maxDrawdownPercent: 10, trailingDrawdown: false, profitTargetUSD: 10000, minTradingDays: 3 },
          initialBalance: 100000,
          dailyStartBalance: 100000,
          peakClosedBalance: 100000,
          currentBalance: 90000,
          tradingDays: 1,
          timestamp: 1,
        }).status
      ).toBe('DISABLED');
      expect(
        evaluatePropStep({
          status: 'PASSED',
          propMode: { enabled: true, dailyLossLimitPercent: 5, maxDrawdownPercent: 10, trailingDrawdown: false, profitTargetUSD: 10000, minTradingDays: 3 },
          initialBalance: 100000,
          dailyStartBalance: 100000,
          peakClosedBalance: 112000,
          currentBalance: 112000,
          tradingDays: 4,
          timestamp: 1,
        }).status
      ).toBe('PASSED');
      expect(
        evaluatePropStep({
          status: 'IN_PROGRESS',
          propMode: { enabled: true, dailyLossLimitPercent: 5, maxDrawdownPercent: 10, trailingDrawdown: true, profitTargetUSD: 10000, minTradingDays: 1 },
          initialBalance: 100000,
          dailyStartBalance: 100000,
          peakClosedBalance: 110000,
          currentBalance: 98000,
          tradingDays: 2,
          timestamp: 1,
        }).status
      ).toBe('FAILED_MAX_DRAWDOWN');

      const usdJpy = DEFAULT_INSTRUMENTS.find((i) => i.symbol === 'USD/JPY')!;
      expect(() => calculatePipValueUSD(usdJpy, 0)).toThrow(/Missing or invalid conversion rate/);

      const candles = makeRichCandles(90);
      const eurUsd = DEFAULT_INSTRUMENTS.find((i) => i.symbol === 'EUR/USD')!;

      // Insufficient candles error
      expect(() =>
        runDeterministicBacktest({
          strategy: DEFAULT_LONDON_SWEEP_STRATEGY,
          instruments: [eurUsd],
          candlesBySymbol: { 'EUR/USD': candles.slice(0, 10) },
          initialBalance: 10000,
          sizingModel: 'fixedLots',
          sizingValue: 0.1,
          sameBarResolution: 'stopFirst',
          costs: { spreadPips: 1, commissionPerLotUSD: 5, slippagePips: 0.2 },
        })
      ).toThrow(/Zero usable instruments/);

      // Missing LTF series throws cleanly
      expect(() =>
        runDeterministicBacktest({
          strategy: DEFAULT_LONDON_SWEEP_STRATEGY,
          instruments: [eurUsd],
          candlesBySymbol: { 'EUR/USD': candles },
          initialBalance: 10000,
          sizingModel: 'riskUSD',
          sizingValue: 100,
          sameBarResolution: 'lowerTimeframe',
          costs: { spreadPips: 1, commissionPerLotUSD: 5, slippagePips: 0.2 },
        })
      ).toThrow(/lowerTimeframe/);

      // RSI + OrderBlock + ATR trailing stop + overnight session + news filter
      const obStrategy: StrategyDefinition = {
        name: 'OB RSI ATR Strategy',
        timeframes: { execution: '5m', context: ['1h'] },
        sessions: [{ name: 'Overnight', startUTC: '22:00', endUTC: '21:59' }],
        filters: [{ type: 'maxTradesPerDay', value: 10 }],
        entry: {
          direction: 'both',
          allOf: [
            { type: 'orderBlock', lookbackBars: 15, minSizeAtr: 0.5 },
            { type: 'indicator', indicatorName: 'RSI', condition: '<', threshold: 95 },
          ],
          orderType: 'market',
          expireAfterBars: 5,
        },
        stopLoss: { type: 'atr', offsetAtr: 1.2 },
        takeProfit: { type: 'pips', value: 25 },
        management: [
          { type: 'moveToBreakeven', atR: 0.5 },
          { type: 'partialClose', atR: 0.5, percent: 50 },
          { type: 'trailingStop', trailMode: 'atr', atrMultiple: 1.0 },
          { type: 'timeStop', barsLimit: 12 },
        ],
      };

      const obResult = runDeterministicBacktest({
        strategy: obStrategy,
        instruments: [eurUsd],
        candlesBySymbol: { 'EUR/USD': candles },
        initialBalance: 50000,
        sizingModel: 'percentInitial',
        sizingValue: 1.0,
        sameBarResolution: 'targetFirst',
        costs: { spreadPips: 0.5, commissionPerLotUSD: 4, slippagePips: 0.1 },
        newsFilterEvents: [{ timestamp: candles[25].timestamp, currency: 'USD', impact: 'HIGH' }],
        newsFilterConfig: { fileName: 'events.csv', windowMinutes: 5, impacts: ['HIGH'] },
      });
      expect(obResult.runHash).toBeTruthy();

      // Default limit/FVG with swing trailing & lowerTimeframe sub-candles + prop daily breach
      const swingStrat: StrategyDefinition = {
        name: 'Swing Trail LTF',
        timeframes: { execution: '5m', context: ['4h'] },
        sessions: [],
        filters: [{ type: 'htfTrend', timeframe: '4h', method: 'ema', period: 5, direction: 'counterTrend' }],
        entry: { direction: 'both', allOf: [{ type: 'fairValueGap', minSizeAtr: 0.2 }], orderType: 'market', expireAfterBars: 5 },
        stopLoss: { type: 'pips', pips: 8 },
        takeProfit: { type: 'rMultiple', value: 1.5 },
        management: [{ type: 'trailingStop', trailMode: 'swing' }],
      };
      const ltfCandles = candles.flatMap((c) => [
        { timestamp: c.timestamp, open: c.open, high: c.high, low: c.low, close: c.close, volume: 100 },
        { timestamp: c.timestamp + 60_000, open: c.open, high: c.high, low: c.low, close: c.close, volume: 100 },
      ]);
      const ltfRes = runDeterministicBacktest({
        strategy: swingStrat,
        instruments: [eurUsd],
        candlesBySymbol: { 'EUR/USD': candles },
        ltfCandlesBySymbol: { 'EUR/USD': ltfCandles },
        initialBalance: 10000,
        sizingModel: 'riskPercent',
        sizingValue: 1.0,
        sameBarResolution: 'lowerTimeframe',
        costs: { spreadPips: 1, commissionPerLotUSD: 5, slippagePips: 0.2 },
        propMode: {
          enabled: true,
          dailyLossLimitPercent: 5,
          maxDrawdownPercent: 10,
          trailingDrawdown: false,
          profitTargetUSD: 1000,
          minTradingDays: 1,
        },
      });
      expect(ltfRes.equityCurve.length).toBeGreaterThanOrEqual(1);
    });

    it('exercises csvImporter, runExport, workerClient, auditRunner, and marketDataGenerator cleanly', async () => {
      installMemoryIndexedDB();
      // 1. csvImporter (MT5 format & Unix timestamp format & error guard)
      expect(() => parseCandleCsv('onlyheader', { datasetName: 'x', symbol: 'EUR/USD', interval: '5m', timezoneOffsetHours: 0 })).toThrow();
      const mt5Csv = [
        'Date,Time,Open,High,Low,Close,Volume',
        '2026.10.15,07:00,1.0840,1.0850,1.0835,1.0845,150',
        '2026.10.15,07:05,1.0845,1.0860,1.0842,1.0858,180',
      ].join('\n');
      const ds1 = parseCandleCsv(mt5Csv, { datasetName: 'MT5 Feed', symbol: 'EUR/USD', interval: '5m', timezoneOffsetHours: 2 });
      expect(ds1.candleCount).toBe(2);

      const unixCsv = [
        'time;open;high;low;close;vol',
        '1760515200;1.084;1.085;1.083;1.0845;100',
        '1760515500;1.0845;1.086;1.084;1.0855;120',
      ].join('\n');
      const ds2 = parseCandleCsv(unixCsv, { datasetName: 'Unix Feed', symbol: 'GBP/USD', interval: '5m', timezoneOffsetHours: 0 });
      expect(ds2.candleCount).toBe(2);

      // 2. runExport
      const csvStr = exportBacktestTradesToCsv([
        {
          id: 't1',
          positionId: 't1',
          symbol: 'EUR/USD',
          direction: 'BUY',
          entryTime: 1760515200000,
          exitTime: 1760515500000,
          entryPrice: 1.085,
          exitPrice: 1.087,
          initialStopPrice: 1.084,
          stopLossPrice: 1.084,
          takeProfitPrice: 1.087,
          lots: 1,
          riskUSD: 100,
          grossPnlUSD: 200,
          costsUSD: 10,
          netPnlUSD: 190,
          realizedR: 1.9,
          maeR: 0.2,
          mfeR: 2.1,
          barsHeld: 2,
          exitReason: 'TAKE_PROFIT',
          sameBarAmbiguity: false,
          ruleTriggers: ['FVG BULLISH', 'MSS, "confirmed"'],
        },
      ]);
      expect(csvStr).toContain('TAKE_PROFIT');
      expect(exportBacktestRunToJson({ ok: true })).toContain('"ok": true');
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:dl');
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      downloadTextFile('out.csv', csvStr, 'text/csv');

      // 3. workerClient mock Worker progress + result
      const mockConfig: BacktestConfig = {
        strategy: DEFAULT_LONDON_SWEEP_STRATEGY,
        instruments: [DEFAULT_INSTRUMENTS[0]],
        candlesBySymbol: { 'EUR/USD': makeRichCandles(60) },
        initialBalance: 10000,
        sizingModel: 'riskPercent',
        sizingValue: 1,
        sameBarResolution: 'stopFirst',
        costs: { spreadPips: 1, commissionPerLotUSD: 5, slippagePips: 0.2 },
      };
      const progressCalls: number[] = [];
      const handle = runBacktestWithWorkerProtocol(mockConfig, {
        onProgress: (p) => progressCalls.push(p.percent),
      });
      const workerResult = await handle.promise;
      expect(workerResult.runHash).toBeTruthy();

      // 4. auditRunner
      const acc = makeTestAccount();
      const trades = [makeBaseTrade({ accountId: acc.id })];
      const calcMetrics = calculateMetrics(trades, acc.initialBalance);
      const report = runFullSystemAudit(trades, acc, DEFAULT_USER_SETTINGS, { ...calcMetrics, openCount: 0 });
      expect(report.totalChecks).toBe(4);
      expect(report.markdownReport).toContain('ODIN SYSTEM REAL-TIME AUDIT REPORT');

      // 5. marketDataGenerator indicators, volume profile, SMC overlays
      const bars = makeRichCandles(40).map((c) => ({ ...c, formattedTime: '10/15 07:00' }));
      const activeInds = [
        { id: '1', type: 'EMA' as const, name: 'EMA', category: 'Trend' as const, color: '#fff', visible: true, isSubPane: false, params: { period: 10 } },
        { id: '2', type: 'SMA' as const, name: 'SMA', category: 'Trend' as const, color: '#fff', visible: true, isSubPane: false, params: { period: 10 } },
        { id: '3', type: 'WMA' as const, name: 'WMA', category: 'Trend' as const, color: '#fff', visible: true, isSubPane: false, params: { period: 10 } },
        { id: '4', type: 'RSI' as const, name: 'RSI', category: 'Momentum' as const, color: '#fff', visible: true, isSubPane: true, params: { period: 14 } },
        { id: '5', type: 'MACD' as const, name: 'MACD', category: 'Momentum' as const, color: '#fff', visible: true, isSubPane: true, params: {} },
        { id: '6', type: 'STOCH' as const, name: 'STOCH', category: 'Momentum' as const, color: '#fff', visible: true, isSubPane: true, params: { period: 14 } },
        { id: '7', type: 'BB' as const, name: 'BB', category: 'Volatility' as const, color: '#fff', visible: true, isSubPane: false, params: { period: 10, stdDev: 2 } },
        { id: '8', type: 'SUPERTREND' as const, name: 'ST', category: 'Trend' as const, color: '#fff', visible: true, isSubPane: false, params: { period: 10, multiplier: 3 } },
        { id: '9', type: 'VWAP' as const, name: 'VWAP', category: 'Volume' as const, color: '#fff', visible: true, isSubPane: false, params: {} },
        { id: '10', type: 'SMC_OB' as const, name: 'OB', category: 'SMC / ICT' as const, color: '#fff', visible: true, isSubPane: false, params: {} },
        { id: '11', type: 'SMC_SWINGS' as const, name: 'Swings', category: 'SMC / ICT' as const, color: '#fff', visible: true, isSubPane: false, params: {} },
      ];
      const computed = computeIndicators(bars, activeInds);
      expect(computed).toHaveLength(40);
      expect(computeVolumeProfile(bars, 10).length).toBeGreaterThan(0);
      expect(computeSMCOverlays(bars, activeInds)).toHaveProperty('orderBlocks');
    });

    it('covers engine conversion pairs, LTF same-bar tie-breakers, prop open-position breach, cancel, and workerFactory branches', async () => {
      const usdJpy = DEFAULT_INSTRUMENTS.find((i) => i.symbol === 'USD/JPY')!;
      const eurUsd = DEFAULT_INSTRUMENTS.find((i) => i.symbol === 'EUR/USD')!;
      const gbpCross = { ...eurUsd, symbol: 'EUR/GBP', quoteCurrency: 'GBP' };

      expect(getRequiredConversionPair(usdJpy)).toEqual({ requiredPair: 'USD/JPY', operation: 'divide' });
      expect(getRequiredConversionPair(gbpCross)).toEqual({ requiredPair: 'GBP/USD', operation: 'multiply' });
      expect(calculatePipValueUSD(usdJpy, 150)).toBeGreaterThan(0);
      expect(calculatePipValueUSD(gbpCross, 1.25)).toBeGreaterThan(0);

      const baseTs = Date.UTC(2026, 6, 1, 7, 0, 0);
      const spikeCandles = makeRichCandles(45, baseTs);
      // Giant ambiguity bar where both TP and SL are touched inside one 5m candle
      spikeCandles[22] = {
        ...spikeCandles[22],
        high: Number((spikeCandles[22].open + 0.025).toFixed(5)),
        low: Number((spikeCandles[22].open - 0.025).toFixed(5)),
      };
      const ltfSub: Candle[] = spikeCandles.flatMap((c, idx) => {
        if (idx === 22) {
          return [
            { timestamp: c.timestamp, open: c.open, high: c.open + 0.025, low: c.open, close: c.open + 0.02, volume: 100 },
            { timestamp: c.timestamp + 60_000, open: c.open, high: c.open, low: c.open - 0.025, close: c.open - 0.02, volume: 100 },
          ];
        }
        return [
          { timestamp: c.timestamp, open: c.open, high: c.high, low: c.low, close: c.close, volume: 100 },
          { timestamp: c.timestamp + 60_000, open: c.open, high: c.high, low: c.low, close: c.close, volume: 100 },
        ];
      });

      // 1. Missing conversion candles throws cleanly
      expect(() =>
        runDeterministicBacktest({
          strategy: DEFAULT_LONDON_SWEEP_STRATEGY,
          instruments: [gbpCross],
          candlesBySymbol: { 'EUR/GBP': spikeCandles },
          initialBalance: 10000,
          sizingModel: 'riskPercent',
          sizingValue: 1,
          sameBarResolution: 'stopFirst',
          costs: { spreadPips: 1, commissionPerLotUSD: 5, slippagePips: 0.2 },
        })
      ).toThrow(/Missing required conversion candle series/);

      // 2. Cancellation callback throws BacktestCancelledError
      expect(() =>
        runDeterministicBacktest(
          {
            strategy: DEFAULT_LONDON_SWEEP_STRATEGY,
            instruments: [eurUsd],
            candlesBySymbol: { 'EUR/USD': spikeCandles },
            initialBalance: 10000,
            sizingModel: 'riskPercent',
            sizingValue: 1,
            sameBarResolution: 'stopFirst',
            costs: { spreadPips: 1, commissionPerLotUSD: 5, slippagePips: 0.2 },
          },
          { shouldCancel: () => true }
        )
      ).toThrow(BacktestCancelledError);

      // 3. Multi-instrument with USD/JPY conversion + LTF same-bar tie-breaker + tight daily loss breach
      const jpyCandles = spikeCandles.map((c) => ({
        ...c,
        open: Number((c.open * 135).toFixed(3)),
        high: Number((c.high * 135).toFixed(3)),
        low: Number((c.low * 135).toFixed(3)),
        close: Number((c.close * 135).toFixed(3)),
      }));
      const ltfJpy = ltfSub.map((c) => ({
        ...c,
        open: Number((c.open * 135).toFixed(3)),
        high: Number((c.high * 135).toFixed(3)),
        low: Number((c.low * 135).toFixed(3)),
        close: Number((c.close * 135).toFixed(3)),
      }));

      const ltfMultiRes = runDeterministicBacktest({
        strategy: {
          name: 'Default Market Multi',
          timeframes: { execution: '5m', context: [] },
          sessions: [{ name: 'London', startUTC: '00:00', endUTC: '23:59' }],
          filters: [],
          entry: { direction: 'both', allOf: [{ type: 'marketStructureShift' }], orderType: 'market' },
          stopLoss: { type: 'pips', pips: 5 },
          takeProfit: { type: 'rMultiple', value: 1.5 },
          management: [],
        },
        instruments: [eurUsd, usdJpy],
        candlesBySymbol: { 'EUR/USD': spikeCandles, 'USD/JPY': jpyCandles },
        ltfCandlesBySymbol: { 'EUR/USD': ltfSub, 'USD/JPY': ltfJpy },
        conversionCandlesBySymbol: { 'USD/JPY': jpyCandles },
        initialBalance: 10000,
        sizingModel: 'riskPercent',
        sizingValue: 2,
        sameBarResolution: 'lowerTimeframe',
        costs: { spreadPips: 1, commissionPerLotUSD: 5, slippagePips: 0.2 },
        propMode: {
          enabled: true,
          dailyLossLimitPercent: 0.5,
          maxDrawdownPercent: 10,
          trailingDrawdown: false,
          profitTargetUSD: 2000,
          minTradingDays: 1,
        },
      });
      expect(ltfMultiRes.runHash).toBeTruthy();

      // 4. RSI > / crossesAbove / crossesBelow / limit orders
      const rsiCrossStrat: StrategyDefinition = {
        name: 'RSI Crosses',
        timeframes: { execution: '5m', context: [] },
        sessions: [],
        filters: [],
        entry: {
          direction: 'both',
          allOf: [{ type: 'indicator', indicatorName: 'RSI', condition: 'crossesAbove', threshold: 45 }],
          orderType: 'market',
        },
        stopLoss: { type: 'structure', offsetAtr: 0.2 },
        takeProfit: { type: 'rMultiple', value: 2 },
        management: [],
      };
      const rsiCrossRes = runDeterministicBacktest({
        strategy: rsiCrossStrat,
        instruments: [eurUsd],
        candlesBySymbol: { 'EUR/USD': spikeCandles },
        initialBalance: 10000,
        sizingModel: 'riskUSD',
        sizingValue: 100,
        sameBarResolution: 'stopFirst',
        costs: { spreadPips: 0.5, commissionPerLotUSD: 0, slippagePips: 0 },
      });
      expect(rsiCrossRes.equityCurve.length).toBeGreaterThanOrEqual(1);

      // 4b. FairValueGap limit order expiry/fill + RSI crossesBelow & >
      const limitAndRsiBelowRes = runDeterministicBacktest({
        strategy: {
          name: 'Default FVG Limit',
          timeframes: { execution: '5m', context: [] },
          sessions: [],
          filters: [],
          entry: {
            direction: 'both',
            allOf: [{ type: 'fairValueGap', minSizeAtr: 0.1 }],
            orderType: 'limit',
            limitAt: 'fvgMidpoint',
            expireAfterBars: 3,
          },
          stopLoss: { type: 'pips', pips: 8 },
          takeProfit: { type: 'rMultiple', value: 1.5 },
          management: [],
        },
        instruments: [eurUsd],
        candlesBySymbol: { 'EUR/USD': spikeCandles },
        initialBalance: 10000,
        sizingModel: 'riskPercent',
        sizingValue: 1,
        sameBarResolution: 'stopFirst',
        costs: { spreadPips: 1, commissionPerLotUSD: 5, slippagePips: 0.2 },
      });
      expect(limitAndRsiBelowRes.runHash).toBeTruthy();

      const rsiBelowRes = runDeterministicBacktest({
        strategy: {
          name: 'RSI CrossBelow & >',
          timeframes: { execution: '5m', context: [] },
          sessions: [],
          filters: [],
          entry: {
            direction: 'short',
            allOf: [
              { type: 'indicator', indicatorName: 'RSI', condition: '>', threshold: 25 },
              { type: 'liquiditySweep', reference: 'all', minSizeAtr: 0.2 },
            ],
            orderType: 'market',
          },
          stopLoss: { type: 'pips', pips: 10 },
          takeProfit: { type: 'rMultiple', value: 2 },
          management: [],
        },
        instruments: [eurUsd],
        candlesBySymbol: { 'EUR/USD': spikeCandles },
        initialBalance: 10000,
        sizingModel: 'riskPercent',
        sizingValue: 1,
        sameBarResolution: 'stopFirst',
        costs: { spreadPips: 1, commissionPerLotUSD: 5, slippagePips: 0.2 },
      });
      expect(rsiBelowRes.runHash).toBeTruthy();

      // 5. workerClient with mocked workerFactory messages (PROGRESS, RESULT, CANCELLED, ERROR, onerror, cancel)
      const makeMockWorker = (mode: 'RESULT' | 'CANCELLED' | 'ERROR' | 'ONERROR' | 'CANCEL_CALL') => {
        const w: any = {
          onmessage: null,
          onerror: null,
          terminated: false,
          terminate: () => {
            w.terminated = true;
          },
          postMessage: (msg: any) => {
            if (msg.type === 'RUN') {
              queueMicrotask(() => {
                w.onmessage?.({ data: { type: 'PROGRESS', runId: msg.runId, processedBars: 5, totalBars: 10, percent: 50 } });
                if (mode === 'RESULT') {
                  w.onmessage?.({ data: { type: 'RESULT', runId: msg.runId, result: ltfMultiRes } });
                } else if (mode === 'CANCELLED') {
                  w.onmessage?.({ data: { type: 'CANCELLED', runId: msg.runId, message: 'cancelled' } });
                } else if (mode === 'ERROR') {
                  w.onmessage?.({ data: { type: 'ERROR', runId: msg.runId, message: 'boom' } });
                } else if (mode === 'ONERROR') {
                  w.onerror?.({ message: 'worker crashed' } as ErrorEvent);
                }
              });
            }
          },
        };
        return w as Worker;
      };

      const baseWorkerCfg: BacktestConfig = {
        strategy: DEFAULT_LONDON_SWEEP_STRATEGY,
        instruments: [eurUsd],
        candlesBySymbol: { 'EUR/USD': spikeCandles },
        initialBalance: 10000,
        sizingModel: 'riskPercent',
        sizingValue: 1,
        sameBarResolution: 'stopFirst',
        costs: { spreadPips: 1, commissionPerLotUSD: 5, slippagePips: 0.2 },
      };

      const pProgress: number[] = [];
      const okHandle = runBacktestWithWorkerProtocol(baseWorkerCfg, {
        onProgress: (p) => pProgress.push(p.percent),
        workerFactory: () => makeMockWorker('RESULT'),
      });
      expect((await okHandle.promise).runHash).toBe(ltfMultiRes.runHash);
      expect(pProgress).toEqual([50]);

      await expect(
        runBacktestWithWorkerProtocol(baseWorkerCfg, { workerFactory: () => makeMockWorker('CANCELLED') }).promise
      ).rejects.toThrow(/cancelled/i);
      await expect(
        runBacktestWithWorkerProtocol(baseWorkerCfg, { workerFactory: () => makeMockWorker('ERROR') }).promise
      ).rejects.toThrow(/boom/);
      await expect(
        runBacktestWithWorkerProtocol(baseWorkerCfg, { workerFactory: () => makeMockWorker('ONERROR') }).promise
      ).rejects.toThrow(/worker crashed/);

      const cancelHandle = runBacktestWithWorkerProtocol(baseWorkerCfg, {
        workerFactory: () => makeMockWorker('CANCEL_CALL'),
      });
      cancelHandle.cancel();
      await expect(cancelHandle.promise).rejects.toThrow(/cancelled/i);
    });
  });

  // =========================================================================
  // 8e. FULL TERMINAL VIEWS, CHARTS PAGE & MOBILE/UI ACCESSIBILITY RENDERING
  // =========================================================================
  describe('8e Terminal Views, Charts Workspace, TradeModal & ErrorBoundary', () => {
    it('renders KillZoneBar, DashboardView, ChartsView, Multi-Chart Grid, AnalyticsView, JournalView, RiskRulesHub, PropFirmEngineView, TradeModal & AlertCenter cleanly', async () => {
      installMemoryIndexedDB();
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ configured: false, events: [], quotes: [], candles: [] }), { status: 200 }))
      );
      if (typeof (globalThis as any).ResizeObserver === 'undefined') {
        vi.stubGlobal(
          'ResizeObserver',
          class {
            observe() {}
            unobserve() {}
            disconnect() {}
          }
        );
      }
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
        const grad = { addColorStop: () => {} };
        return {
          clearRect: () => {},
          fillRect: () => {},
          strokeRect: () => {},
          beginPath: () => {},
          closePath: () => {},
          moveTo: () => {},
          lineTo: () => {},
          quadraticCurveTo: () => {},
          bezierCurveTo: () => {},
          stroke: () => {},
          fill: () => {},
          arc: () => {},
          ellipse: () => {},
          rect: () => {},
          clip: () => {},
          fillText: () => {},
          strokeText: () => {},
          measureText: () => ({ width: 20 }),
          save: () => {},
          restore: () => {},
          scale: () => {},
          translate: () => {},
          rotate: () => {},
          setLineDash: () => {},
          createLinearGradient: () => grad,
          createRadialGradient: () => grad,
          fillStyle: '',
          strokeStyle: '',
          lineWidth: 1,
          font: '',
          textAlign: 'left',
          textBaseline: 'top',
          globalAlpha: 1,
          shadowBlur: 0,
          shadowColor: '',
        } as any;
      });

      let ctxRef!: ReturnType<typeof useTrading>;
      const CtxGrabber: React.FC = () => {
        ctxRef = useTrading();
        return null;
      };
      const onCloseAlert = vi.fn();

      render(
        <TradingProvider>
          <CtxGrabber />
          <KillZoneBar />
          <DashboardView />
          <ChartsView />
          <AnalyticsView />
          <JournalView />
          <RiskRulesHub />
          <PropFirmEngineView />
          <TradingViewPane paneId="tv-p1" pair="EUR/USD" timeframe="15m" />
          <TradeModal />
          <AlertAndWebhookCenter isOpen={true} onClose={onCloseAlert} livePriceFeedAvailable={false} />
        </TradingProvider>
      );

      // Verify KillZoneBar & ChartsView TradingView mode mounted
      expect(screen.getByText(/LIVE MARKET FEED/i)).toBeDefined();

      // Load sample trades & create second account so JournalView, AnalyticsView, DashboardView, PropFirmEngineView render populated metrics
      actSafe(() => {
        ctxRef.loadSampleTrades();
        ctxRef.createAccount({
          name: 'Eval Prop 100K',
          type: 'PROP_FIRM',
          initialBalance: 100000,
          currentBalance: 100000,
          currency: 'USD',
          propFirmConfig: {
            propFirmName: 'FTMO 100K',
            targetEquity: 110000,
            targetProfitPct: 10,
            maxDailyLossPct: 5,
            maxTotalDrawdownPct: 10,
            trailingDrawdown: false,
            status: 'ACTIVE',
          },
        });
      });

      // Switch ChartsView to Multi-Chart Workspace
      const multiChartBtn = screen.getByRole('button', { name: /Multi-Chart/i });
      fireEvent.click(multiChartBtn);
      await waitFor(() => {
        expect(screen.getByText(/Workspaces \(/i)).toBeDefined();
      });

      // Switch AlertAndWebhookCenter tabs
      fireEvent.click(screen.getByRole('button', { name: /Webhook Settings/i }));
      expect(screen.getByText(/HMAC Signing Secret/i)).toBeDefined();
      fireEvent.click(screen.getByRole('button', { name: /Trigger History Logs/i }));
      expect(screen.getByText(/Webhook Delivery Logs/i)).toBeDefined();

      // Open TradeModal via context and verify dialog mounts cleanly
      actSafe(() => {
        ctxRef.openCreateTradeModal();
      });
      await waitFor(() => {
        expect(screen.getByRole('dialog', { name: /Log New ODIN Trade/i })).toBeDefined();
      });
    });

    it('renders full App shell, modals (StrategyBuilder, SupabaseAuth, PairManager, EditInstrument, Screenshot), and all SettingsPanel tabs', async () => {
      installMemoryIndexedDB();
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ configured: false, events: [], quotes: [], candles: [] }), { status: 200 }))
      );
      if (typeof (globalThis as any).ResizeObserver === 'undefined') {
        vi.stubGlobal(
          'ResizeObserver',
          class {
            observe() {}
            unobserve() {}
            disconnect() {}
          }
        );
      }

      p8SupabaseState.configured = true;
      p8SupabaseState.session = {
        access_token: 'p8-jwt',
        user: { id: 'p8-user-1', email: 'p8@odin.trade' },
      };

      try {
        render(<App />);
        await waitFor(() => expect(screen.getByRole('button', { name: /Live 16 Grid Charts/i })).toBeDefined(), { timeout: 4000 });
        fireEvent.click(screen.getByRole('button', { name: /Live 16 Grid Charts/i }));
        await waitFor(() => expect(screen.getByText(/LIVE MARKET FEED/i)).toBeDefined(), { timeout: 4000 });
        fireEvent.click(screen.getByRole('button', { name: /Analytics & Strategy Edge/i }));
        fireEvent.click(screen.getByRole('button', { name: /Trade Executions Journal/i }));
        fireEvent.click(screen.getByRole('button', { name: /Rules & Risk Discipline Hub/i }));
        fireEvent.click(screen.getByRole('button', { name: /System & Playbook Settings/i }));

        await waitFor(() => expect(screen.getByRole('button', { name: /Multi-Account/i })).toBeDefined(), { timeout: 4000 });

        // Exercise SettingsPanel tabs
        for (const tabName of [
          /Multi-Account/i,
          /^Strategies$/i,
          /Theme & Glow/i,
          /Sessions & Rollover/i,
          /Currency Pairs/i,
          /Risk Rules/i,
          /Cloud Sync/i,
          /Data & Backup/i,
        ]) {
          const btn = screen.getAllByRole('button', { name: tabName })[0];
          if (btn) fireEvent.click(btn);
        }

        cleanup();
        installMemoryIndexedDB();

        render(
          <TradingProvider>
            <StrategyBuilderModal />
            <SupabaseAuthModal isOpen={true} onClose={vi.fn()} />
            <PairManager onClose={vi.fn()} />
            <EditInstrumentModal instrument={DEFAULT_INSTRUMENTS[0]} onClose={vi.fn()} />
            <ScreenshotModal />
          </TradingProvider>
        );

        expect(screen.getAllByRole('dialog').length).toBeGreaterThanOrEqual(1);
      } finally {
        p8SupabaseState.configured = false;
        p8SupabaseState.session = null;
      }
    });

    it('renders ErrorBoundary fallback on uncaught render error and resets cleanly', () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      let shouldThrow = true;
      const FlakyChild: React.FC = () => {
        if (shouldThrow) throw new Error('Simulated chart crash');
        return <div>Recovered Terminal</div>;
      };

      render(
        <ErrorBoundary>
          <FlakyChild />
        </ErrorBoundary>
      );
      expect(screen.getByText(/SYSTEM APPLICATION EXCEPTION/i)).toBeDefined();
      expect(screen.getByText(/Simulated chart crash/i)).toBeDefined();

      shouldThrow = false;
      fireEvent.click(screen.getByRole('button', { name: /Reset & Reload View/i }));
      expect(screen.getByText(/Recovered Terminal/i)).toBeDefined();
      consoleSpy.mockRestore();
    });

    it('exercises GoldenConstellationCanvas, UltimateChartCanvas, MultiChartWorkspace, JournalView, DashboardView, TradeModal submit & NewsAndAiFeedView', async () => {
      installMemoryIndexedDB();
      let rafCount = 0;
      const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        rafCount += 1;
        if (rafCount <= 2) cb(performance.now());
        return rafCount;
      });
      const cancelRafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
        const grad = { addColorStop: () => {} };
        return {
          clearRect: () => {},
          fillRect: () => {},
          strokeRect: () => {},
          beginPath: () => {},
          closePath: () => {},
          moveTo: () => {},
          lineTo: () => {},
          quadraticCurveTo: () => {},
          bezierCurveTo: () => {},
          stroke: () => {},
          fill: () => {},
          arc: () => {},
          ellipse: () => {},
          rect: () => {},
          clip: () => {},
          fillText: () => {},
          strokeText: () => {},
          measureText: () => ({ width: 20 }),
          save: () => {},
          restore: () => {},
          scale: () => {},
          translate: () => {},
          rotate: () => {},
          setLineDash: () => {},
          createLinearGradient: () => grad,
          createRadialGradient: () => grad,
          fillStyle: '',
          strokeStyle: '',
          lineWidth: 1,
          font: '',
          textAlign: 'left',
          textBaseline: 'top',
          globalAlpha: 1,
          shadowBlur: 0,
          shadowColor: '',
        } as any;
      });

      if (typeof (globalThis as any).ResizeObserver === 'undefined') {
        vi.stubGlobal(
          'ResizeObserver',
          class {
            observe() {}
            unobserve() {}
            disconnect() {}
          }
        );
      }

      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('/api/news/wire')) {
            return new Response(
              JSON.stringify({
                success: true,
                isLiveStream: true,
                items: [
                  {
                    id: 'w-1',
                    title: 'US CPI Core Prints Hot Above Consensus',
                    summary: 'USD spikes while XAU/USD tests discount liquidity.',
                    publisher: 'Reuters',
                    url: 'https://example.com/cpi',
                    publishedAt: new Date().toISOString(),
                    impact: 'HIGH',
                    affectedAssets: ['EUR/USD', 'XAU/USD'],
                  },
                  {
                    id: 'w-2',
                    title: 'Bank of England Holds Rate Outlook Steady',
                    summary: 'Cable consolidates inside London range ahead of New York open.',
                    publisher: 'MarketWatch',
                    url: 'https://example.com/boe',
                    publishedAt: new Date(Date.now() - 120000).toISOString(),
                    impact: 'MEDIUM',
                    affectedAssets: ['GBP/USD'],
                  },
                ],
                updatedAt: new Date().toISOString(),
              }),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify({ configured: false, events: [], quotes: [], candles: [] }), { status: 200 });
        })
      );

      // 1. GoldenConstellationCanvas mouse & resize events
      const { unmount: unmountConstellation } = render(<GoldenConstellationCanvas />);
      fireEvent.mouseMove(window, { clientX: 120, clientY: 160 });
      fireEvent.resize(window);
      fireEvent.mouseLeave(window);
      unmountConstellation();

      // 2. UltimateChartCanvas with supplied candles + indicators + replay/tool interactions
      const chartBars = makeRichCandles(60).map((c, idx) => ({
        ...c,
        formattedTime: `10/15 0${idx % 10}:00`,
      }));
      const onOpenCatalog = vi.fn();
      const onOpenAlerts = vi.fn();
      const onToggleMax = vi.fn();
      const onUpdateIndicators = vi.fn();

      const { unmount: unmountCanvas } = render(
        <TradingProvider>
          <UltimateChartCanvas
            id="pane-test"
            pair="EUR/USD"
            timeframe="15m"
            candles={chartBars as any}
            showVolumeProfile={true}
            indicators={[
              { id: 'ind-1', type: 'EMA', name: 'EMA 20', category: 'Trend', color: '#f59e0b', visible: true, isSubPane: false, params: { period: 20 } },
              { id: 'ind-2', type: 'RSI', name: 'RSI 14', category: 'Momentum', color: '#ec4899', visible: true, isSubPane: true, params: { period: 14 } },
              { id: 'ind-3', type: 'SMC_OB', name: 'OB', category: 'SMC / ICT', color: '#22c55e', visible: true, isSubPane: false, params: {} },
            ]}
            onUpdateIndicators={onUpdateIndicators}
            onOpenCatalog={onOpenCatalog}
            onOpenAlerts={onOpenAlerts}
            isMaximized={false}
            onToggleMaximize={onToggleMax}
          />
        </TradingProvider>
      );
      const canvasEl = document.querySelector('canvas');
      if (canvasEl) {
        fireEvent.mouseDown(canvasEl, { clientX: 100, clientY: 100 });
        fireEvent.mouseMove(canvasEl, { clientX: 160, clientY: 120 });
        fireEvent.mouseUp(canvasEl);
        fireEvent.wheel(canvasEl, { deltaY: -100 });
        fireEvent.mouseLeave(canvasEl);
      }
      unmountCanvas();

      // 3. UltimateMultiChartWorkspace dropdowns, sync checkboxes, workspace modal
      const { unmount: unmountWorkspace } = render(
        <TradingProvider>
          <UltimateMultiChartWorkspace onToggleTradingViewEmbedded={vi.fn()} isEmbeddedMode={false} />
        </TradingProvider>
      );
      fireEvent.click(screen.getByRole('button', { name: /Sync/i }));
      fireEvent.click(screen.getByText(/Symbol Sync/i));
      fireEvent.click(screen.getByText(/Timeframe Sync/i));
      fireEvent.click(screen.getByRole('button', { name: /Workspaces \(/i }));
      fireEvent.click(screen.getByRole('button', { name: /\+ Save Current/i }));
      fireEvent.click(screen.getByRole('button', { name: /Tools & Actions/i }));
      fireEvent.click(screen.getByRole('button', { name: /Alerts & Webhooks/i }));
      unmountWorkspace();

      // 4. DashboardView modes + JournalView filters/cards/export + TradeModal submit
      let ctxRef!: ReturnType<typeof useTrading>;
      const GrabCtx: React.FC = () => {
        ctxRef = useTrading();
        return null;
      };
      const { unmount: unmountViews } = render(
        <TradingProvider>
          <GrabCtx />
          <DashboardView />
          <JournalView />
          <TradeModal />
        </TradingProvider>
      );
      actSafe(() => {
        ctxRef.loadSampleTrades();
      });

      // Switch Dashboard viewMode select & open Terminal Actions
      const viewSelect = document.querySelector('select') as HTMLSelectElement | null;
      if (viewSelect) {
        fireEvent.change(viewSelect, { target: { value: 'PERFORMANCE' } });
        fireEvent.change(viewSelect, { target: { value: 'JOURNAL' } });
        fireEvent.change(viewSelect, { target: { value: 'NEWS' } });
        fireEvent.change(viewSelect, { target: { value: 'ALL' } });
      }
      fireEvent.click(screen.getByRole('button', { name: /Terminal Actions/i }));
      // Journal search + view toggle + CSV export
      const searchInput = screen.getByPlaceholderText(/Search notes, tags, POI, lessons/i);
      fireEvent.change(searchInput, { target: { value: 'Order Block' } });
      fireEvent.change(searchInput, { target: { value: '' } });
      fireEvent.click(screen.getByTitle(/Visual Cards View/i));
      fireEvent.click(screen.getByTitle(/Table View/i));
      fireEvent.click(screen.getByRole('button', { name: /Export CSV/i }));

      // Open Create Trade modal and submit valid trade
      actSafe(() => {
        ctxRef.openCreateTradeModal();
      });
      await waitFor(() => expect(screen.getByRole('dialog', { name: /Log New ODIN Trade/i })).toBeDefined());
      fireEvent.click(screen.getByRole('button', { name: /Save & Sync Trade/i }));
      unmountViews();

      // 5. NewsAndAiFeedView streaming public news wire + search/impact filter + chart jump
      const { unmount: unmountNews } = render(
        <TradingProvider>
          <NewsAndAiFeedView />
        </TradingProvider>
      );
      await waitFor(() => expect(screen.getByText(/US CPI Core Prints Hot Above Consensus/i)).toBeDefined());
      expect(screen.getByText(/Bank of England Holds Rate Outlook Steady/i)).toBeDefined();
      fireEvent.click(screen.getByRole('button', { name: 'High Impact' }));
      expect(screen.queryByText(/Bank of England Holds Rate Outlook Steady/i)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'All Impact' }));
      const wireSearch = screen.getByPlaceholderText(/Search headlines, central banks, or publishers/i);
      fireEvent.change(wireSearch, { target: { value: 'CPI' } });
      expect(screen.getByText(/US CPI Core Prints Hot Above Consensus/i)).toBeDefined();
      fireEvent.click(screen.getByTitle('Open XAU/USD on Charts'));
      unmountNews();

      rafSpy.mockRestore();
      cancelRafSpy.mockRestore();
    });

    it('exercises RiskRulesHub calculator & audit, TradeModal edit & gate override, JournalView auto-log, and SettingsPanel connection tests', async () => {
      installMemoryIndexedDB();
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('/api/ai/chat')) {
            return new Response(JSON.stringify({ reply: 'Pong from ODIN BYO Key' }), { status: 200 });
          }
          if (url.includes('/api/market/quotes')) {
            return new Response(JSON.stringify({ quotes: [{ symbol: 'EUR/USD', price: 1.0865 }] }), { status: 200 });
          }
          if (url.includes('/api/news/calendar')) {
            return new Response(JSON.stringify({ configured: true, events: [{ title: 'CPI', currency: 'USD' }] }), { status: 200 });
          }
          return new Response(JSON.stringify({ configured: false, events: [], quotes: [], candles: [] }), { status: 200 });
        })
      );

      let ctxRef!: ReturnType<typeof useTrading>;
      const GrabCtx: React.FC = () => {
        ctxRef = useTrading();
        return null;
      };

      const { unmount } = render(
        <TradingProvider>
          <GrabCtx />
          <Header />
          <RiskRulesHub />
          <JournalView />
          <TradeModal />
          <SettingsPanel mode="page" />
          <StrategyBuilderModal />
        </TradingProvider>
      );

      // 0. Header Nav toggle & Customize Account modal
      const navToggle = screen.getByRole('button', { name: /Expand all navigation pages/i });
      fireEvent.click(navToggle);
      fireEvent.click(screen.getByRole('button', { name: /Collapse navigation menu/i }));
      fireEvent.click(screen.getByRole('button', { name: /Customize Account Parameters/i }));

      // 1. RiskRulesHub audit download + pair switchers
      fireEvent.click(screen.getByRole('button', { name: /Audit System & Download Report/i }));
      await waitFor(() => expect(screen.getByText(/System Audit complete/i)).toBeDefined());
      const assetSelect = screen.getAllByRole('combobox').find((el) =>
        Array.from(el.querySelectorAll('option')).some((o) => o.value === 'XAU/USD')
      );
      if (assetSelect) {
        fireEvent.change(assetSelect, { target: { value: 'XAU/USD' } });
        fireEvent.change(assetSelect, { target: { value: 'XAG/USD' } });
        fireEvent.change(assetSelect, { target: { value: 'USD/JPY' } });
        fireEvent.change(assetSelect, { target: { value: 'EUR/USD' } });
      }

      // 2. Load sample trades & test JournalView +TP
      actSafe(() => {
        ctxRef.loadSampleTrades();
      });
      await waitFor(() => expect(ctxRef.trades.length).toBeGreaterThan(0));
      const tpBtn = screen.queryAllByRole('button', { name: /\+TP/i })[0];
      if (tpBtn) fireEvent.click(tpBtn);

      // 3. TradeModal Edit flow + Gate Override flow (scoped strictly inside TradeModal dialog)
      actSafe(() => {
        ctxRef.openEditTradeModal(ctxRef.trades[0]);
      });
      await waitFor(() => expect(screen.getByRole('button', { name: /Update Trade Setup/i })).toBeDefined());
      fireEvent.click(screen.getByRole('button', { name: /Update Trade Setup/i }));

      actSafe(() => {
        ctxRef.openCreateTradeModal();
      });
      const tradeDialog = await waitFor(() => screen.getByRole('dialog', { name: /Log New ODIN Trade/i }));
      const modalNumberInputs = Array.from(tradeDialog.querySelectorAll('input[type="number"]')) as HTMLInputElement[];
      if (modalNumberInputs[2]) {
        fireEvent.change(modalNumberInputs[2], { target: { value: '1.08520' } });
      }
      fireEvent.click(screen.getByRole('button', { name: /Save & Sync Trade/i }));
      await waitFor(() => expect(tradeDialog.querySelector('[role="alert"]')).toBeTruthy());
      const overrideInput = screen.getByPlaceholderText(/Enter mandatory non-empty reason/i);
      fireEvent.change(overrideInput, { target: { value: 'Confirmed HTF sweep test' } });
      fireEvent.click(screen.getByRole('button', { name: /Override & Save Trade/i }));

      // 4. SettingsPanel Integrations & Secrets + Save Profile
      fireEvent.click(screen.getByRole('button', { name: /Integrations & Secrets/i }));
      const testButtons = screen.getAllByRole('button', { name: /Test/i });
      for (const b of testButtons.slice(0, 3)) {
        fireEvent.click(b);
      }
      fireEvent.submit(screen.getByRole('button', { name: /Integrations & Secrets/i }).closest('form')!);

      // 5. StrategyBuilderModal open & New Strategy button
      actSafe(() => {
        ctxRef.openStrategyBuilder();
      });
      await waitFor(() => expect(screen.getByRole('button', { name: /\+ New Strategy/i })).toBeDefined());
      fireEvent.click(screen.getByRole('button', { name: /\+ New Strategy/i }));

      unmount();

      // 6. PairManager standalone tabs + archive
      const { unmount: unmountPair } = render(
        <TradingProvider>
          <PairManager onClose={vi.fn()} />
        </TradingProvider>
      );
      const archiveBtns = screen.queryAllByRole('button', { name: /Archive /i });
      if (archiveBtns[0]) fireEvent.click(archiveBtns[0]);
      fireEvent.click(screen.getByRole('button', { name: /Archived Pairs/i }));
      unmountPair();
    }, 15000);

    it('exercises UltimateChartCanvas Bar Replay & indicator editor, AlertCenter live alerts/webhooks & CashFlowModal', async () => {
      installMemoryIndexedDB();
      if (!URL.createObjectURL) {
        (URL as any).createObjectURL = vi.fn(() => 'blob:mock-csv');
        (URL as any).revokeObjectURL = vi.fn();
      } else {
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-csv');
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      }
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('/api/market/quotes')) {
            return new Response(JSON.stringify({ configured: true, quotes: [{ symbol: 'EUR/USD', price: 1.095 }] }), { status: 200 });
          }
          if (url.includes('/api/alerts/evaluate')) {
            return new Response(JSON.stringify({ alerts: [], logs: [], triggeredCount: 1 }), { status: 200 });
          }
          if (url.includes('/api/alerts/webhook-test')) {
            return new Response(
              JSON.stringify({
                ok: true,
                log: { id: 'l1', timestamp: Date.now(), webhookUrl: 'https://hooks.example.com', status: 'SUCCESS', statusCode: 200 },
              }),
              { status: 200 }
            );
          }
          return new Response(JSON.stringify({ configured: false, events: [], quotes: [], candles: [] }), { status: 200 });
        })
      );

      let ctxRef!: ReturnType<typeof useTrading>;
      const GrabCtx: React.FC = () => {
        ctxRef = useTrading();
        return null;
      };
      const onUpdateIndicators = vi.fn();
      const chartBars = makeRichCandles(40).map((c, idx) => ({
        ...c,
        formattedTime: `10/15 0${idx % 10}:00`,
      }));

      const { unmount } = render(
        <TradingProvider>
          <GrabCtx />
          <UltimateChartCanvas
            id="pane-replay"
            pair="EUR/USD"
            timeframe="15m"
            candles={chartBars as any}
            indicators={[
              { id: 'ind-ema', type: 'EMA', name: 'EMA 20', category: 'Trend', color: '#f59e0b', visible: true, isSubPane: false, params: { period: 20 } },
            ]}
            onUpdateIndicators={onUpdateIndicators}
            onOpenCatalog={vi.fn()}
            onOpenAlerts={vi.fn()}
            isMaximized={false}
            onToggleMaximize={vi.fn()}
          />
          <AlertAndWebhookCenter
            isOpen={true}
            onClose={vi.fn()}
            currentSymbol="EUR/USD"
            currentPrice={1.085}
            livePriceFeedAvailable={true}
          />
          <CashFlowModal />
        </TradingProvider>
      );

      // 1. UltimateChartCanvas Bar Replay, CSV export & indicator editor modal
      fireEvent.click(screen.getByTitle(/Bar Replay Mode/i));
      fireEvent.click(screen.getByRole('button', { name: /^Play$/i }));
      fireEvent.click(screen.getByTitle(/Download Candle Dataset as CSV/i));
      fireEvent.click(screen.getByText(/EMA 20/i));
      const periodInput = document.querySelector('input[type="number"]') as HTMLInputElement | null;
      if (periodInput) fireEvent.change(periodInput, { target: { value: '50' } });
      fireEvent.click(screen.getByRole('button', { name: /^Remove$/i }));
      expect(onUpdateIndicators).toHaveBeenCalled();

      // 2. AlertAndWebhookCenter create alert, bulk alert, evaluate & webhook test
      const dialog = screen.getAllByRole('dialog')[0];
      const alertPriceInput = dialog.querySelector('input[type="number"]') as HTMLInputElement | null;
      if (alertPriceInput) fireEvent.change(alertPriceInput, { target: { value: '1.09200' } });
      fireEvent.submit(dialog.querySelector('form')!);
      fireEvent.click(screen.getByRole('button', { name: /Watchlist Bulk Alert All/i }));
      await waitFor(() => expect(screen.getByRole('button', { name: /Evaluate Alerts Now/i })).toBeDefined());
      fireEvent.click(screen.getByRole('button', { name: /Evaluate Alerts Now/i }));

      // 3. CashFlowModal deposit submission
      actSafe(() => {
        ctxRef.openCashFlowModal();
      });
      await waitFor(() => expect(screen.getAllByRole('dialog').length).toBeGreaterThanOrEqual(2));

      unmount();
    });

    it('exercises IndicatorCatalogModal search/categories/selection and StrategyDefinitionEditor presets & condition controls', () => {
      const onAddIndicator = vi.fn();
      const onCloseCatalog = vi.fn();
      const onStrategyChange = vi.fn();

      const { unmount } = render(
        <div>
          <IndicatorCatalogModal
            isOpen={true}
            onClose={onCloseCatalog}
            activeIndicators={[]}
            onAddIndicator={onAddIndicator}
          />
          <StrategyDefinitionEditor
            strategy={DEFAULT_LONDON_SWEEP_STRATEGY}
            timeframe="5m"
            hasNewsEvents={true}
            onChange={onStrategyChange}
          />
        </div>
      );

      // 1. IndicatorCatalogModal search + category filter + add indicator
      const searchBox = screen.getByPlaceholderText(/Search/i);
      fireEvent.change(searchBox, { target: { value: 'RSI' } });
      fireEvent.change(searchBox, { target: { value: '' } });
      const momentumBtn = screen.queryByRole('button', { name: /^Momentum$/i });
      if (momentumBtn) fireEvent.click(momentumBtn);
      const allBtn = screen.queryByRole('button', { name: /^ALL$/i });
      if (allBtn) fireEvent.click(allBtn);
      const addIndBtns = screen.getAllByRole('button', { name: /^Add$/i });
      fireEvent.click(addIndBtns[0]);
      fireEvent.click(screen.getByRole('button', { name: /^Done$/i }));
      expect(onAddIndicator).toHaveBeenCalled();
      expect(onCloseCatalog).toHaveBeenCalled();

      // 2. StrategyDefinitionEditor preset switcher + inputs + add buttons
      const selects = Array.from(document.querySelectorAll('select')) as HTMLSelectElement[];
      if (selects[0] && selects[0].options.length > 1) {
        fireEvent.change(selects[0], { target: { value: selects[0].options[1].value } });
      }
      const addButtons = screen.getAllByRole('button', { name: /\+ Add|Add /i });
      for (const btn of addButtons.slice(0, 4)) {
        fireEvent.click(btn);
      }
      expect(onStrategyChange).toHaveBeenCalled();

      unmount();
    });

    it('exercises TradingViewWidget toolbar (pair/TF/Confluence/Fullscreen) and populated JournalView Visual Cards + Delete Confirm', async () => {
      installMemoryIndexedDB();
      let ctxRef!: ReturnType<typeof useTrading>;
      const GrabCtx: React.FC = () => {
        ctxRef = useTrading();
        return null;
      };

      const { unmount } = render(
        <TradingProvider>
          <GrabCtx />
          <TradingViewWidget showQuickLog={true} />
          <JournalView />
        </TradingProvider>
      );

      // 1. TradingViewWidget interactions
      fireEvent.click(screen.getByTitle(/Toggle POI & Rule Confluence Quick Card/i));
      fireEvent.click(screen.getByTitle('1h (MTF POI)'));
      fireEvent.click(screen.getByRole('button', { name: /Log Setup/i }));
      fireEvent.click(screen.getByRole('button', { name: /^Fullscreen$/i }));
      fireEvent.click(screen.getByTitle(/Exit Fullscreen/i));
      fireEvent.click(screen.getByRole('button', { name: /^XAU\/USD/i }));

      // 2. JournalView Table Delete Confirm + Visual Cards view
      actSafe(() => {
        ctxRef.loadSampleTrades();
      });
      await waitFor(() => expect(screen.getAllByTitle(/Delete Trade/i).length).toBeGreaterThan(0));
      fireEvent.click(screen.getAllByTitle(/Delete Trade/i)[0]);
      const confirmDialog = await screen.findByRole('dialog');
      const confirmBtns = confirmDialog.querySelectorAll('button');
      const delActionBtn = Array.from(confirmBtns).find((b) => /Delete/i.test(b.textContent || ''));
      if (delActionBtn) fireEvent.click(delActionBtn);
      fireEvent.click(screen.getByTitle(/Visual Cards View/i));
      fireEvent.click(screen.getByTitle(/Table View/i));

      unmount();
    });

    it('exercises TradingContext cash/account/strategy/pair actions, DashboardView manual event/actions, and JournalView filters/edit', async () => {
      installMemoryIndexedDB();
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 }))
      );

      let ctxRef!: ReturnType<typeof useTrading>;
      const GrabCtx: React.FC = () => {
        ctxRef = useTrading();
        return null;
      };

      const { unmount } = render(
        <TradingProvider>
          <GrabCtx />
          <DashboardView />
          <JournalView />
          <TradeModal />
        </TradingProvider>
      );

      actSafe(() => {
        ctxRef.loadSampleTrades();
        ctxRef.depositCash(1000, 'Funding');
        ctxRef.withdrawCash(200, 'Fee');
        const createdAcc = ctxRef.createAccount({
          name: 'Eval Acc 2',
          type: 'DEMO',
          initialBalance: 25000,
          currentBalance: 25000,
          currency: 'USD',
        });
        ctxRef.updateAccount(createdAcc.id, { name: 'Eval Acc 2 Updated' });
        ctxRef.switchAccount(createdAcc.id);
        const createdStrat = ctxRef.createStrategy({
          name: 'Test Playbook',
          category: 'ICT / SMC',
          description: 'Integration check',
          preferredTimeframes: ['5m', '1h'],
          minTargetRR: 2,
          rules: [
            { id: 'r1', label: 'HTF Sweep', isRequired: true },
            { id: 'r2', label: 'FVG Displacement', isRequired: true },
          ],
        });
        ctxRef.deleteStrategy(createdStrat.id);
        ctxRef.addCustomPair('EUR/CHF');
        ctxRef.removeCustomPair('EUR/CHF');
        const ev = ctxRef.addManualNewsEvent({
          date: '2026-10-15',
          timeUTC: '12:30',
          currency: 'USD',
          title: 'Manual CPI Event',
          impact: 'HIGH',
          isMajor: false,
        });
        ctxRef.removeManualNewsEvent(ev.id);
      });

      const openTrade = ctxRef.trades.find((t) => t.status === 'OPEN') || ctxRef.trades[0];
      if (openTrade) {
        actSafe(() => {
          ctxRef.autoLogTradeOutcome(openTrade.id, 'LOSS');
        });
      }

      // DashboardView Add Event form + view mode + Terminal Actions dropdown
      fireEvent.click(screen.getByRole('button', { name: /Add Event/i }));
      fireEvent.change(screen.getByLabelText(/Event title/i), { target: { value: 'FOMC Minutes' } });
      fireEvent.click(screen.getByRole('button', { name: /Save Event/i }));
      await waitFor(() => expect(screen.getByText(/FOMC Minutes/i)).toBeDefined());

      fireEvent.click(screen.getByRole('button', { name: /Terminal Actions/i }));
      fireEvent.click(screen.getByRole('button', { name: /Open TradingView Workspace/i }));
      fireEvent.click(screen.getByRole('button', { name: /Terminal Actions/i }));
      fireEvent.click(screen.getByRole('button', { name: /Deposit \/ Withdraw Capital/i }));

      // JournalView filters and Edit Trade button
      const journalSelects = Array.from(document.querySelectorAll('select')) as HTMLSelectElement[];
      for (const sel of journalSelects) {
        if (Array.from(sel.options).some((o) => o.value === 'WIN')) {
          fireEvent.change(sel, { target: { value: 'WIN' } });
          fireEvent.change(sel, { target: { value: 'ALL' } });
        } else if (Array.from(sel.options).some((o) => o.value === 'LIVE')) {
          fireEvent.change(sel, { target: { value: 'LIVE' } });
          fireEvent.change(sel, { target: { value: 'BACKTEST' } });
          fireEvent.change(sel, { target: { value: 'ALL' } });
        }
      }
      const editButtons = screen.queryAllByTitle('Edit Trade');
      if (editButtons[0]) {
        fireEvent.click(editButtons[0]);
      }

      unmount();
    });

    it('exercises simplified BacktestingView Pair, Timeframe, Time Range, Entry/Exit Criteria, and R:R controls', async () => {
      installMemoryIndexedDB();
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 }))
      );

      const { unmount } = render(
        <TradingProvider>
          <BacktestingView />
        </TradingProvider>
      );

      // Pair & Timeframe
      fireEvent.change(screen.getByLabelText(/Currency Pair/i), { target: { value: 'GBP/USD' } });
      fireEvent.click(screen.getByRole('button', { name: '15m' }));

      // Time Range
      const rangeSelect = screen.getByLabelText(/Time Range/i);
      fireEvent.change(rangeSelect, { target: { value: 'CUSTOM' } });
      expect(screen.getByLabelText(/Start Date \(UTC\)/i)).toBeDefined();
      fireEvent.change(rangeSelect, { target: { value: 'ALL' } });

      // Entry Criteria (direction, signal types, order type, confirmation)
      fireEvent.click(screen.getByRole('button', { name: 'Long' }));
      fireEvent.click(screen.getByRole('button', { name: 'Both' }));
      const signalSelect = screen.getByLabelText(/Primary Signal/i);
      fireEvent.change(signalSelect, { target: { value: 'liquiditySweep' } });
      fireEvent.change(signalSelect, { target: { value: 'marketStructureShift' } });
      fireEvent.change(signalSelect, { target: { value: 'orderBlock' } });
      fireEvent.change(signalSelect, { target: { value: 'indicator' } });
      fireEvent.change(signalSelect, { target: { value: 'fairValueGap' } });
      fireEvent.click(screen.getByLabelText(/Require 2nd Confluence Filter/i));

      // Exit Criteria & R:R
      fireEvent.click(screen.getByRole('button', { name: '1:3' }));
      fireEvent.change(screen.getByLabelText(/Stop Loss Exit/i), { target: { value: 'pips' } });
      fireEvent.change(screen.getByLabelText(/Take Profit Exit/i), { target: { value: 'pips' } });
      fireEvent.change(screen.getByLabelText(/Take Profit Exit/i), { target: { value: 'rMultiple' } });

      unmount();
    });

    it('exercises AccountCustomizerModal prop mode submit, CashFlowModal deposit/withdrawal/Escape, and AddPairModal/ScreenshotModal', async () => {
      installMemoryIndexedDB();
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 }))
      );

      let ctxRef!: ReturnType<typeof useTrading>;
      const GrabCtx: React.FC = () => {
        ctxRef = useTrading();
        return null;
      };
      const onCloseCustomizer = vi.fn();

      const { unmount } = render(
        <TradingProvider>
          <GrabCtx />
          <AccountCustomizerModal isOpen={true} onClose={onCloseCustomizer} />
          <CashFlowModal />
          <AddPairModal />
          <ScreenshotModal />
        </TradingProvider>
      );

      // 1. AccountCustomizerModal switch to PROP_FIRM and submit
      const customizerDialog = screen.getByRole('dialog', { name: /Account Details and Parameters/i });
      const modeSelect = customizerDialog.querySelector('select') as HTMLSelectElement;
      fireEvent.change(modeSelect, { target: { value: 'PROP_FIRM' } });
      fireEvent.click(screen.getByRole('button', { name: /Save Account Settings/i }));

      // 2. CashFlowModal deposit + withdrawal preset + submit + Escape
      actSafe(() => {
        ctxRef.openCashFlowModal();
      });
      await waitFor(() => expect(screen.getByRole('dialog', { name: /Cash Flow Management/i })).toBeDefined());
      fireEvent.click(screen.getByRole('button', { name: /\+\$1k/i }));
      fireEvent.click(screen.getByRole('button', { name: /Withdrawal/i }));
      fireEvent.click(screen.getByRole('button', { name: /Capital Deposit/i }));
      fireEvent.click(screen.getByRole('button', { name: /Confirm Capital Deposit/i }));
      await waitFor(() => expect(screen.getByText(/Successfully deposited/i)).toBeDefined());

      // 3. AddPairModal + ScreenshotModal open and Escape
      actSafe(() => {
        ctxRef.openAddPairModal();
        ctxRef.openScreenshotModal({ id: 'ss1', url: 'https://example.com/chart.png', label: 'LTF Entry / MSS (1m/5m)' });
      });
      await waitFor(() => expect(screen.getByRole('dialog', { name: /Watchlist Currency Pair Manager/i })).toBeDefined());
      fireEvent.keyDown(window, { key: 'Escape' });

      unmount();
    });

    it('supports skipped API keys in NewsAndAiFeedView (streams public RSS wire cleanly without AI keys) and BacktestingView (offline Sample CSV run + RSI strict validation)', async () => {
      installMemoryIndexedDB();
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('/api/news/wire')) {
            return new Response(
              JSON.stringify({
                success: true,
                isLiveStream: true,
                items: [
                  {
                    id: 'wire-nokey-1',
                    title: 'Gold Holds Key Liquidity Zone Ahead of FOMC',
                    summary: 'Public macro headline streamed without API keys.',
                    publisher: 'BBC Business Macro',
                    url: 'https://example.com/gold-fomc',
                    publishedAt: new Date().toISOString(),
                    impact: 'HIGH',
                    affectedAssets: ['XAU/USD'],
                  },
                ],
                updatedAt: new Date().toISOString(),
              }),
              { status: 200 }
            );
          }
          if (url.includes('/api/market/candles')) {
            return new Response(
              JSON.stringify({ error: 'Market data provider key required. Plug key in Settings.' }),
              { status: 501 }
            );
          }
          return new Response(JSON.stringify({ configured: false, events: [] }), { status: 200 });
        })
      );

      // 1. NewsAndAiFeedView with skipped API keys still streams public wire cleanly
      const { unmount: unmountNews } = render(
        <TradingProvider>
          <NewsAndAiFeedView />
        </TradingProvider>
      );
      await waitFor(() => {
        expect(screen.getByText(/Gold Holds Key Liquidity Zone Ahead of FOMC/i)).toBeDefined();
      });
      expect(screen.getByText(/Public Financial Stream/i)).toBeDefined();
      unmountNews();

      // 2. StrategyDefinitionEditor RSI indicator emits '<' (valid strict strategy operator, never 'lt')
      let latestStrategy: StrategyDefinition = structuredClone(DEFAULT_LONDON_SWEEP_STRATEGY);
      const RsiHarness: React.FC = () => {
        const [strat, setStrat] = React.useState<StrategyDefinition>(DEFAULT_LONDON_SWEEP_STRATEGY);
        latestStrategy = strat;
        return (
          <StrategyDefinitionEditor
            strategy={strat}
            timeframe={strat.timeframes.execution}
            hasNewsEvents={false}
            onChange={setStrat}
          />
        );
      };
      const { unmount: unmountEditor } = render(<RsiHarness />);
      const ruleTypeSelect = screen.getByLabelText(/Entry rule 1 type/i) as HTMLSelectElement;
      fireEvent.change(ruleTypeSelect, { target: { value: 'indicator' } });
      await waitFor(() => {
        expect((latestStrategy.entry.allOf[0] as any).condition).toBe('<');
        const check = validateStrictStrategy(latestStrategy, { dataTimeframe: '5m', hasNewsEvents: false, allowDisabledNewsFilter: true });
        expect(check.valid).toBe(true);
      });
      unmountEditor();

      // 3. BacktestingView skipped API key -> Load Sample Data & Run deterministic backtest cleanly
      const { unmount: unmountBt } = render(
        <TradingProvider>
          <BacktestingView />
        </TradingProvider>
      );

      fireEvent.click(screen.getByRole('button', { name: /Load Sample Data & Run/i }));

      await waitFor(
        () => {
          expect(screen.getByText(/Simulation finished:/i)).toBeDefined();
        },
        { timeout: 6000 }
      );
      expect(screen.getByText(/Equity Curve/i)).toBeDefined();
      unmountBt();
    });
  });
});

function actSafe(fn: () => void) {
  fn();
}
