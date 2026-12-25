/**
 * Progressive login lockout tracked independently per account (normalized email)
 * and per client IP address. Prevents credential stuffing and brute-force attacks
 * while recovering automatically after the backoff window expires.
 */

interface LockoutRecord {
  failures: number;
  lastFailureAt: number;
  lockedUntil: number;
}

const FAILURE_TTL_MS = 60 * 60 * 1000; // Reset idle failure counters after 1 hour
const LOCKOUT_THRESHOLD = 5;

const accountLockouts = new Map<string, LockoutRecord>();
const ipLockouts = new Map<string, LockoutRecord>();

/**
 * Progressive backoff duration by consecutive failure count:
 *  5 -> 1 min, 6 -> 5 min, 7 -> 15 min, 8+ -> 60 min
 */
function computeLockDurationMs(failures: number): number {
  if (failures < LOCKOUT_THRESHOLD) return 0;
  if (failures === 5) return 60_000;
  if (failures === 6) return 5 * 60_000;
  if (failures === 7) return 15 * 60_000;
  return 60 * 60_000;
}

function checkBucket(
  store: Map<string, LockoutRecord>,
  key: string,
  now: number
): { locked: false } | { locked: true; retryAfterSeconds: number } {
  const rec = store.get(key);
  if (!rec) return { locked: false };
  if (rec.lockedUntil > now) {
    return {
      locked: true,
      retryAfterSeconds: Math.max(1, Math.ceil((rec.lockedUntil - now) / 1000)),
    };
  }
  if (now - rec.lastFailureAt > FAILURE_TTL_MS) {
    store.delete(key);
  }
  return { locked: false };
}

function recordFailureInBucket(
  store: Map<string, LockoutRecord>,
  key: string,
  now: number,
  thresholdMultiplier = 1
): number {
  const existing = store.get(key);
  const rec: LockoutRecord =
    existing && now - existing.lastFailureAt <= FAILURE_TTL_MS
      ? existing
      : { failures: 0, lastFailureAt: now, lockedUntil: 0 };

  rec.failures += 1;
  rec.lastFailureAt = now;

  // IP threshold is slightly higher (e.g. shared campus NAT) while still enforcing progressive lockout
  const effectiveFailures =
    thresholdMultiplier === 1 ? rec.failures : Math.floor(rec.failures / thresholdMultiplier) + (rec.failures >= LOCKOUT_THRESHOLD * thresholdMultiplier ? 4 : 0);
  const lockMs =
    thresholdMultiplier === 1
      ? computeLockDurationMs(rec.failures)
      : rec.failures >= LOCKOUT_THRESHOLD * thresholdMultiplier
        ? computeLockDurationMs(Math.min(8, effectiveFailures))
        : 0;

  if (lockMs > 0) {
    rec.lockedUntil = now + lockMs;
  }
  store.set(key, rec);
  return lockMs;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function normalizeIp(ip?: string): string {
  return (ip || 'unknown').trim() || 'unknown';
}

export function checkLoginLockout(
  email: string,
  ip?: string,
  now = Date.now()
): { locked: false } | { locked: true; retryAfterSeconds: number; scope: 'account' | 'ip' } {
  const acct = checkBucket(accountLockouts, normalizeEmail(email), now);
  if (acct.locked) {
    return { locked: true, retryAfterSeconds: acct.retryAfterSeconds, scope: 'account' };
  }
  const ipCheck = checkBucket(ipLockouts, normalizeIp(ip), now);
  if (ipCheck.locked) {
    return { locked: true, retryAfterSeconds: ipCheck.retryAfterSeconds, scope: 'ip' };
  }
  return { locked: false };
}

export function recordLoginFailure(email: string, ip?: string, now = Date.now()): {
  accountLockMs: number;
  ipLockMs: number;
} {
  const accountLockMs = recordFailureInBucket(accountLockouts, normalizeEmail(email), now, 1);
  // Allow 2x threshold per IP before locking to tolerate shared campus/office NATs while stopping stuffing
  const ipLockMs = recordFailureInBucket(ipLockouts, normalizeIp(ip), now, 2);
  return { accountLockMs, ipLockMs };
}

export function clearLoginFailures(email: string, ip?: string): void {
  accountLockouts.delete(normalizeEmail(email));
  const ipKey = normalizeIp(ip);
  const ipRec = ipLockouts.get(ipKey);
  if (ipRec) {
    if (ipRec.failures <= 1) {
      ipLockouts.delete(ipKey);
    } else {
      ipRec.failures -= 1;
    }
  }
}

export function resetLockoutsForTests(): void {
  accountLockouts.clear();
  ipLockouts.clear();
}

// Periodically prune stale lockout entries
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of accountLockouts.entries()) {
    if (v.lockedUntil <= now && now - v.lastFailureAt > FAILURE_TTL_MS) {
      accountLockouts.delete(k);
    }
  }
  for (const [k, v] of ipLockouts.entries()) {
    if (v.lockedUntil <= now && now - v.lastFailureAt > FAILURE_TTL_MS) {
      ipLockouts.delete(k);
    }
  }
}, 10 * 60_000).unref?.();
