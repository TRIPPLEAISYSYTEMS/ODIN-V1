import { Request } from 'express';
import { z } from 'zod';
import { isPrivateIp, validateSafeUrl } from './safeFetch.js';
import { BUILTIN_ALLOWED_AI_HOSTS } from '../config/defaults.js';

export { isPrivateIp };

const ALLOWED_AI_HOSTS = new Set(BUILTIN_ALLOWED_AI_HOSTS.map((h) => h.toLowerCase()));

export interface ValidateAiBaseUrlOptions {
  userAllowedHosts?: string[];
  isCloudMode?: boolean;
}

const HOSTNAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/**
 * Parses user-supplied `x-ai-allowed-hosts` header (comma-separated or JSON array),
 * returning normalized bare hostnames while dropping protocols/paths and private/loopback IPs.
 */
export function parseAllowedAiHostsHeader(raw: unknown): string[] {
  if (!raw) return [];
  const rawStr = Array.isArray(raw) ? raw.join(',') : String(raw);
  const trimmed = rawStr.trim();
  if (!trimmed) return [];

  let items: string[] = [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        items = parsed.map((v) => String(v ?? ''));
      }
    } catch {
      return [];
    }
  } else {
    items = trimmed.split(',');
  }

  const out: string[] = [];
  for (const entry of items) {
    const host = entry.trim().toLowerCase().replace(/\.+$/, '');
    if (!host || out.includes(host)) continue;
    if (host.includes('/') || host.includes(':') || host.includes('@')) continue;
    if (!HOSTNAME_PATTERN.test(host)) continue;
    if (isPrivateIp(host)) continue;
    out.push(host);
    if (out.length >= 20) break;
  }
  return out;
}

export async function validateCalendarFeedUrl(
  rawUrl: string,
  lookupFn?: (hostname: string) => Promise<string[]>
): Promise<string> {
  const urlObj = await validateSafeUrl(rawUrl, {
    lookupFn,
    allowedPorts: [443],
    allowHttpLoopback: false,
  });
  return urlObj.toString();
}

export function validateAiBaseUrl(
  suppliedUrl: string | undefined,
  provider: string,
  options: ValidateAiBaseUrlOptions = {}
): string | null {
  if (!suppliedUrl || !suppliedUrl.trim()) {
    return null; // No custom base URL supplied
  }

  let urlObj: URL;
  try {
    urlObj = new URL(suppliedUrl.trim());
  } catch {
    throw new Error(`Invalid base URL format: "${suppliedUrl}"`);
  }

  if (urlObj.username || urlObj.password) {
    throw new Error('Base URL must not contain embedded credentials.');
  }

  const normalizedProvider = provider.toString().toUpperCase();
  const hostname = urlObj.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isLoopback = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';

  // Local Ollama / LM Studio loopback is ONLY allowed for CUSTOM provider when NOT in cloud mode
  if (isLoopback) {
    if (normalizedProvider !== 'CUSTOM' || options.isCloudMode) {
      throw new Error(
        options.isCloudMode
          ? `Loopback AI base URL "${hostname}" is forbidden in cloud mode.`
          : `Loopback AI base URL "${hostname}" is only permitted for the CUSTOM local provider.`
      );
    }
    if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
      throw new Error(`Insecure protocol "${urlObj.protocol}" for local CUSTOM AI endpoint.`);
    }
    return urlObj.toString().replace(/\/+$/, '');
  }

  // Block all other private / link-local / CGNAT / metadata IPs unconditionally
  if (isPrivateIp(hostname)) {
    throw new Error(`Access to private IP or internal address "${hostname}" is blocked.`);
  }

  // Enforce https:// for all non-loopback AI endpoints
  if (urlObj.protocol !== 'https:') {
    throw new Error(`Insecure protocol "${urlObj.protocol}". Base URL must use https://`);
  }

  // Check built-in AI hosts OR user Settings allowedAiHosts
  const userAllowedSet = new Set((options.userAllowedHosts || []).map((h) => h.trim().toLowerCase()));
  if (!ALLOWED_AI_HOSTS.has(hostname) && !userAllowedSet.has(hostname)) {
    throw new Error(
      `Host "${hostname}" is not in the allowed AI host list. Add it in Settings → Integrations & Secrets.`
    );
  }

  return urlObj.toString().replace(/\/+$/, '');
}

export function getAiConfigFromReq(req: Request, options: { isCloudMode?: boolean } = {}) {
  const provider = (req.headers['x-ai-provider'] || req.body?.aiConfig?.provider || 'GEMINI').toString().toUpperCase();
  const rawKey = (req.headers['x-ai-api-key'] || req.body?.aiConfig?.apiKey || '').toString().trim();
  const rawBackupKey = (req.headers['x-ai-backup-api-key'] || req.body?.aiConfig?.backupApiKey || '').toString().trim();
  const rawModel = (req.headers['x-ai-model'] || req.body?.aiConfig?.model || '').toString().trim();
  const rawBaseUrl = (req.headers['x-ai-base-url'] || req.body?.aiConfig?.baseUrl || '').toString().trim();
  const userAllowedHosts = parseAllowedAiHostsHeader(req.headers['x-ai-allowed-hosts']);

  // Validate base URL if supplied (no environment API key or host-flag fallbacks)
  const validatedBaseUrl = rawBaseUrl
    ? validateAiBaseUrl(rawBaseUrl, provider, {
        userAllowedHosts,
        isCloudMode: options.isCloudMode,
      })
    : '';

  return {
    provider,
    apiKey: rawKey,
    backupApiKey: rawBackupKey && rawBackupKey !== rawKey ? rawBackupKey : '',
    model: rawModel,
    baseUrl: validatedBaseUrl || '',
  };
}

/**
 * Local-mode BYO AI configuration extractor.
 * Environment API key and base-URL feature flags are permanently removed.
 */
export function resolveLocalByoAiConfig(req: Request, options: { isCloudMode?: boolean } = {}) {
  return getAiConfigFromReq(req, options);
}

// Zod schemas for endpoint inputs
export const ChatInputSchema = z.object({
  userMessage: z.string().optional(),
  testConnection: z.boolean().optional(),
  messages: z.array(z.object({
    role: z.string(),
    content: z.string().optional(),
    text: z.string().optional(),
  })).optional(),
  aiConfig: z.object({
    provider: z.string().optional(),
    apiKey: z.string().optional(),
    backupApiKey: z.string().optional(),
    model: z.string().optional(),
    baseUrl: z.string().optional(),
  }).optional(),
});

export const AiModelsInputSchema = z.object({
  provider: z.string().trim().max(40).optional(),
  apiKey: z.string().trim().max(512).optional(),
  backupApiKey: z.string().trim().max(512).optional(),
  baseUrl: z.string().trim().max(512).optional(),
  aiConfig: z.object({
    provider: z.string().optional(),
    apiKey: z.string().optional(),
    backupApiKey: z.string().optional(),
    baseUrl: z.string().optional(),
  }).optional(),
}).optional().default({});

export const BacktestAiInputSchema = z.object({
  strategyPrompt: z.string().min(1, 'Strategy prompt is required'),
  markets: z.union([z.array(z.string()), z.string()]).optional(),
  timeframe: z.string().optional(),
  accountEquity: z.number().optional(),
  riskPercent: z.number().optional(),
  messages: z.array(z.any()).optional(),
  aiConfig: z.any().optional(),
});

export const VerifySourceInputSchema = z.object({
  url: z.string().optional(),
  headline: z.string().optional(),
  publisher: z.string().optional(),
  asset: z.string().optional(),
  citedPrice: z.number().optional(),
});

export const ParseDocumentInputSchema = z.object({
  fileDataUrl: z.string().min(1, 'fileDataUrl is required'),
  fileName: z.string().optional(),
  mimeType: z.string().optional(),
});

export const CoachAnalysisInputSchema = z.object({
  telemetrySummary: z.object({
    totalClosedTrades: z.number().int().min(0),
    tiltRiskScore: z.number().min(0).max(100),
    tiltStatus: z.string(),
    checklistEdgeDeltaR: z.number(),
    fullChecklistWinRate: z.number(),
    fullChecklistAvgR: z.number(),
    incompleteChecklistWinRate: z.number(),
    incompleteChecklistAvgR: z.number(),
    postLossWinRate: z.number(),
    postLossAvgR: z.number(),
    freshWinRate: z.number(),
    freshAvgR: z.number(),
    disciplineErosionScore: z.number(),
    earlyExitLeaksCount: z.number().int().min(0),
    topChecklistEdges: z.array(z.object({
      label: z.string(),
      deltaAvgR: z.number(),
      checkedCount: z.number().int(),
    })).max(10).optional().default([]),
    mindsetStats: z.array(z.object({
      mindset: z.string(),
      count: z.number().int(),
      winRate: z.number(),
      avgR: z.number(),
      avgCompliance: z.number(),
    })).max(10).optional().default([]),
  }),
  recentTrades: z.array(z.object({
    pair: z.string(),
    direction: z.string(),
    status: z.string(),
    realizedR: z.number(),
    mindset: z.string(),
    ruleComplianceScore: z.number(),
    date: z.string(),
    poiType: z.string().optional(),
    notes: z.string().max(400).optional(),
    lessonsLearned: z.string().max(400).optional(),
  })).max(30).optional().default([]),
  focusTrade: z.object({
    pair: z.string(),
    direction: z.string(),
    status: z.string(),
    realizedR: z.number(),
    mindset: z.string(),
    ruleComplianceScore: z.number(),
    date: z.string(),
    timeUTC: z.string(),
    poiType: z.string(),
    notes: z.string().max(600).optional(),
    lessonsLearned: z.string().max(600).optional(),
  }).optional(),
  question: z.string().max(500).optional(),
  aiConfig: z.object({
    provider: z.string().optional(),
    apiKey: z.string().optional(),
    model: z.string().optional(),
    baseUrl: z.string().optional(),
  }).optional(),
});

export const ScoutBriefInputSchema = z.object({
  pair: z.string().min(1).max(32),
  direction: z.enum(['BULLISH', 'BEARISH']),
  htfTimeframe: z.string().min(1).max(16),
  ltfTimeframe: z.string().min(1).max(16),
  triggerEvent: z.enum(['FORMATION', 'FIRST_TAP']),
  primaryLabel: z.string().min(1).max(120),
  zoneStatus: z.string().max(32),
  zoneTop: z.number(),
  zoneBottom: z.number(),
  currentPrice: z.number(),
  sessionLabel: z.string().max(80),
  htfEvidence: z.array(z.object({
    label: z.string().max(120),
    detail: z.string().max(240),
    freshness: z.string().optional(),
  })).max(8),
  ltfEvidence: z.array(z.object({
    label: z.string().max(120),
    detail: z.string().max(240),
    triggerEvent: z.string().optional(),
    freshness: z.string().optional(),
  })).max(10),
  geometry: z.object({
    entryPrice: z.number(),
    stopLossPrice: z.number(),
    takeProfitPrice: z.number(),
    projectedRR: z.number(),
    invalidationNote: z.string().max(240),
    zoneType: z.string().max(32),
    primaryPoiType: z.string().max(64),
  }),
});

export const ALLOWED_MARKET_INTERVALS = ['1m', '5m', '15m', '30m', '1h', '4h', '1D'] as const;
export const MAX_MARKET_RANGE_DAYS = 1100;
const MAX_MARKET_RANGE_MS = MAX_MARKET_RANGE_DAYS * 86_400_000;
const SYMBOL_REGEX = /^[A-Za-z0-9]{2,10}(?:[/_-][A-Za-z0-9]{2,10})?$/;

export const MarketCandlesQuerySchema = z.object({
  symbol: z.string({ error: 'symbol query parameter is required' }).trim().regex(
    SYMBOL_REGEX,
    'symbol must match format like EUR/USD, XAU/USD, or EURUSD'
  ),
  interval: z.enum(ALLOWED_MARKET_INTERVALS, {
    error: `interval must be one of: ${ALLOWED_MARKET_INTERVALS.join(', ')}`,
  }),
  start: z.string().trim().min(1, 'start cannot be empty').optional(),
  end: z.string().trim().min(1, 'end cannot be empty').optional(),
}).strict().superRefine((val, ctx) => {
  const startMs = val.start ? Date.parse(val.start) : NaN;
  const endMs = val.end ? Date.parse(val.end) : NaN;

  if (val.start && !Number.isFinite(startMs)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['start'],
      message: 'start must be a valid ISO-8601 date or timestamp',
    });
  }
  if (val.end && !Number.isFinite(endMs)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['end'],
      message: 'end must be a valid ISO-8601 date or timestamp',
    });
  }
  if (val.start && val.end && Number.isFinite(startMs) && Number.isFinite(endMs)) {
    if (startMs >= endMs) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['start'],
        message: 'start must be strictly before end',
      });
    }
    if (endMs - startMs > MAX_MARKET_RANGE_MS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['end'],
        message: `Requested range exceeds maximum allowed window of ${MAX_MARKET_RANGE_DAYS} days per request`,
      });
    }
  }
});

export const MarketSymbolsQuerySchema = z.object({}).strict();

export const MarketQuotesQuerySchema = z.object({
  symbols: z.string().trim().min(1).optional(),
}).strict().superRefine((val, ctx) => {
  if (!val.symbols) return;
  const parts = val.symbols.split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0 || parts.length > 20) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['symbols'],
      message: 'symbols must list between 1 and 20 comma-separated pairs',
    });
    return;
  }
  for (const sym of parts) {
    if (!SYMBOL_REGEX.test(sym)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['symbols'],
        message: `Invalid symbol format "${sym}"`,
      });
      break;
    }
  }
});

// Phase 3 Vault secret schemas (strict server-side input validation)
export const VaultAiSecretSchema = z.object({
  provider: z.enum(['GEMINI', 'ANTHROPIC', 'OPENAI', 'OPENROUTER', 'DEEPSEEK', 'GROQ', 'NVIDIA', 'CUSTOM']),
  apiKey: z.string().trim().max(512).optional().default(''),
  backupApiKey: z.string().trim().max(512).optional(),
  clearBackupKey: z.boolean().optional(),
  model: z.string().trim().min(1, 'AI model is required').max(128),
  baseUrl: z.string().trim().max(512).optional().default(''),
}).strict();

export const VaultMarketDataSecretSchema = z.object({
  provider: z.enum(['TWELVEDATA', 'OANDA']),
  apiKey: z.string().trim().max(512).optional(),
  backupApiKey: z.string().trim().max(512).optional(),
  clearBackupKey: z.boolean().optional(),
  accountId: z.string().trim().max(128).optional().default(''),
  oandaEnvironment: z.enum(['practice', 'live']).optional().default('practice'),
}).strict();

export const VaultCalendarSecretSchema = z.object({
  provider: z.string().trim().min(1, 'Calendar provider name is required').max(120),
  url: z.string().trim().url('Calendar URL must be valid HTTPS URL').max(1024),
  apiKey: z.string().trim().max(512).optional(),
}).strict();

export const VaultWebhookSecretSchema = z.object({
  defaultWebhookUrl: z.string().trim().url('Webhook URL must be valid HTTPS URL').max(1024),
  secretToken: z.string().trim().max(512).optional(),
  generateSecret: z.boolean().optional(),
  retryCount: z.number().int().min(0).max(3).optional().default(3),
  isEnabled: z.boolean().optional().default(true),
}).strict();

export const VaultSupabaseOverrideSchema = z.object({
  url: z.string().trim().url('Supabase URL must be valid HTTPS URL').max(512),
  anonKey: z.string().trim().max(1024).optional(),
}).strict();

const AlertConditionSchema = z.enum([
  'ABOVE',
  'BELOW',
  'TOUCHES',
  'CROSS_UP',
  'CROSS_DOWN',
  'ENTERS_CHANNEL',
  'EXITS_CHANNEL',
  'PCT_MOVE_UP',
  'PCT_MOVE_DOWN',
  'INDICATOR_CROSS_UP',
  'INDICATOR_CROSS_DOWN',
  'DRAWING_CROSS',
]);

export const PriceAlertInputSchema = z.object({
  id: z.string().min(1).max(128),
  symbol: z.string().trim().min(1).max(32),
  targetPrice: z.number().finite(),
  condition: AlertConditionSchema,
  message: z.string().max(500).optional(),
  createdAt: z.number().finite().optional(),
  isTriggered: z.boolean().optional(),
  isPersistent: z.boolean().optional(),
  triggerTime: z.number().finite().optional(),
  upperPrice: z.number().finite().optional(),
  lowerPrice: z.number().finite().optional(),
  pctMove: z.number().finite().optional(),
  indicatorField: z.string().max(64).optional(),
  indicatorThreshold: z.number().finite().optional(),
  webhookUrl: z.string().max(1024).optional(),
  cooldownSeconds: z.number().finite().min(0).optional(),
  expiresAt: z.number().finite().optional(),
  neverExpires: z.boolean().optional(),
  drawingPoints: z
    .array(
      z.object({
        timestamp: z.number().finite(),
        price: z.number().finite(),
      })
    )
    .max(20)
    .optional(),
}).passthrough();

export const AlertsEvaluateInputSchema = z.object({
  alerts: z.array(PriceAlertInputSchema).max(200),
  prices: z
    .record(
      z.string().min(1).max(32),
      z.object({
        price: z.number().finite().positive(),
        prevPrice: z.number().finite().positive().optional(),
        indicatorValues: z
          .record(
            z.string().min(1).max(64),
            z.object({
              current: z.number().finite(),
              previous: z.number().finite().optional(),
            })
          )
          .optional(),
      })
    )
    .optional(),
  webhookConfig: z
    .object({
      isEnabled: z.boolean().optional(),
      defaultWebhookUrl: z.string().max(1024).optional(),
      secretToken: z.string().max(512).optional(),
      retryCount: z.number().int().min(0).max(5).optional(),
    })
    .passthrough()
    .nullable()
    .optional(),
});

export const WebhookTestInputSchema = z.object({
  webhookUrl: z.string().max(1024).optional(),
  secretToken: z.string().max(512).optional(),
  retryCount: z.number().int().min(0).max(5).optional(),
  symbol: z.string().trim().min(1).max(32).optional().default('EUR/USD'),
  price: z.number().finite().positive().optional(),
});

export const StrategyTranslateInputSchema = z.object({
  plainTextStrategy: z.string().trim().min(1, 'plainTextStrategy string is required').max(16_000),
});

export const AlertsMonitorPutSchema = z.object({
  enabled: z.boolean(),
  alerts: z.array(PriceAlertInputSchema).max(200),
  webhookConfig: z
    .object({
      isEnabled: z.boolean().optional(),
      defaultWebhookUrl: z.string().max(1024).optional(),
      secretToken: z.string().max(512).optional(),
      retryCount: z.number().int().min(0).max(3).optional(),
    })
    .optional(),
});

export const WidgetFeatureIdSchema = z.enum([
  'account_equity',
  'prop_cushion',
  'kill_zone',
  'open_trades',
  'price_alerts',
  'quick_log',
]);

export const WidgetSnapshotInputSchema = z.object({
  platform: z.enum(['windows', 'android']).optional().default('windows'),
  features: z.array(WidgetFeatureIdSchema).min(1).max(6),
  compactMode: z.boolean().optional().default(false),
  refreshIntervalSec: z.number().int().min(15).max(3600).optional().default(60),
  snapshot: z.object({
    generatedAt: z.number().finite(),
    accountName: z.string().max(120),
    currency: z.string().max(12),
    equity: z.number().finite(),
    dailyPnlUSD: z.number().finite(),
    dailyPnlPct: z.number().finite(),
    propStatusLabel: z.string().max(80).optional(),
    propCushionPct: z.number().finite().nullable().optional(),
    activeKillZone: z.string().max(120),
    killZoneWindow: z.string().max(80),
    openTradesCount: z.number().int().min(0),
    openTrades: z
      .array(
        z.object({
          id: z.string().max(128),
          pair: z.string().max(32),
          direction: z.enum(['BUY', 'SELL']),
          entryPrice: z.number().finite(),
          projectedRR: z.number().finite(),
        })
      )
      .max(10),
    armedAlertsCount: z.number().int().min(0),
    triggeredAlertsCount: z.number().int().min(0),
    quickLogUrl: z.string().max(256),
  }),
});

export const Mt5ConfigInputSchema = z.object({
  mode: z.enum(['NONE', 'EA_BRIDGE', 'METAAPI']).optional(),
  enabled: z.boolean().optional(),
  autoDispatchScoutTrades: z.boolean().optional(),
  symbolSuffix: z.string().trim().max(16).optional(),
  symbolOverrides: z.record(z.string().max(24), z.string().max(32)).optional(),
  useRiskSizing: z.boolean().optional(),
  riskPercent: z.number().finite().min(0.05).max(10).optional(),
  defaultLotSize: z.number().finite().min(0.01).max(50).optional(),
  maxOpenPositions: z.number().int().min(1).max(50).optional(),
  magicNumber: z.number().int().min(1).max(2_147_483_647).optional(),
  pollIntervalSec: z.number().int().min(2).max(120).optional(),
  maxSlippagePoints: z.number().int().min(1).max(500).optional(),
  metaApiRegion: z.enum(['new-york', 'london', 'singapore', 'vint-hill']).optional(),
  metaApiAccountId: z.string().trim().max(64).optional(),
  metaApiToken: z.string().trim().max(2048).optional(),
  clearMetaApiToken: z.boolean().optional(),
});

export const Mt5OrderSubmitSchema = z.object({
  tradeId: z.string().trim().min(1).max(128),
  pair: z.string().trim().min(2).max(32),
  direction: z.enum(['BUY', 'SELL']),
  entryPrice: z.number().finite().positive(),
  stopLossPrice: z.number().finite().positive(),
  takeProfitPrice: z.number().finite().positive(),
  riskPercent: z.number().finite().min(0.05).max(10).optional(),
  accountBalance: z.number().finite().positive().optional(),
  volume: z.number().finite().min(0.01).max(50).optional(),
  comment: z.string().trim().max(31).optional(),
});

export const Mt5EaReportSchema = z.object({
  account: z
    .object({
      login: z.union([z.string().max(40), z.number().finite()]).optional(),
      broker: z.string().max(120).optional(),
      server: z.string().max(120).optional(),
      currency: z.string().max(16).optional(),
      tradeMode: z.string().max(40).optional(),
      balance: z.number().finite().optional(),
      equity: z.number().finite().optional(),
      margin: z.number().finite().optional(),
      freeMargin: z.number().finite().optional(),
      leverage: z.number().finite().optional(),
      tradeAllowed: z.boolean().optional(),
    })
    .optional(),
  positions: z
    .array(
      z.object({
        positionId: z.union([z.string().max(40), z.number().finite()]).optional(),
        ticket: z.union([z.string().max(40), z.number().finite()]).optional(),
        symbol: z.string().max(32).optional(),
        direction: z.string().max(12).optional(),
        volume: z.number().finite().optional(),
        openPrice: z.number().finite().optional(),
        currentPrice: z.number().finite().optional(),
        stopLoss: z.number().finite().optional(),
        takeProfit: z.number().finite().optional(),
        profit: z.number().finite().optional(),
        swap: z.number().finite().optional(),
        commission: z.number().finite().optional(),
        comment: z.string().max(64).optional(),
        magic: z.number().finite().optional(),
        openTime: z.string().max(64).optional(),
      })
    )
    .max(100)
    .optional(),
  deals: z
    .array(
      z.object({
        dealId: z.union([z.string().max(40), z.number().finite()]).optional(),
        positionId: z.union([z.string().max(40), z.number().finite()]).optional(),
        orderId: z.union([z.string().max(40), z.number().finite()]).optional(),
        symbol: z.string().max(32).optional(),
        direction: z.string().max(12).optional(),
        volume: z.number().finite().optional(),
        openPrice: z.number().finite().optional(),
        closePrice: z.number().finite().optional(),
        profit: z.number().finite().optional(),
        swap: z.number().finite().optional(),
        commission: z.number().finite().optional(),
        comment: z.string().max(64).optional(),
        closeTime: z.string().max(64).optional(),
      })
    )
    .max(100)
    .optional(),
  receipts: z
    .array(
      z.object({
        id: z.string().max(80).optional(),
        tradeId: z.string().max(128).optional(),
        status: z.string().max(24).optional(),
        orderId: z.union([z.string().max(40), z.number().finite()]).optional(),
        ticket: z.union([z.string().max(40), z.number().finite()]).optional(),
        positionId: z.union([z.string().max(40), z.number().finite()]).optional(),
        executedPrice: z.number().finite().optional(),
        error: z.string().max(240).optional(),
      })
    )
    .max(50)
    .optional(),
});


