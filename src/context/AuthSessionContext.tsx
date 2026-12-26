import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from '../lib/api';
import {
  canRoleAccessPage,
  DEFAULT_PAGE_BY_ROLE,
  getRouteByHash,
  getRouteByPageId,
} from '../lib/routes';
import type {
  AppDataPayload,
  AuditLog,
  BackupSnapshot,
  ExamSession,
  NotificationItem,
  RolePreferences,
  SafeUser,
  UserPresence,
  UserRole,
  UserSettings,
} from '../types';
import { useRealtimeExam, type JobProgress } from './RealtimeExamContext';
import { useRealtimeSync, type RealtimeEventEnvelope } from './useRealtimeSync';

export interface DemoAccountSummary {
  id: string;
  role: UserRole;
  fullName: string;
  email: string;
  institutionalId: string;
}

export interface AuthStatus {
  needsSetup: boolean;
  userCount: number;
  institutions: Array<{ id: string; name: string; code: string }>;
  departments: Array<{ id: string; institutionId: string; name: string; code: string }>;
  platformName: string;
  publicRegistrationEnabled: boolean;
  demoModeEnabled: boolean;
  demoAccounts?: DemoAccountSummary[];
  demoLastResetAt?: string | null;
  demoNextResetAt?: string | null;
  demoResetIntervalHours?: number;
}

export interface UserSettingsPatch {
  theme?: 'light' | 'dark';
  notifyInApp?: boolean;
  notifySound?: boolean;
  telegramUsername?: string;
  avatarUrl?: string | null;
  rolePreferences?: RolePreferences;
}

export interface AuthSessionContextValue {
  loading: boolean;
  showLanding: boolean;
  authStatus: AuthStatus | null;
  refreshAuthStatus: () => Promise<AuthStatus | null>;
  token: string | null;
  data: AppDataPayload | null;
  user: SafeUser | null;
  userSettings: UserSettings | null;
  updateUserSettings: (patch: UserSettingsPatch) => Promise<UserSettings | null>;
  activePage: string;
  setActivePage: (page: string) => void;
  darkMode: boolean;
  toggleDarkMode: () => void;
  globalSearch: string;
  setGlobalSearch: (q: string) => void;
  refreshState: () => Promise<void>;
  applyAuthPayload: (payload: AppDataPayload & { token: string }, preferredPage?: string) => void;
  logout: () => Promise<void>;
  clearSessionForReset: () => void;
  authModalOpen: boolean;
  openAuthModal: (tab?: 'login' | 'register' | 'reset' | 'password') => void;
  closeAuthModal: () => void;
  authModalTab: 'login' | 'register' | 'reset' | 'password';
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
}

const TOKEN_STORAGE_KEY = 'examshield_token';
const THEME_STORAGE_KEY = 'examshield_theme';

const AuthSessionContext = createContext<AuthSessionContextValue | null>(null);

function readStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredToken(next: string | null): void {
  try {
    if (next) localStorage.setItem(TOKEN_STORAGE_KEY, next);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function applyThemeClass(isDark: boolean): void {
  const root = document.documentElement;
  if (isDark) root.classList.add('dark');
  else root.classList.remove('dark');
  try {
    localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
  } catch {
    // Ignore storage errors
  }
}

/**
 * Holds stable auth, session, theme, navigation, and modal state.
 * Subscribes to SSE sync and pushes high-frequency events into RealtimeExamContext.
 */
export function AuthSessionProvider({ children }: { children: React.ReactNode }) {
  const {
    pushToast,
    setPresenceMap,
    setJobProgress,
    setActiveExamId,
    setActiveSessionId,
    syncServerClock,
    setRealtimeConnection,
  } = useRealtimeExam();

  const [loading, setLoading] = useState(true);
  const [showLanding, setShowLanding] = useState(false);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [data, setData] = useState<AppDataPayload | null>(null);
  const [userSettings, setUserSettings] = useState<UserSettings | null>(null);
  const [activePage, setActivePageState] = useState<string>('student-dashboard');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
    } catch {
      return false;
    }
  });
  const [globalSearch, setGlobalSearch] = useState('');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<'login' | 'register' | 'reset' | 'password'>('login');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  const tokenRef = useRef<string | null>(null);
  const userRef = useRef<SafeUser | null>(null);
  tokenRef.current = token;
  userRef.current = data?.user ?? null;

  useEffect(() => {
    applyThemeClass(darkMode);
  }, [darkMode]);

  const setActivePage = useCallback((page: string) => {
    const currentUser = userRef.current;
    let targetPage = page;
    if (currentUser && !canRoleAccessPage(currentUser.role, page)) {
      targetPage = DEFAULT_PAGE_BY_ROLE[currentUser.role];
    }
    setActivePageState(targetPage);
    const route = getRouteByPageId(targetPage);
    if (route && window.location.hash !== route.hash) {
      window.location.hash = route.hash;
    }
  }, []);

  const updateUserSettings = useCallback(async (patch: UserSettingsPatch): Promise<UserSettings | null> => {
    if (patch.theme !== undefined) {
      setDarkMode(patch.theme === 'dark');
    }
    if (!tokenRef.current) return null;
    const res = await apiRequest<{ settings: UserSettings; user?: SafeUser }>(
      '/api/me/settings',
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      },
      tokenRef.current
    );
    setUserSettings(res.settings);
    setDarkMode(res.settings.theme === 'dark');
    if (res.user) {
      setData((prev) => (prev ? { ...prev, user: res.user!, userSettings: res.settings } : prev));
    }
    return res.settings;
  }, []);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      const nextTheme: 'light' | 'dark' = next ? 'dark' : 'light';
      if (tokenRef.current) {
        void apiRequest<{ settings: UserSettings }>(
          '/api/me/settings',
          { method: 'PATCH', body: JSON.stringify({ theme: nextTheme }) },
          tokenRef.current
        )
          .then((res) => setUserSettings(res.settings))
          .catch(() => {
            // Keep local theme even if offline
          });
      }
      return next;
    });
  }, []);

  const refreshAuthStatus = useCallback(async (): Promise<AuthStatus | null> => {
    try {
      const status = await apiRequest<AuthStatus>('/api/auth/status');
      setAuthStatus(status);
      return status;
    } catch {
      return null;
    }
  }, []);

  const clearSessionForReset = useCallback(() => {
    writeStoredToken(null);
    setToken(null);
    setData(null);
    setUserSettings(null);
    setDarkMode(false);
    setPresenceMap({});
    setActiveExamId(null);
    setActiveSessionId(null);
    setGlobalSearch('');
    setAuthModalOpen(false);
    setShowLanding(true);
    setAuthStatus({
      needsSetup: true,
      userCount: 0,
      institutions: [],
      departments: [],
      platformName: 'ExamShield Pro',
      publicRegistrationEnabled: true,
      demoModeEnabled: false,
      demoAccounts: [],
    });
    window.location.hash = '#/setup';
  }, [setActiveExamId, setActiveSessionId, setPresenceMap]);

  const refreshState = useCallback(async () => {
    if (!tokenRef.current) return;
    try {
      const payload = await apiRequest<AppDataPayload>('/api/state', {}, tokenRef.current);
      setData(payload);
      if (payload.userSettings) {
        setUserSettings(payload.userSettings);
        setDarkMode(payload.userSettings.theme === 'dark');
      }
      syncServerClock(payload.serverNow);
      if (payload.presence) {
        const nextMap: Record<string, UserPresence> = {};
        for (const entry of payload.presence) nextMap[entry.userId] = entry;
        setPresenceMap(nextMap);
      }
      setAuthStatus((prev) => ({
        needsSetup: false,
        userCount: payload.users.length,
        institutions: payload.institutions.map((i) => ({ id: i.id, name: i.name, code: i.code })),
        departments: payload.departments.map((d) => ({
          id: d.id,
          institutionId: d.institutionId,
          name: d.name,
          code: d.code,
        })),
        platformName: payload.globalSettings.platformName,
        publicRegistrationEnabled: payload.globalSettings.publicRegistrationEnabled !== false,
        demoModeEnabled: prev?.demoModeEnabled ?? false,
        demoAccounts: prev?.demoAccounts ?? [],
        demoLastResetAt: prev?.demoLastResetAt ?? null,
        demoNextResetAt: prev?.demoNextResetAt ?? null,
        demoResetIntervalHours: prev?.demoResetIntervalHours,
      }));
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message.toLowerCase().includes('unauthorized') || message.toLowerCase().includes('session expired')) {
        writeStoredToken(null);
        setToken(null);
        setData(null);
        setUserSettings(null);
        setDarkMode(false);
        setShowLanding(true);
        void refreshAuthStatus();
      }
    }
  }, [refreshAuthStatus, setPresenceMap, syncServerClock]);

  const applyAuthPayload = useCallback(
    (payload: AppDataPayload & { token: string }, preferredPage?: string) => {
      const { token: nextToken, ...rest } = payload;
      writeStoredToken(nextToken);
      setToken(nextToken);
      setData(rest);
      const nextSettings = rest.userSettings ?? null;
      setUserSettings(nextSettings);
      setDarkMode(nextSettings?.theme === 'dark');
      setShowLanding(false);
      syncServerClock(rest.serverNow);
      if (rest.presence) {
        const nextMap: Record<string, UserPresence> = {};
        for (const entry of rest.presence) nextMap[entry.userId] = entry;
        setPresenceMap(nextMap);
      }
      setAuthStatus((prev) => ({
        needsSetup: false,
        userCount: rest.users.length,
        institutions: rest.institutions.map((i) => ({ id: i.id, name: i.name, code: i.code })),
        departments: rest.departments.map((d) => ({
          id: d.id,
          institutionId: d.institutionId,
          name: d.name,
          code: d.code,
        })),
        platformName: rest.globalSettings.platformName,
        publicRegistrationEnabled: rest.globalSettings.publicRegistrationEnabled !== false,
        demoModeEnabled: prev?.demoModeEnabled ?? false,
        demoAccounts: prev?.demoAccounts ?? [],
        demoLastResetAt: prev?.demoLastResetAt ?? null,
        demoNextResetAt: prev?.demoNextResetAt ?? null,
        demoResetIntervalHours: prev?.demoResetIntervalHours,
      }));
      setActiveExamId(null);
      setActiveSessionId(null);
      setGlobalSearch('');

      const nextPage =
        preferredPage && canRoleAccessPage(rest.user.role, preferredPage)
          ? preferredPage
          : DEFAULT_PAGE_BY_ROLE[rest.user.role];
      setActivePageState(nextPage);
      const route = getRouteByPageId(nextPage);
      if (route) window.location.hash = route.hash;
    },
    [setActiveExamId, setActiveSessionId, setPresenceMap, syncServerClock]
  );

  const logout = useCallback(async () => {
    try {
      if (tokenRef.current) {
        await apiRequest('/api/auth/logout', { method: 'POST' }, tokenRef.current);
      }
    } catch {
      // Ignore network errors during logout
    }
    writeStoredToken(null);
    setToken(null);
    setData(null);
    setUserSettings(null);
    setDarkMode(false);
    setPresenceMap({});
    setActiveExamId(null);
    setActiveSessionId(null);
    setShowLanding(true);
    await refreshAuthStatus();
    window.location.hash = '#/login';
  }, [refreshAuthStatus, setActiveExamId, setActiveSessionId, setPresenceMap]);

  const openAuthModal = useCallback((tab: 'login' | 'register' | 'reset' | 'password' = 'login') => {
    setAuthModalTab(tab);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => setAuthModalOpen(false), []);

  // Global keyboard shortcut: Ctrl/Cmd+K for Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Hash routing listener
  useEffect(() => {
    const onHashChange = () => {
      const currentUser = userRef.current;
      const hash = window.location.hash;
      if (hash === '#/login' || hash === '#/setup') {
        if (!currentUser) setShowLanding(true);
        return;
      }
      const route = getRouteByHash(hash);
      if (!route) return;
      if (!currentUser) {
        setShowLanding(true);
        return;
      }
      if (canRoleAccessPage(currentUser.role, route.pageId)) {
        setActivePageState(route.pageId);
      } else {
        const fallback = DEFAULT_PAGE_BY_ROLE[currentUser.role];
        setActivePageState(fallback);
        const fallbackRoute = getRouteByPageId(fallback);
        if (fallbackRoute) window.location.hash = fallbackRoute.hash;
        pushToast({
          title: 'Access Restricted',
          message: `Redirected to your ${currentUser.role.replace('_', ' ')} home.`,
          severity: 'warning',
        });
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [pushToast]);

  // Initial bootstrap
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const deepRoute = getRouteByHash(window.location.hash);
      const status = await refreshAuthStatus();
      if (cancelled) return;

      if (!status || status.needsSetup) {
        writeStoredToken(null);
        setShowLanding(true);
        setLoading(false);
        return;
      }

      const savedToken = readStoredToken();
      if (!savedToken) {
        setShowLanding(true);
        setLoading(false);
        return;
      }

      try {
        const payload = await apiRequest<AppDataPayload>('/api/state', {}, savedToken);
        if (!cancelled) {
          applyAuthPayload({ ...payload, token: savedToken }, deepRoute?.pageId);
        }
      } catch {
        if (!cancelled) {
          writeStoredToken(null);
          setShowLanding(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyAuthPayload, refreshAuthStatus]);

  const handleIncomingEvent = useCallback(
    (evt: RealtimeEventEnvelope) => {
      const p = evt.payload || {};
      if (typeof p.serverNow === 'string') syncServerClock(p.serverNow);

      switch (evt.type) {
        case 'PRESENCE_UPDATED': {
          const entry = p.presence as UserPresence | undefined;
          if (entry) setPresenceMap((prev) => ({ ...prev, [entry.userId]: entry }));
          break;
        }
        case 'PROCTOR_KEY_REGISTERED':
        case 'PROCTOR_KEY_APPROVED': {
          const session = p.session as ExamSession | undefined;
          if (session) {
            setData((prev) => {
              if (!prev) return prev;
              const exists = prev.sessions.some((s) => s.id === session.id);
              return {
                ...prev,
                sessions: exists
                  ? prev.sessions.map((s) => (s.id === session.id ? session : s))
                  : [session, ...prev.sessions],
              };
            });
          }
          break;
        }
        case 'STUDENT_FRAME_SUBMITTED': {
          const sessionId = String(p.sessionId || '');
          setData((prev) =>
            prev
              ? {
                  ...prev,
                  sessions: prev.sessions.map((s) =>
                    s.id === sessionId
                      ? {
                          ...s,
                          lastHeartbeatAt: String(p.lastHeartbeatAt || s.lastHeartbeatAt),
                          lastFrameLabel: String(p.lastFrameLabel || s.lastFrameLabel),
                          cameraActive: Boolean(p.cameraActive ?? s.cameraActive),
                          cameraState: (p.cameraState as ExamSession['cameraState']) || s.cameraState,
                          lastSnapshotAt:
                            typeof p.lastSnapshotAt === 'string' || p.lastSnapshotAt === null
                              ? p.lastSnapshotAt
                              : s.lastSnapshotAt,
                          snapshotCount:
                            typeof p.snapshotCount === 'number'
                              ? p.snapshotCount
                              : s.snapshotCount,
                          timeRemainingSeconds:
                            typeof p.timeRemainingSeconds === 'number'
                              ? p.timeRemainingSeconds
                              : s.timeRemainingSeconds,
                        }
                      : s
                  ),
                }
              : prev
          );
          break;
        }
        case 'EXAM_STREAM_EVENT':
        case 'SESSION_FORCE_ENDED': {
          const session = p.session as ExamSession | undefined;
          if (session) {
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    sessions: prev.sessions.map((s) => (s.id === session.id ? session : s)),
                  }
                : prev
            );
          }
          if (p.submission) void refreshState();
          break;
        }
        case 'USER_NOTIFICATION_CREATED': {
          const notif = p.notification as NotificationItem | undefined;
          const currentUser = userRef.current;
          if (notif && currentUser) {
            const matches =
              notif.targetRole === 'all' ||
              notif.targetUserId === currentUser.id ||
              (notif.targetUserId === null && notif.targetRole === currentUser.role);
            if (matches) {
              setData((prev) => {
                if (!prev || prev.notifications.some((n) => n.id === notif.id)) return prev;
                return { ...prev, notifications: [notif, ...prev.notifications] };
              });
              if (userSettings?.notifyInApp !== false) {
                pushToast({ title: notif.title, message: notif.message, severity: notif.severity });
              }
            }
          }
          break;
        }
        case 'AUDIT_LOG_RECORDED': {
          const log = p.log as AuditLog | undefined;
          if (log) {
            setData((prev) => {
              if (!prev || prev.auditLogs.some((l) => l.id === log.id)) return prev;
              return { ...prev, auditLogs: [log, ...prev.auditLogs].slice(0, 300) };
            });
          }
          break;
        }
        case 'BACKUP_JOB_PROGRESS': {
          const progress: JobProgress = {
            jobId: String(p.jobId || ''),
            type: 'backup',
            stage: String(p.stage || 'Started'),
            progress: Number(p.progress || 0),
            detail: String(p.detail || ''),
          };
          setJobProgress(progress);
          if (p.snapshot) {
            const snap = p.snapshot as BackupSnapshot;
            setData((prev) => {
              if (!prev || prev.backups.some((b) => b.id === snap.id)) return prev;
              return { ...prev, backups: [snap, ...prev.backups] };
            });
            pushToast({
              title: 'Backup Completed',
              message: `Snapshot "${snap.label}" (${snap.sizeMb} MB) verified.`,
              severity: 'success',
            });
          }
          break;
        }
        case 'RESTORE_JOB_PROGRESS': {
          const progress: JobProgress = {
            jobId: String(p.jobId || ''),
            type: 'restore',
            stage: String(p.stage || 'Started'),
            progress: Number(p.progress || 0),
            detail: String(p.detail || ''),
            snapshotId: p.snapshotId ? String(p.snapshotId) : undefined,
          };
          setJobProgress(progress);
          if (progress.progress >= 100) {
            pushToast({
              title: 'Restore Verification Complete',
              message: progress.detail,
              severity: 'success',
            });
          }
          break;
        }
        case 'STATE_INVALIDATED': {
          if (p.scope === 'reset') {
            clearSessionForReset();
            pushToast({
              title: 'System Reset',
              message: 'All data was cleared. Create the first Super Admin account to re-initialize.',
              severity: 'warning',
            });
          } else if (p.scope === 'demo_reset') {
            void refreshAuthStatus();
            void refreshState();
            pushToast({
              title: 'Demo Data Refreshed',
              message: 'Sample demo data was reset to a clean baseline.',
              severity: 'info',
            });
          } else {
            void refreshState();
          }
          break;
        }
        default:
          break;
      }
    },
    [
      clearSessionForReset,
      pushToast,
      refreshAuthStatus,
      refreshState,
      setJobProgress,
      setPresenceMap,
      syncServerClock,
      userSettings?.notifyInApp,
    ]
  );

  const handleRealtimeConnected = useCallback(
    (payload: { serverNow?: string; presence?: UserPresence[]; isReconnect: boolean }) => {
      if (payload.serverNow) syncServerClock(payload.serverNow);
      if (payload.presence) {
        const map: Record<string, UserPresence> = {};
        for (const item of payload.presence) map[item.userId] = item;
        setPresenceMap(map);
      }
      if (payload.isReconnect) {
        void refreshState();
      }
    },
    [refreshState, setPresenceMap, syncServerClock]
  );

  const { connectionStatus, sseConnected, broadcastLocalEvent } = useRealtimeSync({
    token,
    onEvent: handleIncomingEvent,
    onConnected: handleRealtimeConnected,
  });

  useEffect(() => {
    setRealtimeConnection(connectionStatus, sseConnected, broadcastLocalEvent);
  }, [connectionStatus, sseConnected, broadcastLocalEvent, setRealtimeConnection]);

  const value = useMemo<AuthSessionContextValue>(
    () => ({
      loading,
      showLanding,
      authStatus,
      refreshAuthStatus,
      token,
      data,
      user: data?.user ?? null,
      userSettings,
      updateUserSettings,
      activePage,
      setActivePage,
      darkMode,
      toggleDarkMode,
      globalSearch,
      setGlobalSearch,
      refreshState,
      applyAuthPayload,
      logout,
      clearSessionForReset,
      authModalOpen,
      openAuthModal,
      closeAuthModal,
      authModalTab,
      commandPaletteOpen,
      setCommandPaletteOpen,
    }),
    [
      loading,
      showLanding,
      authStatus,
      refreshAuthStatus,
      token,
      data,
      userSettings,
      updateUserSettings,
      activePage,
      setActivePage,
      darkMode,
      toggleDarkMode,
      globalSearch,
      refreshState,
      applyAuthPayload,
      logout,
      clearSessionForReset,
      authModalOpen,
      openAuthModal,
      closeAuthModal,
      authModalTab,
      commandPaletteOpen,
    ]
  );

  return <AuthSessionContext.Provider value={value}>{children}</AuthSessionContext.Provider>;
}

export function useAuthSession(): AuthSessionContextValue {
  const ctx = useContext(AuthSessionContext);
  if (!ctx) throw new Error('useAuthSession must be used inside AuthSessionProvider');
  return ctx;
}
