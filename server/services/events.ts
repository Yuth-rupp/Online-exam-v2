import { getConnectedClientCount, getPresenceSnapshot, broadcastEvent } from '../realtime.ts';
import {
  getRepository,
  getState,
  getUserSettings,
  appendAuditLog,
  appendNotification,
  stripPassword,
} from '../store.ts';
import {
  canAdminAccessInstitution,
  canAdminAccessUser,
  getInstitutionIdForCourse,
  getInstitutionIdForExam,
  getInstitutionIdForSession,
  getInstitutionIdForTicket,
  getPolicyForInstitution,
  getTeacherScopedCourseIds,
  getTeacherScopedExamIds,
  isDepartmentInAdminScope,
  isExamVisibleToStudent,
  isNotificationVisibleToUser,
  sanitizeResetRequestForState,
} from './access.ts';
import { computeSessionRemainingSeconds } from './examEngine.ts';
import type { Exam, Question, SafeUser, UserRecord, UserRole } from '../types.ts';

export function emitAudit(
  actor: UserRecord | null,
  action: string,
  targetModel: string,
  targetId: string,
  summary: string,
  payload: Record<string, unknown> = {},
  ipAddress = '127.0.0.1',
  options?: { institutionId?: string | null; departmentId?: string | null }
) {
  const institutionId = options?.institutionId ?? actor?.institutionId ?? null;
  const log = appendAuditLog({
    actorId: actor?.id ?? null,
    actorName: actor?.fullName ?? 'System',
    role: actor?.role ?? 'system',
    institutionId,
    action,
    targetModel,
    targetId,
    summary,
    ipAddress,
    payload,
  });
  broadcastEvent(
    'AUDIT_LOG_RECORDED',
    { log },
    {
      targetRoles: institutionId ? ['super_admin', 'admin'] : ['super_admin'],
      targetInstitutionId: institutionId,
      targetDepartmentId: options?.departmentId ?? null,
    }
  );
  return log;
}

export function emitNotification(params: {
  targetRole: UserRole | 'all';
  targetUserId?: string | null;
  institutionId?: string | null;
  departmentId?: string | null;
  title: string;
  message: string;
  severity?: 'info' | 'success' | 'warning' | 'critical';
}) {
  const notification = appendNotification({
    targetRole: params.targetRole,
    targetUserId: params.targetUserId ?? null,
    institutionId: params.institutionId ?? null,
    title: params.title,
    message: params.message,
    severity: params.severity ?? 'info',
  });
  broadcastEvent(
    'USER_NOTIFICATION_CREATED',
    { notification },
    {
      targetRoles: params.targetUserId
        ? undefined
        : params.targetRole === 'all'
          ? ['student', 'teacher', 'admin', 'super_admin']
          : [params.targetRole],
      targetUserId: params.targetUserId ?? null,
      targetInstitutionId: params.institutionId ?? null,
      targetDepartmentId: params.departmentId ?? null,
    }
  );
  return notification;
}

function sanitizeExamForStudent(exam: Exam): Omit<Exam, 'accessCode'> {
  const { accessCode: _hiddenAccessCode, ...safeExam } = exam;
  return safeExam;
}

function sanitizeQuestionForStudent(q: Question): Omit<Question, 'correctAnswer'> {
  const { correctAnswer: _hiddenAnswer, ...safeQuestion } = q;
  return {
    ...safeQuestion,
    rubric: (safeQuestion.rubric || []).map((r) => ({
      id: r.id,
      name: r.name,
      weightPercent: r.weightPercent,
      maxPoints: r.maxPoints,
      description: '',
    })),
  };
}

function minimalPublicTeacherProfile(user: UserRecord): SafeUser {
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    fullName: user.fullName,
    email: '',
    role: user.role,
    institutionalId: user.institutionalId,
    institutionId: user.institutionId,
    departmentId: user.departmentId,
    assignedDepartmentIds: [],
    status: user.status,
    mustChangePassword: false,
    telegramUsername: '',
    avatarKey: user.avatarKey,
    avatarUrl: user.avatarUrl || null,
    lastLoginAt: null,
    createdAt: user.createdAt,
    totpEnabled: false,
  };
}

export function buildPublicState(currentUser: UserRecord | null) {
  const state = getState();
  const nowMs = Date.now();
  const serverNow = new Date(nowMs).toISOString();

  const baseHealth = {
    connectedClients: 0,
    activeSessions: 0,
    queueWorkers: 0,
    storageUsedMb: 0,
    geminiConfigured: false,
    storageDriver: getRepository().driver,
  };

  if (!currentUser) {
    return {
      serverNow,
      institutions: [],
      departments: [],
      users: [],
      courses: [],
      exams: [],
      questions: [],
      sessions: [],
      submissions: [],
      notifications: [],
      tickets: [],
      passwordResetRequests: [],
      auditLogs: [],
      backups: [],
      policy: state.policy,
      globalSettings: state.globalSettings,
      hiddenExamIds: [],
      presence: [],
      systemHealth: baseHealth,
    };
  }

  const normalizeSession = (s: (typeof state.sessions)[number]) => ({
    ...s,
    timeRemainingSeconds:
      s.status === 'in_progress' || s.status === 'flagged'
        ? computeSessionRemainingSeconds(s, nowMs)
        : s.timeRemainingSeconds,
  });

  const userSettings = getUserSettings(currentUser);
  const hiddenExamIds = state.hiddenExamIdsByUser[currentUser.id] || [];
  const notifications = state.notifications.filter((n) => isNotificationVisibleToUser(state, currentUser, n));
  const presence = getPresenceSnapshot(currentUser);
  const scopedPolicy = getPolicyForInstitution(state, currentUser.institutionId);

  if (currentUser.role === 'student') {
    const visibleExams = state.exams.filter((e) => isExamVisibleToStudent(state, currentUser, e));
    const visibleExamIds = new Set(visibleExams.map((e) => e.id));
    const visibleCourseIds = new Set(visibleExams.map((e) => e.courseId));
    const visibleTeacherIds = new Set(visibleExams.map((e) => e.teacherId));

    const ownSessions = state.sessions
      .filter((s) => s.studentId === currentUser.id)
      .map(normalizeSession);
    const activeExamIds = new Set(
      ownSessions
        .filter((s) => s.status === 'in_progress' || s.status === 'flagged')
        .map((s) => s.examId)
    );
    const ownSubmissions = state.submissions.filter((s) => s.studentId === currentUser.id);
    const ownTickets = state.tickets.filter((t) => t.requesterId === currentUser.id);

    // Strictly hide questions until the student's session is in_progress (or flagged),
    // and ALWAYS strip correctAnswer and hidden rubric notes.
    const visibleQuestions = state.questions
      .filter((q) => q.examId && activeExamIds.has(q.examId) && visibleExamIds.has(q.examId))
      .map(sanitizeQuestionForStudent);

    const visibleUsers: SafeUser[] = [
      stripPassword(currentUser),
      ...state.users
        .filter((u) => u.id !== currentUser.id && visibleTeacherIds.has(u.id))
        .map(minimalPublicTeacherProfile),
    ];

    const institutions = currentUser.institutionId
      ? state.institutions.filter((i) => i.id === currentUser.institutionId)
      : state.institutions;
    const departments = state.departments.filter((d) =>
      currentUser.institutionId ? d.institutionId === currentUser.institutionId : true
    );

    return {
      serverNow,
      institutions,
      departments,
      users: visibleUsers,
      courses: state.courses.filter((c) => visibleCourseIds.has(c.id)),
      exams: visibleExams.map(sanitizeExamForStudent),
      questions: visibleQuestions,
      sessions: ownSessions,
      submissions: ownSubmissions,
      notifications,
      tickets: ownTickets,
      passwordResetRequests: [],
      auditLogs: [],
      backups: [],
      policy: scopedPolicy,
      globalSettings: state.globalSettings,
      hiddenExamIds,
      userSettings,
      presence,
      systemHealth: {
        ...baseHealth,
        activeSessions: ownSessions.filter((s) => s.status === 'in_progress' || s.status === 'flagged').length,
      },
    };
  }

  if (currentUser.role === 'teacher') {
    const ownedCourseIds = getTeacherScopedCourseIds(state, currentUser);
    const ownedExamIds = getTeacherScopedExamIds(state, currentUser);
    const courses = state.courses.filter((c) => ownedCourseIds.has(c.id));
    const exams = state.exams.filter((e) => ownedExamIds.has(e.id));
    const questions = state.questions.filter(
      (q) => (q.examId && ownedExamIds.has(q.examId)) || ownedCourseIds.has(q.courseId)
    );
    const sessions = state.sessions
      .filter((s) => ownedExamIds.has(s.examId))
      .map(normalizeSession);
    const submissions = state.submissions.filter((s) => ownedExamIds.has(s.examId));
    const studentIds = new Set<string>([
      ...sessions.map((s) => s.studentId),
      ...submissions.map((s) => s.studentId),
    ]);
    const users = state.users
      .filter((u) => u.id === currentUser.id || studentIds.has(u.id))
      .map(stripPassword);
    const tickets = state.tickets.filter((t) => t.requesterId === currentUser.id);
    const institutions = currentUser.institutionId
      ? state.institutions.filter((i) => i.id === currentUser.institutionId)
      : state.institutions;
    const departments = state.departments.filter((d) =>
      currentUser.institutionId ? d.institutionId === currentUser.institutionId : true
    );

    return {
      serverNow,
      institutions,
      departments,
      users,
      courses,
      exams,
      questions,
      sessions,
      submissions,
      notifications,
      tickets,
      passwordResetRequests: [],
      auditLogs: [],
      backups: [],
      policy: scopedPolicy,
      globalSettings: state.globalSettings,
      hiddenExamIds,
      userSettings,
      presence,
      systemHealth: {
        ...baseHealth,
        activeSessions: sessions.filter(
          (s) => s.status === 'in_progress' || s.status === 'flagged' || s.status === 'waiting_handshake'
        ).length,
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      },
    };
  }

  if (currentUser.role === 'admin') {
    const instId = currentUser.institutionId;
    const institutions = instId ? state.institutions.filter((i) => i.id === instId) : [];
    const departments = state.departments.filter(
      (d) => canAdminAccessInstitution(currentUser, d.institutionId) && isDepartmentInAdminScope(currentUser, d.id)
    );
    const users = state.users
      .filter((u) => u.id === currentUser.id || canAdminAccessUser(state, currentUser, u))
      .map(stripPassword);
    const courses = state.courses.filter(
      (c) =>
        canAdminAccessInstitution(currentUser, getInstitutionIdForCourse(state, c)) &&
        isDepartmentInAdminScope(currentUser, c.departmentId)
    );
    const courseIds = new Set(courses.map((c) => c.id));
    const exams = state.exams.filter(
      (e) =>
        canAdminAccessInstitution(currentUser, getInstitutionIdForExam(state, e)) &&
        isDepartmentInAdminScope(currentUser, e.departmentId)
    );
    const examIds = new Set(exams.map((e) => e.id));
    const questions = state.questions.filter(
      (q) => (q.examId && examIds.has(q.examId)) || courseIds.has(q.courseId)
    );
    const sessions = state.sessions
      .filter(
        (s) =>
          examIds.has(s.examId) &&
          canAdminAccessInstitution(currentUser, getInstitutionIdForSession(state, s))
      )
      .map(normalizeSession);
    const submissions = state.submissions.filter((s) => examIds.has(s.examId));
    const tickets = state.tickets.filter((t) => {
      if (t.requesterId === currentUser.id) return true;
      return canAdminAccessInstitution(currentUser, getInstitutionIdForTicket(state, t));
    });
    const scopedUserIds = new Set(users.map((u) => u.id));
    const auditLogs = state.auditLogs.filter(
      (log) =>
        (log.institutionId && log.institutionId === instId) ||
        (log.actorId && scopedUserIds.has(log.actorId))
    );

    return {
      serverNow,
      institutions,
      departments,
      users,
      courses,
      exams,
      questions,
      sessions,
      submissions,
      notifications,
      tickets,
      passwordResetRequests: [],
      auditLogs,
      backups: [],
      policy: scopedPolicy,
      globalSettings: state.globalSettings,
      hiddenExamIds,
      userSettings,
      presence,
      systemHealth: {
        ...baseHealth,
        activeSessions: sessions.filter(
          (s) => s.status === 'in_progress' || s.status === 'flagged' || s.status === 'waiting_handshake'
        ).length,
      },
    };
  }

  // super_admin: full platform view, strictly stripped of passwordHash, TOTP secrets, recovery hashes, and reset codes
  const normalizedSessions = state.sessions.map(normalizeSession);
  return {
    serverNow,
    institutions: state.institutions,
    departments: state.departments,
    users: state.users.map(stripPassword),
    courses: state.courses,
    exams: state.exams,
    questions: state.questions,
    sessions: normalizedSessions,
    submissions: state.submissions,
    notifications,
    tickets: state.tickets,
    passwordResetRequests: state.passwordResetRequests.map(sanitizeResetRequestForState),
    auditLogs: state.auditLogs,
    backups: state.backups,
    policy: state.policy,
    globalSettings: state.globalSettings,
    hiddenExamIds,
    userSettings,
    presence,
    systemHealth: {
      connectedClients: getConnectedClientCount(),
      activeSessions: state.sessions.filter(
        (s) => s.status === 'in_progress' || s.status === 'flagged' || s.status === 'waiting_handshake'
      ).length,
      queueWorkers: 0,
      storageUsedMb:
        Math.round(
          (((getRepository().getStorageSizeBytes?.() ?? 0) / (1024 * 1024)) +
            state.backups.reduce((s, b) => s + b.sizeMb, 0)) *
            100
        ) / 100,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      storageDriver: getRepository().driver,
    },
  };
}
