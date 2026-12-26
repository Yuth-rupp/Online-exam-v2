import { getState, newId, saveSessionWithFlags, saveSubmissionAtomic } from '../store.ts';
import { clearSessionSnapshots } from './proctorSnapshots.ts';
import type { ExamSession, FlagSeverity, IntegrityFlag, Submission } from '../types.ts';

/** Small grace period after deadline for in-flight network saves (15 seconds). */
export const EXAM_GRACE_PERIOD_MS = 15_000;

/** Minimum gap between identical flag types from the same session to de-duplicate bursts. */
export const FLAG_DEDUP_WINDOW_MS = 3_000;

export function computeSessionRemainingSeconds(session: ExamSession, nowMs = Date.now()): number {
  if (!session.expiresAt) return Math.max(0, session.timeRemainingSeconds);
  const diffMs = new Date(session.expiresAt).getTime() - nowMs;
  return Math.max(0, Math.floor(diffMs / 1000));
}

export function isSessionExpired(session: ExamSession, nowMs = Date.now(), includeGrace = true): boolean {
  if (!session.expiresAt) return false;
  const deadline = new Date(session.expiresAt).getTime() + (includeGrace ? EXAM_GRACE_PERIOD_MS : 0);
  return nowMs > deadline;
}

export function classifyFlagSeverity(type: IntegrityFlag['type']): FlagSeverity {
  switch (type) {
    case 'tab_switch':
    case 'clipboard_attempt':
      return 'critical';
    case 'fullscreen_exit':
    case 'teacher_warning':
      return 'warning';
    case 'window_blur':
    default:
      return 'info';
  }
}

export function calculateRiskScore(flags: IntegrityFlag[]): number {
  let score = 0;
  for (const f of flags) {
    if (f.severity === 'critical') score += 18;
    else if (f.severity === 'warning') score += 10;
    else score += 5;
  }
  return Math.min(100, score);
}

export function calculateTrustScore(flags: IntegrityFlag[]): number {
  return Math.max(15, 100 - calculateRiskScore(flags));
}

export function validateAndRecordFlags(
  session: ExamSession,
  incoming: Array<{ type: Exclude<IntegrityFlag['type'], 'teacher_warning'>; message: string; clientTimestamp?: string }>,
  nowMs = Date.now()
): { accepted: IntegrityFlag[]; deduplicated: number } {
  if (session.status !== 'in_progress' && session.status !== 'flagged') {
    throw new Error('SESSION_NOT_ACTIVE');
  }

  const accepted: IntegrityFlag[] = [];
  let deduplicated = 0;

  for (const item of incoming.slice(0, 10)) {
    const duplicate = session.flags.find(
      (existing) =>
        existing.type === item.type &&
        Math.abs(nowMs - new Date(existing.timestamp).getTime()) < FLAG_DEDUP_WINDOW_MS
    );
    if (duplicate) {
      deduplicated += 1;
      continue;
    }
    const flag: IntegrityFlag = {
      id: newId('flg'),
      type: item.type,
      severity: classifyFlagSeverity(item.type),
      message: item.message.slice(0, 180),
      timestamp: new Date(nowMs).toISOString(),
      clientTimestamp: item.clientTimestamp,
    };
    session.flags.unshift(flag);
    accepted.push(flag);
  }

  if (accepted.length > 0) {
    if (session.flags.length > 100) session.flags.length = 100;
    session.riskScore = calculateRiskScore(session.flags);
    session.trustScore = calculateTrustScore(session.flags);
    if (session.status === 'in_progress') {
      session.status = 'flagged';
    }
    saveSessionWithFlags(session);
  }

  return { accepted, deduplicated };
}

export function finalizeSubmissionFromSession(
  sessionId: string | null,
  examId: string,
  studentId: string,
  answers: Record<string, string>,
  forced: boolean,
  reasonLabel?: string
): Submission {
  const state = getState();
  if (sessionId) {
    const existing = state.submissions.find((s) => s.sessionId === sessionId);
    if (existing) return existing;
  }
  const exam = state.exams.find((e) => e.id === examId);
  if (!exam) {
    throw new Error('EXAM_NOT_FOUND');
  }
  const questions = state.questions.filter((q) => q.examId === exam.id);
  let autoScore = 0;
  let maxScore = 0;
  let hasManual = false;

  for (const q of questions) {
    maxScore += q.points;
    const ans = String(answers[q.id] || '').trim();
    if (q.type === 'mcq') {
      if (ans && ans === String(q.correctAnswer || '').trim()) autoScore += q.points;
    } else {
      hasManual = true;
    }
  }

  const session = sessionId ? state.sessions.find((s) => s.id === sessionId) : undefined;
  const percentage = maxScore > 0 ? Math.round((autoScore / maxScore) * 100) : 0;
  state.idCounters.receipt += 1;
  const receiptCode = `RCP-2026-${state.idCounters.receipt}`;

  const submission: Submission = {
    id: newId('sub'),
    examId: exam.id,
    studentId,
    sessionId: session?.id ?? null,
    answers,
    autoScore,
    manualScore: 0,
    totalScore: autoScore,
    maxScore,
    percentage,
    passed: !hasManual && percentage >= exam.passingPercent,
    status: hasManual ? 'pending_review' : 'graded',
    rubricScores: {},
    feedback: hasManual
      ? ''
      : reasonLabel ||
        (forced
          ? 'Session ended by proctor; objective items auto-graded.'
          : 'Objective assessment auto-graded upon submission.'),
    flagCount: session?.flags.length ?? 0,
    submittedAt: new Date().toISOString(),
    gradedAt: hasManual ? null : new Date().toISOString(),
    gradedBy: null,
    receiptCode,
  };

  if (session) {
    session.status = forced ? 'force_ended' : 'submitted';
    session.submittedAt = submission.submittedAt;
    session.timeRemainingSeconds = 0;
    session.draftAnswers = answers;
    session.answeredCount = Object.values(answers).filter((v) => String(v || '').trim().length > 0).length;
  }
  try {
    saveSubmissionAtomic(submission, session ?? null, state.idCounters.receipt);
  } catch (err) {
    // Handle concurrent race on SQLite UNIQUE(session_id) index cleanly
    if (sessionId) {
      const winner = state.submissions.find((s) => s.sessionId === sessionId && s.id !== submission.id);
      if (winner) return winner;
    }
    throw err;
  }
  state.submissions.unshift(submission);
  if (sessionId) {
    clearSessionSnapshots(sessionId);
  }
  return submission;
}

/** Auto-submits any active exam sessions whose server deadline + grace period has elapsed. */
export function finalizeExpiredSessions(nowMs = Date.now()): Array<{ session: ExamSession; submission: Submission }> {
  const state = getState();
  const expired = state.sessions.filter(
    (s) => (s.status === 'in_progress' || s.status === 'flagged') && isSessionExpired(s, nowMs, true)
  );
  const finalized: Array<{ session: ExamSession; submission: Submission }> = [];
  for (const session of expired) {
    if (!state.exams.some((e) => e.id === session.examId)) continue;
    const submission = finalizeSubmissionFromSession(
      session.id,
      session.examId,
      session.studentId,
      session.draftAnswers,
      false,
      'Automatically submitted when the server-verified exam timer expired.'
    );
    finalized.push({ session, submission });
  }
  return finalized;
}
