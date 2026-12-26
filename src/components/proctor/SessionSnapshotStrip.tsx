import { useCallback, useEffect, useState } from 'react';
import { Camera, CameraOff, Eye, ShieldAlert, VideoOff } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { relativeTime } from '../../lib/utils';
import { Modal } from '../ui';
import type { CameraState, ExamSession } from '../../types';

interface SnapshotFrame {
  id: string;
  capturedAt: string;
  mimeType: 'image/jpeg' | 'image/webp';
  byteSize: number;
  dataUrl: string;
}

interface SnapshotResponse {
  sessionId: string;
  cameraState: CameraState;
  lastFrameLabel: string;
  lastSnapshotAt: string | null;
  retentionMinutes: number;
  maxFramesPerSession: number;
  frames: SnapshotFrame[];
}

const STATE_BADGE: Record<CameraState, { label: string; className: string }> = {
  on: {
    label: 'Camera on',
    className: 'bg-[#10B981]/12 border-[#10B981]/30 text-[#047857] dark:text-[#34D399]',
  },
  blocked: {
    label: 'Blocked',
    className: 'bg-[#F43F5E]/12 border-[#F43F5E]/30 text-[#BE123C] dark:text-[#FB7185]',
  },
  not_found: {
    label: 'Not found',
    className: 'bg-[#F59E0B]/12 border-[#F59E0B]/30 text-[#B45309] dark:text-[#FBBF24]',
  },
  disconnected: {
    label: 'Disconnected',
    className: 'bg-[#F59E0B]/12 border-[#F59E0B]/30 text-[#B45309] dark:text-[#FBBF24]',
  },
  off: {
    label: 'Off',
    className: 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--muted)]',
  },
};

interface SessionSnapshotStripProps {
  session: ExamSession;
  studentName: string;
  token: string;
}

export function SessionSnapshotStrip({ session, studentName, token }: SessionSnapshotStripProps) {
  const [frames, setFrames] = useState<SnapshotFrame[]>([]);
  const [retentionMinutes, setRetentionMinutes] = useState(10);
  const [maxFrames, setMaxFrames] = useState(3);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  const isActive =
    session.status === 'waiting_handshake' ||
    session.status === 'in_progress' ||
    session.status === 'flagged';

  const cameraState: CameraState =
    session.cameraState || (session.cameraActive ? 'on' : 'off');
  const badge = STATE_BADGE[cameraState];

  const loadSnapshots = useCallback(async () => {
    if (!token || !isActive) {
      setFrames([]);
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<SnapshotResponse>(
        `/api/sessions/${session.id}/snapshots`,
        { method: 'GET' },
        token
      );
      setFrames(res.frames || []);
      setRetentionMinutes(res.retentionMinutes || 10);
      setMaxFrames(res.maxFramesPerSession || 3);
    } catch {
      // If unauthorized or expired, clear any stale local thumbnails
      setFrames([]);
    } finally {
      setLoading(false);
    }
  }, [session.id, token, isActive]);

  useEffect(() => {
    if (!isActive) {
      setFrames([]);
      return;
    }
    if (cameraState === 'on' || (session.snapshotCount && session.snapshotCount > 0)) {
      void loadSnapshots();
    } else {
      setFrames([]);
    }
  }, [isActive, cameraState, session.lastSnapshotAt, session.snapshotCount, loadSnapshots]);

  const latest = frames[0] ?? null;

  return (
    <>
      <div className="p-3 rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border)] flex items-center gap-3">
        <button
          type="button"
          disabled={!latest}
          onClick={() => latest && setModalOpen(true)}
          aria-label={latest ? `Inspect recent camera snapshots for ${studentName}` : `No camera snapshot for ${studentName}`}
          className={`relative w-24 aspect-[4/3] rounded-lg overflow-hidden border border-[var(--border)] bg-[var(--surface)] shrink-0 flex items-center justify-center ${
            latest ? 'cursor-pointer hover:border-[var(--brand)]/60' : 'cursor-default'
          }`}
        >
          {latest ? (
            <img
              src={latest.dataUrl}
              alt={`Recent webcam snapshot of ${studentName}`}
              className="w-full h-full object-cover"
            />
          ) : cameraState === 'blocked' ? (
            <ShieldAlert className="w-4 h-4 text-[#F43F5E]" aria-hidden="true" />
          ) : cameraState === 'on' ? (
            <Camera className="w-4 h-4 text-[var(--muted)]" aria-hidden="true" />
          ) : (
            <VideoOff className="w-4 h-4 text-[var(--muted)]" aria-hidden="true" />
          )}
        </button>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold whitespace-nowrap ${badge.className}`}
            >
              {badge.label}
            </span>
            {latest && (
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="text-[11px] font-semibold text-[var(--brand)] hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Eye className="w-3 h-3" aria-hidden="true" />
                {frames.length} frame{frames.length === 1 ? '' : 's'}
              </button>
            )}
          </div>
          <p className="text-[11px] text-[var(--muted)] truncate">
            {latest
              ? `Snapshot ${relativeTime(latest.capturedAt)}`
              : loading
                ? 'Checking recent frames...'
                : session.lastFrameLabel || 'No camera snapshot'}
          </p>
          <p className="text-[10px] text-[var(--muted)]">
            {latest
              ? `Up to ${maxFrames} frames kept · ${retentionMinutes}m TTL`
              : cameraState === 'on'
                ? 'Awaiting first thumbnail'
                : 'No automated face or identity checks'}
          </p>
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={`Recent Snapshots · ${studentName}`}
        subtitle={`Proctor-only view. Showing up to ${maxFrames} recent frames kept for ${retentionMinutes} minutes and cleared when the exam ends.`}
        size="lg"
      >
        <div className="space-y-4">
          {frames.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--muted)] space-y-2">
              <CameraOff className="w-6 h-6 mx-auto text-[var(--muted)]" aria-hidden="true" />
              <p>No active snapshots available. Frames expire after {retentionMinutes} minutes or when the exam ends.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {frames.map((frame, index) => (
                <figure
                  key={frame.id}
                  className="rounded-xl overflow-hidden border border-[var(--border)] bg-[var(--surface-2)]/60"
                >
                  <div className="aspect-[4/3] bg-[var(--surface)]">
                    <img
                      src={frame.dataUrl}
                      alt={`Snapshot ${index + 1} for ${studentName} at ${new Date(frame.capturedAt).toLocaleTimeString()}`}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <figcaption className="px-2.5 py-2 text-[10px] font-mono text-[var(--muted)] flex items-center justify-between gap-2 tabular-nums">
                    <span>{index === 0 ? 'Latest' : relativeTime(frame.capturedAt)}</span>
                    <span>{Math.max(1, Math.round(frame.byteSize / 1024))} KB</span>
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
          <p className="text-[11px] text-[var(--muted)]">
            These images are raw periodic webcam thumbnails only. ExamShield Pro does not perform automated face recognition or identity verification.
          </p>
        </div>
      </Modal>
    </>
  );
}
