import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { createSafeMeasureElement, observeVirtualRectWithFallback } from '../lib/virtualRectObserver';
import { useTrading } from '../context/TradingContext';
import { useInstruments } from '../lib/instruments/useInstruments';
import { getAllUserDatasetsFromIDB } from '../lib/db';
import { calculateEMA, calculateRSI, calculateATR } from '../lib/indicators';
import { requestMarketQuotes } from '../lib/marketData/clientMarketRouter';
import { getManualCalendarEvents } from '../lib/calendar/economicCalendar';
import {
  Search,
  LayoutGrid,
  Table2,
  Calendar,
  Building2,
  ArrowUpRight,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';

interface ScreenerRow {
  symbol: string;
  displayName: string;
  assetClass: string;
  lastPrice: number | null;
  changePct: number | null;
  rsi14: number | null;
  atr14: number | null;
  trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  barsLoaded: number;
  dataSource: 'LIVE_QUOTE' | 'CACHED_DATASET' | 'UNCONFIGURED';
}

export const MarketScreenerView: React.FC = () => {
  const { settings, setSelectedPair, setActiveTab, openSettingsSection } = useTrading();
  const { activeInstruments } = useInstruments();

  const [subView, setSubView] = useState<'SCREENER' | 'HEATMAP' | 'FUNDAMENTALS_OPTIONS'>('SCREENER');
  const [searchTerm, setSearchTerm] = useState('');
  const [assetFilter, setAssetFilter] = useState<string>('ALL');
  const [trendFilter, setTrendFilter] = useState<'ALL' | 'BULLISH' | 'BEARISH'>('ALL');
  const [rsiFilter, setRsiFilter] = useState<'ALL' | 'OVERSOLD' | 'OVERBOUGHT'>('ALL');

  const [liveQuotes, setLiveQuotes] = useState<Record<string, { price: number; changePct?: number }>>({});
  const [datasetStats, setDatasetStats] = useState<
    Record<string, { price: number; changePct: number; rsi: number | null; atr: number | null; trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL'; count: number }>
  >({});
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [feedMessage, setFeedMessage] = useState<string | null>(null);

  const calendarEvents = useMemo(() => getManualCalendarEvents(), []);

  const refreshMarketScan = async () => {
    setIsRefreshing(true);
    setFeedMessage(null);

    try {
      const datasets = await getAllUserDatasetsFromIDB();
      const computed: typeof datasetStats = {};
      for (const ds of datasets) {
        if (!ds.candles || ds.candles.length < 2) continue;
        const bars = ds.candles;
        const last = bars[bars.length - 1];
        const prev = bars[bars.length - 2];
        const chg = prev.close > 0 ? ((last.close - prev.close) / prev.close) * 100 : 0;
        const closes = bars.map((b) => b.close);
        const ema20 = calculateEMA(closes, 20);
        const rsi14 = calculateRSI(closes, 14);
        const atr14 = calculateATR(bars, 14);
        const lastEma = ema20[bars.length - 1] ?? null;
        const lastRsi = rsi14[bars.length - 1] ?? null;
        const lastAtr = atr14[bars.length - 1] ?? null;
        const trend =
          lastEma === null
            ? 'NEUTRAL'
            : last.close > lastEma
            ? 'BULLISH'
            : last.close < lastEma
            ? 'BEARISH'
            : 'NEUTRAL';
        computed[ds.symbol] = {
          price: last.close,
          changePct: chg,
          rsi: lastRsi,
          atr: lastAtr,
          trend,
          count: bars.length,
        };
      }
      setDatasetStats(computed);
    } catch {}

    try {
      const symsList = activeInstruments.slice(0, 12).map((i) => i.symbol);
      const result = await requestMarketQuotes(symsList, settings);
      if (!result.ok) {
        setFeedMessage(
          result.error || 'Live quote provider not configured — displaying local cached dataset metrics & metadata.'
        );
      } else {
        const nextQuotes: Record<string, { price: number; changePct?: number }> = {};
        for (const q of result.quotes) {
          if (typeof q.price === 'number') {
            const prev = typeof q.prevPrice === 'number' && q.prevPrice > 0 ? q.prevPrice : undefined;
            nextQuotes[q.symbol] = {
              price: q.price,
              changePct: prev ? ((q.price - prev) / prev) * 100 : undefined,
            };
          }
        }
        setLiveQuotes(nextQuotes);
      }
    } catch {
      setFeedMessage('Live quote provider offline — displaying local cached dataset metrics & metadata.');
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    refreshMarketScan();
  }, [activeInstruments.length]);

  const rows: ScreenerRow[] = useMemo(() => {
    return activeInstruments.map((inst) => {
      const live = liveQuotes[inst.symbol];
      const cached = datasetStats[inst.symbol];
      return {
        symbol: inst.symbol,
        displayName: inst.displayName,
        assetClass: inst.assetClass,
        lastPrice: live?.price ?? cached?.price ?? null,
        changePct: live?.changePct ?? cached?.changePct ?? null,
        rsi14: cached?.rsi ?? null,
        atr14: cached?.atr ?? null,
        trend: cached?.trend ?? 'NEUTRAL',
        barsLoaded: cached?.count ?? 0,
        dataSource: live ? 'LIVE_QUOTE' : cached ? 'CACHED_DATASET' : 'UNCONFIGURED',
      };
    });
  }, [activeInstruments, liveQuotes, datasetStats]);

  const assetClasses = useMemo(() => ['ALL', ...Array.from(new Set(rows.map((r) => r.assetClass)))], [rows]);

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (assetFilter !== 'ALL' && r.assetClass !== assetFilter) return false;
      if (trendFilter !== 'ALL' && r.trend !== trendFilter) return false;
      if (rsiFilter === 'OVERSOLD' && (r.rsi14 === null || r.rsi14 >= 30)) return false;
      if (rsiFilter === 'OVERBOUGHT' && (r.rsi14 === null || r.rsi14 <= 70)) return false;
      if (
        searchTerm &&
        !r.symbol.toLowerCase().includes(searchTerm.toLowerCase()) &&
        !r.displayName.toLowerCase().includes(searchTerm.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [rows, assetFilter, trendFilter, rsiFilter, searchTerm]);

  const openInChart = (symbol: string) => {
    setSelectedPair(symbol);
    setActiveTab('charts');
  };

  const screenerScrollRef = useRef<HTMLDivElement | null>(null);
  const screenerVirtualizer = useVirtualizer({
    count: subView === 'SCREENER' ? filteredRows.length : 0,
    getScrollElement: () => screenerScrollRef.current,
    estimateSize: () => 56,
    overscan: 8,
    initialRect: { width: 1200, height: 560 },
    observeElementRect: (inst, cb) => observeVirtualRectWithFallback(inst, cb, { width: 1200, height: 560 }),
    measureElement: createSafeMeasureElement(56),
  });

  const virtualScreenerItems = screenerVirtualizer.getVirtualItems();
  const screenerPaddingTop = virtualScreenerItems.length > 0 ? virtualScreenerItems[0].start : 0;
  const screenerPaddingBottom =
    virtualScreenerItems.length > 0
      ? Math.max(
          0,
          screenerVirtualizer.getTotalSize() - virtualScreenerItems[virtualScreenerItems.length - 1].end
        )
      : 0;

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="glass-tile rounded-2xl p-4 border border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-white tracking-tight">
            Multi-Asset Market Screener &amp; Heatmap
          </h1>
          <p className="text-xs text-slate-400">
            Screen configured instruments, technical trend regimes, cached ATR/RSI analytics, and economic events
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-black/50 border border-white/15 rounded-xl p-1 text-xs">
            <button
              type="button"
              onClick={() => setSubView('SCREENER')}
              className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                subView === 'SCREENER' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>Screener</span>
            </button>
            <button
              type="button"
              onClick={() => setSubView('HEATMAP')}
              className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                subView === 'HEATMAP' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Heatmap</span>
            </button>
            <button
              type="button"
              onClick={() => setSubView('FUNDAMENTALS_OPTIONS')}
              className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                subView === 'FUNDAMENTALS_OPTIONS' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Fundamentals, Options &amp; Calendar</span>
            </button>
          </div>

          <button
            type="button"
            onClick={refreshMarketScan}
            disabled={isRefreshing}
            className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold text-amber-300 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {feedMessage && (
        <div className="px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{feedMessage}</span>
        </div>
      )}

      {/* Filter Bar */}
      {subView !== 'FUNDAMENTALS_OPTIONS' && (
        <div className="glass-tile rounded-2xl p-3 border border-white/10 flex flex-wrap items-center gap-2.5 text-xs">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter ticker or instrument..."
              className="w-full bg-black/50 border border-white/15 rounded-xl pl-9 pr-3 py-1.5 text-white text-xs"
            />
          </div>

          <select
            aria-label="Asset class filter"
            value={assetFilter}
            onChange={(e) => setAssetFilter(e.target.value)}
            className="bg-black/50 border border-white/15 rounded-xl px-2.5 py-1.5 text-slate-200 font-mono text-xs"
          >
            {assetClasses.map((ac) => (
              <option key={ac} value={ac} className="bg-slate-900">
                Asset: {ac}
              </option>
            ))}
          </select>

          <select
            aria-label="Trend filter"
            value={trendFilter}
            onChange={(e) => setTrendFilter(e.target.value as typeof trendFilter)}
            className="bg-black/50 border border-white/15 rounded-xl px-2.5 py-1.5 text-slate-200 font-mono text-xs"
          >
            <option value="ALL" className="bg-slate-900">Trend: ALL</option>
            <option value="BULLISH" className="bg-slate-900">Bullish (&gt; EMA20)</option>
            <option value="BEARISH" className="bg-slate-900">Bearish (&lt; EMA20)</option>
          </select>

          <select
            aria-label="RSI filter"
            value={rsiFilter}
            onChange={(e) => setRsiFilter(e.target.value as typeof rsiFilter)}
            className="bg-black/50 border border-white/15 rounded-xl px-2.5 py-1.5 text-slate-200 font-mono text-xs"
          >
            <option value="ALL" className="bg-slate-900">RSI: ALL</option>
            <option value="OVERSOLD" className="bg-slate-900">RSI Oversold (&lt; 30)</option>
            <option value="OVERBOUGHT" className="bg-slate-900">RSI Overbought (&gt; 70)</option>
          </select>
        </div>
      )}

      {/* SCREENER TABLE */}
      {subView === 'SCREENER' && (
        <div className="glass-tile rounded-2xl border border-white/10 overflow-hidden">
          {filteredRows.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-200">
                No instruments match the current screener filters
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setAssetFilter('ALL');
                  setTrendFilter('ALL');
                  setRsiFilter('ALL');
                }}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                Reset Screener Filters
              </button>
            </div>
          ) : (
            <>
              <div className="px-4 py-2 bg-black/35 border-b border-white/[0.06] flex items-center justify-between text-[11px] font-mono text-slate-400">
                <span>{filteredRows.length.toLocaleString()} instrument(s)</span>
                <span className="tabular-nums">Virtualized Screener ({virtualScreenerItems.length} rendered)</span>
              </div>
              <div
                ref={screenerScrollRef}
                data-testid="screener-virtual-table-scroll"
                className="overflow-auto max-h-[580px] min-h-[240px] scroll-strip"
              >
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-950/95 backdrop-blur-md border-b border-white/10 text-[11px] uppercase text-slate-400">
                    <tr>
                      <th className="py-3 px-4">Symbol</th>
                      <th className="py-3 px-4">Asset Class</th>
                      <th className="py-3 px-4 text-right">Price</th>
                      <th className="py-3 px-4 text-right">% Move</th>
                      <th className="py-3 px-4 text-right">RSI (14)</th>
                      <th className="py-3 px-4 text-right">ATR (14)</th>
                      <th className="py-3 px-4">EMA20 Trend</th>
                      <th className="py-3 px-4">Feed State</th>
                      <th className="py-3 px-4 text-right">Chart</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 font-mono">
                    {screenerPaddingTop > 0 && (
                      <tr aria-hidden="true">
                        <td colSpan={9} style={{ height: `${screenerPaddingTop}px`, padding: 0 }} />
                      </tr>
                    )}
                    {virtualScreenerItems.map((virtualRow) => {
                      const row = filteredRows[virtualRow.index];
                      if (!row) return null;
                      return (
                      <tr
                        key={row.symbol}
                        data-index={virtualRow.index}
                        ref={screenerVirtualizer.measureElement}
                        className="hover:bg-white/[0.04]"
                      >
                        <td className="py-2.5 px-4">
                          <div className="font-bold text-white">{row.symbol}</div>
                          <div className="text-[10px] font-sans text-slate-400">{row.displayName}</div>
                        </td>
                        <td className="py-2.5 px-4 text-slate-300">{row.assetClass}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-white">
                          {row.lastPrice !== null ? row.lastPrice.toFixed(row.lastPrice > 100 ? 2 : 5) : '—'}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right tabular-nums ${
                            row.changePct === null
                              ? 'text-slate-500'
                              : row.changePct >= 0
                              ? 'text-emerald-400'
                              : 'text-rose-400'
                          }`}
                        >
                          {row.changePct !== null ? `${row.changePct >= 0 ? '+' : ''}${row.changePct.toFixed(2)}%` : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-slate-200">
                          {row.rsi14 !== null ? row.rsi14.toFixed(1) : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-slate-300">
                          {row.atr14 !== null ? row.atr14.toFixed(row.atr14 > 1 ? 2 : 5) : '—'}
                        </td>
                        <td className="py-2.5 px-4">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              row.trend === 'BULLISH'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : row.trend === 'BEARISH'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {row.trend}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-[10px] text-slate-400">{row.dataSource}</td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openInChart(row.symbol)}
                            className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 font-sans font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <span>Chart</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </td>
                      </tr>
                      );
                    })}
                    {screenerPaddingBottom > 0 && (
                      <tr aria-hidden="true">
                        <td colSpan={9} style={{ height: `${screenerPaddingBottom}px`, padding: 0 }} />
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* VISUAL HEATMAP */}
      {subView === 'HEATMAP' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
          {filteredRows.map((row) => {
            const pct = row.changePct ?? 0;
            const bg =
              row.changePct === null
                ? 'bg-slate-900/90 border-white/10'
                : pct > 0.35
                ? 'bg-emerald-600/35 border-emerald-400/50'
                : pct > 0
                ? 'bg-emerald-900/40 border-emerald-500/30'
                : pct < -0.35
                ? 'bg-rose-600/35 border-rose-400/50'
                : 'bg-rose-900/40 border-rose-500/30';

            return (
              <button
                key={row.symbol}
                type="button"
                onClick={() => openInChart(row.symbol)}
                className={`p-4 rounded-2xl border text-left transition-all hover:scale-[1.02] cursor-pointer space-y-1.5 ${bg}`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-sm text-white">{row.symbol}</span>
                  <span className="text-[10px] font-mono text-slate-300">{row.assetClass}</span>
                </div>
                <div className="text-base font-black font-mono tabular-nums text-white">
                  {row.changePct !== null ? `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%` : 'No Feed'}
                </div>
                <div className="text-[11px] font-mono text-slate-300 tabular-nums">
                  {row.lastPrice !== null ? row.lastPrice.toFixed(row.lastPrice > 100 ? 2 : 5) : 'Load CSV or API'}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* FUNDAMENTALS, OPTIONS & ECONOMIC CALENDAR */}
      {subView === 'FUNDAMENTALS_OPTIONS' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="glass-tile rounded-2xl p-5 border border-white/10 space-y-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Building2 className="w-4 h-4 text-amber-400" />
              <span>Fundamentals &amp; Options Chain Coverage</span>
            </h2>
            <div className="p-4 rounded-xl bg-black/50 border border-amber-500/30 text-xs text-slate-300 space-y-2">
              <div className="font-semibold text-amber-300">
                Corporate Fundamentals &amp; Options Greeks Provider Unconfigured
              </div>
              <p className="text-slate-400 leading-relaxed">
                Odin never fabricates EPS, P/E, revenue, or implied-volatility options chains. Connect an institutional equity/options market feed in Settings → Integrations &amp; Secrets, or inspect live spot/FX/crypto/futures candles directly in ODIN Supercharts.
              </p>
              <button
                type="button"
                onClick={() => {
                  if (typeof openSettingsSection === 'function') {
                    openSettingsSection('ai_keys');
                  } else {
                    setActiveTab('settings');
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs cursor-pointer"
              >
                Configure Market Provider
              </button>
            </div>
          </div>

          <div className="glass-tile rounded-2xl p-5 border border-white/10 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Calendar className="w-4 h-4 text-cyan-400" />
                <span>Economic &amp; Earnings Release Schedule</span>
              </h2>
              <button
                type="button"
                onClick={() => setActiveTab('news_ai')}
                className="text-xs text-amber-300 hover:underline cursor-pointer"
              >
                Open News &amp; Calendar Hub →
              </button>
            </div>

            {calendarEvents.length === 0 ? (
              <div className="p-4 rounded-xl bg-black/50 border border-white/10 text-xs text-slate-400">
                No manual or synced calendar releases queued. Add dated high-impact releases inside the News &amp; AI Watchdog tab to enable blackout protection and Replay event-jumping.
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {calendarEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="p-2.5 rounded-xl bg-black/50 border border-white/10 flex items-center justify-between text-xs font-mono"
                  >
                    <div>
                      <span className="font-bold text-white">{ev.currency}</span>{' '}
                      <span className="text-slate-300">{ev.title}</span>
                    </div>
                    <div className="text-slate-400">
                      {ev.date} {ev.timeUTC} UTC · <strong className="text-amber-300">{ev.impact}</strong>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
