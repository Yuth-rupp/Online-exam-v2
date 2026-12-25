import type { Response } from 'express';
import { getState } from './store.ts';
import { canViewerSeePresence, isDepartmentInAdminScope } from './services/access.ts';
import type { PresenceStatus, UserPresence, UserRecord, UserRole } from './types.ts';

export type RealtimeEventType =
  | 'PROCTOR_KEY_REGISTERED'
  | 'PROCTOR_KEY_APPROVED'
  | 'EXAM_STREAM_EVENT'
  | 'STUDENT_FRAME_SUBMITTED'
  | 'SESSION_FORCE_ENDED'
  | 'USER_NOTIFICATION_CREATED'
  | 'AUDIT_LOG_RECORDED'
  | 'BACKUP_JOB_PROGRESS'
  | 'RESTORE_JOB_PROGRESS'
  | 'PRESENCE_UPDATED'
  | 'STATE_INVALIDATED';

export interface RealtimeEventTarget {
  targetRoles?: UserRole[];
  targetUserId?: string | null;
  targetUserIds?: string[];
  targetInstitutionId?: string | null;
  targetDepartmentId?: string | null;
  targetExamOwnerId?: string | null;
  /** Explicit opt-in ONLY for non-sensitive platform-wide signals (e.g. maintenance toggle). */
  broadcastAllAuthenticated?: boolean;
}

export interface RealtimeEvent extends RealtimeEventTarget {
  eventId: string;
  seq: number;
  type: RealtimeEventType;
  payload: Record<string, unknown>;
  timestamp: string;
}

interface SseClient {
  id: string;
  res: Response;
  userId: string;
  role: UserRole;
  institutionId: string;
  assignedDepartmentIds: string[];
  connectedAt: number;
}

const RING_BUFFER_LIMIT = 200;
const IDLE_AFTER_MS = 90_000;

let nextSeq = 1;
const ringBuffer: RealtimeEvent[] = [];
const clients = new Map<string, SseClient>();
const presenceMap = new Map<string, UserPresence>();

function getViewerRecord(client: SseClient): UserRecord | null {
  const user = getState().users.find((u) => u.id === client.userId);
  if (user && user.status !== 'suspended') return user;
  return null;
}

/**
 * Strict deny-by-default visibility filter applied identically to live broadcasts,
 * Last-Event-ID replay frames, and presence updates.
 */
export function isEventVisibleToClient(
  event: RealtimeEvent,
  client: Pick<SseClient, 'userId' | 'role' | 'institutionId' | 'assignedDepartmentIds'>
): boolean {
  if (client.role === 'super_admin') return true;

  if (event.broadcastAllAuthenticated) return true;

  // Explicit direct recipient targeting
  if (event.targetUserId && event.targetUserId === client.userId) return true;
  if (event.targetUserIds && event.targetUserIds.includes(client.userId)) return true;

  // Exam-owner teacher targeting
  if (event.targetExamOwnerId && client.role === 'teacher' && event.targetExamOwnerId === client.userId) {
    return true;
  }

  // Role targeting (with optional institution & department scope check for non-super_admin roles)
  if (event.targetRoles && event.targetRoles.length > 0 && event.targetRoles.includes(client.role)) {
    if (event.targetInstitutionId) {
      if (!client.institutionId || client.institutionId !== event.targetInstitutionId) {
        return false;
      }
    }
    if (client.role === 'admin' && event.targetDepartmentId) {
      const pseudoAdmin = {
        role: client.role,
        assignedDepartmentIds: client.assignedDepartmentIds,
      } as UserRecord;
      if (!isDepartmentInAdminScope(pseudoAdmin, event.targetDepartmentId)) {
        return false;
      }
    }
    return true;
  }

  // Deny by default if no explicit target matched
  return false;
}

function writeSseFrame(res: Response, event: RealtimeEvent): void {
  res.write(`id: ${event.seq}\n`);
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

export function addSseClient(
  res: Response,
  user: Pick<UserRecord, 'id' | 'role' | 'fullName' | 'institutionalId' | 'institutionId' | 'assignedDepartmentIds'>,
  lastEventId?: string | null
): string {
  const id = `${user.id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const client: SseClient = {
    id,
    res,
    userId: user.id,
    role: user.role,
    institutionId: user.institutionId || '',
    assignedDepartmentIds: user.assignedDepartmentIds || [],
    connectedAt: Date.now(),
  };
  clients.set(id, client);

  // Update live presence on connect (targeted broadcast only)
  updatePresence(user, 'online');

  const viewer = getViewerRecord(client);
  res.write(
    `data: ${JSON.stringify({
      eventId: `conn-${Date.now()}`,
      seq: nextSeq - 1,
      type: 'CONNECTED',
      payload: {
        clientId: id,
        connectedClients: user.role === 'super_admin' ? clients.size : undefined,
        serverNow: new Date().toISOString(),
        presence: getPresenceSnapshot(viewer),
      },
      timestamp: new Date().toISOString(),
    })}\n\n`
  );

  // Replay missed events strictly filtered for this client
  const lastSeq = lastEventId ? Number(lastEventId) : NaN;
  if (Number.isFinite(lastSeq) && lastSeq >= 0) {
    for (const evt of ringBuffer) {
      if (evt.seq > lastSeq && isEventVisibleToClient(evt, client)) {
        try {
          writeSseFrame(res, evt);
        } catch {
          clients.delete(id);
          break;
        }
      }
    }
  }

  return id;
}

export function removeSseClient(id: string): void {
  const existing = clients.get(id);
  clients.delete(id);
  if (!existing) return;

  const stillConnected = Array.from(clients.values()).some((c) => c.userId === existing.userId);
  if (!stillConnected) {
    const prev = presenceMap.get(existing.userId);
    if (prev) {
      const updated: UserPresence = {
        ...prev,
        status: 'disconnected',
        lastSeenAt: new Date().toISOString(),
      };
      presenceMap.set(existing.userId, updated);
      const state = getState();
      const targetUser = state.users.find((u) => u.id === existing.userId);
      const exam = prev.examId ? state.exams.find((e) => e.id === prev.examId) : null;
      broadcastEvent(
        'PRESENCE_UPDATED',
        { presence: updated },
        {
          targetUserId: existing.userId,
          targetExamOwnerId: exam?.teacherId ?? null,
          targetRoles: ['admin', 'super_admin'],
          targetInstitutionId: targetUser?.institutionId || null,
          targetDepartmentId: targetUser?.departmentId || null,
        }
      );
    }
  }
}

export function updatePresence(
  user: Pick<UserRecord, 'id' | 'role' | 'fullName' | 'institutionalId' | 'institutionId'> & { departmentId?: string | null },
  status: PresenceStatus,
  sessionId: string | null = null,
  examId: string | null = null
): UserPresence {
  const entry: UserPresence = {
    userId: user.id,
    role: user.role,
    fullName: user.fullName,
    institutionalId: user.institutionalId,
    status,
    sessionId,
    examId,
    lastSeenAt: new Date().toISOString(),
  };
  presenceMap.set(user.id, entry);

  const state = getState();
  const exam = examId ? state.exams.find((e) => e.id === examId) : null;
  broadcastEvent(
    'PRESENCE_UPDATED',
    { presence: entry },
    {
      targetUserId: user.id,
      targetExamOwnerId: exam?.teacherId ?? null,
      targetRoles: ['admin', 'super_admin'],
      targetInstitutionId: user.institutionId || null,
      targetDepartmentId: user.departmentId || null,
    }
  );
  return entry;
}

export function getPresenceSnapshot(viewer: UserRecord | null = null): UserPresence[] {
  if (!viewer) return [];
  const state = getState();
  const now = Date.now();
  return Array.from(presenceMap.values())
    .map((entry): UserPresence => {
      if (
        (entry.status === 'online' || entry.status === 'in_exam') &&
        now - new Date(entry.lastSeenAt).getTime() > IDLE_AFTER_MS
      ) {
        return { ...entry, status: 'idle' };
      }
      return entry;
    })
    .filter((entry) => canViewerSeePresence(state, viewer, entry));
}

export function getConnectedClientCount(): number {
  return clients.size;
}

export function broadcastEvent(
  type: RealtimeEventType,
  payload: Record<string, unknown>,
  options?: RealtimeEventTarget
): RealtimeEvent {
  const seq = nextSeq++;
  const event: RealtimeEvent = {
    eventId: String(seq),
    seq,
    type,
    targetRoles: options?.targetRoles,
    targetUserId: options?.targetUserId ?? null,
    targetUserIds: options?.targetUserIds,
    targetInstitutionId: options?.targetInstitutionId ?? null,
    targetDepartmentId: options?.targetDepartmentId ?? null,
    targetExamOwnerId: options?.targetExamOwnerId ?? null,
    broadcastAllAuthenticated: options?.broadcastAllAuthenticated,
    payload,
    timestamp: new Date().toISOString(),
  };

  ringBuffer.push(event);
  if (ringBuffer.length > RING_BUFFER_LIMIT) {
    ringBuffer.shift();
  }

  for (const [id, client] of clients.entries()) {
    if (!isEventVisibleToClient(event, client)) continue;
    try {
      writeSseFrame(client.res, event);
    } catch {
      clients.delete(id);
    }
  }

  return event;
}

export function clearAllPresence(): void {
  presenceMap.clear();
  ringBuffer.length = 0;
}

export function resetRealtimeForTests(): void {
  ringBuffer.length = 0;
  clients.clear();
  presenceMap.clear();
  nextSeq = 1;
}

// Keep-alive heartbeat every 20s
setInterval(() => {
  const ping = `: heartbeat ${Date.now()}\n\n`;
  for (const [id, client] of clients.entries()) {
    try {
      client.res.write(ping);
    } catch {
      clients.delete(id);
    }
  }
}, 20_000).unref?.();
