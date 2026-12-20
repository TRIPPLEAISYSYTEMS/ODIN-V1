// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  detectBreakOfStructure,
  detectFairValueGap,
  detectInverseFairValueGaps,
  detectSwings,
} from '../detectors';
import {
  buildTradeChartFocus,
  classifyPriceDiscountPremium,
  computeDiscountPremiumFibLevels,
} from '../charting/tradeMarkups';
import type { CandleData } from '../indicators';
import type { ScoutChartFocus } from '../../types/scout';
import { DEFAULT_USER_SETTINGS } from '../../types/trade';

let mockedScoutFocus: ScoutChartFocus | null = null;
const mockedSetActiveTab = vi.fn();
const mockedClearScoutChartFocus = vi.fn();
const mockedSetSelectedPair = vi.fn();

vi.mock('../../context/TradingContext', () => ({
  useTrading: () => ({
    selectedPair: 'EUR/USD',
    setSelectedPair: mockedSetSelectedPair,
    availablePairs: ['EUR/USD', 'GBP/USD'],
    openAddPairModal: vi.fn(),
    openCreateTradeModal: vi.fn(),
    settings: DEFAULT_USER_SETTINGS,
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
    [1.0880, 1.0890, 1.0870, 1.0872], // SH2 ~1.0890
    [1.0872, 1.0875, 1.0855, 1.0858],
    [1.0858, 1.0862, 1.0845, 1.0848],
    [1.0848, 1.0853, 1.0846, 1.0851], // small base
    [1.0851, 1.0908, 1.0850, 1.0905], // BOS above SH2 (1.0890)
    [1.0905, 1.0915, 1.0898, 1.0902], // SH3 ~1.0915
    [1.0902, 1.0920, 1.0880, 1.0885], // wick sweep above SH3 closed inside
    [1.0885, 1.0887, 1.0820, 1.0822], // strong bearish leg-out
    [1.0822, 1.0825, 1.0775, 1.0780], // closes below prior bullish FVG -> creates Bearish IFVG
    [1.0780, 1.0798, 1.0778, 1.0792],
    [1.0792, 1.0815, 1.0790, 1.0810],
    [1.0810, 1.0825, 1.0802, 1.0818],
  ];

  return raw.map(([o, h, l, c], i) => makeBar(base + i * step, o, h, l, c));
}

describe('BOS, IFVG, Discount/Premium Fib & Full Trade Markups', () => {
  beforeEach(() => {
    mockedScoutFocus = null;
    mockedSetActiveTab.mockClear();
    mockedClearScoutChartFocus.mockClear();
    mockedSetSelectedPair.mockClear();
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
    const bullEq = bullFib.find((l) => l.ratio === 0.5);
    const bullOte = bullFib.find((l) => l.ratio === 0.705);
    const bullShallow = bullFib.find((l) => l.ratio === 0.236);
    expect(bullEq?.zone).toBe('EQUILIBRIUM');
    expect(bullOte?.zone).toBe('DISCOUNT');
    expect(bullShallow?.zone).toBe('PREMIUM');

    const bearFib = computeDiscountPremiumFibLevels(1.1000, 1.0800, 'BEARISH', 5);
    const bearEq = bearFib.find((l) => l.ratio === 0.5);
    const bearHighRetrace = bearFib.find((l) => l.ratio === 0.705);
    const bearLowRetrace = bearFib.find((l) => l.ratio === 0.236);
    expect(bearEq?.zone).toBe('EQUILIBRIUM');
    expect(bearHighRetrace?.zone).toBe('PREMIUM');
    expect(bearLowRetrace?.zone).toBe('DISCOUNT');
  });

  it('builds a full Backtest ScoutChartFocus with categorized overlays and renders all 7 dock sections in TradingViewWidget', () => {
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
    expect(screen.getByTestId('markup-section-liquidity')).toBeTruthy();
    expect(screen.getByTestId('markup-section-fib-zones')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Backtest' }));
    expect(mockedSetActiveTab).toHaveBeenCalledWith('backtest');
  });
});
