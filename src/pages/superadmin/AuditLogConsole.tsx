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

const AUDIT_PAGE_SIZE = 20;

export function AuditLogConsole() {
  const { data, globalSearch, pushToast } = useApp();
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [localSearch, setLocalSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [page, setPage] = useState(1);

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

  const totalPages = Math.max(1, Math.ceil(logs.length / AUDIT_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedLogs = useMemo(
    () => logs.slice((safePage - 1) * AUDIT_PAGE_SIZE, safePage * AUDIT_PAGE_SIZE),
    [logs, safePage]
  );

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
                onClick={() => {
                  setRoleFilter(chip.id);
                  setPage(1);
                }}
                className={`min-h-[44px] sm:min-h-[36px] px-3 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--brand)] text-white'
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
            onChange={(e) => {
              setLocalSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Filter action, actor, summary..."
            aria-label="Filter audit logs"
            className="field-input pl-9 pr-3 py-2 min-h-[44px] sm:min-h-[36px] text-xs"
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
        <div className="soft-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-[11px] font-semibold text-[var(--muted)]">
                  <th className="py-3 px-2.5 w-8" />
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Summary</th>
                  <th className="py-3 px-4">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-xs">
                {pagedLogs.map((log) => {
                  const open = expandedId === log.id;
                  return (
                    <React.Fragment key={log.id}>
                      <tr
                        onClick={() => setExpandedId(open ? null : log.id)}
                        className="h-[52px] cursor-pointer hover:bg-[var(--surface-2)]/60 transition-colors"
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
                        <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] font-semibold text-[var(--brand)]">
                          {log.action}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="font-semibold text-[var(--ink)]">{log.actorName}</span>
                          <span className="text-[var(--muted)] ml-1">({log.role})</span>
                        </td>
                        <td className="py-3 px-4 text-[var(--ink)]">{log.summary}</td>
                        <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] text-[var(--muted)]">
                          {log.ipAddress}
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
                            <pre className="p-3.5 rounded-xl bg-[#100D1F] text-[#C8F560] text-[11px] font-mono overflow-x-auto border border-white/10">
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

          <div className="px-4 py-3 border-t border-[var(--border)] bg-[var(--surface-2)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--muted)]">
            <span className="font-mono tabular-nums">
              Showing {(safePage - 1) * AUDIT_PAGE_SIZE + 1}–{Math.min(safePage * AUDIT_PAGE_SIZE, logs.length)} of {logs.length}
            </span>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <span className="font-mono tabular-nums text-[var(--ink)] px-1">
                {safePage} / {totalPages}
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
