import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { SetupWizardForm } from './SetupWizardForm';
import type { AppDataPayload } from '../../types';

interface HeroSectionProps {
  needsSetup: boolean;
  demoModeEnabled: boolean;
  onGetStarted: () => void;
  onSignIn: () => void;
  onTryDemo: () => void;
}

const OPTIONS = [
  { key: 'A', label: 'O(log n) — Binary search' },
  { key: 'B', label: 'O(n log n) — Divide & conquer' },
  { key: 'C', label: 'O(n²) — Nested loop scan' },
] as const;

export function HeroSection({
  needsSetup,
  demoModeEnabled,
  onGetStarted,
  onSignIn,
  onTryDemo,
}: HeroSectionProps) {
  const { applyAuthPayload, pushToast } = useApp();
  const [selected, setSelected] = useState<'A' | 'B' | 'C'>('B');
  const [secondsLeft, setSecondsLeft] = useState(36 * 60 + 50);
  const [setupError, setSetupError] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 1 ? prev - 1 : 36 * 60 + 50));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  const handleSetupComplete = (res: AppDataPayload & { token: string }) => {
    applyAuthPayload(res);
    pushToast({
      title: 'Workspace Ready',
      message: `Admin account created (${res.user.institutionalId}).`,
      severity: 'success',
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-center">
      {/* Left Column: Clean & Direct */}
      <div className="lg:col-span-6 space-y-6">
        <h1 className="text-4xl sm:text-5xl lg:text-[56px] font-extrabold font-display leading-[1.06] tracking-tight text-[var(--ink)]">
          {needsSetup ? (
            <>
              Set up your campus,
              <br />
              <span className="text-[var(--brand)]">in minutes.</span>
            </>
          ) : (
            <>
              Online exams,
              <br />
              <span className="text-[var(--brand)]">made calm.</span>
            </>
          )}
        </h1>

        <p className="text-base sm:text-lg text-[var(--muted)] leading-relaxed max-w-md">
          {needsSetup
            ? 'Create your administrator account to host timed exams, monitor live rooms, and release rubric-backed grades.'
            : 'Distraction-free exam rooms for students, live proctoring for teachers, and fast rubric grading—all in one place.'}
        </p>

        {!needsSetup && (
          <div className="space-y-4 pt-1">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onGetStarted}
                className="inline-flex items-center justify-center rounded-xl px-6 py-3 bg-[var(--brand)] hover:bg-[var(--brand-hover)] text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                Get Started
              </button>
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center justify-center rounded-xl px-6 py-3 border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-2)] text-[var(--ink)] text-sm font-semibold transition-colors cursor-pointer"
              >
                Sign In
              </button>
            </div>

            {demoModeEnabled && (
              <div>
                <button
                  type="button"
                  onClick={onTryDemo}
                  className="text-sm font-medium text-[var(--muted)] hover:text-[var(--brand)] transition-colors cursor-pointer"
                >
                  Try interactive demo →
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Column: ONE Clean Exam Window Card (or Setup Wizard on first run) */}
      <div className="lg:col-span-6 w-full">
        {needsSetup ? (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[0_20px_50px_-20px_rgba(15,23,42,0.12)] dark:shadow-[0_20px_50px_-20px_rgba(0,0,0,0.5)] overflow-hidden">
            <SetupWizardForm
              error={setupError}
              onError={setSetupError}
              onComplete={handleSetupComplete}
            />
          </div>
        ) : (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[0_20px_50px_-20px_rgba(15,23,42,0.12)] dark:shadow-[0_24px_60px_-20px_rgba(0,0,0,0.55)] overflow-hidden">
            {/* Clean Slim Top Bar */}
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-[var(--ink)] truncate">
                CS-204 Algorithms Midterm
              </span>
              <span className="inline-flex items-center gap-2 font-mono text-xs font-semibold tabular-nums text-[var(--ink)] shrink-0">
                <span className="w-2 h-2 rounded-full bg-[#C8F560] ring-1 ring-[#0F172A]/15" aria-hidden="true" />
                {mins}:{secs}
              </span>
            </div>

            {/* Spacious Inner Question Area */}
            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--muted)] font-medium">Question 4 of 20</span>
                <span className="text-[#059669] dark:text-[#34D399] font-medium">Saved</span>
              </div>

              <p className="text-base font-semibold text-[var(--ink)] leading-snug">
                What is the worst-case time complexity of Merge Sort?
              </p>

              <div className="space-y-2.5">
                {OPTIONS.map((opt) => {
                  const isSelected = selected === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setSelected(opt.key)}
                      className={`w-full text-left px-4 py-3 rounded-xl border text-sm flex items-center gap-3 transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--ink)]'
                          : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)]/60'
                      }`}
                    >
                      <span
                        className={`font-mono text-xs font-bold shrink-0 ${
                          isSelected ? 'text-[var(--brand)]' : 'text-[var(--muted)]'
                        }`}
                      >
                        {opt.key}.
                      </span>
                      <span className="flex-1 font-medium">{opt.label}</span>
                      {isSelected && (
                        <Check className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Thin Progress Bar */}
            <div className="h-1 w-full bg-[var(--surface-2)]" aria-hidden="true">
              <div className="h-full w-[65%] bg-[var(--brand)]" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
