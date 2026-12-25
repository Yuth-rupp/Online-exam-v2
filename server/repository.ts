import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getDatabasePath } from './config.ts';
import { createEmptyState } from './emptyState.ts';
import { logger } from './logger.ts';
import {
  loadAuditLogs,
  loadBackups,
  loadDepartments,
  loadGlobalSettings,
  loadIdCounters,
  loadInstitutions,
  loadNotifications,
  loadPasswordResetRequests,
  loadPolicy,
  loadTickets,
  saveAuditLogs,
  saveBackups,
  saveDepartments,
  saveGlobalSettings,
  saveIdCounters,
  saveInstitutions,
  saveNotifications,
  savePasswordResetRequests,
  savePolicy,
  saveTickets,
} from './repositories/adminRepo.ts';
import {
  loadSessions,
  loadSubmissions,
  saveSessions,
  saveSubmissions,
} from './repositories/attemptRepo.ts';
import {
  loadCourses,
  loadExams,
  loadQuestions,
  saveCourses,
  saveExams,
  saveQuestions,
} from './repositories/examRepo.ts';
import {
  ALL_DATA_TABLES,
  openSqliteWithFallback,
  pruneMissingIds,
  runInTransaction,
  SAFE_BACKUP_NAME_RE,
  SCHEMA_MIGRATION,
  SCHEMA_SQL,
} from './repositories/schema.ts';
import {
  createAuthSession as createAuthSessionRow,
  deleteAllAuthSessionsForUser as deleteAllAuthSessionsForUserRows,
  deleteAuthSession as deleteAuthSessionRow,
  deleteOtherAuthSessionsForUser as deleteOtherAuthSessionsForUserRows,
  deleteUserSettings as deleteUserSettingsRow,
  expireAuthSessionForTests as expireAuthSessionForTestsRow,
  getAuthSession as getAuthSessionRow,
  getUserSettings as getUserSettingsRow,
  loadHiddenExamIds,
  loadUsers,
  pruneExpiredAuthSessions as pruneExpiredAuthSessionsRows,
  rotateAuthSession as rotateAuthSessionRow,
  saveHiddenExamIds,
  saveUsers,
  upsertUserSettings as upsertUserSettingsRow,
} from './repositories/userRepo.ts';
import type { AppState, AuthSessionEntry, StateRepository, UserSettings } from './types.ts';

export { atomicWriteFileSync, isEphemeralLocation } from './repositories/schema.ts';

/**
 * Thin facade over the normalized relational SQLite repository modules in
 * `server/repositories/*`. Enforces WAL mode, foreign keys, atomic transactions,
 * and SHA-256 hashed bearer tokens in `auth_sessions` (zero monolithic JSON blob).
 */
export class SqliteStateRepository implements StateRepository {
  readonly driver = 'sqlite' as const;
  readonly location: string;
  readonly backupsDir: string;
  private db: DatabaseSync;

  constructor(dbPath?: string) {
    const preferredPath = dbPath?.trim() || getDatabasePath();
    const opened = openSqliteWithFallback(preferredPath);
    this.db = opened.db;
    this.location = opened.location;
    this.backupsDir =
      this.location === ':memory:'
        ? path.join(os.tmpdir(), `examshield-mem-backups-${crypto.randomUUID().slice(0, 8)}`)
        : path.join(path.dirname(this.location), 'backups');

    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA synchronous = NORMAL;
    `);
    this.db.exec(SCHEMA_SQL);
    this.migrateFromLegacyBlobIfPresent();
    this.repairLegacyUserSettingsForeignKey();
  }

  private hasTable(name: string): boolean {
    const row = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(name) as { name: string } | undefined;
    return Boolean(row?.name);
  }

  private repairLegacyUserSettingsForeignKey(): void {
    const fks = this.db
      .prepare('PRAGMA foreign_key_list(user_settings)')
      .all() as Array<{ table: string }>;
    const hasLegacyRef = fks.some((fk) => fk.table === 'users_ref');
    if (!hasLegacyRef) return;

    this.db.exec('PRAGMA foreign_keys = OFF;');
    try {
      runInTransaction(this.db, () => {
        this.db.exec(`
          CREATE TABLE user_settings_repaired (
            user_id TEXT PRIMARY KEY,
            theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark')),
            notify_in_app INTEGER NOT NULL DEFAULT 1,
            notify_sound INTEGER NOT NULL DEFAULT 1,
            telegram_username TEXT NOT NULL DEFAULT '',
            avatar_url TEXT,
            role_preferences_json TEXT NOT NULL DEFAULT '{}',
            updated_at TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
          );

          INSERT OR REPLACE INTO user_settings_repaired (
            user_id, theme, notify_in_app, notify_sound, telegram_username, avatar_url, role_preferences_json, updated_at
          )
          SELECT
            us.user_id, us.theme, us.notify_in_app, us.notify_sound, us.telegram_username, us.avatar_url, us.role_preferences_json, us.updated_at
          FROM user_settings us
          INNER JOIN users u ON u.id = us.user_id;

          DROP TABLE user_settings;
          ALTER TABLE user_settings_repaired RENAME TO user_settings;
          DROP TABLE IF EXISTS users_ref;
        `);
      });
      logger.info('sqlite_user_settings_fk_repaired', { location: this.location });
    } finally {
      this.db.exec('PRAGMA foreign_keys = ON;');
    }
  }

  private migrateFromLegacyBlobIfPresent(): void {
    const applied = this.db
      .prepare('SELECT name FROM meta_migrations WHERE name = ?')
      .get(SCHEMA_MIGRATION) as { name: string } | undefined;
    if (applied) return;

    if (this.hasTable('app_state')) {
      const userCount = (this.db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;
      if (userCount === 0) {
        const legacyRow = this.db.prepare('SELECT payload FROM app_state WHERE id = 1').get() as
          | { payload: string }
          | undefined;
        if (legacyRow?.payload) {
          try {
            const legacyState = JSON.parse(legacyRow.payload) as AppState;
            this.save(legacyState);
            logger.info('sqlite_legacy_blob_migrated', {
              users: legacyState.users?.length ?? 0,
              location: this.location,
            });
          } catch (err) {
            logger.warn('sqlite_legacy_blob_migration_failed', {
              message: err instanceof Error ? err.message : 'parse error',
            });
          }
        }
      }
      this.db.exec('DROP TABLE IF EXISTS app_state; DROP TABLE IF EXISTS users_ref;');
    }

    this.db
      .prepare('INSERT OR REPLACE INTO meta_migrations (name, applied_at) VALUES (?, ?)')
      .run(SCHEMA_MIGRATION, new Date().toISOString());
  }

  load(): AppState | null {
    const hasPolicy = Boolean(this.db.prepare('SELECT id FROM security_policy WHERE id = 1').get());
    const hasGlobal = Boolean(this.db.prepare('SELECT id FROM global_settings WHERE id = 1').get());
    const userCount = (this.db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;
    if (!hasPolicy && !hasGlobal && userCount === 0) {
      return null;
    }

    const base = createEmptyState();
    return {
      institutions: loadInstitutions(this.db),
      departments: loadDepartments(this.db),
      users: loadUsers(this.db),
      courses: loadCourses(this.db),
      exams: loadExams(this.db),
      questions: loadQuestions(this.db),
      sessions: loadSessions(this.db),
      submissions: loadSubmissions(this.db),
      notifications: loadNotifications(this.db),
      tickets: loadTickets(this.db),
      passwordResetRequests: loadPasswordResetRequests(this.db),
      auditLogs: loadAuditLogs(this.db),
      backups: loadBackups(this.db),
      policy: loadPolicy(this.db, base.policy),
      globalSettings: loadGlobalSettings(this.db, base.globalSettings),
      hiddenExamIdsByUser: loadHiddenExamIds(this.db),
      idCounters: loadIdCounters(this.db, base.idCounters),
    };
  }

  save(state: AppState): void {
    runInTransaction(this.db, () => {
      const userIdSet = new Set(state.users.map((u) => u.id));
      const instIdSet = new Set(state.institutions.map((i) => i.id));
      const courseIdSet = new Set(state.courses.map((c) => c.id));
      const examIdSet = new Set(state.exams.map((e) => e.id));
      const sessionIdSet = new Set(state.sessions.map((s) => s.id));

      saveInstitutions(this.db, state.institutions);
      saveDepartments(this.db, state.departments, instIdSet);
      saveUsers(this.db, state.users);
      saveCourses(this.db, state.courses, userIdSet);
      saveExams(this.db, state.exams, courseIdSet, userIdSet);
      saveQuestions(this.db, state.questions, courseIdSet, examIdSet);
      const keepFlagIds = saveSessions(this.db, state.sessions, examIdSet);
      saveSubmissions(this.db, state.submissions, examIdSet, sessionIdSet);
      saveNotifications(this.db, state.notifications);
      saveTickets(this.db, state.tickets);
      savePasswordResetRequests(this.db, state.passwordResetRequests);
      saveAuditLogs(this.db, state.auditLogs, userIdSet);
      saveBackups(this.db, state.backups);
      saveHiddenExamIds(this.db, state.hiddenExamIdsByUser, userIdSet);
      savePolicy(this.db, state.policy);
      saveGlobalSettings(this.db, state.globalSettings);
      saveIdCounters(this.db, state.idCounters);

      // Prune removed rows child-first so FK cascades handle owned rows cleanly
      pruneMissingIds(this.db, 'integrity_flags', 'id', keepFlagIds);
      pruneMissingIds(this.db, 'submissions', 'id', new Set(state.submissions.map((x) => x.id)));
      pruneMissingIds(this.db, 'exam_sessions', 'id', sessionIdSet);
      pruneMissingIds(this.db, 'questions', 'id', new Set(state.questions.map((x) => x.id)));
      pruneMissingIds(this.db, 'exams', 'id', examIdSet);
      pruneMissingIds(this.db, 'courses', 'id', courseIdSet);
      pruneMissingIds(this.db, 'notifications', 'id', new Set(state.notifications.map((x) => x.id)));
      pruneMissingIds(this.db, 'tickets', 'id', new Set(state.tickets.map((x) => x.id)));
      pruneMissingIds(this.db, 'password_reset_requests', 'id', new Set(state.passwordResetRequests.map((x) => x.id)));
      pruneMissingIds(this.db, 'audit_logs', 'id', new Set(state.auditLogs.map((x) => x.id)));
      pruneMissingIds(this.db, 'backups', 'id', new Set(state.backups.map((x) => x.id)));
      pruneMissingIds(this.db, 'departments', 'id', new Set(state.departments.map((x) => x.id)));
      pruneMissingIds(this.db, 'institutions', 'id', instIdSet);
      pruneMissingIds(this.db, 'users', 'id', userIdSet);
    });
  }

  clear(): void {
    runInTransaction(this.db, () => {
      this.db.exec(`
        DELETE FROM integrity_flags;
        DELETE FROM submissions;
        DELETE FROM exam_sessions;
        DELETE FROM questions;
        DELETE FROM exams;
        DELETE FROM courses;
        DELETE FROM notifications;
        DELETE FROM tickets;
        DELETE FROM password_reset_requests;
        DELETE FROM audit_logs;
        DELETE FROM backups;
        DELETE FROM user_hidden_exams;
        DELETE FROM auth_sessions;
        DELETE FROM user_settings;
        DELETE FROM departments;
        DELETE FROM institutions;
        DELETE FROM users;
        DELETE FROM security_policy;
        DELETE FROM global_settings;
        DELETE FROM id_counters;
      `);
    });
    this.clearBackupFiles();
  }

  getUserSettings(userId: string): UserSettings | null {
    return getUserSettingsRow(this.db, userId);
  }

  upsertUserSettings(settings: UserSettings): UserSettings {
    return upsertUserSettingsRow(this.db, settings);
  }

  deleteUserSettings(userId: string): void {
    deleteUserSettingsRow(this.db, userId);
  }

  createAuthSession(entry: AuthSessionEntry): void {
    createAuthSessionRow(this.db, entry);
  }

  getAuthSession(tokenHash: string): AuthSessionEntry | null {
    return getAuthSessionRow(this.db, tokenHash);
  }

  rotateAuthSession(oldTokenHash: string, nextEntry: AuthSessionEntry): boolean {
    return rotateAuthSessionRow(this.db, oldTokenHash, nextEntry);
  }

  deleteAuthSession(tokenHash: string): void {
    deleteAuthSessionRow(this.db, tokenHash);
  }

  deleteAllAuthSessionsForUser(userId: string): number {
    return deleteAllAuthSessionsForUserRows(this.db, userId);
  }

  deleteOtherAuthSessionsForUser(userId: string, keepTokenHash?: string | null): number {
    return deleteOtherAuthSessionsForUserRows(this.db, userId, keepTokenHash);
  }

  pruneExpiredAuthSessions(nowMs: number, maxSessionTtlMs: number): number {
    return pruneExpiredAuthSessionsRows(this.db, nowMs, maxSessionTtlMs);
  }

  expireAuthSessionForTests(tokenHash: string): void {
    expireAuthSessionForTestsRow(this.db, tokenHash);
  }

  getTableNames(): string[] {
    const rows = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC")
      .all() as Array<{ name: string }>;
    return rows.map((r) => r.name);
  }

  createBackupSnapshotFile(backupId: string): {
    fileName: string;
    sizeMb: number;
    checksum: string;
    tablesCount: number;
  } {
    fs.mkdirSync(this.backupsDir, { recursive: true });
    const safeId = backupId.replace(/[^a-zA-Z0-9_-]/g, '');
    const fileName = `${safeId}.sqlite`;
    const baseDir = path.resolve(this.backupsDir);
    const targetPath = path.resolve(baseDir, fileName);
    const tempPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;

    if (!targetPath.startsWith(baseDir + path.sep)) {
      throw new Error('Invalid backup destination path.');
    }

    const escapedTemp = tempPath.replace(/'/g, "''");
    try {
      try {
        this.db.exec(`VACUUM INTO '${escapedTemp}';`);
      } catch {
        if (this.location !== ':memory:' && fs.existsSync(this.location)) {
          fs.copyFileSync(this.location, tempPath);
        } else {
          const copyDb = new DatabaseSync(tempPath);
          try {
            copyDb.exec('PRAGMA foreign_keys = OFF;');
            copyDb.exec(SCHEMA_SQL);
            for (const tableName of ALL_DATA_TABLES) {
              const rows = this.db.prepare(`SELECT * FROM ${tableName}`).all() as Array<Record<string, unknown>>;
              if (rows.length === 0) continue;
              const cols = Object.keys(rows[0]);
              const placeholders = cols.map(() => '?').join(', ');
              const ins = copyDb.prepare(
                `INSERT INTO ${tableName} (${cols.join(', ')}) VALUES (${placeholders})`
              );
              for (const row of rows) {
                ins.run(...cols.map((c) => row[c] as string | number | null));
              }
            }
            copyDb.exec('PRAGMA foreign_keys = ON;');
          } finally {
            copyDb.close();
          }
        }
      }
      // Atomic rename prevents partially written snapshot files on crash
      fs.renameSync(tempPath, targetPath);
    } catch (err) {
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // Ignore temp cleanup failure
      }
      throw err;
    }

    const bytes = fs.readFileSync(targetPath);
    const checksum = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);
    const sizeMb = Math.max(0.01, Math.round((bytes.byteLength / (1024 * 1024)) * 100) / 100);
    return {
      fileName,
      sizeMb,
      checksum,
      tablesCount: this.getTableNames().length,
    };
  }

  getBackupFilePath(fileName: string): string | null {
    if (!fileName || !SAFE_BACKUP_NAME_RE.test(path.basename(fileName)) || fileName !== path.basename(fileName)) {
      return null;
    }
    const baseDir = path.resolve(this.backupsDir);
    const resolved = path.resolve(baseDir, fileName);
    if (!resolved.startsWith(baseDir + path.sep)) {
      return null;
    }
    return fs.existsSync(resolved) ? resolved : null;
  }

  deleteBackupFile(fileName: string): void {
    const filePath = this.getBackupFilePath(fileName);
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  clearBackupFiles(): void {
    try {
      if (fs.existsSync(this.backupsDir)) {
        const baseDir = path.resolve(this.backupsDir);
        for (const entry of fs.readdirSync(baseDir)) {
          const full = path.resolve(baseDir, entry);
          if (full.startsWith(baseDir + path.sep)) {
            fs.rmSync(full, { force: true });
          }
        }
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  getStorageSizeBytes(): number {
    if (this.location === ':memory:') return 0;
    try {
      return fs.statSync(this.location).size;
    } catch {
      return 0;
    }
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      // Ignore already closed handles
    }
  }
}
