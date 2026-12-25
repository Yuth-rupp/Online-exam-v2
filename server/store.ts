import crypto from 'node:crypto';
import {
  ACCESS_TOKEN_TTL_MS,
  DEMO_RESET_INTERVAL_MS,
  getSeedDemoPassword,
  isDemoModeEnabled,
  SESSION_MAX_TTL_MS,
  shouldAutoSeedDemo,
} from './config.ts';
import { createEmptyState } from './emptyState.ts';
import { logger } from './logger.ts';
import { isEphemeralLocation, SqliteStateRepository } from './repository.ts';
import { createSeedState } from './seedData.ts';
import { stripSensitiveUserFields } from './services/access.ts';
import { constantTimeStringEqual } from './services/totp.ts';
import type {
  AppState,
  AuditLog,
  AuthSessionEntry,
  BackupSnapshot,
  ExamSession,
  NotificationItem,
  RolePreferences,
  SafeUser,
  StateRepository,
  Submission,
  UserRecord,
  UserRole,
  UserSettings,
} from './types.ts';

const STREAM_TICKET_TTL_MS = 60 * 1000; // 60 seconds, single-use

let demoLastResetAt: string | null = null;
let demoNextResetAt: string | null = null;
let demoResetTimer: ReturnType<typeof setInterval> | null = null;

function markDemoResetTimestamps(nowMs = Date.now()): void {
  demoLastResetAt = new Date(nowMs).toISOString();
  demoNextResetAt = new Date(nowMs + DEMO_RESET_INTERVAL_MS).toISOString();
}

/**
 * Reuses the full portfolio seed dataset (institutions, departments, courses,
 * exams, questions, active sessions/attempts, submissions, tickets, audit logs,
 * backups, and demo accounts for all 4 roles) using SEED_DEMO_PASSWORD.
 * Demo accounts never require password rotation and never send real email.
 */
export function buildDemoSeedState(demoPassword = getSeedDemoPassword()): AppState {
  const seeded = createSeedState(demoPassword);
  for (const user of seeded.users) {
    user.isDemoAccount = true;
    user.mustChangePassword = false;
  }
  seeded.globalSettings.emailAlertsEnabled = false;
  return seeded;
}

let repository: StateRepository = new SqliteStateRepository();
if (isEphemeralLocation(repository.location)) {
  logger.warn('ephemeral_storage_warning', {
    location: repository.location,
    message: 'Database is using temporary/in-memory storage; data will not survive container replacement. Set DATABASE_PATH to a persistent volume in production.',
  });
}
let state: AppState = loadOrInit();

function loadOrInit(): AppState {
  let existing: AppState | null = null;
  try {
    existing = repository.load();
  } catch (err) {
    logger.warn('store_startup_recovery', {
      location: repository.location,
      message: err instanceof Error ? err.message : 'Unable to read existing database state; initializing empty state.',
    });
    existing = null;
  }
  if (existing && existing.users.length > 0) {
    if (existing.globalSettings.publicRegistrationEnabled === undefined) {
      existing.globalSettings.publicRegistrationEnabled = true;
    }
    if (!existing.policiesByInstitution) {
      existing.policiesByInstitution = {};
    }
    if (shouldAutoSeedDemo()) {
      markDemoResetTimestamps();
    }
    return existing;
  }
  if (shouldAutoSeedDemo()) {
    const demoState = buildDemoSeedState();
    repository.save(demoState);
    markDemoResetTimestamps();
    logger.info('demo_mode_auto_seeded', {
      users: demoState.users.length,
      exams: demoState.exams.length,
      sessions: demoState.sessions.length,
    });
    return demoState;
  }
  const fresh = existing ?? createEmptyState();
  repository.save(fresh);
  return fresh;
}

/**
 * Ensures demo data is seeded when DEMO_MODE=true and the database is empty.
 * Strictly a no-op when DEMO_MODE is unset or false.
 */
export function ensureDemoSeededIfEnabled(): boolean {
  if (!isDemoModeEnabled()) return false;
  if (state.users.length > 0) {
    if (!demoLastResetAt) markDemoResetTimestamps();
    return false;
  }
  const demoState = buildDemoSeedState();
  state = demoState;
  repository.save(demoState);
  markDemoResetTimestamps();
  logger.info('demo_mode_auto_seeded', {
    users: demoState.users.length,
    exams: demoState.exams.length,
    sessions: demoState.sessions.length,
  });
  return true;
}

/**
 * Resets SQLite state back to a clean DEMO_MODE seed snapshot and revokes all
 * prior bearer tokens and stream tickets.
 */
export function resetDemoData(): AppState {
  repository.clear?.();
  const demoState = buildDemoSeedState();
  state = demoState;
  repository.save(demoState);
  fallbackAuthTokens.clear();
  streamTickets.clear();
  pendingOtps.clear();
  markDemoResetTimestamps();
  return state;
}

export function getDemoResetSchedule(): {
  demoLastResetAt: string | null;
  demoNextResetAt: string | null;
  demoResetIntervalHours: number;
} {
  return {
    demoLastResetAt,
    demoNextResetAt,
    demoResetIntervalHours: DEMO_RESET_INTERVAL_MS / (60 * 60 * 1000),
  };
}

/**
 * Starts the 6-hour automatic demo data reset timer when DEMO_MODE=true.
 */
export function startDemoAutoResetScheduler(onAutoReset?: () => void): void {
  if (!isDemoModeEnabled()) return;
  ensureDemoSeededIfEnabled();
  if (demoResetTimer) {
    clearInterval(demoResetTimer);
  }
  demoResetTimer = setInterval(() => {
    if (!isDemoModeEnabled()) return;
    resetDemoData();
    logger.info('demo_data_auto_reset', {
      demoLastResetAt,
      demoNextResetAt,
    });
    onAutoReset?.();
  }, DEMO_RESET_INTERVAL_MS);
  demoResetTimer.unref?.();
}

export function stopDemoAutoResetScheduler(): void {
  if (demoResetTimer) {
    clearInterval(demoResetTimer);
    demoResetTimer = null;
  }
}

export function getRepository(): StateRepository {
  return repository;
}

export function useRepositoryForTests(nextRepo: StateRepository, initialState?: AppState): void {
  repository.close();
  repository = nextRepo;
  state = initialState ?? createEmptyState();
  repository.save(state);
  fallbackAuthTokens.clear();
  streamTickets.clear();
  pendingOtps.clear();
  demoLastResetAt = null;
  demoNextResetAt = null;
}

export function resetStateToEmpty(): AppState {
  repository.clear?.();
  state = createEmptyState();
  repository.save(state);
  fallbackAuthTokens.clear();
  streamTickets.clear();
  pendingOtps.clear();
  demoLastResetAt = null;
  demoNextResetAt = null;
  return state;
}

export function getState(): AppState {
  return state;
}

export function saveState(next: AppState = state): void {
  state = next;
  repository.save(next);
}

export function saveSessionHeartbeat(session: ExamSession): void {
  if (repository.saveSessionHeartbeat) repository.saveSessionHeartbeat(session);
  else repository.save(state);
}

export function saveSessionProgress(session: ExamSession): void {
  if (repository.saveSessionProgress) repository.saveSessionProgress(session);
  else repository.save(state);
}

export function saveSessionWithFlags(session: ExamSession): void {
  if (repository.saveSessionWithFlags) repository.saveSessionWithFlags(session);
  else repository.save(state);
}

export function saveSubmissionAtomic(
  submission: Submission,
  session: ExamSession | null,
  receiptCounter: number
): void {
  if (repository.saveSubmissionAtomic) repository.saveSubmissionAtomic(submission, session, receiptCounter);
  else repository.save(state);
}

export function saveBackupRecord(backup: BackupSnapshot): void {
  if (repository.saveBackupRow) repository.saveBackupRow(backup);
  else repository.save(state);
}

export function deleteBackupRecord(backupId: string): void {
  if (repository.deleteBackupRow) repository.deleteBackupRow(backupId);
  else repository.save(state);
}

export function restoreStateFromBackup(
  fileName: string,
  expectedChecksum?: string
): { ok: boolean; tablesRestored?: number; integrity?: string; actualChecksum?: string; reason?: string } {
  if (!repository.restoreFromBackupFile) {
    return { ok: false, reason: 'Repository does not support SQLite archive restore.' };
  }
  const result = repository.restoreFromBackupFile(fileName, expectedChecksum);
  if (!result.ok) return result;
  const reloaded = repository.load();
  if (reloaded) {
    state = reloaded;
  }
  return result;
}

export function getDefaultUserSettings(user: Pick<UserRecord, 'id' | 'role' | 'telegramUsername' | 'avatarUrl'>): UserSettings {
  const rolePreferences: RolePreferences =
    user.role === 'student'
      ? { examFontSize: 'normal', highContrastExamMode: false, reducedMotion: false }
      : user.role === 'teacher'
        ? { defaultExamDurationMinutes: 60, proctorAlertChime: true, aiRubricAutoSuggest: true }
        : { compactTables: false };

  return {
    userId: user.id,
    theme: 'light',
    notifyInApp: true,
    notifySound: true,
    telegramUsername: user.telegramUsername || '',
    avatarUrl: user.avatarUrl || null,
    rolePreferences,
    updatedAt: new Date().toISOString(),
  };
}

export function getUserSettings(user: Pick<UserRecord, 'id' | 'role' | 'telegramUsername' | 'avatarUrl'>): UserSettings {
  const saved = repository.getUserSettings?.(user.id);
  const defaults = getDefaultUserSettings(user);
  if (!saved) {
    return defaults;
  }
  return {
    ...defaults,
    ...saved,
    userId: user.id,
    rolePreferences: {
      ...defaults.rolePreferences,
      ...saved.rolePreferences,
    },
  };
}

export function updateUserSettings(
  user: UserRecord,
  patch: Partial<Omit<UserSettings, 'userId' | 'updatedAt'>>
): UserSettings {
  const current = getUserSettings(user);
  const next: UserSettings = {
    ...current,
    ...(patch.theme !== undefined ? { theme: patch.theme } : {}),
    ...(patch.notifyInApp !== undefined ? { notifyInApp: patch.notifyInApp } : {}),
    ...(patch.notifySound !== undefined ? { notifySound: patch.notifySound } : {}),
    ...(patch.telegramUsername !== undefined ? { telegramUsername: patch.telegramUsername } : {}),
    ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl } : {}),
    rolePreferences: {
      ...current.rolePreferences,
      ...(patch.rolePreferences || {}),
    },
    userId: user.id,
    updatedAt: new Date().toISOString(),
  };

  if (patch.telegramUsername !== undefined) {
    user.telegramUsername = patch.telegramUsername;
  }
  if (patch.avatarUrl !== undefined) {
    user.avatarUrl = patch.avatarUrl;
  }
  saveState();

  return repository.upsertUserSettings ? repository.upsertUserSettings(next) : next;
}

export function stripPassword(user: UserRecord): SafeUser {
  return stripSensitiveUserFields(user);
}

export function validatePasswordPolicy(password: string): { ok: true } | { ok: false; message: string } {
  if (password.length < 8) {
    return { ok: false, message: 'Password must be at least 8 characters long.' };
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return { ok: false, message: 'Password must include both letters and numbers.' };
  }
  return { ok: true };
}

export function nextInstitutionalId(role: UserRole): string {
  const year = 2026;
  const prefixes: Record<UserRole, string> = {
    student: 'STU',
    teacher: 'TCH',
    admin: 'ADM',
    super_admin: 'SUP',
  };
  state.idCounters[role] = (state.idCounters[role] || 0) + 1;
  saveState();
  return `${prefixes[role]}-${year}-${String(state.idCounters[role]).padStart(4, '0')}`;
}

export function appendAuditLog(entry: Omit<AuditLog, 'id' | 'createdAt'>): AuditLog {
  const log: AuditLog = {
    ...entry,
    id: `aud-${crypto.randomUUID().slice(0, 8)}`,
    createdAt: new Date().toISOString(),
  };
  state.auditLogs.unshift(log);
  if (state.auditLogs.length > 300) {
    state.auditLogs.length = 300;
  }
  if (repository.saveAuditLogRow) repository.saveAuditLogRow(log, 300);
  else saveState();
  return log;
}

export function appendNotification(entry: Omit<NotificationItem, 'id' | 'createdAt' | 'readByUserIds'>): NotificationItem {
  const notif: NotificationItem = {
    ...entry,
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    readByUserIds: [],
    createdAt: new Date().toISOString(),
  };
  state.notifications.unshift(notif);
  if (state.notifications.length > 150) {
    state.notifications.length = 150;
  }
  if (repository.saveNotificationRow) repository.saveNotificationRow(notif, 150);
  else saveState();
  return notif;
}

export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

// Expiring server-verified bearer tokens persisted as SHA-256 hashes in SQLite auth_sessions
const fallbackAuthTokens = new Map<string, AuthSessionEntry>();

function hashBearerToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function issueToken(userId: string, sessionStartedAt?: number): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashBearerToken(token);
  const now = Date.now();
  const started = sessionStartedAt ?? now;
  const maxAllowed = started + SESSION_MAX_TTL_MS;
  const expiresAt = Math.min(now + ACCESS_TOKEN_TTL_MS, maxAllowed);
  const entry: AuthSessionEntry = { tokenHash, userId, createdAt: now, sessionStartedAt: started, expiresAt };
  if (repository.createAuthSession) {
    repository.createAuthSession(entry);
  } else {
    fallbackAuthTokens.set(tokenHash, entry);
  }
  return { token, expiresAt: new Date(expiresAt).toISOString() };
}

export function refreshAuthToken(oldToken?: string | null): { token: string; expiresAt: string; user: UserRecord } | null {
  if (!oldToken) return null;
  const oldHash = hashBearerToken(oldToken);
  const entry = repository.getAuthSession
    ? repository.getAuthSession(oldHash)
    : (fallbackAuthTokens.get(oldHash) ?? null);
  if (!entry) return null;
  const now = Date.now();
  if (now > entry.expiresAt || now > entry.sessionStartedAt + SESSION_MAX_TTL_MS) {
    if (repository.deleteAuthSession) repository.deleteAuthSession(oldHash);
    else fallbackAuthTokens.delete(oldHash);
    return null;
  }
  const user = state.users.find((u) => u.id === entry.userId) || null;
  if (!user || user.status === 'suspended') {
    if (repository.deleteAuthSession) repository.deleteAuthSession(oldHash);
    else fallbackAuthTokens.delete(oldHash);
    return null;
  }
  // Atomically rotate token hash so the previous bearer token can never be replayed
  const nextToken = crypto.randomBytes(32).toString('hex');
  const nextHash = hashBearerToken(nextToken);
  const maxAllowed = entry.sessionStartedAt + SESSION_MAX_TTL_MS;
  const nextExpiresAt = Math.min(now + ACCESS_TOKEN_TTL_MS, maxAllowed);
  const nextEntry: AuthSessionEntry = {
    tokenHash: nextHash,
    userId: user.id,
    createdAt: now,
    sessionStartedAt: entry.sessionStartedAt,
    expiresAt: nextExpiresAt,
  };
  if (repository.rotateAuthSession) {
    if (!repository.rotateAuthSession(oldHash, nextEntry)) return null;
  } else {
    fallbackAuthTokens.delete(oldHash);
    fallbackAuthTokens.set(nextHash, nextEntry);
  }
  return { token: nextToken, expiresAt: new Date(nextExpiresAt).toISOString(), user };
}

export function getUserFromToken(token?: string | null): UserRecord | null {
  if (!token) return null;
  const tokenHash = hashBearerToken(token);
  const entry = repository.getAuthSession
    ? repository.getAuthSession(tokenHash)
    : (fallbackAuthTokens.get(tokenHash) ?? null);
  if (!entry) return null;
  const now = Date.now();
  if (now > entry.expiresAt || now > entry.sessionStartedAt + SESSION_MAX_TTL_MS) {
    if (repository.deleteAuthSession) repository.deleteAuthSession(tokenHash);
    else fallbackAuthTokens.delete(tokenHash);
    return null;
  }
  const user = state.users.find((u) => u.id === entry.userId) || null;
  if (!user || user.status === 'suspended') {
    if (repository.deleteAuthSession) repository.deleteAuthSession(tokenHash);
    else fallbackAuthTokens.delete(tokenHash);
    return null;
  }
  return user;
}

export function revokeToken(token?: string | null): void {
  if (!token) return;
  const tokenHash = hashBearerToken(token);
  if (repository.deleteAuthSession) repository.deleteAuthSession(tokenHash);
  else fallbackAuthTokens.delete(tokenHash);
}

export function revokeAllTokensForUser(userId: string): number {
  let count = 0;
  if (repository.deleteAllAuthSessionsForUser) {
    count = repository.deleteAllAuthSessionsForUser(userId);
  } else {
    for (const [h, entry] of fallbackAuthTokens.entries()) {
      if (entry.userId === userId) {
        fallbackAuthTokens.delete(h);
        count += 1;
      }
    }
  }
  revokeAllStreamTicketsForUser(userId);
  return count;
}

export function revokeOtherTokensForUser(userId: string, keepToken?: string | null): number {
  const keepHash = keepToken ? hashBearerToken(keepToken) : null;
  let count = 0;
  if (repository.deleteOtherAuthSessionsForUser) {
    count = repository.deleteOtherAuthSessionsForUser(userId, keepHash);
  } else {
    for (const [h, entry] of fallbackAuthTokens.entries()) {
      if (entry.userId === userId && h !== keepHash) {
        fallbackAuthTokens.delete(h);
        count += 1;
      }
    }
  }
  revokeAllStreamTicketsForUser(userId);
  return count;
}

export function expireTokenForTests(token: string): void {
  const tokenHash = hashBearerToken(token);
  if (repository.expireAuthSessionForTests) {
    repository.expireAuthSessionForTests(tokenHash);
  } else {
    const entry = fallbackAuthTokens.get(tokenHash);
    if (entry) entry.expiresAt = Date.now() - 1000;
  }
}

// Single-use 60-second SSE stream tickets so bearer tokens never leak into query strings
const streamTickets = new Map<string, { userId: string; role: UserRole; expiresAt: number }>();

export function issueStreamTicket(user: UserRecord): { ticket: string; expiresInSeconds: number } {
  const ticket = crypto.randomBytes(24).toString('base64url');
  streamTickets.set(ticket, {
    userId: user.id,
    role: user.role,
    expiresAt: Date.now() + STREAM_TICKET_TTL_MS,
  });
  return { ticket, expiresInSeconds: 60 };
}

export function consumeStreamTicket(ticket?: string | null): { userId: string; role: UserRole } | null {
  if (!ticket) return null;
  const entry = streamTickets.get(ticket);
  if (!entry) return null;
  streamTickets.delete(ticket); // single-use
  if (Date.now() > entry.expiresAt) return null;
  return { userId: entry.userId, role: entry.role };
}

export function revokeAllStreamTicketsForUser(userId: string): void {
  for (const [ticket, entry] of streamTickets.entries()) {
    if (entry.userId === userId) {
      streamTickets.delete(ticket);
    }
  }
}

// Pending OTP codes for Super Admin 6-digit verification flow
const pendingOtps = new Map<string, { code: string; userId: string; expiresAt: number; attempts: number }>();

export function issueSuperAdminOtp(userId: string): { challengeId: string; previewCode: string } {
  const challengeId = crypto.randomUUID();
  const code = String(100000 + crypto.randomInt(900000));
  pendingOtps.set(challengeId, { code, userId, expiresAt: Date.now() + 10 * 60_000, attempts: 0 });
  return { challengeId, previewCode: code };
}

export function verifySuperAdminOtp(challengeId: string, submittedCode: string): string | null {
  const record = pendingOtps.get(challengeId);
  if (!record || Date.now() > record.expiresAt) {
    pendingOtps.delete(challengeId);
    return null;
  }
  record.attempts += 1;
  if (record.attempts > 5) {
    pendingOtps.delete(challengeId);
    return null;
  }
  if (!constantTimeStringEqual(record.code, submittedCode.trim())) return null;
  pendingOtps.delete(challengeId);
  return record.userId;
}

// Clean up expired auth artifacts periodically
setInterval(() => {
  const now = Date.now();
  if (repository.pruneExpiredAuthSessions) {
    try {
      repository.pruneExpiredAuthSessions(now, SESSION_MAX_TTL_MS);
    } catch {
      // Ignore if DB closed during shutdown
    }
  }
  for (const [h, e] of fallbackAuthTokens.entries()) {
    if (now > e.expiresAt || now > e.sessionStartedAt + SESSION_MAX_TTL_MS) fallbackAuthTokens.delete(h);
  }
  for (const [k, e] of streamTickets.entries()) {
    if (now > e.expiresAt) streamTickets.delete(k);
  }
  for (const [c, e] of pendingOtps.entries()) {
    if (now > e.expiresAt) pendingOtps.delete(c);
  }
}, 60_000).unref?.();
