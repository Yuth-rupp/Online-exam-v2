import React, { useEffect, useState } from 'react';
import type { Course } from '../../types';
import { Button, Modal } from '../ui';

interface ExamPublisherModalProps {
  open: boolean;
  courses: Course[];
  defaultDurationMinutes?: number;
  busy: boolean;
  onClose: () => void;
  onPublish: (payload: {
    title: string;
    courseId: string;
    accessCode: string;
    durationMinutes: number;
    passingPercent: number;
    description: string;
  }) => Promise<void>;
}

export function ExamPublisherModal({
  open,
  courses,
  defaultDurationMinutes = 60,
  busy,
  onClose,
  onPublish,
}: ExamPublisherModalProps) {
  const [title, setTitle] = useState('');
  const [courseId, setCourseId] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(defaultDurationMinutes);
  const [passingPercent, setPassingPercent] = useState(65);
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (open) {
      setDurationMinutes(defaultDurationMinutes);
    }
  }, [open, defaultDurationMinutes]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onPublish({
      title,
      courseId: courseId || courses[0]?.id || '',
      accessCode,
      durationMinutes,
      passingPercent,
      description,
    });
    setTitle('');
    setAccessCode('');
    setDescription('');
  };

  return (
    <Modal open={open} onClose={onClose} title="Publish Live Exam" size="sm">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-[var(--ink)] mb-1">Exam Title</label>
          <input
            required
            placeholder="Midterm Assessment"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="field-input text-xs"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-[var(--ink)] mb-1">Course</label>
          <select
            value={courseId || courses[0]?.id || ''}
            onChange={(e) => setCourseId(e.target.value)}
            className="field-input text-xs"
          >
            {courses.length === 0 ? <option value="">No courses yet</option> : null}
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.title}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-[var(--muted)] mb-1">Code</label>
            <input
              placeholder="CS402-A"
              value={accessCode}
              onChange={(e) => setAccessCode(e.target.value.toUpperCase())}
              className="field-input text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[var(--muted)] mb-1">Minutes</label>
            <input
              type="number"
              min={5}
              max={300}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              className="field-input text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[var(--muted)] mb-1">Pass %</label>
            <input
              type="number"
              min={10}
              max={100}
              value={passingPercent}
              onChange={(e) => setPassingPercent(Number(e.target.value))}
              className="field-input text-xs font-mono tabular-nums"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-[var(--ink)] mb-1">Instructions</label>
          <textarea
            rows={2}
            placeholder="Guidelines for students..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="field-input text-xs"
          />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" loading={busy}>
            Publish Live
          </Button>
        </div>
      </form>
    </Modal>
  );
}
