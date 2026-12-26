import type { DatabaseSync } from 'node:sqlite';
import type { CameraState, CriterionScore, ExamSession, FlagSeverity, IntegrityFlag, Submission } from '../types.ts';
import { safeParseJson } from './schema.ts';

export function loadSessions(db: DatabaseSync): ExamSession[] {
  const flagsBySession = new Map<string, IntegrityFlag[]>();
  const flagRows = db
    .prepare('SELECT * FROM integrity_flags ORDER BY sort_order ASC')
    .all() as Array<Record<string, unknown>>;

  for (const r of flagRows) {
    const sid = String(r.session_id);
    const list = flagsBySession.get(sid) ?? [];
    list.push({
      id: String(r.id),
      type: String(r.type) as IntegrityFlag['type'],
      severity: String(r.severity) as FlagSeverity,
      message: String(r.message),
      timestamp: String(r.timestamp),
      ...(r.client_timestamp ? { clientTimestamp: String(r.client_timestamp) } : {}),
    });
    flagsBySession.set(sid, list);
  }

  return (
    db.prepare('SELECT * FROM exam_sessions ORDER BY sort_order ASC').all() as Array<Record<string, unknown>>
  ).map((r): ExamSession => {
    const id = String(r.id);
    return {
      id,
      examId: String(r.exam_id),
      studentId: String(r.student_id),
      handshakeKey: String(r.handshake_key),
      status: String(r.status) as ExamSession['status'],
      cameraActive: Boolean(r.camera_active),
      cameraState: (r.camera_state ? String(r.camera_state) : r.camera_active ? 'on' : 'off') as CameraState,
      lastHeartbeatAt: String(r.last_heartbeat_at),
      lastFrameLabel: String(r.last_frame_label || ''),
      currentQuestionIndex: Number(r.current_question_index || 0),
      totalQuestions: Number(r.total_questions || 0),
      answeredCount: Number(r.answered_count || 0),
      timeRemainingSeconds: Number(r.time_remaining_seconds || 0),
      ...(r.expires_at ? { expiresAt: String(r.expires_at) } : {}),
      riskScore: Number(r.risk_score || 0),
      trustScore: Number(r.trust_score ?? 100),
      flags: flagsBySession.get(id) ?? [],
      draftAnswers: safeParseJson<Record<string, string>>(r.draft_answers_json as string, {}),
      draftRevision: Number(r.draft_revision || 0),
      flaggedQuestionIds: safeParseJson<string[]>(r.flagged_question_ids_json as string, []),
      warningsFromTeacher: safeParseJson<ExamSession['warningsFromTeacher']>(r.warnings_json as string, []),
      startedAt: String(r.started_at),
      submittedAt: r.submitted_at ? String(r.submitted_at) : null,
    };
  });
}

function getUpsertSessionStmt(db: DatabaseSync) {
  return db.prepare(`
    INSERT INTO exam_sessions (
      id, exam_id, student_id, handshake_key, status, camera_active, camera_state,
      last_heartbeat_at, last_frame_label, current_question_index, total_questions,
      answered_count, time_remaining_seconds, expires_at, risk_score, trust_score,
      draft_answers_json, draft_revision, flagged_question_ids_json, warnings_json,
      started_at, submitted_at, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      exam_id = excluded.exam_id,
      student_id = excluded.student_id,
      handshake_key = excluded.handshake_key,
      status = excluded.status,
      camera_active = excluded.camera_active,
      camera_state = excluded.camera_state,
      last_heartbeat_at = excluded.last_heartbeat_at,
      last_frame_label = excluded.last_frame_label,
      current_question_index = excluded.current_question_index,
      total_questions = excluded.total_questions,
      answered_count = excluded.answered_count,
      time_remaining_seconds = excluded.time_remaining_seconds,
      expires_at = excluded.expires_at,
      risk_score = excluded.risk_score,
      trust_score = excluded.trust_score,
      draft_answers_json = excluded.draft_answers_json,
      draft_revision = excluded.draft_revision,
      flagged_question_ids_json = excluded.flagged_question_ids_json,
      warnings_json = excluded.warnings_json,
      started_at = excluded.started_at,
      submitted_at = excluded.submitted_at,
      sort_order = excluded.sort_order
  `);
}

function bindSession(stmt: ReturnType<DatabaseSync['prepare']>, s: ExamSession, sortOrder: number): void {
  stmt.run(
    s.id,
    s.examId,
    s.studentId,
    s.handshakeKey,
    s.status,
    s.cameraActive ? 1 : 0,
    s.cameraState || (s.cameraActive ? 'on' : 'off'),
    s.lastHeartbeatAt,
    s.lastFrameLabel || '',
    s.currentQuestionIndex || 0,
    s.totalQuestions || 0,
    s.answeredCount || 0,
    s.timeRemainingSeconds || 0,
    s.expiresAt || null,
    s.riskScore ?? 0,
    s.trustScore ?? 100,
    JSON.stringify(s.draftAnswers || {}),
    s.draftRevision ?? 0,
    JSON.stringify(s.flaggedQuestionIds || []),
    JSON.stringify(s.warningsFromTeacher || []),
    s.startedAt,
    s.submittedAt || null,
    sortOrder
  );
}

export function upsertSessionRow(db: DatabaseSync, session: ExamSession, sortOrder = 0): void {
  const stmt = getUpsertSessionStmt(db);
  bindSession(stmt, session, sortOrder);
}

/** Updates only heartbeat/presence fields on a single exam_sessions row. */
export function updateSessionHeartbeatRow(db: DatabaseSync, session: ExamSession): void {
  const result = db
    .prepare(`
      UPDATE exam_sessions
      SET last_heartbeat_at = ?,
          camera_active = ?,
          camera_state = ?,
          last_frame_label = ?,
          time_remaining_seconds = ?
      WHERE id = ?
    `)
    .run(
      session.lastHeartbeatAt,
      session.cameraActive ? 1 : 0,
      session.cameraState || (session.cameraActive ? 'on' : 'off'),
      session.lastFrameLabel || '',
      session.timeRemainingSeconds || 0,
      session.id
    );
  if (Number(result.changes || 0) === 0) {
    upsertSessionRow(db, session, 0);
  }
}

/** Updates only autosave/progress fields on a single exam_sessions row. */
export function updateSessionProgressRow(db: DatabaseSync, session: ExamSession): void {
  const result = db
    .prepare(`
      UPDATE exam_sessions
      SET current_question_index = ?,
          answered_count = ?,
          time_remaining_seconds = ?,
          draft_answers_json = ?,
          draft_revision = ?,
          flagged_question_ids_json = ?
      WHERE id = ?
    `)
    .run(
      session.currentQuestionIndex || 0,
      session.answeredCount || 0,
      session.timeRemainingSeconds || 0,
      JSON.stringify(session.draftAnswers || {}),
      session.draftRevision ?? 0,
      JSON.stringify(session.flaggedQuestionIds || []),
      session.id
    );
  if (Number(result.changes || 0) === 0) {
    upsertSessionRow(db, session, 0);
  }
}

/** Persists a single session row and its integrity flags. */
export function upsertSessionWithFlags(db: DatabaseSync, session: ExamSession): void {
  const existingSort = db
    .prepare('SELECT sort_order FROM exam_sessions WHERE id = ?')
    .get(session.id) as { sort_order?: number } | undefined;
  upsertSessionRow(db, session, existingSort?.sort_order ?? 0);

  const upsertFlag = db.prepare(`
    INSERT INTO integrity_flags (id, session_id, type, severity, message, timestamp, client_timestamp, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      session_id = excluded.session_id,
      type = excluded.type,
      severity = excluded.severity,
      message = excluded.message,
      timestamp = excluded.timestamp,
      client_timestamp = excluded.client_timestamp,
      sort_order = excluded.sort_order
  `);
  const flags = session.flags || [];
  flags.forEach((f, idx) => {
    upsertFlag.run(f.id, session.id, f.type, f.severity, f.message, f.timestamp, f.clientTimestamp || null, idx);
  });
  if (flags.length === 0) {
    db.prepare('DELETE FROM integrity_flags WHERE session_id = ?').run(session.id);
  } else {
    const placeholders = flags.map(() => '?').join(', ');
    db.prepare(`DELETE FROM integrity_flags WHERE session_id = ? AND id NOT IN (${placeholders})`).run(
      session.id,
      ...flags.map((f) => f.id)
    );
  }
}

export function saveSessions(
  db: DatabaseSync,
  sessions: ExamSession[],
  examIdSet: Set<string>
): Set<string> {
  const upsertSession = getUpsertSessionStmt(db);
  const upsertFlag = db.prepare(`
    INSERT INTO integrity_flags (id, session_id, type, severity, message, timestamp, client_timestamp, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      session_id = excluded.session_id,
      type = excluded.type,
      severity = excluded.severity,
      message = excluded.message,
      timestamp = excluded.timestamp,
      client_timestamp = excluded.client_timestamp,
      sort_order = excluded.sort_order
  `);

  const keepFlagIds = new Set<string>();
  sessions.forEach((s, idx) => {
    if (!examIdSet.has(s.examId)) return;
    bindSession(upsertSession, s, idx);
    (s.flags || []).forEach((f, fIdx) => {
      keepFlagIds.add(f.id);
      upsertFlag.run(f.id, s.id, f.type, f.severity, f.message, f.timestamp, f.clientTimestamp || null, fIdx);
    });
  });

  return keepFlagIds;
}

export function loadSubmissions(db: DatabaseSync): Submission[] {
  return (
    db.prepare('SELECT * FROM submissions ORDER BY sort_order ASC').all() as Array<Record<string, unknown>>
  ).map(
    (r): Submission => ({
      id: String(r.id),
      examId: String(r.exam_id),
      studentId: String(r.student_id),
      sessionId: r.session_id ? String(r.session_id) : null,
      answers: safeParseJson<Record<string, string>>(r.answers_json as string, {}),
      autoScore: Number(r.auto_score || 0),
      manualScore: Number(r.manual_score || 0),
      totalScore: Number(r.total_score || 0),
      maxScore: Number(r.max_score || 0),
      percentage: Number(r.percentage || 0),
      passed: Boolean(r.passed),
      status: String(r.status) as Submission['status'],
      rubricScores: safeParseJson<Record<string, CriterionScore[]>>(r.rubric_scores_json as string, {}),
      feedback: String(r.feedback || ''),
      flagCount: Number(r.flag_count || 0),
      submittedAt: String(r.submitted_at),
      gradedAt: r.graded_at ? String(r.graded_at) : null,
      gradedBy: r.graded_by ? String(r.graded_by) : null,
      receiptCode: String(r.receipt_code),
    })
  );
}

function getUpsertSubmissionStmt(db: DatabaseSync) {
  return db.prepare(`
    INSERT INTO submissions (
      id, exam_id, student_id, session_id, answers_json, auto_score, manual_score,
      total_score, max_score, percentage, passed, status, rubric_scores_json,
      feedback, flag_count, submitted_at, graded_at, graded_by, receipt_code, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      exam_id = excluded.exam_id,
      student_id = excluded.student_id,
      session_id = excluded.session_id,
      answers_json = excluded.answers_json,
      auto_score = excluded.auto_score,
      manual_score = excluded.manual_score,
      total_score = excluded.total_score,
      max_score = excluded.max_score,
      percentage = excluded.percentage,
      passed = excluded.passed,
      status = excluded.status,
      rubric_scores_json = excluded.rubric_scores_json,
      feedback = excluded.feedback,
      flag_count = excluded.flag_count,
      submitted_at = excluded.submitted_at,
      graded_at = excluded.graded_at,
      graded_by = excluded.graded_by,
      receipt_code = excluded.receipt_code,
      sort_order = excluded.sort_order
  `);
}

export function upsertSubmissionRow(
  db: DatabaseSync,
  sub: Submission,
  sessionFk: string | null,
  sortOrder = 0
): void {
  const stmt = getUpsertSubmissionStmt(db);
  stmt.run(
    sub.id,
    sub.examId,
    sub.studentId,
    sessionFk,
    JSON.stringify(sub.answers || {}),
    sub.autoScore || 0,
    sub.manualScore || 0,
    sub.totalScore || 0,
    sub.maxScore || 0,
    sub.percentage || 0,
    sub.passed ? 1 : 0,
    sub.status,
    JSON.stringify(sub.rubricScores || {}),
    sub.feedback || '',
    sub.flagCount || 0,
    sub.submittedAt,
    sub.gradedAt || null,
    sub.gradedBy || null,
    sub.receiptCode,
    sortOrder
  );
}

export function saveSubmissions(
  db: DatabaseSync,
  submissions: Submission[],
  examIdSet: Set<string>,
  sessionIdSet: Set<string>
): void {
  const upsertSubmission = getUpsertSubmissionStmt(db);
  submissions.forEach((sub, idx) => {
    if (!examIdSet.has(sub.examId)) return;
    const sessionFk = sub.sessionId && sessionIdSet.has(sub.sessionId) ? sub.sessionId : null;
    upsertSubmission.run(
      sub.id,
      sub.examId,
      sub.studentId,
      sessionFk,
      JSON.stringify(sub.answers || {}),
      sub.autoScore || 0,
      sub.manualScore || 0,
      sub.totalScore || 0,
      sub.maxScore || 0,
      sub.percentage || 0,
      sub.passed ? 1 : 0,
      sub.status,
      JSON.stringify(sub.rubricScores || {}),
      sub.feedback || '',
      sub.flagCount || 0,
      sub.submittedAt,
      sub.gradedAt || null,
      sub.gradedBy || null,
      sub.receiptCode,
      idx
    );
  });
}
