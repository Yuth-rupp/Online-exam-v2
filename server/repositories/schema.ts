import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_DATABASE_PATH } from '../config.ts';
import { logger } from '../logger.ts';

export const SCHEMA_MIGRATION = 'normalized_relational_v5';
export const SAFE_BACKUP_NAME_RE = /^[a-zA-Z0-9._-]+\.sqlite$/;

export const ALL_DATA_TABLES = [
  'institutions',
  'departments',
  'users',
  'user_settings',
  'auth_sessions',
  'user_hidden_exams',
  'courses',
  'exams',
  'questions',
  'exam_sessions',
  'integrity_flags',
  'submissions',
  'notifications',
  'tickets',
  'password_reset_requests',
  'audit_logs',
  'backups',
  'security_policy',
  'institution_security_policies',
  'global_settings',
  'id_counters',
] as const;

export type DataTableName = (typeof ALL_DATA_TABLES)[number];

export const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS institutions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT NOT NULL,
    domain TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS departments (
    id TEXT PRIMARY KEY,
    institution_id TEXT,
    name TEXT NOT NULL,
    code TEXT NOT NULL,
    head_name TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    is_active INTEGER NOT NULL DEFAULT 1,
    FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_departments_institution_id ON departments(institution_id);

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('student', 'teacher', 'admin', 'super_admin')),
    institutional_id TEXT NOT NULL,
    institution_id TEXT NOT NULL DEFAULT '',
    department_id TEXT,
    assigned_department_ids_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'suspended')),
    must_change_password INTEGER NOT NULL DEFAULT 0,
    is_demo_account INTEGER NOT NULL DEFAULT 0,
    telegram_username TEXT NOT NULL DEFAULT '',
    avatar_key TEXT,
    avatar_url TEXT,
    totp_secret TEXT,
    totp_enabled INTEGER NOT NULL DEFAULT 0,
    totp_recovery_hashes_json TEXT NOT NULL DEFAULT '[]',
    last_login_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
  CREATE INDEX IF NOT EXISTS idx_users_institution_id ON users(institution_id);

  CREATE TABLE IF NOT EXISTS user_settings (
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

  CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    session_started_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id ON auth_sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions(expires_at);

  CREATE TABLE IF NOT EXISTS user_hidden_exams (
    user_id TEXT NOT NULL,
    exam_id TEXT NOT NULL,
    PRIMARY KEY (user_id, exam_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS courses (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL,
    title TEXT NOT NULL,
    department_id TEXT NOT NULL DEFAULT '',
    teacher_id TEXT,
    term TEXT NOT NULL DEFAULT '',
    enrolled_count INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_courses_department_id ON courses(department_id);

  CREATE TABLE IF NOT EXISTS exams (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL,
    teacher_id TEXT,
    department_id TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    access_code TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL,
    passing_percent INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('live', 'scheduled', 'completed', 'draft')),
    shuffle_questions INTEGER NOT NULL DEFAULT 0,
    requires_handshake INTEGER NOT NULL DEFAULT 1,
    starts_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
    FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_exams_course_id ON exams(course_id);
  CREATE INDEX IF NOT EXISTS idx_exams_status ON exams(status);

  CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL,
    exam_id TEXT,
    type TEXT NOT NULL CHECK (type IN ('mcq', 'essay', 'data')),
    difficulty TEXT NOT NULL CHECK (difficulty IN ('Easy', 'Medium', 'Hard')),
    points REAL NOT NULL,
    prompt TEXT NOT NULL,
    options_json TEXT NOT NULL DEFAULT '[]',
    correct_answer TEXT NOT NULL DEFAULT '',
    rubric_json TEXT NOT NULL DEFAULT '[]',
    tags_json TEXT NOT NULL DEFAULT '[]',
    csv_data TEXT,
    csv_filename TEXT,
    image_url TEXT,
    image_caption TEXT,
    created_at TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
    FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_questions_exam_id ON questions(exam_id);
  CREATE INDEX IF NOT EXISTS idx_questions_course_id ON questions(course_id);

  CREATE TABLE IF NOT EXISTS exam_sessions (
    id TEXT PRIMARY KEY,
    exam_id TEXT NOT NULL,
    student_id TEXT NOT NULL,
    handshake_key TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('waiting_handshake', 'in_progress', 'flagged', 'submitted', 'force_ended')),
    camera_active INTEGER NOT NULL DEFAULT 1,
    camera_state TEXT NOT NULL DEFAULT 'off',
    last_heartbeat_at TEXT NOT NULL,
    last_frame_label TEXT NOT NULL DEFAULT '',
    current_question_index INTEGER NOT NULL DEFAULT 0,
    total_questions INTEGER NOT NULL DEFAULT 0,
    answered_count INTEGER NOT NULL DEFAULT 0,
    time_remaining_seconds INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT,
    risk_score INTEGER NOT NULL DEFAULT 0,
    trust_score INTEGER NOT NULL DEFAULT 100,
    draft_answers_json TEXT NOT NULL DEFAULT '{}',
    draft_revision INTEGER NOT NULL DEFAULT 0,
    flagged_question_ids_json TEXT NOT NULL DEFAULT '[]',
    warnings_json TEXT NOT NULL DEFAULT '[]',
    started_at TEXT NOT NULL,
    submitted_at TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_exam_sessions_exam_id ON exam_sessions(exam_id);
  CREATE INDEX IF NOT EXISTS idx_exam_sessions_student_id ON exam_sessions(student_id);

  CREATE TABLE IF NOT EXISTS integrity_flags (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('tab_switch', 'window_blur', 'fullscreen_exit', 'clipboard_attempt', 'teacher_warning')),
    severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
    message TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    client_timestamp TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (session_id) REFERENCES exam_sessions(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_integrity_flags_session_id ON integrity_flags(session_id);

  CREATE TABLE IF NOT EXISTS submissions (
    id TEXT PRIMARY KEY,
    exam_id TEXT NOT NULL,
    student_id TEXT NOT NULL,
    session_id TEXT,
    answers_json TEXT NOT NULL DEFAULT '{}',
    auto_score REAL NOT NULL DEFAULT 0,
    manual_score REAL NOT NULL DEFAULT 0,
    total_score REAL NOT NULL DEFAULT 0,
    max_score REAL NOT NULL DEFAULT 0,
    percentage INTEGER NOT NULL DEFAULT 0,
    passed INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK (status IN ('pending_review', 'graded')),
    rubric_scores_json TEXT NOT NULL DEFAULT '{}',
    feedback TEXT NOT NULL DEFAULT '',
    flag_count INTEGER NOT NULL DEFAULT 0,
    submitted_at TEXT NOT NULL,
    graded_at TEXT,
    graded_by TEXT,
    receipt_code TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
    FOREIGN KEY (session_id) REFERENCES exam_sessions(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_submissions_exam_id ON submissions(exam_id);
  CREATE INDEX IF NOT EXISTS idx_submissions_student_id ON submissions(student_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_submissions_session_id_unique ON submissions(session_id) WHERE session_id IS NOT NULL;

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    target_role TEXT NOT NULL,
    target_user_id TEXT,
    institution_id TEXT,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('info', 'success', 'warning', 'critical')),
    read_by_user_ids_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at DESC);

  CREATE TABLE IF NOT EXISTS tickets (
    id TEXT PRIMARY KEY,
    ticket_code TEXT NOT NULL,
    requester_id TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('Technical', 'Exam Access', 'Grading Dispute', 'Account')),
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('open', 'in_review', 'resolved')),
    resolution_note TEXT NOT NULL DEFAULT '',
    resolved_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);

  CREATE TABLE IF NOT EXISTS password_reset_requests (
    id TEXT PRIMARY KEY,
    admin_email TEXT NOT NULL,
    admin_name TEXT NOT NULL,
    institution_id TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
    temp_code TEXT,
    temp_code_hash TEXT,
    temp_code_expires_at TEXT,
    temp_code_redeemed_at TEXT,
    reviewed_by TEXT,
    created_at TEXT NOT NULL,
    reviewed_at TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor_id TEXT,
    actor_name TEXT NOT NULL,
    role TEXT NOT NULL,
    institution_id TEXT,
    action TEXT NOT NULL,
    target_model TEXT NOT NULL,
    target_id TEXT NOT NULL,
    summary TEXT NOT NULL,
    ip_address TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);

  CREATE TABLE IF NOT EXISTS backups (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    size_mb REAL NOT NULL DEFAULT 0,
    checksum TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('completed', 'orphaned', 'failed')),
    tables_count INTEGER NOT NULL DEFAULT 0,
    backup_file TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS security_policy (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    max_tab_switches INTEGER NOT NULL DEFAULT 3,
    frame_poll_interval_seconds INTEGER NOT NULL DEFAULT 15,
    mandatory_fullscreen INTEGER NOT NULL DEFAULT 1,
    require_access_code INTEGER NOT NULL DEFAULT 1,
    require_proctor_handshake INTEGER NOT NULL DEFAULT 1,
    auto_submit_on_violation_limit INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS institution_security_policies (
    institution_id TEXT PRIMARY KEY,
    max_tab_switches INTEGER NOT NULL DEFAULT 3,
    frame_poll_interval_seconds INTEGER NOT NULL DEFAULT 15,
    mandatory_fullscreen INTEGER NOT NULL DEFAULT 1,
    require_access_code INTEGER NOT NULL DEFAULT 1,
    require_proctor_handshake INTEGER NOT NULL DEFAULT 1,
    auto_submit_on_violation_limit INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS global_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    platform_name TEXT NOT NULL DEFAULT 'ExamShield Pro',
    maintenance_mode INTEGER NOT NULL DEFAULT 0,
    public_registration_enabled INTEGER NOT NULL DEFAULT 1,
    default_passing_percent INTEGER NOT NULL DEFAULT 60,
    default_tab_switch_limit INTEGER NOT NULL DEFAULT 3,
    default_frame_poll_seconds INTEGER NOT NULL DEFAULT 15,
    email_alerts_enabled INTEGER NOT NULL DEFAULT 1,
    telegram_alerts_enabled INTEGER NOT NULL DEFAULT 0,
    webhook_alerts_enabled INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS id_counters (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    student INTEGER NOT NULL DEFAULT 0,
    teacher INTEGER NOT NULL DEFAULT 0,
    admin INTEGER NOT NULL DEFAULT 0,
    super_admin INTEGER NOT NULL DEFAULT 0,
    ticket INTEGER NOT NULL DEFAULT 0,
    receipt INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS meta_migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
  );
`;

export function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function isEphemeralLocation(location: string): boolean {
  if (location === ':memory:') return true;
  const resolved = path.resolve(location);
  const tmpDir = path.resolve(os.tmpdir());
  return resolved === tmpDir || resolved.startsWith(tmpDir + path.sep) || resolved.startsWith('/tmp/');
}

export function atomicWriteFileSync(targetPath: string, data: string | Buffer): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tempPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, data);
  fs.renameSync(tempPath, targetPath);
}

export function openSqliteWithFallback(preferredPath: string): { db: DatabaseSync; location: string } {
  const candidates = Array.from(
    new Set(
      preferredPath === ':memory:'
        ? [':memory:']
        : [preferredPath, DEFAULT_DATABASE_PATH, ':memory:']
    )
  );

  let lastErr: unknown;
  for (const candidate of candidates) {
    try {
      if (candidate !== ':memory:') {
        fs.mkdirSync(path.dirname(candidate), { recursive: true });
      }
      const db = new DatabaseSync(candidate);
      if (candidate !== preferredPath) {
        logger.warn('sqlite_fallback_path_used', {
          preferredPath,
          activePath: candidate,
        });
      }
      return { db, location: candidate };
    } catch (err) {
      lastErr = err;
      logger.warn('sqlite_open_failed', {
        candidate,
        message: err instanceof Error ? err.message : 'unknown error',
      });
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Unable to initialize SQLite database.');
}

export function runInTransaction(db: DatabaseSync, fn: () => void): void {
  db.exec('BEGIN IMMEDIATE');
  try {
    fn();
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback failure if connection is already closed
    }
    throw err;
  }
}

export function pruneMissingIds(
  db: DatabaseSync,
  table: DataTableName,
  idColumn: 'id' | 'user_id',
  keepIds: Set<string>
): void {
  const existing = db.prepare(`SELECT ${idColumn} as pk FROM ${table}`).all() as Array<{ pk: string }>;
  const delStmt = db.prepare(`DELETE FROM ${table} WHERE ${idColumn} = ?`);
  for (const row of existing) {
    if (!keepIds.has(row.pk)) {
      delStmt.run(row.pk);
    }
  }
}
