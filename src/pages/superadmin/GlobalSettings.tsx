import React, { useEffect, useState } from 'react';
import { AlertTriangle, Lock, RotateCcw, Save, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiRequest } from '../../lib/api';
import { formatDateTime } from '../../lib/utils';
import { Button, Modal } from '../../components/ui';
import type { AppDataPayload, GlobalSettings as GlobalSettingsType } from '../../types';

const DEMO_LOCK_TOOLTIP = 'Disabled for demo accounts — destructive super-admin actions are locked in demo mode.';

export function GlobalSettings() {
  const {
    data,
    user,
    token,
    authStatus,
    pushToast,
    refreshState,
    refreshAuthStatus,
    applyAuthPayload,
    clearSessionForReset,
  } = useApp();
  const [form, setForm] = useState<GlobalSettingsType | null>(data?.globalSettings || null);
  const [saving, setSaving] = useState(false);

  const [resetOpen, setResetOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [resetting, setResetting] = useState(false);

  const [demoResetOpen, setDemoResetOpen] = useState(false);
  const [demoResetting, setDemoResetting] = useState(false);

  const isDemoAccount = Boolean(user?.isDemoAccount);
  const demoModeEnabled = Boolean(authStatus?.demoModeEnabled);

  useEffect(() => {
    if (data?.globalSettings) setForm(data.globalSettings);
  }, [data?.globalSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form || isDemoAccount) return;
    setSaving(true);
    try {
      await apiRequest('/api/global-settings', { method: 'PATCH', body: JSON.stringify(form) }, token);
      await refreshState();
      pushToast({ title: 'Settings Saved', message: 'Global platform configuration updated.', severity: 'success' });
    } catch (err) {
      pushToast({
        title: 'Error',
        message: err instanceof Error ? err.message : 'Unable to save global settings.',
        severity: 'critical',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetDemo = async () => {
    setDemoResetting(true);
    try {
      const res = await apiRequest<AppDataPayload & { token: string }>(
        '/api/superadmin/reset-demo',
        { method: 'POST' },
        token
      );
      applyAuthPayload(res, 'superadmin-settings');
      await refreshAuthStatus();
      setDemoResetOpen(false);
      pushToast({
        title: 'Demo Data Reset',
        message: 'Sample institutions, courses, exams, sessions, and submissions have been restored.',
        severity: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Demo Reset Failed',
        message: err instanceof Error ? err.message : 'Unable to reset demo data.',
        severity: 'critical',
      });
    } finally {
      setDemoResetting(false);
    }
  };

  const handleResetAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (confirmText !== 'RESET ALL DATA' || isDemoAccount) return;
    setResetting(true);
    try {
      await apiRequest(
        '/api/superadmin/reset-all',
        { method: 'POST', body: JSON.stringify({ confirmText }) },
        token
      );
      setResetOpen(false);
      setConfirmText('');
      clearSessionForReset();
      pushToast({
        title: 'All Data Cleared',
        message: 'Database reset to 0 rows. Create the first Super Admin account to re-initialize.',
        severity: 'warning',
      });
    } catch (err) {
      pushToast({
        title: 'Reset Failed',
        message: err instanceof Error ? err.message : 'Unable to reset database.',
        severity: 'critical',
      });
    } finally {
      setResetting(false);
    }
  };

  if (!form) return null;

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight text-[var(--ink)]">
          Global System Settings
        </h1>
        <p className="text-sm text-[var(--muted)] mt-1">
          Configure platform branding, maintenance mode, default exam thresholds, and alert channels.
        </p>
      </div>

      {isDemoAccount && (
        <div
          role="status"
          className="p-4 rounded-2xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 flex items-start gap-3 text-xs text-[#B45309] dark:text-[#FBBF24]"
        >
          <Lock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">Demo account safeguard active</p>
            <p className="mt-0.5 leading-relaxed opacity-90">
              Changing global security settings, deleting backups or institutions, and full database wipes are disabled for demo accounts.
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSave} className="soft-card p-6 space-y-5 text-xs">
        <div>
          <label htmlFor="platform-name" className="block font-semibold text-[var(--ink)] mb-1.5">
            Platform Name
          </label>
          <input
            id="platform-name"
            disabled={isDemoAccount}
            value={form.platformName}
            onChange={(e) => setForm({ ...form, platformName: e.target.value })}
            className="field-input text-sm disabled:opacity-60"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="default-pass" className="block font-semibold text-[var(--ink)] mb-1.5">
              Default Passing %
            </label>
            <input
              id="default-pass"
              type="number"
              min={10}
              max={100}
              disabled={isDemoAccount}
              value={form.defaultPassingPercent}
              onChange={(e) => setForm({ ...form, defaultPassingPercent: Number(e.target.value) })}
              className="field-input font-mono text-xs disabled:opacity-60"
            />
          </div>
          <div>
            <label htmlFor="default-tabs" className="block font-semibold text-[var(--ink)] mb-1.5">
              Default Tab Switch Limit
            </label>
            <input
              id="default-tabs"
              type="number"
              min={1}
              max={10}
              disabled={isDemoAccount}
              value={form.defaultTabSwitchLimit}
              onChange={(e) => setForm({ ...form, defaultTabSwitchLimit: Number(e.target.value) })}
              className="field-input font-mono text-xs disabled:opacity-60"
            />
          </div>
          <div>
            <label htmlFor="default-poll" className="block font-semibold text-[var(--ink)] mb-1.5">
              Default Poll Interval (s)
            </label>
            <input
              id="default-poll"
              type="number"
              min={5}
              max={60}
              disabled={isDemoAccount}
              value={form.defaultFramePollSeconds}
              onChange={(e) => setForm({ ...form, defaultFramePollSeconds: Number(e.target.value) })}
              className="field-input font-mono text-xs disabled:opacity-60"
            />
          </div>
        </div>

        <div className="space-y-2.5 pt-2 border-t border-[var(--border)]">
          {[
            { key: 'publicRegistrationEnabled', label: 'Allow public registration for Student and Teacher accounts' },
            { key: 'maintenanceMode', label: 'Enable Maintenance Mode banner for non-admin roles' },
            { key: 'emailAlertsEnabled', label: 'Email notification dispatch channel' },
            { key: 'telegramAlertsEnabled', label: 'Telegram bot alert dispatch channel' },
            { key: 'webhookAlertsEnabled', label: 'External SIEM webhook streaming' },
          ].map((item) => {
            const k = item.key as keyof GlobalSettingsType;
            return (
              <label
                key={k}
                title={isDemoAccount ? DEMO_LOCK_TOOLTIP : undefined}
                className={`flex items-center justify-between p-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/40 ${
                  isDemoAccount ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                }`}
              >
                <span className="font-medium text-[var(--ink)]">{item.label}</span>
                <input
                  type="checkbox"
                  disabled={isDemoAccount}
                  checked={Boolean(form[k])}
                  onChange={(e) => setForm({ ...form, [k]: e.target.checked })}
                  className="accent-[var(--brand)] w-4 h-4"
                />
              </label>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            size="sm"
            loading={saving}
            disabled={isDemoAccount}
            title={isDemoAccount ? DEMO_LOCK_TOOLTIP : undefined}
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            Save Global Settings
          </Button>
          {isDemoAccount && (
            <span className="text-[11px] text-[var(--muted)]">Disabled for demo accounts</span>
          )}
        </div>
      </form>

      {demoModeEnabled && (
        <section className="soft-card border-[var(--brand)]/35 p-6 space-y-3">
          <div className="flex items-start gap-3">
            <RotateCcw className="w-5 h-5 text-[var(--brand)] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1 flex-1">
              <h2 className="text-sm font-bold font-display text-[var(--ink)]">
                Demo Instance — Reset Demo Data
              </h2>
              <p className="text-xs text-[var(--muted)] leading-relaxed">
                Restores the sample institution, departments, courses, exams, active sessions, submissions, and four demo accounts to a clean baseline. Auto-resets every {authStatus?.demoResetIntervalHours || 6} hours.
              </p>
              {authStatus?.demoNextResetAt && (
                <p className="text-[11px] text-[var(--muted)] font-mono tabular-nums">
                  Next scheduled auto-reset: {formatDateTime(authStatus.demoNextResetAt)}
                </p>
              )}
            </div>
          </div>
          <div className="pt-1">
            <Button size="sm" onClick={() => setDemoResetOpen(true)}>
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset demo data
            </Button>
          </div>
        </section>
      )}

      {/* Danger Zone */}
      <section className="soft-card border-[#F43F5E]/35 p-6 space-y-3">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-[#F43F5E] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1 flex-1">
            <h2 className="text-sm font-bold font-display text-[#BE123C] dark:text-[#FB7185]">
              Danger Zone — Reset All Data
            </h2>
            <p className="text-xs text-[var(--muted)] leading-relaxed">
              Permanently wipes every user, institution, department, course, exam, question, session, submission, support ticket, audit log, and backup snapshot back to 0 rows.
            </p>
          </div>
        </div>
        <div className="pt-1 flex flex-wrap items-center gap-3">
          <Button
            variant="danger"
            size="sm"
            disabled={isDemoAccount}
            title={isDemoAccount ? DEMO_LOCK_TOOLTIP : undefined}
            onClick={() => {
              setConfirmText('');
              setResetOpen(true);
            }}
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Reset All Data
          </Button>
          {isDemoAccount && (
            <span className="text-[11px] text-[var(--muted)]">
              Use &ldquo;Reset demo data&rdquo; above instead
            </span>
          )}
        </div>
      </section>

      <Modal open={demoResetOpen} onClose={() => setDemoResetOpen(false)} title="Reset demo data?" size="sm">
        <div className="space-y-4 text-xs">
          <p className="text-[var(--muted)] leading-relaxed">
            This restores the demo dataset back to its original seeded state and ends other active demo sessions.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setDemoResetOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" loading={demoResetting} onClick={() => void handleResetDemo()}>
              Reset demo data
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={resetOpen && !isDemoAccount}
        onClose={() => setResetOpen(false)}
        title="Confirm Full Database Reset"
        size="sm"
      >
        <form onSubmit={handleResetAll} className="space-y-4 text-xs">
          <p className="text-[var(--muted)] leading-relaxed">
            This action cannot be undone. Type{' '}
            <span className="font-mono font-bold text-[var(--ink)]">RESET ALL DATA</span> below to
            wipe all tables back to 0 rows.
          </p>
          <input
            autoFocus
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="RESET ALL DATA"
            className="field-input font-mono text-xs"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => setResetOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="danger"
              size="sm"
              loading={resetting}
              disabled={confirmText !== 'RESET ALL DATA'}
            >
              Wipe Database
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
