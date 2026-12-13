import { StrategyDefinition } from './strategySchema';
import { validateStrategyCapabilities } from './validateStrategy';

export interface StrictValidationOptions {
  dataTimeframe?: string;
  hasNewsEvents?: boolean;
  allowDisabledNewsFilter?: boolean;
}
export interface StrictValidationResult {
  valid: boolean;
  unsupportedItems: string[];
}

// Only these things are executed by the engine. Everything else must be rejected, never ignored.
const ENTRY_TYPES = ['fairValueGap', 'marketStructureShift', 'indicator', 'liquiditySweep', 'orderBlock'];
const SWEEP_REFERENCES = ['asianRange', 'pdhl', 'pwhl', 'equalLevels', 'confirmedSwings', 'all'];
const FILTER_TYPES = ['maxTradesPerDay', 'htfTrend', 'newsFilter'];
const STOP_TYPES = ['atr', 'pips', 'structure'];
const TP_TYPES = ['rMultiple', 'pips'];
const MANAGEMENT_TYPES = ['moveToBreakeven', 'partialClose', 'timeStop', 'trailingStop'];
const RSI_OPERATORS = ['<', '<=', '>', '>=', 'crossesAbove', 'crossesBelow'];
const TF_MINUTES: Record<string, number> = {
  '1m': 1,
  '5m': 5,
  '15m': 15,
  '30m': 30,
  '1h': 60,
  '4h': 240,
  '1D': 1440,
};

export function validateStrictStrategy(strategy: StrategyDefinition, options: StrictValidationOptions = {}): StrictValidationResult {
  const capRes = validateStrategyCapabilities(strategy);
  const items: string[] = [...capRes.unsupportedItems, ...capRes.errors];
  const s: any = strategy;

  const conds = s?.entry?.allOf;
  if (!Array.isArray(conds) || conds.length === 0) {
    items.push('Entry rules: allOf is empty. Add at least one entry condition.');
  } else {
    for (const c of conds) {
      if (!ENTRY_TYPES.includes(c?.type)) {
        items.push(`Entry condition "${c?.type}" is not supported by the engine`);
        continue;
      }
      if (c.type === 'liquiditySweep') {
        if (!c.reference || !SWEEP_REFERENCES.includes(c.reference)) {
          items.push(
            `Entry condition "liquiditySweep" needs a valid reference (${SWEEP_REFERENCES.join(', ')})`
          );
        }
      }
      if (c.type === 'orderBlock') {
        if (c.lookbackBars === undefined && c.minSizeAtr === undefined && !c.reference) {
          items.push('Entry condition "orderBlock" needs lookbackBars or minSizeAtr configuration');
        }
      }
      if (c.type === 'indicator') {
        if (String(c.indicatorName || '').toUpperCase() !== 'RSI') {
          items.push(`Indicator "${c.indicatorName}" is not supported (only RSI)`);
        }
        if (!RSI_OPERATORS.includes(c.condition)) {
          items.push(`Indicator rule needs a valid operator (${RSI_OPERATORS.join(', ')}), got "${c.condition}"`);
        }
        if (typeof c.threshold !== 'number') {
          items.push('Indicator rule needs a numeric threshold');
        }
      }
    }
  }

  for (const f of s?.filters || []) {
    if (!FILTER_TYPES.includes(f?.type)) {
      items.push(`Filter "${f?.type}" is not supported by the engine`);
      continue;
    }
    if (f?.type === 'htfTrend') {
      if (!f.timeframe || !(f.timeframe in TF_MINUTES)) {
        items.push(`Filter "htfTrend" requires a valid timeframe (${Object.keys(TF_MINUTES).join(', ')})`);
      } else if (options.dataTimeframe && TF_MINUTES[options.dataTimeframe] && TF_MINUTES[f.timeframe] <= TF_MINUTES[options.dataTimeframe]) {
        items.push(`Filter "htfTrend" timeframe "${f.timeframe}" must be strictly higher than execution timeframe "${options.dataTimeframe}"`);
      }
      if (f.method && String(f.method).toLowerCase() !== 'ema') {
        items.push(`Filter "htfTrend" method "${f.method}" is not supported (use ema)`);
      }
      if (typeof f.period !== 'number' || !Number.isInteger(f.period) || f.period < 1) {
        items.push('Filter "htfTrend" requires a positive integer period');
      }
      if (f.direction && !['withTrend', 'counterTrend'].includes(f.direction)) {
        items.push(`Filter "htfTrend" direction "${f.direction}" must be withTrend or counterTrend`);
      }
    }
    if (f?.type === 'newsFilter') {
      if (!options.hasNewsEvents && !options.allowDisabledNewsFilter) {
        items.push('Filter "newsFilter" requires a user-supplied historical news CSV (no built-in calendar)');
      }
      if (f.value !== undefined && (typeof f.value !== 'number' || !Number.isFinite(f.value) || f.value < 0)) {
        items.push('Filter "newsFilter" window minutes value must be >= 0');
      }
    }
  }
  if (s?.stopLoss) {
    if (!STOP_TYPES.includes(s.stopLoss.type)) {
      items.push(`Stop loss type "${s.stopLoss.type}" is not supported (use atr, pips, or structure)`);
    } else if (s.stopLoss.type === 'structure') {
      if (typeof s.stopLoss.offsetAtr !== 'number' || !Number.isFinite(s.stopLoss.offsetAtr) || s.stopLoss.offsetAtr < 0) {
        items.push('Stop loss type "structure" requires offsetAtr >= 0');
      }
    }
  }
  if (s?.takeProfit && !TP_TYPES.includes(s.takeProfit.type)) {
    items.push(`Take profit type "${s.takeProfit.type}" is not supported (use rMultiple or pips)`);
  }
  for (const m of s?.management || []) {
    if (!MANAGEMENT_TYPES.includes(m?.type)) items.push(`Management rule "${m?.type}" is not supported by the engine`);
  }
  const exec = s?.timeframes?.execution;
  if (options.dataTimeframe && exec && exec !== options.dataTimeframe) {
    items.push(`Strategy execution timeframe "${exec}" does not match the data timeframe "${options.dataTimeframe}"`);
  }
  if (s?.entry?.orderType === 'stop') {
    items.push('Order type "stop" is unsupported by design (only market and limit orders are supported)');
  }
  if (s?.entry?.orderType === 'limit') {
    if (s.entry.limitAt !== 'fvgMidpoint') items.push(`Limit orders need limitAt "fvgMidpoint" (the only supported level), got "${s.entry.limitAt}"`);
    if (!Number.isInteger(s.entry.expireAfterBars) || s.entry.expireAfterBars < 1) {
      items.push('Limit orders need expireAfterBars as a whole number of at least 1');
    }
    if (!Array.isArray(conds) || !conds.some((c: any) => c?.type === 'fairValueGap')) {
      items.push('Limit orders at fvgMidpoint need a fairValueGap entry condition');
    }
  }
  for (const m of s?.management || []) {
    if (m?.type === 'partialClose') {
      if (!(typeof m.atR === 'number' && m.atR > 0)) items.push('partialClose needs atR greater than 0');
      if (!(typeof m.percent === 'number' && m.percent >= 1 && m.percent <= 99)) items.push('partialClose needs percent between 1 and 99');
    }
    if (m?.type === 'moveToBreakeven' && !(typeof m.atR === 'number' && m.atR > 0)) {
      items.push('moveToBreakeven needs atR greater than 0');
    }
    if (m?.type === 'timeStop' && !(Number.isInteger(m.barsLimit) && m.barsLimit >= 1)) {
      items.push('timeStop needs barsLimit as a whole number of at least 1');
    }
    if (m?.type === 'trailingStop') {
      if (m.trailMode !== 'atr' && m.trailMode !== 'swing') {
        items.push('Management rule "trailingStop" needs trailMode ("atr" or "swing")');
      } else if (m.trailMode === 'atr' && !(typeof m.atrMultiple === 'number' && m.atrMultiple > 0)) {
        items.push('trailingStop with trailMode="atr" needs atrMultiple greater than 0');
      }
    }
  }

  const unique = Array.from(new Set(items));
  return { valid: unique.length === 0, unsupportedItems: unique };
}
