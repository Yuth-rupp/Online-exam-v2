import { GraduationCap, Shield, ShieldCheck, UserCheck } from 'lucide-react';

const ROLES = [
  {
    id: 'student',
    label: 'Student',
    icon: GraduationCap,
    summary: 'Join live exams with an access code, stay focused with auto-saved answers, and download your grade slip right away.',
  },
  {
    id: 'teacher',
    label: 'Teacher',
    icon: UserCheck,
    summary: 'Build courses and exams, watch student rooms live, send helpful reminders, and grade essays with rubric assistance.',
  },
  {
    id: 'admin',
    label: 'Admin',
    icon: Shield,
    summary: 'Manage student and faculty rosters, set fair proctoring guidelines, and handle campus support requests in one place.',
  },
  {
    id: 'super_admin',
    label: 'Super Admin',
    icon: ShieldCheck,
    summary: 'Oversee multiple campuses, review security activity logs, create downloadable backups, and approve account recoveries.',
  },
] as const;

export function RolePreviewCards() {
  return (
    <section id="how-it-works" className="border-t border-[var(--border)] bg-[var(--surface)]/50">
      <div className="max-w-6xl mx-auto w-full px-6 py-12 space-y-6">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-[var(--brand)]">How it works by role</p>
          <h2 className="text-xl sm:text-2xl font-bold font-display text-[var(--ink)]">
            Clear workflows for everyone on campus
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {ROLES.map((role) => {
            const Icon = role.icon;
            return (
              <div
                key={role.id}
                className="soft-card p-5 space-y-3 transition-colors duration-150 hover:border-[var(--brand-border)]"
              >
                <div className="w-9 h-9 rounded-xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center">
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-bold font-display text-[var(--ink)]">{role.label}</h3>
                  <p className="text-xs text-[var(--muted)] leading-relaxed">{role.summary}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
