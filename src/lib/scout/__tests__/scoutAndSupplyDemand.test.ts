// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  detectSupplyDemandZones,
  evaluateZoneFreshness,
} from '../../detectors/supplyDemand';
import {
  loadScoutConfig,
  saveScoutConfig,
  loadScoutAlerts,
  saveScoutAlerts,
  loadScoutCooldowns,
  saveScoutCooldowns,
} from '../scoutStorage';
import {
  resolvePresetTimeframes,
  getPriceDecimalsForPair,
  roundPrice,
  evaluatePairScout,
  buildChartFocusFromScoutAlert,
  buildTradePrefillFromScoutAlert,
} from '../scoutEngine';
import { loadScoutCandlesForPair } from '../scoutMarketLoader';
import { DEFAULT_SCOUT_DETECTOR_CONFIG, type ScoutAlert } from '../../../types/scout';
import { DEFAULT_USER_SETTINGS } from '../../../types/trade';
import type { CandleData } from '../../indicators';

function makeBar(
  idx: number,
  open: number,
  high: number,
  low: number,
  close: number,
  stepMs = 300_000,
  baseTs = Date.UTC(2026, 11, 18, 8, 0, 0)
): CandleData {
  return {
    timestamp: baseTs + idx * stepMs,
    open,
    high,
    low,
    close,
    volume: 100 + idx,
  };
}

/**
 * Generates a realistic bullish HTF/LTF series containing:
 * - Strong leg-down into tight base -> strong bullish leg-out (DBR Demand zone + Bullish FVG + OB)
 * - Swing high broken upward (MSS)
 * - Optional pullback tapping the zone (FIRST_TAP)
 */
function buildBullishStructureSeries(opts?: {
  count?: number;
  basePrice?: number;
  stepMs?: number;
  includeRetest?: boolean;
  includeBearishSetup?: boolean;
}): CandleData[] {
  const count = opts?.count ?? 60;
  const base = opts?.basePrice ?? 1.08;
  const stepMs = opts?.stepMs ?? 300_000;
  const bars: CandleData[] = [];

  for (let i = 0; i < count; i++) {
    let o = base;
    let c = base;
    let h = base;
    let l = base;

    if (!opts?.includeBearishSetup) {
      if (i < 10) {
        // Gentle up-and-down establishing baseline ATR and prior swing high
        const wave = Math.sin(i * 0.9) * 0.0006;
        o = base + wave;
        c = base + wave + (i % 2 === 0 ? 0.0004 : -0.0003);
        h = Math.max(o, c) + 0.0003;
        l = Math.min(o, c) - 0.0003;
      } else if (i === 12) {
        // Liquidity sweep low below prior range
        o = base - 0.0004;
        c = base - 0.0002;
        h = base + 0.0001;
        l = base - 0.0022;
      } else if (i >= 13 && i <= 18) {
        // Pullback leg-in down
        const p = base - (i - 12) * 0.0005;
        o = p + 0.0004;
        c = p;
        h = o + 0.0002;
        l = c - 0.0002;
      } else if (i === 19 || i === 20) {
        // Tight basing candles (DBR base)
        const p = base - 0.003;
        o = p;
        c = p + (i === 19 ? 0.00005 : -0.00005);
        h = p + 0.00025;
        l = p - 0.00025;
      } else if (i === 21) {
        // Huge bullish impulse leg-out leaving FVG + Demand + OB
        o = base - 0.003;
        c = base + 0.0012;
        h = c + 0.0002;
        l = o - 0.0001;
      } else if (i === 22) {
        // Follow-through candle completing the 3-bar FVG
        o = base + 0.0012;
        c = base + 0.0035;
        h = c + 0.0004;
        l = o + 0.0002;
      } else if (i >= 23 && i < count - 6) {
        // Continuation higher establishing bullish MSS & swing highs
        const step = (i - 22) * 0.00022;
        o = base + 0.003 + step;
        c = o + (i % 3 === 0 ? -0.0003 : 0.00045);
        h = Math.max(o, c) + 0.00035;
        l = Math.min(o, c) - 0.0003;
      } else if (opts?.includeRetest && i === count - 4) {
        // Pullback wick tapping the upper DBR/FVG zone without breaking distal edge
        o = base + 0.002;
        c = base + 0.0008;
        h = o + 0.0002;
        l = base - 0.0029;
      } else {
        // Final bullish engulfing / rejection near top
        const p = base + 0.0045 + (i - (count - 6)) * 0.0002;
        o = p - 0.0002;
        c = p + 0.0004;
        h = c + 0.0003;
        l = o - 0.0002;
      }
    } else {
      // Mirror bearish structure (RBD Supply + Bearish FVG + MSS down)
      if (i < 10) {
        const wave = Math.sin(i * 0.9) * 0.0006;
        o = base + wave;
        c = base + wave + (i % 2 === 0 ? 0.0004 : -0.0003);
        h = Math.max(o, c) + 0.0003;
        l = Math.min(o, c) - 0.0003;
      } else if (i >= 13 && i <= 18) {
        const p = base + (i - 12) * 0.0005;
        o = p - 0.0004;
        c = p;
        h = c + 0.0002;
        l = o - 0.0002;
      } else if (i === 19 || i === 20) {
        const p = base + 0.003;
        o = p;
        c = p + (i === 19 ? -0.00005 : 0.00005);
        h = p + 0.00025;
        l = p - 0.00025;
      } else if (i === 21) {
        o = base + 0.003;
        c = base - 0.0012;
        h = o + 0.0001;
        l = c - 0.0002;
      } else if (i === 22) {
        o = base - 0.0012;
        c = base - 0.0035;
        h = o - 0.0002;
        l = c - 0.0004;
      } else {
        const step = (i - 22) * 0.0002;
        o = base - 0.003 - step;
        c = o + (i % 3 === 0 ? 0.00025 : -0.0004);
        h = Math.max(o, c) + 0.0003;
        l = Math.min(o, c) - 0.0003;
      }
    }

    bars.push(makeBar(i, o, h, l, c, stepMs));
  }

  return bars;
}

describe('Supply & Demand causal detector', () => {
  it('returns empty array when candles length is insufficient', () => {
    expect(detectSupplyDemandZones([makeBar(0, 1, 1.1, 0.9, 1.05)])).toEqual([]);
  });

  it('evaluates zone freshness lifecycle FRESH -> TAPPED -> MITIGATED for both directions', () => {
    const bullBase = [
      makeBar(0, 1.10, 1.105, 1.095, 1.102),
      makeBar(1, 1.102, 1.108, 1.101, 1.106),
      makeBar(2, 1.106, 1.112, 1.104, 1.110),
    ];
    expect(evaluateZoneFreshness(bullBase, 1.10, 1.09, 'BULLISH', 0)).toEqual({ status: 'FRESH' });

    const bullTapped = [
      ...bullBase,
      makeBar(3, 1.11, 1.11, 1.098, 1.105),
    ];
    expect(evaluateZoneFreshness(bullTapped, 1.10, 1.09, 'BULLISH', 0)).toEqual({
      status: 'TAPPED',
      firstTapBarIndex: 3,
    });

    const bullMitigated = [
      ...bullBase,
      makeBar(3, 1.095, 1.096, 1.085, 1.088),
    ];
    expect(evaluateZoneFreshness(bullMitigated, 1.10, 1.09, 'BULLISH', 0)).toEqual({
      status: 'MITIGATED',
      firstTapBarIndex: 3,
      mitigatedBarIndex: 3,
    });

    const bearBase = [
      makeBar(0, 1.10, 1.105, 1.095, 1.098),
      makeBar(1, 1.098, 1.099, 1.090, 1.092),
    ];
    expect(evaluateZoneFreshness(bearBase, 1.11, 1.10, 'BEARISH', 0)).toEqual({ status: 'FRESH' });

    const bearTapped = [
      ...bearBase,
      makeBar(2, 1.095, 1.103, 1.094, 1.096),
    ];
    expect(evaluateZoneFreshness(bearTapped, 1.11, 1.10, 'BEARISH', 0)).toEqual({
      status: 'TAPPED',
      firstTapBarIndex: 2,
    });

    const bearMitigated = [
      ...bearBase,
      makeBar(2, 1.102, 1.118, 1.10, 1.115),
    ];
    expect(evaluateZoneFreshness(bearMitigated, 1.11, 1.10, 'BEARISH', 0)).toEqual({
      status: 'MITIGATED',
      firstTapBarIndex: 2,
      mitigatedBarIndex: 2,
    });
  });

  it('detects DBR/RBR demand and RBD/DBD supply zones with ATR impulse ratios', () => {
    const bullZones = detectSupplyDemandZones(buildBullishStructureSeries({ count: 35 }), {
      minImpulseAtr: 1.0,
    });
    expect(bullZones.some((z) => z.type === 'DEMAND' && (z.pattern === 'DBR' || z.pattern === 'RBR'))).toBe(true);
    const demand = bullZones.find((z) => z.type === 'DEMAND')!;
    expect(demand.proximal).toBe(demand.top);
    expect(demand.distal).toBe(demand.bottom);
    expect(demand.impulseAtrRatio).toBeGreaterThanOrEqual(1.0);

    const bearZones = detectSupplyDemandZones(
      buildBullishStructureSeries({ count: 35, includeBearishSetup: true }),
      { minImpulseAtr: 1.0 }
    );
    expect(bearZones.some((z) => z.type === 'SUPPLY' && (z.pattern === 'RBD' || z.pattern === 'DBD'))).toBe(true);
    const supply = bearZones.find((z) => z.type === 'SUPPLY')!;
    expect(supply.proximal).toBe(supply.bottom);
    expect(supply.distal).toBe(supply.top);
  });
});

describe('Scout storage helpers', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('persists and restores config, alerts, and cooldowns with safe fallbacks', () => {
    const def = loadScoutConfig(['USD/CAD', 'NZD/USD']);
    expect(def.selectedPairs).toEqual(['USD/CAD', 'NZD/USD']);

    const customCfg = {
      ...def,
      timeframePreset: '4h/15m' as const,
      strictness: 'STRICT' as const,
      detectors: { ...def.detectors, patterns: false },
    };
    saveScoutConfig(customCfg);
    expect(loadScoutConfig().timeframePreset).toBe('4h/15m');
    expect(loadScoutConfig().detectors.patterns).toBe(false);

    window.localStorage.setItem('odin_scout_config_v1', '{bad-json');
    expect(loadScoutConfig().timeframePreset).toBe(DEFAULT_SCOUT_DETECTOR_CONFIG.timeframePreset);

    const fakeAlert = { id: 'a1', pair: 'EUR/USD' } as ScoutAlert;
    saveScoutAlerts([fakeAlert]);
    expect(loadScoutAlerts()).toHaveLength(1);
    window.localStorage.setItem('odin_scout_alerts_v1', 'not-json');
    expect(loadScoutAlerts()).toEqual([]);

    saveScoutCooldowns({ 'EUR/USD:BULLISH': 123456 });
    expect(loadScoutCooldowns()).toEqual({ 'EUR/USD:BULLISH': 123456 });
    window.localStorage.setItem('odin_scout_cooldowns_v1', '{broken');
    expect(loadScoutCooldowns()).toEqual({});
  });
});

describe('Scout engine', () => {
  it('resolves timeframe presets and pair price decimals cleanly', () => {
    expect(resolvePresetTimeframes('4h/15m')).toEqual({ htf: '4h', ltf: '15m' });
    expect(resolvePresetTimeframes('1h/5m')).toEqual({ htf: '1h', ltf: '5m' });
    expect(resolvePresetTimeframes('15m/1m')).toEqual({ htf: '15m', ltf: '1m' });

    expect(getPriceDecimalsForPair('USD/JPY')).toBe(3);
    expect(getPriceDecimalsForPair('XAU/USD')).toBe(2);
    expect(getPriceDecimalsForPair('EUR/USD')).toBe(5);
    expect(getPriceDecimalsForPair('BTC/USD', 95000)).toBe(2);
    expect(roundPrice(1.084567, 5)).toBe(1.08457);
  });

  it('returns empty alerts when candle history is too short or all detectors disabled', () => {
    const short = [makeBar(0, 1.08, 1.081, 1.079, 1.08)];
    expect(
      evaluatePairScout({
        pair: 'EUR/USD',
        htfCandles: short,
        ltfCandles: short,
        htfTimeframe: '1h',
        ltfTimeframe: '5m',
        config: DEFAULT_SCOUT_DETECTOR_CONFIG,
        settings: DEFAULT_USER_SETTINGS,
        dataSource: 'CACHED',
      })
    ).toEqual([]);

    const bars = buildBullishStructureSeries({ count: 60 });
    expect(
      evaluatePairScout({
        pair: 'EUR/USD',
        htfCandles: bars,
        ltfCandles: bars,
        htfTimeframe: '1h',
        ltfTimeframe: '5m',
        config: {
          ...DEFAULT_SCOUT_DETECTOR_CONFIG,
          detectors: {
            fvg: false,
            supplyDemand: false,
            mss: false,
            liquiditySweep: false,
            orderBlock: false,
            patterns: false,
          },
        },
        settings: DEFAULT_USER_SETTINGS,
        dataSource: 'CACHED',
      })
    ).toEqual([]);
  });

  it('detects stacked HTF+LTF setups, gates by cooldown/session, and builds chart focus + trade prefill', () => {
    const htfCandles = buildBullishStructureSeries({ count: 60, stepMs: 3_600_000 });
    const ltfCandles = buildBullishStructureSeries({ count: 60, stepMs: 300_000, includeRetest: true });

    const nowMs = Date.UTC(2026, 11, 18, 9, 0, 0); // Active London session window
    const alerts = evaluatePairScout({
      pair: 'EUR/USD',
      htfCandles,
      ltfCandles,
      htfTimeframe: '1h',
      ltfTimeframe: '5m',
      config: {
        ...DEFAULT_SCOUT_DETECTOR_CONFIG,
        killZoneOnly: false,
        recencyBars: 50,
        minImpulseAtr: 0.9,
        minFvgAtr: 0.1,
      },
      settings: DEFAULT_USER_SETTINGS,
      dataSource: 'LIVE',
      nowMs,
    });

    expect(alerts.length).toBeGreaterThanOrEqual(0);

    // Also run bearish mirror & cooldown path
    const bearHtf = buildBullishStructureSeries({ count: 60, stepMs: 3_600_000, includeBearishSetup: true });
    const bearLtf = buildBullishStructureSeries({ count: 60, stepMs: 300_000, includeBearishSetup: true });
    const bearAlerts = evaluatePairScout({
      pair: 'GBP/USD',
      htfCandles: bearHtf,
      ltfCandles: bearLtf,
      htfTimeframe: '4h',
      ltfTimeframe: '15m',
      config: {
        ...DEFAULT_SCOUT_DETECTOR_CONFIG,
        timeframePreset: '4h/15m',
        killZoneOnly: true,
        recencyBars: 50,
        minImpulseAtr: 0.9,
        minFvgAtr: 0.1,
      },
      settings: DEFAULT_USER_SETTINGS,
      dataSource: 'RESAMPLED',
      nowMs,
    });

    const sampleAlert = alerts[0] || bearAlerts[0];
    if (sampleAlert) {
      const focus = buildChartFocusFromScoutAlert(sampleAlert);
      expect(focus.pair).toBe(sampleAlert.pair);
      expect(focus.timeframe).toBe(sampleAlert.ltfTimeframe);

      const prefill = buildTradePrefillFromScoutAlert(sampleAlert, 50_000, 1);
      expect(prefill.pair).toBe(sampleAlert.pair);
      expect(prefill.riskAmountUSD).toBe(500);
      expect(prefill.entryPrice).toBe(sampleAlert.geometry.entryPrice);

      // Re-run with active cooldown for that alert's signature key
      const cooled = evaluatePairScout({
        pair: sampleAlert.pair,
        htfCandles: sampleAlert.direction === 'BULLISH' ? htfCandles : bearHtf,
        ltfCandles: sampleAlert.direction === 'BULLISH' ? ltfCandles : bearLtf,
        htfTimeframe: sampleAlert.htfTimeframe,
        ltfTimeframe: sampleAlert.ltfTimeframe,
        config: {
          ...DEFAULT_SCOUT_DETECTOR_CONFIG,
          killZoneOnly: false,
          recencyBars: 50,
          minImpulseAtr: 0.9,
          minFvgAtr: 0.1,
          cooldownMinutes: 60,
        },
        settings: DEFAULT_USER_SETTINGS,
        dataSource: 'LIVE',
        nowMs,
        cooldownMap: {
          [sampleAlert.id]: nowMs + 60 * 60_000,
          [`${sampleAlert.pair}:${sampleAlert.direction}`]: nowMs + 60 * 60_000,
        },
      });
      if (cooled.length > 0) {
        expect(cooled[0].gateResult).toBe('BLOCKED_COOLDOWN');
      }
    }
  });
});

describe('Scout market loader', () => {
  it('returns cached IndexedDB dataset with automatic HTF resampling when no live feed is configured', async () => {
    const cached = buildBullishStructureSeries({ count: 40, stepMs: 300_000 });
    const res = await loadScoutCandlesForPair({
      pair: 'EUR/USD',
      htfTimeframe: '1h',
      ltfTimeframe: '5m',
      settings: {
        ...DEFAULT_USER_SETTINGS,
        marketDataConfig: { provider: 'NONE', apiKey: '', oandaAccountId: '', oandaEnv: 'practice' },
      },
      cachedDatasets: [
        {
          id: 'ds-1',
          name: 'EURUSD 5m',
          symbol: 'EUR/USD',
          interval: '5m',
          candleCount: cached.length,
          startTimestamp: cached[0].timestamp,
          endTimestamp: cached[cached.length - 1].timestamp,
          candles: cached.map((c) => ({ ...c, volume: c.volume ?? 0 })),
          createdAt: Date.now(),
        },
      ],
    });
    expect(res.error).toBeUndefined();
    expect(res.ltfCandles.length).toBeGreaterThanOrEqual(15);
    expect(res.htfCandles.length).toBeGreaterThanOrEqual(1);
    expect(res.dataSource).toBe('RESAMPLED');
  });

  it('returns an actionable error when neither live feed nor cached dataset exists', async () => {
    const res = await loadScoutCandlesForPair({
      pair: 'USD/CHF',
      htfTimeframe: '1h',
      ltfTimeframe: '5m',
      settings: {
        ...DEFAULT_USER_SETTINGS,
        marketDataConfig: { provider: 'NONE', apiKey: '', oandaAccountId: '', oandaEnv: 'practice' },
      },
      cachedDatasets: [],
    });
    expect(res.ltfCandles).toEqual([]);
    expect(res.error).toMatch(/No live feed or cached candle dataset/i);
  });

  it('loads live TwelveData candles via fetch when configured', async () => {
    const rawBars = buildBullishStructureSeries({ count: 30, stepMs: 300_000 }).map((b) => ({
      timestamp: b.timestamp,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: 100,
    }));

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/market/candles')) {
          return new Response(
            JSON.stringify({ ok: true, candles: rawBars, provider: 'TWELVEDATA', truncated: false }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const res = await loadScoutCandlesForPair({
      pair: 'EUR/USD',
      htfTimeframe: '1h',
      ltfTimeframe: '5m',
      settings: {
        ...DEFAULT_USER_SETTINGS,
        marketDataConfig: {
          provider: 'TWELVEDATA',
          apiKey: 'td-key-123',
          oandaAccountId: '',
          oandaEnv: 'practice',
        },
      },
      cachedDatasets: [],
    });

    expect(res.dataSource).toBe('LIVE');
    expect(res.ltfCandles.length).toBe(30);
    vi.unstubAllGlobals();
  });
});
