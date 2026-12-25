import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthedRequest } from '../middleware/auth.ts';
import { sendError } from '../middleware/errors.ts';
import { validateBody } from '../middleware/validate.ts';
import {
  addSseClient,
  getPresenceSnapshot,
  removeSseClient,
  updatePresence,
} from '../realtime.ts';
import { consumeStreamTicket, getState, issueStreamTicket, stripPassword } from '../store.ts';
import { buildPublicState } from '../services/events.ts';

export const realtimeRouter = Router();

// Authenticated state snapshot
realtimeRouter.get('/state', requireAuth, (req: AuthedRequest, res) => {
  res.json({
    user: stripPassword(req.user!),
    ...buildPublicState(req.user!),
  });
});

// Issues a short-lived (60s), single-use SSE stream ticket so bearer tokens NEVER appear in URLs
realtimeRouter.post('/realtime/ticket', requireAuth, (req: AuthedRequest, res) => {
  const result = issueStreamTicket(req.user!);
  res.json(result);
});

// Lightweight heartbeat ping/pong for real-time connection health & clock offset sync
realtimeRouter.post('/realtime/ping', requireAuth, (_req: AuthedRequest, res) => {
  res.json({ ok: true, serverNow: new Date().toISOString() });
});

// SSE Event Stream using single-use ticket + Last-Event-ID replay
realtimeRouter.get('/events', (req, res) => {
  // Explicitly reject bearer tokens in query string to prevent accidental leaks
  if (typeof req.query.token === 'string' && req.query.token.length > 0) {
    sendError(
      res,
      400,
      'QUERY_TOKEN_FORBIDDEN',
      'Passing bearer tokens in URLs is disabled. Request a single-use ticket via POST /api/realtime/ticket.'
    );
    return;
  }

  const ticket = typeof req.query.ticket === 'string' ? req.query.ticket : null;
  const grant = consumeStreamTicket(ticket);
  if (!grant) {
    sendError(res, 401, 'INVALID_STREAM_TICKET', 'Stream ticket is missing, expired, or already used.');
    return;
  }

  const user = getState().users.find((u) => u.id === grant.userId);
  if (!user || user.status === 'suspended') {
    sendError(res, 401, 'UNAUTHORIZED', 'Account no longer exists or is suspended.');
    return;
  }

  const lastEventId =
    (typeof req.headers['last-event-id'] === 'string' ? req.headers['last-event-id'] : null) ||
    (typeof req.query.lastEventId === 'string' ? req.query.lastEventId : null);

  const clientId = addSseClient(res, user, lastEventId);
  req.on('close', () => {
    removeSseClient(clientId);
  });
});

// Live Presence snapshot & heartbeat ping (strictly scoped to caller's role & ownership)
realtimeRouter.get('/presence', requireAuth, (req: AuthedRequest, res) => {
  res.json({ presence: getPresenceSnapshot(req.user!), serverNow: new Date().toISOString() });
});

const presenceSchema = z.object({
  status: z.enum(['online', 'in_exam', 'idle']),
  sessionId: z.string().nullable().optional(),
  examId: z.string().nullable().optional(),
});

realtimeRouter.post('/presence/ping', requireAuth, validateBody(presenceSchema), (req: AuthedRequest, res) => {
  const { status, sessionId = null, examId = null } = req.body;
  const entry = updatePresence(req.user!, status, sessionId, examId);
  res.json({ presence: entry, serverNow: new Date().toISOString() });
});
