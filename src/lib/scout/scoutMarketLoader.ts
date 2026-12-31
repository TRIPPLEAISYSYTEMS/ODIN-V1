import type { CandleData } from '../indicators';
import type { Timeframe, UserSettings } from '../../types/trade';
import { getAllUserDatasetsFromIDB } from '../db';
import { requestMarketCandles } from '../marketData/clientMarketRouter';
import { parseIntervalToMs, resampleCandles } from '../marketData/resampler';
import type { Candle } from '../marketData/qualityReport';

function normalizeSymbolKey(sym: string): string {
  return (sym || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function toCandleData(bars: Candle[]): CandleData[] {
  return bars
    .filter((b) => Number.isFinite(b.timestamp) && Number.isFinite(b.close))
    .sort((a, b) => a.timestamp - b.timestamp)
    .map((b) => ({
      timestamp: b.timestamp,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume ?? 0,
    }));
}

export interface LoadedPairCandles {
  htfCandles: CandleData[];
  ltfCandles: CandleData[];
  dataSource: 'LIVE' | 'CACHED' | 'RESAMPLED';
  keySlot?: 'PRIMARY' | 'BACKUP';
  error?: string;
}

/**
 * Loads paired HTF + LTF candles for a symbol using configured live market data feed
 * (TwelveData / OANDA) first, with graceful fallback to cached IndexedDB datasets
 * and automatic resampling when only a lower-timeframe dataset is cached.
 */
export async function loadScoutCandlesForPair(params: {
  pair: string;
  htfTimeframe: Timeframe;
  ltfTimeframe: Timeframe;
  settings: UserSettings;
  cachedDatasets?: Awaited<ReturnType<typeof getAllUserDatasetsFromIDB>>;
}): Promise<LoadedPairCandles> {
  const { pair, htfTimeframe, ltfTimeframe, settings } = params;
  const hasLiveProvider = Boolean(
    settings.marketDataConfig?.provider && settings.marketDataConfig.provider !== 'NONE'
  );

  let liveError: string | undefined;

  if (hasLiveProvider) {
    try {
      const [ltfRes, htfRes] = await Promise.all([
        requestMarketCandles({ symbol: pair, interval: ltfTimeframe }, settings, { keyRole: 'scout_scan' }),
        requestMarketCandles({ symbol: pair, interval: htfTimeframe }, settings, { keyRole: 'scout_scan' }),
      ]);
      const keySlot = ltfRes.keySlot || htfRes.keySlot;

      if (ltfRes.ok && ltfRes.candles.length >= 15) {
        const ltfBars = ltfRes.candles.slice(-300);
        if (htfRes.ok && htfRes.candles.length >= 15) {
          return {
            ltfCandles: toCandleData(ltfBars),
            htfCandles: toCandleData(htfRes.candles.slice(-250)),
            dataSource: 'LIVE',
            ...(keySlot ? { keySlot } : {}),
          };
        }
        // Resample HTF from LTF bars if HTF call failed or returned too few bars
        const resampledHtf = resampleCandles(ltfRes.candles, htfTimeframe);
        return {
          ltfCandles: toCandleData(ltfBars),
          htfCandles: toCandleData(resampledHtf.slice(-250)),
          dataSource: 'RESAMPLED',
          ...(keySlot ? { keySlot } : {}),
        };
      }
      liveError = ltfRes.error || htfRes.error;
    } catch (err: any) {
      liveError = err?.message || 'Live market feed request failed.';
    }
  }

  // Fallback: inspect cached IndexedDB datasets (imported CSVs or prior downloads)
  try {
    const datasets = params.cachedDatasets ?? (await getAllUserDatasetsFromIDB());
    const targetKey = normalizeSymbolKey(pair);
    const matching = datasets.filter(
      (ds) => normalizeSymbolKey(ds.symbol) === targetKey && Array.isArray(ds.candles) && ds.candles.length >= 15
    );

    if (matching.length > 0) {
      const ltfMs = parseIntervalToMs(ltfTimeframe) ?? 300_000;
      const htfMs = parseIntervalToMs(htfTimeframe) ?? 3_600_000;

      // Exact interval match if available, otherwise pick finest resolution available
      const sorted = [...matching].sort(
        (a, b) => (parseIntervalToMs(a.interval || '') ?? 999_999_999) - (parseIntervalToMs(b.interval || '') ?? 999_999_999)
      );
      const exactLtf = sorted.find((d) => (parseIntervalToMs(d.interval || '') ?? -1) === ltfMs);
      const exactHtf = sorted.find((d) => (parseIntervalToMs(d.interval || '') ?? -1) === htfMs);

      const baseLtf = exactLtf ?? sorted[0];
      const baseLtfMs = parseIntervalToMs(baseLtf.interval || '') ?? ltfMs;

      const ltfCandlesRaw =
        baseLtfMs < ltfMs ? resampleCandles(baseLtf.candles, ltfTimeframe) : baseLtf.candles;

      let htfCandlesRaw: Candle[];
      let source: 'CACHED' | 'RESAMPLED' = 'CACHED';
      if (exactHtf) {
        htfCandlesRaw = exactHtf.candles;
      } else {
        htfCandlesRaw = resampleCandles(baseLtf.candles, htfTimeframe);
        source = 'RESAMPLED';
      }

      if (ltfCandlesRaw.length >= 10) {
        return {
          ltfCandles: toCandleData(ltfCandlesRaw.slice(-300)),
          htfCandles: toCandleData((htfCandlesRaw.length >= 10 ? htfCandlesRaw : ltfCandlesRaw).slice(-250)),
          dataSource: source,
        };
      }
    }
  } catch {
    // Fall through to error return
  }

  return {
    htfCandles: [],
    ltfCandles: [],
    dataSource: 'CACHED',
    error:
      liveError ||
      'No live feed or cached candle dataset found for this pair. Connect TwelveData/OANDA in Settings or import CSV data in Backtest Lab.',
  };
}
