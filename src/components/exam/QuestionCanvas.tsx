import { ChevronLeft, ChevronRight, Flag, Send, ZoomIn } from 'lucide-react';
import { resolveExamImage } from '../../lib/assets';
import type { Question } from '../../types';
import { CsvPreviewTable } from '../CsvPreviewTable';
import { Button } from '../ui';
import type { SaveStatus } from './ExamHeaderTimer';

interface QuestionCanvasProps {
  question: Question;
  currentIndex: number;
  totalQuestions: number;
  answer: string;
  isFlagged: boolean;
  saveStatus: SaveStatus;
  largeFont?: boolean;
  highContrast?: boolean;
  onAnswerChange: (value: string) => void;
  onToggleFlag: () => void;
  onInspectImage: (payload: { src: string; caption?: string }) => void;
  onPrev: () => void;
  onNext: () => void;
  onSubmitClick: () => void;
}

export function QuestionCanvas({
  question,
  currentIndex,
  totalQuestions,
  answer,
  isFlagged,
  saveStatus,
  largeFont = false,
  highContrast = false,
  onAnswerChange,
  onToggleFlag,
  onInspectImage,
  onPrev,
  onNext,
  onSubmitClick,
}: QuestionCanvasProps) {
  const imgSrc = resolveExamImage(question.imageUrl);
  const wordCount = answer.trim() ? answer.trim().split(/\s+/).length : 0;
  const borderClass = highContrast
    ? 'border-[#0F172A] dark:border-[#F8FAFC]'
    : 'border-[var(--border)]';

  return (
    <section
      className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 select-text"
      aria-label="Exam question"
    >
      {/* Question Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1.5">
          <p className="text-xs font-mono font-semibold text-[var(--brand)] tabular-nums">
            Question {currentIndex + 1} of {totalQuestions} · {question.type.toUpperCase()} · {question.points} pts
          </p>
          <h2
            className={`${
              largeFont ? 'text-xl sm:text-2xl' : 'text-lg sm:text-xl'
            } font-bold font-display text-[var(--ink)] leading-snug tracking-tight`}
          >
            {question.prompt}
          </h2>
        </div>

        <button
          type="button"
          aria-pressed={isFlagged}
          onClick={onToggleFlag}
          className={`px-3.5 h-10 rounded-xl border text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer self-start transition-colors ${
            isFlagged
              ? 'border-[#F59E0B]/40 bg-[#F59E0B]/12 text-[#B45309] dark:text-[#FBBF24]'
              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)]'
          }`}
        >
          <Flag className="w-3.5 h-3.5" aria-hidden="true" />
          {isFlagged ? 'Flagged' : 'Flag'}
          <kbd className="hidden sm:inline ml-0.5 text-[10px] font-mono opacity-70">F</kbd>
        </button>
      </div>

      {/* Optional Diagram */}
      {imgSrc && (
        <div className={`bg-[var(--surface)] border ${borderClass} rounded-2xl overflow-hidden`}>
          <div className="relative">
            <img
              src={imgSrc}
              alt={question.imageCaption || 'Exam diagram'}
              className="w-full max-h-80 object-contain bg-[var(--bg)]"
            />
            <button
              type="button"
              onClick={() => onInspectImage({ src: imgSrc, caption: question.imageCaption })}
              className="absolute bottom-3 right-3 px-3 h-9 rounded-xl bg-[#0F172A]/90 text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-[#0F172A] cursor-pointer transition-colors"
            >
              <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
              Inspect
            </button>
          </div>
          {question.imageCaption && (
            <p className={`px-4 py-2.5 text-[11px] text-[var(--muted)] border-t ${borderClass}`}>
              {question.imageCaption}
            </p>
          )}
        </div>
      )}

      {/* Optional CSV Data */}
      {question.csvData && (
        <CsvPreviewTable csvData={question.csvData} filename={question.csvFilename} />
      )}

      {/* MCQ Clickable Cards or Essay Editor */}
      {question.type === 'mcq' ? (
        <div role="radiogroup" aria-label="Answer options" className="space-y-3">
          {question.options.map((opt, idx) => {
            const selected = answer === opt;
            const letter = String.fromCharCode(65 + idx);
            return (
              <button
                key={opt}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onAnswerChange(opt)}
                className={`group w-full text-left p-4 min-h-[58px] rounded-2xl border transition-all duration-150 flex items-center justify-between gap-3 cursor-pointer ${
                  selected
                    ? 'border-[var(--brand)] bg-[var(--brand-soft)] shadow-[0_0_0_1px_var(--brand)]'
                    : `${borderClass} bg-[var(--surface)] hover:border-[var(--brand)]/45 hover:bg-[var(--surface-2)]/40`
                }`}
              >
                <span className="flex items-start gap-3.5 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-xl border text-xs font-mono font-bold flex items-center justify-center shrink-0 transition-colors ${
                      selected
                        ? 'border-[var(--brand)] bg-[var(--brand)] text-white dark:text-[#0B0D14]'
                        : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--muted)] group-hover:text-[var(--ink)]'
                    }`}
                  >
                    {letter}
                  </span>
                  <span
                    className={`${
                      largeFont ? 'text-base' : 'text-sm'
                    } text-[var(--ink)] font-medium leading-relaxed pt-1`}
                  >
                    {opt}
                  </span>
                </span>
                {idx < 4 && (
                  <kbd className="hidden sm:inline-flex w-6 h-6 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[10px] font-mono text-[var(--muted)] items-center justify-center shrink-0">
                    {idx + 1}
                  </kbd>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor={`response-${question.id}`}
                className="text-xs font-semibold text-[var(--ink)]"
              >
                Written Response
              </label>
              <span className="text-[11px] font-mono text-[var(--muted)] tabular-nums">
                {wordCount} words ·{' '}
                {saveStatus === 'offline'
                  ? 'Offline — queued'
                  : saveStatus === 'saving'
                    ? 'Saving...'
                    : 'Saved'}
              </span>
            </div>
            <textarea
              id={`response-${question.id}`}
              rows={8}
              value={answer}
              onChange={(e) => onAnswerChange(e.target.value)}
              placeholder="Write a clear, structured response..."
              className={`w-full p-4 text-base sm:text-sm ${
                largeFont ? 'sm:text-base' : ''
              } rounded-2xl border ${borderClass} bg-[var(--surface)] text-[var(--ink)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/20 leading-relaxed transition-colors`}
            />
          </div>

          {question.rubric.length > 0 && (
            <div className={`bg-[var(--surface)] border ${borderClass} rounded-2xl p-5 space-y-2.5`}>
              <p className="text-xs font-bold font-display text-[var(--ink)]">
                Grading Rubric
              </p>
              <div className="divide-y divide-[var(--border)]">
                {question.rubric.map((crit) => (
                  <div key={crit.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                    <div>
                      <p className="font-semibold text-[var(--ink)]">{crit.name}</p>
                      <p className="text-[var(--muted)] mt-0.5">{crit.description}</p>
                    </div>
                    <span className="font-mono font-semibold text-[var(--ink)] whitespace-nowrap tabular-nums">
                      {crit.maxPoints} pts
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Navigation Footer */}
      <div className={`pt-5 border-t ${borderClass} flex items-center justify-between gap-3`}>
        <Button
          variant="secondary"
          onClick={onPrev}
          disabled={currentIndex === 0}
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          Previous
        </Button>

        <span className="hidden sm:inline text-[11px] font-mono text-[var(--muted)]">
          {question.type === 'mcq' ? '1–4 select · ' : ''}← / → move · F flag
        </span>

        {currentIndex < totalQuestions - 1 ? (
          <Button onClick={onNext}>
            Next
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </Button>
        ) : (
          <Button onClick={onSubmitClick}>
            Review &amp; Submit
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
        )}
      </div>
    </section>
  );
}
