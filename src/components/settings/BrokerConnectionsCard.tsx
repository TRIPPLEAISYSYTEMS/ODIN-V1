import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Link2,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Unplug,
} from 'lucide-react';
import type { TradingAccount } from '../../types/trade';
import type {
  BrokerAccountMode,
  BrokerAccountSnapshot,
  BrokerConnectionPublic,
  BrokerPlatformKind,
} from '../../types/broker';
import {
  createBrokerConnection,
  deleteBrokerConnection,
  fetchMtEaScript,
  listBrokerConnections,
  syncBrokerConnection,
  testBrokerConnection,
  updateBrokerConnection,
} from '../../lib/brokerClient';
import { isScoutTestDemoAccount } from '../../lib/scout/scoutAutoLog';

interface BrokerConnectionsCardProps {
  accounts: TradingAccount[];
  filterAccountId?: string;
  compact?: boolean;
  defaultShowForm?: boolean;
  onOpenTradeTicket?: (connection: BrokerConnectionPublic) => void;
  onSyncDeals?: (connection: BrokerConnectionPublic, snapshot: BrokerAccountSnapshot) => void;
}

const PLATFORM_LABELS: Record<BrokerPlatformKind, string> = {
  MT5_EA: 'MetaTrader 5 (Native EA Bridge)',
  MT4_EA: 'MetaTrader 4 (Native EA Bridge)',
  METAAPI: 'MetaTrader 4/5 (MetaApi Cloud)',
  OANDA: 'OANDA v20 REST API',
  CUSTOM_REST: 'Custom Broker REST Bridge',
};

function statusBadgeStyle(status: BrokerConnectionPublic['status']): string {
  switch (status) {
    case 'CONNECTED':
      return 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200';
    case 'AWAITING_EA':
      return 'bg-sky-500/20 border-sky-400/40 text-sky-200';
    case 'ERROR':
      return 'bg-rose-500/20 border-rose-400/40 text-rose-200';
    default:
      return 'bg-slate-700/60 border-white/15 text-slate-300';
  }
}

export const BrokerConnectionsCard: React.FC<BrokerConnectionsCardProps> = ({
  accounts,
  filterAccountId,
  compact = false,
  defaultShowForm = false,
  onOpenTradeTicket,
  onSyncDeals,
}) => {
  const linkableAccounts = accounts.filter((acc) => !isScoutTestDemoAccount(acc));
  const scopedAccount = filterAccountId
    ? linkableAccounts.find((acc) => acc.id === filterAccountId)
    : undefined;
  const initialAccount = scopedAccount || linkableAccounts[0];
  const initialMode: BrokerAccountMode =
    initialAccount?.type === 'PROP_FIRM'
      ? 'PROP_FIRM'
      : initialAccount?.type === 'LIVE'
        ? 'LIVE'
        : initialAccount?.type === 'DEMO'
          ? 'DEMO'
          : 'PROP_FIRM';

  const [connections, setConnections] = useState<BrokerConnectionPublic[]>([]);
  const [snapshots, setSnapshots] = useState<Record<string, BrokerAccountSnapshot>>({});
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [oneTimeToken, setOneTimeToken] = useState<{ connectionLabel: string; token: string } | null>(null);

  const [showForm, setShowForm] = useState(defaultShowForm);
  const [selectedAccountId, setSelectedAccountId] = useState(filterAccountId || linkableAccounts[0]?.id || '');
  const [label, setLabel] = useState('');
  const [platform, setPlatform] = useState<BrokerPlatformKind>('MT5_EA');
  const [accountMode, setAccountMode] = useState<BrokerAccountMode>(initialMode);
  const [brokerName, setBrokerName] = useState('FTMO');
  const [brokerAccountId, setBrokerAccountId] = useState('');
  const [serverName, setServerName] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [oandaEnv, setOandaEnv] = useState<'practice' | 'live'>('practice');
  const [metaApiRegion, setMetaApiRegion] = useState('new-york');
  const [customBaseUrl, setCustomBaseUrl] = useState('');
  const [executionEnabled, setExecutionEnabled] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const visibleConnections = filterAccountId
    ? connections.filter((c) => c.accountId === filterAccountId)
    : connections;

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listBrokerConnections();
      setConnections(Array.isArray(res?.connections) ? res.connections : []);
      setSnapshots(res?.snapshots && typeof res.snapshots === 'object' ? res.snapshots : {});
    } catch (err: any) {
      setBanner({ kind: 'info', text: err?.message || 'Unable to load broker connections.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (filterAccountId) {
      setSelectedAccountId(filterAccountId);
      const target = linkableAccounts.find((a) => a.id === filterAccountId);
      if (target) {
        setAccountMode(target.type === 'PROP_FIRM' ? 'PROP_FIRM' : target.type === 'LIVE' ? 'LIVE' : 'DEMO');
      }
      return;
    }
    if (!selectedAccountId && linkableAccounts[0]?.id) {
      setSelectedAccountId(linkableAccounts[0].id);
      const t = linkableAccounts[0].type;
      setAccountMode(t === 'PROP_FIRM' ? 'PROP_FIRM' : t === 'LIVE' ? 'LIVE' : 'DEMO');
    }
  }, [filterAccountId, linkableAccounts, selectedAccountId]);

  const handleAccountSelect = (accId: string) => {
    setSelectedAccountId(accId);
    const acc = linkableAccounts.find((a) => a.id === accId);
    if (acc) {
      setAccountMode(acc.type === 'PROP_FIRM' ? 'PROP_FIRM' : acc.type === 'LIVE' ? 'LIVE' : 'DEMO');
      if (!label) setLabel(`${acc.name} (${platform})`);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAccountId || !brokerName.trim()) {
      setBanner({ kind: 'error', text: 'Select an ODIN account and enter your broker name.' });
      return;
    }
    setSubmitting(true);
    setBanner(null);
    try {
      const res = await createBrokerConnection({
        accountId: selectedAccountId,
        label: label.trim() || `${brokerName.trim()} ${accountMode}`,
        platform,
        accountMode,
        brokerName: brokerName.trim(),
        brokerAccountId: brokerAccountId.trim() || undefined,
        serverName: serverName.trim() || undefined,
        apiToken: apiToken.trim() || undefined,
        oandaEnvironment: platform === 'OANDA' ? oandaEnv : undefined,
        metaApiRegion: platform === 'METAAPI' ? metaApiRegion.trim() || 'new-york' : undefined,
        customBaseUrl: platform === 'CUSTOM_REST' ? customBaseUrl.trim() : undefined,
        executionEnabled,
        autoSyncEnabled: true,
      });

      if (res.oneTimeBridgeToken) {
        setOneTimeToken({
          connectionLabel: res.connection.label,
          token: res.oneTimeBridgeToken,
        });
      }
      setConnections((prev) => [res.connection, ...prev]);
      setBanner({
        kind: 'ok',
        text: res.oneTimeBridgeToken
          ? `Connected ${res.connection.label}. Copy your one-time Bridge Token below and download the EA script.`
          : `Saved broker connection "${res.connection.label}". Click Test / Sync to verify live access.`,
      });
      setShowForm(false);
      setApiToken('');
      setLabel('');
    } catch (err: any) {
      setBanner({ kind: 'error', text: err?.message || 'Failed to save broker connection.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleTestOrSync = async (conn: BrokerConnectionPublic, mode: 'test' | 'sync') => {
    setBanner(null);
    try {
      const res = mode === 'test' ? await testBrokerConnection(conn.id) : await syncBrokerConnection(conn.id);
      if (res.snapshot) {
        setSnapshots((prev) => ({ ...prev, [conn.id]: res.snapshot! }));
        if (mode === 'sync' && onSyncDeals) {
          onSyncDeals(conn, res.snapshot);
        }
      }
      setConnections((prev) =>
        prev.map((c) => (c.id === conn.id ? { ...c, status: res.status, lastError: res.ok ? undefined : res.message } : c))
      );
      setBanner({ kind: res.ok ? 'ok' : 'error', text: res.message });
    } catch (err: any) {
      setBanner({ kind: 'error', text: err?.message || 'Broker request failed.' });
    }
  };

  const handleToggleExecution = async (conn: BrokerConnectionPublic) => {
    try {
      const res = await updateBrokerConnection(conn.id, { executionEnabled: !conn.executionEnabled });
      setConnections((prev) => prev.map((c) => (c.id === conn.id ? res.connection : c)));
      setBanner({
        kind: 'info',
        text: `Native trade execution ${res.connection.executionEnabled ? 'ENABLED' : 'DISABLED'} for ${conn.label}.`,
      });
    } catch (err: any) {
      setBanner({ kind: 'error', text: err?.message || 'Failed to update execution setting.' });
    }
  };

  const handleRotateToken = async (conn: BrokerConnectionPublic) => {
    try {
      const res = await updateBrokerConnection(conn.id, { rotateBridgeToken: true });
      setConnections((prev) => prev.map((c) => (c.id === conn.id ? res.connection : c)));
      if (res.oneTimeBridgeToken) {
        setOneTimeToken({ connectionLabel: conn.label, token: res.oneTimeBridgeToken });
      }
      setBanner({ kind: 'ok', text: `Rotated Bridge Token for ${conn.label}. Update your MT4/MT5 EA Inputs.` });
    } catch (err: any) {
      setBanner({ kind: 'error', text: err?.message || 'Failed to rotate bridge token.' });
    }
  };

  const handleDownloadEa = async (conn: BrokerConnectionPublic) => {
    try {
      const { filename, content } = await fetchMtEaScript(conn.id);
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
      setBanner({ kind: 'ok', text: `Downloaded ${filename}. Compile in MetaEditor and paste your Bridge Token into EA Inputs.` });
    } catch (err: any) {
      setBanner({ kind: 'error', text: err?.message || 'Failed to download EA bridge script.' });
    }
  };

  const handleDelete = async (conn: BrokerConnectionPublic) => {
    try {
      await deleteBrokerConnection(conn.id);
      setConnections((prev) => prev.filter((c) => c.id !== conn.id));
      setBanner({ kind: 'info', text: `Disconnected ${conn.label}.` });
    } catch (err: any) {
      setBanner({ kind: 'error', text: err?.message || 'Failed to disconnect broker.' });
    }
  };

  return (
    <section className={`${compact ? 'pt-4' : 'pt-5'} border-t border-white/10 space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-xs font-bold text-sky-300 uppercase tracking-wider font-mono flex items-center gap-1.5">
            <Link2 className="w-3.5 h-3.5" />
            <span>Broker &amp; MetaTrader (MT4/MT5) Connections</span>
          </h4>
          <p className="text-[11px] text-slate-400">
            {scopedAccount
              ? `Link ${scopedAccount.name} to MT4/MT5 EA Bridge, MetaApi Cloud, OANDA v20, or Custom REST. Connections save immediately to the server bridge.`
              : 'Connect Live & Prop Firm accounts for native execution, real-time tracking, and broker-confirmed fill sync'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={refresh}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Connect Broker / MT</span>
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            banner.kind === 'ok'
              ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
              : banner.kind === 'error'
                ? 'bg-rose-500/15 border-rose-400/35 text-rose-200'
                : 'bg-sky-500/10 border-sky-400/30 text-sky-200'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="text-[11px] underline cursor-pointer shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {oneTimeToken && (
        <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-400/40 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2 font-mono text-amber-200 font-bold">
            <span className="flex items-center gap-1.5">
              <KeyRound className="w-4 h-4" />
              <span>One-Time Bridge Token for {oneTimeToken.connectionLabel}</span>
            </span>
            <button
              type="button"
              onClick={() => setOneTimeToken(null)}
              className="text-[10px] underline cursor-pointer"
            >
              I saved it
            </button>
          </div>
          <p className="text-[11px] text-amber-100/90">
            Shown once only. Paste this token into the <code>OdinBridgeToken</code> input inside your MT4/MT5 Expert Advisor.
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 px-3 py-2 rounded-lg bg-black/60 border border-white/15 font-mono text-[11px] text-white break-all">
              {oneTimeToken.token}
            </code>
            <button
              type="button"
              onClick={() => navigator.clipboard?.writeText(oneTimeToken.token)}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-amber-500 text-slate-950 font-bold text-[11px] cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy</span>
            </button>
          </div>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleCreate} className="p-4 rounded-2xl bg-black/60 border border-sky-400/40 space-y-3 text-xs font-mono">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-slate-400 block mb-1">Link to ODIN Account</label>
              {scopedAccount ? (
                <div className="w-full p-2 rounded-xl bg-black/35 border border-white/10 text-amber-200 truncate">
                  {scopedAccount.name} ({scopedAccount.type})
                </div>
              ) : (
                <select
                  value={selectedAccountId}
                  onChange={(e) => handleAccountSelect(e.target.value)}
                  className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
                >
                  {linkableAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.type})
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Connector Platform</label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as BrokerPlatformKind)}
                className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
              >
                {(Object.keys(PLATFORM_LABELS) as BrokerPlatformKind[]).map((p) => (
                  <option key={p} value={p}>
                    {PLATFORM_LABELS[p]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Account Mode</label>
              <select
                value={accountMode}
                onChange={(e) => setAccountMode(e.target.value as BrokerAccountMode)}
                className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
              >
                <option value="PROP_FIRM">Prop Firm (Live/Eval)</option>
                <option value="LIVE">Live Broker Account</option>
                <option value="DEMO">Demo / Practice</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-slate-400 block mb-1">Broker / Prop Firm Name</label>
              <input
                type="text"
                value={brokerName}
                onChange={(e) => setBrokerName(e.target.value)}
                placeholder="e.g. FTMO, FundedNext, OANDA, IC Markets"
                className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Connection Label</label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. FTMO 100K Phase 1"
                className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">
                {platform === 'OANDA'
                  ? 'OANDA Account ID'
                  : platform === 'METAAPI'
                    ? 'MetaApi Account ID'
                    : 'MT4/MT5 Login / Server Account #'}
              </label>
              <input
                type="text"
                value={brokerAccountId}
                onChange={(e) => setBrokerAccountId(e.target.value)}
                placeholder={platform === 'OANDA' ? '101-001-...' : 'e.g. 52109482'}
                className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
              />
            </div>
          </div>

          {(platform === 'MT5_EA' || platform === 'MT4_EA') && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-slate-400 block mb-1">MT Server Name (optional)</label>
                <input
                  type="text"
                  value={serverName}
                  onChange={(e) => setServerName(e.target.value)}
                  placeholder="e.g. FTMO-Server2"
                  className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
                />
              </div>
              <div className="p-2.5 rounded-xl bg-sky-500/10 border border-sky-400/25 text-[11px] text-sky-100">
                Zero paid middleware: ODIN generates a direct MQL{platform === 'MT5_EA' ? '5' : '4'} Expert Advisor + one-time token to stream real positions, equity, and execution confirmations.
              </div>
            </div>
          )}

          {platform === 'OANDA' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-slate-400 block mb-1">OANDA Environment</label>
                <select
                  value={oandaEnv}
                  onChange={(e) => setOandaEnv(e.target.value as 'practice' | 'live')}
                  className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
                >
                  <option value="practice">Practice (api-fxpractice.oanda.com)</option>
                  <option value="live">Live (api-fxtrade.oanda.com)</option>
                </select>
              </div>
              <div>
                <label className="text-slate-400 block mb-1">OANDA API Token (stored server-side encrypted)</label>
                <input
                  type="password"
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  placeholder="Bearer API token"
                  autoComplete="off"
                  className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
                />
              </div>
            </div>
          )}

          {platform === 'METAAPI' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-slate-400 block mb-1">MetaApi Region</label>
                <input
                  type="text"
                  value={metaApiRegion}
                  onChange={(e) => setMetaApiRegion(e.target.value)}
                  placeholder="new-york / london"
                  className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">MetaApi Auth Token (stored server-side encrypted)</label>
                <input
                  type="password"
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  placeholder="MetaApi auth-token"
                  autoComplete="off"
                  className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
                />
              </div>
            </div>
          )}

          {platform === 'CUSTOM_REST' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-slate-400 block mb-1">HTTPS Base URL</label>
                <input
                  type="url"
                  value={customBaseUrl}
                  onChange={(e) => setCustomBaseUrl(e.target.value)}
                  placeholder="https://broker-bridge.example.com"
                  className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Bearer Auth Token</label>
                <input
                  type="password"
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  placeholder="Stored encrypted on server"
                  autoComplete="off"
                  className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
                />
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-[11px] text-amber-200 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={executionEnabled}
              onChange={(e) => setExecutionEnabled(e.target.checked)}
              className="rounded border-amber-400/40"
            />
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>Enable native order execution from ODIN (every order still requires explicit confirmation)</span>
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-3 py-1.5 rounded-xl bg-white/5 text-slate-300 text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Save Connection'}
            </button>
          </div>
        </form>
      )}

      {visibleConnections.length === 0 ? (
        <div className="p-4 rounded-2xl bg-black/30 border border-white/10 text-xs text-slate-400">
          {scopedAccount ? (
            <>
              No broker or MetaTrader terminal linked to <strong className="text-slate-200">{scopedAccount.name}</strong> yet. Click{' '}
              <strong className="text-slate-200">Connect Broker / MT</strong> to link it via MT5/MT4 EA Bridge, MetaApi Cloud, OANDA v20, or Custom REST.
            </>
          ) : (
            <>
              No broker or MetaTrader terminals connected yet. Click <strong className="text-slate-200">Connect Broker / MT</strong> to link a Live or Prop Firm account via MT5/MT4 EA Bridge, MetaApi Cloud, OANDA v20, or Custom REST.
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {visibleConnections.map((conn) => {
            const snap = snapshots[conn.id];
            const linkedAcc = accounts.find((a) => a.id === conn.accountId);
            const isEa = conn.platform === 'MT5_EA' || conn.platform === 'MT4_EA';
            return (
              <div
                key={conn.id}
                className="p-4 rounded-2xl bg-black/45 border border-white/10 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-white text-sm">{conn.label}</span>
                      <span className="px-2 py-0.5 rounded bg-white/5 border border-white/15 font-mono text-[10px] text-amber-300">
                        {conn.accountMode}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white/5 border border-white/15 font-mono text-[10px] text-slate-200">
                        {conn.platform}
                      </span>
                      <span className={`px-2 py-0.5 rounded border font-mono text-[10px] ${statusBadgeStyle(conn.status)}`}>
                        {conn.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">
                      Broker: {conn.brokerName}
                      {conn.serverName ? ` · ${conn.serverName}` : ''}
                      {conn.brokerAccountId ? ` · #${conn.brokerAccountId}` : ''}
                      {linkedAcc ? ` · Linked: ${linkedAcc.name}` : ''}
                      {conn.credentialLast4 ? ` · Token ••••${conn.credentialLast4}` : ''}
                      {conn.bridgeTokenLast4 ? ` · Bridge ••••${conn.bridgeTokenLast4}` : ''}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleTestOrSync(conn, 'test')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-[11px] text-slate-200 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                      <span>Test</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTestOrSync(conn, 'sync')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-[11px] text-slate-200 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3 text-sky-400" />
                      <span>Sync</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleExecution(conn)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-mono cursor-pointer ${
                        conn.executionEnabled
                          ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                          : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      <Activity className="w-3 h-3" />
                      <span>Exec: {conn.executionEnabled ? 'ON' : 'OFF'}</span>
                    </button>
                    {conn.executionEnabled && onOpenTradeTicket && (
                      <button
                        type="button"
                        onClick={() => onOpenTradeTicket(conn)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[11px] cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        <span>Trade</span>
                      </button>
                    )}
                    {isEa && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDownloadEa(conn)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-[11px] text-sky-200 cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          <span>EA</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRotateToken(conn)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-[11px] text-slate-200 cursor-pointer"
                          title="Rotate MT4/MT5 Bridge Token"
                        >
                          <KeyRound className="w-3 h-3" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      aria-label={`Disconnect ${conn.label}`}
                      onClick={() => handleDelete(conn)}
                      className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/25 text-rose-400 cursor-pointer"
                      title="Disconnect broker"
                    >
                      {isEa ? <Unplug className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {snap ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-white/10 font-mono text-[11px]">
                    <div>
                      <span className="text-slate-400 block text-[10px]">Broker Balance</span>
                      <span className="text-white font-bold">
                        {snap.currency} {snap.balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Equity</span>
                      <span className="text-emerald-300 font-bold">
                        {snap.currency} {snap.equity.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Open Positions</span>
                      <span className="text-sky-200 font-bold">{snap.openPositions.length}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">Last Sync (UTC)</span>
                      <span className="text-slate-300 text-[10px]">{snap.capturedAt}</span>
                    </div>
                  </div>
                ) : conn.lastError ? (
                  <div className="text-[11px] font-mono text-rose-300 pt-1">Last error: {conn.lastError}</div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
