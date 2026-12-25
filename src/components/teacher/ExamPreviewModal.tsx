import { resolveExamImage } from '../../lib/assets';
import type { Exam, Question } from '../../types';
import { CsvPreviewTable } from '../CsvPreviewTable';
import { Modal } from '../ui';

interface ExamPreviewModalProps {
  exam: Exam | null;
  questions: Question[];
  onClose: () => void;
}

export function ExamPreviewModal({ exam, questions, onClose }: ExamPreviewModalProps) {
  const items = exam ? questions.filter((q) => q.examId === exam.id) : [];

  return (
    <Modal
      open={Boolean(exam)}
      onClose={onClose}
      title={exam?.title || 'Exam Preview'}
      subtitle="Student view preview"
      size="lg"
    >
      <div className="space-y-5 text-xs">
        {items.length === 0 ? (
          <p className="text-[var(--muted)] text-center py-8">
            No questions are linked to this exam yet.
          </p>
        ) : (
          items.map((q, idx) => {
            const img = resolveExamImage(q.imageUrl);
            return (
              <div
                key={q.id}
                className="space-y-2 pb-4 border-b border-[var(--border)] last:border-0 last:pb-0"
              >
                <p className="font-mono font-semibold text-[var(--brand)] tabular-nums">
                  Q{idx + 1} · {q.type.toUpperCase()} · {q.points} pts
                </p>
                <p className="text-sm font-medium text-[var(--ink)]">{q.prompt}</p>
                {img && (
                  <img
                    src={img}
                    alt="Exam figure"
                    className="max-h-48 rounded-xl border border-[var(--border)]"
                  />
                )}
                {q.csvData && <CsvPreviewTable csvData={q.csvData} filename={q.csvFilename} />}
              </div>
            );
          })
        )}
      </div>
    </Modal>
  );
}
