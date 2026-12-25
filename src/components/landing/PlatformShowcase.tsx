import { useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Focus,
  Keyboard,
  ShieldAlert,
  Sparkles,
  Timer,
  WifiOff,
} from 'lucide-react';
import { Badge, ProgressRing } from '../ui';

type ShowcaseTab = 'exam' | 'proctor' | 'grading';

const TABS: Array<{
  id: ShowcaseTab;
  label: string;
  headline: string;
  summary: string;
  bullets: Array<{ icon: typeof Focus; title: string; text: string }>;
}> = [
  {
    id: 'exam',
    label: 'Student Exam Room',
    headline: 'A calm exam room built for deep concentration',
    summary:
      'Students never lose work to flaky campus Wi-Fi. Focus Mode clears away clutter while keyboard shortcuts keep pacing effortless.',
    bullets: [
      {
        icon: Focus,
        title: 'One-click Focus Mode',
        text: 'Collapse extra navigation so only the current prompt, options, and timer stay on screen.',
      },
      {
        icon: WifiOff,
        title: 'Offline queue & instant sync',
        text: 'Answers queue safely in the browser if a signal drops and replay automatically upon reconnect.',
      },
      {
        icon: Keyboard,
        title: 'Fast keyboard navigation',
        text: 'Select answers with 1–4, move with arrow keys, and press F to flag tricky questions for review.',
      },
    ],
  },
  {
    id: 'proctor',
    label: 'Live Proctor Wall',
    headline: 'Spot check-ins and room signals at a glance',
    summary:
      'No walls of confusing numbers. Instructors see live presence dots, trust rings, and can send one-click reminders in seconds.',
    bullets: [
      {
        icon: Eye,
        title: 'Live handshake approvals',
        text: 'Verify student check-in keys before timers begin so everyone starts fairly.',
      },
      {
        icon: ShieldAlert,
        title: 'Automated integrity policies',
        text: 'Track tab switches and fullscreen exits with optional auto-submit limits set per campus.',
      },
      {
        icon: Timer,
        title: 'Server-verified countdowns',
        text: 'Every room timer stays synced with the server so extensions and deadlines stay accurate.',
      },
    ],
  },
  {
    id: 'grading',
    label: 'AI Rubric Grading',
    headline: 'Draft suggestions that keep faculty in full control',
    summary:
      'Objective questions grade immediately on submit. Essays open in a split workspace with transparent criteria and optional AI drafts.',
    bullets: [
      {
        icon: Sparkles,
        title: 'Clear Draft vs Final separation',
        text: 'AI suggestions appear as distinct violet drafts — instructors always review and publish the final score.',
      },
      {
        icon: CheckCircle2,
        title: 'Criterion-by-criterion clarity',
        text: 'Students see exact point breakdowns and written feedback the moment results are published.',
      },
      {
        icon: Eye,
        title: 'Instant cohort insights',
        text: 'Spot top missed concepts and pass-rate trends across sections without exporting spreadsheets.',
      },
    ],
  },
];

export function PlatformShowcase() {
  const [activeTab, setActiveTab] = useState<ShowcaseTab>('exam');
  const current = TABS.find((t) => t.id === activeTab) || TABS[0];

  return (
    <section id="preview" className="border-t border-[var(--border)] bg-[var(--surface)]/45">
      <div className="max-w-6xl mx-auto w-full px-6 py-14 space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[var(--brand)]">Interactive platform tour</p>
            <h2 className="text-2xl sm:text-3xl font-extrabold font-display text-[var(--ink)] tracking-tight">
              Designed for every moment of exam day
            </h2>
          </div>

          <div
            role="tablist"
            aria-label="Platform preview modes"
            className="inline-flex p-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] overflow-x-auto max-w-full"
          >
            {TABS.map((t) => {
              const active = t.id === activeTab;
              return (
                <button
                  key={t.id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => setActiveTab(t.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-all duration-150 cursor-pointer ${
                    active
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Left: Miniature Interactive UI Window */}
          <div className="lg:col-span-7 bento-card overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--surface-2)]/70 flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span className="w-2.5 h-2.5 rounded-full bg-[#F43F5E]/75" />
                <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B]/75" />
                <span className="w-2.5 h-2.5 rounded-full bg-[#10B981]/75" />
              </div>
              <span className="text-[11px] font-mono text-[var(--muted)]">
                {activeTab === 'exam'
                  ? 'examshield.pro/student/room'
                  : activeTab === 'proctor'
                    ? 'examshield.pro/teacher/monitor'
                    : 'examshield.pro/teacher/grading'}
              </span>
              <Badge tone="lime" dot>
                Live Preview
              </Badge>
            </div>

            <div className="p-5 sm:p-6 bg-[var(--bg)]/55">
              {activeTab === 'exam' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge tone="indigo">Focus Mode On</Badge>
                      <span className="text-xs font-mono text-[var(--muted)]">Q7 / 15</span>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-[#0F172A] text-[#C8F560] font-mono text-xs font-bold tabular-nums">
                      34:50
                    </span>
                  </div>

                  <div className="soft-card p-4 space-y-3">
                    <p className="text-sm font-semibold text-[var(--ink)]">
                      Explain why normalization reduces update anomalies in relational schemas.
                    </p>
                    <div className="rounded-xl border border-[var(--brand-border)] bg-[var(--surface-2)]/60 p-3 text-xs text-[var(--muted)] leading-relaxed">
                      Decomposing tables into Third Normal Form eliminates transitive dependencies so each fact is stored once...
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                      <span className="font-mono">48 words · Auto-saved 2s ago</span>
                      <span className="font-mono">← Prev · Next → · F Flag</span>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'proctor' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    { name: 'Elena Rostova', key: 'HK-8F2A', trust: 99, state: 'In Progress', tone: 'emerald' as const },
                    { name: 'Marcus Chen', key: 'HK-4C9B', trust: 74, state: '1 Tab Switch', tone: 'amber' as const },
                    { name: 'Sofia Alvarez', key: 'HK-2D1E', trust: 100, state: 'Waiting Key', tone: 'indigo' as const },
                    { name: 'Liam Brooks', key: 'HK-9A7C', trust: 96, state: 'In Progress', tone: 'emerald' as const },
                  ].map((s) => (
                    <div key={s.key} className="soft-card p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[var(--ink)] truncate">{s.name}</p>
                          <p className="text-[10px] font-mono text-[var(--muted)]">{s.key}</p>
                        </div>
                        <ProgressRing value={s.trust} size={34} stroke={3.5} tone={s.tone} />
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border)]">
                        <Badge tone={s.tone}>{s.state}</Badge>
                        <span className="text-[10px] font-semibold text-[var(--brand)]">
                          {s.state === 'Waiting Key' ? 'Unlock →' : 'Quick Warn'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {activeTab === 'grading' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="rounded-2xl border border-[var(--brand-border)] bg-[var(--brand-soft)] p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--brand)]">
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        AI Draft Suggestion
                      </span>
                      <span className="font-mono text-xs font-bold text-[var(--brand)]">18 / 20</span>
                    </div>
                    <p className="text-xs text-[var(--muted)] leading-relaxed">
                      Clearly identifies functional dependencies and gives a concrete example of an update anomaly.
                    </p>
                    <div className="flex gap-1.5 flex-wrap">
                      <Badge tone="indigo">Concept 9/10</Badge>
                      <Badge tone="indigo">Examples 9/10</Badge>
                    </div>
                  </div>

                  <div className="soft-card p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[var(--ink)]">Final Faculty Score</span>
                      <Badge tone="emerald">Published</Badge>
                    </div>
                    <p className="text-2xl font-extrabold font-display tabular-nums text-[var(--ink)]">
                      19 <span className="text-xs font-normal text-[var(--muted)]">/ 20 pts</span>
                    </p>
                    <p className="text-xs text-[var(--muted)] leading-relaxed">
                      Instructor note: Great clarity on 3NF decomposition.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right: 3 Crisp Feature Bullets */}
          <div className="lg:col-span-5 space-y-5">
            <div className="space-y-2">
              <h3 className="text-xl font-bold font-display text-[var(--ink)] leading-snug">
                {current.headline}
              </h3>
              <p className="text-sm text-[var(--muted)] leading-relaxed">{current.summary}</p>
            </div>

            <div className="space-y-3">
              {current.bullets.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="soft-card p-3.5 flex items-start gap-3">
                    <div className="w-8 h-8 rounded-xl bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center shrink-0 mt-0.5">
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-[var(--ink)]">{item.title}</p>
                      <p className="text-xs text-[var(--muted)] mt-0.5 leading-relaxed">{item.text}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
