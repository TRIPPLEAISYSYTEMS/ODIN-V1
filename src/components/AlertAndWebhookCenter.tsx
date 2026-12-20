import React, { useState, useEffect, useRef } from 'react';
import { PriceAlert, WebhookExecutionLog } from '../types/charting';
import { useTrading } from '../context/TradingContext';
import { getAuthHeadersAsync, getMarketHeadersAsync } from '../lib/aiClient';
import { resolveBackendApiUrl } from '../lib/marketData/clientMarketRouter';
import { requestMarketQuotes } from '../lib/marketData/clientMarketRouter';
import { maskSecretValue } from '../lib/localVault';
import {
  Bell,
  Webhook,
  Plus,
  Trash2,
  Send,
  Clock,
  RefreshCw,
  X,
  Layers,
  ShieldAlert,
  Settings as SettingsIcon,
  KeyRound,
  AlertCircle,
  Radio,
} from 'lucide-react';
import { useFocusTrap } from '../lib/useFocusTrap';
import { USER_SESSION_RESET_EVENT } from '../lib/userSessionIsolation';

interface AlertAndWebhookCenterProps {
  isOpen: boolean;
  onClose: () => void;
  currentSymbol?: string;
  currentPrice?: number;
  livePriceFeedAvailable?: boolean;
  prefillDrawingPoints?: Array<{ timestamp: number; price: number }>;
}

const STORAGE_KEY_ALERTS = 'odin_price_alerts_v1';
const STORAGE_KEY_WEBHOOK_LOGS = 'odin_webhook_logs_v1';

export const AlertAndWebhookCenter: React.FC<AlertAndWebhookCenterProps> = ({
  isOpen,
  onClose,
  currentSymbol = 'EUR/USD',
  currentPrice = 1.0845,
  livePriceFeedAvailable,
  prefillDrawingPoints,
}) => {
  const {
    availablePairs,
    settings,
    secretsMetadata,
    isCloudVaultMode,
    setActiveTab,
    openSettingsSection,
  } = useTrading();

  const navigateToIntegrationsSettings = () => {
    if (typeof openSettingsSection === 'function') {
      openSettingsSection('ai_keys');
    } else {
      setActiveTab('settings');
    }
    onClose();
  };
  const [activeSubTab, setActiveSubTab] = useState<'ALERTS' | 'WEBHOOKS' | 'LOGS'>('ALERTS');

  const [alerts, setAlerts] = useState<PriceAlert[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY_ALERTS);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  const [webhookHistory, setWebhookHistory] = useState<WebhookExecutionLog[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY_WEBHOOK_LOGS);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  const webhookUrl = settings.webhookConfig?.defaultWebhookUrl || '';
  const webhookRetries = Math.min(3, Math.max(0, Number(settings.webhookConfig?.retryCount ?? 3)));
  const webhookEnabled = Boolean(settings.webhookConfig?.isEnabled ?? true);
  const webhookLocalMask = maskSecretValue(settings.webhookConfig?.secretToken);
  const webhookMeta = secretsMetadata.webhook;
  const webhookSecretConfigured = webhookMeta ? webhookMeta.configured : webhookLocalMask.configured;
  const webhookSecretLast4 = webhookMeta ? webhookMeta.last4 : webhookLocalMask.last4;

  const [hasLiveFeed, setHasLiveFeed] = useState<boolean>(Boolean(livePriceFeedAvailable));
  const [isProbingFeed, setIsProbingFeed] = useState<boolean>(livePriceFeedAvailable === undefined);
  const [isEvaluating, setIsEvaluating] = useState<boolean>(false);
  const [bgMonitorEnabled, setBgMonitorEnabled] = useState<boolean>(false);
  const [bgLastCheckedAt, setBgLastCheckedAt] = useState<number | null>(null);
  const [bgLastError, setBgLastError] = useState<string | null>(null);
  const [isSyncingBg, setIsSyncingBg] = useState<boolean>(false);

  const [targetSymbol, setTargetSymbol] = useState(currentSymbol);
  const [targetPriceVal, setTargetPriceVal] = useState<string>(String(currentPrice || 1.0845));
  const [lowerPriceVal, setLowerPriceVal] = useState<string>(String((currentPrice || 1.0845) * 0.995));
  const [upperPriceVal, setUpperPriceVal] = useState<string>(String((currentPrice || 1.0845) * 1.005));
  const [pctMoveVal, setPctMoveVal] = useState<string>('1.0');
  const [indicatorField, setIndicatorField] = useState<string>('RSI');
  const [indicatorThreshold, setIndicatorThreshold] = useState<string>('70');
  const [condition, setCondition] = useState<PriceAlert['condition']>(
    prefillDrawingPoints && prefillDrawingPoints.length > 0 ? 'DRAWING_CROSS' : 'ABOVE'
  );
  const [neverExpires, setNeverExpires] = useState<boolean>(true);
  const [expiresAtInput, setExpiresAtInput] = useState<string>('');
  const [cooldownSeconds, setCooldownSeconds] = useState<string>('60');
  const [isPersistent, setIsPersistent] = useState<boolean>(true);
  const [notifyBrowser, setNotifyBrowser] = useState<boolean>(false);
  const [message, setMessage] = useState('');
  const [alertNotice, setAlertNotice] = useState<string | null>(null);
  const [testWebhookStatus, setTestWebhookStatus] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (prefillDrawingPoints && prefillDrawingPoints.length > 0) {
      setCondition('DRAWING_CROSS');
      if (prefillDrawingPoints[0]?.price) {
        setTargetPriceVal(String(prefillDrawingPoints[0].price));
      }
    }
  }, [prefillDrawingPoints]);

  useEffect(() => {
    setTargetSymbol(currentSymbol);
    if (currentPrice && currentPrice > 0) {
      setTargetPriceVal(String(currentPrice));
      setLowerPriceVal(String(Number((currentPrice * 0.995).toFixed(5))));
      setUpperPriceVal(String(Number((currentPrice * 1.005).toFixed(5))));
    }
  }, [currentSymbol, currentPrice]);

  useEffect(() => {
    if (!isOpen) return;
    if (livePriceFeedAvailable !== undefined) {
      setHasLiveFeed(livePriceFeedAvailable);
      setIsProbingFeed(false);
      return;
    }

    let cancelled = false;
    setIsProbingFeed(true);
    requestMarketQuotes([targetSymbol], settings)
      .then((result) => {
        if (!cancelled) {
          setHasLiveFeed(result.ok);
          setIsProbingFeed(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHasLiveFeed(false);
          setIsProbingFeed(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, targetSymbol, livePriceFeedAvailable, settings.marketDataConfig?.provider]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_ALERTS, JSON.stringify(alerts));
    } catch {}
  }, [alerts]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_WEBHOOK_LOGS, JSON.stringify(webhookHistory));
    } catch {}
  }, [webhookHistory]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleReset = () => {
      setAlerts([]);
      setWebhookHistory([]);
      setAlertNotice(null);
      setTestWebhookStatus(null);
    };
    window.addEventListener(USER_SESSION_RESET_EVENT, handleReset);
    return () => window.removeEventListener(USER_SESSION_RESET_EVENT, handleReset);
  }, []);

  const syncMonitorToServer = async (nextEnabled: boolean, nextAlerts: PriceAlert[]) => {
    setIsSyncingBg(true);
    try {
      const [authHeaders, marketHeaders] = await Promise.all([
        getAuthHeadersAsync(),
        getMarketHeadersAsync(settings),
      ]);
      const res = await fetch(resolveBackendApiUrl('/api/alerts/monitor'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders, ...marketHeaders },
        body: JSON.stringify({
          enabled: nextEnabled,
          alerts: nextAlerts,
          webhookConfig: {
            defaultWebhookUrl: webhookUrl,
            isEnabled: webhookEnabled,
            ...(isCloudVaultMode ? {} : { secretToken: settings.webhookConfig?.secretToken || '' }),
            retryCount: webhookRetries,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.monitor) {
        setBgMonitorEnabled(Boolean(data.monitor.enabled));
        setBgLastCheckedAt(data.monitor.lastCheckedAt ?? null);
        setBgLastError(data.monitor.lastError ?? null);
      } else if (!res.ok) {
        setBgLastError(data?.error || `Sync error (HTTP ${res.status})`);
      }
    } catch (err: any) {
      setBgLastError(err?.message || 'Unable to sync background monitor.');
    } finally {
      setIsSyncingBg(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const pullMonitorStatus = async () => {
      try {
        const authHeaders = await getAuthHeadersAsync();
        const res = await fetch(resolveBackendApiUrl('/api/alerts/monitor'), { headers: authHeaders });
        if (!res.ok || cancelled) return;
        const data = await res.json().catch(() => ({}));
        const mon = data?.monitor;
        if (!mon || cancelled) return;
        setBgMonitorEnabled(Boolean(mon.enabled));
        setBgLastCheckedAt(mon.lastCheckedAt ?? null);
        setBgLastError(mon.lastError ?? null);
        if (Array.isArray(mon.logs) && mon.logs.length > 0) {
          setWebhookHistory((prev) => {
            const seen = new Set(prev.map((l) => l.id));
            const merged = [...mon.logs.filter((l: WebhookExecutionLog) => !seen.has(l.id)), ...prev];
            return merged.slice(0, 100);
          });
        }
      } catch {}
    };

    void pullMonitorStatus();
    const timer = window.setInterval(pullMonitorStatus, 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !bgMonitorEnabled) return;
    void syncMonitorToServer(true, alerts);
  }, [alerts.length]);

  useFocusTrap(dialogRef, isOpen, onClose);

  if (!isOpen) return null;

  const isChannelCond = condition === 'ENTERS_CHANNEL' || condition === 'EXITS_CHANNEL';
  const isPctCond = condition === 'PCT_MOVE_UP' || condition === 'PCT_MOVE_DOWN';
  const isIndCond = condition === 'INDICATOR_CROSS_UP' || condition === 'INDICATOR_CROSS_DOWN';

  const handleToggleBrowserNotify = async (checked: boolean) => {
    if (checked && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {}
    }
    setNotifyBrowser(checked);
  };

  const handleCreateAlert = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasLiveFeed) {
      setAlertNotice('No live market price feed configured — cannot create live price alert.');
      return;
    }
    const priceNum = parseFloat(targetPriceVal) || 0;
    if (!isChannelCond && !isIndCond && priceNum <= 0) return;

    const expMs = !neverExpires && expiresAtInput ? Date.parse(expiresAtInput) : undefined;
    const newAlert: PriceAlert = {
      id: `alt-${Date.now()}`,
      symbol: targetSymbol,
      targetPrice: priceNum,
      lowerPrice: isChannelCond ? parseFloat(lowerPriceVal) || undefined : undefined,
      upperPrice: isChannelCond ? parseFloat(upperPriceVal) || undefined : undefined,
      pctMove: isPctCond ? parseFloat(pctMoveVal) || 1 : undefined,
      indicatorField: isIndCond ? indicatorField : undefined,
      indicatorThreshold: isIndCond ? parseFloat(indicatorThreshold) || 70 : undefined,
      drawingPoints: condition === 'DRAWING_CROSS' ? prefillDrawingPoints : undefined,
      condition,
      message:
        message.trim() ||
        (isChannelCond
          ? `${targetSymbol} ${condition} [${lowerPriceVal}..${upperPriceVal}]`
          : isPctCond
          ? `${targetSymbol} ${condition} ${pctMoveVal}% from ${priceNum}`
          : `${targetSymbol} ${condition} ${priceNum}`),
      createdAt: Date.now(),
      expiresAt: expMs && Number.isFinite(expMs) ? expMs : undefined,
      neverExpires,
      cooldownSeconds: Math.max(0, parseInt(cooldownSeconds, 10) || 0),
      isTriggered: false,
      webhookUrl: webhookUrl || undefined,
      isPersistent,
      notifyInApp: true,
      notifyBrowser,
    };

    setAlerts((prev) => [newAlert, ...prev]);
    setMessage('');
    setAlertNotice(`Created alert for ${targetSymbol} (${condition}).`);
  };

  const handleCreateWatchlistBulkAlert = () => {
    if (!hasLiveFeed) {
      setAlertNotice('No live market price feed configured — bulk alert creation disabled.');
      return;
    }
    const priceNum = parseFloat(targetPriceVal);
    if (!priceNum || priceNum <= 0) return;

    const bulkAlerts: PriceAlert[] = availablePairs.map((pair, idx) => ({
      id: `alt-bulk-${Date.now()}-${idx}`,
      symbol: pair,
      targetPrice: priceNum,
      condition,
      message: `Watchlist Bulk Alert: ${pair} ${condition} ${priceNum}`,
      createdAt: Date.now() + idx,
      neverExpires,
      cooldownSeconds: Math.max(0, parseInt(cooldownSeconds, 10) || 0),
      isTriggered: false,
      webhookUrl: webhookUrl || undefined,
      isPersistent,
    }));

    setAlerts((prev) => [...bulkAlerts, ...prev]);
    setAlertNotice(`Created ${bulkAlerts.length} watchlist alerts.`);
  };

  const handleDeleteAlert = (id: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  };

  const handleEvaluateAlertsNow = async () => {
    if (!hasLiveFeed || alerts.length === 0) return;
    setIsEvaluating(true);
    setAlertNotice(null);
    try {
      const [authHeaders, marketHeaders] = await Promise.all([
        getAuthHeadersAsync(),
        getMarketHeadersAsync(settings),
      ]);
      const res = await fetch(resolveBackendApiUrl('/api/alerts/evaluate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders, ...marketHeaders },
        body: JSON.stringify({
          alerts,
          webhookConfig: {
            defaultWebhookUrl: webhookUrl,
            isEnabled: webhookEnabled,
            ...(isCloudVaultMode ? {} : { secretToken: settings.webhookConfig?.secretToken || '' }),
            retryCount: webhookRetries,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAlertNotice(data?.error || `Evaluation error: HTTP ${res.status}`);
        return;
      }
      const prevTriggeredIds = new Set(alerts.filter((a) => a.isTriggered).map((a) => a.id));
      if (Array.isArray(data.alerts)) {
        setAlerts(data.alerts);
        if (typeof window !== 'undefined' && data.triggeredCount > 0) {
          const newlyTriggered = (data.alerts as PriceAlert[]).filter(
            (a) => a.isTriggered && !prevTriggeredIds.has(a.id)
          );
          const toEmit = newlyTriggered.length > 0 ? newlyTriggered : (data.alerts as PriceAlert[]).filter((a) => a.isTriggered).slice(0, data.triggeredCount);
          toEmit.forEach((alt) => {
            window.dispatchEvent(
              new CustomEvent('odin:alert-triggered', {
                detail: {
                  symbol: alt.symbol,
                  title: `Price Alert: ${alt.symbol} (${alt.condition})`,
                  message: alt.message || `${alt.symbol} crossed target ${alt.targetPrice}.`,
                  dedupeKey: `price-alert:${alt.id}:${alt.lastTriggeredAt || alt.triggerTime || Date.now()}`,
                },
              })
            );
          });
        }
      } else if (data.triggeredCount > 0 && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('odin:alert-triggered', {
            detail: {
              symbol: targetSymbol,
              title: `Price Alert Triggered (${data.triggeredCount})`,
              message: `${data.triggeredCount} configured price alert(s) crossed live market feed.`,
              dedupeKey: `price-alert-batch:${Date.now()}`,
            },
          })
        );
      }
      if (Array.isArray(data.logs) && data.logs.length > 0) {
        setWebhookHistory((prev) => [...data.logs, ...prev]);
      }
      if (data.triggeredCount > 0 && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification('ODIN Alert Triggered', {
            body: `${data.triggeredCount} alert(s) triggered on live market feed.`,
          });
        } catch {}
      }
      setAlertNotice(`Evaluated ${alerts.length} alerts — ${data.triggeredCount ?? 0} triggered.`);
    } catch (err: any) {
      setAlertNotice(err?.message || 'Alert evaluation request failed.');
    } finally {
      setIsEvaluating(false);
    }
  };

  const handleTestWebhook = async () => {
    if (!webhookUrl.trim()) {
      setTestWebhookStatus('Error: Configure a Destination Webhook HTTPS URL in Settings → Integrations & Secrets first.');
      return;
    }

    setTestWebhookStatus('Sending signed webhook payload via server...');

    try {
      const authHeaders = await getAuthHeadersAsync();
      const response = await fetch(resolveBackendApiUrl('/api/alerts/webhook-test'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          webhookUrl: webhookUrl.trim(),
          ...(isCloudVaultMode ? {} : { secretToken: settings.webhookConfig?.secretToken || '' }),
          retryCount: webhookRetries,
          symbol: currentSymbol,
          price: currentPrice,
        }),
      });

      const data = await response.json();
      const logEntry: WebhookExecutionLog = data.log || {
        id: `log-${Date.now()}`,
        alertId: 'test-alert',
        symbol: currentSymbol,
        price: currentPrice,
        timestamp: Date.now(),
        url: webhookUrl.trim(),
        payload: { event: 'TEST_ALERT_TRIGGER', symbol: currentSymbol, price: currentPrice },
        status: response.ok ? 'SUCCESS' : 'FAILED',
        statusCode: response.status,
        responseSnippet: data?.error || `HTTP ${response.status}`,
      };

      setWebhookHistory((prev) => [logEntry, ...prev]);

      if (response.ok && logEntry.status === 'SUCCESS') {
        setTestWebhookStatus(
          `Webhook delivered (HTTP ${logEntry.statusCode}) in ${logEntry.attempts ?? 1} attempt(s).`
        );
      } else {
        setTestWebhookStatus(
          `Delivery failed: ${logEntry.statusCode ? `HTTP ${logEntry.statusCode}` : logEntry.responseSnippet || data?.error || 'Request failed'}`
        );
      }
    } catch (err: any) {
      setTestWebhookStatus(`Webhook request error: ${err?.message || 'Network failure'}`);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Alert and Webhook Command Center"
      onClick={onClose}
      className="fixed inset-0 z-[999999] flex items-start sm:items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-4xl glass-tile rounded-3xl p-4 sm:p-6 my-auto shadow-2xl border border-white/15 max-h-[92dvh] sm:max-h-[90dvh] flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-3 sm:pb-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-amber-500/15 text-amber-400 border border-amber-500/30">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-wide">
                Alert & Webhook Command Center
              </h2>
              <p className="text-xs text-slate-400">
                Price, channel, indicator, &amp; trendline alerts with HMAC-signed webhook delivery
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close Alert and Webhook Center"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-xl hover:bg-white/10 transition-all cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Selector */}
        <div className="flex items-center justify-between py-3 sm:py-4 border-b border-white/10 flex-wrap gap-2">
          <div className="flex gap-2 overflow-x-auto scroll-strip max-w-full pb-1 sm:pb-0">
            <button
              type="button"
              onClick={() => setActiveSubTab('ALERTS')}
              className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 ${
                activeSubTab === 'ALERTS'
                  ? 'bg-amber-500 text-slate-950 shadow-[0_0_15px_rgba(245,158,11,0.4)]'
                  : 'bg-white/5 text-slate-400 hover:text-white'
              }`}
            >
              <Bell className="w-4 h-4" />
              <span>Active Alerts ({alerts.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('WEBHOOKS')}
              className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 ${
                activeSubTab === 'WEBHOOKS'
                  ? 'bg-amber-500 text-slate-950 shadow-[0_0_15px_rgba(245,158,11,0.4)]'
                  : 'bg-white/5 text-slate-400 hover:text-white'
              }`}
            >
              <Webhook className="w-4 h-4" />
              <span>Webhook Settings</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('LOGS')}
              className={`px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 ${
                activeSubTab === 'LOGS'
                  ? 'bg-amber-500 text-slate-950 shadow-[0_0_15px_rgba(245,158,11,0.4)]'
                  : 'bg-white/5 text-slate-400 hover:text-white'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>Trigger History Logs ({webhookHistory.length})</span>
            </button>
          </div>

          {hasLiveFeed && alerts.length > 0 && (
            <button
              type="button"
              onClick={handleEvaluateAlertsNow}
              disabled={isEvaluating}
              className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isEvaluating ? 'animate-spin' : ''}`} />
              <span>{isEvaluating ? 'Evaluating...' : 'Evaluate Alerts Now'}</span>
            </button>
          )}
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto py-4 space-y-4">
          {activeSubTab === 'ALERTS' && (
            <div className="space-y-4">
              {!isProbingFeed && !hasLiveFeed && (
                <div
                  role="status"
                  className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/40 text-amber-200 text-xs flex items-start gap-2.5"
                >
                  <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="text-amber-300 block">
                      No live market price feed configured
                    </strong>
                    <span className="text-[11px] text-amber-200/80 block">
                      Alert creation and bulk monitoring are disabled because `/api/market/quotes` has no active live price feed. Configure a Market Data API key in App Settings (Integrations &amp; Secrets) to enable price alerts.
                    </span>
                    <button
                      type="button"
                      onClick={navigateToIntegrationsSettings}
                      className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-[11px] font-semibold text-amber-200 cursor-pointer transition-colors"
                    >
                      <SettingsIcon className="w-3 h-3" />
                      <span>Open Settings → Integrations &amp; Secrets</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Server Background Monitor (30s Loop) */}
              <div className="p-3.5 rounded-2xl bg-black/40 border border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Radio
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      bgMonitorEnabled ? 'text-emerald-400' : 'text-slate-400'
                    }`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="font-bold text-white flex items-center gap-2">
                      <span>Server Background Monitor (30s Loop)</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono ${
                          bgMonitorEnabled
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                            : 'bg-white/5 text-slate-400 border border-white/10'
                        }`}
                      >
                        {bgMonitorEnabled ? 'ACTIVE' : 'PAUSED'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                      {bgLastCheckedAt
                        ? `Last server check: ${new Date(bgLastCheckedAt).toLocaleTimeString()}`
                        : 'Evaluates armed alerts and fires HMAC webhooks every 30s on the ODIN server while your session stays open.'}
                    </p>
                    {bgLastError && (
                      <p className="text-[11px] text-rose-300 font-mono mt-1">{bgLastError}</p>
                    )}
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0">
                  <input
                    type="checkbox"
                    checked={bgMonitorEnabled}
                    disabled={isSyncingBg}
                    aria-label="Enable server background alert loop"
                    onChange={(e) => {
                      const next = e.target.checked;
                      setBgMonitorEnabled(next);
                      void syncMonitorToServer(next, alerts);
                    }}
                  />
                  <span className="font-semibold text-slate-200">
                    {isSyncingBg ? 'Syncing...' : bgMonitorEnabled ? 'Monitoring On' : 'Enable 30s Loop'}
                  </span>
                </label>
              </div>

              {alertNotice && (
                <div className="p-3 rounded-xl bg-white/5 border border-white/15 text-xs text-slate-200 flex items-center justify-between">
                  <span>{alertNotice}</span>
                  <button
                    type="button"
                    onClick={() => setAlertNotice(null)}
                    className="text-slate-400 hover:text-white ml-2"
                    aria-label="Dismiss notice"
                  >
                    ×
                  </button>
                </div>
              )}

              {/* Create Alert Box */}
              <form onSubmit={handleCreateAlert} className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create New Alert</span>
                  </h3>
                  <button
                    type="button"
                    disabled={!hasLiveFeed}
                    onClick={handleCreateWatchlistBulkAlert}
                    className="px-3 py-1 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-40 disabled:cursor-not-allowed text-amber-300 border border-amber-500/40 text-xs font-semibold cursor-pointer transition-all flex items-center gap-1.5"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>Watchlist Bulk Alert All</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-400 block mb-1">Asset Pair</label>
                    <select
                      value={targetSymbol}
                      onChange={(e) => setTargetSymbol(e.target.value)}
                      className="w-full bg-black/40 border border-white/15 rounded-xl p-2 text-slate-200 focus:outline-none"
                    >
                      {availablePairs.map((p) => (
                        <option key={p} value={p} className="bg-slate-900 text-slate-200">
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-slate-400 block mb-1">Condition</label>
                    <select
                      value={condition}
                      onChange={(e) => setCondition(e.target.value as PriceAlert['condition'])}
                      className="w-full bg-black/40 border border-white/15 rounded-xl p-2 text-slate-200 focus:outline-none"
                    >
                      <option value="ABOVE">Price Above (&gt;)</option>
                      <option value="BELOW">Price Below (&lt;)</option>
                      <option value="TOUCHES">Touches Level (=)</option>
                      <option value="CROSS_UP">Crosses Upward</option>
                      <option value="CROSS_DOWN">Crosses Downward</option>
                      <option value="ENTERS_CHANNEL">Enters Price Channel</option>
                      <option value="EXITS_CHANNEL">Exits Price Channel</option>
                      <option value="PCT_MOVE_UP">% Move Up From Ref</option>
                      <option value="PCT_MOVE_DOWN">% Move Down From Ref</option>
                      <option value="INDICATOR_CROSS_UP">Indicator Crosses Up</option>
                      <option value="INDICATOR_CROSS_DOWN">Indicator Crosses Down</option>
                      <option value="DRAWING_CROSS">Drawing / Trendline Cross</option>
                    </select>
                  </div>

                  {isChannelCond ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-400 block mb-1">Lower</label>
                        <input
                          type="number"
                          step="0.00001"
                          value={lowerPriceVal}
                          onChange={(e) => setLowerPriceVal(e.target.value)}
                          className="w-full bg-black/40 border border-white/15 rounded-xl p-2 text-slate-200 font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate-400 block mb-1">Upper</label>
                        <input
                          type="number"
                          step="0.00001"
                          value={upperPriceVal}
                          onChange={(e) => setUpperPriceVal(e.target.value)}
                          className="w-full bg-black/40 border border-white/15 rounded-xl p-2 text-slate-200 font-mono"
                        />
                      </div>
                    </div>
                  ) : isPctCond ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-400 block mb-1">% Delta</label>
                        <input
                          type="number"
                          step="0.1"
                          value={pctMoveVal}
                          onChange={(e) => setPctMoveVal(e.target.value)}
                          className="w-full bg-black/40 border border-white/15 rounded-xl p-2 text-slate-200 font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate-400 block mb-1">Ref Price</label>
                        <input
                          type="number"
                          step="0.00001"
                          value={targetPriceVal}
                          onChange={(e) => setTargetPriceVal(e.target.value)}
                          className="w-full bg-black/40 border border-white/15 rounded-xl p-2 text-slate-200 font-mono"
                        />
                      </div>
                    </div>
                  ) : isIndCond ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-400 block mb-1">Indicator</label>
                        <input
                          type="text"
                          value={indicatorField}
                          onChange={(e) => setIndicatorField(e.target.value)}
                          className="w-full bg-black/40 border border-white/15 rounded-xl p-2 text-slate-200 font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate-400 block mb-1">Threshold</label>
                        <input
                          type="number"
                          step="0.1"
                          value={indicatorThreshold}
                          onChange={(e) => setIndicatorThreshold(e.target.value)}
                          className="w-full bg-black/40 border border-white/15 rounded-xl p-2 text-slate-200 font-mono"
                        />
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="text-[11px] font-semibold text-slate-400 block mb-1">Target Price Level</label>
                      <input
                        type="number"
                        step="0.00001"
                        required
                        value={targetPriceVal}
                        onChange={(e) => setTargetPriceVal(e.target.value)}
                        className="w-full bg-black/40 border border-white/15 rounded-xl p-2 text-slate-200 focus:outline-none font-mono"
                      />
                    </div>
                  )}

                  <div className="flex flex-col justify-end">
                    <button
                      type="submit"
                      disabled={!hasLiveFeed}
                      className="w-full py-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-bold rounded-xl text-xs transition-all cursor-pointer shadow-[0_0_15px_rgba(245,158,11,0.3)]"
                    >
                      Set Alert
                    </button>
                  </div>
                </div>

                {/* Expiration, Cooldown & Notification Options */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-[11px] text-slate-300 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={neverExpires}
                      onChange={(e) => setNeverExpires(e.target.checked)}
                    />
                    <span>Open-Ended (No Expiry)</span>
                  </label>

                  {!neverExpires && (
                    <input
                      type="datetime-local"
                      value={expiresAtInput}
                      onChange={(e) => setExpiresAtInput(e.target.value)}
                      className="bg-black/40 border border-white/15 rounded-xl px-2 py-1 text-slate-200 font-mono"
                    />
                  )}

                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-400">Cooldown (s):</span>
                    <input
                      type="number"
                      min="0"
                      value={cooldownSeconds}
                      onChange={(e) => setCooldownSeconds(e.target.value)}
                      className="w-16 bg-black/40 border border-white/15 rounded-lg px-2 py-1 text-slate-200 font-mono"
                    />
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isPersistent}
                      onChange={(e) => setIsPersistent(e.target.checked)}
                    />
                    <span>Repeat Every Cross</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notifyBrowser}
                      onChange={(e) => handleToggleBrowserNotify(e.target.checked)}
                    />
                    <span>Browser Push Notice</span>
                  </label>
                </div>

                <div>
                  <input
                    type="text"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Alert notification message / webhook note (optional)..."
                    className="w-full bg-black/40 border border-white/15 rounded-xl p-2 text-xs text-slate-200 focus:outline-none"
                  />
                </div>
              </form>

              {/* Active Alerts Table */}
              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                    Configured Price Alerts
                  </h3>
                  <span className="text-[11px] text-slate-400 font-mono">
                    Count: {alerts.length}
                  </span>
                </div>

                {alerts.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-6">
                    No price alerts configured yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-white/10 text-slate-400 text-[11px] uppercase">
                          <th className="py-2 px-3">Symbol</th>
                          <th className="py-2 px-3">Condition</th>
                          <th className="py-2 px-3">Target</th>
                          <th className="py-2 px-3">Message</th>
                          <th className="py-2 px-3">Policy</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5 font-mono">
                        {alerts.map((alt) => (
                          <tr key={alt.id} className="hover:bg-white/[0.04]">
                            <td className="py-2.5 px-3 font-semibold text-white">{alt.symbol}</td>
                            <td className="py-2.5 px-3">
                              <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 font-bold">
                                {alt.condition}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-amber-400 font-bold">
                              {alt.lowerPrice !== undefined && alt.upperPrice !== undefined
                                ? `${alt.lowerPrice}–${alt.upperPrice}`
                                : alt.pctMove !== undefined
                                ? `${alt.pctMove}% @ ${alt.targetPrice}`
                                : alt.targetPrice}
                            </td>
                            <td className="py-2.5 px-3 text-slate-300 font-sans">{alt.message}</td>
                            <td className="py-2.5 px-3 text-[10px] text-slate-400">
                              {alt.neverExpires ? '∞' : 'Exp'} · {alt.cooldownSeconds ?? 0}s CD
                            </td>
                            <td className="py-2.5 px-3 font-sans">
                              {alt.isTriggered ? (
                                <span className="text-emerald-400 font-semibold">Triggered</span>
                              ) : (
                                <span className="text-slate-400">Armed</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <button
                                type="button"
                                aria-label={`Delete alert for ${alt.symbol}`}
                                onClick={() => handleDeleteAlert(alt.id)}
                                className="p-1 text-rose-400 hover:text-rose-300 hover:bg-rose-500/20 rounded cursor-pointer transition-all"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeSubTab === 'WEBHOOKS' && (
            <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Webhook className="w-4 h-4" />
                  <span>Server-Side Webhook & HMAC Status</span>
                </h3>
                <button
                  type="button"
                  onClick={navigateToIntegrationsSettings}
                  className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <SettingsIcon className="w-3.5 h-3.5" />
                  <span>Open Settings → Integrations &amp; Secrets</span>
                </button>
              </div>

              <div className="divide-y divide-white/10 text-xs">
                <div className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-400">Destination Webhook HTTPS URL</span>
                  <span className="font-mono text-slate-200 truncate max-w-md">
                    {webhookUrl || 'Not configured'}
                  </span>
                </div>

                <div className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-400">HMAC Signing Secret (X-ODIN-Signature)</span>
                  <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-slate-200">
                    {webhookSecretConfigured ? (
                      <>
                        <KeyRound className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-300">
                          {webhookSecretLast4 ? `Configured ••••${webhookSecretLast4}` : 'Configured ••••'}
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-3.5 h-3.5 text-slate-400" />
                        <span className="text-slate-400">Not set</span>
                      </>
                    )}
                  </span>
                </div>

                <div className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-400">Delivery Policy</span>
                  <span className="font-mono tabular-nums text-slate-200">
                    {webhookEnabled ? 'Enabled' : 'Paused'} · {webhookRetries} max retries
                  </span>
                </div>
              </div>

              <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleTestWebhook}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 font-bold text-xs flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Fire Signed Webhook Test</span>
                </button>

                {testWebhookStatus && (
                  <span className="text-xs font-mono text-slate-200">{testWebhookStatus}</span>
                )}
              </div>
            </div>
          )}

          {activeSubTab === 'LOGS' && (
            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
              <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                Webhook Delivery Logs
              </h3>

              {webhookHistory.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6">No webhook deliveries recorded yet.</p>
              ) : (
                <div className="space-y-2">
                  {webhookHistory.map((log) => (
                    <div key={log.id} className="p-3 rounded-xl bg-black/40 border border-white/10 text-xs font-mono space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-amber-400">{log.symbol}</span>
                        <span className={`px-2 py-0.5 rounded text-[10px] ${log.status === 'SUCCESS' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}`}>
                          {log.status} {log.statusCode ? `(HTTP ${log.statusCode})` : ''} · {log.attempts ?? 1} attempt(s)
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">{log.url}</div>
                      {log.signature && (
                        <div className="text-[10px] text-cyan-300/80 truncate">Sig: {log.signature}</div>
                      )}
                      {log.responseSnippet && (
                        <div className="text-[10px] text-slate-400 truncate">{log.responseSnippet}</div>
                      )}
                      <div className="text-[10px] text-slate-400">
                        {new Date(log.timestamp).toLocaleTimeString()} · Price: {log.price}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
