import React, { useMemo } from 'react';
import {
  AuthSessionProvider,
  useAuthSession,
  type AuthSessionContextValue,
  type AuthStatus,
  type DemoAccountSummary,
  type UserSettingsPatch,
} from './AuthSessionContext';
import {
  RealtimeExamProvider,
  useRealtimeExam,
  type JobProgress,
  type RealtimeExamContextValue,
  type ToastMessage,
} from './RealtimeExamContext';

export type {
  AuthStatus,
  DemoAccountSummary,
  UserSettingsPatch,
  JobProgress,
  ToastMessage,
};
export { AuthSessionProvider, useAuthSession, RealtimeExamProvider, useRealtimeExam };

export type AppContextValue = AuthSessionContextValue &
  Pick<
    RealtimeExamContextValue,
    | 'sseConnected'
    | 'connectionStatus'
    | 'presenceMap'
    | 'serverOffsetMs'
    | 'getServerNowMs'
    | 'toasts'
    | 'dismissToast'
    | 'pushToast'
    | 'jobProgress'
    | 'activeExamId'
    | 'setActiveExamId'
    | 'activeSessionId'
    | 'setActiveSessionId'
    | 'broadcastLocalEvent'
  >;

export function AppProvider({ children }: { children: React.ReactNode }) {
  return (
    <RealtimeExamProvider>
      <AuthSessionProvider>{children}</AuthSessionProvider>
    </RealtimeExamProvider>
  );
}

/**
 * Backwards-compatible facade combining AuthSessionContext and RealtimeExamContext.
 * Performance-sensitive components can subscribe directly to useAuthSession() or useRealtimeExam().
 */
export function useApp(): AppContextValue {
  const auth = useAuthSession();
  const rt = useRealtimeExam();
  return useMemo(
    () => ({
      ...auth,
      sseConnected: rt.sseConnected,
      connectionStatus: rt.connectionStatus,
      presenceMap: rt.presenceMap,
      serverOffsetMs: rt.serverOffsetMs,
      getServerNowMs: rt.getServerNowMs,
      toasts: rt.toasts,
      dismissToast: rt.dismissToast,
      pushToast: rt.pushToast,
      jobProgress: rt.jobProgress,
      activeExamId: rt.activeExamId,
      setActiveExamId: rt.setActiveExamId,
      activeSessionId: rt.activeSessionId,
      setActiveSessionId: rt.setActiveSessionId,
      broadcastLocalEvent: rt.broadcastLocalEvent,
    }),
    [auth, rt]
  );
}
