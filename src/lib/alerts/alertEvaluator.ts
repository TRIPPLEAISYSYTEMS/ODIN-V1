import { PriceAlert } from '../../types/charting';

export interface AlertEvaluationContext {
  indicatorValues?: Record<string, { current: number; previous?: number }>;
  nowMs?: number;
}

/**
 * Pure price alert condition evaluator supporting price levels,
 * channels, percentage moves, indicator crosses, and trendline/drawing crosses.
 */
export function evaluateAlertCondition(
  alert: PriceAlert,
  currentPrice: number,
  previousPrice?: number,
  ctx?: AlertEvaluationContext
): boolean {
  if (!Number.isFinite(currentPrice) || currentPrice <= 0) return false;
  const target = alert.targetPrice;
  const nowMs = ctx?.nowMs ?? Date.now();

  // Check expiration
  if (!alert.neverExpires && alert.expiresAt && nowMs > alert.expiresAt) {
    return false;
  }

  switch (alert.condition) {
    case 'ABOVE':
      return Number.isFinite(target) && target > 0 && currentPrice > target;
    case 'BELOW':
      return Number.isFinite(target) && target > 0 && currentPrice < target;
    case 'TOUCHES': {
      if (!Number.isFinite(target) || target <= 0) return false;
      const eps = Math.max(target * 0.0001, 1e-6);
      return Math.abs(currentPrice - target) <= eps;
    }
    case 'CROSS_UP':
      if (!Number.isFinite(target) || target <= 0) return false;
      if (previousPrice === undefined || !Number.isFinite(previousPrice)) {
        return currentPrice >= target;
      }
      return previousPrice < target && currentPrice >= target;
    case 'CROSS_DOWN':
      if (!Number.isFinite(target) || target <= 0) return false;
      if (previousPrice === undefined || !Number.isFinite(previousPrice)) {
        return currentPrice <= target;
      }
      return previousPrice > target && currentPrice <= target;
    case 'ENTERS_CHANNEL': {
      const lo = alert.lowerPrice;
      const hi = alert.upperPrice;
      if (lo === undefined || hi === undefined || hi <= lo) return false;
      const isInside = currentPrice >= lo && currentPrice <= hi;
      if (previousPrice === undefined || !Number.isFinite(previousPrice)) return isInside;
      const wasOutside = previousPrice < lo || previousPrice > hi;
      return wasOutside && isInside;
    }
    case 'EXITS_CHANNEL': {
      const lo = alert.lowerPrice;
      const hi = alert.upperPrice;
      if (lo === undefined || hi === undefined || hi <= lo) return false;
      const isOutside = currentPrice < lo || currentPrice > hi;
      if (previousPrice === undefined || !Number.isFinite(previousPrice)) return isOutside;
      const wasInside = previousPrice >= lo && previousPrice <= hi;
      return wasInside && isOutside;
    }
    case 'PCT_MOVE_UP': {
      const base = target > 0 ? target : previousPrice;
      const pct = alert.pctMove ?? 1;
      if (!base || base <= 0) return false;
      return ((currentPrice - base) / base) * 100 >= pct;
    }
    case 'PCT_MOVE_DOWN': {
      const base = target > 0 ? target : previousPrice;
      const pct = alert.pctMove ?? 1;
      if (!base || base <= 0) return false;
      return ((base - currentPrice) / base) * 100 >= pct;
    }
    case 'INDICATOR_CROSS_UP':
    case 'INDICATOR_CROSS_DOWN': {
      const indName = alert.indicatorField || 'RSI';
      const threshold = alert.indicatorThreshold ?? target;
      const reading = ctx?.indicatorValues?.[indName];
      if (!reading || !Number.isFinite(reading.current)) return false;
      if (alert.condition === 'INDICATOR_CROSS_UP') {
        if (reading.previous === undefined) return reading.current >= threshold;
        return reading.previous < threshold && reading.current >= threshold;
      }
      if (reading.previous === undefined) return reading.current <= threshold;
      return reading.previous > threshold && reading.current <= threshold;
    }
    case 'DRAWING_CROSS': {
      const pts = alert.drawingPoints;
      if (!pts || pts.length === 0) return false;
      let linePrice = pts[0].price;
      if (pts.length >= 2 && pts[1].timestamp !== pts[0].timestamp) {
        const slope = (pts[1].price - pts[0].price) / (pts[1].timestamp - pts[0].timestamp);
        linePrice = pts[0].price + slope * (nowMs - pts[0].timestamp);
      }
      if (previousPrice === undefined || !Number.isFinite(previousPrice)) {
        const eps = Math.max(Math.abs(linePrice) * 0.0002, 1e-6);
        return Math.abs(currentPrice - linePrice) <= eps;
      }
      return (
        (previousPrice < linePrice && currentPrice >= linePrice) ||
        (previousPrice > linePrice && currentPrice <= linePrice)
      );
    }
    default:
      return false;
  }
}

export interface EvaluatedAlertResult {
  alerts: PriceAlert[];
  triggered: Array<{ alert: PriceAlert; currentPrice: number }>;
}

/**
 * Evaluates all active alerts against live symbol quotes with expiration & cooldown guards.
 */
export function evaluateAlertsBatch(
  alerts: PriceAlert[],
  quotesBySymbol: Record<
    string,
    { price: number; prevPrice?: number; indicatorValues?: Record<string, { current: number; previous?: number }> }
  >,
  nowMs: number = Date.now()
): EvaluatedAlertResult {
  const triggered: Array<{ alert: PriceAlert; currentPrice: number }> = [];

  const updated = alerts.map((alert) => {
    const quote = quotesBySymbol[alert.symbol];
    if (!quote) return alert;

    // Skip already triggered one-shot alerts
    if (alert.isTriggered && !alert.isPersistent) return alert;

    // Expiration check
    if (!alert.neverExpires && alert.expiresAt && nowMs > alert.expiresAt) {
      return alert;
    }

    // Cooldown debounce check for persistent alerts
    if (alert.cooldownSeconds && alert.cooldownSeconds > 0 && alert.triggerTime) {
      if (nowMs - alert.triggerTime < alert.cooldownSeconds * 1000) {
        return alert;
      }
    }

    const matched = evaluateAlertCondition(alert, quote.price, quote.prevPrice, {
      indicatorValues: quote.indicatorValues,
      nowMs,
    });
    if (!matched) return alert;

    const nextAlert: PriceAlert = {
      ...alert,
      isTriggered: true,
      triggerTime: nowMs,
    };
    triggered.push({ alert: nextAlert, currentPrice: quote.price });
    return nextAlert;
  });

  return { alerts: updated, triggered };
}
