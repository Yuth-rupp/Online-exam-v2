import type { NextFunction, Request, Response } from 'express';
import { logger } from '../logger.ts';

export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function sendError(res: Response, status: number, code: string, message: string, details?: unknown): Response {
  const errorBody: { code: string; message: string; details?: unknown } = { code, message };
  if (details !== undefined) {
    errorBody.details = details;
  }
  return res.status(status).json({ error: errorBody });
}

export function apiNotFoundHandler(req: Request, res: Response): void {
  sendError(res, 404, 'NOT_FOUND', `API endpoint not found: ${req.method} ${req.path}`);
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    sendError(res, err.status, err.code, err.message, err.details);
    return;
  }

  if (err && typeof err === 'object') {
    const parserErr = err as { type?: unknown; status?: unknown; statusCode?: unknown };
    if (parserErr.type === 'entity.too.large' || parserErr.status === 413 || parserErr.statusCode === 413) {
      sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request payload exceeds the maximum allowed size.');
      return;
    }
  }

  if (err instanceof SyntaxError && 'body' in (err as unknown as Record<string, unknown>)) {
    sendError(res, 400, 'INVALID_JSON', 'Malformed JSON request payload.');
    return;
  }

  const message = err instanceof Error ? err.message : 'Unexpected internal error';
  logger.error('unhandled_error', { method: req.method, path: req.path, message });
  sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected error occurred. Please try again.');
}
