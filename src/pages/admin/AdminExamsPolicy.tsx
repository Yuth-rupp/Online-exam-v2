import React, { useEffect, useMemo, useState } from 'react';
import { Save, Search } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiRequest } from '../../lib/api';
import { ConfirmModal } from '../../components/ConfirmModal';
import { StatusText } from '../../components/StateCards';
import { Button, Tabs } from '../../components/ui';
import type { Exam, SecurityPolicy } from '../../types';

const EXAM_PAGE_SIZE = 10;

export function AdminExamsPolicy() {
  const { data, token, pushToast, refreshState } = useApp();
  const [policy, setPolicy] = useState<SecurityPolicy | null>(data?.policy || null);
  const [saving, setSaving] = useState(false);
  const [examSearch, setExamSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | Exam['status']>('all');
  const [page, setPage] = useState(1);
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    exam: Exam;
    nextStatus: Exam['status'];
  } | null>(null);

  useEffect(() => {
    if (data?.policy) setPolicy(data.policy);
  }, [data?.policy]);

  const filteredExams = useMemo(() => {
    if (!data) return [];
    const q = examSearch.trim().toLowerCase();
    return data.exams.filter((exam) => {
      if (statusFilter !== 'all' && exam.status !== statusFilter) return false;
      if (!q) return true;
      return (
        exam.title.toLowerCase().includes(q) ||
        (exam.accessCode || '').toLowerCase().includes(q)
      );
    });
  }, [data, examSearch, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredExams.length / EXAM_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedExams = useMemo(
    () => filteredExams.slice((safePage - 1) * EXAM_PAGE_SIZE, safePage * EXAM_PAGE_SIZE),
    [filteredExams, safePage]
  );

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policy) return;
    setSaving(true);
    try {
      await apiRequest('/api/policy', { method: 'PATCH', body: JSON.stringify(policy) }, token);
      await refreshState();
      pushToast({ title: 'Policy saved', message: 'Security rules enforced across active exams.', severity: 'success' });
    } catch (err) {
      pushToast({ title: 'Failed', message: err instanceof Error ? err.message : 'Unable to save policy.', severity: 'critical' });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmExamStatus = async () => {
    if (!pendingStatusChange) return;
    const { exam, nextStatus } = pendingStatusChange;
    try {
      await apiRequest(
        `/api/exams/${exam.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        },
        token
      );
      setPendingStatusChange(null);
      await refreshState();
      pushToast({ title: 'Exam updated', message: `${exam.title} set to ${nextStatus}.`, severity: 'info' });
    } catch (err) {
      pushToast({
        title: 'Failed',
        message: err instanceof Error ? err.message : 'Unable to update exam.',
        severity: 'critical',
      });
    }
  };

  if (!data || !policy) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight text-[var(--ink)]">
          Exams &amp; Security Policy
        </h1>
        <p className="text-sm text-[var(--muted)] mt-1">
          Configure proctoring thresholds, fullscreen rules, and exam status overrides.
        </p>
      </div>

      <form onSubmit={handleSavePolicy} className="soft-card p-6 space-y-5">
        <h2 className="text-sm font-bold font-display text-[var(--ink)]">
          Institutional proctoring rules
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label htmlFor="max-tab-switches" className="block font-semibold text-[var(--ink)] mb-1.5">
              Max allowed tab switches
            </label>
            <input
              id="max-tab-switches"
              type="number"
              min={1}
              max={10}
              value={policy.maxTabSwitches}
              onChange={(e) => setPolicy({ ...policy, maxTabSwitches: Number(e.target.value) })}
              className="field-input font-mono text-xs"
            />
          </div>
          <div>
            <label htmlFor="poll-interval" className="block font-semibold text-[var(--ink)] mb-1.5">
              Heartbeat poll interval (seconds)
            </label>
            <input
              id="poll-interval"
              type="number"
              min={5}
              max={60}
              value={policy.framePollIntervalSeconds}
              onChange={(e) => setPolicy({ ...policy, framePollIntervalSeconds: Number(e.target.value) })}
              className="field-input font-mono text-xs"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {[
            { key: 'mandatoryFullscreen', label: 'Mandatory fullscreen exam mode' },
            { key: 'requireAccessCode', label: 'Require access code for lobby entry' },
            { key: 'requireProctorHandshake', label: 'Require teacher handshake approval' },
            { key: 'autoSubmitOnViolationLimit', label: 'Auto-submit upon reaching violation limit' },
          ].map((item) => {
            const k = item.key as keyof SecurityPolicy;
            return (
              <label
                key={k}
                className="flex items-center justify-between gap-3 p-3.5 min-h-[48px] rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/60 cursor-pointer"
              >
                <span className="font-medium text-[var(--ink)]">{item.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(policy[k])}
                  onChange={(e) => setPolicy({ ...policy, [k]: e.target.checked })}
                  className="accent-[var(--brand)] w-4 h-4 shrink-0"
                />
              </label>
            );
          })}
        </div>

        <Button type="submit" size="sm" loading={saving}>
          <Save className="w-3.5 h-3.5" aria-hidden="true" />
          Save security policy
        </Button>
      </form>

      {/* Filter & Search Bar */}
      <div className="soft-card p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <Tabs
          value={statusFilter}
          onChange={(val) => {
            setStatusFilter(val as 'all' | Exam['status']);
            setPage(1);
          }}
          items={[
            { id: 'all', label: 'All' },
            { id: 'live', label: 'Live' },
            { id: 'scheduled', label: 'Scheduled' },
            { id: 'draft', label: 'Draft' },
            { id: 'completed', label: 'Completed' },
          ]}
        />
        <div className="relative w-full lg:w-64 shrink-0">
          <Search
            className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            value={examSearch}
            onChange={(e) => {
              setExamSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search title or access code..."
            aria-label="Search exams"
            className="field-input pl-9 pr-3 py-2 min-h-[44px] sm:min-h-[36px] text-xs"
          />
        </div>
      </div>

      {/* Exam Audit Table */}
      <div className="soft-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-[11px] font-semibold text-[var(--muted)]">
                <th className="py-3 px-4">Assessment</th>
                <th className="py-3 px-4">Access code</th>
                <th className="py-3 px-4">Duration</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Override status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-xs">
              {pagedExams.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[var(--muted)]">
                    No exams match your filter.
                  </td>
                </tr>
              ) : (
                pagedExams.map((exam) => (
                  <tr key={exam.id} className="h-[54px] hover:bg-[var(--surface-2)]/60 transition-colors">
                    <td className="py-3 px-4 font-semibold text-[var(--ink)]">{exam.title}</td>
                    <td className="py-3 px-4 font-mono text-[var(--ink)]">{exam.accessCode}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[var(--muted)]">
                      {exam.durationMinutes} min
                    </td>
                    <td className="py-3 px-4">
                      <StatusText tone={exam.status === 'live' ? 'emerald' : exam.status === 'scheduled' ? 'amber' : 'slate'}>
                        {exam.status === 'live' ? 'Live' : exam.status === 'scheduled' ? 'Scheduled' : exam.status === 'completed' ? 'Completed' : 'Draft'}
                      </StatusText>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <select
                        aria-label={`Change status for ${exam.title}`}
                        value={exam.status}
                        onChange={(e) => {
                          const nextStatus = e.target.value as Exam['status'];
                          if (nextStatus !== exam.status) {
                            setPendingStatusChange({ exam, nextStatus });
                          }
                        }}
                        className="field-input py-1.5 min-h-[40px] sm:min-h-[34px] text-xs w-auto inline-block"
                      >
                        <option value="live">Live</option>
                        <option value="scheduled">Scheduled</option>
                        <option value="completed">Completed</option>
                        <option value="draft">Draft</option>
                      </select>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-[var(--border)] bg-[var(--surface-2)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--muted)]">
          <span className="font-mono tabular-nums">
            Showing {filteredExams.length === 0 ? 0 : (safePage - 1) * EXAM_PAGE_SIZE + 1}–{Math.min(safePage * EXAM_PAGE_SIZE, filteredExams.length)} of {filteredExams.length}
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

      <ConfirmModal
        open={Boolean(pendingStatusChange)}
        title="Change exam status?"
        description={
          pendingStatusChange
            ? `Change "${pendingStatusChange.exam.title}" from ${pendingStatusChange.exam.status} to ${pendingStatusChange.nextStatus}?`
            : ''
        }
        confirmLabel="Confirm status change"
        danger={pendingStatusChange?.exam.status === 'live'}
        onCancel={() => setPendingStatusChange(null)}
        onConfirm={() => void handleConfirmExamStatus()}
      />
    </div>
  );
}

