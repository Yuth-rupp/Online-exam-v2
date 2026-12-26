import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { rejectDuringMaintenance, requireAuth, type AuthedRequest } from '../middleware/auth.ts';
import { sendError } from '../middleware/errors.ts';
import { writeLimiter } from '../middleware/rateLimit.ts';
import { validateBody } from '../middleware/validate.ts';
import { broadcastEvent, updatePresence } from '../realtime.ts';
import {
  canManageSession,
  getInstitutionIdForExam,
  getInstitutionIdForSession,
  getPolicyForInstitution,
  isExamVisibleToStudent,
  isNotificationVisibleToUser,
} from '../services/access.ts';
import {
  computeSessionRemainingSeconds,
  finalizeSubmissionFromSession,
  isSessionExpired,
  validateAndRecordFlags,
} from '../services/examEngine.ts';
import { emitAudit, emitNotification } from '../services/events.ts';
import {
  CAMERA_STATE_LABELS,
  getSessionSnapshotMeta,
  recordSessionSnapshot,
  SNAPSHOT_MAX_FRAMES_PER_SESSION,
  SNAPSHOT_RETENTION_MINUTES,
  validateSnapshotDataUrl,
} from '../services/proctorSnapshots.ts';
import { getState, newId, saveSessionHeartbeat, saveSessionProgress, saveState, stripPassword } from '../store.ts';
import type { CameraState } from '../types.ts';

export const studentRouter = Router();

const profileSchema = z.object({
  firstName: z.string().trim().min(1).max(60).optional(),
  lastName: z.string().trim().min(1).max(60).optional(),
  telegramUsername: z.string().trim().max(60).optional(),
});

studentRouter.patch('/profile', requireAuth, writeLimiter, validateBody(profileSchema), (req: AuthedRequest, res) => {
  const user = req.user!;
  if (req.body.firstName) user.firstName = req.body.firstName;
  if (req.body.lastName) user.lastName = req.body.lastName;
  user.fullName = `${user.firstName} ${user.lastName}`;
  if (req.body.telegramUsername !== undefined) user.telegramUsername = req.body.telegramUsername;
  saveState();
  broadcastEvent(
    'STATE_INVALIDATED',
    { scope: 'users' },
    {
      targetUserId: user.id,
      targetRoles: ['admin', 'super_admin'],
      targetInstitutionId: user.institutionId || null,
      targetDepartmentId: user.departmentId || null,
    }
  );
  res.json({ user: stripPassword(user) });
});

studentRouter.post('/exams/:id/toggle-hidden', requireAuth, writeLimiter, (req: AuthedRequest, res) => {
  const state = getState();
  const examId = String(req.params.id);
  const exam = state.exams.find((e) => e.id === examId);
  if (!exam) {
    sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
    return;
  }
  if (req.user!.role === 'student' && !isExamVisibleToStudent(state, req.user!, exam)) {
    sendError(res, 403, 'FORBIDDEN', 'You do not have access to this exam.');
    return;
  }
  const list = new Set(state.hiddenExamIdsByUser[req.user!.id] || []);
  if (list.has(examId)) list.delete(examId);
  else list.add(examId);
  state.hiddenExamIdsByUser[req.user!.id] = Array.from(list);
  saveState();
  res.json({ hiddenExamIds: state.hiddenExamIdsByUser[req.user!.id] });
});

studentRouter.post('/exams/:id/unhide', requireAuth, writeLimiter, (req: AuthedRequest, res) => {
  const state = getState();
  const examId = String(req.params.id);
  const list = new Set(state.hiddenExamIdsByUser[req.user!.id] || []);
  list.delete(examId);
  state.hiddenExamIdsByUser[req.user!.id] = Array.from(list);
  saveState();
  res.json({ hiddenExamIds: state.hiddenExamIdsByUser[req.user!.id] });
});

// Notifications (scoped strictly to notifications visible to the caller)
studentRouter.post('/notifications/read-all', requireAuth, writeLimiter, (req: AuthedRequest, res) => {
  const state = getState();
  const user = req.user!;
  let changed = false;
  state.notifications.forEach((n) => {
    if (isNotificationVisibleToUser(state, user, n) && !n.readByUserIds.includes(user.id)) {
      n.readByUserIds.push(user.id);
      changed = true;
    }
  });
  if (changed) saveState();
  res.json({ ok: true });
});

studentRouter.post('/notifications/:id/read', requireAuth, writeLimiter, (req: AuthedRequest, res) => {
  const state = getState();
  const user = req.user!;
  const notif = state.notifications.find((n) => n.id === String(req.params.id));
  if (!notif || !isNotificationVisibleToUser(state, user, notif)) {
    sendError(res, 404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
    return;
  }
  if (!notif.readByUserIds.includes(user.id)) {
    notif.readByUserIds.push(user.id);
    saveState();
  }
  res.json({ ok: true });
});

const cameraStateSchema = z.enum(['on', 'blocked', 'not_found', 'disconnected', 'off']);

// Register proctor handshake key
const registerKeySchema = z.object({
  examId: z.string().min(1),
  accessCode: z.string().trim().max(32).optional(),
  cameraActive: z.boolean().optional(),
  cameraState: cameraStateSchema.optional(),
});

studentRouter.post(
  '/sessions/register-key',
  requireAuth,
  writeLimiter,
  rejectDuringMaintenance,
  validateBody(registerKeySchema),
  (req: AuthedRequest, res) => {
    const state = getState();
    const exam = state.exams.find((e) => e.id === req.body.examId);
    if (!exam) {
      sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
      return;
    }
    const examInstId = getInstitutionIdForExam(state, exam);
    if (req.user!.institutionId && examInstId && req.user!.institutionId !== examInstId && req.user!.role !== 'super_admin') {
      sendError(res, 403, 'FORBIDDEN', 'This exam belongs to another institution.');
      return;
    }
    if (exam.status !== 'live' && req.user!.role === 'student') {
      sendError(res, 403, 'EXAM_NOT_LIVE', 'This exam is not currently open for entry.');
      return;
    }

    const policy = getPolicyForInstitution(state, examInstId);
    const accessCode = String(req.body.accessCode || '').toUpperCase();
    if (policy.requireAccessCode && exam.accessCode.toUpperCase() !== accessCode) {
      sendError(res, 403, 'INVALID_ACCESS_CODE', 'Invalid exam access code. Check your instructor announcement.');
      return;
    }

    const alreadyCompleted = state.sessions.find(
      (s) =>
        s.examId === exam.id &&
        s.studentId === req.user!.id &&
        (s.status === 'submitted' || s.status === 'force_ended')
    );
    if (alreadyCompleted && req.user!.role === 'student') {
      sendError(res, 409, 'ALREADY_SUBMITTED', 'You have already completed this exam.');
      return;
    }

    const examQuestions = state.questions.filter((q) => q.examId === exam.id);
    let session = state.sessions.find(
      (s) => s.examId === exam.id && s.studentId === req.user!.id && s.status !== 'submitted' && s.status !== 'force_ended'
    );
    if (!session) {
      const now = new Date();
      const handshakeKey = `HK-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const autoUnlocked = !(exam.requiresHandshake && policy.requireProctorHandshake);
      const initialCameraState: CameraState =
        (req.body.cameraState as CameraState | undefined) || (req.body.cameraActive ? 'on' : 'off');
      session = {
        id: newId('ses'),
        examId: exam.id,
        studentId: req.user!.id,
        handshakeKey,
        status: autoUnlocked ? 'in_progress' : 'waiting_handshake',
        cameraActive: initialCameraState === 'on',
        cameraState: initialCameraState,
        lastHeartbeatAt: now.toISOString(),
        lastFrameLabel: CAMERA_STATE_LABELS[initialCameraState],
        lastSnapshotAt: null,
        snapshotCount: 0,
        currentQuestionIndex: 0,
        totalQuestions: examQuestions.length,
        answeredCount: 0,
        timeRemainingSeconds: exam.durationMinutes * 60,
        expiresAt: autoUnlocked ? new Date(now.getTime() + exam.durationMinutes * 60_000).toISOString() : undefined,
        riskScore: 0,
        trustScore: 100,
        flags: [],
        draftAnswers: {},
        draftRevision: 0,
        flaggedQuestionIds: [],
        warningsFromTeacher: [],
        startedAt: now.toISOString(),
        submittedAt: null,
      };
      state.sessions.unshift(session);
      saveState();
    }

    updatePresence(req.user!, session.status === 'in_progress' ? 'in_exam' : 'online', session.id, exam.id);
    const target = {
      targetUserId: session.studentId,
      targetExamOwnerId: exam.teacherId,
      targetRoles: ['admin', 'super_admin'] as const,
      targetInstitutionId: examInstId || null,
      targetDepartmentId: exam.departmentId || null,
    };
    broadcastEvent(
      'PROCTOR_KEY_REGISTERED',
      {
        session,
        studentName: req.user!.fullName,
        examTitle: exam.title,
      },
      { ...target, targetRoles: [...target.targetRoles] }
    );
    emitAudit(
      req.user!,
      'PROCTOR_KEY_REGISTERED',
      'ExamSession',
      session.id,
      `${req.user!.fullName} registered key ${session.handshakeKey} for ${exam.title}.`,
      { examId: exam.id, handshakeKey: session.handshakeKey },
      req.ip,
      { institutionId: examInstId || null, departmentId: exam.departmentId || null }
    );
    emitNotification({
      targetRole: 'teacher',
      targetUserId: exam.teacherId,
      institutionId: examInstId || null,
      departmentId: exam.departmentId || null,
      title: 'Proctor Handshake Waiting',
      message: `${req.user!.fullName} (${req.user!.institutionalId}) entered ${exam.title} (Key ${session.handshakeKey}).`,
      severity: 'warning',
    });

    res.json({ session, serverNow: new Date().toISOString() });
  }
);

// Heartbeat with server-authoritative remaining seconds
const heartbeatSchema = z.object({
  cameraActive: z.boolean().optional(),
  cameraState: cameraStateSchema.optional(),
  frameLabel: z.string().max(120).optional(),
});

studentRouter.post('/sessions/:id/heartbeat', requireAuth, writeLimiter, validateBody(heartbeatSchema), (req: AuthedRequest, res) => {
  const state = getState();
  const session = state.sessions.find((s) => s.id === String(req.params.id));
  if (!session) {
    sendError(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
    return;
  }
  if (session.studentId !== req.user!.id && !canManageSession(state, req.user!, session)) {
    sendError(res, 403, 'FORBIDDEN', 'Cannot send heartbeats for another student session.');
    return;
  }
  if (session.status === 'submitted' || session.status === 'force_ended') {
    sendError(res, 409, 'SESSION_LOCKED', 'Session has already ended.');
    return;
  }
  const exam = state.exams.find((e) => e.id === session.examId);
  const instId = getInstitutionIdForSession(state, session);
  const nowMs = Date.now();
  const nextCameraState: CameraState =
    (req.body.cameraState as CameraState | undefined) ||
    (req.body.cameraActive !== undefined
      ? req.body.cameraActive
        ? 'on'
        : 'off'
      : session.cameraState || (session.cameraActive ? 'on' : 'off'));
  session.lastHeartbeatAt = new Date(nowMs).toISOString();
  session.cameraState = nextCameraState;
  session.cameraActive = nextCameraState === 'on';
  session.lastFrameLabel = req.body.frameLabel || CAMERA_STATE_LABELS[nextCameraState];
  session.timeRemainingSeconds = computeSessionRemainingSeconds(session, nowMs);
  saveSessionHeartbeat(session);

  const meta = getSessionSnapshotMeta(session.id, nowMs);
  session.lastSnapshotAt = meta.lastCapturedAt;
  session.snapshotCount = meta.count;

  const presenceState =
    session.status === 'in_progress' || session.status === 'flagged' ? 'in_exam' : 'online';
  updatePresence(req.user!, presenceState, session.id, session.examId);
  broadcastEvent(
    'STUDENT_FRAME_SUBMITTED',
    {
      sessionId: session.id,
      lastHeartbeatAt: session.lastHeartbeatAt,
      lastFrameLabel: session.lastFrameLabel,
      cameraActive: session.cameraActive,
      cameraState: session.cameraState,
      lastSnapshotAt: meta.lastCapturedAt,
      snapshotCount: meta.count,
      timeRemainingSeconds: session.timeRemainingSeconds,
      serverNow: new Date(nowMs).toISOString(),
    },
    {
      targetUserId: session.studentId,
      targetExamOwnerId: exam?.teacherId ?? null,
      targetRoles: ['admin', 'super_admin'],
      targetInstitutionId: instId || null,
      targetDepartmentId: exam?.departmentId || null,
    }
  );
  res.json({
    ok: true,
    cameraState: session.cameraState,
    timeRemainingSeconds: session.timeRemainingSeconds,
    serverNow: new Date(nowMs).toISOString(),
  });
});

// Upload compressed webcam snapshot or report honest camera state (student owner only)
const snapshotSchema = z.object({
  cameraState: cameraStateSchema,
  imageDataUrl: z.string().max(110_000).optional(),
  frameLabel: z.string().trim().max(120).optional(),
});

studentRouter.post('/sessions/:id/snapshot', requireAuth, writeLimiter, validateBody(snapshotSchema), (req: AuthedRequest, res) => {
  const state = getState();
  const session = state.sessions.find((s) => s.id === String(req.params.id));
  if (!session) {
    sendError(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
    return;
  }
  if (session.studentId !== req.user!.id) {
    sendError(res, 403, 'FORBIDDEN', 'Only the student owning this session can submit camera snapshots.');
    return;
  }
  if (session.status === 'submitted' || session.status === 'force_ended') {
    sendError(res, 409, 'SESSION_LOCKED', 'Session has already ended.');
    return;
  }

  const exam = state.exams.find((e) => e.id === session.examId);
  const instId = getInstitutionIdForSession(state, session);
  const nowMs = Date.now();

  if (
    (session.status === 'in_progress' || session.status === 'flagged') &&
    isSessionExpired(session, nowMs)
  ) {
    const submission = finalizeSubmissionFromSession(
      session.id,
      session.examId,
      session.studentId,
      session.draftAnswers,
      false,
      'Automatically submitted when the server-verified exam timer expired.'
    );
    broadcastEvent(
      'EXAM_STREAM_EVENT',
      { eventType: 'submitted', sessionId: session.id, session, submission },
      {
        targetUserId: session.studentId,
        targetExamOwnerId: exam?.teacherId ?? null,
        targetRoles: ['admin', 'super_admin'],
        targetInstitutionId: instId || null,
        targetDepartmentId: exam?.departmentId || null,
      }
    );
    sendError(res, 410, 'EXAM_EXPIRED', 'Exam timer expired. Your saved answers were automatically submitted.', {
      submission,
    });
    return;
  }

  const nextCameraState = req.body.cameraState as CameraState;
  let lastSnapshotAt: string | null = getSessionSnapshotMeta(session.id, nowMs).lastCapturedAt;
  let snapshotCount = getSessionSnapshotMeta(session.id, nowMs).count;

  if (nextCameraState === 'on') {
    const validated = validateSnapshotDataUrl(req.body.imageDataUrl);
    if (!validated.ok) {
      sendError(res, 400, 'INVALID_SNAPSHOT', validated.error);
      return;
    }
    const stored = recordSessionSnapshot({
      sessionId: session.id,
      dataUrl: validated.dataUrl,
      mimeType: validated.mimeType,
      byteSize: validated.byteSize,
      nowMs,
    });
    lastSnapshotAt = stored.frame.capturedAt;
    snapshotCount = stored.frameCount;
  }

  session.lastHeartbeatAt = new Date(nowMs).toISOString();
  session.cameraState = nextCameraState;
  session.cameraActive = nextCameraState === 'on';
  session.lastFrameLabel = req.body.frameLabel || CAMERA_STATE_LABELS[nextCameraState];
  session.lastSnapshotAt = lastSnapshotAt;
  session.snapshotCount = snapshotCount;
  session.timeRemainingSeconds = computeSessionRemainingSeconds(session, nowMs);
  saveSessionHeartbeat(session);

  const presenceState =
    session.status === 'in_progress' || session.status === 'flagged' ? 'in_exam' : 'online';
  updatePresence(req.user!, presenceState, session.id, session.examId);

  // Broadcast metadata ONLY — never send image bytes over SSE
  broadcastEvent(
    'STUDENT_FRAME_SUBMITTED',
    {
      sessionId: session.id,
      lastHeartbeatAt: session.lastHeartbeatAt,
      lastFrameLabel: session.lastFrameLabel,
      cameraActive: session.cameraActive,
      cameraState: session.cameraState,
      lastSnapshotAt,
      snapshotCount,
      timeRemainingSeconds: session.timeRemainingSeconds,
      serverNow: new Date(nowMs).toISOString(),
    },
    {
      targetUserId: session.studentId,
      targetExamOwnerId: exam?.teacherId ?? null,
      targetRoles: ['admin', 'super_admin'],
      targetInstitutionId: instId || null,
      targetDepartmentId: exam?.departmentId || null,
    }
  );

  res.json({
    ok: true,
    cameraState: nextCameraState,
    frameLabel: session.lastFrameLabel,
    lastSnapshotAt,
    snapshotCount,
    retentionMinutes: SNAPSHOT_RETENTION_MINUTES,
    maxFramesPerSession: SNAPSHOT_MAX_FRAMES_PER_SESSION,
    timeRemainingSeconds: session.timeRemainingSeconds,
    serverNow: new Date(nowMs).toISOString(),
  });
});

// Autosave progress with server-authoritative deadline enforcement
const progressSchema = z.object({
  currentQuestionIndex: z.number().int().min(0).max(500).optional(),
  draftAnswers: z.record(z.string(), z.string().max(20000)).optional(),
  flaggedQuestionIds: z.array(z.string()).max(200).optional(),
  clientRevision: z.number().int().min(0).max(1_000_000).optional(),
});

studentRouter.post('/sessions/:id/progress', requireAuth, writeLimiter, validateBody(progressSchema), (req: AuthedRequest, res) => {
  const state = getState();
  const session = state.sessions.find((s) => s.id === String(req.params.id));
  if (!session) {
    sendError(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
    return;
  }
  if (session.studentId !== req.user!.id && !canManageSession(state, req.user!, session)) {
    sendError(res, 403, 'FORBIDDEN', 'Cannot modify another student session.');
    return;
  }
  if (session.status !== 'in_progress' && session.status !== 'flagged') {
    sendError(res, 409, 'SESSION_LOCKED', 'Session is no longer accepting answers.');
    return;
  }

  const exam = state.exams.find((e) => e.id === session.examId);
  const instId = getInstitutionIdForSession(state, session);
  const sessionTarget = {
    targetUserId: session.studentId,
    targetExamOwnerId: exam?.teacherId ?? null,
    targetRoles: ['admin', 'super_admin'] as ('admin' | 'super_admin')[],
    targetInstitutionId: instId || null,
    targetDepartmentId: exam?.departmentId || null,
  };

  if (isSessionExpired(session)) {
    const submission = finalizeSubmissionFromSession(
      session.id,
      session.examId,
      session.studentId,
      session.draftAnswers,
      false,
      'Automatically submitted when the server-verified exam timer expired.'
    );
    broadcastEvent(
      'EXAM_STREAM_EVENT',
      { eventType: 'submitted', sessionId: session.id, session, submission },
      sessionTarget
    );
    sendError(res, 410, 'EXAM_EXPIRED', 'Exam timer expired. Your saved answers were automatically submitted.', {
      submission,
    });
    return;
  }

  const nowIso = new Date().toISOString();
  const currentRevision = session.draftRevision ?? 0;
  const clientRevision = req.body.clientRevision;

  // Reject stale out-of-order saves so older network retries never overwrite newer answers
  if (clientRevision !== undefined && clientRevision < currentRevision) {
    res.json({
      session,
      draftRevision: currentRevision,
      ignoredStale: true,
      savedAt: nowIso,
      serverNow: nowIso,
    });
    return;
  }

  // Exact retry of an already-applied revision is an idempotent no-op
  if (clientRevision !== undefined && currentRevision > 0 && clientRevision === currentRevision) {
    res.json({
      session,
      draftRevision: currentRevision,
      ignoredStale: false,
      savedAt: nowIso,
      serverNow: nowIso,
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
  session.draftRevision = clientRevision !== undefined ? clientRevision : currentRevision + 1;
  session.timeRemainingSeconds = computeSessionRemainingSeconds(session);
  saveSessionProgress(session);

  broadcastEvent(
    'EXAM_STREAM_EVENT',
    {
      eventType: 'progress',
      sessionId: session.id,
      session,
      serverNow: nowIso,
    },
    sessionTarget
  );
  res.json({
    session,
    draftRevision: session.draftRevision,
    ignoredStale: false,
    savedAt: nowIso,
    serverNow: nowIso,
  });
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

studentRouter.post('/sessions/:id/flag', requireAuth, writeLimiter, validateBody(flagPayloadSchema), (req: AuthedRequest, res) => {
  const state = getState();
  const session = state.sessions.find((s) => s.id === String(req.params.id));
  if (!session) {
    sendError(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
    return;
  }
  if (session.studentId !== req.user!.id && !canManageSession(state, req.user!, session)) {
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
    const instId = getInstitutionIdForSession(state, session);
    const policy = getPolicyForInstitution(state, instId);
    const latest = result.accepted[0];
    const sessionTarget = {
      targetUserId: session.studentId,
      targetExamOwnerId: exam?.teacherId ?? null,
      targetRoles: ['admin', 'super_admin'] as ('admin' | 'super_admin')[],
      targetInstitutionId: instId || null,
      targetDepartmentId: exam?.departmentId || null,
    };

    broadcastEvent(
      'EXAM_STREAM_EVENT',
      {
        eventType: 'flag',
        sessionId: session.id,
        session,
        flag: latest,
        flags: result.accepted,
      },
      sessionTarget
    );
    emitAudit(
      student || req.user!,
      'EXAM_FLAG_RECORDED',
      'ExamSession',
      session.id,
      `${student?.fullName || 'Student'} triggered ${latest.type} (${latest.severity}): ${latest.message}`,
      { flagType: latest.type, severity: latest.severity, trustScore: session.trustScore, riskScore: session.riskScore },
      req.ip,
      { institutionId: instId || null, departmentId: exam?.departmentId || null }
    );
    emitNotification({
      targetRole: 'teacher',
      targetUserId: exam?.teacherId ?? null,
      institutionId: instId || null,
      departmentId: exam?.departmentId || null,
      title: latest.severity === 'critical' ? 'Critical Integrity Signal' : 'Integrity Flag Recorded',
      message: `${student?.fullName || 'Student'}: ${latest.message} (Risk ${session.riskScore}%).`,
      severity: latest.severity === 'critical' ? 'critical' : 'warning',
    });

    const criticalCount = session.flags.filter(
      (f) => f.type === 'tab_switch' || f.severity === 'critical'
    ).length;
    if (
      policy.autoSubmitOnViolationLimit &&
      criticalCount >= policy.maxTabSwitches &&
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
      broadcastEvent(
        'SESSION_FORCE_ENDED',
        {
          sessionId: session.id,
          session,
          submission,
          reason,
        },
        sessionTarget
      );
      emitAudit(
        student || req.user!,
        'SESSION_AUTO_SUBMITTED',
        'ExamSession',
        session.id,
        `${student?.fullName || 'Student'} reached the violation limit (${criticalCount}/${policy.maxTabSwitches}) and was auto-submitted.`,
        { criticalCount, maxTabSwitches: policy.maxTabSwitches, receiptCode: submission.receiptCode },
        req.ip,
        { institutionId: instId || null, departmentId: exam?.departmentId || null }
      );
      emitNotification({
        targetRole: 'teacher',
        targetUserId: exam?.teacherId ?? null,
        institutionId: instId || null,
        departmentId: exam?.departmentId || null,
        title: 'Session Auto-Submitted (Violation Limit)',
        message: `${student?.fullName || 'Student'} reached ${criticalCount}/${policy.maxTabSwitches} critical flags in ${exam?.title || 'exam'}.`,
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

studentRouter.post('/sessions/:id/submit', requireAuth, writeLimiter, validateBody(submitSchema), (req: AuthedRequest, res) => {
  const state = getState();
  const session = state.sessions.find((s) => s.id === String(req.params.id));
  if (!session) {
    sendError(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
    return;
  }
  if (session.studentId !== req.user!.id && !canManageSession(state, req.user!, session)) {
    sendError(res, 403, 'FORBIDDEN', 'Cannot submit another student session.');
    return;
  }
  if (session.status === 'waiting_handshake') {
    sendError(res, 409, 'SESSION_NOT_STARTED', 'Wait for proctor approval before submitting this exam.');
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
  const instId = getInstitutionIdForSession(state, session);
  updatePresence(req.user!, 'online', null, null);
  broadcastEvent(
    'EXAM_STREAM_EVENT',
    { eventType: 'submitted', sessionId: session.id, session, submission },
    {
      targetUserId: session.studentId,
      targetExamOwnerId: exam?.teacherId ?? null,
      targetRoles: ['admin', 'super_admin'],
      targetInstitutionId: instId || null,
      targetDepartmentId: exam?.departmentId || null,
    }
  );
  emitAudit(
    req.user!,
    'SUBMISSION_CREATED',
    'Submission',
    submission.id,
    `${req.user!.fullName} submitted ${exam?.title || 'exam'} (${submission.receiptCode}).`,
    { receiptCode: submission.receiptCode, late },
    req.ip,
    { institutionId: instId || null, departmentId: exam?.departmentId || null }
  );
  emitNotification({
    targetRole: 'teacher',
    targetUserId: exam?.teacherId ?? null,
    institutionId: instId || null,
    departmentId: exam?.departmentId || null,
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

studentRouter.post('/tickets', requireAuth, writeLimiter, validateBody(ticketSchema), (req: AuthedRequest, res) => {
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
    institutionId: req.user!.institutionId || null,
    departmentId: req.user!.departmentId || null,
    title: `New Support Ticket ${ticket.ticketCode}`,
    message: `${req.user!.fullName}: ${ticket.subject}`,
    severity: 'info',
  });
  emitAudit(
    req.user!,
    'TICKET_CREATED',
    'SupportTicket',
    ticket.id,
    `Opened ${ticket.ticketCode}: ${ticket.subject}`,
    {},
    req.ip,
    { institutionId: req.user!.institutionId || null, departmentId: req.user!.departmentId || null }
  );
  broadcastEvent(
    'STATE_INVALIDATED',
    { scope: 'tickets' },
    {
      targetUserId: req.user!.id,
      targetRoles: ['admin', 'super_admin'],
      targetInstitutionId: req.user!.institutionId || null,
      targetDepartmentId: req.user!.departmentId || null,
    }
  );
  res.status(201).json({ ticket });
});
