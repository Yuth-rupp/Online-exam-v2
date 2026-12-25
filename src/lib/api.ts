export class ApiError extends Error {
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

const RAW_BASE = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');

export function resolveApiUrl(url: string): string {
  if (!RAW_BASE || /^https?:\/\//i.test(url)) return url;
  return `${RAW_BASE}${url.startsWith('/') ? url : `/${url}`}`;
}

const BACKEND_UNAVAILABLE_MSG =
  'Backend server is not connected on this host. Please start the Express server or configure VITE_API_URL.';

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const targetUrl = resolveApiUrl(url);
  let res: Response;
  try {
    res = await fetch(targetUrl, { ...options, headers });
  } catch {
    throw new ApiError(0, 'BACKEND_UNAVAILABLE', BACKEND_UNAVAILABLE_MSG);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isApiPath = url.startsWith('/api/') || url === '/api';

  if (contentType.includes('text/html')) {
    throw new ApiError(res.status || 502, 'BACKEND_UNAVAILABLE', BACKEND_UNAVAILABLE_MSG);
  }

  let body: unknown = null;
  if (contentType.includes('application/json')) {
    body = await res.json().catch(() => null);
  } else {
    const rawText = await res.text().catch(() => '');
    if (isApiPath && (/^\s*<!doctype\s+html/i.test(rawText) || /^\s*<html/i.test(rawText))) {
      throw new ApiError(res.status || 502, 'BACKEND_UNAVAILABLE', BACKEND_UNAVAILABLE_MSG);
    }
    try {
      body = rawText ? JSON.parse(rawText) : null;
    } catch {
      body = null;
    }
  }

  if (!res.ok) {
    const parsed = body as { error?: { code?: string; message?: string; details?: unknown } | string } | null;
    if (parsed?.error && typeof parsed.error === 'object') {
      throw new ApiError(
        res.status,
        parsed.error.code || 'API_ERROR',
        parsed.error.message || 'Request failed.',
        parsed.error.details
      );
    }
    if (isApiPath && res.status === 404) {
      throw new ApiError(404, 'BACKEND_UNAVAILABLE', BACKEND_UNAVAILABLE_MSG);
    }
    const fallbackMessage =
      typeof parsed?.error === 'string' ? parsed.error : `Request failed (${res.status}).`;
    throw new ApiError(res.status, 'API_ERROR', fallbackMessage);
  }

  return body as T;
}
