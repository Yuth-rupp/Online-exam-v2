type LogLevel = 'info' | 'warn' | 'error';

const REDACTED_KEYS = new Set([
  'password',
  'newPassword',
  'currentPassword',
  'temporaryPassword',
  'passwordHash',
  'token',
  'access_token',
  'refreshToken',
  'ticket',
  'authorization',
  'cookie',
  'apiKey',
  'GEMINI_API_KEY',
  'answers',
  'draftAnswers',
  'otp',
  'code',
  'tempCode',
  'previewCode',
  'devOtp',
  'csvData',
  'imageUrl',
]);

function scrubString(value: string): string {
  // Never let query-string tokens or Bearer headers slip into structured logs
  return value
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/([?&](?:token|access_token|ticket)=)[^&\s]+/gi, '$1[REDACTED]');
}

function scrubValue(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) return value;
  if (typeof value === 'string') return scrubString(value);
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => scrubValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (REDACTED_KEYS.has(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = scrubValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export function log(level: LogLevel, event: string, meta?: Record<string, unknown>): void {
  if (process.env.NODE_ENV === 'test') return;
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(meta ? (scrubValue(meta) as Record<string, unknown>) : {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  info: (event: string, meta?: Record<string, unknown>) => log('info', event, meta),
  warn: (event: string, meta?: Record<string, unknown>) => log('warn', event, meta),
  error: (event: string, meta?: Record<string, unknown>) => log('error', event, meta),
};
