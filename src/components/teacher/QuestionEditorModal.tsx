import React, { useMemo, useState } from 'react';
import { Upload, X } from 'lucide-react';
import type { Course, Exam, RubricCriterion } from '../../types';
import { CsvPreviewTable } from '../CsvPreviewTable';
import { Button, Modal } from '../ui';

interface QuestionEditorModalProps {
  open: boolean;
  courses: Course[];
  exams: Exam[];
  busy: boolean;
  onClose: () => void;
  onNotify: (msg: string) => void;
  onSave: (payload: {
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
  }) => Promise<void>;
}

function summarizeCsv(raw: string): { rows: number; cols: number } {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { rows: 0, cols: 0 };
  const cols = lines[0].split(',').length;
  return { rows: Math.max(0, lines.length - 1), cols };
}

export function QuestionEditorModal({
  open,
  courses,
  exams,
  busy,
  onClose,
  onNotify,
  onSave,
}: QuestionEditorModalProps) {
  const [qCourseId, setQCourseId] = useState('');
  const [qExamId, setQExamId] = useState('');
  const [qType, setQType] = useState<'mcq' | 'essay' | 'data'>('mcq');
  const [qDifficulty, setQDifficulty] = useState<'Easy' | 'Medium' | 'Hard'>('Medium');
  const [qPrompt, setQPrompt] = useState('');
  const [qPoints, setQPoints] = useState(10);
  const [qOptions, setQOptions] = useState<string[]>(['Option A', 'Option B', 'Option C', 'Option D']);
  const [qCorrect, setQCorrect] = useState('Option A');
  const [qRubric, setQRubric] = useState<RubricCriterion[]>([
    { id: 'rc-1', name: 'Conceptual Accuracy', weightPercent: 50, maxPoints: 10, description: 'Sound theoretical foundations.' },
    { id: 'rc-2', name: 'Analytical Depth & Clarity', weightPercent: 50, maxPoints: 10, description: 'Evidence-backed reasoning.' },
  ]);
  const [qCsvData, setQCsvData] = useState('');
  const [qCsvFilename, setQCsvFilename] = useState('');
  const [qImageUrl, setQImageUrl] = useState('');
  const [qImageCaption, setQImageCaption] = useState('');
  const [qTags, setQTags] = useState('');

  const rubricSum = useMemo(
    () => qRubric.reduce((sum, r) => sum + Number(r.maxPoints || 0), 0),
    [qRubric]
  );

  const handleCsvUpload = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '').trim();
      const summary = summarizeCsv(content);
      setQCsvData(content);
      setQCsvFilename(file.name);
      onNotify(`Attached ${file.name} (${summary.rows} rows, ${summary.cols} columns).`);
    };
    reader.readAsText(file);
  };

  const handleImageUpload = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setQImageUrl(String(reader.result || ''));
      setQImageCaption(file.name);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const totalPts = qType === 'mcq' ? qPoints : Math.max(1, rubricSum);
    await onSave({
      courseId: qCourseId || courses[0]?.id || '',
      examId: qExamId || null,
      type: qType,
      difficulty: qDifficulty,
      points: totalPts,
      prompt: qPrompt,
      options: qType === 'mcq' ? qOptions.filter((o) => o.trim()) : [],
      correctAnswer: qType === 'mcq' ? qCorrect : '',
      rubric:
        qType === 'mcq'
          ? []
          : qRubric.map((r) => ({
              ...r,
              weightPercent: rubricSum > 0 ? Math.round((Number(r.maxPoints || 0) / rubricSum) * 100) : 0,
            })),
      csvData: qCsvData || undefined,
      csvFilename: qCsvFilename || undefined,
      imageUrl: qImageUrl || undefined,
      imageCaption: qImageCaption || undefined,
      tags: qTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    });
    setQPrompt('');
    setQCsvData('');
    setQCsvFilename('');
    setQImageUrl('');
    setQImageCaption('');
    setQTags('');
  };

  return (
    <Modal open={open} onClose={onClose} title="Add Question to Bank" size="lg">
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <select
            value={qCourseId || courses[0]?.id || ''}
            onChange={(e) => setQCourseId(e.target.value)}
            className="field-input text-xs"
          >
            {courses.length === 0 ? <option value="">No courses</option> : null}
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code}
              </option>
            ))}
          </select>
          <select
            value={qExamId}
            onChange={(e) => setQExamId(e.target.value)}
            className="field-input text-xs"
          >
            <option value="">Bank only</option>
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.accessCode}
              </option>
            ))}
          </select>
          <select
            value={qType}
            onChange={(e) => setQType(e.target.value as 'mcq' | 'essay' | 'data')}
            className="field-input text-xs"
          >
            <option value="mcq">Multiple Choice</option>
            <option value="essay">Essay (Rubric)</option>
            <option value="data">Data / CSV</option>
          </select>
          <select
            value={qDifficulty}
            onChange={(e) => setQDifficulty(e.target.value as 'Easy' | 'Medium' | 'Hard')}
            className="field-input text-xs"
          >
            <option>Easy</option>
            <option>Medium</option>
            <option>Hard</option>
          </select>
        </div>

        <textarea
          required
          rows={3}
          value={qPrompt}
          onChange={(e) => setQPrompt(e.target.value)}
          placeholder="Enter the question prompt..."
          className="field-input text-xs"
        />

        <div>
          <label htmlFor="question-tags-input" className="block text-[11px] font-semibold text-[var(--muted)] mb-1">
            Tags (comma-separated)
          </label>
          <input
            id="question-tags-input"
            value={qTags}
            onChange={(e) => setQTags(e.target.value)}
            placeholder="e.g. algorithms, midterm, systems"
            className="field-input text-xs"
          />
        </div>

        {qType === 'mcq' ? (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--ink)]">Options &amp; Answer Key</span>
              <input
                type="number"
                min={1}
                value={qPoints}
                onChange={(e) => setQPoints(Number(e.target.value))}
                className="field-input w-20 py-1.5 font-mono tabular-nums text-xs"
              />
            </div>
            {qOptions.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2.5">
                <input
                  type="radio"
                  checked={qCorrect === opt}
                  onChange={() => setQCorrect(opt)}
                  className="accent-[var(--brand)] w-4 h-4"
                />
                <input
                  value={opt}
                  onChange={(e) => {
                    const next = [...qOptions];
                    next[idx] = e.target.value;
                    if (qCorrect === opt) setQCorrect(e.target.value);
                    setQOptions(next);
                  }}
                  className="field-input flex-1 text-xs"
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-3 border border-[var(--border)] rounded-2xl p-4 bg-[var(--surface-2)]/40">
            <div className="flex items-center justify-between gap-2">
              <p className="font-bold text-[var(--ink)]">
                Rubric Criteria (Total:{' '}
                <span className="font-mono text-[var(--brand)] tabular-nums">{rubricSum} pts</span>)
              </p>
              <button
                type="button"
                onClick={() =>
                  setQRubric((prev) => [
                    ...prev,
                    { id: `rc-${Date.now()}`, name: 'Criterion', weightPercent: 25, maxPoints: 5, description: '' },
                  ])
                }
                className="text-[var(--brand)] font-semibold hover:underline cursor-pointer"
              >
                + Add Criterion
              </button>
            </div>
            {qRubric.map((r, idx) => (
              <div key={r.id} className="grid grid-cols-12 gap-2 items-center">
                <input
                  value={r.name}
                  onChange={(e) =>
                    setQRubric((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                  }
                  placeholder="Criterion name"
                  className="col-span-5 field-input text-xs"
                />
                <input
                  type="number"
                  min={1}
                  value={r.maxPoints}
                  onChange={(e) =>
                    setQRubric((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, maxPoints: Number(e.target.value) } : x))
                    )
                  }
                  className="col-span-2 field-input font-mono tabular-nums text-xs"
                />
                <input
                  value={r.description}
                  onChange={(e) =>
                    setQRubric((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x))
                    )
                  }
                  placeholder="Expectation"
                  className="col-span-4 field-input text-xs"
                />
                <button
                  type="button"
                  aria-label="Remove criterion"
                  onClick={() => setQRubric((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 text-[var(--muted)] hover:text-[#E11D48] cursor-pointer flex justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--border)]">
          <label className="flex items-center gap-2 p-3 min-h-[44px] rounded-xl border border-dashed border-[var(--border)] cursor-pointer hover:border-[var(--brand)]/50 transition-colors text-[var(--ink)]">
            <Upload className="w-4 h-4 text-[var(--muted)] shrink-0" />
            <span className="truncate">{qCsvFilename || 'Attach .CSV dataset'}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => handleCsvUpload(e.target.files?.[0])}
            />
          </label>
          <label className="flex items-center gap-2 p-3 min-h-[44px] rounded-xl border border-dashed border-[var(--border)] cursor-pointer hover:border-[var(--brand)]/50 transition-colors text-[var(--ink)]">
            <Upload className="w-4 h-4 text-[var(--muted)] shrink-0" />
            <span className="truncate">{qImageCaption || 'Attach diagram image'}</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleImageUpload(e.target.files?.[0])}
            />
          </label>
        </div>

        {qCsvData && <CsvPreviewTable csvData={qCsvData} filename={qCsvFilename} />}
        {qImageUrl && (
          <img
            src={qImageUrl}
            alt="Preview"
            className="max-h-40 rounded-xl border border-[var(--border)] object-contain"
          />
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" loading={busy}>
            Save Question
          </Button>
        </div>
      </form>
    </Modal>
  );
}
