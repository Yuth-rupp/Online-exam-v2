import type { NextFunction, Request, Response } from 'express';
import { getState, getUserFromToken } from '../store.ts';
import type { UserRecord } from '../types.ts';
import { sendError } from './errors.ts';
import { demoSessionLimiter } from './rateLimit.ts';

export interface AuthedRequest extends Request {
  user?: UserRecord;
  token?: string;
}

/**
 * Endpoints an authenticated user is still allowed to call while
 * `mustChangePassword` is true (so they can load the modal, rotate credentials,
 * or sign out cleanly).
 */
const ALLOWED_PENDING_PASSWORD_CHANGE = new Set([
  'POST /api/auth/change-password',
  'POST /api/auth/logout',
  'POST /api/auth/logout-all',
  'POST /api/auth/refresh',
  'GET /api/state',
  'POST /api/realtime/ticket',
]);

function isAllowedPendingPasswordChange(req: Request): boolean {
  const cleanPath = req.originalUrl.split('?')[0].replace(/\/+$/, '');
  return ALLOWED_PENDING_PASSWORD_CHANGE.has(`${req.method.toUpperCase()} ${cleanPath}`);
}

/**
 * Extracts bearer token STRICTLY from the Authorization header.
 * Never accepts tokens from URL query parameters to prevent log/history leakage.
 */
export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    return token.length > 0 ? token : null;
  }
  return null;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const user = getUserFromToken(token);
  if (!user) {
    sendError(res, 401, 'UNAUTHORIZED', 'Authentication required or session expired.');
    return;
  }
  if (user.mustChangePassword && !isAllowedPendingPasswordChange(req)) {
    sendError(
      res,
      403,
      'PASSWORD_CHANGE_REQUIRED',
      'You must change your temporary password before continuing.'
    );
    return;
  }
  req.user = user;
  req.token = token ?? undefined;

  const method = req.method.toUpperCase();
  const isLogout = req.originalUrl.split('?')[0].endsWith('/auth/logout');
  if (user.isDemoAccount && method !== 'GET' && method !== 'HEAD' && !isLogout) {
    demoSessionLimiter(req, res, next);
    return;
  }

  next();
}

/**
 * Blocks non-admin exam starts while globalSettings.maintenanceMode is active.
 * Administrators and Super Admins retain full access to manage the platform.
 */
export function rejectDuringMaintenance(req: AuthedRequest, res: Response, next: NextFunction): void {
  const state = getState();
  if (
    state.globalSettings.maintenanceMode &&
    req.user &&
    req.user.role !== 'super_admin' &&
    req.user.role !== 'admin'
  ) {
    sendError(
      res,
      503,
      'MAINTENANCE_MODE',
      'Platform is currently in scheduled maintenance mode. New exam sessions are temporarily paused.'
    );
    return;
  }
  next();
}
