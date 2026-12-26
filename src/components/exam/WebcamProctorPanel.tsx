import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, RefreshCw, ShieldAlert, VideoOff } from 'lucide-react';
import type { CameraState } from '../../types';

export const SNAPSHOT_RETENTION_MINUTES = 10;
export const SNAPSHOT_MAX_FRAMES = 3;
export const SNAPSHOT_MAX_WIDTH = 320;
export const SNAPSHOT_MAX_HEIGHT = 240;
export const SNAPSHOT_JPEG_QUALITY = 0.55;

export const CAMERA_STATE_META: Record<
  CameraState,
  { label: string; detail: string; toneClass: string }
> = {
  on: {
    label: 'Camera on',
    detail: 'Live self-preview active.',
    toneClass: 'bg-[#10B981]/12 border-[#10B981]/30 text-[#047857] dark:text-[#34D399]',
  },
  blocked: {
    label: 'Camera blocked',
    detail: 'Browser permission denied. Allow camera access in site settings and retry.',
    toneClass: 'bg-[#F43F5E]/12 border-[#F43F5E]/30 text-[#BE123C] dark:text-[#FB7185]',
  },
  not_found: {
    label: 'Camera not found',
    detail: 'No video input device detected on this browser or device.',
    toneClass: 'bg-[#F59E0B]/12 border-[#F59E0B]/30 text-[#B45309] dark:text-[#FBBF24]',
  },
  disconnected: {
    label: 'Camera disconnected',
    detail: 'Camera stream stopped or is busy in another app.',
    toneClass: 'bg-[#F59E0B]/12 border-[#F59E0B]/30 text-[#B45309] dark:text-[#FBBF24]',
  },
  off: {
    label: 'Camera off',
    detail: 'Waiting for your consent before accessing your webcam.',
    toneClass: 'bg-[var(--surface-2)] border-[var(--border)] text-[var(--muted)]',
  },
};

export function mapMediaErrorToCameraState(err: unknown): CameraState {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name || '')
      : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'blocked';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return 'not_found';
  }
  return 'disconnected';
}

function captureCompressedFrame(video: HTMLVideoElement): string | null {
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }
  const scale = Math.min(1, SNAPSHOT_MAX_WIDTH / video.videoWidth, SNAPSHOT_MAX_HEIGHT / video.videoHeight);
  const targetW = Math.max(1, Math.round(video.videoWidth * scale));
  const targetH = Math.max(1, Math.round(video.videoHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, targetW, targetH);
  const dataUrl = canvas.toDataURL('image/jpeg', SNAPSHOT_JPEG_QUALITY);
  return dataUrl.startsWith('data:image/jpeg;base64,') ? dataUrl : null;
}

export interface WebcamController {
  stream: MediaStream | null;
  cameraState: CameraState;
  consentGranted: boolean;
  starting: boolean;
  grantConsent: () => void;
  revokeConsent: () => void;
  retry: () => void;
}

/**
 * Single shared MediaStream lifecycle hook so desktop sidebar, mobile drawer,
 * and focus-mode preview never call getUserMedia() twice.
 */
export function useWebcamProctor(params: {
  active: boolean;
  intervalSeconds: number;
  initialConsent: boolean;
  onSnapshot: (payload: { cameraState: CameraState; imageDataUrl?: string }) => Promise<void> | void;
}): WebcamController {
  const { active, intervalSeconds, initialConsent, onSnapshot } = params;
  const [consentGranted, setConsentGranted] = useState(initialConsent);
  const [cameraState, setCameraState] = useState<CameraState>('off');
  const [starting, setStarting] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const captureVideoRef = useRef<HTMLVideoElement | null>(null);
  const activeRef = useRef(active);
  const onSnapshotRef = useRef(onSnapshot);
  activeRef.current = active;
  onSnapshotRef.current = onSnapshot;

  // Sync initialConsent when hydrating a session after mount
  const hydratedConsentRef = useRef(false);
  useEffect(() => {
    if (!hydratedConsentRef.current && initialConsent) {
      hydratedConsentRef.current = true;
      setConsentGranted(true);
    }
  }, [initialConsent]);

  const stopStream = useCallback(() => {
    const current = streamRef.current;
    if (current) {
      current.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      streamRef.current = null;
    }
    if (captureVideoRef.current) {
      captureVideoRef.current.srcObject = null;
    }
    setStream(null);
  }, []);

  const reportNonActiveState = useCallback((next: CameraState) => {
    setCameraState(next);
    if (next !== 'on' && activeRef.current) {
      void onSnapshotRef.current({ cameraState: next });
    }
  }, []);

  const startCamera = useCallback(async () => {
    if (!activeRef.current) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      reportNonActiveState('not_found');
      return;
    }
    stopStream();
    setStarting(true);
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: SNAPSHOT_MAX_WIDTH },
          height: { ideal: SNAPSHOT_MAX_HEIGHT },
          facingMode: 'user',
        },
        audio: false,
      });
      if (!activeRef.current) {
        nextStream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = nextStream;
      setStream(nextStream);
      const track = nextStream.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          stopStream();
          reportNonActiveState('disconnected');
        };
      }
      if (!captureVideoRef.current) {
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        captureVideoRef.current = video;
      }
      captureVideoRef.current.srcObject = nextStream;
      await captureVideoRef.current.play().catch(() => {});
      setCameraState('on');
    } catch (err) {
      stopStream();
      reportNonActiveState(mapMediaErrorToCameraState(err));
    } finally {
      setStarting(false);
    }
  }, [stopStream, reportNonActiveState]);

  useEffect(() => {
    if (!active) {
      stopStream();
      return;
    }
    if (consentGranted) {
      void startCamera();
    } else {
      stopStream();
      reportNonActiveState('off');
    }
    return () => {
      stopStream();
    };
  }, [active, consentGranted, startCamera, stopStream, reportNonActiveState]);

  useEffect(() => {
    if (!active || cameraState !== 'on') return;
    const pollMs = Math.max(5, intervalSeconds) * 1000;
    const captureAndSend = () => {
      const video = captureVideoRef.current;
      if (!video || !streamRef.current) return;
      const imageDataUrl = captureCompressedFrame(video);
      if (imageDataUrl) {
        void onSnapshotRef.current({ cameraState: 'on', imageDataUrl });
      }
    };
    const initialTimer = window.setTimeout(captureAndSend, 1200);
    const id = window.setInterval(captureAndSend, pollMs);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(id);
    };
  }, [active, cameraState, intervalSeconds]);

  const grantConsent = useCallback(() => setConsentGranted(true), []);
  const revokeConsent = useCallback(() => {
    setConsentGranted(false);
    stopStream();
    reportNonActiveState('off');
  }, [stopStream, reportNonActiveState]);
  const retry = useCallback(() => {
    if (consentGranted) void startCamera();
    else setConsentGranted(true);
  }, [consentGranted, startCamera]);

  return {
    stream,
    cameraState,
    consentGranted,
    starting,
    grantConsent,
    revokeConsent,
    retry,
  };
}

interface WebcamProctorPanelProps {
  controller: WebcamController;
  intervalSeconds: number;
  lastUploadedAt: string | null;
  compact?: boolean;
}

export function WebcamProctorPanel({
  controller,
  intervalSeconds,
  lastUploadedAt,
  compact = false,
}: WebcamProctorPanelProps) {
  const { stream, cameraState, consentGranted, starting, grantConsent, revokeConsent, retry } = controller;
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (stream && cameraState === 'on') {
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      void el.play().catch(() => {});
    } else if (el.srcObject) {
      el.srcObject = null;
    }
  }, [stream, cameraState]);

  const meta = CAMERA_STATE_META[cameraState];

  if (compact) {
    return (
      <div
        className="fixed bottom-4 right-4 z-40 w-44 rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-lg overflow-hidden"
        aria-label="Camera self-preview"
      >
        <div className="relative aspect-[4/3] bg-[var(--surface-2)] flex items-center justify-center">
          <video
            ref={videoRef}
            muted
            playsInline
            autoPlay
            className={`w-full h-full object-cover scale-x-[-1] ${cameraState === 'on' ? 'block' : 'hidden'}`}
          />
          {cameraState !== 'on' && (
            <VideoOff className="w-5 h-5 text-[var(--muted)]" aria-hidden="true" />
          )}
          <span
            className={`absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-full border text-[10px] font-semibold backdrop-blur-sm ${meta.toneClass}`}
          >
            {meta.label}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="pt-4 border-t border-[var(--border)] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold font-display text-[var(--ink)] flex items-center gap-1.5">
          {cameraState === 'on' ? (
            <Camera className="w-3.5 h-3.5 text-[#10B981]" aria-hidden="true" />
          ) : cameraState === 'blocked' ? (
            <ShieldAlert className="w-3.5 h-3.5 text-[#F43F5E]" aria-hidden="true" />
          ) : (
            <CameraOff className="w-3.5 h-3.5 text-[var(--muted)]" aria-hidden="true" />
          )}
          Webcam Preview
        </p>
        <span
          className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold whitespace-nowrap ${meta.toneClass}`}
        >
          {meta.label}
        </span>
      </div>

      <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden border border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-center">
        <video
          ref={videoRef}
          muted
          playsInline
          autoPlay
          aria-label="Your webcam self-preview"
          className={`w-full h-full object-cover scale-x-[-1] ${cameraState === 'on' ? 'block' : 'hidden'}`}
        />
        {cameraState !== 'on' && (
          <div className="px-3 text-center space-y-1.5">
            <VideoOff className="w-5 h-5 text-[var(--muted)] mx-auto" aria-hidden="true" />
            <p className="text-[11px] font-semibold text-[var(--ink)]">{meta.label}</p>
            <p className="text-[10px] text-[var(--muted)] leading-snug">{meta.detail}</p>
          </div>
        )}
      </div>

      <p className="text-[11px] text-[var(--muted)] leading-relaxed">
        When enabled, a small compressed snapshot is sent every{' '}
        <span className="font-mono font-semibold text-[var(--ink)] tabular-nums">
          {Math.max(5, intervalSeconds)}s
        </span>
        . Only this exam&apos;s proctor can view it. Up to{' '}
        <span className="font-semibold text-[var(--ink)]">{SNAPSHOT_MAX_FRAMES} recent frames</span>{' '}
        are kept for{' '}
        <span className="font-semibold text-[var(--ink)]">{SNAPSHOT_RETENTION_MINUTES} minutes</span>{' '}
        and deleted when your exam ends. No automated face or identity checks are performed.
      </p>

      {lastUploadedAt && cameraState === 'on' && (
        <p className="text-[10px] font-mono text-[var(--muted)] tabular-nums">
          Last snapshot sent {new Date(lastUploadedAt).toLocaleTimeString()}
        </p>
      )}

      <div className="flex items-center gap-2">
        {!consentGranted ? (
          <button
            type="button"
            onClick={grantConsent}
            disabled={starting}
            className="flex-1 h-9 px-3 rounded-xl bg-[var(--brand)] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer"
          >
            {starting ? 'Requesting camera...' : 'Allow & Turn On Camera'}
          </button>
        ) : (
          <>
            {cameraState !== 'on' && (
              <button
                type="button"
                onClick={retry}
                disabled={starting}
                className="flex-1 h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--ink)] text-xs font-semibold flex items-center justify-center gap-1.5 hover:border-[var(--brand)]/50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${starting ? 'animate-spin' : ''}`} aria-hidden="true" />
                Retry Camera
              </button>
            )}
            <button
              type="button"
              onClick={revokeConsent}
              className="flex-1 h-9 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)] text-xs font-semibold cursor-pointer"
            >
              Turn Off Camera
            </button>
          </>
        )}
      </div>
    </div>
  );
}
