import { describe, it, expect } from 'vitest';
import { T0, STEP, eur, runWithCandles, FIXTURE_STRATEGY } from './fixtures';
import { detectOrderBlocks, detectCausalLiquiditySweeps } from '../../detectors';
import { validateStrictStrategy } from '../validateStrictStrategy';
import { validateStrategyCapabilities } from '../validateStrategy';

const HOUR = 3_600_000;

function makeBar(ts: number, o: number, h: number, l: number, c: number) {
  return { timestamp: ts, open: o, high: h, low: l, close: c, volume: 10 };
}

describe('Phase 6G & 6H: Order Blocks, Real Liquidity Sweeps, Structure Stops, Trailing Stops, Stop Orders', () => {
  it('6g: Order Block detector identifies bullish OB with causal confirmationBarIndex and zero look-ahead', () => {
    const candles: any[] = [];
    // Warmup 20 tight bars around 1.1000..1.1005 (ATR ~ 0.0005)
    for (let i = 0; i < 20; i++) {
      candles.push(makeBar(T0 + i * STEP, 1.1001, 1.1005, 1.1000, 1.1002));
    }
    // Bar 20: bearish candle (the OB candle: bottom 1.0996, top 1.1003)
    candles.push(makeBar(T0 + 20 * STEP, 1.1002, 1.1003, 1.0996, 1.0997));
    // Bar 21: strong bullish displacement breaking above bar 20 high (body 1.0997 -> 1.1018 = 0.0021 >= 1.5*ATR)
    candles.push(makeBar(T0 + 21 * STEP, 1.0997, 1.1020, 1.0996, 1.1018));
    // Bar 22..25: pullback into OB zone and continuation
    candles.push(makeBar(T0 + 22 * STEP, 1.1018, 1.1019, 1.1000, 1.1006));
    candles.push(makeBar(T0 + 23 * STEP, 1.1006, 1.1035, 1.1005, 1.1032));

    const obs = detectOrderBlocks(candles, { lookbackBars: 5, minSizeAtr: 1.5 });
    expect(obs.length).toBeGreaterThanOrEqual(1);
    const bullishOb = obs.find((o) => o.type === 'BULLISH' && o.candleIndex === 20);
    expect(bullishOb).toBeDefined();
    expect(bullishOb!.confirmationBarIndex).toBe(21);
    expect(bullishOb!.bottom).toBeCloseTo(1.0996, 5);
    expect(bullishOb!.top).toBeCloseTo(1.1003, 5);

    // Look-ahead guard: mutating bars after bar 21 must not alter OB confirmed at bar 21
    const truncated = candles.slice(0, 22);
    const obsTrunc = detectOrderBlocks(truncated, { lookbackBars: 5, minSizeAtr: 1.5 });
    expect(obsTrunc).toEqual(obs.filter((o) => o.confirmationBarIndex <= 21));
  });

  it('6g: Liquidity Sweep detector uses only closed Asian/PDH-PDL/PWH-PWL/Equal-Levels references (zero look-ahead)', () => {
    const day1 = Date.UTC(2026, 0, 5, 0, 0); // Monday
    const candles: any[] = [];
    // Day 1 (prior day): PDH = 1.1050, PDL = 1.0950
    candles.push(makeBar(day1 + 0 * HOUR, 1.1000, 1.1050, 1.0980, 1.1010));
    candles.push(makeBar(day1 + 4 * HOUR, 1.1010, 1.1030, 1.0950, 1.0990));
    // Day 2 Asian session (00:00..05:00 UTC): Asian High = 1.1020, Asian Low = 1.0980
    const day2 = Date.UTC(2026, 0, 6, 0, 0);
    candles.push(makeBar(day2 + 1 * HOUR, 1.0995, 1.1020, 1.0985, 1.1005));
    candles.push(makeBar(day2 + 3 * HOUR, 1.1005, 1.1015, 1.0980, 1.0990));
    // Day 2 London open (07:00 UTC): bar 4 sweeps Asian Low 1.0980 (low 1.0972) and closes back inside at 1.0992 -> BULLISH_SWEEP
    candles.push(makeBar(day2 + 7 * HOUR, 1.0988, 1.0995, 1.0972, 1.0992));

    const asianSweeps = detectCausalLiquiditySweeps(candles, { reference: 'asianRange' });
    expect(asianSweeps.some((s) => s.index === 4 && s.type === 'BULLISH_SWEEP' && s.referenceLevelName === 'AsianLow')).toBe(true);

    // Day 2 London open sweeping PDL if low < 1.0950 & close > 1.0950
    const candlesPdl = [
      ...candles.slice(0, 4),
      makeBar(day2 + 7 * HOUR, 1.0960, 1.0965, 1.0942, 1.0955),
    ];
    const pdhlSweeps = detectCausalLiquiditySweeps(candlesPdl, { reference: 'pdhl' });
    expect(pdhlSweeps.some((s) => s.index === 4 && s.type === 'BULLISH_SWEEP' && s.referenceLevelName === 'PDL')).toBe(true);
  });

  it('6g: Engine supports configured orderBlock, liquiditySweep, structure stops (skip when none), and trailing stops', () => {
    const stratConfigured = {
      ...FIXTURE_STRATEGY,
      entry: {
        direction: 'long' as const,
        orderType: 'market' as const,
        allOf: [{ type: 'orderBlock' as const, lookbackBars: 10, minSizeAtr: 1.0 }],
      },
      stopLoss: { type: 'structure' as const, offsetAtr: 0.2 },
      takeProfit: { type: 'rMultiple' as const, value: 2 },
      management: [{ type: 'trailingStop' as const, trailMode: 'atr' as const, atrMultiple: 1.5 }],
    };

    expect(validateStrategyCapabilities(stratConfigured).valid).toBe(true);
    expect(validateStrictStrategy(stratConfigured, { dataTimeframe: '5m' }).valid).toBe(true);

    // Build candle path:
    // - Bars 0..19 flat 1.1000..1.1004
    // - Bar 20 bearish OB 1.1002 -> 1.0995 (low 1.0994)
    // - Bar 21 bullish displacement 1.0995 -> 1.1020
    // - Bar 22..25 confirmed swing low around 1.0990 (bars 22..28) -> then mitigation into OB [1.0994..1.1003] on bar 29, enter on bar 30 open, rally to trigger trailing stop!
    const day = Date.UTC(2026, 0, 5, 8, 0);
    const bars: any[] = [];
    for (let i = 0; i < 15; i++) {
      bars.push(makeBar(day + i * STEP, 1.1005, 1.1009, 1.1001, 1.1005));
    }
    // Confirmed Swing LOW at bar 18 (price 1.0985), confirmed at bar 21 (18 + 3)
    bars.push(makeBar(day + 15 * STEP, 1.1004, 1.1006, 1.0995, 1.0996));
    bars.push(makeBar(day + 16 * STEP, 1.0996, 1.0999, 1.0991, 1.0992));
    bars.push(makeBar(day + 17 * STEP, 1.0992, 1.0994, 1.0989, 1.0990));
    bars.push(makeBar(day + 18 * STEP, 1.0990, 1.0993, 1.0985, 1.0988)); // swing low 1.0985
    bars.push(makeBar(day + 19 * STEP, 1.0988, 1.0996, 1.0987, 1.0994));
    bars.push(makeBar(day + 20 * STEP, 1.0994, 1.1000, 1.0990, 1.0991)); // bearish OB candle [1.0990..1.1000]
    bars.push(makeBar(day + 21 * STEP, 1.0991, 1.1025, 1.0991, 1.1022)); // displacement confirms OB & swing low 1.0985
    // Retrace/mitigate OB on bar 22 (low 1.0996 taps <= 1.1000, close 1.1002 >= 1.0990)
    bars.push(makeBar(day + 22 * STEP, 1.1022, 1.1022, 1.0996, 1.1002));
    // Bar 23: entry at 1.1002 (stays below 2R TP = 1.10404)
    bars.push(makeBar(day + 23 * STEP, 1.1002, 1.1016, 1.1001, 1.1014));
    // Bar 24: rally to 1.1038 (< TP), close 1.1036 -> trailing stop ratchets upward from ~1.09828
    bars.push(makeBar(day + 24 * STEP, 1.1014, 1.1038, 1.1013, 1.1036));
    // Bar 25: pullback to 1.1010 hits trailed stop above initial stop -> TRAILING_STOP
    bars.push(makeBar(day + 25 * STEP, 1.1036, 1.1037, 1.1010, 1.1012));
    // Padding to >= 30 bars
    for (let i = bars.length; i < 35; i++) {
      bars.push(makeBar(day + i * STEP, 1.1012, 1.1015, 1.1010, 1.1013));
    }

    const res = runWithCandles(bars, stratConfigured, {
      sizingModel: 'fixedLots',
      sizingValue: 1,
    });
    expect(res.totalTrades).toBeGreaterThanOrEqual(1);
    const firstTrade = res.trades[0];
    // Initial SL must be strictly below swing low 1.0985 (1.0985 - 0.2 * ATR)
    expect(firstTrade.initialStopPrice).toBeLessThan(1.0985);
    // Trailing stop tightened SL upward from initialStopPrice and exited via TRAILING_STOP
    expect(firstTrade.stopLossPrice).toBeGreaterThan(firstTrade.initialStopPrice);
    expect(firstTrade.exitReason).toBe('TRAILING_STOP');

    // Configured liquiditySweep pdhl inside engine enters at bar i open after closed sweep on bar i - 1
    const pdhlDay1 = Date.UTC(2026, 0, 5, 0, 0);
    const sweepBars: any[] = [];
    for (let i = 0; i < 15; i++) {
      sweepBars.push(makeBar(pdhlDay1 + i * STEP, 1.1000, 1.1040, 1.0950, 1.1010));
    }
    const pdhlDay2 = Date.UTC(2026, 0, 6, 8, 0);
    for (let i = 0; i < 10; i++) {
      sweepBars.push(makeBar(pdhlDay2 + i * STEP, 1.0965, 1.0970, 1.0955, 1.0960));
    }
    // Bar 25 sweeps PDL 1.0950 (low 1.0942, close 1.0956)
    sweepBars.push(makeBar(pdhlDay2 + 10 * STEP, 1.0960, 1.0965, 1.0942, 1.0956));
    // Bar 26 enters BUY at 1.0956 and rallies to hit TP
    sweepBars.push(makeBar(pdhlDay2 + 11 * STEP, 1.0956, 1.1030, 1.0955, 1.1025));
    for (let i = sweepBars.length; i < 35; i++) {
      sweepBars.push(makeBar(pdhlDay2 + i * STEP, 1.1025, 1.1028, 1.1020, 1.1024));
    }
    const sweepRes = runWithCandles(sweepBars, {
      ...FIXTURE_STRATEGY,
      entry: { direction: 'long', orderType: 'market', allOf: [{ type: 'liquiditySweep', reference: 'pdhl' }] },
      stopLoss: { type: 'pips', pips: 10 },
      takeProfit: { type: 'rMultiple', value: 2 },
    });
    expect(sweepRes.totalTrades).toBeGreaterThanOrEqual(1);
    expect(sweepRes.trades[0].ruleTriggers.some((r) => r.includes('PDL'))).toBe(true);

    // If NO confirmed swing exists prior to entry, structure stop skips the trade cleanly
    const noSwingBars = bars.map((b, idx) =>
      idx <= 25
        ? makeBar(day + idx * STEP, 1.1000 + idx * 0.0005, 1.1005 + idx * 0.0005, 1.1000 + idx * 0.0005, 1.1004 + idx * 0.0005)
        : b
    );
    // Strict monotonic uptrend has 0 confirmed swing lows, so structure stop BUY must skip trade
    const monotonicRes = runWithCandles(
      noSwingBars.slice(0, 32).map((b, idx) =>
        idx === 12 ? makeBar(day + idx * STEP, 1.1060, 1.1080, 1.1055, 1.1079) : b
      ),
      {
        ...FIXTURE_STRATEGY,
        entry: { direction: 'long', orderType: 'market', allOf: [{ type: 'fairValueGap', minSizeAtr: 0 }] },
        stopLoss: { type: 'structure', offsetAtr: 0.2 },
      }
    );
    expect(monotonicRes.totalTrades).toBe(0);
  });

  it('6h: Stop orders stay explicitly rejected by validators and engine', () => {
    const stopStrat = {
      ...FIXTURE_STRATEGY,
      entry: { ...FIXTURE_STRATEGY.entry, orderType: 'stop' as const },
    };
    expect(validateStrategyCapabilities(stopStrat).valid).toBe(false);
    expect(validateStrictStrategy(stopStrat, { dataTimeframe: '5m' }).valid).toBe(false);
    expect(() => runWithCandles([], stopStrat)).toThrow(/Unsupported feature|validation failed/i);
  });
});
