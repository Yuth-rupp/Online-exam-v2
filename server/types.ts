export type UserRole = 'student' | 'teacher' | 'admin' | 'super_admin';

export type FlagSeverity = 'info' | 'warning' | 'critical';

export type PresenceStatus = 'online' | 'in_exam' | 'idle' | 'disconnected';

export interface UserPresence {
  userId: string;
  role: UserRole;
  fullName: string;
  institutionalId: string;
  status: PresenceStatus;
  sessionId: string | null;
  examId: string | null;
  lastSeenAt: string;
}

export interface Institution {
  id: string;
  name: string;
  code: string;
  domain: string;
  location: string;
  isActive: boolean;
  createdAt: string;
}

export interface Department {
  id: string;
  institutionId: string;
  name: string;
  code: string;
  headName: string;
  description: string;
  isActive: boolean;
}

export interface UserRecord {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  institutionalId: string;
  institutionId: string;
  departmentId: string | null;
  assignedDepartmentIds: string[];
  status: 'active' | 'pending' | 'suspended';
  mustChangePassword: boolean;
  isDemoAccount?: boolean;
  telegramUsername: string;
  avatarKey: 'student' | 'teacher' | 'admin' | 'super_admin' | null;
  avatarUrl?: string | null;
  totpSecret?: string | null;
  totpEnabled?: boolean;
  totpRecoveryCodeHashes?: string[];
  lastLoginAt: string | null;
  createdAt: string;
}

export interface RolePreferences {
  // Student preferences
  examFontSize?: 'normal' | 'large';
  highContrastExamMode?: boolean;
  reducedMotion?: boolean;
  // Teacher preferences
  defaultExamDurationMinutes?: number;
  proctorAlertChime?: boolean;
  aiRubricAutoSuggest?: boolean;
  // Admin / Super Admin personal UI preferences
  compactTables?: boolean;
}

export interface UserSettings {
  userId: string;
  theme: 'light' | 'dark';
  notifyInApp: boolean;
  notifySound: boolean;
  telegramUsername: string;
  avatarUrl: string | null;
  rolePreferences: RolePreferences;
  updatedAt: string;
}

export type SafeUser = Omit<UserRecord, 'passwordHash' | 'totpSecret' | 'totpRecoveryCodeHashes'>;

export interface Course {
  id: string;
  code: string;
  title: string;
  departmentId: string;
  teacherId: string;
  term: string;
  enrolledCount: number;
}

export interface RubricCriterion {
  id: string;
  name: string;
  weightPercent: number;
  maxPoints: number;
  description: string;
}

export interface Question {
  id: string;
  courseId: string;
  examId: string | null;
  type: 'mcq' | 'essay' | 'data';
  difficulty: 'Easy' | 'Medium' | 'Hard';
  points: number;
  prompt: string;
  options: string[];
  correctAnswer: string;
  rubric: RubricCriterion[];
  tags?: string[];
  csvData?: string;
  csvFilename?: string;
  imageUrl?: string;
  imageCaption?: string;
  createdAt: string;
}

export interface Exam {
  id: string;
  courseId: string;
  teacherId: string;
  departmentId: string;
  title: string;
  description: string;
  accessCode: string;
  durationMinutes: number;
  passingPercent: number;
  status: 'live' | 'scheduled' | 'completed' | 'draft';
  shuffleQuestions: boolean;
  requiresHandshake: boolean;
  startsAt: string;
  endsAt: string;
  createdAt: string;
}

export interface IntegrityFlag {
  id: string;
  type: 'tab_switch' | 'window_blur' | 'fullscreen_exit' | 'clipboard_attempt' | 'teacher_warning';
  severity: FlagSeverity;
  message: string;
  timestamp: string;
  clientTimestamp?: string;
}

export type CameraState = 'on' | 'blocked' | 'not_found' | 'disconnected' | 'off';

export interface ExamSession {
  id: string;
  examId: string;
  studentId: string;
  handshakeKey: string;
  status: 'waiting_handshake' | 'in_progress' | 'flagged' | 'submitted' | 'force_ended';
  cameraActive: boolean;
  /** Honest client-reported webcam state (no fabricated identity/face detection). */
  cameraState?: CameraState;
  lastHeartbeatAt: string;
  lastFrameLabel: string;
  /** Metadata only; actual snapshot bytes are served exclusively via GET /api/sessions/:id/snapshots. */
  lastSnapshotAt?: string | null;
  snapshotCount?: number;
  currentQuestionIndex: number;
  totalQuestions: number;
  answeredCount: number;
  timeRemainingSeconds: number;
  /** Server-authoritative UTC ISO deadline for active sessions (startedAt + durationMinutes). */
  expiresAt?: string;
  /** Server-computed risk score 0 (low) to 100 (critical). */
  riskScore?: number;
  trustScore: number;
  flags: IntegrityFlag[];
  draftAnswers: Record<string, string>;
  /** Monotonic revision counter preventing out-of-order autosaves from overwriting newer answers. */
  draftRevision?: number;
  flaggedQuestionIds: string[];
  warningsFromTeacher: { id: string; message: string; timestamp: string }[];
  startedAt: string;
  submittedAt: string | null;
}

export interface CriterionScore {
  criterionId: string;
  name: string;
  score: number;
  maxPoints: number;
  justification?: string;
}

export interface Submission {
  id: string;
  examId: string;
  studentId: string;
  sessionId: string | null;
  answers: Record<string, string>;
  autoScore: number;
  manualScore: number;
  totalScore: number;
  maxScore: number;
  percentage: number;
  passed: boolean;
  status: 'pending_review' | 'graded';
  rubricScores: Record<string, CriterionScore[]>;
  feedback: string;
  flagCount: number;
  submittedAt: string;
  gradedAt: string | null;
  gradedBy: string | null;
  receiptCode: string;
}

export interface NotificationItem {
  id: string;
  targetRole: UserRole | 'all';
  targetUserId: string | null;
  institutionId?: string | null;
  title: string;
  message: string;
  severity: 'info' | 'success' | 'warning' | 'critical';
  readByUserIds: string[];
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  ticketCode: string;
  requesterId: string;
  category: 'Technical' | 'Exam Access' | 'Grading Dispute' | 'Account';
  subject: string;
  message: string;
  status: 'open' | 'in_review' | 'resolved';
  resolutionNote: string;
  resolvedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PasswordResetRequest {
  id: string;
  adminEmail: string;
  adminName: string;
  institutionId: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  tempCode: string | null;
  tempCodeHash?: string | null;
  tempCodeExpiresAt?: string | null;
  tempCodeRedeemedAt?: string | null;
  hasActiveCode?: boolean;
  reviewedBy: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export interface AuditLog {
  id: string;
  actorId: string | null;
  actorName: string;
  role: UserRole | 'system';
  institutionId?: string | null;
  action: string;
  targetModel: string;
  targetId: string;
  summary: string;
  ipAddress: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface BackupSnapshot {
  id: string;
  label: string;
  sizeMb: number;
  checksum: string;
  status: 'completed' | 'orphaned' | 'failed';
  tablesCount: number;
  backupFile?: string;
  createdBy: string;
  createdAt: string;
}

export interface SecurityPolicy {
  maxTabSwitches: number;
  framePollIntervalSeconds: number;
  mandatoryFullscreen: boolean;
  requireAccessCode: boolean;
  requireProctorHandshake: boolean;
  autoSubmitOnViolationLimit: boolean;
}

export interface GlobalSettings {
  platformName: string;
  maintenanceMode: boolean;
  publicRegistrationEnabled: boolean;
  defaultPassingPercent: number;
  defaultTabSwitchLimit: number;
  defaultFramePollSeconds: number;
  emailAlertsEnabled: boolean;
  telegramAlertsEnabled: boolean;
  webhookAlertsEnabled: boolean;
}

export interface AppState {
  institutions: Institution[];
  departments: Department[];
  users: UserRecord[];
  courses: Course[];
  exams: Exam[];
  questions: Question[];
  sessions: ExamSession[];
  submissions: Submission[];
  notifications: NotificationItem[];
  tickets: SupportTicket[];
  passwordResetRequests: PasswordResetRequest[];
  auditLogs: AuditLog[];
  backups: BackupSnapshot[];
  policy: SecurityPolicy;
  policiesByInstitution: Record<string, SecurityPolicy>;
  globalSettings: GlobalSettings;
  hiddenExamIdsByUser: Record<string, string[]>;
  idCounters: {
    student: number;
    teacher: number;
    admin: number;
    super_admin: number;
    ticket: number;
    receipt: number;
  };
}

export interface AuthSessionEntry {
  tokenHash: string;
  userId: string;
  createdAt: number;
  sessionStartedAt: number;
  expiresAt: number;
}

export interface StateRepository {
  readonly driver: 'sqlite' | 'json-atomic';
  readonly location: string;
  load(): AppState | null;
  save(state: AppState): void;
  clear?(): void;
  getStorageSizeBytes?(): number;
  getUserSettings?(userId: string): UserSettings | null;
  upsertUserSettings?(settings: UserSettings): UserSettings;
  deleteUserSettings?(userId: string): void;
  createAuthSession?(entry: AuthSessionEntry): void;
  getAuthSession?(tokenHash: string): AuthSessionEntry | null;
  rotateAuthSession?(oldTokenHash: string, nextEntry: AuthSessionEntry): boolean;
  deleteAuthSession?(tokenHash: string): void;
  deleteAllAuthSessionsForUser?(userId: string): number;
  deleteOtherAuthSessionsForUser?(userId: string, keepTokenHash?: string | null): number;
  pruneExpiredAuthSessions?(nowMs: number, maxSessionTtlMs: number): number;
  expireAuthSessionForTests?(tokenHash: string): void;
  getTableNames?(): string[];
  createBackupSnapshotFile?(backupId: string): { fileName: string; sizeMb: number; checksum: string; tablesCount: number };
  getBackupFilePath?(fileName: string): string | null;
  verifyBackupSnapshotFile?(
    fileName: string,
    expectedChecksum?: string
  ): { ok: boolean; actualChecksum?: string; tablesCount?: number; integrity?: string; reason?: string };
  deleteBackupFile?(fileName: string): void;
  clearBackupFiles?(): void;
  saveSessionHeartbeat?(session: ExamSession): void;
  saveSessionProgress?(session: ExamSession): void;
  saveSessionWithFlags?(session: ExamSession): void;
  saveSubmissionAtomic?(submission: Submission, session: ExamSession | null, receiptCounter: number): void;
  saveAuditLogRow?(log: AuditLog, maxKeep?: number): void;
  saveNotificationRow?(notif: NotificationItem, maxKeep?: number): void;
  saveBackupRow?(backup: BackupSnapshot): void;
  deleteBackupRow?(backupId: string): void;
  restoreFromBackupFile?(
    fileName: string,
    expectedChecksum?: string
  ): { ok: boolean; tablesRestored?: number; integrity?: string; actualChecksum?: string; reason?: string };
  close(): void;
}
