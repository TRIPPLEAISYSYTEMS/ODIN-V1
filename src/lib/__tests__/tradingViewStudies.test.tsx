// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  buildScoutTradingViewStudies,
  buildTradingViewChartUrl,
  buildTradingViewStudyOverrides,
  buildTradingViewWidgetStudies,
  FAVORITE_INDICATORS_STORAGE_KEY,
  mapCatalogFavoritesToTradingViewStudies,
  MAX_TRADINGVIEW_STUDIES,
  resolveTradingViewStudyKeys,
  sanitizeTradingViewStudies,
} from '../charting/tradingViewStudies';
import {
  generateOdinLiveSmcPineScript,
  generateScoutSetupPineScript,
} from '../charting/pineScriptGenerator';
import {
  applyScoutMarkupsToChartingLibrary,
  hasChartingLibraryDrawingApi,
} from '../charting/tradingViewLibraryAdapter';
import type { ScoutChartFocus } from '../../types/scout';
import { dbRecordToSettings, settingsToDbRecord } from '../tradeMappers';
import { DEFAULT_USER_SETTINGS, type UserSettings } from '../../types/trade';

let mockedSettings: UserSettings = { ...DEFAULT_USER_SETTINGS };
const mockedUpdateSettings = vi.fn((patch: Partial<UserSettings>) => {
  mockedSettings = { ...mockedSettings, ...patch };
});

vi.mock('../../context/TradingContext', () => ({
  useTrading: () => ({
    selectedPair: 'EUR/USD',
    setSelectedPair: vi.fn(),
    availablePairs: ['EUR/USD', 'GBP/USD'],
    openAddPairModal: vi.fn(),
    openCreateTradeModal: vi.fn(),
    settings: mockedSettings,
    updateSettings: mockedUpdateSettings,
    scoutChartFocus: null,
    clearScoutChartFocus: vi.fn(),
    setActiveTab: vi.fn(),
  }),
}));

import { ConsentProvider } from '../../context/ConsentContext';
import { TradingViewWidget } from '../../components/TradingViewWidget';
import { TradingViewPane } from '../../components/TradingViewPane';

describe('TradingView preferred built-in indicators', () => {
  let widgetConfigs: Array<Record<string, unknown>> = [];

  beforeEach(() => {
    cleanup();
    localStorage.clear();
    mockedSettings = { ...DEFAULT_USER_SETTINGS };
    mockedUpdateSettings.mockClear();
    widgetConfigs = [];
    window.TradingView = {
      widget: function MockTvWidget(cfg: Record<string, unknown>) {
        widgetConfigs.push(cfg);
      } as unknown as new (config: Record<string, unknown>) => unknown,
    };
  });

  afterEach(() => {
    cleanup();
    delete window.TradingView;
  });

  it('sanitizes, deduplicates, caps, and preserves empty tradingViewStudies arrays', () => {
    expect(sanitizeTradingViewStudies(undefined)).toBeUndefined();
    expect(sanitizeTradingViewStudies([])).toEqual([]);
    expect(sanitizeTradingViewStudies(['ema_20', 'invalid', 'ema_20', 'rsi', 123])).toEqual([
      'ema_20',
      'rsi',
    ]);
    const tooMany = [
      'volume', 'ema_9', 'ema_20', 'ema_50', 'ema_200', 'sma_20', 'sma_50', 'sma_200',
      'vwap', 'ichimoku', 'pivots', 'psar', 'bb', 'atr', 'rsi',
    ];
    expect(sanitizeTradingViewStudies(tooMany)).toHaveLength(MAX_TRADINGVIEW_STUDIES);
  });

  it('maps compatible catalog favorites to TradingView studies and flags local-only SMC/profile overlays', () => {
    const mapped = mapCatalogFavoritesToTradingViewStudies([
      'EMA',
      'RSI',
      'VWAP',
      'MFI',
      'VOLUME_PROFILE',
      'SMC_FVG',
    ]);
    expect(mapped.studyKeys).toEqual(['ema_20', 'rsi', 'vwap', 'mfi']);
    expect(mapped.unsupportedFavorites).toEqual(['Volume Profile', 'SMC FVG']);
  });

  it('resolves explicit settings ahead of saved catalog favorites and builds parameterized TradingView payloads', () => {
    localStorage.setItem(FAVORITE_INDICATORS_STORAGE_KEY, JSON.stringify(['EMA', 'RSI', 'SMC_OB']));
    expect(resolveTradingViewStudyKeys({})).toEqual(['volume', 'ema_20', 'rsi']);
    expect(resolveTradingViewStudyKeys({ tradingViewStudies: [] })).toEqual([]);
    expect(resolveTradingViewStudyKeys({ tradingViewStudies: ['ema_50', 'macd', 'mfi'] })).toEqual([
      'ema_50',
      'macd',
      'mfi',
    ]);

    expect(buildTradingViewWidgetStudies(['volume', 'ema_20', 'rsi', 'mfi'])).toEqual([
      'Volume@tv-basicstudies',
      { id: 'MAExp@tv-basicstudies', inputs: { length: 20 } },
      'RSI@tv-basicstudies',
      'MF@tv-basicstudies',
    ]);
  });

  it('round-trips tradingViewStudies cleanly through Supabase settings mappers', () => {
    const dbRow = settingsToDbRecord(
      { ...DEFAULT_USER_SETTINGS, tradingViewStudies: ['volume', 'ema_20', 'vwap', 'invalid'] },
      'user-123'
    );
    expect(dbRow.preferences_meta.tradingViewStudies).toEqual(['volume', 'ema_20', 'vwap']);

    const hydrated = dbRecordToSettings(dbRow);
    expect(hydrated.tradingViewStudies).toEqual(['volume', 'ema_20', 'vwap']);
  });

  it('passes preferred studies and persists TradingView settings inside TradingViewWidget and TradingViewPane', async () => {
    mockedSettings = {
      ...DEFAULT_USER_SETTINGS,
      tradingViewStudies: ['volume', 'ema_20', 'rsi'],
    };

    render(
      <ConsentProvider>
        <TradingViewWidget />
        <TradingViewPane paneId="grid-1" pair="EUR/USD" timeframe="15m" />
      </ConsentProvider>
    );

    const enableButtons = screen.queryAllByRole('button', { name: /Enable TradingView/i });
    if (enableButtons[0]) {
      fireEvent.click(enableButtons[0]);
    }

    await waitFor(() => {
      expect(widgetConfigs.length).toBeGreaterThanOrEqual(2);
    });

    for (const cfg of widgetConfigs) {
      expect(cfg.studies).toEqual([
        'Volume@tv-basicstudies',
        { id: 'MAExp@tv-basicstudies', inputs: { length: 20 } },
        'RSI@tv-basicstudies',
      ]);
      expect(cfg.disabled_features).toBeUndefined();
      expect(cfg.enabled_features).toContain('study_templates');
    }
  });

  it('allows toggling preferred indicators and syncing catalog favorites from the TradingView toolbar', () => {
    localStorage.setItem(FAVORITE_INDICATORS_STORAGE_KEY, JSON.stringify(['EMA', 'MACD', 'SMC_FVG']));
    mockedSettings = { ...DEFAULT_USER_SETTINGS, tradingViewStudies: ['volume'] };

    render(
      <ConsentProvider>
        <TradingViewWidget />
      </ConsentProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /TV Indicators/i }));
    expect(screen.getByTestId('tv-indicators-popover')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'EMA 50' }));
    expect(mockedUpdateSettings).toHaveBeenCalledWith({
      tradingViewStudies: ['volume', 'ema_50'],
    });

    fireEvent.click(screen.getByRole('button', { name: /Sync Catalog Favorites/i }));
    expect(mockedUpdateSettings).toHaveBeenLastCalledWith({
      tradingViewStudies: ['volume', 'ema_20', 'macd'],
    });
    expect(screen.getByRole('status').textContent).toMatch(/SMC FVG/i);
  });

  it('does not auto-inject preset studies and only layers explicit strategy indicators onto Scout charts', () => {
    const focus: ScoutChartFocus = {
      alertId: 'a-1',
      pair: 'EUR/USD',
      timeframe: '15m',
      htfTimeframe: '4h',
      direction: 'BULLISH',
      primaryLabel: 'Bullish Pivot OB + Liquidity Sweep',
      windowStartTs: Date.UTC(2026, 11, 1, 8, 0),
      windowEndTs: Date.UTC(2026, 11, 1, 18, 0),
      entryZone: 'DISCOUNT',
      swingHigh: { type: 'HIGH', price: 1.092, timestamp: Date.UTC(2026, 11, 1, 10, 0) },
      swingLow: { type: 'LOW', price: 1.080, timestamp: Date.UTC(2026, 11, 1, 15, 0) },
      overlays: [
        { kind: 'zone', id: 'ob-1', label: 'Bullish OB', color: '#0ea5e9', top: 1.083, bottom: 1.081, startTs: Date.UTC(2026, 11, 1, 14, 0), endTs: Date.UTC(2026, 11, 1, 18, 0), category: 'OB' },
        { kind: 'line', id: 'liq-1', label: 'BSL', color: '#2dd4bf', price: 1.092, category: 'LIQUIDITY' },
        { kind: 'line', id: 'ov-sl', label: 'SL', color: '#f43f5e', price: 1.079, category: 'PLAN' },
      ],
      createdAt: Date.UTC(2026, 11, 1, 18, 0),
    };

    const withoutSelection = buildScoutTradingViewStudies(focus, ['volume'], true);
    expect(withoutSelection.studyKeys).toEqual(['volume']);
    expect(withoutSelection.autoAddedKeys).toEqual([]);
    expect(withoutSelection.nonNativeKeys).toEqual([]);

    const withExplicit = buildScoutTradingViewStudies(focus, ['volume'], true, ['ema_20', 'rsi']);
    expect(withExplicit.studyKeys).toEqual(['volume', 'ema_20', 'rsi']);
    expect(withExplicit.autoAddedKeys).toEqual(['ema_20', 'rsi']);

    const manualOnly = buildScoutTradingViewStudies(focus, ['volume'], false, ['ema_20', 'rsi']);
    expect(manualOnly.studyKeys).toEqual(['volume']);
    expect(manualOnly.autoAddedKeys).toEqual([]);

    expect(buildTradingViewStudyOverrides()['vwap.vwap.color']).toBe('#a855f7');
    expect(buildTradingViewChartUrl('FX:EURUSD', '15')).toBe(
      'https://www.tradingview.com/chart/?symbol=FX%3AEURUSD&interval=15'
    );
  });

  it('generates valid Pine Script v5 for both exact Scout setups and live auto-SMC suite', () => {
    const focus: ScoutChartFocus = {
      alertId: 'a-2',
      pair: 'GBP/USD',
      timeframe: '15m',
      htfTimeframe: '4h',
      direction: 'BEARISH',
      primaryLabel: 'Bearish "OB" + FVG',
      windowStartTs: Date.UTC(2026, 11, 2, 8, 0),
      windowEndTs: Date.UTC(2026, 11, 2, 18, 0),
      entryZone: 'PREMIUM',
      htfSwingHigh: { type: 'HIGH', price: 1.275, timestamp: Date.UTC(2026, 11, 2, 9, 0) },
      htfSwingLow: { type: 'LOW', price: 1.265, timestamp: Date.UTC(2026, 11, 2, 16, 0) },
      overlays: [
        { kind: 'zone', id: 'z1', label: 'Bearish FVG', color: '#e879f9', top: 1.273, bottom: 1.271, startTs: Date.UTC(2026, 11, 2, 12, 0), endTs: Date.UTC(2026, 11, 2, 18, 0), category: 'FVG' },
        { kind: 'line', id: 'l1', label: 'Bearish BOS', color: '#f43f5e', price: 1.268, dashed: true, category: 'BOS' },
        { kind: 'line', id: 'ov-entry', label: 'Entry', color: '#f59e0b', price: 1.272, category: 'PLAN' },
        { kind: 'marker', id: 'm1', label: 'LH', color: '#f43f5e', price: 1.274, timestamp: Date.UTC(2026, 11, 2, 11, 0), position: 'above', category: 'SWING' },
      ],
      createdAt: Date.UTC(2026, 11, 2, 18, 0),
    };

    const setupScript = generateScoutSetupPineScript(focus, { decimals: 5 });
    expect(setupScript).toContain('//@version=5');
    expect(setupScript).toContain('xloc=xloc.bar_time');
    expect(setupScript).toContain('line.style_dashed');
    expect(setupScript).toContain('0.5 (1.27000)');
    expect(setupScript).toContain('#22c55e');
    expect(setupScript).toContain('#94a3b8');
    expect(setupScript).toContain('Bearish \\"OB\\" + FVG');
    expect(setupScript).not.toContain('NaN');
    expect(setupScript).not.toContain('undefined');

    const liveScript = generateOdinLiveSmcPineScript();
    expect(liveScript).toContain('//@version=5');
    expect(liveScript).toContain('ta.pivothigh');
    expect(liveScript).toContain('request.security');
    expect(liveScript).toContain('iFVG (Bull)');
    expect(liveScript).toContain('Bullish OB');
    expect(liveScript).toContain('0.5 (');
  });

  it('draws Scout shapes natively via Charting Library SDK adapter when drawing APIs exist', async () => {
    expect(hasChartingLibraryDrawingApi({})).toBe(false);

    let seq = 0;
    const createStudy = vi.fn(async () => undefined);
    const createShape = vi.fn(async () => `shape-${++seq}`);
    const createMultipointShape = vi.fn(async () => `multi-${++seq}`);
    const removeEntity = vi.fn();

    const fakeWidget = {
      onChartReady: (cb: () => void) => cb(),
      activeChart: () => ({ createStudy, createShape, createMultipointShape, removeEntity }),
    };

    expect(hasChartingLibraryDrawingApi(fakeWidget)).toBe(true);

    const ids = await applyScoutMarkupsToChartingLibrary(
      fakeWidget,
      {
        alertId: 'a-3',
        pair: 'EUR/USD',
        timeframe: '15m',
        direction: 'BULLISH',
        primaryLabel: 'Bullish Setup',
        windowStartTs: Date.UTC(2026, 11, 2, 8, 0),
        windowEndTs: Date.UTC(2026, 11, 2, 18, 0),
        swingHigh: { type: 'HIGH', price: 1.09, timestamp: Date.UTC(2026, 11, 2, 10, 0) },
        swingLow: { type: 'LOW', price: 1.08, timestamp: Date.UTC(2026, 11, 2, 15, 0) },
        overlays: [
          { kind: 'zone', id: 'ob', label: 'OB', color: '#0ea5e9', top: 1.083, bottom: 1.081, startTs: Date.UTC(2026, 11, 2, 12, 0), endTs: Date.UTC(2026, 11, 2, 18, 0), category: 'OB' },
          { kind: 'line', id: 'plan', label: 'Entry', color: '#f59e0b', price: 1.082, category: 'PLAN' },
          { kind: 'marker', id: 'sw', label: 'HL', color: '#22c55e', price: 1.081, timestamp: Date.UTC(2026, 11, 2, 14, 0), position: 'below', category: 'SWING' },
        ],
        createdAt: Date.UTC(2026, 11, 2, 18, 0),
      },
      ['volume', 'ema_20'],
      ['old-id-1']
    );

    expect(removeEntity).toHaveBeenCalledWith('old-id-1');
    expect(createStudy).toHaveBeenCalledTimes(2);
    expect(createMultipointShape).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({ shape: 'fib_retracement' })
    );
    expect(createMultipointShape).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({ shape: 'rectangle', text: 'OB' })
    );
    expect(createShape).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ shape: 'horizontal_line', text: 'Entry' })
    );
    expect(createShape).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ shape: 'text', text: 'HL' })
    );
    expect(ids.length).toBe(4);
  });
});
