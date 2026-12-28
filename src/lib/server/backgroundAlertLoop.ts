import type { PriceAlert, WebhookExecutionLog } from '../../types/charting.js';
import type { MarketDataProvider } from './marketProvider.js';
import { evaluateAlertsBatch } from '../alerts/alertEvaluator.js';
import { deliverSignedWebhook, buildAlertWebhookPayload } from './alertService.js';
import { sanitizeSnippet } from './safeFetch.js';

export interface UserLocalMarketHint {
  provider: 'TWELVEDATA' | 'OANDA' | 'NONE';
  apiKey?: string;
  accountId?: string;
  oandaEnvironment?: 'practice' | 'live';
}

export interface UserWebhookHint {
  isEnabled?: boolean;
  defaultWebhookUrl?: string;
  secretToken?: string;
  retryCount?: number;
}

export interface UserAlertMonitorState {
  userId: string;
  enabled: boolean;
  alerts: PriceAlert[];
  localMarketHint?: UserLocalMarketHint;
  webhookHint?: UserWebhookHint;
  logs: WebhookExecutionLog[];
  lastCheckedAt: number | null;
  lastError: string | null;
  updatedAt: number;
  consecutiveFailures?: number;
  nextRetryAt?: number;
}

export interface PublicAlertMonitorStatus {
  enabled: boolean;
  intervalMs: number;
  activeAlertCount: number;
  totalAlertCount: number;
  lastCheckedAt: number | null;
  lastError: string | null;
  alerts: PriceAlert[];
  logs: WebhookExecutionLog[];
}

export interface BackgroundAlertManagerOptions {
  intervalMs?: number;
  resolveProviderForUser: (
    userId: string,
    localHint?: UserLocalMarketHint
  ) => Promise<MarketDataProvider | null>;
  resolveWebhookForUser: (
    userId: string,
    localHint?: UserWebhookHint
  ) => Promise<{
    isEnabled: boolean;
    defaultWebhookUrl: string;
    secretToken: string;
    retryCount: number;
  } | null>;
  persistTriggeredState?: (userId: string, alerts: PriceAlert[]) => Promise<void>;
  fetchImpl?: typeof fetch;
  lookupImpl?: (hostname: string) => Promise<string[]>;
  isCloudMode?: boolean;
}

const MAX_LOGS_PER_USER = 100;

async function runBounded<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<Array<PromiseSettledResult<R>>> {
  if (items.length === 0) return [];
  const results: Array<PromiseSettledResult<R>> = new Array(items.length);
  let nextIdx = 0;
  const count = Math.min(Math.max(1, limit), items.length);

  await Promise.all(
    Array.from({ length: count }, async () => {
      while (true) {
        const idx = nextIdx++;
        if (idx >= items.length) break;
        try {
          results[idx] = { status: 'fulfilled', value: await worker(items[idx]) };
        } catch (reason) {
          results[idx] = { status: 'rejected', reason };
        }
      }
    })
  );
  return results;
}

export class BackgroundAlertManager {
  private readonly monitors = new Map<string, UserAlertMonitorState>();
  private readonly intervalMs: number;
  private readonly opts: BackgroundAlertManagerOptions;
  private timer: ReturnType<typeof setInterval> | null = null;
  private isCycleRunning = false;

  constructor(opts: BackgroundAlertManagerOptions) {
    this.opts = opts;
    this.intervalMs = Math.max(5_000, opts.intervalMs ?? 30_000);
  }

  private ensureTimerState(): void {
    const anyActive = Array.from(this.monitors.values()).some(
      (entry) => entry.enabled && entry.alerts.length > 0
    );
    if (anyActive && !this.timer) {
      this.timer = setInterval(() => {
        void this.runCycleNow();
      }, this.intervalMs);
      if (typeof (this.timer as any).unref === 'function') {
        (this.timer as any).unref();
      }
    } else if (!anyActive && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  upsertMonitor(params: {
    userId: string;
    enabled: boolean;
    alerts: PriceAlert[];
    localMarketHint?: UserLocalMarketHint;
    webhookHint?: UserWebhookHint;
  }): PublicAlertMonitorStatus {
    const prev = this.monitors.get(params.userId);
    const next: UserAlertMonitorState = {
      userId: params.userId,
      enabled: params.enabled,
      alerts: params.alerts.slice(0, 200),
      localMarketHint: params.localMarketHint ?? prev?.localMarketHint,
      webhookHint: params.webhookHint ?? prev?.webhookHint,
      logs: prev?.logs ?? [],
      lastCheckedAt: prev?.lastCheckedAt ?? null,
      lastError: null,
      updatedAt: Date.now(),
    };
    this.monitors.set(params.userId, next);
    this.ensureTimerState();
    return this.toPublicStatus(next);
  }

  clearMonitor(userId: string): PublicAlertMonitorStatus {
    const prev = this.monitors.get(userId);
    const cleared: UserAlertMonitorState = {
      userId,
      enabled: false,
      alerts: [],
      logs: prev?.logs ?? [],
      lastCheckedAt: prev?.lastCheckedAt ?? null,
      lastError: null,
      updatedAt: Date.now(),
    };
    this.monitors.set(userId, cleared);
    this.ensureTimerState();
    return this.toPublicStatus(cleared);
  }

  getStatus(userId: string): PublicAlertMonitorStatus {
    const existing = this.monitors.get(userId);
    if (existing) {
      return this.toPublicStatus(existing);
    }
    return {
      enabled: false,
      intervalMs: this.intervalMs,
      activeAlertCount: 0,
      totalAlertCount: 0,
      lastCheckedAt: null,
      lastError: null,
      alerts: [],
      logs: [],
    };
  }

  hasMonitor(userId: string): boolean {
    return this.monitors.has(userId);
  }

  isRunning(): boolean {
    return Boolean(this.timer);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private toPublicStatus(state: UserAlertMonitorState): PublicAlertMonitorStatus {
    const activeAlertCount = state.alerts.filter((a) => !a.isTriggered || a.isPersistent).length;
    return {
      enabled: state.enabled,
      intervalMs: this.intervalMs,
      activeAlertCount,
      totalAlertCount: state.alerts.length,
      lastCheckedAt: state.lastCheckedAt,
      lastError: state.lastError,
      alerts: state.alerts,
      logs: state.logs,
    };
  }

  async runCycleNow(): Promise<{ checkedUsers: number; triggeredTotal: number }> {
    if (this.isCycleRunning) {
      return { checkedUsers: 0, triggeredTotal: 0 };
    }
    this.isCycleRunning = true;
    let checkedUsers = 0;
    let triggeredTotal = 0;

    try {
      const activeEntries = Array.from(this.monitors.values()).filter(
        (entry) => entry.enabled && entry.alerts.length > 0
      );

      for (const entry of activeEntries) {
        const nowCheck = Date.now();
        if (entry.nextRetryAt && nowCheck < entry.nextRetryAt) {
          continue;
        }
        checkedUsers += 1;
        try {
          const provider = await this.opts.resolveProviderForUser(
            entry.userId,
            entry.localMarketHint
          );
          if (!provider) {
            entry.lastError =
              'No live market data provider configured for background monitor.';
            entry.lastCheckedAt = Date.now();
            continue;
          }

          const symbols = Array.from(
            new Set(
              entry.alerts
                .filter((a) => !a.isTriggered || a.isPersistent)
                .map((a) => a.symbol)
                .filter(Boolean)
            )
          );

          if (symbols.length === 0) {
            entry.lastCheckedAt = Date.now();
            entry.lastError = null;
            continue;
          }

          const quoteResults = await runBounded(symbols, 4, async (sym) => {
            const { candles } = await provider.fetchCandles({
              symbol: sym,
              interval: '1m',
              limit: 5,
            });
            return { sym, candles };
          });

          const quotesMap: Record<string, { price: number; prevPrice?: number }> = {};
          let firstErr: string | null = null;
          for (const res of quoteResults) {
            if (res.status === 'fulfilled') {
              const { sym, candles } = res.value;
              if (candles.length > 0) {
                const last = candles[candles.length - 1];
                const prev = candles.length > 1 ? candles[candles.length - 2] : undefined;
                quotesMap[sym] = { price: last.close, prevPrice: prev?.close };
              }
            } else if (!firstErr) {
              firstErr = sanitizeSnippet(
                (res.reason as any)?.message,
                'Market feed error',
                140
              );
            }
          }

          if (Object.keys(quotesMap).length === 0 && firstErr) {
            const failures = (entry.consecutiveFailures ?? 0) + 1;
            const baseDelay = Math.min(5 * 60_000, this.intervalMs * Math.pow(2, Math.min(failures, 4)));
            const jitter = Math.floor(Math.random() * Math.min(10_000, baseDelay * 0.2));
            entry.consecutiveFailures = failures;
            entry.nextRetryAt = Date.now() + baseDelay + jitter;
            entry.lastError = firstErr;
            entry.lastCheckedAt = Date.now();
            continue;
          }

          entry.consecutiveFailures = 0;
          entry.nextRetryAt = undefined;
          const nowMs = Date.now();
          const evaluation = evaluateAlertsBatch(entry.alerts, quotesMap, nowMs);
          entry.alerts = evaluation.alerts;
          entry.lastCheckedAt = nowMs;
          entry.lastError = firstErr;

          if (evaluation.triggered.length > 0) {
            triggeredTotal += evaluation.triggered.length;
            const webhookCfg = await this.opts.resolveWebhookForUser(
              entry.userId,
              entry.webhookHint
            );
            if (webhookCfg?.isEnabled) {
              for (const item of evaluation.triggered) {
                const targetUrl = item.alert.webhookUrl || webhookCfg.defaultWebhookUrl;
                if (!targetUrl) continue;
                const payload = buildAlertWebhookPayload(item.alert, item.currentPrice);
                const { blockedBySecurityPolicy: _blocked, ...publicLog } =
                  await deliverSignedWebhook({
                    url: targetUrl,
                    alertId: item.alert.id,
                    symbol: item.alert.symbol,
                    price: item.currentPrice,
                    payload,
                    secretToken: webhookCfg.secretToken,
                    retryCount: webhookCfg.retryCount,
                    fetchFn: this.opts.fetchImpl,
                    lookupFn: this.opts.lookupImpl,
                    isCloudMode: this.opts.isCloudMode,
                  });
                entry.logs = [publicLog, ...entry.logs].slice(0, MAX_LOGS_PER_USER);
              }
            }

            if (this.opts.persistTriggeredState) {
              await this.opts.persistTriggeredState(entry.userId, entry.alerts).catch(() => {});
            }
          }
        } catch (err: any) {
          const failures = (entry.consecutiveFailures ?? 0) + 1;
          const baseDelay = Math.min(5 * 60_000, this.intervalMs * Math.pow(2, Math.min(failures, 4)));
          const jitter = Math.floor(Math.random() * Math.min(10_000, baseDelay * 0.2));
          entry.consecutiveFailures = failures;
          entry.nextRetryAt = Date.now() + baseDelay + jitter;
          entry.lastCheckedAt = Date.now();
          entry.lastError = sanitizeSnippet(err?.message, 'Background cycle failed', 140);
        }
      }
    } finally {
      this.isCycleRunning = false;
    }

    return { checkedUsers, triggeredTotal };
  }
}
