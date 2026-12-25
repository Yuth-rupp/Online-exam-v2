import { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatDateTime } from '../../lib/utils';
import { EmptyState, StatusText } from '../../components/StateCards';
import { Button, Modal, Tabs } from '../../components/ui';
import type { Submission } from '../../types';

export function StudentHistory() {
  const { data, user } = useApp();
  const [filter, setFilter] = useState<'all' | 'graded' | 'pending_review'>('all');
  const [selected, setSelected] = useState<Submission | null>(null);

  const submissions = useMemo(() => {
    if (!data || !user) return [];
    return data.submissions.filter((s) => {
      if (s.studentId !== user.id) return false;
      if (filter !== 'all' && s.status !== filter) return false;
      return true;
    });
  }, [data, user, filter]);

  if (!data || !user) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold font-display tracking-tight text-[var(--ink)]">
            Results &amp; Feedback
          </h1>
          <p className="text-sm text-[var(--muted)] mt-1">
            Review graded rubrics, instructor commentary, and printable score receipts.
          </p>
        </div>

        <Tabs
          value={filter}
          onChange={(val) => setFilter(val as 'all' | 'graded' | 'pending_review')}
          items={[
            { id: 'all', label: 'All' },
            { id: 'graded', label: 'Graded' },
            { id: 'pending_review', label: 'Pending' },
          ]}
        />
      </div>

      {submissions.length === 0 ? (
        <EmptyState
          illustration="no_exams"
          title="No submissions yet"
          description="Completed assessments will appear here with receipts and rubric feedback."
        />
      ) : (
        <div className="soft-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-2)]/60 text-[11px] font-semibold text-[var(--muted)] uppercase tracking-wider">
                <th className="py-3 px-4">Assessment</th>
                <th className="py-3 px-4">Receipt</th>
                <th className="py-3 px-4">Submitted</th>
                <th className="py-3 px-4">Score</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Report</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-xs">
              {submissions.map((sub) => {
                const exam = data.exams.find((e) => e.id === sub.examId);
                const barPct =
                  sub.status === 'graded'
                    ? sub.percentage
                    : sub.maxScore > 0
                      ? Math.round((sub.autoScore / sub.maxScore) * 100)
                      : 0;
                const barTone =
                  sub.status !== 'graded'
                    ? 'bg-[#F59E0B]'
                    : sub.passed
                      ? 'bg-[#10B981]'
                      : 'bg-[#F43F5E]';
                return (
                  <tr
                    key={sub.id}
                    className="h-[52px] hover:bg-[var(--surface-2)]/45 transition-colors"
                  >
                    <td className="py-3 px-4 font-semibold text-[var(--ink)]">
                      {exam?.title || 'Assessment'}
                    </td>
                    <td className="py-3 px-4 font-mono text-[var(--muted)]">{sub.receiptCode}</td>
                    <td className="py-3 px-4 text-[var(--muted)] whitespace-nowrap">
                      {formatDateTime(sub.submittedAt)}
                    </td>
                    <td className="py-3 px-4 min-w-[160px]">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2 font-mono font-bold tabular-nums text-[var(--ink)]">
                          <span>
                            {sub.status === 'graded'
                              ? `${sub.totalScore}/${sub.maxScore}`
                              : `${sub.autoScore}/${sub.maxScore} obj`}
                          </span>
                          <span className="text-[11px] text-[var(--muted)]">{barPct}%</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${barTone}`}
                            style={{ width: `${Math.min(100, Math.max(0, barPct))}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      {sub.status === 'graded' ? (
                        <StatusText tone={sub.passed ? 'emerald' : 'rose'}>
                          {sub.passed ? 'PASSED' : 'NEEDS REVIEW'}
                        </StatusText>
                      ) : (
                        <StatusText tone="amber">PENDING</StatusText>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setSelected(sub)}
                        className="text-[var(--brand)] font-semibold hover:underline cursor-pointer"
                      >
                        View Feedback
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Printable Grade Report Modal */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? data.exams.find((e) => e.id === selected.examId)?.title || 'Score Report' : 'Score Report'}
        subtitle={selected ? `${selected.receiptCode} · ${user.institutionalId}` : undefined}
        size="lg"
        footer={
          selected ? (
            <div className="no-print flex items-center justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => window.print()}>
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                Print Report
              </Button>
              <Button size="sm" onClick={() => setSelected(null)}>
                Done
              </Button>
            </div>
          ) : undefined
        }
      >
        {selected && (
          <div className="print-card space-y-5 text-xs">
            <div className="grid grid-cols-3 gap-3 p-4 rounded-xl bg-[var(--surface-2)] border border-[var(--border)]">
              <div>
                <p className="text-[var(--muted)]">Total Score</p>
                <p className="text-lg font-mono font-bold tabular-nums text-[var(--ink)] mt-0.5">
                  {selected.totalScore} / {selected.maxScore}
                </p>
              </div>
              <div>
                <p className="text-[var(--muted)]">Percentage</p>
                <p className="text-lg font-mono font-bold tabular-nums text-[var(--brand)] mt-0.5">
                  {selected.percentage}%
                </p>
              </div>
              <div>
                <p className="text-[var(--muted)]">Integrity Flags</p>
                <p className="text-lg font-mono font-bold tabular-nums text-[var(--ink)] mt-0.5">
                  {selected.flagCount}
                </p>
              </div>
            </div>

            {selected.feedback && (
              <div>
                <p className="font-semibold text-[var(--ink)] mb-1.5">Instructor Feedback</p>
                <p className="p-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/50 text-[var(--ink)] leading-relaxed">
                  {selected.feedback}
                </p>
              </div>
            )}

            {Object.keys(selected.rubricScores).length > 0 && (
              <div className="space-y-3">
                <p className="font-semibold text-[var(--ink)]">Rubric Breakdown</p>
                {Object.entries(selected.rubricScores).map(([qId, criteria]) => {
                  const q = data.questions.find((item) => item.id === qId);
                  return (
                    <div
                      key={qId}
                      className="border border-[var(--border)] rounded-xl p-4 space-y-2 bg-[var(--surface)]"
                    >
                      <p className="font-semibold text-[var(--ink)]">
                        {q?.prompt || 'Written Question'}
                      </p>
                      <div className="divide-y divide-[var(--border)]">
                        {criteria.map((c) => (
                          <div key={c.criterionId} className="py-2 flex items-start justify-between gap-4">
                            <div>
                              <p className="font-medium text-[var(--ink)]">{c.name}</p>
                              {c.justification && (
                                <p className="text-[var(--muted)] mt-0.5">{c.justification}</p>
                              )}
                            </div>
                            <span className="font-mono font-bold tabular-nums text-[var(--ink)] whitespace-nowrap">
                              {c.score} / {c.maxPoints}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
