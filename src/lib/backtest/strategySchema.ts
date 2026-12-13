import { z } from 'zod';

export const StrategySessionSchema = z.object({
  name: z.string(),
  startUTC: z.string(), // e.g. "07:00"
  endUTC: z.string(),   // e.g. "10:00"
});

export const StrategyFilterSchema = z.object({
  type: z.string(), // e.g. "htfTrend", "maxTradesPerDay", "newsFilter"
  timeframe: z.string().optional(),
  method: z.string().optional(),
  period: z.number().optional(),
  value: z.number().optional(),
  direction: z.string().optional(),
});

export const EntryConditionSchema = z.object({
  type: z.enum([
    'liquiditySweep',
    'marketStructureShift',
    'fairValueGap',
    'orderBlock',
    'indicator',
    'sessionBreakout',
  ]),
  reference: z.string().optional(),
  lookbackBars: z.number().optional(),
  swingLeft: z.number().optional(),
  swingRight: z.number().optional(),
  minSizeAtr: z.number().optional(),
  indicatorName: z.string().optional(),
  condition: z.string().optional(),
  threshold: z.number().optional(),
});

export const StrategyEntrySchema = z.object({
  direction: z.enum(['long', 'short', 'both']),
  allOf: z.array(EntryConditionSchema),
  orderType: z.enum(['market', 'limit', 'stop']),
  limitAt: z.enum(['fvgMidpoint', 'fvgEntry', 'obEntry', 'structureLevel']).optional(),
  expireAfterBars: z.number().optional(),
});

export const StrategyStopLossSchema = z.object({
  type: z.enum(['structure', 'atr', 'pips', 'fixedRisk']),
  offsetAtr: z.number().optional(),
  pips: z.number().optional(),
});

export const StrategyTakeProfitSchema = z.object({
  type: z.enum(['rMultiple', 'structure', 'pips']),
  value: z.number(),
});

export const StrategyManagementSchema = z.object({
  type: z.enum(['moveToBreakeven', 'partialClose', 'trailingStop', 'timeStop']),
  atR: z.number().optional(),
  percent: z.number().optional(),
  barsLimit: z.number().optional(),
  trailMode: z.enum(['atr', 'swing']).optional(),
  atrMultiple: z.number().optional(),
  swingLeft: z.number().optional(),
});

export const StrategyDefinitionSchema = z.object({
  name: z.string().min(1, 'Strategy name is required'),
  description: z.string().optional(),
  timeframes: z.object({
    execution: z.string().default('5m'),
    context: z.array(z.string()).default(['15m', '4h']),
  }),
  sessions: z.array(StrategySessionSchema).optional(),
  filters: z.array(StrategyFilterSchema).optional(),
  entry: StrategyEntrySchema,
  stopLoss: StrategyStopLossSchema,
  takeProfit: StrategyTakeProfitSchema,
  management: z.array(StrategyManagementSchema).optional(),
});

export type StrategyDefinition = z.infer<typeof StrategyDefinitionSchema>;

export const DEFAULT_LONDON_SWEEP_STRATEGY: StrategyDefinition = {
  name: 'London FVG Displacement (default)',
  timeframes: { execution: '5m', context: [] },
  sessions: [{ name: 'London', startUTC: '07:00', endUTC: '10:00' }],
  filters: [{ type: 'maxTradesPerDay', value: 2 }],
  entry: { direction: 'both', allOf: [{ type: 'fairValueGap', minSizeAtr: 0.3 }], orderType: 'market' },
  stopLoss: { type: 'atr', offsetAtr: 1.5 },
  takeProfit: { type: 'rMultiple', value: 2 },
  management: [{ type: 'moveToBreakeven', atR: 1 }],
};
