import { useState } from 'react';
import {
  Activity,
  Building2,
  Check,
  Database,
  Eye,
  Focus,
  KeyRound,
  Keyboard,
  Shield,
  ShieldCheck,
  Sparkles,
  Users,
  Wifi,
} from 'lucide-react';

type RoleId = 'student' | 'teacher' | 'admin' | 'super_admin';

interface PlatformShowcaseProps {
  onOpenAuth: (mode: 'login' | 'register') => void;
}

const ROLE_TABS: Array<{
  id: RoleId;
  label: string;
  heading: string;
  intro: string;
  cta: string;
  points: Array<{ icon: typeof Focus; title: string; text: string }>;
}> = [
  {
    id: 'student',
    label: 'Student',
    heading: 'Calm focus for students',
    intro: 'Open your exam, stay in the zone, and never worry about losing an answer.',
    cta: 'Sign in as Student →',
    points: [
      {
        icon: Focus,
        title: 'Distraction-free rooms',
        text: 'Focus Mode hides extra navigation so only your prompt and timer stay visible.',
      },
      {
        icon: Wifi,
        title: 'Offline auto-save',
        text: 'Every change saves locally if Wi-Fi drops and syncs automatically on reconnect.',
      },
      {
        icon: Keyboard,
        title: 'Fast keyboard flow',
        text: 'Pick options with 1–4, move with arrow keys, and flag questions for later review.',
      },
    ],
  },
  {
    id: 'teacher',
    label: 'Teacher',
    heading: 'Clear oversight for teachers',
    intro: 'Check rooms in real time and finish essay grading without spreadsheet chaos.',
    cta: 'Sign in as Teacher →',
    points: [
      {
        icon: Eye,
        title: 'Live room check-ins',
        text: 'Approve student room keys instantly and view live progress across your class.',
      },
      {
        icon: Activity,
        title: 'Gentle proctor alerts',
        text: 'Send one-click focus reminders or step in when an integrity flag appears.',
      },
      {
        icon: Sparkles,
        title: 'AI rubric drafts',
        text: 'Review drafted criterion scores and feedback while keeping full control of final grades.',
      },
    ],
  },
  {
    id: 'admin',
    label: 'Admin',
    heading: 'Simple controls for campus admins',
    intro: 'Keep rosters, departments, and exam-integrity rules aligned across every course.',
    cta: 'Sign in as Admin →',
    points: [
      {
        icon: Users,
        title: 'Roster management',
        text: 'Provision student and faculty accounts with automatic institutional IDs.',
      },
      {
        icon: Shield,
        title: 'Shared exam policies',
        text: 'Set fullscreen lock, handshake approval, and auto-submit limits once for everyone.',
      },
      {
        icon: Check,
        title: 'Built-in support queue',
        text: 'Track and resolve student or teacher issues in one calm timeline.',
      },
    ],
  },
  {
    id: 'super_admin',
    label: 'Super Admin',
    heading: 'Trusted governance across campuses',
    intro: 'Monitor institutions, audit sensitive actions, and download verified backups anytime.',
    cta: 'Sign in as Super Admin →',
    points: [
      {
        icon: Building2,
        title: 'Multi-campus oversight',
        text: 'Manage institutions and departments from a single unified console.',
      },
      {
        icon: KeyRound,
        title: 'Safe recovery workflow',
        text: 'Approve single-use admin reset codes with automatic session revocation.',
      },
      {
        icon: Database,
        title: 'Verified backups',
        text: 'Create and download SHA-256 checked SQLite snapshots whenever needed.',
      },
    ],
  },
];

export function PlatformShowcase({ onOpenAuth }: PlatformShowcaseProps) {
  const [activeRole, setActiveRole] = useState<RoleId>('student');
  const [approvedLucas, setApprovedLucas] = useState(false);
  const [warnedMaya, setWarnedMaya] = useState(false);
  const [fullscreenOn, setFullscreenOn] = useState(true);
  const [handshakeOn, setHandshakeOn] = useState(true);
  const [autoSubmitOn, setAutoSubmitOn] = useState(true);

  const current = ROLE_TABS.find((r) => r.id === activeRole) || ROLE_TABS[0];

  return (
    <section id="portals" className="border-t border-[var(--border)] py-20 lg:py-24">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-12">
        {/* Centered Header + 4-Tab Pill Bar */}
        <div className="max-w-2xl mx-auto text-center space-y-6">
          <div className="space-y-2.5">
            <h2 className="text-3xl sm:text-4xl font-extrabold font-display tracking-tight text-[var(--ink)]">
              Built for everyone on exam day
            </h2>
            <p className="text-base text-[var(--muted)]">
              Switch roles below to see how ExamShield Pro stays simple from check-in to final grade.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Explore by role"
            className="inline-flex flex-wrap justify-center gap-1 p-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]"
          >
            {ROLE_TABS.map((tab) => {
              const active = tab.id === activeRole;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveRole(tab.id)}
                  className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Clean 2-Column Stage */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          {/* Left: Borderless Typography & List */}
          <div className="lg:col-span-5 space-y-7">
            <div className="space-y-2">
              <h3 className="text-2xl font-bold font-display tracking-tight text-[var(--ink)]">
                {current.heading}
              </h3>
              <p className="text-sm sm:text-base text-[var(--muted)] leading-relaxed">
                {current.intro}
              </p>
            </div>

            <div className="space-y-5">
              {current.points.map((point) => {
                const Icon = point.icon;
                return (
                  <div key={point.title} className="flex items-start gap-3.5">
                    <span className="w-8 h-8 rounded-lg bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center shrink-0 mt-0.5">
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <div className="space-y-0.5">
                      <p className="text-sm font-semibold text-[var(--ink)]">{point.title}</p>
                      <p className="text-sm text-[var(--muted)] leading-relaxed">{point.text}</p>
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="inline-flex items-center text-sm font-semibold text-[var(--brand)] hover:text-[var(--brand-hover)] transition-colors cursor-pointer"
            >
              {current.cta}
            </button>
          </div>

          {/* Right: ONE Crisp, Uncluttered Preview Card per Role */}
          <div className="lg:col-span-7">
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[0_20px_50px_-24px_rgba(15,23,42,0.12)] dark:shadow-[0_24px_60px_-24px_rgba(0,0,0,0.5)] overflow-hidden">
              {activeRole === 'student' && (
                <>
                  <div className="px-6 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3">
                    <span className="text-xs font-mono font-semibold text-[var(--muted)]">Q7 of 15</span>
                    <span className="text-xs font-medium text-[#059669] dark:text-[#34D399]">
                      Saved 2s ago
                    </span>
                  </div>
                  <div className="p-6 sm:p-8 space-y-5">
                    <p className="text-base font-semibold text-[var(--ink)] leading-snug">
                      Why does Third Normal Form reduce update anomalies in relational databases?
                    </p>
                    <p className="text-sm text-[var(--muted)] leading-relaxed border-l-2 border-[var(--brand)] pl-4">
                      Removing transitive dependencies ensures each fact lives in one table, so a single update keeps every related record consistent without conflicting copies.
                    </p>
                  </div>
                  <div className="px-6 py-4 border-t border-[var(--border)] flex items-center justify-between">
                    <span className="text-sm font-medium text-[var(--muted)]">Previous</span>
                    <span className="px-4 py-1.5 rounded-lg bg-[var(--brand)] text-white text-sm font-semibold">
                      Next
                    </span>
                  </div>
                </>
              )}

              {activeRole === 'teacher' && (
                <>
                  <div className="px-6 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-[var(--ink)]">CS-301 Live Room</span>
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted)]">
                      <span className="w-2 h-2 rounded-full bg-[#C8F560] ring-1 ring-[#0F172A]/15" aria-hidden="true" />
                      3 students
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--border)]">
                    <div className="px-6 py-4 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold text-[var(--ink)]">Anika Rao</p>
                        <p className="text-xs text-[var(--muted)]">In Exam</p>
                      </div>
                      <span className="font-mono text-sm font-semibold tabular-nums text-[#059669] dark:text-[#34D399]">
                        98%
                      </span>
                    </div>

                    <div className="px-6 py-4 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold text-[var(--ink)]">Lucas Silva</p>
                        <p className="text-xs text-[var(--muted)]">{approvedLucas ? 'In Exam' : 'Waiting'}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setApprovedLucas((v) => !v)}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          approvedLucas
                            ? 'bg-[#10B981]/12 text-[#059669] dark:text-[#34D399]'
                            : 'bg-[var(--brand)] text-white hover:bg-[var(--brand-hover)]'
                        }`}
                      >
                        {approvedLucas ? 'Approved' : 'Approve'}
                      </button>
                    </div>

                    <div className="px-6 py-4 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold text-[var(--ink)]">Maya Lin</p>
                        <p className="text-xs text-[#B45309] dark:text-[#FBBF24]">1 Alert</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setWarnedMaya((v) => !v)}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                          warnedMaya
                            ? 'border-[#F59E0B]/40 bg-[#F59E0B]/12 text-[#B45309] dark:text-[#FBBF24]'
                            : 'border-[var(--border)] text-[var(--ink)] hover:bg-[var(--surface-2)]'
                        }`}
                      >
                        {warnedMaya ? 'Warned' : 'Warn'}
                      </button>
                    </div>
                  </div>
                </>
              )}

              {activeRole === 'admin' && (
                <>
                  <div className="px-6 py-5 border-b border-[var(--border)] flex items-baseline justify-between gap-3">
                    <span className="text-sm font-semibold text-[var(--ink)]">Campus Overview</span>
                    <span className="font-mono text-2xl font-extrabold tabular-nums text-[var(--ink)]">
                      1,420 <span className="font-sans text-xs font-medium text-[var(--muted)]">Active Students</span>
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--border)]">
                    {[
                      { label: 'Fullscreen Lock', checked: fullscreenOn, toggle: () => setFullscreenOn((v) => !v) },
                      { label: 'Proctor Handshake', checked: handshakeOn, toggle: () => setHandshakeOn((v) => !v) },
                      { label: 'Auto-Submit Limit', checked: autoSubmitOn, toggle: () => setAutoSubmitOn((v) => !v) },
                    ].map((policy) => (
                      <div key={policy.label} className="px-6 py-4 flex items-center justify-between gap-4">
                        <span className="text-sm font-medium text-[var(--ink)]">{policy.label}</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={policy.checked}
                          aria-label={policy.label}
                          onClick={policy.toggle}
                          className={`relative w-10 h-6 rounded-full transition-colors cursor-pointer shrink-0 ${
                            policy.checked ? 'bg-[var(--brand)]' : 'bg-[var(--surface-2)] border border-[var(--border)]'
                          }`}
                        >
                          <span
                            className={`block w-4 h-4 rounded-full bg-white shadow-xs transition-transform ${
                              policy.checked ? 'translate-x-5' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {activeRole === 'super_admin' && (
                <div className="divide-y divide-[var(--border)]">
                  <div className="px-6 py-5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <ShieldCheck className="w-5 h-5 text-[var(--brand)] shrink-0" aria-hidden="true" />
                      <div>
                        <p className="text-sm font-semibold text-[var(--ink)]">2 Campuses Active</p>
                        <p className="text-xs text-[var(--muted)]">All systems healthy</p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#059669] dark:text-[#34D399]">
                      <span className="w-2 h-2 rounded-full bg-[#C8F560] ring-1 ring-[#0F172A]/15" aria-hidden="true" />
                      Healthy
                    </span>
                  </div>

                  <div className="px-6 py-4 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-mono font-semibold text-[var(--brand)]">PASSWORD_RESET_REDEEMED</p>
                      <p className="text-sm text-[var(--ink)] mt-0.5">Admin recovery completed and old sessions revoked.</p>
                    </div>
                    <span className="text-xs text-[var(--muted)] font-mono shrink-0">2m ago</span>
                  </div>

                  <div className="px-6 py-4 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-[var(--ink)]">Verified Backup · Ready</p>
                      <p className="text-xs text-[var(--muted)]">SHA-256 checksum confirmed</p>
                    </div>
                    <span className="px-3 py-1 rounded-lg bg-[var(--brand-soft)] text-[var(--brand)] text-xs font-semibold shrink-0">
                      Download
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
