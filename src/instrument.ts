import * as Sentry from '@sentry/react';

const SENTRY_DSN =
  'https://b35720497e187eefccb6580eff00aa91@o4512635055964160.ingest.de.sentry.io/4512635144699984';

const isTestEnv = Boolean(import.meta.env.VITEST);
const isDev = Boolean(import.meta.env.DEV);

if (typeof window !== 'undefined' && !isTestEnv) {
  Sentry.init({
    dsn: SENTRY_DSN,
    environment: import.meta.env.MODE || (isDev ? 'development' : 'production'),
    release: 'odin-trading-system@1.0.0',
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.replayIntegration({
        maskAllText: true,
        blockAllMedia: true,
      }),
      Sentry.feedbackIntegration({
        colorScheme: 'dark',
        autoInject: true,
      }),
      Sentry.browserProfilingIntegration(),
      Sentry.consoleLoggingIntegration({
        levels: ['warn', 'error'],
      }),
    ],
    // Tracing: 100% in development, 10% in production
    tracesSampleRate: isDev ? 1.0 : 0.1,
    tracePropagationTargets: [/^\//],
    // Session Replay: 10% baseline, 100% of sessions with an error
    replaysSessionSampleRate: 0.1,
    replaysOnErrorSampleRate: 1.0,
    // Browser Profiling (Chromium JS Self-Profiling API)
    profileSessionSampleRate: isDev ? 1.0 : 0.1,
    // Explicit privacy defaults: keep PII, cookies, headers, bodies, and AI prompts off
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
    },
    initialScope: {
      tags: { service: 'odin-web' },
    },
  });
}
