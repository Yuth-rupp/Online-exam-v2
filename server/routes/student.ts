import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { rejectDuringMaintenance, requireAuth, type AuthedRequest } from '../middleware/auth.ts';
import { sendError } from '../middleware/errors.ts';
import { writeLimiter } from '../middleware/rateLimit.ts';
import { validateBody } from '../middleware/validate.ts';
import { broadcastEvent, updatePresence } from '../realtime.ts';
import { getState, newId, saveState, stripPassword } from '../store.ts';
import {
  computeSessionRemainingSeconds,
  finalizeSubmissionFromSession,
  isSessionExpired,
  validateAndRecordFlags,
} from '../services/examEngine.ts';
import { emitAudit, emitNotification } from '../services/events.ts';

export const studentRouter = Router();

const profileSchema = z.object({
  firstName: z.string().trim().min(1).max(60).optional(),
  lastName: z.string().trim().min(1).max(60).optional(),
  telegramUsername: z.string().trim().max(60).optional(),
});

studentRouter.patch('/profile', writeLimiter, requireAuth, validateBody(profileSchema), (req: AuthedRequest, res) => {
  const user = req.user!;
  if (req.body.firstName) user.firstName = req.body.firstName;
  if (req.body.lastName) user.lastName = req.body.lastName;
  user.fullName = `${user.firstName} ${user.lastName}`;
  if (req.body.telegramUsername !== undefined) user.telegramUsername = req.body.telegramUsername;
  saveState();
  broadcastEvent('STATE_INVALIDATED', { scope: 'users' });
  res.json({ user: stripPassword(user) });
});

studentRouter.post('/exams/:id/toggle-hidden', writeLimiter, requireAuth, (req: AuthedRequest, res) => {
  const state = getState();
  const examId = String(req.params.id);
  const list = new Set(state.hiddenExamIdsByUser[req.user!.id] || []);
  if (list.has(examId)) list.delete(examId);
  else list.add(examId);
  state.hiddenExamIdsByUser[req.user!.id] = Array.from(list);
  saveState();
  res.json({ hiddenExamIds: state.hiddenExamIdsByUser[req.user!.id] });
});

studentRouter.post('/exams/:id/unhide', writeLimiter, requireAuth, (req: AuthedRequest, res) => {
  const state = getState();
  const examId = String(req.params.id);
  const list = new Set(state.hiddenExamIdsByUser[req.user!.id] || []);
  list.delete(examId);
  state.hiddenExamIdsByUser[req.user!.id] = Array.from(list);
  saveState();
  res.json({ hiddenExamIds: state.hiddenExamIdsByUser[req.user!.id] });
});

// Notifications
studentRouter.post('/notifications/read-all', writeLimiter, requireAuth, (req: AuthedRequest, res) => {
  const state = getState();
  const uid = req.user!.id;
  state.notifications.forEach((n) => {
    if (!n.readByUserIds.includes(uid)) n.readByUserIds.push(uid);
  });
  saveState();
  res.json({ ok: true });
});

studentRouter.post('/notifications/:id/read', writeLimiter, requireAuth, (req: AuthedRequest, res) => {
  const state = getState();
  const notif = state.notifications.find((n) => n.id === String(req.params.id));
  if (notif && !notif.readByUserIds.includes(req.user!.id)) {
    notif.readByUserIds.push(req.user!.id);
    saveState();
  }
  res.json({ ok: true });
});

// Register proctor handshake key
const registerKeySchema = z.object({
  examId: z.string().min(1),
  accessCode: z.string().trim().max(32).optional(),
  cameraActive: z.boolean().optional(),
});

studentRouter.post(
  '/sessions/register-key',
  writeLimiter,
  requireAuth,
  rejectDuringMaintenance,
  validateBody(registerKeySchema),
  (req: AuthedRequest, res) => {
  const state = getState();
  const exam = state.exams.find((e) => e.id === req.body.examId);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  const accessCode = String(req.body.accessCode || '').toUpperCase();
  if (state.policy.requireAccessCode && exam.accessCode.toUpperCase() !== accessCode) {
    sendError(res, 403, 'INVALID_ACCESS_CODE', 'Invalid exam access code. Check your instructor announcement.');
    return;
  }

  const examQuestions = state.questions.filter((q) => q.examId === exam.id);
  let session = state.sessions.find(
    (s) => s.examId === exam.id && s.studentId === req.user!.id && s.status !== 'submitted' && s.status !== 'force_ended'
  );
  if (!session) {
    const now = new Date();
    const handshakeKey = `HK-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const autoUnlocked = !(exam.requiresHandshake && state.policy.requireProctorHandshake);
    session = {
      id: newId('ses'),
      examId: exam.id,
      studentId: req.user!.id,
      handshakeKey,
      status: autoUnlocked ? 'in_progress' : 'waiting_handshake',
      cameraActive: Boolean(req.body.cameraActive ?? true),
      lastHeartbeatAt: now.toISOString(),
      lastFrameLabel: req.body.cameraActive ? 'Camera feed active · Identity verified' : 'Simulated camera heartbeat',
      currentQuestionIndex: 0,
      totalQuestions: examQuestions.length,
      answeredCount: 0,
      timeRemainingSeconds: exam.durationMinutes * 60,
      expiresAt: autoUnlocked ? new Date(now.getTime() + exam.durationMinutes * 60_000).toISOString() : undefined,
      riskScore: 0,
      trustScore: 100,
      flags: [],
      draftAnswers: {},
      flaggedQuestionIds: [],
      warningsFromTeacher: [],
      startedAt: now.toISOString(),
      submittedAt: null,
    };
    state.sessions.unshift(session);
    saveState();
  }

  updatePresence(req.user!, session.status === 'in_progress' ? 'in_exam' : 'online', session.id, exam.id);
  broadcastEvent('PROCTOR_KEY_REGISTERED', {
    session,
    studentName: req.user!.fullName,
    examTitle: exam.title,
  });
  emitAudit(
    req.user!,
    'PROCTOR_KEY_REGISTERED',
    'ExamSession',
    session.id,
    `${req.user!.fullName} registered key ${session.handshakeKey} for ${exam.title}.`,
    { examId: exam.id, handshakeKey: session.handshakeKey },
    req.ip
  );
  emitNotification({
    targetRole: 'teacher',
    targetUserId: exam.teacherId,
    title: 'Proctor Handshake Waiting',
    message: `${req.user!.fullName} (${req.user!.institutionalId}) entered ${exam.title} (Key ${session.handshakeKey}).`,
    severity: 'warning',
  });

  res.json({ session, serverNow: new Date().toISOString() });
});

// Heartbeat with server-authoritative remaining seconds
const heartbeatSchema = z.object({
  cameraActive: z.boolean().optional(),
  frameLabel: z.string().max(120).optional(),
});

studentRouter.post('/sessions/:id/heartbeat', writeLimiter, requireAuth, validateBody(heartbeatSchema), (req: AuthedRequest, res) => {
  const state = getState();
  const session = state.sessions.find((s) => s.id === String(req.params.id));
  if (!session) {
    sendError(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
    return;
  }
  if (session.studentId !== req.user!.id && !['teacher', 'admin', 'super_admin'].includes(req.user!.role)) {
    sendError(res, 403, 'FORBIDDEN', 'Cannot send heartbeats for another student session.');
    return;
  }
  const nowMs = Date.now();
  session.lastHeartbeatAt = new Date(nowMs).toISOString();
  session.cameraActive = Boolean(req.body.cameraActive ?? session.cameraActive);
  session.lastFrameLabel = req.body.frameLabel || 'Camera heartbeat active · Face centered';
  session.timeRemainingSeconds = computeSessionRemainingSeconds(session, nowMs);
  saveState();

  updatePresence(req.user!, session.status === 'submitted' ? 'online' : 'in_exam', session.id, session.examId);
  broadcastEvent('STUDENT_FRAME_SUBMITTED', {
    sessionId: session.id,
    lastHeartbeatAt: session.lastHeartbeatAt,
    lastFrameLabel: session.lastFrameLabel,
    cameraActive: session.cameraActive,
    timeRemainingSeconds: session.timeRemainingSeconds,
    serverNow: new Date(nowMs).toISOString(),
  });
  res.json({ ok: true, timeRemainingSeconds: session.timeRemainingSeconds, serverNow: new Date(nowMs).toISOString() });
});

// Autosave progress with server-authoritative deadline enforcement
const progressSchema = z.object({
  currentQuestionIndex: z.number().int().min(0).max(500).optional(),
  draftAnswers: z.record(z.string(), z.string().max(20000)).optional(),
  flaggedQuestionIds: z.array(z.string()).max(200).optional(),
});

studentRouter.post('/sessions/:id/progress', writeLimiter, requireAuth, validateBody(progressSchema), (req: AuthedRequest, res) => {
  const state = getState();
  const session = state.sessions.find((s) => s.id === String(req.params.id));
  if (!session) {
    sendError(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
    return;
  }
  if (session.studentId !== req.user!.id && !['teacher', 'admin', 'super_admin'].includes(req.user!.role)) {
    sendError(res, 403, 'FORBIDDEN', 'Cannot modify another student session.');
    return;
  }
  if (session.status !== 'in_progress' && session.status !== 'flagged') {
    sendError(res, 409, 'SESSION_LOCKED', 'Session is no longer accepting answers.');
    return;
  }

  // Enforce server-authoritative deadline + grace period
  if (isSessionExpired(session)) {
    const submission = finalizeSubmissionFromSession(
      session.id,
      session.examId,
      session.studentId,
      session.draftAnswers,
      false,
      'Automatically submitted when the server-verified exam timer expired.'
    );
    broadcastEvent('EXAM_STREAM_EVENT', { eventType: 'submitted', sessionId: session.id, session, submission });
    sendError(res, 410, 'EXAM_EXPIRED', 'Exam timer expired. Your saved answers were automatically submitted.', {
      submission,
    });
    return;
  }

  if (req.body.currentQuestionIndex !== undefined) {
    session.currentQuestionIndex = req.body.currentQuestionIndex;
  }
  if (req.body.draftAnswers) {
    session.draftAnswers = req.body.draftAnswers;
    session.answeredCount = Object.values(session.draftAnswers).filter((v) => String(v || '').trim().length > 0).length;
  }
  if (req.body.flaggedQuestionIds) {
    session.flaggedQuestionIds = req.body.flaggedQuestionIds;
  }
  session.timeRemainingSeconds = computeSessionRemainingSeconds(session);
  saveState();

  broadcastEvent('EXAM_STREAM_EVENT', {
    eventType: 'progress',
    sessionId: session.id,
    session,
    serverNow: new Date().toISOString(),
  });
  res.json({ session, savedAt: new Date().toISOString(), serverNow: new Date().toISOString() });
});

// Single or batched integrity flags (validated, classified, de-duplicated server-side)
const flagItemSchema = z.object({
  type: z.enum(['tab_switch', 'window_blur', 'fullscreen_exit', 'clipboard_attempt']),
  message: z.string().trim().min(1).max(180),
  clientTimestamp: z.string().optional(),
});

const flagPayloadSchema = z.union([
  flagItemSchema,
  z.object({ events: z.array(flagItemSchema).min(1).max(10) }),
]);

studentRouter.post('/sessions/:id/flag', writeLimiter, requireAuth, validateBody(flagPayloadSchema), (req: AuthedRequest, res) => {
  const state = getState();
  const session = state.sessions.find((s) => s.id === String(req.params.id));
  if (!session) {
    sendError(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
    return;
  }
  if (session.studentId !== req.user!.id && !['teacher', 'admin', 'super_admin'].includes(req.user!.role)) {
    sendError(res, 403, 'FORBIDDEN', 'Cannot record flags on another student session.');
    return;
  }
  const items = 'events' in req.body ? req.body.events : [req.body];
  let result;
  try {
    result = validateAndRecordFlags(session, items);
  } catch {
    sendError(res, 409, 'SESSION_NOT_ACTIVE', 'Integrity flags are only accepted for active exam sessions.');
    return;
  }

  if (result.accepted.length > 0) {
    const exam = state.exams.find((e) => e.id === session.examId);
    const student = state.users.find((u) => u.id === session.studentId);
    const latest = result.accepted[0];

    broadcastEvent('EXAM_STREAM_EVENT', {
      eventType: 'flag',
      sessionId: session.id,
      session,
      flag: latest,
      flags: result.accepted,
    });
    emitAudit(
      student || req.user!,
      'EXAM_FLAG_RECORDED',
      'ExamSession',
      session.id,
      `${student?.fullName || 'Student'} triggered ${latest.type} (${latest.severity}): ${latest.message}`,
      { flagType: latest.type, severity: latest.severity, trustScore: session.trustScore, riskScore: session.riskScore },
      req.ip
    );
    emitNotification({
      targetRole: 'teacher',
      targetUserId: exam?.teacherId ?? null,
      title: latest.severity === 'critical' ? 'Critical Integrity Signal' : 'Integrity Flag Recorded',
      message: `${student?.fullName || 'Student'}: ${latest.message} (Risk ${session.riskScore}%).`,
      severity: latest.severity === 'critical' ? 'critical' : 'warning',
    });

    const criticalCount = session.flags.filter(
      (f) => f.type === 'tab_switch' || f.severity === 'critical'
    ).length;
    if (
      state.policy.autoSubmitOnViolationLimit &&
      criticalCount >= state.policy.maxTabSwitches &&
      session.status !== 'submitted' &&
      session.status !== 'force_ended'
    ) {
      const reason = 'Auto-submitted after reaching integrity violation limit.';
      const submission = finalizeSubmissionFromSession(
        session.id,
        session.examId,
        session.studentId,
        session.draftAnswers,
        true,
        reason
      );
      if (student) {
        updatePresence(student, 'online', null, null);
      }
      broadcastEvent('SESSION_FORCE_ENDED', {
        sessionId: session.id,
        session,
        submission,
        reason,
      });
      emitAudit(
        student || req.user!,
        'SESSION_AUTO_SUBMITTED',
        'ExamSession',
        session.id,
        `${student?.fullName || 'Student'} reached the violation limit (${criticalCount}/${state.policy.maxTabSwitches}) and was auto-submitted.`,
        { criticalCount, maxTabSwitches: state.policy.maxTabSwitches, receiptCode: submission.receiptCode },
        req.ip
      );
      emitNotification({
        targetRole: 'teacher',
        targetUserId: exam?.teacherId ?? null,
        title: 'Session Auto-Submitted (Violation Limit)',
        message: `${student?.fullName || 'Student'} reached ${criticalCount}/${state.policy.maxTabSwitches} critical flags in ${exam?.title || 'exam'}.`,
        severity: 'critical',
      });
      res.json({
        session,
        submission,
        autoSubmitted: true,
        flag: result.accepted[0] ?? null,
        acceptedCount: result.accepted.length,
        deduplicatedCount: result.deduplicated,
      });
      return;
    }
  }

  res.json({
    session,
    flag: result.accepted[0] ?? null,
    acceptedCount: result.accepted.length,
    deduplicatedCount: result.deduplicated,
    autoSubmitted: false,
  });
});

// Submit answers with server-authoritative timer verification
const submitSchema = z.object({
  answers: z.record(z.string(), z.string().max(20000)).optional(),
});

studentRouter.post('/sessions/:id/submit', writeLimiter, requireAuth, validateBody(submitSchema), (req: AuthedRequest, res) => {
  const state = getState();
  const session = state.sessions.find((s) => s.id === String(req.params.id));
  if (!session) {
    sendError(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
    return;
  }
  if (session.studentId !== req.user!.id && !['teacher', 'admin', 'super_admin'].includes(req.user!.role)) {
    sendError(res, 403, 'FORBIDDEN', 'Cannot submit another student session.');
    return;
  }
  if (session.status === 'submitted' || session.status === 'force_ended') {
    const existing = state.submissions.find((s) => s.sessionId === session.id);
    if (existing) {
      res.json({ submission: existing, session });
      return;
    }
  }
  const late = isSessionExpired(session);
  const answers = late ? session.draftAnswers : req.body.answers || session.draftAnswers;
  const submission = finalizeSubmissionFromSession(
    session.id,
    session.examId,
    session.studentId,
    answers,
    false,
    late ? 'Submitted after deadline; graded from last server-saved snapshot.' : undefined
  );
  const exam = state.exams.find((e) => e.id === session.examId);
  updatePresence(req.user!, 'online', null, null);
  broadcastEvent('EXAM_STREAM_EVENT', { eventType: 'submitted', sessionId: session.id, session, submission });
  emitAudit(
    req.user!,
    'SUBMISSION_CREATED',
    'Submission',
    submission.id,
    `${req.user!.fullName} submitted ${exam?.title || 'exam'} (${submission.receiptCode}).`,
    { receiptCode: submission.receiptCode, late },
    req.ip
  );
  emitNotification({
    targetRole: 'teacher',
    targetUserId: exam?.teacherId ?? null,
    title: submission.status === 'pending_review' ? 'New Submission Needs Grading' : 'Exam Completed',
    message: `${req.user!.fullName} submitted ${exam?.title || 'exam'} (${submission.receiptCode}).`,
    severity: submission.status === 'pending_review' ? 'warning' : 'success',
  });
  res.json({ submission, session, late });
});

// Support tickets creation
const ticketSchema = z.object({
  category: z.enum(['Technical', 'Exam Access', 'Grading Dispute', 'Account']).optional(),
  subject: z.string().trim().min(3, 'Subject must be at least 3 characters.').max(140),
  message: z.string().trim().min(5, 'Message must be at least 5 characters.').max(2000),
});

studentRouter.post('/tickets', writeLimiter, requireAuth, validateBody(ticketSchema), (req: AuthedRequest, res) => {
  const state = getState();
  state.idCounters.ticket += 1;
  const ticket = {
    id: newId('tkt'),
    ticketCode: `TKT-2026-${String(state.idCounters.ticket).padStart(4, '0')}`,
    requesterId: req.user!.id,
    category: req.body.category || 'Technical',
    subject: req.body.subject,
    message: req.body.message,
    status: 'open' as const,
    resolutionNote: '',
    resolvedBy: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  state.tickets.unshift(ticket);
  saveState();
  emitNotification({
    targetRole: 'admin',
    title: `New Support Ticket ${ticket.ticketCode}`,
    message: `${req.user!.fullName}: ${ticket.subject}`,
    severity: 'info',
  });
  emitAudit(req.user!, 'TICKET_CREATED', 'SupportTicket', ticket.id, `Opened ${ticket.ticketCode}: ${ticket.subject}`, {}, req.ip);
  broadcastEvent('STATE_INVALIDATED', { scope: 'tickets' });
  res.status(201).json({ ticket });
});
