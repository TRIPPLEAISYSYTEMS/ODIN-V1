import {
  UserSettings,
  DEFAULT_USER_SETTINGS,
  DEFAULT_TRADE_PLAN,
  DEFAULT_PRE_TRADING_CHECKLIST,
  DEFAULT_NOTIFICATION_PREFERENCES,
  DEFAULT_SCOUT_NOTIFICATION_PREFERENCES,
  DEFAULT_THEME_TUNING,
  NotificationSoundTone,
  ScoutNotificationMinGrade,
  Trade,
  TradingAccount,
  CustomStrategy,
} from '../types/trade';
import { stripSecretsFromSettings } from './tradeMappers';
import { readKeepMeLoggedInPreference } from './authSessionPrefs';

export const APP_DATA_SCHEMA_VERSION = 2;

export const APP_STATE_KEYS = {
  SETTINGS: 'user_settings',
  PAIRS: 'available_pairs',
  ACTIVE_ACCOUNT_ID: 'active_account_id',
  ACTIVE_STRATEGY_ID: 'active_strategy_id',
  DEFAULT_RISK: 'default_risk_percent',
  SCHEMA_VERSION: 'app_schema_version',
  TOMBSTONES: 'deleted_tombstones',
} as const;

export interface DeletedTombstones {
  trades: Record<string, number>;
  accounts: Record<string, number>;
  strategies: Record<string, number>;
}

export const EMPTY_TOMBSTONES: DeletedTombstones = {
  trades: {},
  accounts: {},
  strategies: {},
};

/**
 * Forward-compatible settings hydrator for app updates & schema changes.
 * Always preserves user customizations (including custom empty arrays) while
 * cleanly backfilling newly added setting keys from DEFAULT_USER_SETTINGS.
 */
export function hydrateSettingsWithDefaults(
  rawSettings: Partial<UserSettings> | null | undefined
): UserSettings {
  const src = rawSettings && typeof rawSettings === 'object' ? rawSettings : {};

  const merged: UserSettings = {
    ...DEFAULT_USER_SETTINGS,
    ...src,
    aiConfig: {
      ...DEFAULT_USER_SETTINGS.aiConfig,
      ...(src.aiConfig || {}),
    },
    marketDataConfig: {
      ...DEFAULT_USER_SETTINGS.marketDataConfig!,
      ...(src.marketDataConfig || {}),
      scoutKeyRouting:
        src.marketDataConfig?.scoutKeyRouting === 'FAILOVER' ? 'FAILOVER' : 'DEDICATED',
      scoutScanKeySlot:
        src.marketDataConfig?.scoutScanKeySlot === 'BACKUP' ? 'BACKUP' : 'PRIMARY',
    },
    calendarConfig: {
      ...DEFAULT_USER_SETTINGS.calendarConfig!,
      ...(src.calendarConfig || {}),
    },
    webhookConfig: {
      ...DEFAULT_USER_SETTINGS.webhookConfig!,
      ...(src.webhookConfig || {}),
    },
    supabaseOverride: {
      ...DEFAULT_USER_SETTINGS.supabaseOverride!,
      ...(src.supabaseOverride || {}),
    },
    tradePlan: {
      ...DEFAULT_TRADE_PLAN,
      ...(src.tradePlan || {}),
      entryRules: Array.isArray(src.tradePlan?.entryRules)
        ? src.tradePlan.entryRules
        : DEFAULT_TRADE_PLAN.entryRules,
    },
    preTradingChecklist: Array.isArray(src.preTradingChecklist)
      ? src.preTradingChecklist
      : DEFAULT_PRE_TRADING_CHECKLIST,
    strictPreTradeChecklist:
      typeof src.strictPreTradeChecklist === 'boolean'
        ? src.strictPreTradeChecklist
        : Boolean(DEFAULT_USER_SETTINGS.strictPreTradeChecklist ?? false),
    notificationPreferences: (() => {
      const rawNotif = src.notificationPreferences;
      const rawScout = rawNotif?.scout;
      const validTones: NotificationSoundTone[] = ['soft', 'chime', 'pulse', 'radar', 'urgent'];
      const validGrades: ScoutNotificationMinGrade[] = ['ANY', 'C', 'B', 'A', 'A+'];
      const clampSec = (v: unknown, fallback: number): number => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.min(30, Math.max(1, Math.round(n))) : fallback;
      };
      const clampVol = (v: unknown, fallback: number): number => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : fallback;
      };
      const clampMaxToasts = (v: unknown, fallback: number): number => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.min(6, Math.max(1, Math.round(n))) : fallback;
      };

      return {
        enabled:
          typeof rawNotif?.enabled === 'boolean'
            ? rawNotif.enabled
            : DEFAULT_NOTIFICATION_PREFERENCES.enabled,
        popupEnabled:
          typeof rawNotif?.popupEnabled === 'boolean'
            ? rawNotif.popupEnabled
            : DEFAULT_NOTIFICATION_PREFERENCES.popupEnabled ?? true,
        popupDurationSec: clampSec(
          rawNotif?.popupDurationSec,
          DEFAULT_NOTIFICATION_PREFERENCES.popupDurationSec ?? 3
        ),
        criticalDurationSec: clampSec(
          rawNotif?.criticalDurationSec,
          DEFAULT_NOTIFICATION_PREFERENCES.criticalDurationSec ?? 3
        ),
        maxVisibleToasts: clampMaxToasts(
          rawNotif?.maxVisibleToasts,
          DEFAULT_NOTIFICATION_PREFERENCES.maxVisibleToasts ?? 3
        ),
        browserPush:
          typeof rawNotif?.browserPush === 'boolean'
            ? rawNotif.browserPush
            : DEFAULT_NOTIFICATION_PREFERENCES.browserPush,
        soundChime:
          typeof rawNotif?.soundChime === 'boolean'
            ? rawNotif.soundChime
            : DEFAULT_NOTIFICATION_PREFERENCES.soundChime,
        soundTone:
          rawNotif?.soundTone && validTones.includes(rawNotif.soundTone)
            ? rawNotif.soundTone
            : DEFAULT_NOTIFICATION_PREFERENCES.soundTone ?? 'chime',
        soundVolume: clampVol(
          rawNotif?.soundVolume,
          DEFAULT_NOTIFICATION_PREFERENCES.soundVolume ?? 60
        ),
        categories: {
          ...DEFAULT_NOTIFICATION_PREFERENCES.categories,
          ...(rawNotif?.categories || {}),
        },
        scout: {
          enabled:
            typeof rawScout?.enabled === 'boolean'
              ? rawScout.enabled
              : DEFAULT_SCOUT_NOTIFICATION_PREFERENCES.enabled,
          newSetups:
            typeof rawScout?.newSetups === 'boolean'
              ? rawScout.newSetups
              : DEFAULT_SCOUT_NOTIFICATION_PREFERENCES.newSetups,
          batchAutoLog:
            typeof rawScout?.batchAutoLog === 'boolean'
              ? rawScout.batchAutoLog
              : DEFAULT_SCOUT_NOTIFICATION_PREFERENCES.batchAutoLog,
          outcomes:
            typeof rawScout?.outcomes === 'boolean'
              ? rawScout.outcomes
              : DEFAULT_SCOUT_NOTIFICATION_PREFERENCES.outcomes,
          popupEnabled:
            typeof rawScout?.popupEnabled === 'boolean'
              ? rawScout.popupEnabled
              : DEFAULT_SCOUT_NOTIFICATION_PREFERENCES.popupEnabled,
          popupDurationSec:
            rawScout?.popupDurationSec === null || rawScout?.popupDurationSec === undefined
              ? null
              : clampSec(rawScout.popupDurationSec, 3),
          soundEnabled:
            typeof rawScout?.soundEnabled === 'boolean'
              ? rawScout.soundEnabled
              : DEFAULT_SCOUT_NOTIFICATION_PREFERENCES.soundEnabled,
          soundTone:
            rawScout?.soundTone && validTones.includes(rawScout.soundTone)
              ? rawScout.soundTone
              : DEFAULT_SCOUT_NOTIFICATION_PREFERENCES.soundTone,
          soundVolume: clampVol(
            rawScout?.soundVolume,
            DEFAULT_SCOUT_NOTIFICATION_PREFERENCES.soundVolume
          ),
          browserPush:
            typeof rawScout?.browserPush === 'boolean'
              ? rawScout.browserPush
              : DEFAULT_SCOUT_NOTIFICATION_PREFERENCES.browserPush,
          minGrade:
            rawScout?.minGrade && validGrades.includes(rawScout.minGrade)
              ? rawScout.minGrade
              : DEFAULT_SCOUT_NOTIFICATION_PREFERENCES.minGrade,
        },
      };
    })(),
    newsFeeds: Array.isArray(src.newsFeeds)
      ? src.newsFeeds
      : DEFAULT_USER_SETTINGS.newsFeeds,
    allowedAiHosts: Array.isArray(src.allowedAiHosts)
      ? src.allowedAiHosts
      : DEFAULT_USER_SETTINGS.allowedAiHosts,
    ...(Array.isArray(src.tradingViewStudies)
      ? { tradingViewStudies: src.tradingViewStudies.filter((s): s is string => typeof s === 'string') }
      : {}),
    ...(src.strategyIndicators && typeof src.strategyIndicators === 'object' && !Array.isArray(src.strategyIndicators)
      ? {
          strategyIndicators: Object.fromEntries(
            Object.entries(src.strategyIndicators)
              .filter(([k, v]) => typeof k === 'string' && Array.isArray(v))
              .map(([k, v]) => [k, (v as unknown[]).filter((s): s is string => typeof s === 'string')])
          ),
        }
      : {}),
    ...(typeof src.autoApplyScoutStudies === 'boolean'
      ? { autoApplyScoutStudies: src.autoApplyScoutStudies }
      : {}),
    ...(typeof src.activeScoutStrategyId === 'string' && src.activeScoutStrategyId.trim()
      ? { activeScoutStrategyId: src.activeScoutStrategyId.trim() }
      : {}),
    themeTuning: (() => {
      const raw = src.themeTuning;
      const clampRange = (v: unknown, min: number, max: number, fallback: number): number => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
      };
      return {
        glassBlurPx: clampRange(raw?.glassBlurPx, 8, 32, DEFAULT_THEME_TUNING.glassBlurPx),
        surfaceOpacity: clampRange(raw?.surfaceOpacity, 20, 95, DEFAULT_THEME_TUNING.surfaceOpacity),
        particleDensity: clampRange(raw?.particleDensity, 20, 100, DEFAULT_THEME_TUNING.particleDensity),
        glowSoftness: clampRange(raw?.glowSoftness, 10, 100, DEFAULT_THEME_TUNING.glowSoftness),
        cursorReactivity: clampRange(raw?.cursorReactivity, 0, 100, DEFAULT_THEME_TUNING.cursorReactivity),
        motionSpeed: clampRange(raw?.motionSpeed, 0, 100, DEFAULT_THEME_TUNING.motionSpeed),
        particlesEnabled:
          typeof raw?.particlesEnabled === 'boolean'
            ? raw.particlesEnabled
            : DEFAULT_THEME_TUNING.particlesEnabled,
      };
    })(),
    ...(typeof src.lastSeenUpdateVersion === 'string' && src.lastSeenUpdateVersion.trim()
      ? { lastSeenUpdateVersion: src.lastSeenUpdateVersion.trim() }
      : {}),
    keepMeLoggedIn:
      typeof src.keepMeLoggedIn === 'boolean'
        ? src.keepMeLoggedIn
        : readKeepMeLoggedInPreference(),
  };

  return stripSecretsFromSettings(merged);
}

/**
 * Merges two UserSettings objects where `incoming` overrides defined fields
 * of `base`, preserving user fields that aren't explicitly set in `incoming`.
 */
export function mergeUserSettingsPreservingFields(
  base: UserSettings,
  incoming: Partial<UserSettings>
): UserSettings {
  return hydrateSettingsWithDefaults({
    ...base,
    ...incoming,
    aiConfig: {
      ...base.aiConfig,
      ...(incoming.aiConfig || {}),
    },
    marketDataConfig: incoming.marketDataConfig
      ? { ...(base.marketDataConfig || DEFAULT_USER_SETTINGS.marketDataConfig!), ...incoming.marketDataConfig }
      : base.marketDataConfig,
    calendarConfig: incoming.calendarConfig
      ? { ...(base.calendarConfig || DEFAULT_USER_SETTINGS.calendarConfig!), ...incoming.calendarConfig }
      : base.calendarConfig,
    webhookConfig: incoming.webhookConfig
      ? { ...(base.webhookConfig || DEFAULT_USER_SETTINGS.webhookConfig!), ...incoming.webhookConfig }
      : base.webhookConfig,
    supabaseOverride: incoming.supabaseOverride
      ? { ...(base.supabaseOverride || DEFAULT_USER_SETTINGS.supabaseOverride!), ...incoming.supabaseOverride }
      : base.supabaseOverride,
    tradePlan: incoming.tradePlan
      ? { ...(base.tradePlan || DEFAULT_TRADE_PLAN), ...incoming.tradePlan }
      : base.tradePlan,
    notificationPreferences: incoming.notificationPreferences
      ? {
          ...(base.notificationPreferences || DEFAULT_NOTIFICATION_PREFERENCES),
          ...incoming.notificationPreferences,
          categories: {
            ...(base.notificationPreferences?.categories || DEFAULT_NOTIFICATION_PREFERENCES.categories),
            ...(incoming.notificationPreferences.categories || {}),
          },
          scout: {
            ...(base.notificationPreferences?.scout || DEFAULT_SCOUT_NOTIFICATION_PREFERENCES),
            ...(incoming.notificationPreferences.scout || {}),
          },
        }
      : base.notificationPreferences,
    themeTuning: incoming.themeTuning
      ? {
          ...(base.themeTuning || DEFAULT_THEME_TUNING),
          ...incoming.themeTuning,
        }
      : base.themeTuning,
  });
}

export function normalizeStoredTrades(rawTrades: unknown): Trade[] {
  if (!Array.isArray(rawTrades)) return [];
  return rawTrades.filter(
    (t: any): t is Trade =>
      Boolean(
        t &&
          typeof t === 'object' &&
          typeof t.id === 'string' &&
          t.id.trim().length > 0 &&
          t.source !== 'AI_HYPOTHETICAL'
      )
  );
}

export function mergeStrategiesByTimestamp(
  local: Array<CustomStrategy & { updatedAt?: number }>,
  remote: Array<CustomStrategy & { updatedAt?: number }>,
  deletedMap: Record<string, number> = {}
): Array<CustomStrategy & { updatedAt?: number }> {
  const byId = new Map<string, CustomStrategy & { updatedAt?: number }>();
  for (const s of local) {
    if (!s || !s.id) continue;
    const delTs = deletedMap[s.id] || 0;
    const sTs = Number(s.updatedAt ?? s.createdAt ?? 0);
    if (delTs > sTs) continue;
    byId.set(s.id, s);
  }
  for (const r of remote) {
    if (!r || !r.id) continue;
    const delTs = deletedMap[r.id] || 0;
    const rTs = Number(r.updatedAt ?? r.createdAt ?? 0);
    if (delTs > rTs) continue;
    const existing = byId.get(r.id);
    if (!existing) {
      byId.set(r.id, r);
    } else {
      const eTs = Number(existing.updatedAt ?? existing.createdAt ?? 0);
      if (rTs > eTs) {
        byId.set(r.id, r);
      }
    }
  }
  return Array.from(byId.values());
}

export function filterOutDeleted<T extends { id: string; updatedAt?: number; createdAt?: number }>(
  items: T[],
  deletedMap: Record<string, number>
): T[] {
  if (!deletedMap || Object.keys(deletedMap).length === 0) return items;
  return items.filter((item) => {
    const delTs = deletedMap[item.id];
    if (!delTs) return true;
    const itemTs = Number(item.updatedAt ?? item.createdAt ?? 0);
    return itemTs > delTs;
  });
}

export function sanitizeAccountsForStorage(accounts: TradingAccount[]): TradingAccount[] {
  return accounts.filter((a) => Boolean(a && typeof a.id === 'string' && a.id.trim().length > 0));
}
