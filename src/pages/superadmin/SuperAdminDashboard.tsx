import { Activity, Building2, Cpu, Database, KeyRound, Radio, Sparkles, Users } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { relativeTime } from '../../lib/utils';
import { KpiCard, StatusText } from '../../components/StateCards';

export function SuperAdminDashboard() {
  const { data, setActivePage } = useApp();

  if (!data) return null;

  const h = data.systemHealth;
  const pendingResets = data.passwordResetRequests.filter((r) => r.status === 'pending').length;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-mono font-semibold text-[var(--brand)]">Super Admin Hub</p>
        <h1 className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight text-[var(--ink)] mt-0.5">
          Platform &amp; Multi-Institution Overview
        </h1>
        <p className="text-sm text-[var(--muted)] mt-1">
          Live platform status, real-time audit trail, recovery drills, and tenant governance.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Institutions"
          value={data.institutions.length}
          detail={`${data.departments.length} departments`}
          tone="indigo"
          icon={<Building2 className="w-4 h-4" />}
        />
        <KpiCard
          label="Total Accounts"
          value={data.users.length}
          detail={`${data.exams.length} assessments`}
          icon={<Users className="w-4 h-4" />}
        />
        <KpiCard
          label="Active Sessions"
          value={h.activeSessions}
          detail={`${h.connectedClients} live clients`}
          tone="emerald"
          icon={<Radio className="w-4 h-4" />}
        />
        <KpiCard
          label="Pending Resets"
          value={pendingResets}
          detail="Admin recovery queue"
          tone={pendingResets > 0 ? 'amber' : 'emerald'}
          icon={<KeyRound className="w-4 h-4" />}
        />
      </div>

      {/* Health Bento Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Live Stream', value: `${h.connectedClients} connected`, icon: Radio, tone: 'emerald' as const, live: true },
          { label: 'Background Workers', value: `${h.queueWorkers} healthy`, icon: Cpu, tone: 'emerald' as const, live: false },
          { label: `Storage (${(h.storageDriver || 'sqlite').toUpperCase()})`, value: `${h.storageUsedMb} MB`, icon: Database, tone: 'indigo' as const, live: false },
          { label: 'AI Grading Engine', value: h.geminiConfigured ? 'Live API Ready' : 'Local Rubric Mode', icon: Sparkles, tone: h.geminiConfigured ? ('emerald' as const) : ('amber' as const), live: false },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="bento-card p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--surface-2)] text-[var(--ink)] flex items-center justify-center shrink-0 relative">
                <Icon className="w-4 h-4" aria-hidden="true" />
                {item.live && (
                  <span className="w-2 h-2 rounded-full bg-[#C8F560] ring-2 ring-[var(--surface)] absolute -top-0.5 -right-0.5" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[var(--muted)]">{item.label}</p>
                <div className="mt-0.5">
                  <StatusText tone={item.tone}>{item.value}</StatusText>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Live Activity Stream */}
      <div className="bento-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
          <h2 className="text-sm font-bold font-display text-[var(--ink)] flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#10B981]" aria-hidden="true" />
            Recent Security &amp; Audit Activity
          </h2>
          <button
            type="button"
            onClick={() => setActivePage('superadmin-audit')}
            className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
          >
            Open Full Console →
          </button>
        </div>
        <div className="divide-y divide-[var(--border)]">
          {data.auditLogs.length === 0 ? (
            <p className="p-8 text-center text-xs text-[var(--muted)]">
              No audit events recorded yet. Actions taken across the platform appear here in real time.
            </p>
          ) : (
            data.auditLogs.slice(0, 8).map((log) => (
              <div
                key={log.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-[var(--surface-2)]/40 transition-colors"
              >
                <div className="min-w-0 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md font-mono text-[11px] font-semibold bg-[var(--brand-soft)] text-[var(--brand)]">
                    {log.action}
                  </span>
                  <span className="text-[var(--ink)]">{log.summary}</span>
                </div>
                <span className="text-[11px] font-mono text-[var(--muted)] whitespace-nowrap tabular-nums">
                  {log.actorName} · {relativeTime(log.createdAt)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
