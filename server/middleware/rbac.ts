import type { NextFunction, Response } from 'express';
import type { UserRole } from '../types.ts';
import type { AuthedRequest } from './auth.ts';
import { sendError } from './errors.ts';

export function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication required.');
      return;
    }
    if (!roles.includes(req.user.role)) {
      sendError(res, 403, 'FORBIDDEN', 'You do not have permission to perform this action.');
      return;
    }
    next();
  };
}
