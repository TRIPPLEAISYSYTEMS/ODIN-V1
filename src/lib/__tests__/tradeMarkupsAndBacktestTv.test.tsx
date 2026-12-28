// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import {
  classifySwingStructure,
  detectBreakOfStructure,
  detectFairValueGap,
  detectInverseFairValueGaps,
  detectNearbyLiquidityLevels,
  detectPivotOrderBlocks,
  detectSwings,
} from '../detectors';
import {
  buildTradeChartFocus,
  classifyPriceDiscountPremium,
  computeDiscountPremiumFibLevels,
} from '../charting/tradeMarkups';
import { buildChartFocusFromScoutAlert, evaluatePairScout } from '../scout/scoutEngine';
import type { CandleData } from '../indicators';
import type { ScoutChartFocus } from '../../types/scout';
import { DEFAULT_USER_SETTINGS } from '../../types/trade';

let mockedScoutFocus: ScoutChartFocus | null = null;
const mockedSetActiveTab = vi.fn();
const mockedClearScoutChartFocus = vi.fn();
const mockedSetSelectedPair = vi.fn();
const mockedUpdateSettings = vi.fn();

vi.mock('../../context/TradingContext', () => ({
  useTrading: () => ({
    selectedPair: 'EUR/USD',
    setSelectedPair: mockedSetSelectedPair,
    availablePairs: ['EUR/USD', 'GBP/USD'],
    openAddPairModal: vi.fn(),
    openCreateTradeModal: vi.fn(),
    settings: DEFAULT_USER_SETTINGS,
    updateSettings: mockedUpdateSettings,
    scoutChartFocus: mockedScoutFocus,
    clearScoutChartFocus: mockedClearScoutChartFocus,
    setActiveTab: mockedSetActiveTab,
  }),
}));

import { TradingViewWidget } from '../../components/TradingViewWidget';
import { ConsentProvider } from '../../context/ConsentContext';

function makeBar(ts: number, open: number, high: number, low: number, close: number): CandleData {
  return { timestamp: ts, open, high, low, close, volume: 100 };
}

function buildRichStructureCandles(): CandleData[] {
  const base = Date.UTC(2026, 11, 1, 8, 0, 0);
  const step = 15 * 60_000;
  const raw: Array<[number, number, number, number]> = [
    [1.0800, 1.0810, 1.0795, 1.0805],
    [1.0805, 1.0820, 1.0800, 1.0818],
    [1.0818, 1.0840, 1.0815, 1.0835], // SH1 ~1.0840
    [1.0835, 1.0836, 1.0812, 1.0815],
    [1.0815, 1.0818, 1.0790, 1.0795], // SL1 ~1.0790
    [1.0795, 1.0802, 1.0792, 1.0797], // small base
    [1.0797, 1.0803, 1.0794, 1.0796], // bearish OB / base
    [1.0796, 1.0852, 1.0795, 1.0850], // strong bull displacement -> breaks SH1 (trend=BULLISH) + FVG
    [1.0850, 1.0885, 1.0848, 1.0880], // gap above bar 6 high (1.0803)
    [1.0880, 1.0890, 1.0870, 1.0872], // SH2 ~1.0890 (HH)
    [1.0872, 1.0875, 1.0855, 1.0858],
    [1.0858, 1.0862, 1.0845, 1.0848],
    [1.0848, 1.0853, 1.0846, 1.0851], // SL2 ~1.0845 (HL)
    [1.0851, 1.0908, 1.0850, 1.0905], // BOS above SH2 (1.0890)
    [1.0905, 1.0915, 1.0898, 1.0902], // SH3 ~1.0915 (HH)
    [1.0902, 1.0920, 1.0880, 1.0885], // wick sweep above SH3 closed inside
    [1.0885, 1.0887, 1.0820, 1.0822], // strong bearish leg-out
    [1.0822, 1.0825, 1.0775, 1.0780], // closes below prior bullish FVG -> creates Bearish IFVG + LL
    [1.0780, 1.0798, 1.0778, 1.0792],
    [1.0792, 1.0815, 1.0790, 1.0810],
    [1.0810, 1.0825, 1.0802, 1.0818],
  ];

  return raw.map(([o, h, l, c], i) => makeBar(base + i * step, o, h, l, c));
}

describe('BOS, IFVG, Pivot OB, Swing Structure, Nearby Liquidity & Full Trade Markups', () => {
  beforeEach(() => {
    mockedScoutFocus = null;
    mockedSetActiveTab.mockClear();
    mockedClearScoutChartFocus.mockClear();
    mockedSetSelectedPair.mockClear();
  });

  afterEach(() => {
    cleanup();
  });

  it('detects causal Break of Structure (BOS) continuation breaks', () => {
    const candles = buildRichStructureCandles();
    const swings = detectSwings(candles, 2, 2);
    const bos = detectBreakOfStructure(candles, swings);
    expect(bos.length).toBeGreaterThanOrEqual(1);
    expect(bos.some((b) => b.type === 'BULLISH')).toBe(true);
    for (const item of bos) {
      expect(item.confirmationBarIndex).toBeGreaterThan(item.brokenSwing.confirmationBarIndex);
    }
  });

  it('classifies causal swing structure into HH, HL, LH, and LL tags', () => {
    const candles = buildRichStructureCandles();
    const swings = detectSwings(candles, 2, 2);
    const labeled = classifySwingStructure(candles, swings);
    expect(labeled.length).toBeGreaterThanOrEqual(4);
    const labels = new Set(labeled.map((s) => s.structureLabel));
    expect(labels.has('HH')).toBe(true);
    expect(labels.has('HL') || labels.has('LL')).toBe(true);
    for (const s of labeled) {
      expect(s.confirmationBarIndex).toBeGreaterThan(s.index);
    }
  });

  it('detects causal Pivot-method Order Blocks anchored around confirmed swings', () => {
    const candles = buildRichStructureCandles();
    const pivotObs = detectPivotOrderBlocks(candles, { leftBars: 2, rightBars: 2, minImpulseAtr: 0.7 });
    expect(pivotObs.length).toBeGreaterThanOrEqual(1);
    for (const ob of pivotObs) {
      expect(ob.method).toBe('PIVOT');
      expect(ob.top).toBeGreaterThan(ob.bottom);
      expect(ob.confirmationBarIndex).toBeGreaterThan(ob.candleIndex);
      expect(ob.confirmationBarIndex).toBeGreaterThan(ob.pivotIndex);
    }
  });

  it('detects and prioritizes nearby liquidity pools (EQH/EQL, PDH/PDL, resting BSL/SSL)', () => {
    const base = Date.UTC(2026, 11, 3, 8, 0, 0);
    const step = 15 * 60_000;
    const candles: CandleData[] = [
      makeBar(base + 0 * step, 1.0850, 1.0860, 1.0845, 1.0855),
      makeBar(base + 1 * step, 1.0855, 1.0890, 1.0852, 1.0885), // SH1 = 1.0890
      makeBar(base + 2 * step, 1.0885, 1.0888, 1.0865, 1.0868),
      makeBar(base + 3 * step, 1.0868, 1.0870, 1.0830, 1.0834), // SL1 = 1.0830
      makeBar(base + 4 * step, 1.0834, 1.0865, 1.0832, 1.0860),
      makeBar(base + 5 * step, 1.0860, 1.0891, 1.0858, 1.0882), // EQH ~1.08905
      makeBar(base + 6 * step, 1.0882, 1.0884, 1.0855, 1.0858),
      makeBar(base + 7 * step, 1.0858, 1.0868, 1.0831, 1.0848), // EQL ~1.08305
      makeBar(base + 8 * step, 1.0848, 1.0865, 1.0845, 1.0856),
      makeBar(base + 9 * step, 1.0856, 1.0866, 1.0849, 1.0861),
    ];

    const pools = detectNearbyLiquidityLevels(candles, { maxLevels: 8 });
    expect(pools.length).toBeGreaterThanOrEqual(2);
    expect(pools.some((p) => p.kind === 'EQH' || p.side === 'BUY_SIDE')).toBe(true);
    expect(pools.some((p) => p.kind === 'EQL' || p.side === 'SELL_SIDE')).toBe(true);
  });

  it('detects Inverse Fair Value Gaps (IFVG) when a closed bar closes through distal edge', () => {
    const base = Date.UTC(2026, 11, 2, 8, 0, 0);
    const step = 300_000;
    const candles: CandleData[] = [
      makeBar(base + 0 * step, 1.1000, 1.1010, 1.0995, 1.1005),
      makeBar(base + 1 * step, 1.1005, 1.1060, 1.1002, 1.1058), // displacement
      makeBar(base + 2 * step, 1.1058, 1.1070, 1.1045, 1.1065), // bullish FVG: [1.1010, 1.1045]
      makeBar(base + 3 * step, 1.1065, 1.1068, 1.1025, 1.1030), // partial fill, still valid
      makeBar(base + 4 * step, 1.1030, 1.1032, 1.0990, 1.0995), // closes below 1.1010 -> BEARISH IFVG
      makeBar(base + 5 * step, 1.0995, 1.1018, 1.0992, 1.1002), // taps inverted zone
    ];

    const fvgs = detectFairValueGap(candles, 0.1);
    expect(fvgs.some((f) => f.type === 'BULLISH')).toBe(true);

    const ifvgs = detectInverseFairValueGaps(candles, fvgs);
    expect(ifvgs.length).toBeGreaterThanOrEqual(1);
    const bearIfvg = ifvgs.find((z) => z.originalType === 'BULLISH');
    expect(bearIfvg).toBeDefined();
    expect(bearIfvg?.type).toBe('BEARISH');
    expect(bearIfvg?.inversionBarIndex).toBe(4);
    expect(bearIfvg?.status).toBe('TAPPED');
  });

  it('classifies Discount, Equilibrium, and Premium Fib zones accurately regardless of direction', () => {
    expect(classifyPriceDiscountPremium(1.0950, 1.1000, 1.0800)).toBe('PREMIUM');
    expect(classifyPriceDiscountPremium(1.0900, 1.1000, 1.0800)).toBe('EQUILIBRIUM');
    expect(classifyPriceDiscountPremium(1.0830, 1.1000, 1.0800)).toBe('DISCOUNT');

    const bullFib = computeDiscountPremiumFibLevels(1.1000, 1.0800, 'BULLISH', 5);
    expect(bullFib.map((l) => l.ratio)).toEqual([0, 0.5, 1]);
    expect(bullFib.map((l) => l.label)).toEqual(['0', '0.5', '1']);
    expect(bullFib.find((l) => l.ratio === 0)?.zone).toBe('PREMIUM');
    expect(bullFib.find((l) => l.ratio === 0.5)?.zone).toBe('EQUILIBRIUM');
    expect(bullFib.find((l) => l.ratio === 1)?.zone).toBe('DISCOUNT');

    const bearFib = computeDiscountPremiumFibLevels(1.1000, 1.0800, 'BEARISH', 5);
    expect(bearFib.map((l) => l.ratio)).toEqual([0, 0.5, 1]);
    expect(bearFib.find((l) => l.ratio === 0)?.zone).toBe('DISCOUNT');
    expect(bearFib.find((l) => l.ratio === 0.5)?.zone).toBe('EQUILIBRIUM');
    expect(bearFib.find((l) => l.ratio === 1)?.zone).toBe('PREMIUM');
  });

  it('builds HTF Fib Premium/Discount, Pivot OBs, FVGs, HH/HL/LH/LL, and Nearby Liquidity on Scout Chart Focus & renders shaded TradingView canvas + dock', () => {
    const ltfCandles = buildRichStructureCandles();
    const htfCandles = buildRichStructureCandles().map((c, idx) => ({
      ...c,
      high: idx === 14 ? 1.0965 : c.high,
      low: idx === 4 ? 1.0745 : c.low,
    }));

    const alerts = evaluatePairScout({
      pair: 'EUR/USD',
      htfCandles,
      ltfCandles,
      htfTimeframe: '1h',
      ltfTimeframe: '15m',
      config: {
        selectedPairs: ['EUR/USD'],
        timeframePreset: '1h/5m',
        detectors: {
          fvg: true,
          supplyDemand: true,
          mss: true,
          liquiditySweep: true,
          orderBlock: true,
          patterns: true,
        },
        strictness: 'STANDARD',
        autoScanInterval: 'OFF',
        killZoneOnly: false,
        cooldownMinutes: 15,
        minFvgAtr: 0.2,
        minImpulseAtr: 1.0,
        recencyBars: 60,
      },
      settings: DEFAULT_USER_SETTINGS,
      dataSource: 'CACHED',
      nowMs: ltfCandles[ltfCandles.length - 1].timestamp + 60_000,
    });

    const sampleFocus = alerts.length > 0
      ? buildChartFocusFromScoutAlert(alerts[0], ltfCandles, htfCandles)
      : buildTradeChartFocus({
          id: 'scout-fallback-1',
          source: 'SCOUT',
          pair: 'EUR/USD',
          timeframe: '15m',
          htfTimeframe: '1h',
          direction: 'BULLISH',
          candles: ltfCandles,
          htfCandles,
          entryPrice: 1.0825,
          stopLossPrice: 1.0785,
          takeProfitPrice: 1.0910,
          primaryLabel: 'Bullish Pivot OB + FVG',
        });

    mockedScoutFocus = sampleFocus;

    expect(sampleFocus.htfSwingHigh?.price).toBeGreaterThan(sampleFocus.htfSwingLow!.price);
    expect(sampleFocus.htfFibLevels?.some((l) => l.zone === 'PREMIUM')).toBe(true);
    expect(sampleFocus.htfFibLevels?.some((l) => l.zone === 'DISCOUNT')).toBe(true);
    expect(sampleFocus.overlays.some((o) => o.kind === 'zone' && o.category === 'HTF_ZONE')).toBe(true);
    expect(sampleFocus.overlays.some((o) => o.kind === 'marker' && o.category === 'SWING')).toBe(true);
    expect(sampleFocus.overlays.some((o) => o.kind === 'zone' && (o.category === 'OB' || o.category === 'FVG'))).toBe(true);
    expect(sampleFocus.overlays.some((o) => o.kind === 'line' && o.category === 'LIQUIDITY')).toBe(true);
    expect(sampleFocus.candles && sampleFocus.candles.length).toBeGreaterThan(0);

    render(
      <ConsentProvider>
        <TradingViewWidget />
      </ConsentProvider>
    );

    // Pure TradingView view: no local markup canvas stacked above TradingView
    expect(screen.queryByTestId('scout-annotated-markup-canvas')).toBeNull();
    const enableBtn = screen.queryByRole('button', { name: 'Enable TradingView Charts' });
    if (enableBtn) {
      fireEvent.click(enableBtn);
    }
    expect(screen.getByTestId('tradingview-widget-container')).toBeTruthy();
    expect(screen.getByTestId('tv-scout-markup-dock')).toBeTruthy();
    expect(screen.getByTestId('tv-pinescript-panel')).toBeTruthy();
    expect(screen.getByTestId('tv-scout-autostudy-badge')).toBeTruthy();
    expect(screen.getByTestId('markup-section-swings')).toBeTruthy();
    expect(screen.getByTestId('markup-section-ob')).toBeTruthy();
    expect(screen.getByTestId('markup-section-fvg')).toBeTruthy();
    expect(screen.getByTestId('markup-section-liquidity')).toBeTruthy();
    expect(screen.getByTestId('markup-section-fib-zones')).toBeTruthy();
    expect(screen.getAllByText(/HTF Premium/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/HTF Discount/i).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Split + Boxes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Boxes Canvas' })).toBeNull();
    expect(screen.getByRole('link', { name: /Open in TradingView/i })).toBeTruthy();
  });

  it('builds a full Backtest ScoutChartFocus with categorized overlays and renders all dock sections in TradingViewWidget', () => {
    const candles = buildRichStructureCandles();
    mockedScoutFocus = buildTradeChartFocus({
      id: 'bt-trade-1',
      source: 'BACKTEST',
      tradeId: 'trade-1',
      pair: 'EUR/USD',
      timeframe: '15m',
      direction: 'BULLISH',
      candles,
      entryPrice: 1.0825,
      stopLossPrice: 1.0785,
      takeProfitPrice: 1.0910,
      exitPrice: 1.0908,
      entryTime: candles[12].timestamp,
      exitTime: candles[15].timestamp,
      primaryLabel: 'Backtest BUY · TP (2.1R)',
    });

    expect(mockedScoutFocus.source).toBe('BACKTEST');
    expect(mockedScoutFocus.entryZone).toBe('DISCOUNT');
    expect(mockedScoutFocus.fibLevels?.some((l) => l.zone === 'PREMIUM')).toBe(true);
    expect(mockedScoutFocus.fibLevels?.some((l) => l.zone === 'DISCOUNT')).toBe(true);
    expect(mockedScoutFocus.overlays.some((o) => o.kind === 'fib')).toBe(true);
    expect(mockedScoutFocus.overlays.some((o) => o.kind === 'line' && o.category === 'LIQUIDITY')).toBe(true);

    render(
      <ConsentProvider>
        <TradingViewWidget />
      </ConsentProvider>
    );

    expect(screen.getByTestId('tv-scout-markup-dock')).toBeTruthy();
    expect(screen.getByText('BACKTEST')).toBeTruthy();
    expect(screen.getByTestId('markup-section-bos')).toBeTruthy();
    expect(screen.getByTestId('markup-section-ob')).toBeTruthy();
    expect(screen.getByTestId('markup-section-fvg')).toBeTruthy();
    expect(screen.getByTestId('markup-section-ifvg')).toBeTruthy();
    expect(screen.getByTestId('markup-section-sd')).toBeTruthy();
    expect(screen.getByTestId('markup-section-swings')).toBeTruthy();
    expect(screen.getByTestId('markup-section-liquidity')).toBeTruthy();
    expect(screen.getByTestId('markup-section-fib-zones')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Backtest' }));
    expect(mockedSetActiveTab).toHaveBeenCalledWith('backtest');
  });

  it('keeps HTF Swing High aligned with active unconfirmed right-edge breakouts and exposes generated Pine Script v5 preview', () => {
    const baseCandles = buildRichStructureCandles();
    // Final bar breaks decisively above all prior highs (e.g. live 15m breakout past stale 4h swing)
    const breakoutCandles = baseCandles.map((c, idx) =>
      idx === baseCandles.length - 1 ? { ...c, high: 1.0995, close: 1.0985 } : c
    );
    const staleHtf = baseCandles.slice(0, -1); // earlier HTF bars peaked at 1.0920

    const focus = buildTradeChartFocus({
      id: 'scout-breakout-align',
      source: 'SCOUT',
      pair: 'EUR/USD',
      timeframe: '15m',
      htfTimeframe: '4h',
      direction: 'BULLISH',
      candles: breakoutCandles,
      htfCandles: staleHtf,
      entryPrice: 1.0980,
      stopLossPrice: 1.0940,
      takeProfitPrice: 1.1040,
      primaryLabel: 'Live Breakout Alignment',
    });

    expect(focus.htfSwingHigh!.price).toBeGreaterThanOrEqual(1.0995);

    mockedScoutFocus = focus;
    render(
      <ConsentProvider>
        <TradingViewWidget />
      </ConsentProvider>
    );
    expect(screen.queryByRole('button', { name: /Interactive Boxes/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Preview Script/i }));
    const preview = screen.getByTestId('tv-pinescript-preview');
    expect(preview.textContent).toContain('//@version=5');
    expect(preview.textContent).toContain('ODIN Scout');
    expect(preview.textContent).toContain('xloc=xloc.bar_time');
  });
});
