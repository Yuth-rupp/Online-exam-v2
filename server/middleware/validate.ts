import type { NextFunction, Request, Response } from 'express';
import type { ZodSchema } from 'zod';
import { sendError } from './errors.ts';

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const issues = parsed.error.issues.map((issue) => ({
        path: issue.path.join('.') || 'body',
        message: issue.message,
      }));
      sendError(res, 400, 'VALIDATION_ERROR', issues[0]?.message || 'Invalid request payload.', issues);
      return;
    }
    req.body = parsed.data;
    next();
  };
}
