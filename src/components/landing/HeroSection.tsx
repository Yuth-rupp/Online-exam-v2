import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Eye, ShieldCheck, Wifi } from 'lucide-react';
import { ProgressRing } from '../ui';

interface HeroSectionProps {
  needsSetup: boolean;
}

const PREVIEW_OPTIONS = [
  { key: 'A', label: 'O(log n) — Binary heap lookup' },
  { key: 'B', label: 'O(n log n) — Divide & conquer merge sort' },
  { key: 'C', label: 'O(n²) — Nested pairwise scan' },
] as const;

const PREVIEW_STUDENTS = [
  { name: 'Maya Lin', progress: '14 / 20', trust: 98, status: 'Live' as const },
  { name: 'Devon Park', progress: '12 / 20', trust: 94, status: 'Live' as const },
  { name: 'Priya Nair', progress: '18 / 20', trust: 81, status: 'Flagged' as const },
];

export function HeroSection({ needsSetup }: HeroSectionProps) {
  const [previewMode, setPreviewMode] = useState<'student' | 'proctor'>('student');
  const [selectedOption, setSelectedOption] = useState<'A' | 'B' | 'C'>('B');
  const [secondsLeft, setSecondsLeft] = useState(42 * 60 + 18);

  useEffect(() => {
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 1 ? prev - 1 : 42 * 60 + 18));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="space-y-6">
      <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[var(--border)] bg-[var(--surface)]/90 text-xs font-semibold text-[var(--ink)] shadow-2xs">
        <span className="relative flex h-2 w-2" aria-hidden="true">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#C8F560] opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-[#C8F560] ring-1 ring-[#0F172A]/25" />
        </span>
        <span>{needsSetup ? 'First-Time Campus Setup' : 'Online Exams · Zero Chaos'}</span>
      </div>

      <div className="space-y-3">
        <h1
          className="text-4xl sm:text-[2.95rem] lg:text-[3.35rem] font-extrabold font-display tracking-tight leading-[1.04] text-[var(--ink)]"
          style={{ textWrap: 'balance' }}
        >
          {needsSetup ? (
            <>
              Launch your campus{' '}
              <span className="text-[var(--brand)]">in minutes.</span>
            </>
          ) : (
            <>
              Fair exams.{' '}
              <span className="text-[var(--brand)]">Zero stress.</span>
            </>
          )}
        </h1>

        <p className="text-[15px] sm:text-base text-[var(--muted)] leading-relaxed max-w-xl">
          {needsSetup
            ? 'Create your primary administrator account to host timed exams, monitor live rooms, and release clear rubric-backed grades.'
            : 'Take distraction-free exams that auto-save even offline, monitor rooms in real time, and grade essays faster with rubric support.'}
        </p>
      </div>

      {/* Interactive Live Mini-Product Preview Card */}
      <div className="relative pt-2 pb-4 sm:pb-5">
        <div className="bento-card overflow-hidden shadow-[var(--elevated-shadow)]">
          {/* Preview Top Bar */}
          <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--surface-2)]/65 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="inline-flex p-0.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setPreviewMode('student')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                    previewMode === 'student'
                      ? 'bg-[var(--brand)] text-white'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Student View
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('proctor')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                    previewMode === 'proctor'
                      ? 'bg-[var(--brand)] text-white'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Proctor View
                </button>
              </div>
              <span className="hidden sm:inline text-[11px] text-[var(--muted)] font-medium">
                CS-204 Algorithms Midterm
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0F172A] text-[#F8FAFC] font-mono text-xs font-bold tabular-nums">
                <Clock className="w-3 h-3 text-[#C8F560]" aria-hidden="true" />
                {mins}:{secs}
              </span>
            </div>
          </div>

          {/* Preview Body */}
          {previewMode === 'student' ? (
            <div className="p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono font-semibold text-[var(--brand)] uppercase tracking-wider">
                  Question 04 of 20 · 5 pts
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#C8F560] text-[#0F172A] text-[10px] font-bold">
                  <Wifi className="w-3 h-3" aria-hidden="true" />
                  Synced
                </span>
              </div>

              <p className="text-sm font-semibold text-[var(--ink)] leading-snug">
                Which time complexity describes worst-case performance of Merge Sort on an array of size n?
              </p>

              <div className="space-y-2">
                {PREVIEW_OPTIONS.map((opt) => {
                  const selected = selectedOption === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setSelectedOption(opt.key)}
                      className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs font-medium flex items-center gap-3 transition-all duration-150 cursor-pointer ${
                        selected
                          ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--ink)]'
                          : 'border-[var(--border)] bg-[var(--surface-2)]/50 text-[var(--muted)] hover:text-[var(--ink)] hover:border-[var(--brand-border)]'
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-lg font-mono text-[11px] font-bold flex items-center justify-center shrink-0 ${
                          selected
                            ? 'bg-[var(--brand)] text-white'
                            : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--muted)]'
                        }`}
                      >
                        {opt.key}
                      </span>
                      <span className="flex-1 truncate">{opt.label}</span>
                      {selected && <CheckCircle2 className="w-4 h-4 text-[var(--brand)] shrink-0" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Eye className="w-4 h-4 text-[var(--brand)]" aria-hidden="true" />
                  <span className="text-xs font-semibold text-[var(--ink)]">Live Room Pulse</span>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#C8F560] text-[#0F172A] text-[10px] font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0F172A]" />
                  24 Active
                </span>
              </div>

              <div className="space-y-2">
                {PREVIEW_STUDENTS.map((stu) => (
                  <div
                    key={stu.name}
                    className="px-3.5 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/45 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--ink)] truncate">{stu.name}</p>
                      <p className="text-[11px] text-[var(--muted)] font-mono tabular-nums">
                        Answered {stu.progress}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <ProgressRing
                        value={stu.trust}
                        size={34}
                        stroke={3.5}
                        tone={stu.trust >= 90 ? 'emerald' : 'amber'}
                        label={`${stu.name} trust score`}
                      />
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          stu.status === 'Live'
                            ? 'bg-[#10B981]/15 text-[#059669] dark:text-[#34D399]'
                            : 'bg-[#F59E0B]/15 text-[#B45309] dark:text-[#FBBF24]'
                        }`}
                      >
                        {stu.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Two Subtle Floating Status Chips */}
        <div className="mt-3 sm:mt-0 sm:absolute sm:-bottom-1 sm:left-4 flex flex-wrap items-center gap-2">
          <div className="animate-float-slow inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-sm text-[11px] font-semibold text-[var(--ink)]">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" aria-hidden="true" />
            <span>Auto-Saved · Offline Ready</span>
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[var(--brand-border)] bg-[var(--surface)] shadow-sm text-[11px] font-semibold text-[var(--ink)]">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--brand)]" aria-hidden="true" />
            <span className="font-mono tabular-nums">Trust Score 98%</span>
          </div>
        </div>
      </div>
    </div>
  );
}
