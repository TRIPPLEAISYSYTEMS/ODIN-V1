export const LEGAL_PLACEHOLDERS = {
  businessName: '[YOUR BUSINESS NAME]',
  legalEntity: '[YOUR LEGAL ENTITY / SOLE PROPRIETORSHIP]',
  supportEmail: '[SUPPORT EMAIL]',
  privacyEmail: '[PRIVACY EMAIL]',
  businessAddress: '[BUSINESS ADDRESS]',
  jurisdiction: '[JURISDICTION]',
  websiteUrl: '[PUBLIC WEBSITE URL]',
} as const;

export const LEGAL_LAST_UPDATED = '2026-12-25';
export const MINIMUM_USER_AGE = 18;

export const GOVERNANCE_POLICY = {
  regionBaseline: 'Global baseline including the United States',
  maxSessionHours: 24,
  idleTimeoutMinutes: 60,
  logRetentionDays: 30,
  paymentDataStored: false,
  deletionPolicy:
    'Immediate permanent deletion upon request across database tables, encrypted vaults, active alert monitors, widget tokens, and auth credentials. Operational logs expire within 30 days.',
} as const;

export interface ThirdPartySdkDisclosure {
  name: string;
  purpose: string;
  dataProcessed: string;
  gatingStatus: string;
  docsUrl: string;
}

export const SDK_DISCLOSURE_INVENTORY: ThirdPartySdkDisclosure[] = [
  {
    name: '@supabase/supabase-js (Optional Cloud Sync & Auth)',
    purpose: 'User authentication (Google OAuth / Email OTP / Password) and Row-Level-Security database sync when Cloud Mode is enabled.',
    dataProcessed: 'Email address, display name, optional profile avatar URL, user ID, consent preferences, and user-logged trading journal records.',
    gatingStatus: 'Only initialized when Supabase URL & anon key are configured; local-only IndexedDB mode requires zero account or transmission.',
    docsUrl: 'https://supabase.com/privacy',
  },
  {
    name: 'TradingView Charting Widget (s3.tradingview.com/tv.js)',
    purpose: 'Interactive market charting embed in Charts View & Multi-Chart Workspace.',
    dataProcessed: 'IP address, browser headers, and TradingView embed cookies/requests when loaded.',
    gatingStatus: 'Gated behind explicit Third-Party Media/Embed Cookie Consent before injecting external script or frames.',
    docsUrl: 'https://www.tradingview.com/privacy-policy/',
  },
  {
    name: '@google/genai & BYO AI Providers (Gemini, OpenAI, Anthropic, NVIDIA NIM, Custom)',
    purpose: 'Server-proxied AI strategy parsing, news verification, and journal assistant when triggered by user action.',
    dataProcessed: 'User-submitted strategy text, prompts, and uploaded document snippets routed through /api/* using user-supplied keys.',
    gatingStatus: 'User-initiated only; API keys are encrypted server-side (AES-256-GCM) or held via WebCrypto in the browser.',
    docsUrl: 'https://ai.google.dev/gemini-api/terms',
  },
  {
    name: 'BYO Market Data, Calendar & Webhook Endpoints (TwelveData, OANDA, Custom)',
    purpose: 'User-configured historical candle fetching, live price quotes, economic calendar feeds, and signed webhook alerts.',
    dataProcessed: 'Symbol/timeframe requests and user-defined alert payloads.',
    gatingStatus: 'Disabled unless user explicitly configures provider credentials and triggers requests.',
    docsUrl: 'https://twelvedata.com/privacy',
  },
  {
    name: 'Google Fonts (fonts.googleapis.com / fonts.gstatic.com)',
    purpose: 'Typography rendering (Plus Jakarta Sans & JetBrains Mono).',
    dataProcessed: 'Standard HTTP font fetch request (IP & User-Agent) cached locally by the service worker.',
    gatingStatus: 'Active stylesheet link in index.html; can be self-hosted locally if strict zero-external-font mode is required.',
    docsUrl: 'https://developers.google.com/fonts/faq/privacy',
  },
  {
    name: 'Sentry Error & Performance Monitoring (@sentry/react, @sentry/node)',
    purpose: 'Crash diagnostics, trace latency, anonymized structured operational logs (30-day retention), and optional user-submitted bug reports.',
    dataProcessed: 'Error stack traces, route latency, and masked replay metadata only. Personal user info, cookies, HTTP headers/bodies, query strings, and AI prompts/outputs are explicitly disabled.',
    gatingStatus: 'Enabled with privacy-safe defaults; replays mask all text and block all media.',
    docsUrl: 'https://sentry.io/privacy/',
  },
];

export interface StorageKeyDisclosure {
  keyOrStore: string;
  category: 'Essential' | 'Preference' | 'Optional Third-Party';
  mechanism: 'localStorage' | 'IndexedDB' | 'Cookies';
  retention: string;
  purpose: string;
}

export const STORAGE_DISCLOSURE_INVENTORY: StorageKeyDisclosure[] = [
  {
    keyOrStore: 'odin_consent_preferences_v1',
    category: 'Essential',
    mechanism: 'localStorage',
    retention: 'Until cleared by user',
    purpose: 'Stores your cookie and third-party embed consent choices so preferences are respected across visits.',
  },
  {
    keyOrStore: 'sb-*-auth-token',
    category: 'Essential',
    mechanism: 'localStorage',
    retention: 'Max 24h session or 1h idle timeout (server-enforced); cleared on sign-out or deletion',
    purpose: 'Maintains Supabase PKCE authentication session when signed in.',
  },
  {
    keyOrStore: 'odin_local_vault_v1',
    category: 'Essential',
    mechanism: 'localStorage',
    retention: 'Until locked, cleared, or deleted',
    purpose: 'Stores PBKDF2 + AES-256-GCM encrypted user API key bundle only if user opts into "Remember encrypted on this device".',
  },
  {
    keyOrStore: 'odin_trades_*, odin_accounts_*, odin_settings_*, odin_trading_db_v2',
    category: 'Essential',
    mechanism: 'IndexedDB',
    retention: 'Local until cleared or account deleted',
    purpose: 'Persists user-created trades, accounts, strategies, backtest runs, instruments, and terminal layout.',
  },
  {
    keyOrStore: 'TradingView external widget storage',
    category: 'Optional Third-Party',
    mechanism: 'Cookies',
    retention: 'Controlled by TradingView',
    purpose: 'Loaded only after you opt into Third-Party Chart Embeds.',
  },
];
