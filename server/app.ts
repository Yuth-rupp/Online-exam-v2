import express from 'express';
import { isGeminiConfigured } from './config.ts';
import { logger } from './logger.ts';
import { apiNotFoundHandler, errorHandler, sendError } from './middleware/errors.ts';
import { securityHeaders } from './middleware/security.ts';
import { getConnectedClientCount } from './realtime.ts';
import { adminRouter } from './routes/admin.ts';
import { authRouter } from './routes/auth.ts';
import { meRouter } from './routes/me.ts';
import { realtimeRouter } from './routes/realtime.ts';
import { studentRouter } from './routes/student.ts';
import { superAdminRouter } from './routes/superadmin.ts';
import { teacherRouter } from './routes/teacher.ts';
import { getRepository, getState } from './store.ts';

export function createExpressApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(securityHeaders);

  // Never allow bearer tokens in URL query strings on any API route (prevents log/history leakage)
  app.use('/api', (req, res, next) => {
    if (
      (typeof req.query.token === 'string' && req.query.token.length > 0) ||
      (typeof req.query.access_token === 'string' && req.query.access_token.length > 0)
    ) {
      sendError(
        res,
        400,
        'QUERY_TOKEN_FORBIDDEN',
        'Passing bearer tokens in URLs is disabled. Use the Authorization header or POST /api/realtime/ticket for SSE.'
      );
      return;
    }
    next();
  });

  // Tight request body caps: allow up to 3mb only for question media and user avatar uploads, 1mb everywhere else
  app.use('/api/questions', express.json({ limit: '3mb' }));
  app.use('/api/me/settings', express.json({ limit: '3mb' }));
  app.use(express.json({ limit: '1mb' }));

  // Structured request logging (never logs bodies, query strings, secrets, tokens, or answers)
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/')) {
      next();
      return;
    }
    const start = Date.now();
    res.on('finish', () => {
      if (req.path === '/api/events') return;
      logger.info('http_request', {
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Date.now() - start,
      });
    });
    next();
  });

  // Public Health Endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      platform: getState().globalSettings.platformName,
      connectedClients: getConnectedClientCount(),
      storageDriver: getRepository().driver,
      geminiConfigured: isGeminiConfigured(),
      serverNow: new Date().toISOString(),
    });
  });

  // Modular API Routers
  app.use('/api/auth', authRouter);
  app.use('/api', meRouter);
  app.use('/api', realtimeRouter);
  app.use('/api', studentRouter);
  app.use('/api', teacherRouter);
  app.use('/api', adminRouter);
  app.use('/api', superAdminRouter);

  // Unknown API routes return structured JSON 404
  app.use('/api', apiNotFoundHandler);
  app.use(errorHandler);

  return app;
}
