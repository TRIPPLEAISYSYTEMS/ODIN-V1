import { describe, it, expect } from 'vitest';
import {
  runDeterministicBacktest,
  evaluatePropStep,
  BacktestConfig,
} from '../engine';
import { DEFAULT_INSTRUMENTS, Instrument } from '../../instruments/registry';
import { Candle } from '../../marketData/qualityReport';
import {
  bar,
  barOf,
  buildCandles,
  eur,
  FIXTURE_STRATEGY,
  runWithCandles,
  STEP,
  T0,
} from './fixtures';

const gbpUsdBase = DEFAULT_INSTRUMENTS.find((i) => i.symbol === 'GBP/USD')!;
const usdJpyBase = DEFAULT_INSTRUMENTS.find((i) => i.symbol === 'USD/JPY')!;

function makeCrossInstrument(
  symbol: string,
  quoteCurrency: string,
  pipSize: number,
  decimals: number
): Instrument {
  return {
    ...eur,
    symbol,
    displayName: symbol,
    quoteCurrency,
    pipSize,
    decimals,
    providerSymbol: symbol,
  };
}

function makeFlatConversionSeries(
  price: number,
  count: number = 120,
  stepMs: number = STEP,
  startTs: number = T0
): Candle[] {
  return Array.from({ length: count }, (_, i) => ({
    timestamp: startTs + i * stepMs,
    open: price,
    high: price,
    low: price,
    close: price,
    volume: 100,
  }));
}

function scaleCandles(
  candles: Candle[],
  fn: (p: number) => number,
  decimals: number
): Candle[] {
  const r = (v: number) => Number(fn(v).toFixed(decimals));
  return candles.map((c) => ({
    ...c,
    open: r(c.open),
    high: r(c.high),
    low: r(c.low),
    close: r(c.close),
  }));
}

describe('Phase 2 A1: Spread cost units in USD', () => {
  it('A1: USD/JPY 1 pip spread on ~7.52 lots charges ~50.03 USD (never 7,520) and net = gross - cost', () => {
    const rest = [
      bar(1.103, 1.1035, 1.1025, 1.1032), // entry 150.30 + 0.01 spread = 150.31; prev close 150.35 -> pipVal 6.6511 -> 7.52 lots
      bar(1.1032, 1.1055, 1.103, 1.1052), // hits TP 150.51 (+20 pips); prev close 150.32 -> pipVal 6.6525
    ];
    const jpyCandles = scaleCandles(buildCandles(rest), (p) => 150 + (p - 1.1) * 100, 3);
    const res = runWithCandles(jpyCandles, FIXTURE_STRATEGY, {
      instruments: [usdJpyBase],
      candlesBySymbol: { 'USD/JPY': jpyCandles },
      costs: { spreadPips: 1, commissionPerLotUSD: 0, slippagePips: 0 },
    });

    expect(res.totalTrades).toBe(1);
    const t = res.trades[0];
    expect(t.lots).toBeCloseTo(7.52, 2);
    // Pip value at prev close 150.32 is 1000/150.32 = 6.65247472; 1 * 6.65247472 * 7.52 = 50.0266 -> 50.03
    expect(t.costsUSD).toBeCloseTo(50.03, 0);
    expect(t.costsUSD).toBeLessThan(60);
    // Gross = 20 * (1000/150.32) * 7.52 = 1000.53 (also within 0.2% of ~999.27)
    expect(t.grossPnlUSD).toBeGreaterThan(998);
    expect(t.grossPnlUSD).toBeLessThan(1002);
    expect(t.netPnlUSD).toBeCloseTo(t.grossPnlUSD - t.costsUSD, 1);
  });
});

describe('Phase 2 A2: Quote-currency conversion via conversionCandlesBySymbol', () => {
  const gbpJpy = makeCrossInstrument('GBP/JPY', 'JPY', 0.01, 3);
  const eurGbp = makeCrossInstrument('EUR/GBP', 'GBP', 0.0001, 5);
  const eurCad = makeCrossInstrument('EUR/CAD', 'CAD', 0.0001, 5);

  it('A2.1: refuses non-USD-quote instruments when required conversion series is missing, naming the required pair', () => {
    const rest = [bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.1032, 1.1055, 1.103, 1.1052)];
    const gbpJpyCandles = scaleCandles(buildCandles(rest), (p) => 190 + (p - 1.1) * 100, 3);
    expect(() =>
      runWithCandles(gbpJpyCandles, FIXTURE_STRATEGY, {
        instruments: [gbpJpy],
        candlesBySymbol: { 'GBP/JPY': gbpJpyCandles },
      })
    ).toThrow(/USD\/JPY/);

    const eurGbpCandles = scaleCandles(buildCandles(rest), (p) => p - 0.25, 5);
    expect(() =>
      runWithCandles(eurGbpCandles, FIXTURE_STRATEGY, {
        instruments: [eurGbp],
        candlesBySymbol: { 'EUR/GBP': eurGbpCandles },
      })
    ).toThrow(/GBP\/USD/);

    const eurCadCandles = scaleCandles(buildCandles(rest), (p) => p + 0.3, 5);
    expect(() =>
      runWithCandles(eurCadCandles, FIXTURE_STRATEGY, {
        instruments: [eurCad],
        candlesBySymbol: { 'EUR/CAD': eurCadCandles },
      })
    ).toThrow(/USD\/CAD/);
  });

  it('A2.2: GBP/JPY at constant USD/JPY 150 -> pipValue 6.6667, lots 7.5, gross 1000.00, 1 pip spread cost 50.00, net 950.00', () => {
    const rest = [
      bar(1.103, 1.1035, 1.1025, 1.1032),
      bar(1.1032, 1.1055, 1.103, 1.1052),
    ];
    const gbpJpyCandles = scaleCandles(buildCandles(rest), (p) => 190 + (p - 1.1) * 100, 3);
    const res = runWithCandles(gbpJpyCandles, FIXTURE_STRATEGY, {
      instruments: [gbpJpy],
      candlesBySymbol: { 'GBP/JPY': gbpJpyCandles },
      conversionCandlesBySymbol: { 'USD/JPY': makeFlatConversionSeries(150) },
      costs: { spreadPips: 1, commissionPerLotUSD: 0, slippagePips: 0 },
    });

    expect(res.totalTrades).toBe(1);
    const t = res.trades[0];
    expect(t.lots).toBeCloseTo(7.5, 4);
    expect(t.grossPnlUSD).toBeCloseTo(1000.0, 2);
    expect(t.costsUSD).toBeCloseTo(50.0, 2);
    expect(t.netPnlUSD).toBeCloseTo(950.0, 2);
  });

  it('A2.3: EUR/GBP at constant GBP/USD 1.27 -> pipValue 12.70, lots 3.94, gross 1000.76', () => {
    const rest = [
      bar(1.103, 1.1035, 1.1025, 1.1032),
      bar(1.1032, 1.1055, 1.103, 1.1052),
    ];
    const eurGbpCandles = scaleCandles(buildCandles(rest), (p) => p - 0.25, 5);
    const res = runWithCandles(eurGbpCandles, FIXTURE_STRATEGY, {
      instruments: [eurGbp],
      candlesBySymbol: { 'EUR/GBP': eurGbpCandles },
      conversionCandlesBySymbol: { 'GBP/USD': makeFlatConversionSeries(1.27) },
    });

    expect(res.totalTrades).toBe(1);
    const t = res.trades[0];
    expect(t.lots).toBeCloseTo(3.94, 4);
    expect(t.grossPnlUSD).toBeCloseTo(1000.76, 2);
    expect(t.netPnlUSD).toBeCloseTo(1000.76, 2);
  });

  it('A2.4: EUR/CAD at constant USD/CAD 1.36 -> pipValue 7.3529, lots 6.80, gross 1000.00', () => {
    const rest = [
      bar(1.103, 1.1035, 1.1025, 1.1032),
      bar(1.1032, 1.1055, 1.103, 1.1052),
    ];
    const eurCadCandles = scaleCandles(buildCandles(rest), (p) => p + 0.3, 5);
    const res = runWithCandles(eurCadCandles, FIXTURE_STRATEGY, {
      instruments: [eurCad],
      candlesBySymbol: { 'EUR/CAD': eurCadCandles },
      conversionCandlesBySymbol: { 'USD/CAD': makeFlatConversionSeries(1.36) },
    });

    expect(res.totalTrades).toBe(1);
    const t = res.trades[0];
    expect(t.lots).toBeCloseTo(6.8, 4);
    expect(t.grossPnlUSD).toBeCloseTo(1000.0, 2);
  });

  it('A2.5: time-varying conversion rate sizes at entry-side rate (150) and converts P&L at exit-side closed rate (160) with no look-ahead into exit bar', () => {
    const rest = [
      bar(1.103, 1.1035, 1.1025, 1.1032), // entry bar 43: prev conversion close (bar 42) = 150 -> lots = 7.5
      bar(1.1032, 1.1055, 1.103, 1.1052), // exit bar 44: prev conversion close (bar 43) = 160 -> pipVal = 6.25
    ];
    const gbpJpyCandles = scaleCandles(buildCandles(rest), (p) => 190 + (p - 1.1) * 100, 3);
    const convWith200OnExit = makeFlatConversionSeries(150, 60).map((c, idx) => {
      if (idx === 43) return { ...c, close: 160 };
      if (idx >= 44) return { ...c, close: 200 };
      return c;
    });

    const res = runWithCandles(gbpJpyCandles, FIXTURE_STRATEGY, {
      instruments: [gbpJpy],
      candlesBySymbol: { 'GBP/JPY': gbpJpyCandles },
      conversionCandlesBySymbol: { 'USD/JPY': convWith200OnExit },
    });

    expect(res.totalTrades).toBe(1);
    const t = res.trades[0];
    expect(t.lots).toBeCloseTo(7.5, 4);
    // Exit at bar 44 reads bar 43 close (160), NEVER bar 44 close (200) -> 20 * (1000/160) * 7.5 = 937.50
    expect(t.grossPnlUSD).toBeCloseTo(937.5, 2);

    // Mutating bar 44 (and future) conversion close alters runHash while keeping trade P&L identical (zero look-ahead)
    const convWith120OnExit = convWith200OnExit.map((c, idx) => (idx >= 44 ? { ...c, close: 120 } : c));
    const resMutated = runWithCandles(gbpJpyCandles, FIXTURE_STRATEGY, {
      instruments: [gbpJpy],
      candlesBySymbol: { 'GBP/JPY': gbpJpyCandles },
      conversionCandlesBySymbol: { 'USD/JPY': convWith120OnExit },
    });
    expect(resMutated.trades[0].grossPnlUSD).toBeCloseTo(937.5, 2);
    expect(resMutated.runHash).not.toBe(res.runHash);
  });
});

describe('Phase 2 A3: Prop mode real state machine', () => {
  it('A3.1: +1,000 (2% of 50k) with target 800 passes at minTradingDays 1 (stops further opens) and stays IN_PROGRESS at minTradingDays 2', () => {
    const rest = [
      bar(1.103, 1.1035, 1.1025, 1.1032),
      bar(1.1032, 1.1055, 1.103, 1.1052), // Trade 1 wins +1,000 on day 1
      // A second FVG setup later that day / next day must not open once PASSED
      bar(1.1052, 1.1062, 1.105, 1.1062),
      bar(1.1062, 1.1082, 1.1051, 1.1082),
      bar(1.1082, 1.1092, 1.1067, 1.1087),
      bar(1.1087, 1.1095, 1.108, 1.1092),
    ];

    const passedRes = runWithCandles(buildCandles(rest), FIXTURE_STRATEGY, {
      propMode: {
        enabled: true,
        dailyLossLimitPercent: 5,
        maxDrawdownPercent: 10,
        trailingDrawdown: false,
        profitTargetUSD: 800,
        minTradingDays: 1,
      },
    });
    expect(passedRes.propStatus).toBe('PASSED');
    expect(passedRes.propPass).toBe(true);
    expect(passedRes.tradingDays).toBe(1);
    expect(barOf(passedRes.propEventDate!)).toBe(44);
    expect(passedRes.totalTrades).toBe(1);

    const inProgressRes = runWithCandles(buildCandles(rest), FIXTURE_STRATEGY, {
      propMode: {
        enabled: true,
        dailyLossLimitPercent: 5,
        maxDrawdownPercent: 10,
        trailingDrawdown: false,
        profitTargetUSD: 800,
        minTradingDays: 2,
      },
    });
    expect(inProgressRes.propStatus).toBe('IN_PROGRESS');
    expect(inProgressRes.propPass).toBe(true);
    expect(inProgressRes.propEventDate).toBeUndefined();
    expect(inProgressRes.tradingDays).toBe(1);
  });

  it('A3.2: -500 (-1% of 50k) with daily loss limit 0.5% triggers FAILED_DAILY_LOSS', () => {
    const rest = [
      bar(1.103, 1.1032, 1.1015, 1.1028), // stop hit on entry bar -> -500
      bar(1.1028, 1.106, 1.1027, 1.1055),
    ];
    const res = runWithCandles(buildCandles(rest), FIXTURE_STRATEGY, {
      propMode: {
        enabled: true,
        dailyLossLimitPercent: 0.5,
        maxDrawdownPercent: 10,
        trailingDrawdown: false,
        profitTargetUSD: 5000,
        minTradingDays: 1,
      },
    });
    expect(res.propStatus).toBe('FAILED_DAILY_LOSS');
    expect(res.propPass).toBe(false);
    expect(barOf(res.propEventDate!)).toBe(43);
    expect(res.tradingDays).toBe(1);
  });

  it('A3.3: two-instrument breach force-closes instrument 2 at current bar close with PROP_BREACH and stops trading', () => {
    // EUR/USD triggers FVG on bar 42, enters on bar 43 at 1.1030, loses -500 on bar 44 (low 1.1018).
    // GBP/USD triggers FVG earlier on bar 41, enters on bar 42 at 1.2030, stays open until bar 44 close at 1.2035 (+5 pips = +250 USD).
    const eurRest = [
      bar(1.103, 1.1035, 1.1025, 1.1032), // bar 43: entry 1.1030, SL 1.1020
      bar(1.1032, 1.1033, 1.1018, 1.1022), // bar 44: hits SL -> -500 -> FAILED_DAILY_LOSS
      bar(1.1022, 1.104, 1.102, 1.1035),
    ];
    const eurCandles = buildCandles(eurRest);

    const gbpBase = Array.from({ length: eurCandles.length }, (_, i) => ({
      timestamp: T0 + i * STEP,
      open: 1.2,
      high: 1.2,
      low: 1.2,
      close: 1.2,
      volume: 1,
    }));
    // Bullish FVG on GBP/USD at bars 39, 40, 41 (confirmed on bar 41)
    gbpBase[39] = { ...gbpBase[39], open: 1.2, high: 1.201, low: 1.2, close: 1.201 };
    gbpBase[40] = { ...gbpBase[40], open: 1.201, high: 1.203, low: 1.1999, close: 1.203 };
    gbpBase[41] = { ...gbpBase[41], open: 1.203, high: 1.204, low: 1.2015, close: 1.2035 };
    gbpBase[42] = { ...gbpBase[42], open: 1.203, high: 1.2035, low: 1.2025, close: 1.2032 }; // entry 1.2030, 5 lots
    gbpBase[43] = { ...gbpBase[43], open: 1.2032, high: 1.2038, low: 1.2028, close: 1.2033 };
    gbpBase[44] = { ...gbpBase[44], open: 1.2033, high: 1.204, low: 1.2029, close: 1.2035 }; // breach bar close 1.2035 (+5 pips = +250)
    gbpBase[45] = { ...gbpBase[45], open: 1.2035, high: 1.209, low: 1.203, close: 1.208 };

    const config: BacktestConfig = {
      strategy: FIXTURE_STRATEGY,
      instruments: [eur, gbpUsdBase],
      candlesBySymbol: { 'EUR/USD': eurCandles, 'GBP/USD': gbpBase },
      initialBalance: 50000,
      sizingModel: 'riskPercent',
      sizingValue: 1,
      sameBarResolution: 'stopFirst',
      costs: { spreadPips: 0, commissionPerLotUSD: 0, slippagePips: 0 },
      propMode: {
        enabled: true,
        dailyLossLimitPercent: 0.5,
        maxDrawdownPercent: 10,
        trailingDrawdown: false,
        profitTargetUSD: 5000,
        minTradingDays: 1,
      },
    };

    const res = runDeterministicBacktest(config);
    expect(res.propStatus).toBe('FAILED_DAILY_LOSS');
    expect(res.propPass).toBe(false);
    expect(barOf(res.propEventDate!)).toBe(44);
    expect(res.trades).toHaveLength(2);

    const eurTrade = res.trades.find((t) => t.symbol === 'EUR/USD')!;
    const gbpTrade = res.trades.find((t) => t.symbol === 'GBP/USD')!;
    expect(eurTrade.exitReason).toBe('STOP_LOSS');
    expect(eurTrade.netPnlUSD).toBeCloseTo(-500, 2);
    expect(gbpTrade.exitReason).toBe('PROP_BREACH');
    expect(barOf(gbpTrade.exitTime)).toBe(44);
    expect(gbpTrade.exitPrice).toBeCloseTo(1.2035, 5);
    expect(gbpTrade.netPnlUSD).toBeCloseTo(250, 2);
    expect(res.finalBalance).toBeCloseTo(49750, 2);
  });

  it('A3.4: trailing drawdown (initial 50k, 2%, +1,000 then -1,100 -> 49,900) passes static (49,000) and fails trailing (49,980)', () => {
    const baseMode = {
      enabled: true,
      dailyLossLimitPercent: 10,
      maxDrawdownPercent: 2,
      profitTargetUSD: 5000,
      minTradingDays: 2,
    };

    // Pure state machine verification
    const step1 = evaluatePropStep({
      status: 'IN_PROGRESS',
      propMode: { ...baseMode, trailingDrawdown: true },
      initialBalance: 50000,
      dailyStartBalance: 50000,
      peakClosedBalance: 51000,
      currentBalance: 51000,
      tradingDays: 1,
      timestamp: T0 + STEP,
    });
    expect(step1.status).toBe('IN_PROGRESS');

    const trailingStep2 = evaluatePropStep({
      status: 'IN_PROGRESS',
      propMode: { ...baseMode, trailingDrawdown: true },
      initialBalance: 50000,
      dailyStartBalance: 50000,
      peakClosedBalance: 51000,
      currentBalance: 49900,
      tradingDays: 2,
      timestamp: T0 + 2 * STEP,
    });
    expect(trailingStep2.status).toBe('FAILED_MAX_DRAWDOWN');
    expect(trailingStep2.propPass).toBe(false);

    const staticStep2 = evaluatePropStep({
      status: 'IN_PROGRESS',
      propMode: { ...baseMode, trailingDrawdown: false },
      initialBalance: 50000,
      dailyStartBalance: 50000,
      peakClosedBalance: 51000,
      currentBalance: 49900,
      tradingDays: 2,
      timestamp: T0 + 2 * STEP,
    });
    expect(staticStep2.status).toBe('IN_PROGRESS');
    expect(staticStep2.propPass).toBe(true);

    // End-to-end 2-trade fixture with percentInitial 1% ($500 risk):
    // Trade 1: +2R = +1,000 -> balance 51,000 (peak 51,000 -> trailing floor 49,980).
    // Trade 2: gaps -22 pips below entry -> -2.2R = -1,100 -> balance 49,900.
    const restTwoTrades = [
      // Trade 1: bars 43-44 -> +1,000
      bar(1.103, 1.1035, 1.1025, 1.1032),
      bar(1.1032, 1.1055, 1.103, 1.1052),
      // Bar 45 overlaps bar 43 high (no FVG at 45); bars 45-47 create second bullish FVG confirmed on bar 47
      bar(1.1052, 1.1062, 1.1034, 1.1062),
      bar(1.1062, 1.1082, 1.1051, 1.1082),
      bar(1.1082, 1.1092, 1.1067, 1.1087),
      // Trade 2 enters bar 48 at 1.1087 (SL 1.1077, 5 lots), gaps on bar 49 to 1.1065 (-22 pips = -1,100)
      bar(1.1087, 1.1092, 1.1082, 1.109),
      bar(1.1065, 1.1068, 1.106, 1.1062),
    ];

    const trailingRun = runWithCandles(buildCandles(restTwoTrades), FIXTURE_STRATEGY, {
      sizingModel: 'percentInitial',
      sizingValue: 1,
      propMode: { ...baseMode, trailingDrawdown: true },
    });
    expect(trailingRun.trades).toHaveLength(2);
    expect(trailingRun.trades[0].netPnlUSD).toBeCloseTo(1000, 2);
    expect(trailingRun.trades[1].netPnlUSD).toBeCloseTo(-1100, 2);
    expect(trailingRun.finalBalance).toBeCloseTo(49900, 2);
    expect(trailingRun.propStatus).toBe('FAILED_MAX_DRAWDOWN');
    expect(trailingRun.propPass).toBe(false);

    const staticRun = runWithCandles(buildCandles(restTwoTrades), FIXTURE_STRATEGY, {
      sizingModel: 'percentInitial',
      sizingValue: 1,
      propMode: { ...baseMode, trailingDrawdown: false },
    });
    expect(staticRun.finalBalance).toBeCloseTo(49900, 2);
    expect(staticRun.propStatus).toBe('IN_PROGRESS');
    expect(staticRun.propPass).toBe(true);
  });
});

describe('Phase 2 A4: lowerTimeframe same-bar resolution', () => {
  it('A4.1: refuses upfront when sameBarResolution is lowerTimeframe and LTF candles are missing', () => {
    const rest = [bar(1.103, 1.1055, 1.1015, 1.104)];
    expect(() =>
      runWithCandles(buildCandles(rest), FIXTURE_STRATEGY, {
        sameBarResolution: 'lowerTimeframe',
      })
    ).toThrow(/EUR\/USD/);
  });

  it('A4.2 & A4.3: replays ambiguous execution bar using LTF candles (SL first -> STOP_LOSS, TP first -> TAKE_PROFIT)', () => {
    const H1 = 3600_000;
    const M5 = 300_000;
    const htfRaw = [
      ...Array.from({ length: 40 }, () => bar(1.1, 1.1, 1.1, 1.1)),
      bar(1.1, 1.101, 1.1, 1.101),
      bar(1.101, 1.103, 1.0999, 1.103),
      bar(1.103, 1.104, 1.1015, 1.1035),
      bar(1.103, 1.1055, 1.1015, 1.104), // bar 43 touches BOTH SL 1.1020 and TP 1.1050
    ];
    const htfCandles: Candle[] = htfRaw.map((b, i) => ({
      timestamp: T0 + i * H1,
      open: b[0],
      high: b[1],
      low: b[2],
      close: b[3],
      volume: 1,
    }));

    const bar43Start = T0 + 43 * H1;
    const ltfStopFirst: Candle[] = [
      { timestamp: bar43Start, open: 1.103, high: 1.1032, low: 1.1018, close: 1.1021, volume: 1 },
      { timestamp: bar43Start + M5, open: 1.1021, high: 1.1055, low: 1.102, close: 1.1052, volume: 1 },
    ];
    const ltfTargetFirst: Candle[] = [
      { timestamp: bar43Start, open: 1.103, high: 1.1055, low: 1.1028, close: 1.1052, volume: 1 },
      { timestamp: bar43Start + M5, open: 1.1052, high: 1.1053, low: 1.1015, close: 1.1018, volume: 1 },
    ];

    const resSL = runWithCandles(htfCandles, FIXTURE_STRATEGY, {
      sameBarResolution: 'lowerTimeframe',
      ltfCandlesBySymbol: { 'EUR/USD': ltfStopFirst },
    });
    expect(resSL.totalTrades).toBe(1);
    expect(resSL.trades[0].exitReason).toBe('STOP_LOSS');
    expect(resSL.trades[0].exitPrice).toBeCloseTo(1.102, 5);
    expect(resSL.trades[0].netPnlUSD).toBeCloseTo(-500, 2);

    const resTP = runWithCandles(htfCandles, FIXTURE_STRATEGY, {
      sameBarResolution: 'lowerTimeframe',
      ltfCandlesBySymbol: { 'EUR/USD': ltfTargetFirst },
    });
    expect(resTP.totalTrades).toBe(1);
    expect(resTP.trades[0].exitReason).toBe('TAKE_PROFIT');
    expect(resTP.trades[0].exitPrice).toBeCloseTo(1.105, 5);
    expect(resTP.trades[0].netPnlUSD).toBeCloseTo(1000, 2);
  });
});

describe('Phase 2 A5: maxTradesPerDay per account across instruments', () => {
  it('A5: two instruments with the same-day setup and maxTradesPerDay = 1 produce exactly 1 trade', () => {
    const rest = [
      bar(1.103, 1.1035, 1.1025, 1.1032),
      bar(1.1032, 1.1055, 1.103, 1.1052),
    ];
    const eurCandles = buildCandles(rest);
    const gbpCandles = scaleCandles(eurCandles, (p) => p + 0.1, 5);
    const stratWithCap = {
      ...FIXTURE_STRATEGY,
      filters: [{ type: 'maxTradesPerDay', value: 1 }],
    };

    const res = runWithCandles(eurCandles, stratWithCap, {
      instruments: [eur, gbpUsdBase],
      candlesBySymbol: { 'EUR/USD': eurCandles, 'GBP/USD': gbpCandles },
    });

    expect(res.totalTrades).toBe(1);
  });

  it('A5.2: pending limit order on instrument 2 does not fill once instrument 1 exhausts maxTradesPerDay on that UTC day', () => {
    const eurCandles = buildCandles([
      bar(1.102, 1.103, 1.1012, 1.1018), // bar 43: limit fills at 1.10125 -> daily count = 1
      bar(1.1018, 1.104, 1.1015, 1.1033),
    ]);
    const gbpCandles = scaleCandles(
      buildCandles([
        bar(1.102, 1.103, 1.1012, 1.1018), // bar 43: limit touches midpoint, should NOT fill because EUR/USD used daily quota
        bar(1.1018, 1.104, 1.1015, 1.1033),
      ]),
      (p) => p + 0.1,
      5
    );
    const limitStrat = {
      ...FIXTURE_STRATEGY,
      entry: { ...FIXTURE_STRATEGY.entry, orderType: 'limit', limitAt: 'fvgMidpoint', expireAfterBars: 3 },
      filters: [{ type: 'maxTradesPerDay', value: 1 }],
    };

    const res = runWithCandles(eurCandles, limitStrat, {
      instruments: [eur, gbpUsdBase],
      candlesBySymbol: { 'EUR/USD': eurCandles, 'GBP/USD': gbpCandles },
    });
    expect(res.totalTrades).toBe(1);
    expect(res.trades[0].symbol).toBe('EUR/USD');
  });
});

describe('Phase 2 edge cases: conversion errors, prop terminal states, SELL LTF replay', () => {
  it('throws on invalid conversion rate or conversion series starting after execution bar', () => {
    const eurAud = makeCrossInstrument('EUR/AUD', 'AUD', 0.0001, 5);
    const rest = [bar(1.103, 1.1035, 1.1025, 1.1032), bar(1.1032, 1.1055, 1.103, 1.1052)];
    const audCandles = scaleCandles(buildCandles(rest), (p) => p + 0.5, 5);
    // Late conversion series starting after all execution bars
    const lateConv = makeFlatConversionSeries(0.65, 10, STEP, T0 + 100 * STEP);
    expect(() =>
      runWithCandles(audCandles, FIXTURE_STRATEGY, {
        instruments: [eurAud],
        candlesBySymbol: { 'EUR/AUD': audCandles },
        conversionCandlesBySymbol: { 'AUD/USD': lateConv },
      })
    ).toThrow(/AUD\/USD/);
  });

  it('evaluatePropStep preserves DISABLED, PASSED, and FAILED states idempotently', () => {
    const baseMode = {
      enabled: true,
      dailyLossLimitPercent: 5,
      maxDrawdownPercent: 10,
      trailingDrawdown: false,
      profitTargetUSD: 1000,
      minTradingDays: 1,
    };
    expect(
      evaluatePropStep({
        status: 'DISABLED',
        propMode: { ...baseMode, enabled: false },
        initialBalance: 50000,
        dailyStartBalance: 50000,
        peakClosedBalance: 50000,
        currentBalance: 40000,
        tradingDays: 1,
        timestamp: T0,
      }).status
    ).toBe('DISABLED');
    expect(
      evaluatePropStep({
        status: 'PASSED',
        propMode: baseMode,
        initialBalance: 50000,
        dailyStartBalance: 50000,
        peakClosedBalance: 52000,
        currentBalance: 51500,
        tradingDays: 2,
        timestamp: T0,
      }).status
    ).toBe('PASSED');
    expect(
      evaluatePropStep({
        status: 'FAILED_DAILY_LOSS',
        propMode: baseMode,
        initialBalance: 50000,
        dailyStartBalance: 50000,
        peakClosedBalance: 50000,
        currentBalance: 49500,
        tradingDays: 1,
        timestamp: T0,
      }).propPass
    ).toBe(false);
  });

  it('replays SELL lowerTimeframe ambiguous bar (TP first vs SL first, and LTF window missing fallback)', () => {
    const H1 = 3600_000;
    const M5 = 300_000;
    const mirror = (c: Candle): Candle => ({
      ...c,
      open: Number((2.2 - c.open).toFixed(5)),
      high: Number((2.2 - c.low).toFixed(5)),
      low: Number((2.2 - c.high).toFixed(5)),
      close: Number((2.2 - c.close).toFixed(5)),
    });
    const htfCandles = buildCandles([bar(1.103, 1.1055, 1.1015, 1.104)]).map((c, i) =>
      mirror({ ...c, timestamp: T0 + i * H1 })
    );
    const shortStrat = { ...FIXTURE_STRATEGY, entry: { ...FIXTURE_STRATEGY.entry, direction: 'short' } };
    const bar43Start = T0 + 43 * H1;

    // Mirrored SELL enters at 1.0970, SL at 1.0980, TP at 1.0950
    const ltfTpFirst: Candle[] = [
      { timestamp: bar43Start, open: 1.097, high: 1.0972, low: 1.0948, close: 1.095, volume: 1 },
      { timestamp: bar43Start + M5, open: 1.095, high: 1.0985, low: 1.0949, close: 1.0982, volume: 1 },
    ];
    const resSellTP = runWithCandles(htfCandles, shortStrat, {
      sameBarResolution: 'lowerTimeframe',
      ltfCandlesBySymbol: { 'EUR/USD': ltfTpFirst },
    });
    expect(resSellTP.trades[0].exitReason).toBe('TAKE_PROFIT');
    expect(resSellTP.trades[0].netPnlUSD).toBeCloseTo(1000, 2);

    // Conservative fallback when LTF series has no bars inside ambiguous HTF bar window
    const resMissingWindow = runWithCandles(htfCandles, shortStrat, {
      sameBarResolution: 'lowerTimeframe',
      ltfCandlesBySymbol: { 'EUR/USD': [{ timestamp: T0, open: 1.097, high: 1.097, low: 1.097, close: 1.097, volume: 1 }] },
    });
    expect(resMissingWindow.trades[0].exitReason).toBe('STOP_LOSS');
  });
});
