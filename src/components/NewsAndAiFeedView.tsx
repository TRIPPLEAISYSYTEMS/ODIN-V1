import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useTrading } from '../context/TradingContext';
import { getAuthHeadersAsync } from '../lib/aiClient';
import {
  RefreshCw,
  ExternalLink,
  Search,
  Coins,
  Radio,
  ArrowUpRight,
  AlertTriangle,
} from 'lucide-react';

export interface WireNewsItem {
  id: string;
  title: string;
  summary: string;
  publisher: string;
  url: string;
  publishedAt: string;
  impact: 'HIGH' | 'MEDIUM';
  affectedAssets: string[];
}

function formatUtcTimestamp(isoOrDate?: string): string {
  if (!isoOrDate) return '—';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return String(isoOrDate);
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  const timeStr = `${d.toISOString().slice(11, 16)} UTC`;
  if (diffMin >= 0 && diffMin < 60) {
    return `${diffMin}m ago · ${timeStr}`;
  }
  if (diffMin >= 60 && diffMin < 1440) {
    return `${Math.floor(diffMin / 60)}h ago · ${timeStr}`;
  }
  return `${d.toISOString().slice(0, 10)} · ${timeStr}`;
}

export const NewsAndAiFeedView: React.FC = () => {
  const { availablePairs, setSelectedPair, setActiveTab, openAddPairModal, settings } = useTrading();

  const [items, setItems] = useState<WireNewsItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [wireError, setWireError] = useState<string | null>(null);
  const [lastSynced, setLastSynced] = useState<string>('Pending');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedAssetFilter, setSelectedAssetFilter] = useState<string>('ALL');
  const [selectedImpactFilter, setSelectedImpactFilter] = useState<'ALL' | 'HIGH' | 'MEDIUM'>('ALL');
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);

  const fetchWire = useCallback(async () => {
    setIsLoading(true);
    setWireError(null);
    try {
      const authHeaders = await getAuthHeadersAsync();
      const headers: Record<string, string> = { ...authHeaders };
      if (Array.isArray(settings?.newsFeeds) && settings.newsFeeds.length > 0) {
        const validFeeds = settings.newsFeeds
          .filter((f) => typeof f?.url === 'string' && f.url.trim().startsWith('https://'))
          .slice(0, 10)
          .map((f) => ({
            name: typeof f.name === 'string' && f.name.trim() ? f.name.trim() : 'Custom RSS Feed',
            url: f.url.trim(),
          }));
        if (validFeeds.length > 0) {
          headers['x-news-feeds'] = JSON.stringify(validFeeds);
        }
      }
      const res = await fetch('/api/news/wire', { headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || `News stream error (HTTP ${res.status})`);
      }
      const incoming = Array.isArray(data.items) ? (data.items as WireNewsItem[]) : [];
      setItems(incoming);
      setLastSynced(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    } catch (err: any) {
      setWireError(err?.message || 'Failed to fetch live financial news wire.');
    } finally {
      setIsLoading(false);
    }
  }, [settings?.newsFeeds]);

  useEffect(() => {
    fetchWire();
  }, [fetchWire]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      fetchWire();
    }, 60_000);
    return () => clearInterval(timer);
  }, [autoRefresh, fetchWire]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedImpactFilter !== 'ALL' && item.impact !== selectedImpactFilter) {
        return false;
      }
      if (selectedAssetFilter !== 'ALL') {
        const assets = Array.isArray(item.affectedAssets) ? item.affectedAssets : [];
        if (selectedAssetFilter === 'METALS') {
          if (!assets.some((a) => a.includes('XAU') || a.includes('XAG'))) return false;
        } else {
          const textMatches =
            assets.some((a) => a.includes(selectedAssetFilter)) ||
            item.title.toLowerCase().includes(selectedAssetFilter.toLowerCase());
          if (!textMatches) return false;
        }
      }
      if (q) {
        const matches =
          item.title.toLowerCase().includes(q) ||
          item.publisher.toLowerCase().includes(q) ||
          item.summary.toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [items, searchQuery, selectedAssetFilter, selectedImpactFilter]);

  const assetHeat = useMemo(() => {
    const watchAssets = ['XAU/USD', 'EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/CAD', 'XAG/USD'];
    return watchAssets.map((symbol) => {
      const count = items.filter(
        (it) => Array.isArray(it.affectedAssets) && it.affectedAssets.includes(symbol)
      ).length;
      return { symbol, count };
    });
  }, [items]);

  const jumpToChart = (asset: string) => {
    if (availablePairs.includes(asset)) {
      setSelectedPair(asset);
    }
    setActiveTab('charts');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="space-y-1 min-w-0">
          <h1 className="text-xl font-bold text-white tracking-tight">Market News Wire</h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono">
            <span>Public Financial Stream</span>
            <span aria-hidden="true">·</span>
            <span>{items.length} headline(s)</span>
            <span aria-hidden="true">·</span>
            <span>Updated {lastSynced}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex items-center gap-2 px-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs text-slate-300 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
            />
            <span>Auto-Refresh (60s)</span>
          </label>

          <button
            type="button"
            onClick={openAddPairModal}
            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-semibold rounded-lg border border-slate-800 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Coins className="w-3.5 h-3.5 text-amber-400" />
            <span>Manage Pairs</span>
          </button>

          <button
            type="button"
            onClick={fetchWire}
            disabled={isLoading}
            className="px-4 py-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-xs rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh Wire</span>
          </button>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="relative flex-1 min-w-0">
          <Search aria-hidden="true" className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Search headlines, central banks, or publishers"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search headlines, central banks, or publishers..."
            className="w-full h-9 bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 overflow-x-auto scroll-strip p-0.5 bg-slate-950 border border-slate-800 rounded-lg">
            {[
              { id: 'ALL', label: 'All' },
              { id: 'METALS', label: 'Gold & Silver' },
              { id: 'USD', label: 'USD' },
              { id: 'EUR', label: 'EUR' },
              { id: 'GBP', label: 'GBP' },
              { id: 'JPY', label: 'JPY' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedAssetFilter(f.id)}
                className={`px-2.5 py-1 text-xs rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  selectedAssetFilter === f.id
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 overflow-x-auto scroll-strip p-0.5 bg-slate-950 border border-slate-800 rounded-lg">
            {(['ALL', 'HIGH', 'MEDIUM'] as const).map((imp) => (
              <button
                key={imp}
                type="button"
                onClick={() => setSelectedImpactFilter(imp)}
                className={`px-2.5 py-1 text-xs rounded-md font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  selectedImpactFilter === imp
                    ? imp === 'HIGH'
                      ? 'bg-red-600 text-white font-semibold'
                      : 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {imp === 'ALL' ? 'All Impact' : imp === 'HIGH' ? 'High Impact' : 'Standard'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content Split: Streaming News List + Quick Asset Tape */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-3 min-w-0">
          {wireError && (
            <div
              role="alert"
              className="p-4 bg-red-950/50 border border-red-800/80 rounded-xl text-red-200 text-xs flex flex-wrap items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                <span>{wireError}</span>
              </div>
              <button
                type="button"
                onClick={fetchWire}
                className="px-3 py-1 bg-red-900/70 hover:bg-red-800 text-white rounded-md font-semibold cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {isLoading && items.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-8 text-center space-y-2">
              <RefreshCw className="w-5 h-5 text-amber-400 animate-spin mx-auto" />
              <p className="text-xs text-slate-300 font-medium">Streaming public financial news wire...</p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-8 text-center space-y-3">
              <Radio aria-hidden="true" className="w-6 h-6 text-slate-400 mx-auto" />
              <p className="text-xs text-slate-400">
                {items.length === 0
                  ? 'No headlines currently loaded from the news wire.'
                  : 'No headlines match your current search or filter settings.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedAssetFilter('ALL');
                  setSelectedImpactFilter('ALL');
                  if (items.length === 0) fetchWire();
                }}
                className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-semibold rounded-lg cursor-pointer"
              >
                {items.length === 0 ? 'Reload Wire' : 'Reset Filters'}
              </button>
            </div>
          ) : (
            filteredItems.map((item) => (
              <article
                key={item.id}
                className="bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-xl p-4 sm:p-5 space-y-2.5 transition-colors"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                  <div className="flex flex-wrap items-center gap-2 text-slate-400">
                    <span className={item.impact === 'HIGH' ? 'text-red-400 font-semibold' : 'text-slate-400'}>
                      {item.impact === 'HIGH' ? 'High Impact' : 'Market Update'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-300 font-medium">{item.publisher}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatUtcTimestamp(item.publishedAt)}</span>
                  </div>

                  {/^https?:\/\//i.test(item.url || '') && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-amber-400 hover:text-amber-300 whitespace-nowrap"
                    >
                      <span>Source</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>

                <h2 className="text-sm sm:text-base font-semibold text-white leading-snug">
                  {/^https?:\/\//i.test(item.url || '') ? (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-amber-300 transition-colors"
                    >
                      {item.title}
                    </a>
                  ) : (
                    item.title
                  )}
                </h2>

                {item.summary && (
                  <p className="text-xs text-slate-400 leading-relaxed line-clamp-3">{item.summary}</p>
                )}

                {Array.isArray(item.affectedAssets) && item.affectedAssets.length > 0 && (
                  <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.affectedAssets.map((asset) => (
                        <button
                          key={asset}
                          type="button"
                          onClick={() => jumpToChart(asset)}
                          className="px-2.5 py-1 bg-slate-950 hover:bg-slate-800 border border-slate-800 text-amber-300 text-[11px] font-mono font-semibold rounded-md inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
                          title={`Open ${asset} on Charts`}
                        >
                          <span>{asset}</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            ))
          )}
        </div>

        {/* Right Sidebar: Headline Mentions & Direct Chart Jump */}
        <aside className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="space-y-1 border-b border-slate-800 pb-3">
            <h2 className="text-xs font-semibold text-white">Pair Coverage &amp; Chart Reaction</h2>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Click any instrument to inspect live price structure and decide your setup.
            </p>
          </div>

          <div className="divide-y divide-slate-800">
            {assetHeat.map(({ symbol, count }) => (
              <div key={symbol} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-mono">
                  <span className="font-semibold text-white">{symbol}</span>
                  <span aria-hidden="true" className="text-slate-400">·</span>
                  <span className="text-slate-400 tabular-nums">{count} headline(s)</span>
                </div>
                <button
                  type="button"
                  onClick={() => jumpToChart(symbol)}
                  className="px-2.5 py-1 bg-slate-950 hover:bg-slate-800 border border-slate-800 text-amber-400 text-[11px] font-semibold rounded-md inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <span>Open Chart</span>
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
};
