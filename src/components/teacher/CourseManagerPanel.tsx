import React, { useState } from 'react';
import { Eye } from 'lucide-react';
import type { Course, Department, Exam, Question } from '../../types';
import { EmptyState, StatusText } from '../StateCards';
import { Badge, Button, Modal } from '../ui';

interface CourseManagerPanelProps {
  courses: Course[];
  exams: Exam[];
  questions: Question[];
  departments: Department[];
  courseModalOpen: boolean;
  busy: boolean;
  onOpenCourseModal: () => void;
  onCloseCourseModal: () => void;
  onOpenExamModal: () => void;
  onPreviewExam: (exam: Exam) => void;
  onCreateCourse: (payload: { code: string; title: string; departmentId?: string; term: string }) => Promise<void>;
}

export function CourseManagerPanel({
  courses,
  exams,
  questions,
  departments,
  courseModalOpen,
  busy,
  onOpenCourseModal,
  onCloseCourseModal,
  onOpenExamModal,
  onPreviewExam,
  onCreateCourse,
}: CourseManagerPanelProps) {
  const [cCode, setCCode] = useState('');
  const [cTitle, setCTitle] = useState('');
  const [cDeptId, setCDeptId] = useState('');
  const [cTerm, setCTerm] = useState('Fall 2026');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onCreateCourse({ code: cCode, title: cTitle, departmentId: cDeptId || undefined, term: cTerm });
    setCCode('');
    setCTitle('');
    setCDeptId('');
  };

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="soft-card p-5 space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
            Courses ({courses.length})
          </h2>
          {courses.length === 0 ? (
            <EmptyState
              title="No courses yet"
              description="Create your first course to start authoring exams and questions."
              action={
                <Button size="sm" onClick={onOpenCourseModal}>
                  Create Course
                </Button>
              }
            />
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {courses.map((c) => (
                <div key={c.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <span className="font-mono font-semibold text-[var(--brand)]">{c.code}</span>
                    <span className="text-[var(--ink)] font-semibold ml-2">{c.title}</span>
                  </div>
                  <span className="text-[var(--muted)] font-mono tabular-nums whitespace-nowrap">
                    {c.enrolledCount} students
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="soft-card p-5 space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
            Exams ({exams.length})
          </h2>
          {exams.length === 0 ? (
            <EmptyState
              title="No exams published yet"
              description="Once you have a course, publish a live exam with an access code."
              action={
                courses.length > 0 ? (
                  <Button size="sm" onClick={onOpenExamModal}>
                    Publish Exam
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {exams.map((ex) => (
                <div key={ex.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--ink)] truncate">{ex.title}</p>
                    <p className="text-[11px] font-mono text-[var(--muted)] tabular-nums mt-0.5">
                      Code {ex.accessCode} · {ex.durationMinutes} min ·{' '}
                      {questions.filter((q) => q.examId === ex.id).length} items
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {ex.status === 'live' ? (
                      <Badge variant="lime" dot>Live</Badge>
                    ) : (
                      <StatusText tone={ex.status === 'scheduled' ? 'amber' : 'slate'}>
                        {ex.status.toUpperCase()}
                      </StatusText>
                    )}
                    <button
                      type="button"
                      onClick={() => onPreviewExam(ex)}
                      className="text-[var(--brand)] font-semibold flex items-center gap-1 hover:underline cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      Preview
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <Modal open={courseModalOpen} onClose={onCloseCourseModal} title="Create Course" size="sm">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--ink)] mb-1">Course Code</label>
              <input
                required
                placeholder="CS-402"
                value={cCode}
                onChange={(e) => setCCode(e.target.value)}
                className="field-input text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--ink)] mb-1">Term</label>
              <input
                required
                placeholder="Fall 2026"
                value={cTerm}
                onChange={(e) => setCTerm(e.target.value)}
                className="field-input text-xs"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--ink)] mb-1">Course Title</label>
            <input
              required
              placeholder="Distributed Systems"
              value={cTitle}
              onChange={(e) => setCTitle(e.target.value)}
              className="field-input text-xs"
            />
          </div>
          {departments.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-[var(--ink)] mb-1">
                Department (optional)
              </label>
              <select
                value={cDeptId}
                onChange={(e) => setCDeptId(e.target.value)}
                className="field-input text-xs"
              >
                <option value="">No department</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" size="sm" onClick={onCloseCourseModal}>
              Cancel
            </Button>
            <Button type="submit" size="sm" loading={busy}>
              Create Course
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
