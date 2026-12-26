import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { gradeEssayWithAi, generateCohortSummaryWithAi } from '../gemini.ts';
import { requireAuth, type AuthedRequest } from '../middleware/auth.ts';
import { sendError } from '../middleware/errors.ts';
import { aiLimiter, proctorLimiter, writeLimiter } from '../middleware/rateLimit.ts';
import { requireRole } from '../middleware/rbac.ts';
import { sanitizeImageUrl, validateCsvAttachment } from '../middleware/security.ts';
import { validateBody } from '../middleware/validate.ts';
import { broadcastEvent } from '../realtime.ts';
import {
  canAdminAccessDepartment,
  canManageCourse,
  canManageExam,
  canManageQuestion,
  canManageSession,
  canManageSubmission,
  getInstitutionIdForCourse,
  getInstitutionIdForExam,
  getInstitutionIdForSession,
} from '../services/access.ts';
import { finalizeSubmissionFromSession } from '../services/examEngine.ts';
import { emitAudit, emitNotification } from '../services/events.ts';
import {
  getSessionSnapshots,
  SNAPSHOT_MAX_FRAMES_PER_SESSION,
  SNAPSHOT_RETENTION_MINUTES,
} from '../services/proctorSnapshots.ts';
import { getState, newId, saveState } from '../store.ts';
import type { CriterionScore } from '../types.ts';

export const teacherRouter = Router();

// Approve proctor handshake key (starts the server-authoritative timer).
// Self-approval / selfSimulate is strictly removed; only the exam's teacher, a scoped admin, or super_admin may approve.
teacherRouter.post(
  '/sessions/:id/approve-key',
  requireAuth,
  proctorLimiter,
  requireRole('teacher', 'admin', 'super_admin'),
  (req: AuthedRequest, res) => {
    const state = getState();
    const session = state.sessions.find((s) => s.id === String(req.params.id));
    if (!session) {
      sendError(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
      return;
    }
    if (!canManageSession(state, req.user!, session)) {
      sendError(res, 403, 'FORBIDDEN', 'You do not have permission to approve this exam session.');
      return;
    }
    if (session.status === 'submitted' || session.status === 'force_ended') {
      sendError(res, 409, 'SESSION_LOCKED', 'Cannot approve a session that has already ended.');
      return;
    }
    if (session.status === 'in_progress' || session.status === 'flagged') {
      res.json({ session, serverNow: new Date().toISOString() });
      return;
    }
    const exam = state.exams.find((e) => e.id === session.examId);
    const instId = getInstitutionIdForSession(state, session);
    const now = new Date();
    session.status = 'in_progress';
    session.startedAt = now.toISOString();
    session.expiresAt = new Date(now.getTime() + (exam?.durationMinutes ?? 45) * 60_000).toISOString();
    session.timeRemainingSeconds = (exam?.durationMinutes ?? 45) * 60;
    session.lastHeartbeatAt = now.toISOString();
    session.lastFrameLabel = `Approved by ${req.user!.fullName}`;
    saveState();

    broadcastEvent(
      'PROCTOR_KEY_APPROVED',
      {
        sessionId: session.id,
        session,
        studentId: session.studentId,
        serverNow: now.toISOString(),
      },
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
      'PROCTOR_KEY_APPROVED',
      'ExamSession',
      session.id,
      `${req.user!.fullName} approved handshake key ${session.handshakeKey}.`,
      { handshakeKey: session.handshakeKey },
      req.ip,
      { institutionId: instId || null, departmentId: exam?.departmentId || null }
    );
    emitNotification({
      targetRole: 'student',
      targetUserId: session.studentId,
      institutionId: instId || null,
      title: 'Exam Room Unlocked',
      message: `Your proctor key ${session.handshakeKey} for ${exam?.title || 'your exam'} was approved.`,
      severity: 'success',
    });
    res.json({ session, serverNow: now.toISOString() });
  }
);

// Send live warning toast
const warnSchema = z.object({
  message: z.string().trim().min(2).max(240).optional(),
});

teacherRouter.post(
  '/sessions/:id/warn',
  writeLimiter,
  requireAuth,
  requireRole('teacher', 'admin', 'super_admin'),
  validateBody(warnSchema),
  (req: AuthedRequest, res) => {
    const state = getState();
    const session = state.sessions.find((s) => s.id === String(req.params.id));
    if (!session) {
      sendError(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
      return;
    }
    if (!canManageSession(state, req.user!, session)) {
      sendError(res, 403, 'FORBIDDEN', 'You do not have permission to warn this exam session.');
      return;
    }
    const exam = state.exams.find((e) => e.id === session.examId);
    const instId = getInstitutionIdForSession(state, session);
    const message = req.body.message || 'Please return focus immediately to the examination window.';
    const warning = { id: newId('wrn'), message, timestamp: new Date().toISOString() };
    session.warningsFromTeacher.unshift(warning);
    session.flags.unshift({
      id: newId('flg'),
      type: 'teacher_warning',
      severity: 'warning',
      message: `Proctor warning: ${message}`,
      timestamp: warning.timestamp,
    });
    saveState();

    broadcastEvent(
      'EXAM_STREAM_EVENT',
      { eventType: 'teacher_warning', sessionId: session.id, session, warning },
      {
        targetUserId: session.studentId,
        targetExamOwnerId: exam?.teacherId ?? null,
        targetRoles: ['admin', 'super_admin'],
        targetInstitutionId: instId || null,
        targetDepartmentId: exam?.departmentId || null,
      }
    );
    emitNotification({
      targetRole: 'student',
      targetUserId: session.studentId,
      institutionId: instId || null,
      title: 'Live Proctor Warning',
      message,
      severity: 'warning',
    });
    emitAudit(
      req.user!,
      'PROCTOR_WARNING_SENT',
      'ExamSession',
      session.id,
      `Sent live warning: "${message}"`,
      {},
      req.ip,
      { institutionId: instId || null, departmentId: exam?.departmentId || null }
    );
    res.json({ session });
  }
);

// Force end session
const forceEndSchema = z.object({
  reason: z.string().trim().max(240).optional(),
});

teacherRouter.post(
  '/sessions/:id/force-end',
  writeLimiter,
  requireAuth,
  requireRole('teacher', 'admin', 'super_admin'),
  validateBody(forceEndSchema),
  (req: AuthedRequest, res) => {
    const state = getState();
    const session = state.sessions.find((s) => s.id === String(req.params.id));
    if (!session) {
      sendError(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
      return;
    }
    if (!canManageSession(state, req.user!, session)) {
      sendError(res, 403, 'FORBIDDEN', 'You do not have permission to end this exam session.');
      return;
    }
    if (session.status === 'submitted' || session.status === 'force_ended') {
      const existing = state.submissions.find((s) => s.sessionId === session.id);
      if (existing) {
        res.json({ session, submission: existing });
        return;
      }
    }
    const reason = req.body.reason || 'Session terminated by live proctor.';
    const submission = finalizeSubmissionFromSession(session.id, session.examId, session.studentId, session.draftAnswers, true);
    const exam = state.exams.find((e) => e.id === session.examId);
    const instId = getInstitutionIdForSession(state, session);
    broadcastEvent(
      'SESSION_FORCE_ENDED',
      { sessionId: session.id, session, submission, reason },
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
      'SESSION_FORCE_ENDED',
      'ExamSession',
      session.id,
      `Proctor force-ended session for ${exam?.title || session.examId}: ${reason}`,
      { receiptCode: submission.receiptCode },
      req.ip,
      { institutionId: instId || null, departmentId: exam?.departmentId || null }
    );
    emitNotification({
      targetRole: 'student',
      targetUserId: session.studentId,
      institutionId: instId || null,
      title: 'Exam Session Ended by Proctor',
      message: `Your session was locked and submitted (${submission.receiptCode}). Reason: ${reason}`,
      severity: 'critical',
    });
    res.json({ session, submission });
  }
);

// Courses
const createCourseSchema = z.object({
  code: z.string().trim().min(2).max(20),
  title: z.string().trim().min(2).max(120),
  departmentId: z.string().optional(),
  term: z.string().trim().max(40).optional(),
  enrolledCount: z.number().int().min(1).max(2000).optional(),
});

teacherRouter.post(
  '/courses',
  writeLimiter,
  requireAuth,
  requireRole('teacher', 'admin', 'super_admin'),
  validateBody(createCourseSchema),
  (req: AuthedRequest, res) => {
    const state = getState();
    let departmentId = '';
    if (req.body.departmentId) {
      const dept = state.departments.find((d) => d.id === req.body.departmentId);
      if (!dept) {
        sendError(res, 400, 'INVALID_DEPARTMENT', 'Selected department does not exist.');
        return;
      }
      if (req.user!.role === 'admin' && !canAdminAccessDepartment(state, req.user!, dept.id)) {
        sendError(res, 403, 'FORBIDDEN', 'You cannot create courses outside your assigned institution or departments.');
        return;
      }
      if (req.user!.role === 'teacher' && req.user!.institutionId && dept.institutionId && dept.institutionId !== req.user!.institutionId) {
        sendError(res, 403, 'FORBIDDEN', 'You cannot create courses in another institution.');
        return;
      }
      departmentId = dept.id;
    } else if (req.user!.departmentId) {
      departmentId = req.user!.departmentId;
    }

    const code = req.body.code.toUpperCase();
    const course = {
      id: newId('crs'),
      code,
      title: req.body.title,
      departmentId,
      teacherId: req.user!.id,
      term: req.body.term || 'Fall 2026',
      enrolledCount: req.body.enrolledCount || 28,
    };
    state.courses.unshift(course);
    saveState();
    const instId = getInstitutionIdForCourse(state, course);
    emitAudit(
      req.user!,
      'COURSE_CREATED',
      'Course',
      course.id,
      `Created course ${code} — ${course.title}.`,
      {},
      req.ip,
      { institutionId: instId || null, departmentId: departmentId || null }
    );
    broadcastEvent(
      'STATE_INVALIDATED',
      { scope: 'courses' },
      {
        targetUserId: req.user!.id,
        targetRoles: ['admin', 'super_admin'],
        targetInstitutionId: instId || null,
        targetDepartmentId: departmentId || null,
      }
    );
    res.status(201).json({ course });
  }
);

// Exams
const createExamSchema = z.object({
  courseId: z.string().min(1),
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().max(600).optional(),
  accessCode: z.string().trim().max(24).optional(),
  durationMinutes: z.number().int().min(5).max(300).optional(),
  passingPercent: z.number().int().min(10).max(100).optional(),
  status: z.enum(['live', 'scheduled', 'completed', 'draft']).optional(),
  shuffleQuestions: z.boolean().optional(),
  requiresHandshake: z.boolean().optional(),
});

teacherRouter.post(
  '/exams',
  writeLimiter,
  requireAuth,
  requireRole('teacher', 'admin', 'super_admin'),
  validateBody(createExamSchema),
  (req: AuthedRequest, res) => {
    const state = getState();
    const course = state.courses.find((c) => c.id === req.body.courseId);
    if (!course) {
      sendError(res, 400, 'NO_COURSE', 'Create a course before publishing an exam.');
      return;
    }
    if (!canManageCourse(state, req.user!, course)) {
      sendError(res, 403, 'FORBIDDEN', 'You can only publish exams for your own courses.');
      return;
    }
    const instId = getInstitutionIdForCourse(state, course);
    const accessCode = (
      req.body.accessCode || `${course.code.replace(/[^A-Z0-9]/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
    ).toUpperCase();
    const exam = {
      id: newId('exm'),
      courseId: course.id,
      teacherId: course.teacherId || req.user!.id,
      departmentId: course.departmentId,
      title: req.body.title,
      description: req.body.description || '',
      accessCode,
      durationMinutes: req.body.durationMinutes ?? 45,
      passingPercent: req.body.passingPercent ?? state.globalSettings.defaultPassingPercent,
      status: req.body.status ?? 'live',
      shuffleQuestions: Boolean(req.body.shuffleQuestions),
      requiresHandshake: req.body.requiresHandshake !== false,
      startsAt: new Date().toISOString(),
      endsAt: new Date(Date.now() + 3 * 3600_000).toISOString(),
      createdAt: new Date().toISOString(),
    };
    state.exams.unshift(exam);
    saveState();
    emitAudit(
      req.user!,
      'EXAM_CREATED',
      'Exam',
      exam.id,
      `Created exam "${exam.title}".`,
      {},
      req.ip,
      { institutionId: instId || null, departmentId: exam.departmentId || null }
    );
    if (exam.status === 'live') {
      // Do NOT broadcast accessCode inside global student notifications
      emitNotification({
        targetRole: 'student',
        institutionId: instId || null,
        departmentId: exam.departmentId || null,
        title: 'New Live Exam Published',
        message: `${exam.title} is now open. Enter the access code shared by your instructor.`,
        severity: 'info',
      });
    }
    broadcastEvent(
      'STATE_INVALIDATED',
      { scope: 'exams' },
      {
        targetExamOwnerId: exam.teacherId,
        targetRoles: ['student', 'admin', 'super_admin'],
        targetInstitutionId: instId || null,
        targetDepartmentId: exam.departmentId || null,
      }
    );
    res.status(201).json({ exam });
  }
);

const patchExamSchema = z.object({
  status: z.enum(['live', 'scheduled', 'completed', 'draft']).optional(),
  title: z.string().trim().min(3).max(160).optional(),
});

teacherRouter.patch(
  '/exams/:id',
  writeLimiter,
  requireAuth,
  requireRole('teacher', 'admin', 'super_admin'),
  validateBody(patchExamSchema),
  (req: AuthedRequest, res) => {
    const state = getState();
    const exam = state.exams.find((e) => e.id === String(req.params.id));
    if (!exam) {
      sendError(res, 404, 'EXAM_NOT_FOUND', 'Exam not found.');
      return;
    }
    if (!canManageExam(state, req.user!, exam)) {
      sendError(res, 403, 'FORBIDDEN', 'You do not have permission to edit this exam.');
      return;
    }
    const instId = getInstitutionIdForExam(state, exam);
    if (req.body.status) exam.status = req.body.status;
    if (req.body.title) exam.title = req.body.title;
    saveState();
    emitAudit(
      req.user!,
      'EXAM_UPDATED',
      'Exam',
      exam.id,
      `Updated exam "${exam.title}" (${exam.status}).`,
      {},
      req.ip,
      { institutionId: instId || null, departmentId: exam.departmentId || null }
    );
    broadcastEvent(
      'STATE_INVALIDATED',
      { scope: 'exams' },
      {
        targetExamOwnerId: exam.teacherId,
        targetRoles: ['student', 'admin', 'super_admin'],
        targetInstitutionId: instId || null,
        targetDepartmentId: exam.departmentId || null,
      }
    );
    res.json({ exam });
  }
);

// Questions with strict ownership + CSV and image attachment validation
const rubricSchema = z.object({
  id: z.string(),
  name: z.string().trim().min(1).max(120),
  weightPercent: z.number().min(0).max(100),
  maxPoints: z.number().min(0.5).max(500),
  description: z.string().max(400),
});

const createQuestionSchema = z.object({
  courseId: z.string().optional(),
  examId: z.string().nullable().optional(),
  type: z.enum(['mcq', 'essay', 'data']).optional(),
  difficulty: z.enum(['Easy', 'Medium', 'Hard']).optional(),
  points: z.number().min(1).max(500).optional(),
  prompt: z.string().trim().min(3).max(2000),
  options: z.array(z.string().max(400)).max(8).optional(),
  correctAnswer: z.string().max(400).optional(),
  rubric: z.array(rubricSchema).max(10).optional(),
  tags: z.array(z.string().trim().max(32)).max(8).optional(),
  csvData: z.string().max(600_000, 'CSV dataset exceeds maximum size.').optional(),
  csvFilename: z.string().max(160).optional(),
  imageUrl: z.string().max(3_000_000, 'Image payload exceeds maximum size.').optional(),
  imageCaption: z.string().max(240).optional(),
});

teacherRouter.post(
  '/questions',
  writeLimiter,
  requireAuth,
  requireRole('teacher', 'admin', 'super_admin'),
  validateBody(createQuestionSchema),
  (req: AuthedRequest, res) => {
    const csvCheck = validateCsvAttachment(req.body.csvData, req.body.csvFilename);
    if (!csvCheck.ok) {
      sendError(res, 400, 'INVALID_UPLOAD', csvCheck.message);
      return;
    }
    const safeImg = sanitizeImageUrl(req.body.imageUrl);
    if (req.body.imageUrl && !safeImg) {
      sendError(res, 400, 'INVALID_UPLOAD', 'Image must be a valid PNG/JPG/WEBP/GIF under 2 MB or HTTPS URL.');
      return;
    }
    const state = getState();
    const course = req.body.courseId ? state.courses.find((c) => c.id === req.body.courseId) : null;
    if (!course) {
      sendError(res, 400, 'NO_COURSE', 'Select a valid course before adding questions.');
      return;
    }
    if (!canManageCourse(state, req.user!, course)) {
      sendError(res, 403, 'FORBIDDEN', 'You can only add questions to courses you own.');
      return;
    }
    if (req.body.examId) {
      const targetExam = state.exams.find((e) => e.id === req.body.examId);
      if (!targetExam || !canManageExam(state, req.user!, targetExam)) {
        sendError(res, 403, 'FORBIDDEN', 'You can only attach questions to exams you own.');
        return;
      }
      if (targetExam.courseId !== course.id) {
        sendError(res, 400, 'EXAM_COURSE_MISMATCH', 'Selected exam does not belong to the selected course.');
        return;
      }
    }

    const type = req.body.type ?? 'mcq';
    const question = {
      id: newId('q'),
      courseId: course.id,
      examId: req.body.examId || null,
      type,
      difficulty: req.body.difficulty ?? 'Medium',
      points: req.body.points ?? 10,
      prompt: req.body.prompt,
      options: (req.body.options || []).filter(Boolean),
      correctAnswer: req.body.correctAnswer || '',
      rubric: req.body.rubric || [],
      tags: req.body.tags || [],
      csvData: csvCheck.csvData,
      csvFilename: csvCheck.csvFilename,
      imageUrl: safeImg,
      imageCaption: req.body.imageCaption,
      createdAt: new Date().toISOString(),
    };
    state.questions.unshift(question);
    saveState();
    const instId = getInstitutionIdForCourse(state, course);
    emitAudit(
      req.user!,
      'QUESTION_CREATED',
      'Question',
      question.id,
      `Added ${type.toUpperCase()} question (${question.points} pts).`,
      { examId: question.examId },
      req.ip,
      { institutionId: instId || null, departmentId: course.departmentId || null }
    );
    broadcastEvent(
      'STATE_INVALIDATED',
      { scope: 'questions' },
      {
        targetExamOwnerId: course.teacherId,
        targetRoles: ['admin', 'super_admin'],
        targetInstitutionId: instId || null,
        targetDepartmentId: course.departmentId || null,
      }
    );
    res.status(201).json({ question });
  }
);

teacherRouter.patch(
  '/questions/:id',
  writeLimiter,
  requireAuth,
  requireRole('teacher', 'admin', 'super_admin'),
  validateBody(createQuestionSchema.partial()),
  (req: AuthedRequest, res) => {
    const state = getState();
    const q = state.questions.find((item) => item.id === String(req.params.id));
    if (!q) {
      sendError(res, 404, 'QUESTION_NOT_FOUND', 'Question not found.');
      return;
    }
    if (!canManageQuestion(state, req.user!, q)) {
      sendError(res, 403, 'FORBIDDEN', 'You do not have permission to edit this question.');
      return;
    }
    let nextCourseId = q.courseId;
    if (req.body.courseId !== undefined) {
      const nextCourse = state.courses.find((c) => c.id === req.body.courseId);
      if (!nextCourse || !canManageCourse(state, req.user!, nextCourse)) {
        sendError(res, 403, 'FORBIDDEN', 'Cannot move a question to a course you do not own.');
        return;
      }
      nextCourseId = nextCourse.id;
    }
    const nextExamId = req.body.examId !== undefined ? (req.body.examId || null) : q.examId;
    if (nextExamId !== null) {
      const nextExam = state.exams.find((e) => e.id === nextExamId);
      if (!nextExam || !canManageExam(state, req.user!, nextExam)) {
        sendError(res, 403, 'FORBIDDEN', 'Cannot attach a question to an exam you do not own.');
        return;
      }
      if (nextExam.courseId !== nextCourseId) {
        sendError(res, 400, 'EXAM_COURSE_MISMATCH', 'Selected exam does not belong to the selected course.');
        return;
      }
    }
    if (req.body.csvData !== undefined) {
      const csvCheck = validateCsvAttachment(req.body.csvData, req.body.csvFilename);
      if (!csvCheck.ok) {
        sendError(res, 400, 'INVALID_UPLOAD', csvCheck.message);
        return;
      }
      q.csvData = csvCheck.csvData;
      q.csvFilename = csvCheck.csvFilename;
    }
    if (req.body.imageUrl !== undefined) {
      const safeImg = sanitizeImageUrl(req.body.imageUrl);
      if (req.body.imageUrl && !safeImg) {
        sendError(res, 400, 'INVALID_UPLOAD', 'Invalid image attachment.');
        return;
      }
      q.imageUrl = safeImg;
    }
    q.courseId = nextCourseId;
    if (req.body.prompt) q.prompt = req.body.prompt;
    if (req.body.points) q.points = req.body.points;
    if (req.body.difficulty) q.difficulty = req.body.difficulty;
    if (req.body.options) q.options = req.body.options.filter(Boolean);
    if (req.body.correctAnswer !== undefined) q.correctAnswer = req.body.correctAnswer;
    if (req.body.rubric) q.rubric = req.body.rubric;
    if (req.body.tags) q.tags = req.body.tags;
    if (req.body.examId !== undefined) q.examId = nextExamId;
    saveState();

    const course = state.courses.find((c) => c.id === q.courseId);
    const instId = getInstitutionIdForCourse(state, course);
    broadcastEvent(
      'STATE_INVALIDATED',
      { scope: 'questions' },
      {
        targetExamOwnerId: course?.teacherId ?? null,
        targetRoles: ['admin', 'super_admin'],
        targetInstitutionId: instId || null,
        targetDepartmentId: course?.departmentId || null,
      }
    );
    res.json({ question: q });
  }
);

teacherRouter.delete(
  '/questions/:id',
  writeLimiter,
  requireAuth,
  requireRole('teacher', 'admin', 'super_admin'),
  (req: AuthedRequest, res) => {
    const state = getState();
    const q = state.questions.find((item) => item.id === String(req.params.id));
    if (!q) {
      sendError(res, 404, 'QUESTION_NOT_FOUND', 'Question not found.');
      return;
    }
    if (!canManageQuestion(state, req.user!, q)) {
      sendError(res, 403, 'FORBIDDEN', 'You do not have permission to delete this question.');
      return;
    }
    const course = state.courses.find((c) => c.id === q.courseId);
    const instId = getInstitutionIdForCourse(state, course);
    state.questions = state.questions.filter((item) => item.id !== q.id);
    saveState();
    emitAudit(
      req.user!,
      'QUESTION_DELETED',
      'Question',
      q.id,
      'Removed question from bank.',
      {},
      req.ip,
      { institutionId: instId || null, departmentId: course?.departmentId || null }
    );
    broadcastEvent(
      'STATE_INVALIDATED',
      { scope: 'questions' },
      {
        targetExamOwnerId: course?.teacherId ?? null,
        targetRoles: ['admin', 'super_admin'],
        targetInstitutionId: instId || null,
        targetDepartmentId: course?.departmentId || null,
      }
    );
    res.json({ ok: true });
  }
);

// Grading
const gradeSchema = z.object({
  rubricScores: z
    .record(
      z.string(),
      z.array(
        z.object({
          criterionId: z.string(),
          name: z.string(),
          score: z.number().min(0),
          maxPoints: z.number().min(0),
          justification: z.string().optional(),
        })
      )
    )
    .optional(),
  manualScoreOverride: z.number().min(0).optional(),
  feedback: z.string().max(4000).optional(),
});

teacherRouter.post(
  '/submissions/:id/grade',
  writeLimiter,
  requireAuth,
  requireRole('teacher', 'admin', 'super_admin'),
  validateBody(gradeSchema),
  (req: AuthedRequest, res) => {
    const state = getState();
    const sub = state.submissions.find((s) => s.id === String(req.params.id));
    if (!sub) {
      sendError(res, 404, 'SUBMISSION_NOT_FOUND', 'Submission not found.');
      return;
    }
    if (!canManageSubmission(state, req.user!, sub)) {
      sendError(res, 403, 'FORBIDDEN', 'You do not have permission to grade this submission.');
      return;
    }

    const roundHalf = (val: number) => Math.round(val * 2) / 2;
    const manualQuestions = state.questions.filter((q) => q.examId === sub.examId && q.type !== 'mcq');
    const manualQuestionMap = new Map(manualQuestions.map((q) => [q.id, q]));
    const manualMax = manualQuestions.reduce((sum, q) => sum + (Number(q.points) || 0), 0);
    const remainingMax = Math.max(0, sub.maxScore - sub.autoScore);
    const effectiveManualCap = Math.min(manualMax, remainingMax);

    const sanitizedRubricScores: Record<string, CriterionScore[]> = {};
    let manualScore = 0;

    if (req.body.rubricScores !== undefined) {
      const incoming = req.body.rubricScores as Record<string, CriterionScore[]>;
      for (const [qId, entries] of Object.entries(incoming)) {
        const q = manualQuestionMap.get(qId);
        if (!q || !Array.isArray(entries)) continue;

        const questionMax = Math.max(0, Number(q.points) || 0);
        const authoritativeCriteria =
          q.rubric.length > 0
            ? new Map(q.rubric.map((r) => [r.id, { name: r.name, maxPoints: Math.max(0, Number(r.maxPoints) || 0) }]))
            : new Map([['overall', { name: 'Overall Score', maxPoints: questionMax }]]);

        const seen = new Set<string>();
        const cleanedEntries: CriterionScore[] = [];
        let questionTotal = 0;

        for (const entry of entries) {
          const auth = authoritativeCriteria.get(entry.criterionId);
          if (!auth || seen.has(entry.criterionId)) continue;
          seen.add(entry.criterionId);
          const rawScore = Number(entry.score);
          const clamped = Number.isFinite(rawScore) ? Math.min(auth.maxPoints, Math.max(0, rawScore)) : 0;
          const remainingForQuestion = Math.max(0, questionMax - questionTotal);
          const bounded = roundHalf(Math.min(clamped, remainingForQuestion));
          questionTotal = roundHalf(questionTotal + bounded);
          cleanedEntries.push({
            criterionId: entry.criterionId,
            name: auth.name,
            score: bounded,
            maxPoints: auth.maxPoints,
            justification: typeof entry.justification === 'string' ? entry.justification.slice(0, 1000) : '',
          });
        }

        sanitizedRubricScores[qId] = cleanedEntries;
        manualScore += Math.min(questionMax, questionTotal);
      }
      sub.rubricScores = sanitizedRubricScores;
    } else {
      for (const [qId, entries] of Object.entries(sub.rubricScores || {})) {
        const q = manualQuestionMap.get(qId);
        if (!q || !Array.isArray(entries)) continue;
        const sum = entries.reduce((acc, c) => acc + Math.max(0, Number(c.score) || 0), 0);
        manualScore += Math.min(Math.max(0, Number(q.points) || 0), sum);
      }
    }

    if (typeof req.body.manualScoreOverride === 'number') {
      const override = Number.isFinite(req.body.manualScoreOverride) ? req.body.manualScoreOverride : 0;
      manualScore = Math.min(effectiveManualCap, Math.max(0, override));
    } else {
      manualScore = Math.min(effectiveManualCap, Math.max(0, manualScore));
    }

    const exam = state.exams.find((e) => e.id === sub.examId);
    const instId = getInstitutionIdForExam(state, exam);
    sub.manualScore = roundHalf(manualScore);
    sub.totalScore = Math.min(sub.maxScore, roundHalf(sub.autoScore + sub.manualScore));
    sub.percentage = sub.maxScore > 0 ? Math.round((sub.totalScore / sub.maxScore) * 100) : 0;
    sub.passed = sub.percentage >= (exam?.passingPercent ?? 60);
    sub.feedback = (req.body.feedback || '').trim();
    sub.status = 'graded';
    sub.gradedAt = new Date().toISOString();
    sub.gradedBy = req.user!.id;
    saveState();

    emitAudit(
      req.user!,
      'SUBMISSION_GRADED',
      'Submission',
      sub.id,
      `Released grade for ${sub.receiptCode}: ${sub.totalScore}/${sub.maxScore} (${sub.percentage}%).`,
      { passed: sub.passed },
      req.ip,
      { institutionId: instId || null, departmentId: exam?.departmentId || null }
    );
    emitNotification({
      targetRole: 'student',
      targetUserId: sub.studentId,
      institutionId: instId || null,
      title: `Grade Released: ${exam?.title || 'Exam'}`,
      message: `Final score: ${sub.totalScore}/${sub.maxScore} (${sub.percentage}% — ${sub.passed ? 'Passed' : 'Needs Review'}).`,
      severity: sub.passed ? 'success' : 'warning',
    });
    broadcastEvent(
      'STATE_INVALIDATED',
      { scope: 'submissions' },
      {
        targetUserId: sub.studentId,
        targetExamOwnerId: exam?.teacherId ?? null,
        targetRoles: ['admin', 'super_admin'],
        targetInstitutionId: instId || null,
        targetDepartmentId: exam?.departmentId || null,
      }
    );
    res.json({ submission: sub });
  }
);

// Gemini AI Grading (rate-limited + ownership check when questionId is specified)
const aiGradeSchema = z.object({
  questionId: z.string().optional(),
  questionPrompt: z.string().min(3),
  studentAnswer: z.string().optional(),
  rubric: z.array(rubricSchema).min(1),
  csvContext: z.string().optional(),
});

teacherRouter.post(
  '/ai/grade-essay',
  aiLimiter,
  requireAuth,
  requireRole('teacher', 'admin', 'super_admin'),
  validateBody(aiGradeSchema),
  async (req: AuthedRequest, res) => {
    if (req.body.questionId) {
      const state = getState();
      const q = state.questions.find((item) => item.id === req.body.questionId);
      if (q && !canManageQuestion(state, req.user!, q)) {
        sendError(res, 403, 'FORBIDDEN', 'You do not have permission to grade this question.');
        return;
      }
    }
    try {
      const suggestion = await gradeEssayWithAi({
        questionPrompt: req.body.questionPrompt,
        studentAnswer: req.body.studentAnswer || '',
        rubric: req.body.rubric,
        csvContext: req.body.csvContext,
      });
      emitAudit(
        req.user!,
        'AI_RUBRIC_SUGGESTION_GENERATED',
        'Question',
        req.body.questionId || 'essay',
        `Generated ${suggestion.source} grading suggestion (${suggestion.totalSuggested}/${suggestion.maxTotal} pts).`,
        { model: suggestion.model },
        req.ip
      );
      res.json({
        ...suggestion,
        criteria: suggestion.criteriaScores,
        summaryFeedback: suggestion.feedback,
      });
    } catch (err) {
      sendError(res, 502, 'AI_SERVICE_ERROR', err instanceof Error ? err.message : 'Unable to reach Gemini grading service.');
    }
  }
);

const aiCohortSchema = z.object({
  metrics: z.object({
    totalSubmissions: z.number(),
    avgScore: z.number(),
    passRate: z.number(),
    flaggedCount: z.number().optional(),
    avgFlags: z.number().optional(),
    courseBreakdown: z.array(z.record(z.string(), z.unknown())).optional(),
    difficultyBreakdown: z.array(z.record(z.string(), z.unknown())).optional(),
  }),
});

teacherRouter.post(
  '/ai/cohort-summary',
  aiLimiter,
  requireAuth,
  requireRole('teacher', 'admin', 'super_admin'),
  validateBody(aiCohortSchema),
  async (req: AuthedRequest, res) => {
    try {
      const m = req.body.metrics;
      const summary = await generateCohortSummaryWithAi({
        totalSubmissions: m.totalSubmissions,
        avgScore: m.avgScore,
        passRate: m.passRate,
        flaggedCount: m.flaggedCount ?? Math.round((m.avgFlags ?? 0) * m.totalSubmissions),
        courseBreakdown: (m.courseBreakdown || []).map((c: Record<string, unknown>) => ({
          course: String(c.course || 'Course'),
          avgScore: Number(c.avgScore ?? m.avgScore),
          passRate: Number(c.passRate ?? m.passRate),
          count: Number(c.count ?? (Number(c.Passed || 0) + Number(c.Review || 0))),
        })),
        difficultyBreakdown: (m.difficultyBreakdown || []).map((d: Record<string, unknown>) => ({
          difficulty: String(d.difficulty || 'Medium'),
          accuracy: Number(d.accuracy ?? 0),
        })),
      });
      emitAudit(
        req.user!,
        'AI_COHORT_SUMMARY_GENERATED',
        'Analytics',
        'cohort',
        `Generated ${summary.source} cohort analytics summary.`,
        { model: summary.model },
        req.ip
      );
      res.json({ ...summary, headline: summary.summary });
    } catch (err) {
      sendError(res, 502, 'AI_SERVICE_ERROR', err instanceof Error ? err.message : 'Unable to generate AI cohort summary.');
    }
  }
);

// Proctor-only webcam snapshot retrieval (strictly scoped to the exam's owner teacher, scoped admin, or super_admin)
teacherRouter.get(
  '/sessions/:id/snapshots',
  requireAuth,
  requireRole('teacher', 'admin', 'super_admin'),
  (req: AuthedRequest, res) => {
    const state = getState();
    const session = state.sessions.find((s) => s.id === String(req.params.id));
    if (!session) {
      sendError(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
      return;
    }
    if (!canManageSession(state, req.user!, session)) {
      sendError(res, 403, 'FORBIDDEN', 'You do not have permission to view camera snapshots for this exam.');
      return;
    }
    const frames = getSessionSnapshots(session.id);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      sessionId: session.id,
      cameraState: session.cameraState || (session.cameraActive ? 'on' : 'off'),
      lastFrameLabel: session.lastFrameLabel,
      lastSnapshotAt: frames[0]?.capturedAt ?? null,
      retentionMinutes: SNAPSHOT_RETENTION_MINUTES,
      maxFramesPerSession: SNAPSHOT_MAX_FRAMES_PER_SESSION,
      frames,
    });
  }
);
