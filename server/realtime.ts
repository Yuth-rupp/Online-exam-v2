import type { Response } from 'express';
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

export interface RealtimeEvent {
  eventId: string;
  seq: number;
  type: RealtimeEventType;
  targetRoles?: UserRole[];
  targetUserId?: string | null;
  payload: Record<string, unknown>;
  timestamp: string;
}

interface SseClient {
  id: string;
  res: Response;
  userId: string;
  role: UserRole;
  connectedAt: number;
}

const RING_BUFFER_LIMIT = 200;
const IDLE_AFTER_MS = 90_000;

let nextSeq = 1;
const ringBuffer: RealtimeEvent[] = [];
const clients = new Map<string, SseClient>();
const presenceMap = new Map<string, UserPresence>();

function isEventVisibleToClient(event: RealtimeEvent, client: { userId: string; role: UserRole }): boolean {
  if (client.role === 'super_admin') return true;
  if (event.targetUserId && event.targetUserId === client.userId) return true;
  if (event.targetRoles && event.targetRoles.length > 0) {
    return event.targetRoles.includes(client.role);
  }
  return true;
}

function writeSseFrame(res: Response, event: RealtimeEvent): void {
  res.write(`id: ${event.seq}\n`);
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

export function addSseClient(
  res: Response,
  user: Pick<UserRecord, 'id' | 'role' | 'fullName' | 'institutionalId'>,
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
    connectedAt: Date.now(),
  };
  clients.set(id, client);

  // Update live presence on connect
  updatePresence(user, 'online');

  res.write(
    `data: ${JSON.stringify({
      eventId: `conn-${Date.now()}`,
      seq: nextSeq - 1,
      type: 'CONNECTED',
      payload: {
        clientId: id,
        connectedClients: clients.size,
        serverNow: new Date().toISOString(),
        presence: getPresenceSnapshot(),
      },
      timestamp: new Date().toISOString(),
    })}\n\n`
  );

  // Replay missed events if client sent Last-Event-ID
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

  // Mark disconnected only if user has no remaining open tabs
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
      broadcastEvent('PRESENCE_UPDATED', { presence: updated });
    }
  }
}

export function updatePresence(
  user: Pick<UserRecord, 'id' | 'role' | 'fullName' | 'institutionalId'>,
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
  broadcastEvent('PRESENCE_UPDATED', { presence: entry });
  return entry;
}

export function getPresenceSnapshot(): UserPresence[] {
  const now = Date.now();
  return Array.from(presenceMap.values()).map((entry) => {
    if (
      (entry.status === 'online' || entry.status === 'in_exam') &&
      now - new Date(entry.lastSeenAt).getTime() > IDLE_AFTER_MS
    ) {
      return { ...entry, status: 'idle' };
    }
    return entry;
  });
}

export function getConnectedClientCount(): number {
  return clients.size;
}

export function broadcastEvent(
  type: RealtimeEventType,
  payload: Record<string, unknown>,
  options?: { targetRoles?: UserRole[]; targetUserId?: string | null }
): RealtimeEvent {
  const seq = nextSeq++;
  const event: RealtimeEvent = {
    eventId: String(seq),
    seq,
    type,
    targetRoles: options?.targetRoles,
    targetUserId: options?.targetUserId ?? null,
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

// Keep-alive heartbeat every 20s with serverNow clock reference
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
