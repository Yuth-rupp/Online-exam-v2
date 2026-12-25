import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createExpressApp } from './server/app.ts';
import { getAppUrl, getPort, isDemoModeEnabled, isGeminiConfigured } from './server/config.ts';
import { logger } from './server/logger.ts';
import { errorHandler } from './server/middleware/errors.ts';
import { broadcastEvent, clearAllPresence } from './server/realtime.ts';
import { getInstitutionIdForSession } from './server/services/access.ts';
import { startDailyBackupScheduler } from './server/services/backupScheduler.ts';
import { finalizeExpiredSessions } from './server/services/examEngine.ts';
import { emitAudit } from './server/services/events.ts';
import { getRepository, getState, startDemoAutoResetScheduler } from './server/store.ts';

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
      broadcastEvent('STATE_INVALIDATED', { scope: 'demo_reset' }, { broadcastAllAuthenticated: true });
    });
  }

  // Periodic server-side sweep to finalize abandoned expired exam sessions (including immediately on boot)
  const runExpiredSweep = () => {
    const finalized = finalizeExpiredSessions();
    if (finalized.length === 0) return;
    const state = getState();
    for (const { session, submission } of finalized) {
      const exam = state.exams.find((e) => e.id === session.examId);
      const instId = getInstitutionIdForSession(state, session);
      broadcastEvent(
        'EXAM_STREAM_EVENT',
        { eventType: 'submitted', sessionId: session.id, session, submission },
        {
          targetUserId: session.studentId,
          targetExamOwnerId: exam?.teacherId ?? null,
          targetRoles: ['admin', 'super_admin'],
          targetInstitutionId: instId || null,
          targetDepartmentId: exam?.departmentId || null,
        }
      );
      emitAudit(
        null,
        'SESSION_EXPIRED_AUTO_SUBMITTED',
        'ExamSession',
        session.id,
        `Automatically submitted expired exam session (${submission.receiptCode}).`,
        { examId: session.examId, receiptCode: submission.receiptCode },
        'system',
        { institutionId: instId || null, departmentId: exam?.departmentId || null }
      );
    }
  };
  runExpiredSweep();
  const sweepTimer = setInterval(runExpiredSweep, 30_000);
  sweepTimer.unref();

  // Automatic daily SQLite backup snapshot with retention pruning
  startDailyBackupScheduler();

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
