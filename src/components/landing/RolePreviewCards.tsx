import { ArrowRight, GraduationCap, Shield, ShieldCheck, UserCheck } from 'lucide-react';
import { ASSETS } from '../../lib/assets';

const ROLES = [
  {
    id: 'student' as const,
    label: 'Student',
    icon: GraduationCap,
    artwork: ASSETS.roleArtwork.student,
    summary:
      'Enter live exams with a room code, focus without clutter while answers auto-save, and get verifiable grade receipts right away.',
    chips: ['Focus Mode', 'Offline Auto-Save', 'Instant Receipts'],
  },
  {
    id: 'teacher' as const,
    label: 'Teacher',
    icon: UserCheck,
    artwork: ASSETS.roleArtwork.teacher,
    summary:
      'Author question banks, approve student check-ins on the live proctor wall, and grade essays faster with draft rubric suggestions.',
    chips: ['Live Proctor Wall', 'Quick Warnings', 'AI Rubric Drafts'],
  },
  {
    id: 'admin' as const,
    label: 'Admin',
    icon: Shield,
    artwork: ASSETS.roleArtwork.admin,
    summary:
      'Manage campus rosters, tune proctoring rules like auto-submit limits, and resolve student or faculty support tickets.',
    chips: ['User Directory', 'Integrity Policies', 'Support Desk'],
  },
  {
    id: 'super_admin' as const,
    label: 'Super Admin',
    icon: ShieldCheck,
    artwork: ASSETS.roleArtwork.super_admin,
    summary:
      'Oversee institutions, inspect every action in the audit console, approve reset codes, and download verified SQLite backups.',
    chips: ['Multi-Campus', 'Audit Console', '1-Click Backups'],
  },
] as const;

const STEPS = [
  {
    num: '01',
    title: 'Join in seconds',
    detail: 'Students enter an exam code and complete a fast check-in handshake.',
  },
  {
    num: '02',
    title: 'Focus & auto-save',
    detail: 'Every answer syncs automatically while live timers and room checks stay steady.',
  },
  {
    num: '03',
    title: 'Grade & verify',
    detail: 'Auto-graded items score immediately and essays finish fast with clear rubrics.',
  },
];

export function RolePreviewCards() {
  return (
    <>
      <section id="roles" className="border-t border-[var(--border)] bg-[var(--bg)]">
        <div className="max-w-6xl mx-auto w-full px-6 py-14 space-y-8">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[var(--brand)]">Built for every campus role</p>
            <h2 className="text-2xl sm:text-3xl font-extrabold font-display text-[var(--ink)] tracking-tight">
              One workspace. Four tailored portals.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {ROLES.map((role) => {
              const Icon = role.icon;
              return (
                <div key={role.id} className="bento-card p-5 space-y-4 flex flex-col">
                  <div className="rounded-xl overflow-hidden border border-[var(--border)] bg-[var(--surface-2)]/40">
                    <img
                      src={role.artwork}
                      alt={`${role.label} portal preview`}
                      className="w-full h-28 object-cover"
                    />
                  </div>
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <h3 className="text-base font-bold font-display text-[var(--ink)]">{role.label}</h3>
                  </div>
                  <p className="text-xs sm:text-[13px] text-[var(--muted)] leading-relaxed flex-1">
                    {role.summary}
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {role.chips.map((chip) => (
                      <span
                        key={chip}
                        className="px-2.5 py-1 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] text-[11px] font-medium text-[var(--ink)]"
                      >
                        {chip}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3-Step Visual Strip + Minimal Footer */}
      <section id="how-it-works" className="border-t border-[var(--border)] bg-[var(--surface)]/55">
        <div className="max-w-6xl mx-auto w-full px-6 py-12 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[var(--brand)]">How exam day flows</p>
              <h2 className="text-xl sm:text-2xl font-extrabold font-display text-[var(--ink)]">
                Three calm steps from check-in to final grade
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {STEPS.map((step, idx) => (
              <div key={step.num} className="bento-card p-5 relative space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-lg bg-[#C8F560] text-[#0F172A] font-mono text-xs font-bold">
                    {step.num}
                  </span>
                  {idx < STEPS.length - 1 && (
                    <ArrowRight
                      className="hidden md:block w-4 h-4 text-[var(--muted)] opacity-50"
                      aria-hidden="true"
                    />
                  )}
                </div>
                <h3 className="text-sm font-bold font-display text-[var(--ink)]">{step.title}</h3>
                <p className="text-xs text-[var(--muted)] leading-relaxed">{step.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="border-t border-[var(--border)] bg-[var(--bg)]">
        <div className="max-w-6xl mx-auto w-full px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[var(--muted)]">
          <span className="font-medium">ExamShield Pro · Modern Campus Assessment Suite</span>
          <div className="flex items-center gap-4">
            <a href="#preview" className="hover:text-[var(--ink)] transition-colors">
              Preview
            </a>
            <a href="#roles" className="hover:text-[var(--ink)] transition-colors">
              Roles
            </a>
            <a href="#auth-panel" className="hover:text-[var(--ink)] transition-colors">
              Sign In
            </a>
          </div>
        </div>
      </footer>
    </>
  );
}
