import type { NextFunction, Request, Response } from 'express';
import { sendError } from './errors.ts';

interface Bucket {
  timestamps: number[];
}

const buckets = new Map<string, Bucket>();

// Clean up stale rate limit entries every 5 minutes
setInterval(() => {
  const cutoff = Date.now() - 5 * 60_000;
  for (const [key, bucket] of buckets.entries()) {
    const filtered = bucket.timestamps.filter((t) => t > cutoff);
    if (filtered.length === 0) buckets.delete(key);
    else bucket.timestamps = filtered;
  }
}, 5 * 60_000).unref?.();

export interface RateLimitOptions {
  name: string;
  windowMs: number;
  max: number;
  keyGenerator?: (req: Request) => string;
}

export function createRateLimiter(options: RateLimitOptions) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const clientKey = options.keyGenerator ? options.keyGenerator(req) : req.ip || req.socket.remoteAddress || 'unknown';
    const bucketKey = `${options.name}:${clientKey}`;
    const cutoff = now - options.windowMs;

    const existing = buckets.get(bucketKey) || { timestamps: [] };
    existing.timestamps = existing.timestamps.filter((t) => t > cutoff);

    if (existing.timestamps.length >= options.max) {
      const oldest = existing.timestamps[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.setHeader('X-RateLimit-Limit', String(options.max));
      res.setHeader('X-RateLimit-Remaining', '0');
      sendError(
        res,
        429,
        'RATE_LIMITED',
        `Too many requests. Please wait ${retryAfterSec} second${retryAfterSec === 1 ? '' : 's'} and try again.`
      );
      return;
    }

    existing.timestamps.push(now);
    buckets.set(bucketKey, existing);
    res.setHeader('X-RateLimit-Limit', String(options.max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.max - existing.timestamps.length)));
    next();
  };
}

export function resetRateLimitsForTests(): void {
  buckets.clear();
}

export const loginLimiter = createRateLimiter({ name: 'login', windowMs: 60_000, max: 10 });
export const demoSwitchLimiter = createRateLimiter({ name: 'demo_switch', windowMs: 60_000, max: 12 });
export const demoSessionLimiter = createRateLimiter({
  name: 'demo_session_write',
  windowMs: 60_000,
  max: 60,
  keyGenerator: (req) => {
    const userId = (req as Request & { user?: { id?: string } }).user?.id || 'anon';
    return `${req.ip || req.socket.remoteAddress || 'unknown'}:${userId}`;
  },
});
export const registerLimiter = createRateLimiter({ name: 'register', windowMs: 60_000, max: 5 });
export const writeLimiter = createRateLimiter({
  name: 'write',
  windowMs: 60_000,
  max: 180,
  keyGenerator: (req) => {
    const userId = (req as Request & { user?: { id?: string } }).user?.id;
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    return userId ? `${ip}:${userId}` : ip;
  },
});
export const proctorLimiter = createRateLimiter({
  name: 'proctor_write',
  windowMs: 60_000,
  max: 600,
  keyGenerator: (req) => {
    const userId = (req as Request & { user?: { id?: string } }).user?.id;
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    return userId ? `${ip}:${userId}` : ip;
  },
});
export const aiLimiter = createRateLimiter({ name: 'ai', windowMs: 60_000, max: 20 });
