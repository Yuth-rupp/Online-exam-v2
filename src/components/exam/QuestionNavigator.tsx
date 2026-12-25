import type { Question } from '../../types';

interface QuestionNavigatorProps {
  questions: Question[];
  answers: Record<string, string>;
  flaggedIds: string[];
  currentIndex: number;
  onNavigate: (idx: number) => void;
}

export function QuestionNavigator({
  questions,
  answers,
  flaggedIds,
  currentIndex,
  onNavigate,
}: QuestionNavigatorProps) {
  const answeredCount = questions.filter((q) => (answers[q.id] || '').trim().length > 0).length;

  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs font-bold font-display text-[var(--ink)]">Questions</p>
        <p className="text-[11px] font-mono text-[var(--muted)] mt-0.5 tabular-nums">
          {answeredCount} of {questions.length} answered · {flaggedIds.length} flagged
        </p>
        <div className="grid grid-cols-5 gap-2 mt-3.5">
          {questions.map((q, idx) => {
            const answered = (answers[q.id] || '').trim().length > 0;
            const flagged = flaggedIds.includes(q.id);
            const active = idx === currentIndex;
            return (
              <button
                key={q.id}
                type="button"
                aria-label={`Question ${idx + 1}${flagged ? ', flagged' : ''}${answered ? ', answered' : ', unanswered'}`}
                aria-current={active ? 'step' : undefined}
                onClick={() => onNavigate(idx)}
                className={`h-10 rounded-xl border text-xs font-mono font-bold tabular-nums transition-all cursor-pointer ${
                  active
                    ? 'ring-2 ring-[var(--brand)] ring-offset-1 ring-offset-[var(--surface)]'
                    : ''
                } ${
                  flagged
                    ? 'bg-[#F59E0B]/14 border-[#F59E0B]/45 text-[#B45309] dark:text-[#FBBF24]'
                    : answered
                      ? 'bg-[#10B981]/12 border-[#10B981]/40 text-[#047857] dark:text-[#34D399]'
                      : 'bg-[var(--surface-2)]/70 border-[var(--border)] text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>
      </div>

      <div className="pt-4 border-t border-[var(--border)] space-y-2 text-[11px] font-medium text-[var(--muted)]">
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded-md bg-[#10B981]/18 border border-[#10B981]/45" aria-hidden="true" />
          Answered
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded-md bg-[#F59E0B]/18 border border-[#F59E0B]/45" aria-hidden="true" />
          Flagged for review
        </div>
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded-md bg-[var(--surface-2)] border border-[var(--border)]" aria-hidden="true" />
          Unanswered
        </div>
      </div>
    </div>
  );
}
