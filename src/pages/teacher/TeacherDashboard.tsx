import { useMemo } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  ClipboardCheck,
  Radio,
  ShieldAlert,
  Video,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatDateTime } from '../../lib/utils';
import { KpiCard, StatusText } from '../../components/StateCards';

export function TeacherDashboard() {
  const { data, user, setActivePage } = useApp();

  const stats = useMemo(() => {
    if (!data) return null;
    const activeSessions = data.sessions.filter(
      (s) => s.status === 'in_progress' || s.status === 'flagged' || s.status === 'waiting_handshake'
    );
    const flaggedSessions = activeSessions.filter((s) => s.status === 'flagged');
    const pendingHandshakes = activeSessions.filter((s) => s.status === 'waiting_handshake');
    const pendingGrading = data.submissions.filter((s) => s.status === 'pending_review');
    return { activeSessions, flaggedSessions, pendingHandshakes, pendingGrading };
  }, [data]);

  if (!data || !user || !stats) return null;

  const urgentCount = stats.flaggedSessions.length + stats.pendingHandshakes.length;
  const needsAction = urgentCount > 0 || stats.pendingGrading.length > 0;
  const primaryActionPage =
    stats.flaggedSessions.length > 0 || stats.pendingHandshakes.length > 0
      ? 'teacher-monitoring'
      : 'teacher-grading';

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-mono font-semibold text-[var(--muted)]">
          Faculty · {user.institutionalId}
        </p>
        <h1 className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight text-[var(--ink)] mt-0.5 text-balance">
          Welcome, {user.fullName}
        </h1>
        <p className="text-sm text-[var(--muted)] mt-1">
          Handle urgent room actions first, then grade pending submissions.
        </p>
      </div>

      {/* Priority Action Banner (Single Lime Focal Anchor) */}
      <section
        className={`rounded-2xl p-6 border ${
          needsAction
            ? 'bg-[var(--lime)] text-[#17132B] border-[#17132B]/15'
            : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--border-strong)]'
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-mono font-bold tabular-nums opacity-80">
              {needsAction ? 'Needs action now' : 'All caught up'}
            </p>
            <h2 className="text-xl sm:text-2xl font-extrabold font-display tracking-tight">
              {stats.flaggedSessions.length > 0
                ? `${stats.flaggedSessions.length} flagged session${stats.flaggedSessions.length === 1 ? '' : 's'} to review`
                : stats.pendingHandshakes.length > 0
                  ? `${stats.pendingHandshakes.length} student${stats.pendingHandshakes.length === 1 ? '' : 's'} waiting for approval`
                  : stats.pendingGrading.length > 0
                    ? `${stats.pendingGrading.length} submission${stats.pendingGrading.length === 1 ? '' : 's'} ready to grade`
                    : 'No urgent room alerts or pending grades'}
            </h2>
            <p className="text-xs opacity-80">
              {stats.activeSessions.length} active · {stats.pendingHandshakes.length} waiting handshake · {stats.flaggedSessions.length} flagged · {stats.pendingGrading.length} ungraded
            </p>
          </div>

          <button
            type="button"
            onClick={() => setActivePage(primaryActionPage)}
            className={`inline-flex min-h-[48px] items-center justify-center gap-2 px-6 rounded-xl text-sm font-bold transition-colors cursor-pointer shrink-0 ${
              needsAction
                ? 'bg-[#17132B] text-white hover:bg-[#241E40]'
                : 'bg-[var(--brand)] text-white hover:bg-[var(--brand-hover)]'
            }`}
          >
            {primaryActionPage === 'teacher-monitoring' ? 'Open live wall' : 'Open grading queue'}
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* Flat KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Active examinees"
          value={stats.activeSessions.length}
          detail={`${stats.pendingHandshakes.length} waiting`}
          tone="indigo"
          icon={<Radio className="w-4 h-4" />}
        />
        <KpiCard
          label="Flagged sessions"
          value={stats.flaggedSessions.length}
          detail="Needs review"
          tone={stats.flaggedSessions.length > 0 ? 'rose' : 'emerald'}
          icon={<ShieldAlert className="w-4 h-4" />}
        />
        <KpiCard
          label="Pending grading"
          value={stats.pendingGrading.length}
          detail="Open responses"
          tone={stats.pendingGrading.length > 0 ? 'amber' : 'emerald'}
          icon={<ClipboardCheck className="w-4 h-4" />}
        />
        <KpiCard
          label="Question bank"
          value={data.questions.length}
          detail={`${data.courses.length} course${data.courses.length === 1 ? '' : 's'}`}
          icon={<BookOpen className="w-4 h-4" />}
        />
      </div>

      {/* Quick Workspace Links (Flat List, not Identical Card Wall) */}
      <nav aria-label="Faculty workspaces" className="soft-card divide-y divide-[var(--border)] sm:divide-y-0 sm:grid sm:grid-cols-2 lg:grid-cols-4 sm:divide-x">
        {[
          { id: 'teacher-monitoring', title: 'Live monitoring', detail: 'Sort by risk and approve keys', icon: Video },
          { id: 'teacher-bank', title: 'Courses & questions', detail: 'MCQs, essays, and CSV data', icon: BookOpen },
          { id: 'teacher-grading', title: 'Grading queue', detail: 'Rubric scoring with J/K keys', icon: ClipboardCheck },
          { id: 'teacher-analytics', title: 'Cohort analytics', detail: 'Pass rates and CSV export', icon: BarChart3 },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActivePage(item.id)}
              className="w-full text-left p-4 sm:p-5 hover:bg-[var(--surface-2)] transition-colors flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="min-w-0 flex items-center gap-3">
                <Icon className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-bold font-display text-[var(--ink)] truncate">{item.title}</p>
                  <p className="text-[11px] text-[var(--muted)] truncate">{item.detail}</p>
                </div>
              </div>
              <ArrowRight className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" aria-hidden="true" />
            </button>
          );
        })}
      </nav>

      {/* Recent Submissions */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold font-display text-[var(--ink)]">Recent submissions</h2>
          <button
            type="button"
            onClick={() => setActivePage('teacher-grading')}
            className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
          >
            Open grading queue
          </button>
        </div>

        <div className="soft-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-[11px] font-semibold text-[var(--muted)]">
                <th className="py-3 px-4">Student</th>
                <th className="py-3 px-4">Assessment</th>
                <th className="py-3 px-4">Submitted</th>
                <th className="py-3 px-4">Score</th>
                <th className="py-3 px-4">Flags</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-xs">
              {data.submissions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[var(--muted)]">
                    No submissions yet. Publish an exam and invite students to begin.
                  </td>
                </tr>
              ) : (
                data.submissions.slice(0, 6).map((sub) => {
                  const student = data.users.find((u) => u.id === sub.studentId);
                  const exam = data.exams.find((e) => e.id === sub.examId);
                  return (
                    <tr
                      key={sub.id}
                      className="h-[54px] hover:bg-[var(--surface-2)]/60 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[var(--ink)]">
                          {student?.fullName || 'Student'}
                        </p>
                        <p className="text-[11px] font-mono text-[var(--muted)]">
                          {student?.institutionalId || sub.receiptCode}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-[var(--ink)]">{exam?.title || 'Exam'}</td>
                      <td className="py-3 px-4 text-[var(--muted)] whitespace-nowrap">
                        {formatDateTime(sub.submittedAt)}
                      </td>
                      <td className="py-3 px-4 font-mono font-bold tabular-nums text-[var(--ink)]">
                        {sub.totalScore}/{sub.maxScore} ({sub.percentage}%)
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[var(--muted)]">
                        {sub.flagCount}
                      </td>
                      <td className="py-3 px-4">
                        <StatusText tone={sub.status === 'graded' ? 'emerald' : 'amber'}>
                          {sub.status === 'graded' ? 'Graded' : 'Needs review'}
                        </StatusText>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

