import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { sentryVitePlugin } from '@sentry/bundler-plugins/vite';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

function readPackageVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    return typeof pkg?.version === 'string' && pkg.version.trim() ? pkg.version.trim() : '1.0.1';
  } catch {
    return '1.0.1';
  }
}

function resolvePublicBasePath(): string {
  const raw = (process.env.PUBLIC_BASE_PATH || '/').trim();
  if (!raw || raw === '/') return '/';
  const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export default defineConfig(({ command, mode }) => {
  const base = resolvePublicBasePath();
  const appVersion = readPackageVersion();
  const isVitest = Boolean(process.env.VITEST);
  const env = loadEnv(mode, rootDir, '');
  const sentryAuthToken = (env.SENTRY_AUTH_TOKEN || process.env.SENTRY_AUTH_TOKEN || '').trim();

  const staticSupabaseUrl = (
    env.SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');

  const staticSupabaseAnonKey = (
    env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();

  const hasStaticSupabase =
    command === 'build' &&
    !isVitest &&
    Boolean(staticSupabaseUrl && staticSupabaseAnonKey) &&
    staticSupabaseUrl.startsWith('https://') &&
    !staticSupabaseUrl.includes('your-project') &&
    !staticSupabaseAnonKey.includes('your-anon-key');

  return {
    base,
    define: {
      __ODIN_APP_VERSION__: JSON.stringify(appVersion),
      ...(hasStaticSupabase
        ? {
            __ODIN_STATIC_PUBLIC_CONFIG__: JSON.stringify({
              supabaseUrl: staticSupabaseUrl,
              supabaseAnonKey: staticSupabaseAnonKey,
              cloudAuthEnabled: true,
            }),
          }
        : {}),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'odin-sigil.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'auth-callback.html',
          'auth-callback.js',
          'sw-widgets.js',
          'widgets/odin-card-template.json',
        ],
        manifest: {
          id: base,
          name: 'ODIN Trading System',
          short_name: 'ODIN',
          description:
            'Quantitative trading terminal, active trade tracker, and rule-based execution journal.',
          theme_color: '#0b0f17',
          background_color: '#0b0f17',
          display: 'standalone',
          orientation: 'any',
          start_url: base,
          scope: base,
          icons: [
            {
              src: `${base}pwa-192x192.png`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${base}pwa-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${base}pwa-maskable-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          shortcuts: [
            {
              name: 'ODIN Live Widget',
              short_name: 'Live Widget',
              description: 'Open compact live desk telemetry widget',
              url: `${base}?mode=widget`,
              icons: [{ src: `${base}pwa-192x192.png`, sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'Quick Log Trade',
              short_name: 'Log Setup',
              description: 'Open the ODIN setup checklist and trade logger',
              url: `${base}?action=new-trade`,
              icons: [{ src: `${base}pwa-192x192.png`, sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'Open Charts',
              short_name: 'Charts',
              description: 'Launch live charts and Lightweight Candlesticks',
              url: `${base}?tab=charts`,
              icons: [{ src: `${base}pwa-192x192.png`, sizes: '192x192', type: 'image/png' }],
            },
          ],
          widgets: [
            {
              name: 'ODIN Live Desk',
              short_name: 'ODIN Desk',
              description:
                'Live trading account equity, prop cushion, active kill zone, open setups, and price alerts.',
              tag: 'odin-live-desk',
              ms_ac_template: `${base}widgets/odin-card-template.json`,
              data: `${base}api/widget/snapshot`,
              type: 'application/json',
              update: 300,
              auth: false,
              multiple: false,
              icons: [{ src: `${base}pwa-192x192.png`, sizes: '192x192', type: 'image/png' }],
            },
          ],
        } as any,
        workbox: {
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          importScripts: [`${base}sw-widgets.js`],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,json}'],
          globIgnores: ['**/assets/aistudio/**'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallbackDenylist: [/\/api\//, /\/auth-callback\.html/],
          runtimeCaching: [
            {
              urlPattern: /^\/api\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
      ...(command === 'build' && !isVitest && sentryAuthToken
        ? [
            sentryVitePlugin({
              org: 'trippleaisystems',
              project: 'odin',
              authToken: sentryAuthToken,
            }),
          ]
        : []),
    ],
    resolve: {
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
