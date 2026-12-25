import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiRequest } from '../../lib/api';
import { StatusText } from '../../components/StateCards';
import { Badge, Button } from '../../components/ui';
import type { Exam, SecurityPolicy } from '../../types';

export function AdminExamsPolicy() {
  const { data, token, pushToast, refreshState } = useApp();
  const [policy, setPolicy] = useState<SecurityPolicy | null>(data?.policy || null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data?.policy) setPolicy(data.policy);
  }, [data?.policy]);

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policy) return;
    setSaving(true);
    try {
      await apiRequest('/api/policy', { method: 'PATCH', body: JSON.stringify(policy) }, token);
      await refreshState();
      pushToast({ title: 'Policy Saved', message: 'Security rules enforced across active exams.', severity: 'success' });
    } catch (err) {
      pushToast({ title: 'Failed', message: err instanceof Error ? err.message : 'Unable to save policy.', severity: 'critical' });
    } finally {
      setSaving(false);
    }
  };

  const handleExamStatus = async (exam: Exam, nextStatus: Exam['status']) => {
    try {
      await apiRequest(
        `/api/exams/${exam.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        },
        token
      );
      await refreshState();
      pushToast({ title: 'Exam Updated', message: `${exam.title} set to ${nextStatus}.`, severity: 'info' });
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
          Configure proctoring thresholds, fullscreen rules, and live exam states.
        </p>
      </div>

      <form onSubmit={handleSavePolicy} className="soft-card p-6 space-y-5">
        <h2 className="text-sm font-bold font-display text-[var(--ink)]">
          Institutional Proctoring Rules
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label htmlFor="max-tab-switches" className="block font-semibold text-[var(--ink)] mb-1.5">
              Max Allowed Tab Switches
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
              Heartbeat Poll Interval (seconds)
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
                className="flex items-center justify-between p-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/40 cursor-pointer"
              >
                <span className="font-medium text-[var(--ink)]">{item.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(policy[k])}
                  onChange={(e) => setPolicy({ ...policy, [k]: e.target.checked })}
                  className="accent-[var(--brand)] w-4 h-4"
                />
              </label>
            );
          })}
        </div>

        <Button type="submit" size="sm" loading={saving}>
          <Save className="w-3.5 h-3.5" aria-hidden="true" />
          Save Security Policy
        </Button>
      </form>

      {/* Exam Audit Table */}
      <div className="soft-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface-2)]/60 text-[11px] font-semibold text-[var(--muted)] uppercase tracking-wider">
              <th className="py-3 px-4">Assessment</th>
              <th className="py-3 px-4">Access Code</th>
              <th className="py-3 px-4">Duration</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Override Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)] text-xs">
            {data.exams.map((exam) => (
              <tr key={exam.id} className="h-[52px] hover:bg-[var(--surface-2)]/45 transition-colors">
                <td className="py-3 px-4 font-semibold text-[var(--ink)]">{exam.title}</td>
                <td className="py-3 px-4 font-mono text-[var(--ink)]">{exam.accessCode}</td>
                <td className="py-3 px-4 font-mono tabular-nums text-[var(--muted)]">
                  {exam.durationMinutes} min
                </td>
                <td className="py-3 px-4">
                  {exam.status === 'live' ? (
                    <Badge variant="lime" dot>Live</Badge>
                  ) : (
                    <StatusText tone={exam.status === 'scheduled' ? 'amber' : 'slate'}>
                      {exam.status.toUpperCase()}
                    </StatusText>
                  )}
                </td>
                <td className="py-3 px-4 text-right">
                  <select
                    aria-label={`Change status for ${exam.title}`}
                    value={exam.status}
                    onChange={(e) => void handleExamStatus(exam, e.target.value as Exam['status'])}
                    className="field-input py-1.5 text-xs w-auto inline-block"
                  >
                    <option value="live">Live</option>
                    <option value="scheduled">Scheduled</option>
                    <option value="completed">Completed</option>
                    <option value="draft">Draft</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
