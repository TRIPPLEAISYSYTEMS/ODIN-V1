import { Trade, TradingAccount, CustomStrategy, UserSettings, DEFAULT_USER_SETTINGS, GateOverride } from '../types/trade';
import { Instrument } from './instruments/registry';
import { BacktestRunRecord } from './db';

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
      ...(trade.preTradingChecklist && Object.keys(trade.preTradingChecklist).length > 0
        ? { preTradingChecklist: trade.preTradingChecklist }
        : {}),
    },
    screenshots: trade.screenshots || [],
    mindset: trade.mindset || 'Calm & Objective',
    notes: trade.notes || '',
    lessons_learned: trade.lessonsLearned || '',
    tags: trade.tags || [],
    created_at: new Date(trade.createdAt || Date.now()).toISOString(),
    updated_at: new Date(trade.updatedAt || Date.now()).toISOString(),
  };
}

export function dbRecordToTrade(row: any): Trade {
  const execMeta = row.execution_meta && typeof row.execution_meta === 'object' ? row.execution_meta : {};
  const rawOverrides: GateOverride[] | undefined =
    Array.isArray(row.gate_overrides) && row.gate_overrides.length > 0 ? row.gate_overrides : undefined;
  const rawCustomRules =
    row.custom_rules && typeof row.custom_rules === 'object' && Object.keys(row.custom_rules).length > 0
      ? row.custom_rules
      : undefined;
  const rawPreTradingChecklist =
    execMeta.preTradingChecklist &&
    typeof execMeta.preTradingChecklist === 'object' &&
    Object.keys(execMeta.preTradingChecklist).length > 0
      ? execMeta.preTradingChecklist
      : undefined;

  const equityVal = row.account_equity ?? execMeta.accountEquity ?? 50000;
  const sourceVal = row.source ?? execMeta.source ?? undefined;

  return {
    id: String(row.id),
    accountId: row.account_id ?? undefined,
    strategyId: row.strategy_id ?? undefined,
    pair: row.pair,
    direction: row.direction,
    date: row.date,
    timeUTC: row.time_utc,
    session: row.session,
    htfBias: row.htf_bias,
    zone: row.zone,
    poiType: row.poi_type,
    timeframeLTF: row.timeframe_ltf,
    timeframeMTF: row.timeframe_mtf,
    timeframeHTF: row.timeframe_htf || '4h',
    entryPrice: Number(row.entry_price),
    stopLossPrice: Number(row.stop_loss_price),
    takeProfitPrice: Number(row.take_profit_price),
    exitPrice: row.exit_price !== null && row.exit_price !== undefined ? Number(row.exit_price) : undefined,
    riskPercentage: Number(row.risk_percentage ?? 1.0),
    accountEquity: Number(equityVal),
    riskAmountUSD: Number(row.risk_amount_usd),
    projectedRR: Number(row.projected_rr),
    realizedR: row.realized_r !== null && row.realized_r !== undefined ? Number(row.realized_r) : undefined,
    pnlUSD: row.pnl_usd !== null && row.pnl_usd !== undefined ? Number(row.pnl_usd) : undefined,
    status: row.status,
    rules: row.confluence_rules || {},
    ...(rawPreTradingChecklist ? { preTradingChecklist: rawPreTradingChecklist } : {}),
    ...(rawCustomRules ? { customRules: rawCustomRules } : {}),
    ruleComplianceScore: Number(row.rule_compliance_score ?? 0),
    ...(rawOverrides ? { gateOverrides: rawOverrides } : {}),
    isBacktest: Boolean(row.is_backtest),
    source: sourceVal === null ? undefined : sourceVal,
    ...(execMeta.tracking ? { tracking: execMeta.tracking } : {}),
    screenshots: Array.isArray(row.screenshots) ? row.screenshots : [],
    mindset: row.mindset || 'Calm & Objective',
    notes: row.notes || '',
    lessonsLearned: row.lessons_learned || '',
    tags: Array.isArray(row.tags) ? row.tags : [],
    createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
    updatedAt: row.updated_at ? new Date(row.updated_at).getTime() : Date.now(),
  };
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
    created_at: new Date(account.createdAt || Date.now()).toISOString(),
    updated_at: new Date(account.updatedAt || Date.now()).toISOString(),
  };
}

export function dbRecordToAccount(row: any): TradingAccount {
  return {
    id: String(row.id),
    name: row.account_name || row.name || 'Primary Trading Account',
    type: row.account_type || 'DEMO',
    initialBalance: Number(row.initial_balance ?? 50000),
    currentBalance: Number(row.current_balance ?? row.initial_balance ?? 50000),
    currency: row.currency || 'USD',
    strategyId: row.strategy_id ?? undefined,
    ...(row.prop_firm_config ? { propFirmConfig: row.prop_firm_config } : {}),
    transactions: Array.isArray(row.transactions) ? row.transactions : [],
    createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
    updatedAt: row.updated_at ? new Date(row.updated_at).getTime() : Date.now(),
  };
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
      rules: Array.isArray(strategy.rules) ? strategy.rules : [],
      ...(Array.isArray(strategy.attachments) ? { attachments: strategy.attachments } : {}),
      ...(typeof strategy.isDefault === 'boolean' ? { isDefault: strategy.isDefault } : {}),
      updatedAt: updatedMs,
    },
    created_at: new Date(strategy.createdAt || Date.now()).toISOString(),
    updated_at: new Date(updatedMs).toISOString(),
  };
}

export function dbRecordToStrategy(row: any): CustomStrategy & { updatedAt?: number } {
  const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
  const createdMs = row.created_at ? new Date(row.created_at).getTime() : Date.now();
  const updatedMs = row.updated_at
    ? new Date(row.updated_at).getTime()
    : Number(payload.updatedAt ?? createdMs);
  return {
    id: String(row.id),
    name: row.name || 'Custom Strategy',
    category: row.category || 'Custom Playbook',
    description: row.description || '',
    preferredTimeframes: Array.isArray(payload.preferredTimeframes) ? payload.preferredTimeframes : ['15m'],
    minTargetRR: Number(payload.minTargetRR ?? 2.0),
    rules: Array.isArray(payload.rules) ? payload.rules : [],
    ...(Array.isArray(payload.attachments) ? { attachments: payload.attachments } : {}),
    ...(typeof payload.isDefault === 'boolean' ? { isDefault: payload.isDefault } : {}),
    createdAt: createdMs,
    updatedAt: updatedMs,
  };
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
  return {
    symbol: row.symbol,
    displayName: row.display_name,
    assetClass: row.asset_class,
    pipSize: Number(row.pip_size),
    decimals: Number(row.decimals),
    contractSize: Number(row.contract_size),
    quoteCurrency: row.quote_currency,
    defaultSpreadPips: Number(row.default_spread_pips),
    commissionPerLotUSD: Number(row.commission_per_lot_usd),
    minLot: Number(row.min_lot),
    maxLot: Number(row.max_lot),
    stepLot: Number(row.step_lot),
    providerSymbol: row.provider_symbol ?? undefined,
    enabled: Boolean(row.enabled),
    archived: Boolean(row.archived),
    sortOrder: Number(row.sort_order ?? 0),
  };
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
      model: aiConfig?.model || DEFAULT_USER_SETTINGS.aiConfig.model,
      baseUrl: aiConfig?.baseUrl || '',
    },
    ...(marketDataConfig
      ? {
          marketDataConfig: {
            provider: marketDataConfig.provider || 'NONE',
            apiKey: '',
            oandaAccountId: marketDataConfig.oandaAccountId || '',
            oandaEnv: marketDataConfig.oandaEnv || 'practice',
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
  if (typeof safe.onboardingCompletedVersion === 'number') {
    preferencesMeta.onboardingCompletedVersion = safe.onboardingCompletedVersion;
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
  const rawAi = row.ai_config && typeof row.ai_config === 'object' ? row.ai_config : null;
  const aiConfig =
    rawAi && rawAi.provider
      ? {
          provider: rawAi.provider,
          apiKey: '',
          model: String(rawAi.model ?? ''),
          baseUrl: String(rawAi.baseUrl ?? ''),
        }
      : { ...DEFAULT_USER_SETTINGS.aiConfig, apiKey: '' };

  const prefsMeta = row.preferences_meta && typeof row.preferences_meta === 'object' ? row.preferences_meta : {};

  return {
    username: row.username ?? DEFAULT_USER_SETTINGS.username,
    avatar: row.avatar ?? DEFAULT_USER_SETTINGS.avatar,
    title: row.title ?? DEFAULT_USER_SETTINGS.title,
    theme: row.theme ?? DEFAULT_USER_SETTINGS.theme,
    layoutDensity: row.layout_density ?? DEFAULT_USER_SETTINGS.layoutDensity,
    glowBloom: row.glow_bloom !== undefined ? Boolean(row.glow_bloom) : DEFAULT_USER_SETTINGS.glowBloom,
    showConstellations:
      row.show_constellations !== undefined
        ? Boolean(row.show_constellations)
        : DEFAULT_USER_SETTINGS.showConstellations,
    activePairs: Array.isArray(row.active_pairs)
      ? row.active_pairs
      : Array.isArray(row.custom_pairs)
        ? row.custom_pairs
        : DEFAULT_USER_SETTINGS.activePairs,
    sessionName: row.session_name ?? DEFAULT_USER_SETTINGS.sessionName,
    sessionStartUTC: row.session_start_utc ?? DEFAULT_USER_SETTINGS.sessionStartUTC,
    sessionEndUTC: row.session_end_utc ?? DEFAULT_USER_SETTINGS.sessionEndUTC,
    enableNYSession:
      row.enable_ny_session !== undefined ? Boolean(row.enable_ny_session) : DEFAULT_USER_SETTINGS.enableNYSession,
    nySessionStartUTC: row.ny_session_start_utc ?? DEFAULT_USER_SETTINGS.nySessionStartUTC,
    nySessionEndUTC: row.ny_session_end_utc ?? DEFAULT_USER_SETTINGS.nySessionEndUTC,
    defaultRiskPercent: Number(row.default_risk_percent ?? DEFAULT_USER_SETTINGS.defaultRiskPercent),
    maxDailyLosses: Number(row.max_daily_losses ?? DEFAULT_USER_SETTINGS.maxDailyLosses),
    maxDailyTrades: Number(row.max_daily_trades ?? DEFAULT_USER_SETTINGS.maxDailyTrades),
    minConfluenceRequired: Number(row.min_confluence_required ?? DEFAULT_USER_SETTINGS.minConfluenceRequired),
    primaryTimeframe: row.primary_timeframe ?? DEFAULT_USER_SETTINGS.primaryTimeframe,
    timezone: row.timezone ?? 'UTC',
    rolloverHourUTC: row.rollover_hour_utc !== undefined && row.rollover_hour_utc !== null ? Number(row.rollover_hour_utc) : 0,
    aiConfig,
    ...(prefsMeta.marketDataConfig && typeof prefsMeta.marketDataConfig === 'object'
      ? {
          marketDataConfig: {
            provider: prefsMeta.marketDataConfig.provider || 'NONE',
            apiKey: '',
            oandaAccountId: prefsMeta.marketDataConfig.oandaAccountId || '',
            oandaEnv: prefsMeta.marketDataConfig.oandaEnv === 'live' ? 'live' : 'practice',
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
    ...(typeof prefsMeta.onboardingCompletedVersion === 'number'
      ? { onboardingCompletedVersion: prefsMeta.onboardingCompletedVersion }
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
  return {
    id: String(row.id),
    hash: row.hash,
    strategyId: row.strategy_id,
    strategyName: row.strategy_name,
    symbols: Array.isArray(row.symbols) ? row.symbols : [],
    dateRange: row.date_range,
    timeframe: row.timeframe,
    sizingModel: row.sizing_model,
    sizingValue: Number(row.sizing_value),
    costs: row.costs,
    metrics: row.metrics || {},
    tradesCount: Number(row.trades_count ?? 0),
    trades: Array.isArray(row.trades) ? row.trades : [],
    sameBarAmbiguityCount: Number(row.same_bar_ambiguity_count ?? 0),
    ...(row.coverage_override ? { coverageOverride: row.coverage_override } : {}),
    ...(row.news_filter ? { newsFilter: row.news_filter } : {}),
    createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
  };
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
