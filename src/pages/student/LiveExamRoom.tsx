import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Printer, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { ApiError, apiRequest } from '../../lib/api';
import { formatDateTime } from '../../lib/utils';
import { ImageLightbox } from '../../components/ImageLightbox';
import { ConfirmModal } from '../../components/ConfirmModal';
import { EmptyState } from '../../components/StateCards';
import { Badge, Button } from '../../components/ui';
import { ExamHeaderTimer, type SaveStatus } from '../../components/exam/ExamHeaderTimer';
import { QuestionCanvas } from '../../components/exam/QuestionCanvas';
import { QuestionNavigator } from '../../components/exam/QuestionNavigator';
import { IntegrityMonitorBar } from '../../components/exam/IntegrityMonitorBar';
import {
  CAMERA_STATE_META,
  useWebcamProctor,
  WebcamProctorPanel,
} from '../../components/exam/WebcamProctorPanel';
import type { CameraState, ExamSession, Submission } from '../../types';

interface PendingSave {
  revision: number;
  answers: Record<string, string>;
  index: number;
  flagged: string[];
}

const DRAFT_STORAGE_PREFIX = 'examshield_draft_';

function readLocalDraft(sessionId: string): PendingSave | null {
  try {
    const raw = window.localStorage.getItem(`${DRAFT_STORAGE_PREFIX}${sessionId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingSave>;
    if (typeof parsed.revision !== 'number' || !parsed.answers || typeof parsed.answers !== 'object') {
      return null;
    }
    return {
      revision: parsed.revision,
      answers: parsed.answers,
      index: typeof parsed.index === 'number' ? parsed.index : 0,
      flagged: Array.isArray(parsed.flagged) ? parsed.flagged : [],
    };
  } catch {
    return null;
  }
}

function writeLocalDraft(sessionId: string, draft: PendingSave): void {
  try {
    window.localStorage.setItem(`${DRAFT_STORAGE_PREFIX}${sessionId}`, JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors
  }
}

function clearLocalDraft(sessionId: string): void {
  try {
    window.localStorage.removeItem(`${DRAFT_STORAGE_PREFIX}${sessionId}`);
  } catch {
    // Ignore storage errors
  }
}

export function LiveExamRoom() {
  const {
    data,
    user,
    userSettings,
    token,
    activeExamId,
    activeSessionId,
    setActivePage,
    pushToast,
    refreshState,
    getServerNowMs,
  } = useApp();

  const session: ExamSession | undefined = useMemo(() => {
    if (!data || !user) return undefined;
    if (activeSessionId) {
      const s = data.sessions.find((x) => x.id === activeSessionId);
      if (s) return s;
    }
    if (activeExamId) {
      const s = data.sessions.find((x) => x.examId === activeExamId && x.studentId === user.id);
      if (s) return s;
    }
    return data.sessions.find(
      (x) => x.studentId === user.id && (x.status === 'in_progress' || x.status === 'flagged')
    );
  }, [data, user, activeSessionId, activeExamId]);

  const exam = useMemo(
    () => (data && session ? data.exams.find((e) => e.id === session.examId) : undefined),
    [data, session]
  );

  const questions = useMemo(() => {
    if (!data || !exam) return [];
    const list = data.questions.filter((q) => q.examId === exam.id);
    if (!exam.shuffleQuestions || !session) return list;
    const hash = (id: string) => {
      let h = 2166136261;
      const key = `${session.id}:${id}`;
      for (let i = 0; i < key.length; i += 1) {
        h ^= key.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return h >>> 0;
    };
    return [...list].sort((a, b) => hash(a.id) - hash(b.id));
  }, [data, exam, session]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [flaggedIds, setFlaggedIds] = useState<string[]>([]);
  const [timeLeft, setTimeLeft] = useState(2700);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [submitConfirmOpen, setSubmitConfirmOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<Submission | null>(null);
  const [expiredNotice, setExpiredNotice] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; caption?: string } | null>(null);
  const [lastWarning, setLastWarning] = useState<string | null>(null);
  const [lastSnapshotAt, setLastSnapshotAt] = useState<string | null>(null);

  const hydratedSessionRef = useRef<string | null>(null);
  const draftRevisionRef = useRef<number>(0);
  const lastFlagTimeRef = useRef<number>(0);
  const pendingSaveRef = useRef<PendingSave | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const timeLeftRef = useRef<number>(2700);
  const cameraStateRef = useRef<CameraState>('off');
  timeLeftRef.current = timeLeft;

  const isActive = Boolean(
    session && !receipt && (session.status === 'in_progress' || session.status === 'flagged')
  );

  const computeAuthoritativeRemaining = useCallback(() => {
    if (!session) return 0;
    if (session.expiresAt) {
      const expiresMs = Date.parse(session.expiresAt);
      if (!Number.isNaN(expiresMs)) {
        return Math.max(0, Math.floor((expiresMs - getServerNowMs()) / 1000));
      }
    }
    return Math.max(0, session.timeRemainingSeconds || (exam?.durationMinutes ?? 45) * 60);
  }, [session, exam?.durationMinutes, getServerNowMs]);

  useEffect(() => {
    if (session && hydratedSessionRef.current !== session.id) {
      hydratedSessionRef.current = session.id;
      const serverRev = session.draftRevision ?? 0;
      const localDraft =
        session.status === 'in_progress' || session.status === 'flagged'
          ? readLocalDraft(session.id)
          : null;

      if (localDraft && localDraft.revision > serverRev) {
        draftRevisionRef.current = localDraft.revision;
        setAnswers(localDraft.answers);
        setFlaggedIds(localDraft.flagged);
        setCurrentIndex(Math.min(localDraft.index, Math.max(0, questions.length - 1)));
        pendingSaveRef.current = localDraft;
        setSaveStatus(navigator.onLine ? 'saving' : 'offline');
      } else {
        draftRevisionRef.current = serverRev;
        setAnswers(session.draftAnswers || {});
        setFlaggedIds(session.flaggedQuestionIds || []);
        setCurrentIndex(Math.min(session.currentQuestionIndex || 0, Math.max(0, questions.length - 1)));
        clearLocalDraft(session.id);
        setSaveStatus('saved');
      }
      setTimeLeft(computeAuthoritativeRemaining());
    }
  }, [session, questions.length, computeAuthoritativeRemaining]);

  useEffect(() => {
    if (!session) return;
    if (session.warningsFromTeacher.length > 0) {
      setLastWarning(session.warningsFromTeacher[0].message);
    }
    if ((session.status === 'force_ended' || session.status === 'submitted') && !receipt && data) {
      clearLocalDraft(session.id);
      const found = data.submissions.find((s) => s.sessionId === session.id);
      if (found) setReceipt(found);
      if (session.status === 'force_ended') {
        pushToast({
          title: 'Session Ended by Proctor',
          message: 'Your exam was locked and submitted automatically.',
          severity: 'critical',
        });
      }
    }
  }, [session, data, receipt, pushToast]);

  const handleExpiredError = useCallback(
    async (message: string) => {
      if (session) clearLocalDraft(session.id);
      setExpiredNotice(message);
      await refreshState();
      pushToast({
        title: 'Exam Timer Expired',
        message: 'The server closed this session when the deadline elapsed.',
        severity: 'warning',
      });
    },
    [session, refreshState, pushToast]
  );

  const flushPendingSave = useCallback(async () => {
    if (!session || receipt || !pendingSaveRef.current) return;
    const snapshot = pendingSaveRef.current;
    pendingSaveRef.current = null;
    setSaveStatus('saving');
    try {
      const res = await apiRequest<{ draftRevision?: number; ignoredStale?: boolean }>(
        `/api/sessions/${session.id}/progress`,
        {
          method: 'POST',
          body: JSON.stringify({
            currentQuestionIndex: snapshot.index,
            draftAnswers: snapshot.answers,
            flaggedQuestionIds: snapshot.flagged,
            clientRevision: snapshot.revision,
          }),
        },
        token
      );
      if (typeof res.draftRevision === 'number' && res.draftRevision > draftRevisionRef.current) {
        draftRevisionRef.current = res.draftRevision;
      }
      if (!pendingSaveRef.current) {
        clearLocalDraft(session.id);
        setSaveStatus('saved');
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) {
        void handleExpiredError(err.message);
        return;
      }
      if (err instanceof ApiError && err.status === 409) {
        clearLocalDraft(session.id);
        setSaveStatus('saved');
        await refreshState();
        return;
      }
      if (!pendingSaveRef.current) pendingSaveRef.current = snapshot;
      setSaveStatus('offline');
    }
  }, [session, receipt, token, handleExpiredError, refreshState]);

  const scheduleSave = useCallback(
    (nextAnswers: Record<string, string>, nextIndex: number, nextFlagged: string[]) => {
      const nextRevision = draftRevisionRef.current + 1;
      draftRevisionRef.current = nextRevision;
      const snapshot: PendingSave = {
        revision: nextRevision,
        answers: nextAnswers,
        index: nextIndex,
        flagged: nextFlagged,
      };
      pendingSaveRef.current = snapshot;
      if (session) writeLocalDraft(session.id, snapshot);
      setSaveStatus(navigator.onLine ? 'saving' : 'offline');
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void flushPendingSave();
      }, 450);
    },
    [session, flushPendingSave]
  );

  // Immediately flush any restored localStorage draft that is newer than server state
  useEffect(() => {
    if (isActive && pendingSaveRef.current && navigator.onLine) {
      void flushPendingSave();
    }
  }, [isActive, flushPendingSave]);

  useEffect(() => {
    const onOnline = () => {
      if (pendingSaveRef.current) void flushPendingSave();
    };
    const onOffline = () => {
      if (pendingSaveRef.current) setSaveStatus('offline');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, [flushPendingSave]);

  const recordFlag = useCallback(
    async (type: 'tab_switch' | 'window_blur' | 'fullscreen_exit' | 'clipboard_attempt', message: string) => {
      if (!isActive || !session) return;
      const now = Date.now();
      if (now - lastFlagTimeRef.current < 3000) return;
      lastFlagTimeRef.current = now;
      try {
        const res = await apiRequest<{ autoSubmitted?: boolean; submission?: Submission }>(
          `/api/sessions/${session.id}/flag`,
          {
            method: 'POST',
            body: JSON.stringify({ type, message, clientTimestamp: new Date().toISOString() }),
          },
          token
        );
        if (res.autoSubmitted && res.submission) {
          setReceipt(res.submission);
          await refreshState();
          pushToast({
            title: 'Exam Auto-Submitted',
            message: 'Integrity violation limit reached. Your answers were submitted automatically.',
            severity: 'critical',
          });
        } else {
          pushToast({ title: 'Integrity Flag Recorded', message, severity: 'warning' });
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 410) {
          void handleExpiredError(err.message);
        }
      }
    },
    [isActive, session, token, pushToast, handleExpiredError, refreshState]
  );

  useEffect(() => {
    if (!isActive) return;
    const onVisibility = () => {
      if (document.hidden) void recordFlag('tab_switch', 'Student switched browser tab or minimized window.');
    };
    const onBlur = () => void recordFlag('window_blur', 'Exam window lost focus.');
    const onFullscreen = () => {
      if (!document.fullscreenElement) void recordFlag('fullscreen_exit', 'Student exited fullscreen mode.');
    };
    const onClipboard = () => void recordFlag('clipboard_attempt', 'Clipboard copy/paste attempt detected.');

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    document.addEventListener('fullscreenchange', onFullscreen);
    document.addEventListener('copy', onClipboard);
    document.addEventListener('paste', onClipboard);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('fullscreenchange', onFullscreen);
      document.removeEventListener('copy', onClipboard);
      document.removeEventListener('paste', onClipboard);
    };
  }, [isActive, recordFlag]);

  useEffect(() => {
    if (!isActive) return;
    setTimeLeft(computeAuthoritativeRemaining());
    const id = window.setInterval(() => {
      const next = computeAuthoritativeRemaining();
      setTimeLeft(next);
      if (next <= 0 && !expiredNotice) {
        window.clearInterval(id);
        void handleExpiredError('Exam deadline reached. Finalizing submission.');
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [isActive, computeAuthoritativeRemaining, expiredNotice, handleExpiredError]);

  const handleSnapshotUpload = useCallback(
    async (payload: { cameraState: CameraState; imageDataUrl?: string }) => {
      if (!isActive || !session) return;
      try {
        const res = await apiRequest<{ lastSnapshotAt?: string | null }>(
          `/api/sessions/${session.id}/snapshot`,
          {
            method: 'POST',
            body: JSON.stringify({
              cameraState: payload.cameraState,
              ...(payload.imageDataUrl ? { imageDataUrl: payload.imageDataUrl } : {}),
            }),
          },
          token
        );
        if (res.lastSnapshotAt) {
          setLastSnapshotAt(res.lastSnapshotAt);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 410) {
          void handleExpiredError(err.message);
        }
      }
    },
    [isActive, session, token, handleExpiredError]
  );

  const initialCameraConsent = useMemo(() => {
    if (!session) return false;
    try {
      return window.sessionStorage.getItem(`examshield_cam_consent_${session.id}`) === '1';
    } catch {
      return false;
    }
  }, [session]);

  const pollIntervalSeconds = data?.policy.framePollIntervalSeconds || 15;

  const webcam = useWebcamProctor({
    active: isActive && !expiredNotice,
    intervalSeconds: pollIntervalSeconds,
    initialConsent: initialCameraConsent,
    onSnapshot: handleSnapshotUpload,
  });
  cameraStateRef.current = webcam.cameraState;

  useEffect(() => {
    if (!isActive || !session) return;
    const intervalMs = (data?.policy.framePollIntervalSeconds || 15) * 1000;
    const id = window.setInterval(() => {
      const currentCamState = cameraStateRef.current;
      void apiRequest(
        `/api/sessions/${session.id}/heartbeat`,
        {
          method: 'POST',
          body: JSON.stringify({
            cameraActive: currentCamState === 'on',
            cameraState: currentCamState,
            frameLabel: CAMERA_STATE_META[currentCamState].label,
            timeRemainingSeconds: timeLeftRef.current,
          }),
        },
        token
      ).catch((err) => {
        if (err instanceof ApiError && err.status === 410) {
          void handleExpiredError(err.message);
        }
      });
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [isActive, session, data?.policy.framePollIntervalSeconds, token, handleExpiredError]);

  const handleNavigate = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(questions.length - 1, idx));
      setCurrentIndex(clamped);
      setMobileNavOpen(false);
      scheduleSave(answers, clamped, flaggedIds);
    },
    [questions.length, answers, flaggedIds, scheduleSave]
  );

  const handleAnswerSelect = useCallback(
    (questionId: string, val: string) => {
      const next = { ...answers, [questionId]: val };
      setAnswers(next);
      scheduleSave(next, currentIndex, flaggedIds);
    },
    [answers, currentIndex, flaggedIds, scheduleSave]
  );

  const toggleFlagForCurrent = useCallback(() => {
    const activeQ = questions[currentIndex];
    if (!activeQ) return;
    const next = flaggedIds.includes(activeQ.id)
      ? flaggedIds.filter((id) => id !== activeQ.id)
      : [...flaggedIds, activeQ.id];
    setFlaggedIds(next);
    scheduleSave(answers, currentIndex, next);
  }, [questions, currentIndex, flaggedIds, answers, scheduleSave]);

  // Keyboard shortcuts: 1-4 (select MCQ option), ←/→ or K/J (prev/next), F (flag toggle)
  useEffect(() => {
    if (!isActive || questions.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      const activeQ = questions[currentIndex];
      const key = e.key.toLowerCase();

      if (activeQ?.type === 'mcq' && ['1', '2', '3', '4'].includes(e.key)) {
        const optionIndex = Number(e.key) - 1;
        const opt = activeQ.options[optionIndex];
        if (opt !== undefined) {
          e.preventDefault();
          handleAnswerSelect(activeQ.id, opt);
        }
        return;
      }

      if ((e.key === 'ArrowLeft' || key === 'k') && currentIndex > 0) {
        e.preventDefault();
        handleNavigate(currentIndex - 1);
      } else if ((e.key === 'ArrowRight' || key === 'j') && currentIndex < questions.length - 1) {
        e.preventDefault();
        handleNavigate(currentIndex + 1);
      } else if (key === 'f') {
        e.preventDefault();
        toggleFlagForCurrent();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, questions, currentIndex, handleNavigate, handleAnswerSelect, toggleFlagForCurrent]);

  const handleSubmit = async () => {
    if (!session) return;
    setSubmitting(true);
    try {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const res = await apiRequest<{ submission: Submission }>(
        `/api/sessions/${session.id}/submit`,
        { method: 'POST', body: JSON.stringify({ answers }) },
        token
      );
      clearLocalDraft(session.id);
      pendingSaveRef.current = null;
      setReceipt(res.submission);
      setSubmitConfirmOpen(false);
      await refreshState();
      pushToast({
        title: 'Exam Submitted',
        message: `Receipt ${res.submission.receiptCode} recorded.`,
        severity: 'success',
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) {
        setSubmitConfirmOpen(false);
        await handleExpiredError(err.message);
      } else {
        pushToast({
          title: 'Submission Error',
          message: err instanceof Error ? err.message : 'Unable to submit exam.',
          severity: 'critical',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const requestFullscreen = async () => {
    try {
      await document.documentElement.requestFullscreen();
    } catch {
      pushToast({ title: 'Fullscreen Unavailable', message: 'Browser blocked fullscreen request.', severity: 'info' });
    }
  };

  if (receipt) {
    return (
      <div className="min-h-[82vh] flex items-center justify-center p-6 bg-[var(--bg)]">
        <div className="print-card soft-card max-w-xl w-full p-8 space-y-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-[#C8F560] text-[#0F172A] flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-xl font-extrabold font-display text-[var(--ink)]">
                  Submission Receipt
                </h1>
                <p className="text-xs text-[var(--muted)] font-mono tabular-nums">
                  {receipt.receiptCode}
                </p>
              </div>
            </div>
            <Badge variant="lime">Submitted</Badge>
          </div>

          <div className="grid grid-cols-2 gap-4 py-4 border-y border-[var(--border)] text-xs">
            <div>
              <p className="text-[var(--muted)] font-medium">Assessment</p>
              <p className="font-semibold text-[var(--ink)] mt-0.5">{exam?.title || 'Exam'}</p>
            </div>
            <div>
              <p className="text-[var(--muted)] font-medium">Submitted At</p>
              <p className="font-semibold text-[var(--ink)] mt-0.5">
                {formatDateTime(receipt.submittedAt)}
              </p>
            </div>
            <div>
              <p className="text-[var(--muted)] font-medium">Objective Score</p>
              <p className="font-mono font-bold text-[var(--ink)] mt-0.5 tabular-nums">
                {receipt.autoScore} / {receipt.maxScore} pts
              </p>
            </div>
            <div>
              <p className="text-[var(--muted)] font-medium">Grading Status</p>
              <p className="font-semibold text-[var(--brand)] mt-0.5">
                {receipt.status === 'pending_review' ? 'Pending Faculty Review' : 'Finalized'}
              </p>
            </div>
          </div>

          <p className="text-xs text-[var(--muted)] leading-relaxed">
            Your answers and integrity summary ({receipt.flagCount} event
            {receipt.flagCount === 1 ? '' : 's'}) have been safely recorded.
          </p>

          <div className="no-print flex flex-wrap gap-2.5">
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer className="w-4 h-4" aria-hidden="true" />
              Print Receipt
            </Button>
            <Button onClick={() => setActivePage('student-history')}>
              View History &amp; Grades
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!session || !exam || questions.length === 0) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full">
          <EmptyState
            illustration="no_exams"
            title="No Active Exam Session"
            description="Open your Exams Lobby to enter an assessment and launch your live exam room."
            action={
              <Button onClick={() => setActivePage('student-exams')}>
                Go to Exams Lobby
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  const activeQuestion = questions[currentIndex];
  const answeredCount = questions.filter((q) => (answers[q.id] || '').trim().length > 0).length;
  const unansweredCount = Math.max(0, questions.length - answeredCount);
  const flaggedCount = flaggedIds.length;
  const largeFont = userSettings?.rolePreferences?.examFontSize === 'large';
  const highContrast = Boolean(userSettings?.rolePreferences?.highContrastExamMode);
  const reducedMotion = Boolean(userSettings?.rolePreferences?.reducedMotion);

  const navigatorContent = (
    <>
      <QuestionNavigator
        questions={questions}
        answers={answers}
        flaggedIds={flaggedIds}
        currentIndex={currentIndex}
        onNavigate={handleNavigate}
      />
      <WebcamProctorPanel
        controller={webcam}
        intervalSeconds={pollIntervalSeconds}
        lastUploadedAt={lastSnapshotAt}
      />
      <IntegrityMonitorBar flagCount={session.flags.length} />
    </>
  );

  return (
    <div
      className={`min-h-screen flex flex-col bg-[var(--bg)] select-none ${
        reducedMotion ? '[&_*]:!transition-none' : ''
      }`}
    >
      <ExamHeaderTimer
        examTitle={exam.title}
        handshakeKey={session.handshakeKey}
        trustScore={session.trustScore}
        timeLeft={timeLeft}
        totalDurationSeconds={Math.max(60, exam.durationMinutes * 60)}
        saveStatus={saveStatus}
        focusMode={focusMode}
        onToggleFocusMode={() => setFocusMode((f) => !f)}
        onExit={() => setActivePage('student-dashboard')}
        onFullscreen={() => void requestFullscreen()}
        onOpenSubmit={() => setSubmitConfirmOpen(true)}
        onOpenNavigator={() => setMobileNavOpen(true)}
      />

      {expiredNotice && (
        <div
          role="alert"
          className="bg-[var(--coral-soft)] border-b border-[var(--coral-border)] px-6 py-2.5 flex items-center justify-between gap-3 text-xs font-semibold text-[var(--coral-ink)]"
        >
          <span>{expiredNotice}</span>
          <button
            type="button"
            onClick={() => setActivePage('student-history')}
            className="underline font-bold cursor-pointer"
          >
            View History
          </button>
        </div>
      )}

      {lastWarning && (
        <div
          role="alert"
          className="bg-[var(--amber-soft)] border-b border-[var(--amber-border)] px-6 py-2.5 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--amber-ink)]">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Proctor note: {lastWarning}</span>
          </div>
          <button
            type="button"
            onClick={() => setLastWarning(null)}
            className="text-xs font-bold underline text-[var(--amber-ink)] cursor-pointer"
          >
            Acknowledge
          </button>
        </div>
      )}

      <div className="flex-1 flex flex-col lg:flex-row max-w-[1440px] w-full mx-auto">
        <div className="flex-1 min-w-0">
          <QuestionCanvas
            question={activeQuestion}
            currentIndex={currentIndex}
            totalQuestions={questions.length}
            answer={answers[activeQuestion.id] || ''}
            isFlagged={flaggedIds.includes(activeQuestion.id)}
            saveStatus={saveStatus}
            largeFont={largeFont}
            highContrast={highContrast}
            onAnswerChange={(val) => handleAnswerSelect(activeQuestion.id, val)}
            onToggleFlag={toggleFlagForCurrent}
            onInspectImage={(payload) => setLightbox(payload)}
            onPrev={() => handleNavigate(currentIndex - 1)}
            onNext={() => handleNavigate(currentIndex + 1)}
            onSubmitClick={() => setSubmitConfirmOpen(true)}
          />
        </div>

        {!focusMode && (
          <aside
            className="hidden lg:block w-72 xl:w-80 shrink-0 border-l border-[var(--border)] bg-[var(--surface)] p-5 space-y-5 pb-safe"
            aria-label="Question navigator"
          >
            {navigatorContent}
          </aside>
        )}
      </div>

      {/* Keep a visible self-preview in Focus Mode so the webcam is never silently active */}
      {focusMode && isActive && !expiredNotice && (
        <WebcamProctorPanel
          controller={webcam}
          intervalSeconds={pollIntervalSeconds}
          lastUploadedAt={lastSnapshotAt}
          compact
        />
      )}

      {/* Slide-over Question Navigator drawer (mobile + Focus Mode quick drawer) */}
      {mobileNavOpen && (
        <div
          className={`fixed inset-0 z-50 ${focusMode ? 'flex' : 'lg:hidden flex'} justify-end`}
          role="dialog"
          aria-modal="true"
          aria-label="Question navigator drawer"
        >
          <div
            className="flex-1 bg-[#100D1F]/70"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="w-80 max-w-[85vw] h-full bg-[var(--surface)] border-l border-[var(--border)] p-5 space-y-5 overflow-y-auto pb-safe">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border)]">
              <p className="text-sm font-bold font-display text-[var(--ink)]">Exam Progress</p>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigator"
                className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-[var(--muted)] hover:bg-[var(--surface-2)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {navigatorContent}
          </div>
        </div>
      )}

      <ConfirmModal
        open={submitConfirmOpen}
        title="Submit Examination?"
        description="Once submitted, your answers are locked and sent for grading. Double-check your progress below."
        confirmLabel="Submit Final Answers"
        busy={submitting}
        onCancel={() => setSubmitConfirmOpen(false)}
        onConfirm={() => void handleSubmit()}
        content={
          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="p-3 rounded-xl bg-[var(--mint-soft)] border border-[var(--mint-border)]">
              <p className="text-xl font-extrabold font-mono tabular-nums text-[var(--mint-ink)]">
                {answeredCount}
              </p>
              <p className="text-[11px] font-medium text-[var(--muted)] mt-0.5">Answered</p>
            </div>
            <div className="p-3 rounded-xl bg-[var(--amber-soft)] border border-[var(--amber-border)]">
              <p className="text-xl font-extrabold font-mono tabular-nums text-[var(--amber-ink)]">
                {flaggedCount}
              </p>
              <p className="text-[11px] font-medium text-[var(--muted)] mt-0.5">Flagged</p>
            </div>
            <div className="p-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
              <p className="text-xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
                {unansweredCount}
              </p>
              <p className="text-[11px] font-medium text-[var(--muted)] mt-0.5">Unanswered</p>
            </div>
          </div>
        }
      />

      {lightbox && (
        <ImageLightbox
          src={lightbox.src}
          caption={lightbox.caption}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
}

export default LiveExamRoom;
