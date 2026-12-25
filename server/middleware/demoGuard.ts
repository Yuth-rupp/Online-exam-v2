import type { NextFunction, Response } from 'express';
import { isDemoModeEnabled } from '../config.ts';
import type { UserRecord } from '../types.ts';
import type { AuthedRequest } from './auth.ts';
import { sendError } from './errors.ts';

/**
 * Demo accounts and demo-mode instances are strictly forbidden from sending
 * real outbound emails (OTP, password recovery, or alert notifications).
 */
export function canSendRealEmail(actor?: Pick<UserRecord, 'isDemoAccount'> | null): boolean {
  if (isDemoModeEnabled()) return false;
  if (actor?.isDemoAccount) return false;
  return true;
}

/**
 * Blocks destructive Super Admin operations when the signed-in caller is a
 * demo account so public visitors cannot break shared demo instances.
 */
export function blockDemoDestructive(actionLabel: string) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (req.user?.isDemoAccount) {
      sendError(
        res,
        403,
        'DEMO_ACTION_DISABLED',
        `${actionLabel} is disabled for demo accounts.`
      );
      return;
    }
    next();
  };
}
