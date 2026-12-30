import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Download,
  KeyRound,
  Link2,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
  Unplug,
} from 'lucide-react';
import type {
  MetaApiRegion,
  Mt5ConnectionMode,
  Mt5StatusResponse,
} from '../../types/mt5';
import type { ScoutTimeframePreset } from '../../types/scout';
import {
  disconnectMt5,
  issueMt5EaToken,
  revokeMt5EaToken,
  saveMt5Config,
  syncMt5Now,
  testMt5Connection,
} from '../../lib/mt5/mt5Client';
import { generateMt5BridgeEaSource } from '../../lib/mt5/mt5Helpers';
import {
  DEFAULT_SCOUT_MT5_BOT_CONFIG,
  generateStandaloneScoutMt5Bot,
} from '../../lib/mt5/scoutMt5BotGenerator';

export interface ScoutMt5PanelProps {
  mt5Status?: Mt5StatusResponse | null;
  defaultPairs?: string[];
  onStatusUpdate?: (next: Mt5StatusResponse) => void;
  onRefreshStatus?: () => Promise<Mt5StatusResponse | null>;
}

type PanelMode = 'STANDALONE_BOT' | 'EA_BRIDGE' | 'METAAPI';

const METAAPI_REGIONS: Array<{ id: MetaApiRegion; label: string }> = [
  { id: 'new-york', label: 'New York' },
  { id: 'london', label: 'London' },
  { id: 'singapore', label: 'Singapore' },
  { id: 'vint-hill', label: 'Vint Hill' },
];

export const ScoutMt5Panel: React.FC<ScoutMt5PanelProps> = ({
  mt5Status: mt5StatusProp = null,
  defaultPairs,
  onStatusUpdate,
  onRefreshStatus,
}) => {
  const mt5Status = mt5StatusProp;
  const applyMt5StatusUpdate = (next: Mt5StatusResponse) => {
    onStatusUpdate?.(next);
  };
  const refreshMt5Status = async () => (onRefreshStatus ? onRefreshStatus() : null);

  const [expanded, setExpanded] = useState(false);
  const [selectedMode, setSelectedMode] = useState<PanelMode>('STANDALONE_BOT');
  const [symbolSuffix, setSymbolSuffix] = useState('');
  const [useRiskSizing, setUseRiskSizing] = useState(true);
  const [riskPercent, setRiskPercent] = useState('1.0');
  const [defaultLotSize, setDefaultLotSize] = useState('0.05');
  const [maxOpenPositions, setMaxOpenPositions] = useState('10');
  const [pollIntervalSec, setPollIntervalSec] = useState('5');
  const [metaApiRegion, setMetaApiRegion] = useState<MetaApiRegion>('new-york');
  const [metaApiAccountId, setMetaApiAccountId] = useState('');
  const [metaApiToken, setMetaApiToken] = useState('');

  // Standalone MT5 Bot (.mq5) generator state
  const [botPairsInput, setBotPairsInput] = useState(() =>
    defaultPairs && defaultPairs.length > 0
      ? defaultPairs.map((p) => p.replace(/[^A-Za-z0-9._-]/g, '').toUpperCase()).join(',')
      : DEFAULT_SCOUT_MT5_BOT_CONFIG.pairs.join(',')
  );
  const [botTimeframe, setBotTimeframe] = useState<ScoutTimeframePreset>(
    DEFAULT_SCOUT_MT5_BOT_CONFIG.timeframePreset
  );
  const [botTargetRR, setBotTargetRR] = useState(String(DEFAULT_SCOUT_MT5_BOT_CONFIG.targetRR));
  const [botMinConf, setBotMinConf] = useState(String(DEFAULT_SCOUT_MT5_BOT_CONFIG.minConfluences));
  const [botCooldownMin, setBotCooldownMin] = useState(String(DEFAULT_SCOUT_MT5_BOT_CONFIG.cooldownMinutes));
  const [botMoveBE, setBotMoveBE] = useState('0');
  const [botUseFvg, setBotUseFvg] = useState(true);
  const [botUseOb, setBotUseOb] = useState(true);
  const [botUseMss, setBotUseMss] = useState(true);
  const [botUseSweep, setBotUseSweep] = useState(true);
  const [botRequireDiscountPrem, setBotRequireDiscountPrem] = useState(true);
  const [botRequireKillZone, setBotRequireKillZone] = useState(false);
  const [botDrawMarkups, setBotDrawMarkups] = useState(true);
  const [botSaveCsv, setBotSaveCsv] = useState(true);
  const [botDemoOnly, setBotDemoOnly] = useState(true);

  const [newlyIssuedToken, setNewlyIssuedToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'token' | 'url' | 'bot' | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const serverOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://your-odin-server.example.com';

  useEffect(() => {
    if (!mt5Status?.config) return;
    const c = mt5Status.config;
    if (c.mode === 'EA_BRIDGE' || c.mode === 'METAAPI') {
      setSelectedMode(c.mode);
    }
    setSymbolSuffix(c.symbolSuffix || '');
    setUseRiskSizing(c.useRiskSizing);
    setRiskPercent(String(c.riskPercent));
    setDefaultLotSize(String(c.defaultLotSize));
    setMaxOpenPositions(String(c.maxOpenPositions));
    setPollIntervalSec(String(c.pollIntervalSec));
    setMetaApiRegion(c.metaApiRegion);
    setMetaApiAccountId(c.metaApiAccountId || '');
  }, [mt5Status?.config?.updatedAt]);

  const showFeedback = (type: 'success' | 'error' | 'info', message: string) => {
    setFeedback({ type, message });
  };

  const handleCopy = async (text: string, which: 'token' | 'url' | 'bot') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(which);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      showFeedback('info', 'Copy manually from the input field.');
    }
  };

  const buildStandaloneBotSource = () =>
    generateStandaloneScoutMt5Bot({
      pairs: botPairsInput.split(',').map((s) => s.trim()).filter(Boolean),
      symbolSuffix,
      timeframePreset: botTimeframe,
      riskPercent: Number(riskPercent) || 1.0,
      targetRR: Number(botTargetRR) || 2.0,
      minConfluences: Math.max(1, Math.round(Number(botMinConf) || 2)),
      cooldownMinutes: Math.max(1, Math.round(Number(botCooldownMin) || 60)),
      maxOpenPositions: Math.max(1, Math.round(Number(maxOpenPositions) || 5)),
      moveToBEAtR: Math.max(0, Number(botMoveBE) || 0),
      useFvg: botUseFvg,
      useOrderBlock: botUseOb,
      useMss: botUseMss,
      useLiquiditySweep: botUseSweep,
      requireDiscountPremium: botRequireDiscountPrem,
      requireKillZone: botRequireKillZone,
      drawMarkups: botDrawMarkups,
      saveCsvLog: botSaveCsv,
      demoOnlyLock: botDemoOnly,
      magicNumber: mt5Status?.config.magicNumber,
    });

  const handleDownloadStandaloneBot = () => {
    const source = buildStandaloneBotSource();
    const blob = new Blob([source], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'ODIN_Scout_Bot.mq5');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showFeedback(
      'success',
      'Downloaded ODIN_Scout_Bot.mq5. Compile it in MetaEditor (F7), attach to one chart on your MT5 Demo account, and turn on Algo Trading — no bridge or API keys needed.'
    );
  };

  const handleDownloadEa = () => {
    const source = generateMt5BridgeEaSource({
      baseUrl: serverOrigin,
      symbolSuffix,
      magicNumber: mt5Status?.config.magicNumber,
      pollIntervalSec: Number(pollIntervalSec) || 5,
      maxSlippagePoints: mt5Status?.config.maxSlippagePoints,
    });
    const blob = new Blob([source], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'ODIN_Scout_Bridge.mq5');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showFeedback(
      'success',
      'Downloaded ODIN_Scout_Bridge.mq5. Paste your Bridge Token into the EA Inputs inside MT5 (it is never embedded in the file).'
    );
  };

  const handleSaveConfig = async (overrides?: {
    enabled?: boolean;
    autoDispatchScoutTrades?: boolean;
    mode?: Exclude<Mt5ConnectionMode, 'NONE'>;
  }) => {
    setBusyAction('save');
    setFeedback(null);
    const fallbackMode: Exclude<Mt5ConnectionMode, 'NONE'> =
      selectedMode === 'METAAPI' ? 'METAAPI' : 'EA_BRIDGE';
    const targetMode = overrides?.mode ?? fallbackMode;
    const res = await saveMt5Config({
      mode: targetMode,
      enabled: overrides?.enabled ?? true,
      autoDispatchScoutTrades:
        overrides?.autoDispatchScoutTrades ?? mt5Status?.config.autoDispatchScoutTrades ?? true,
      symbolSuffix,
      useRiskSizing,
      riskPercent: Number(riskPercent) || 1.0,
      defaultLotSize: Number(defaultLotSize) || 0.05,
      maxOpenPositions: Math.max(1, Math.round(Number(maxOpenPositions) || 10)),
      pollIntervalSec: Math.max(2, Math.round(Number(pollIntervalSec) || 5)),
      ...(targetMode === 'METAAPI'
        ? {
            metaApiRegion,
            metaApiAccountId: metaApiAccountId.trim(),
            ...(metaApiToken.trim() ? { metaApiToken: metaApiToken.trim() } : {}),
          }
        : {}),
    });
    setBusyAction(null);

    if (!res.ok || !res.data) {
      showFeedback('error', res.error || 'Could not save MT5 configuration.');
      return;
    }
    applyMt5StatusUpdate(res.data);
    if (targetMode === 'METAAPI' && metaApiToken.trim()) {
      setMetaApiToken('');
    }
    showFeedback(
      'success',
      targetMode === 'METAAPI'
        ? 'MT5 Demo account verified & connected via MetaApi Cloud.'
        : 'MT5 EA Bridge settings saved.'
    );
  };

  const handleToggleAutoDispatch = async () => {
    if (!mt5Status) return;
    const nextVal = !mt5Status.config.autoDispatchScoutTrades;
    await handleSaveConfig({
      enabled: mt5Status.config.enabled,
      autoDispatchScoutTrades: nextVal,
      mode:
        mt5Status.config.mode === 'NONE'
          ? selectedMode === 'METAAPI'
            ? 'METAAPI'
            : 'EA_BRIDGE'
          : mt5Status.config.mode,
    });
  };

  const handleGenerateToken = async () => {
    setBusyAction('token');
    setFeedback(null);
    const res = await issueMt5EaToken();
    setBusyAction(null);
    if (!res.ok || !res.data) {
      showFeedback('error', res.error || 'Failed to generate EA Bridge token.');
      return;
    }
    setNewlyIssuedToken(res.data.token);
    applyMt5StatusUpdate(res.data.status);
    showFeedback(
      'info',
      'New EA Bridge token generated. Copy it now and paste it into ODIN_Scout_Bridge.mq5 inside MT5 — it is shown only once.'
    );
  };

  const handleRevokeToken = async () => {
    setBusyAction('revoke');
    setFeedback(null);
    const res = await revokeMt5EaToken();
    setBusyAction(null);
    if (!res.ok || !res.data) {
      showFeedback('error', res.error || 'Failed to revoke token.');
      return;
    }
    setNewlyIssuedToken(null);
    applyMt5StatusUpdate(res.data.status);
    showFeedback('info', 'EA Bridge token revoked.');
  };

  const handleTestConnection = async () => {
    setBusyAction('test');
    setFeedback(null);
    const res = await testMt5Connection();
    setBusyAction(null);
    if (!res.ok || !res.data) {
      showFeedback('error', res.error || 'Connection test failed.');
      return;
    }
    applyMt5StatusUpdate(res.data.status);
    showFeedback(res.data.ok ? 'success' : 'info', res.data.message);
  };

  const handleSyncNow = async () => {
    setBusyAction('sync');
    setFeedback(null);
    const res =
      mt5Status?.config.mode === 'METAAPI' ? await syncMt5Now() : null;
    if (res) {
      setBusyAction(null);
      if (!res.ok || !res.data) {
        showFeedback('error', res.error || 'MT5 sync failed.');
        return;
      }
      applyMt5StatusUpdate(res.data);
      showFeedback(
        'success',
        `Synced MT5 DEMO (${res.data.positions.length} open positions, ${res.data.recentDeals.length} recent closed deals).`
      );
      return;
    }
    const refreshed = await refreshMt5Status();
    setBusyAction(null);
    if (refreshed) {
      showFeedback(
        refreshed.connected ? 'success' : 'info',
        refreshed.connected
          ? `Refreshed MT5 EA Bridge (${refreshed.positions.length} open positions).`
          : 'Refreshed status. Waiting for MT5 EA heartbeat.'
      );
    } else {
      showFeedback('error', 'Unable to reach ODIN server for MT5 status.');
    }
  };

  const handleDisconnect = async () => {
    setBusyAction('disconnect');
    setFeedback(null);
    const res = await disconnectMt5();
    setBusyAction(null);
    if (!res.ok || !res.data) {
      showFeedback('error', res.error || 'Failed to disconnect MT5.');
      return;
    }
    setNewlyIssuedToken(null);
    setMetaApiToken('');
    applyMt5StatusUpdate(res.data);
    showFeedback('info', 'MT5 Demo bridge disconnected and credentials cleared.');
  };

  const status: Mt5StatusResponse | null = mt5Status;
  const connected = Boolean(status?.connected);
  const enabled = Boolean(status?.config.enabled && status?.config.mode !== 'NONE');
  const autoDispatch = Boolean(status?.config.autoDispatchScoutTrades);
  const account = status?.account;
  const positions = status?.positions || [];
  const recentOrders = (status?.orders || []).slice(0, 8);

  const badgeTone = connected
    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
    : enabled
      ? 'bg-amber-500/15 border-amber-400/40 text-amber-200'
      : 'bg-white/[0.05] border-white/15 text-slate-300';

  const badgeLabel = connected
    ? `Connected${account?.login ? ` · #${account.login}` : ''}`
    : enabled
      ? status?.config.mode === 'EA_BRIDGE'
        ? 'Waiting for MT5 EA'
        : 'Configured · Offline'
      : 'Not Connected';

  return (
    <section
      aria-label="MT5 Demo Account Bridge"
      data-testid="scout-mt5-panel"
      className="rounded-2xl bg-black/35 border border-emerald-400/20 p-4 space-y-3"
    >
      {/* Compact Header Strip */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center text-emerald-300 shrink-0">
              <Link2 className="w-4 h-4" aria-hidden="true" />
            </div>
            <h3 className="text-sm font-bold text-white tracking-tight">
              Live MT5 Demo Bridge
            </h3>
            <span className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-semibold ${badgeTone}`}>
              {badgeLabel}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/10 border border-sky-400/30 text-[10px] font-mono font-semibold text-sky-200 uppercase">
              <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
              Demo-Only Lock
            </span>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed max-w-2xl">
            Forward Scout Lab test trades straight to a real <strong className="text-slate-200">MT5 Demo</strong> account so you can watch them live on MT5 Desktop &amp; Mobile and sync real broker outcomes back here.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {enabled && (
            <button
              type="button"
              aria-pressed={autoDispatch}
              disabled={busyAction !== null}
              onClick={handleToggleAutoDispatch}
              className={`px-3 py-1.5 min-h-[34px] rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                autoDispatch
                  ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-100 hover:bg-emerald-500/30'
                  : 'bg-white/[0.04] border-white/15 text-slate-300 hover:bg-white/[0.08]'
              }`}
            >
              <span>Auto-Send to MT5: {autoDispatch ? 'ON' : 'OFF'}</span>
            </button>
          )}

          {enabled && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleSyncNow}
              className="px-3 py-1.5 min-h-[34px] rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/15 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-emerald-300 ${busyAction === 'sync' ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Sync MT5</span>
            </button>
          )}

          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="px-3 py-1.5 min-h-[34px] rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-xs font-semibold text-emerald-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <span>{expanded ? 'Hide Setup' : enabled ? 'Manage MT5' : 'Get MT5 Bot / Connect'}</span>
            {expanded ? (
              <ChevronUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Live MT5 Account Telemetry Strip */}
      {account && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-white/10 text-xs font-mono tabular-nums">
          <div className="rounded-xl bg-black/40 border border-white/[0.06] px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">MT5 Balance</div>
            <div className="text-sm font-bold text-white mt-0.5">
              {account.currency} {account.balance.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </div>
            <div className="text-[10px] text-slate-400 truncate">{account.server || account.broker}</div>
          </div>
          <div className="rounded-xl bg-black/40 border border-white/[0.06] px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">MT5 Equity</div>
            <div className="text-sm font-bold text-emerald-300 mt-0.5">
              {account.currency} {account.equity.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </div>
            <div className="text-[10px] text-slate-400">Leverage 1:{account.leverage || '—'}</div>
          </div>
          <div className="rounded-xl bg-black/40 border border-white/[0.06] px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Open on MT5</div>
            <div className="text-sm font-bold text-white mt-0.5">{positions.length}</div>
            <div className="text-[10px] text-slate-400">
              {status?.orders.filter((o) => o.status === 'QUEUED' || o.status === 'DISPATCHED').length || 0} queued
            </div>
          </div>
          <div className="rounded-xl bg-black/40 border border-white/[0.06] px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Last Heartbeat</div>
            <div className="text-sm font-bold text-slate-100 mt-0.5">
              {status?.lastHeartbeatAt
                ? new Date(status.lastHeartbeatAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
                : '—'}
            </div>
            <div className="text-[10px] text-slate-400">
              {status?.config.mode === 'EA_BRIDGE' ? 'EA Bridge' : 'MetaApi Cloud'}
            </div>
          </div>
        </div>
      )}

      {/* Feedback Banner */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`px-3.5 py-2.5 rounded-xl border text-xs flex items-start justify-between gap-2 ${
            feedback.type === 'error'
              ? 'bg-rose-500/10 border-rose-400/35 text-rose-200'
              : feedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-400/35 text-emerald-200'
                : 'bg-sky-500/10 border-sky-400/35 text-sky-200'
          }`}
        >
          <span className="inline-flex items-start gap-2">
            {feedback.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-80 hover:opacity-100 cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Expanded Configuration Wizard */}
      {expanded && (
        <div className="pt-3 border-t border-white/10 space-y-4">
          {/* Connection Mode Switcher */}
          <div className="grid md:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => setSelectedMode('STANDALONE_BOT')}
              className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                selectedMode === 'STANDALONE_BOT'
                  ? 'bg-emerald-500/15 border-emerald-400/50 text-white'
                  : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.06]'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-bold">
                <Bot className="w-4 h-4 text-emerald-300 shrink-0" aria-hidden="true" />
                <span>Standalone MT5 Bot</span>
                <span className="ml-auto px-1.5 py-0.5 rounded bg-emerald-500/20 text-[9px] font-mono text-emerald-200 uppercase">
                  Easiest
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                Download Scout as a native MQL5 robot (.mq5). Drop it straight into MT5 — zero API keys, zero WebRequest URLs, zero bridge needed.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setSelectedMode('EA_BRIDGE')}
              className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                selectedMode === 'EA_BRIDGE'
                  ? 'bg-amber-500/15 border-amber-400/50 text-white'
                  : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.06]'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-bold">
                <Terminal className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
                <span>MT5 EA Bridge</span>
                <span className="ml-auto px-1.5 py-0.5 rounded bg-amber-500/20 text-[9px] font-mono text-amber-200 uppercase">
                  Sync ODIN
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                Forwards live ODIN Scout signals to MT5 Desktop and syncs real broker outcomes back into Scout Lab.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setSelectedMode('METAAPI')}
              className={`p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                selectedMode === 'METAAPI'
                  ? 'bg-sky-500/15 border-sky-400/50 text-white'
                  : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.06]'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-bold">
                <Cloud className="w-4 h-4 text-sky-300 shrink-0" aria-hidden="true" />
                <span>MetaApi Cloud REST</span>
                <span className="ml-auto px-1.5 py-0.5 rounded bg-sky-500/20 text-[9px] font-mono text-sky-200 uppercase">
                  No PC
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                Connects via MetaApi Cloud so ODIN executes directly in the cloud even when your PC is off.
              </p>
            </button>
          </div>

          {selectedMode === 'STANDALONE_BOT' ? (
            <div className="rounded-xl bg-black/45 border border-emerald-400/25 p-3.5 space-y-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-white">Standalone ODIN Scout MT5 Bot (ODIN_Scout_Bot.mq5)</div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Runs ODIN&apos;s real multi-timeframe ICT/SMC engine directly on your broker&apos;s live candles inside MT5 (closed bars only, live tick-value risk sizing, optional CSV log &amp; on-chart Fib/POI drawings).
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                <label className="space-y-1 col-span-2">
                  <span className="text-[10px] font-mono uppercase text-slate-400">Watchlist Pairs (comma-separated)</span>
                  <input
                    type="text"
                    value={botPairsInput}
                    onChange={(e) => setBotPairsInput(e.target.value)}
                    placeholder="EURUSD,GBPUSD,USDJPY,XAUUSD"
                    className="w-full bg-black/60 border border-white/15 rounded-xl px-2.5 py-2 text-xs text-slate-100 font-mono"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[10px] font-mono uppercase text-slate-400">Timeframes</span>
                  <select
                    value={botTimeframe}
                    onChange={(e) => setBotTimeframe(e.target.value as ScoutTimeframePreset)}
                    className="w-full bg-black/60 border border-white/15 rounded-xl px-2.5 py-2 text-xs text-slate-100 font-mono"
                  >
                    <option value="4h/15m">H4 → M15</option>
                    <option value="1h/5m">H1 → M5</option>
                    <option value="15m/1m">M15 → M1</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[10px] font-mono uppercase text-slate-400">Risk % / Trade</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0.05"
                    max="10"
                    value={riskPercent}
                    onChange={(e) => setRiskPercent(e.target.value)}
                    className="w-full bg-black/60 border border-white/15 rounded-xl px-2.5 py-2 text-xs text-slate-100 font-mono"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[10px] font-mono uppercase text-slate-400">Target R:R</span>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="10"
                    value={botTargetRR}
                    onChange={(e) => setBotTargetRR(e.target.value)}
                    className="w-full bg-black/60 border border-white/15 rounded-xl px-2.5 py-2 text-xs text-slate-100 font-mono"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[10px] font-mono uppercase text-slate-400">Broker Suffix</span>
                  <input
                    type="text"
                    value={symbolSuffix}
                    onChange={(e) => setSymbolSuffix(e.target.value)}
                    placeholder="e.g. m, .pro"
                    className="w-full bg-black/60 border border-white/15 rounded-xl px-2.5 py-2 text-xs text-slate-100 font-mono"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[10px] font-mono uppercase text-slate-400">Min Confluences</span>
                  <input
                    type="number"
                    min="1"
                    max="6"
                    value={botMinConf}
                    onChange={(e) => setBotMinConf(e.target.value)}
                    className="w-full bg-black/60 border border-white/15 rounded-xl px-2.5 py-2 text-xs text-slate-100 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] font-mono uppercase text-slate-400">Cooldown (min)</span>
                  <input
                    type="number"
                    min="1"
                    max="1440"
                    value={botCooldownMin}
                    onChange={(e) => setBotCooldownMin(e.target.value)}
                    className="w-full bg-black/60 border border-white/15 rounded-xl px-2.5 py-2 text-xs text-slate-100 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] font-mono uppercase text-slate-400">Max Open</span>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={maxOpenPositions}
                    onChange={(e) => setMaxOpenPositions(e.target.value)}
                    className="w-full bg-black/60 border border-white/15 rounded-xl px-2.5 py-2 text-xs text-slate-100 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] font-mono uppercase text-slate-400">Auto-BE at +R (0=off)</span>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="5"
                    value={botMoveBE}
                    onChange={(e) => setBotMoveBE(e.target.value)}
                    className="w-full bg-black/60 border border-white/15 rounded-xl px-2.5 py-2 text-xs text-slate-100 font-mono"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                {(
                  [
                    ['FVG', botUseFvg, setBotUseFvg],
                    ['Order Blocks', botUseOb, setBotUseOb],
                    ['MSS', botUseMss, setBotUseMss],
                    ['Liquidity Sweeps', botUseSweep, setBotUseSweep],
                    ['Discount / Premium', botRequireDiscountPrem, setBotRequireDiscountPrem],
                    ['Kill Zones Only', botRequireKillZone, setBotRequireKillZone],
                    ['Draw Fib/POI', botDrawMarkups, setBotDrawMarkups],
                    ['CSV Trade Log', botSaveCsv, setBotSaveCsv],
                    ['Demo-Only Lock', botDemoOnly, setBotDemoOnly],
                  ] as Array<[string, boolean, React.Dispatch<React.SetStateAction<boolean>>]>
                ).map(([label, checked, setter]) => (
                  <label
                    key={label}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border cursor-pointer select-none ${
                      checked
                        ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-100'
                        : 'bg-white/[0.03] border-white/10 text-slate-400'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => setter(e.target.checked)}
                      className="accent-emerald-400"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleDownloadStandaloneBot}
                  className="px-4 py-2 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/50 text-xs font-bold text-emerald-100 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  <span>Download ODIN_Scout_Bot.mq5</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleCopy(buildStandaloneBotSource(), 'bot')}
                  className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-semibold text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                  <span>{copiedKey === 'bot' ? 'Copied Code!' : 'Copy MQL5 Code'}</span>
                </button>
              </div>

              <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-300 pt-2 border-t border-white/10 leading-relaxed">
                <li>
                  Open MT5 → <code className="text-emerald-200">File → Open Data Folder → MQL5 → Experts</code> and paste <code className="text-emerald-200">ODIN_Scout_Bot.mq5</code>.
                </li>
                <li>
                  Open <strong className="text-white">MetaEditor</strong> (<kbd className="px-1 rounded bg-white/10">F4</kbd>), double-click the file, and press <kbd className="px-1 rounded bg-white/10">F7</kbd> to compile (0 errors).
                </li>
                <li>
                  Back in MT5, drag <code className="text-emerald-200">ODIN_Scout_Bot</code> onto one chart on your <strong className="text-white">DEMO</strong> account and turn on <strong className="text-white">Algo Trading</strong>. It automatically scans your watchlist and opens live test trades visible on MT5 Desktop &amp; Mobile.
                </li>
              </ol>
            </div>
          ) : selectedMode === 'EA_BRIDGE' ? (
            <div className="rounded-xl bg-black/45 border border-white/10 p-3.5 space-y-3 text-xs">
              <div className="font-semibold text-white">Self-Hosted MT5 EA Bridge Setup</div>
              <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-slate-300 leading-relaxed">
                <li>
                  Click <strong className="text-white">Generate Bridge Token</strong> and copy it.
                </li>
                <li>
                  Click <strong className="text-white">Download .mq5 EA</strong>, put it in MT5 → <code className="text-emerald-200">File → Open Data Folder → MQL5 → Experts</code>, and press <kbd className="px-1 rounded bg-white/10">F7</kbd> in MetaEditor to compile.
                </li>
                <li>
                  In MT5, open <code className="text-emerald-200">Tools → Options → Expert Advisors</code>, enable <strong className="text-white">Allow WebRequest for listed URL</strong>, and add:
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <code className="px-2 py-1 rounded-lg bg-black/60 border border-white/10 text-emerald-200 font-mono text-[11px]">
                      {serverOrigin}
                    </code>
                    <button
                      type="button"
                      onClick={() => handleCopy(serverOrigin, 'url')}
                      className="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" aria-hidden="true" />
                      {copiedKey === 'url' ? 'Copied' : 'Copy URL'}
                    </button>
                  </div>
                </li>
                <li>
                  Attach <code className="text-emerald-200">ODIN_Scout_Bridge</code> to any chart on your <strong className="text-white">MT5 DEMO</strong> account, paste the token into <code className="text-emerald-200">BridgeToken</code>, and enable <strong className="text-white">Algo Trading</strong>.
                </li>
              </ol>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleGenerateToken}
                  className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-emerald-100 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                  {status?.config.eaTokenConfigured ? 'Rotate Bridge Token' : 'Generate Bridge Token'}
                </button>

                <button
                  type="button"
                  onClick={handleDownloadEa}
                  className="px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-100 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                  Download .mq5 EA
                </button>

                {status?.config.eaTokenConfigured && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={handleRevokeToken}
                    className="px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/30 text-rose-200 font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Revoke Token (••••{status.config.eaTokenLast4})
                  </button>
                )}
              </div>

              {newlyIssuedToken && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 p-3 space-y-1.5">
                  <div className="text-[11px] font-semibold text-amber-200">
                    Copy your Bridge Token now (shown once):
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={newlyIssuedToken}
                      aria-label="New MT5 EA Bridge token"
                      className="flex-1 min-w-[200px] bg-black/60 border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-amber-100"
                    />
                    <button
                      type="button"
                      onClick={() => handleCopy(newlyIssuedToken, 'token')}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500/25 hover:bg-amber-500/35 border border-amber-400/45 text-amber-100 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" aria-hidden="true" />
                      {copiedKey === 'token' ? 'Copied' : 'Copy Token'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl bg-black/45 border border-white/10 p-3.5 space-y-3 text-xs">
              <div className="font-semibold text-white">MetaApi Cloud Credentials (DEMO Account Only)</div>
              <div className="grid sm:grid-cols-3 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[10px] font-mono uppercase text-slate-400">Region</span>
                  <select
                    value={metaApiRegion}
                    onChange={(e) => setMetaApiRegion(e.target.value as MetaApiRegion)}
                    className="w-full bg-black/60 border border-white/15 rounded-xl px-2.5 py-2 text-xs text-slate-100 font-mono"
                  >
                    {METAAPI_REGIONS.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label} ({r.id})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[10px] font-mono uppercase text-slate-400">MetaApi Account ID</span>
                  <input
                    type="text"
                    value={metaApiAccountId}
                    onChange={(e) => setMetaApiAccountId(e.target.value)}
                    placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                    className="w-full bg-black/60 border border-white/15 rounded-xl px-3 py-2 text-xs text-slate-100 font-mono"
                  />
                </label>
              </div>

              <label className="space-y-1 block">
                <span className="text-[10px] font-mono uppercase text-slate-400">
                  MetaApi Auth Token {status?.config.metaApiTokenConfigured ? `(saved · ••••${status.config.metaApiTokenLast4})` : ''}
                </span>
                <input
                  type="password"
                  value={metaApiToken}
                  onChange={(e) => setMetaApiToken(e.target.value)}
                  placeholder={
                    status?.config.metaApiTokenConfigured
                      ? 'Leave blank to keep existing encrypted token'
                      : 'Paste MetaApi API auth token (stored server-side only)'
                  }
                  className="w-full bg-black/60 border border-white/15 rounded-xl px-3 py-2 text-xs text-slate-100 font-mono"
                />
              </label>

              <p className="text-[11px] text-slate-400">
                Tokens stay encrypted on the ODIN backend and are never returned to the browser. Before saving or placing any trade, ODIN checks MetaApi&apos;s <code className="text-sky-200">/account-information</code> and blocks non-DEMO accounts automatically.
              </p>
            </div>
          )}

          {/* Shared Execution & Lot Sizing Controls (Bridge / MetaApi modes) */}
          {selectedMode !== 'STANDALONE_BOT' && (
          <>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
            <label className="space-y-1">
              <span className="text-[10px] font-mono uppercase text-slate-400">Symbol Suffix</span>
              <input
                type="text"
                value={symbolSuffix}
                onChange={(e) => setSymbolSuffix(e.target.value)}
                placeholder="e.g. m, .pro"
                className="w-full bg-black/50 border border-white/15 rounded-xl px-2.5 py-2 text-xs text-slate-100 font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[10px] font-mono uppercase text-slate-400">Lot Mode</span>
              <select
                value={useRiskSizing ? 'risk' : 'fixed'}
                onChange={(e) => setUseRiskSizing(e.target.value === 'risk')}
                className="w-full bg-black/50 border border-white/15 rounded-xl px-2.5 py-2 text-xs text-slate-100 font-mono"
              >
                <option value="risk">Risk % Sizing</option>
                <option value="fixed">Fixed Lots</option>
              </select>
            </label>

            {useRiskSizing ? (
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-slate-400">Risk % / Trade</span>
                <input
                  type="number"
                  step="0.1"
                  min="0.05"
                  max="10"
                  value={riskPercent}
                  onChange={(e) => setRiskPercent(e.target.value)}
                  className="w-full bg-black/50 border border-white/15 rounded-xl px-2.5 py-2 text-xs text-slate-100 font-mono"
                />
              </label>
            ) : (
              <label className="space-y-1">
                <span className="text-[10px] font-mono uppercase text-slate-400">Fixed Lot Size</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="50"
                  value={defaultLotSize}
                  onChange={(e) => setDefaultLotSize(e.target.value)}
                  className="w-full bg-black/50 border border-white/15 rounded-xl px-2.5 py-2 text-xs text-slate-100 font-mono"
                />
              </label>
            )}

            <label className="space-y-1">
              <span className="text-[10px] font-mono uppercase text-slate-400">Max Open</span>
              <input
                type="number"
                min="1"
                max="50"
                value={maxOpenPositions}
                onChange={(e) => setMaxOpenPositions(e.target.value)}
                className="w-full bg-black/50 border border-white/15 rounded-xl px-2.5 py-2 text-xs text-slate-100 font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[10px] font-mono uppercase text-slate-400">Poll (sec)</span>
              <input
                type="number"
                min="2"
                max="120"
                value={pollIntervalSec}
                onChange={(e) => setPollIntervalSec(e.target.value)}
                className="w-full bg-black/50 border border-white/15 rounded-xl px-2.5 py-2 text-xs text-slate-100 font-mono"
              />
            </label>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => handleSaveConfig()}
                className="px-3.5 py-2 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/50 text-xs font-semibold text-emerald-100 cursor-pointer disabled:opacity-50"
              >
                {busyAction === 'save'
                  ? 'Saving…'
                  : selectedMode === 'METAAPI'
                    ? 'Save & Verify Demo Account'
                    : 'Save EA Bridge Settings'}
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleTestConnection}
                className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-semibold text-slate-100 cursor-pointer disabled:opacity-50"
              >
                {busyAction === 'test' ? 'Testing…' : 'Test Connection'}
              </button>
            </div>

            {enabled && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleDisconnect}
                className="px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/30 text-xs font-semibold text-rose-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Unplug className="w-3.5 h-3.5" aria-hidden="true" />
                Disconnect
              </button>
            )}
          </div>
          </>
          )}
        </div>
      )}

      {/* Live MT5 Open Positions Table */}
      {positions.length > 0 && (
        <div className="pt-3 border-t border-white/10 space-y-2">
          <div className="text-[11px] font-mono uppercase tracking-wider text-emerald-200 font-semibold">
            Live MT5 Positions ({positions.length})
          </div>
          <div className="overflow-x-auto rounded-xl border border-white/10 bg-black/40">
            <table className="w-full text-left text-[11px] font-mono">
              <thead className="bg-white/[0.03] text-[10px] uppercase text-slate-400 border-b border-white/10">
                <tr>
                  <th className="py-1.5 px-2.5">Ticket</th>
                  <th className="py-1.5 px-2.5">Symbol</th>
                  <th className="py-1.5 px-2.5">Side</th>
                  <th className="py-1.5 px-2.5 text-right">Lots</th>
                  <th className="py-1.5 px-2.5 text-right">Open</th>
                  <th className="py-1.5 px-2.5 text-right">Current</th>
                  <th className="py-1.5 px-2.5 text-right">Floating P&amp;L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] tabular-nums">
                {positions.map((pos) => (
                  <tr key={pos.positionId || pos.ticket}>
                    <td className="py-1.5 px-2.5 text-slate-300">#{pos.ticket || pos.positionId}</td>
                    <td className="py-1.5 px-2.5 text-white font-semibold">{pos.symbol}</td>
                    <td
                      className={`py-1.5 px-2.5 font-bold ${
                        pos.direction === 'BUY' ? 'text-emerald-400' : 'text-sky-300'
                      }`}
                    >
                      {pos.direction}
                    </td>
                    <td className="py-1.5 px-2.5 text-right text-slate-200">{pos.volume}</td>
                    <td className="py-1.5 px-2.5 text-right text-slate-300">{pos.openPrice}</td>
                    <td className="py-1.5 px-2.5 text-right text-slate-200">{pos.currentPrice}</td>
                    <td
                      className={`py-1.5 px-2.5 text-right font-semibold ${
                        pos.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {pos.profit >= 0 ? `+$${pos.profit.toFixed(2)}` : `-$${Math.abs(pos.profit).toFixed(2)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Recent MT5 Execution Queue / Receipts */}
      {expanded && recentOrders.length > 0 && (
        <div className="pt-2 border-t border-white/10 space-y-2">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400 font-semibold">
            Recent MT5 Dispatches
          </div>
          <div className="space-y-1.5">
            {recentOrders.map((ord) => (
              <div
                key={ord.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-black/40 border border-white/[0.06] text-[11px] font-mono"
              >
                <span className="text-slate-200">
                  <strong className={ord.direction === 'BUY' ? 'text-emerald-400' : 'text-sky-300'}>
                    {ord.direction}
                  </strong>{' '}
                  {ord.symbol} · {ord.volume} lots
                  {ord.ticket ? ` · #${ord.ticket}` : ''}
                </span>
                <span className="flex items-center gap-2">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                      ord.status === 'EXECUTED' || ord.status === 'CLOSED'
                        ? 'bg-emerald-500/20 text-emerald-200'
                        : ord.status === 'FAILED'
                          ? 'bg-rose-500/20 text-rose-200'
                          : 'bg-amber-500/20 text-amber-200'
                    }`}
                  >
                    {ord.status}
                  </span>
                  {ord.error && (
                    <span className="text-rose-300 text-[10px] max-w-[260px] truncate" title={ord.error}>
                      {ord.error}
                    </span>
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
