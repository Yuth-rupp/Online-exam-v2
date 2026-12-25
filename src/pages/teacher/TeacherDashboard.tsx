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

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-mono font-semibold text-[var(--brand)]">
          Faculty Workspace · {user.institutionalId}
        </p>
        <h1 className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight text-[var(--ink)] mt-0.5">
          Welcome, {user.fullName}
        </h1>
        <p className="text-sm text-[var(--muted)] mt-1">
          Monitor live rooms, approve handshakes, manage your question bank, and release rubric grades.
        </p>
      </div>

      {/* Bento KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Active Examinees"
          value={stats.activeSessions.length}
          detail={`${stats.pendingHandshakes.length} waiting handshake`}
          tone="indigo"
          icon={<Radio className="w-4 h-4" />}
        />
        <KpiCard
          label="Flagged Sessions"
          value={stats.flaggedSessions.length}
          detail="Needs proctor review"
          tone={stats.flaggedSessions.length > 0 ? 'rose' : 'emerald'}
          icon={<ShieldAlert className="w-4 h-4" />}
        />
        <KpiCard
          label="Pending Grading"
          value={stats.pendingGrading.length}
          detail="Essays & data prompts"
          tone={stats.pendingGrading.length > 0 ? 'amber' : 'emerald'}
          icon={<ClipboardCheck className="w-4 h-4" />}
        />
        <KpiCard
          label="Question Bank"
          value={data.questions.length}
          detail={`Across ${data.courses.length} courses`}
          icon={<BookOpen className="w-4 h-4" />}
        />
      </div>

      {/* Quick Workspace Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            id: 'teacher-monitoring',
            title: 'Live Monitoring Wall',
            desc: 'Approve handshakes, inspect flags, and warn examinees live.',
            icon: Video,
          },
          {
            id: 'teacher-bank',
            title: 'Courses & Questions',
            desc: 'Author MCQ, rubric essays, and CSV dataset prompts.',
            icon: BookOpen,
          },
          {
            id: 'teacher-grading',
            title: 'Grading Queue',
            desc: 'Score open responses with side-by-side rubrics and AI drafts.',
            icon: ClipboardCheck,
          },
          {
            id: 'teacher-analytics',
            title: 'Cohort Analytics',
            desc: 'Score distributions, course pass rates, and CSV exports.',
            icon: BarChart3,
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => setActivePage(card.id)}
              className="text-left soft-card hover:border-[var(--brand)]/45 p-5 transition-all duration-150 group flex flex-col justify-between gap-4 cursor-pointer"
            >
              <div>
                <div className="w-10 h-10 rounded-xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center">
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </div>
                <h2 className="text-sm font-bold font-display text-[var(--ink)] mt-3.5">
                  {card.title}
                </h2>
                <p className="text-xs text-[var(--muted)] mt-1 leading-relaxed">{card.desc}</p>
              </div>
              <span className="text-xs font-semibold text-[var(--brand)] flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                Open workspace
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </button>
          );
        })}
      </div>

      {/* Recent Submissions */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold font-display text-[var(--ink)]">Recent Submissions</h2>
          <button
            type="button"
            onClick={() => setActivePage('teacher-grading')}
            className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
          >
            Open Grading Queue →
          </button>
        </div>

        <div className="soft-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-2)]/60 text-[11px] font-semibold text-[var(--muted)] uppercase tracking-wider">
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
                    No submissions yet — publish an exam and invite students to begin.
                  </td>
                </tr>
              ) : (
                data.submissions.slice(0, 6).map((sub) => {
                  const student = data.users.find((u) => u.id === sub.studentId);
                  const exam = data.exams.find((e) => e.id === sub.examId);
                  return (
                    <tr
                      key={sub.id}
                      className="h-[52px] hover:bg-[var(--surface-2)]/45 transition-colors"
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
                          {sub.status === 'graded' ? 'GRADED' : 'NEEDS REVIEW'}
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
