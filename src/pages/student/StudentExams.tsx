import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Camera,
  KeyRound,
  Maximize2,
  Search,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiRequest } from '../../lib/api';
import { formatDateTime } from '../../lib/utils';
import { EmptyState, StatusText } from '../../components/StateCards';
import { Button, Modal, Tabs } from '../../components/ui';
import type { Exam, ExamSession } from '../../types';

export function StudentExams() {
  const {
    data,
    user,
    token,
    globalSearch,
    activeExamId,
    setActiveExamId,
    setActiveSessionId,
    setActivePage,
    pushToast,
    refreshState,
  } = useApp();

  const [selectedExam, setSelectedExam] = useState<Exam | null>(null);
  const [accessCode, setAccessCode] = useState('');
  const [cameraConsent, setCameraConsent] = useState(false);
  const [fullscreenReady, setFullscreenReady] = useState(true);
  const [busy, setBusy] = useState(false);
  const [handshakeSession, setHandshakeSession] = useState<ExamSession | null>(null);
  const [localSearch, setLocalSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'live' | 'scheduled'>('all');

  useEffect(() => {
    if (activeExamId && data) {
      const match = data.exams.find((e) => e.id === activeExamId);
      if (match) {
        setSelectedExam(match);
        setAccessCode(match.accessCode || '');
      }
    }
  }, [activeExamId, data]);

  useEffect(() => {
    if (!handshakeSession || !data) return;
    const latest = data.sessions.find((s) => s.id === handshakeSession.id);
    if (latest) {
      setHandshakeSession(latest);
      if (latest.status === 'in_progress') {
        setActiveSessionId(latest.id);
        setActiveExamId(latest.examId);
        pushToast({
          title: 'Proctor Approved',
          message: `Handshake key ${latest.handshakeKey} unlocked. Entering exam room.`,
          severity: 'success',
        });
        setActivePage('live-exam-room');
      }
    }
  }, [data, handshakeSession, pushToast, setActiveExamId, setActivePage, setActiveSessionId]);

  const filteredExams = useMemo(() => {
    if (!data) return [];
    const q = (localSearch || globalSearch).trim().toLowerCase();
    return data.exams.filter((exam) => {
      if (statusFilter !== 'all' && exam.status !== statusFilter) return false;
      if (!q) return true;
      const course = data.courses.find((c) => c.id === exam.courseId);
      return (
        exam.title.toLowerCase().includes(q) ||
        (exam.accessCode || '').toLowerCase().includes(q) ||
        course?.code.toLowerCase().includes(q) ||
        course?.title.toLowerCase().includes(q)
      );
    });
  }, [data, localSearch, globalSearch, statusFilter]);

  const handleRegisterHandshake = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExam) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ session: ExamSession }>(
        '/api/sessions/register-key',
        {
          method: 'POST',
          body: JSON.stringify({
            examId: selectedExam.id,
            accessCode: accessCode.trim().toUpperCase(),
            // Never report camera active until getUserMedia actually succeeds inside the exam room
            cameraActive: false,
            cameraState: 'off',
          }),
        },
        token
      );
      try {
        window.sessionStorage.setItem(
          `examshield_cam_consent_${res.session.id}`,
          cameraConsent ? '1' : '0'
        );
      } catch {
        // Ignore sessionStorage errors
      }
      setHandshakeSession(res.session);
      setActiveSessionId(res.session.id);
      setActiveExamId(res.session.examId);
      await refreshState();
      if (res.session.status === 'in_progress') {
        setActivePage('live-exam-room');
      } else {
        pushToast({
          title: 'Handshake Key Registered',
          message: `Waiting for proctor approval (${res.session.handshakeKey}).`,
          severity: 'info',
        });
      }
    } catch (err) {
      pushToast({
        title: 'Entry Denied',
        message: err instanceof Error ? err.message : 'Unable to register handshake key.',
        severity: 'critical',
      });
    } finally {
      setBusy(false);
    }
  };

  if (!data || !user) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold font-display tracking-tight text-[var(--ink)]">
            My Exams &amp; Lobby
          </h1>
          <p className="text-sm text-[var(--muted)] mt-1">
            Run a quick pre-check, enter your access code, and join your live exam room.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Search exams or courses..."
              aria-label="Search exams"
              className="field-input pl-9 pr-3 py-2 text-xs w-52"
            />
          </div>
          <Tabs
            value={statusFilter}
            onChange={(val) => setStatusFilter(val as 'all' | 'live' | 'scheduled')}
            items={[
              { id: 'all', label: 'All' },
              { id: 'live', label: 'Live' },
              { id: 'scheduled', label: 'Scheduled' },
            ]}
          />
        </div>
      </div>

      {filteredExams.length === 0 ? (
        <EmptyState
          title="No matching exams"
          description="Try clearing your search or switching the status filter."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredExams.map((exam) => {
            const course = data.courses.find((c) => c.id === exam.courseId);
            const statusTone = exam.status === 'live' ? 'emerald' : exam.status === 'scheduled' ? 'amber' : 'slate';
            const existingSession = data.sessions.find(
              (s) =>
                s.examId === exam.id &&
                s.studentId === user.id &&
                (s.status === 'in_progress' || s.status === 'flagged' || s.status === 'waiting_handshake')
            );
            const completedSession = !existingSession
              ? data.sessions.find(
                  (s) =>
                    s.examId === exam.id &&
                    s.studentId === user.id &&
                    (s.status === 'submitted' || s.status === 'force_ended')
                )
              : undefined;
            return (
              <div
                key={exam.id}
                className="soft-card p-5 flex flex-col justify-between gap-4 hover:border-[var(--brand)]/35 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-semibold text-[var(--brand)] tabular-nums">
                      {course?.code || 'EXAM'} · {exam.durationMinutes} min
                    </span>
                    {exam.status === 'live' ? (
                      <StatusText tone="emerald">Live</StatusText>
                    ) : (
                      <StatusText tone={statusTone}>
                        {exam.status === 'scheduled' ? 'Scheduled' : exam.status}
                      </StatusText>
                    )}
                  </div>
                  <h2 className="text-base font-bold font-display text-[var(--ink)]">
                    {exam.title}
                  </h2>
                  <p className="text-xs text-[var(--muted)] leading-relaxed">
                    {exam.description}
                  </p>
                </div>

                <div className="pt-3.5 border-t border-[var(--border)] flex items-center justify-between gap-3">
                  <div className="text-[11px] text-[var(--muted)] font-mono tabular-nums">
                    {exam.durationMinutes} min · {exam.requiresHandshake ? 'Proctor check-in' : 'Direct entry'}
                  </div>
                  {existingSession && (existingSession.status === 'in_progress' || existingSession.status === 'flagged') ? (
                    <Button
                      size="sm"
                      onClick={() => {
                        setActiveExamId(exam.id);
                        setActiveSessionId(existingSession.id);
                        setActivePage('live-exam-room');
                      }}
                    >
                      Resume Room
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </Button>
                  ) : completedSession ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setActivePage('student-history')}
                    >
                      View Receipt
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant={exam.status === 'live' ? 'primary' : 'secondary'}
                      onClick={() => {
                        setSelectedExam(exam);
                        setAccessCode(exam.accessCode || '');
                        setHandshakeSession(existingSession?.status === 'waiting_handshake' ? existingSession : null);
                      }}
                    >
                      {existingSession?.status === 'waiting_handshake' ? 'View Lobby Key' : 'Enter Lobby'}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Handshake & System Pre-Check Modal */}
      <Modal
        open={Boolean(selectedExam)}
        onClose={() => {
          setSelectedExam(null);
          setActiveExamId(null);
          setHandshakeSession(null);
        }}
        title={selectedExam?.title || 'Exam Lobby'}
        subtitle={
          selectedExam
            ? `${formatDateTime(selectedExam.startsAt)} · ${selectedExam.durationMinutes} min`
            : undefined
        }
        size="md"
      >
        {selectedExam && !handshakeSession ? (
          <form onSubmit={handleRegisterHandshake} className="space-y-4">
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-[var(--ink)]">Quick Pre-Check</p>
              <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/50 cursor-pointer">
                <span className="flex items-start gap-2.5 text-xs font-medium text-[var(--ink)] leading-snug">
                  <Camera className="w-4 h-4 text-[var(--brand)] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Allow webcam snapshots during this exam
                    <span className="block text-[11px] font-normal text-[var(--muted)] mt-0.5">
                      Sends a small compressed snapshot every {data.policy.framePollIntervalSeconds || 15}s visible only to this exam&apos;s proctor. Up to 3 recent frames are kept for 10 minutes and deleted when the exam ends. No face or identity detection is run.
                    </span>
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={cameraConsent}
                  onChange={(e) => setCameraConsent(e.target.checked)}
                  className="accent-[var(--brand)] w-4 h-4 mt-0.5 shrink-0"
                />
              </label>
              <label className="flex items-center justify-between p-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/50 cursor-pointer">
                <span className="flex items-center gap-2.5 text-xs font-medium text-[var(--ink)]">
                  <Maximize2 className="w-4 h-4 text-[#10B981]" aria-hidden="true" />
                  I acknowledge fullscreen and tab-switch monitoring
                </span>
                <input
                  type="checkbox"
                  checked={fullscreenReady}
                  onChange={(e) => setFullscreenReady(e.target.checked)}
                  className="accent-[var(--brand)] w-4 h-4"
                />
              </label>
            </div>

            <div>
              <label
                htmlFor="exam-access-code"
                className="block text-xs font-semibold text-[var(--ink)] mb-1.5"
              >
                Exam Access Code
              </label>
              <div className="relative">
                <KeyRound
                  className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="exam-access-code"
                  required
                  value={accessCode}
                  onChange={(e) => setAccessCode(e.target.value.toUpperCase())}
                  className="field-input pl-10 font-mono font-semibold uppercase"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setSelectedExam(null);
                  setActiveExamId(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !fullscreenReady}>
                {busy ? 'Registering...' : 'Join Waiting Room'}
              </Button>
            </div>
          </form>
        ) : handshakeSession ? (
          <div className="space-y-5 text-center py-2">
            <div className="w-12 h-12 rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center mx-auto">
              <Video className="w-6 h-6" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-medium text-[var(--muted)]">Your Handshake Key</p>
              <p className="text-3xl font-mono font-extrabold tracking-wider text-[var(--ink)] mt-1 tabular-nums">
                {handshakeSession.handshakeKey}
              </p>
              <p className="text-xs text-[var(--muted)] mt-2 max-w-sm mx-auto leading-relaxed">
                Share this code if requested. Your exam room will unlock automatically the moment your proctor approves entry.
              </p>
            </div>

            <div className="p-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/60 text-xs text-[var(--muted)] flex items-center justify-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#10B981]" aria-hidden="true" />
              Connected live and waiting for proctor approval
            </div>

            <div className="flex justify-center pt-1">
              <Button
                variant="secondary"
                onClick={() => {
                  setSelectedExam(null);
                  setHandshakeSession(null);
                }}
              >
                Close Lobby
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
