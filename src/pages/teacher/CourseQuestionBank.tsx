import { useMemo, useState } from 'react';
import { Plus, Search, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiRequest } from '../../lib/api';
import { ConfirmModal } from '../../components/ConfirmModal';
import { EmptyState } from '../../components/StateCards';
import { Button, Tabs } from '../../components/ui';
import { CourseManagerPanel } from '../../components/teacher/CourseManagerPanel';
import { ExamPublisherModal } from '../../components/teacher/ExamPublisherModal';
import { QuestionEditorModal } from '../../components/teacher/QuestionEditorModal';
import { ExamPreviewModal } from '../../components/teacher/ExamPreviewModal';
import type { Exam, Question, RubricCriterion } from '../../types';

export function CourseQuestionBank() {
  const { data, userSettings, token, globalSearch, pushToast, refreshState } = useApp();
  const [selectedCourseId, setSelectedCourseId] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'mcq' | 'essay' | 'data'>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [localSearch, setLocalSearch] = useState('');

  const [courseModal, setCourseModal] = useState(false);
  const [examModal, setExamModal] = useState(false);
  const [questionModal, setQuestionModal] = useState(false);
  const [previewExam, setPreviewExam] = useState<Exam | null>(null);
  const [deleteQuestionTarget, setDeleteQuestionTarget] = useState<Question | null>(null);
  const [busy, setBusy] = useState(false);

  const allTags = useMemo(() => {
    if (!data) return [];
    const set = new Set<string>();
    for (const item of data.questions) {
      for (const t of item.tags || []) set.add(t);
    }
    return Array.from(set).sort();
  }, [data]);

  const filteredQuestions = useMemo(() => {
    if (!data) return [];
    const q = (localSearch || globalSearch).trim().toLowerCase();
    return data.questions.filter((item) => {
      if (selectedCourseId !== 'all' && item.courseId !== selectedCourseId) return false;
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (tagFilter !== 'all' && !(item.tags || []).includes(tagFilter)) return false;
      if (!q) return true;
      return (
        item.prompt.toLowerCase().includes(q) ||
        item.difficulty.toLowerCase().includes(q) ||
        (item.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [data, selectedCourseId, typeFilter, tagFilter, localSearch, globalSearch]);

  if (!data) return null;

  const handleCreateCourse = async (payload: {
    code: string;
    title: string;
    departmentId?: string;
    term: string;
  }) => {
    setBusy(true);
    try {
      await apiRequest('/api/courses', { method: 'POST', body: JSON.stringify(payload) }, token);
      setCourseModal(false);
      await refreshState();
      pushToast({
        title: 'Course Created',
        message: `${payload.code.toUpperCase()} added to catalog.`,
        severity: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Failed',
        message: err instanceof Error ? err.message : 'Unable to create course.',
        severity: 'critical',
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePublishExam = async (payload: {
    title: string;
    courseId: string;
    accessCode: string;
    durationMinutes: number;
    passingPercent: number;
    description: string;
  }) => {
    if (!payload.courseId) {
      pushToast({ title: 'Create a Course First', message: 'Add a course before publishing an exam.', severity: 'warning' });
      return;
    }
    setBusy(true);
    try {
      await apiRequest(
        '/api/exams',
        { method: 'POST', body: JSON.stringify({ ...payload, status: 'live' }) },
        token
      );
      setExamModal(false);
      await refreshState();
      pushToast({ title: 'Exam Published', message: `${payload.title} is now live.`, severity: 'success' });
    } catch (err) {
      pushToast({
        title: 'Failed',
        message: err instanceof Error ? err.message : 'Unable to publish exam.',
        severity: 'critical',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveQuestion = async (payload: {
    courseId: string;
    examId: string | null;
    type: 'mcq' | 'essay' | 'data';
    difficulty: 'Easy' | 'Medium' | 'Hard';
    points: number;
    prompt: string;
    options: string[];
    correctAnswer: string;
    rubric: RubricCriterion[];
    csvData?: string;
    csvFilename?: string;
    imageUrl?: string;
    imageCaption?: string;
    tags: string[];
  }) => {
    if (!payload.courseId) {
      pushToast({ title: 'Create a Course First', message: 'Add a course before saving questions.', severity: 'warning' });
      return;
    }
    setBusy(true);
    try {
      await apiRequest('/api/questions', { method: 'POST', body: JSON.stringify(payload) }, token);
      setQuestionModal(false);
      await refreshState();
      pushToast({
        title: 'Question Saved',
        message: `Added ${payload.type.toUpperCase()} item (${payload.points} pts).`,
        severity: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Failed',
        message: err instanceof Error ? err.message : 'Unable to save question.',
        severity: 'critical',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteQuestion = async () => {
    if (!deleteQuestionTarget) return;
    setBusy(true);
    try {
      await apiRequest(`/api/questions/${deleteQuestionTarget.id}`, { method: 'DELETE' }, token);
      setDeleteQuestionTarget(null);
      await refreshState();
      pushToast({ title: 'Question Removed', message: 'Deleted from question bank.', severity: 'info' });
    } catch (err) {
      pushToast({
        title: 'Error',
        message: err instanceof Error ? err.message : 'Could not delete question.',
        severity: 'critical',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight text-[var(--ink)]">
            Courses &amp; Question Studio
          </h1>
          <p className="text-sm text-[var(--muted)] mt-1">
            Organize courses, publish live exams, and author MCQ, essay rubric, or CSV data questions.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setCourseModal(true)}>
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            New Course
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setExamModal(true)}>
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Publish Exam
          </Button>
          <Button size="sm" onClick={() => setQuestionModal(true)}>
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add Question
          </Button>
        </div>
      </div>

      <CourseManagerPanel
        courses={data.courses}
        exams={data.exams}
        questions={data.questions}
        departments={data.departments}
        courseModalOpen={courseModal}
        busy={busy}
        onOpenCourseModal={() => setCourseModal(true)}
        onCloseCourseModal={() => setCourseModal(false)}
        onOpenExamModal={() => setExamModal(true)}
        onPreviewExam={setPreviewExam}
        onCreateCourse={handleCreateCourse}
      />

      {/* Question Bank Header & Filters */}
      <div className="soft-card p-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h2 className="text-sm font-bold font-display text-[var(--ink)] pl-1">
            Question Bank ({filteredQuestions.length})
          </h2>
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Search prompts or tags..."
              aria-label="Search question bank"
              className="field-input pl-8 pr-3 py-1.5 text-xs w-56"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by course"
            value={selectedCourseId}
            onChange={(e) => setSelectedCourseId(e.target.value)}
            className="field-input py-1.5 text-xs w-auto min-w-[140px]"
          >
            <option value="all">All Courses</option>
            {data.courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.title}
              </option>
            ))}
          </select>
          {allTags.length > 0 && (
            <select
              aria-label="Filter by tag"
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              className="field-input py-1.5 text-xs w-auto min-w-[120px]"
            >
              <option value="all">All Tags</option>
              {allTags.map((t) => (
                <option key={t} value={t}>
                  #{t}
                </option>
              ))}
            </select>
          )}
          <Tabs
            value={typeFilter}
            onChange={(val) => setTypeFilter(val as 'all' | 'mcq' | 'essay' | 'data')}
            items={[
              { id: 'all', label: 'All' },
              { id: 'mcq', label: 'MCQ' },
              { id: 'essay', label: 'Essay' },
              { id: 'data', label: 'Data' },
            ]}
          />
        </div>
      </div>

      <div className="space-y-3">
        {filteredQuestions.length === 0 ? (
          <EmptyState
            title="No matching questions"
            description="Add an MCQ, essay rubric, or CSV data prompt, or clear your active filters."
            action={
              data.courses.length > 0 ? (
                <Button size="sm" onClick={() => setQuestionModal(true)}>
                  Add Question
                </Button>
              ) : undefined
            }
          />
        ) : (
          filteredQuestions.map((q) => {
            const course = data.courses.find((c) => c.id === q.courseId);
            return (
              <div
                key={q.id}
                className="soft-card p-5 space-y-2.5 hover:border-[var(--brand)]/35 transition-colors"
              >
                <div className="flex items-start justify-between gap-4">
                  <p className="text-[11px] font-mono text-[var(--muted)] tabular-nums">
                    <span className="font-semibold text-[var(--brand)]">
                      {course?.code || 'COURSE'}
                    </span>{' '}
                    · {q.type.toUpperCase()} · {q.difficulty} · {q.points} pts
                    {q.csvFilename ? ` · CSV: ${q.csvFilename}` : ''}
                    {q.imageUrl ? ' · Diagram attached' : ''}
                  </p>
                  <button
                    type="button"
                    onClick={() => setDeleteQuestionTarget(q)}
                    className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[#E11D48] hover:bg-[#F43F5E]/10 transition-colors cursor-pointer"
                    title="Delete question"
                    aria-label="Delete question"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-sm font-medium text-[var(--ink)] leading-relaxed">{q.prompt}</p>
                {q.tags && q.tags.length > 0 && (
                  <p className="text-[11px] font-mono text-[var(--brand)]">
                    {q.tags.map((t) => `#${t}`).join('  ')}
                  </p>
                )}
                {q.rubric.length > 0 && (
                  <p className="text-[11px] text-[var(--muted)]">
                    Rubric: {q.rubric.map((r) => `${r.name} (${r.maxPoints} pts)`).join(' · ')}
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>

      <ExamPublisherModal
        open={examModal}
        courses={data.courses}
        defaultDurationMinutes={userSettings?.rolePreferences?.defaultExamDurationMinutes ?? 60}
        busy={busy}
        onClose={() => setExamModal(false)}
        onPublish={handlePublishExam}
      />

      <QuestionEditorModal
        open={questionModal}
        courses={data.courses}
        exams={data.exams}
        busy={busy}
        onClose={() => setQuestionModal(false)}
        onNotify={(message) => pushToast({ title: 'CSV Loaded', message, severity: 'info' })}
        onSave={handleSaveQuestion}
      />

      <ExamPreviewModal
        exam={previewExam}
        questions={data.questions}
        onClose={() => setPreviewExam(null)}
      />

      <ConfirmModal
        open={Boolean(deleteQuestionTarget)}
        title="Delete Question?"
        description="Remove this question permanently from the question bank? Existing submissions are unaffected."
        confirmLabel="Delete Question"
        danger
        busy={busy}
        onCancel={() => setDeleteQuestionTarget(null)}
        onConfirm={() => void handleDeleteQuestion()}
      />
    </div>
  );
}
