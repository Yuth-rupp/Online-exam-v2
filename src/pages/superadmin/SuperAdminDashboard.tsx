import { Activity, Building2, ClipboardCheck, Cpu, Database, KeyRound, Radio, Users } from 'lucide-react';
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
        <p className="text-xs font-mono font-semibold text-[var(--muted)]">Super admin</p>
        <h1 className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight text-[var(--ink)] mt-0.5">
          Platform Overview
        </h1>
        <p className="text-sm text-[var(--muted)] mt-1">
          Live counts across institutions, active sessions, storage, and recent audit events.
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
          label="Accounts"
          value={data.users.length}
          detail={`${data.exams.length} assessments`}
          icon={<Users className="w-4 h-4" />}
        />
        <KpiCard
          label="Active sessions"
          value={h.activeSessions}
          detail={`${h.connectedClients} connected`}
          tone={h.activeSessions > 0 ? 'lime' : 'default'}
          icon={<Radio className="w-4 h-4" />}
        />
        <KpiCard
          label="Pending resets"
          value={pendingResets}
          detail="Recovery queue"
          tone={pendingResets > 0 ? 'amber' : 'emerald'}
          icon={<KeyRound className="w-4 h-4" />}
        />
      </div>

      {/* Real System Numbers Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Connected clients', value: `${h.connectedClients}`, icon: Radio, tone: 'emerald' as const },
          { label: 'Background workers', value: `${h.queueWorkers}`, icon: Cpu, tone: 'slate' as const },
          { label: `Database (${h.storageDriver || 'sqlite'})`, value: `${h.storageUsedMb} MB`, icon: Database, tone: 'indigo' as const },
          { label: 'AI grading', value: h.geminiConfigured ? 'Gemini configured' : 'Local fallback', icon: ClipboardCheck, tone: h.geminiConfigured ? ('emerald' as const) : ('amber' as const) },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="bento-card p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[var(--surface-2)] text-[var(--ink)] flex items-center justify-center shrink-0">
                <Icon className="w-4 h-4" aria-hidden="true" />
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

      {/* Recent Audit Events */}
      <div className="bento-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
          <h2 className="text-sm font-bold font-display text-[var(--ink)] flex items-center gap-2">
            <Activity className="w-4 h-4 text-[var(--mint-ink)]" aria-hidden="true" />
            Recent audit activity
          </h2>
          <button
            type="button"
            onClick={() => setActivePage('superadmin-audit')}
            className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer"
          >
            Open full log
          </button>
        </div>
        <div className="divide-y divide-[var(--border)]">
          {data.auditLogs.length === 0 ? (
            <p className="p-8 text-center text-xs text-[var(--muted)]">
              No audit events recorded yet.
            </p>
          ) : (
            data.auditLogs.slice(0, 8).map((log) => (
              <div
                key={log.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-[var(--surface-2)]/60 transition-colors"
              >
                <div className="min-w-0 flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] font-semibold text-[var(--brand)]">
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

