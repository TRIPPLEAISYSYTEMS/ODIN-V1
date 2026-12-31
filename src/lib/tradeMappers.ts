import { Trade, TradingAccount, CustomStrategy, UserSettings, DEFAULT_USER_SETTINGS, GateOverride } from '../types/trade';
import { Instrument } from './instruments/registry';
import { BacktestRunRecord } from './db';
import {
  DbAccountBaseSchema,
  DbBacktestRunBaseSchema,
  DbInstrumentBaseSchema,
  DbSettingsBaseSchema,
  DbStrategyBaseSchema,
  DbTradeBaseSchema,
  SETTINGS_DENSITY_VALUES,
  SETTINGS_THEME_VALUES,
  SETTINGS_TIMEFRAME_VALUES,
  coerceArray,
  coerceEnum,
  coerceFiniteNumber,
  coerceOptionalFiniteNumber,
  coerceRecord,
  coerceTimestampMs,
  decodeSafeBatch,
  sanitizeStringArray,
  sanitizeWidgetPreferences,
  validateRowEnvelope,
} from './validation/dbRowSchemas';
import { sanitizeTradingViewStudies } from './charting/tradingViewStudies';
import { sanitizeStrategyIndicatorsMap } from './scout/strategyIndicators';

export function tradeToDbRecord(trade: Trade, userId: string) {
  return {
    id: String(trade.id),
    user_id: userId,
    account_id: trade.accountId ?? null,
    strategy_id: trade.strategyId ?? null,
    pair: trade.pair,
    direction: trade.direction,
    date: trade.date,
    time_utc: trade.timeUTC,
    session: trade.session || 'London Kill Zone',
    htf_bias: trade.htfBias,
    zone: trade.zone,
    poi_type: trade.poiType,
    timeframe_ltf: trade.timeframeLTF,
    timeframe_mtf: trade.timeframeMTF,
    timeframe_htf: trade.timeframeHTF || '4h',
    entry_price: trade.entryPrice,
    stop_loss_price: trade.stopLossPrice,
    take_profit_price: trade.takeProfitPrice,
    exit_price: trade.exitPrice ?? null,
    risk_percentage: trade.riskPercentage,
    risk_amount_usd: trade.riskAmountUSD,
    projected_rr: trade.projectedRR,
    realized_r: trade.realizedR ?? null,
    pnl_usd: trade.pnlUSD ?? null,
    status: trade.status,
    confluence_rules: trade.rules || {},
    custom_rules: trade.customRules || {},
    rule_compliance_score: trade.ruleComplianceScore ?? 0,
    is_backtest: Boolean(trade.isBacktest),
    gate_overrides: trade.gateOverrides ?? [],
    execution_meta: {
      accountEquity: trade.accountEquity,
      source: trade.source ?? null,
      ...(trade.tracking ? { tracking: trade.tracking } : {}),
      ...(trade.mt5Execution ? { mt5Execution: trade.mt5Execution } : {}),
      ...(trade.execution ? { execution: trade.execution } : {}),
      ...(Array.isArray(trade.rawBrokerEvents) && trade.rawBrokerEvents.length > 0
        ? { rawBrokerEvents: trade.rawBrokerEvents }
        : {}),
      ...(Array.isArray(trade.auditTrail) && trade.auditTrail.length > 0
        ? { auditTrail: trade.auditTrail }
        : {}),
      ...(trade.createdAtMicros ? { createdAtMicros: trade.createdAtMicros } : {}),
      ...(trade.updatedAtMicros ? { updatedAtMicros: trade.updatedAtMicros } : {}),
      ...(trade.closedAtMicros ? { closedAtMicros: trade.closedAtMicros } : {}),
      ...(trade.preTradingChecklist && Object.keys(trade.preTradingChecklist).length > 0
        ? { preTradingChecklist: trade.preTradingChecklist }
        : {}),
    },
    screenshots: trade.screenshots || [],
    mindset: trade.mindset || 'Calm & Objective',
    notes: trade.notes || '',
    lessons_learned: trade.lessonsLearned || '',
    tags: trade.tags || [],
    created_at: trade.createdAtMicros || new Date(trade.createdAt || Date.now()).toISOString(),
    updated_at: trade.updatedAtMicros || new Date(trade.updatedAt || Date.now()).toISOString(),
  };
}

export function dbRecordToTrade(row: any): Trade {
  const safeRow = row && typeof row === 'object' ? row : {};
  const execMeta = coerceRecord(safeRow.execution_meta, 'trades', 'execution_meta');
  const rawOverrides: GateOverride[] | undefined =
    Array.isArray(safeRow.gate_overrides) && safeRow.gate_overrides.length > 0 ? safeRow.gate_overrides : undefined;
  const rawCustomRules =
    safeRow.custom_rules &&
    typeof safeRow.custom_rules === 'object' &&
    !Array.isArray(safeRow.custom_rules) &&
    Object.keys(safeRow.custom_rules).length > 0
      ? safeRow.custom_rules
      : undefined;
  const rawPreTradingChecklist =
    execMeta.preTradingChecklist &&
    typeof execMeta.preTradingChecklist === 'object' &&
    !Array.isArray(execMeta.preTradingChecklist) &&
    Object.keys(execMeta.preTradingChecklist).length > 0
      ? execMeta.preTradingChecklist
      : undefined;

  const equityVal = safeRow.account_equity ?? execMeta.accountEquity ?? 50000;
  const sourceVal = safeRow.source ?? execMeta.source ?? undefined;
  const nowFallback = Date.now();

  return {
    id: String(safeRow.id ?? ''),
    accountId: safeRow.account_id ? String(safeRow.account_id) : undefined,
    strategyId: safeRow.strategy_id ? String(safeRow.strategy_id) : undefined,
    pair: typeof safeRow.pair === 'string' && safeRow.pair.trim() ? safeRow.pair : 'EUR/USD',
    direction: coerceEnum(safeRow.direction, ['BUY', 'SELL'] as const, 'BUY', 'trades', 'direction'),
    date: typeof safeRow.date === 'string' && safeRow.date ? safeRow.date : new Date(nowFallback).toISOString().split('T')[0],
    timeUTC: typeof safeRow.time_utc === 'string' && safeRow.time_utc ? safeRow.time_utc : '07:00',
    session: typeof safeRow.session === 'string' && safeRow.session ? safeRow.session : 'London Kill Zone',
    htfBias: coerceEnum(safeRow.htf_bias, ['Bullish', 'Bearish'] as const, 'Bullish', 'trades', 'htf_bias'),
    zone: coerceEnum(safeRow.zone, ['Discount', 'Premium'] as const, 'Discount', 'trades', 'zone'),
    poiType: safeRow.poi_type || 'FVG',
    timeframeLTF: coerceEnum(safeRow.timeframe_ltf, ['1m', '5m'] as const, '5m', 'trades', 'timeframe_ltf'),
    timeframeMTF: coerceEnum(safeRow.timeframe_mtf, ['15m', '1h'] as const, '15m', 'trades', 'timeframe_mtf'),
    timeframeHTF: safeRow.timeframe_htf || '4h',
    entryPrice: coerceFiniteNumber(safeRow.entry_price, 0, 'trades', 'entry_price'),
    stopLossPrice: coerceFiniteNumber(safeRow.stop_loss_price, 0, 'trades', 'stop_loss_price'),
    takeProfitPrice: coerceFiniteNumber(safeRow.take_profit_price, 0, 'trades', 'take_profit_price'),
    exitPrice: coerceOptionalFiniteNumber(safeRow.exit_price, 'trades', 'exit_price'),
    riskPercentage: coerceFiniteNumber(safeRow.risk_percentage ?? 1.0, 1.0, 'trades', 'risk_percentage'),
    accountEquity: coerceFiniteNumber(equityVal, 50000, 'trades', 'account_equity'),
    riskAmountUSD: coerceFiniteNumber(safeRow.risk_amount_usd, 0, 'trades', 'risk_amount_usd'),
    projectedRR: coerceFiniteNumber(safeRow.projected_rr, 2.0, 'trades', 'projected_rr'),
    realizedR: coerceOptionalFiniteNumber(safeRow.realized_r, 'trades', 'realized_r'),
    pnlUSD: coerceOptionalFiniteNumber(safeRow.pnl_usd, 'trades', 'pnl_usd'),
    status: coerceEnum(safeRow.status, ['WIN', 'LOSS', 'BREAKEVEN', 'OPEN'] as const, 'OPEN', 'trades', 'status'),
    rules: coerceRecord(safeRow.confluence_rules, 'trades', 'confluence_rules') as Trade['rules'],
    ...(rawPreTradingChecklist ? { preTradingChecklist: rawPreTradingChecklist } : {}),
    ...(rawCustomRules ? { customRules: rawCustomRules } : {}),
    ruleComplianceScore: coerceFiniteNumber(safeRow.rule_compliance_score ?? 0, 0, 'trades', 'rule_compliance_score'),
    ...(rawOverrides ? { gateOverrides: rawOverrides } : {}),
    isBacktest: Boolean(safeRow.is_backtest),
    source: sourceVal === null ? undefined : sourceVal,
    ...(execMeta.tracking && typeof execMeta.tracking === 'object' ? { tracking: execMeta.tracking } : {}),
    ...(execMeta.mt5Execution && typeof execMeta.mt5Execution === 'object' ? { mt5Execution: execMeta.mt5Execution } : {}),
    ...(execMeta.execution && typeof execMeta.execution === 'object' ? { execution: execMeta.execution } : {}),
    ...(Array.isArray(execMeta.rawBrokerEvents) ? { rawBrokerEvents: execMeta.rawBrokerEvents } : {}),
    ...(Array.isArray(execMeta.auditTrail) ? { auditTrail: execMeta.auditTrail } : {}),
    screenshots: coerceArray(safeRow.screenshots, 'trades', 'screenshots'),
    mindset: safeRow.mindset || 'Calm & Objective',
    notes: typeof safeRow.notes === 'string' ? safeRow.notes : '',
    lessonsLearned: typeof safeRow.lessons_learned === 'string' ? safeRow.lessons_learned : '',
    tags: coerceArray(safeRow.tags, 'trades', 'tags'),
    createdAt: coerceTimestampMs(safeRow.created_at, nowFallback, 'trades', 'created_at'),
    updatedAt: coerceTimestampMs(safeRow.updated_at, nowFallback, 'trades', 'updated_at'),
    ...(typeof execMeta.createdAtMicros === 'string' && execMeta.createdAtMicros
      ? { createdAtMicros: execMeta.createdAtMicros }
      : {}),
    ...(typeof execMeta.updatedAtMicros === 'string' && execMeta.updatedAtMicros
      ? { updatedAtMicros: execMeta.updatedAtMicros }
      : {}),
    ...(typeof execMeta.closedAtMicros === 'string' && execMeta.closedAtMicros
      ? { closedAtMicros: execMeta.closedAtMicros }
      : {}),
  };
}

export function decodeCloudTradesBatch(rows: unknown): Trade[] {
  return decodeSafeBatch(rows, 'trades', dbRecordToTrade, DbTradeBaseSchema);
}

export function accountToDbRecord(account: TradingAccount, userId: string) {
  return {
    id: String(account.id),
    user_id: userId,
    account_name: account.name,
    account_type: account.type,
    initial_balance: account.initialBalance,
    current_balance: account.currentBalance,
    currency: account.currency || 'USD',
    strategy_id: account.strategyId ?? null,
    prop_firm_config: account.propFirmConfig ?? null,
    transactions: account.transactions || [],
    created_at: account.createdAtMicros || new Date(account.createdAt || Date.now()).toISOString(),
    updated_at: account.updatedAtMicros || new Date(account.updatedAt || Date.now()).toISOString(),
  };
}

export function dbRecordToAccount(row: any): TradingAccount {
  const safeRow = row && typeof row === 'object' ? row : {};
  const nowFallback = Date.now();
  const initialBal = coerceFiniteNumber(safeRow.initial_balance ?? 50000, 50000, 'trading_accounts', 'initial_balance');
  const currentBal = coerceFiniteNumber(
    safeRow.current_balance ?? initialBal,
    initialBal,
    'trading_accounts',
    'current_balance'
  );
  return {
    id: String(safeRow.id ?? ''),
    name: safeRow.account_name || safeRow.name || 'Primary Trading Account',
    type: coerceEnum(safeRow.account_type ?? 'DEMO', ['DEMO', 'LIVE', 'PROP_FIRM'] as const, 'DEMO', 'trading_accounts', 'account_type'),
    initialBalance: initialBal,
    currentBalance: currentBal,
    currency: typeof safeRow.currency === 'string' && safeRow.currency ? safeRow.currency : 'USD',
    strategyId: safeRow.strategy_id ?? undefined,
    ...(safeRow.prop_firm_config && typeof safeRow.prop_firm_config === 'object'
      ? { propFirmConfig: safeRow.prop_firm_config }
      : {}),
    transactions: coerceArray(safeRow.transactions, 'trading_accounts', 'transactions'),
    createdAt: coerceTimestampMs(safeRow.created_at, nowFallback, 'trading_accounts', 'created_at'),
    updatedAt: coerceTimestampMs(safeRow.updated_at, nowFallback, 'trading_accounts', 'updated_at'),
    ...(typeof safeRow.created_at === 'string' && /\.\d{6}Z$/.test(safeRow.created_at)
      ? { createdAtMicros: safeRow.created_at }
      : {}),
    ...(typeof safeRow.updated_at === 'string' && /\.\d{6}Z$/.test(safeRow.updated_at)
      ? { updatedAtMicros: safeRow.updated_at }
      : {}),
  };
}

export function decodeCloudAccountsBatch(rows: unknown): TradingAccount[] {
  return decodeSafeBatch(rows, 'trading_accounts', dbRecordToAccount, DbAccountBaseSchema);
}

export function strategyToDbRecord(strategy: CustomStrategy & { updatedAt?: number }, userId: string) {
  const updatedMs = Number(strategy.updatedAt || strategy.createdAt || Date.now());
  return {
    user_id: userId,
    id: String(strategy.id),
    name: strategy.name,
    category: strategy.category || 'Custom Playbook',
    description: strategy.description || '',
    payload: {
      preferredTimeframes: Array.isArray(strategy.preferredTimeframes) ? strategy.preferredTimeframes : [],
      minTargetRR: Number(strategy.minTargetRR ?? 2),
      ...(typeof strategy.defaultRiskPercent === 'number' && Number.isFinite(strategy.defaultRiskPercent)
        ? { defaultRiskPercent: strategy.defaultRiskPercent }
        : {}),
      ...(typeof strategy.maxDailyTrades === 'number' && Number.isFinite(strategy.maxDailyTrades)
        ? { maxDailyTrades: strategy.maxDailyTrades }
        : {}),
      ...(Array.isArray(strategy.preferredSessions) ? { preferredSessions: strategy.preferredSessions } : {}),
      ...(Array.isArray(strategy.preferredPairs) ? { preferredPairs: strategy.preferredPairs } : {}),
      ...(typeof strategy.executionNotes === 'string' ? { executionNotes: strategy.executionNotes } : {}),
      ...(typeof strategy.targetNotes === 'string' ? { targetNotes: strategy.targetNotes } : {}),
      rules: Array.isArray(strategy.rules) ? strategy.rules : [],
      ...(Array.isArray(strategy.attachments) ? { attachments: strategy.attachments } : {}),
      ...(typeof strategy.isDefault === 'boolean' ? { isDefault: strategy.isDefault } : {}),
      updatedAt: updatedMs,
    },
    created_at: strategy.createdAtMicros || new Date(strategy.createdAt || Date.now()).toISOString(),
    updated_at: strategy.updatedAtMicros || new Date(updatedMs).toISOString(),
  };
}

export function dbRecordToStrategy(row: any): CustomStrategy & { updatedAt?: number } {
  const safeRow = row && typeof row === 'object' ? row : {};
  const payload = coerceRecord(safeRow.payload, 'user_strategies', 'payload');
  const nowFallback = Date.now();
  const createdMs = coerceTimestampMs(safeRow.created_at, nowFallback, 'user_strategies', 'created_at');
  const updatedMs = safeRow.updated_at
    ? coerceTimestampMs(safeRow.updated_at, createdMs, 'user_strategies', 'updated_at')
    : coerceFiniteNumber(payload.updatedAt ?? createdMs, createdMs, 'user_strategies', 'payload.updatedAt');
  return {
    id: String(safeRow.id ?? ''),
    name: typeof safeRow.name === 'string' && safeRow.name ? safeRow.name : 'Custom Strategy',
    category: typeof safeRow.category === 'string' && safeRow.category ? safeRow.category : 'Custom Playbook',
    description: typeof safeRow.description === 'string' ? safeRow.description : '',
    preferredTimeframes: Array.isArray(payload.preferredTimeframes) ? payload.preferredTimeframes : ['15m'],
    minTargetRR: coerceFiniteNumber(payload.minTargetRR ?? 2.0, 2.0, 'user_strategies', 'payload.minTargetRR'),
    ...(typeof payload.defaultRiskPercent === 'number' && Number.isFinite(payload.defaultRiskPercent)
      ? { defaultRiskPercent: payload.defaultRiskPercent }
      : {}),
    ...(typeof payload.maxDailyTrades === 'number' && Number.isFinite(payload.maxDailyTrades)
      ? { maxDailyTrades: payload.maxDailyTrades }
      : {}),
    ...(Array.isArray(payload.preferredSessions)
      ? { preferredSessions: payload.preferredSessions.filter((s: unknown): s is string => typeof s === 'string') }
      : {}),
    ...(Array.isArray(payload.preferredPairs)
      ? { preferredPairs: payload.preferredPairs.filter((s: unknown): s is string => typeof s === 'string') }
      : {}),
    ...(typeof payload.executionNotes === 'string' ? { executionNotes: payload.executionNotes } : {}),
    ...(typeof payload.targetNotes === 'string' ? { targetNotes: payload.targetNotes } : {}),
    rules: coerceArray(payload.rules, 'user_strategies', 'payload.rules'),
    ...(Array.isArray(payload.attachments) ? { attachments: payload.attachments } : {}),
    ...(typeof payload.isDefault === 'boolean' ? { isDefault: payload.isDefault } : {}),
    createdAt: createdMs,
    updatedAt: updatedMs,
    ...(typeof safeRow.created_at === 'string' && /\.\d{6}Z$/.test(safeRow.created_at)
      ? { createdAtMicros: safeRow.created_at }
      : {}),
    ...(typeof safeRow.updated_at === 'string' && /\.\d{6}Z$/.test(safeRow.updated_at)
      ? { updatedAtMicros: safeRow.updated_at }
      : {}),
  };
}

export function decodeCloudStrategiesBatch(rows: unknown): Array<CustomStrategy & { updatedAt?: number }> {
  return decodeSafeBatch(rows, 'user_strategies', dbRecordToStrategy, DbStrategyBaseSchema);
}

export function instrumentToDbRecord(inst: Instrument, userId: string) {
  return {
    user_id: userId,
    symbol: inst.symbol,
    display_name: inst.displayName,
    asset_class: inst.assetClass,
    pip_size: inst.pipSize,
    decimals: inst.decimals,
    contract_size: inst.contractSize,
    quote_currency: inst.quoteCurrency,
    default_spread_pips: inst.defaultSpreadPips,
    commission_per_lot_usd: inst.commissionPerLotUSD,
    min_lot: inst.minLot,
    max_lot: inst.maxLot,
    step_lot: inst.stepLot,
    provider_symbol: inst.providerSymbol ?? null,
    enabled: Boolean(inst.enabled),
    archived: Boolean(inst.archived),
    sort_order: inst.sortOrder ?? 0,
  };
}

export function dbRecordToInstrument(row: any): Instrument {
  const safeRow = row && typeof row === 'object' ? row : {};
  return {
    symbol: String(safeRow.symbol ?? ''),
    displayName: typeof safeRow.display_name === 'string' ? safeRow.display_name : String(safeRow.symbol ?? ''),
    assetClass: coerceEnum(
      safeRow.asset_class,
      ['forex', 'metal', 'crypto', 'index', 'commodity'] as const,
      'forex',
      'user_instruments',
      'asset_class'
    ),
    pipSize: coerceFiniteNumber(safeRow.pip_size, 0.0001, 'user_instruments', 'pip_size'),
    decimals: coerceFiniteNumber(safeRow.decimals, 5, 'user_instruments', 'decimals'),
    contractSize: coerceFiniteNumber(safeRow.contract_size, 100000, 'user_instruments', 'contract_size'),
    quoteCurrency: typeof safeRow.quote_currency === 'string' && safeRow.quote_currency ? safeRow.quote_currency : 'USD',
    defaultSpreadPips: coerceFiniteNumber(safeRow.default_spread_pips, 1.0, 'user_instruments', 'default_spread_pips'),
    commissionPerLotUSD: coerceFiniteNumber(safeRow.commission_per_lot_usd, 0, 'user_instruments', 'commission_per_lot_usd'),
    minLot: coerceFiniteNumber(safeRow.min_lot, 0.01, 'user_instruments', 'min_lot'),
    maxLot: coerceFiniteNumber(safeRow.max_lot, 100, 'user_instruments', 'max_lot'),
    stepLot: coerceFiniteNumber(safeRow.step_lot, 0.01, 'user_instruments', 'step_lot'),
    providerSymbol: safeRow.provider_symbol ?? undefined,
    enabled: Boolean(safeRow.enabled),
    archived: Boolean(safeRow.archived),
    sortOrder: coerceFiniteNumber(safeRow.sort_order ?? 0, 0, 'user_instruments', 'sort_order'),
  };
}

export function decodeCloudInstrumentsBatch(rows: unknown): Instrument[] {
  return decodeSafeBatch(rows, 'user_instruments', dbRecordToInstrument, DbInstrumentBaseSchema);
}

export function stripSecretsFromSettings(settings: UserSettings): UserSettings {
  const {
    aiConfig,
    marketDataConfig,
    calendarConfig,
    webhookConfig,
    supabaseOverride,
    ...rest
  } = settings;

  return {
    ...rest,
    aiConfig: {
      provider: aiConfig?.provider || DEFAULT_USER_SETTINGS.aiConfig.provider,
      apiKey: '',
      backupApiKey: '',
      model: aiConfig?.model || DEFAULT_USER_SETTINGS.aiConfig.model,
      baseUrl: aiConfig?.baseUrl || '',
    },
    ...(marketDataConfig
      ? {
          marketDataConfig: {
            provider: marketDataConfig.provider || 'NONE',
            apiKey: '',
            backupApiKey: '',
            oandaAccountId: marketDataConfig.oandaAccountId || '',
            oandaEnv: marketDataConfig.oandaEnv || 'practice',
            scoutKeyRouting:
              marketDataConfig.scoutKeyRouting === 'FAILOVER' ? 'FAILOVER' : 'DEDICATED',
            scoutScanKeySlot:
              marketDataConfig.scoutScanKeySlot === 'BACKUP' ? 'BACKUP' : 'PRIMARY',
          },
        }
      : {}),
    ...(calendarConfig
      ? {
          calendarConfig: {
            providerName: calendarConfig.providerName || '',
            feedUrl: calendarConfig.feedUrl || '',
            apiKey: '',
          },
        }
      : {}),
    ...(webhookConfig
      ? {
          webhookConfig: {
            defaultWebhookUrl: webhookConfig.defaultWebhookUrl || '',
            secretToken: '',
            retryCount: typeof webhookConfig.retryCount === 'number' ? webhookConfig.retryCount : 3,
            isEnabled: Boolean(webhookConfig.isEnabled ?? true),
          },
        }
      : {}),
    ...(supabaseOverride
      ? {
          supabaseOverride: {
            url: supabaseOverride.url || '',
            anonKey: '',
          },
        }
      : {}),
  };
}

export function settingsToDbRecord(settings: UserSettings, userId: string, updatedAtMs: number = Date.now()) {
  const safe = stripSecretsFromSettings(settings);
  const safeAiConfig = {
    provider: safe.aiConfig?.provider || DEFAULT_USER_SETTINGS.aiConfig.provider,
    model: safe.aiConfig?.model || DEFAULT_USER_SETTINGS.aiConfig.model,
    baseUrl: safe.aiConfig?.baseUrl || '',
  };

  const preferencesMeta: Record<string, any> = {};
  if (safe.marketDataConfig !== undefined) preferencesMeta.marketDataConfig = safe.marketDataConfig;
  if (safe.calendarConfig !== undefined) preferencesMeta.calendarConfig = safe.calendarConfig;
  if (safe.webhookConfig !== undefined) preferencesMeta.webhookConfig = safe.webhookConfig;
  if (safe.supabaseOverride !== undefined) preferencesMeta.supabaseOverride = safe.supabaseOverride;
  if (safe.newsFeeds !== undefined) preferencesMeta.newsFeeds = safe.newsFeeds;
  if (safe.allowedAiHosts !== undefined) preferencesMeta.allowedAiHosts = safe.allowedAiHosts;
  if (safe.tradePlan !== undefined) preferencesMeta.tradePlan = safe.tradePlan;
  if (safe.preTradingChecklist !== undefined) preferencesMeta.preTradingChecklist = safe.preTradingChecklist;
  if (safe.strictPreTradeChecklist !== undefined) {
    preferencesMeta.strictPreTradeChecklist = Boolean(safe.strictPreTradeChecklist);
  }
  if (safe.notificationPreferences !== undefined) {
    preferencesMeta.notificationPreferences = safe.notificationPreferences;
  }
  if (safe.widgetPreferences !== undefined) {
    preferencesMeta.widgetPreferences = safe.widgetPreferences;
  }
  if (Array.isArray(safe.tradingViewStudies)) {
    const cleanStudies = sanitizeTradingViewStudies(safe.tradingViewStudies);
    if (cleanStudies !== undefined) {
      preferencesMeta.tradingViewStudies = cleanStudies;
    }
  }
  if (safe.strategyIndicators && typeof safe.strategyIndicators === 'object') {
    const cleanMap = sanitizeStrategyIndicatorsMap(safe.strategyIndicators);
    if (cleanMap !== undefined) {
      preferencesMeta.strategyIndicators = cleanMap;
    }
  }
  if (typeof safe.autoApplyScoutStudies === 'boolean') {
    preferencesMeta.autoApplyScoutStudies = safe.autoApplyScoutStudies;
  }
  if (typeof safe.activeScoutStrategyId === 'string' && safe.activeScoutStrategyId.trim()) {
    preferencesMeta.activeScoutStrategyId = safe.activeScoutStrategyId.trim();
  }
  if (typeof safe.keepMeLoggedIn === 'boolean') {
    preferencesMeta.keepMeLoggedIn = safe.keepMeLoggedIn;
  }
  if (typeof safe.onboardingCompletedVersion === 'number') {
    preferencesMeta.onboardingCompletedVersion = safe.onboardingCompletedVersion;
  }
  if (safe.themeTuning && typeof safe.themeTuning === 'object') {
    preferencesMeta.themeTuning = safe.themeTuning;
  }
  if (typeof safe.lastSeenUpdateVersion === 'string' && safe.lastSeenUpdateVersion.trim()) {
    preferencesMeta.lastSeenUpdateVersion = safe.lastSeenUpdateVersion.trim();
  }

  return {
    user_id: userId,
    username: safe.username,
    avatar: safe.avatar,
    title: safe.title,
    theme: safe.theme,
    layout_density: safe.layoutDensity,
    glow_bloom: Boolean(safe.glowBloom),
    show_constellations: Boolean(safe.showConstellations),
    active_pairs: safe.activePairs,
    session_name: safe.sessionName,
    session_start_utc: safe.sessionStartUTC,
    session_end_utc: safe.sessionEndUTC,
    enable_ny_session: Boolean(safe.enableNYSession),
    ny_session_start_utc: safe.nySessionStartUTC,
    ny_session_end_utc: safe.nySessionEndUTC,
    default_risk_percent: safe.defaultRiskPercent,
    max_daily_losses: safe.maxDailyLosses,
    max_daily_trades: safe.maxDailyTrades,
    min_confluence_required: safe.minConfluenceRequired,
    primary_timeframe: safe.primaryTimeframe,
    timezone: safe.timezone ?? 'UTC',
    rollover_hour_utc: safe.rolloverHourUTC ?? 0,
    ai_config: safeAiConfig,
    preferences_meta: preferencesMeta,
    updated_at: new Date(updatedAtMs).toISOString(),
  };
}

export function dbRecordToSettings(row: any): UserSettings {
  const checked = validateRowEnvelope(DbSettingsBaseSchema, row, 'user_settings');
  const safeRow: Record<string, any> = checked || {};
  const rawAi: Record<string, any> | null =
    safeRow.ai_config && typeof safeRow.ai_config === 'object' ? safeRow.ai_config : null;
  const aiConfig =
    rawAi && rawAi.provider
      ? {
          provider: rawAi.provider,
          apiKey: '',
          backupApiKey: '',
          model: String(rawAi.model ?? ''),
          baseUrl: String(rawAi.baseUrl ?? ''),
        }
      : { ...DEFAULT_USER_SETTINGS.aiConfig, apiKey: '', backupApiKey: '' };

  const prefsMeta = coerceRecord(safeRow.preferences_meta, 'user_settings', 'preferences_meta');
  const sanitizedWidgets =
    prefsMeta.widgetPreferences !== undefined
      ? sanitizeWidgetPreferences(prefsMeta.widgetPreferences)
      : undefined;
  const sanitizedTvStudies =
    prefsMeta.tradingViewStudies !== undefined
      ? sanitizeTradingViewStudies(prefsMeta.tradingViewStudies)
      : undefined;
  const sanitizedStrategyIndicators =
    prefsMeta.strategyIndicators !== undefined
      ? sanitizeStrategyIndicatorsMap(prefsMeta.strategyIndicators)
      : undefined;

  return {
    username: typeof safeRow.username === 'string' ? safeRow.username : DEFAULT_USER_SETTINGS.username,
    avatar: typeof safeRow.avatar === 'string' ? safeRow.avatar : DEFAULT_USER_SETTINGS.avatar,
    title: typeof safeRow.title === 'string' ? safeRow.title : DEFAULT_USER_SETTINGS.title,
    theme: coerceEnum(
      safeRow.theme ?? DEFAULT_USER_SETTINGS.theme,
      SETTINGS_THEME_VALUES,
      DEFAULT_USER_SETTINGS.theme,
      'user_settings',
      'theme'
    ),
    layoutDensity: coerceEnum(
      safeRow.layout_density ?? DEFAULT_USER_SETTINGS.layoutDensity,
      SETTINGS_DENSITY_VALUES,
      DEFAULT_USER_SETTINGS.layoutDensity,
      'user_settings',
      'layout_density'
    ),
    glowBloom: safeRow.glow_bloom !== undefined ? Boolean(safeRow.glow_bloom) : DEFAULT_USER_SETTINGS.glowBloom,
    showConstellations:
      safeRow.show_constellations !== undefined
        ? Boolean(safeRow.show_constellations)
        : DEFAULT_USER_SETTINGS.showConstellations,
    activePairs: Array.isArray(safeRow.active_pairs)
      ? sanitizeStringArray(safeRow.active_pairs, DEFAULT_USER_SETTINGS.activePairs, 'user_settings', 'active_pairs')
      : Array.isArray(safeRow.custom_pairs)
        ? sanitizeStringArray(safeRow.custom_pairs, DEFAULT_USER_SETTINGS.activePairs, 'user_settings', 'custom_pairs')
        : DEFAULT_USER_SETTINGS.activePairs,
    sessionName: typeof safeRow.session_name === 'string' ? safeRow.session_name : DEFAULT_USER_SETTINGS.sessionName,
    sessionStartUTC:
      typeof safeRow.session_start_utc === 'string' ? safeRow.session_start_utc : DEFAULT_USER_SETTINGS.sessionStartUTC,
    sessionEndUTC:
      typeof safeRow.session_end_utc === 'string' ? safeRow.session_end_utc : DEFAULT_USER_SETTINGS.sessionEndUTC,
    enableNYSession:
      safeRow.enable_ny_session !== undefined ? Boolean(safeRow.enable_ny_session) : DEFAULT_USER_SETTINGS.enableNYSession,
    nySessionStartUTC:
      typeof safeRow.ny_session_start_utc === 'string'
        ? safeRow.ny_session_start_utc
        : DEFAULT_USER_SETTINGS.nySessionStartUTC,
    nySessionEndUTC:
      typeof safeRow.ny_session_end_utc === 'string'
        ? safeRow.ny_session_end_utc
        : DEFAULT_USER_SETTINGS.nySessionEndUTC,
    defaultRiskPercent: coerceFiniteNumber(
      safeRow.default_risk_percent ?? DEFAULT_USER_SETTINGS.defaultRiskPercent,
      DEFAULT_USER_SETTINGS.defaultRiskPercent,
      'user_settings',
      'default_risk_percent'
    ),
    maxDailyLosses: coerceFiniteNumber(
      safeRow.max_daily_losses ?? DEFAULT_USER_SETTINGS.maxDailyLosses,
      DEFAULT_USER_SETTINGS.maxDailyLosses,
      'user_settings',
      'max_daily_losses'
    ),
    maxDailyTrades: coerceFiniteNumber(
      safeRow.max_daily_trades ?? DEFAULT_USER_SETTINGS.maxDailyTrades,
      DEFAULT_USER_SETTINGS.maxDailyTrades,
      'user_settings',
      'max_daily_trades'
    ),
    minConfluenceRequired: coerceFiniteNumber(
      safeRow.min_confluence_required ?? DEFAULT_USER_SETTINGS.minConfluenceRequired,
      DEFAULT_USER_SETTINGS.minConfluenceRequired,
      'user_settings',
      'min_confluence_required'
    ),
    primaryTimeframe: coerceEnum(
      safeRow.primary_timeframe ?? DEFAULT_USER_SETTINGS.primaryTimeframe,
      SETTINGS_TIMEFRAME_VALUES,
      DEFAULT_USER_SETTINGS.primaryTimeframe,
      'user_settings',
      'primary_timeframe'
    ),
    timezone: typeof safeRow.timezone === 'string' ? safeRow.timezone : 'UTC',
    rolloverHourUTC:
      safeRow.rollover_hour_utc !== undefined && safeRow.rollover_hour_utc !== null
        ? coerceFiniteNumber(safeRow.rollover_hour_utc, 0, 'user_settings', 'rollover_hour_utc')
        : 0,
    aiConfig,
    ...(prefsMeta.marketDataConfig && typeof prefsMeta.marketDataConfig === 'object'
      ? {
          marketDataConfig: {
            provider: prefsMeta.marketDataConfig.provider || 'NONE',
            apiKey: '',
            backupApiKey: '',
            oandaAccountId: prefsMeta.marketDataConfig.oandaAccountId || '',
            oandaEnv: prefsMeta.marketDataConfig.oandaEnv === 'live' ? 'live' : 'practice',
            scoutKeyRouting:
              prefsMeta.marketDataConfig.scoutKeyRouting === 'FAILOVER' ? 'FAILOVER' : 'DEDICATED',
            scoutScanKeySlot:
              prefsMeta.marketDataConfig.scoutScanKeySlot === 'BACKUP' ? 'BACKUP' : 'PRIMARY',
          },
        }
      : {}),
    ...(prefsMeta.calendarConfig && typeof prefsMeta.calendarConfig === 'object'
      ? {
          calendarConfig: {
            providerName: prefsMeta.calendarConfig.providerName || '',
            feedUrl: prefsMeta.calendarConfig.feedUrl || '',
            apiKey: '',
          },
        }
      : {}),
    ...(prefsMeta.webhookConfig && typeof prefsMeta.webhookConfig === 'object'
      ? {
          webhookConfig: {
            defaultWebhookUrl: prefsMeta.webhookConfig.defaultWebhookUrl || '',
            secretToken: '',
            retryCount: typeof prefsMeta.webhookConfig.retryCount === 'number' ? prefsMeta.webhookConfig.retryCount : 3,
            isEnabled: Boolean(prefsMeta.webhookConfig.isEnabled ?? true),
          },
        }
      : {}),
    ...(prefsMeta.supabaseOverride && typeof prefsMeta.supabaseOverride === 'object'
      ? {
          supabaseOverride: {
            url: prefsMeta.supabaseOverride.url || '',
            anonKey: '',
          },
        }
      : {}),
    ...(Array.isArray(prefsMeta.newsFeeds) ? { newsFeeds: prefsMeta.newsFeeds } : {}),
    ...(Array.isArray(prefsMeta.allowedAiHosts) ? { allowedAiHosts: prefsMeta.allowedAiHosts } : {}),
    ...(prefsMeta.tradePlan && typeof prefsMeta.tradePlan === 'object'
      ? { tradePlan: prefsMeta.tradePlan }
      : {}),
    ...(Array.isArray(prefsMeta.preTradingChecklist)
      ? { preTradingChecklist: prefsMeta.preTradingChecklist }
      : {}),
    ...(typeof prefsMeta.strictPreTradeChecklist === 'boolean'
      ? { strictPreTradeChecklist: prefsMeta.strictPreTradeChecklist }
      : {}),
    ...(prefsMeta.notificationPreferences && typeof prefsMeta.notificationPreferences === 'object'
      ? { notificationPreferences: prefsMeta.notificationPreferences }
      : {}),
    ...(sanitizedWidgets ? { widgetPreferences: sanitizedWidgets } : {}),
    ...(sanitizedTvStudies !== undefined ? { tradingViewStudies: sanitizedTvStudies } : {}),
    ...(sanitizedStrategyIndicators !== undefined
      ? { strategyIndicators: sanitizedStrategyIndicators }
      : {}),
    ...(typeof prefsMeta.autoApplyScoutStudies === 'boolean'
      ? { autoApplyScoutStudies: prefsMeta.autoApplyScoutStudies }
      : {}),
    ...(typeof prefsMeta.activeScoutStrategyId === 'string' && prefsMeta.activeScoutStrategyId.trim()
      ? { activeScoutStrategyId: prefsMeta.activeScoutStrategyId.trim() }
      : {}),
    ...(typeof prefsMeta.keepMeLoggedIn === 'boolean'
      ? { keepMeLoggedIn: prefsMeta.keepMeLoggedIn }
      : {}),
    ...(typeof prefsMeta.onboardingCompletedVersion === 'number'
      ? { onboardingCompletedVersion: prefsMeta.onboardingCompletedVersion }
      : {}),
    ...(prefsMeta.themeTuning && typeof prefsMeta.themeTuning === 'object'
      ? { themeTuning: prefsMeta.themeTuning }
      : {}),
    ...(typeof prefsMeta.lastSeenUpdateVersion === 'string' && prefsMeta.lastSeenUpdateVersion.trim()
      ? { lastSeenUpdateVersion: prefsMeta.lastSeenUpdateVersion.trim() }
      : {}),
  };
}

export function backtestRunToDbRecord(run: BacktestRunRecord, userId: string) {
  return {
    id: String(run.id),
    user_id: userId,
    hash: run.hash,
    strategy_id: run.strategyId,
    strategy_name: run.strategyName,
    symbols: run.symbols || [],
    date_range: run.dateRange,
    timeframe: run.timeframe,
    sizing_model: run.sizingModel,
    sizing_value: run.sizingValue,
    costs: run.costs,
    metrics: run.metrics || {},
    trades_count: run.tradesCount ?? 0,
    trades: run.trades || [],
    same_bar_ambiguity_count: run.sameBarAmbiguityCount ?? 0,
    coverage_override: run.coverageOverride ?? null,
    news_filter: run.newsFilter ?? null,
    created_at: new Date(run.createdAt || Date.now()).toISOString(),
    updated_at: new Date(run.createdAt || Date.now()).toISOString(),
  };
}

export function dbRecordToBacktestRun(row: any): BacktestRunRecord {
  const safeRow = row && typeof row === 'object' ? row : {};
  return {
    id: String(safeRow.id ?? ''),
    hash: safeRow.hash || '',
    strategyId: safeRow.strategy_id || '',
    strategyName: safeRow.strategy_name || 'Strategy',
    symbols: coerceArray(safeRow.symbols, 'backtest_runs', 'symbols'),
    dateRange: safeRow.date_range,
    timeframe: safeRow.timeframe || '15m',
    sizingModel: safeRow.sizing_model || 'risk_percent',
    sizingValue: coerceFiniteNumber(safeRow.sizing_value, 1, 'backtest_runs', 'sizing_value'),
    costs: safeRow.costs,
    metrics: coerceRecord(safeRow.metrics, 'backtest_runs', 'metrics') as BacktestRunRecord['metrics'],
    tradesCount: coerceFiniteNumber(safeRow.trades_count ?? 0, 0, 'backtest_runs', 'trades_count'),
    trades: coerceArray(safeRow.trades, 'backtest_runs', 'trades'),
    sameBarAmbiguityCount: coerceFiniteNumber(
      safeRow.same_bar_ambiguity_count ?? 0,
      0,
      'backtest_runs',
      'same_bar_ambiguity_count'
    ),
    ...(safeRow.coverage_override ? { coverageOverride: safeRow.coverage_override } : {}),
    ...(safeRow.news_filter ? { newsFilter: safeRow.news_filter } : {}),
    createdAt: coerceTimestampMs(safeRow.created_at, Date.now(), 'backtest_runs', 'created_at'),
  };
}

export function decodeCloudBacktestRunsBatch(rows: unknown): BacktestRunRecord[] {
  return decodeSafeBatch(rows, 'backtest_runs', dbRecordToBacktestRun, DbBacktestRunBaseSchema);
}

/**
 * Per-record Last-Write-Wins (LWW) merge keyed by `id`.
 * Never discards local-only records or overwrites newer local edits with stale cloud rows.
 */
export function mergeByUpdatedAt<T extends { id: string; updatedAt?: number }>(
  localRecords: T[],
  cloudRecords: T[]
): T[] {
  const mergedMap = new Map<string, T>();

  for (const local of localRecords) {
    if (local && local.id) {
      mergedMap.set(String(local.id), local);
    }
  }

  for (const cloud of cloudRecords) {
    if (!cloud || !cloud.id) continue;
    const key = String(cloud.id);
    const existing = mergedMap.get(key);
    if (!existing) {
      mergedMap.set(key, cloud);
    } else {
      const localTs = Number(existing.updatedAt ?? 0);
      const cloudTs = Number(cloud.updatedAt ?? 0);
      if (cloudTs > localTs) {
        mergedMap.set(key, cloud);
      }
    }
  }

  return Array.from(mergedMap.values());
}
