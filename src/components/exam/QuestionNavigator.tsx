import { AnswerBubble } from '../ui';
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
        <p className="text-xs font-bold font-display text-[var(--ink)]">Answer sheet</p>
        <p className="text-[11px] font-mono text-[var(--muted)] mt-0.5 tabular-nums">
          {answeredCount} of {questions.length} filled · {flaggedIds.length} flagged
        </p>
        <div className="grid grid-cols-5 gap-1.5 mt-3.5">
          {questions.map((q, idx) => {
            const answered = (answers[q.id] || '').trim().length > 0;
            const flagged = flaggedIds.includes(q.id);
            const active = idx === currentIndex;
            const bubbleState = flagged
              ? 'flagged'
              : active
                ? 'ring'
                : answered
                  ? 'filled'
                  : 'empty';
            return (
              <button
                key={q.id}
                type="button"
                aria-label={`Question ${idx + 1}${flagged ? ', flagged' : ''}${answered ? ', answered' : ', unanswered'}`}
                aria-current={active ? 'step' : undefined}
                onClick={() => onNavigate(idx)}
                className={`min-h-[44px] sm:min-h-[40px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                  active ? 'bg-[var(--brand-soft)]' : 'hover:bg-[var(--surface-2)]'
                }`}
              >
                <AnswerBubble state={bubbleState} size="md" label={String(idx + 1)} />
              </button>
            );
          })}
        </div>
      </div>

      <div className="pt-4 border-t border-[var(--border)] grid grid-cols-2 gap-2 text-[11px] font-medium text-[var(--muted)]">
        <div className="flex items-center gap-2">
          <AnswerBubble state="filled" size="sm" />
          Answered
        </div>
        <div className="flex items-center gap-2">
          <AnswerBubble state="ring" size="sm" />
          Current
        </div>
        <div className="flex items-center gap-2">
          <AnswerBubble state="flagged" size="sm" />
          Flagged
        </div>
        <div className="flex items-center gap-2">
          <AnswerBubble state="empty" size="sm" />
          Empty
        </div>
      </div>
    </div>
  );
}

