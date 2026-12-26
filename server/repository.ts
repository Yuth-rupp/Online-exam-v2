import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getDatabasePath } from './config.ts';
import { createEmptyState } from './emptyState.ts';
import { logger } from './logger.ts';
import {
  deleteBackupRow as deleteBackupRowSql,
  insertAuditLogRow as insertAuditLogRowSql,
  insertNotificationRow as insertNotificationRowSql,
  loadAuditLogs,
  loadBackups,
  loadDepartments,
  loadGlobalSettings,
  loadIdCounters,
  loadInstitutions,
  loadNotifications,
  loadPasswordResetRequests,
  loadPoliciesByInstitution,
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
  savePoliciesByInstitution,
  savePolicy,
  saveTickets,
  updateReceiptCounter,
  upsertBackupRow as upsertBackupRowSql,
} from './repositories/adminRepo.ts';
import {
  loadSessions,
  loadSubmissions,
  updateSessionHeartbeatRow,
  updateSessionProgressRow,
  upsertSessionRow,
  upsertSessionWithFlags as upsertSessionWithFlagsSql,
  upsertSubmissionRow,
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
import type {
  AppState,
  AuditLog,
  AuthSessionEntry,
  BackupSnapshot,
  ExamSession,
  NotificationItem,
  StateRepository,
  Submission,
  UserSettings,
} from './types.ts';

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
  private rowFingerprints = new Map<string, Map<string, string>>();

  constructor(dbPath?: string) {
    const preferredPath = dbPath?.trim() || getDatabasePath();
    const opened = openSqliteWithFallback(preferredPath);
    this.db = opened.db;
    this.location = opened.location;
    const dbStem = this.location === ':memory:' ? 'memory' : path.basename(this.location, path.extname(this.location));
    this.backupsDir =
      this.location === ':memory:'
        ? path.join(os.tmpdir(), `examshield-mem-backups-${crypto.randomUUID().slice(0, 8)}`)
        : dbStem === 'examshield'
          ? path.join(path.dirname(this.location), 'backups')
          : path.join(path.dirname(this.location), `${dbStem}.backups`);

    this.db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA synchronous = NORMAL;
    `);
    this.db.exec(SCHEMA_SQL);
    this.migrateFromLegacyBlobIfPresent();
    this.repairLegacyUserSettingsForeignKey();
    this.ensurePhase1SecurityColumns();
  }

  private ensureColumn(table: string, column: string, definition: string): void {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  private ensurePhase1SecurityColumns(): void {
    this.ensureColumn('users', 'totp_secret', 'TEXT');
    this.ensureColumn('users', 'totp_enabled', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('users', 'totp_recovery_hashes_json', "TEXT NOT NULL DEFAULT '[]'");
    this.ensureColumn('notifications', 'institution_id', 'TEXT');
    this.ensureColumn('audit_logs', 'institution_id', 'TEXT');
    this.ensureColumn('password_reset_requests', 'temp_code_hash', 'TEXT');
    this.ensureColumn('password_reset_requests', 'temp_code_expires_at', 'TEXT');
    this.ensureColumn('password_reset_requests', 'temp_code_redeemed_at', 'TEXT');
    this.ensureColumn('exam_sessions', 'draft_revision', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('exam_sessions', 'camera_state', "TEXT NOT NULL DEFAULT 'off'");
    try {
      this.db.exec(
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_submissions_session_id_unique ON submissions(session_id) WHERE session_id IS NOT NULL'
      );
    } catch {
      // Existing duplicate legacy rows should not crash startup; app-level checks still guard uniqueness.
    }
    // Ensure legacy plaintext reset codes are cleared on startup
    this.db.exec('UPDATE password_reset_requests SET temp_code = NULL WHERE temp_code IS NOT NULL');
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
      policiesByInstitution: loadPoliciesByInstitution(this.db),
      globalSettings: loadGlobalSettings(this.db, base.globalSettings),
      hiddenExamIdsByUser: loadHiddenExamIds(this.db),
      idCounters: loadIdCounters(this.db, base.idCounters),
    };
  }

  private diffCollection<T extends { id: string }>(
    tableName: string,
    items: T[]
  ): { dirty: Array<{ item: T; idx: number }>; keepIds: Set<string>; removed: boolean; nextMap: Map<string, string> } {
    const prevMap = this.rowFingerprints.get(tableName);
    const nextMap = new Map<string, string>();
    const keepIds = new Set<string>();
    const dirty: Array<{ item: T; idx: number }> = [];

    items.forEach((item, idx) => {
      keepIds.add(item.id);
      const fp = `${idx}:${JSON.stringify(item)}`;
      nextMap.set(item.id, fp);
      if (!prevMap || prevMap.get(item.id) !== fp) {
        dirty.push({ item, idx });
      }
    });

    let removed = !prevMap;
    if (prevMap && !removed) {
      for (const oldId of prevMap.keys()) {
        if (!keepIds.has(oldId)) {
          removed = true;
          break;
        }
      }
    }

    return { dirty, keepIds, removed, nextMap };
  }

  private diffSingleton(key: string, value: unknown): { changed: boolean; fp: string } {
    const fp = JSON.stringify(value);
    const prev = this.rowFingerprints.get(key)?.get('1');
    return { changed: prev !== fp, fp };
  }

  private setSingletonFp(key: string, fp: string): void {
    this.rowFingerprints.set(key, new Map([['1', fp]]));
  }

  save(state: AppState): void {
    const instDiff = this.diffCollection('institutions', state.institutions);
    const deptDiff = this.diffCollection('departments', state.departments);
    const userDiff = this.diffCollection('users', state.users);
    const courseDiff = this.diffCollection('courses', state.courses);
    const examDiff = this.diffCollection('exams', state.exams);
    const questionDiff = this.diffCollection('questions', state.questions);
    const sessionDiff = this.diffCollection('exam_sessions', state.sessions);
    const subDiff = this.diffCollection('submissions', state.submissions);
    const notifDiff = this.diffCollection('notifications', state.notifications);
    const ticketDiff = this.diffCollection('tickets', state.tickets);
    const resetDiff = this.diffCollection('password_reset_requests', state.passwordResetRequests);
    const auditDiff = this.diffCollection('audit_logs', state.auditLogs);
    const backupDiff = this.diffCollection('backups', state.backups);

    const hiddenDiff = this.diffSingleton('user_hidden_exams', state.hiddenExamIdsByUser);
    const policyDiff = this.diffSingleton('security_policy', state.policy);
    const instPolicyDiff = this.diffSingleton('institution_security_policies', state.policiesByInstitution);
    const globalDiff = this.diffSingleton('global_settings', state.globalSettings);
    const countersDiff = this.diffSingleton('id_counters', state.idCounters);

    runInTransaction(this.db, () => {
      const userIdSet = userDiff.keepIds;
      const instIdSet = instDiff.keepIds;
      const courseIdSet = courseDiff.keepIds;
      const examIdSet = examDiff.keepIds;
      const sessionIdSet = sessionDiff.keepIds;

      if (instDiff.dirty.length > 0) saveInstitutions(this.db, instDiff.dirty.map((d) => d.item));
      if (deptDiff.dirty.length > 0) saveDepartments(this.db, deptDiff.dirty.map((d) => d.item), instIdSet);
      if (userDiff.dirty.length > 0) saveUsers(this.db, userDiff.dirty.map((d) => d.item));
      if (courseDiff.dirty.length > 0) saveCourses(this.db, courseDiff.dirty.map((d) => d.item), userIdSet);
      if (examDiff.dirty.length > 0) saveExams(this.db, examDiff.dirty.map((d) => d.item), courseIdSet, userIdSet);
      if (questionDiff.dirty.length > 0) saveQuestions(this.db, questionDiff.dirty.map((d) => d.item), courseIdSet, examIdSet);

      if (sessionDiff.dirty.length > 0) {
        for (const { item, idx } of sessionDiff.dirty) {
          if (!examIdSet.has(item.examId)) continue;
          upsertSessionRow(this.db, item, idx);
          const flags = item.flags || [];
          if (flags.length > 0) {
            upsertSessionWithFlagsSql(this.db, item);
          } else {
            this.db.prepare('DELETE FROM integrity_flags WHERE session_id = ?').run(item.id);
          }
        }
        // Only prune globally when sessions were actually removed
        if (sessionDiff.removed) {
          const allFlagIds = new Set<string>();
          for (const s of state.sessions) for (const f of s.flags || []) allFlagIds.add(f.id);
          pruneMissingIds(this.db, 'integrity_flags', 'id', allFlagIds);
        }
      } else if (sessionDiff.removed) {
        const allFlagIds = new Set<string>();
        for (const s of state.sessions) for (const f of s.flags || []) allFlagIds.add(f.id);
        pruneMissingIds(this.db, 'integrity_flags', 'id', allFlagIds);
      }

      if (subDiff.dirty.length > 0) {
        for (const { item, idx } of subDiff.dirty) {
          if (!examIdSet.has(item.examId)) continue;
          const sessionFk = item.sessionId && sessionIdSet.has(item.sessionId) ? item.sessionId : null;
          upsertSubmissionRow(this.db, item, sessionFk, idx);
        }
      }
      if (notifDiff.dirty.length > 0) saveNotifications(this.db, state.notifications);
      if (ticketDiff.dirty.length > 0) saveTickets(this.db, state.tickets);
      if (resetDiff.dirty.length > 0) savePasswordResetRequests(this.db, state.passwordResetRequests);
      if (auditDiff.dirty.length > 0) saveAuditLogs(this.db, state.auditLogs, userIdSet);
      if (backupDiff.dirty.length > 0) saveBackups(this.db, state.backups);

      if (hiddenDiff.changed) saveHiddenExamIds(this.db, state.hiddenExamIdsByUser, userIdSet);
      if (policyDiff.changed) savePolicy(this.db, state.policy);
      if (instPolicyDiff.changed) savePoliciesByInstitution(this.db, state.policiesByInstitution);
      if (globalDiff.changed) saveGlobalSettings(this.db, state.globalSettings);
      if (countersDiff.changed) saveIdCounters(this.db, state.idCounters);

      // Prune removed rows child-first only when that collection actually dropped IDs
      if (subDiff.removed) pruneMissingIds(this.db, 'submissions', 'id', subDiff.keepIds);
      if (sessionDiff.removed) pruneMissingIds(this.db, 'exam_sessions', 'id', sessionIdSet);
      if (questionDiff.removed) pruneMissingIds(this.db, 'questions', 'id', questionDiff.keepIds);
      if (examDiff.removed) pruneMissingIds(this.db, 'exams', 'id', examIdSet);
      if (courseDiff.removed) pruneMissingIds(this.db, 'courses', 'id', courseIdSet);
      if (notifDiff.removed) pruneMissingIds(this.db, 'notifications', 'id', notifDiff.keepIds);
      if (ticketDiff.removed) pruneMissingIds(this.db, 'tickets', 'id', ticketDiff.keepIds);
      if (resetDiff.removed) pruneMissingIds(this.db, 'password_reset_requests', 'id', resetDiff.keepIds);
      if (auditDiff.removed) pruneMissingIds(this.db, 'audit_logs', 'id', auditDiff.keepIds);
      if (backupDiff.removed) pruneMissingIds(this.db, 'backups', 'id', backupDiff.keepIds);
      if (deptDiff.removed) pruneMissingIds(this.db, 'departments', 'id', deptDiff.keepIds);
      if (instDiff.removed) pruneMissingIds(this.db, 'institutions', 'id', instIdSet);
      if (userDiff.removed) pruneMissingIds(this.db, 'users', 'id', userIdSet);
    });

    this.rowFingerprints.set('institutions', instDiff.nextMap);
    this.rowFingerprints.set('departments', deptDiff.nextMap);
    this.rowFingerprints.set('users', userDiff.nextMap);
    this.rowFingerprints.set('courses', courseDiff.nextMap);
    this.rowFingerprints.set('exams', examDiff.nextMap);
    this.rowFingerprints.set('questions', questionDiff.nextMap);
    this.rowFingerprints.set('exam_sessions', sessionDiff.nextMap);
    this.rowFingerprints.set('submissions', subDiff.nextMap);
    this.rowFingerprints.set('notifications', notifDiff.nextMap);
    this.rowFingerprints.set('tickets', ticketDiff.nextMap);
    this.rowFingerprints.set('password_reset_requests', resetDiff.nextMap);
    this.rowFingerprints.set('audit_logs', auditDiff.nextMap);
    this.rowFingerprints.set('backups', backupDiff.nextMap);
    this.setSingletonFp('user_hidden_exams', hiddenDiff.fp);
    this.setSingletonFp('security_policy', policyDiff.fp);
    this.setSingletonFp('institution_security_policies', instPolicyDiff.fp);
    this.setSingletonFp('global_settings', globalDiff.fp);
    this.setSingletonFp('id_counters', countersDiff.fp);
  }

  saveSessionHeartbeat(session: ExamSession): void {
    runInTransaction(this.db, () => {
      updateSessionHeartbeatRow(this.db, session);
    });
    this.rowFingerprints.delete('exam_sessions');
  }

  saveSessionProgress(session: ExamSession): void {
    runInTransaction(this.db, () => {
      updateSessionProgressRow(this.db, session);
    });
    this.rowFingerprints.delete('exam_sessions');
  }

  saveSessionWithFlags(session: ExamSession): void {
    runInTransaction(this.db, () => {
      upsertSessionWithFlagsSql(this.db, session);
    });
    this.rowFingerprints.delete('exam_sessions');
  }

  saveSubmissionAtomic(submission: Submission, session: ExamSession | null, receiptCounter: number): void {
    runInTransaction(this.db, () => {
      if (session) {
        const existingSort = this.db
          .prepare('SELECT sort_order FROM exam_sessions WHERE id = ?')
          .get(session.id) as { sort_order?: number } | undefined;
        upsertSessionRow(this.db, session, existingSort?.sort_order ?? 0);
      }
      upsertSubmissionRow(this.db, submission, session ? session.id : null, -Date.now());
      updateReceiptCounter(this.db, receiptCounter);
    });
    this.rowFingerprints.delete('submissions');
    this.rowFingerprints.delete('exam_sessions');
    this.rowFingerprints.delete('id_counters');
  }

  saveAuditLogRow(log: AuditLog, maxKeep = 300): void {
    const actorExists = log.actorId
      ? Boolean(this.db.prepare('SELECT id FROM users WHERE id = ?').get(log.actorId))
      : false;
    runInTransaction(this.db, () => {
      insertAuditLogRowSql(this.db, log, actorExists, maxKeep);
    });
    this.rowFingerprints.delete('audit_logs');
  }

  saveNotificationRow(notif: NotificationItem, maxKeep = 150): void {
    runInTransaction(this.db, () => {
      insertNotificationRowSql(this.db, notif, maxKeep);
    });
    this.rowFingerprints.delete('notifications');
  }

  saveBackupRow(backup: BackupSnapshot): void {
    runInTransaction(this.db, () => {
      upsertBackupRowSql(this.db, backup);
    });
    this.rowFingerprints.delete('backups');
  }

  deleteBackupRow(backupId: string): void {
    runInTransaction(this.db, () => {
      deleteBackupRowSql(this.db, backupId);
    });
    this.rowFingerprints.delete('backups');
  }

  restoreFromBackupFile(
    fileName: string,
    expectedChecksum?: string
  ): { ok: boolean; tablesRestored?: number; integrity?: string; actualChecksum?: string; reason?: string } {
    const verify = this.verifyBackupSnapshotFile(fileName, expectedChecksum);
    if (!verify.ok) return verify;
    const resolved = this.getBackupFilePath(fileName);
    if (!resolved) {
      return { ok: false, reason: 'Backup archive file is missing on disk.' };
    }

    const srcDb = new DatabaseSync(resolved, { readOnly: true });
    let tablesRestored = 0;
    try {
      this.db.exec('PRAGMA foreign_keys = OFF;');
      runInTransaction(this.db, () => {
        for (const tableName of ALL_DATA_TABLES) {
          const exists = srcDb
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
            .get(tableName) as { name?: string } | undefined;
          this.db.exec(`DELETE FROM ${tableName};`);
          if (!exists?.name) continue;
          const rows = srcDb.prepare(`SELECT * FROM ${tableName}`).all() as Array<Record<string, unknown>>;
          if (rows.length === 0) {
            tablesRestored += 1;
            continue;
          }
          const targetCols = new Set(
            (this.db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>).map((c) => c.name)
          );
          const cols = Object.keys(rows[0]).filter((c) => targetCols.has(c));
          if (cols.length === 0) continue;
          const placeholders = cols.map(() => '?').join(', ');
          const ins = this.db.prepare(
            `INSERT INTO ${tableName} (${cols.join(', ')}) VALUES (${placeholders})`
          );
          for (const row of rows) {
            ins.run(...cols.map((c) => row[c] as string | number | null));
          }
          tablesRestored += 1;
        }
      });
    } catch (err) {
      return {
        ok: false,
        actualChecksum: verify.actualChecksum,
        reason: err instanceof Error ? err.message : 'Failed to restore tables from backup archive.',
      };
    } finally {
      this.db.exec('PRAGMA foreign_keys = ON;');
      try {
        srcDb.close();
      } catch {
        // Ignore close error
      }
    }

    this.rowFingerprints.clear();
    return {
      ok: true,
      tablesRestored,
      integrity: verify.integrity,
      actualChecksum: verify.actualChecksum,
    };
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
        DELETE FROM institution_security_policies;
        DELETE FROM global_settings;
        DELETE FROM id_counters;
      `);
    });
    this.rowFingerprints.clear();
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

  verifyBackupSnapshotFile(
    fileName: string,
    expectedChecksum?: string
  ): { ok: boolean; actualChecksum?: string; tablesCount?: number; integrity?: string; reason?: string } {
    const resolved = this.getBackupFilePath(fileName);
    if (!resolved) {
      return { ok: false, reason: 'Backup archive file is missing on disk.' };
    }
    const bytes = fs.readFileSync(resolved);
    const actualChecksum = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);
    if (expectedChecksum && actualChecksum !== expectedChecksum) {
      return {
        ok: false,
        actualChecksum,
        reason: `Checksum mismatch (expected ${expectedChecksum}, got ${actualChecksum}).`,
      };
    }

    let checkDb: DatabaseSync | null = null;
    try {
      checkDb = new DatabaseSync(resolved, { readOnly: true });
      const integrityRow = checkDb.prepare('PRAGMA integrity_check;').get() as { integrity_check?: string } | undefined;
      const integrity = String(integrityRow?.integrity_check || 'unknown');
      if (integrity !== 'ok') {
        return {
          ok: false,
          actualChecksum,
          integrity,
          reason: `SQLite integrity check failed: ${integrity}`,
        };
      }
      const tables = checkDb
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        .all() as Array<{ name: string }>;
      return {
        ok: true,
        actualChecksum,
        tablesCount: tables.length,
        integrity,
      };
    } catch (err) {
      return {
        ok: false,
        actualChecksum,
        reason: err instanceof Error ? err.message : 'Unable to open SQLite backup archive.',
      };
    } finally {
      try {
        checkDb?.close();
      } catch {
        // Ignore close errors
      }
    }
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
