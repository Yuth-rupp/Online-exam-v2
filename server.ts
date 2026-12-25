import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createExpressApp } from './server/app.ts';
import { getAppUrl, getPort, isDemoModeEnabled, isGeminiConfigured } from './server/config.ts';
import { logger } from './server/logger.ts';
import { errorHandler } from './server/middleware/errors.ts';
import { broadcastEvent, clearAllPresence } from './server/realtime.ts';
import { getRepository, startDemoAutoResetScheduler } from './server/store.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = getPort();
const HOST = '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production';

function resolveDistDir(): string {
  const fromParent = path.resolve(__dirname, '../dist');
  if (fs.existsSync(path.join(fromParent, 'index.html'))) return fromParent;
  return path.resolve(process.cwd(), 'dist');
}

async function startServer() {
  const app = createExpressApp();

  if (isDemoModeEnabled()) {
    startDemoAutoResetScheduler(() => {
      clearAllPresence();
      broadcastEvent('STATE_INVALIDATED', { scope: 'demo_reset' });
    });
  }

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        host: HOST,
        allowedHosts: true,
        cors: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = resolveDistDir();
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.use(errorHandler);

  app.listen(PORT, HOST, () => {
    const appUrl = getAppUrl(PORT);
    logger.info('server_started', {
      host: HOST,
      port: PORT,
      appUrl,
      storageDriver: getRepository().driver,
      geminiConfigured: isGeminiConfigured(),
      demoModeEnabled: isDemoModeEnabled(),
      env: isProd ? 'production' : 'development',
    });
    console.log(`[ExamShield Pro] Server running at http://${HOST}:${PORT} (APP_URL=${appUrl})`);
  });
}

startServer().catch((err) => {
  logger.error('server_boot_failed', { message: err instanceof Error ? err.message : 'unknown' });
  process.exit(1);
});
