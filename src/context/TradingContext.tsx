import React, { createContext, useContext, useState, useEffect, useMemo, useRef, useCallback, ReactNode } from 'react';
import {
  Trade,
  StrategyPerformanceMetrics,
  Pair,
  TradeScreenshot,
  UserSettings,
  DEFAULT_USER_SETTINGS,
  DEFAULT_TRADE_PLAN,
  DEFAULT_PRE_TRADING_CHECKLIST,
  TradingAccount,
  AccountTransaction,
  CustomStrategy,
  PropFirmStatus,
  GateOverride,
  EconomicNewsEvent,
  OdinNotification,
  NotificationCategory,
  NotificationPreferences,
  ScoutNotificationEvent,
  DEFAULT_NOTIFICATION_PREFERENCES,
  DEFAULT_SCOUT_NOTIFICATION_PREFERENCES,
} from '../types/trade';
import type { ScoutChartFocus } from '../types/scout';
import { nowMicrosIso } from '../lib/time/microseconds';
import {
  computeRAtPrice,
  createInitialTrackingState,
  ensureTrackingState,
  evaluateTradeTick,
  finalizeTrackingOnClose,
  formatPriceByPair,
} from '../lib/tradeTracker';
import { evaluateImmediateTiltWarning } from '../lib/postTradeCoach';
import { playNotificationChime } from '../lib/soundAlert';
import { isLondonKillZone, checkNewsBlackout } from '../data/newsEvents';
import { formatSessionWindowInTimezone, NAIROBI_TIMEZONE } from '../lib/tradingDay';
import { ALL_SEEDED_TRADES } from '../data/initialTrades';
import { INITIAL_ACCOUNTS } from '../data/initialAccounts';
import { INITIAL_STRATEGIES } from '../data/initialStrategies';
import {
  buildUniqueFallbackAccountId,
  buildUserScopedAccountId,
  isForeignScopedAccountId,
  isRlsPolicyViolationError,
  remapSharedStarterAccountsForUser,
} from '../lib/accountIdScoping';
import {
  TUTORIAL_VERSION,
  readTutorialCompletion,
  shouldAutoShowTutorial,
  writeTutorialCompletion,
} from '../lib/tutorialState';
import * as supabaseMod from '../lib/supabase';
import { DEFAULT_AI_MODELS } from '../lib/config/defaults';

function getSupabaseOptionalFn<T extends (...args: any[]) => any>(name: string): T | undefined {
  if (!Object.prototype.hasOwnProperty.call(supabaseMod, name)) return undefined;
  const val = (supabaseMod as Record<string, any>)[name];
  return typeof val === 'function' ? (val as T) : undefined;
}
import {
  tradeToDbRecord,
  dbRecordToTrade,
  decodeCloudTradesBatch,
  accountToDbRecord,
  dbRecordToAccount,
  decodeCloudAccountsBatch,
  strategyToDbRecord,
  dbRecordToStrategy,
  decodeCloudStrategiesBatch,
  settingsToDbRecord,
  dbRecordToSettings,
  stripSecretsFromSettings,
  mergeByUpdatedAt,
} from '../lib/tradeMappers';
import {
  APP_DATA_SCHEMA_VERSION,
  APP_STATE_KEYS,
  DeletedTombstones,
  filterOutDeleted,
  hydrateSettingsWithDefaults,
  mergeStrategiesByTimestamp,
  normalizeStoredTrades,
  sanitizeAccountsForStorage,
} from '../lib/settingsMigration';
import { calculateMetrics } from '../lib/metrics';
import { getAccountCurrentBalance } from '../lib/ledger';
import { evaluateGates, setNewsBlackoutHook } from '../lib/riskGate';
import {
  getManualCalendarEvents,
  addManualCalendarEvent,
  removeManualCalendarEvent,
  fetchProviderCalendar,
  mergeCalendarEvents,
  createCalendarNewsBlackoutHook,
} from '../lib/calendar/economicCalendar';
import * as dbMod from '../lib/db';
import {
  getAllTradesFromIDB,
  saveTradeToIDB,
  saveTradesBatchToIDB,
  deleteTradeFromIDB,
  clearAllTradesFromIDB,
  getAllAccountsFromIDB,
  saveAccountsBatchToIDB,
  getAllStrategiesFromIDB,
  saveStrategyToIDB,
} from '../lib/db';

function getDbOptionalFn<T extends (...args: any[]) => any>(name: string): T | undefined {
  if (!Object.prototype.hasOwnProperty.call(dbMod, name)) return undefined;
  const val = (dbMod as Record<string, any>)[name];
  return typeof val === 'function' ? (val as T) : undefined;
}
import {
  validateAndParseImportData,
  previewImportData,
  applyImportPlan,
  buildSafeExportPayload,
  exportToCSV as exportToCSVUtil,
  ImportMode,
  ImportPreview,
} from '../lib/importExport';
import {
  sanitizeTradesForLocalStorage,
  sanitizeStrategiesForLocalStorage,
  offloadLegacyTradeMediaToIDB,
} from '../lib/mediaStorage';
import {
  getAuthHeadersAsync,
  getCalendarHeadersAsync,
  registerServerVaultProbe,
  setServerVaultEnabled,
} from '../lib/aiClient';
import {
  postAiEndpointWithFallback,
  discoverAiModelsWithFallback,
  type DiscoveredAiModel,
  type DiscoverModelsResponse,
} from '../lib/clientAiRouter';
import {
  requestMarketQuotes,
  isMissingBackendResponse,
  resolveBackendApiUrl,
} from '../lib/marketData/clientMarketRouter';
import {
  SCOUT_DUAL_KEY_INTERVAL_MS,
  isTwelveDataDedicatedDualKeyActive,
} from '../lib/marketData/keyRouting';
import type { MarketKeySlot } from '../types/trade';
import {
  subscribeKeyFailover,
} from '../lib/keyFailover';
import {
  getLocalSecrets,
  setLocalSecretsInMemory,
  saveLocalSecrets,
  enableEncryptedLocalVault,
  unlockLocalVault,
  lockLocalVault,
  clearLocalVault,
  hasEncryptedLocalVault,
  isLocalVaultUnlocked,
  isLocalVaultRememberEnabled,
  maskSecretValue,
  generateClientWebhookSecret,
  persistDeviceSecrets,
  hydrateDeviceSecrets,
  hasAnySecretInBundle,
  LocalSecretsBundle,
} from '../lib/localVault';
import {
  syncUserSecretsToCloudDb,
  loadUserSecretsFromCloudDb,
  deleteUserSecretsFromCloudDb,
  buildUserVaultKeyMetadata,
  EncryptedUserVaultEnvelope,
  UserVaultNonSecretMetadata,
} from '../lib/userSecretDb';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  USER_SESSION_RESET_EVENT,
  clearUserLocalStorageKeys,
  readLastAuthUserId,
  scopeBackupImportForUser,
  shouldPurgeLocalStateOnUserLogin,
  writeLastAuthUserId,
} from '../lib/userSessionIsolation';
import {
  readKeepMeLoggedInPreference,
  writeKeepMeLoggedInPreference,
} from '../lib/authSessionPrefs';
import type { ScoutAlert } from '../types/scout';
import {
  SCOUT_TEST_DEMO_INITIAL_BALANCE,
  SCOUT_TRADE_SOURCE_TEST,
  buildScoutAlertTag,
  buildScoutAutoLogTradePayload,
  createScoutTestDemoAccount,
  findScoutLoggedTradesForAlert,
  findScoutTestDemoAccount,
  hasValidScoutGeometry,
  isScoutTestDemoAccount,
  isScoutTestTrade,
  type ScoutAutoLogMode,
} from '../lib/scout/scoutAutoLog';
import type { Mt5StatusResponse } from '../types/mt5';
import {
  fetchMt5Status,
  submitMt5Order,
  syncMt5Now,
} from '../lib/mt5/mt5Client';
import {
  buildMt5OrderSubmitInputFromTrade,
  matchTradeByMt5Comment,
} from '../lib/mt5/mt5Helpers';

export type CloudSecretKind = 'ai' | 'marketdata' | 'calendar' | 'webhook' | 'supabase_override';

export interface CloudSecretMetadata {
  kind: CloudSecretKind;
  configured: boolean;
  last4: string | null;
  meta: Record<string, any>;
  updatedAt: string;
  lastTestedAt: string | null;
  lastTestStatus: 'PASSED' | 'FAILED' | null;
  lastTestMessage: string | null;
}

export interface SecretSaveResult {
  ok: boolean;
  error?: string;
  generatedSecret?: string;
  secret?: CloudSecretMetadata;
}

export interface SecretTestResult {
  ok: boolean;
  status: 'PASSED' | 'FAILED';
  message: string;
  detectedModels?: DiscoveredAiModel[];
}

export interface CashFlowResult {
  success: boolean;
  error?: string;
  balance?: number;
  transaction?: AccountTransaction;
}

export interface ImportResult {
  success: boolean;
  message: string;
  counts?: ImportPreview['counts'];
  errors?: { row: number; error: string }[];
}

export interface PropFirmEvaluationMetrics {
  targetEquity: number;
  targetProfitUSD: number;
  targetProfitPct: number;
  currentProfitPct: number;
  profitTargetProgressPct: number;
  maxDailyLossUSD: number;
  dailyLossUsedUSD: number;
  dailyLossRemainingUSD: number;
  isDailyLossBreached: boolean;
  maxTotalDrawdownUSD: number;
  totalDrawdownUsedUSD: number;
  totalDrawdownRemainingUSD: number;
  isTotalDrawdownBreached: boolean;
  status: PropFirmStatus;
  breachReason: string | null;
}

export type TrackerFeedStatus = 'IDLE' | 'LIVE' | 'UNCONFIGURED' | 'ERROR';

export interface ActiveTradeAutoCloseNotice {
  id: string;
  tradeId: string;
  pair: string;
  direction: 'BUY' | 'SELL';
  outcome: 'WIN' | 'LOSS' | 'BREAKEVEN';
  exitPrice: number;
  realizedR: number;
  pnlUSD: number;
  summary: string;
  closedAt: number;
}

interface TradingContextType {
  trades: Trade[];
  accountEquity: number;
  setAccountEquity: (val: number) => void;
  defaultRiskPercent: number;
  setDefaultRiskPercent: (val: number) => void;
  
  metrics: StrategyPerformanceMetrics;

  // Multi-Account & Cash Flow Engine
  accounts: TradingAccount[];
  activeAccountId: string;
  activeAccount: TradingAccount;
  switchAccount: (id: string) => void;
  createAccount: (accountData: Omit<TradingAccount, 'id' | 'createdAt' | 'updatedAt' | 'transactions'>) => TradingAccount;
  updateAccount: (id: string, updates: Partial<TradingAccount>) => void;
  deleteAccount: (id: string) => void;
  isCashFlowModalOpen: boolean;
  openCashFlowModal: () => void;
  closeCashFlowModal: () => void;
  depositCash: (amount: number, note?: string) => CashFlowResult;
  withdrawCash: (amount: number, note?: string) => CashFlowResult;
  propFirmMetrics: PropFirmEvaluationMetrics | null;

  // Customizable Strategy Builder & Playbooks
  strategies: CustomStrategy[];
  activeStrategyId: string;
  activeStrategy: CustomStrategy;
  setActiveStrategyId: (id: string) => void;
  createStrategy: (stratData: Omit<CustomStrategy, 'id' | 'createdAt'>) => CustomStrategy;
  updateStrategy: (id: string, updates: Partial<CustomStrategy>) => void;
  deleteStrategy: (id: string) => void;
  isStrategyBuilderOpen: boolean;
  openStrategyBuilder: (strategyId?: string) => void;
  closeStrategyBuilder: () => void;
  pendingStrategyBuilderEditId: string | null;
  clearPendingStrategyBuilderEditId: () => void;

  // Settings & Preferences
  settings: UserSettings;
  updateSettings: (updates: Partial<UserSettings>) => void;
  isSettingsModalOpen: boolean;
  openSettingsModal: () => void;
  closeSettingsModal: () => void;
  requestedSettingsTab: string | null;
  openSettingsSection: (tab: string) => void;
  clearRequestedSettingsTab: () => void;
  isTutorialOpen: boolean;
  openTutorial: () => void;
  closeTutorial: (options?: { markCompleted?: boolean; skipped?: boolean }) => void;
  completeTutorial: () => void;

  // Credentials Vault & Integrations (Cloud Server Vault + Local WebCrypto Vault)
  isCloudVaultMode: boolean;
  secretsMetadata: Partial<Record<CloudSecretKind, CloudSecretMetadata>>;
  hasMarketDataConfigured: boolean;
  refreshSecretsMetadata: () => Promise<void>;
  saveIntegrationSecret: (kind: CloudSecretKind, payload: Record<string, any>) => Promise<SecretSaveResult>;
  deleteIntegrationSecret: (kind: CloudSecretKind) => Promise<{ ok: boolean; error?: string }>;
  testIntegrationSecret: (
    kind: Exclude<CloudSecretKind, 'supabase_override'>,
    overrideDraft?: Partial<UserSettings>
  ) => Promise<SecretTestResult>;
  discoverAiModels: (overrideDraft?: Partial<UserSettings>) => Promise<DiscoverModelsResponse>;
  migrationNotice: string | null;
  dismissMigrationNotice: () => void;
  localVaultRemembered: boolean;
  localVaultUnlocked: boolean;
  unlockLocalVaultWithPassphrase: (passphrase: string) => Promise<void>;
  enableLocalVaultEncryption: (passphrase: string) => Promise<void>;
  lockLocalVaultNow: () => void;
  clearLocalVaultNow: () => void;

  // Economic Calendar (Dated Provider & Manual Events)
  calendarEvents: EconomicNewsEvent[];
  calendarConfigured: boolean;
  calendarProviderName?: string;
  addManualNewsEvent: (event: Omit<EconomicNewsEvent, 'id' | 'source'> & { date: string }) => EconomicNewsEvent;
  removeManualNewsEvent: (id: string) => void;
  refreshCalendar: () => Promise<void>;
  
  // Navigation & UI state
  activeTab:
    | 'dashboard'
    | 'charts'
    | 'screener'
    | 'scout'
    | 'analytics'
    | 'journal'
    | 'backtest'
    | 'risk_rules'
    | 'news_ai'
    | 'settings'
    | 'login'
    | 'privacy'
    | 'terms'
    | 'refund'
    | 'cookies'
    | 'legal'
    | 'unsubscribe';
  setActiveTab: (
    tab:
      | 'dashboard'
      | 'charts'
      | 'screener'
      | 'scout'
      | 'analytics'
      | 'journal'
      | 'backtest'
      | 'risk_rules'
      | 'news_ai'
      | 'settings'
      | 'login'
      | 'privacy'
      | 'terms'
      | 'refund'
      | 'cookies'
      | 'legal'
      | 'unsubscribe'
  ) => void;
  selectedPair: Pair;
  setSelectedPair: (pair: Pair) => void;
  availablePairs: string[];
  addCustomPair: (pair: string) => boolean;
  removeCustomPair: (pair: string) => void;

  // Supabase Cloud Auth & Synchronization
  user: any | null;
  userProfile: any | null;
  isAuthChecking: boolean;
  signOutUser: () => Promise<void>;
  isSupabaseActive: boolean;
  isCloudSyncing: boolean;
  cloudSyncError: string | null;
  clearCloudSyncError: () => void;
  isAuthModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  isPasswordRecovery: boolean;
  clearPasswordRecovery: () => void;
  authErrorMessage: string | null;
  clearAuthErrorMessage: () => void;
  syncLocalTradesToSupabase: () => Promise<number>;
  marketingOptIn: boolean;
  updateCommunicationPreferences: (
    optIn: boolean,
    emailOverride?: string
  ) => Promise<{ ok: boolean; message: string }>;
  accountDeletionNotice: { ok: boolean; message: string } | null;
  clearAccountDeletionNotice: () => void;
  requestAccountAndDataDeletion: (skipConfirm?: boolean) => Promise<{ ok: boolean; message: string }>;

  // Add Pair Modal
  isAddPairModalOpen: boolean;
  openAddPairModal: () => void;
  closeAddPairModal: () => void;

  // Modals
  isTradeModalOpen: boolean;
  openCreateTradeModal: (prefill?: Partial<Trade>) => void;
  openEditTradeModal: (trade: Trade) => void;
  closeTradeModal: () => void;
  editingTrade: Trade | null;
  tradeModalPrefill: Partial<Trade> | null;

  activeScreenshotModal: { isOpen: boolean; screenshot: TradeScreenshot | null };
  openScreenshotModal: (screenshot: TradeScreenshot) => void;
  closeScreenshotModal: () => void;

  // CRUD actions
  addTrade: (
    tradeData: Omit<Trade, 'id' | 'createdAt' | 'updatedAt' | 'ruleComplianceScore'>,
    options?: { overrideReason?: string }
  ) => Trade;
  batchAddTrades: (tradesData: Omit<Trade, 'id' | 'createdAt' | 'updatedAt' | 'ruleComplianceScore'>[]) => Trade[];
  updateTrade: (id: string, updates: Partial<Trade>) => Trade | null;
  deleteTrade: (id: string) => void;
  clearBacktestTrades: (skipConfirm?: boolean) => void;
  autoLogTradeOutcome: (
    tradeId: string,
    outcome: 'WIN' | 'LOSS' | 'BREAKEVEN',
    customExitPrice?: number,
    customNote?: string,
    options?: {
      exitReason?: 'TP_HIT' | 'SL_HIT' | 'BE_HIT' | 'MANUAL_CLOSE';
      suppressNotice?: boolean;
      tracking?: Trade['tracking'];
    }
  ) => Trade | null;
  autoLogScoutTrade: (
    alert: ScoutAlert,
    mode: ScoutAutoLogMode,
    options?: { overrideReason?: string; silent?: boolean }
  ) => { trade: Trade; account: TradingAccount; mode: ScoutAutoLogMode; duplicate?: boolean };
  autoLogScoutBatchToLab: (alerts: ScoutAlert[]) => {
    loggedCount: number;
    skippedDuplicates: number;
    invalidCount: number;
    account?: TradingAccount;
  };
  resetScoutLabData: () => {
    removedTradeCount: number;
    account?: TradingAccount;
  };
  pendingJournalScope: 'ALL' | 'LIVE' | 'BACKTEST' | 'RESEARCH_LAB' | 'ACTIVE_ACCOUNT' | null;
  openJournalWithScope: (scope: 'ALL' | 'LIVE' | 'BACKTEST' | 'RESEARCH_LAB' | 'ACTIVE_ACCOUNT') => void;
  clearPendingJournalScope: () => void;
  pendingScoutTab: 'RADAR' | 'JOURNAL' | null;
  openScoutJournal: () => void;
  clearPendingScoutTab: () => void;

  // MT5 Demo Bridge (Scout Research Lab -> real MT5 demo terminal)
  mt5Status: Mt5StatusResponse | null;
  refreshMt5Status: () => Promise<Mt5StatusResponse | null>;
  syncMt5Demo: () => Promise<Mt5StatusResponse | null>;
  applyMt5StatusUpdate: (next: Mt5StatusResponse) => void;
  dispatchTradeToMt5: (tradeIdOrTrade: string | Trade) => Promise<{
    ok: boolean;
    message: string;
    duplicate?: boolean;
  }>;

  // Active Trade Lifecycle Tracking
  activeOpenTrades: Trade[];
  isTrackingPolling: boolean;
  lastTrackerPollAt: number | null;
  trackerFeedStatus: TrackerFeedStatus;
  trackerError: string | null;
  isLabTrackingPolling: boolean;
  lastLabPollAt: number | null;
  labFeedStatus: TrackerFeedStatus;
  labFeedError: string | null;
  lastLabKeySlot: MarketKeySlot | null;
  recentAutoClosedNotices: ActiveTradeAutoCloseNotice[];
  dismissAutoClosedNotice: (id: string) => void;
  syncActiveTradesNow: () => Promise<void>;
  syncScoutLabTradesNow: () => Promise<void>;
  recordManualPriceCheckpoint: (tradeId: string, price: number) => Trade | null;
  moveTradeStopToBreakeven: (tradeId: string) => Trade | null;

  // Unified Notification Center
  notifications: OdinNotification[];
  unreadNotificationsCount: number;
  activeToastNotifications: OdinNotification[];
  pushNotification: (
    input: Omit<OdinNotification, 'id' | 'createdAt' | 'read'> & { force?: boolean }
  ) => OdinNotification | null;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  dismissNotification: (id: string) => void;
  dismissToastNotification: (id: string) => void;
  clearAllNotifications: () => void;
  triggerTestNotification: (options?: {
    category?: NotificationCategory;
    scoutEvent?: ScoutNotificationEvent;
    prefsOverride?: NotificationPreferences;
  }) => void;

  // AI Post-Trade Coach Deep-Link
  coachFocusTradeId: string | null;
  openCoachForTrade: (tradeId?: string) => void;
  clearCoachFocusTradeId: () => void;

  // Scout Agent Handoffs
  scoutChartFocus: ScoutChartFocus | null;
  openScoutChartFocus: (focus: ScoutChartFocus) => void;
  clearScoutChartFocus: () => void;
  pendingScoutAlertId: string | null;
  openScoutAlert: (alertId: string) => void;
  clearPendingScoutAlertId: () => void;

  // Data management
  loadSampleTrades: () => void;
  resetToDefaultData: (skipConfirm?: boolean) => void;
  clearAllTrades: (skipConfirm?: boolean) => void;
  exportJSON: () => void;
  exportCSV: () => void;
  previewImportJSON: (file: File) => Promise<ImportPreview>;
  importJSON: (
    file: File,
    options?: { mode?: ImportMode; confirmReplace?: boolean }
  ) => Promise<ImportResult>;
}

const TradingContext = createContext<TradingContextType | undefined>(undefined);

const STORAGE_KEY_TRADES = 'odin_trading_system_trades_v10';
const STORAGE_KEY_EQUITY = 'odin_trading_system_equity_v1';
const STORAGE_KEY_RISK = 'odin_trading_system_risk_v1';
const STORAGE_KEY_PAIRS = 'odin_trading_pairs_v1';
const STORAGE_KEY_SETTINGS = 'odin_trading_settings_v1';
const STORAGE_KEY_SETTINGS_UPDATED_AT = 'odin_trading_settings_updated_at_v1';
const STORAGE_KEY_ACCOUNTS = 'odin_trading_accounts_v2';
const STORAGE_KEY_ACTIVE_ACC_ID = 'odin_trading_active_account_id_v2';
const STORAGE_KEY_STRATEGIES = 'odin_trading_strategies_v2';
const STORAGE_KEY_ACTIVE_STRAT_ID = 'odin_trading_active_strategy_id_v2';
const STORAGE_KEY_TOMBSTONES = 'odin_trading_tombstones_v1';
const STORAGE_KEY_SCHEMA_VERSION = 'odin_trading_schema_version_v1';
const LEGACY_WEBHOOK_STORAGE_KEY = 'odin_webhook_config_v1';
const WEBHOOK_LOGS_STORAGE_KEY = 'odin_webhook_logs_v1';
const STORAGE_KEY_NOTIFICATIONS = 'odin_notifications_v1';

function readTombstonesFromLocalStorage(): DeletedTombstones {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TOMBSTONES);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          trades: parsed.trades && typeof parsed.trades === 'object' ? parsed.trades : {},
          accounts: parsed.accounts && typeof parsed.accounts === 'object' ? parsed.accounts : {},
          strategies: parsed.strategies && typeof parsed.strategies === 'object' ? parsed.strategies : {},
        };
      }
    }
  } catch {}
  return { trades: {}, accounts: {}, strategies: {} };
}

function mergeTombstones(a: DeletedTombstones, b: DeletedTombstones): DeletedTombstones {
  const mergeMap = (m1: Record<string, number>, m2: Record<string, number>) => {
    const out: Record<string, number> = { ...m1 };
    for (const [k, v] of Object.entries(m2 || {})) {
      if (typeof v === 'number' && (!out[k] || v > out[k])) {
        out[k] = v;
      }
    }
    return out;
  };
  return {
    trades: mergeMap(a.trades, b.trades),
    accounts: mergeMap(a.accounts, b.accounts),
    strategies: mergeMap(a.strategies, b.strategies),
  };
}

interface LegacyExtractedSecrets {
  ai?: { provider: string; apiKey: string; model: string; baseUrl?: string };
  marketdata?: { provider: string; apiKey: string; accountId?: string; oandaEnvironment?: 'practice' | 'live' };
  calendar?: { provider: string; url: string; apiKey?: string };
  webhook?: { defaultWebhookUrl: string; secretToken: string; retryCount: number; isEnabled: boolean };
  supabase_override?: { url: string; anonKey: string };
}

export function readLegacyPlaintextData(): {
  sanitizedSettings: UserSettings;
  legacySecrets: LegacyExtractedSecrets;
  hasAnyLegacySecrets: boolean;
  hadLegacyWebhookKey: boolean;
  hasStoredSettings: boolean;
} {
  let parsedSettings: any = {};
  let hasStoredSettings = false;
  let hasSettingsPlaintext = false;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SETTINGS);
    if (raw) {
      parsedSettings = JSON.parse(raw) || {};
      hasStoredSettings = Boolean(parsedSettings && typeof parsedSettings === 'object' && Object.keys(parsedSettings).length > 0);
    }
  } catch {}

  let parsedWebhook: any = null;
  let hadLegacyWebhookKey = false;
  try {
    const rawWh = localStorage.getItem(LEGACY_WEBHOOK_STORAGE_KEY);
    if (rawWh) {
      hadLegacyWebhookKey = true;
      parsedWebhook = JSON.parse(rawWh);
    }
  } catch {}

  const hydratedBase = hydrateSettingsWithDefaults(parsedSettings);
  const mergedRaw: UserSettings = {
    ...hydratedBase,
    aiConfig: { ...DEFAULT_USER_SETTINGS.aiConfig, ...(parsedSettings?.aiConfig || {}) },
    marketDataConfig: { ...DEFAULT_USER_SETTINGS.marketDataConfig!, ...(parsedSettings?.marketDataConfig || {}) },
    calendarConfig: { ...DEFAULT_USER_SETTINGS.calendarConfig!, ...(parsedSettings?.calendarConfig || {}) },
    webhookConfig: {
      ...DEFAULT_USER_SETTINGS.webhookConfig!,
      ...(parsedSettings?.webhookConfig || {}),
      ...(parsedWebhook && typeof parsedWebhook === 'object'
        ? {
            defaultWebhookUrl: parsedWebhook.defaultWebhookUrl || parsedSettings?.webhookConfig?.defaultWebhookUrl || '',
            secretToken: parsedWebhook.secretToken || parsedSettings?.webhookConfig?.secretToken || '',
            retryCount:
              typeof parsedWebhook.retryCount === 'number'
                ? parsedWebhook.retryCount
                : (parsedSettings?.webhookConfig?.retryCount ?? 3),
            isEnabled:
              parsedWebhook.isEnabled !== undefined
                ? Boolean(parsedWebhook.isEnabled)
                : Boolean(parsedSettings?.webhookConfig?.isEnabled ?? true),
          }
        : {}),
    },
    supabaseOverride: { ...DEFAULT_USER_SETTINGS.supabaseOverride!, ...(parsedSettings?.supabaseOverride || {}) },
  };

  // Preserve non-secret webhook logs if migrating from odin_webhook_config_v1
  if (parsedWebhook && Array.isArray(parsedWebhook.history) && parsedWebhook.history.length > 0) {
    try {
      const existingLogsRaw = localStorage.getItem(WEBHOOK_LOGS_STORAGE_KEY);
      if (!existingLogsRaw) {
        localStorage.setItem(WEBHOOK_LOGS_STORAGE_KEY, JSON.stringify(parsedWebhook.history));
      }
    } catch {}
  }

  const legacySecrets: LegacyExtractedSecrets = {};

  if (mergedRaw.aiConfig?.apiKey?.trim()) {
    hasSettingsPlaintext = true;
    legacySecrets.ai = {
      provider: mergedRaw.aiConfig.provider || 'GEMINI',
      apiKey: mergedRaw.aiConfig.apiKey.trim(),
      model: mergedRaw.aiConfig.model || DEFAULT_AI_MODELS.GEMINI,
      baseUrl: mergedRaw.aiConfig.baseUrl || '',
    };
  }

  if (mergedRaw.marketDataConfig?.apiKey?.trim() && mergedRaw.marketDataConfig.provider !== 'NONE') {
    hasSettingsPlaintext = true;
    legacySecrets.marketdata = {
      provider: mergedRaw.marketDataConfig.provider,
      apiKey: mergedRaw.marketDataConfig.apiKey.trim(),
      accountId: mergedRaw.marketDataConfig.oandaAccountId || '',
      oandaEnvironment: mergedRaw.marketDataConfig.oandaEnv || 'practice',
    };
  }

  if (mergedRaw.calendarConfig?.apiKey?.trim()) {
    hasSettingsPlaintext = true;
    if (mergedRaw.calendarConfig.feedUrl?.trim()) {
      legacySecrets.calendar = {
        provider: mergedRaw.calendarConfig.providerName || 'Custom Calendar Feed',
        url: mergedRaw.calendarConfig.feedUrl.trim(),
        apiKey: mergedRaw.calendarConfig.apiKey.trim(),
      };
    }
  }

  if (mergedRaw.webhookConfig?.secretToken?.trim()) {
    hasSettingsPlaintext = true;
    if (mergedRaw.webhookConfig.defaultWebhookUrl?.trim()) {
      legacySecrets.webhook = {
        defaultWebhookUrl: mergedRaw.webhookConfig.defaultWebhookUrl.trim(),
        secretToken: mergedRaw.webhookConfig.secretToken.trim(),
        retryCount: Math.min(3, Math.max(0, Number(mergedRaw.webhookConfig.retryCount ?? 3))),
        isEnabled: Boolean(mergedRaw.webhookConfig.isEnabled ?? true),
      };
    }
  }

  if (mergedRaw.supabaseOverride?.anonKey?.trim()) {
    hasSettingsPlaintext = true;
    if (mergedRaw.supabaseOverride.url?.trim()) {
      legacySecrets.supabase_override = {
        url: mergedRaw.supabaseOverride.url.trim(),
        anonKey: mergedRaw.supabaseOverride.anonKey.trim(),
      };
    }
  }

  const sanitizedSettings = stripSecretsFromSettings(mergedRaw);
  const hasAnyLegacySecrets = hasSettingsPlaintext || hadLegacyWebhookKey;

  return { sanitizedSettings, legacySecrets, hasAnyLegacySecrets, hadLegacyWebhookKey, hasStoredSettings };
}

export const DEFAULT_PAIRS: string[] = [
  'EUR/USD',
  'GBP/USD',
  'USD/JPY',
  'USD/CAD',
  'AUD/USD',
  'XAU/USD', // Gold
  'XAG/USD', // Silver
];

export const TradingProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  // Purge any legacy localStorage keys that previously cached test data
  useEffect(() => {
    const legacyKeys = [
      'odin_trading_system_trades_v1',
      'odin_trading_system_trades_v2',
      'odin_trading_system_trades_v3',
      'odin_trading_system_trades',
      'odin_trading_trades',
      'odin_trading_system_trades_v4',
    ];
    legacyKeys.forEach((key) => {
      try {
        localStorage.removeItem(key);
      } catch {}
    });
  }, []);

  const initialLegacyRef = useRef<ReturnType<typeof readLegacyPlaintextData> | null>(null);
  if (!initialLegacyRef.current) {
    initialLegacyRef.current = readLegacyPlaintextData();
  }

  const [supabaseReadyRev, setSupabaseReadyRev] = useState<number>(0);
  const isSupabaseConfigured = Boolean(supabaseMod.isSupabaseConfigured);
  const supabase = supabaseMod.supabase;

  // Load sanitized settings; in local mode hydrate volatile in-memory secrets if legacy keys existed
  const tombstonesRef = useRef<DeletedTombstones>(readTombstonesFromLocalStorage());
  const persistTombstones = (next: DeletedTombstones) => {
    tombstonesRef.current = next;
    try {
      localStorage.setItem(STORAGE_KEY_TOMBSTONES, JSON.stringify(next));
    } catch {}
    const saveAppState = getDbOptionalFn<typeof dbMod.saveAppStateToIDB>('saveAppStateToIDB');
    if (saveAppState) {
      void saveAppState(APP_STATE_KEYS.TOMBSTONES, next, Date.now());
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_SCHEMA_VERSION, String(APP_DATA_SCHEMA_VERSION));
    } catch {}
    const saveAppState = getDbOptionalFn<typeof dbMod.saveAppStateToIDB>('saveAppStateToIDB');
    if (saveAppState) {
      void saveAppState(APP_STATE_KEYS.SCHEMA_VERSION, APP_DATA_SCHEMA_VERSION, Date.now());
    }
  }, []);

  const [settings, setSettings] = useState<UserSettings>(() => {
    const { sanitizedSettings, legacySecrets, hasAnyLegacySecrets, hasStoredSettings } = initialLegacyRef.current!;
    if (hasAnyLegacySecrets && !supabaseMod.isSupabaseConfigured) {
      const legacyAiProv = String(legacySecrets.ai?.provider || 'GEMINI').trim().toUpperCase();
      const legacyMarketProv = String(legacySecrets.marketdata?.provider || 'NONE').trim().toUpperCase();
      const migratedMem = setLocalSecretsInMemory({
        ...(legacySecrets.ai?.apiKey
          ? {
              aiApiKey: legacySecrets.ai.apiKey,
              aiApiKeysByProvider: { [legacyAiProv]: legacySecrets.ai.apiKey },
            }
          : {}),
        ...(legacySecrets.marketdata?.apiKey && legacyMarketProv !== 'NONE'
          ? {
              marketApiKey: legacySecrets.marketdata.apiKey,
              marketApiKeysByProvider: { [legacyMarketProv]: legacySecrets.marketdata.apiKey },
            }
          : {}),
        ...(legacySecrets.calendar?.apiKey ? { calendarApiKey: legacySecrets.calendar.apiKey } : {}),
        ...(legacySecrets.webhook?.secretToken ? { webhookSecretToken: legacySecrets.webhook.secretToken } : {}),
        ...(legacySecrets.supabase_override?.anonKey ? { supabaseAnonKey: legacySecrets.supabase_override.anonKey } : {}),
      });
      void persistDeviceSecrets(migratedMem);
      try {
        localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(sanitizedSettings));
        localStorage.removeItem(LEGACY_WEBHOOK_STORAGE_KEY);
      } catch {}
    } else if (hasStoredSettings && !hasAnyLegacySecrets) {
      // Backfill any newly added fields from app updates into stored settings without losing user preferences
      try {
        localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(sanitizedSettings));
      } catch {}
    }

    const memAfter = getLocalSecrets();
    const activeAiProv = String(sanitizedSettings.aiConfig?.provider || 'GEMINI').trim().toUpperCase();
    const resolvedInitialAiKey =
      memAfter.aiApiKeysByProvider !== undefined
        ? memAfter.aiApiKeysByProvider[activeAiProv] || ''
        : memAfter.aiApiKey || '';
    const resolvedInitialAiBackupKey =
      memAfter.aiBackupApiKeysByProvider !== undefined
        ? memAfter.aiBackupApiKeysByProvider[activeAiProv] || ''
        : memAfter.aiBackupApiKey || '';
    const activeMarketProv = String(sanitizedSettings.marketDataConfig?.provider || 'NONE').trim().toUpperCase();
    const resolvedInitialMarketKey =
      activeMarketProv === 'NONE'
        ? ''
        : memAfter.marketApiKeysByProvider !== undefined
          ? memAfter.marketApiKeysByProvider[activeMarketProv] || ''
          : memAfter.marketApiKey || '';
    const resolvedInitialMarketBackupKey =
      activeMarketProv === 'NONE'
        ? ''
        : memAfter.marketBackupApiKeysByProvider !== undefined
          ? memAfter.marketBackupApiKeysByProvider[activeMarketProv] || ''
          : memAfter.marketBackupApiKey || '';

    return {
      ...sanitizedSettings,
      aiConfig: {
        ...sanitizedSettings.aiConfig,
        apiKey: resolvedInitialAiKey,
        backupApiKey: resolvedInitialAiBackupKey,
      },
      marketDataConfig: sanitizedSettings.marketDataConfig
        ? {
            ...sanitizedSettings.marketDataConfig,
            apiKey: resolvedInitialMarketKey,
            backupApiKey: resolvedInitialMarketBackupKey,
          }
        : DEFAULT_USER_SETTINGS.marketDataConfig,
      calendarConfig: sanitizedSettings.calendarConfig
        ? {
            ...sanitizedSettings.calendarConfig,
            apiKey: memAfter.calendarApiKey || '',
          }
        : DEFAULT_USER_SETTINGS.calendarConfig,
      webhookConfig: sanitizedSettings.webhookConfig
        ? {
            ...sanitizedSettings.webhookConfig,
            secretToken: memAfter.webhookSecretToken || '',
          }
        : DEFAULT_USER_SETTINGS.webhookConfig,
      supabaseOverride: sanitizedSettings.supabaseOverride
        ? {
            ...sanitizedSettings.supabaseOverride,
            anonKey: memAfter.supabaseAnonKey || '',
          }
        : DEFAULT_USER_SETTINGS.supabaseOverride,
    };
  });

  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const openSettingsModal = () => setIsSettingsModalOpen(true);
  const closeSettingsModal = () => setIsSettingsModalOpen(false);

  // Dated Economic Calendar state & Phase 1 news blackout hook
  const [providerCalendarEvents, setProviderCalendarEvents] = useState<EconomicNewsEvent[]>([]);
  const [manualCalendarEvents, setManualCalendarEvents] = useState<EconomicNewsEvent[]>(() => getManualCalendarEvents());
  const [calendarConfigured, setCalendarConfigured] = useState<boolean>(false);
  const [calendarProviderName, setCalendarProviderName] = useState<string | undefined>(undefined);

  const calendarEvents = useMemo(
    () => mergeCalendarEvents(providerCalendarEvents, manualCalendarEvents),
    [providerCalendarEvents, manualCalendarEvents]
  );
  const calendarEventsRef = useRef<EconomicNewsEvent[]>(calendarEvents);
  calendarEventsRef.current = calendarEvents;

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const refreshCalendar = async (settingsOverride?: UserSettings) => {
    if (supabaseMod.isSupabaseConfigured && !userRef.current) {
      if (!isMountedRef.current) return;
      setCalendarConfigured(false);
      setCalendarProviderName(undefined);
      setProviderCalendarEvents([]);
      return;
    }
    const res = await fetchProviderCalendar(settingsOverride ?? settingsRef.current);
    if (!isMountedRef.current) return;
    setCalendarConfigured(res.configured);
    setCalendarProviderName(res.provider);
    setProviderCalendarEvents(res.events);
  };

  useEffect(() => {
    setNewsBlackoutHook(createCalendarNewsBlackoutHook(() => calendarEventsRef.current));
    return () => {
      setNewsBlackoutHook(null);
    };
  }, []);

  const addManualNewsEvent = (event: Omit<EconomicNewsEvent, 'id' | 'source'> & { date: string }) => {
    const created = addManualCalendarEvent(event);
    setManualCalendarEvents(getManualCalendarEvents());
    return created;
  };

  const removeManualNewsEvent = (id: string) => {
    const remaining = removeManualCalendarEvent(id);
    setManualCalendarEvents(remaining);
  };

  // Load trades with local storage fallback (preserves user, imported, and backtest trades across updates)
  const [trades, setTrades] = useState<Trade[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY_TRADES);
      if (stored) {
        const parsed = JSON.parse(stored);
        return filterOutDeleted(normalizeStoredTrades(parsed), tombstonesRef.current.trades);
      }
    } catch {}
    return [];
  });

  // Multi-Account State (seeded defaults carry updatedAt: 0 so real saved accounts always win on merge)
  const [rawAccounts, setAccounts] = useState<TradingAccount[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY_ACCOUNTS);
      if (stored) {
        const parsed = sanitizeAccountsForStorage(JSON.parse(stored));
        const filtered = filterOutDeleted(parsed, tombstonesRef.current.accounts);
        if (filtered.length > 0) return filtered;
      }
    } catch {}
    return INITIAL_ACCOUNTS.map((a) => ({ ...a, updatedAt: 0 }));
  });

  const accounts = useMemo(() => {
    return rawAccounts.map((acc) => ({
      ...acc,
      currentBalance: getAccountCurrentBalance(acc, trades),
    }));
  }, [rawAccounts, trades]);

  const [activeAccountId, setActiveAccountId] = useState<string>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY_ACTIVE_ACC_ID);
      if (
        stored &&
        rawAccounts.some((a) => a.id === stored && !isScoutTestDemoAccount(a))
      ) {
        return stored;
      }
    } catch {}
    const firstRegular = rawAccounts.find((a) => !isScoutTestDemoAccount(a));
    return firstRegular?.id || rawAccounts[0]?.id || 'acc-demo-primary';
  });

  const activeAccount = useMemo(() => {
    const selected = accounts.find((a) => a.id === activeAccountId);
    if (selected && !isScoutTestDemoAccount(selected)) return selected;
    return accounts.find((a) => !isScoutTestDemoAccount(a)) || accounts[0] || INITIAL_ACCOUNTS[0];
  }, [accounts, activeAccountId]);

  // Persistence & synchronous refs so single-tick calls always see latest state
  const tradesRef = useRef<Trade[]>(trades);
  const rawAccountsRef = useRef<TradingAccount[]>(rawAccounts);
  const activeAccountIdRef = useRef<string>(activeAccountId);
  const settingsRef = useRef<UserSettings>(settings);
  const remappedAccountIdMapRef = useRef<Record<string, string>>({});

  tradesRef.current = trades;
  rawAccountsRef.current = rawAccounts;
  activeAccountIdRef.current = activeAccountId;
  settingsRef.current = settings;

  const resolveAccountId = (id: string): string => {
    if (rawAccountsRef.current.some((a) => a.id === id)) return id;
    const mapped = remappedAccountIdMapRef.current[id];
    if (mapped && rawAccountsRef.current.some((a) => a.id === mapped)) return mapped;
    return id;
  };

  const commitTrades = (nextTrades: Trade[]) => {
    tradesRef.current = nextTrades;
    setTrades(nextTrades);
  };

  const commitAccounts = (nextAccounts: TradingAccount[]) => {
    rawAccountsRef.current = nextAccounts;
    setAccounts(nextAccounts);
  };

  const getDerivedAccountById = (accId: string, tradesList: Trade[] = tradesRef.current): TradingAccount => {
    const raw =
      rawAccountsRef.current.find((a) => a.id === accId) ||
      rawAccountsRef.current[0] ||
      INITIAL_ACCOUNTS[0];
    return {
      ...raw,
      currentBalance: getAccountCurrentBalance(raw, tradesList),
    };
  };

  const hadPersistedActiveAccAtBootRef = useRef<boolean>((() => {
    try {
      return Boolean(localStorage.getItem(STORAGE_KEY_ACTIVE_ACC_ID));
    } catch {
      return false;
    }
  })());
  const idbHydrationDoneRef = useRef<boolean>(false);

  // Persist accounts
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_ACCOUNTS, JSON.stringify(rawAccounts));
    } catch {}
  }, [rawAccounts]);

  useEffect(() => {
    if (!hadPersistedActiveAccAtBootRef.current && !idbHydrationDoneRef.current) {
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY_ACTIVE_ACC_ID, activeAccountId);
    } catch {}
    const saveAppState = getDbOptionalFn<typeof dbMod.saveAppStateToIDB>('saveAppStateToIDB');
    if (saveAppState) {
      void saveAppState(APP_STATE_KEYS.ACTIVE_ACCOUNT_ID, activeAccountId, Date.now());
    }
  }, [activeAccountId]);

  // Custom Strategy Engine State
  const [strategies, setStrategies] = useState<CustomStrategy[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY_STRATEGIES);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          const filtered = filterOutDeleted(parsed, tombstonesRef.current.strategies);
          if (filtered.length > 0) return filtered;
        }
      }
    } catch {}
    return INITIAL_STRATEGIES.map((s) => ({ ...s, updatedAt: 0 } as CustomStrategy));
  });

  const [activeStrategyId, setActiveStrategyId] = useState<string>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY_ACTIVE_STRAT_ID);
      if (stored && strategies.some((s) => s.id === stored)) return stored;
    } catch {}
    return strategies[0]?.id || 'strat-general';
  });

  const activeStrategy = useMemo(() => {
    return strategies.find((s) => s.id === activeStrategyId) || strategies[0] || INITIAL_STRATEGIES[0];
  }, [strategies, activeStrategyId]);

  const strategiesRef = useRef<CustomStrategy[]>(strategies);
  const activeStrategyIdRef = useRef<string>(activeStrategyId);
  strategiesRef.current = strategies;
  activeStrategyIdRef.current = activeStrategyId;

  const hadPersistedActiveStratAtBootRef = useRef<boolean>((() => {
    try {
      return Boolean(localStorage.getItem(STORAGE_KEY_ACTIVE_STRAT_ID));
    } catch {
      return false;
    }
  })());

  // Persist strategies (strip oversized inline media data URLs before writing localStorage index)
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_STRATEGIES, JSON.stringify(sanitizeStrategiesForLocalStorage(strategies)));
    } catch {}
  }, [strategies]);

  useEffect(() => {
    if (!hadPersistedActiveStratAtBootRef.current && !idbHydrationDoneRef.current) {
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY_ACTIVE_STRAT_ID, activeStrategyId);
    } catch {}
    const saveAppState = getDbOptionalFn<typeof dbMod.saveAppStateToIDB>('saveAppStateToIDB');
    if (saveAppState) {
      void saveAppState(APP_STATE_KEYS.ACTIVE_STRATEGY_ID, activeStrategyId, Date.now());
    }
  }, [activeStrategyId]);

  // Modals state
  const [isCashFlowModalOpen, setIsCashFlowModalOpen] = useState(false);
  const openCashFlowModal = () => setIsCashFlowModalOpen(true);
  const closeCashFlowModal = () => setIsCashFlowModalOpen(false);

  const [isStrategyBuilderOpen, setIsStrategyBuilderOpen] = useState(false);
  const [pendingStrategyBuilderEditId, setPendingStrategyBuilderEditId] = useState<string | null>(null);
  const openStrategyBuilder = (strategyId?: string) => {
    if (typeof strategyId === 'string' && strategyId.trim().length > 0) {
      setPendingStrategyBuilderEditId(strategyId);
    } else {
      setPendingStrategyBuilderEditId(null);
    }
    setIsStrategyBuilderOpen(true);
  };
  const closeStrategyBuilder = () => {
    setIsStrategyBuilderOpen(false);
    setPendingStrategyBuilderEditId(null);
  };
  const clearPendingStrategyBuilderEditId = () => setPendingStrategyBuilderEditId(null);

  // Derived Account Equity via single source of truth ledger
  const accountEquity = useMemo(() => {
    return getAccountCurrentBalance(activeAccount, trades);
  }, [activeAccount, trades]);

  const applyAccountScopeRemap = (
    userId: string,
    ownedCloudAccountIds: ReadonlySet<string>,
    forceAccountIds?: ReadonlySet<string>,
    forceUniqueOnCollision = false
  ) => {
    const result = remapSharedStarterAccountsForUser({
      accounts: rawAccountsRef.current,
      trades: tradesRef.current,
      activeAccountId: activeAccountIdRef.current,
      userId,
      ownedCloudAccountIds,
      forceAccountIds,
      forceUniqueOnCollision,
    });
    if (!result.didRemap) return result;

    remappedAccountIdMapRef.current = {
      ...remappedAccountIdMapRef.current,
      ...result.idMap,
    };
    commitAccounts(result.accounts);
    commitTrades(result.trades);
    if (result.activeAccountId !== activeAccountIdRef.current) {
      activeAccountIdRef.current = result.activeAccountId;
      setActiveAccountId(result.activeAccountId);
    }
    try {
      localStorage.setItem(STORAGE_KEY_ACCOUNTS, JSON.stringify(result.accounts));
      localStorage.setItem(STORAGE_KEY_ACTIVE_ACC_ID, result.activeAccountId);
      localStorage.setItem(STORAGE_KEY_TRADES, JSON.stringify(sanitizeTradesForLocalStorage(result.trades)));
    } catch {}
    void saveTradesBatchToIDB(result.trades);
    return result;
  };

  const syncAccountToCloud = (account: TradingAccount, retriedWithScope = false) => {
    const activeUser = userRef.current;
    if (!activeUser || !supabaseMod.isSupabaseConfigured || !supabaseMod.supabase) return;
    const startGen = sessionGenerationRef.current;
    Promise.resolve(
      supabaseMod.supabase
        .from('trading_accounts')
        .upsert(accountToDbRecord(account, activeUser.id), { onConflict: 'id' })
    )
      .then((res: any) => {
        if (sessionGenerationRef.current !== startGen) return;
        if (!res?.error) return;
        if (!retriedWithScope && isRlsPolicyViolationError(res.error)) {
          const alreadyMappedId = remappedAccountIdMapRef.current[account.id];
          if (alreadyMappedId && alreadyMappedId !== account.id) {
            const existingMapped = rawAccountsRef.current.find((a) => a.id === alreadyMappedId);
            if (existingMapped) {
              syncAccountToCloud(existingMapped, true);
              return;
            }
          }
          const remapped = applyAccountScopeRemap(
            activeUser.id,
            new Set<string>(),
            new Set<string>([account.id]),
            true
          );
          const nextAccId = remapped.idMap[account.id];
          const nextAcc = nextAccId ? remapped.accounts.find((a) => a.id === nextAccId) : undefined;
          if (nextAcc) {
            syncAccountToCloud(nextAcc, true);
            return;
          }
          // Fallback if state shifted concurrently: mint a guaranteed-unique user-scoped ID directly
          const fallbackId = buildUniqueFallbackAccountId(account.id, activeUser.id);
          const fallbackAcc: TradingAccount = {
            ...account,
            id: fallbackId,
            transactions: Array.isArray(account.transactions)
              ? account.transactions.map((tx) => ({ ...tx, accountId: fallbackId }))
              : [],
          };
          remappedAccountIdMapRef.current = {
            ...remappedAccountIdMapRef.current,
            [account.id]: fallbackId,
          };
          const hasOriginal = rawAccountsRef.current.some((a) => a.id === account.id);
          if (hasOriginal) {
            commitAccounts(rawAccountsRef.current.map((a) => (a.id === account.id ? fallbackAcc : a)));
          } else if (!rawAccountsRef.current.some((a) => a.id === fallbackId)) {
            commitAccounts([...rawAccountsRef.current, fallbackAcc]);
          }
          if (activeAccountIdRef.current === account.id) {
            activeAccountIdRef.current = fallbackId;
            setActiveAccountId(fallbackId);
          }
          syncAccountToCloud(fallbackAcc, true);
          return;
        }
        reportCloudSyncError('Error syncing account to Supabase', res.error);
      })
      .catch((err) => reportCloudSyncError('Error syncing account to Supabase', err));
  };

  const setAccountEquity = (val: number) => {
    const now = Date.now();
    let updatedTarget: TradingAccount | null = null;
    const next = rawAccountsRef.current.map((acc) => {
      if (acc.id !== activeAccountIdRef.current) return acc;
      updatedTarget = {
        ...acc,
        initialBalance: val,
        updatedAt: now,
      };
      return updatedTarget;
    });
    commitAccounts(next);
    if (updatedTarget) syncAccountToCloud(updatedTarget);
  };

  const [defaultRiskPercent, setDefaultRiskPercentState] = useState<number>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY_RISK);
      if (stored) return Number(stored) || 1.0;
    } catch {}
    return 1.0;
  });

  // UI state
  type AppTab =
    | 'dashboard'
    | 'charts'
    | 'screener'
    | 'scout'
    | 'analytics'
    | 'journal'
    | 'backtest'
    | 'risk_rules'
    | 'news_ai'
    | 'settings'
    | 'login'
    | 'privacy'
    | 'terms'
    | 'refund'
    | 'cookies'
    | 'legal'
    | 'unsubscribe';

  const APP_BASE_PATH = (() => {
    const raw = (import.meta.env.BASE_URL || '/').trim();
    if (!raw || raw === '/') return '/';
    const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
    return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
  })();

  const withBasePath = (subPath: string): string => {
    const clean = subPath.replace(/^\/+/, '');
    return APP_BASE_PATH === '/' ? `/${clean}` : `${APP_BASE_PATH}${clean}`;
  };

  const stripBasePath = (pathname: string): string => {
    if (APP_BASE_PATH !== '/') {
      const trimmedBase = APP_BASE_PATH.slice(0, -1);
      if (pathname === trimmedBase || pathname === APP_BASE_PATH) return '/';
      if (pathname.startsWith(APP_BASE_PATH)) {
        return `/${pathname.slice(APP_BASE_PATH.length)}`;
      }
    }
    return pathname || '/';
  };

  const TAB_PATH_MAP: Partial<Record<AppTab, string>> = {
    screener: '/screener',
    scout: '/scout',
    login: '/login',
    privacy: '/privacy',
    terms: '/terms',
    refund: '/refund-policy',
    cookies: '/cookies',
    legal: '/legal',
    unsubscribe: '/unsubscribe',
  };

  const PUBLIC_AUTH_EXEMPT_TABS: readonly AppTab[] = [
    'login',
    'privacy',
    'terms',
    'refund',
    'cookies',
    'legal',
    'unsubscribe',
  ];

  const resolveTabFromLocation = (): AppTab | null => {
    if (typeof window === 'undefined') return null;
    const p = stripBasePath(window.location.pathname);
    const h = window.location.hash;
    if (p === '/screener' || h === '#/screener') return 'screener';
    if (p === '/login' || h === '#/login') return 'login';
    if (p === '/privacy' || h === '#/privacy') return 'privacy';
    if (p === '/terms' || h === '#/terms') return 'terms';
    if (p === '/refund-policy' || p === '/refund' || h === '#/refund') return 'refund';
    if (p === '/cookies' || h === '#/cookies') return 'cookies';
    if (p === '/legal' || h === '#/legal') return 'legal';
    if (p === '/unsubscribe' || h === '#/unsubscribe') return 'unsubscribe';
    return null;
  };

  const [isAuthChecking, setIsAuthChecking] = useState<boolean>(true);
  const [requestedSettingsTab, setRequestedSettingsTab] = useState<string | null>(null);

  const [activeTab, setActiveTabState] = useState<AppTab>(() => {
    const loc = resolveTabFromLocation();
    if (loc && (['login', 'privacy', 'terms', 'refund', 'cookies', 'legal', 'unsubscribe'] as readonly string[]).includes(loc)) {
      return loc;
    }
    return 'login';
  });
  const activeTabRef = useRef<AppTab>(activeTab);
  activeTabRef.current = activeTab;

  const setActiveTab = useCallback((tab: AppTab) => {
    const nextTab = !userRef.current && !PUBLIC_AUTH_EXEMPT_TABS.includes(tab) ? 'login' : tab;
    activeTabRef.current = nextTab;
    setActiveTabState(nextTab);
    if (typeof window !== 'undefined') {
      try {
        const currentPath = window.location.pathname;
        const targetPath = withBasePath(TAB_PATH_MAP[nextTab] || '/');
        if (currentPath !== targetPath) {
          window.history.pushState({ tab: nextTab }, '', targetPath);
        }
      } catch {
        // Ignore history pushState restrictions in non-browser environments
      }
    }
  }, []);

  const openSettingsSection = useCallback((tab: string) => {
    setRequestedSettingsTab(tab);
    setIsSettingsModalOpen(false);
    setActiveTab('settings');
  }, [setActiveTab]);

  const clearRequestedSettingsTab = useCallback(() => {
    setRequestedSettingsTab(null);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const matched = resolveTabFromLocation();
      if (matched) {
        const guarded = !userRef.current && !PUBLIC_AUTH_EXEMPT_TABS.includes(matched) ? 'login' : matched;
        activeTabRef.current = guarded;
        setActiveTabState(guarded);
      } else {
        const fallback: AppTab = userRef.current ? 'dashboard' : 'login';
        activeTabRef.current = fallback;
        setActiveTabState(fallback);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);
  const [selectedPair, setSelectedPair] = useState<Pair>('EUR/USD');
  const [scoutChartFocus, setScoutChartFocus] = useState<ScoutChartFocus | null>(null);
  const [pendingScoutAlertId, setPendingScoutAlertId] = useState<string | null>(null);
  const [pendingJournalScope, setPendingJournalScope] = useState<
    'ALL' | 'LIVE' | 'BACKTEST' | 'RESEARCH_LAB' | 'ACTIVE_ACCOUNT' | null
  >(null);
  const [pendingScoutTab, setPendingScoutTab] = useState<'RADAR' | 'JOURNAL' | null>(null);
  const [mt5Status, setMt5Status] = useState<Mt5StatusResponse | null>(null);
  const mt5StatusRef = useRef<Mt5StatusResponse | null>(null);
  mt5StatusRef.current = mt5Status;

  const openScoutJournal = useCallback(() => {
    setPendingScoutTab('JOURNAL');
    setActiveTab('scout');
  }, [setActiveTab]);

  const clearPendingScoutTab = useCallback(() => {
    setPendingScoutTab(null);
  }, []);

  const openScoutChartFocus = useCallback(
    (focus: ScoutChartFocus) => {
      setSelectedPair(focus.pair);
      setScoutChartFocus(focus);
      setActiveTab('charts');
    },
    [setActiveTab]
  );

  const clearScoutChartFocus = useCallback(() => {
    setScoutChartFocus(null);
  }, []);

  const openScoutAlert = useCallback(
    (alertId: string) => {
      setPendingScoutAlertId(alertId);
      setActiveTab('scout');
    },
    [setActiveTab]
  );

  const openJournalWithScope = useCallback(
    (scope: 'ALL' | 'LIVE' | 'BACKTEST' | 'RESEARCH_LAB' | 'ACTIVE_ACCOUNT') => {
      setPendingJournalScope(scope);
      setActiveTab('journal');
    },
    [setActiveTab]
  );

  const clearPendingJournalScope = useCallback(() => {
    setPendingJournalScope(null);
  }, []);

  const clearPendingScoutAlertId = useCallback(() => {
    setPendingScoutAlertId(null);
  }, []);

  const [isTradeModalOpen, setIsTradeModalOpen] = useState(false);
  const [isAddPairModalOpen, setIsAddPairModalOpen] = useState(false);
  const [editingTrade, setEditingTrade] = useState<Trade | null>(null);
  const [tradeModalPrefill, setTradeModalPrefill] = useState<Partial<Trade> | null>(null);
  const [activeScreenshotModal, setActiveScreenshotModal] = useState<{ isOpen: boolean; screenshot: TradeScreenshot | null }>({
    isOpen: false,
    screenshot: null,
  });

  // Available & Custom Pairs
  const [availablePairs, setAvailablePairs] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY_PAIRS);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const set = new Set([...DEFAULT_PAIRS, ...parsed]);
          return Array.from(set);
        }
      }
    } catch {}
    return DEFAULT_PAIRS;
  });

  const addCustomPair = (rawPair: string): boolean => {
    const trimmed = rawPair.trim().toUpperCase();
    if (!trimmed) return false;
    let formatted = trimmed;
    if (!formatted.includes('/') && formatted.length === 6) {
      formatted = `${formatted.slice(0, 3)}/${formatted.slice(3)}`;
    }
    if (availablePairs.includes(formatted)) return false;
    const updated = [...availablePairs, formatted];
    setAvailablePairs(updated);
    const now = Date.now();
    try {
      localStorage.setItem(STORAGE_KEY_PAIRS, JSON.stringify(updated));
    } catch {}
    const saveAppState = getDbOptionalFn<typeof dbMod.saveAppStateToIDB>('saveAppStateToIDB');
    if (saveAppState) {
      void saveAppState(APP_STATE_KEYS.PAIRS, updated, now);
    }
    return true;
  };

  const removeCustomPair = (pairToRemove: string) => {
    if (DEFAULT_PAIRS.includes(pairToRemove)) return;
    const updated = availablePairs.filter((p) => p !== pairToRemove);
    setAvailablePairs(updated);
    const now = Date.now();
    try {
      localStorage.setItem(STORAGE_KEY_PAIRS, JSON.stringify(updated));
    } catch {}
    const saveAppState = getDbOptionalFn<typeof dbMod.saveAppStateToIDB>('saveAppStateToIDB');
    if (saveAppState) {
      void saveAppState(APP_STATE_KEYS.PAIRS, updated, now);
    }
    if (selectedPair === pairToRemove) {
      setSelectedPair('EUR/USD');
    }
  };

  const openAddPairModal = () => setIsAddPairModalOpen(true);
  const closeAddPairModal = () => setIsAddPairModalOpen(false);

  // Multi-Account Operations (Main Dashboard strictly supports Live, Prop Firm, and Demo accounts)
  const switchAccount = (id: string) => {
    const resolvedId = resolveAccountId(id);
    const target = rawAccountsRef.current.find((a) => a.id === resolvedId);
    if (!target) return;
    if (isScoutTestDemoAccount(target)) {
      // Keep the main Dashboard sandboxed from Scout Lab; route user into Scout → Scout Lab instead.
      setPendingScoutTab('JOURNAL');
      setActiveTab('scout');
      return;
    }
    activeAccountIdRef.current = resolvedId;
    setActiveAccountId(resolvedId);
  };

  const createAccount = (data: Omit<TradingAccount, 'id' | 'createdAt' | 'updatedAt' | 'transactions'>): TradingAccount => {
    const now = Date.now();
    const rawId = `acc-${now.toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
    const activeUser = userRef.current;
    const scopedId = activeUser?.id ? buildUserScopedAccountId(rawId, activeUser.id) : rawId;
    const newAccount: TradingAccount = {
      ...data,
      id: scopedId,
      transactions: [],
      createdAt: now,
      updatedAt: now,
    };
    const nextAccounts = [...rawAccountsRef.current, newAccount];
    commitAccounts(nextAccounts);
    activeAccountIdRef.current = newAccount.id;
    setActiveAccountId(newAccount.id);
    syncAccountToCloud(newAccount);
    return newAccount;
  };

  const updateAccount = (id: string, updates: Partial<TradingAccount>) => {
    const targetId = resolveAccountId(id);
    const now = Date.now();
    let updatedTarget: TradingAccount | null = null;
    const nextAccounts = rawAccountsRef.current.map((a) => {
      if (a.id !== targetId) return a;
      const baseUpdated: TradingAccount = { ...a, ...updates, id: targetId, updatedAt: now };

      if (updates.currentBalance !== undefined && Number.isFinite(updates.currentBalance)) {
        const derivedBeforeAdj = getAccountCurrentBalance(baseUpdated, tradesRef.current);
        const delta = Math.round((updates.currentBalance - derivedBeforeAdj) * 100) / 100;
        if (Math.abs(delta) > 0) {
          const adjTx: AccountTransaction = {
            id: `tx-adj-${now.toString(36)}-${Math.random().toString(36).substring(2, 6)}`,
            accountId: targetId,
            type: 'ADJUSTMENT',
            amount: delta,
            note: 'manual adjustment',
            timestamp: now,
          };
          baseUpdated.transactions = [adjTx, ...(baseUpdated.transactions || [])];
        }
        baseUpdated.currentBalance = getAccountCurrentBalance(baseUpdated, tradesRef.current);
      } else {
        baseUpdated.currentBalance = getAccountCurrentBalance(baseUpdated, tradesRef.current);
      }

      updatedTarget = baseUpdated;
      return baseUpdated;
    });
    commitAccounts(nextAccounts);
    if (updatedTarget) syncAccountToCloud(updatedTarget);
  };

  const deleteAccount = (id: string) => {
    const targetId = resolveAccountId(id);
    if (rawAccountsRef.current.length <= 1) return; // Keep at least one account
    const now = Date.now();
    const remaining = rawAccountsRef.current.filter((a) => a.id !== targetId);
    commitAccounts(remaining);
    if (activeAccountIdRef.current === targetId) {
      const nextPrimary = remaining.find((a) => !isScoutTestDemoAccount(a)) || remaining[0];
      activeAccountIdRef.current = nextPrimary.id;
      setActiveAccountId(nextPrimary.id);
    }
    persistTombstones({
      ...tombstonesRef.current,
      accounts: { ...tombstonesRef.current.accounts, [targetId]: now },
    });
    const delAccFn = getDbOptionalFn<typeof dbMod.deleteAccountFromIDB>('deleteAccountFromIDB');
    if (delAccFn) void delAccFn(targetId);

    const activeUser = userRef.current;
    if (activeUser && supabaseMod.isSupabaseConfigured && supabaseMod.supabase) {
      Promise.resolve(
        supabaseMod.supabase
          .from('trading_accounts')
          .delete()
          .eq('id', targetId)
          .eq('user_id', activeUser.id)
      ).catch(() => {});
    }
  };

  const depositCash = (amount: number, note?: string): CashFlowResult => {
    if (!Number.isFinite(amount) || amount <= 0) {
      return { success: false, error: 'Deposit amount must be a finite number greater than 0.' };
    }
    const targetAcc = rawAccountsRef.current.find((a) => a.id === activeAccountIdRef.current);
    if (!targetAcc) {
      return { success: false, error: 'Active account not found.' };
    }

    const now = Date.now();
    const tx: AccountTransaction = {
      id: `tx-dep-${now.toString(36)}-${Math.random().toString(36).substring(2, 6)}`,
      accountId: targetAcc.id,
      type: 'DEPOSIT',
      amount,
      note: note || 'Cash Deposit',
      timestamp: now,
    };

    const nextAccounts = rawAccountsRef.current.map((acc) => {
      if (acc.id !== targetAcc.id) return acc;
      const updatedAcc: TradingAccount = {
        ...acc,
        transactions: [tx, ...(acc.transactions || [])],
        updatedAt: now,
      };
      updatedAcc.currentBalance = getAccountCurrentBalance(updatedAcc, tradesRef.current);
      return updatedAcc;
    });

    commitAccounts(nextAccounts);
    const updatedAcc = nextAccounts.find((a) => a.id === targetAcc.id)!;
    syncAccountToCloud(updatedAcc);
    return { success: true, balance: updatedAcc.currentBalance, transaction: tx };
  };

  const withdrawCash = (amount: number, note?: string): CashFlowResult => {
    if (!Number.isFinite(amount) || amount <= 0) {
      return { success: false, error: 'Withdrawal amount must be a finite number greater than 0.' };
    }
    const targetAcc = rawAccountsRef.current.find((a) => a.id === activeAccountIdRef.current);
    if (!targetAcc) {
      return { success: false, error: 'Active account not found.' };
    }

    const derivedBalance = getAccountCurrentBalance(targetAcc, tradesRef.current);
    if (amount > derivedBalance) {
      return {
        success: false,
        error: `Insufficient funds: cannot withdraw $${amount.toLocaleString()} from derived balance of $${derivedBalance.toLocaleString()}.`,
      };
    }

    const now = Date.now();
    const tx: AccountTransaction = {
      id: `tx-wd-${now.toString(36)}-${Math.random().toString(36).substring(2, 6)}`,
      accountId: targetAcc.id,
      type: 'WITHDRAWAL',
      amount,
      note: note || 'Cash Withdrawal',
      timestamp: now,
    };

    const nextAccounts = rawAccountsRef.current.map((acc) => {
      if (acc.id !== targetAcc.id) return acc;
      const updatedAcc: TradingAccount = {
        ...acc,
        transactions: [tx, ...(acc.transactions || [])],
        updatedAt: now,
      };
      updatedAcc.currentBalance = getAccountCurrentBalance(updatedAcc, tradesRef.current);
      return updatedAcc;
    });

    commitAccounts(nextAccounts);
    const updatedAcc = nextAccounts.find((a) => a.id === targetAcc.id)!;
    syncAccountToCloud(updatedAcc);
    return { success: true, balance: updatedAcc.currentBalance, transaction: tx };
  };

  const syncStrategyToCloud = (strategy: CustomStrategy & { updatedAt?: number }) => {
    const activeUser = userRef.current;
    if (!activeUser || !supabaseMod.isSupabaseConfigured || !supabaseMod.supabase) return;
    Promise.resolve(
      supabaseMod.supabase
        .from('user_strategies')
        .upsert(strategyToDbRecord(strategy, activeUser.id), { onConflict: 'user_id,id' })
    )
      .then((res: any) => {
        if (res?.error) reportCloudSyncError('Error syncing strategy to Supabase', res.error);
      })
      .catch((err) => reportCloudSyncError('Error syncing strategy to Supabase', err));
  };

  // Strategy Operations
  const createStrategy = (stratData: Omit<CustomStrategy, 'id' | 'createdAt'>): CustomStrategy => {
    const now = Date.now();
    const newStrategy: CustomStrategy & { updatedAt?: number } = {
      ...stratData,
      id: `strat-${now.toString(36)}-${Math.random().toString(36).substring(2, 6)}`,
      createdAt: now,
      updatedAt: now,
    };
    const next = [...strategiesRef.current, newStrategy];
    strategiesRef.current = next;
    setStrategies(next);
    setActiveStrategyId(newStrategy.id);
    void saveStrategyToIDB(newStrategy);
    syncStrategyToCloud(newStrategy);
    return newStrategy;
  };

  const updateStrategy = (id: string, updates: Partial<CustomStrategy>) => {
    const now = Date.now();
    let updatedTarget: (CustomStrategy & { updatedAt?: number }) | null = null;
    const next = strategiesRef.current.map((s) => {
      if (s.id !== id) return s;
      updatedTarget = { ...s, ...updates, updatedAt: now } as CustomStrategy & { updatedAt?: number };
      return updatedTarget;
    });
    strategiesRef.current = next;
    setStrategies(next);
    if (updatedTarget) {
      void saveStrategyToIDB(updatedTarget);
      syncStrategyToCloud(updatedTarget);
    }
  };

  const deleteStrategy = (id: string) => {
    if (strategiesRef.current.length <= 1) return;
    const now = Date.now();
    const remaining = strategiesRef.current.filter((s) => s.id !== id);
    strategiesRef.current = remaining;
    setStrategies(remaining);
    if (activeStrategyIdRef.current === id) {
      activeStrategyIdRef.current = remaining[0].id;
      setActiveStrategyId(remaining[0].id);
    }
    persistTombstones({
      ...tombstonesRef.current,
      strategies: { ...tombstonesRef.current.strategies, [id]: now },
    });
    const delStratFn = getDbOptionalFn<typeof dbMod.deleteStrategyFromIDB>('deleteStrategyFromIDB');
    if (delStratFn) void delStratFn(id);

    const activeUser = userRef.current;
    if (activeUser && supabaseMod.isSupabaseConfigured && supabaseMod.supabase) {
      Promise.resolve(
        supabaseMod.supabase
          .from('user_strategies')
          .delete()
          .eq('id', id)
          .eq('user_id', activeUser.id)
      ).catch(() => {});
    }
  };

  // Update Settings
  const settingsUpdatedAtRef = useRef<number>((() => {
    try {
      const ts = Number(localStorage.getItem(STORAGE_KEY_SETTINGS_UPDATED_AT) || '0');
      if (Number.isFinite(ts) && ts > 0) return ts;
      if (localStorage.getItem(STORAGE_KEY_SETTINGS)) return 1;
      return 0;
    } catch {
      return 0;
    }
  })());

  // Supabase Auth & Cloud Sync State
  const [user, setUser] = useState<any | null>(null);
  const userRef = useRef<any | null>(user);
  userRef.current = user;
  const sessionGenerationRef = useRef<number>(0);
  const resetUserSessionStateRef = useRef<
    (options?: { clearLastAuthUser?: boolean; nextUserId?: string | null }) => void
  >(() => {});
  const [userProfile, setUserProfile] = useState<any | null>(null);
  const [isCloudSyncing, setIsCloudSyncing] = useState<boolean>(false);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(false);
  const [authErrorMessage, setAuthErrorMessage] = useState<string | null>(null);
  const clearPasswordRecovery = () => setIsPasswordRecovery(false);
  const clearAuthErrorMessage = () => setAuthErrorMessage(null);

  // Vault metadata & migration state
  const [cloudSecretsMetadata, setCloudSecretsMetadata] = useState<Partial<Record<CloudSecretKind, CloudSecretMetadata>>>({});
  const [localTestStatusMap, setLocalTestStatusMap] = useState<
    Partial<Record<CloudSecretKind, { status: 'PASSED' | 'FAILED'; message: string; testedAt: string }>>
  >({});
  const [localVaultRev, setLocalVaultRev] = useState<number>(0);
  const [migrationNotice, setMigrationNotice] = useState<string | null>(() => {
    if (initialLegacyRef.current?.hasAnyLegacySecrets && !isSupabaseConfigured) {
      return 'Legacy plaintext API keys in browser storage were moved into session memory. Open Settings → Integrations & Secrets to save them encrypted with a passphrase if needed.';
    }
    return null;
  });

  const dismissMigrationNotice = () => setMigrationNotice(null);

  const [serverVaultAvailable, setServerVaultAvailable] = useState<boolean>(false);
  const serverVaultAvailableRef = useRef<boolean>(false);
  const healthzPromiseRef = useRef<Promise<void>>(Promise.resolve());
  const cloudFallbackVaultRef = useRef<{
    userId: string;
    envelope: EncryptedUserVaultEnvelope;
    metadata?: UserVaultNonSecretMetadata;
  } | null>(null);

  const resolveProviderSecretsIntoSettings = (baseSettings: UserSettings, bundle: LocalSecretsBundle): UserSettings => {
    const aiProv = String(baseSettings.aiConfig?.provider || 'GEMINI').trim().toUpperCase();
    const resolvedAiKey =
      bundle.aiApiKeysByProvider !== undefined
        ? bundle.aiApiKeysByProvider[aiProv] || ''
        : bundle.aiApiKey || '';
    const resolvedAiBackupKey =
      bundle.aiBackupApiKeysByProvider !== undefined
        ? bundle.aiBackupApiKeysByProvider[aiProv] || ''
        : bundle.aiBackupApiKey || '';

    const marketProv = String(baseSettings.marketDataConfig?.provider || 'NONE').trim().toUpperCase();
    const resolvedMarketKey =
      marketProv === 'NONE'
        ? ''
        : bundle.marketApiKeysByProvider !== undefined
          ? bundle.marketApiKeysByProvider[marketProv] || ''
          : bundle.marketApiKey || '';
    const resolvedMarketBackupKey =
      marketProv === 'NONE'
        ? ''
        : bundle.marketBackupApiKeysByProvider !== undefined
          ? bundle.marketBackupApiKeysByProvider[marketProv] || ''
          : bundle.marketBackupApiKey || '';

    return {
      ...baseSettings,
      aiConfig: {
        ...baseSettings.aiConfig,
        apiKey: baseSettings.aiConfig.apiKey || resolvedAiKey,
        backupApiKey: baseSettings.aiConfig.backupApiKey || resolvedAiBackupKey,
      },
      marketDataConfig: baseSettings.marketDataConfig
        ? {
            ...baseSettings.marketDataConfig,
            apiKey: baseSettings.marketDataConfig.apiKey || resolvedMarketKey,
            backupApiKey: baseSettings.marketDataConfig.backupApiKey || resolvedMarketBackupKey,
          }
        : DEFAULT_USER_SETTINGS.marketDataConfig,
      calendarConfig: baseSettings.calendarConfig
        ? {
            ...baseSettings.calendarConfig,
            apiKey: baseSettings.calendarConfig.apiKey || bundle.calendarApiKey || '',
          }
        : DEFAULT_USER_SETTINGS.calendarConfig,
      webhookConfig: baseSettings.webhookConfig
        ? {
            ...baseSettings.webhookConfig,
            secretToken: baseSettings.webhookConfig.secretToken || bundle.webhookSecretToken || '',
          }
        : DEFAULT_USER_SETTINGS.webhookConfig,
      supabaseOverride: baseSettings.supabaseOverride
        ? {
            ...baseSettings.supabaseOverride,
            anonKey: baseSettings.supabaseOverride.anonKey || bundle.supabaseAnonKey || '',
          }
        : DEFAULT_USER_SETTINGS.supabaseOverride,
    };
  };

  // Automatically restore device-persisted API keys across refreshes, updates, and logouts
  useEffect(() => {
    let cancelled = false;
    void hydrateDeviceSecrets().then((bundle) => {
      if (cancelled || !bundle) return;
      if (!hasAnySecretInBundle(bundle)) return;
      setLocalVaultRev((r) => r + 1);
      const hydrated = resolveProviderSecretsIntoSettings(settingsRef.current, bundle);
      settingsRef.current = hydrated;
      setSettings(hydrated);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setServerVaultEnabled(false);
    let cancelled = false;
    if (typeof fetch !== 'function') {
      healthzPromiseRef.current = Promise.resolve();
      registerServerVaultProbe(null);
      return;
    }
    const p = Promise.resolve(fetch(resolveBackendApiUrl('/api/healthz')))
      .then(async (res) => {
        if (!res) return { serverVaultEnabled: false };
        if (!res.ok) {
          if (res.status === 404 || res.status === 501) {
            return { serverVaultEnabled: false };
          }
          return null;
        }
        return res.json().catch(() => null);
      })
      .then((data) => {
        if (cancelled || !data || typeof data.serverVaultEnabled !== 'boolean') return;
        const prevVault = serverVaultAvailableRef.current;
        serverVaultAvailableRef.current = data.serverVaultEnabled;
        setServerVaultAvailable(data.serverVaultEnabled);
        setServerVaultEnabled(data.serverVaultEnabled);
        if (prevVault && !data.serverVaultEnabled && userRef.current) {
          void refreshCalendar(settingsRef.current);
        }
      })
      .catch(() => {
        if (cancelled) return;
        serverVaultAvailableRef.current = false;
        setServerVaultAvailable(false);
        setServerVaultEnabled(false);
      });
    healthzPromiseRef.current = p;
    registerServerVaultProbe(p);
    return () => {
      cancelled = true;
    };
  }, []);

  const isCloudVaultMode = Boolean(user && isSupabaseConfigured && supabase && serverVaultAvailable);

  const clearCloudSyncError = () => setCloudSyncError(null);
  const sanitizeClientErrorText = (raw: any): string =>
    String(raw || 'Unknown error')
      .replace(/\bAIza[0-9A-Za-z\-_]{8,}\b/g, '[REDACTED_KEY]')
      .replace(/\bsk-(?:ant-|proj-|live-|test-)?[0-9A-Za-z\-_]{8,}\b/gi, '[REDACTED_KEY]')
      .replace(/\bgsk_[0-9A-Za-z\-_]{8,}\b/g, '[REDACTED_KEY]')
      .replace(/\bxai-[0-9A-Za-z\-_]{8,}\b/gi, '[REDACTED_KEY]')
      .replace(/\bnvapi-[0-9A-Za-z\-_]{8,}\b/gi, '[REDACTED_KEY]')
      .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_JWT]')
      .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._\-+/=]{6,}/gi, '$1 [REDACTED]');

  const reportCloudSyncError = (contextMsg: string, err: any) => {
    const rawDetail = err?.message || (typeof err === 'string' ? err : 'Unknown cloud sync error');
    const detail = sanitizeClientErrorText(rawDetail);
    const fullMsg = `${contextMsg}: ${detail}`;
    console.error(fullMsg);
    setCloudSyncError(fullMsg);
  };

  const isMissingPreferencesMetaColumnError = (err: any): boolean => {
    const code = String(err?.code || '');
    const msg = String(err?.message || '').toLowerCase();
    return (
      msg.includes('preferences_meta') &&
      (code === 'PGRST204' || code === '42703' || msg.includes('schema cache') || msg.includes('column'))
    );
  };

  const upsertUserSettingsResilient = async (client: any, record: Record<string, any>) => {
    let payloadToSend = record;
    const fallbackState = cloudFallbackVaultRef.current;
    if (
      fallbackState &&
      fallbackState.userId === record.user_id &&
      record.preferences_meta &&
      typeof record.preferences_meta === 'object'
    ) {
      payloadToSend = {
        ...record,
        preferences_meta: {
          ...record.preferences_meta,
          encryptedVault: fallbackState.envelope,
          ...(fallbackState.metadata ? { encryptedVaultMeta: fallbackState.metadata } : {}),
        },
      };
    }

    const firstRes = await client.from('user_settings').upsert(payloadToSend, { onConflict: 'user_id' });
    if (firstRes?.error && 'preferences_meta' in payloadToSend && isMissingPreferencesMetaColumnError(firstRes.error)) {
      const { preferences_meta: _omit, ...legacyRecord } = payloadToSend;
      console.warn(
        '[ODIN Cloud Sync] user_settings.preferences_meta is not yet migrated in Supabase; synced core settings without it. Run supabase/migrations/20261218_persistence_hardening.sql to sync extended preferences.'
      );
      return client.from('user_settings').upsert(legacyRecord, { onConflict: 'user_id' });
    }
    return firstRes;
  };

  const updateSettings = (updates: Partial<UserSettings>) => {
    const now = Date.now();
    const activeUser = userRef.current;
    const prevSettings = settingsRef.current;
    const merged: UserSettings = { ...prevSettings, ...updates };

    if (typeof updates.keepMeLoggedIn === 'boolean') {
      writeKeepMeLoggedInPreference(updates.keepMeLoggedIn);
    }

    // Keep volatile local vault in sync when NOT in Server Vault mode
    if (!activeUser || !supabaseMod.isSupabaseConfigured || !serverVaultAvailableRef.current) {
      const curLocal = getLocalSecrets();
      const memPatch: Partial<LocalSecretsBundle> = {};

      if (updates.aiConfig !== undefined) {
        const nextAiProv = String(merged.aiConfig?.provider || 'GEMINI').trim().toUpperCase();
        const nextAiMap = { ...(curLocal.aiApiKeysByProvider || {}) };
        if (Object.keys(nextAiMap).length === 0 && curLocal.aiApiKey?.trim()) {
          const prevProv = String(prevSettings.aiConfig?.provider || 'GEMINI').trim().toUpperCase();
          nextAiMap[prevProv] = curLocal.aiApiKey.trim();
        }
        const explicitKey = typeof updates.aiConfig.apiKey === 'string' ? updates.aiConfig.apiKey.trim() : '';
        if (explicitKey) {
          nextAiMap[nextAiProv] = explicitKey;
        }
        const resolvedAiKey = explicitKey || nextAiMap[nextAiProv] || '';
        memPatch.aiApiKey = resolvedAiKey;
        memPatch.aiApiKeysByProvider = nextAiMap;

        const nextAiBackupMap = { ...(curLocal.aiBackupApiKeysByProvider || {}) };
        const explicitBackupKey =
          typeof updates.aiConfig.backupApiKey === 'string' ? updates.aiConfig.backupApiKey.trim() : '';
        if (explicitBackupKey) {
          nextAiBackupMap[nextAiProv] = explicitBackupKey;
        }
        const resolvedAiBackupKey = explicitBackupKey || nextAiBackupMap[nextAiProv] || '';
        memPatch.aiBackupApiKey = resolvedAiBackupKey;
        memPatch.aiBackupApiKeysByProvider = nextAiBackupMap;
      }

      if (updates.marketDataConfig !== undefined) {
        const nextMarketProv = String(merged.marketDataConfig?.provider || 'NONE').trim().toUpperCase();
        const nextMarketMap = { ...(curLocal.marketApiKeysByProvider || {}) };
        if (Object.keys(nextMarketMap).length === 0 && curLocal.marketApiKey?.trim()) {
          const prevMProv = String(prevSettings.marketDataConfig?.provider || 'NONE').trim().toUpperCase();
          if (prevMProv !== 'NONE') {
            nextMarketMap[prevMProv] = curLocal.marketApiKey.trim();
          }
        }
        const explicitMarketKey =
          typeof updates.marketDataConfig.apiKey === 'string' ? updates.marketDataConfig.apiKey.trim() : '';
        if (explicitMarketKey && nextMarketProv !== 'NONE') {
          nextMarketMap[nextMarketProv] = explicitMarketKey;
        }
        const resolvedMarketKey =
          nextMarketProv === 'NONE' ? '' : explicitMarketKey || nextMarketMap[nextMarketProv] || '';
        memPatch.marketApiKey = resolvedMarketKey;
        memPatch.marketApiKeysByProvider = nextMarketMap;

        const nextMarketBackupMap = { ...(curLocal.marketBackupApiKeysByProvider || {}) };
        const explicitMarketBackupKey =
          typeof updates.marketDataConfig.backupApiKey === 'string'
            ? updates.marketDataConfig.backupApiKey.trim()
            : '';
        if (explicitMarketBackupKey && nextMarketProv !== 'NONE') {
          nextMarketBackupMap[nextMarketProv] = explicitMarketBackupKey;
        }
        const resolvedMarketBackupKey =
          nextMarketProv === 'NONE'
            ? ''
            : explicitMarketBackupKey || nextMarketBackupMap[nextMarketProv] || '';
        memPatch.marketBackupApiKey = resolvedMarketBackupKey;
        memPatch.marketBackupApiKeysByProvider = nextMarketBackupMap;
      }

      if (updates.calendarConfig !== undefined) {
        memPatch.calendarApiKey = merged.calendarConfig?.apiKey || '';
      }
      if (updates.webhookConfig !== undefined) {
        memPatch.webhookSecretToken = merged.webhookConfig?.secretToken || '';
      }
      if (updates.supabaseOverride !== undefined) {
        memPatch.supabaseAnonKey = merged.supabaseOverride?.anonKey || '';
      }

      const nextMem = setLocalSecretsInMemory(memPatch);
      setLocalVaultRev((r) => r + 1);
      const activeAiProv = String(merged.aiConfig?.provider || 'GEMINI').trim().toUpperCase();
      const activeAiKey =
        nextMem.aiApiKeysByProvider !== undefined
          ? nextMem.aiApiKeysByProvider[activeAiProv] || ''
          : nextMem.aiApiKey || '';
      const activeAiBackupKey =
        nextMem.aiBackupApiKeysByProvider !== undefined
          ? nextMem.aiBackupApiKeysByProvider[activeAiProv] || ''
          : nextMem.aiBackupApiKey || '';
      merged.aiConfig = { ...merged.aiConfig, apiKey: activeAiKey, backupApiKey: activeAiBackupKey };

      if (merged.marketDataConfig) {
        const activeMProv = String(merged.marketDataConfig.provider || 'NONE').trim().toUpperCase();
        const activeMKey =
          activeMProv === 'NONE'
            ? ''
            : nextMem.marketApiKeysByProvider !== undefined
              ? nextMem.marketApiKeysByProvider[activeMProv] || ''
              : nextMem.marketApiKey || '';
        const activeMBackupKey =
          activeMProv === 'NONE'
            ? ''
            : nextMem.marketBackupApiKeysByProvider !== undefined
              ? nextMem.marketBackupApiKeysByProvider[activeMProv] || ''
              : nextMem.marketBackupApiKey || '';
        merged.marketDataConfig = {
          ...merged.marketDataConfig,
          apiKey: activeMKey,
          backupApiKey: activeMBackupKey,
        };
      }
      if (merged.calendarConfig) merged.calendarConfig = { ...merged.calendarConfig, apiKey: nextMem.calendarApiKey || '' };
      if (merged.webhookConfig) merged.webhookConfig = { ...merged.webhookConfig, secretToken: nextMem.webhookSecretToken || '' };
      if (merged.supabaseOverride) merged.supabaseOverride = { ...merged.supabaseOverride, anonKey: nextMem.supabaseAnonKey || '' };

      const hasNewSecretInput = Boolean(
        updates.aiConfig?.apiKey?.trim() ||
        updates.aiConfig?.backupApiKey?.trim() ||
        updates.marketDataConfig?.apiKey?.trim() ||
        updates.marketDataConfig?.backupApiKey?.trim() ||
        updates.calendarConfig?.apiKey?.trim() ||
        updates.webhookConfig?.secretToken?.trim() ||
        updates.supabaseOverride?.anonKey?.trim()
      );
      if (hasNewSecretInput) {
        void persistDeviceSecrets(nextMem);
        if (activeUser && supabaseMod.isSupabaseConfigured && supabaseMod.supabase) {
          void syncUserSecretsToCloudDb(supabaseMod.supabase, activeUser.id, nextMem, merged).then((res) => {
            if (res.fallbackEnvelope) {
              cloudFallbackVaultRef.current = {
                userId: activeUser.id,
                envelope: res.fallbackEnvelope,
                metadata: buildUserVaultKeyMetadata(nextMem, merged),
              };
            }
          });
        }
      }
    }

    settingsRef.current = merged;
    settingsUpdatedAtRef.current = now;
    setSettings(merged);

    // NEVER write plaintext secrets into localStorage odin_trading_settings_v1
    const storageSafeSettings = stripSecretsFromSettings(merged);
    try {
      localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(storageSafeSettings));
      localStorage.setItem(STORAGE_KEY_SETTINGS_UPDATED_AT, String(now));
    } catch {}
    const saveAppState = getDbOptionalFn<typeof dbMod.saveAppStateToIDB>('saveAppStateToIDB');
    if (saveAppState) {
      void saveAppState(APP_STATE_KEYS.SETTINGS, storageSafeSettings, now);
    }

    if (updates.defaultRiskPercent !== undefined) {
      setDefaultRiskPercentState(updates.defaultRiskPercent);
      try {
        localStorage.setItem(STORAGE_KEY_RISK, String(updates.defaultRiskPercent));
      } catch {}
      if (saveAppState) {
        void saveAppState(APP_STATE_KEYS.DEFAULT_RISK, updates.defaultRiskPercent, now);
      }
    }

    if (updates.calendarConfig !== undefined) {
      void refreshCalendar(merged);
    }

    if (updates.supabaseOverride !== undefined) {
      void getSupabaseOptionalFn<typeof supabaseMod.reinitializeSupabase>('reinitializeSupabase')?.(
        merged.supabaseOverride
      );
    }

    if (activeUser && supabaseMod.isSupabaseConfigured && supabaseMod.supabase) {
      Promise.resolve(
        upsertUserSettingsResilient(
          supabaseMod.supabase,
          settingsToDbRecord(storageSafeSettings, activeUser.id, now)
        )
      )
        .then((res: any) => {
          if (res?.error) {
            reportCloudSyncError('Error syncing settings to Supabase', res.error);
          }
        })
        .catch((err) => reportCloudSyncError('Error syncing settings to Supabase', err));
    }
  };

  const refreshSecretsMetadata = async () => {
    await healthzPromiseRef.current.catch(() => {});
    if (!userRef.current || !isSupabaseConfigured || !supabase || !serverVaultAvailableRef.current) return;
    try {
      const authHeaders = await getAuthHeadersAsync();
      if (!authHeaders.Authorization) return;
      const res = await fetch(resolveBackendApiUrl('/api/secrets'), { headers: authHeaders });
      const data = await res.json().catch(() => null);
      if (res.status === 501 || isMissingBackendResponse(res, data)) {
        serverVaultAvailableRef.current = false;
        setServerVaultAvailable(false);
        setServerVaultEnabled(false);
        return;
      }
      if (!res.ok) return;
      if (Array.isArray(data?.secrets)) {
        const nextMap: Partial<Record<CloudSecretKind, CloudSecretMetadata>> = {};
        for (const item of data.secrets) {
          if (item && item.kind) {
            nextMap[item.kind as CloudSecretKind] = item;
          }
        }
        setCloudSecretsMetadata(nextMap);

        // Sync non-secret mirror fields into settings without any plaintext keys
        const current = settingsRef.current;
        const patch: Partial<UserSettings> = {};
        if (nextMap.ai?.configured && nextMap.ai.meta) {
          patch.aiConfig = {
            provider: nextMap.ai.meta.provider || current.aiConfig.provider,
            apiKey: '',
            model: nextMap.ai.meta.model ?? current.aiConfig.model,
            baseUrl: nextMap.ai.meta.baseUrl ?? '',
          };
        }
        if (nextMap.marketdata?.configured && nextMap.marketdata.meta) {
          patch.marketDataConfig = {
            provider: nextMap.marketdata.meta.provider || 'NONE',
            apiKey: '',
            oandaAccountId: nextMap.marketdata.meta.accountId || '',
            oandaEnv: nextMap.marketdata.meta.oandaEnvironment === 'live' ? 'live' : 'practice',
          };
        }
        if (nextMap.calendar?.configured && nextMap.calendar.meta) {
          patch.calendarConfig = {
            providerName: nextMap.calendar.meta.provider || '',
            feedUrl: nextMap.calendar.meta.url || '',
            apiKey: '',
          };
        }
        if (nextMap.webhook?.configured && nextMap.webhook.meta) {
          patch.webhookConfig = {
            defaultWebhookUrl: nextMap.webhook.meta.defaultWebhookUrl || '',
            secretToken: '',
            retryCount: typeof nextMap.webhook.meta.retryCount === 'number' ? nextMap.webhook.meta.retryCount : 3,
            isEnabled: Boolean(nextMap.webhook.meta.isEnabled ?? true),
          };
        }
        if (nextMap.supabase_override?.configured && nextMap.supabase_override.meta) {
          patch.supabaseOverride = {
            url: nextMap.supabase_override.meta.url || '',
            anonKey: '',
          };
        }
        if (Object.keys(patch).length > 0) {
          const nextSettings = stripSecretsFromSettings({ ...current, ...patch });
          settingsRef.current = nextSettings;
          setSettings(nextSettings);
          try {
            localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(nextSettings));
          } catch {}
          if (patch.calendarConfig) {
            void refreshCalendar(nextSettings);
          }
        }
      }
    } catch {
      // ignore transient metadata refresh failures
    }
  };

  const migrateLegacyPlaintextToCloud = async () => {
    await healthzPromiseRef.current.catch(() => {});
    if (!serverVaultAvailableRef.current) return;
    const legacy = initialLegacyRef.current;
    if (!legacy || !legacy.hasAnyLegacySecrets) return;

    const authHeaders = await getAuthHeadersAsync();
    if (!authHeaders.Authorization) return;

    const entries: Array<[CloudSecretKind, Record<string, any>]> = [];
    if (legacy.legacySecrets.ai) entries.push(['ai', legacy.legacySecrets.ai]);
    if (legacy.legacySecrets.marketdata) entries.push(['marketdata', legacy.legacySecrets.marketdata]);
    if (legacy.legacySecrets.calendar) entries.push(['calendar', legacy.legacySecrets.calendar]);
    if (legacy.legacySecrets.webhook) entries.push(['webhook', legacy.legacySecrets.webhook]);
    if (legacy.legacySecrets.supabase_override) entries.push(['supabase_override', legacy.legacySecrets.supabase_override]);

    if (entries.length === 0) {
      // Only legacy metadata/empty wrapper existed; safe to clean up immediately
      try {
        localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(legacy.sanitizedSettings));
        localStorage.removeItem(LEGACY_WEBHOOK_STORAGE_KEY);
      } catch {}
      initialLegacyRef.current = { ...legacy, hasAnyLegacySecrets: false };
      return;
    }

    let allSucceeded = true;
    for (const [kind, payload] of entries) {
      try {
        const res = await fetch(resolveBackendApiUrl(`/api/secrets/${kind}`), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify(payload),
        });
        if (res.status === 501) {
          serverVaultAvailableRef.current = false;
          setServerVaultAvailable(false);
          setServerVaultEnabled(false);
          return;
        }
        if (!res.ok) {
          allSucceeded = false;
        }
      } catch {
        allSucceeded = false;
      }
    }

    if (allSucceeded) {
      try {
        localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(legacy.sanitizedSettings));
        localStorage.removeItem(LEGACY_WEBHOOK_STORAGE_KEY);
      } catch {}
      clearLocalVault();
      initialLegacyRef.current = { ...legacy, hasAnyLegacySecrets: false };
      setMigrationNotice(
        'Legacy browser API keys were encrypted in your server vault and removed from browser storage.'
      );
      await refreshSecretsMetadata();
    } else {
      setMigrationNotice(
        'Some legacy browser API keys could not be uploaded to the server vault yet. Local copies were retained until migration completes.'
      );
    }
  };

  const saveIntegrationSecret = async (
    kind: CloudSecretKind,
    payload: Record<string, any>
  ): Promise<SecretSaveResult> => {
    if (isCloudVaultMode) {
      const authHeaders = await getAuthHeadersAsync();
      if (!authHeaders.Authorization) {
        return { ok: false, error: 'Authentication session missing.' };
      }
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json', ...authHeaders };
        if (kind === 'ai' && Array.isArray(settingsRef.current.allowedAiHosts) && settingsRef.current.allowedAiHosts.length > 0) {
          headers['x-ai-allowed-hosts'] = settingsRef.current.allowedAiHosts.join(',');
        }
        const res = await fetch(resolveBackendApiUrl(`/api/secrets/${kind}`), {
          method: 'PUT',
          headers,
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 501 || isMissingBackendResponse(res, data)) {
          serverVaultAvailableRef.current = false;
          setServerVaultAvailable(false);
          setServerVaultEnabled(false);
        } else {
          if (!res.ok) {
            return { ok: false, error: data?.error || `Failed to save ${kind} (HTTP ${res.status})` };
          }
          await refreshSecretsMetadata();
          if (kind === 'supabase_override') {
            void getSupabaseOptionalFn<typeof supabaseMod.reinitializeSupabase>('reinitializeSupabase')?.({
              url: typeof payload.url === 'string' ? payload.url : '',
              anonKey: typeof payload.anonKey === 'string' ? payload.anonKey : '',
            });
          }
          return {
            ok: true,
            generatedSecret: data?.generatedSecret,
            secret: data?.secret,
          };
        }
      } catch (err: any) {
        return { ok: false, error: err?.message || 'Network failure saving secret.' };
      }
    }

    // Local / Client-Encrypted Cloud Vault mode: update memory + device vault + per-user Supabase encrypted vault
    const persistLocalAndUserCloudVault = async (
      nextSecretsSnapshot: LocalSecretsBundle,
      nextSettingsSnapshot: UserSettings
    ): Promise<{ ok: boolean; error?: string }> => {
      void persistDeviceSecrets(nextSecretsSnapshot);
      const activeUser = userRef.current;
      if (activeUser && supabaseMod.isSupabaseConfigured && supabaseMod.supabase) {
        const cloudSync = await syncUserSecretsToCloudDb(
          supabaseMod.supabase,
          activeUser.id,
          nextSecretsSnapshot,
          nextSettingsSnapshot
        );
        if (cloudSync.fallbackEnvelope) {
          cloudFallbackVaultRef.current = {
            userId: activeUser.id,
            envelope: cloudSync.fallbackEnvelope,
            metadata: buildUserVaultKeyMetadata(nextSecretsSnapshot, nextSettingsSnapshot),
          };
        }
        if (!cloudSync.ok) {
          return { ok: false, error: cloudSync.error || 'Failed to persist encrypted key to database.' };
        }
      }
      return { ok: true };
    };

    if (kind === 'ai') {
      const nextProvider = String(payload.provider || settingsRef.current.aiConfig.provider || 'GEMINI')
        .trim()
        .toUpperCase();
      const curSecrets = getLocalSecrets();
      const existingMap = { ...(curSecrets.aiApiKeysByProvider || {}) };
      if (Object.keys(existingMap).length === 0 && curSecrets.aiApiKey?.trim()) {
        const prevProv = String(settingsRef.current.aiConfig.provider || 'GEMINI').trim().toUpperCase();
        existingMap[prevProv] = curSecrets.aiApiKey.trim();
      }
      const existingForProvider = existingMap[nextProvider] || '';
      const nextKey =
        typeof payload.apiKey === 'string' && payload.apiKey.trim()
          ? payload.apiKey.trim()
          : existingForProvider;
      if (nextKey) {
        existingMap[nextProvider] = nextKey;
      }
      const existingBackupMap = { ...(curSecrets.aiBackupApiKeysByProvider || {}) };
      if (payload.clearBackupKey) {
        delete existingBackupMap[nextProvider];
      } else if (typeof payload.backupApiKey === 'string' && payload.backupApiKey.trim()) {
        existingBackupMap[nextProvider] = payload.backupApiKey.trim();
      }
      const nextBackupKey = existingBackupMap[nextProvider] || '';
      const nextMem = setLocalSecretsInMemory({
        aiApiKey: nextKey,
        aiApiKeysByProvider: existingMap,
        aiBackupApiKey: nextBackupKey,
        aiBackupApiKeysByProvider: existingBackupMap,
      });
      updateSettings({
        aiConfig: {
          provider: (payload.provider || settingsRef.current.aiConfig.provider) as any,
          apiKey: nextKey,
          backupApiKey: nextBackupKey,
          model: payload.model ?? settingsRef.current.aiConfig.model,
          baseUrl: payload.baseUrl ?? '',
        },
      });
      const dbRes = await persistLocalAndUserCloudVault(nextMem, settingsRef.current);
      if (!dbRes.ok) return dbRes;
      return { ok: true };
    }

    if (kind === 'marketdata') {
      const nextProvider = (payload.provider || 'NONE') as any;
      const nextProvNorm = String(nextProvider).trim().toUpperCase();
      const curSecrets = getLocalSecrets();
      const existingMap = { ...(curSecrets.marketApiKeysByProvider || {}) };
      if (Object.keys(existingMap).length === 0 && curSecrets.marketApiKey?.trim()) {
        const prevMProv = String(settingsRef.current.marketDataConfig?.provider || 'NONE').trim().toUpperCase();
        if (prevMProv !== 'NONE') {
          existingMap[prevMProv] = curSecrets.marketApiKey.trim();
        }
      }
      const existingForProvider = nextProvNorm === 'NONE' ? '' : existingMap[nextProvNorm] || '';
      const nextKey =
        nextProvNorm === 'NONE'
          ? ''
          : typeof payload.apiKey === 'string' && payload.apiKey.trim()
            ? payload.apiKey.trim()
            : existingForProvider;
      if (nextKey && nextProvNorm !== 'NONE') {
        existingMap[nextProvNorm] = nextKey;
      }
      const existingBackupMap = { ...(curSecrets.marketBackupApiKeysByProvider || {}) };
      if (nextProvNorm !== 'NONE') {
        if (payload.clearBackupKey) {
          delete existingBackupMap[nextProvNorm];
        } else if (typeof payload.backupApiKey === 'string' && payload.backupApiKey.trim()) {
          existingBackupMap[nextProvNorm] = payload.backupApiKey.trim();
        }
      }
      const nextBackupKey = nextProvNorm === 'NONE' ? '' : existingBackupMap[nextProvNorm] || '';
      const nextMem = setLocalSecretsInMemory({
        marketApiKey: nextKey,
        marketApiKeysByProvider: existingMap,
        marketBackupApiKey: nextBackupKey,
        marketBackupApiKeysByProvider: existingBackupMap,
      });
      updateSettings({
        marketDataConfig: {
          provider: nextProvider,
          apiKey: nextKey,
          backupApiKey: nextBackupKey,
          oandaAccountId: payload.accountId || '',
          oandaEnv: payload.oandaEnvironment === 'live' ? 'live' : 'practice',
          scoutKeyRouting:
            settingsRef.current.marketDataConfig?.scoutKeyRouting === 'FAILOVER'
              ? 'FAILOVER'
              : 'DEDICATED',
          scoutScanKeySlot:
            settingsRef.current.marketDataConfig?.scoutScanKeySlot === 'BACKUP'
              ? 'BACKUP'
              : 'PRIMARY',
        },
      });
      const dbRes = await persistLocalAndUserCloudVault(nextMem, settingsRef.current);
      if (!dbRes.ok) return dbRes;
      return { ok: true };
    }

    if (kind === 'calendar') {
      const existing = getLocalSecrets().calendarApiKey || settingsRef.current.calendarConfig?.apiKey || '';
      const nextKey =
        typeof payload.apiKey === 'string' && payload.apiKey.trim()
          ? payload.apiKey.trim()
          : existing;
      updateSettings({
        calendarConfig: {
          providerName: payload.provider || '',
          feedUrl: payload.url || '',
          apiKey: nextKey,
        },
      });
      const dbRes = await persistLocalAndUserCloudVault(getLocalSecrets(), settingsRef.current);
      if (!dbRes.ok) return dbRes;
      return { ok: true };
    }

    if (kind === 'webhook') {
      const existing = getLocalSecrets().webhookSecretToken || settingsRef.current.webhookConfig?.secretToken || '';
      let generatedSecret: string | undefined;
      let secretToken = typeof payload.secretToken === 'string' ? payload.secretToken.trim() : '';
      if (payload.generateSecret || (!secretToken && !existing)) {
        generatedSecret = generateClientWebhookSecret();
        secretToken = generatedSecret;
      } else if (!secretToken) {
        secretToken = existing;
      }
      updateSettings({
        webhookConfig: {
          defaultWebhookUrl: payload.defaultWebhookUrl || '',
          secretToken,
          retryCount: Math.min(3, Math.max(0, Number(payload.retryCount ?? 3))),
          isEnabled: Boolean(payload.isEnabled ?? true),
        },
      });
      const dbRes = await persistLocalAndUserCloudVault(getLocalSecrets(), settingsRef.current);
      if (!dbRes.ok) return dbRes;
      return { ok: true, ...(generatedSecret ? { generatedSecret } : {}) };
    }

    // supabase_override
    const existingAnon = getLocalSecrets().supabaseAnonKey || settingsRef.current.supabaseOverride?.anonKey || '';
    const nextAnon =
      typeof payload.anonKey === 'string' && payload.anonKey.trim()
        ? payload.anonKey.trim()
        : existingAnon;
    updateSettings({
      supabaseOverride: {
        url: payload.url || '',
        anonKey: nextAnon,
      },
    });
    const dbRes = await persistLocalAndUserCloudVault(getLocalSecrets(), settingsRef.current);
    if (!dbRes.ok) return dbRes;
    return { ok: true };
  };

  const deleteIntegrationSecret = async (kind: CloudSecretKind): Promise<{ ok: boolean; error?: string }> => {
    if (isCloudVaultMode) {
      const authHeaders = await getAuthHeadersAsync();
      if (!authHeaders.Authorization) {
        return { ok: false, error: 'Authentication session missing.' };
      }
      try {
        const res = await fetch(resolveBackendApiUrl(`/api/secrets/${kind}`), {
          method: 'DELETE',
          headers: authHeaders,
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 501 || isMissingBackendResponse(res, data)) {
          serverVaultAvailableRef.current = false;
          setServerVaultAvailable(false);
          setServerVaultEnabled(false);
        } else {
          if (!res.ok) {
            return { ok: false, error: data?.error || `Failed to clear ${kind}` };
          }
          setCloudSecretsMetadata((prev) => {
            const next = { ...prev };
            delete next[kind];
            return next;
          });
          if (kind === 'ai') updateSettings({ aiConfig: { ...DEFAULT_USER_SETTINGS.aiConfig, apiKey: '' } });
          if (kind === 'marketdata') updateSettings({ marketDataConfig: { ...DEFAULT_USER_SETTINGS.marketDataConfig!, apiKey: '' } });
          if (kind === 'calendar') updateSettings({ calendarConfig: { ...DEFAULT_USER_SETTINGS.calendarConfig!, apiKey: '' } });
          if (kind === 'webhook') updateSettings({ webhookConfig: { ...DEFAULT_USER_SETTINGS.webhookConfig!, secretToken: '' } });
          if (kind === 'supabase_override') {
            updateSettings({ supabaseOverride: { url: '', anonKey: '' } });
            void getSupabaseOptionalFn<typeof supabaseMod.reinitializeSupabase>('reinitializeSupabase')?.(undefined);
          }
          return { ok: true };
        }
      } catch (err: any) {
        return { ok: false, error: err?.message || 'Network failure clearing secret.' };
      }
    }

    setLocalTestStatusMap((prev) => {
      const next = { ...prev };
      delete next[kind];
      return next;
    });
    if (kind === 'ai') {
      setLocalSecretsInMemory({ aiApiKey: '', aiApiKeysByProvider: {}, aiBackupApiKey: '', aiBackupApiKeysByProvider: {} });
      updateSettings({ aiConfig: { ...DEFAULT_USER_SETTINGS.aiConfig, apiKey: '', backupApiKey: '' } });
    }
    if (kind === 'marketdata') {
      setLocalSecretsInMemory({ marketApiKey: '', marketApiKeysByProvider: {}, marketBackupApiKey: '', marketBackupApiKeysByProvider: {} });
      updateSettings({ marketDataConfig: { ...DEFAULT_USER_SETTINGS.marketDataConfig!, apiKey: '', backupApiKey: '' } });
    }
    if (kind === 'calendar') updateSettings({ calendarConfig: { ...DEFAULT_USER_SETTINGS.calendarConfig!, apiKey: '' } });
    if (kind === 'webhook') updateSettings({ webhookConfig: { ...DEFAULT_USER_SETTINGS.webhookConfig!, secretToken: '' } });
    if (kind === 'supabase_override') updateSettings({ supabaseOverride: { url: '', anonKey: '' } });

    const remainingSecrets = getLocalSecrets();
    void persistDeviceSecrets(remainingSecrets);
    const activeUser = userRef.current;
    if (activeUser && supabaseMod.isSupabaseConfigured && supabaseMod.supabase) {
      if (hasAnySecretInBundle(remainingSecrets)) {
        const res = await syncUserSecretsToCloudDb(
          supabaseMod.supabase,
          activeUser.id,
          remainingSecrets,
          settingsRef.current
        );
        if (res.fallbackEnvelope) {
          cloudFallbackVaultRef.current = {
            userId: activeUser.id,
            envelope: res.fallbackEnvelope,
            metadata: buildUserVaultKeyMetadata(remainingSecrets, settingsRef.current),
          };
        }
      } else {
        cloudFallbackVaultRef.current = null;
        await deleteUserSecretsFromCloudDb(supabaseMod.supabase, activeUser.id);
      }
    }
    return { ok: true };
  };

  const buildCloudDraftPayload = (
    kind: Exclude<CloudSecretKind, 'supabase_override'>,
    overrideDraft?: Partial<UserSettings>
  ): Record<string, any> | undefined => {
    if (!overrideDraft) return undefined;
    if (kind === 'ai' && overrideDraft.aiConfig) {
      return {
        provider: overrideDraft.aiConfig.provider,
        model: overrideDraft.aiConfig.model ?? '',
        baseUrl: overrideDraft.aiConfig.baseUrl ?? '',
        ...(overrideDraft.aiConfig.apiKey?.trim() ? { apiKey: overrideDraft.aiConfig.apiKey.trim() } : {}),
        ...(overrideDraft.aiConfig.backupApiKey?.trim()
          ? { backupApiKey: overrideDraft.aiConfig.backupApiKey.trim() }
          : {}),
      };
    }
    if (kind === 'marketdata' && overrideDraft.marketDataConfig) {
      return {
        provider: overrideDraft.marketDataConfig.provider,
        ...(overrideDraft.marketDataConfig.apiKey?.trim()
          ? { apiKey: overrideDraft.marketDataConfig.apiKey.trim() }
          : {}),
        ...(overrideDraft.marketDataConfig.backupApiKey?.trim()
          ? { backupApiKey: overrideDraft.marketDataConfig.backupApiKey.trim() }
          : {}),
        accountId: overrideDraft.marketDataConfig.oandaAccountId ?? '',
        oandaEnvironment: overrideDraft.marketDataConfig.oandaEnv === 'live' ? 'live' : 'practice',
      };
    }
    if (kind === 'calendar' && overrideDraft.calendarConfig) {
      return {
        provider: overrideDraft.calendarConfig.providerName ?? '',
        url: overrideDraft.calendarConfig.feedUrl ?? '',
        ...(overrideDraft.calendarConfig.apiKey?.trim()
          ? { apiKey: overrideDraft.calendarConfig.apiKey.trim() }
          : {}),
      };
    }
    if (kind === 'webhook' && overrideDraft.webhookConfig) {
      return {
        defaultWebhookUrl: overrideDraft.webhookConfig.defaultWebhookUrl ?? '',
        ...(overrideDraft.webhookConfig.secretToken?.trim()
          ? { secretToken: overrideDraft.webhookConfig.secretToken.trim() }
          : {}),
        retryCount: overrideDraft.webhookConfig.retryCount ?? 3,
        isEnabled: Boolean(overrideDraft.webhookConfig.isEnabled ?? true),
      };
    }
    return undefined;
  };

  const testIntegrationSecret = async (
    kind: Exclude<CloudSecretKind, 'supabase_override'>,
    overrideDraft?: Partial<UserSettings>
  ): Promise<SecretTestResult> => {
    if (isCloudVaultMode) {
      const authHeaders = await getAuthHeadersAsync();
      try {
        const draftPayload = buildCloudDraftPayload(kind, overrideDraft);
        const headers: Record<string, string> = { ...authHeaders };
        if (draftPayload) {
          headers['Content-Type'] = 'application/json';
        }
        if (kind === 'ai' && Array.isArray(settingsRef.current.allowedAiHosts) && settingsRef.current.allowedAiHosts.length > 0) {
          headers['x-ai-allowed-hosts'] = settingsRef.current.allowedAiHosts.join(',');
        }
        const res = await fetch(resolveBackendApiUrl(`/api/secrets/${kind}/test`), {
          method: 'POST',
          headers,
          ...(draftPayload ? { body: JSON.stringify(draftPayload) } : {}),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 501 || isMissingBackendResponse(res, data)) {
          serverVaultAvailableRef.current = false;
          setServerVaultAvailable(false);
          setServerVaultEnabled(false);
        } else {
          await refreshSecretsMetadata();
          return {
            ok: Boolean(res.ok && data?.ok),
            status: res.ok && data?.ok ? 'PASSED' : 'FAILED',
            message: data?.message || data?.error || `HTTP ${res.status}`,
            ...(Array.isArray(data?.detectedModels) ? { detectedModels: data.detectedModels } : {}),
          };
        }
      } catch (err: any) {
        return { ok: false, status: 'FAILED', message: err?.message || 'Connection test failed.' };
      }
    }

    const recordLocalResult = (
      ok: boolean,
      message: string,
      detectedModels?: DiscoveredAiModel[]
    ): SecretTestResult => {
      const status = ok ? 'PASSED' : 'FAILED';
      setLocalTestStatusMap((prev) => ({
        ...prev,
        [kind]: { status, message, testedAt: new Date().toISOString() },
      }));
      return {
        ok,
        status,
        message,
        ...(detectedModels && detectedModels.length > 0 ? { detectedModels } : {}),
      };
    };

    try {
      const effSettings: UserSettings = overrideDraft
        ? { ...settingsRef.current, ...overrideDraft }
        : settingsRef.current;

      if (kind === 'ai') {
        const result = await postAiEndpointWithFallback<{ reply?: string }>({
          endpoint: '/api/ai/chat',
          body: { userMessage: 'Reply with OK.', testConnection: true },
          settings: effSettings,
          directFallback: {
            params: {
              prompt: 'Reply with OK.',
              temperature: 0,
              maxTokens: 1024,
            },
            buildResponseData: (text) => ({ reply: text || 'OK' }),
          },
        });
        if (result.ok) {
          const viaSuffix = result.source === 'direct' ? ' · direct' : '';
          const replyText = String(result.data?.reply || 'OK').trim() || 'OK';
          return recordLocalResult(
            true,
            `Connection successful (${effSettings.aiConfig.provider}${viaSuffix})! Reply: "${replyText.slice(0, 70)}..."`
          );
        }
        if (result.status !== 401) {
          const disc = await discoverAiModelsWithFallback({ settings: effSettings }).catch(() => null);
          if (disc?.ok && disc.models.length > 0) {
            return recordLocalResult(
              false,
              `Key connected (${disc.models.length} model(s) detected), but "${effSettings.aiConfig?.model || 'selected model'}" failed: ${result.error || `HTTP ${result.status}`}. Select a detected model below.`,
              disc.models
            );
          }
        }
        return recordLocalResult(
          false,
          result.error || `Connection failed (HTTP ${result.status || 'network'}). Check API Key and model.`
        );
      }

      if (kind === 'marketdata') {
        const result = await requestMarketQuotes(['EUR/USD'], effSettings);
        if (result.ok && result.quotes.length > 0) {
          return recordLocalResult(
            true,
            `Market feed active (${effSettings.marketDataConfig?.provider}): EUR/USD = ${result.quotes[0].price}`
          );
        }
        if (result.status === 401 && /bearer token required/i.test(result.error || '') && isSupabaseConfigured) {
          return recordLocalResult(
            false,
            'Sign in via Cloud Sync in the top header before testing through the server market proxy.'
          );
        }
        return recordLocalResult(
          false,
          result.error || `Market feed check failed (HTTP ${result.status}).`
        );
      }

      if (kind === 'calendar') {
        const headers = await getCalendarHeadersAsync(effSettings);
        const res = await fetch(resolveBackendApiUrl('/api/calendar/events'), { headers });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.configured) {
          const count = Array.isArray(data.events) ? data.events.length : 0;
          return recordLocalResult(
            true,
            `Calendar feed connected (${data.provider || 'Configured'}): ${count} event(s) loaded.`
          );
        }
        return recordLocalResult(false, data?.error || 'Calendar feed URL missing or unreachable.');
      }

      // webhook
      const wh = effSettings.webhookConfig;
      const authHeaders = await getAuthHeadersAsync();
      const res = await fetch(resolveBackendApiUrl('/api/alerts/webhook-test'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          webhookUrl: wh?.defaultWebhookUrl || '',
          secretToken: wh?.secretToken || getLocalSecrets().webhookSecretToken || '',
          retryCount: wh?.retryCount ?? 3,
          symbol: 'EUR/USD',
          price: 1.0,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) {
        return recordLocalResult(true, `Webhook delivered (HTTP ${data.log?.statusCode ?? 200}).`);
      }
      return recordLocalResult(false, data?.error || data?.log?.responseSnippet || `HTTP ${res.status}`);
    } catch (err: any) {
      return recordLocalResult(false, err?.message || 'Connection test failed.');
    }
  };

  const discoverAiModels = useCallback(
    async (overrideDraft?: Partial<UserSettings>): Promise<DiscoverModelsResponse> => {
      const effSettings: UserSettings = overrideDraft
        ? {
            ...settingsRef.current,
            ...overrideDraft,
            aiConfig: {
              ...settingsRef.current.aiConfig,
              ...(overrideDraft.aiConfig || {}),
            },
          }
        : settingsRef.current;
      const extraHeaders: Record<string, string> = {};
      if (Array.isArray(effSettings.allowedAiHosts) && effSettings.allowedAiHosts.length > 0) {
        extraHeaders['x-ai-allowed-hosts'] = effSettings.allowedAiHosts.join(',');
      }
      return discoverAiModelsWithFallback({ settings: effSettings, extraHeaders });
    },
    []
  );

  const unlockLocalVaultWithPassphrase = async (passphrase: string) => {
    const bundle = await unlockLocalVault(passphrase);
    setLocalVaultRev((r) => r + 1);
    const hydrated = resolveProviderSecretsIntoSettings(settingsRef.current, bundle);
    settingsRef.current = hydrated;
    setSettings(hydrated);
    void refreshCalendar(hydrated);
  };

  const enableLocalVaultEncryption = async (passphrase: string) => {
    const current = settingsRef.current;
    const existingLocal = getLocalSecrets();
    await enableEncryptedLocalVault(passphrase, {
      ...existingLocal,
      aiApiKey: current.aiConfig?.apiKey || existingLocal.aiApiKey,
      aiBackupApiKey: current.aiConfig?.backupApiKey || existingLocal.aiBackupApiKey,
      marketApiKey: current.marketDataConfig?.apiKey || existingLocal.marketApiKey,
      marketBackupApiKey: current.marketDataConfig?.backupApiKey || existingLocal.marketBackupApiKey,
      calendarApiKey: current.calendarConfig?.apiKey || existingLocal.calendarApiKey,
      webhookSecretToken: current.webhookConfig?.secretToken || existingLocal.webhookSecretToken,
      supabaseAnonKey: current.supabaseOverride?.anonKey || existingLocal.supabaseAnonKey,
    });
    setLocalVaultRev((r) => r + 1);
  };

  const lockLocalVaultNow = () => {
    lockLocalVault();
    setLocalVaultRev((r) => r + 1);
    const stripped = stripSecretsFromSettings(settingsRef.current);
    settingsRef.current = stripped;
    setSettings(stripped);
  };

  const clearLocalVaultNow = () => {
    clearLocalVault();
    setLocalTestStatusMap({});
    setLocalVaultRev((r) => r + 1);
    const stripped = stripSecretsFromSettings(settingsRef.current);
    settingsRef.current = stripped;
    setSettings(stripped);
  };

  const secretsMetadata = useMemo<Partial<Record<CloudSecretKind, CloudSecretMetadata>>>(() => {
    if (isCloudVaultMode) {
      return cloudSecretsMetadata;
    }
    const local = getLocalSecrets();
    const s = settings;
    const nowIso = new Date().toISOString();
    const buildLocal = (
      kind: CloudSecretKind,
      secretVal: string | undefined,
      meta: Record<string, any>
    ): CloudSecretMetadata => {
      const masked = maskSecretValue(secretVal);
      const testInfo = localTestStatusMap[kind];
      return {
        kind,
        configured: masked.configured,
        last4: masked.last4,
        meta,
        updatedAt: local.updatedAt ? new Date(local.updatedAt).toISOString() : nowIso,
        lastTestedAt: testInfo?.testedAt ?? null,
        lastTestStatus: testInfo?.status ?? null,
        lastTestMessage: testInfo?.message ?? null,
      };
    };

    const buildLast4Map = (
      map: Record<string, string> | undefined,
      activeProvider: string,
      activeKey: string | undefined
    ): Record<string, string> => {
      const out: Record<string, string> = {};
      if (map) {
        for (const [prov, keyVal] of Object.entries(map)) {
          const masked = maskSecretValue(keyVal);
          if (masked.configured) {
            out[prov.toUpperCase()] = masked.last4 || '••••';
          }
        }
      }
      if (activeKey && activeProvider && activeProvider !== 'NONE') {
        const masked = maskSecretValue(activeKey);
        if (masked.configured && !out[activeProvider.toUpperCase()]) {
          out[activeProvider.toUpperCase()] = masked.last4 || '••••';
        }
      }
      return out;
    };

    const aiProvNorm = String(s.aiConfig?.provider || 'GEMINI').trim().toUpperCase();
    const activeAiSecret =
      local.aiApiKeysByProvider !== undefined
        ? s.aiConfig?.apiKey || local.aiApiKeysByProvider[aiProvNorm]
        : s.aiConfig?.apiKey || local.aiApiKey;
    const activeAiBackupSecret =
      local.aiBackupApiKeysByProvider !== undefined
        ? s.aiConfig?.backupApiKey || local.aiBackupApiKeysByProvider[aiProvNorm]
        : s.aiConfig?.backupApiKey || local.aiBackupApiKey;
    const marketProvNorm = String(s.marketDataConfig?.provider || 'NONE').trim().toUpperCase();
    const activeMarketSecret =
      marketProvNorm === 'NONE'
        ? ''
        : local.marketApiKeysByProvider !== undefined
          ? s.marketDataConfig?.apiKey || local.marketApiKeysByProvider[marketProvNorm]
          : s.marketDataConfig?.apiKey || local.marketApiKey;
    const activeMarketBackupSecret =
      marketProvNorm === 'NONE'
        ? ''
        : local.marketBackupApiKeysByProvider !== undefined
          ? s.marketDataConfig?.backupApiKey || local.marketBackupApiKeysByProvider[marketProvNorm]
          : s.marketDataConfig?.backupApiKey || local.marketBackupApiKey;

    return {
      ai: buildLocal('ai', activeAiSecret, {
        provider: s.aiConfig?.provider || 'GEMINI',
        model: s.aiConfig?.model || '',
        baseUrl: s.aiConfig?.baseUrl || '',
        providerKeysLast4: buildLast4Map(local.aiApiKeysByProvider, aiProvNorm, activeAiSecret),
        backupProviderKeysLast4: buildLast4Map(local.aiBackupApiKeysByProvider, aiProvNorm, activeAiBackupSecret),
      }),
      marketdata: buildLocal('marketdata', activeMarketSecret, {
        provider: s.marketDataConfig?.provider || 'NONE',
        accountId: s.marketDataConfig?.oandaAccountId || '',
        oandaEnvironment: s.marketDataConfig?.oandaEnv || 'practice',
        providerKeysLast4: buildLast4Map(local.marketApiKeysByProvider, marketProvNorm, activeMarketSecret),
        backupProviderKeysLast4: buildLast4Map(local.marketBackupApiKeysByProvider, marketProvNorm, activeMarketBackupSecret),
      }),
      calendar: buildLocal('calendar', s.calendarConfig?.apiKey || local.calendarApiKey, {
        provider: s.calendarConfig?.providerName || '',
        url: s.calendarConfig?.feedUrl || '',
        hasApiKey: Boolean((s.calendarConfig?.apiKey || local.calendarApiKey || '').trim()),
      }),
      webhook: buildLocal('webhook', s.webhookConfig?.secretToken || local.webhookSecretToken, {
        defaultWebhookUrl: s.webhookConfig?.defaultWebhookUrl || '',
        retryCount: s.webhookConfig?.retryCount ?? 3,
        isEnabled: Boolean(s.webhookConfig?.isEnabled ?? true),
      }),
      supabase_override: buildLocal('supabase_override', s.supabaseOverride?.anonKey || local.supabaseAnonKey, {
        url: s.supabaseOverride?.url || '',
      }),
    };
  }, [isCloudVaultMode, cloudSecretsMetadata, settings, localTestStatusMap, localVaultRev]);

  const hasMarketDataConfigured = useMemo(() => {
    if (isCloudVaultMode) {
      return Boolean(cloudSecretsMetadata.marketdata?.configured);
    }
    const prov = String(settings.marketDataConfig?.provider || 'NONE').trim().toUpperCase();
    const local = getLocalSecrets();
    const keyForProvider =
      settings.marketDataConfig?.apiKey?.trim() ||
      (local.marketApiKeysByProvider !== undefined ? local.marketApiKeysByProvider[prov] : local.marketApiKey);
    return Boolean(prov && prov !== 'NONE' && keyForProvider);
  }, [isCloudVaultMode, cloudSecretsMetadata, settings, localVaultRev]);

  const openAuthModal = () => setIsAuthModalOpen(true);
  const closeAuthModal = () => setIsAuthModalOpen(false);

  const inFlightCloudSyncRef = useRef<{ userId: string; gen: number; promise: Promise<void> } | null>(null);

  const fetchCloudTrades = (userId: string): Promise<void> => {
    if (!supabase) return Promise.resolve();
    const startGen = sessionGenerationRef.current;
    const active = inFlightCloudSyncRef.current;
    if (active && active.userId === userId && active.gen === startGen) {
      return active.promise;
    }

    let syncPromise: Promise<void> | null = null;
    syncPromise = (async () => {
      setIsCloudSyncing(true);
      try {
        const tombstones = tombstonesRef.current;

      // 1. Bidirectional LWW sync for Trades
      const { data, error } = await supabase
        .from('trades')
        .select('*')
        .eq('user_id', userId)
        .order('date', { ascending: false });

      if (sessionGenerationRef.current !== startGen) return;

      if (error) {
        reportCloudSyncError('Error fetching trades from Supabase', error);
        return;
      }

      const cloudTradesRaw = decodeCloudTradesBatch(data);
      const cloudTradeUpdatedMap = new Map<string, number>();
      const staleCloudDeletedTradeIds: string[] = [];
      for (const ct of cloudTradesRaw) {
        const delTs = tombstones.trades[ct.id] || 0;
        const ctTs = Number(ct.updatedAt ?? 0);
        if (delTs > ctTs) {
          staleCloudDeletedTradeIds.push(ct.id);
        } else {
          cloudTradeUpdatedMap.set(ct.id, ctTs);
        }
      }

      if (staleCloudDeletedTradeIds.length > 0) {
        for (const delId of staleCloudDeletedTradeIds) {
          Promise.resolve(supabase.from('trades').delete().eq('id', delId).eq('user_id', userId)).catch(() => {});
        }
      }

      const activeCloudTrades = filterOutDeleted(cloudTradesRaw, tombstones.trades);
      const localTrades = filterOutDeleted(tradesRef.current, tombstones.trades);
      const mergedTrades = mergeByUpdatedAt(localTrades, activeCloudTrades);

      if (mergedTrades.length > 0 || cloudTradesRaw.length > 0) {
        commitTrades(mergedTrades);
        void saveTradesBatchToIDB(mergedTrades);
        try {
          localStorage.setItem(STORAGE_KEY_TRADES, JSON.stringify(sanitizeTradesForLocalStorage(mergedTrades)));
        } catch {}
      }

      // Push any local-only or strictly newer local trades to Supabase
      const tradesToPush = localTrades.filter((lt) => {
        if (lt.source === 'AI_HYPOTHETICAL') return false;
        const cloudTs = cloudTradeUpdatedMap.get(lt.id);
        if (cloudTs === undefined) return true;
        return Number(lt.updatedAt ?? 0) > cloudTs;
      });
      if (tradesToPush.length > 0) {
        const records = tradesToPush.map((t) => tradeToDbRecord(t, userId));
        Promise.resolve(supabase.from('trades').upsert(records, { onConflict: 'id' }))
          .then((res: any) => {
            if (res?.error) reportCloudSyncError('Error syncing local trades to Supabase', res.error);
          })
          .catch((err) => reportCloudSyncError('Error syncing local trades to Supabase', err));
      }

      // 2. Bidirectional LWW sync for Trading Accounts
      const accRes = await supabase
        .from('trading_accounts')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: true });
      if (sessionGenerationRef.current !== startGen) return;
      if (accRes?.error) {
        reportCloudSyncError('Error fetching accounts from Supabase', accRes.error);
      } else {
        const cloudAccountsRaw = decodeCloudAccountsBatch(accRes?.data);
        const cloudAccUpdatedMap = new Map<string, number>();
        for (const ca of cloudAccountsRaw) {
          const delTs = tombstones.accounts[ca.id] || 0;
          const caTs = Number(ca.updatedAt ?? 0);
          if (delTs > caTs) {
            Promise.resolve(supabase.from('trading_accounts').delete().eq('id', ca.id).eq('user_id', userId)).catch(() => {});
          } else {
            cloudAccUpdatedMap.set(ca.id, caTs);
          }
        }
        const activeCloudAccs = filterOutDeleted(cloudAccountsRaw, tombstones.accounts);
        const ownedCloudAccIds = new Set<string>(activeCloudAccs.map((ca) => String(ca.id)));
        const remapped = applyAccountScopeRemap(userId, ownedCloudAccIds);
        const localAccs = filterOutDeleted(remapped.accounts, tombstones.accounts);
        const mergedAccounts = mergeByUpdatedAt(localAccs, activeCloudAccs);
        if (mergedAccounts.length > 0) {
          commitAccounts(mergedAccounts);
          if (!mergedAccounts.some((a) => a.id === activeAccountIdRef.current)) {
            activeAccountIdRef.current = mergedAccounts[0].id;
            setActiveAccountId(mergedAccounts[0].id);
          }
        }
        const accountsToPush = localAccs.filter((la) => {
          const cloudTs = cloudAccUpdatedMap.get(la.id);
          if (cloudTs === undefined) return Number(la.updatedAt ?? 0) > 0;
          return Number(la.updatedAt ?? 0) > cloudTs;
        });
        if (accountsToPush.length > 0) {
          Promise.resolve(
            supabase.from('trading_accounts').upsert(
              accountsToPush.map((a) => accountToDbRecord(a, userId)),
              { onConflict: 'id' }
            )
          )
            .then((upsertRes: any) => {
              if (!upsertRes?.error) return;
              if (isRlsPolicyViolationError(upsertRes.error)) {
                const retryIds = new Set(
                  accountsToPush.map((a) => a.id).filter((id) => !ownedCloudAccIds.has(id))
                );
                const targetsToRemap = retryIds.size > 0 ? retryIds : new Set(accountsToPush.map((a) => a.id));
                const retryRemap = applyAccountScopeRemap(userId, ownedCloudAccIds, targetsToRemap, true);
                const retryAccounts = accountsToPush
                  .map((a) => {
                    const mappedId = retryRemap.idMap[a.id];
                    if (mappedId) {
                      return retryRemap.accounts.find((ra) => ra.id === mappedId) || {
                        ...a,
                        id: mappedId,
                        transactions: Array.isArray(a.transactions)
                          ? a.transactions.map((tx) => ({ ...tx, accountId: mappedId }))
                          : [],
                      };
                    }
                    const fallbackId = buildUniqueFallbackAccountId(a.id, userId);
                    remappedAccountIdMapRef.current = {
                      ...remappedAccountIdMapRef.current,
                      [a.id]: fallbackId,
                    };
                    return {
                      ...a,
                      id: fallbackId,
                      transactions: Array.isArray(a.transactions)
                        ? a.transactions.map((tx) => ({ ...tx, accountId: fallbackId }))
                        : [],
                    };
                  })
                  .filter((x): x is TradingAccount => Boolean(x));
                if (retryAccounts.length > 0) {
                  Promise.resolve(
                    supabase.from('trading_accounts').upsert(
                      retryAccounts.map((a) => accountToDbRecord(a, userId)),
                      { onConflict: 'id' }
                    )
                  )
                    .then((r2: any) => {
                      if (sessionGenerationRef.current !== startGen) return;
                      if (!r2?.error) return;
                      if (isRlsPolicyViolationError(r2.error)) {
                        for (const failedAcc of retryAccounts) {
                          syncAccountToCloud(failedAcc, false);
                        }
                        return;
                      }
                      reportCloudSyncError('Error syncing account to Supabase', r2.error);
                    })
                    .catch((err2) => reportCloudSyncError('Error syncing account to Supabase', err2));
                  return;
                }
              }
              reportCloudSyncError('Error syncing account to Supabase', upsertRes.error);
            })
            .catch((err) => reportCloudSyncError('Error syncing account to Supabase', err));
        }
      }

      // 3. Bidirectional LWW sync for Custom Strategies
      try {
        const stratRes = await supabase
          .from('user_strategies')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: true });
        if (sessionGenerationRef.current !== startGen) return;
        if (!stratRes?.error && Array.isArray(stratRes?.data)) {
          const cloudStratsRaw = decodeCloudStrategiesBatch(stratRes.data);
          const cloudStratMap = new Map<string, number>();
          for (const cs of cloudStratsRaw) {
            const delTs = tombstones.strategies[cs.id] || 0;
            const csTs = Number((cs as any).updatedAt ?? cs.createdAt ?? 0);
            if (delTs > csTs) {
              Promise.resolve(supabase.from('user_strategies').delete().eq('id', cs.id).eq('user_id', userId)).catch(() => {});
            } else {
              cloudStratMap.set(cs.id, csTs);
            }
          }
          const mergedStrats = mergeStrategiesByTimestamp(
            strategiesRef.current as Array<CustomStrategy & { updatedAt?: number }>,
            cloudStratsRaw,
            tombstones.strategies
          );
          if (mergedStrats.length > 0) {
            strategiesRef.current = mergedStrats;
            setStrategies(mergedStrats);
          }
          const stratsToPush = (strategiesRef.current as Array<CustomStrategy & { updatedAt?: number }>).filter((ls) => {
            const delTs = tombstones.strategies[ls.id] || 0;
            const lsTs = Number(ls.updatedAt ?? 0);
            if (delTs > lsTs || lsTs === 0) return false;
            const cloudTs = cloudStratMap.get(ls.id);
            if (cloudTs === undefined) return true;
            return lsTs > cloudTs;
          });
          if (stratsToPush.length > 0) {
            Promise.resolve(
              supabase.from('user_strategies').upsert(
                stratsToPush.map((s) => strategyToDbRecord(s, userId)),
                { onConflict: 'user_id,id' }
              )
            ).catch(() => {});
          }
        }
      } catch {}

      // 4. Bidirectional LWW sync for User Settings (including tradePlan, preTradingChecklist, integration metadata)
      const settingsRes = await supabase
        .from('user_settings')
        .select('*')
        .eq('user_id', userId)
        .single();
      if (sessionGenerationRef.current !== startGen) return;
      if (settingsRes?.error && settingsRes.error.code !== 'PGRST116') {
        reportCloudSyncError('Error fetching settings from Supabase', settingsRes.error);
      } else if (settingsRes?.data) {
        const cloudSettingsTs = settingsRes.data.updated_at
          ? new Date(settingsRes.data.updated_at).getTime()
          : 0;
        if (cloudSettingsTs > settingsUpdatedAtRef.current) {
          const decodedCloud = dbRecordToSettings(settingsRes.data);
          const restoredSanitized = hydrateSettingsWithDefaults({
            ...settingsRef.current,
            ...decodedCloud,
          });
          const memSecrets = getLocalSecrets();
          const decodedAiProv = String(restoredSanitized.aiConfig?.provider || 'GEMINI').trim().toUpperCase();
          const resolvedCloudAiKey =
            memSecrets.aiApiKeysByProvider !== undefined
              ? memSecrets.aiApiKeysByProvider[decodedAiProv] || ''
              : memSecrets.aiApiKey || '';
          const resolvedCloudAiBackupKey =
            memSecrets.aiBackupApiKeysByProvider !== undefined
              ? memSecrets.aiBackupApiKeysByProvider[decodedAiProv] || ''
              : memSecrets.aiBackupApiKey || '';
          const decodedMarketProv = String(restoredSanitized.marketDataConfig?.provider || 'NONE').trim().toUpperCase();
          const resolvedCloudMarketKey =
            decodedMarketProv === 'NONE'
              ? ''
              : memSecrets.marketApiKeysByProvider !== undefined
                ? memSecrets.marketApiKeysByProvider[decodedMarketProv] || ''
                : memSecrets.marketApiKey || '';
          const resolvedCloudMarketBackupKey =
            decodedMarketProv === 'NONE'
              ? ''
              : memSecrets.marketBackupApiKeysByProvider !== undefined
                ? memSecrets.marketBackupApiKeysByProvider[decodedMarketProv] || ''
                : memSecrets.marketBackupApiKey || '';

          const hydratedWithMemSecrets: UserSettings =
            !serverVaultAvailableRef.current
              ? {
                  ...restoredSanitized,
                  aiConfig: {
                    ...restoredSanitized.aiConfig,
                    apiKey: resolvedCloudAiKey,
                    backupApiKey: resolvedCloudAiBackupKey,
                  },
                  ...(restoredSanitized.marketDataConfig
                    ? {
                        marketDataConfig: {
                          ...restoredSanitized.marketDataConfig,
                          apiKey: resolvedCloudMarketKey,
                          backupApiKey: resolvedCloudMarketBackupKey,
                        },
                      }
                    : {}),
                  ...(restoredSanitized.calendarConfig
                    ? { calendarConfig: { ...restoredSanitized.calendarConfig, apiKey: memSecrets.calendarApiKey || '' } }
                    : {}),
                  ...(restoredSanitized.webhookConfig
                    ? { webhookConfig: { ...restoredSanitized.webhookConfig, secretToken: memSecrets.webhookSecretToken || '' } }
                    : {}),
                  ...(restoredSanitized.supabaseOverride
                    ? { supabaseOverride: { ...restoredSanitized.supabaseOverride, anonKey: memSecrets.supabaseAnonKey || '' } }
                    : {}),
                }
              : restoredSanitized;

          settingsRef.current = hydratedWithMemSecrets;
          settingsUpdatedAtRef.current = cloudSettingsTs;
          setSettings(hydratedWithMemSecrets);
          try {
            localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(restoredSanitized));
            localStorage.setItem(STORAGE_KEY_SETTINGS_UPDATED_AT, String(cloudSettingsTs));
          } catch {}
          const saveAppState = getDbOptionalFn<typeof dbMod.saveAppStateToIDB>('saveAppStateToIDB');
          if (saveAppState) {
            void saveAppState(APP_STATE_KEYS.SETTINGS, restoredSanitized, cloudSettingsTs);
          }
          if (typeof restoredSanitized.defaultRiskPercent === 'number') {
            setDefaultRiskPercentState(restoredSanitized.defaultRiskPercent);
          }
        } else if (settingsUpdatedAtRef.current > cloudSettingsTs) {
          const safeLocal = stripSecretsFromSettings(settingsRef.current);
          Promise.resolve(
            upsertUserSettingsResilient(
              supabase,
              settingsToDbRecord(safeLocal, userId, settingsUpdatedAtRef.current)
            )
          )
            .then((res: any) => {
              if (res?.error) reportCloudSyncError('Error syncing settings to Supabase', res.error);
            })
            .catch((err) => reportCloudSyncError('Error syncing settings to Supabase', err));
        }
      } else if (settingsUpdatedAtRef.current > 0) {
        const safeLocal = stripSecretsFromSettings(settingsRef.current);
        Promise.resolve(
          upsertUserSettingsResilient(
            supabase,
            settingsToDbRecord(safeLocal, userId, settingsUpdatedAtRef.current)
          )
        )
          .then((res: any) => {
            if (res?.error) reportCloudSyncError('Error syncing settings to Supabase', res.error);
          })
          .catch((err) => reportCloudSyncError('Error syncing settings to Supabase', err));
      }
    } catch (err) {
      if (sessionGenerationRef.current === startGen) {
        reportCloudSyncError('Failed to load cloud data', err);
      }
    } finally {
      if (inFlightCloudSyncRef.current?.promise === syncPromise) {
        inFlightCloudSyncRef.current = null;
      }
      setIsCloudSyncing(false);
    }
    })();

    inFlightCloudSyncRef.current = { userId, gen: startGen, promise: syncPromise };
    return syncPromise;
  };

  const syncLocalTradesToSupabase = async (): Promise<number> => {
    if (!supabase || !user) return 0;
    setIsCloudSyncing(true);
    try {
      const dbRecords = tradesRef.current.map((t) => tradeToDbRecord(t, user.id));
      const { error } = await supabase.from('trades').upsert(dbRecords, { onConflict: 'id' });
      if (error) throw error;

      if (rawAccountsRef.current.length > 0) {
        const localIds = new Set(rawAccountsRef.current.map((a) => a.id));
        const accRes = await supabase
          .from('trading_accounts')
          .select('id')
          .eq('user_id', user.id);
        const ownedCloudAccIds = new Set<string>(
          Array.isArray(accRes?.data) ? accRes.data.map((r: any) => String(r.id)) : []
        );
        const remapped = applyAccountScopeRemap(user.id, ownedCloudAccIds);
        const accList = remapped.didRemap ? remapped.accounts : rawAccountsRef.current;
        const accRecords = accList.map((a) => accountToDbRecord(a, user.id));
        const accUpsert = await supabase.from('trading_accounts').upsert(accRecords, { onConflict: 'id' });
        if (accUpsert?.error) {
          if (isRlsPolicyViolationError(accUpsert.error)) {
            const unownedIds = new Set(
              Array.from(localIds).filter((id) => !ownedCloudAccIds.has(id))
            );
            const forceSet = unownedIds.size > 0 ? unownedIds : localIds;
            const retryRemap = applyAccountScopeRemap(user.id, ownedCloudAccIds, forceSet, true);
            const guaranteedFallbackAccounts = retryRemap.accounts.map((a) => {
              if (ownedCloudAccIds.has(a.id) || !forceSet.has(a.id)) return a;
              if (a.id.includes(`--u-`) && !isForeignScopedAccountId(a.id, user.id)) return a;
              const safeId = buildUniqueFallbackAccountId(a.id, user.id);
              remappedAccountIdMapRef.current = {
                ...remappedAccountIdMapRef.current,
                [a.id]: safeId,
              };
              return { ...a, id: safeId };
            });
            const retryUpsert = await supabase
              .from('trading_accounts')
              .upsert(guaranteedFallbackAccounts.map((a) => accountToDbRecord(a, user.id)), { onConflict: 'id' });
            if (retryUpsert?.error) throw retryUpsert.error;
          } else {
            throw accUpsert.error;
          }
        }
      }

      if (strategiesRef.current.length > 0) {
        const stratRecords = (strategiesRef.current as Array<CustomStrategy & { updatedAt?: number }>).map((s) =>
          strategyToDbRecord(s, user.id)
        );
        await supabase.from('user_strategies').upsert(stratRecords, { onConflict: 'user_id,id' });
      }

      const settingsUpsert = await upsertUserSettingsResilient(
        supabase,
        settingsToDbRecord(stripSecretsFromSettings(settingsRef.current), user.id, settingsUpdatedAtRef.current || Date.now())
      );
      if (settingsUpsert?.error) throw settingsUpsert.error;

      return dbRecords.length;
    } catch (err) {
      reportCloudSyncError('Error syncing local data to Supabase', err);
      return 0;
    } finally {
      setIsCloudSyncing(false);
    }
  };

  const fetchUserProfile = async (userId: string, authUser?: any) => {
    const targetUser = authUser ?? userRef.current;
    const meta = targetUser?.user_metadata || {};
    const fallbackName =
      (typeof meta.display_name === 'string' && meta.display_name.trim()) ||
      (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
      (typeof meta.name === 'string' && meta.name.trim()) ||
      (typeof targetUser?.email === 'string' ? targetUser.email.split('@')[0] : '');
    const fallbackAvatar =
      (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
      (typeof meta.picture === 'string' && meta.picture.trim()) ||
      '';

    if (!supabase) return;
    try {
      const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).single();
      if (error && error.code !== 'PGRST116') {
        reportCloudSyncError('Error fetching user profile', error);
        return;
      }
      const applyDefaultUsernameIfUnset = (name: string) => {
        if (!name) return;
        const cur = settingsRef.current;
        if (!cur.username || cur.username === 'ODIN TRADER' || cur.username === 'TRADER') {
          const next = { ...cur, username: name };
          settingsRef.current = next;
          setSettings(next);
          if (!initialLegacyRef.current?.hasAnyLegacySecrets) {
            try {
              localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(stripSecretsFromSettings(next)));
            } catch {}
          }
        }
      };
      if (data) {
        setUserProfile(data);
        applyDefaultUsernameIfUnset(data.display_name || fallbackName);
      } else if (targetUser) {
        const syntheticProfile = {
          id: userId,
          email: targetUser.email || '',
          display_name: fallbackName || 'Trader',
          avatar_url: fallbackAvatar || null,
        };
        setUserProfile(syntheticProfile);
        applyDefaultUsernameIfUnset(fallbackName);
      }
    } catch (err) {
      reportCloudSyncError('Error fetching profile', err);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const searchParams = new URLSearchParams(window.location.search || '');
      const hashParams = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
      const urlError =
        searchParams.get('error_description') ||
        searchParams.get('error') ||
        hashParams.get('error_description') ||
        hashParams.get('error');
      if (urlError) {
        setAuthErrorMessage(sanitizeClientErrorText(urlError));
        setIsAuthModalOpen(true);
        const cleanUrl = window.location.pathname + (window.location.hash?.includes('error') ? '' : window.location.hash);
        window.history.replaceState({}, document.title, cleanUrl);
      }
    } catch {}
  }, []);

  // Apply live theme, glow, and layout density attributes to <html>
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const activeTheme = settings.theme || 'infinity-gold';
    const root = document.documentElement;
    root.dataset.odinTheme = activeTheme;
    root.dataset.odinGlow = settings.glowBloom ? 'on' : 'off';
    root.dataset.odinDensity = settings.layoutDensity || 'default';
    root.classList.toggle('dark', activeTheme !== 'light-prism');

    const tuning = settings.themeTuning;
    if ((activeTheme === 'light-prism' || activeTheme === 'dark-glacial') && tuning) {
      root.style.setProperty('--odin-glass-blur', `${tuning.glassBlurPx}px`);
      root.style.setProperty('--odin-surface-alpha', (tuning.surfaceOpacity / 100).toFixed(2));
      root.style.setProperty('--odin-glow-softness', (tuning.glowSoftness / 100).toFixed(2));
    } else {
      root.style.removeProperty('--odin-glass-blur');
      root.style.removeProperty('--odin-surface-alpha');
      root.style.removeProperty('--odin-glow-softness');
    }
  }, [settings.theme, settings.glowBloom, settings.layoutDensity, settings.themeTuning]);

  useEffect(() => {
    let cancelled = false;
    const subscribeFn = getSupabaseOptionalFn<typeof supabaseMod.subscribeSupabaseConfig>(
      'subscribeSupabaseConfig'
    );
    const initFn = getSupabaseOptionalFn<typeof supabaseMod.initSupabaseRuntime>('initSupabaseRuntime');

    const unsubscribe = subscribeFn
      ? subscribeFn(() => {
          if (!cancelled) setSupabaseReadyRev((r) => r + 1);
        })
      : () => {};

    if (initFn) {
      void initFn(settingsRef.current.supabaseOverride)
        .then((res) => {
          if (cancelled) return;
          if (res?.configured) {
            setSupabaseReadyRev((r) => r + 1);
          } else if (!supabaseMod.isSupabaseConfigured) {
            setIsAuthChecking(false);
          }
        })
        .catch(() => {
          if (!cancelled) setIsAuthChecking(false);
        });
    } else if (!supabaseMod.isSupabaseConfigured) {
      setIsAuthChecking(false);
    }

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const hasHandledInitialSessionRedirectRef = useRef(false);

  useEffect(() => {
    const activeConfigured = Boolean(supabaseMod.isSupabaseConfigured);
    const activeClient = supabaseMod.supabase;
    if (!activeConfigured || !activeClient) {
      return;
    }

    let cancelled = false;

    const handleAuthenticatedSessionUser = (currentUser: any, shouldRedirectOnLogin: boolean) => {
      const lastUserId = readLastAuthUserId();
      if (shouldPurgeLocalStateOnUserLogin(lastUserId, currentUser.id)) {
        resetUserSessionStateRef.current({ clearLastAuthUser: false, nextUserId: currentUser.id });
      }
      const authGen = sessionGenerationRef.current;
      writeLastAuthUserId(currentUser.id);
      const tradesSyncPromise = fetchCloudTrades(currentUser.id);
      fetchUserProfile(currentUser.id, currentUser);

      void healthzPromiseRef.current
        .catch(() => {})
        .then(async () => {
          if (cancelled || sessionGenerationRef.current !== authGen || userRef.current?.id !== currentUser.id) {
            return;
          }
          if (serverVaultAvailableRef.current) {
            await migrateLegacyPlaintextToCloud();
            await refreshSecretsMetadata();
            return;
          }
          // Static / client-encrypted DB mode: wait for cloud settings LWW fetch so provider metadata stays aligned,
          // then decrypt the user's saved encrypted API key vault from Supabase.
          await tradesSyncPromise.catch(() => {});
          if (cancelled || sessionGenerationRef.current !== authGen || userRef.current?.id !== currentUser.id) {
            return;
          }
          const loadedVault = await loadUserSecretsFromCloudDb(activeClient, currentUser.id);
          if (cancelled || sessionGenerationRef.current !== authGen || userRef.current?.id !== currentUser.id) {
            return;
          }
          if (!loadedVault || !hasAnySecretInBundle(loadedVault.secrets)) {
            return;
          }
          if (loadedVault.fallbackEnvelope) {
            cloudFallbackVaultRef.current = {
              userId: currentUser.id,
              envelope: loadedVault.fallbackEnvelope,
              metadata: loadedVault.metadata,
            };
          }
          const memSecrets = setLocalSecretsInMemory({
            ...loadedVault.secrets,
            aiApiKeysByProvider: {
              ...(loadedVault.secrets.aiApiKeysByProvider || {}),
              ...(getLocalSecrets().aiApiKeysByProvider || {}),
            },
            aiBackupApiKeysByProvider: {
              ...(loadedVault.secrets.aiBackupApiKeysByProvider || {}),
              ...(getLocalSecrets().aiBackupApiKeysByProvider || {}),
            },
            marketApiKeysByProvider: {
              ...(loadedVault.secrets.marketApiKeysByProvider || {}),
              ...(getLocalSecrets().marketApiKeysByProvider || {}),
            },
            marketBackupApiKeysByProvider: {
              ...(loadedVault.secrets.marketBackupApiKeysByProvider || {}),
              ...(getLocalSecrets().marketBackupApiKeysByProvider || {}),
            },
          });
          setLocalVaultRev((r) => r + 1);
          void persistDeviceSecrets(memSecrets);

          const curSettings = settingsRef.current;
          const vMeta = loadedVault.metadata || {};
          const nextWithMeta: UserSettings = {
            ...curSettings,
            aiConfig: {
              ...curSettings.aiConfig,
              ...(vMeta.aiProvider ? { provider: vMeta.aiProvider as any } : {}),
              ...(vMeta.aiModel ? { model: vMeta.aiModel } : {}),
              ...(vMeta.aiBaseUrl !== undefined ? { baseUrl: vMeta.aiBaseUrl } : {}),
            },
            ...(curSettings.marketDataConfig
              ? {
                  marketDataConfig: {
                    ...curSettings.marketDataConfig,
                    ...(vMeta.marketProvider ? { provider: vMeta.marketProvider as any } : {}),
                    ...(vMeta.oandaAccountId !== undefined ? { oandaAccountId: vMeta.oandaAccountId } : {}),
                    ...(vMeta.oandaEnv ? { oandaEnv: vMeta.oandaEnv } : {}),
                  },
                }
              : {}),
            ...(curSettings.calendarConfig
              ? {
                  calendarConfig: {
                    ...curSettings.calendarConfig,
                    ...(vMeta.calendarProvider !== undefined ? { providerName: vMeta.calendarProvider } : {}),
                    ...(vMeta.calendarUrl !== undefined ? { feedUrl: vMeta.calendarUrl } : {}),
                  },
                }
              : {}),
          };

          const hydrated = resolveProviderSecretsIntoSettings(nextWithMeta, memSecrets);
          settingsRef.current = hydrated;
          setSettings(hydrated);
          if (hydrated.calendarConfig?.feedUrl) {
            void refreshCalendar(hydrated);
          }
        });

      if (shouldRedirectOnLogin) {
        setActiveTab('dashboard');
      }
      hasHandledInitialSessionRedirectRef.current = true;
    };

    activeClient.auth
      .getSession()
      .then(({ data: { session } }) => {
        if (cancelled) return;
        const currentUser = session?.user ?? null;
        userRef.current = currentUser;
        setUser(currentUser);
        if (currentUser) {
          handleAuthenticatedSessionUser(
            currentUser,
            activeTabRef.current === 'login' && !hasHandledInitialSessionRedirectRef.current
          );
        } else {
          hasHandledInitialSessionRedirectRef.current = false;
          if (!PUBLIC_AUTH_EXEMPT_TABS.includes(activeTabRef.current)) {
            setActiveTab('login');
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsAuthChecking(false);
      });

    const {
      data: { subscription },
    } = activeClient.auth.onAuthStateChange((event, session) => {
      const currentUser = session?.user ?? null;
      userRef.current = currentUser;
      setUser(currentUser);
      setIsAuthChecking(false);
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
        setIsAuthModalOpen(true);
      }
      if (currentUser) {
        handleAuthenticatedSessionUser(
          currentUser,
          activeTabRef.current === 'login' &&
            (event === 'SIGNED_IN' || !hasHandledInitialSessionRedirectRef.current)
        );
      } else {
        if (event === 'SIGNED_OUT') {
          resetUserSessionStateRef.current({ clearLastAuthUser: true, nextUserId: null });
        }
        hasHandledInitialSessionRedirectRef.current = false;
        setUserProfile(null);
        setCloudSecretsMetadata({});
        setIsPasswordRecovery(false);
        if (!PUBLIC_AUTH_EXEMPT_TABS.includes(activeTabRef.current)) {
          setActiveTab('login');
        }
      }
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [supabaseReadyRev, setActiveTab]);

  const signOutUser = useCallback(async () => {
    try {
      const headers = await getAuthHeadersAsync();
      if (headers.Authorization) {
        await fetch(resolveBackendApiUrl('/api/auth/logout'), {
          method: 'POST',
          headers,
        }).catch(() => {});
      }
    } catch {}
    const activeClient = supabaseMod.supabase;
    if (activeClient && typeof activeClient.auth?.signOut === 'function') {
      try {
        await activeClient.auth.signOut();
      } catch (err) {
        console.warn('[ODIN:auth] Sign-out warning:', err);
      }
    }
    try {
      sessionStorage.removeItem('odin_session_started_at');
      sessionStorage.removeItem('odin_last_activity_at');
    } catch {}
    resetUserSessionStateRef.current({ clearLastAuthUser: true, nextUserId: null });
    hasHandledInitialSessionRedirectRef.current = false;
    userRef.current = null;
    setUser(null);
    setUserProfile(null);
    setCloudSecretsMetadata({});
    setIsPasswordRecovery(false);
    setActiveTab('login');
  }, [setActiveTab]);

  // Client-side mirror of 24h max session & 1h idle auto-logout (bypassed when persistent login is enabled)
  useEffect(() => {
    if (!user || typeof window === 'undefined') return;
    const keepLoggedIn =
      typeof settings.keepMeLoggedIn === 'boolean'
        ? settings.keepMeLoggedIn
        : readKeepMeLoggedInPreference();

    if (keepLoggedIn) {
      try {
        sessionStorage.removeItem('odin_session_started_at');
        sessionStorage.removeItem('odin_last_activity_at');
      } catch {}
      return;
    }

    const MAX_SESSION_MS = 24 * 60 * 60 * 1000;
    const IDLE_TIMEOUT_MS = 60 * 60 * 1000;
    const now = Date.now();
    try {
      if (!sessionStorage.getItem('odin_session_started_at')) {
        sessionStorage.setItem('odin_session_started_at', String(now));
      }
      sessionStorage.setItem('odin_last_activity_at', String(now));
    } catch {}

    const markActive = () => {
      try {
        sessionStorage.setItem('odin_last_activity_at', String(Date.now()));
      } catch {}
    };

    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
    events.forEach((evt) => window.addEventListener(evt, markActive, { passive: true }));

    const timer = window.setInterval(() => {
      try {
        const startedAt = Number(sessionStorage.getItem('odin_session_started_at') || now);
        const lastActive = Number(sessionStorage.getItem('odin_last_activity_at') || now);
        const elapsed = Date.now();
        if (elapsed - startedAt > MAX_SESSION_MS || elapsed - lastActive > IDLE_TIMEOUT_MS) {
          void signOutUser();
        }
      } catch {}
    }, 60_000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, markActive));
      window.clearInterval(timer);
    };
  }, [user, settings.keepMeLoggedIn, signOutUser]);

  useEffect(() => {
    if (isAuthChecking) return;
    if (supabaseMod.isSupabaseConfigured && !user) return;
    void refreshCalendar(settingsRef.current);
  }, [isAuthChecking, user, supabaseReadyRev]);

  // First-time user onboarding tutorial modal state
  const [isTutorialOpen, setIsTutorialOpen] = useState(false);
  const autoCheckedTutorialUserRef = useRef<string | null>(null);

  const openTutorial = useCallback(() => {
    setIsTutorialOpen(true);
  }, []);

  const closeTutorial = useCallback((options?: { markCompleted?: boolean; skipped?: boolean }) => {
    setIsTutorialOpen(false);
    if (options?.markCompleted !== false) {
      const uid = userRef.current?.id ?? null;
      writeTutorialCompletion(uid, { skipped: options?.skipped });
      if (Number(settingsRef.current.onboardingCompletedVersion || 0) < TUTORIAL_VERSION) {
        updateSettings({ onboardingCompletedVersion: TUTORIAL_VERSION });
      }
    }
  }, []);

  const completeTutorial = useCallback(() => {
    closeTutorial({ markCompleted: true, skipped: false });
  }, [closeTutorial]);

  useEffect(() => {
    if (isAuthChecking) return;
    if (!user?.id) return;
    if (autoCheckedTutorialUserRef.current === user.id) return;
    autoCheckedTutorialUserRef.current = user.id;

    const localCompletion = readTutorialCompletion(user.id);
    const cloudVersion = Number(settingsRef.current.onboardingCompletedVersion || 0);
    if (shouldAutoShowTutorial(localCompletion, TUTORIAL_VERSION) && cloudVersion < TUTORIAL_VERSION) {
      setIsTutorialOpen(true);
    }
  }, [isAuthChecking, user?.id]);

  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void | Promise<void>;
  } | null>(null);

  // Offload any legacy inline data: screenshots into IndexedDB once and sanitize localStorage index
  useEffect(() => {
    if (trades.length === 0) return;
    let cancelled = false;
    offloadLegacyTradeMediaToIDB(trades)
      .then(({ updated, migratedCount }) => {
        if (cancelled || migratedCount === 0) return;
        commitTrades(updated);
        saveTradesBatchToIDB(updated).catch(() => {});
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist trades to localStorage (media binaries live in IndexedDB/Supabase Storage, never localStorage)
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_TRADES, JSON.stringify(sanitizeTradesForLocalStorage(trades)));
    } catch (e) {
      console.error('Failed to sync trades to localStorage', e);
    }
  }, [trades]);

  const setDefaultRiskPercent = (val: number) => {
    const clamped = Math.min(Math.max(val, 0.25), 2.0);
    setDefaultRiskPercentState(clamped);
    try {
      localStorage.setItem(STORAGE_KEY_RISK, String(clamped));
    } catch {}
    const saveAppState = getDbOptionalFn<typeof dbMod.saveAppStateToIDB>('saveAppStateToIDB');
    if (saveAppState) {
      void saveAppState(APP_STATE_KEYS.DEFAULT_RISK, clamped, Date.now());
    }
  };

  // Single source of truth metrics computation via calculateMetrics
  const metrics = useMemo<StrategyPerformanceMetrics>(() => {
    const accountTrades = trades.filter(
      (t) => !isScoutTestTrade(t) && (!t.accountId || t.accountId === activeAccountId)
    );
    const initialBalance = activeAccount ? activeAccount.initialBalance : 50000;
    const cashFlowTxs = (activeAccount?.transactions || []).filter(
      (tx): tx is { id: string; accountId: string; amount: number; type: 'DEPOSIT' | 'WITHDRAWAL'; timestamp: number } =>
        tx.type === 'DEPOSIT' || tx.type === 'WITHDRAWAL'
    );
    const calc = calculateMetrics(accountTrades, initialBalance, {
      minConfluenceRequired: settings.minConfluenceRequired,
      maxDailyLosses: settings.maxDailyLosses,
      maxDailyTrades: settings.maxDailyTrades,
      timezone: settings.timezone,
      rolloverHourUTC: settings.rolloverHourUTC,
      transactions: cashFlowTxs,
    });

    return {
      totalTrades: calc.totalTrades,
      winCount: calc.winCount,
      lossCount: calc.lossCount,
      beCount: calc.beCount,
      openCount: calc.openTradesCount,
      winRate: calc.winRate,
      netR: calc.netR,
      netPnLUSD: calc.netPnLUSD,
      profitFactor: calc.profitFactor,
      avgWinR: calc.avgWinR,
      avgLossR: calc.avgLossR,
      expectancyR: calc.expectancyR,
      maxDrawdownR: calc.maxDrawdownR,
      maxDrawdownPercent: calc.maxDrawdownPercent,
      ruleComplianceRate: calc.ruleComplianceRate,
      todayTradesCount: calc.todayTradesCount,
      todayLossCount: calc.todayLossCount,
      todayPnLUSD: calc.todayPnLUSD,
      isDailyLossCapTripped: calc.isDailyLossCapTripped,
      isDailyTradeCapReached: calc.isDailyTradeCapReached,
    };
  }, [trades, activeAccountId, activeAccount, settings]);

  // Compute Prop Firm Compliance Metrics for active account
  const propFirmMetrics = useMemo<PropFirmEvaluationMetrics | null>(() => {
    if (!activeAccount || activeAccount.type !== 'PROP_FIRM' || !activeAccount.propFirmConfig) {
      return null;
    }

    const config = activeAccount.propFirmConfig;
    const initial = activeAccount.initialBalance || 100000;
    const current = activeAccount.currentBalance;
    const netPnL = current - initial;

    const targetProfitPct = config.targetProfitPct || 10.0;
    const targetProfitUSD = (initial * targetProfitPct) / 100;
    const targetEquity = config.targetEquity || initial + targetProfitUSD;
    const currentProfitPct = Number(((netPnL / initial) * 100).toFixed(2));
    const profitTargetProgressPct = Math.min(
      100,
      Math.max(0, Number(((netPnL / targetProfitUSD) * 100).toFixed(1)))
    );

    const maxDailyLossPct = config.maxDailyLossPct || 5.0;
    const maxDailyLossUSD = (initial * maxDailyLossPct) / 100;
    const todayLossUSD = Math.abs(Math.min(0, metrics.todayPnLUSD));
    const dailyLossRemainingUSD = Math.max(0, maxDailyLossUSD - todayLossUSD);
    const isDailyLossBreached = todayLossUSD >= maxDailyLossUSD;

    const maxTotalDrawdownPct = config.maxTotalDrawdownPct || 10.0;
    const maxTotalDrawdownUSD = (initial * maxTotalDrawdownPct) / 100;
    const maxLossUSD = Math.abs(Math.min(0, netPnL));
    const totalDrawdownRemainingUSD = Math.max(0, maxTotalDrawdownUSD - maxLossUSD);
    const isTotalDrawdownBreached = maxLossUSD >= maxTotalDrawdownUSD;

    let status: PropFirmStatus = config.status || 'ACTIVE';
    let breachReason: string | null = null;

    if (isDailyLossBreached) {
      status = 'BREACHED';
      breachReason = `Daily loss limit of $${maxDailyLossUSD.toLocaleString()} breached (Today: -$${todayLossUSD.toLocaleString()})`;
    } else if (isTotalDrawdownBreached) {
      status = 'BREACHED';
      breachReason = `Max total drawdown limit of $${maxTotalDrawdownUSD.toLocaleString()} breached (Current loss: -$${maxLossUSD.toLocaleString()})`;
    } else if (current >= targetEquity) {
      status = 'PASSED';
    }

    return {
      targetEquity,
      targetProfitUSD,
      targetProfitPct,
      currentProfitPct,
      profitTargetProgressPct,
      maxDailyLossUSD,
      dailyLossUsedUSD: todayLossUSD,
      dailyLossRemainingUSD,
      isDailyLossBreached,
      maxTotalDrawdownUSD,
      totalDrawdownUsedUSD: maxLossUSD,
      totalDrawdownRemainingUSD,
      isTotalDrawdownBreached,
      status,
      breachReason,
    };
  }, [activeAccount, metrics.todayPnLUSD]);

  // Modal controls
  const openCreateTradeModal = (prefill?: Partial<Trade>) => {
    setEditingTrade(null);
    setTradeModalPrefill(prefill || null);
    setIsTradeModalOpen(true);
  };

  const openEditTradeModal = (trade: Trade) => {
    setEditingTrade(trade);
    setTradeModalPrefill(null);
    setIsTradeModalOpen(true);
  };

  const closeTradeModal = () => {
    setIsTradeModalOpen(false);
    setEditingTrade(null);
    setTradeModalPrefill(null);
  };

  const openScreenshotModal = (screenshot: TradeScreenshot) => {
    setActiveScreenshotModal({ isOpen: true, screenshot });
  };

  const closeScreenshotModal = () => {
    setActiveScreenshotModal({ isOpen: false, screenshot: null });
  };

  // Hydrate & merge state from IndexedDB on startup (safe against app updates, partial clears & LWW conflicts)
  useEffect(() => {
    let cancelled = false;
    const startGen = sessionGenerationRef.current;
    async function hydrateFromIDB() {
      const isStaleHydration = () => cancelled || sessionGenerationRef.current !== startGen;
      try {
        const getAppState = getDbOptionalFn<typeof dbMod.getAppStateFromIDB>('getAppStateFromIDB');
        const saveAppState = getDbOptionalFn<typeof dbMod.saveAppStateToIDB>('saveAppStateToIDB');

        // 0. Merge deleted-record tombstones across localStorage & IndexedDB first
        let mergedTombstones = tombstonesRef.current;
        if (getAppState) {
          const idbTombRec = await getAppState<DeletedTombstones>(APP_STATE_KEYS.TOMBSTONES);
          if (isStaleHydration()) return;
          if (idbTombRec?.value) {
            mergedTombstones = mergeTombstones(mergedTombstones, idbTombRec.value);
            tombstonesRef.current = mergedTombstones;
            try {
              localStorage.setItem(STORAGE_KEY_TOMBSTONES, JSON.stringify(mergedTombstones));
            } catch {}
          } else if (
            Object.keys(mergedTombstones.trades).length > 0 ||
            Object.keys(mergedTombstones.accounts).length > 0 ||
            Object.keys(mergedTombstones.strategies).length > 0
          ) {
            saveAppState && void saveAppState(APP_STATE_KEYS.TOMBSTONES, mergedTombstones, Date.now());
          }
        }
        if (isStaleHydration()) return;

        // 1. Hydrate/recover settings & UI preferences from IDB app_state if newer or missing in localStorage
        if (getAppState) {
          const idbSettingsRec = await getAppState<UserSettings>(APP_STATE_KEYS.SETTINGS);
          if (isStaleHydration()) return;
          const localTs = settingsUpdatedAtRef.current;
          const hasLocalSettings = (() => {
            try {
              return Boolean(localStorage.getItem(STORAGE_KEY_SETTINGS));
            } catch {
              return false;
            }
          })();

          if (idbSettingsRec?.value && (!hasLocalSettings || Number(idbSettingsRec.updatedAt ?? 0) > localTs)) {
            const safeRestored = hydrateSettingsWithDefaults(idbSettingsRec.value);
            const memSecrets = getLocalSecrets();
            const restoredWithMem: UserSettings =
              !serverVaultAvailableRef.current
                ? resolveProviderSecretsIntoSettings(safeRestored, memSecrets)
                : safeRestored;
            const restoredTs = Number(idbSettingsRec.updatedAt ?? Date.now());
            settingsRef.current = restoredWithMem;
            settingsUpdatedAtRef.current = restoredTs;
            setSettings(restoredWithMem);
            try {
              localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(safeRestored));
              localStorage.setItem(STORAGE_KEY_SETTINGS_UPDATED_AT, String(restoredTs));
            } catch {}
          } else if (hasLocalSettings && saveAppState && (!idbSettingsRec || localTs > Number(idbSettingsRec.updatedAt ?? 0))) {
            void saveAppState(APP_STATE_KEYS.SETTINGS, stripSecretsFromSettings(settingsRef.current), localTs || Date.now());
          }

          const idbPairsRec = await getAppState<string[]>(APP_STATE_KEYS.PAIRS);
          if (isStaleHydration()) return;
          if (idbPairsRec?.value && Array.isArray(idbPairsRec.value) && idbPairsRec.value.length > 0) {
            setAvailablePairs((prev) => {
              const merged = Array.from(new Set([...DEFAULT_PAIRS, ...prev, ...idbPairsRec.value]));
              try {
                localStorage.setItem(STORAGE_KEY_PAIRS, JSON.stringify(merged));
              } catch {}
              return merged;
            });
          } else if (saveAppState) {
            void saveAppState(APP_STATE_KEYS.PAIRS, availablePairs, Date.now());
          }

          const idbRiskRec = await getAppState<number>(APP_STATE_KEYS.DEFAULT_RISK);
          if (isStaleHydration()) return;
          if (idbRiskRec?.value !== undefined && Number.isFinite(Number(idbRiskRec.value)) && !localStorage.getItem(STORAGE_KEY_RISK)) {
            setDefaultRiskPercentState(Number(idbRiskRec.value));
          }
        }
        if (isStaleHydration()) return;

        // 2. Non-destructive LWW merge for Trades
        const idbTrades = await getAllTradesFromIDB();
        if (isStaleHydration()) return;
        const normalizedIdbTrades = filterOutDeleted(normalizeStoredTrades(idbTrades), mergedTombstones.trades);
        const currentTrades = filterOutDeleted(tradesRef.current, mergedTombstones.trades);
        if (normalizedIdbTrades.length > 0 || currentTrades.length !== tradesRef.current.length) {
          const mergedTrades = mergeByUpdatedAt(currentTrades, normalizedIdbTrades);
          commitTrades(mergedTrades);
          try {
            localStorage.setItem(STORAGE_KEY_TRADES, JSON.stringify(sanitizeTradesForLocalStorage(mergedTrades)));
          } catch {}
        }

        // 3. Non-destructive LWW merge for Accounts
        const idbAccounts = await getAllAccountsFromIDB();
        if (isStaleHydration()) return;
        const validIdbAccs = filterOutDeleted(sanitizeAccountsForStorage(idbAccounts), mergedTombstones.accounts);
        if (validIdbAccs.length > 0) {
          const mergedAccs = mergeByUpdatedAt(
            filterOutDeleted(rawAccountsRef.current, mergedTombstones.accounts),
            validIdbAccs
          );
          if (mergedAccs.length > 0) {
            commitAccounts(mergedAccs);
            if (!mergedAccs.some((a) => a.id === activeAccountIdRef.current)) {
              activeAccountIdRef.current = mergedAccs[0].id;
              setActiveAccountId(mergedAccs[0].id);
            }
          }
        }

        // 4. Non-destructive LWW merge for Strategies
        const idbStrategies = await getAllStrategiesFromIDB();
        if (isStaleHydration()) return;
        if (idbStrategies && idbStrategies.length > 0) {
          const mergedStrats = mergeStrategiesByTimestamp(
            strategiesRef.current as Array<CustomStrategy & { updatedAt?: number }>,
            idbStrategies as Array<CustomStrategy & { updatedAt?: number }>,
            mergedTombstones.strategies
          );
          if (mergedStrats.length > 0) {
            strategiesRef.current = mergedStrats;
            setStrategies(mergedStrats);
            if (!mergedStrats.some((s) => s.id === activeStrategyIdRef.current)) {
              activeStrategyIdRef.current = mergedStrats[0].id;
              setActiveStrategyId(mergedStrats[0].id);
            }
          }
        }

        // 5. Restore active selections from IDB if missing in localStorage at boot
        if (getAppState) {
          const idbActiveAcc = await getAppState<string>(APP_STATE_KEYS.ACTIVE_ACCOUNT_ID);
          if (isStaleHydration()) return;
          if (idbActiveAcc?.value && !hadPersistedActiveAccAtBootRef.current) {
            if (rawAccountsRef.current.some((a) => a.id === idbActiveAcc.value)) {
              activeAccountIdRef.current = idbActiveAcc.value;
              setActiveAccountId(idbActiveAcc.value);
              try {
                localStorage.setItem(STORAGE_KEY_ACTIVE_ACC_ID, idbActiveAcc.value);
              } catch {}
            }
          }
          const idbActiveStrat = await getAppState<string>(APP_STATE_KEYS.ACTIVE_STRATEGY_ID);
          if (isStaleHydration()) return;
          if (idbActiveStrat?.value && !hadPersistedActiveStratAtBootRef.current) {
            if (strategiesRef.current.some((s) => s.id === idbActiveStrat.value)) {
              activeStrategyIdRef.current = idbActiveStrat.value;
              setActiveStrategyId(idbActiveStrat.value);
              try {
                localStorage.setItem(STORAGE_KEY_ACTIVE_STRAT_ID, idbActiveStrat.value);
              } catch {}
            }
          }
        }
        idbHydrationDoneRef.current = true;
      } catch (err) {
        idbHydrationDoneRef.current = true;
        console.error('Failed to hydrate from IndexedDB:', err);
      }
    }
    hydrateFromIDB();
    return () => {
      cancelled = true;
    };
  }, []);

  // Sync changes across open browser tabs cleanly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleStorageSync = (e: StorageEvent) => {
      if (!e.key || !e.newValue) return;
      try {
        if (e.key === STORAGE_KEY_SETTINGS) {
          const parsed = hydrateSettingsWithDefaults(JSON.parse(e.newValue));
          const otherTs = Number(localStorage.getItem(STORAGE_KEY_SETTINGS_UPDATED_AT) || '0');
          if (otherTs >= settingsUpdatedAtRef.current) {
            settingsUpdatedAtRef.current = otherTs;
            settingsRef.current = parsed;
            setSettings(parsed);
          }
        } else if (e.key === STORAGE_KEY_TRADES) {
          const parsed = filterOutDeleted(normalizeStoredTrades(JSON.parse(e.newValue)), tombstonesRef.current.trades);
          commitTrades(mergeByUpdatedAt(tradesRef.current, parsed));
        } else if (e.key === STORAGE_KEY_ACCOUNTS) {
          const parsed = filterOutDeleted(sanitizeAccountsForStorage(JSON.parse(e.newValue)), tombstonesRef.current.accounts);
          if (parsed.length > 0) commitAccounts(mergeByUpdatedAt(rawAccountsRef.current, parsed));
        } else if (e.key === STORAGE_KEY_STRATEGIES) {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const merged = mergeStrategiesByTimestamp(
              strategiesRef.current as Array<CustomStrategy & { updatedAt?: number }>,
              parsed,
              tombstonesRef.current.strategies
            );
            strategiesRef.current = merged;
            setStrategies(merged);
          }
        } else if (e.key === STORAGE_KEY_PAIRS) {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) {
            setAvailablePairs(Array.from(new Set([...DEFAULT_PAIRS, ...parsed])));
          }
        }
      } catch {}
    };
    window.addEventListener('storage', handleStorageSync);
    return () => window.removeEventListener('storage', handleStorageSync);
  }, []);

  // Sync accounts and strategies to IndexedDB when modified
  useEffect(() => {
    if (accounts.length > 0) {
      saveAccountsBatchToIDB(accounts);
    }
  }, [accounts]);

  useEffect(() => {
    if (strategies.length > 0) {
      strategies.forEach((s) => saveStrategyToIDB(s));
    }
  }, [strategies]);

  // CRUD actions
  const addTrade = (
    tradeData: Omit<Trade, 'id' | 'createdAt' | 'updatedAt' | 'ruleComplianceScore'>,
    options?: { overrideReason?: string }
  ) => {
    const targetAccId = tradeData.accountId || activeAccountIdRef.current;
    const currentAccount = getDerivedAccountById(targetAccId, tradesRef.current);
    const currentStrategy =
      strategiesRef.current.find((s) => s.id === (tradeData.strategyId || activeStrategyIdRef.current)) ||
      activeStrategy;

    const gateEval = evaluateGates(tradeData, {
      account: currentAccount,
      strategy: currentStrategy,
      settings: settingsRef.current,
      existingTrades: tradesRef.current,
      overrideReason: options?.overrideReason,
    });

    if (!gateEval.allowed) {
      const errMessage = `Risk Gate Block: ${gateEval.violations.join('; ')}`;
      throw new Error(errMessage);
    }

    const complianceScore = Object.values(tradeData.rules || {}).filter(Boolean).length;
    const now = Date.now();
    const resolvedOverrides: GateOverride[] | undefined =
      gateEval.resolvedOverrides && gateEval.resolvedOverrides.length > 0
        ? gateEval.resolvedOverrides
        : tradeData.gateOverrides;

    const newTrade: Trade = {
      ...tradeData,
      accountId: targetAccId,
      id: `tr-user-${now.toString(36)}-${Math.random().toString(36).substring(2, 6)}`,
      ruleComplianceScore: complianceScore,
      ...(resolvedOverrides && resolvedOverrides.length > 0 ? { gateOverrides: resolvedOverrides } : {}),
      ...(tradeData.status === 'OPEN' && !tradeData.isBacktest
        ? {
            tracking:
              tradeData.tracking ??
              createInitialTrackingState(
                {
                  pair: tradeData.pair,
                  direction: tradeData.direction,
                  entryPrice: tradeData.entryPrice,
                  stopLossPrice: tradeData.stopLossPrice,
                  takeProfitPrice: tradeData.takeProfitPrice,
                  createdAt: now,
                },
                now
              ),
          }
        : {}),
      createdAt: now,
      updatedAt: now,
      createdAtMicros: nowMicrosIso(),
      updatedAtMicros: nowMicrosIso(),
    };

    const nextTrades = [newTrade, ...tradesRef.current];
    commitTrades(nextTrades);
    saveTradeToIDB(newTrade);

    const activeUser = userRef.current;
    if (activeUser && isSupabaseConfigured && supabase) {
      const record = tradeToDbRecord(newTrade, activeUser.id);
      supabase.from('trades').insert(record).then(({ error }) => {
        if (error) reportCloudSyncError('Supabase addTrade sync error', error);
      });
    }

    const tiltWarn = evaluateImmediateTiltWarning(
      newTrade,
      nextTrades,
      settingsRef.current.preTradingChecklist
    );
    if (tiltWarn) {
      pushNotification({
        category: 'COACH',
        severity: tiltWarn.severity,
        title: tiltWarn.title,
        message: tiltWarn.message,
        dedupeKey: `coach-warn:${newTrade.id}:${tiltWarn.title}`,
        actionLabel: 'Open AI Coach',
        actionTab: 'analytics',
        actionTradeId: newTrade.id,
      });
    }

    return newTrade;
  };

  const batchAddTrades = (tradesData: Omit<Trade, 'id' | 'createdAt' | 'updatedAt' | 'ruleComplianceScore'>[]): Trade[] => {
    const now = Date.now();
    const createdTrades: Trade[] = tradesData.map((tradeData, idx) => {
      const complianceScore = Object.values(tradeData.rules || {}).filter(Boolean).length;
      return {
        ...tradeData,
        accountId: tradeData.accountId || activeAccountIdRef.current,
        id: `bt-ai-${now.toString(36)}-${idx}-${Math.random().toString(36).substring(2, 6)}`,
        ruleComplianceScore: complianceScore,
        createdAt: now + idx,
        updatedAt: now + idx,
      };
    });

    const nextTrades = [...createdTrades, ...tradesRef.current];
    commitTrades(nextTrades);
    saveTradesBatchToIDB(createdTrades);

    const activeUser = userRef.current;
    if (activeUser && isSupabaseConfigured && supabase) {
      const realRecords = createdTrades
        .filter((t) => t.source !== 'AI_HYPOTHETICAL')
        .map((t) => tradeToDbRecord(t, activeUser.id));
      if (realRecords.length > 0) {
        supabase.from('trades').insert(realRecords).then(({ error }) => {
          if (error) reportCloudSyncError('Supabase batchAddTrades sync error', error);
        });
      }
    }

    return createdTrades;
  };

  const updateTrade = (id: string, updates: Partial<Trade>): Trade | null => {
    const target = tradesRef.current.find((t) => t.id === id);
    if (!target) return null;

    const nowTs = Date.now();
    const nowMicro = nowMicrosIso();
    const isClosing =
      updates.status && updates.status !== 'OPEN' && target.status === 'OPEN';
    const merged: Trade = {
      ...target,
      ...updates,
      updatedAt: nowTs,
      updatedAtMicros: nowMicro,
      ...(isClosing ? { closedAtMicros: nowMicro } : {}),
    };
    if (updates.rules) {
      merged.ruleComplianceScore = Object.values(updates.rules || {}).filter(Boolean).length;
    }

    const nextTrades = tradesRef.current.map((t) => (t.id === id ? merged : t));
    commitTrades(nextTrades);
    saveTradeToIDB(merged);

    const activeUser = userRef.current;
    if (activeUser && isSupabaseConfigured && supabase) {
      const record = tradeToDbRecord(merged, activeUser.id);
      supabase.from('trades').update(record).eq('id', id).eq('user_id', activeUser.id).then(({ error }) => {
        if (error) reportCloudSyncError('Supabase updateTrade sync error', error);
      });
    }

    return merged;
  };

  const deleteTrade = (id: string) => {
    const now = Date.now();
    const nextTrades = tradesRef.current.filter((t) => t.id !== id);
    commitTrades(nextTrades);
    deleteTradeFromIDB(id);
    persistTombstones({
      ...tombstonesRef.current,
      trades: { ...tombstonesRef.current.trades, [id]: now },
    });

    const activeUser = userRef.current;
    if (activeUser && isSupabaseConfigured && supabase) {
      supabase.from('trades').delete().eq('id', id).eq('user_id', activeUser.id).then(({ error }) => {
        if (error) reportCloudSyncError('Supabase deleteTrade sync error', error);
      });
    }
  };

  const executeClearBacktestTrades = () => {
    const now = Date.now();
    const removed = tradesRef.current.filter((t) => t.isBacktest);
    const nextTrades = tradesRef.current.filter((t) => !t.isBacktest);
    commitTrades(nextTrades);
    const nextTombTrades = { ...tombstonesRef.current.trades };
    removed.forEach((t) => {
      deleteTradeFromIDB(t.id);
      nextTombTrades[t.id] = now;
    });
    persistTombstones({ ...tombstonesRef.current, trades: nextTombTrades });

    const activeUser = userRef.current;
    if (activeUser && isSupabaseConfigured && supabase) {
      supabase.from('trades').delete().eq('user_id', activeUser.id).eq('is_backtest', true).then(({ error }) => {
        if (error) reportCloudSyncError('Supabase clearBacktestTrades sync error', error);
      });
    }
  };

  const clearBacktestTrades = (skipConfirm: boolean = false) => {
    if (skipConfirm) {
      executeClearBacktestTrades();
      return;
    }
    setPendingConfirm({
      title: 'Remove Simulated & Backtest Trades',
      message: 'Remove all simulated & backtest trades from the dataset? (Live journal entries will be preserved)',
      confirmLabel: 'Remove Simulated Trades',
      onConfirm: executeClearBacktestTrades,
    });
  };

  const [isTrackingPolling, setIsTrackingPolling] = useState(false);
  const [lastTrackerPollAt, setLastTrackerPollAt] = useState<number | null>(null);
  const [trackerFeedStatus, setTrackerFeedStatus] = useState<TrackerFeedStatus>('IDLE');
  const [trackerError, setTrackerError] = useState<string | null>(null);
  const [isLabTrackingPolling, setIsLabTrackingPolling] = useState(false);
  const [lastLabPollAt, setLastLabPollAt] = useState<number | null>(null);
  const [labFeedStatus, setLabFeedStatus] = useState<TrackerFeedStatus>('IDLE');
  const [labFeedError, setLabFeedError] = useState<string | null>(null);
  const [lastLabKeySlot, setLastLabKeySlot] = useState<MarketKeySlot | null>(null);
  const [recentAutoClosedNotices, setRecentAutoClosedNotices] = useState<ActiveTradeAutoCloseNotice[]>([]);
  const isTrackingPollInFlightRef = useRef(false);
  const isLabTrackingPollInFlightRef = useRef(false);

  const activeOpenTrades = useMemo(
    () => trades.filter((t) => t.status === 'OPEN' && !t.isBacktest),
    [trades]
  );
  const activeRegularOpenTradesCount = useMemo(
    () => activeOpenTrades.filter((t) => !isScoutTestTrade(t)).length,
    [activeOpenTrades]
  );
  const activeLabOpenTradesCount = useMemo(
    () => activeOpenTrades.filter((t) => isScoutTestTrade(t)).length,
    [activeOpenTrades]
  );
  const isDedicatedScoutDualKey = isTwelveDataDedicatedDualKeyActive(settings);

  const dismissAutoClosedNotice = (id: string) => {
    setRecentAutoClosedNotices((prev) => prev.filter((n) => n.id !== id));
  };

  const autoLogTradeOutcome = (
    tradeId: string,
    outcome: 'WIN' | 'LOSS' | 'BREAKEVEN',
    customExitPrice?: number,
    customNote?: string,
    options?: {
      exitReason?: 'TP_HIT' | 'SL_HIT' | 'BE_HIT' | 'MANUAL_CLOSE';
      suppressNotice?: boolean;
      tracking?: Trade['tracking'];
    }
  ): Trade | null => {
    const currentTrades = tradesRef.current;
    const target = currentTrades.find((t) => t.id === tradeId);
    if (!target) return null;

    const nowMs = Date.now();
    const nowISO = new Date(nowMs).toISOString().substring(0, 16).replace('T', ' ');
    const hasCustomExit =
      typeof customExitPrice === 'number' && Number.isFinite(customExitPrice) && customExitPrice > 0;
    const exitPrice = hasCustomExit
      ? customExitPrice
      : outcome === 'WIN'
      ? target.takeProfitPrice
      : outcome === 'LOSS'
      ? target.stopLossPrice
      : target.entryPrice;

    let realizedR = 0;
    if (hasCustomExit) {
      if (options?.exitReason === 'BE_HIT' || (outcome === 'BREAKEVEN' && Math.abs(exitPrice - target.entryPrice) <= 1e-9)) {
        realizedR = 0.0;
      } else {
        realizedR = computeRAtPrice(target, exitPrice);
      }
    } else {
      if (outcome === 'WIN') realizedR = target.projectedRR;
      else if (outcome === 'LOSS') realizedR = -1.0;
      else realizedR = 0.0;
    }

    const currentAccount = getDerivedAccountById(target.accountId || activeAccountIdRef.current, currentTrades);
    const currentBalance = getAccountCurrentBalance(currentAccount, currentTrades);
    const riskUsd = target.riskAmountUSD || (currentBalance * (target.riskPercentage || 1.0)) / 100;
    const pnlUSD = Math.round(realizedR * riskUsd * 100) / 100;

    const formattedExit = formatPriceByPair(target.pair, exitPrice);
    const defaultNoteBody = `Resolved as ${outcome} @ ${formattedExit} (${realizedR > 0 ? '+' : ''}${realizedR}R | ${pnlUSD >= 0 ? '+$' : '-$'}${Math.abs(pnlUSD)}).`;
    const logEntry = customNote
      ? `\n\n[AUTO-LOGGED OUTCOME - ${nowISO} UTC]: ${customNote}`
      : `\n\n[AUTO-LOGGED OUTCOME - ${nowISO} UTC]: ${defaultNoteBody}`;

    const finalizedTracking =
      options?.tracking ??
      finalizeTrackingOnClose(target, {
        outcome,
        exitPrice,
        realizedR,
        exitReason:
          options?.exitReason ??
          (outcome === 'WIN' ? 'TP_HIT' : outcome === 'LOSS' ? 'SL_HIT' : 'BE_HIT'),
        nowMs,
        note: customNote || defaultNoteBody,
      });

    const resolvedTrade: Trade = {
      ...target,
      status: outcome,
      exitPrice,
      realizedR,
      pnlUSD,
      tracking: finalizedTracking,
      notes: (target.notes ? `${target.notes}${logEntry}` : logEntry).trim(),
      updatedAt: nowMs,
      updatedAtMicros: nowMicrosIso(),
      closedAtMicros: nowMicrosIso(),
    };

    const nextTrades = currentTrades.map((t) => (t.id === tradeId ? resolvedTrade : t));
    commitTrades(nextTrades);
    Promise.resolve(saveTradeToIDB(resolvedTrade)).catch(() => {});

    if (userRef.current && isSupabaseConfigured && supabase) {
      const record = tradeToDbRecord(resolvedTrade, userRef.current.id);
      supabase.from('trades').update(record).eq('id', tradeId).eq('user_id', userRef.current.id).then(({ error }) => {
        if (error) reportCloudSyncError('Supabase autoLog outcome sync error', error);
      });
    }

    if (!options?.suppressNotice && !target.isBacktest) {
      const notice: ActiveTradeAutoCloseNotice = {
        id: `acn-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        tradeId,
        pair: target.pair,
        direction: target.direction,
        outcome,
        exitPrice,
        realizedR,
        pnlUSD,
        summary: customNote || defaultNoteBody,
        closedAt: nowMs,
      };
      setRecentAutoClosedNotices((prev) => [notice, ...prev].slice(0, 5));

      const isScoutTest = target.source === SCOUT_TRADE_SOURCE_TEST;
      pushNotification({
        category: isScoutTest ? 'SCOUT' : 'TRADE',
        ...(isScoutTest ? { scoutEvent: 'OUTCOME' as const } : {}),
        severity: outcome === 'WIN' ? 'success' : outcome === 'LOSS' ? 'warning' : 'info',
        title: `${isScoutTest ? '[Research Lab] ' : ''}${target.direction} ${target.pair} Closed (${outcome})`,
        message: `${realizedR > 0 ? `+${realizedR}` : realizedR}R (${pnlUSD >= 0 ? `+$${pnlUSD}` : `-$${Math.abs(pnlUSD)}`}) @ ${formattedExit}`,
        dedupeKey: `trade-close:${tradeId}:${outcome}`,
        actionLabel: isScoutTest ? 'Open Scout Lab' : 'Open AI Debrief',
        actionTab: isScoutTest ? 'scout' : 'analytics',
        actionTradeId: tradeId,
      });
    }

    return resolvedTrade;
  };

  const autoLogScoutTrade = (
    alert: ScoutAlert,
    mode: ScoutAutoLogMode,
    options?: { overrideReason?: string; silent?: boolean }
  ): { trade: Trade; account: TradingAccount; mode: ScoutAutoLogMode; duplicate?: boolean } => {
    const existing = findScoutLoggedTradesForAlert(tradesRef.current, alert.id);
    if (mode === 'TEST' && existing.testTrade) {
      const demoAcc =
        findScoutTestDemoAccount(rawAccountsRef.current) ||
        getDerivedAccountById(existing.testTrade.accountId || activeAccountIdRef.current, tradesRef.current);
      return { trade: existing.testTrade, account: demoAcc, mode, duplicate: true };
    }
    if (mode === 'ACTUAL' && existing.actualTrade) {
      const actAcc = getDerivedAccountById(
        existing.actualTrade.accountId || activeAccountIdRef.current,
        tradesRef.current
      );
      return { trade: existing.actualTrade, account: actAcc, mode, duplicate: true };
    }

    if (mode === 'TEST') {
      let demoAccount = findScoutTestDemoAccount(rawAccountsRef.current);
      if (!demoAccount) {
        demoAccount = createScoutTestDemoAccount({
          userId: userRef.current?.id ?? null,
        });
        const nextAccounts = [...rawAccountsRef.current, demoAccount];
        commitAccounts(nextAccounts);
        syncAccountToCloud(demoAccount);
      }

      const derivedDemo = getDerivedAccountById(demoAccount.id, tradesRef.current);
      const demoBalance = getAccountCurrentBalance(derivedDemo, tradesRef.current);
      const payload = buildScoutAutoLogTradePayload({
        alert,
        mode: 'TEST',
        account: derivedDemo,
        accountBalance: demoBalance,
        riskPercent: settingsRef.current.defaultRiskPercent || defaultRiskPercent || 1.0,
        strategyId: alert.strategyId || activeStrategyIdRef.current,
      });

      const now = Date.now();
      const complianceScore = Object.values(payload.rules || {}).filter(Boolean).length;
      const newTrade: Trade = {
        ...payload,
        accountId: demoAccount.id,
        id: `tr-scout-test-${now.toString(36)}-${Math.random().toString(36).substring(2, 6)}`,
        ruleComplianceScore: complianceScore,
        tracking: createInitialTrackingState(
          {
            pair: payload.pair,
            direction: payload.direction,
            entryPrice: payload.entryPrice,
            stopLossPrice: payload.stopLossPrice,
            takeProfitPrice: payload.takeProfitPrice,
            createdAt: now,
          },
          now
        ),
        createdAt: now,
        updatedAt: now,
        createdAtMicros: nowMicrosIso(),
        updatedAtMicros: nowMicrosIso(),
      };

      const nextTrades = [newTrade, ...tradesRef.current];
      commitTrades(nextTrades);
      Promise.resolve(saveTradeToIDB(newTrade)).catch(() => {});

      const activeUser = userRef.current;
      if (activeUser && isSupabaseConfigured && supabase) {
        const record = tradeToDbRecord(newTrade, activeUser.id);
        supabase.from('trades').insert(record).then(({ error }) => {
          if (error) reportCloudSyncError('Supabase scout test trade sync error', error);
        });
      }

      if (!options?.silent) {
        pushNotification({
          category: 'SCOUT',
          scoutEvent: 'MANUAL_LOG',
          severity: 'info',
          title: `[Research Lab] Logged ${newTrade.direction} ${newTrade.pair}`,
          message: `Auto-tracking live outcome on ${demoAccount.name} (Entry ${formatPriceByPair(newTrade.pair, newTrade.entryPrice)}, 1:${newTrade.projectedRR}R).`,
          dedupeKey: `scout-log-test:${buildScoutAlertTag(alert.id)}`,
          actionLabel: 'Open Scout Lab',
          actionTab: 'scout',
          actionTradeId: newTrade.id,
        });
      }

      // Non-blocking auto-dispatch to connected MT5 DEMO account when enabled
      const liveMt5 = mt5StatusRef.current;
      if (
        liveMt5 &&
        liveMt5.config.enabled &&
        liveMt5.config.mode !== 'NONE' &&
        liveMt5.config.autoDispatchScoutTrades
      ) {
        void dispatchTradeToMt5Ref.current?.(newTrade);
      }

      return { trade: newTrade, account: derivedDemo, mode: 'TEST' };
    }

    const activeTargetId = activeAccountIdRef.current;
    const derivedActive = getDerivedAccountById(activeTargetId, tradesRef.current);
    const activeBalance = getAccountCurrentBalance(derivedActive, tradesRef.current);
    const payload = buildScoutAutoLogTradePayload({
      alert,
      mode: 'ACTUAL',
      account: derivedActive,
      accountBalance: activeBalance,
      riskPercent: settingsRef.current.defaultRiskPercent || defaultRiskPercent || 1.0,
      strategyId: alert.strategyId || activeStrategyIdRef.current,
    });
    const created = addTrade(payload, options);
    return { trade: created, account: derivedActive, mode: 'ACTUAL' };
  };

  const autoLogScoutBatchToLab = (
    alertsList: ScoutAlert[]
  ): {
    loggedCount: number;
    skippedDuplicates: number;
    invalidCount: number;
    account?: TradingAccount;
  } => {
    let loggedCount = 0;
    let skippedDuplicates = 0;
    let invalidCount = 0;
    let labAccount: TradingAccount | undefined = findScoutTestDemoAccount(rawAccountsRef.current);

    for (const alert of alertsList) {
      if (!hasValidScoutGeometry(alert)) {
        invalidCount += 1;
        continue;
      }
      const existing = findScoutLoggedTradesForAlert(tradesRef.current, alert.id);
      if (existing.testTrade) {
        skippedDuplicates += 1;
        continue;
      }
      const result = autoLogScoutTrade(alert, 'TEST', { silent: true });
      labAccount = result.account;
      if (result.duplicate) {
        skippedDuplicates += 1;
      } else {
        loggedCount += 1;
      }
    }

    if (loggedCount > 0) {
      pushNotification({
        category: 'SCOUT',
        scoutEvent: 'BATCH_LOG',
        severity: 'info',
        title: `[Research Lab] Auto-logged ${loggedCount} Scout ${loggedCount === 1 ? 'setup' : 'setups'}`,
        message: `Tracking outcomes automatically on ${labAccount?.name || 'Scout Research Lab (Test Demo)'} (separate from your active account).`,
        dedupeKey: `scout-lab-batch:${Math.floor(Date.now() / 15_000)}:${loggedCount}`,
        actionLabel: 'Open Scout Lab',
        actionTab: 'scout',
      });
    }

    return { loggedCount, skippedDuplicates, invalidCount, account: labAccount };
  };

  const resetScoutLabData = (): {
    removedTradeCount: number;
    account?: TradingAccount;
  } => {
    const now = Date.now();
    const labAccount = findScoutTestDemoAccount(rawAccountsRef.current);
    const labAccountId = labAccount?.id ?? null;

    const removedTrades = tradesRef.current.filter((t) => isScoutTestTrade(t, labAccountId));
    const remainingTrades = tradesRef.current.filter((t) => !isScoutTestTrade(t, labAccountId));

    if (removedTrades.length > 0) {
      commitTrades(remainingTrades);
      const nextTombTrades = { ...tombstonesRef.current.trades };
      for (const t of removedTrades) {
        deleteTradeFromIDB(t.id);
        nextTombTrades[t.id] = now;
      }
      persistTombstones({ ...tombstonesRef.current, trades: nextTombTrades });

      const activeUser = userRef.current;
      if (activeUser && isSupabaseConfigured && supabase) {
        const ids = removedTrades.map((t) => t.id);
        const chunkSize = 100;
        for (let i = 0; i < ids.length; i += chunkSize) {
          const chunk = ids.slice(i, i + chunkSize);
          supabase
            .from('trades')
            .delete()
            .eq('user_id', activeUser.id)
            .in('id', chunk)
            .then(({ error }) => {
              if (error) reportCloudSyncError('Supabase resetScoutLabData sync error', error);
            });
        }
      }
    }

    let resetAccount: TradingAccount | undefined;
    if (labAccount) {
      resetAccount = {
        ...labAccount,
        initialBalance: SCOUT_TEST_DEMO_INITIAL_BALANCE,
        currentBalance: SCOUT_TEST_DEMO_INITIAL_BALANCE,
        transactions: [],
        updatedAt: now,
      };
      const nextAccounts = rawAccountsRef.current.map((a) =>
        a.id === labAccount.id ? resetAccount! : a
      );
      commitAccounts(nextAccounts);
      syncAccountToCloud(resetAccount);
    }

    setLabFeedStatus('IDLE');
    setLabFeedError(null);
    setLastLabPollAt(null);

    pushNotification({
      category: 'SCOUT',
      scoutEvent: 'MANUAL_LOG',
      severity: 'info',
      title: '[Research Lab] Data reset',
      message:
        removedTrades.length > 0
          ? `Cleared ${removedTrades.length} Scout Lab ${removedTrades.length === 1 ? 'trade' : 'trades'} and restored the Lab demo balance to $${SCOUT_TEST_DEMO_INITIAL_BALANCE.toLocaleString()}.`
          : `Scout Research Lab balance restored to $${SCOUT_TEST_DEMO_INITIAL_BALANCE.toLocaleString()}. Ready to start afresh.`,
      dedupeKey: `scout-lab-reset:${Math.floor(now / 5_000)}`,
      actionLabel: 'Open Scout Lab',
      actionTab: 'scout',
    });

    return { removedTradeCount: removedTrades.length, account: resetAccount };
  };

  // --- MT5 Demo Bridge Reconciliation & Dispatch ---
  const autoLogTradeOutcomeRef = useRef(autoLogTradeOutcome);
  autoLogTradeOutcomeRef.current = autoLogTradeOutcome;
  const commitTradesRef = useRef(commitTrades);
  commitTradesRef.current = commitTrades;

  const reconcileMt5StatusWithTrades = useCallback((status: Mt5StatusResponse) => {
    const orders = Array.isArray(status.orders) ? status.orders : [];
    const deals = Array.isArray(status.recentDeals) ? status.recentDeals : [];
    if (orders.length === 0 && deals.length === 0) return;

    const currentTrades = tradesRef.current;
    const nowMs = Date.now();
    let changed = false;
    const nextTrades = currentTrades.map((t) => {
      if (!isScoutTestTrade(t)) return t;
      const ord = orders.find((o) => o.tradeId === t.id);
      if (!ord) return t;
      const prev = t.mt5Execution;
      const nextExec: NonNullable<Trade['mt5Execution']> = {
        mode: ord.mode,
        status: ord.status,
        symbol: ord.symbol,
        volume: ord.volume,
        orderId: ord.orderId ?? prev?.orderId,
        ticket: ord.ticket ?? prev?.ticket,
        positionId: ord.positionId ?? prev?.positionId,
        entryPrice: ord.executedPrice ?? prev?.entryPrice ?? ord.entryPrice,
        exitPrice: prev?.exitPrice,
        profitUSD: prev?.profitUSD,
        error: ord.error,
        comment: ord.comment,
        queuedAt: ord.createdAt,
        executedAt: ord.status === 'EXECUTED' || ord.status === 'CLOSED' ? (prev?.executedAt ?? ord.updatedAt) : prev?.executedAt,
        closedAt: prev?.closedAt,
        lastSyncAt: nowMs,
      };
      if (
        !prev ||
        prev.status !== nextExec.status ||
        prev.ticket !== nextExec.ticket ||
        prev.orderId !== nextExec.orderId ||
        prev.error !== nextExec.error ||
        prev.volume !== nextExec.volume
      ) {
        changed = true;
        const updated = { ...t, mt5Execution: nextExec, updatedAt: nowMs };
        Promise.resolve(saveTradeToIDB(updated)).catch(() => {});
        return updated;
      }
      return t;
    });

    if (changed) {
      commitTradesRef.current(nextTrades);
    }

    // Reconcile closed MT5 deals -> auto-close matching OPEN Scout Lab trades with real broker outcome
    for (const deal of deals) {
      const matched = matchTradeByMt5Comment(
        tradesRef.current.filter((t) => isScoutTestTrade(t) && t.status === 'OPEN'),
        deal.comment,
        deal.orderId,
        deal.positionId
      );
      if (!matched) continue;
      const netProfit = (deal.profit || 0) + (deal.swap || 0) + (deal.commission || 0);
      const outcome: 'WIN' | 'LOSS' | 'BREAKEVEN' =
        netProfit > 0.01 ? 'WIN' : netProfit < -0.01 ? 'LOSS' : 'BREAKEVEN';
      const closed = autoLogTradeOutcomeRef.current(
        matched.id,
        outcome,
        deal.closePrice > 0 ? deal.closePrice : undefined,
        `[MT5 DEMO DEAL #${deal.dealId}] Net P&L $${netProfit.toFixed(2)}`,
        { exitReason: outcome === 'WIN' ? 'TP_HIT' : outcome === 'LOSS' ? 'SL_HIT' : 'BE_HIT' }
      );
      if (closed) {
        const latest = tradesRef.current.map((t) =>
          t.id === matched.id
            ? {
                ...t,
                pnlUSD: Number(netProfit.toFixed(2)),
                mt5Execution: {
                  ...(t.mt5Execution || {
                    mode: status.config.mode === 'METAAPI' ? 'METAAPI' : 'EA_BRIDGE',
                    symbol: deal.symbol,
                    volume: deal.volume,
                    queuedAt: t.createdAt,
                  }),
                  status: 'CLOSED' as const,
                  exitPrice: deal.closePrice > 0 ? deal.closePrice : t.exitPrice,
                  profitUSD: Number(netProfit.toFixed(2)),
                  closedAt: nowMs,
                  lastSyncAt: nowMs,
                },
                updatedAt: nowMs,
              }
            : t
        );
        commitTradesRef.current(latest);
        const closedUpdated = latest.find((t) => t.id === matched.id);
        if (closedUpdated) {
          Promise.resolve(saveTradeToIDB(closedUpdated)).catch(() => {});
          const activeUser = userRef.current;
          if (activeUser && isSupabaseConfigured && supabase) {
            const record = tradeToDbRecord(closedUpdated, activeUser.id);
            supabase.from('trades').update(record).eq('id', closedUpdated.id).then(({ error }) => {
              if (error) reportCloudSyncError('Supabase MT5 closed trade sync error', error);
            });
          }
        }
      }
    }
  }, []);

  const applyMt5StatusUpdate = useCallback(
    (next: Mt5StatusResponse) => {
      mt5StatusRef.current = next;
      setMt5Status(next);
      reconcileMt5StatusWithTrades(next);
    },
    [reconcileMt5StatusWithTrades]
  );

  const refreshMt5Status = useCallback(async (): Promise<Mt5StatusResponse | null> => {
    const res = await fetchMt5Status();
    if (res.ok && res.data) {
      applyMt5StatusUpdate(res.data);
      return res.data;
    }
    return null;
  }, [applyMt5StatusUpdate]);

  const syncMt5Demo = useCallback(async (): Promise<Mt5StatusResponse | null> => {
    const res = await syncMt5Now();
    if (res.ok && res.data) {
      applyMt5StatusUpdate(res.data);
      return res.data;
    }
    return null;
  }, [applyMt5StatusUpdate]);

  const dispatchTradeToMt5 = useCallback(
    async (
      tradeIdOrTrade: string | Trade
    ): Promise<{ ok: boolean; message: string; duplicate?: boolean }> => {
      const target =
        typeof tradeIdOrTrade === 'string'
          ? tradesRef.current.find((t) => t.id === tradeIdOrTrade)
          : tradeIdOrTrade;
      if (!target) {
        return { ok: false, message: 'Scout Lab trade not found.' };
      }
      if (!isScoutTestTrade(target)) {
        return { ok: false, message: 'Only Scout Research Lab demo trades can be sent to the MT5 demo bridge.' };
      }
      const balance = mt5StatusRef.current?.account?.balance || target.accountEquity;
      const payload = buildMt5OrderSubmitInputFromTrade(target, balance);
      const res = await submitMt5Order(payload);
      if (!res.ok || !res.data) {
        const msg = res.error || 'Failed to send order to MT5 demo bridge.';
        const nowMs = Date.now();
        const failedTrades = tradesRef.current.map((t) =>
          t.id === target.id
            ? {
                ...t,
                mt5Execution: {
                  mode:
                    mt5StatusRef.current?.config.mode === 'METAAPI'
                      ? ('METAAPI' as const)
                      : ('EA_BRIDGE' as const),
                  status: 'FAILED' as const,
                  symbol: target.pair.replace(/[^A-Za-z0-9]/g, ''),
                  volume: mt5StatusRef.current?.config.defaultLotSize ?? 0.05,
                  error: msg,
                  comment: payload.comment,
                  queuedAt: nowMs,
                  lastSyncAt: nowMs,
                },
                updatedAt: nowMs,
              }
            : t
        );
        commitTradesRef.current(failedTrades);
        return { ok: false, message: msg };
      }

      if (res.data.status) {
        applyMt5StatusUpdate(res.data.status);
      }

      const ord = res.data.order;
      const msg = res.data.duplicate
        ? `Order already sent to MT5 (${ord.status}${ord.ticket ? ` #${ord.ticket}` : ''}).`
        : ord.status === 'EXECUTED'
          ? `Executed ${ord.direction} ${ord.symbol} (${ord.volume} lots) on MT5 DEMO${ord.ticket ? ` · #${ord.ticket}` : ''}.`
          : ord.status === 'FAILED'
            ? ord.error || 'MT5 rejected the order.'
            : `Queued ${ord.direction} ${ord.symbol} (${ord.volume} lots) for MT5 EA execution.`;

      return { ok: ord.status !== 'FAILED', message: msg, duplicate: res.data.duplicate };
    },
    [applyMt5StatusUpdate]
  );

  const dispatchTradeToMt5Ref = useRef(dispatchTradeToMt5);
  dispatchTradeToMt5Ref.current = dispatchTradeToMt5;

  // Hydrate MT5 Demo Bridge status on mount (silently skipped on static-only hosting)
  useEffect(() => {
    let cancelled = false;
    void fetchMt5Status().then((res) => {
      if (!cancelled && res.ok && res.data) {
        applyMt5StatusUpdate(res.data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [applyMt5StatusUpdate]);

  // Poll EA Bridge heartbeat/positions/deals every 15s while enabled and visible
  useEffect(() => {
    if (!mt5Status?.config.enabled || mt5Status.config.mode !== 'EA_BRIDGE') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshMt5Status();
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [mt5Status?.config.enabled, mt5Status?.config.mode, refreshMt5Status]);

  const recordManualPriceCheckpoint = (tradeId: string, price: number): Trade | null => {
    const target = tradesRef.current.find((t) => t.id === tradeId);
    if (!target || target.status !== 'OPEN' || !Number.isFinite(price) || price <= 0) return null;

    const nowMs = Date.now();
    const evalResult = evaluateTradeTick(target, { price, timestamp: nowMs }, nowMs);
    if (evalResult.kind === 'CLOSED') {
      return autoLogTradeOutcome(
        tradeId,
        evalResult.outcome,
        evalResult.exitPrice,
        evalResult.summaryNote,
        {
          exitReason: evalResult.exitReason,
          tracking: evalResult.tracking,
        }
      );
    }

    if (evalResult.newMilestones.length > 0) {
      for (const m of evalResult.newMilestones) {
        pushNotification({
          category: 'TRADE',
          severity: m.type === 'DRAWDOWN_ALERT' ? 'warning' : 'success',
          title: `${target.pair} Trade Milestone`,
          message: m.message,
          dedupeKey: `ms:${target.id}:${m.type}`,
          actionLabel: 'View Journal',
          actionTab: 'journal',
          actionTradeId: target.id,
        });
      }
    }

    return updateTrade(tradeId, { tracking: evalResult.tracking });
  };

  const moveTradeStopToBreakeven = (tradeId: string): Trade | null => {
    const target = tradesRef.current.find((t) => t.id === tradeId);
    if (!target || target.status !== 'OPEN') return null;

    const nowMs = Date.now();
    const base = ensureTrackingState(target, nowMs);
    if (base.breakevenMoved && Math.abs(target.stopLossPrice - target.entryPrice) <= 1e-9) {
      return target;
    }

    const beMilestone = {
      id: `ms-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowMs,
      type: 'SL_MOVED_BE' as const,
      price: target.entryPrice,
      rMultiple: base.currentR ?? 0,
      message: `Stop Loss moved to Breakeven @ ${formatPriceByPair(target.pair, target.entryPrice)}`,
    };

    return updateTrade(tradeId, {
      stopLossPrice: target.entryPrice,
      tracking: {
        ...base,
        breakevenMoved: true,
        lastCheckedAt: nowMs,
        milestones: [...base.milestones, beMilestone],
      },
    });
  };

  const applyQuotesToOpenTrades = (
    targetTrades: Trade[],
    quotesArr: any[],
    nowMs: number
  ): void => {
    const quoteBySymbol = new Map<string, any>();
    for (const q of quotesArr) {
      if (q && typeof q.symbol === 'string' && Number.isFinite(q.price)) {
        quoteBySymbol.set(q.symbol.toUpperCase(), q);
      }
    }

    const closedActions: Array<{
      tradeId: string;
      outcome: 'WIN' | 'LOSS' | 'BREAKEVEN';
      exitPrice: number;
      summaryNote: string;
      exitReason: 'TP_HIT' | 'SL_HIT' | 'BE_HIT';
      tracking: Trade['tracking'];
    }> = [];
    const openUpdates = new Map<string, { tracking: Trade['tracking']; shouldSyncCloud: boolean }>();

    for (const trade of targetTrades) {
      const quote = quoteBySymbol.get(trade.pair.toUpperCase());
      if (!quote) continue;
      const evalResult = evaluateTradeTick(trade, quote, nowMs);
      if (evalResult.kind === 'CLOSED') {
        closedActions.push({
          tradeId: trade.id,
          outcome: evalResult.outcome,
          exitPrice: evalResult.exitPrice,
          summaryNote: evalResult.summaryNote,
          exitReason: evalResult.exitReason,
          tracking: evalResult.tracking,
        });
      } else {
        const prevTracking = trade.tracking;
        const changed =
          !prevTracking ||
          evalResult.newMilestones.length > 0 ||
          Math.abs((prevTracking.currentPrice ?? 0) - (evalResult.tracking.currentPrice ?? 0)) > 1e-8 ||
          prevTracking.mfeR !== evalResult.tracking.mfeR ||
          prevTracking.maeR !== evalResult.tracking.maeR;
        if (changed) {
          openUpdates.set(trade.id, {
            tracking: evalResult.tracking,
            shouldSyncCloud: !prevTracking || evalResult.newMilestones.length > 0,
          });
        }
      }
    }

    if (openUpdates.size > 0) {
      const nextTrades = tradesRef.current.map((t) => {
        const upd = openUpdates.get(t.id);
        if (!upd) return t;
        const prevTypes = new Set((t.tracking?.milestones || []).map((m) => m.type));
        const freshMilestones = (upd.tracking?.milestones || []).filter(
          (m) => m.type !== 'OPENED' && !prevTypes.has(m.type)
        );
        for (const m of freshMilestones) {
          pushNotification({
            category: isScoutTestTrade(t) ? 'SCOUT' : 'TRADE',
            severity: m.type === 'DRAWDOWN_ALERT' ? 'warning' : 'success',
            title: `${t.pair} Trade Milestone`,
            message: m.message,
            dedupeKey: `ms:${t.id}:${m.type}`,
            actionLabel: isScoutTestTrade(t) ? 'Open Scout Lab' : 'View Journal',
            actionTab: isScoutTestTrade(t) ? 'scout' : 'journal',
            actionTradeId: t.id,
          });
        }
        const updatedTrade: Trade = {
          ...t,
          tracking: upd.tracking,
          updatedAt: upd.shouldSyncCloud ? nowMs : t.updatedAt,
        };
        Promise.resolve(saveTradeToIDB(updatedTrade)).catch(() => {});
        if (upd.shouldSyncCloud && userRef.current && isSupabaseConfigured && supabase) {
          const record = tradeToDbRecord(updatedTrade, userRef.current.id);
          supabase.from('trades').update(record).eq('id', t.id).eq('user_id', userRef.current.id).then(({ error }) => {
            if (error) reportCloudSyncError('Supabase trade tracking sync error', error);
          });
        }
        return updatedTrade;
      });
      commitTrades(nextTrades);
    }

    for (const action of closedActions) {
      autoLogTradeOutcome(
        action.tradeId,
        action.outcome,
        action.exitPrice,
        action.summaryNote,
        {
          exitReason: action.exitReason,
          tracking: action.tracking,
        }
      );
    }
  };

  const syncScoutLabTradesNow = async (): Promise<void> => {
    if (isLabTrackingPollInFlightRef.current) return;
    const labTrades = tradesRef.current.filter(
      (t) => t.status === 'OPEN' && !t.isBacktest && isScoutTestTrade(t)
    );
    if (labTrades.length === 0) {
      setLabFeedStatus('IDLE');
      setLabFeedError(null);
      return;
    }

    isLabTrackingPollInFlightRef.current = true;
    setIsLabTrackingPolling(true);
    try {
      const symbols = Array.from(new Set(labTrades.map((t) => t.pair)));
      const quoteRes = await requestMarketQuotes(symbols, settingsRef.current, {
        keyRole: 'scout_lab',
      });
      if (quoteRes.keySlot) {
        setLastLabKeySlot(quoteRes.keySlot);
      }

      if (!quoteRes.ok) {
        const errMsg = String(quoteRes.error || '');
        if (
          quoteRes.status === 501 ||
          quoteRes.status === 400 ||
          (quoteRes.status === 503 && /no .*provider configured/i.test(errMsg))
        ) {
          setLabFeedStatus('UNCONFIGURED');
          setLabFeedError(null);
          return;
        }
        setLabFeedStatus('ERROR');
        setLabFeedError(errMsg || `Scout Lab feed error (${quoteRes.status})`);
        return;
      }

      const nowMs = Date.now();
      setLastLabPollAt(nowMs);
      setLabFeedStatus('LIVE');
      setLabFeedError(null);
      applyQuotesToOpenTrades(labTrades, quoteRes.quotes, nowMs);
    } catch (err: any) {
      setLabFeedStatus('ERROR');
      setLabFeedError(sanitizeClientErrorText(err?.message || 'Unable to poll Scout Lab quotes'));
    } finally {
      isLabTrackingPollInFlightRef.current = false;
      setIsLabTrackingPolling(false);
    }
  };

  const syncActiveTradesOnly = async (): Promise<void> => {
    if (isTrackingPollInFlightRef.current) return;
    const useSplit = isTwelveDataDedicatedDualKeyActive(settingsRef.current);
    const targetTrades = tradesRef.current.filter((t) =>
      t.status === 'OPEN' && !t.isBacktest && (useSplit ? !isScoutTestTrade(t) : true)
    );
    if (targetTrades.length === 0) {
      setTrackerFeedStatus('IDLE');
      setTrackerError(null);
      return;
    }

    isTrackingPollInFlightRef.current = true;
    setIsTrackingPolling(true);
    try {
      const symbols = Array.from(new Set(targetTrades.map((t) => t.pair)));
      const quoteRes = await requestMarketQuotes(symbols, settingsRef.current);

      if (!quoteRes.ok) {
        const errMsg = String(quoteRes.error || '');
        if (
          quoteRes.status === 501 ||
          quoteRes.status === 400 ||
          (quoteRes.status === 503 && /no .*provider configured/i.test(errMsg))
        ) {
          setTrackerFeedStatus('UNCONFIGURED');
          setTrackerError(null);
          return;
        }
        setTrackerFeedStatus('ERROR');
        setTrackerError(errMsg || `Quote feed error (${quoteRes.status})`);
        return;
      }

      const nowMs = Date.now();
      setLastTrackerPollAt(nowMs);
      setTrackerFeedStatus('LIVE');
      setTrackerError(null);
      applyQuotesToOpenTrades(targetTrades, quoteRes.quotes, nowMs);
    } catch (err: any) {
      setTrackerFeedStatus('ERROR');
      setTrackerError(sanitizeClientErrorText(err?.message || 'Unable to poll live market quotes'));
    } finally {
      isTrackingPollInFlightRef.current = false;
      setIsTrackingPolling(false);
    }
  };

  const syncActiveTradesNow = async (): Promise<void> => {
    if (isTwelveDataDedicatedDualKeyActive(settingsRef.current)) {
      await Promise.allSettled([syncActiveTradesOnly(), syncScoutLabTradesNow()]);
      return;
    }
    await syncActiveTradesOnly();
  };

  useEffect(() => {
    const countToWatch = isDedicatedScoutDualKey ? activeRegularOpenTradesCount : activeOpenTrades.length;
    if (countToWatch === 0) {
      setTrackerFeedStatus('IDLE');
      setTrackerError(null);
      return;
    }
    if (!hasMarketDataConfigured) {
      setTrackerFeedStatus('UNCONFIGURED');
      return;
    }

    void syncActiveTradesOnly();
    const intervalId = setInterval(() => {
      void syncActiveTradesOnly();
    }, 15_000);

    return () => {
      clearInterval(intervalId);
    };
  }, [activeOpenTrades.length, activeRegularOpenTradesCount, isDedicatedScoutDualKey, hasMarketDataConfigured]);

  // Dedicated 1-minute Scout Lab performance feed using the isolated Scout Lab TwelveData key
  useEffect(() => {
    if (!isDedicatedScoutDualKey || activeLabOpenTradesCount === 0) {
      setLabFeedStatus('IDLE');
      setLabFeedError(null);
      return;
    }
    if (!hasMarketDataConfigured) {
      setLabFeedStatus('UNCONFIGURED');
      return;
    }

    void syncScoutLabTradesNow();
    const intervalId = setInterval(() => {
      void syncScoutLabTradesNow();
    }, SCOUT_DUAL_KEY_INTERVAL_MS);

    return () => {
      clearInterval(intervalId);
    };
  }, [activeLabOpenTradesCount, isDedicatedScoutDualKey, hasMarketDataConfigured]);

  // Unified Notification Center state, persistence, and live monitors
  const [notifications, setNotifications] = useState<OdinNotification[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_NOTIFICATIONS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.slice(0, 60);
        }
      }
    } catch {}
    return [];
  });
  const notificationsRef = useRef<OdinNotification[]>(notifications);
  notificationsRef.current = notifications;

  const [activeToastNotifications, setActiveToastNotifications] = useState<OdinNotification[]>([]);
  const [coachFocusTradeId, setCoachFocusTradeId] = useState<string | null>(null);

  const openCoachForTrade = useCallback((tradeId?: string) => {
    setCoachFocusTradeId(tradeId || null);
    setActiveTab('analytics');
  }, []);

  const clearCoachFocusTradeId = useCallback(() => {
    setCoachFocusTradeId(null);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_NOTIFICATIONS, JSON.stringify(notifications.slice(0, 60)));
    } catch {}
  }, [notifications]);

  const dismissToastNotification = useCallback((id: string) => {
    setActiveToastNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const isCategoryEnabled = (category: NotificationCategory, prefs = settingsRef.current.notificationPreferences): boolean => {
    const resolved = prefs || DEFAULT_NOTIFICATION_PREFERENCES;
    if (!resolved.enabled) return false;
    const cats = resolved.categories || DEFAULT_NOTIFICATION_PREFERENCES.categories;
    switch (category) {
      case 'TRADE':
        return Boolean(cats.tradeMilestones);
      case 'SESSION':
        return Boolean(cats.killZone);
      case 'NEWS':
        return Boolean(cats.newsBlackout);
      case 'RISK':
        return Boolean(cats.riskLimits);
      case 'PRICE_ALERT':
        return Boolean(cats.priceAlerts);
      case 'COACH':
        return Boolean(cats.coachTilt);
      case 'SCOUT':
        return Boolean(cats.scoutAlerts ?? true);
      default:
        return true;
    }
  };

  const pushNotification = useCallback(
    (
      input: Omit<OdinNotification, 'id' | 'createdAt' | 'read'> & {
        force?: boolean;
        prefsOverride?: NotificationPreferences;
      }
    ): OdinNotification | null => {
      const prefs =
        input.prefsOverride ||
        settingsRef.current.notificationPreferences ||
        DEFAULT_NOTIFICATION_PREFERENCES;
      const scoutPrefs = {
        ...DEFAULT_SCOUT_NOTIFICATION_PREFERENCES,
        ...(prefs.scout || {}),
      };
      const isScoutNotif = input.category === 'SCOUT' || Boolean(input.scoutEvent);

      if (!input.force) {
        if (!isCategoryEnabled(input.category, prefs)) {
          return null;
        }
        if (isScoutNotif) {
          if (!scoutPrefs.enabled) return null;
          if (input.scoutEvent === 'NEW_SETUP' && !scoutPrefs.newSetups) return null;
          if (input.scoutEvent === 'BATCH_LOG' && !scoutPrefs.batchAutoLog) return null;
          if (input.scoutEvent === 'OUTCOME' && !scoutPrefs.outcomes) return null;
        }
      }

      const now = Date.now();
      const createdAtMicros = nowMicrosIso();
      if (input.dedupeKey && !input.force) {
        const twelveHoursAgo = now - 12 * 3600 * 1000;
        const already = notificationsRef.current.some(
          (n) => n.dedupeKey === input.dedupeKey && n.createdAt >= twelveHoursAgo
        );
        if (already) return null;
      }

      const globalDurationSec =
        typeof prefs.popupDurationSec === 'number' && Number.isFinite(prefs.popupDurationSec)
          ? Math.min(30, Math.max(1, prefs.popupDurationSec))
          : 3;
      const criticalDurationSec =
        typeof prefs.criticalDurationSec === 'number' && Number.isFinite(prefs.criticalDurationSec)
          ? Math.min(30, Math.max(1, prefs.criticalDurationSec))
          : globalDurationSec;
      const effectiveDurationSec = isScoutNotif && scoutPrefs.popupDurationSec != null
        ? Math.min(30, Math.max(1, scoutPrefs.popupDurationSec))
        : input.severity === 'critical'
          ? criticalDurationSec
          : globalDurationSec;
      const ttlMs = Math.round(effectiveDurationSec * 1000);

      const maxToasts =
        typeof prefs.maxVisibleToasts === 'number' && Number.isFinite(prefs.maxVisibleToasts)
          ? Math.min(6, Math.max(1, Math.round(prefs.maxVisibleToasts)))
          : 3;

      const showPopup = input.force
        ? true
        : isScoutNotif
          ? prefs.popupEnabled !== false && scoutPrefs.popupEnabled !== false
          : prefs.popupEnabled !== false;

      const created: OdinNotification = {
        id: `notif-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        category: input.category,
        severity: input.severity,
        title: input.title,
        message: input.message,
        createdAt: now,
        createdAtMicros,
        read: false,
        popupDurationMs: ttlMs,
        ...(input.scoutEvent ? { scoutEvent: input.scoutEvent } : {}),
        ...(input.dedupeKey ? { dedupeKey: input.dedupeKey } : {}),
        ...(input.actionLabel ? { actionLabel: input.actionLabel } : {}),
        ...(input.actionTab ? { actionTab: input.actionTab } : {}),
        ...(input.actionSettingsSection ? { actionSettingsSection: input.actionSettingsSection } : {}),
        ...(input.actionTradeId ? { actionTradeId: input.actionTradeId } : {}),
        ...(input.actionScoutAlertId ? { actionScoutAlertId: input.actionScoutAlertId } : {}),
      };

      const nextList = [created, ...notificationsRef.current].slice(0, 60);
      notificationsRef.current = nextList;
      setNotifications(nextList);

      if (showPopup) {
        setActiveToastNotifications((prev) => [created, ...prev].slice(0, maxToasts));
        if (typeof window !== 'undefined') {
          window.setTimeout(() => {
            setActiveToastNotifications((prev) => prev.filter((n) => n.id !== created.id));
          }, ttlMs);
        }
      }

      const playSound = isScoutNotif
        ? prefs.soundChime && scoutPrefs.soundEnabled
        : prefs.soundChime;
      if (playSound) {
        playNotificationChime(created.severity, {
          tone: isScoutNotif ? scoutPrefs.soundTone : prefs.soundTone ?? 'chime',
          volume: isScoutNotif ? scoutPrefs.soundVolume : prefs.soundVolume ?? 60,
        });
      }

      const shouldBrowserPush = isScoutNotif
        ? Boolean(prefs.browserPush || scoutPrefs.browserPush)
        : Boolean(prefs.browserPush);
      if (
        shouldBrowserPush &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(created.title, { body: created.message });
        } catch {}
      }

      return created;
    },
    []
  );

  // Listen for automatic primary -> backup API key failovers and print in Notification Center
  useEffect(() => {
    return subscribeKeyFailover((event) => {
      const kindLabel = event.kind === 'MARKET' ? 'Market Data' : 'AI Provider';
      const bucket = Math.floor(event.timestamp / (15 * 60_000));
      pushNotification({
        category: 'SYSTEM',
        severity: 'warning',
        title: `${kindLabel} Switched to Backup Key`,
        message: `${event.provider} hit a rate or quota limit (${event.reason}). Automatically switched to your backup API key.`,
        dedupeKey: `key-failover:${event.kind}:${event.provider}:${bucket}`,
        actionLabel: 'Manage Keys',
        actionTab: 'settings',
        actionSettingsSection: 'integrations',
        force: true,
      });
    });
  }, [pushNotification]);

  const markNotificationRead = useCallback((id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const dismissNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    setActiveToastNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const clearAllNotifications = useCallback(() => {
    setNotifications([]);
    setActiveToastNotifications([]);
  }, []);

  const triggerTestNotification = useCallback(
    (options?: {
      category?: NotificationCategory;
      scoutEvent?: ScoutNotificationEvent;
      prefsOverride?: NotificationPreferences;
    }) => {
      const isScout = options?.category === 'SCOUT';
      (pushNotification as (input: Omit<OdinNotification, 'id' | 'createdAt' | 'read'> & {
        force?: boolean;
        prefsOverride?: NotificationPreferences;
      }) => OdinNotification | null)({
        force: true,
        category: isScout ? 'SCOUT' : 'SESSION',
        ...(isScout ? { scoutEvent: options?.scoutEvent || 'NEW_SETUP' } : {}),
        severity: 'info',
        title: isScout ? 'Scout Alert Test' : 'ODIN Live Alert Test',
        message: isScout
          ? 'Previewing your custom Scout popup duration, sound tone, and microsecond timestamp.'
          : 'Notifications, custom chime playback, popup timer, and header alerts are operational.',
        actionLabel: 'Notification Settings',
        actionTab: 'settings',
        actionSettingsSection: 'notifications',
        prefsOverride: options?.prefsOverride,
      });
    },
    [pushNotification]
  );

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  // Monitor Risk Hard Gates & Prop Firm Drawdown thresholds
  useEffect(() => {
    const todayKey = new Date().toISOString().split('T')[0];

    if (metrics.isDailyLossCapTripped) {
      pushNotification({
        category: 'RISK',
        severity: 'critical',
        title: `Hard Gate Tripped: ${metrics.todayLossCount}/${settings.maxDailyLosses} Losses`,
        message: 'Daily loss cap reached. Session executions locked to protect capital.',
        dedupeKey: `risk-loss-cap:${activeAccountId}:${todayKey}`,
        actionLabel: 'Review Rules',
        actionTab: 'risk_rules',
      });
    } else if (settings.maxDailyLosses >= 2 && metrics.todayLossCount === settings.maxDailyLosses - 1) {
      pushNotification({
        category: 'RISK',
        severity: 'warning',
        title: `Daily Loss Warning (${metrics.todayLossCount}/${settings.maxDailyLosses})`,
        message: 'One stop-out away from daily hard gate lockout. Enforce full checklist verification.',
        dedupeKey: `risk-loss-warn:${activeAccountId}:${todayKey}:${metrics.todayLossCount}`,
        actionLabel: 'Open AI Coach',
        actionTab: 'analytics',
      });
    }

    if (metrics.isDailyTradeCapReached) {
      pushNotification({
        category: 'RISK',
        severity: 'warning',
        title: `Daily Trade Cap Reached (${metrics.todayTradesCount}/${settings.maxDailyTrades})`,
        message: 'Maximum daily setup quota hit. Avoid overtrading outside your A+ playbook.',
        dedupeKey: `risk-trade-cap:${activeAccountId}:${todayKey}`,
        actionLabel: 'Review Rules',
        actionTab: 'risk_rules',
      });
    }

    if (propFirmMetrics) {
      if (propFirmMetrics.status === 'BREACHED' && propFirmMetrics.breachReason) {
        pushNotification({
          category: 'RISK',
          severity: 'critical',
          title: `Prop Firm Limit Breached (${activeAccount.name})`,
          message: propFirmMetrics.breachReason,
          dedupeKey: `prop-breach:${activeAccountId}:${todayKey}`,
          actionLabel: 'View Dashboard',
          actionTab: 'dashboard',
        });
      } else if (
        propFirmMetrics.maxDailyLossUSD > 0 &&
        propFirmMetrics.dailyLossUsedUSD / propFirmMetrics.maxDailyLossUSD >= 0.75
      ) {
        pushNotification({
          category: 'RISK',
          severity: 'warning',
          title: `Prop Daily Drawdown Alert (${activeAccount.name})`,
          message: `Used $${Math.round(propFirmMetrics.dailyLossUsedUSD).toLocaleString()} of $${Math.round(propFirmMetrics.maxDailyLossUSD).toLocaleString()} daily limit.`,
          dedupeKey: `prop-dd75:${activeAccountId}:${todayKey}`,
          actionLabel: 'Review Risk',
          actionTab: 'risk_rules',
        });
      }
    }
  }, [
    metrics.isDailyLossCapTripped,
    metrics.todayLossCount,
    metrics.isDailyTradeCapReached,
    metrics.todayTradesCount,
    settings.maxDailyLosses,
    settings.maxDailyTrades,
    propFirmMetrics,
    activeAccountId,
    activeAccount.name,
    pushNotification,
  ]);

  // Monitor Kill Zone sessions & upcoming/active News Blackouts every 30s
  useEffect(() => {
    const checkSessionAndNews = () => {
      const now = new Date();
      const utcDateStr = now.toISOString().split('T')[0];
      const utcTimeStr = `${String(now.getUTCHours()).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')}`;
      const curSettings = settingsRef.current;

      const primaryKz = isLondonKillZone(
        now,
        curSettings.sessionStartUTC,
        curSettings.sessionEndUTC,
        curSettings.sessionName
      );
      if (primaryKz.isActive) {
        const primaryWindowEAT = formatSessionWindowInTimezone(
          curSettings.sessionStartUTC,
          curSettings.sessionEndUTC,
          NAIROBI_TIMEZONE,
          now
        );
        pushNotification({
          category: 'SESSION',
          severity: 'info',
          title: `Kill Zone Active: ${curSettings.sessionName}`,
          message: `${primaryWindowEAT} (${primaryKz.minutesUntilClose}m remaining).`,
          dedupeKey: `kz:${utcDateStr}:${curSettings.sessionName}:${curSettings.sessionStartUTC}`,
          actionLabel: 'Open Charts',
          actionTab: 'charts',
        });
      }

      if (curSettings.enableNYSession) {
        const nyKz = isLondonKillZone(
          now,
          curSettings.nySessionStartUTC,
          curSettings.nySessionEndUTC,
          'NY Kill Zone'
        );
        if (nyKz.isActive) {
          const nyWindowEAT = formatSessionWindowInTimezone(
            curSettings.nySessionStartUTC,
            curSettings.nySessionEndUTC,
            NAIROBI_TIMEZONE,
            now
          );
          pushNotification({
            category: 'SESSION',
            severity: 'info',
            title: 'Kill Zone Active: NY Session',
            message: `${nyWindowEAT} (${nyKz.minutesUntilClose}m remaining).`,
            dedupeKey: `kz-ny:${utcDateStr}:${curSettings.nySessionStartUTC}`,
            actionLabel: 'Open Charts',
            actionTab: 'charts',
          });
        }
      }

      const events = calendarEventsRef.current;
      if (events.length > 0) {
        const pairCurrencies = (selectedPair || 'EUR/USD').split('/');
        const stdMin = curSettings.tradePlan?.standardNewsBlackoutMin ?? 15;
        const majMin = curSettings.tradePlan?.majorNewsBlackoutMin ?? 60;
        const blackout = checkNewsBlackout(utcTimeStr, pairCurrencies, events, utcDateStr, stdMin, majMin);
        if (blackout.isBlackout && blackout.activeEvents.length > 0) {
          const ev = blackout.activeEvents[0];
          pushNotification({
            category: 'NEWS',
            severity: 'warning',
            title: `News Blackout Active (${selectedPair})`,
            message: blackout.reason || `${ev.currency} ${ev.title} (${ev.timeUTC} UTC)`,
            dedupeKey: `news-blackout:${utcDateStr}:${ev.id || ev.title}`,
            actionLabel: 'View News',
            actionTab: 'news_ai',
          });
        }
      }
    };

    checkSessionAndNews();
    const timer = window.setInterval(checkSessionAndNews, 30_000);
    return () => window.clearInterval(timer);
  }, [
    settings.sessionName,
    settings.sessionStartUTC,
    settings.sessionEndUTC,
    settings.enableNYSession,
    settings.nySessionStartUTC,
    settings.nySessionEndUTC,
    settings.tradePlan?.standardNewsBlackoutMin,
    settings.tradePlan?.majorNewsBlackoutMin,
    selectedPair,
    calendarEvents,
    pushNotification,
  ]);

  // Listen for price alerts evaluated inside AlertAndWebhookCenter
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPriceAlertTriggered = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (!detail) return;
      pushNotification({
        category: 'PRICE_ALERT',
        severity: 'warning',
        title: detail.title || `Price Alert Triggered (${detail.symbol || 'Asset'})`,
        message: detail.message || 'Configured alert condition crossed live price feed.',
        dedupeKey: detail.dedupeKey,
        actionLabel: 'Open Charts',
        actionTab: 'charts',
      });
    };
    window.addEventListener('odin:alert-triggered', onPriceAlertTriggered);
    return () => window.removeEventListener('odin:alert-triggered', onPriceAlertTriggered);
  }, [pushNotification]);

  const loadSampleTrades = () => {
    const now = Date.now();
    const day = 86400000;
    const accId = activeAccountIdRef.current;
    const currentAccount = getDerivedAccountById(accId, tradesRef.current);
    const balance = currentAccount ? currentAccount.initialBalance : 50000;
    const riskUsd = balance * 0.01;

    const sampleData: Omit<Trade, 'id' | 'createdAt' | 'updatedAt' | 'ruleComplianceScore'>[] = [
      {
        accountId: accId,
        isBacktest: false,
        date: new Date(now - day * 1).toISOString().split('T')[0],
        timeUTC: '07:30',
        pair: 'XAU/USD',
        direction: 'BUY',
        htfBias: 'Bullish',
        zone: 'Discount',
        poiType: 'Order Block',
        timeframeLTF: '5m',
        timeframeMTF: '15m',
        timeframeHTF: '4h',
        entryPrice: 2742.50,
        stopLossPrice: 2736.00,
        takeProfitPrice: 2762.00,
        exitPrice: 2762.00,
        riskPercentage: 1.0,
        accountEquity: balance,
        riskAmountUSD: riskUsd,
        projectedRR: 3.0,
        realizedR: 3.0,
        pnlUSD: Math.round(riskUsd * 3.0),
        status: 'WIN',
        rules: {
          notRangingAlignedHTF: true, validPOI: true, volumeAndZoneConfirmation: true,
          liquiditySweep: true, mssConfirmed: true, inKillZone: true, noNewsBlackout: true,
          minRRMet: true, fixedRiskSizing: true, heldPerPlan: true,
        },
        screenshots: [],
        mindset: 'Calm & Objective',
        notes: 'Asian liquidity sweep into 15m OB during London Open Kill Zone.',
        lessonsLearned: 'Strict 1:3 target expansion hit without drawdown.',
        tags: ['Order Block', 'Discount', 'London Open'],
      },
    ];

    const generatedTrades: Trade[] = sampleData.map((t, idx) => ({
      ...t,
      id: `tr-user-sample-${now.toString(36)}-${idx}`,
      ruleComplianceScore: Object.values(t.rules || {}).filter(Boolean).length,
      createdAt: now - day * (idx + 1),
      updatedAt: now - day * (idx + 1),
    }));

    const nextTrades = [...generatedTrades, ...tradesRef.current];
    commitTrades(nextTrades);
    saveTradesBatchToIDB(generatedTrades);
  };

  const executeClearAllTrades = async () => {
    const now = Date.now();
    const nextTombTrades = { ...tombstonesRef.current.trades };
    tradesRef.current.forEach((t) => {
      nextTombTrades[t.id] = now;
    });
    persistTombstones({ ...tombstonesRef.current, trades: nextTombTrades });
    commitTrades([]);
    await clearAllTradesFromIDB();
    try {
      localStorage.removeItem(STORAGE_KEY_TRADES);
    } catch {}
  };

  const resetToDefaultData = async (skipConfirm: boolean = false) => {
    if (skipConfirm) {
      await executeClearAllTrades();
      return;
    }
    setPendingConfirm({
      title: 'Reset Journal Data',
      message: 'Reset all trades to an empty state?',
      confirmLabel: 'Reset All Trades',
      onConfirm: executeClearAllTrades,
    });
  };

  const clearAllTrades = async (skipConfirm: boolean = false) => {
    if (skipConfirm) {
      await executeClearAllTrades();
      return;
    }
    setPendingConfirm({
      title: 'Clear All Trades',
      message: 'Are you sure you want to permanently clear all trades from local storage?',
      confirmLabel: 'Clear All Trades',
      onConfirm: executeClearAllTrades,
    });
  };

  const MARKETING_PREF_KEY = 'odin_marketing_opt_in_v1';
  const [marketingOptInState, setMarketingOptInState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(MARKETING_PREF_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [accountDeletionNotice, setAccountDeletionNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const clearAccountDeletionNotice = useCallback(() => setAccountDeletionNotice(null), []);

  useEffect(() => {
    if (typeof userProfile?.marketing_opt_in === 'boolean') {
      setMarketingOptInState(userProfile.marketing_opt_in);
    } else if (typeof user?.user_metadata?.marketing_opt_in === 'boolean') {
      setMarketingOptInState(user.user_metadata.marketing_opt_in);
    }
  }, [userProfile?.marketing_opt_in, user?.user_metadata?.marketing_opt_in]);

  resetUserSessionStateRef.current = (resetOpts?: { clearLastAuthUser?: boolean; nextUserId?: string | null }) => {
    sessionGenerationRef.current += 1;
    remappedAccountIdMapRef.current = {};
    autoCheckedTutorialUserRef.current = null;
    cloudFallbackVaultRef.current = null;
    clearLocalVaultNow();

    clearUserLocalStorageKeys(undefined, {
      clearLastAuthUser: resetOpts?.clearLastAuthUser ?? true,
    });

    const resetAccounts = INITIAL_ACCOUNTS.map((a) => ({ ...a, updatedAt: 0 }));
    const resetStrategies = INITIAL_STRATEGIES.map((s) => ({ ...s, updatedAt: 0 }) as CustomStrategy);
    const defaultAccId = resetAccounts[0]?.id || 'acc-demo-primary';
    const defaultStratId = resetStrategies[0]?.id || 'strat-general';

    const resetSettings: UserSettings = {
      ...DEFAULT_USER_SETTINGS,
      keepMeLoggedIn: readKeepMeLoggedInPreference(),
    };
    tombstonesRef.current = { trades: {}, accounts: {}, strategies: {} };
    settingsRef.current = resetSettings;
    settingsUpdatedAtRef.current = 0;

    commitTrades([]);
    commitAccounts(resetAccounts);
    activeAccountIdRef.current = defaultAccId;
    setActiveAccountId(defaultAccId);
    strategiesRef.current = resetStrategies;
    setStrategies(resetStrategies);
    activeStrategyIdRef.current = defaultStratId;
    setActiveStrategyId(defaultStratId);
    setSettings(resetSettings);
    setDefaultRiskPercentState(DEFAULT_USER_SETTINGS.defaultRiskPercent);
    setAvailablePairs(DEFAULT_PAIRS);
    setSelectedPair('EUR/USD');
    setNotifications([]);
    setActiveToastNotifications([]);
    setRecentAutoClosedNotices([]);
    setLocalTestStatusMap({});
    setManualCalendarEvents([]);
    setProviderCalendarEvents([]);
    setCalendarConfigured(false);
    setCalendarProviderName(undefined);
    setMarketingOptInState(false);
    setScoutChartFocus(null);
    setPendingScoutAlertId(null);

    const clearScopedIdb = getDbOptionalFn<typeof dbMod.clearUserScopedDataFromIDB>('clearUserScopedDataFromIDB');
    if (clearScopedIdb) {
      void clearScopedIdb();
    } else {
      void clearAllTradesFromIDB();
    }

    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      try {
        window.dispatchEvent(
          new CustomEvent(USER_SESSION_RESET_EVENT, {
            detail: { nextUserId: resetOpts?.nextUserId ?? null },
          })
        );
      } catch {}
    }
  };

  const updateCommunicationPreferences = async (
    optIn: boolean,
    _emailOverride?: string
  ): Promise<{ ok: boolean; message: string }> => {
    setMarketingOptInState(optIn);
    try {
      localStorage.setItem(MARKETING_PREF_KEY, optIn ? 'true' : 'false');
    } catch {}

    if (user && supabase) {
      try {
        const authHeaders = await getAuthHeadersAsync();
        if (authHeaders.Authorization) {
          const res = await fetch(resolveBackendApiUrl('/api/account/preferences'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders },
            body: JSON.stringify({ marketingOptIn: optIn }),
          });
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            return {
              ok: false,
              message: data?.error || `Failed to save email preference (HTTP ${res.status}).`,
            };
          }
        }
        if (typeof supabase.auth?.updateUser === 'function') {
          await supabase.auth.updateUser({ data: { marketing_opt_in: optIn } });
        }
      } catch (err: any) {
        return { ok: false, message: err?.message || 'Network error saving communication preference.' };
      }
    }

    return {
      ok: true,
      message: optIn
        ? 'Opted in to optional product updates. You can unsubscribe anytime.'
        : 'You have been unsubscribed from product update and marketing emails.',
    };
  };

  const executeFullAccountAndDataDeletion = async (): Promise<{ ok: boolean; message: string }> => {
    if (user && isSupabaseConfigured) {
      try {
        const authHeaders = await getAuthHeadersAsync();
        if (!authHeaders.Authorization) {
          const msg = 'Active session token missing. Please re-authenticate before deleting your cloud account.';
          setAccountDeletionNotice({ ok: false, message: msg });
          return { ok: false, message: msg };
        }
        const res = await fetch(resolveBackendApiUrl('/api/account'), {
          method: 'DELETE',
          headers: authHeaders,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg = data?.error || `Cloud account deletion failed (HTTP ${res.status}).`;
          setAccountDeletionNotice({ ok: false, message: msg });
          return { ok: false, message: msg };
        }
      } catch (err: any) {
        const msg = err?.message || 'Network error while deleting cloud account.';
        setAccountDeletionNotice({ ok: false, message: msg });
        return { ok: false, message: msg };
      }
    }

    // Wipe IndexedDB object stores & localStorage app data
    try {
      const clearAllFn = (dbMod as Record<string, any>).clearAllLocalDataFromIDB;
      if (typeof clearAllFn === 'function') {
        await clearAllFn();
      } else {
        await clearAllTradesFromIDB();
      }
    } catch {}

    resetUserSessionStateRef.current({ clearLastAuthUser: true, nextUserId: null });

    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('odin_') || k.startsWith('sb-'))) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {}

    if (user && supabase && typeof supabase.auth?.signOut === 'function') {
      try {
        await supabase.auth.signOut();
      } catch {}
    }

    setUserProfile(null);
    setMarketingOptInState(false);

    const completionMsg = user
      ? 'Your cloud account, encrypted credentials, and local browser storage have been permanently deleted.'
      : 'All local journal trades, strategies, vaults, and browser storage data have been deleted.';
    setAccountDeletionNotice({ ok: true, message: completionMsg });
    return { ok: true, message: completionMsg };
  };

  const requestAccountAndDataDeletion = async (
    skipConfirm: boolean = false
  ): Promise<{ ok: boolean; message: string }> => {
    if (skipConfirm) {
      return executeFullAccountAndDataDeletion();
    }
    return new Promise((resolve) => {
      setPendingConfirm({
        title: user ? 'Permanently Delete Account & Data' : 'Delete All Local Browser Data',
        message: user
          ? `This permanently deletes your Supabase account (${user.email}), synced trades, encrypted API keys, and local browser data. This action cannot be undone.`
          : 'This permanently deletes all local trades, accounts, strategies, API vaults, and preferences stored in this browser. This action cannot be undone.',
        confirmLabel: user ? 'Delete My Account & Data' : 'Delete All Local Data',
        onConfirm: async () => {
          const result = await executeFullAccountAndDataDeletion();
          resolve(result);
        },
      });
    });
  };

  const exportJSON = () => {
    const payload = buildSafeExportPayload({
      trades,
      accounts,
      strategies,
    });
    const dataStr = JSON.stringify(payload, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ODIN_Trading_System_Export_${new Date().toISOString().split('T')[0]}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportCSV = () => {
    exportToCSVUtil(trades);
  };

  const previewImportJSON = (file: File): Promise<ImportPreview> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const content = e.target?.result as string;
          resolve(previewImportData(content, tradesRef.current));
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = () => reject(new Error('Error reading file.'));
      reader.readAsText(file);
    });
  };

  const importJSON = (
    file: File,
    options: { mode?: ImportMode; confirmReplace?: boolean } = {}
  ): Promise<ImportResult> => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = async (e) => {
        try {
          const content = e.target?.result as string;
          const preview = previewImportData(content, tradesRef.current);
          const mode: ImportMode = options.mode ?? 'merge';
          const plan = applyImportPlan(tradesRef.current, preview, {
            mode,
            confirmReplace: options.confirmReplace,
          });

          if (!plan.success) {
            resolve({
              success: false,
              message: plan.message,
              counts: preview.counts,
              errors: plan.errors,
            });
            return;
          }

          const activeUserId = userRef.current?.id || null;
          const existingAccIds = new Set(rawAccountsRef.current.map((a) => a.id));
          const scoped = scopeBackupImportForUser({
            trades: plan.trades,
            accounts: preview.accounts,
            strategies: preview.strategies,
            userId: activeUserId,
            existingAccountIds: existingAccIds,
          });
          const importedTradesScoped = scoped.trades;
          const importedNewScoped = scopeBackupImportForUser({
            trades: preview.newTrades,
            accounts: preview.accounts,
            strategies: preview.strategies,
            userId: activeUserId,
            existingAccountIds: existingAccIds,
          }).trades;

          const nextTombTrades = { ...tombstonesRef.current.trades };
          for (const t of importedTradesScoped) {
            delete nextTombTrades[t.id];
          }
          persistTombstones({ ...tombstonesRef.current, trades: nextTombTrades });

          let syncedAccountsToPush: TradingAccount[] = [];
          let syncedStrategiesToPush: CustomStrategy[] = [];

          if (mode === 'replace') {
            await clearAllTradesFromIDB();
            commitTrades(importedTradesScoped);
            await saveTradesBatchToIDB(importedTradesScoped);
            if (scoped.accounts && scoped.accounts.length > 0) {
              commitAccounts(scoped.accounts);
              syncedAccountsToPush = scoped.accounts;
            }
            if (scoped.strategies && scoped.strategies.length > 0) {
              strategiesRef.current = scoped.strategies;
              setStrategies(scoped.strategies);
              syncedStrategiesToPush = scoped.strategies;
            }
          } else {
            commitTrades(importedTradesScoped);
            if (importedNewScoped.length > 0) {
              await saveTradesBatchToIDB(importedNewScoped);
            }
            if (scoped.accounts && scoped.accounts.length > 0) {
              const newAccs = scoped.accounts.filter((a) => !existingAccIds.has(a.id));
              if (newAccs.length > 0) {
                commitAccounts([...rawAccountsRef.current, ...newAccs]);
                syncedAccountsToPush = newAccs;
              }
            }
            if (scoped.strategies && scoped.strategies.length > 0) {
              const existingStratIds = new Set(strategiesRef.current.map((s) => s.id));
              const newStrats = scoped.strategies.filter((s) => !existingStratIds.has(s.id));
              if (newStrats.length > 0) {
                const nextStrats = [...strategiesRef.current, ...newStrats];
                strategiesRef.current = nextStrats;
                setStrategies(nextStrats);
                syncedStrategiesToPush = newStrats;
              }
            }
          }

          if (activeUserId && isSupabaseConfigured && supabase) {
            for (const acc of syncedAccountsToPush) {
              syncAccountToCloud(acc);
            }
            if (syncedStrategiesToPush.length > 0) {
              Promise.resolve(
                supabase
                  .from('user_strategies')
                  .upsert(
                    syncedStrategiesToPush.map((s) => strategyToDbRecord(s, activeUserId)),
                    { onConflict: 'user_id,id' }
                  )
              )
                .then((res: any) => {
                  if (res?.error) reportCloudSyncError('Error syncing imported strategies to Supabase', res.error);
                })
                .catch((err) => reportCloudSyncError('Error syncing imported strategies to Supabase', err));
            }

            const batchToSync = (mode === 'replace' ? importedTradesScoped : importedNewScoped).filter(
              (t) => t.source !== 'AI_HYPOTHETICAL'
            );
            if (batchToSync.length > 0) {
              const recordsToSync = batchToSync.map((t) => tradeToDbRecord(t, activeUserId));
              Promise.resolve(supabase.from('trades').upsert(recordsToSync, { onConflict: 'id' }))
                .then((upsertRes: any) => {
                  if (!upsertRes?.error) return;
                  if (isRlsPolicyViolationError(upsertRes.error)) {
                    const forced = scopeBackupImportForUser({
                      trades: batchToSync,
                      userId: activeUserId,
                      forceScopeAllTrades: true,
                    });
                    if (Object.keys(forced.tradeIdMap).length > 0) {
                      const remappedAll = tradesRef.current.map((existing) => {
                        const newId = forced.tradeIdMap[existing.id];
                        return newId ? { ...existing, id: newId } : existing;
                      });
                      commitTrades(remappedAll);
                      void saveTradesBatchToIDB(forced.trades);
                      Promise.resolve(
                        supabase
                          .from('trades')
                          .upsert(
                            forced.trades.map((t) => tradeToDbRecord(t, activeUserId)),
                            { onConflict: 'id' }
                          )
                      )
                        .then((r2: any) => {
                          if (r2?.error) reportCloudSyncError('Error syncing imported trades to Supabase', r2.error);
                        })
                        .catch((e2) => reportCloudSyncError('Error syncing imported trades to Supabase', e2));
                      return;
                    }
                  }
                  reportCloudSyncError('Error syncing imported trades to Supabase', upsertRes.error);
                })
                .catch((err) => reportCloudSyncError('Error syncing imported trades to Supabase', err));
            }
          }

          resolve({
            success: true,
            message: plan.message,
            counts: preview.counts,
            errors: plan.errors,
          });
        } catch (err: any) {
          resolve({ success: false, message: `Failed to import file: ${err?.message || err}` });
        }
      };
      reader.onerror = () => resolve({ success: false, message: 'Error reading file.' });
      reader.readAsText(file);
    });
  };

  return (
    <TradingContext.Provider
      value={{
        trades,
        accountEquity,
        setAccountEquity,
        defaultRiskPercent,
        setDefaultRiskPercent,
        metrics,
        // Accounts & Cash Flow
        accounts,
        activeAccountId,
        activeAccount,
        switchAccount,
        createAccount,
        updateAccount,
        deleteAccount,
        isCashFlowModalOpen,
        openCashFlowModal,
        closeCashFlowModal,
        depositCash,
        withdrawCash,
        propFirmMetrics,
        // Strategies
        strategies,
        activeStrategyId,
        activeStrategy,
        setActiveStrategyId,
        createStrategy,
        updateStrategy,
        deleteStrategy,
        isStrategyBuilderOpen,
        openStrategyBuilder,
        closeStrategyBuilder,
        pendingStrategyBuilderEditId,
        clearPendingStrategyBuilderEditId,
        // Navigation & UI
        activeTab,
        setActiveTab,
        selectedPair,
        setSelectedPair,
        availablePairs,
        addCustomPair,
        removeCustomPair,
        isAddPairModalOpen,
        openAddPairModal,
        closeAddPairModal,
        isTradeModalOpen,
        openCreateTradeModal,
        openEditTradeModal,
        closeTradeModal,
        editingTrade,
        tradeModalPrefill,
        activeScreenshotModal,
        openScreenshotModal,
        closeScreenshotModal,
        // Settings & Vault
        settings,
        updateSettings,
        isSettingsModalOpen,
        openSettingsModal,
        closeSettingsModal,
        requestedSettingsTab,
        openSettingsSection,
        clearRequestedSettingsTab,
        isTutorialOpen,
        openTutorial,
        closeTutorial,
        completeTutorial,
        isCloudVaultMode,
        secretsMetadata,
        hasMarketDataConfigured,
        refreshSecretsMetadata,
        saveIntegrationSecret,
        deleteIntegrationSecret,
        testIntegrationSecret,
        discoverAiModels,
        migrationNotice,
        dismissMigrationNotice,
        localVaultRemembered: isLocalVaultRememberEnabled(),
        localVaultUnlocked: isLocalVaultUnlocked() || (!hasEncryptedLocalVault() && hasAnySecretInBundle(getLocalSecrets())),
        unlockLocalVaultWithPassphrase,
        enableLocalVaultEncryption,
        lockLocalVaultNow,
        clearLocalVaultNow,
        // Economic Calendar
        calendarEvents,
        calendarConfigured,
        calendarProviderName,
        addManualNewsEvent,
        removeManualNewsEvent,
        refreshCalendar,
        // Supabase Auth
        user,
        userProfile,
        isAuthChecking,
        signOutUser,
        isSupabaseActive: isSupabaseConfigured,
        isCloudSyncing,
        cloudSyncError,
        clearCloudSyncError,
        isAuthModalOpen,
        openAuthModal,
        closeAuthModal,
        isPasswordRecovery,
        clearPasswordRecovery,
        authErrorMessage,
        clearAuthErrorMessage,
        syncLocalTradesToSupabase,
        marketingOptIn: marketingOptInState,
        updateCommunicationPreferences,
        accountDeletionNotice,
        clearAccountDeletionNotice,
        requestAccountAndDataDeletion,
        // Data actions
        addTrade,
        batchAddTrades,
        updateTrade,
        deleteTrade,
        clearBacktestTrades,
        autoLogTradeOutcome,
        autoLogScoutTrade,
        autoLogScoutBatchToLab,
        resetScoutLabData,
        pendingJournalScope,
        openJournalWithScope,
        clearPendingJournalScope,
        pendingScoutTab,
        openScoutJournal,
        clearPendingScoutTab,
        mt5Status,
        refreshMt5Status,
        syncMt5Demo,
        applyMt5StatusUpdate,
        dispatchTradeToMt5,
        activeOpenTrades,
        isTrackingPolling,
        lastTrackerPollAt,
        trackerFeedStatus,
        trackerError,
        isLabTrackingPolling,
        lastLabPollAt,
        labFeedStatus,
        labFeedError,
        lastLabKeySlot,
        recentAutoClosedNotices,
        dismissAutoClosedNotice,
        syncActiveTradesNow,
        syncScoutLabTradesNow,
        recordManualPriceCheckpoint,
        moveTradeStopToBreakeven,
        // Unified Notifications & Coach Deep-Link
        notifications,
        unreadNotificationsCount,
        activeToastNotifications,
        pushNotification,
        markNotificationRead,
        markAllNotificationsRead,
        dismissNotification,
        dismissToastNotification,
        clearAllNotifications,
        triggerTestNotification,
        coachFocusTradeId,
        openCoachForTrade,
        clearCoachFocusTradeId,
        scoutChartFocus,
        openScoutChartFocus,
        clearScoutChartFocus,
        pendingScoutAlertId,
        openScoutAlert,
        clearPendingScoutAlertId,
        loadSampleTrades,
        resetToDefaultData,
        clearAllTrades,
        exportJSON,
        exportCSV,
        previewImportJSON,
        importJSON,
      }}
    >
      {cloudSyncError && (
        <div
          role="alert"
          className="fixed bottom-4 right-4 z-[90] max-w-md rounded-xl border border-rose-500/40 bg-slate-950/95 px-4 py-3 text-xs text-rose-200 shadow-2xl backdrop-blur-md flex items-start gap-3"
        >
          <div className="flex-1">
            <div className="font-semibold text-rose-300">Cloud Sync Error</div>
            <div className="mt-0.5 leading-snug text-rose-200/90">{cloudSyncError}</div>
          </div>
          <button
            type="button"
            onClick={clearCloudSyncError}
            aria-label="Dismiss cloud sync error"
            className="text-rose-400 hover:text-white px-1.5 py-0.5 rounded border border-rose-500/30 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
      <ConfirmDialog
        isOpen={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || ''}
        message={pendingConfirm?.message || ''}
        confirmLabel={pendingConfirm?.confirmLabel || 'Confirm'}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          const action = pendingConfirm?.onConfirm;
          setPendingConfirm(null);
          if (action) void action();
        }}
      />
      {children}
    </TradingContext.Provider>
  );
};

export const useOptionalTrading = () => useContext(TradingContext);

export const useTrading = () => {
  const context = useContext(TradingContext);
  if (!context) throw new Error('useTrading must be used within a TradingProvider');
  return context;
};
