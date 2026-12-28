import React, { useEffect, useMemo, useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { getAuthHeadersAsync } from '../../lib/aiClient';
import { resolveBackendApiUrl } from '../../lib/marketData/clientMarketRouter';
import {
  buildWidgetSnapshot,
  filterSnapshotByFeatures,
  resolveWidgetPreferences,
  WIDGET_FEATURE_CATALOG,
} from '../../lib/widgets/widgetSnapshot';
import type { WidgetFeatureId, WidgetPreferences } from '../../types/trade';
import type { PriceAlert } from '../../types/charting';
import {
  LayoutPanelTop,
  Monitor,
  Smartphone,
  Plus,
  Check,
  KeyRound,
  Copy,
  Trash2,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';

interface WidgetsSectionProps {
  onLaunchStandaloneWidget?: () => void;
}

function readStoredAlertsSafe(): PriceAlert[] {
  try {
    const raw = localStorage.getItem('odin_price_alerts_v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const WidgetsSection: React.FC<WidgetsSectionProps> = ({
  onLaunchStandaloneWidget,
}) => {
  const { settings, updateSettings, activeAccount, accountEquity, trades } = useTrading();
  const { isInstallable, isInstalled, install } = usePWAInstall();

  const initialPrefs = useMemo(() => resolveWidgetPreferences(settings), [settings]);
  const [prefs, setPrefs] = useState<WidgetPreferences>(initialPrefs);
  const [isSyncing, setIsSyncing] = useState(false);
  const [widgetNotice, setWidgetNotice] = useState<string | null>(null);
  const [tokenMeta, setTokenMeta] = useState<{
    configured: boolean;
    last4: string | null;
    issuedAt: number | null;
  }>({ configured: false, last4: null, issuedAt: null });
  const [revealedTokenUrl, setRevealedTokenUrl] = useState<string | null>(null);
  const [copiedFeed, setCopiedFeed] = useState(false);

  useEffect(() => {
    setPrefs(resolveWidgetPreferences(settings));
  }, [settings]);

  useEffect(() => {
    let cancelled = false;
    const loadTokenStatus = async () => {
      try {
        const authHeaders = await getAuthHeadersAsync();
        const res = await fetch(resolveBackendApiUrl('/api/widget/snapshot'), {
          headers: authHeaders,
        });
        if (!res.ok || cancelled) return;
        const data = await res.json().catch(() => ({}));
        if (data?.token && !cancelled) {
          setTokenMeta({
            configured: Boolean(data.token.configured),
            last4: data.token.last4 ?? null,
            issuedAt: data.token.issuedAt ?? null,
          });
        }
      } catch {}
    };
    void loadTokenStatus();
    return () => {
      cancelled = true;
    };
  }, []);

  const liveSnapshot = useMemo(
    () =>
      buildWidgetSnapshot({
        activeAccount,
        accountEquity,
        trades,
        settings,
        alerts: readStoredAlertsSafe(),
      }),
    [activeAccount, accountEquity, trades, settings]
  );

  const previewData = useMemo(
    () => filterSnapshotByFeatures(liveSnapshot, prefs.enabledFeatures),
    [liveSnapshot, prefs.enabledFeatures]
  );

  const persistPrefs = (next: WidgetPreferences) => {
    setPrefs(next);
    updateSettings({ widgetPreferences: next });
  };

  const toggleFeature = (id: WidgetFeatureId) => {
    const exists = prefs.enabledFeatures.includes(id);
    if (exists && prefs.enabledFeatures.length === 1) {
      setWidgetNotice('Keep at least one widget feature enabled.');
      return;
    }
    const nextFeatures = exists
      ? prefs.enabledFeatures.filter((f) => f !== id)
      : [...prefs.enabledFeatures, id];
    persistPrefs({ ...prefs, enabledFeatures: nextFeatures });
    setWidgetNotice(null);
  };

  const pushSnapshotAndSW = async (nextPrefs: WidgetPreferences) => {
    const snapshot = buildWidgetSnapshot({
      activeAccount,
      accountEquity,
      trades,
      settings: { ...settings, widgetPreferences: nextPrefs },
      alerts: readStoredAlertsSafe(),
    });
    const filtered = filterSnapshotByFeatures(snapshot, nextPrefs.enabledFeatures);

    try {
      localStorage.setItem('odin_widget_last_snapshot_v1', JSON.stringify(filtered));
    } catch {}

    if (typeof navigator !== 'undefined' && navigator.serviceWorker?.controller) {
      try {
        navigator.serviceWorker.controller.postMessage({
          type: 'ODIN_WIDGET_UPDATE',
          payload: filtered,
        });
      } catch {}
    }

    try {
      const authHeaders = await getAuthHeadersAsync();
      await fetch(resolveBackendApiUrl('/api/widget/snapshot'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          platform: nextPrefs.preferredPlatform,
          features: nextPrefs.enabledFeatures,
          compactMode: nextPrefs.compactMode,
          refreshIntervalSec: nextPrefs.refreshIntervalSec,
          snapshot,
        }),
      });
    } catch {}
  };

  const handleAddWidget = async () => {
    setIsSyncing(true);
    setWidgetNotice(null);
    try {
      persistPrefs(prefs);
      await pushSnapshotAndSW(prefs);

      if (isInstallable) {
        const accepted = await install();
        if (accepted) {
          setWidgetNotice(
            prefs.preferredPlatform === 'windows'
              ? 'ODIN installed! Press Win + W on Windows 11 → "+ Add widgets" → select ODIN Live Desk.'
              : 'ODIN added to Android Home Screen! Long-press the app icon to pin the ODIN Live Widget shortcut.'
          );
          return;
        }
      }

      if (prefs.preferredPlatform === 'windows') {
        setWidgetNotice(
          isInstalled
            ? 'Widget snapshot synced! Press Win + W → "+ Add widgets" → pin ODIN Live Desk in Windows 11.'
            : 'Widget preferences saved & synced! Install ODIN in Microsoft Edge (App menu → Install this site as an app), then press Win + W → "+ Add widgets" → select ODIN Live Desk.'
        );
      } else {
        setWidgetNotice(
          isInstalled
            ? 'Widget snapshot synced! Long-press the ODIN Home Screen icon for quick shortcuts, or use the tokenized JSON feed below with KWGT / Android AppWidget.'
            : 'Widget preferences saved & synced! Tap Chrome menu → Add to Home Screen, or copy the tokenized Android Widget Feed URL below for KWGT / AppWidget.'
        );
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const handleGenerateFeedToken = async () => {
    setWidgetNotice(null);
    try {
      await pushSnapshotAndSW(prefs);
      const authHeaders = await getAuthHeadersAsync();
      const res = await fetch(resolveBackendApiUrl('/api/widget/token'), {
        method: 'POST',
        headers: authHeaders,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.feedPath) {
        setWidgetNotice(data?.error || `Failed to create widget token (HTTP ${res.status}).`);
        return;
      }
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const rawToken = typeof data?.token === 'string' ? data.token : '';
      setRevealedTokenUrl(
        rawToken
          ? `${origin}${data.feedPath} (Authorization: Bearer ${rawToken})`
          : `${origin}${data.feedPath}`
      );
      setTokenMeta({
        configured: true,
        last4: data.last4 ?? null,
        issuedAt: data.issuedAt ?? Date.now(),
      });
      setWidgetNotice('Generated new revocable widget feed token. Send it in the Authorization: Bearer header—query-string tokens are disabled. Shown once.');
    } catch (err: any) {
      setWidgetNotice(err?.message || 'Unable to generate widget token.');
    }
  };

  const handleRevokeFeedToken = async () => {
    try {
      const authHeaders = await getAuthHeadersAsync();
      await fetch(resolveBackendApiUrl('/api/widget/token'), {
        method: 'DELETE',
        headers: authHeaders,
      });
      setRevealedTokenUrl(null);
      setTokenMeta({ configured: false, last4: null, issuedAt: null });
      setWidgetNotice('Revoked widget feed token.');
    } catch {}
  };

  const handleCopyFeedUrl = async () => {
    if (!revealedTokenUrl) return;
    try {
      await navigator.clipboard.writeText(revealedTokenUrl);
      setCopiedFeed(true);
      setTimeout(() => setCopiedFeed(false), 2500);
    } catch {}
  };

  const handleOpenStandalone = () => {
    if (onLaunchStandaloneWidget) {
      onLaunchStandaloneWidget();
      return;
    }
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('mode', 'widget');
      window.history.pushState({}, '', url.toString());
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const featureSet = new Set(prefs.enabledFeatures);

  return (
    <div className="space-y-5">
      {/* Intro & Platform Switcher */}
      <div className="p-4 rounded-2xl bg-black/40 border border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-xs font-bold text-amber-300 font-mono uppercase tracking-wider flex items-center gap-2">
            <LayoutPanelTop className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Desktop &amp; Mobile Widget Builder</span>
          </h4>
          <p className="text-[11px] text-slate-400 mt-1">
            Choose exactly which ODIN modules appear on your Windows 11 Widgets Board or Android Home Screen widget. Secrets and API keys are never included.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 bg-black/60 border border-white/15 rounded-xl p-1 shrink-0">
          <button
            type="button"
            onClick={() => persistPrefs({ ...prefs, preferredPlatform: 'windows' })}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
              prefs.preferredPlatform === 'windows'
                ? 'bg-amber-500 text-slate-950 font-bold'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Windows 11</span>
          </button>
          <button
            type="button"
            onClick={() => persistPrefs({ ...prefs, preferredPlatform: 'android' })}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
              prefs.preferredPlatform === 'android'
                ? 'bg-amber-500 text-slate-950 font-bold'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Android</span>
          </button>
        </div>
      </div>

      {/* Feature Selection Matrix */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-white">
            Select Included Widget Features ({prefs.enabledFeatures.length} of {WIDGET_FEATURE_CATALOG.length})
          </span>
          <div className="flex items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-300">
              <input
                type="checkbox"
                checked={prefs.compactMode}
                onChange={(e) => persistPrefs({ ...prefs, compactMode: e.target.checked })}
              />
              <span>Compact layout</span>
            </label>
            <select
              aria-label="Widget refresh interval"
              value={prefs.refreshIntervalSec}
              onChange={(e) =>
                persistPrefs({ ...prefs, refreshIntervalSec: Number(e.target.value) || 60 })
              }
              className="bg-black/50 border border-white/15 rounded-lg px-2 py-1 text-slate-200 font-mono text-[11px]"
            >
              <option value={30} className="bg-slate-900">Refresh 30s</option>
              <option value={60} className="bg-slate-900">Refresh 60s</option>
              <option value={300} className="bg-slate-900">Refresh 5m</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {WIDGET_FEATURE_CATALOG.map((item) => {
            const active = featureSet.has(item.id);
            return (
              <label
                key={item.id}
                className={`p-3 rounded-xl border transition-all cursor-pointer flex items-start justify-between gap-3 ${
                  active
                    ? 'bg-amber-500/10 border-amber-400/45 text-white'
                    : 'bg-black/35 border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="text-xs font-bold flex items-center gap-2">
                    <span>{item.title}</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-snug">{item.description}</p>
                </div>
                <input
                  type="checkbox"
                  checked={active}
                  onChange={() => toggleFeature(item.id)}
                  aria-label={`Include ${item.title}`}
                  className="mt-1 shrink-0"
                />
              </label>
            );
          })}
        </div>
      </div>

      {/* Live Preview Card */}
      <div className="p-4 rounded-2xl bg-slate-950/90 border border-amber-400/30 space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
          <div className="text-[11px] font-mono font-bold text-amber-300 uppercase tracking-wider">
            Live {prefs.preferredPlatform === 'windows' ? 'Windows 11 Adaptive Card' : 'Android Home Widget'} Preview
          </div>
          <span className="text-[10px] font-mono text-slate-400 tabular-nums">
            {String(previewData.updatedAtLabel || '')}
          </span>
        </div>

        <div
          className={`grid gap-2.5 text-xs ${
            prefs.compactMode ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'
          }`}
        >
          {featureSet.has('account_equity') && (
            <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
              <div className="text-[10px] font-mono text-slate-400">Account Equity</div>
              <div className="font-mono font-bold text-white tabular-nums mt-0.5">
                {String(previewData.equityFormatted || '$0.00')}
              </div>
              <div
                className={`text-[11px] font-mono tabular-nums ${
                  liveSnapshot.dailyPnlUSD >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {String(previewData.dailyPnlFormatted || '+$0.00')} ({liveSnapshot.dailyPnlPct}%)
              </div>
            </div>
          )}

          {featureSet.has('prop_cushion') && (
            <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
              <div className="text-[10px] font-mono text-slate-400">Prop Cushion</div>
              <div className="font-mono font-bold text-amber-300 tabular-nums mt-0.5">
                {String(previewData.propCushionFormatted || 'No Prop Rule Limit')}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {String(previewData.propStatusLabel || 'Standard Account')}
              </div>
            </div>
          )}

          {featureSet.has('kill_zone') && (
            <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
              <div className="text-[10px] font-mono text-slate-400">Active Kill Zone</div>
              <div className="font-bold text-white mt-0.5">{liveSnapshot.activeKillZone}</div>
              <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                {liveSnapshot.killZoneWindow}
              </div>
            </div>
          )}

          {featureSet.has('open_trades') && (
            <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
              <div className="text-[10px] font-mono text-slate-400">Open Positions</div>
              <div className="font-mono font-bold text-white tabular-nums mt-0.5">
                {liveSnapshot.openTradesCount} Active
              </div>
              <div className="text-[11px] font-mono text-slate-400 truncate">
                {String(previewData.openTradeSummary || 'No open positions')}
              </div>
            </div>
          )}

          {featureSet.has('price_alerts') && (
            <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
              <div className="text-[10px] font-mono text-slate-400">Price Alerts</div>
              <div className="font-mono font-bold text-white tabular-nums mt-0.5">
                {String(previewData.alertsSummary || '0 Armed · 0 Triggered')}
              </div>
            </div>
          )}

          {featureSet.has('quick_log') && (
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/35 flex items-center justify-between">
              <div>
                <div className="text-[10px] font-mono text-amber-300">Quick Action</div>
                <div className="font-bold text-white">+ Log Setup</div>
              </div>
              <span className="px-2 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold text-[10px]">
                Open
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Primary Add Widget Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-black/40 border border-white/10">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleAddWidget}
            disabled={isSyncing}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs cursor-pointer whitespace-nowrap shrink-0"
          >
            {isSyncing ? (
              <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Plus className="w-4 h-4" aria-hidden="true" />
            )}
            <span>Add Widget</span>
          </button>

          <button
            type="button"
            onClick={handleOpenStandalone}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white cursor-pointer whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
            <span>Open Standalone Widget</span>
          </button>
        </div>

        <span className="text-[11px] font-mono text-slate-400">
          {prefs.preferredPlatform === 'windows'
            ? 'Windows 11 Edge PWA Widget (Win + W)'
            : 'Android PWA Shortcut + Tokenized Feed'}
        </span>
      </div>

      {widgetNotice && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs text-emerald-100 leading-relaxed"
        >
          {widgetNotice}
        </div>
      )}

      {/* Tokenized Widget JSON Feed (Android KWGT / Custom AppWidget / External Reader) */}
      <div className="p-4 rounded-2xl bg-black/35 border border-white/10 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-bold text-white flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              <span>Android AppWidget / KWGT Tokenized Feed</span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Generate a revocable read-only JSON endpoint returning only your chosen widget modules (no API keys).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleGenerateFeedToken}
              className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              {tokenMeta.configured ? 'Rotate Feed Token' : 'Generate Feed Token'}
            </button>
            {tokenMeta.configured && (
              <button
                type="button"
                onClick={handleRevokeFeedToken}
                className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
                <span>Revoke</span>
              </button>
            )}
          </div>
        </div>

        {tokenMeta.configured && !revealedTokenUrl && (
          <div className="text-[11px] font-mono text-emerald-300">
            Active token configured (••••{tokenMeta.last4 || '****'}). Rotate to reveal a fresh URL.
          </div>
        )}

        {revealedTokenUrl && (
          <div className="p-2.5 rounded-xl bg-black/60 border border-amber-400/30 flex items-center justify-between gap-2">
            <code className="text-[11px] font-mono text-amber-200 truncate">{revealedTokenUrl}</code>
            <button
              type="button"
              onClick={handleCopyFeedUrl}
              className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              {copiedFeed ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              <span>{copiedFeed ? 'Copied' : 'Copy URL'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
