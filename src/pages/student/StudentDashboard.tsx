import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Radio,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiRequest } from '../../lib/api';
import { formatDateTime } from '../../lib/utils';
import { EmptyState, KpiCard, StatusText } from '../../components/StateCards';
import { Badge, Button } from '../../components/ui';

export function StudentDashboard() {
  const { data, user, token, setActivePage, setActiveExamId, pushToast, refreshState } = useApp();
  const [quickCode, setQuickCode] = useState('');
  const [showHidden, setShowHidden] = useState(false);

  const mySubmissions = useMemo(
    () => (data && user ? data.submissions.filter((s) => s.studentId === user.id) : []),
    [data, user]
  );

  const gradedSubs = useMemo(() => mySubmissions.filter((s) => s.status === 'graded'), [mySubmissions]);
  const avgScore = useMemo(() => {
    if (gradedSubs.length === 0) return '—';
    const avg = Math.round(gradedSubs.reduce((sum, s) => sum + s.percentage, 0) / gradedSubs.length);
    return `${avg}%`;
  }, [gradedSubs]);

  const myActiveSession = useMemo(
    () =>
      data && user
        ? data.sessions.find(
            (s) =>
              s.studentId === user.id &&
              (s.status === 'in_progress' || s.status === 'flagged' || s.status === 'waiting_handshake')
          )
        : undefined,
    [data, user]
  );

  const hiddenIds = useMemo(() => new Set(data?.hiddenExamIds || []), [data]);

  const visibleExams = useMemo(() => {
    if (!data) return [];
    return data.exams.filter((e) => (showHidden ? true : !hiddenIds.has(e.id)));
  }, [data, hiddenIds, showHidden]);

  const nextUpExam = useMemo(() => {
    if (!data) return undefined;
    const live = data.exams.find((e) => e.status === 'live' && !hiddenIds.has(e.id));
    if (live) return live;
    return data.exams.find((e) => e.status === 'scheduled' && !hiddenIds.has(e.id));
  }, [data, hiddenIds]);

  const handleToggleHidden = async (examId: string) => {
    try {
      await apiRequest(`/api/exams/${examId}/toggle-hidden`, { method: 'POST' }, token);
      await refreshState();
      pushToast({ title: 'Dashboard Updated', message: 'Exam visibility preference saved.', severity: 'info' });
    } catch (err) {
      pushToast({
        title: 'Update Failed',
        message: err instanceof Error ? err.message : 'Could not update preference.',
        severity: 'critical',
      });
    }
  };

  const handleQuickJoin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    const query = quickCode.trim().toLowerCase();
    if (!query) {
      setActivePage('student-exams');
      return;
    }
    const match = data.exams.find((ex) => {
      const course = data.courses.find((c) => c.id === ex.courseId);
      return (
        ex.title.toLowerCase().includes(query) ||
        (course?.code.toLowerCase().includes(query) ?? false)
      );
    });
    if (!match) {
      pushToast({
        title: 'Exam Not Found',
        message: 'No visible exam matched that title or course code.',
        severity: 'warning',
      });
      return;
    }
    setActiveExamId(match.id);
    setActivePage('student-exams');
  };

  if (!data || !user) return null;

  const activeSessionExam = myActiveSession
    ? data.exams.find((e) => e.id === myActiveSession.examId)
    : undefined;
  const nextUpCourse = nextUpExam ? data.courses.find((c) => c.id === nextUpExam.courseId) : undefined;

  return (
    <div className="space-y-6">
      {/* Greeting & Quick Join */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono font-semibold text-[var(--brand)]">
            {user.institutionalId}
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight text-[var(--ink)] mt-0.5">
            Welcome back, {user.firstName}
          </h1>
          <p className="text-sm text-[var(--muted)] mt-1">
            Check upcoming exams, enter live rooms, and track your grades.
          </p>
        </div>

        <form onSubmit={handleQuickJoin} className="flex items-center gap-2">
          <div className="relative">
            <KeyRound
              className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              value={quickCode}
              onChange={(e) => setQuickCode(e.target.value)}
              placeholder="Find exam or course"
              aria-label="Find exam or course"
              className="field-input pl-9 pr-3 py-2 text-xs w-44"
            />
          </div>
          <Button type="submit" size="sm">
            Open Lobby
          </Button>
        </form>
      </div>

      {/* Hero Next Up / Active Exam Card */}
      {myActiveSession ? (
        <section className="soft-card p-6 border-[var(--brand)]/35 bg-gradient-to-br from-[var(--brand-soft)] via-[var(--surface)] to-[var(--surface)]">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-2.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="lime" dot>
                  {myActiveSession.status === 'waiting_handshake' ? 'Waiting for Proctor' : 'Active Exam'}
                </Badge>
                <span className="text-xs font-mono text-[var(--muted)] tabular-nums">
                  Key {myActiveSession.handshakeKey} · Trust {myActiveSession.trustScore}%
                </span>
              </div>
              <h2 className="text-xl font-extrabold font-display text-[var(--ink)] tracking-tight">
                {activeSessionExam?.title || 'Live Assessment'}
              </h2>
              <p className="text-xs text-[var(--muted)] max-w-xl leading-relaxed">
                {myActiveSession.status === 'waiting_handshake'
                  ? 'Your handshake key is registered. Open the lobby to enter as soon as your proctor approves.'
                  : 'Your answers autosave continuously. Jump straight back into your live exam room.'}
              </p>
            </div>
            <Button
              size="lg"
              onClick={() => {
                setActiveExamId(myActiveSession.examId);
                setActivePage(myActiveSession.status === 'waiting_handshake' ? 'student-exams' : 'live-exam-room');
              }}
              className="shrink-0"
            >
              {myActiveSession.status === 'waiting_handshake' ? 'Open Lobby' : 'Resume Exam'}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>
        </section>
      ) : nextUpExam ? (
        <section className="soft-card p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={nextUpExam.status === 'live' ? 'lime' : 'amber'} dot={nextUpExam.status === 'live'}>
                  {nextUpExam.status === 'live' ? 'Live Now' : 'Next Up'}
                </Badge>
                <span className="text-xs font-mono text-[var(--muted)] tabular-nums">
                  {nextUpCourse?.code || 'EXAM'} · {nextUpExam.durationMinutes} min · {nextUpExam.requiresHandshake ? 'Proctor check-in' : 'Direct entry'}
                </span>
              </div>
              <h2 className="text-xl font-extrabold font-display text-[var(--ink)] tracking-tight">
                {nextUpExam.title}
              </h2>
              <p className="text-xs text-[var(--muted)] max-w-xl leading-relaxed">
                Starts {formatDateTime(nextUpExam.startsAt)} · Passing score {nextUpExam.passingPercent}%
              </p>
            </div>
            <Button
              size="lg"
              onClick={() => {
                setActiveExamId(nextUpExam.id);
                setActivePage('student-exams');
              }}
              className="shrink-0"
            >
              {nextUpExam.status === 'live' ? 'Enter Exam' : 'View Details'}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>
        </section>
      ) : null}

      {/* Bento KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Live Exams"
          value={data.exams.filter((e) => e.status === 'live').length}
          detail="Open for entry right now"
          tone="indigo"
          icon={<Radio className="w-4 h-4" />}
        />
        <KpiCard
          label="Completed"
          value={mySubmissions.length}
          detail={`${gradedSubs.length} graded`}
          icon={<CheckCircle2 className="w-4 h-4" />}
        />
        <KpiCard
          label="Average Score"
          value={avgScore}
          detail="Across graded exams"
          tone="emerald"
          icon={<Award className="w-4 h-4" />}
        />
        <KpiCard
          label="Integrity Score"
          value={myActiveSession ? `${myActiveSession.trustScore}%` : '100%'}
          detail="Latest proctoring status"
          tone={myActiveSession && myActiveSession.trustScore < 80 ? 'amber' : 'emerald'}
          icon={<ShieldCheck className="w-4 h-4" />}
        />
      </div>

      {/* Main Content Bento: Exams Table + Recent Scores */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-8 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-bold font-display text-[var(--ink)]">
              Available &amp; Upcoming Exams
            </h2>
            <button
              type="button"
              onClick={() => setShowHidden((s) => !s)}
              className="text-xs font-semibold text-[var(--muted)] hover:text-[var(--brand)] flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {showHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showHidden ? 'Hide archived' : `Archived (${hiddenIds.size})`}
            </button>
          </div>

          {visibleExams.length === 0 ? (
            <EmptyState
              illustration="no_exams"
              title="No visible exams"
              description="Toggle archived exams or wait for your instructor to publish a new assessment."
            />
          ) : (
            <div className="soft-card overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border)] bg-[var(--surface-2)]/60 text-[11px] font-semibold text-[var(--muted)] uppercase tracking-wider">
                    <th className="py-3 px-4">Assessment</th>
                    <th className="py-3 px-4">Course</th>
                    <th className="py-3 px-4">Window</th>
                    <th className="py-3 px-4">Entry</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)] text-xs">
                  {visibleExams.map((exam) => {
                    const course = data.courses.find((c) => c.id === exam.courseId);
                    const isHidden = hiddenIds.has(exam.id);
                    const statusTone =
                      exam.status === 'live' ? 'emerald' : exam.status === 'scheduled' ? 'amber' : 'slate';
                    return (
                      <tr
                        key={exam.id}
                        className="h-[52px] hover:bg-[var(--surface-2)]/45 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <p className="font-semibold text-[var(--ink)]">{exam.title}</p>
                          <p className="text-[11px] text-[var(--muted)] mt-0.5 tabular-nums">
                            {exam.durationMinutes} min · Pass {exam.passingPercent}%
                          </p>
                        </td>
                        <td className="py-3 px-4 font-mono text-[var(--muted)]">
                          {course?.code || '—'}
                        </td>
                        <td className="py-3 px-4 text-[var(--muted)] whitespace-nowrap">
                          {formatDateTime(exam.startsAt)}
                        </td>
                        <td className="py-3 px-4 text-[var(--muted)]">
                          {exam.requiresHandshake ? 'Proctor check-in' : 'Direct entry'}
                        </td>
                        <td className="py-3 px-4">
                          {exam.status === 'live' ? (
                            <Badge variant="lime" dot>Live</Badge>
                          ) : (
                            <StatusText tone={statusTone}>{exam.status.toUpperCase()}</StatusText>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-3">
                          <button
                            type="button"
                            onClick={() => void handleToggleHidden(exam.id)}
                            className="text-[var(--muted)] hover:text-[var(--ink)] font-medium cursor-pointer"
                          >
                            {isHidden ? 'Restore' : 'Archive'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveExamId(exam.id);
                              setActivePage('student-exams');
                            }}
                            className="text-[var(--brand)] font-semibold hover:underline cursor-pointer"
                          >
                            {exam.status === 'live' ? 'Enter' : 'Details'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Recent Scores Card */}
        <section className="xl:col-span-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold font-display text-[var(--ink)]">Recent Scores</h2>
            <button
              type="button"
              onClick={() => setActivePage('student-history')}
              className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
            >
              View all
            </button>
          </div>

          <div className="soft-card divide-y divide-[var(--border)]">
            {mySubmissions.length === 0 ? (
              <div className="p-6 text-center space-y-1.5">
                <Clock className="w-5 h-5 text-[var(--muted)] mx-auto" aria-hidden="true" />
                <p className="text-xs font-semibold text-[var(--ink)]">No grades yet</p>
                <p className="text-[11px] text-[var(--muted)]">
                  Completed exams and instructor feedback will appear here.
                </p>
              </div>
            ) : (
              mySubmissions.slice(0, 4).map((sub) => {
                const exam = data.exams.find((e) => e.id === sub.examId);
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setActivePage('student-history')}
                    className="w-full text-left p-4 hover:bg-[var(--surface-2)]/50 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--ink)] truncate">
                        {exam?.title || 'Assessment'}
                      </p>
                      <p className="text-[11px] text-[var(--muted)] mt-0.5">
                        {formatDateTime(sub.submittedAt)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-mono font-bold tabular-nums text-[var(--ink)]">
                        {sub.status === 'graded' ? `${sub.percentage}%` : 'Pending'}
                      </p>
                      <span
                        className={`text-[10px] font-semibold ${
                          sub.status !== 'graded'
                            ? 'text-[#B45309] dark:text-[#FBBF24]'
                            : sub.passed
                              ? 'text-[#047857] dark:text-[#34D399]'
                              : 'text-[#BE123C] dark:text-[#FB7185]'
                        }`}
                      >
                        {sub.status !== 'graded' ? 'In Review' : sub.passed ? 'Passed' : 'Needs Review'}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
