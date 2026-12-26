import React, { useMemo, useState } from 'react';
import { CheckCircle2, ClipboardCheck, Clock, Download, UserCheck } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiRequest } from '../../lib/api';
import { resolveExamImage } from '../../lib/assets';
import { downloadCsv } from '../../lib/csv';
import { formatDateTime } from '../../lib/utils';
import { CsvPreviewTable } from '../../components/CsvPreviewTable';
import { EmptyState } from '../../components/StateCards';
import { Badge, Button, Tabs } from '../../components/ui';
import type { CriterionScore, Submission } from '../../types';

interface AiSuggestion {
  source: 'gemini' | 'local-fallback';
  model: string;
  notice?: string;
  totalSuggested: number;
  maxTotal: number;
  summaryFeedback: string;
  criteria: Array<{
    criterionId: string;
    name: string;
    suggestedScore: number;
    maxPoints: number;
    justification: string;
  }>;
}

export function GradingWorkspace() {
  const { data, token, pushToast, refreshState } = useApp();
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending_review' | 'graded'>('pending_review');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rubricScores, setRubricScores] = useState<Record<string, CriterionScore[]>>({});
  const [feedback, setFeedback] = useState('');
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [aiSuggestions, setAiSuggestions] = useState<Record<string, AiSuggestion>>({});
  const [saving, setSaving] = useState(false);

  const queue = useMemo(() => {
    if (!data) return [];
    return data.submissions.filter((s) => (statusFilter === 'all' ? true : s.status === statusFilter));
  }, [data, statusFilter]);

  const activeSub: Submission | undefined = useMemo(() => {
    if (!data) return undefined;
    if (selectedId) {
      const found = data.submissions.find((s) => s.id === selectedId);
      if (found) return found;
    }
    return queue[0];
  }, [data, selectedId, queue]);

  const hydratedSubIdRef = React.useRef<string | null>(null);

  const buildInitialRubricScores = (sub: Submission): Record<string, CriterionScore[]> => {
    if (!data) return {};
    const examQuestions = data.questions.filter((q) => q.examId === sub.examId && q.type !== 'mcq');
    const initial: Record<string, CriterionScore[]> = {};
    for (const q of examQuestions) {
      const existing = sub.rubricScores[q.id];
      if (existing && existing.length > 0) {
        initial[q.id] = existing;
      } else if (q.rubric.length > 0) {
        initial[q.id] = q.rubric.map((r) => ({
          criterionId: r.id,
          name: r.name,
          score: 0,
          maxPoints: r.maxPoints,
          justification: '',
        }));
      } else {
        initial[q.id] = [
          {
            criterionId: 'overall',
            name: 'Overall Score',
            score: 0,
            maxPoints: q.points,
            justification: '',
          },
        ];
      }
    }
    return initial;
  };

  const selectSubmission = (sub: Submission) => {
    hydratedSubIdRef.current = sub.id;
    setSelectedId(sub.id);
    setFeedback(sub.feedback || '');
    setAiSuggestions({});
    setRubricScores(buildInitialRubricScores(sub));
  };

  React.useEffect(() => {
    if (!data) return;
    if (!activeSub) {
      if (hydratedSubIdRef.current !== null) {
        hydratedSubIdRef.current = null;
        setRubricScores({});
        setFeedback('');
        setAiSuggestions({});
      }
      return;
    }
    if (hydratedSubIdRef.current !== activeSub.id) {
      hydratedSubIdRef.current = activeSub.id;
      setFeedback(activeSub.feedback || '');
      setAiSuggestions({});
      setRubricScores(buildInitialRubricScores(activeSub));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSub?.id, data]);

  const handleScoreChange = (qId: string, criterionId: string, rawScore: number, maxPoints: number) => {
    const safeScore = Number.isFinite(rawScore) ? Math.min(maxPoints, Math.max(0, rawScore)) : 0;
    setRubricScores((prev) => ({
      ...prev,
      [qId]: (prev[qId] || []).map((c) => (c.criterionId === criterionId ? { ...c, score: safeScore } : c)),
    }));
  };

  const handleJustificationChange = (qId: string, criterionId: string, nextNote: string) => {
    setRubricScores((prev) => ({
      ...prev,
      [qId]: (prev[qId] || []).map((c) =>
        c.criterionId === criterionId ? { ...c, justification: nextNote } : c
      ),
    }));
  };

  const handleExportQueue = () => {
    if (!data) return;
    downloadCsv(
      'examshield-grading-queue.csv',
      ['Receipt', 'Student', 'Institutional ID', 'Exam', 'Status', 'Auto Score', 'Total Score', 'Max Score', 'Flags', 'Submitted At'],
      queue.map((sub) => {
        const student = data.users.find((u) => u.id === sub.studentId);
        const exam = data.exams.find((e) => e.id === sub.examId);
        return [
          sub.receiptCode,
          student?.fullName || sub.studentId,
          student?.institutionalId || '',
          exam?.title || sub.examId,
          sub.status,
          sub.autoScore,
          sub.totalScore,
          sub.maxScore,
          sub.flagCount,
          sub.submittedAt,
        ];
      })
    );
    pushToast({ title: 'Queue Exported', message: `Downloaded ${queue.length} submission rows.`, severity: 'success' });
  };

  const handleAskAi = async (qId: string) => {
    if (!data || !activeSub) return;
    const q = data.questions.find((item) => item.id === qId);
    if (!q) return;
    setAiBusy(qId);
    const rubricForAi =
      q.rubric.length > 0
        ? q.rubric
        : [
            {
              id: 'overall',
              name: 'Overall Score',
              weightPercent: 100,
              maxPoints: q.points,
              description: 'Overall accuracy, clarity, and completeness of the response.',
            },
          ];
    try {
      const suggestion = await apiRequest<AiSuggestion>(
        '/api/ai/grade-essay',
        {
          method: 'POST',
          body: JSON.stringify({
            questionId: q.id,
            questionPrompt: q.prompt,
            studentAnswer: activeSub.answers[q.id] || '',
            rubric: rubricForAi,
            csvContext: q.csvData,
          }),
        },
        token
      );
      setAiSuggestions((prev) => ({ ...prev, [qId]: suggestion }));
      pushToast({
        title: suggestion.source === 'gemini' ? 'AI Draft Ready' : 'Local Rubric Draft Ready',
        message: `Suggested ${suggestion.totalSuggested}/${suggestion.maxTotal} pts. Review before applying.`,
        severity: 'info',
      });
    } catch (err) {
      pushToast({
        title: 'AI Assistant Error',
        message: err instanceof Error ? err.message : 'Unable to generate suggestion.',
        severity: 'critical',
      });
    } finally {
      setAiBusy(null);
    }
  };

  const applyAiSuggestion = (qId: string) => {
    const sug = aiSuggestions[qId];
    if (!sug) return;
    setRubricScores((prev) => ({
      ...prev,
      [qId]: sug.criteria.map((c) => ({
        criterionId: c.criterionId,
        name: c.name,
        score: c.suggestedScore,
        maxPoints: c.maxPoints,
        justification: c.justification,
      })),
    }));
    const trimmedFeedback = sug.summaryFeedback.trim();
    if (trimmedFeedback) {
      setFeedback((prev) => {
        if (prev.includes(trimmedFeedback)) return prev;
        return prev.trim() ? `${prev}\n${trimmedFeedback}` : trimmedFeedback;
      });
    }
    pushToast({ title: 'Draft Applied', message: 'Adjust any final faculty scores before releasing.', severity: 'success' });
  };

  const handleReleaseGrade = async () => {
    if (!activeSub) return;
    setSaving(true);
    try {
      await apiRequest(
        `/api/submissions/${activeSub.id}/grade`,
        {
          method: 'POST',
          body: JSON.stringify({ rubricScores, feedback }),
        },
        token
      );
      await refreshState();
      pushToast({ title: 'Grade Released', message: `Student notified for ${activeSub.receiptCode}.`, severity: 'success' });
    } catch (err) {
      pushToast({ title: 'Save Failed', message: err instanceof Error ? err.message : 'Unable to release grade.', severity: 'critical' });
    } finally {
      setSaving(false);
    }
  };

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && activeSub && !saving) {
        e.preventDefault();
        void handleReleaseGrade();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (queue.length === 0) return;
      const currentIdx = Math.max(
        0,
        queue.findIndex((s) => s.id === activeSub?.id)
      );
      if (e.key.toLowerCase() === 'j' && currentIdx < queue.length - 1) {
        e.preventDefault();
        selectSubmission(queue[currentIdx + 1]);
      } else if (e.key.toLowerCase() === 'k' && currentIdx > 0) {
        e.preventDefault();
        selectSubmission(queue[currentIdx - 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!data) return null;

  const manualQuestions = activeSub
    ? data.questions.filter((q) => q.examId === activeSub.examId && q.type !== 'mcq')
    : [];
  const roundHalf = (val: number) => Math.round(val * 2) / 2;
  const manualTotal = roundHalf(
    manualQuestions.reduce((sum, q) => {
      const qScore = (rubricScores[q.id] || []).reduce((acc, c) => acc + (Number(c.score) || 0), 0);
      return sum + Math.min(q.points, qScore);
    }, 0)
  );
  const projectedTotal = activeSub ? Math.min(activeSub.maxScore, roundHalf(activeSub.autoScore + manualTotal)) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--ink)]">
            Grading Queue &amp; Rubric Workspace
          </h1>
          <p className="text-sm text-[var(--muted)] mt-1">
            Use <kbd className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--border)]">J</kbd> / <kbd className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--border)]">K</kbd> to step through the queue and <kbd className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--border)]">⌘/Ctrl+Enter</kbd> to release a grade.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="secondary" size="sm" onClick={handleExportQueue}>
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export CSV
          </Button>
          <Tabs
            value={statusFilter}
            onChange={(val) => {
              setStatusFilter(val as 'all' | 'pending_review' | 'graded');
              setSelectedId(null);
            }}
            items={[
              { id: 'pending_review', label: 'Pending' },
              { id: 'graded', label: 'Graded' },
              { id: 'all', label: 'All' },
            ]}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Queue Column */}
        <div className="lg:col-span-4 space-y-2.5">
          {queue.length === 0 ? (
            <EmptyState
              illustration="all_graded"
              title="Queue clear"
              description="No submissions match this status filter."
            />
          ) : (
            queue.map((sub) => {
              const student = data.users.find((u) => u.id === sub.studentId);
              const exam = data.exams.find((e) => e.id === sub.examId);
              const active = activeSub?.id === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => selectSubmission(sub)}
                  className={`w-full text-left p-4 rounded-2xl border transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--brand)] bg-[var(--brand-soft)]'
                      : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-bold text-[var(--ink)]">{student?.fullName || 'Student'}</p>
                    {sub.status === 'graded' ? (
                      <Badge variant="emerald" icon={<CheckCircle2 className="w-3 h-3" aria-hidden="true" />}>
                        Graded
                      </Badge>
                    ) : (
                      <Badge variant="amber" icon={<Clock className="w-3 h-3" aria-hidden="true" />}>
                        Review
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-[var(--muted)] mt-0.5 truncate">{exam?.title}</p>
                  <p className="text-[11px] font-mono text-[var(--muted)] mt-1.5 tabular-nums">
                    {sub.receiptCode} · {sub.autoScore}/{sub.maxScore} auto · {sub.flagCount} flags
                  </p>
                </button>
              );
            })
          )}
        </div>

        {/* Evaluate Split Workspace */}
        <div className="lg:col-span-8">
          {!activeSub ? (
            <EmptyState
              title="Select a submission"
              description="Choose a student attempt from the queue to review responses and enter final faculty scores."
            />
          ) : (
            <div className="soft-card overflow-hidden">
              {/* Sticky Flat Grading Summary Bar */}
              <div className="sticky top-[60px] z-10 px-5 sm:px-6 py-4 bg-[var(--surface)] border-b border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-lg font-bold text-[var(--ink)] truncate">
                      {data.users.find((u) => u.id === activeSub.studentId)?.fullName}
                    </h2>
                    {activeSub.status === 'graded' && (
                      <Badge variant="emerald" icon={<CheckCircle2 className="w-3 h-3" aria-hidden="true" />}>
                        Released
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-[var(--muted)] font-mono mt-0.5 tabular-nums">
                    {activeSub.receiptCode} · Submitted {formatDateTime(activeSub.submittedAt)}
                  </p>
                </div>

                <div className="flex items-center gap-4 shrink-0">
                  <div className="sm:text-right">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                      Final Faculty Total
                    </p>
                    <p className="text-xl font-mono font-extrabold tabular-nums text-[var(--brand)]">
                      {projectedTotal} / {activeSub.maxScore}
                    </p>
                  </div>
                  <Button size="sm" loading={saving} onClick={() => void handleReleaseGrade()}>
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    {saving ? 'Saving...' : 'Release Grade'}
                  </Button>
                </div>
              </div>

              <div className="p-5 sm:p-6 space-y-6">
                {manualQuestions.length === 0 ? (
                  <p className="text-xs text-[var(--muted)]">
                    This exam contains only auto-graded objective questions.
                  </p>
                ) : (
                  manualQuestions.map((q) => {
                    const answer = activeSub.answers[q.id] || '';
                    const img = resolveExamImage(q.imageUrl);
                    const criteria = rubricScores[q.id] || [];
                    const sug = aiSuggestions[q.id];
                    const facultyQuestionTotal = criteria.reduce((sum, c) => sum + (Number(c.score) || 0), 0);
                    return (
                      <div
                        key={q.id}
                        className="space-y-4 pb-6 border-b border-[var(--border)] last:border-0 last:pb-0"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div>
                            <p className="text-[11px] font-mono font-semibold text-[var(--brand)]">
                              {q.type.toUpperCase()} · {q.points} pts max
                            </p>
                            <p className="text-sm font-semibold text-[var(--ink)] mt-1 leading-snug">
                              {q.prompt}
                            </p>
                          </div>
                          <Button
                            variant="secondary"
                            size="sm"
                            loading={aiBusy === q.id}
                            onClick={() => void handleAskAi(q.id)}
                            className="shrink-0"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
                            {aiBusy === q.id ? 'Drafting...' : 'Draft AI rubric'}
                          </Button>
                        </div>

                        {img && (
                          <img
                            src={img}
                            alt="Figure"
                            className="max-h-48 rounded-xl border border-[var(--border)]"
                          />
                        )}
                        {q.csvData && <CsvPreviewTable csvData={q.csvData} filename={q.csvFilename} />}

                        <div className="p-4 rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border)]">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)] mb-1.5">
                            Student Response
                          </p>
                          <p className="text-xs text-[var(--ink)] leading-relaxed whitespace-pre-wrap">
                            {answer || '(No written response provided)'}
                          </p>
                        </div>

                        {/* Distinct AI Suggestion (Draft) Card */}
                        {sug && (
                          <div className="p-4 rounded-2xl border border-dashed border-[var(--brand)]/45 bg-[var(--brand-soft)] space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="flex items-center gap-2">
                                <Badge variant="brand" icon={<ClipboardCheck className="w-3 h-3" aria-hidden="true" />}>
                                  AI suggestion (editable draft)
                                </Badge>
                                <span className="text-xs font-mono font-bold tabular-nums text-[var(--ink)]">
                                  {sug.totalSuggested} / {sug.maxTotal} pts
                                </span>
                              </div>
                              <Button variant="secondary" size="sm" onClick={() => applyAiSuggestion(q.id)}>
                                Copy draft to scores
                              </Button>
                            </div>
                            {sug.source === 'local-fallback' && sug.notice && (
                              <p className="text-[11px] text-[var(--amber-ink)] font-medium">
                                {sug.notice}
                              </p>
                            )}
                            <p className="text-xs text-[var(--muted)] leading-relaxed">
                              {sug.summaryFeedback}
                            </p>
                          </div>
                        )}

                        {/* Distinct Final Faculty Score Panel */}
                        <div className="p-4 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] space-y-4">
                          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--border)]">
                            <div className="flex items-center gap-2">
                              <UserCheck className="w-4 h-4 text-[var(--mint-ink)]" aria-hidden="true" />
                              <span className="text-xs font-bold text-[var(--ink)]">
                                Final faculty score
                              </span>
                            </div>
                            <span className="text-xs font-mono font-bold tabular-nums text-[var(--mint-ink)]">
                              {facultyQuestionTotal} / {q.points} pts
                            </span>
                          </div>

                          <div className="space-y-4">
                            {criteria.map((c) => (
                              <div key={c.criterionId} className="space-y-1.5">
                                <div className="flex items-center justify-between gap-3 text-xs">
                                  <label
                                    htmlFor={`score-${q.id}-${c.criterionId}`}
                                    className="font-semibold text-[var(--ink)]"
                                  >
                                    {c.name}
                                  </label>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <input
                                      id={`score-${q.id}-${c.criterionId}`}
                                      type="number"
                                      min={0}
                                      max={c.maxPoints}
                                      step={0.5}
                                      value={c.score}
                                      onChange={(e) =>
                                        handleScoreChange(q.id, c.criterionId, parseFloat(e.target.value), c.maxPoints)
                                      }
                                      aria-label={`${c.name} numeric score`}
                                      className="field-input w-16 px-2 py-1 text-center font-mono font-bold tabular-nums text-xs"
                                    />
                                    <span className="font-mono text-[var(--muted)] tabular-nums">
                                      / {c.maxPoints}
                                    </span>
                                  </div>
                                </div>
                                <input
                                  type="range"
                                  min={0}
                                  max={c.maxPoints}
                                  step={0.5}
                                  value={c.score}
                                  onChange={(e) =>
                                    handleScoreChange(q.id, c.criterionId, Number(e.target.value), c.maxPoints)
                                  }
                                  aria-label={`${c.name} score slider`}
                                  className="w-full accent-[var(--brand)] cursor-pointer"
                                />
                                <input
                                  type="text"
                                  value={c.justification || ''}
                                  onChange={(e) =>
                                    handleJustificationChange(q.id, c.criterionId, e.target.value)
                                  }
                                  placeholder="Optional criterion note..."
                                  aria-label={`${c.name} note`}
                                  className="field-input px-3 py-1.5 text-[11px] text-[var(--muted)]"
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}

                <div>
                  <label htmlFor="instructor-feedback" className="block text-xs font-semibold text-[var(--ink)] mb-1.5">
                    Final Instructor Feedback
                  </label>
                  <textarea
                    id="instructor-feedback"
                    rows={3}
                    value={feedback}
                    onChange={(e) => setFeedback(e.target.value)}
                    placeholder="Provide clear, helpful feedback for the student..."
                    className="field-input px-3.5 py-2.5 text-xs"
                  />
                </div>

                <div className="flex justify-end">
                  <Button loading={saving} onClick={() => void handleReleaseGrade()}>
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    {saving ? 'Releasing...' : 'Finalize & Release Grade'}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
