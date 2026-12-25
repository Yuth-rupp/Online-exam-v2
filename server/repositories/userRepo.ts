import type { DatabaseSync } from 'node:sqlite';
import type { AuthSessionEntry, RolePreferences, UserRecord, UserRole, UserSettings } from '../types.ts';
import { runInTransaction, safeParseJson } from './schema.ts';

export function loadUsers(db: DatabaseSync): UserRecord[] {
  return (db.prepare('SELECT * FROM users').all() as Array<Record<string, unknown>>).map(
    (r): UserRecord => ({
      id: String(r.id),
      firstName: String(r.first_name),
      lastName: String(r.last_name),
      fullName: String(r.full_name),
      email: String(r.email),
      passwordHash: String(r.password_hash),
      role: String(r.role) as UserRole,
      institutionalId: String(r.institutional_id),
      institutionId: String(r.institution_id || ''),
      departmentId: r.department_id ? String(r.department_id) : null,
      assignedDepartmentIds: safeParseJson<string[]>(r.assigned_department_ids_json as string, []),
      status: String(r.status) as UserRecord['status'],
      mustChangePassword: Boolean(r.must_change_password),
      isDemoAccount: Boolean(r.is_demo_account),
      telegramUsername: String(r.telegram_username || ''),
      avatarKey: (r.avatar_key as UserRecord['avatarKey']) ?? null,
      avatarUrl: r.avatar_url ? String(r.avatar_url) : undefined,
      totpSecret: r.totp_secret ? String(r.totp_secret) : null,
      totpEnabled: Boolean(r.totp_enabled),
      totpRecoveryCodeHashes: safeParseJson<string[]>(r.totp_recovery_hashes_json as string, []),
      lastLoginAt: r.last_login_at ? String(r.last_login_at) : null,
      createdAt: String(r.created_at),
    })
  );
}

export function saveUsers(db: DatabaseSync, users: UserRecord[]): void {
  const upsertUser = db.prepare(`
    INSERT INTO users (
      id, first_name, last_name, full_name, email, password_hash, role,
      institutional_id, institution_id, department_id, assigned_department_ids_json,
      status, must_change_password, is_demo_account, telegram_username,
      avatar_key, avatar_url, totp_secret, totp_enabled, totp_recovery_hashes_json,
      last_login_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      first_name = excluded.first_name,
      last_name = excluded.last_name,
      full_name = excluded.full_name,
      email = excluded.email,
      password_hash = excluded.password_hash,
      role = excluded.role,
      institutional_id = excluded.institutional_id,
      institution_id = excluded.institution_id,
      department_id = excluded.department_id,
      assigned_department_ids_json = excluded.assigned_department_ids_json,
      status = excluded.status,
      must_change_password = excluded.must_change_password,
      is_demo_account = excluded.is_demo_account,
      telegram_username = excluded.telegram_username,
      avatar_key = excluded.avatar_key,
      avatar_url = excluded.avatar_url,
      totp_secret = excluded.totp_secret,
      totp_enabled = excluded.totp_enabled,
      totp_recovery_hashes_json = excluded.totp_recovery_hashes_json,
      last_login_at = excluded.last_login_at,
      created_at = excluded.created_at
  `);
  for (const u of users) {
    upsertUser.run(
      u.id,
      u.firstName,
      u.lastName,
      u.fullName,
      u.email.toLowerCase(),
      u.passwordHash,
      u.role,
      u.institutionalId,
      u.institutionId || '',
      u.departmentId || null,
      JSON.stringify(u.assignedDepartmentIds || []),
      u.status,
      u.mustChangePassword ? 1 : 0,
      u.isDemoAccount ? 1 : 0,
      u.telegramUsername || '',
      u.avatarKey || null,
      u.avatarUrl || null,
      u.totpSecret || null,
      u.totpEnabled ? 1 : 0,
      JSON.stringify(u.totpRecoveryCodeHashes || []),
      u.lastLoginAt || null,
      u.createdAt
    );
  }
}

export function loadHiddenExamIds(db: DatabaseSync): Record<string, string[]> {
  const hiddenExamIdsByUser: Record<string, string[]> = {};
  const rows = db.prepare('SELECT user_id, exam_id FROM user_hidden_exams').all() as Array<{
    user_id: string;
    exam_id: string;
  }>;
  for (const row of rows) {
    if (!hiddenExamIdsByUser[row.user_id]) hiddenExamIdsByUser[row.user_id] = [];
    hiddenExamIdsByUser[row.user_id].push(row.exam_id);
  }
  return hiddenExamIdsByUser;
}

export function saveHiddenExamIds(
  db: DatabaseSync,
  hiddenExamIdsByUser: Record<string, string[]>,
  userIdSet: Set<string>
): void {
  db.exec('DELETE FROM user_hidden_exams');
  const insertHidden = db.prepare('INSERT OR IGNORE INTO user_hidden_exams (user_id, exam_id) VALUES (?, ?)');
  for (const [uid, examIds] of Object.entries(hiddenExamIdsByUser || {})) {
    if (!userIdSet.has(uid)) continue;
    for (const eid of examIds) {
      insertHidden.run(uid, eid);
    }
  }
}

export function getUserSettings(db: DatabaseSync, userId: string): UserSettings | null {
  const row = db
    .prepare(
      `SELECT user_id, theme, notify_in_app, notify_sound, telegram_username, avatar_url, role_preferences_json, updated_at
       FROM user_settings WHERE user_id = ?`
    )
    .get(userId) as
    | {
        user_id: string;
        theme: 'light' | 'dark';
        notify_in_app: number;
        notify_sound: number;
        telegram_username: string;
        avatar_url: string | null;
        role_preferences_json: string;
        updated_at: string;
      }
    | undefined;

  if (!row) return null;

  const parsedPrefs = safeParseJson<RolePreferences>(row.role_preferences_json, {});
  return {
    userId: row.user_id,
    theme: row.theme === 'dark' ? 'dark' : 'light',
    notifyInApp: Boolean(row.notify_in_app),
    notifySound: Boolean(row.notify_sound),
    telegramUsername: row.telegram_username || '',
    avatarUrl: row.avatar_url || null,
    rolePreferences: parsedPrefs && typeof parsedPrefs === 'object' ? parsedPrefs : {},
    updatedAt: row.updated_at,
  };
}

export function upsertUserSettings(db: DatabaseSync, settings: UserSettings): UserSettings {
  const now = new Date().toISOString();
  const theme = settings.theme === 'dark' ? 'dark' : 'light';
  const rolePrefsJson = JSON.stringify(settings.rolePreferences || {});
  db.prepare(
    `INSERT INTO user_settings (
       user_id, theme, notify_in_app, notify_sound, telegram_username, avatar_url, role_preferences_json, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       theme = excluded.theme,
       notify_in_app = excluded.notify_in_app,
       notify_sound = excluded.notify_sound,
       telegram_username = excluded.telegram_username,
       avatar_url = excluded.avatar_url,
       role_preferences_json = excluded.role_preferences_json,
       updated_at = excluded.updated_at`
  ).run(
    settings.userId,
    theme,
    settings.notifyInApp ? 1 : 0,
    settings.notifySound ? 1 : 0,
    settings.telegramUsername || '',
    settings.avatarUrl || null,
    rolePrefsJson,
    now
  );
  return { ...settings, theme, updatedAt: now };
}

export function deleteUserSettings(db: DatabaseSync, userId: string): void {
  db.prepare('DELETE FROM user_settings WHERE user_id = ?').run(userId);
}

export function createAuthSession(db: DatabaseSync, entry: AuthSessionEntry): void {
  db.prepare(
    `INSERT INTO auth_sessions (token_hash, user_id, created_at, session_started_at, expires_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(entry.tokenHash, entry.userId, entry.createdAt, entry.sessionStartedAt, entry.expiresAt);
}

export function getAuthSession(db: DatabaseSync, tokenHash: string): AuthSessionEntry | null {
  const row = db
    .prepare(
      `SELECT token_hash, user_id, created_at, session_started_at, expires_at
       FROM auth_sessions WHERE token_hash = ?`
    )
    .get(tokenHash) as
    | {
        token_hash: string;
        user_id: string;
        created_at: number;
        session_started_at: number;
        expires_at: number;
      }
    | undefined;

  if (!row) return null;
  return {
    tokenHash: row.token_hash,
    userId: row.user_id,
    createdAt: Number(row.created_at),
    sessionStartedAt: Number(row.session_started_at),
    expiresAt: Number(row.expires_at),
  };
}

export function rotateAuthSession(
  db: DatabaseSync,
  oldTokenHash: string,
  nextEntry: AuthSessionEntry
): boolean {
  let rotated = false;
  runInTransaction(db, () => {
    const del = db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(oldTokenHash);
    if (Number(del.changes) === 0) return;
    db.prepare(
      `INSERT INTO auth_sessions (token_hash, user_id, created_at, session_started_at, expires_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      nextEntry.tokenHash,
      nextEntry.userId,
      nextEntry.createdAt,
      nextEntry.sessionStartedAt,
      nextEntry.expiresAt
    );
    rotated = true;
  });
  return rotated;
}

export function deleteAuthSession(db: DatabaseSync, tokenHash: string): void {
  db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(tokenHash);
}

export function deleteAllAuthSessionsForUser(db: DatabaseSync, userId: string): number {
  const result = db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(userId);
  return Number(result.changes || 0);
}

export function deleteOtherAuthSessionsForUser(
  db: DatabaseSync,
  userId: string,
  keepTokenHash?: string | null
): number {
  if (!keepTokenHash) return deleteAllAuthSessionsForUser(db, userId);
  const result = db
    .prepare('DELETE FROM auth_sessions WHERE user_id = ? AND token_hash != ?')
    .run(userId, keepTokenHash);
  return Number(result.changes || 0);
}

export function pruneExpiredAuthSessions(
  db: DatabaseSync,
  nowMs: number,
  maxSessionTtlMs: number
): number {
  const result = db
    .prepare('DELETE FROM auth_sessions WHERE expires_at < ? OR session_started_at < ?')
    .run(nowMs, nowMs - maxSessionTtlMs);
  return Number(result.changes || 0);
}

export function expireAuthSessionForTests(db: DatabaseSync, tokenHash: string): void {
  db.prepare('UPDATE auth_sessions SET expires_at = ? WHERE token_hash = ?').run(Date.now() - 1000, tokenHash);
}
