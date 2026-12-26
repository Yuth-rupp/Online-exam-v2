export type UserRole = 'student' | 'teacher' | 'admin' | 'super_admin';

export type FlagSeverity = 'info' | 'warning' | 'critical';

export type PresenceStatus = 'online' | 'in_exam' | 'idle' | 'disconnected';

export type ConnectionStatus = 'live' | 'reconnecting' | 'offline';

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

export interface SafeUser {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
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
  totpEnabled?: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface RolePreferences {
  examFontSize?: 'normal' | 'large';
  highContrastExamMode?: boolean;
  reducedMotion?: boolean;
  defaultExamDurationMinutes?: number;
  proctorAlertChime?: boolean;
  aiRubricAutoSuggest?: boolean;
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
  correctAnswer?: string;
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
  accessCode?: string;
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
  cameraState?: CameraState;
  lastHeartbeatAt: string;
  lastFrameLabel: string;
  lastSnapshotAt?: string | null;
  snapshotCount?: number;
  currentQuestionIndex: number;
  totalQuestions: number;
  answeredCount: number;
  timeRemainingSeconds: number;
  expiresAt?: string;
  riskScore?: number;
  trustScore: number;
  flags: IntegrityFlag[];
  draftAnswers: Record<string, string>;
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

export interface SystemHealth {
  connectedClients: number;
  activeSessions: number;
  queueWorkers: number;
  storageUsedMb: number;
  geminiConfigured: boolean;
  storageDriver?: string;
}

export interface AppDataPayload {
  serverNow?: string;
  user: SafeUser;
  institutions: Institution[];
  departments: Department[];
  users: SafeUser[];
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
  globalSettings: GlobalSettings;
  hiddenExamIds: string[];
  userSettings?: UserSettings;
  presence?: UserPresence[];
  systemHealth: SystemHealth;
}
