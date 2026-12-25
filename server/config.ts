/**
 * Centralized runtime configuration with safe, non-throwing fallback defaults
 * so previews and local development run cleanly without manual secret setup.
 */

export const DEFAULT_PORT = 3000;
export const DEFAULT_DATABASE_PATH = '/tmp/examshield.sqlite';
export const DEFAULT_SEED_DEMO_PASSWORD = 'DemoPass@2026';

/** Access token lifetime: 2 hours (rotate via POST /api/auth/refresh). */
export const ACCESS_TOKEN_TTL_MS = 2 * 60 * 60 * 1000;
/** Absolute maximum session lifetime across refreshes: 7 days. */
export const SESSION_MAX_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Automatic demo data reset cadence when DEMO_MODE=true: 6 hours. */
export const DEMO_RESET_INTERVAL_MS = 6 * 60 * 60 * 1000;

export function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function isTestEnv(): boolean {
  return process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
}

/**
 * Opt-in portfolio demo mode. Defaults to `false` in EVERY environment
 * (including development) unless `DEMO_MODE=true` (or `1`) is explicitly set.
 */
export function isDemoModeEnabled(): boolean {
  const raw = process.env.DEMO_MODE?.trim().toLowerCase();
  return raw === 'true' || raw === '1';
}

/**
 * Auto-seeding only runs when `DEMO_MODE=true` and the database is empty.
 * When unset (default), every table starts at 0 rows on a fresh database.
 */
export function shouldAutoSeedDemo(): boolean {
  return isDemoModeEnabled();
}

export function getPort(): number {
  const raw = Number(process.env.PORT);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_PORT;
}

export function getDatabasePath(): string {
  const raw = process.env.DATABASE_PATH?.trim();
  return raw || DEFAULT_DATABASE_PATH;
}

export function getSeedDemoPassword(): string {
  const raw = process.env.SEED_DEMO_PASSWORD?.trim();
  return raw || DEFAULT_SEED_DEMO_PASSWORD;
}

export function getAppUrl(port = getPort()): string {
  const raw = process.env.APP_URL?.trim();
  return (raw || `http://127.0.0.1:${port}`).replace(/\/$/, '');
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

/**
 * Explicit CORS allowlist parsed from comma-separated ALLOWED_ORIGINS env var.
 * Wildcards (`*`) are ignored so credentials are never combined with `*`.
 */
export function getAllowedOrigins(): string[] {
  const raw = process.env.ALLOWED_ORIGINS?.trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim().replace(/\/$/, ''))
    .filter((entry) => {
      if (!entry || entry === '*') return false;
      try {
        const parsed = new URL(entry);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    });
}

/**
 * Gates frame-ancestors relaxation for the embedded AI Studio preview.
 * Defaults to `true` when NODE_ENV !== 'production', and `false` in production
 * unless explicitly set to `true` via ALLOW_AI_STUDIO_EMBED=true.
 */
export function isAiStudioEmbedAllowed(): boolean {
  const raw = process.env.ALLOW_AI_STUDIO_EMBED?.trim().toLowerCase();
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  return !isProduction();
}
