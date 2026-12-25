import type {
  AppState,
  Course,
  Exam,
  ExamSession,
  PasswordResetRequest,
  Question,
  SafeUser,
  SecurityPolicy,
  Submission,
  SupportTicket,
  UserPresence,
  UserRecord,
} from '../types.ts';

export function stripSensitiveUserFields(user: UserRecord): SafeUser {
  const {
    passwordHash: _passwordHash,
    totpSecret: _totpSecret,
    totpRecoveryCodeHashes: _recoveryHashes,
    ...safe
  } = user;
  return {
    ...safe,
    totpEnabled: Boolean(user.totpEnabled && user.totpSecret),
  };
}

export function sanitizeResetRequestForState(req: PasswordResetRequest): PasswordResetRequest {
  const { tempCode: _plain, tempCodeHash: _hash, ...safe } = req;
  return {
    ...safe,
    tempCode: null,
    tempCodeHash: null,
    hasActiveCode: Boolean(req.tempCodeHash) && (!req.tempCodeExpiresAt || Date.parse(req.tempCodeExpiresAt) > Date.now()),
  };
}

export function getInstitutionIdForDepartment(state: AppState, departmentId: string | null | undefined): string {
  if (!departmentId) return '';
  return state.departments.find((d) => d.id === departmentId)?.institutionId || '';
}

export function getInstitutionIdForCourse(state: AppState, course: Course | undefined | null): string {
  if (!course) return '';
  const fromDept = getInstitutionIdForDepartment(state, course.departmentId);
  if (fromDept) return fromDept;
  const teacher = state.users.find((u) => u.id === course.teacherId);
  return teacher?.institutionId || '';
}

export function getInstitutionIdForExam(state: AppState, exam: Exam | undefined | null): string {
  if (!exam) return '';
  const fromDept = getInstitutionIdForDepartment(state, exam.departmentId);
  if (fromDept) return fromDept;
  const course = state.courses.find((c) => c.id === exam.courseId);
  const fromCourse = getInstitutionIdForCourse(state, course);
  if (fromCourse) return fromCourse;
  const teacher = state.users.find((u) => u.id === exam.teacherId);
  return teacher?.institutionId || '';
}

export function getInstitutionIdForSession(state: AppState, session: ExamSession | undefined | null): string {
  if (!session) return '';
  const exam = state.exams.find((e) => e.id === session.examId);
  const fromExam = getInstitutionIdForExam(state, exam);
  if (fromExam) return fromExam;
  const student = state.users.find((u) => u.id === session.studentId);
  return student?.institutionId || '';
}

export function getInstitutionIdForTicket(state: AppState, ticket: SupportTicket | undefined | null): string {
  if (!ticket) return '';
  const requester = state.users.find((u) => u.id === ticket.requesterId);
  return requester?.institutionId || '';
}

export function getPolicyForInstitution(state: AppState, institutionId: string | null | undefined): SecurityPolicy {
  if (institutionId && state.policiesByInstitution && state.policiesByInstitution[institutionId]) {
    return state.policiesByInstitution[institutionId];
  }
  return state.policy;
}

export function isDepartmentInAdminScope(admin: UserRecord, departmentId: string | null | undefined): boolean {
  if (admin.role === 'super_admin') return true;
  if (admin.role !== 'admin') return false;
  if (!admin.assignedDepartmentIds || admin.assignedDepartmentIds.length === 0) return true;
  if (!departmentId) return false;
  return admin.assignedDepartmentIds.includes(departmentId);
}

export function canAdminAccessInstitution(admin: UserRecord, institutionId: string): boolean {
  if (admin.role === 'super_admin') return true;
  if (admin.role !== 'admin') return false;
  if (!admin.institutionId) return false;
  return admin.institutionId === institutionId;
}

export function canAdminAccessDepartment(state: AppState, admin: UserRecord, departmentId: string | null | undefined): boolean {
  if (admin.role === 'super_admin') return true;
  if (admin.role !== 'admin') return false;
  if (!departmentId) return admin.assignedDepartmentIds.length === 0;
  const dept = state.departments.find((d) => d.id === departmentId);
  if (!dept) return false;
  if (!canAdminAccessInstitution(admin, dept.institutionId)) return false;
  return isDepartmentInAdminScope(admin, dept.id);
}

export function canAdminAccessUser(state: AppState, admin: UserRecord, target: UserRecord): boolean {
  if (admin.role === 'super_admin') return true;
  if (admin.role !== 'admin') return false;
  if (target.role === 'super_admin') return false;
  if (!canAdminAccessInstitution(admin, target.institutionId)) return false;
  if (admin.assignedDepartmentIds.length > 0 && target.id !== admin.id) {
    if (!target.departmentId) return false;
    return admin.assignedDepartmentIds.includes(target.departmentId);
  }
  void state;
  return true;
}

export function canManageCourse(state: AppState, actor: UserRecord, course: Course): boolean {
  if (actor.role === 'super_admin') return true;
  if (actor.role === 'teacher') {
    return course.teacherId === actor.id;
  }
  if (actor.role === 'admin') {
    const instId = getInstitutionIdForCourse(state, course);
    if (!canAdminAccessInstitution(actor, instId)) return false;
    return isDepartmentInAdminScope(actor, course.departmentId);
  }
  return false;
}

export function canManageExam(state: AppState, actor: UserRecord, exam: Exam): boolean {
  if (actor.role === 'super_admin') return true;
  if (actor.role === 'teacher') {
    if (exam.teacherId === actor.id) return true;
    const course = state.courses.find((c) => c.id === exam.courseId);
    return Boolean(course && course.teacherId === actor.id);
  }
  if (actor.role === 'admin') {
    const instId = getInstitutionIdForExam(state, exam);
    if (!canAdminAccessInstitution(actor, instId)) return false;
    return isDepartmentInAdminScope(actor, exam.departmentId);
  }
  return false;
}

export function canManageQuestion(state: AppState, actor: UserRecord, question: Question): boolean {
  if (actor.role === 'super_admin') return true;
  if (question.examId) {
    const exam = state.exams.find((e) => e.id === question.examId);
    if (exam) return canManageExam(state, actor, exam);
  }
  const course = state.courses.find((c) => c.id === question.courseId);
  if (course) return canManageCourse(state, actor, course);
  return false;
}

export function canManageSession(state: AppState, actor: UserRecord, session: ExamSession): boolean {
  if (actor.role === 'super_admin') return true;
  const exam = state.exams.find((e) => e.id === session.examId);
  if (!exam) return false;
  return canManageExam(state, actor, exam);
}

export function canManageSubmission(state: AppState, actor: UserRecord, submission: Submission): boolean {
  if (actor.role === 'super_admin') return true;
  const exam = state.exams.find((e) => e.id === submission.examId);
  if (!exam) return false;
  return canManageExam(state, actor, exam);
}

export function canManageTicket(state: AppState, actor: UserRecord, ticket: SupportTicket): boolean {
  if (actor.role === 'super_admin') return true;
  if (actor.role === 'admin') {
    const requester = state.users.find((u) => u.id === ticket.requesterId);
    if (!requester) return false;
    return canAdminAccessUser(state, actor, requester);
  }
  return false;
}

export function isExamVisibleToStudent(state: AppState, student: UserRecord, exam: Exam): boolean {
  const hasAttempt =
    state.sessions.some((s) => s.examId === exam.id && s.studentId === student.id) ||
    state.submissions.some((s) => s.examId === exam.id && s.studentId === student.id);
  if (hasAttempt) return true;

  if (exam.status !== 'live' && exam.status !== 'scheduled') return false;

  const examInstId = getInstitutionIdForExam(state, exam);
  if (student.institutionId && examInstId && student.institutionId !== examInstId) {
    return false;
  }
  return true;
}

export function canViewerSeePresence(state: AppState, viewer: UserRecord, target: UserPresence): boolean {
  if (viewer.role === 'super_admin') return true;
  if (target.userId === viewer.id) return true;
  if (viewer.role === 'student') return false;

  if (viewer.role === 'teacher') {
    const ownedExamIds = new Set(
      state.exams.filter((e) => canManageExam(state, viewer, e)).map((e) => e.id)
    );
    if (target.examId && ownedExamIds.has(target.examId)) return true;
    return state.sessions.some(
      (s) => s.studentId === target.userId && ownedExamIds.has(s.examId)
    );
  }

  if (viewer.role === 'admin') {
    const targetUser = state.users.find((u) => u.id === target.userId);
    if (!targetUser) return false;
    return canAdminAccessUser(state, viewer, targetUser);
  }

  return false;
}

export function isNotificationVisibleToUser(
  state: AppState,
  user: UserRecord,
  notification: AppState['notifications'][number]
): boolean {
  if (user.role === 'super_admin') return true;
  if (notification.targetUserId) {
    return notification.targetUserId === user.id;
  }
  if (notification.institutionId && user.institutionId && notification.institutionId !== user.institutionId) {
    return false;
  }
  if (notification.targetRole === 'all') return true;
  return notification.targetRole === user.role;
}

export function getTeacherScopedExamIds(state: AppState, teacher: UserRecord): Set<string> {
  return new Set(state.exams.filter((e) => canManageExam(state, teacher, e)).map((e) => e.id));
}

export function getTeacherScopedCourseIds(state: AppState, teacher: UserRecord): Set<string> {
  return new Set(state.courses.filter((c) => canManageCourse(state, teacher, c)).map((c) => c.id));
}

export function isUserInSameOrManagedInstitution(
  state: AppState,
  actor: UserRecord,
  institutionId: string
): boolean {
  void state;
  if (actor.role === 'super_admin') return true;
  if (!actor.institutionId || !institutionId) return false;
  return actor.institutionId === institutionId;
}
