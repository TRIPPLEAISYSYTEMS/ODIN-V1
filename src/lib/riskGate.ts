import { Trade, TradingAccount, CustomStrategy, UserSettings, GateOverride } from '../types/trade';
import { buildAccountEquitySeries, getAccountCurrentBalance } from './ledger';
import { getTradingDayKey } from './tradingDay';

export interface ViolatedGateRule {
  rule: string;
  message: string;
  overridable: boolean;
}

export interface GateEvaluationResult {
  allowed: boolean;
  violations: string[];
  violatedRules?: ViolatedGateRule[];
  resolvedOverrides?: GateOverride[];
}

export type NewsBlackoutEvaluator = (
  trade: Partial<Trade>,
  context: { account: TradingAccount; settings: UserSettings }
) => string | null;

let registeredNewsBlackoutHook: NewsBlackoutEvaluator | null = null;

/**
 * Registers a calendar-backed news blackout evaluator hook (populated in Phase 7).
 * Returns null (no violation) when no calendar evaluator is registered.
 */
export function setNewsBlackoutHook(hook: NewsBlackoutEvaluator | null): void {
  registeredNewsBlackoutHook = hook;
}

export function evaluateNewsBlackoutGate(
  trade: Partial<Trade>,
  context: { account: TradingAccount; settings: UserSettings }
): string | null {
  if (!registeredNewsBlackoutHook) return null;
  return registeredNewsBlackoutHook(trade, context);
}

/**
 * Validates stop loss and take profit levels relative to entry price and direction.
 */
export function validatePriceLevels(direction: 'BUY' | 'SELL', entry: number, sl: number, tp: number): string | null {
  if (direction === 'BUY') {
    if (sl >= entry) return 'BUY trade Stop Loss must be strictly below Entry Price.';
    if (tp <= entry) return 'BUY trade Take Profit must be strictly above Entry Price.';
  } else if (direction === 'SELL') {
    if (sl <= entry) return 'SELL trade Stop Loss must be strictly above Entry Price.';
    if (tp >= entry) return 'SELL trade Take Profit must be strictly below Entry Price.';
  }
  return null;
}

/**
 * Evaluates execution gates for a trade setup against active risk discipline,
 * prop firm limits (daily loss, static total drawdown, trailing drawdown),
 * strategy min R:R, daily caps, backdating, and news blackout hooks.
 */
export function evaluateGates(
  trade: Partial<Trade>,
  context: {
    account: TradingAccount;
    strategy?: CustomStrategy;
    settings: UserSettings;
    existingTrades: Trade[];
    isOverrideAllowed?: boolean;
    overrideReason?: string;
    newsBlackoutCheck?: NewsBlackoutEvaluator;
  }
): GateEvaluationResult {
  const violatedRules: ViolatedGateRule[] = [];
  const { account, strategy, settings, existingTrades } = context;

  // 1. Backtest trades bypass live risk gates
  if (trade.isBacktest || trade.source === 'AI_HYPOTHETICAL') {
    return { allowed: true, violations: [], violatedRules: [] };
  }

  // 2. Breached Account Gate
  if (account.type === 'PROP_FIRM' && account.propFirmConfig?.status === 'BREACHED') {
    violatedRules.push({
      rule: 'BREACHED_ACCOUNT',
      message: `Account "${account.name}" is BREACHED. New live trades are strictly blocked.`,
      overridable: false,
    });
  }

  // 3. Price Levels Validation
  const dir = trade.direction || 'BUY';
  const entry = Number(trade.entryPrice) || 0;
  const sl = Number(trade.stopLossPrice) || 0;
  const tp = Number(trade.takeProfitPrice) || 0;

  if (entry > 0 && sl > 0 && tp > 0) {
    const levelError = validatePriceLevels(dir, entry, sl, tp);
    if (levelError) {
      violatedRules.push({ rule: 'PRICE_LEVELS', message: levelError, overridable: false });
    }
  } else {
    violatedRules.push({
      rule: 'PRICE_LEVELS',
      message: 'Entry, Stop Loss, and Take Profit prices must be valid numbers > 0.',
      overridable: false,
    });
  }

  // 4. Strategy & Trade Plan Minimum Risk-to-Reward Ratio Gate
  const slDist = Math.abs(entry - sl);
  const tpDist = Math.abs(tp - entry);
  const projectedRR = slDist > 0 ? tpDist / slDist : 0;
  const requiredMinRR = strategy?.minTargetRR || settings.tradePlan?.minTargetRR || 2.0;

  if (projectedRR < requiredMinRR) {
    violatedRules.push({
      rule: 'MIN_RR',
      message: `Projected R:R (${projectedRR.toFixed(2)}) is below strategy minimum 1:${requiredMinRR} RR.`,
      overridable: true,
    });
  }

  // 5. Risk Percentage Gate
  const riskPct = Number(trade.riskPercentage) || 1.0;
  if (riskPct < 0.25 || riskPct > 2.0) {
    violatedRules.push({
      rule: 'RISK_PCT',
      message: `Risk percentage (${riskPct}%) must be between 0.25% and 2.0%.`,
      overridable: true,
    });
  }

  // 6. Max Daily Losses & Trades Cap Gate (honoring rolloverHourUTC and timezone)
  const rolloverHourUTC = settings.rolloverHourUTC ?? 0;
  const timezone = settings.timezone || 'UTC';
  const rawDate = trade.date || new Date().toISOString().split('T')[0];
  const tradeDate = getTradingDayKey(rawDate, trade.timeUTC || '00:00', rolloverHourUTC, timezone);
  const liveTradesOnDate = existingTrades.filter(
    (t) =>
      !t.isBacktest &&
      t.source !== 'AI_HYPOTHETICAL' &&
      (t.accountId === account.id || (!t.accountId && account.id === 'acc-demo-primary')) &&
      getTradingDayKey(t.date, t.timeUTC, rolloverHourUTC, timezone) === tradeDate
  );

  const dailyLossesCount = liveTradesOnDate.filter((t) => t.status === 'LOSS').length;
  const maxLosses = settings.maxDailyLosses || 3;
  if (dailyLossesCount >= maxLosses) {
    violatedRules.push({
      rule: 'MAX_DAILY_LOSSES',
      message: `Daily loss limit reached (${dailyLossesCount}/${maxLosses} losses on ${tradeDate}). Trading halted.`,
      overridable: true,
    });
  }

  const dailyTradesCount = liveTradesOnDate.length;
  const maxTrades = settings.maxDailyTrades || 5;
  if (dailyTradesCount >= maxTrades) {
    violatedRules.push({
      rule: 'MAX_DAILY_TRADES',
      message: `Max daily trades cap reached (${dailyTradesCount}/${maxTrades} trades logged on ${tradeDate}).`,
      overridable: true,
    });
  }

  // 7. Prop Firm Daily Loss + Total / Trailing Drawdown Evaluation
  if (account.type === 'PROP_FIRM' && account.propFirmConfig) {
    const cfg = account.propFirmConfig;
    const initial = account.initialBalance || 100000;
    const maxDailyLossUSD = (initial * (cfg.maxDailyLossPct || 5.0)) / 100;

    const todayTrades = liveTradesOnDate;
    const todayLossUSD = Math.abs(
      todayTrades.reduce((sum, t) => sum + Math.min(0, t.pnlUSD || 0), 0)
    );

    if (todayLossUSD >= maxDailyLossUSD) {
      violatedRules.push({
        rule: 'PROP_DAILY_LOSS',
        message: `Prop firm daily loss limit breached ($${todayLossUSD.toLocaleString()} / $${maxDailyLossUSD.toLocaleString()}).`,
        overridable: true,
      });
    }

    const maxDrawdownPct = cfg.maxTotalDrawdownPct ?? 10.0;
    if (maxDrawdownPct > 0 && initial > 0) {
      const currentBalance = getAccountCurrentBalance(account, existingTrades);
      const equitySeries = buildAccountEquitySeries(account, existingTrades);
      const peakClosedBalance = equitySeries.reduce((max, pt) => Math.max(max, pt.equity), initial);

      const staticFloor = Math.round(initial * (1 - maxDrawdownPct / 100) * 100) / 100;
      const trailingFloor = Math.round(peakClosedBalance * (1 - maxDrawdownPct / 100) * 100) / 100;

      if (cfg.trailingDrawdown) {
        if (currentBalance <= trailingFloor) {
          violatedRules.push({
            rule: 'PROP_TRAILING_DRAWDOWN',
            message: `Prop firm trailing drawdown breached (equity $${currentBalance.toLocaleString()} <= trailing floor $${trailingFloor.toLocaleString()} from peak $${peakClosedBalance.toLocaleString()}).`,
            overridable: true,
          });
        }
      } else {
        if (currentBalance <= staticFloor) {
          violatedRules.push({
            rule: 'PROP_STATIC_DRAWDOWN',
            message: `Prop firm total drawdown breached (equity $${currentBalance.toLocaleString()} <= static floor $${staticFloor.toLocaleString()}).`,
            overridable: true,
          });
        }
      }
    }
  }

  // 8. Backdating Beyond 7 Days Gate
  const nowTs = Date.now();
  const tradeParsedTs = new Date(tradeDate).getTime();
  const daysDiff = (nowTs - tradeParsedTs) / (1000 * 60 * 60 * 24);
  if (daysDiff > 7) {
    violatedRules.push({
      rule: 'BACKDATING',
      message: `Backdating trade beyond 7 days (${Math.floor(daysDiff)} days ago) requires explicit override.`,
      overridable: true,
    });
  }

  // 9. News Blackout Hook Gate (returns null until Phase 7 wires calendar)
  const newsViolation = context.newsBlackoutCheck
    ? context.newsBlackoutCheck(trade, { account, settings })
    : evaluateNewsBlackoutGate(trade, { account, settings });
  if (newsViolation) {
    violatedRules.push({
      rule: 'NEWS_BLACKOUT',
      message: newsViolation,
      overridable: true,
    });
  }

  if (violatedRules.length === 0) {
    return { allowed: true, violations: [], violatedRules: [] };
  }

  // 10. Override Evaluation: requires non-empty reason and all violated rules overridable
  const hasNonOverridable = violatedRules.some((v) => !v.overridable);
  const hasExplicitReasonProp = context.overrideReason !== undefined;
  const trimmedReason = (context.overrideReason ?? '').trim();

  if (!hasNonOverridable) {
    if (hasExplicitReasonProp) {
      if (trimmedReason.length > 0) {
        const ts = Date.now();
        const resolvedOverrides: GateOverride[] = violatedRules.map((v) => ({
          rule: v.rule,
          reason: trimmedReason,
          timestamp: ts,
        }));
        return {
          allowed: true,
          violations: [],
          violatedRules,
          resolvedOverrides,
        };
      }
      // Explicit empty/whitespace overrideReason must reject
      return {
        allowed: false,
        violations: [
          ...violatedRules.map((v) => v.message),
          'Gate override rejected: a non-empty override reason is required.',
        ],
        violatedRules,
      };
    }

    // Check pre-attached trade.gateOverrides
    if (Array.isArray(trade.gateOverrides) && trade.gateOverrides.length > 0) {
      const hasEmptyReason = trade.gateOverrides.some((g) => !g.reason || g.reason.trim().length === 0);
      if (hasEmptyReason) {
        return {
          allowed: false,
          violations: [
            ...violatedRules.map((v) => v.message),
            'Gate override rejected: a non-empty override reason is required.',
          ],
          violatedRules,
        };
      }
      const overrideMap = new Map(trade.gateOverrides.map((g) => [g.rule, g]));
      const allCovered = violatedRules.every((v) => overrideMap.has(v.rule));
      if (allCovered) {
        return {
          allowed: true,
          violations: [],
          violatedRules,
          resolvedOverrides: trade.gateOverrides.map((g) => ({
            rule: g.rule,
            reason: g.reason.trim(),
            timestamp: g.timestamp || Date.now(),
          })),
        };
      }
    }
  }

  return {
    allowed: false,
    violations: violatedRules.map((v) => v.message),
    violatedRules,
  };
}
