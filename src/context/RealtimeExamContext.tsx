import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { ConnectionStatus, UserPresence } from '../types';

export interface ToastMessage {
  id: string;
  title: string;
  message: string;
  severity: 'info' | 'success' | 'warning' | 'critical';
}

export interface JobProgress {
  jobId: string;
  type: 'backup' | 'restore';
  stage: string;
  progress: number;
  detail: string;
  snapshotId?: string;
}

export interface RealtimeExamContextValue {
  sseConnected: boolean;
  connectionStatus: ConnectionStatus;
  presenceMap: Record<string, UserPresence>;
  serverOffsetMs: number;
  getServerNowMs: () => number;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  jobProgress: JobProgress | null;
  activeExamId: string | null;
  setActiveExamId: (examId: string | null) => void;
  activeSessionId: string | null;
  setActiveSessionId: (sessionId: string | null) => void;
  broadcastLocalEvent: (type: string, payload: Record<string, unknown>) => void;
  setPresenceMap: React.Dispatch<React.SetStateAction<Record<string, UserPresence>>>;
  setJobProgress: React.Dispatch<React.SetStateAction<JobProgress | null>>;
  syncServerClock: (serverNow?: string) => void;
  setRealtimeConnection: (status: ConnectionStatus, connected: boolean, broadcaster: (type: string, payload: Record<string, unknown>) => void) => void;
}

const RealtimeExamContext = createContext<RealtimeExamContextValue | null>(null);

const noopBroadcast = () => {};

/**
 * Isolates high-frequency realtime telemetry (presence, clock offset, SSE status,
 * backup progress, active exam session, toasts) from stable auth/theme state.
 */
export function RealtimeExamProvider({ children }: { children: React.ReactNode }) {
  const [presenceMap, setPresenceMap] = useState<Record<string, UserPresence>>({});
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [jobProgress, setJobProgress] = useState<JobProgress | null>(null);
  const [activeExamId, setActiveExamId] = useState<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('offline');
  const [sseConnected, setSseConnected] = useState(false);
  const broadcasterRef = useRef<(type: string, payload: Record<string, unknown>) => void>(noopBroadcast);

  const broadcastLocalEvent = useCallback((type: string, payload: Record<string, unknown>) => {
    broadcasterRef.current(type, payload);
  }, []);

  const syncServerClock = useCallback((serverNow?: string) => {
    if (!serverNow) return;
    const serverMs = Date.parse(serverNow);
    if (!Number.isNaN(serverMs)) {
      setServerOffsetMs(serverMs - Date.now());
    }
  }, []);

  const getServerNowMs = useCallback(() => Date.now() + serverOffsetMs, [serverOffsetMs]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 5));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 6500);
  }, []);

  const setRealtimeConnection = useCallback(
    (
      status: ConnectionStatus,
      connected: boolean,
      broadcaster: (type: string, payload: Record<string, unknown>) => void
    ) => {
      setConnectionStatus((prev) => (prev === status ? prev : status));
      setSseConnected((prev) => (prev === connected ? prev : connected));
      broadcasterRef.current = broadcaster;
    },
    []
  );

  const value = useMemo<RealtimeExamContextValue>(
    () => ({
      sseConnected,
      connectionStatus,
      presenceMap,
      serverOffsetMs,
      getServerNowMs,
      toasts,
      dismissToast,
      pushToast,
      jobProgress,
      activeExamId,
      setActiveExamId,
      activeSessionId,
      setActiveSessionId,
      broadcastLocalEvent,
      setPresenceMap,
      setJobProgress,
      syncServerClock,
      setRealtimeConnection,
    }),
    [
      sseConnected,
      connectionStatus,
      presenceMap,
      serverOffsetMs,
      getServerNowMs,
      toasts,
      dismissToast,
      pushToast,
      jobProgress,
      activeExamId,
      activeSessionId,
      broadcastLocalEvent,
      syncServerClock,
      setRealtimeConnection,
    ]
  );

  return <RealtimeExamContext.Provider value={value}>{children}</RealtimeExamContext.Provider>;
}

export function useRealtimeExam(): RealtimeExamContextValue {
  const ctx = useContext(RealtimeExamContext);
  if (!ctx) throw new Error('useRealtimeExam must be used inside RealtimeExamProvider');
  return ctx;
}
