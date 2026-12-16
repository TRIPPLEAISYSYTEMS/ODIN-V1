import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useTrading } from '../context/TradingContext';
import { useConsent } from '../context/ConsentContext';
import { ThemeId, LayoutDensity, AccountType } from '../types/trade';
import { useInstruments } from '../lib/instruments/useInstruments';
import { Instrument } from '../lib/instruments/registry';
import { PairManager } from './PairManager';
import { EditInstrumentModal } from './EditInstrumentModal';
import { ImportBackupModal } from './ImportBackupModal';
import { IntegrationsSection, AI_PROVIDER_PRESETS } from './settings/IntegrationsSection';
import type { ImportPreview } from '../lib/importExport';
import {
  User,
  Palette,
  Clock,
  Shield,
  Coins,
  Check,
  Sparkles,
  Sliders,
  Cpu,
  Wallet,
  BookOpen,
  Database,
  Trash2,
  FileText,
  UploadCloud,
  Scale,
  Cookie,
  Mail,
} from 'lucide-react';

export { AI_PROVIDER_PRESETS };

export const THEME_OPTIONS: { id: ThemeId; name: string; desc: string; accentColor: string; bgTone: string }[] = [
  {
    id: 'infinity-gold',
    name: 'Infinity Gold & Black',
    desc: 'Deep #070a12 canvas with radiant 24k golden luster and ethereal glow bloom.',
    accentColor: '#f59e0b',
    bgTone: '#070a12',
  },
  {
    id: 'obsidian-amber',
    name: 'Obsidian Amber',
    desc: 'Ultra-dark pure black backing with focused high-contrast warm amber lines.',
    accentColor: '#d97706',
    bgTone: '#020408',
  },
  {
    id: 'cyber-gold',
    name: 'Cyber Gold & Cyan',
    desc: 'Futuristic Norse aesthetic with electric gold filaments and teal confluences.',
    accentColor: '#fbbf24',
    bgTone: '#0a0d18',
  },
  {
    id: 'titanium-slate',
    name: 'Titanium Slate',
    desc: 'Editorial monochrome graphite with subdued satin gold accents.',
    accentColor: '#e2e8f0',
    bgTone: '#0f172a',
  },
];

const TIMEZONE_PRESETS = [
  'Africa/Nairobi',
  'UTC',
  'Europe/London',
  'America/New_York',
  'America/Chicago',
  'Asia/Tokyo',
  'Asia/Dubai',
  'Australia/Sydney',
];

export type SettingsTabId =
  | 'profile'
  | 'ai_keys'
  | 'accounts'
  | 'strategies'
  | 'themes'
  | 'sessions'
  | 'pairs'
  | 'risk'
  | 'supabase'
  | 'data'
  | 'legal';

export interface SettingsPanelProps {
  mode: 'modal' | 'page';
  onClose?: () => void;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({ mode, onClose }) => {
  const { openPreferences: openCookiePreferences } = useConsent();
  const {
    settings,
    updateSettings,
    accounts,
    activeAccountId,
    activeAccount,
    switchAccount,
    createAccount,
    deleteAccount,
    openCashFlowModal,
    strategies,
    openStrategyBuilder,
    user,
    openAuthModal,
    availablePairs,
    addCustomPair,
    removeCustomPair,
    accountEquity,
    setAccountEquity,
    defaultRiskPercent,
    setDefaultRiskPercent,
    loadSampleTrades,
    exportJSON,
    exportCSV,
    previewImportJSON,
    importJSON,
    clearAllTrades,
    trades,
    setActiveTab: setAppTab,
    marketingOptIn,
    updateCommunicationPreferences,
    requestAccountAndDataDeletion,
  } = useTrading();

  const { activeInstruments, archiveInstrument } = useInstruments();
  const [isPairManagerOpen, setIsPairManagerOpen] = useState(false);
  const [editingInstrument, setEditingInstrument] = useState<Instrument | null>(null);
  const [pendingImport, setPendingImport] = useState<{ file: File; preview: ImportPreview } | null>(null);

  const [activeTab, setActiveTab] = useState<SettingsTabId>('profile');
  const [dataNotice, setDataNotice] = useState<string | null>(null);

  // Draft fields synced with settings for modal save or live update in page mode
  const [username, setUsername] = useState(settings.username);
  const [title, setTitle] = useState(settings.title);
  const [theme, setTheme] = useState<ThemeId>(settings.theme);
  const [layoutDensity, setLayoutDensity] = useState<LayoutDensity>(settings.layoutDensity);
  const [glowBloom, setGlowBloom] = useState(settings.glowBloom);
  const [showConstellations, setShowConstellations] = useState(settings.showConstellations);

  const [integrationsDirty, setIntegrationsDirty] = useState(false);
  const commitIntegrationsRef = useRef<(() => void) | null>(null);
  const registerCommitHandler = useCallback((fn: (() => void) | null) => {
    commitIntegrationsRef.current = fn;
  }, []);

  const [sessionName, setSessionName] = useState(settings.sessionName);
  const [sessionStartUTC, setSessionStartUTC] = useState(settings.sessionStartUTC);
  const [sessionEndUTC, setSessionEndUTC] = useState(settings.sessionEndUTC);
  const [enableNYSession, setEnableNYSession] = useState(settings.enableNYSession);
  const [timezone, setTimezone] = useState(settings.timezone || 'Africa/Nairobi');
  const [rolloverHourUTC, setRolloverHourUTC] = useState<number>(settings.rolloverHourUTC ?? 0);

  const [maxDailyLosses, setMaxDailyLosses] = useState(settings.maxDailyLosses);
  const [maxDailyTrades, setMaxDailyTrades] = useState(settings.maxDailyTrades);
  const [minConfluenceRequired, setMinConfluenceRequired] = useState(settings.minConfluenceRequired);
  const [riskPercentDraft, setRiskPercentDraft] = useState(defaultRiskPercent);
  const [equityDraft, setEquityDraft] = useState(accountEquity);

  const [newPairInput, setNewPairInput] = useState('');
  const [savedSuccess, setSavedSuccess] = useState(false);

  // Account creation drafts
  const [showAccForm, setShowAccForm] = useState(false);
  const [newAccName, setNewAccName] = useState('');
  const [newAccType, setNewAccType] = useState<AccountType>('DEMO');
  const [newAccBalance, setNewAccBalance] = useState<string>('50000');
  const [propName, setPropName] = useState('FTMO 100K Challenge');
  const [propTargetPct, setPropTargetPct] = useState('10');
  const [propDailyLossPct, setPropDailyLossPct] = useState('5');
  const [propMaxDrawdownPct, setPropMaxDrawdownPct] = useState('10');

  useEffect(() => {
    setUsername(settings.username);
    setTitle(settings.title);
    setTheme(settings.theme);
    setLayoutDensity(settings.layoutDensity);
    setGlowBloom(settings.glowBloom);
    setShowConstellations(settings.showConstellations);
    setSessionName(settings.sessionName);
    setSessionStartUTC(settings.sessionStartUTC);
    setSessionEndUTC(settings.sessionEndUTC);
    setEnableNYSession(settings.enableNYSession);
    setTimezone(settings.timezone || 'Africa/Nairobi');
    setRolloverHourUTC(settings.rolloverHourUTC ?? 0);
    setMaxDailyLosses(settings.maxDailyLosses);
    setMaxDailyTrades(settings.maxDailyTrades);
    setMinConfluenceRequired(settings.minConfluenceRequired);
  }, [settings]);

  useEffect(() => {
    setRiskPercentDraft(defaultRiskPercent);
    setEquityDraft(accountEquity);
  }, [defaultRiskPercent, accountEquity]);

  const commitDrafts = () => {
    const clampedRollover = Math.max(0, Math.min(23, Math.trunc(Number(rolloverHourUTC) || 0)));
    updateSettings({
      username: username.trim() || 'TRADER',
      title: title.trim() || 'ICT Specialist',
      theme,
      layoutDensity,
      glowBloom,
      showConstellations,
      sessionName: sessionName.trim() || 'London Kill Zone',
      sessionStartUTC: sessionStartUTC || '06:00',
      sessionEndUTC: sessionEndUTC || '09:00',
      enableNYSession,
      timezone: timezone.trim() || 'Africa/Nairobi',
      rolloverHourUTC: clampedRollover,
      maxDailyLosses: Number(maxDailyLosses) || 3,
      maxDailyTrades: Number(maxDailyTrades) || 5,
      minConfluenceRequired: Number(minConfluenceRequired) || 7,
      defaultRiskPercent: Number(riskPercentDraft) || 1.0,
    });

    if (commitIntegrationsRef.current) {
      commitIntegrationsRef.current();
    }

    if (equityDraft !== accountEquity) {
      setAccountEquity(Number(equityDraft) || 50000);
    }
    if (riskPercentDraft !== defaultRiskPercent) {
      setDefaultRiskPercent(Number(riskPercentDraft) || 1.0);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    commitDrafts();
    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
      if (mode === 'modal' && onClose) {
        onClose();
      }
    }, 500);
  };

  const handleAddPair = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPairInput.trim()) {
      addCustomPair(newPairInput);
      setNewPairInput('');
    }
  };

  const handleCreateAccountSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAccName.trim()) return;
    const balance = parseFloat(newAccBalance) || 50000;
    const targetPct = parseFloat(propTargetPct) || 10;
    const dailyLossPct = parseFloat(propDailyLossPct) || 5;
    const maxDrawdownPct = parseFloat(propMaxDrawdownPct) || 10;

    createAccount({
      name: newAccName,
      type: newAccType,
      initialBalance: balance,
      currentBalance: balance,
      currency: 'USD',
      propFirmConfig:
        newAccType === 'PROP_FIRM'
          ? {
              propFirmName: propName || newAccName,
              targetEquity: balance + (balance * targetPct) / 100,
              targetProfitPct: targetPct,
              maxDailyLossPct: dailyLossPct,
              maxTotalDrawdownPct: maxDrawdownPct,
              trailingDrawdown: false,
              status: 'ACTIVE',
            }
          : undefined,
    });

    setNewAccName('');
    setShowAccForm(false);
  };

  const openCompliancePage = (
    tab: 'privacy' | 'terms' | 'refund' | 'cookies' | 'legal' | 'unsubscribe'
  ) => {
    if (mode === 'modal' && onClose) onClose();
    setAppTab(tab);
  };

  const tabItems: Array<{ id: SettingsTabId; label: string; icon: React.ReactNode }> = [
    { id: 'profile', label: 'Profile & Identity', icon: <User className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
    { id: 'ai_keys', label: 'Integrations & Secrets', icon: <Cpu className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
    ...(mode === 'page'
      ? [
          { id: 'accounts' as SettingsTabId, label: 'Multi-Account', icon: <Wallet className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
          { id: 'strategies' as SettingsTabId, label: 'Strategies', icon: <BookOpen className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
        ]
      : []),
    { id: 'themes', label: 'Theme & Glow', icon: <Palette className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
    { id: 'sessions', label: 'Sessions & Rollover', icon: <Clock className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
    { id: 'pairs', label: 'Currency Pairs', icon: <Coins className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
    { id: 'risk', label: 'Risk Rules', icon: <Shield className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
    { id: 'supabase', label: 'Cloud Sync', icon: <Database className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
    { id: 'data', label: 'Data & Backup', icon: <Sparkles className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
    { id: 'legal', label: 'Legal & Privacy', icon: <Scale className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
  ];

  return (
    <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0">
      {/* Tabs */}
      <div className="flex items-center gap-1 px-3 sm:px-6 pt-3 border-b border-white/10 bg-black/20 overflow-x-auto scroll-strip shrink-0">
        {tabItems.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === tab.id
                ? 'border-amber-400 text-amber-300 font-bold'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-6 space-y-6">
        {dataNotice && (
          <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-200 text-xs font-mono flex items-center justify-between">
            <span>{dataNotice}</span>
            <button type="button" onClick={() => setDataNotice(null)} className="text-slate-300 hover:text-white ml-2">
              ×
            </button>
          </div>
        )}

        {activeTab === 'profile' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 font-mono">Trader Username / Call-Sign</label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (mode === 'page') updateSettings({ username: e.target.value });
                  }}
                  placeholder="e.g. ODIN TRADER"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 font-mono">Trader Title / Methodology</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (mode === 'page') updateSettings({ title: e.target.value });
                  }}
                  placeholder="e.g. ICT / SMC Execution Specialist"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/10 text-white text-xs focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            <div className="px-4 py-3 rounded-2xl bg-black/40 border border-white/10 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] font-mono text-slate-400">Active Identity Badge</span>
              <div className="flex items-center gap-2 font-mono text-xs">
                <span className="font-extrabold tracking-wider text-amber-200 uppercase">
                  {username || 'TRADER'}
                </span>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className="text-[11px] text-amber-300">{title || 'ICT SPEC'}</span>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'ai_keys' && (
          <IntegrationsSection
            onDirtyChange={setIntegrationsDirty}
            registerCommitHandler={registerCommitHandler}
          />
        )}

        {activeTab === 'accounts' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <h3 className="text-xs font-bold text-amber-300 uppercase tracking-wider font-mono">
                  Multi-Account & Cash Flow Management
                </h3>
                <p className="text-[11px] text-slate-400">
                  Demo, Live, and Prop Firm accounts with derived ledger balances
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={openCashFlowModal}
                  className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  + Cash Deposit/Withdraw
                </button>
                <button
                  type="button"
                  onClick={() => setShowAccForm(!showAccForm)}
                  className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  + Create Account
                </button>
              </div>
            </div>

            {showAccForm && (
              <div className="p-4 rounded-2xl bg-black/60 border border-amber-400/40 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
                  <div>
                    <label className="text-slate-400 block mb-1">Account Name</label>
                    <input
                      type="text"
                      value={newAccName}
                      onChange={(e) => setNewAccName(e.target.value)}
                      placeholder="e.g. Apex 50k Prop"
                      className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 block mb-1">Account Mode</label>
                    <select
                      value={newAccType}
                      onChange={(e) => setNewAccType(e.target.value as AccountType)}
                      className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
                    >
                      <option value="DEMO">Demo / Sandbox</option>
                      <option value="LIVE">Live Account</option>
                      <option value="PROP_FIRM">Prop Firm Evaluation</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-slate-400 block mb-1">Initial Balance ($ USD)</label>
                    <input
                      type="number"
                      value={newAccBalance}
                      onChange={(e) => setNewAccBalance(e.target.value)}
                      className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
                    />
                  </div>
                </div>
                {newAccType === 'PROP_FIRM' && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                    <div>
                      <label className="text-slate-400 block mb-1">Firm Label</label>
                      <input
                        type="text"
                        value={propName}
                        onChange={(e) => setPropName(e.target.value)}
                        className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 block mb-1">Target %</label>
                      <input
                        type="number"
                        value={propTargetPct}
                        onChange={(e) => setPropTargetPct(e.target.value)}
                        className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 block mb-1">Daily Loss %</label>
                      <input
                        type="number"
                        value={propDailyLossPct}
                        onChange={(e) => setPropDailyLossPct(e.target.value)}
                        className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 block mb-1">Total DD %</label>
                      <input
                        type="number"
                        value={propMaxDrawdownPct}
                        onChange={(e) => setPropMaxDrawdownPct(e.target.value)}
                        className="w-full p-2 rounded-xl bg-black/50 border border-white/10 text-white"
                      />
                    </div>
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAccForm(false)}
                    className="px-3 py-1.5 rounded-xl bg-white/5 text-slate-400 text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateAccountSubmit}
                    className="px-4 py-1.5 rounded-xl bg-amber-500 font-bold text-slate-950 text-xs"
                  >
                    Save Account
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-3">
              {accounts.map((acc) => (
                <div
                  key={acc.id}
                  className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
                    acc.id === activeAccountId
                      ? 'bg-amber-500/10 border-amber-400/60'
                      : 'bg-black/40 border-white/10'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-white text-sm">{acc.name}</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-md border border-white/15 text-amber-300">
                        {acc.type}
                      </span>
                    </div>
                    <div className="text-xs font-mono text-slate-400">
                      Initial: ${acc.initialBalance.toLocaleString()} · Derived Balance:{' '}
                      <strong className="text-emerald-400">${acc.currentBalance.toLocaleString()}</strong>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {acc.id !== activeAccountId && (
                      <button
                        type="button"
                        onClick={() => switchAccount(acc.id)}
                        className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white cursor-pointer"
                      >
                        Switch
                      </button>
                    )}
                    {accounts.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Delete ${acc.name}`}
                        onClick={() => deleteAccount(acc.id)}
                        className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'strategies' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="text-xs font-bold text-amber-300 uppercase tracking-wider font-mono">
                  Strategy Playbooks & Documents
                </h3>
                <p className="text-[11px] text-slate-400">Custom rule checklists & attached PDFs/diagrams</p>
              </div>
              <button
                type="button"
                onClick={openStrategyBuilder}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                + Open Strategy Builder
              </button>
            </div>
            <div className="space-y-3">
              {strategies.map((strat) => (
                <div key={strat.id} className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-sm">{strat.name}</span>
                    <span className="text-xs font-mono text-amber-400 font-bold">Min 1:{strat.minTargetRR} RR</span>
                  </div>
                  <p className="text-xs text-slate-400">{strat.description}</p>
                  {strat.attachments && strat.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-2">
                      {strat.attachments.map((att) => (
                        <a
                          key={att.id}
                          href={att.url}
                          download={att.name}
                          target="_blank"
                          rel="noreferrer"
                          className="px-2.5 py-1 rounded-lg bg-white/5 text-[11px] text-amber-300 font-mono border border-white/10 flex items-center gap-1.5"
                        >
                          <FileText className="w-3.5 h-3.5 text-rose-400" />
                          <span>{att.name}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'themes' && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {THEME_OPTIONS.map((th) => (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => {
                    setTheme(th.id);
                    if (mode === 'page') updateSettings({ theme: th.id });
                  }}
                  className={`p-4 rounded-2xl border text-left space-y-2 transition-all cursor-pointer ${
                    theme === th.id
                      ? 'bg-amber-500/15 border-amber-400'
                      : 'bg-black/40 border-white/10 hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-white flex items-center gap-2">
                      <span
                        className="w-3 h-3 rounded-full"
                        style={{ backgroundColor: th.accentColor }}
                      />
                      <span>{th.name}</span>
                    </span>
                    {theme === th.id && <Check className="w-4 h-4 text-amber-400" />}
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">{th.desc}</p>
                </button>
              ))}
            </div>

            <div className="space-y-3 pt-2 border-t border-white/10 text-xs">
              <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 cursor-pointer">
                <div>
                  <span className="font-semibold text-white block">Gold Edge Glow Bloom</span>
                  <span className="text-[11px] text-slate-400">Enables dynamic gold aura reflections on placards and cards.</span>
                </div>
                <input
                  type="checkbox"
                  checked={glowBloom}
                  onChange={(e) => setGlowBloom(e.target.checked)}
                  className="w-4 h-4 accent-amber-400 rounded cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 cursor-pointer">
                <div>
                  <span className="font-semibold text-white block">Starry Constellation Grid</span>
                  <span className="text-[11px] text-slate-400">Interactive golden node network in the background.</span>
                </div>
                <input
                  type="checkbox"
                  checked={showConstellations}
                  onChange={(e) => setShowConstellations(e.target.checked)}
                  className="w-4 h-4 accent-amber-400 rounded cursor-pointer"
                />
              </label>
            </div>
          </div>
        )}

        {activeTab === 'sessions' && (
          <div className="space-y-5">
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-slate-300 space-y-1">
              <span className="font-bold text-amber-300 block">Primary Execution Window & Trading Day Boundary</span>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Supports overnight midnight-crossing sessions (e.g. 22:00–02:00 UTC), configurable local clock timezone, and UTC broker rollover hour for daily cap grouping.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 font-mono">Session Name</label>
                <input
                  type="text"
                  value={sessionName}
                  onChange={(e) => setSessionName(e.target.value)}
                  placeholder="London Kill Zone"
                  className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 font-mono">Start Time (UTC)</label>
                <input
                  type="time"
                  value={sessionStartUTC}
                  onChange={(e) => setSessionStartUTC(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 font-mono">End Time (UTC)</label>
                <input
                  type="time"
                  value={sessionEndUTC}
                  onChange={(e) => setSessionEndUTC(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="settings-timezone" className="text-xs font-semibold text-slate-300 font-mono">
                  Display Timezone (IANA)
                </label>
                <select
                  id="settings-timezone"
                  aria-label="Display Timezone"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                >
                  {TIMEZONE_PRESETS.map((tz) => (
                    <option key={tz} value={tz} className="bg-slate-900 text-white">
                      {tz}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="settings-rollover-hour" className="text-xs font-semibold text-slate-300 font-mono">
                  Trading Day Rollover Hour (0–23 UTC)
                </label>
                <input
                  id="settings-rollover-hour"
                  aria-label="Rollover Hour UTC"
                  type="number"
                  min={0}
                  max={23}
                  value={rolloverHourUTC}
                  onChange={(e) => setRolloverHourUTC(Math.max(0, Math.min(23, Number(e.target.value) || 0)))}
                  className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 cursor-pointer text-xs">
              <div>
                <span className="font-semibold text-white block">Enable New York Session (12:00–15:00 UTC)</span>
                <span className="text-[11px] text-slate-400">Includes NY AM session window in Kill Zone classification.</span>
              </div>
              <input
                type="checkbox"
                checked={enableNYSession}
                onChange={(e) => setEnableNYSession(e.target.checked)}
                className="w-4 h-4 accent-amber-400 rounded cursor-pointer"
              />
            </label>
          </div>
        )}

        {activeTab === 'pairs' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-300 font-mono">
                Watchlist Pairs & Instruments ({activeInstruments.length} Registry / {availablePairs.length} Total)
              </span>
              <button
                type="button"
                onClick={() => setIsPairManagerOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 font-mono font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>Manage Instrument Registry</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {activeInstruments.map((inst) => (
                <div
                  key={inst.symbol}
                  onClick={() => setEditingInstrument(inst)}
                  className="px-3 py-1.5 rounded-xl bg-black/60 border border-amber-500/30 hover:border-amber-400 text-xs font-mono text-amber-300 flex items-center gap-2 cursor-pointer"
                >
                  <span className="font-bold">{inst.symbol}</span>
                  <span className="text-[10px] text-slate-400">{inst.assetClass}</span>
                  {activeInstruments.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove ${inst.symbol}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        archiveInstrument(inst.symbol);
                        removeCustomPair(inst.symbol);
                      }}
                      className="text-slate-400 hover:text-rose-400 font-bold"
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
              <span className="text-xs font-bold text-white uppercase tracking-wider block">Add Custom Pair</span>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newPairInput}
                  onChange={(e) => setNewPairInput(e.target.value)}
                  placeholder="e.g. GBP/JPY or BTC/USD"
                  className="flex-1 px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono uppercase focus:outline-none focus:border-amber-400"
                />
                <button
                  type="button"
                  onClick={handleAddPair}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Add Pair
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'risk' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-300">Default Risk % Per Trade</label>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min="0.25"
                  max="2.0"
                  step="0.25"
                  value={riskPercentDraft}
                  onChange={(e) => setRiskPercentDraft(Number(e.target.value))}
                  className="flex-1 accent-amber-400 cursor-pointer"
                />
                <span className="w-14 text-right font-bold text-amber-300">{riskPercentDraft.toFixed(2)}%</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-300">Initial Account Balance ($ USD)</label>
              <input
                type="number"
                value={equityDraft}
                onChange={(e) => setEquityDraft(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-300">Max Daily Losses Cap (§2)</label>
              <input
                type="number"
                min="1"
                max="10"
                value={maxDailyLosses}
                onChange={(e) => setMaxDailyLosses(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-slate-300">Max Daily Trades Cap (§2)</label>
              <input
                type="number"
                min="1"
                max="20"
                value={maxDailyTrades}
                onChange={(e) => setMaxDailyTrades(Number(e.target.value))}
                className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
              />
            </div>
          </div>
        )}

        {activeTab === 'supabase' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-emerald-300 flex items-center gap-2">
                  <Database className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Supabase Cloud Database &amp; Sync</span>
                </span>
                <span className="text-[11px] font-mono text-emerald-300">
                  {user
                    ? `${user?.app_metadata?.provider === 'google' ? 'Google OAuth' : 'Email Auth'} · RLS Active`
                    : 'Local Mirror Only'}
                </span>
              </div>
              <p className="text-slate-300 text-[11px]">
                {user
                  ? `Signed in as ${user.email}. Trades, accounts, and settings sync across devices.`
                  : 'Sign in with Google or Email via Supabase to sync trades, accounts, and settings across devices.'}
              </p>
            </div>

            {user && (
              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3 text-xs">
                <label className="flex items-start gap-2.5 cursor-pointer text-slate-200">
                  <input
                    type="checkbox"
                    checked={marketingOptIn}
                    onChange={(e) => {
                      void updateCommunicationPreferences(e.target.checked).then((res) => {
                        setDataNotice(
                          res.ok
                            ? e.target.checked
                              ? 'Subscribed to optional product release updates.'
                              : 'Unsubscribed from optional marketing communications.'
                            : res.message || 'Failed to update email preferences.'
                        );
                      });
                    }}
                    className="mt-0.5 w-4 h-4 accent-amber-400 rounded cursor-pointer"
                  />
                  <span className="leading-relaxed text-[11px]">
                    <strong className="text-white block">Optional Product Updates &amp; Release Notes</strong>
                    <span className="text-slate-400">
                      Opt-in only (unchecked by default). You can unsubscribe here or at{' '}
                      <button
                        type="button"
                        onClick={() => openCompliancePage('unsubscribe')}
                        className="text-amber-300 hover:underline cursor-pointer"
                      >
                        Email Preferences
                      </button>
                      .
                    </span>
                  </span>
                </label>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={openAuthModal}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs font-mono cursor-pointer"
              >
                <Database className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{user ? 'Manage Cloud Database & Account' : 'Sign In with Google or Email'}</span>
              </button>

              {user && (
                <button
                  type="button"
                  onClick={() => void requestAccountAndDataDeletion(false)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 font-bold text-xs font-mono cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Delete Account &amp; Cloud Data</span>
                </button>
              )}
            </div>
          </div>
        )}

        {activeTab === 'data' && (
          <div className="space-y-5">
            <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-500/15 via-black/50 to-amber-500/10 border border-amber-400/30 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-bold text-white font-mono uppercase">Load Sample Trade Setup</h4>
                <p className="text-[11px] text-slate-400 mt-1">
                  Inserts a sample setup into "{activeAccount.name}" for layout previewing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  loadSampleTrades();
                  setDataNotice('Sample trade setup loaded into active account.');
                }}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs font-mono cursor-pointer shrink-0"
              >
                Load Sample Trades
              </button>
            </div>

            {mode === 'page' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-3">
                    <h4 className="text-xs font-bold text-white font-mono uppercase flex items-center gap-2">
                      <UploadCloud className="w-4 h-4 text-cyan-400" aria-hidden="true" />
                      <span>Backup &amp; Export</span>
                    </h4>
                    <p className="text-[11px] text-slate-400">{trades.length} trades recorded.</p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={exportJSON}
                        className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs font-mono cursor-pointer"
                      >
                        Export JSON
                      </button>
                      <button
                        type="button"
                        onClick={exportCSV}
                        className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs font-mono cursor-pointer"
                      >
                        Export CSV
                      </button>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-3">
                    <h4 className="text-xs font-bold text-white font-mono uppercase flex items-center gap-2">
                      <Database className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                      <span>Import JSON Backup</span>
                    </h4>
                    <label className="inline-block px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs font-mono cursor-pointer">
                      <span>Import JSON File</span>
                      <input
                        type="file"
                        accept=".json,application/json"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) {
                            try {
                              const preview = await previewImportJSON(file);
                              setPendingImport({ file, preview });
                            } catch (err: any) {
                              setDataNotice(`Failed to parse import file: ${err?.message || err}`);
                            }
                          }
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-3">
                  <h4 className="text-xs font-bold text-rose-300 font-mono uppercase">Danger Zone &amp; Data Deletion</h4>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    Clear local trade entries, or permanently wipe all ODIN local browser storage (and your cloud account data if signed in).
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        clearAllTrades();
                        setDataNotice('All trades cleared.');
                      }}
                      className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold text-xs font-mono cursor-pointer"
                    >
                      Clear All Trades
                    </button>
                    <button
                      type="button"
                      onClick={() => void requestAccountAndDataDeletion(false)}
                      className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs font-mono cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{user ? 'Delete Account & All Data' : 'Delete All Local Browser Data'}</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'legal' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-1.5">
              <div className="font-bold text-amber-300 uppercase tracking-wider font-mono flex items-center gap-2">
                <Scale className="w-4 h-4" aria-hidden="true" />
                <span>Compliance, Privacy &amp; Governance</span>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                ODIN software is provided at a $0.00 platform fee. Non-essential third-party embeds (TradingView) remain paused unless you explicitly opt in.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              {(
                [
                  { id: 'privacy', label: 'Privacy Policy', desc: 'Data minimization, Supabase RLS & user rights' },
                  { id: 'terms', label: 'Terms of Service', desc: 'Software scope, 18+ requirement & risk notice' },
                  { id: 'refund', label: 'Refund & Cancellation Policy', desc: '$0.00 platform fee & BYO provider billing' },
                  { id: 'cookies', label: 'Cookie & Storage Policy', desc: 'Essential local storage vs. optional embeds' },
                  { id: 'legal', label: 'Business & Operator Details', desc: 'Operator identity, contact & jurisdiction' },
                  { id: 'unsubscribe', label: 'Email & Unsubscribe Preferences', desc: 'Opt-in status and instant unsubscribe controls' },
                ] as const
              ).map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => openCompliancePage(doc.id)}
                  className="p-3.5 rounded-2xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/10 hover:border-amber-400/40 text-left space-y-1 transition-all cursor-pointer"
                >
                  <div className="font-bold text-white flex items-center justify-between gap-2">
                    <span>{doc.label}</span>
                    <span className="text-amber-300 text-[11px]">Open</span>
                  </div>
                  <p className="text-[11px] text-slate-400">{doc.desc}</p>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={openCookiePreferences}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-semibold text-white cursor-pointer"
              >
                <Cookie className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                <span>Manage Cookie &amp; Storage Preferences</span>
              </button>

              <button
                type="button"
                onClick={() => openCompliancePage('unsubscribe')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-xs font-semibold text-white cursor-pointer"
              >
                <Mail className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                <span>Manage Email Opt-In</span>
              </button>

              <button
                type="button"
                onClick={() => void requestAccountAndDataDeletion(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-xs font-semibold text-rose-300 cursor-pointer ml-auto"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{user ? 'Delete Account & Cloud Data' : 'Delete Local Browser Data'}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Footer Save Bar */}
      <div className="px-3 sm:px-6 py-3 sm:py-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-black/30">
        {mode === 'modal' && onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 text-xs font-semibold cursor-pointer"
          >
            Cancel
          </button>
        ) : (
          <span className="text-[11px] font-mono text-slate-400">
            Timezone: {timezone} · Rollover: {String(rolloverHourUTC).padStart(2, '0')}:00 UTC
            {integrationsDirty ? ' · Unsaved integration edits' : ''}
          </span>
        )}

        <button
          type="submit"
          className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs cursor-pointer whitespace-nowrap shrink-0"
        >
          {savedSuccess ? <Check className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
          <span>{savedSuccess ? 'Settings Applied!' : 'Save & Apply Preferences'}</span>
        </button>
      </div>

      {isPairManagerOpen && <PairManager onClose={() => setIsPairManagerOpen(false)} />}
      {editingInstrument && (
        <EditInstrumentModal instrument={editingInstrument} onClose={() => setEditingInstrument(null)} />
      )}
      {pendingImport && (
        <ImportBackupModal
          file={pendingImport.file}
          preview={pendingImport.preview}
          existingCount={trades.length}
          onConfirm={async (modeVal, confirmReplace) => {
            const res = await importJSON(pendingImport.file, { mode: modeVal, confirmReplace });
            setDataNotice(res.message);
            setPendingImport(null);
          }}
          onClose={() => setPendingImport(null)}
        />
      )}
    </form>
  );
};
