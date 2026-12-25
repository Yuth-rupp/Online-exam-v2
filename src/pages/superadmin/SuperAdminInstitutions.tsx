import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiRequest } from '../../lib/api';
import { EmptyState, StatusText } from '../../components/StateCards';
import { Button, Modal } from '../../components/ui';
import { ConfirmModal } from '../../components/ConfirmModal';
import type { Institution } from '../../types';

const DEMO_DELETE_INST_TOOLTIP = 'Disabled for demo accounts — deleting institutions is locked in demo mode.';

export function SuperAdminInstitutions() {
  const { data, user, token, pushToast, refreshState } = useApp();
  const [instOpen, setInstOpen] = useState(false);
  const [deptOpen, setDeptOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Institution | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [domain, setDomain] = useState('');
  const [location, setLocation] = useState('');

  const [dName, setDName] = useState('');
  const [dCode, setDCode] = useState('');
  const [dHead, setDHead] = useState('');
  const [dInstId, setDInstId] = useState('');

  const isDemoAccount = Boolean(user?.isDemoAccount);

  const handleAddInst = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(
        '/api/institutions',
        {
          method: 'POST',
          body: JSON.stringify({ name, code, domain, location }),
        },
        token
      );
      setInstOpen(false);
      setName('');
      setCode('');
      setDomain('');
      setLocation('');
      await refreshState();
      pushToast({ title: 'Institution Registered', message: `${name} is now active.`, severity: 'success' });
    } catch (err) {
      pushToast({ title: 'Error', message: err instanceof Error ? err.message : 'Unable to create institution.', severity: 'critical' });
    }
  };

  const handleDeleteInst = async () => {
    if (!deleteTarget || isDemoAccount) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/institutions/${deleteTarget.id}`, { method: 'DELETE' }, token);
      setDeleteTarget(null);
      await refreshState();
      pushToast({ title: 'Institution Deleted', message: `${deleteTarget.name} was removed.`, severity: 'info' });
    } catch (err) {
      pushToast({ title: 'Error', message: err instanceof Error ? err.message : 'Unable to delete institution.', severity: 'critical' });
    } finally {
      setDeleting(false);
    }
  };

  const handleAddDept = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(
        '/api/departments',
        {
          method: 'POST',
          body: JSON.stringify({
            name: dName,
            code: dCode,
            headName: dHead,
            institutionId: dInstId || undefined,
          }),
        },
        token
      );
      setDeptOpen(false);
      setDName('');
      setDCode('');
      setDHead('');
      await refreshState();
      pushToast({ title: 'Department Added', message: `${dName} created globally.`, severity: 'success' });
    } catch (err) {
      pushToast({ title: 'Error', message: err instanceof Error ? err.message : 'Unable to add department.', severity: 'critical' });
    }
  };

  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight text-[var(--ink)]">
            Institutions &amp; Departments
          </h1>
          <p className="text-sm text-[var(--muted)] mt-1">
            Register partner universities and oversee academic departments across the platform.
          </p>
        </div>

        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setDInstId(data.institutions[0]?.id || '');
              setDeptOpen(true);
            }}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add Department
          </Button>
          <Button size="sm" onClick={() => setInstOpen(true)}>
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add Institution
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {data.institutions.length === 0 ? (
          <div className="md:col-span-2">
            <EmptyState
              illustration="no_exams"
              title="No institutions yet"
              description="Register your first institution to organize departments, exams, and faculty accounts."
              action={
                <Button size="sm" onClick={() => setInstOpen(true)}>
                  Add Institution
                </Button>
              }
            />
          </div>
        ) : (
          data.institutions.map((inst) => {
            const deptCount = data.departments.filter((d) => d.institutionId === inst.id).length;
            return (
              <div key={inst.id} className="bento-card p-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-mono font-bold bg-[var(--brand-soft)] text-[var(--brand)]">
                    {inst.code}
                  </span>
                  <div className="flex items-center gap-3">
                    <StatusText tone={inst.isActive ? 'emerald' : 'slate'}>
                      {inst.isActive ? 'ACTIVE' : 'PAUSED'}
                    </StatusText>
                    <button
                      type="button"
                      disabled={isDemoAccount}
                      title={isDemoAccount ? DEMO_DELETE_INST_TOOLTIP : `Delete ${inst.name}`}
                      onClick={() => setDeleteTarget(inst)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#E11D48] dark:text-[#FB7185] hover:underline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:no-underline"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Delete
                    </button>
                  </div>
                </div>
                <h2 className="text-base font-bold font-display text-[var(--ink)]">{inst.name}</h2>
                <p className="text-xs text-[var(--muted)] font-mono">
                  {inst.domain} · {inst.location} · {deptCount} {deptCount === 1 ? 'department' : 'departments'}
                </p>
              </div>
            );
          })
        )}
      </div>

      <div className="soft-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface-2)]/60 text-[11px] font-semibold text-[var(--muted)] uppercase tracking-wider">
              <th className="py-3 px-4">Code</th>
              <th className="py-3 px-4">Department</th>
              <th className="py-3 px-4">Institution</th>
              <th className="py-3 px-4">Head</th>
              <th className="py-3 px-4">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)] text-xs">
            {data.departments.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-[var(--muted)]">
                  No departments created yet. Click &ldquo;Add Department&rdquo; to create one.
                </td>
              </tr>
            ) : (
              data.departments.map((d) => (
                <tr key={d.id} className="h-[52px] hover:bg-[var(--surface-2)]/45 transition-colors">
                  <td className="py-3 px-4 font-mono font-semibold text-[var(--brand)]">{d.code}</td>
                  <td className="py-3 px-4 font-semibold text-[var(--ink)]">{d.name}</td>
                  <td className="py-3 px-4 text-[var(--muted)]">
                    {data.institutions.find((i) => i.id === d.institutionId)?.code || '—'}
                  </td>
                  <td className="py-3 px-4 text-[var(--muted)]">{d.headName}</td>
                  <td className="py-3 px-4">
                    <StatusText tone="emerald">ACTIVE</StatusText>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget && !isDemoAccount)}
        title="Delete Institution?"
        description={`Permanently remove ${deleteTarget?.name || ''} (${deleteTarget?.code || ''}) and its linked departments?`}
        confirmLabel="Delete Institution"
        danger
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleDeleteInst()}
      />

      <Modal open={instOpen} onClose={() => setInstOpen(false)} title="Register Institution" size="sm">
        <form onSubmit={handleAddInst} className="space-y-4 text-xs">
          <input
            required
            placeholder="Institution Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="field-input text-xs"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              required
              placeholder="Code (e.g. MIT)"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              className="field-input font-mono text-xs"
            />
            <input
              required
              placeholder="Domain (uni.edu)"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              className="field-input text-xs"
            />
          </div>
          <input
            placeholder="Location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="field-input text-xs"
          />
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" size="sm" onClick={() => setInstOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Create
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={deptOpen} onClose={() => setDeptOpen(false)} title="Add Department" size="sm">
        <form onSubmit={handleAddDept} className="space-y-4 text-xs">
          {data.institutions.length > 0 && (
            <select
              value={dInstId}
              onChange={(e) => setDInstId(e.target.value)}
              className="field-input text-xs"
            >
              <option value="">No institution (optional)</option>
              {data.institutions.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          )}
          <input
            required
            placeholder="Department Name"
            value={dName}
            onChange={(e) => setDName(e.target.value)}
            className="field-input text-xs"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              required
              placeholder="Code (CS)"
              value={dCode}
              onChange={(e) => setDCode(e.target.value.toUpperCase())}
              className="field-input font-mono text-xs"
            />
            <input
              placeholder="Department Head"
              value={dHead}
              onChange={(e) => setDHead(e.target.value)}
              className="field-input text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" size="sm" onClick={() => setDeptOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Create
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
