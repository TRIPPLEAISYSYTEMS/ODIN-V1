import { describe, it, expect } from 'vitest';
import {
  detectSwings,
  detectMarketStructureShift,
  detectFairValueGap,
  detectLiquiditySweep,
} from '../index';
import { CandleData } from '../../indicators';

describe('Detector Library Tests', () => {
  const candles: CandleData[] = [
    { timestamp: 1000, open: 100, high: 102, low: 98, close: 101, volume: 100 },
    { timestamp: 2000, open: 101, high: 105, low: 100, close: 104, volume: 100 }, // Swing High at idx 1
    { timestamp: 3000, open: 104, high: 104, low: 101, close: 102, volume: 100 },
    { timestamp: 4000, open: 102, high: 103, low: 99, close: 100, volume: 100 },
    { timestamp: 5000, open: 100, high: 101, low: 95, close: 96, volume: 100 },  // Swing Low at idx 4
    { timestamp: 6000, open: 96, high: 98, low: 95, close: 97, volume: 100 },
    { timestamp: 7000, open: 97, high: 101, low: 97, close: 100, volume: 100 },
    { timestamp: 8000, open: 100, high: 107, low: 100, close: 106, volume: 100 }, // Breaks Swing High 105 -> MSS Bullish at idx 7
  ];

  it('detects swing points with valid confirmation bar index', () => {
    const swings = detectSwings(candles, 1, 1);
    expect(swings.length).toBeGreaterThan(0);
    const highSwing = swings.find((s) => s.type === 'HIGH' && s.price === 105);
    expect(highSwing).toBeDefined();
    expect(highSwing?.index).toBe(1);
    expect(highSwing?.confirmationBarIndex).toBe(2); // Confirmed on bar 2
  });

  it('detects Market Structure Shift (MSS)', () => {
    const swings = detectSwings(candles, 1, 1);
    const mss = detectMarketStructureShift(candles, swings);
    expect(mss.length).toBeGreaterThan(0);
    expect(mss[0].type).toBe('BULLISH');
    expect(mss[0].index).toBe(7); // Bar where close (106) broke swing high (105)
  });

  it('detects Fair Value Gap (FVG)', () => {
    const fvgCandles: CandleData[] = [
      { timestamp: 1000, open: 100, high: 102, low: 98, close: 101, volume: 100 },
      { timestamp: 2000, open: 102, high: 108, low: 102, close: 107, volume: 100 },
      { timestamp: 3000, open: 107, high: 112, low: 105, close: 110, volume: 100 }, // Low 105 > High 102 -> Bullish FVG
    ];

    const fvgs = detectFairValueGap(fvgCandles, 0.1);
    expect(fvgs.length).toBe(1);
    expect(fvgs[0].type).toBe('BULLISH');
    expect(fvgs[0].bottom).toBe(102);
    expect(fvgs[0].top).toBe(105);
    expect(fvgs[0].midpoint).toBe(103.5);
  });

  it('detects Liquidity Sweep', () => {
    const sweepCandles: CandleData[] = [
      { timestamp: 1000, open: 100, high: 100, low: 95, close: 98, volume: 100 }, // Pierced Asian Low 96, closed 98
    ];
    const refs = [{ name: 'Asian Low', price: 96, type: 'LOW' as const }];
    const sweeps = detectLiquiditySweep(sweepCandles, refs);
    expect(sweeps.length).toBe(1);
    expect(sweeps[0].type).toBe('BULLISH_SWEEP');
    expect(sweeps[0].sweptPrice).toBe(95);
  });

  it('guarantees LOOK-AHEAD PROTECTION (truncating future data never alters past signals)', () => {
    const fullDataset = [...candles];
    const truncatedDataset = candles.slice(0, 5);

    const fullSwings = detectSwings(fullDataset, 1, 1);
    const truncatedSwings = detectSwings(truncatedDataset, 1, 1);

    // Filter full swings to those confirmed on or before bar 4
    const fullConfirmedByBar4 = fullSwings.filter((s) => s.confirmationBarIndex <= 4);

    expect(truncatedSwings).toEqual(fullConfirmedByBar4);
  });
});
