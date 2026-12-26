import { useState } from 'react';
import { ChevronLeft, ChevronRight, Flag } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { AnswerBubble } from '../ui';
import { SetupWizardForm } from './SetupWizardForm';
import type { AppDataPayload } from '../../types';

interface HeroSectionProps {
  needsSetup: boolean;
  demoModeEnabled: boolean;
  onGetStarted: () => void;
  onSignIn: () => void;
  onTryDemo: () => void;
}

const SAMPLE_QUESTIONS = [
  {
    id: 'q1',
    prompt: 'What is the worst-case time complexity of Merge Sort?',
    options: [
      { key: 'A', label: 'O(log n) — Binary search' },
      { key: 'B', label: 'O(n log n) — Divide and conquer' },
      { key: 'C', label: 'O(n²) — Nested loop scan' },
    ],
  },
  {
    id: 'q2',
    prompt: 'Which HTTP status code means a request exceeded its rate limit?',
    options: [
      { key: 'A', label: '403 — Forbidden' },
      { key: 'B', label: '409 — Conflict' },
      { key: 'C', label: '429 — Too Many Requests' },
    ],
  },
  {
    id: 'q3',
    prompt: 'Why should exam timers be checked on the server instead of only the browser?',
    options: [
      { key: 'A', label: 'To prevent clock edits and auto-submit expired attempts' },
      { key: 'B', label: 'To make page fonts load faster' },
      { key: 'C', label: 'To store images inside browser cookies' },
    ],
  },
] as const;

export function HeroSection({
  needsSetup,
  demoModeEnabled,
  onGetStarted,
  onSignIn,
  onTryDemo,
}: HeroSectionProps) {
  const { applyAuthPayload, pushToast } = useApp();
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({ q1: 'B' });
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [setupError, setSetupError] = useState('');

  const current = SAMPLE_QUESTIONS[index];
  const answeredCount = Object.keys(answers).length;
  const isFlagged = Boolean(flagged[current.id]);

  const handleSetupComplete = (res: AppDataPayload & { token: string }) => {
    applyAuthPayload(res);
    pushToast({
      title: 'Workspace Ready',
      message: `Admin account created (${res.user.institutionalId}).`,
      severity: 'success',
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-center">
      {/* Left Column: Clean & Direct */}
      <div className="lg:col-span-6 space-y-6">
        <h1 className="text-4xl sm:text-5xl lg:text-[56px] font-extrabold font-display leading-[1.06] tracking-tight text-[var(--ink)] text-balance">
          {needsSetup ? (
            <>
              Set up your campus,{' '}
              <span className="text-[var(--brand)]">in minutes.</span>
            </>
          ) : (
            <>
              Online exams,{' '}
              <span className="text-[var(--brand)]">made calm.</span>
            </>
          )}
        </h1>

        <p className="text-base sm:text-lg text-[var(--muted)] leading-relaxed max-w-md">
          {needsSetup
            ? 'Create your administrator account to host timed exams, monitor live rooms, and release rubric-backed grades.'
            : 'One focused exam sheet for students, live proctoring for teachers, and fast grading for your department.'}
        </p>

        {!needsSetup && (
          <div className="space-y-4 pt-1">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onGetStarted}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl px-6 py-3 bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                Get Started
              </button>
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl px-6 py-3 border border-[var(--border-strong)] bg-[var(--surface)] hover:bg-[var(--surface-2)] text-[var(--ink)] text-sm font-semibold transition-colors cursor-pointer"
              >
                Sign In
              </button>
            </div>

            {demoModeEnabled && (
              <div>
                <button
                  type="button"
                  onClick={onTryDemo}
                  className="min-h-[44px] sm:min-h-0 text-sm font-semibold text-[var(--muted)] hover:text-[var(--brand)] transition-colors cursor-pointer"
                >
                  Open demo access →
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Column: Interactive Flat Answer-Sheet Preview (or Setup Wizard on first run) */}
      <div className="lg:col-span-6 w-full">
        {needsSetup ? (
          <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] overflow-hidden">
            <SetupWizardForm
              error={setupError}
              onError={setSetupError}
              onComplete={handleSetupComplete}
            />
          </div>
        ) : (
          <div
            aria-label="Interactive sample answer sheet"
            className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] overflow-hidden"
          >
            {/* Header Bar */}
            <div className="px-5 py-3.5 border-b border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold font-display text-[var(--ink)] truncate">
                  Sample Answer Sheet
                </p>
                <p className="text-[11px] text-[var(--muted)]">
                  Interactive preview · Try filling a bubble
                </p>
              </div>
              <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[var(--lime)] text-[#17132B] font-mono text-xs font-bold tabular-nums shrink-0 border border-[#17132B]/15">
                {answeredCount}/{SAMPLE_QUESTIONS.length} filled
              </span>
            </div>

            {/* Question Body */}
            <div className="p-5 sm:p-6 space-y-5">
              {/* Bubble Navigator Row */}
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2" role="group" aria-label="Sample questions">
                  {SAMPLE_QUESTIONS.map((q, i) => {
                    const isCurrent = i === index;
                    const isAnswered = Boolean(answers[q.id]);
                    const isQFlagged = Boolean(flagged[q.id]);
                    const state = isQFlagged ? 'flagged' : isCurrent ? 'ring' : isAnswered ? 'filled' : 'empty';
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => setIndex(i)}
                        aria-current={isCurrent ? 'step' : undefined}
                        aria-label={`Question ${i + 1}${isQFlagged ? ', flagged' : isAnswered ? ', answered' : ', unanswered'}`}
                        className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center rounded-full cursor-pointer"
                      >
                        <AnswerBubble state={state} size="md" label={String(i + 1)} />
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setFlagged((prev) => ({ ...prev, [current.id]: !prev[current.id] }))}
                  aria-pressed={isFlagged}
                  className={`inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                    isFlagged
                      ? 'border-[var(--coral-border)] bg-[var(--coral-soft)] text-[var(--coral-ink)]'
                      : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)]'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                  {isFlagged ? 'Flagged' : 'Flag'}
                </button>
              </div>

              <p className="text-base font-bold font-display text-[var(--ink)] leading-snug">
                {current.prompt}
              </p>

              <div className="space-y-2.5">
                {current.options.map((opt) => {
                  const isSelected = answers[current.id] === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setAnswers((prev) => ({ ...prev, [current.id]: opt.key }))}
                      className={`w-full text-left px-4 py-3 min-h-[48px] rounded-xl border text-sm flex items-center gap-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--ink)]'
                          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-2)]'
                      }`}
                    >
                      <AnswerBubble
                        state={isSelected ? 'filled' : 'empty'}
                        size="md"
                        label={opt.key}
                      />
                      <span className="flex-1 font-medium">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Footer Navigation */}
            <div className="px-5 py-3 border-t border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={index === 0}
                onClick={() => setIndex((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[36px] px-2.5 rounded-xl text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                Previous
              </button>
              <span className="text-xs font-mono text-[var(--muted)] tabular-nums">
                {index + 1} / {SAMPLE_QUESTIONS.length}
              </span>
              <button
                type="button"
                disabled={index === SAMPLE_QUESTIONS.length - 1}
                onClick={() => setIndex((i) => Math.min(SAMPLE_QUESTIONS.length - 1, i + 1))}
                className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-[36px] px-2.5 rounded-xl text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
              >
                Next
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

