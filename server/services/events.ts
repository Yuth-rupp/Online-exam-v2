import { getConnectedClientCount, getPresenceSnapshot, broadcastEvent } from '../realtime.ts';
import { getRepository, getState, getUserSettings, appendAuditLog, appendNotification, stripPassword } from '../store.ts';
import { computeSessionRemainingSeconds } from './examEngine.ts';
import type { UserRecord, UserRole } from '../types.ts';

export function emitAudit(
  actor: UserRecord | null,
  action: string,
  targetModel: string,
  targetId: string,
  summary: string,
  payload: Record<string, unknown> = {},
  ipAddress = '127.0.0.1'
) {
  const log = appendAuditLog({
    actorId: actor?.id ?? null,
    actorName: actor?.fullName ?? 'System',
    role: actor?.role ?? 'system',
    action,
    targetModel,
    targetId,
    summary,
    ipAddress,
    payload,
  });
  broadcastEvent('AUDIT_LOG_RECORDED', { log }, { targetRoles: ['super_admin', 'admin'] });
  return log;
}

export function emitNotification(params: {
  targetRole: UserRole | 'all';
  targetUserId?: string | null;
  title: string;
  message: string;
  severity?: 'info' | 'success' | 'warning' | 'critical';
}) {
  const notification = appendNotification({
    targetRole: params.targetRole,
    targetUserId: params.targetUserId ?? null,
    title: params.title,
    message: params.message,
    severity: params.severity ?? 'info',
  });
  broadcastEvent(
    'USER_NOTIFICATION_CREATED',
    { notification },
    {
      targetRoles: params.targetRole === 'all' ? undefined : [params.targetRole],
      targetUserId: params.targetUserId ?? null,
    }
  );
  return notification;
}

export function buildPublicState(currentUser: UserRecord | null) {
  const state = getState();
  const nowMs = Date.now();
  const normalizedSessions = state.sessions.map((s) => ({
    ...s,
    timeRemainingSeconds:
      s.status === 'in_progress' || s.status === 'flagged'
        ? computeSessionRemainingSeconds(s, nowMs)
        : s.timeRemainingSeconds,
  }));

  return {
    serverNow: new Date(nowMs).toISOString(),
    institutions: state.institutions,
    departments: state.departments,
    users: state.users.map(stripPassword),
    courses: state.courses,
    exams: state.exams,
    questions: state.questions,
    sessions: normalizedSessions,
    submissions: state.submissions,
    notifications: currentUser
      ? state.notifications.filter(
          (n) =>
            n.targetRole === 'all' ||
            n.targetUserId === currentUser.id ||
            (n.targetUserId === null && n.targetRole === currentUser.role)
        )
      : [],
    tickets: state.tickets,
    passwordResetRequests: state.passwordResetRequests,
    auditLogs: state.auditLogs,
    backups: state.backups,
    policy: state.policy,
    globalSettings: state.globalSettings,
    hiddenExamIds: currentUser ? state.hiddenExamIdsByUser[currentUser.id] || [] : [],
    ...(currentUser ? { userSettings: getUserSettings(currentUser) } : {}),
    presence: getPresenceSnapshot(),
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
