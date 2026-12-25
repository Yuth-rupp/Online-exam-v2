import { useState } from 'react';
import { ArrowRight, GraduationCap, Shield, ShieldCheck, UserCheck } from 'lucide-react';
import { useApp, type DemoAccountSummary } from '../context/AppContext';
import { apiRequest } from '../lib/api';
import type { AppDataPayload, UserRole } from '../types';

const ROLE_META: Record<UserRole, { label: string; icon: typeof GraduationCap }> = {
  student: { label: 'Student', icon: GraduationCap },
  teacher: { label: 'Teacher', icon: UserCheck },
  admin: { label: 'Admin', icon: Shield },
  super_admin: { label: 'Super Admin', icon: ShieldCheck },
};

interface DemoRolePanelProps {
  onSignedIn?: () => void;
}

export function DemoRolePanel({ onSignedIn }: DemoRolePanelProps) {
  const { authStatus, applyAuthPayload, pushToast } = useApp();
  const [busyRole, setBusyRole] = useState<UserRole | null>(null);
  const [error, setError] = useState('');

  if (!authStatus?.demoModeEnabled || !authStatus.demoAccounts || authStatus.demoAccounts.length === 0) {
    return null;
  }

  const accounts: DemoAccountSummary[] = authStatus.demoAccounts;

  const handleDemoSwitch = async (role: UserRole) => {
    setBusyRole(role);
    setError('');
    try {
      const res = await apiRequest<AppDataPayload & { token: string }>('/api/auth/demo-switch', {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      applyAuthPayload(res);
      onSignedIn?.();
      pushToast({
        title: 'Demo Session Active',
        message: `Signed in as ${res.user.fullName} (${ROLE_META[role].label}).`,
        severity: 'info',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start demo session.');
    } finally {
      setBusyRole(null);
    }
  };

  return (
    <section
      id="demo-accounts"
      aria-label="Try a demo account"
      className="pt-4 border-t border-[var(--border)] space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-[var(--ink)]">Quick demo preview</p>
        <span className="text-[11px] font-medium text-[var(--muted)]">Resets automatically</span>
      </div>

      {error && (
        <div
          role="alert"
          className="p-2.5 rounded-xl border border-[#F43F5E]/30 bg-[#F43F5E]/10 text-[#E11D48] dark:text-[#FB7185] text-xs font-medium"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        {accounts.map((acct) => {
          const meta = ROLE_META[acct.role];
          const Icon = meta.icon;
          const isLoading = busyRole === acct.role;
          return (
            <button
              key={acct.id}
              type="button"
              disabled={busyRole !== null}
              onClick={() => void handleDemoSwitch(acct.role)}
              className="group text-left px-3 py-2 min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 hover:border-[var(--brand-border)] hover:bg-[var(--brand-soft)] transition-all duration-150 disabled:opacity-60 flex items-center justify-between gap-2 cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Icon className="w-3.5 h-3.5 text-[var(--brand)] shrink-0" aria-hidden="true" />
                <span className="text-xs font-semibold text-[var(--ink)] truncate">
                  {isLoading ? 'Opening...' : meta.label}
                </span>
              </div>
              <ArrowRight
                className="w-3.5 h-3.5 text-[var(--muted)] group-hover:text-[var(--brand)] group-hover:translate-x-0.5 transition-all shrink-0"
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>
    </section>
  );
}
