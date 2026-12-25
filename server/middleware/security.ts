import type { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { getAllowedOrigins, isAiStudioEmbedAllowed, isProduction } from '../config.ts';
import { sendError } from './errors.ts';

const ALLOWED_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const ALLOWED_IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const ALLOWED_CSV_EXT = new Set(['.csv']);
const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_CSV_BYTES = 512 * 1024; // 512 KB

function getRequestHost(req: Request): string {
  const forwarded = req.headers['x-forwarded-host'];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded || req.headers.host || '';
  return raw.split(',')[0].trim().toLowerCase();
}

function isSameOrigin(origin: string, req: Request): boolean {
  const reqHost = getRequestHost(req);
  if (!reqHost) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host.toLowerCase() === reqHost;
  } catch {
    return false;
  }
}

function isOriginAllowed(origin: string, req: Request): boolean {
  const normalized = origin.trim().replace(/\/$/, '');
  if (!normalized || normalized === 'null') return false;
  if (isSameOrigin(normalized, req)) return true;
  const allowlist = getAllowedOrigins();
  return allowlist.includes(normalized);
}

function buildContentSecurityPolicy(): string {
  const prod = isProduction();
  const allowAiStudioEmbed = isAiStudioEmbedAllowed();

  // Production enforces strict CSP with no unsafe-inline scripts and no unsafe-eval.
  // Non-production dev server allows Vite inline preamble and HMR WebSockets.
  const scriptSrc = prod ? "'self'" : "'self' 'unsafe-inline' 'unsafe-eval'";
  const connectSrc = prod ? "'self'" : "'self' ws: wss:";
  const frameAncestors = allowAiStudioEmbed
    ? "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com"
    : "frame-ancestors 'self'";

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    `connect-src ${connectSrc}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    frameAncestors,
  ].join('; ');
}

export function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  const prod = isProduction();
  const allowAiStudioEmbed = isAiStudioEmbedAllowed();

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');

  // Keep X-Frame-Options consistent with CSP frame-ancestors
  if (allowAiStudioEmbed) {
    res.removeHeader('X-Frame-Options');
  } else {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  }

  // Enforce HTTPS in production deployments
  if (prod) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  res.setHeader('Content-Security-Policy', buildContentSecurityPolicy());

  // Strict CORS: never reflect arbitrary origins and never combine `*` with credentials.
  // Same-origin and non-browser (no Origin header) requests do not receive CORS headers.
  const originHeader = req.headers.origin;
  const origin = typeof originHeader === 'string' ? originHeader.trim() : '';

  if (origin) {
    res.append('Vary', 'Origin');
    const sameOrigin = isSameOrigin(origin, req);
    const allowed = !sameOrigin && isOriginAllowed(origin, req);

    if (allowed) {
      res.setHeader('Access-Control-Allow-Origin', origin.replace(/\/$/, ''));
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Last-Event-ID');
      res.setHeader('Access-Control-Max-Age', '600');
    } else if (!sameOrigin && req.method === 'OPTIONS') {
      sendError(res, 403, 'CORS_ORIGIN_DENIED', 'Origin is not allowed by CORS policy.');
      return;
    }
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
}

function hasValidImageMagicBytes(mime: string, buffer: Buffer): boolean {
  if (buffer.length < 12) return false;
  switch (mime) {
    case 'image/png':
      return (
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47
      );
    case 'image/jpeg':
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'image/gif':
      return (
        buffer[0] === 0x47 &&
        buffer[1] === 0x49 &&
        buffer[2] === 0x46 &&
        buffer[3] === 0x38
      );
    case 'image/webp':
      return (
        buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP'
      );
    default:
      return false;
  }
}

export function sanitizeImageUrl(input?: unknown): string | undefined {
  if (typeof input !== 'string' || !input.trim()) return undefined;
  const val = input.trim();
  if (val === 'ml_pipeline') return val;
  if (val.startsWith('data:')) {
    const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(val);
    if (!match) return undefined;
    const mime = match[1].toLowerCase();
    if (!ALLOWED_IMAGE_MIME.has(mime)) return undefined;
    const approxBytes = Math.floor((match[2].length * 3) / 4);
    if (approxBytes > MAX_IMAGE_BYTES) return undefined;
    const decoded = Buffer.from(match[2], 'base64');
    if (decoded.length > MAX_IMAGE_BYTES) return undefined;
    if (!hasValidImageMagicBytes(mime, decoded)) return undefined;
    return val;
  }
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:') return val;
    if (parsed.protocol === 'http:' && !isProduction()) return val;
  } catch {
    return undefined;
  }
  return undefined;
}

export function validateCsvAttachment(
  csvData?: unknown,
  filename?: unknown
): { ok: true; csvData?: string; csvFilename?: string } | { ok: false; message: string } {
  if (typeof csvData !== 'string' || !csvData.trim()) {
    return { ok: true };
  }
  const bytes = Buffer.byteLength(csvData, 'utf8');
  if (bytes > MAX_CSV_BYTES) {
    return { ok: false, message: 'CSV dataset exceeds the 512 KB maximum size.' };
  }
  const safeOrig = typeof filename === 'string' && filename.trim() ? path.basename(filename.trim()) : 'dataset.csv';
  const ext = path.extname(safeOrig).toLowerCase();
  if (ext && !ALLOWED_CSV_EXT.has(ext)) {
    return { ok: false, message: 'Only .csv dataset attachments are permitted.' };
  }
  return { ok: true, csvData: csvData.trim(), csvFilename: safeOrig.replace(/[^a-zA-Z0-9._-]/g, '_') };
}

export function generateSafeUploadFilename(originalName: string, kind: 'image' | 'csv'): { filename: string } | { error: string } {
  const base = path.basename(originalName || '');
  const ext = path.extname(base).toLowerCase();
  if (kind === 'image') {
    if (!ALLOWED_IMAGE_EXT.has(ext)) {
      return { error: 'Only PNG, JPG, WEBP, or GIF images are allowed.' };
    }
  } else {
    if (!ALLOWED_CSV_EXT.has(ext)) {
      return { error: 'Only .csv files are allowed.' };
    }
  }
  return { filename: `${kind}-${crypto.randomUUID()}${ext}` };
}
