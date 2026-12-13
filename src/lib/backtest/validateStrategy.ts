import { StrategyDefinition } from './strategySchema';

export interface StrategyValidationResult {
  valid: boolean;
  unsupportedItems: string[];
  errors: string[];
}

export function validateStrategyCapabilities(strategy: StrategyDefinition): StrategyValidationResult {
  const unsupportedItems: string[] = [];
  const errors: string[] = [];

  // 1. Entry Conditions Check
  if (strategy.entry) {
    if (strategy.entry.orderType && strategy.entry.orderType !== 'market' && strategy.entry.orderType !== 'limit') {
      unsupportedItems.push(`Order Type "${strategy.entry.orderType}" (only market and limit orders are supported)`);
    }

    if (strategy.entry.allOf) {
      for (const cond of strategy.entry.allOf) {
        if (cond.type === 'orderBlock') {
          if (cond.lookbackBars === undefined && cond.minSizeAtr === undefined && !cond.reference) {
            unsupportedItems.push('Entry Condition "orderBlock"');
          } else {
            if (cond.lookbackBars !== undefined && (!Number.isInteger(cond.lookbackBars) || cond.lookbackBars < 1)) {
              errors.push('Entry Condition "orderBlock" lookbackBars must be a positive integer');
            }
            if (cond.minSizeAtr !== undefined && (typeof cond.minSizeAtr !== 'number' || !Number.isFinite(cond.minSizeAtr) || cond.minSizeAtr < 0)) {
              errors.push('Entry Condition "orderBlock" minSizeAtr must be >= 0');
            }
          }
        } else if (cond.type === 'liquiditySweep') {
          const validRefs = ['asianRange', 'pdhl', 'pwhl', 'equalLevels', 'confirmedSwings', 'all'];
          if (!cond.reference) {
            unsupportedItems.push('Entry Condition "liquiditySweep" (specify reference: asianRange, pdhl, pwhl, equalLevels, confirmedSwings, all)');
          } else if (!validRefs.includes(cond.reference)) {
            errors.push(`Entry Condition "liquiditySweep" invalid reference "${cond.reference}"`);
          }
        } else if (cond.type === 'sessionBreakout') {
          unsupportedItems.push('Entry Condition "sessionBreakout"');
        } else if (cond.type === 'indicator') {
          const name = (cond.indicatorName || '').toUpperCase();
          if (name !== 'RSI') {
            unsupportedItems.push(`Indicator "${cond.indicatorName || 'unknown'}" (only RSI supported)`);
          }
          const op = (cond.condition || '').trim();
          const validOps = ['<', '<=', '>', '>=', 'crossesabove', 'crossesbelow'];
          if (op && !validOps.includes(op.toLowerCase())) {
            errors.push(`Invalid indicator condition operator "${cond.condition}"`);
          }
        }
      }
    }
  }

  // 2. Filters Check
  if (strategy.filters) {
    for (const filter of strategy.filters) {
      if (filter.type === 'htfTrend') {
        if (!filter.timeframe && filter.period === undefined) {
          unsupportedItems.push('Filter "htfTrend" (higher timeframe trend filter unsupported)');
        } else {
          if (!filter.timeframe || !['5m', '15m', '30m', '1h', '4h', '1D'].includes(filter.timeframe)) {
            errors.push(`Filter "htfTrend" requires a valid timeframe (5m, 15m, 30m, 1h, 4h, 1D), got "${filter.timeframe}"`);
          }
          if (filter.method && filter.method.toLowerCase() !== 'ema') {
            unsupportedItems.push(`Filter "htfTrend" method "${filter.method}" (only ema supported)`);
          }
        }
      }
    }
  }

  // 3. Stop Loss Check
  if (strategy.stopLoss) {
    if (strategy.stopLoss.type === 'structure') {
      if (typeof strategy.stopLoss.offsetAtr !== 'number' || !Number.isFinite(strategy.stopLoss.offsetAtr) || strategy.stopLoss.offsetAtr < 0) {
        unsupportedItems.push('Stop Loss Type "structure" (structure swing stops unsupported; use atr or pips)');
      }
    }
  }

  // 4. Take Profit Check
  if (strategy.takeProfit) {
    if (strategy.takeProfit.type === 'structure') {
      unsupportedItems.push('Take Profit Type "structure" (structure swing targets unsupported; use rMultiple or pips)');
    }
  }

  // 5. Management Rules Check
  if (strategy.management) {
    for (const mgmt of strategy.management) {
      if (mgmt.type === 'trailingStop') {
        if (!mgmt.trailMode) {
          unsupportedItems.push('Management Rule "trailingStop"');
        } else if (mgmt.trailMode !== 'atr' && mgmt.trailMode !== 'swing') {
          errors.push(`Management Rule "trailingStop" unsupported trailMode "${mgmt.trailMode}"`);
        } else if (mgmt.trailMode === 'atr' && (typeof mgmt.atrMultiple !== 'number' || !Number.isFinite(mgmt.atrMultiple) || mgmt.atrMultiple <= 0)) {
          errors.push('Management Rule "trailingStop" with trailMode="atr" requires atrMultiple > 0');
        }
      }
    }
  }

  return {
    valid: unsupportedItems.length === 0 && errors.length === 0,
    unsupportedItems,
    errors,
  };
}
