import { CheckCircle2, Eye, Sparkles } from 'lucide-react';

interface HeroSectionProps {
  needsSetup: boolean;
}

const FEATURES = [
  {
    icon: CheckCircle2,
    title: 'Auto-Saved Progress',
    description: 'Every answer saves automatically in the background, even if your connection flickers.',
  },
  {
    icon: Eye,
    title: 'Live Room Monitoring',
    description: 'Approve exam check-ins, track room progress, and send quick proctor nudges.',
  },
  {
    icon: Sparkles,
    title: 'Instant Rubric Feedback',
    description: 'Grade essays consistently with side-by-side rubrics and optional draft suggestions.',
  },
];

export function HeroSection({ needsSetup }: HeroSectionProps) {
  return (
    <div className="space-y-6">
      <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[var(--border)] bg-[var(--surface)] text-xs font-medium text-[var(--muted)]">
        <span className="w-2 h-2 rounded-full bg-[#C8F560] ring-2 ring-[#0F172A]/10" aria-hidden="true" />
        <span>{needsSetup ? 'First-Time Workspace Setup' : 'Online Exams, Simplified'}</span>
      </div>

      <div className="space-y-3">
        <h1
          className="text-4xl sm:text-[2.75rem] lg:text-[3.1rem] font-extrabold font-display tracking-tight leading-[1.06] text-[var(--ink)]"
          style={{ textWrap: 'balance' }}
        >
          {needsSetup ? (
            <>
              Set up your campus{' '}
              <span className="text-[var(--brand)]">in minutes.</span>
            </>
          ) : (
            <>
              Fair exams.{' '}
              <span className="text-[var(--brand)]">Zero stress.</span>
            </>
          )}
        </h1>

        <p className="text-[15px] text-[var(--muted)] leading-relaxed max-w-lg">
          {needsSetup
            ? 'Create your administrator account and campus profile to start hosting timed exams, monitoring live rooms, and releasing clear grades.'
            : 'Take timed exams that auto-save even offline, monitor rooms in real time, and grade essays faster with rubric assistance.'}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-2.5 pt-1">
        {FEATURES.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="soft-card p-3.5 flex items-start gap-3.5 transition-colors duration-150 hover:border-[var(--brand-border)]"
            >
              <div className="w-9 h-9 rounded-xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center shrink-0 mt-0.5">
                <Icon className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-[var(--ink)]">{item.title}</p>
                <p className="text-xs text-[var(--muted)] mt-0.5 leading-relaxed">{item.description}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
