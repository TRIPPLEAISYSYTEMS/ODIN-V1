// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  ICT_SMC_DEFAULT_INDICATOR_KEYS,
  STRATEGY_INDICATOR_CATALOG,
  evaluateStrategyIndicators,
  getDefaultIndicatorsForStrategy,
  getStrategyIndicatorOption,
  resolveStrategyIndicatorKeys,
  sanitizeStrategyIndicatorKeys,
  sanitizeStrategyIndicatorsMap,
} from '../scout/strategyIndicators';
import {
  DEFAULT_TRADINGVIEW_STUDY_KEYS,
  MAX_TRADINGVIEW_STUDIES,
  buildScoutTradingViewStudies,
  buildTradingViewStudyOverrides,
  buildTradingViewWidgetStudies,
} from '../charting/tradingViewStudies';
import { generateScoutSetupPineScript } from '../charting/pineScriptGenerator';
import {
  buildChartFocusFromScoutAlert,
  buildTradePrefillFromScoutAlert,
} from '../scout/scoutEngine';
import { dbRecordToSettings, settingsToDbRecord } from '../tradeMappers';
import { DEFAULT_USER_SETTINGS, type CustomStrategy, type UserSettings } from '../../types/trade';
import type { CandleData } from '../indicators';
import type { ScoutAlert, ScoutChartFocus } from '../../types/scout';
import { INITIAL_STRATEGIES } from '../../data/initialStrategies';
import { StrategyIndicatorsCard } from '../../components/settings/StrategyIndicatorsCard';

function buildDeterministicCandles(count = 80, trend: 'UP' | 'DOWN' = 'UP'): CandleData[] {
  const out: CandleData[] = [];
  const startTs = 1_700_000_000_000;
  let price = 1.1;
  for (let i = 0; i < count; i += 1) {
    const wave = Math.sin(i * 0.45) * 0.0012;
    const drift = trend === 'UP' ? 0.00045 : -0.00045;
    const open = price;
    const close = Number((open + drift + wave).toFixed(5));
    const high = Number((Math.max(open, close) + 0.0009 + (i % 5 === 0 ? 0.0004 : 0)).toFixed(5));
    const low = Number((Math.min(open, close) - 0.0008).toFixed(5));
    const volume = i === count - 1 ? 2600 : 950 + (i % 7) * 80;
    out.push({
      timestamp: startTs + i * 300_000,
      open,
      high,
      low,
      close,
      volume,
    });
    price = close;
  }
  return out;
}

describe('Strategy-driven indicator catalog, evaluation, and TradingView mapping', () => {
  afterEach(() => {
    cleanup();
  });

  it('defaults ICT/SMC and general playbooks strictly to Fib P/D, Liquidity, FVG, iFVG, OB, SZ, and DZ', () => {
    const expectedIct = ['fib_pd', 'liquidity', 'fvg', 'ifvg', 'ob', 'sz', 'dz'];
    expect(ICT_SMC_DEFAULT_INDICATOR_KEYS).toEqual(expectedIct);
    expect(DEFAULT_TRADINGVIEW_STUDY_KEYS).toEqual([]);

    expect(getDefaultIndicatorsForStrategy(INITIAL_STRATEGIES.find((s) => s.id === 'strat-ict-smc'))).toEqual(
      expectedIct
    );
    expect(getDefaultIndicatorsForStrategy(INITIAL_STRATEGIES.find((s) => s.id === 'strat-general'))).toEqual(
      expectedIct
    );
    expect(getDefaultIndicatorsForStrategy(null)).toEqual(expectedIct);
    expect(
      getDefaultIndicatorsForStrategy(INITIAL_STRATEGIES.find((s) => s.id === 'strat-trend-following'))
    ).toContain('supertrend');
    expect(getDefaultIndicatorsForStrategy(INITIAL_STRATEGIES.find((s) => s.id === 'strat-breakout'))).toContain(
      'donchian'
    );
    expect(
      getDefaultIndicatorsForStrategy(INITIAL_STRATEGIES.find((s) => s.id === 'strat-mean-reversion'))
    ).toContain('bb');

    const customIct: CustomStrategy = {
      id: 'custom-ict',
      name: 'My Smart Money Playbook',
      category: 'ICT / SMC',
      description: 'Trades ICT order blocks and liquidity sweeps with FVG and iFVG',
      rules: [],
      preferredTimeframes: ['15m', '5m'],
      minTargetRR: 2.0,
      isDefault: false,
      createdAt: Date.now(),
    };
    expect(getDefaultIndicatorsForStrategy(customIct)).toEqual(expectedIct);

    const custom: CustomStrategy = {
      id: 'custom-keltner-cmf',
      name: 'Keltner & Chaikin Momentum',
      category: 'Momentum',
      description: 'Trades Keltner Channel breaks with CMF, Williams %R, ROC, and VWMA',
      rules: [],
      preferredTimeframes: ['15m', '1h'],
      minTargetRR: 2.0,
      isDefault: false,
      createdAt: Date.now(),
    };
    const inferred = getDefaultIndicatorsForStrategy(custom);
    expect(inferred).toEqual(expect.arrayContaining(['keltner', 'cmf', 'williams_r', 'roc', 'vwma']));

    const fallback: CustomStrategy = {
      id: 'custom-plain',
      name: 'Unnamed Setup',
      category: 'Other',
      description: 'Simple manual checklist',
      rules: [],
      preferredTimeframes: ['15m'],
      minTargetRR: 2.0,
      isDefault: false,
      createdAt: Date.now(),
    };
    expect(getDefaultIndicatorsForStrategy(fallback)).toEqual(expectedIct);
  });

  it('sanitizes, caps, preserves empty arrays, and round-trips strategy indicator settings via DB mappers', () => {
    expect(sanitizeStrategyIndicatorKeys('nope')).toBeUndefined();
    expect(sanitizeStrategyIndicatorKeys([])).toEqual([]);
    expect(sanitizeStrategyIndicatorKeys(['wma_20', 'supertrend', 'wma_20', 'bogus'])).toEqual([
      'wma_20',
      'supertrend',
    ]);
    expect(sanitizeStrategyIndicatorKeys(STRATEGY_INDICATOR_CATALOG.map((i) => i.key))).toHaveLength(
      MAX_TRADINGVIEW_STUDIES
    );

    const cleanMap = sanitizeStrategyIndicatorsMap({
      'strat-a': ['adx', 'cmf', 'unknown'],
      'strat-empty': [],
      ' ': ['rsi'],
      bad: 'not-an-array',
    });
    expect(cleanMap).toEqual({
      'strat-a': ['adx', 'cmf'],
      'strat-empty': [],
    });

    const strategy = INITIAL_STRATEGIES[0];
    expect(resolveStrategyIndicatorKeys(strategy, { strategyIndicators: { [strategy.id]: [] } })).toEqual([]);
    expect(
      resolveStrategyIndicatorKeys(strategy, { strategyIndicators: { [strategy.id]: ['adx', 'roc'] } })
    ).toEqual(['adx', 'roc']);
    expect(resolveStrategyIndicatorKeys(strategy, {})).toEqual(getDefaultIndicatorsForStrategy(strategy));

    const dbRow = settingsToDbRecord(
      {
        ...DEFAULT_USER_SETTINGS,
        activeScoutStrategyId: 'strat-trend-following',
        autoApplyScoutStudies: false,
        strategyIndicators: {
          'strat-trend-following': ['ema_20', 'adx', 'supertrend'],
          'strat-breakout': [],
        },
      },
      'user-1'
    );
    const hydrated = dbRecordToSettings(dbRow);
    expect(hydrated.activeScoutStrategyId).toBe('strat-trend-following');
    expect(hydrated.autoApplyScoutStudies).toBe(false);
    expect(hydrated.strategyIndicators).toEqual({
      'strat-trend-following': ['ema_20', 'adx', 'supertrend'],
      'strat-breakout': [],
    });
  });

  it('marks newly added @tv-basicstudies indicators native and flags Supertrend as non-native', () => {
    const newKeys = ['wma_20', 'vwma', 'adx', 'keltner', 'donchian', 'roc', 'momentum', 'williams_r', 'cmf'];
    for (const key of newKeys) {
      expect(getStrategyIndicatorOption(key)?.nativeTradingView).toBe(true);
    }
    expect(getStrategyIndicatorOption('supertrend')?.nativeTradingView).toBe(false);

    expect(buildTradingViewWidgetStudies(newKeys)).toEqual([
      { id: 'MAWeighted@tv-basicstudies', inputs: { length: 20 } },
      'VWMA@tv-basicstudies',
      'DM@tv-basicstudies',
      'KeltnerChannels@tv-basicstudies',
      'DonchianChannels@tv-basicstudies',
      'ROC@tv-basicstudies',
      'MOM@tv-basicstudies',
      'WilliamR@tv-basicstudies',
      'CMF@tv-basicstudies',
    ]);

    const overrides = buildTradingViewStudyOverrides();
    expect(overrides['keltner channels.upper.color']).toBeDefined();
    expect(overrides['donchian channels.upper.color']).toBeDefined();
    expect(overrides['chaikin money flow.plot.color']).toBeDefined();
  });

  it('evaluates all ICT/SMC and classic strategy indicators deterministically on real candle arrays', () => {
    const candles = buildDeterministicCandles(80, 'UP');
    const batches = [
      ICT_SMC_DEFAULT_INDICATOR_KEYS,
      ['volume', 'ema_20', 'sma_50', 'wma_20', 'vwma', 'vwap', 'adx', 'supertrend', 'keltner', 'donchian', 'pivots', 'psar'],
      ['ichimoku', 'bb', 'atr', 'rsi', 'macd', 'stoch', 'cci', 'roc', 'momentum', 'williams_r', 'obv', 'mfi'],
      ['cmf'],
    ];

    const seenKeys = new Set<string>();
    for (const batch of batches) {
      const signals = evaluateStrategyIndicators(candles, batch, 5);
      for (const sig of signals) {
        seenKeys.add(sig.key);
        expect(['BULLISH', 'BEARISH', 'NEUTRAL']).toContain(sig.direction);
        expect(sig.valueText.length).toBeGreaterThan(0);
        expect(sig.summary.length).toBeGreaterThan(0);
      }
    }

    for (const key of batches.flat()) {
      expect(seenKeys.has(key)).toBe(true);
    }

    expect(evaluateStrategyIndicators([], ['rsi'])).toEqual([]);
    expect(evaluateStrategyIndicators(candles, [])).toEqual([]);
  });

  it('layers explicit strategy indicators onto TradingView charts and separates non-native Supertrend', () => {
    const focus: ScoutChartFocus = {
      alertId: 'a-1',
      pair: 'EUR/USD',
      timeframe: '15m',
      htfTimeframe: '4h',
      direction: 'BULLISH',
      primaryLabel: 'Bullish FVG',
      windowStartTs: 1_700_000_000_000,
      windowEndTs: 1_700_010_000_000,
      swingHigh: { type: 'HIGH', price: 1.12, timestamp: 1_700_000_000_000 },
      swingLow: { type: 'LOW', price: 1.09, timestamp: 1_700_000_300_000 },
      fibLevels: [],
      overlays: [],
      createdAt: 1_700_010_000_000,
      source: 'SCOUT',
      strategyId: 'strat-trend-following',
      strategyName: 'Trend Continuation',
      strategyIndicatorKeys: ['ema_20', 'adx', 'supertrend', 'cmf'],
    };

    const layered = buildScoutTradingViewStudies(focus, ['volume'], true);
    expect(layered.studyKeys).toEqual(['volume', 'ema_20', 'adx', 'cmf']);
    expect(layered.autoAddedKeys).toEqual(['ema_20', 'adx', 'cmf']);
    expect(layered.nonNativeKeys).toEqual(['supertrend']);

    const explicitEmpty = buildScoutTradingViewStudies(focus, ['volume'], true, []);
    expect(explicitEmpty.studyKeys).toEqual(['volume']);
    expect(explicitEmpty.autoAddedKeys).toEqual([]);
    expect(explicitEmpty.nonNativeKeys).toEqual([]);

    const disabled = buildScoutTradingViewStudies(focus, ['volume'], false);
    expect(disabled.studyKeys).toEqual(['volume']);
    expect(disabled.nonNativeKeys).toEqual([]);

    const ictFocus: ScoutChartFocus = {
      ...focus,
      strategyId: 'strat-ict-smc',
      strategyName: 'ICT / SMC Precision Playbook',
      strategyIndicatorKeys: ICT_SMC_DEFAULT_INDICATOR_KEYS,
    };
    const ictStudies = buildScoutTradingViewStudies(ictFocus, [], true);
    expect(ictStudies.studyKeys).toEqual([]);
    expect(ictStudies.autoAddedKeys).toEqual([]);
    expect(ictStudies.nonNativeKeys).toEqual(ICT_SMC_DEFAULT_INDICATOR_KEYS);

    const ictPine = generateScoutSetupPineScript(ictFocus);
    expect(ictPine).toContain('showFib       = input.bool(true');
    expect(ictPine).toContain('showHtfZones  = input.bool(true');
    expect(ictPine).toContain('showLiquidity = input.bool(true');
    expect(ictPine).toContain('showFvgs      = input.bool(true');
    expect(ictPine).toContain('showIfvgs     = input.bool(true');
    expect(ictPine).toContain('showObs       = input.bool(true');
    expect(ictPine).toContain('showSz        = input.bool(true');
    expect(ictPine).toContain('showDz        = input.bool(true');
    expect(ictPine).toContain('showEmas      = input.bool(false');
    expect(ictPine).toContain('showStructure = input.bool(false');
  });

  it('carries strategy metadata and indicator signals through chart focus and trade prefill', () => {
    const alert: ScoutAlert = {
      id: 'scout-1',
      pair: 'EUR/USD',
      direction: 'BULLISH',
      htfTimeframe: '4h',
      ltfTimeframe: '15m',
      triggerEvent: 'FIRST_TAP',
      primaryLabel: 'Bullish FVG',
      primaryFamily: 'fvg',
      zoneStatus: 'TAPPED',
      zoneTop: 1.102,
      zoneBottom: 1.100,
      currentPrice: 1.1015,
      htfEvidence: [],
      ltfEvidence: [],
      confluenceCount: 2,
      geometry: {
        direction: 'BUY',
        htfBias: 'Bullish',
        zoneType: 'Discount',
        primaryPoiType: 'FVG',
        entryPrice: 1.101,
        stopLossPrice: 1.099,
        takeProfitPrice: 1.106,
        projectedRR: 2.5,
        invalidationNote: 'Invalid below FVG',
      },
      sessionLabel: 'London',
      gateResult: 'PASSED',
      dataSource: 'LIVE',
      detectedAt: 1_700_000_000_000,
      barTimestamp: 1_700_000_000_000,
      windowStartTs: 1_699_990_000_000,
      windowEndTs: 1_700_010_000_000,
      userState: 'NEW',
      overlays: [],
      strategyId: 'strat-trend-following',
      strategyName: 'Trend Following',
      strategyIndicatorKeys: ['adx', 'supertrend'],
      indicatorSignals: [
        {
          key: 'adx',
          label: 'ADX',
          direction: 'BULLISH',
          valueText: 'ADX 31.2',
          summary: 'Strong bullish trend',
        },
      ],
    };

    const focus = buildChartFocusFromScoutAlert(alert);
    expect(focus.strategyId).toBe('strat-trend-following');
    expect(focus.strategyName).toBe('Trend Following');
    expect(focus.strategyIndicatorKeys).toEqual(['adx', 'supertrend']);
    expect(focus.indicatorSignals).toHaveLength(1);

    const prefill = buildTradePrefillFromScoutAlert(alert, 10_000, 1);
    expect(prefill.notes).toContain('Strategy: Trend Following');
    expect(prefill.notes).toContain('ADX BULLISH (ADX 31.2)');
  });

  it('lets users toggle, clear, reset, and switch active strategy indicators in StrategyIndicatorsCard', () => {
    const Wrapper: React.FC = () => {
      const [settings, setSettings] = useState<UserSettings>({
        ...DEFAULT_USER_SETTINGS,
        activeScoutStrategyId: 'strat-ict-smc',
        autoApplyScoutStudies: true,
      });
      return (
        <StrategyIndicatorsCard
          strategies={INITIAL_STRATEGIES.slice(0, 3)}
          settings={settings}
          onUpdateSettings={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
        />
      );
    };

    render(<Wrapper />);

    const autoBtn = screen.getByRole('button', { name: /Auto-load on Scout Charts/i });
    expect(autoBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(autoBtn);
    expect(autoBtn.getAttribute('aria-pressed')).toBe('false');

    const cmfBtn = screen.getByRole('button', { name: /Chaikin Money Flow/i });
    expect(cmfBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(cmfBtn);
    expect(cmfBtn.getAttribute('aria-pressed')).toBe('true');

    const resetBtn = screen.getByRole('button', { name: /Reset to Recommended/i });
    fireEvent.click(resetBtn);
    expect(cmfBtn.getAttribute('aria-pressed')).toBe('false');

    const clearBtn = screen.getByRole('button', { name: /Clear All/i });
    fireEvent.click(clearBtn);
    expect(screen.getByText(/0 \/ 12 indicators · Custom/i)).toBeTruthy();

    const select = screen.getByLabelText('Active Scout Strategy') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'strat-trend-following' } });
    expect(select.value).toBe('strat-trend-following');
  });
});
