import crypto from 'node:crypto';
import type { CameraState } from '../types.ts';

export const SNAPSHOT_MAX_BYTES = 64 * 1024; // 64 KB decoded max per thumbnail
export const SNAPSHOT_MAX_FRAMES_PER_SESSION = 3;
export const SNAPSHOT_RETENTION_MINUTES = 10;
export const SNAPSHOT_RETENTION_MS = SNAPSHOT_RETENTION_MINUTES * 60_000;
const MAX_TRACKED_SESSIONS = 500;

export interface ProctorSnapshot {
  id: string;
  sessionId: string;
  capturedAt: string;
  capturedAtMs: number;
  mimeType: 'image/jpeg' | 'image/webp';
  byteSize: number;
  dataUrl: string;
}

export interface PublicProctorSnapshot {
  id: string;
  capturedAt: string;
  mimeType: 'image/jpeg' | 'image/webp';
  byteSize: number;
  dataUrl: string;
}

const snapshotsBySession = new Map<string, ProctorSnapshot[]>();

export const CAMERA_STATE_LABELS: Record<CameraState, string> = {
  on: 'Camera active (snapshot received)',
  blocked: 'Camera blocked (permission denied)',
  not_found: 'No camera detected',
  disconnected: 'Camera disconnected',
  off: 'Camera off (no consent)',
};

function hasValidSnapshotMagicBytes(mime: 'image/jpeg' | 'image/webp', buffer: Buffer): boolean {
  if (buffer.length < 12) return false;
  if (mime === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  return (
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  );
}

/**
 * Validates that a webcam snapshot is a small base64 JPEG or WebP data URI
 * with genuine image magic bytes. Rejects SVG, HTML, PNG bombs, and oversized payloads.
 */
export function validateSnapshotDataUrl(
  input: unknown
): { ok: true; dataUrl: string; mimeType: 'image/jpeg' | 'image/webp'; byteSize: number } | { ok: false; error: string } {
  if (typeof input !== 'string' || !input.trim()) {
    return { ok: false, error: 'Snapshot image data is required when camera state is on.' };
  }
  const value = input.trim();
  const match = /^data:(image\/jpeg|image\/webp);base64,([A-Za-z0-9+/=]+)$/i.exec(value);
  if (!match) {
    return { ok: false, error: 'Snapshot must be a base64-encoded JPEG or WebP data URI.' };
  }
  const mimeType = match[1].toLowerCase() as 'image/jpeg' | 'image/webp';
  const approxBytes = Math.floor((match[2].length * 3) / 4);
  if (approxBytes > SNAPSHOT_MAX_BYTES + 2) {
    return { ok: false, error: `Snapshot exceeds the ${Math.round(SNAPSHOT_MAX_BYTES / 1024)} KB maximum size.` };
  }
  const decoded = Buffer.from(match[2], 'base64');
  if (decoded.length === 0 || decoded.length > SNAPSHOT_MAX_BYTES) {
    return { ok: false, error: `Snapshot exceeds the ${Math.round(SNAPSHOT_MAX_BYTES / 1024)} KB maximum size.` };
  }
  if (!hasValidSnapshotMagicBytes(mimeType, decoded)) {
    return { ok: false, error: 'Snapshot image bytes do not match the declared JPEG/WebP format.' };
  }
  return {
    ok: true,
    dataUrl: `data:${mimeType};base64,${decoded.toString('base64')}`,
    mimeType,
    byteSize: decoded.length,
  };
}

export function pruneExpiredSnapshots(nowMs = Date.now()): number {
  const cutoff = nowMs - SNAPSHOT_RETENTION_MS;
  let removed = 0;
  for (const [sessionId, list] of snapshotsBySession.entries()) {
    const kept = list.filter((frame) => frame.capturedAtMs > cutoff);
    removed += list.length - kept.length;
    if (kept.length === 0) {
      snapshotsBySession.delete(sessionId);
    } else if (kept.length !== list.length) {
      snapshotsBySession.set(sessionId, kept);
    }
  }
  return removed;
}

export function recordSessionSnapshot(params: {
  sessionId: string;
  dataUrl: string;
  mimeType: 'image/jpeg' | 'image/webp';
  byteSize: number;
  nowMs?: number;
}): { frame: PublicProctorSnapshot; frameCount: number } {
  const nowMs = params.nowMs ?? Date.now();
  pruneExpiredSnapshots(nowMs);

  // Evict oldest session bucket if global memory cap is reached
  if (!snapshotsBySession.has(params.sessionId) && snapshotsBySession.size >= MAX_TRACKED_SESSIONS) {
    const oldestKey = snapshotsBySession.keys().next().value;
    if (oldestKey) snapshotsBySession.delete(oldestKey);
  }

  const capturedAt = new Date(nowMs).toISOString();
  const entry: ProctorSnapshot = {
    id: `snp-${crypto.randomBytes(6).toString('hex')}`,
    sessionId: params.sessionId,
    capturedAt,
    capturedAtMs: nowMs,
    mimeType: params.mimeType,
    byteSize: params.byteSize,
    dataUrl: params.dataUrl,
  };

  const existing = snapshotsBySession.get(params.sessionId) ?? [];
  const next = [entry, ...existing].slice(0, SNAPSHOT_MAX_FRAMES_PER_SESSION);
  snapshotsBySession.set(params.sessionId, next);

  return {
    frame: {
      id: entry.id,
      capturedAt: entry.capturedAt,
      mimeType: entry.mimeType,
      byteSize: entry.byteSize,
      dataUrl: entry.dataUrl,
    },
    frameCount: next.length,
  };
}

export function getSessionSnapshots(sessionId: string, nowMs = Date.now()): PublicProctorSnapshot[] {
  pruneExpiredSnapshots(nowMs);
  const list = snapshotsBySession.get(sessionId) ?? [];
  return list.map((f) => ({
    id: f.id,
    capturedAt: f.capturedAt,
    mimeType: f.mimeType,
    byteSize: f.byteSize,
    dataUrl: f.dataUrl,
  }));
}

export function getSessionSnapshotMeta(
  sessionId: string,
  nowMs = Date.now()
): { count: number; lastCapturedAt: string | null } {
  pruneExpiredSnapshots(nowMs);
  const list = snapshotsBySession.get(sessionId);
  if (!list || list.length === 0) return { count: 0, lastCapturedAt: null };
  return { count: list.length, lastCapturedAt: list[0].capturedAt };
}

export function clearSessionSnapshots(sessionId: string): void {
  snapshotsBySession.delete(sessionId);
}

export function resetSnapshotsForTests(): void {
  snapshotsBySession.clear();
}

// Background cleanup every minute so expired thumbnails are removed even if no proctor opens the wall
setInterval(() => {
  pruneExpiredSnapshots();
}, 60_000).unref?.();
