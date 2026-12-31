import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useTrading } from '../context/TradingContext';
import { useConsent } from '../context/ConsentContext';
import {
  ThemeId,
  LayoutDensity,
  AccountType,
  DEFAULT_TRADE_PLAN,
  TradePlanConfig,
  DEFAULT_PRE_TRADING_CHECKLIST,
  PreTradingChecklistItem,
  DEFAULT_NOTIFICATION_PREFERENCES,
  DEFAULT_SCOUT_NOTIFICATION_PREFERENCES,
  DEFAULT_THEME_TUNING,
  NotificationPreferences,
  ThemeTuningPreferences,
} from '../types/trade';
import { useInstruments } from '../lib/instruments/useInstruments';
import { AssetClass, Instrument, getDefaultTemplateByAssetClass } from '../lib/instruments/registry';
import { PairManager } from './PairManager';
import { EditInstrumentModal } from './EditInstrumentModal';
import { ImportBackupModal } from './ImportBackupModal';
import { IntegrationsSection, AI_PROVIDER_PRESETS } from './settings/IntegrationsSection';
import { WidgetsSection } from './settings/WidgetsSection';
import { InlineStrategiesEditor } from './settings/InlineStrategiesEditor';
import { UpdatesSection } from './settings/UpdatesSection';
import { NotificationsSettingsSection } from './settings/NotificationsSettingsSection';
import { BrokerConnectionsCard } from './settings/BrokerConnectionsCard';
import { NativeExecutionModal } from './journal/NativeExecutionModal';
import { listBrokerConnections, mapBrokerDealToTrade } from '../lib/brokerClient';
import type { BrokerConnectionPublic } from '../types/broker';
import {
  SCOUT_TEST_DEMO_ACCOUNT_NAME,
  computeScoutTestDemoSummary,
  findScoutTestDemoAccount,
  isScoutTestDemoAccount,
} from '../lib/scout/scoutAutoLog';
import {
  readKeepMeLoggedInPreference,
  writeKeepMeLoggedInPreference,
} from '../lib/authSessionPrefs';
import type { ImportPreview } from '../lib/importExport';
import { TRADE_PLAN_PRESETS, type TradePlanPreset } from '../data/tradePlanPresets';
import {
  formatSessionWindowInTimezone,
  formatUtcHHMMInTimezone,
  getShortTimezoneLabel,
  NAIROBI_TIMEZONE,
} from '../lib/tradingDay';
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
  Plus,
  RotateCcw,
  ClipboardCheck,
  ArrowUp,
  ArrowDown,
  Bell,
  HelpCircle,
  LogIn,
  LogOut,
  LayoutPanelTop,
  FlaskConical,
} from 'lucide-react';

export { AI_PROVIDER_PRESETS };

export const THEME_OPTIONS: {
  id: ThemeId;
  name: string;
  desc: string;
  accentColor: string;
  bgTone: string;
  surfaceTone: string;
}[] = [
  {
    id: 'infinity-gold',
    name: 'God Mode (Default)',
    desc: 'Your signature cosmic #03050a canvas with 24k golden luster, constellation grid & ethereal glow bloom.',
    accentColor: '#f59e0b',
    bgTone: '#03050a',
    surfaceTone: '#0e1424',
  },
  {
    id: 'light-prism',
    name: 'Light Mode',
    desc: 'Airy iOS 18 frosted glass over golden, sapphire blue & soft rainbow Three.js reactive particles.',
    accentColor: '#3b82f6',
    bgTone: '#f4f7fc',
    surfaceTone: '#dbeafe',
  },
  {
    id: 'dark-glacial',
    name: 'Dark Mode',
    desc: 'Cold obsidian-navy iOS 18 frosted glass with glacial cyan & indigo Three.js reactive particles.',
    accentColor: '#38bdf8',
    bgTone: '#040812',
    surfaceTone: '#0c1a30',
  },
  {
    id: 'obsidian-amber',
    name: 'Obsidian Ember',
    desc: 'Pure OLED #010101 void with high-contrast molten copper & ember borders.',
    accentColor: '#ea580c',
    bgTone: '#010101',
    surfaceTone: '#1a0d07',
  },
  {
    id: 'cyber-gold',
    name: 'Cyber Cyan & Norse',
    desc: 'Abyssal #040d1a navy with electric cyan filaments and crisp teal telemetry.',
    accentColor: '#06b6d4',
    bgTone: '#040d1a',
    surfaceTone: '#0a2238',
  },
  {
    id: 'titanium-slate',
    name: 'Titanium Slate',
    desc: 'Gunmetal #111827 slate with frosted steel panels and ice-blue accents.',
    accentColor: '#38bdf8',
    bgTone: '#111827',
    surfaceTone: '#1e293b',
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
  | 'checklist'
  | 'notifications'
  | 'widgets'
  | 'supabase'
  | 'data'
  | 'updates'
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
    createStrategy,
    updateStrategy,
    deleteStrategy,
    openStrategyBuilder,
    user,
    userProfile,
    isSupabaseActive,
    signOutUser,
    openTutorial,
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
    requestedSettingsTab,
    clearRequestedSettingsTab,
    triggerTestNotification,
    openScoutJournal,
    addTrade,
  } = useTrading();

  const { activeInstruments, allInstruments, addInstrument, restoreInstrument, archiveInstrument } = useInstruments();
  const [isPairManagerOpen, setIsPairManagerOpen] = useState(false);
  const [editingInstrument, setEditingInstrument] = useState<Instrument | null>(null);
  const [pendingImport, setPendingImport] = useState<{ file: File; preview: ImportPreview } | null>(null);
  const [brokerTicketState, setBrokerTicketState] = useState<{
    open: boolean;
    connections: BrokerConnectionPublic[];
    initialConnectionId?: string;
  }>({ open: false, connections: [] });

  const [activeTab, setActiveTab] = useState<SettingsTabId>('profile');
  const [dataNotice, setDataNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!requestedSettingsTab) return;
    setActiveTab(requestedSettingsTab as SettingsTabId);
    if (typeof clearRequestedSettingsTab === 'function') {
      clearRequestedSettingsTab();
    }
  }, [requestedSettingsTab, clearRequestedSettingsTab]);

  // Draft fields synced with settings for modal save or live update in page mode
  const [username, setUsername] = useState(settings.username);
  const [title, setTitle] = useState(settings.title);
  const [theme, setTheme] = useState<ThemeId>(settings.theme);
  const [layoutDensity, setLayoutDensity] = useState<LayoutDensity>(settings.layoutDensity);
  const [glowBloom, setGlowBloom] = useState(settings.glowBloom);
  const [showConstellations, setShowConstellations] = useState(settings.showConstellations);
  const themeTuning: ThemeTuningPreferences = {
    ...DEFAULT_THEME_TUNING,
    ...(settings.themeTuning || {}),
  };
  const updateThemeTuning = (patch: Partial<ThemeTuningPreferences>) => {
    updateSettings({
      themeTuning: {
        ...themeTuning,
        ...patch,
      },
    });
  };
  const [keepMeLoggedInDraft, setKeepMeLoggedInDraft] = useState<boolean>(() =>
    typeof settings.keepMeLoggedIn === 'boolean'
      ? settings.keepMeLoggedIn
      : readKeepMeLoggedInPreference()
  );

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

  const [maxDailyLossesDraft, setMaxDailyLossesDraft] = useState<string>(String(settings.maxDailyLosses ?? 3));
  const [maxDailyTradesDraft, setMaxDailyTradesDraft] = useState<string>(String(settings.maxDailyTrades ?? 5));
  const [minConfluenceRequired, setMinConfluenceRequired] = useState(settings.minConfluenceRequired);
  const [riskPercentDraft, setRiskPercentDraft] = useState(defaultRiskPercent);
  const [equityDraft, setEquityDraft] = useState(accountEquity);

  const resolvePlan = (rawPlan?: Partial<TradePlanConfig>): TradePlanConfig => ({
    ...DEFAULT_TRADE_PLAN,
    ...(rawPlan || {}),
    entryRules:
      Array.isArray(rawPlan?.entryRules) && rawPlan.entryRules.length > 0
        ? rawPlan.entryRules
        : [...DEFAULT_TRADE_PLAN.entryRules],
  });

  const [tradePlanDraft, setTradePlanDraft] = useState<TradePlanConfig>(() => resolvePlan(settings.tradePlan));
  const [newRuleInput, setNewRuleInput] = useState('');

  const resolveChecklist = (raw?: PreTradingChecklistItem[]): PreTradingChecklistItem[] =>
    Array.isArray(raw)
      ? raw.map((item) => ({
          id: item.id,
          label: item.label,
          required: Boolean(item.required),
        }))
      : DEFAULT_PRE_TRADING_CHECKLIST.map((item) => ({ ...item }));

  const [checklistDraft, setChecklistDraft] = useState<PreTradingChecklistItem[]>(() =>
    resolveChecklist(settings.preTradingChecklist)
  );
  const [strictPreTradeDraft, setStrictPreTradeDraft] = useState<boolean>(
    Boolean(settings.strictPreTradeChecklist ?? false)
  );
  const [newChecklistLabel, setNewChecklistLabel] = useState('');
  const [newChecklistRequired, setNewChecklistRequired] = useState(true);

  const resolveNotifications = (raw?: NotificationPreferences): NotificationPreferences => ({
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    ...(raw || {}),
    categories: {
      ...DEFAULT_NOTIFICATION_PREFERENCES.categories,
      ...(raw?.categories || {}),
    },
    scout: {
      ...DEFAULT_SCOUT_NOTIFICATION_PREFERENCES,
      ...(raw?.scout || {}),
    },
  });

  const [notifPrefsDraft, setNotifPrefsDraft] = useState<NotificationPreferences>(() =>
    resolveNotifications(settings.notificationPreferences)
  );
  const [browserPushPermission, setBrowserPushPermission] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const [newPairInput, setNewPairInput] = useState('');
  const [pairNotice, setPairNotice] = useState<{ type: 'success' | 'info' | 'error'; message: string } | null>(null);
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
    setMaxDailyLossesDraft(String(settings.maxDailyLosses ?? 3));
    setMaxDailyTradesDraft(String(settings.maxDailyTrades ?? 5));
    setMinConfluenceRequired(settings.minConfluenceRequired);
    setTradePlanDraft(resolvePlan(settings.tradePlan));
    setChecklistDraft(resolveChecklist(settings.preTradingChecklist));
    setStrictPreTradeDraft(Boolean(settings.strictPreTradeChecklist ?? false));
    setKeepMeLoggedInDraft(
      typeof settings.keepMeLoggedIn === 'boolean'
        ? settings.keepMeLoggedIn
        : readKeepMeLoggedInPreference()
    );
    setNotifPrefsDraft(resolveNotifications(settings.notificationPreferences));
  }, [settings]);

  useEffect(() => {
    setRiskPercentDraft(defaultRiskPercent);
    setEquityDraft(accountEquity);
  }, [defaultRiskPercent, accountEquity]);

  const formatPairSymbol = (raw: string): string => {
    const trimmed = raw.trim().toUpperCase().replace(/\s+/g, '');
    if (!trimmed) return '';
    if (!trimmed.includes('/') && /^[A-Z]{6}$/.test(trimmed)) {
      return `${trimmed.slice(0, 3)}/${trimmed.slice(3)}`;
    }
    return trimmed;
  };

  const inferAssetClass = (symbol: string): AssetClass => {
    const s = symbol.toUpperCase();
    if (/^(XAU|XAG|XPT|XPD)/.test(s)) return 'metal';
    if (/^(BTC|ETH|SOL|XRP|BNB|ADA|DOGE|AVAX|LTC|DOT)/.test(s)) return 'crypto';
    if (/^(US30|NAS100|SPX|GER40|UK100|USTEC|NDX|DJI|JP225|AUS200|FRA40)/.test(s)) return 'index';
    if (/^(WTI|BRENT|USOIL|UKOIL|NGAS|CL|OIL)/.test(s)) return 'commodity';
    return 'forex';
  };

  const parseLimit = (raw: string, fallback: number, max: number): number => {
    const num = Math.trunc(Number(raw));
    if (!raw.trim() || !Number.isFinite(num) || num < 1) return Math.max(1, fallback);
    return Math.min(max, num);
  };

  const commitNewPair = (rawValue: string): boolean => {
    const formatted = formatPairSymbol(rawValue);
    if (!formatted) {
      setPairNotice({ type: 'error', message: 'Enter a symbol such as GBP/JPY or BTC/USD.' });
      return false;
    }

    const addedToPairs = addCustomPair(formatted);
    const existingInst = allInstruments.find((i) => i.symbol.toUpperCase() === formatted);
    let updatedRegistry = false;

    if (existingInst) {
      if (existingInst.archived || !existingInst.enabled) {
        void restoreInstrument(existingInst.symbol);
        updatedRegistry = true;
      }
    } else {
      const template = getDefaultTemplateByAssetClass(inferAssetClass(formatted), formatted);
      void addInstrument(template).catch((err) => {
        console.error('Failed adding instrument to registry:', err);
      });
      updatedRegistry = true;
    }

    if (addedToPairs || updatedRegistry) {
      setNewPairInput('');
      setPairNotice({ type: 'success', message: `Added ${formatted} to your watchlist.` });
      return true;
    }

    setPairNotice({ type: 'info', message: `${formatted} is already in your watchlist.` });
    return false;
  };

  const commitDrafts = () => {
    const clampedRollover = Math.max(0, Math.min(23, Math.trunc(Number(rolloverHourUTC) || 0)));
    const nextMaxDailyLosses = parseLimit(maxDailyLossesDraft, settings.maxDailyLosses || 3, 100);
    const nextMaxDailyTrades = parseLimit(maxDailyTradesDraft, settings.maxDailyTrades || 5, 200);
    const cleanedRules = tradePlanDraft.entryRules.map((r) => r.trim()).filter(Boolean);
    const nextTradePlan: TradePlanConfig = {
      ...tradePlanDraft,
      planTitle: tradePlanDraft.planTitle.trim() || DEFAULT_TRADE_PLAN.planTitle,
      thesis: tradePlanDraft.thesis.trim() || DEFAULT_TRADE_PLAN.thesis,
      minTargetRR: Math.max(0.5, Number(tradePlanDraft.minTargetRR) || 2.0),
      minRiskPercent: Math.max(0.1, Number(tradePlanDraft.minRiskPercent) || 0.5),
      maxRiskPercent: Math.max(0.25, Number(tradePlanDraft.maxRiskPercent) || 1.0),
      standardNewsBlackoutMin: Math.max(0, Number(tradePlanDraft.standardNewsBlackoutMin) || 0),
      majorNewsBlackoutMin: Math.max(0, Number(tradePlanDraft.majorNewsBlackoutMin) || 0),
      entryRules: cleanedRules.length > 0 ? cleanedRules : [...DEFAULT_TRADE_PLAN.entryRules],
    };

    const cleanedChecklist = checklistDraft
      .map((item) => ({ ...item, label: item.label.trim() }))
      .filter((item) => item.label.length > 0);

    if (newPairInput.trim()) {
      commitNewPair(newPairInput);
    }

    setMaxDailyLossesDraft(String(nextMaxDailyLosses));
    setMaxDailyTradesDraft(String(nextMaxDailyTrades));

    updateSettings({
      username: username.trim() || 'TRADER',
      title: title.trim() || 'Systematic Trader',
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
      maxDailyLosses: nextMaxDailyLosses,
      maxDailyTrades: nextMaxDailyTrades,
      minConfluenceRequired: Number(minConfluenceRequired) || 7,
      defaultRiskPercent: Number(riskPercentDraft) || 1.0,
      tradePlan: nextTradePlan,
      preTradingChecklist: cleanedChecklist,
      strictPreTradeChecklist: strictPreTradeDraft,
      keepMeLoggedIn: keepMeLoggedInDraft,
      notificationPreferences: notifPrefsDraft,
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

  const handleAddPair = (e?: React.SyntheticEvent) => {
    if (e) e.preventDefault();
    commitNewPair(newPairInput);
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
    { id: 'risk', label: 'Risk Rules & Trade Plan', icon: <Shield className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
    { id: 'checklist', label: 'Pre-Trading Checklist', icon: <ClipboardCheck className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
    { id: 'widgets', label: 'Widgets', icon: <LayoutPanelTop className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
    { id: 'supabase', label: 'Cloud Sync', icon: <Database className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
    { id: 'data', label: 'Data & Backup', icon: <Sparkles className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
    { id: 'updates', label: 'Updates', icon: <Sparkles className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" /> },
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
                  placeholder="e.g. Systematic Trader / Swing / Intraday"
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
                <span className="text-[11px] text-amber-300">{title || 'SYSTEMATIC TRADER'}</span>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-black/40 border border-white/10 flex items-start justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
                  <span className="text-xs font-bold text-white">Keep Me Logged In (Persistent Session)</span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Stay signed in after closing the app or shutting down your laptop. Turn this off on shared devices to sign out when you close your browser or after 60 minutes of inactivity.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={keepMeLoggedInDraft}
                aria-label="Keep me logged in"
                onClick={() => {
                  const next = !keepMeLoggedInDraft;
                  setKeepMeLoggedInDraft(next);
                  if (mode === 'page') {
                    writeKeepMeLoggedInPreference(next);
                    updateSettings({ keepMeLoggedIn: next });
                  }
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                  keepMeLoggedInDraft
                    ? 'bg-amber-500 border-amber-400'
                    : 'bg-white/10 border-white/20'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-slate-950 shadow transition-transform mt-[1px] ${
                    keepMeLoggedInDraft ? 'translate-x-[21px]' : 'translate-x-[1px]'
                  }`}
                />
              </button>
            </div>

            {mode === 'modal' && (
              <div className="px-4 py-3 rounded-2xl bg-black/40 border border-white/10 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose?.();
                    openTutorial();
                  }}
                  aria-label="Open Quick Start Tutorial"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-amber-500/15 border border-white/15 hover:border-amber-400/50 text-xs font-mono font-semibold text-slate-200 hover:text-amber-200 cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
                  <span>Guide</span>
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose?.();
                      setAppTab('login');
                    }}
                    aria-label={user ? `Account profile (${user.email})` : 'Sign in with Google or Email'}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-mono font-semibold cursor-pointer ${
                      user
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                        : 'bg-white/[0.05] border-white/15 text-slate-200 hover:border-amber-400/50'
                    }`}
                  >
                    {user && (userProfile?.avatar_url || user.user_metadata?.avatar_url || user.user_metadata?.picture) ? (
                      <img
                        src={userProfile?.avatar_url || user.user_metadata?.avatar_url || user.user_metadata?.picture}
                        alt={`${user.email || 'Account'} profile avatar`}
                        referrerPolicy="no-referrer"
                        className="w-3.5 h-3.5 rounded-full object-cover shrink-0"
                      />
                    ) : user ? (
                      <User className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                    ) : (
                      <LogIn className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                    )}
                    <span className="max-w-[180px] truncate">
                      {user?.email || (isSupabaseActive ? 'Sign In' : 'Cloud Sign-In')}
                    </span>
                  </button>

                  {user && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose?.();
                        void signOutUser();
                      }}
                      aria-label="Sign Out"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-rose-500/20 border border-white/15 hover:border-rose-500/45 text-xs font-mono font-semibold text-slate-200 hover:text-rose-200 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Sign Out</span>
                    </button>
                  )}
                </div>
              </div>
            )}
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

            {(() => {
              const regularAccounts = accounts.filter((acc) => !isScoutTestDemoAccount(acc));
              const labAccount = findScoutTestDemoAccount(accounts);
              const labSummary = computeScoutTestDemoSummary(trades || [], accounts, strategies);

              return (
                <div className="space-y-5">
                  <div className="space-y-3">
                    {regularAccounts.map((acc) => (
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
                            {acc.id === activeAccountId && (
                              <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/40 text-amber-200">
                                ACTIVE
                              </span>
                            )}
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

                  {/* Separate Research & Refinement Lab Demo Account */}
                  <div
                    data-testid="settings-scout-research-lab-section"
                    className="pt-4 border-t border-white/10 space-y-3"
                  >
                    <div className="flex items-center gap-2">
                      <FlaskConical className="w-4 h-4 text-sky-300" aria-hidden="true" />
                      <h4 className="text-xs font-bold text-sky-300 uppercase tracking-wider font-mono">
                        Research &amp; Refinement Lab (Separate from Active Account)
                      </h4>
                    </div>

                    <div
                      className={`p-4 rounded-2xl border flex flex-wrap items-start justify-between gap-4 ${
                        labAccount && labAccount.id === activeAccountId
                          ? 'bg-sky-500/15 border-sky-400/60'
                          : 'bg-sky-950/25 border-sky-400/30'
                      }`}
                    >
                      <div className="space-y-1.5 max-w-xl">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-white text-sm">
                            {labAccount?.name || SCOUT_TEST_DEMO_ACCOUNT_NAME}
                          </span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-400/40 text-sky-200 uppercase">
                            Research Lab · Demo
                          </span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/15 text-slate-300">
                            Auto-Logs All Scout Suggestions
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">
                          Dedicated sandbox ledger that automatically logs every Scout trade suggestion and tracks TP/SL outcomes to measure Scout effectiveness without affecting your real or active account balance, equity curve, or risk gates.
                        </p>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-slate-300 tabular-nums pt-0.5">
                          <span>
                            Balance:{' '}
                            <strong className="text-sky-200">
                              ${labSummary.balance.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                            </strong>
                          </span>
                          <span>
                            {labSummary.total} Logged ({labSummary.open} Open · {labSummary.wins}W / {labSummary.losses}L / {labSummary.breakevens}BE)
                          </span>
                          <span>
                            Win Rate: <strong>{labSummary.winRatePct !== null ? `${labSummary.winRatePct}%` : '—'}</strong>
                          </span>
                          <span
                            className={
                              labSummary.netR > 0
                                ? 'text-emerald-300 font-semibold'
                                : labSummary.netR < 0
                                  ? 'text-rose-300 font-semibold'
                                  : 'text-slate-300'
                            }
                          >
                            Net {labSummary.netR > 0 ? '+' : ''}{labSummary.netR}R
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (typeof openScoutJournal === 'function') {
                              openScoutJournal();
                            } else {
                              setAppTab('scout');
                            }
                          }}
                          className="px-3 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-xs font-semibold text-sky-100 cursor-pointer whitespace-nowrap"
                        >
                          Open Scout Lab
                        </button>
                        {labAccount && accounts.length > 1 && (
                          <button
                            type="button"
                            aria-label={`Delete ${labAccount.name}`}
                            onClick={() => deleteAccount(labAccount.id)}
                            className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            <BrokerConnectionsCard
              accounts={accounts}
              onOpenTradeTicket={async (connection) => {
                try {
                  const res = await listBrokerConnections();
                  setBrokerTicketState({
                    open: true,
                    connections: res.connections.length > 0 ? res.connections : [connection],
                    initialConnectionId: connection.id,
                  });
                } catch {
                  setBrokerTicketState({
                    open: true,
                    connections: [connection],
                    initialConnectionId: connection.id,
                  });
                }
              }}
              onSyncDeals={(connection, snapshot) => {
                if (typeof addTrade !== 'function' || !Array.isArray(snapshot.recentDeals) || snapshot.recentDeals.length === 0) {
                  return;
                }
                const existingExecIds = new Set(
                  trades
                    .flatMap((t) => t.rawBrokerEvents || [])
                    .map((ev) => ev.eventId)
                );
                let importedCount = 0;
                for (const deal of snapshot.recentDeals) {
                  if (existingExecIds.has(deal.brokerExecutionId)) continue;
                  const mapped = mapBrokerDealToTrade(deal, connection, snapshot.equity);
                  addTrade(mapped, { overrideReason: `Broker-confirmed deal sync (${connection.label})` });
                  existingExecIds.add(deal.brokerExecutionId);
                  importedCount += 1;
                }
                if (importedCount > 0) {
                  setDataNotice(`Synced ${importedCount} broker-confirmed deal${importedCount === 1 ? '' : 's'} from ${connection.label}.`);
                }
              }}
            />
          </div>
        )}

        {activeTab === 'strategies' && (
          <InlineStrategiesEditor
            strategies={strategies}
            settings={settings}
            availablePairs={availablePairs}
            userId={user?.id ?? null}
            onUpdateStrategy={updateStrategy}
            onCreateStrategy={createStrategy}
            onDeleteStrategy={deleteStrategy}
            onUpdateSettings={updateSettings}
            onOpenStrategyBuilder={openStrategyBuilder}
          />
        )}

        {activeTab === 'themes' && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {THEME_OPTIONS.map((th) => {
                const isSelected = theme === th.id;
                return (
                  <button
                    key={th.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setTheme(th.id);
                      updateSettings({ theme: th.id });
                    }}
                    className={`p-4 rounded-2xl border text-left space-y-2.5 transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-amber-500/15 border-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.18)]'
                        : 'bg-black/40 border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs text-white flex items-center gap-2">
                        <span
                          className="w-6 h-4 rounded-md border border-white/20 flex items-center justify-end p-0.5 shrink-0"
                          style={{ backgroundColor: th.bgTone }}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-sm"
                            style={{ backgroundColor: th.accentColor }}
                          />
                        </span>
                        <span>{th.name}</span>
                      </span>
                      {isSelected && <Check className="w-4 h-4 text-amber-400 shrink-0" />}
                    </div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">{th.desc}</p>
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <span className="h-1.5 flex-1 rounded-full" style={{ backgroundColor: th.bgTone }} />
                      <span className="h-1.5 flex-1 rounded-full" style={{ backgroundColor: th.surfaceTone }} />
                      <span className="h-1.5 flex-1 rounded-full" style={{ backgroundColor: th.accentColor }} />
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2.5 text-xs">
              <span className="font-semibold text-white block">Layout Density</span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'default', label: 'Balanced' },
                    { id: 'compact', label: 'Compact' },
                    { id: 'expanded', label: 'Spacious' },
                  ] as const
                ).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setLayoutDensity(d.id);
                      updateSettings({ layoutDensity: d.id });
                    }}
                    className={`py-2 px-3 rounded-xl font-mono text-xs border transition-colors cursor-pointer ${
                      layoutDensity === d.id
                        ? 'bg-amber-500 text-slate-950 font-bold border-amber-400'
                        : 'bg-black/40 text-slate-300 border-white/10 hover:border-white/25'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-white/10 text-xs">
              <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 cursor-pointer">
                <div>
                  <span className="font-semibold text-white block">Accent Edge Glow Bloom</span>
                  <span className="text-[11px] text-slate-400">Enables dynamic aura reflections on placards and cards.</span>
                </div>
                <input
                  type="checkbox"
                  checked={glowBloom}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setGlowBloom(checked);
                    updateSettings({ glowBloom: checked });
                  }}
                  className="w-4 h-4 accent-amber-400 rounded cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 cursor-pointer">
                <div>
                  <span className="font-semibold text-white block">Starry Constellation Grid</span>
                  <span className="text-[11px] text-slate-400">Interactive node network synced with God Mode &amp; classic theme palettes.</span>
                </div>
                <input
                  type="checkbox"
                  checked={showConstellations}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setShowConstellations(checked);
                    updateSettings({ showConstellations: checked });
                  }}
                  className="w-4 h-4 accent-amber-400 rounded cursor-pointer"
                />
              </label>
            </div>

            <div className="p-4 rounded-2xl glass-tile-subtle border border-white/10 space-y-4 text-xs" data-testid="theme-fine-tuning">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                <div>
                  <span className="font-bold text-amber-300 uppercase tracking-wider font-mono text-[11px] block">
                    Fine-Detail Glass &amp; 3D Particle Tuning
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Customize frosted glass depth and Three.js reactive glow for Light Mode &amp; Dark Mode (God Mode stays untouched).
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => updateSettings({ themeTuning: DEFAULT_THEME_TUNING })}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-[11px] font-semibold text-slate-200 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Reset Defaults</span>
                </button>
              </div>

              <label className="flex items-center justify-between p-3 rounded-xl bg-white/[0.03] border border-white/10 cursor-pointer">
                <div>
                  <span className="font-semibold text-white block">3D Soft-Glow Particle Field</span>
                  <span className="text-[11px] text-slate-400">Interactive Three.js background reactive to cursor movement and touch drags.</span>
                </div>
                <input
                  type="checkbox"
                  checked={themeTuning.particlesEnabled}
                  onChange={(e) => updateThemeTuning({ particlesEnabled: e.target.checked })}
                  className="w-4 h-4 accent-amber-400 rounded cursor-pointer"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5 block">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="text-slate-300">Glass Blur Depth</span>
                    <span className="text-amber-300 font-bold tabular-nums">{themeTuning.glassBlurPx}px</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Glass Blur Depth"
                    min={8}
                    max={32}
                    step={1}
                    value={themeTuning.glassBlurPx}
                    onChange={(e) => updateThemeTuning({ glassBlurPx: Number(e.target.value) })}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </label>

                <label className="space-y-1.5 block">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="text-slate-300">Surface Frost Opacity</span>
                    <span className="text-amber-300 font-bold tabular-nums">{themeTuning.surfaceOpacity}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Surface Frost Opacity"
                    min={20}
                    max={95}
                    step={1}
                    value={themeTuning.surfaceOpacity}
                    onChange={(e) => updateThemeTuning({ surfaceOpacity: Number(e.target.value) })}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </label>

                <label className="space-y-1.5 block">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="text-slate-300">Particle Density</span>
                    <span className="text-amber-300 font-bold tabular-nums">{themeTuning.particleDensity}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Particle Density"
                    min={20}
                    max={100}
                    step={5}
                    value={themeTuning.particleDensity}
                    onChange={(e) => updateThemeTuning({ particleDensity: Number(e.target.value) })}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </label>

                <label className="space-y-1.5 block">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="text-slate-300">Glow Softness</span>
                    <span className="text-amber-300 font-bold tabular-nums">{themeTuning.glowSoftness}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Glow Softness"
                    min={10}
                    max={100}
                    step={5}
                    value={themeTuning.glowSoftness}
                    onChange={(e) => updateThemeTuning({ glowSoftness: Number(e.target.value) })}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </label>

                <label className="space-y-1.5 block">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="text-slate-300">Cursor &amp; Touch Reactivity</span>
                    <span className="text-amber-300 font-bold tabular-nums">{themeTuning.cursorReactivity}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Cursor & Touch Reactivity"
                    min={0}
                    max={100}
                    step={5}
                    value={themeTuning.cursorReactivity}
                    onChange={(e) => updateThemeTuning({ cursorReactivity: Number(e.target.value) })}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </label>

                <label className="space-y-1.5 block">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="text-slate-300">Motion Speed</span>
                    <span className="text-amber-300 font-bold tabular-nums">{themeTuning.motionSpeed}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Motion Speed"
                    min={0}
                    max={100}
                    step={5}
                    value={themeTuning.motionSpeed}
                    onChange={(e) => updateThemeTuning({ motionSpeed: Number(e.target.value) })}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </label>
              </div>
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
                <span className="text-[11px] font-mono text-amber-300/90 block">
                  Nairobi: {formatUtcHHMMInTimezone(sessionStartUTC || '06:00', NAIROBI_TIMEZONE)} EAT
                </span>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 font-mono">End Time (UTC)</label>
                <input
                  type="time"
                  value={sessionEndUTC}
                  onChange={(e) => setSessionEndUTC(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
                <span className="text-[11px] font-mono text-amber-300/90 block">
                  Nairobi: {formatUtcHHMMInTimezone(sessionEndUTC || '09:00', NAIROBI_TIMEZONE)} EAT
                </span>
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
                <span className="text-[11px] font-mono text-amber-300/90 block">
                  Nairobi: {formatUtcHHMMInTimezone(`${String(rolloverHourUTC).padStart(2, '0')}:00`, NAIROBI_TIMEZONE)} EAT
                </span>
              </div>
            </div>

            <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 cursor-pointer text-xs">
              <div>
                <span className="font-semibold text-white block">
                  Enable New York Session ({formatSessionWindowInTimezone(settings.nySessionStartUTC || '12:00', settings.nySessionEndUTC || '15:00', NAIROBI_TIMEZONE)})
                </span>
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

        {activeTab === 'pairs' && (() => {
          const activeSymbols = new Set(activeInstruments.map((i) => i.symbol.toUpperCase()));
          const extraPairs = availablePairs.filter((p) => !activeSymbols.has(p.toUpperCase()));
          const totalDisplayed = activeInstruments.length + extraPairs.length;

          return (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-300 font-mono">
                  Watchlist Pairs &amp; Instruments ({totalDisplayed} Active)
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
                    {totalDisplayed > 1 && (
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
                {extraPairs.map((pair) => (
                  <div
                    key={pair}
                    className="px-3 py-1.5 rounded-xl bg-black/60 border border-amber-500/30 text-xs font-mono text-amber-300 flex items-center gap-2"
                  >
                    <span className="font-bold">{pair}</span>
                    <span className="text-[10px] text-slate-400">custom</span>
                    {totalDisplayed > 1 && (
                      <button
                        type="button"
                        aria-label={`Remove ${pair}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          removeCustomPair(pair);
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
                <label htmlFor="settings-add-pair-input" className="text-xs font-bold text-white uppercase tracking-wider block">
                  Add Custom Pair
                </label>
                <div className="flex gap-2">
                  <input
                    id="settings-add-pair-input"
                    type="text"
                    value={newPairInput}
                    onChange={(e) => {
                      setNewPairInput(e.target.value);
                      if (pairNotice) setPairNotice(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddPair(e);
                      }
                    }}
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
                {pairNotice && (
                  <p
                    role="status"
                    className={`text-[11px] font-mono ${
                      pairNotice.type === 'success'
                        ? 'text-emerald-300'
                        : pairNotice.type === 'error'
                          ? 'text-rose-300'
                          : 'text-amber-300'
                    }`}
                  >
                    {pairNotice.message}
                  </p>
                )}
              </div>
            </div>
          );
        })()}

        {activeTab === 'risk' && (
          <div className="space-y-6">
            {/* Current Active Trade Plan & Rules Summary */}
            <section
              aria-label="Current Active Trade Plan and Rules"
              className="p-4 rounded-2xl bg-amber-500/10 border border-amber-400/35 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-widest text-amber-300">
                    Current Trade Plan &amp; Enforced Rules
                  </div>
                  <h3 className="text-sm font-bold text-white mt-0.5">{tradePlanDraft.planTitle}</h3>
                </div>
                <span className="text-[11px] font-mono px-2.5 py-1 rounded-lg bg-black/50 border border-white/15 text-amber-300">
                  Min 1:{Number(tradePlanDraft.minTargetRR || 2).toFixed(1)} RR · {minConfluenceRequired}/10 Confluence
                </span>
              </div>

              <p className="text-xs text-slate-200 leading-relaxed">{tradePlanDraft.thesis}</p>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
                <div className="p-2.5 rounded-xl bg-black/45 border border-white/10">
                  <span className="text-slate-400 block">Risk Bounds</span>
                  <strong className="text-amber-300">
                    {tradePlanDraft.minRiskPercent}%–{tradePlanDraft.maxRiskPercent}% (Def {riskPercentDraft.toFixed(2)}%)
                  </strong>
                </div>
                <div className="p-2.5 rounded-xl bg-black/45 border border-white/10">
                  <span className="text-slate-400 block">Daily Limits</span>
                  <strong className="text-white">
                    {parseLimit(maxDailyLossesDraft, settings.maxDailyLosses || 3, 100)} Losses /{' '}
                    {parseLimit(maxDailyTradesDraft, settings.maxDailyTrades || 5, 200)} Trades
                  </strong>
                </div>
                <div className="p-2.5 rounded-xl bg-black/45 border border-white/10">
                  <span className="text-slate-400 block">News Blackout</span>
                  <strong className="text-white">
                    {tradePlanDraft.standardNewsBlackoutMin}m Std / {tradePlanDraft.majorNewsBlackoutMin}m Maj
                  </strong>
                </div>
                <div className="p-2.5 rounded-xl bg-black/45 border border-white/10">
                  <span className="text-slate-400 block">Discipline Gates</span>
                  <strong className="text-emerald-300">
                    {tradePlanDraft.banRevengeTrading ? 'No Revenge' : 'Flexible'} ·{' '}
                    {tradePlanDraft.enforcePlanInvariance ? 'Hold Plan' : 'Manual'}
                  </strong>
                </div>
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] font-mono text-slate-300 font-semibold">
                  Active Entry Checklist Rules ({tradePlanDraft.entryRules.length})
                </div>
                <ol className="space-y-1 text-xs text-slate-200 font-mono">
                  {tradePlanDraft.entryRules.map((rule, idx) => (
                    <li key={idx} className="px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/10">
                      {idx + 1}. {rule}
                    </li>
                  ))}
                </ol>
              </div>
            </section>

            {/* Editable Trade Plan Identity & Thesis */}
            <div className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-white uppercase tracking-wider font-mono text-[11px]">
                  Edit Trade Plan Definition
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                  Apply preset template
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Trade Plan Presets">
                {TRADE_PLAN_PRESETS.map((preset: TradePlanPreset) => {
                  const isActivePreset = tradePlanDraft.planTitle === preset.config.planTitle;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.description}
                      onClick={() => {
                        const nextPlan: TradePlanConfig = {
                          ...preset.config,
                          entryRules: [...preset.config.entryRules],
                        };
                        setTradePlanDraft(nextPlan);
                        if (mode === 'page') updateSettings({ tradePlan: nextPlan });
                        setDataNotice(`Applied "${preset.name}" trade plan preset.`);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono border transition-colors cursor-pointer whitespace-nowrap ${
                        isActivePreset
                          ? 'bg-amber-500/20 border-amber-400/50 text-amber-200 font-bold'
                          : 'bg-white/[0.04] hover:bg-white/[0.1] border-white/10 text-slate-300'
                      }`}
                    >
                      {preset.name}
                    </button>
                  );
                })}
              </div>
              <div className="space-y-1.5">
                <label htmlFor="plan-title-input" className="text-[11px] font-semibold text-slate-300 font-mono">
                  Trade Plan Title
                </label>
                <input
                  id="plan-title-input"
                  type="text"
                  value={tradePlanDraft.planTitle}
                  onChange={(e) => {
                    const updated = { ...tradePlanDraft, planTitle: e.target.value };
                    setTradePlanDraft(updated);
                    if (mode === 'page') updateSettings({ tradePlan: updated });
                  }}
                  className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="plan-thesis-input" className="text-[11px] font-semibold text-slate-300 font-mono">
                  Trade Plan Thesis &amp; Execution Mandate
                </label>
                <textarea
                  id="plan-thesis-input"
                  rows={3}
                  value={tradePlanDraft.thesis}
                  onChange={(e) => {
                    const updated = { ...tradePlanDraft, thesis: e.target.value };
                    setTradePlanDraft(updated);
                    if (mode === 'page') updateSettings({ tradePlan: updated });
                  }}
                  className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs leading-relaxed focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            {/* Editable Risk & Execution Parameters */}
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
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setRiskPercentDraft(val);
                      if (mode === 'page') updateSettings({ defaultRiskPercent: val });
                    }}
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
                <label htmlFor="plan-min-risk" className="text-[11px] font-semibold text-slate-300">
                  Min Allowed Risk %
                </label>
                <input
                  id="plan-min-risk"
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="2.0"
                  value={tradePlanDraft.minRiskPercent}
                  onChange={(e) => {
                    const updated = { ...tradePlanDraft, minRiskPercent: Number(e.target.value) || 0.5 };
                    setTradePlanDraft(updated);
                    if (mode === 'page') updateSettings({ tradePlan: updated });
                  }}
                  className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="plan-max-risk" className="text-[11px] font-semibold text-slate-300">
                  Max Allowed Risk %
                </label>
                <input
                  id="plan-max-risk"
                  type="number"
                  step="0.1"
                  min="0.25"
                  max="5.0"
                  value={tradePlanDraft.maxRiskPercent}
                  onChange={(e) => {
                    const updated = { ...tradePlanDraft, maxRiskPercent: Number(e.target.value) || 1.0 };
                    setTradePlanDraft(updated);
                    if (mode === 'page') updateSettings({ tradePlan: updated });
                  }}
                  className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="plan-min-rr" className="text-[11px] font-semibold text-slate-300">
                  Minimum Target R:R Ratio
                </label>
                <input
                  id="plan-min-rr"
                  type="number"
                  step="0.25"
                  min="0.5"
                  max="10"
                  value={tradePlanDraft.minTargetRR}
                  onChange={(e) => {
                    const updated = { ...tradePlanDraft, minTargetRR: Number(e.target.value) || 2.0 };
                    setTradePlanDraft(updated);
                    if (mode === 'page') updateSettings({ tradePlan: updated });
                  }}
                  className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="plan-min-confluence" className="text-[11px] font-semibold text-slate-300">
                  Min Confluence Score Required (/10)
                </label>
                <input
                  id="plan-min-confluence"
                  type="number"
                  min="1"
                  max="10"
                  value={minConfluenceRequired}
                  onChange={(e) => {
                    const val = Math.max(1, Math.min(10, Number(e.target.value) || 7));
                    setMinConfluenceRequired(val);
                    if (mode === 'page') updateSettings({ minConfluenceRequired: val });
                  }}
                  className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="settings-max-daily-losses" className="text-[11px] font-semibold text-slate-300">
                  Max Daily Losses Cap (§2)
                </label>
                <input
                  id="settings-max-daily-losses"
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  inputMode="numeric"
                  value={maxDailyLossesDraft}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setMaxDailyLossesDraft(raw);
                    const parsed = Math.trunc(Number(raw));
                    if (mode === 'page' && raw.trim() !== '' && Number.isFinite(parsed) && parsed >= 1 && parsed <= 100) {
                      updateSettings({ maxDailyLosses: parsed });
                    }
                  }}
                  onBlur={() => {
                    const normalized = parseLimit(maxDailyLossesDraft, settings.maxDailyLosses || 3, 100);
                    setMaxDailyLossesDraft(String(normalized));
                    if (mode === 'page' && normalized !== settings.maxDailyLosses) {
                      updateSettings({ maxDailyLosses: normalized });
                    }
                  }}
                  className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="settings-max-daily-trades" className="text-[11px] font-semibold text-slate-300">
                  Max Daily Trades Cap (§2)
                </label>
                <input
                  id="settings-max-daily-trades"
                  type="number"
                  min={1}
                  max={200}
                  step={1}
                  inputMode="numeric"
                  value={maxDailyTradesDraft}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setMaxDailyTradesDraft(raw);
                    const parsed = Math.trunc(Number(raw));
                    if (mode === 'page' && raw.trim() !== '' && Number.isFinite(parsed) && parsed >= 1 && parsed <= 200) {
                      updateSettings({ maxDailyTrades: parsed });
                    }
                  }}
                  onBlur={() => {
                    const normalized = parseLimit(maxDailyTradesDraft, settings.maxDailyTrades || 5, 200);
                    setMaxDailyTradesDraft(String(normalized));
                    if (mode === 'page' && normalized !== settings.maxDailyTrades) {
                      updateSettings({ maxDailyTrades: normalized });
                    }
                  }}
                  className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="plan-std-blackout" className="text-[11px] font-semibold text-slate-300">
                  Standard News Blackout (min)
                </label>
                <input
                  id="plan-std-blackout"
                  type="number"
                  min="0"
                  max="120"
                  value={tradePlanDraft.standardNewsBlackoutMin}
                  onChange={(e) => {
                    const updated = {
                      ...tradePlanDraft,
                      standardNewsBlackoutMin: Math.max(0, Number(e.target.value) || 0),
                    };
                    setTradePlanDraft(updated);
                    if (mode === 'page') updateSettings({ tradePlan: updated });
                  }}
                  className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="plan-major-blackout" className="text-[11px] font-semibold text-slate-300">
                  Major Event Blackout (min)
                </label>
                <input
                  id="plan-major-blackout"
                  type="number"
                  min="0"
                  max="180"
                  value={tradePlanDraft.majorNewsBlackoutMin}
                  onChange={(e) => {
                    const updated = {
                      ...tradePlanDraft,
                      majorNewsBlackoutMin: Math.max(0, Number(e.target.value) || 0),
                    };
                    setTradePlanDraft(updated);
                    if (mode === 'page') updateSettings({ tradePlan: updated });
                  }}
                  className="w-full px-3.5 py-2 rounded-xl bg-black/50 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>

            {/* Behavioral Rule Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 cursor-pointer gap-3">
                <div>
                  <span className="font-semibold text-white block">Enforce Revenge Trading Ban</span>
                  <span className="text-[11px] text-slate-400">Prohibit immediate re-entries after stop-outs.</span>
                </div>
                <input
                  type="checkbox"
                  checked={tradePlanDraft.banRevengeTrading}
                  onChange={(e) => {
                    const updated = { ...tradePlanDraft, banRevengeTrading: e.target.checked };
                    setTradePlanDraft(updated);
                    if (mode === 'page') updateSettings({ tradePlan: updated });
                  }}
                  className="w-4 h-4 accent-amber-400 rounded cursor-pointer shrink-0"
                />
              </label>

              <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 cursor-pointer gap-3">
                <div>
                  <span className="font-semibold text-white block">Enforce Trade Plan Invariance</span>
                  <span className="text-[11px] text-slate-400">Hold per original SL/TP plan without emotional exits.</span>
                </div>
                <input
                  type="checkbox"
                  checked={tradePlanDraft.enforcePlanInvariance}
                  onChange={(e) => {
                    const updated = { ...tradePlanDraft, enforcePlanInvariance: e.target.checked };
                    setTradePlanDraft(updated);
                    if (mode === 'page') updateSettings({ tradePlan: updated });
                  }}
                  className="w-4 h-4 accent-amber-400 rounded cursor-pointer shrink-0"
                />
              </label>
            </div>

            {/* Editable Entry Confluence Rules List */}
            <div className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-white uppercase tracking-wider font-mono text-[11px]">
                    Edit Entry Confluence Checklist Rules
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Synced with the Rules &amp; Risk Hub checklist.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const resetPlan = { ...tradePlanDraft, entryRules: [...DEFAULT_TRADE_PLAN.entryRules] };
                    setTradePlanDraft(resetPlan);
                    if (mode === 'page') updateSettings({ tradePlan: resetPlan });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-[11px] text-slate-200 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3 text-amber-300" />
                  <span>Reset Default Rules</span>
                </button>
              </div>

              <div className="space-y-2">
                {tradePlanDraft.entryRules.map((rule, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <span className="w-6 text-right font-mono text-amber-400 font-bold shrink-0">
                      {idx + 1}.
                    </span>
                    <input
                      type="text"
                      aria-label={`Trade plan rule ${idx + 1}`}
                      value={rule}
                      onChange={(e) => {
                        const nextRules = [...tradePlanDraft.entryRules];
                        nextRules[idx] = e.target.value;
                        const updated = { ...tradePlanDraft, entryRules: nextRules };
                        setTradePlanDraft(updated);
                        if (mode === 'page') updateSettings({ tradePlan: updated });
                      }}
                      className="flex-1 px-3 py-2 rounded-xl bg-black/60 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                    />
                    {tradePlanDraft.entryRules.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Remove rule ${idx + 1}`}
                        onClick={() => {
                          const nextRules = tradePlanDraft.entryRules.filter((_, i) => i !== idx);
                          const updated = { ...tradePlanDraft, entryRules: nextRules };
                          setTradePlanDraft(updated);
                          if (mode === 'page') updateSettings({ tradePlan: updated });
                        }}
                        className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-2 border-t border-white/10">
                <input
                  type="text"
                  aria-label="New trade plan rule"
                  value={newRuleInput}
                  onChange={(e) => setNewRuleInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const trimmed = newRuleInput.trim();
                      if (!trimmed) return;
                      const updated = {
                        ...tradePlanDraft,
                        entryRules: [...tradePlanDraft.entryRules, trimmed],
                      };
                      setTradePlanDraft(updated);
                      setNewRuleInput('');
                      if (mode === 'page') updateSettings({ tradePlan: updated });
                    }
                  }}
                  placeholder="Add a new execution rule..."
                  className="flex-1 min-w-[180px] px-3.5 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
                <button
                  type="button"
                  onClick={() => {
                    const trimmed = newRuleInput.trim();
                    if (!trimmed) return;
                    const updated = {
                      ...tradePlanDraft,
                      entryRules: [...tradePlanDraft.entryRules, trimmed],
                    };
                    setTradePlanDraft(updated);
                    setNewRuleInput('');
                    if (mode === 'page') updateSettings({ tradePlan: updated });
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Rule</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'checklist' && (
          <div className="space-y-5">
            <section
              aria-label="Pre-Trading Checklist Configuration"
              className="p-4 rounded-2xl bg-amber-500/10 border border-amber-400/35 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-widest text-amber-300">
                    Trade Entry Gate &amp; Routine
                  </div>
                  <h3 className="text-sm font-bold text-white mt-0.5 flex items-center gap-2">
                    <ClipboardCheck className="w-4 h-4 text-amber-400" aria-hidden="true" />
                    <span>Pre-Trading Checklist</span>
                  </h3>
                </div>
                <span className="text-[11px] font-mono px-2.5 py-1 rounded-lg bg-black/50 border border-white/15 text-amber-300 tabular-nums">
                  {checklistDraft.length} Items · {checklistDraft.filter((i) => i.required).length} Required
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                These checks appear at the top of the Log Trade modal so you verify market context, news blackouts, risk sizing, and mindset before entering a setup.
              </p>
            </section>

            <label className="flex items-center justify-between p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 cursor-pointer gap-3 text-xs">
              <div>
                <span className="font-semibold text-white block">
                  Require mandatory items before logging live trades
                </span>
                <span className="text-[11px] text-slate-400">
                  When enabled, live setups cannot be saved until every item marked Required is checked off.
                </span>
              </div>
              <input
                type="checkbox"
                aria-label="Require mandatory pre-trading checklist items"
                checked={strictPreTradeDraft}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setStrictPreTradeDraft(checked);
                  if (mode === 'page') updateSettings({ strictPreTradeChecklist: checked });
                }}
                className="w-4 h-4 accent-amber-400 rounded cursor-pointer shrink-0"
              />
            </label>

            <div className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-white uppercase tracking-wider font-mono text-[11px]">
                    Checklist Items
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Synced automatically with the Pre-Trading Checklist in Log Trade.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const reset = DEFAULT_PRE_TRADING_CHECKLIST.map((item) => ({ ...item }));
                    setChecklistDraft(reset);
                    if (mode === 'page') updateSettings({ preTradingChecklist: reset });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-[11px] text-slate-200 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3 text-amber-300" />
                  <span>Reset Default Checklist</span>
                </button>
              </div>

              {checklistDraft.length === 0 ? (
                <div className="p-4 rounded-xl bg-black/40 border border-white/10 text-center text-slate-400 text-xs">
                  No pre-trading checklist items yet. Add one below or reset defaults.
                </div>
              ) : (
                <div className="space-y-2">
                  {checklistDraft.map((item, idx) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap sm:flex-nowrap items-center gap-2 p-2 rounded-xl bg-black/50 border border-white/10"
                    >
                      <span className="w-6 text-right font-mono text-amber-400 font-bold shrink-0">
                        {idx + 1}.
                      </span>
                      <input
                        type="text"
                        aria-label={`Pre-trading checklist item ${idx + 1}`}
                        value={item.label}
                        onChange={(e) => {
                          const next = checklistDraft.map((entry, i) =>
                            i === idx ? { ...entry, label: e.target.value } : entry
                          );
                          setChecklistDraft(next);
                          if (mode === 'page') updateSettings({ preTradingChecklist: next });
                        }}
                        className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg bg-black/60 border border-white/10 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                      />
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          aria-label={`Toggle required for item ${idx + 1}`}
                          onClick={() => {
                            const next = checklistDraft.map((entry, i) =>
                              i === idx ? { ...entry, required: !entry.required } : entry
                            );
                            setChecklistDraft(next);
                            if (mode === 'page') updateSettings({ preTradingChecklist: next });
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-[10px] font-mono font-bold border transition-colors cursor-pointer ${
                            item.required
                              ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                              : 'bg-slate-800/80 text-slate-400 border-white/10 hover:text-slate-200'
                          }`}
                        >
                          {item.required ? 'Required' : 'Optional'}
                        </button>

                        <button
                          type="button"
                          aria-label={`Move item ${idx + 1} up`}
                          disabled={idx === 0}
                          onClick={() => {
                            if (idx === 0) return;
                            const next = [...checklistDraft];
                            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                            setChecklistDraft(next);
                            if (mode === 'page') updateSettings({ preTradingChecklist: next });
                          }}
                          className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] disabled:opacity-30 text-slate-300 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          aria-label={`Move item ${idx + 1} down`}
                          disabled={idx === checklistDraft.length - 1}
                          onClick={() => {
                            if (idx === checklistDraft.length - 1) return;
                            const next = [...checklistDraft];
                            [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                            setChecklistDraft(next);
                            if (mode === 'page') updateSettings({ preTradingChecklist: next });
                          }}
                          className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] disabled:opacity-30 text-slate-300 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          aria-label={`Remove checklist item ${idx + 1}`}
                          onClick={() => {
                            const next = checklistDraft.filter((_, i) => i !== idx);
                            setChecklistDraft(next);
                            if (mode === 'page') updateSettings({ preTradingChecklist: next });
                          }}
                          className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-2 border-t border-white/10">
                <input
                  type="text"
                  aria-label="New pre-trading checklist item"
                  value={newChecklistLabel}
                  onChange={(e) => setNewChecklistLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const trimmed = newChecklistLabel.trim();
                      if (!trimmed) return;
                      const created: PreTradingChecklistItem = {
                        id: `pt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                        label: trimmed,
                        required: newChecklistRequired,
                      };
                      const next = [...checklistDraft, created];
                      setChecklistDraft(next);
                      setNewChecklistLabel('');
                      if (mode === 'page') updateSettings({ preTradingChecklist: next });
                    }
                  }}
                  placeholder="Add a pre-trading check (e.g. Risk & news checked)..."
                  className="flex-1 min-w-[180px] px-3.5 py-2 rounded-xl bg-black/60 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-amber-400"
                />
                <button
                  type="button"
                  onClick={() => setNewChecklistRequired((v) => !v)}
                  className={`px-3 py-2 rounded-xl text-[11px] font-mono font-bold border cursor-pointer shrink-0 ${
                    newChecklistRequired
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                      : 'bg-slate-800 text-slate-300 border-white/15'
                  }`}
                >
                  {newChecklistRequired ? 'Required' : 'Optional'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const trimmed = newChecklistLabel.trim();
                    if (!trimmed) return;
                    const created: PreTradingChecklistItem = {
                      id: `pt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                      label: trimmed,
                      required: newChecklistRequired,
                    };
                    const next = [...checklistDraft, created];
                    setChecklistDraft(next);
                    setNewChecklistLabel('');
                    if (mode === 'page') updateSettings({ preTradingChecklist: next });
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Checklist Item</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'notifications' && (
          <NotificationsSettingsSection
            prefs={notifPrefsDraft}
            browserPushPermission={browserPushPermission}
            onChange={(next) => {
              setNotifPrefsDraft(next);
              if (mode === 'page') updateSettings({ notificationPreferences: next });
            }}
            onRequestBrowserPermission={async () => {
              if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
                try {
                  const perm = await Notification.requestPermission();
                  setBrowserPushPermission(perm);
                } catch {}
              }
            }}
            onTriggerTest={triggerTestNotification}
          />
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

        {activeTab === 'widgets' && (
          <WidgetsSection
            onLaunchStandaloneWidget={() => {
              if (mode === 'modal' && onClose) onClose();
              if (typeof window !== 'undefined') {
                const url = new URL(window.location.href);
                url.searchParams.set('mode', 'widget');
                window.history.pushState({}, '', url.toString());
                window.dispatchEvent(new PopStateEvent('popstate'));
              }
            }}
          />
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

        {activeTab === 'updates' && (
          <UpdatesSection
            onShowLatestPopup={() => {
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('odin:open-whats-new'));
              }
            }}
          />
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
            Session: {formatSessionWindowInTimezone(sessionStartUTC || '06:00', sessionEndUTC || '09:00', timezone.trim() || settings.timezone || NAIROBI_TIMEZONE)} · Rollover:{' '}
            {formatUtcHHMMInTimezone(`${String(rolloverHourUTC).padStart(2, '0')}:00`, timezone.trim() || settings.timezone || NAIROBI_TIMEZONE)}{' '}
            {getShortTimezoneLabel(timezone.trim() || settings.timezone || NAIROBI_TIMEZONE)}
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
      <NativeExecutionModal
        isOpen={brokerTicketState.open}
        connections={brokerTicketState.connections}
        initialConnectionId={brokerTicketState.initialConnectionId}
        onClose={() => setBrokerTicketState((prev) => ({ ...prev, open: false }))}
      />
    </form>
  );
};
