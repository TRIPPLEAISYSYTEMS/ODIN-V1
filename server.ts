import express, { Request, Response } from 'express';
import compression from 'compression';
import { createServer as createViteServer } from 'vite';
import * as Sentry from '@sentry/node';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import fs from 'fs';
import { createApp } from './src/lib/server/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

if (fs.existsSync(path.resolve(__dirname, '.env.local'))) {
  dotenv.config({ path: path.resolve(__dirname, '.env.local') });
}
dotenv.config();

const isProd = process.env.NODE_ENV === 'production';
const PORT = isProd ? Number(process.env.PORT) || 3000 : 3000;
const app = createApp({ isViteDev: !isProd, allowMissingVaultConfig: true });

app.use(compression());

app.get(['/readyz', '/api/readyz'], (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    status: 'ready',
    uptimeSec: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

function setStaticCacheHeaders(res: Response, filePath: string): void {
  const normalized = filePath.replace(/\\/g, '/');
  const baseName = path.basename(normalized);
  if (
    baseName === 'index.html' ||
    baseName === '404.html' ||
    baseName === 'sw.js' ||
    baseName === 'sw-widgets.js' ||
    baseName === 'registerSW.js' ||
    baseName === 'manifest.webmanifest'
  ) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    return;
  }
  if (normalized.includes('/assets/') && !normalized.includes('/assets/aistudio/')) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=3600');
}

async function startServer() {
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: setStaticCacheHeaders,
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[ODIN] Server running on http://0.0.0.0:${PORT} (dev: ${!isProd})`);
  });

  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 60_000;

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[ODIN] Received ${signal}; starting graceful shutdown...`);

    const alertLoop = app.locals.backgroundAlertLoop;
    if (alertLoop && typeof alertLoop.stop === 'function') {
      alertLoop.stop();
    }

    const forceExitTimer = setTimeout(() => {
      console.error('[ODIN] Graceful shutdown timed out; forcing exit.');
      process.exit(1);
    }, 10_000);
    forceExitTimer.unref();

    server.close(async () => {
      try {
        await Sentry.flush(3000);
      } catch (err) {
        console.warn('[ODIN] Sentry flush failed during shutdown:', err);
      }
      clearTimeout(forceExitTimer);
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('unhandledRejection', (reason) => {
    console.error('[ODIN] Unhandled promise rejection:', reason);
    Sentry.captureException(reason instanceof Error ? reason : new Error(String(reason)));
  });
  process.on('uncaughtException', (err) => {
    console.error('[ODIN] Uncaught exception:', err);
    Sentry.captureException(err);
    void shutdown('uncaughtException');
  });
}

startServer();
