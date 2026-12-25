import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Download, Search } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { downloadCsv } from '../../lib/csv';
import { formatDateTime } from '../../lib/utils';
import { EmptyState } from '../../components/StateCards';
import { Button } from '../../components/ui';

const ROLE_CHIPS = [
  { id: 'all', label: 'All Roles' },
  { id: 'student', label: 'Student' },
  { id: 'teacher', label: 'Teacher' },
  { id: 'admin', label: 'Admin' },
  { id: 'super_admin', label: 'Super Admin' },
  { id: 'system', label: 'System' },
] as const;

export function AuditLogConsole() {
  const { data, globalSearch, pushToast } = useApp();
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [localSearch, setLocalSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const logs = useMemo(() => {
    if (!data) return [];
    const q = (localSearch || globalSearch).trim().toLowerCase();
    return data.auditLogs.filter((l) => {
      if (roleFilter !== 'all' && l.role !== roleFilter) return false;
      if (!q) return true;
      return (
        l.action.toLowerCase().includes(q) ||
        l.actorName.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q) ||
        l.targetModel.toLowerCase().includes(q)
      );
    });
  }, [data, roleFilter, localSearch, globalSearch]);

  const handleExport = () => {
    downloadCsv(
      'examshield-audit-logs.csv',
      ['Timestamp', 'Actor', 'Role', 'Action', 'Target', 'Summary', 'IP', 'Payload'],
      logs.map((l) => [
        l.createdAt,
        l.actorName,
        l.role,
        l.action,
        `${l.targetModel}:${l.targetId}`,
        l.summary,
        l.ipAddress,
        JSON.stringify(l.payload),
      ])
    );
    pushToast({ title: 'Audit Logs Exported', message: `Downloaded ${logs.length} records.`, severity: 'success' });
  };

  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--ink)]">
            Audit Logs
          </h1>
          <p className="text-sm text-[var(--muted)] mt-1">
            Immutable security trail of administrative, grading, and proctoring events.
          </p>
        </div>

        <Button variant="secondary" size="sm" onClick={handleExport} className="self-start lg:self-auto">
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          Export CSV
        </Button>
      </div>

      {/* Role Chips + Local Search */}
      <div className="soft-card p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Filter audit logs by role">
          {ROLE_CHIPS.map((chip) => {
            const active = roleFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setRoleFilter(chip.id)}
                className={`h-9 px-3 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--brand)] text-white dark:text-[#0B0D14]'
                    : 'bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-64">
          <Search
            className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            value={localSearch}
            onChange={(e) => setLocalSearch(e.target.value)}
            placeholder="Filter action, actor, summary..."
            aria-label="Filter audit logs"
            className="field-input pl-9 pr-3 py-2 text-xs"
          />
        </div>
      </div>

      {logs.length === 0 ? (
        <EmptyState
          illustration="clean_audit"
          title="No matching audit events"
          description="Try switching role filters or clearing your search query to inspect platform activity."
          action={
            roleFilter !== 'all' || localSearch ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setRoleFilter('all');
                  setLocalSearch('');
                }}
              >
                Reset Filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="soft-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-2)]/60 text-[11px] font-semibold text-[var(--muted)] uppercase tracking-wider">
                <th className="py-3 px-2.5 w-8" />
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Summary</th>
                <th className="py-3 px-4">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-xs">
              {logs.map((log) => {
                const open = expandedId === log.id;
                return (
                  <React.Fragment key={log.id}>
                    <tr
                      onClick={() => setExpandedId(open ? null : log.id)}
                      className="h-[52px] cursor-pointer hover:bg-[var(--surface-2)]/50 transition-colors"
                    >
                      <td className="py-3 px-2.5 w-8 text-[var(--muted)]">
                        {open ? (
                          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[var(--muted)] whitespace-nowrap tabular-nums">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md font-mono text-[11px] font-semibold bg-[var(--brand-soft)] text-[var(--brand)]">
                          {log.action}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="font-semibold text-[var(--ink)]">{log.actorName}</span>
                        <span className="text-[var(--muted)] ml-1">({log.role})</span>
                      </td>
                      <td className="py-3 px-4 text-[var(--ink)]">{log.summary}</td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-md font-mono text-[11px] bg-[var(--surface-2)] text-[var(--muted)]">
                          {log.ipAddress}
                        </span>
                      </td>
                    </tr>
                    {open && (
                      <tr className="bg-[var(--surface-2)]/60">
                        <td colSpan={6} className="px-6 py-4">
                          <p className="text-[11px] font-semibold text-[var(--muted)] mb-1.5">
                            Target:{' '}
                            <span className="font-mono text-[var(--ink)]">
                              {log.targetModel} / {log.targetId}
                            </span>
                          </p>
                          <pre className="p-3.5 rounded-xl bg-[#0B0D14] text-[#C8F560] text-[11px] font-mono overflow-x-auto border border-white/10">
                            {JSON.stringify(log.payload, null, 2)}
                          </pre>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
