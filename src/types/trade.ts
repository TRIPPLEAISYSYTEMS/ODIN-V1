import {
  DEFAULT_AI_MODELS,
  DEFAULT_PUBLIC_NEWS_FEEDS,
  type AiProviderId,
} from '../lib/config/defaults';
import { GENERAL_TRADE_PLAN_PRESET } from '../data/tradePlanPresets';

export type DefaultPair = 
  | 'EUR/USD' 
  | 'GBP/USD' 
  | 'USD/JPY' 
  | 'USD/CAD' 
  | 'AUD/USD' 
  | 'XAU/USD' 
  | 'XAG/USD';

export type Pair = DefaultPair | (string & {});

export type Direction = 'BUY' | 'SELL';

export type Timeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1D';

export type POIType = 
  | 'FVG' 
  | 'IFVG' 
  | 'Order Block' 
  | 'Flip Zone / Breaker' 
  | 'Supply / Demand Zone' 
  | 'Liquidity Pool';

export type ZoneType = 'Discount' | 'Premium';

export type HTFBias = 'Bullish' | 'Bearish';

export type TradeStatus = 'WIN' | 'LOSS' | 'BREAKEVEN' | 'OPEN';

export type MindsetState = 'Calm & Objective' | 'Focused' | 'Hesitant' | 'FOMO / Rushed' | 'Revenge Bias';

export type VerificationStatus =
  | 'VERIFIED_ORIGINAL_SOURCE'
  | 'UNVERIFIED_AI_ANALYSIS'
  | 'SOURCE_VERIFICATION_FAILED';

export interface VerifiedSourceFact {
  publisher: string; // Real publisher e.g. "Reuters", "Financial Times", or "AI Research Lab"
  originalHeadline: string; // Exact headline reported
  sourceUrl?: string; // Canonical URL to article
  publishedAt: string; // Timestamp of original publication
  retrievedAt: string; // Timestamp when ODIN ingested/verified
  verificationStatus: VerificationStatus;
  verificationFailureReason?: string;
  sourceExcerpt?: string; // Verbatim snippet supporting the claim
}

export interface MarketPriceValidation {
  asset: string; // e.g. "XAU/USD"
  citedPrice?: number; // Price figure quoted in story
  currentMarketPrice: number; // Validated current market quote
  priceDifferencePct?: number; // Variance %
  isPriceStale: boolean; // Flag if price is outdated or stale
  quoteTimestamp: string; // Timestamp of market quote validation
  marketContext?: string;
}

export interface LiveTradingNewsItem {
  id: string;
  title: string;
  summary: string;
  impact: 'HIGH' | 'MEDIUM' | 'LOW';
  affectedAssets: string[];
  sentiment: 'Bullish' | 'Bearish' | 'Neutral' | 'High Volatility';
  source: string;
  timeAgo: string;
  webLinks?: { uri: string; title: string }[];

  // Rigorous verification & 4-tier separation
  sourceFacts: VerifiedSourceFact;
  marketValidation?: MarketPriceValidation;
  aiInterpretation?: {
    analysis: string;
    macroImpact: 'HIGH' | 'MEDIUM' | 'LOW';
    confidenceScore: number;
  };
  technicalAnalysis?: {
    marketStructure: string;
    poiType?: string;
    liquidityPool?: string;
    affectedPairs: string[];
    relevantTimeframes: string[];
  };
  tradeSignal?: {
    directionalBias: 'Bullish' | 'Bearish' | 'Neutral' | 'Range-Bound / Blackout';
    supportingEvidence: string[];
    timeframe: string;
    confidenceScore: number;
    limitationsAndRisks: string[];
  };
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  groundingSources?: { uri: string; title: string }[];
}

export interface AiBacktestSimulation {
  strategyTitle: string;
  narrativeFeedback: string;
  edgeAssessment: {
    thesis: string;
    recommendedTimeframes: string;
    sessionTiming: string;
    riskGuideline: string;
  };
  projectedStats: {
    sampleSize: number;
    winRate: number;
    netR: number;
    profitFactor: number;
    maxDrawdownR: number;
    expectancyR: number;
  };
  keyObservations: string[];
  simulatedTrades: Omit<Trade, 'id' | 'createdAt' | 'updatedAt' | 'ruleComplianceScore'>[];
}

export interface ConfluenceChecklist {
  notRangingAlignedHTF: boolean;       // Market is not ranging, and not in pullback against HTF bias
  validPOI: boolean;                  // Entry POI is a valid FVG / IFVG / OB / Flip Zone (Breaker)
  volumeAndZoneConfirmation: boolean; // POI confirmed by S.Z/D.Z confluence & volume
  liquiditySweep: boolean;            // A liquidity sweep has occurred at/near POI
  mssConfirmed: boolean;              // Market Structure Shift (MSS) confirmed on LTF
  inKillZone: boolean;                // Setup falls within London Kill Zone (06:00-09:00 UTC)
  noNewsBlackout: boolean;            // No red-impact news blackout active for either currency
  minRRMet: boolean;                  // Resulting RR >= 1:2
  fixedRiskSizing: boolean;           // Fixed 0.5% - 1.0% risk enforced
  heldPerPlan: boolean;               // Held per original plan - no emotion-driven early exits
}

export interface TradeScreenshot {
  id: string;
  url: string;
  label: 'HTF Bias (4H)' | 'MTF POI (1H/15m)' | 'LTF Entry / MSS (1m/5m)' | 'Outcome / Exit' | 'General';
  caption?: string;
  isPdf?: boolean;
  fileName?: string;
}

export interface GateOverride {
  rule: string;
  reason: string;
  timestamp: number;
}

export type TradeMilestoneType =
  | 'OPENED'
  | 'PRICE_UPDATE'
  | 'MILESTONE_50_TP'
  | 'MILESTONE_1R'
  | 'MILESTONE_2R'
  | 'DRAWDOWN_ALERT'
  | 'SL_MOVED_BE'
  | 'TP_HIT'
  | 'SL_HIT'
  | 'BE_HIT'
  | 'MANUAL_CLOSE';

export interface TradeProgressMilestone {
  id: string;
  timestamp: number;
  type: TradeMilestoneType;
  price: number;
  rMultiple: number;
  message: string;
}

export interface TradeTrackingState {
  initialStopLossPrice: number;
  openedAt: number;
  lastCheckedAt?: number;
  currentPrice?: number;
  currentR?: number;
  unrealizedPnLUSD?: number;
  progressToTpPct?: number;
  mfePrice?: number;
  mfeR?: number;
  maePrice?: number;
  maeR?: number;
  breakevenMoved?: boolean;
  closedAt?: number;
  openedAtMicros?: string;
  closedAtMicros?: string;
  exitReason?: 'TP_HIT' | 'SL_HIT' | 'BE_HIT' | 'MANUAL_CLOSE';
  milestones: TradeProgressMilestone[];
}

export interface Trade {
  id: string;
  accountId?: string;                // Associated trading account ID (P1-2)
  isBacktest: boolean;               // Backtest trade or Live trade
  source?: 'MANUAL' | 'AI_HYPOTHETICAL' | 'BACKTEST_MANUAL' | 'SCOUT_TEST' | 'SCOUT_ACTUAL' | string;
  date: string;                      // YYYY-MM-DD
  timeUTC: string;                   // HH:MM (e.g., 07:15)
  session?: string;                  // e.g. London Kill Zone (06:00-09:00 UTC)
  pair: Pair;
  direction: Direction;
  htfBias: HTFBias;
  zone: ZoneType;                    // Discount (for buys) or Premium (for sells)
  poiType: POIType;
  timeframeLTF: '1m' | '5m';
  timeframeMTF: '15m' | '1h';
  timeframeHTF: '4h';
  
  entryPrice: number;
  stopLossPrice: number;
  takeProfitPrice: number;
  exitPrice?: number;

  riskPercentage: number;            // 0.5% - 1.0%
  accountEquity: number;             // Account equity at trade time
  riskAmountUSD: number;             // $ at risk
  projectedRR: number;               // Planned Risk to Reward (e.g. 2.5)
  realizedR?: number;                // Actual R achieved (e.g. +2.5R, -1.0R, 0.0R)
  pnlUSD?: number;                   // Actual realized dollar profit / loss

  status: TradeStatus;
  strategyId?: string;               // Associated strategy playbook ID
  customRules?: Record<string, boolean>; // Map of rule ID -> true/false
  rules: ConfluenceChecklist;
  preTradingChecklist?: Record<string, boolean>; // Pre-trading checklist item ID -> completed
  ruleComplianceScore: number;       // 0 to 10 (count of rules followed)
  gateOverrides?: GateOverride[];    // Audited risk gate override reasons
  tracking?: TradeTrackingState;     // Live progress tracking, MFE/MAE & lifecycle milestones
  
  screenshots: TradeScreenshot[];
  mindset: MindsetState;
  notes: string;
  lessonsLearned?: string;
  tags?: string[];
  mt5Execution?: import('./mt5').TradeMt5Execution;
  execution?: import('./execution').BrokerOrderRecord;
  rawBrokerEvents?: import('./execution').RawBrokerEvent[];
  auditTrail?: import('./execution').JournalAuditEntry[];
  createdAt: number;
  updatedAt: number;
  createdAtMicros?: string;          // YYYY-MM-DDTHH:mm:ss.uuuuuuZ
  updatedAtMicros?: string;          // YYYY-MM-DDTHH:mm:ss.uuuuuuZ
  closedAtMicros?: string;           // YYYY-MM-DDTHH:mm:ss.uuuuuuZ
}

export type AccountType = 'DEMO' | 'LIVE' | 'PROP_FIRM';
export type PropFirmStatus = 'ACTIVE' | 'PASSED' | 'BREACHED';

export interface PropFirmConfig {
  propFirmName: string;            // e.g. "FTMO 100K Challenge", "Apex Trader 50K"
  targetEquity: number;             // Target balance e.g. $110,000 on $100,000
  targetProfitPct: number;          // e.g. 10.0%
  maxTotalDrawdownPct: number;      // e.g. 10.0% max loss limit
  maxDailyLossPct: number;          // e.g. 5.0% max daily loss limit
  trailingDrawdown: boolean;        // Trailing drawdown vs fixed peak drawdown
  status: PropFirmStatus;
  breachReason?: string;
}

export interface AccountTransaction {
  id: string;
  accountId: string;
  type: 'DEPOSIT' | 'WITHDRAWAL' | 'ADJUSTMENT';
  amount: number;
  note?: string;
  timestamp: number;
}

export interface TradingAccount {
  id: string;
  name: string;
  type: AccountType;
  initialBalance: number;
  currentBalance: number;
  currency: string;                 // e.g. 'USD'
  strategyId?: string;              // Associated strategy playbook ID
  propFirmConfig?: PropFirmConfig;
  transactions: AccountTransaction[];
  createdAt: number;
  updatedAt: number;
  createdAtMicros?: string;
  updatedAtMicros?: string;
}

export interface StrategyRule {
  id: string;
  label: string;
  description?: string;
  isRequired: boolean;
}

export interface StrategyAttachment {
  id: string;
  name: string;
  type: 'pdf' | 'image';
  url: string;                     // Data URL or object URL
  size?: string;
  uploadedAt: number;
}

export interface CustomStrategy {
  id: string;
  name: string;
  category:
    | 'General / Multi-Strategy'
    | 'ICT / SMC'
    | 'Trend Following'
    | 'Breakout / Momentum'
    | 'Mean Reversion'
    | 'Price Action'
    | 'Custom Playbook'
    | string;
  description: string;
  preferredTimeframes: string[];
  minTargetRR: number;
  defaultRiskPercent?: number;
  maxDailyTrades?: number;
  preferredSessions?: string[];
  preferredPairs?: string[];
  executionNotes?: string;
  targetNotes?: string;
  rules: StrategyRule[];
  attachments?: StrategyAttachment[];
  isDefault?: boolean;
  createdAt: number;
  updatedAt?: number;
  createdAtMicros?: string;
  updatedAtMicros?: string;
}

export interface EconomicNewsEvent {
  id: string;
  date?: string;                     // YYYY-MM-DD (required for dated live/backtest blackouts)
  currency: 'USD' | 'EUR' | 'GBP' | 'JPY' | 'CAD' | 'AUD' | 'XAU' | 'XAG' | string;
  title: string;
  impact: 'HIGH';
  timeUTC: string;                   // ISO or HH:MM
  isMajor: boolean;                  // NFP, CPI, FOMC (60m window instead of 15m)
  forecast?: string;
  previous?: string;
  actual?: string;
  source?: 'PROVIDER' | 'MANUAL' | 'CSV';
}

export interface StrategyPerformanceMetrics {
  totalTrades: number;
  winCount: number;
  lossCount: number;
  beCount: number;
  openCount: number;
  winRate: number;                   // percentage
  netR: number;                      // total net R (e.g. +42.5R)
  netPnLUSD: number;                 // total net $ (e.g. +$8,500)
  profitFactor: number;
  avgWinR: number;
  avgLossR: number;
  expectancyR: number;               // expected R per trade
  maxDrawdownR: number;              // max peak to trough drawdown in R
  maxDrawdownPercent: number;
  ruleComplianceRate: number;        // avg % of rules followed across trades
  
  todayTradesCount: number;
  todayLossCount: number;
  todayPnLUSD: number;
  isDailyLossCapTripped: boolean;    // >= 3 losses today
  isDailyTradeCapReached: boolean;   // >= 5 trades today
}

export type ThemeId =
  | 'infinity-gold'
  | 'light-prism'
  | 'dark-glacial'
  | 'obsidian-amber'
  | 'cyber-gold'
  | 'titanium-slate';

export interface ThemeTuningPreferences {
  glassBlurPx: number;      // 8..32 px
  surfaceOpacity: number;   // 20..95 %
  particleDensity: number;  // 20..100 %
  glowSoftness: number;     // 10..100 %
  cursorReactivity: number; // 0..100 %
  motionSpeed: number;      // 0..100 %
  particlesEnabled: boolean;
}

export const DEFAULT_THEME_TUNING: ThemeTuningPreferences = {
  glassBlurPx: 20,
  surfaceOpacity: 60,
  particleDensity: 70,
  glowSoftness: 65,
  cursorReactivity: 75,
  motionSpeed: 55,
  particlesEnabled: true,
};

export type LayoutDensity = 'default' | 'compact' | 'expanded';

export type AiProvider = AiProviderId;

export interface AiProviderConfig {
  provider: AiProvider;
  apiKey: string;
  backupApiKey?: string;
  model: string;
  baseUrl?: string;
}

export type MarketDataProviderId = 'NONE' | 'TWELVEDATA' | 'OANDA';
export type MarketKeyRole = 'auto' | 'scout_scan' | 'scout_lab';
export type MarketKeySlot = 'PRIMARY' | 'BACKUP';
export type MarketKeyRoutingMode = 'DEDICATED' | 'FAILOVER';

export interface MarketDataConfig {
  provider: MarketDataProviderId;
  apiKey: string;
  backupApiKey?: string;
  oandaAccountId?: string;
  oandaEnv?: 'practice' | 'live';
  scoutKeyRouting?: MarketKeyRoutingMode;
  scoutScanKeySlot?: MarketKeySlot;
}

export interface CalendarFeedConfig {
  providerName: string;
  feedUrl: string;
  apiKey?: string;
}

export interface WebhookSettingsConfig {
  defaultWebhookUrl: string;
  secretToken?: string;
  retryCount: number;
  isEnabled: boolean;
}

export interface SupabaseOverrideConfig {
  url: string;
  anonKey?: string;
}

export interface NewsFeedConfigItem {
  name: string;
  url: string;
}

export interface TradePlanConfig {
  planTitle: string;
  thesis: string;
  minTargetRR: number;
  minRiskPercent: number;
  maxRiskPercent: number;
  banRevengeTrading: boolean;
  enforcePlanInvariance: boolean;
  standardNewsBlackoutMin: number;
  majorNewsBlackoutMin: number;
  entryRules: string[];
}

export const DEFAULT_TRADE_PLAN: TradePlanConfig = GENERAL_TRADE_PLAN_PRESET;

export interface PreTradingChecklistItem {
  id: string;
  label: string;
  required: boolean;
}

export const DEFAULT_PRE_TRADING_CHECKLIST: PreTradingChecklistItem[] = [
  {
    id: 'pt-bias',
    label: 'Higher timeframe (4H / 1D) directional bias & key liquidity levels marked',
    required: true,
  },
  {
    id: 'pt-news',
    label: 'Checked economic calendar for upcoming high-impact news blackouts',
    required: true,
  },
  {
    id: 'pt-risk',
    label: 'Verified position size, stop-loss placement, and daily loss cushion',
    required: true,
  },
  {
    id: 'pt-mindset',
    label: 'Mental state is calm, objective, and free from FOMO or revenge bias',
    required: true,
  },
  {
    id: 'pt-plan',
    label: 'Invalidation level & take-profit targets defined prior to execution',
    required: false,
  },
];

export type NotificationCategory =
  | 'TRADE'
  | 'SESSION'
  | 'NEWS'
  | 'RISK'
  | 'PRICE_ALERT'
  | 'COACH'
  | 'SCOUT'
  | 'SYSTEM';

export type NotificationSeverity = 'info' | 'success' | 'warning' | 'critical';

export type NotificationSoundTone = 'soft' | 'chime' | 'pulse' | 'radar' | 'urgent';

export type ScoutNotificationEvent = 'NEW_SETUP' | 'BATCH_LOG' | 'OUTCOME' | 'MANUAL_LOG';

export type ScoutNotificationMinGrade = 'ANY' | 'C' | 'B' | 'A' | 'A+';

export interface OdinNotification {
  id: string;
  category: NotificationCategory;
  severity: NotificationSeverity;
  title: string;
  message: string;
  createdAt: number;
  createdAtMicros?: string; // YYYY-MM-DDTHH:mm:ss.uuuuuuZ
  read: boolean;
  scoutEvent?: ScoutNotificationEvent;
  popupDurationMs?: number;
  dedupeKey?: string;
  actionLabel?: string;
  actionTab?:
    | 'dashboard'
    | 'charts'
    | 'screener'
    | 'scout'
    | 'analytics'
    | 'journal'
    | 'backtest'
    | 'risk_rules'
    | 'news_ai'
    | 'settings';
  actionSettingsSection?: string;
  actionTradeId?: string;
  actionScoutAlertId?: string;
}

export interface NotificationCategoryPreferences {
  tradeMilestones: boolean;
  killZone: boolean;
  newsBlackout: boolean;
  riskLimits: boolean;
  priceAlerts: boolean;
  coachTilt: boolean;
  scoutAlerts?: boolean;
}

export interface ScoutNotificationPreferences {
  enabled: boolean;
  newSetups: boolean;
  batchAutoLog: boolean;
  outcomes: boolean;
  popupEnabled: boolean;
  popupDurationSec: number | null; // null = inherit global popupDurationSec
  soundEnabled: boolean;
  soundTone: NotificationSoundTone;
  soundVolume: number; // 0..100
  browserPush: boolean;
  minGrade: ScoutNotificationMinGrade;
}

export const DEFAULT_SCOUT_NOTIFICATION_PREFERENCES: ScoutNotificationPreferences = {
  enabled: true,
  newSetups: true,
  batchAutoLog: true,
  outcomes: true,
  popupEnabled: true,
  popupDurationSec: null,
  soundEnabled: true,
  soundTone: 'radar',
  soundVolume: 65,
  browserPush: false,
  minGrade: 'ANY',
};

export interface NotificationPreferences {
  enabled: boolean;
  popupEnabled?: boolean;
  popupDurationSec?: number; // Default 3 seconds
  criticalDurationSec?: number; // Default 3 seconds
  maxVisibleToasts?: number; // Default 3
  browserPush: boolean;
  soundChime: boolean;
  soundTone?: NotificationSoundTone;
  soundVolume?: number; // 0..100
  categories: NotificationCategoryPreferences;
  scout?: ScoutNotificationPreferences;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  enabled: true,
  popupEnabled: true,
  popupDurationSec: 3,
  criticalDurationSec: 3,
  maxVisibleToasts: 3,
  browserPush: false,
  soundChime: true,
  soundTone: 'chime',
  soundVolume: 60,
  categories: {
    tradeMilestones: true,
    killZone: true,
    newsBlackout: true,
    riskLimits: true,
    priceAlerts: true,
    coachTilt: true,
    scoutAlerts: true,
  },
  scout: DEFAULT_SCOUT_NOTIFICATION_PREFERENCES,
};

export type WidgetFeatureId =
  | 'account_equity'
  | 'prop_cushion'
  | 'kill_zone'
  | 'open_trades'
  | 'price_alerts'
  | 'quick_log';

export interface WidgetPreferences {
  enabledFeatures: WidgetFeatureId[];
  preferredPlatform: 'windows' | 'android';
  compactMode: boolean;
  refreshIntervalSec: number;
}

export const DEFAULT_WIDGET_PREFERENCES: WidgetPreferences = {
  enabledFeatures: ['account_equity', 'kill_zone', 'open_trades', 'quick_log'],
  preferredPlatform: 'windows',
  compactMode: false,
  refreshIntervalSec: 60,
};

export interface UserSettings {
  username: string;
  avatar: string; // URL or preset id
  title: string;
  theme: ThemeId;
  layoutDensity: LayoutDensity;
  glowBloom: boolean;
  showConstellations: boolean;
  activePairs: string[];
  sessionName: string;
  sessionStartUTC: string;
  sessionEndUTC: string;
  enableNYSession: boolean;
  nySessionStartUTC: string;
  nySessionEndUTC: string;
  defaultRiskPercent: number;
  maxDailyLosses: number;
  maxDailyTrades: number;
  minConfluenceRequired: number;
  primaryTimeframe: '1m' | '5m' | '15m' | '1h' | '4h' | '1D';
  timezone?: string;
  rolloverHourUTC?: number;
  tradePlan?: TradePlanConfig;
  preTradingChecklist?: PreTradingChecklistItem[];
  strictPreTradeChecklist?: boolean;
  notificationPreferences?: NotificationPreferences;
  widgetPreferences?: WidgetPreferences;
  tradingViewStudies?: string[];
  strategyIndicators?: Record<string, string[]>;
  autoApplyScoutStudies?: boolean;
  activeScoutStrategyId?: string;
  keepMeLoggedIn?: boolean;
  onboardingCompletedVersion?: number;
  themeTuning?: ThemeTuningPreferences;
  lastSeenUpdateVersion?: string;
  aiConfig: AiProviderConfig;
  marketDataConfig?: MarketDataConfig;
  calendarConfig?: CalendarFeedConfig;
  webhookConfig?: WebhookSettingsConfig;
  supabaseOverride?: SupabaseOverrideConfig;
  newsFeeds?: NewsFeedConfigItem[];
  allowedAiHosts?: string[];
}

export const DEFAULT_NEWS_FEEDS: NewsFeedConfigItem[] = DEFAULT_PUBLIC_NEWS_FEEDS;

export const DEFAULT_USER_SETTINGS: UserSettings = {
  username: 'ODIN TRADER',
  avatar: 'odin-sigil.png',
  title: 'Systematic Trader',
  theme: 'infinity-gold',
  layoutDensity: 'default',
  glowBloom: true,
  showConstellations: true,
  themeTuning: DEFAULT_THEME_TUNING,
  activePairs: ['EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/CAD', 'AUD/USD', 'XAU/USD', 'XAG/USD'],
  sessionName: 'London Kill Zone',
  sessionStartUTC: '06:00',
  sessionEndUTC: '09:00',
  enableNYSession: false,
  nySessionStartUTC: '12:00',
  nySessionEndUTC: '15:00',
  defaultRiskPercent: 1.0,
  maxDailyLosses: 3,
  maxDailyTrades: 5,
  minConfluenceRequired: 7,
  primaryTimeframe: '15m',
  timezone: 'Africa/Nairobi',
  tradePlan: DEFAULT_TRADE_PLAN,
  preTradingChecklist: DEFAULT_PRE_TRADING_CHECKLIST,
  strictPreTradeChecklist: false,
  keepMeLoggedIn: true,
  notificationPreferences: DEFAULT_NOTIFICATION_PREFERENCES,
  widgetPreferences: DEFAULT_WIDGET_PREFERENCES,
  aiConfig: {
    provider: 'GEMINI',
    apiKey: '',
    model: DEFAULT_AI_MODELS.GEMINI,
    baseUrl: '',
  },
  marketDataConfig: {
    provider: 'NONE',
    apiKey: '',
    oandaAccountId: '',
    oandaEnv: 'practice',
    scoutKeyRouting: 'DEDICATED',
    scoutScanKeySlot: 'PRIMARY',
  },
  calendarConfig: {
    providerName: '',
    feedUrl: '',
    apiKey: '',
  },
  webhookConfig: {
    defaultWebhookUrl: '',
    secretToken: '',
    retryCount: 3,
    isEnabled: true,
  },
  supabaseOverride: {
    url: '',
    anonKey: '',
  },
  newsFeeds: DEFAULT_NEWS_FEEDS,
  allowedAiHosts: [],
};
