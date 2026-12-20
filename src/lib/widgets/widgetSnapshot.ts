import {
  DEFAULT_WIDGET_PREFERENCES,
  Trade,
  TradingAccount,
  UserSettings,
  WidgetFeatureId,
  WidgetPreferences,
} from '../../types/trade.js';
import type { PriceAlert } from '../../types/charting.js';
import {
  classifyTradeSession,
  formatSessionWindowInTimezone,
  getTradingDayKey,
  getTradingDayKeyFromDate,
  NAIROBI_TIMEZONE,
} from '../tradingDay.js';

export interface WidgetFeatureCatalogEntry {
  id: WidgetFeatureId;
  title: string;
  description: string;
  sampleLabel: string;
}

export const WIDGET_FEATURE_CATALOG: WidgetFeatureCatalogEntry[] = [
  {
    id: 'account_equity',
    title: 'Account Equity & Daily PnL',
    description: 'Live equity balance, daily dollar PnL, and daily % return.',
    sampleLabel: '$51,420 · +1.42%',
  },
  {
    id: 'prop_cushion',
    title: 'Prop Firm Cushion & Rules',
    description: 'Remaining drawdown buffer and challenge target progress.',
    sampleLabel: '4.6% DD Cushion',
  },
  {
    id: 'kill_zone',
    title: 'Active Kill Zone & Session',
    description: 'Current trading session window synced to your configured timezone.',
    sampleLabel: 'London Kill Zone',
  },
  {
    id: 'open_trades',
    title: 'Open Positions & R-Multiple',
    description: 'Active open setups, direction, entry level, and planned R:R.',
    sampleLabel: 'EUR/USD BUY · 2.5R',
  },
  {
    id: 'price_alerts',
    title: 'Armed & Triggered Alerts',
    description: 'Count of active watchlist price alerts and recent triggers.',
    sampleLabel: '3 Armed · 1 Fired',
  },
  {
    id: 'quick_log',
    title: 'Quick Trade Log Action',
    description: 'One-tap deep link button into the ODIN New Trade Logger.',
    sampleLabel: '+ Log Setup',
  },
];

export interface WidgetOpenTradeItem {
  id: string;
  pair: string;
  direction: 'BUY' | 'SELL';
  entryPrice: number;
  projectedRR: number;
}

export interface WidgetSnapshotPayload {
  generatedAt: number;
  accountName: string;
  currency: string;
  equity: number;
  dailyPnlUSD: number;
  dailyPnlPct: number;
  propStatusLabel?: string;
  propCushionPct?: number | null;
  activeKillZone: string;
  killZoneWindow: string;
  openTradesCount: number;
  openTrades: WidgetOpenTradeItem[];
  armedAlertsCount: number;
  triggeredAlertsCount: number;
  quickLogUrl: string;
}

export interface BuildWidgetSnapshotInput {
  activeAccount?: TradingAccount;
  accountEquity?: number;
  trades: Trade[];
  settings: UserSettings;
  alerts?: PriceAlert[];
  now?: Date;
}

export function resolveWidgetPreferences(settings?: Partial<UserSettings>): WidgetPreferences {
  const raw = settings?.widgetPreferences;
  const enabledFeatures =
    Array.isArray(raw?.enabledFeatures) && raw.enabledFeatures.length > 0
      ? raw.enabledFeatures
      : [...DEFAULT_WIDGET_PREFERENCES.enabledFeatures];
  return {
    enabledFeatures,
    preferredPlatform: raw?.preferredPlatform === 'android' ? 'android' : 'windows',
    compactMode: Boolean(raw?.compactMode ?? DEFAULT_WIDGET_PREFERENCES.compactMode),
    refreshIntervalSec:
      typeof raw?.refreshIntervalSec === 'number' && Number.isFinite(raw.refreshIntervalSec)
        ? Math.min(3600, Math.max(15, Math.round(raw.refreshIntervalSec)))
        : DEFAULT_WIDGET_PREFERENCES.refreshIntervalSec,
  };
}

export function buildWidgetSnapshot(input: BuildWidgetSnapshotInput): WidgetSnapshotPayload {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const timeUTC = nowIso.slice(11, 16);
  const timezone = input.settings.timezone || NAIROBI_TIMEZONE;
  const rolloverHourUTC = input.settings.rolloverHourUTC ?? 0;

  const equity = Number.isFinite(input.activeAccount?.currentBalance)
    ? (input.activeAccount!.currentBalance as number)
    : Number.isFinite(input.accountEquity)
    ? (input.accountEquity as number)
    : 50000;

  const accountName = input.activeAccount?.name || 'Primary Trading Account';
  const currency = input.activeAccount?.currency || 'USD';

  const todayKey = getTradingDayKeyFromDate(now, rolloverHourUTC, timezone);
  const liveTrades = input.trades.filter((t) => !t.isBacktest);
  const todaysClosed = liveTrades.filter(
    (t) =>
      t.status !== 'OPEN' &&
      getTradingDayKey(t.date, t.timeUTC || '00:00', rolloverHourUTC, timezone) === todayKey
  );
  const dailyPnlUSD = Number(
    todaysClosed.reduce((sum, t) => sum + (Number.isFinite(t.pnlUSD) ? (t.pnlUSD as number) : 0), 0).toFixed(2)
  );
  const startOfDayEquity = equity - dailyPnlUSD;
  const dailyPnlPct =
    startOfDayEquity > 0 ? Number(((dailyPnlUSD / startOfDayEquity) * 100).toFixed(2)) : 0;

  const propCfg = input.activeAccount?.propFirmConfig;
  let propStatusLabel = 'Standard Account';
  let propCushionPct: number | null = null;
  if (propCfg) {
    const initial = input.activeAccount?.initialBalance || equity || 1;
    const ddFloor = initial * (1 - (propCfg.maxTotalDrawdownPct || 10) / 100);
    const cushion = initial > 0 ? ((equity - ddFloor) / initial) * 100 : 0;
    propCushionPct = Number(cushion.toFixed(2));
    propStatusLabel = `${propCfg.propFirmName} · ${propCfg.status}`;
  }

  const activeKillZone = classifyTradeSession(timeUTC, input.settings);
  const killZoneWindow = formatSessionWindowInTimezone(
    input.settings.sessionStartUTC || '06:00',
    input.settings.sessionEndUTC || '09:00',
    timezone,
    now
  );

  const openTradesAll = liveTrades.filter((t) => t.status === 'OPEN');
  const openTrades: WidgetOpenTradeItem[] = openTradesAll.slice(0, 5).map((t) => ({
    id: t.id,
    pair: t.pair,
    direction: t.direction,
    entryPrice: t.entryPrice,
    projectedRR: t.projectedRR,
  }));

  const alerts = Array.isArray(input.alerts) ? input.alerts : [];
  const armedAlertsCount = alerts.filter((a) => !a.isTriggered || a.isPersistent).length;
  const triggeredAlertsCount = alerts.filter((a) => a.isTriggered).length;

  return {
    generatedAt: now.getTime(),
    accountName,
    currency,
    equity: Number(equity.toFixed(2)),
    dailyPnlUSD,
    dailyPnlPct,
    propStatusLabel,
    propCushionPct,
    activeKillZone,
    killZoneWindow,
    openTradesCount: openTradesAll.length,
    openTrades,
    armedAlertsCount,
    triggeredAlertsCount,
    quickLogUrl: '/?action=new-trade',
  };
}

export function filterSnapshotByFeatures(
  snapshot: WidgetSnapshotPayload,
  features: WidgetFeatureId[]
): Record<string, unknown> {
  const featureSet = new Set(features);
  const openTradeSummary =
    snapshot.openTrades.length > 0
      ? snapshot.openTrades
          .slice(0, 3)
          .map((t) => `${t.pair} ${t.direction} @ ${t.entryPrice} (${t.projectedRR}R)`)
          .join(' · ')
      : 'No open positions';

  return {
    generatedAt: snapshot.generatedAt,
    updatedAtLabel: new Date(snapshot.generatedAt).toISOString().slice(11, 19) + ' UTC',
    accountName: snapshot.accountName,
    currency: snapshot.currency,
    features,
    ...(featureSet.has('account_equity')
      ? {
          equity: snapshot.equity,
          equityFormatted: `$${snapshot.equity.toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}`,
          dailyPnlUSD: snapshot.dailyPnlUSD,
          dailyPnlFormatted: `${snapshot.dailyPnlUSD >= 0 ? '+' : '-'}$${Math.abs(
            snapshot.dailyPnlUSD
          ).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          dailyPnlPct: snapshot.dailyPnlPct,
        }
      : {}),
    ...(featureSet.has('prop_cushion')
      ? {
          propStatusLabel: snapshot.propStatusLabel || 'Standard Account',
          propCushionPct: snapshot.propCushionPct ?? null,
          propCushionFormatted:
            snapshot.propCushionPct !== null && snapshot.propCushionPct !== undefined
              ? `${snapshot.propCushionPct.toFixed(2)}% DD Cushion`
              : 'No Prop Rule Limit',
        }
      : {}),
    ...(featureSet.has('kill_zone')
      ? {
          activeKillZone: snapshot.activeKillZone,
          killZoneWindow: snapshot.killZoneWindow,
        }
      : {}),
    ...(featureSet.has('open_trades')
      ? {
          openTradesCount: snapshot.openTradesCount,
          openTrades: snapshot.openTrades,
          openTradeSummary,
        }
      : {}),
    ...(featureSet.has('price_alerts')
      ? {
          armedAlertsCount: snapshot.armedAlertsCount,
          triggeredAlertsCount: snapshot.triggeredAlertsCount,
          alertsSummary: `${snapshot.armedAlertsCount} Armed · ${snapshot.triggeredAlertsCount} Triggered`,
        }
      : {}),
    ...(featureSet.has('quick_log')
      ? {
          quickLogUrl: snapshot.quickLogUrl,
        }
      : {}),
  };
}
