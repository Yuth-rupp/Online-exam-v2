import React, { useMemo, useState } from 'react';
import { KeyRound, Plus, Search, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiRequest } from '../../lib/api';
import { roleLabel } from '../../lib/utils';
import { ConfirmModal } from '../../components/ConfirmModal';
import { StatusText } from '../../components/StateCards';
import { Button, Modal, Tabs } from '../../components/ui';
import type { SafeUser } from '../../types';

const PAGE_SIZE = 10;

export function AdminUsers() {
  const { data, user, token, globalSearch, pushToast, refreshState } = useApp();
  const [roleFilter, setRoleFilter] = useState<'all' | 'student' | 'teacher' | 'admin'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [deptFilter, setDeptFilter] = useState('all');
  const [localSearch, setLocalSearch] = useState('');
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [deptOpen, setDeptOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SafeUser | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<SafeUser | null>(null);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'student' | 'teacher'>('student');
  const [departmentId, setDepartmentId] = useState('');
  const [mustChange, setMustChange] = useState(false);

  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [deptHead, setDeptHead] = useState('');

  const users = useMemo(() => {
    if (!data) return [];
    const q = (localSearch || globalSearch).trim().toLowerCase();
    return data.users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (deptFilter !== 'all' && (u.departmentId || 'none') !== deptFilter) return false;
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.institutionalId.toLowerCase().includes(q)
      );
    });
  }, [data, roleFilter, statusFilter, deptFilter, localSearch, globalSearch]);

  const totalPages = Math.max(1, Math.ceil(users.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedUsers = useMemo(
    () => users.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [users, safePage]
  );

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ user: SafeUser }>(
        '/api/admin/users',
        {
          method: 'POST',
          body: JSON.stringify({
            firstName,
            lastName,
            email,
            role,
            departmentId: departmentId || undefined,
            mustChangePassword: mustChange,
          }),
        },
        token
      );
      setCreateOpen(false);
      setFirstName('');
      setLastName('');
      setEmail('');
      await refreshState();
      pushToast({ title: 'User Provisioned', message: `Assigned ID ${res.user.institutionalId}.`, severity: 'success' });
    } catch (err) {
      pushToast({ title: 'Failed', message: err instanceof Error ? err.message : 'Unable to create user.', severity: 'critical' });
    }
  };

  const handleToggleForcePassword = async (u: SafeUser) => {
    try {
      await apiRequest(
        `/api/admin/users/${u.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ mustChangePassword: !u.mustChangePassword }),
        },
        token
      );
      await refreshState();
      pushToast({
        title: 'Security Flag Updated',
        message: `${u.fullName}: Force password change ${!u.mustChangePassword ? 'enabled' : 'cleared'}.`,
        severity: 'info',
      });
    } catch (err) {
      pushToast({
        title: 'Update Failed',
        message: err instanceof Error ? err.message : 'Unable to update flag.',
        severity: 'critical',
      });
    }
  };

  const handleConfirmToggleSuspend = async () => {
    if (!suspendTarget) return;
    const u = suspendTarget;
    const next = u.status === 'suspended' ? 'active' : 'suspended';
    try {
      await apiRequest(
        `/api/admin/users/${u.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: next }),
        },
        token
      );
      setSuspendTarget(null);
      await refreshState();
      pushToast({ title: 'Account updated', message: `${u.fullName} is now ${next}.`, severity: 'info' });
    } catch (err) {
      pushToast({
        title: 'Update failed',
        message: err instanceof Error ? err.message : 'Unable to change status.',
        severity: 'critical',
      });
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/admin/users/${deleteTarget.id}`, { method: 'DELETE' }, token);
      setDeleteTarget(null);
      await refreshState();
      pushToast({ title: 'User Removed', message: 'Account deleted.', severity: 'info' });
    } catch (err) {
      pushToast({ title: 'Delete Failed', message: err instanceof Error ? err.message : 'Protected account.', severity: 'critical' });
    }
  };

  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(
        '/api/departments',
        {
          method: 'POST',
          body: JSON.stringify({
            name: deptName,
            code: deptCode,
            headName: deptHead,
            institutionId: user?.institutionId || data?.institutions[0]?.id,
          }),
        },
        token
      );
      setDeptOpen(false);
      setDeptName('');
      setDeptCode('');
      setDeptHead('');
      await refreshState();
      pushToast({ title: 'Department Added', message: `${deptName} created.`, severity: 'success' });
    } catch (err) {
      pushToast({ title: 'Failed', message: err instanceof Error ? err.message : 'Unable to add department.', severity: 'critical' });
    }
  };

  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight text-[var(--ink)]">
            Users &amp; Departments
          </h1>
          <p className="text-sm text-[var(--muted)] mt-1">
            Provision accounts with auto-generated IDs, enforce password resets, and organize departments.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setDeptOpen(true)}>
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            New Department
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Provision User
          </Button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="soft-card p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            value={roleFilter}
            onChange={(val) => {
              setRoleFilter(val as 'all' | 'student' | 'teacher' | 'admin');
              setPage(1);
            }}
            items={[
              { id: 'all', label: 'All' },
              { id: 'student', label: 'Students' },
              { id: 'teacher', label: 'Teachers' },
              { id: 'admin', label: 'Admins' },
            ]}
          />
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | 'active' | 'suspended');
              setPage(1);
            }}
            className="field-input py-2 min-h-[44px] sm:min-h-[36px] text-xs w-auto"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
          <select
            aria-label="Filter by department"
            value={deptFilter}
            onChange={(e) => {
              setDeptFilter(e.target.value);
              setPage(1);
            }}
            className="field-input py-2 min-h-[44px] sm:min-h-[36px] text-xs w-auto"
          >
            <option value="all">All departments</option>
            <option value="none">Global / none</option>
            {data.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} — {d.name}
              </option>
            ))}
          </select>
        </div>
        <div className="relative w-full lg:w-64 shrink-0">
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
            placeholder="Search name, email, or ID..."
            aria-label="Search users"
            className="field-input pl-9 pr-3 py-2 min-h-[44px] sm:min-h-[36px] text-xs"
          />
        </div>
      </div>

      {/* Users Table */}
      <div className="soft-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-[11px] font-semibold text-[var(--muted)]">
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Institutional ID</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-xs">
              {pagedUsers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[var(--muted)]">
                    No users match your filters. Adjust search or click &ldquo;Provision User&rdquo;.
                  </td>
                </tr>
              ) : (
                pagedUsers.map((u) => {
                  const dept = data.departments.find((d) => d.id === u.departmentId);
                  return (
                    <tr
                      key={u.id}
                      className="h-[54px] hover:bg-[var(--surface-2)]/60 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[var(--ink)]">{u.fullName}</p>
                        <p className="text-[11px] text-[var(--muted)]">{u.email}</p>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[var(--ink)]">
                        {u.institutionalId}
                      </td>
                      <td className="py-3 px-4 text-[var(--ink)] font-medium">
                        {roleLabel(u.role)}
                      </td>
                      <td className="py-3 px-4 text-[var(--muted)]">{dept?.code || 'Global'}</td>
                      <td className="py-3 px-4">
                        <StatusText
                          tone={u.status === 'active' ? 'emerald' : u.status === 'suspended' ? 'rose' : 'amber'}
                        >
                          {u.status === 'active' ? 'Active' : u.status === 'suspended' ? 'Suspended' : u.status}
                          {u.mustChangePassword ? ' · Reset required' : ''}
                        </StatusText>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-3">
                        <button
                          type="button"
                          onClick={() => void handleToggleForcePassword(u)}
                          className="inline-flex items-center gap-1 text-[var(--brand)] font-semibold hover:underline cursor-pointer"
                          title="Toggle force password change"
                        >
                          <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                          {u.mustChangePassword ? 'Clear force' : 'Force reset'}
                        </button>
                        {u.role !== 'super_admin' && (
                          <>
                            <button
                              type="button"
                              onClick={() => setSuspendTarget(u)}
                              className="text-[var(--muted)] hover:text-[var(--ink)] hover:underline font-medium cursor-pointer"
                            >
                              {u.status === 'suspended' ? 'Activate' : 'Suspend'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(u)}
                              className="text-[var(--coral-ink)] hover:opacity-80 align-middle cursor-pointer"
                              title="Delete user"
                              aria-label={`Delete ${u.fullName}`}
                            >
                              <Trash2 className="w-3.5 h-3.5 inline" aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="px-4 py-3 border-t border-[var(--border)] bg-[var(--surface-2)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--muted)]">
          <span className="font-mono tabular-nums">
            Showing {users.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, users.length)} of {users.length}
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

      {/* Create User Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Provision User Account" size="sm">
        <form onSubmit={handleCreateUser} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <input
              required
              placeholder="First name"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className="field-input text-xs"
            />
            <input
              required
              placeholder="Last name"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className="field-input text-xs"
            />
          </div>
          <input
            required
            type="email"
            placeholder="Institutional email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="field-input text-xs"
          />
          <div className="grid grid-cols-2 gap-3">
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as 'student' | 'teacher')}
              className="field-input text-xs"
            >
              <option value="student">Student</option>
              <option value="teacher">Teacher</option>
            </select>
            <select
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="field-input text-xs"
            >
              <option value="">No department (optional)</option>
              {data.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-[var(--ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={mustChange}
              onChange={(e) => setMustChange(e.target.checked)}
              className="accent-[var(--brand)] w-4 h-4"
            />
            Require password change on first sign-in
          </label>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Create Account
            </Button>
          </div>
        </form>
      </Modal>

      {/* Department Modal */}
      <Modal open={deptOpen} onClose={() => setDeptOpen(false)} title="Create Department" size="sm">
        <form onSubmit={handleCreateDept} className="space-y-4 text-xs">
          <input
            required
            placeholder="Department name"
            value={deptName}
            onChange={(e) => setDeptName(e.target.value)}
            className="field-input text-xs"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              required
              placeholder="Code (e.g. AI)"
              value={deptCode}
              onChange={(e) => setDeptCode(e.target.value.toUpperCase())}
              className="field-input font-mono text-xs"
            />
            <input
              placeholder="Department head"
              value={deptHead}
              onChange={(e) => setDeptHead(e.target.value)}
              className="field-input text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" size="sm" onClick={() => setDeptOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm">
              Add Department
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(suspendTarget)}
        title={suspendTarget?.status === 'suspended' ? 'Reactivate user account?' : 'Suspend user account?'}
        description={
          suspendTarget?.status === 'suspended'
            ? `Restore access for ${suspendTarget.fullName} (${suspendTarget.institutionalId})?`
            : `Suspend ${suspendTarget?.fullName} (${suspendTarget?.institutionalId})? They will be blocked from signing in until reactivated.`
        }
        confirmLabel={suspendTarget?.status === 'suspended' ? 'Activate account' : 'Suspend account'}
        danger={suspendTarget?.status !== 'suspended'}
        onCancel={() => setSuspendTarget(null)}
        onConfirm={() => void handleConfirmToggleSuspend()}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete user account?"
        description={`Remove ${deleteTarget?.fullName} (${deleteTarget?.institutionalId}) permanently from the institution?`}
        confirmLabel="Delete account"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleDeleteUser()}
      />
    </div>
  );
}

