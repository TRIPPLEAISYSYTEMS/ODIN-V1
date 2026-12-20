import * as Sentry from '@sentry/node';
import { nodeProfilingIntegration } from '@sentry/profiling-node';

const SENTRY_DSN =
  'https://b35720497e187eefccb6580eff00aa91@o4512635055964160.ingest.de.sentry.io/4512635144699984';

const isProd = process.env.NODE_ENV === 'production';
const isTestEnv = Boolean(process.env.VITEST);

if (!isTestEnv) {
  Sentry.init({
    dsn: SENTRY_DSN,
    environment: process.env.NODE_ENV || 'development',
    release: 'odin-trading-system@1.0.0',
    integrations: [
      nodeProfilingIntegration(),
      Sentry.googleGenAIIntegration({
        recordInputs: false,
        recordOutputs: false,
      }),
      Sentry.consoleLoggingIntegration({
        levels: ['warn', 'error'],
      }),
    ],
    // Tracing: 100% in development, 10% in production
    tracesSampleRate: isProd ? 0.1 : 1.0,
    // Node CPU profiling (V8)
    profileSessionSampleRate: isProd ? 0.1 : 1.0,
    profileLifecycle: 'trace',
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
      tags: { service: 'odin-api' },
    },
  });
}
