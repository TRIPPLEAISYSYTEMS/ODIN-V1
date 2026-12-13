import { PriceAlert } from '../../types/charting';

/**
 * Pure price alert condition evaluator.
 */
export function evaluateAlertCondition(
  alert: PriceAlert,
  currentPrice: number,
  previousPrice?: number
): boolean {
  if (!Number.isFinite(currentPrice) || currentPrice <= 0) return false;
  const target = alert.targetPrice;
  if (!Number.isFinite(target) || target <= 0) return false;

  const eps = Math.max(target * 0.0001, 1e-6);

  switch (alert.condition) {
    case 'ABOVE':
      return currentPrice > target;
    case 'BELOW':
      return currentPrice < target;
    case 'TOUCHES':
      return Math.abs(currentPrice - target) <= eps;
    case 'CROSS_UP':
      if (previousPrice === undefined || !Number.isFinite(previousPrice)) {
        return currentPrice >= target;
      }
      return previousPrice < target && currentPrice >= target;
    case 'CROSS_DOWN':
      if (previousPrice === undefined || !Number.isFinite(previousPrice)) {
        return currentPrice <= target;
      }
      return previousPrice > target && currentPrice <= target;
    default:
      return false;
  }
}

export interface EvaluatedAlertResult {
  alerts: PriceAlert[];
  triggered: Array<{ alert: PriceAlert; currentPrice: number }>;
}

/**
 * Evaluates all active alerts against live symbol quotes.
 */
export function evaluateAlertsBatch(
  alerts: PriceAlert[],
  quotesBySymbol: Record<string, { price: number; prevPrice?: number }>,
  nowMs: number = Date.now()
): EvaluatedAlertResult {
  const triggered: Array<{ alert: PriceAlert; currentPrice: number }> = [];

  const updated = alerts.map((alert) => {
    const quote = quotesBySymbol[alert.symbol];
    if (!quote) return alert;

    // Skip already triggered one-shot alerts
    if (alert.isTriggered && !alert.isPersistent) return alert;

    const matched = evaluateAlertCondition(alert, quote.price, quote.prevPrice);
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
