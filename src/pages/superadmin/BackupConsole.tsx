import React, { useState } from 'react';
import { DatabaseBackup, Download, RotateCcw, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiRequest, resolveApiUrl } from '../../lib/api';
import { formatDateTime } from '../../lib/utils';
import { ConfirmModal } from '../../components/ConfirmModal';
import { EmptyState, StatusText } from '../../components/StateCards';
import { Badge, Button, Modal } from '../../components/ui';
import type { BackupSnapshot } from '../../types';

const DEMO_DELETE_TOOLTIP = 'Disabled for demo accounts — deleting backups is locked in demo mode.';

export function BackupConsole() {
  const { data, user, token, jobProgress, pushToast, refreshState } = useApp();
  const [label, setLabel] = useState('Pre-Finals Snapshot');
  const [triggering, setTriggering] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<BackupSnapshot | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BackupSnapshot | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmText, setConfirmText] = useState('');

  const isDemoAccount = Boolean(user?.isDemoAccount);

  const handleTriggerBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setTriggering(true);
    try {
      await apiRequest(
        '/api/backups/trigger',
        {
          method: 'POST',
          body: JSON.stringify({ label }),
        },
        token
      );
      pushToast({
        title: 'Backup Job Started',
        message: 'Live SQLite snapshot stages streaming now.',
        severity: 'info',
      });
    } catch (err) {
      pushToast({
        title: 'Failed',
        message: err instanceof Error ? err.message : 'Unable to start backup.',
        severity: 'critical',
      });
    } finally {
      setTriggering(false);
    }
  };

  const handleDownloadSnapshot = async (snapshot: BackupSnapshot) => {
    if (!token) return;
    setDownloadingId(snapshot.id);
    try {
      const res = await fetch(resolveApiUrl(`/api/backups/${snapshot.id}/download`), {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        let message = 'Unable to download snapshot.';
        try {
          const errJson = (await res.json()) as { error?: { message?: string }; message?: string };
          message = errJson.error?.message || errJson.message || message;
        } catch {
          // Ignore non-JSON error
        }
        throw new Error(message);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `examshield-${snapshot.id}.sqlite`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      pushToast({
        title: 'Snapshot Downloaded',
        message: `Saved examshield-${snapshot.id}.sqlite (${snapshot.checksum}).`,
        severity: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Download Failed',
        message: err instanceof Error ? err.message : 'Unable to download backup.',
        severity: 'critical',
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleRestore = async () => {
    if (!restoreTarget) return;
    if (confirmText.trim().toUpperCase() !== 'RESTORE') {
      pushToast({
        title: 'Confirmation Required',
        message: 'Type RESTORE to run checksum and SQLite integrity verification.',
        severity: 'warning',
      });
      return;
    }
    try {
      await apiRequest(`/api/backups/${restoreTarget.id}/restore`, { method: 'POST' }, token);
      setRestoreTarget(null);
      setConfirmText('');
      await refreshState();
      pushToast({
        title: 'Integrity Verification Started',
        message: `Checking SHA-256 checksum and SQLite integrity for ${restoreTarget.label}...`,
        severity: 'info',
      });
    } catch (err) {
      await refreshState();
      pushToast({
        title: 'Verification Failed',
        message: err instanceof Error ? err.message : 'Unable to verify backup archive.',
        severity: 'critical',
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDemoAccount) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/backups/${deleteTarget.id}`, { method: 'DELETE' }, token);
      setDeleteTarget(null);
      await refreshState();
      pushToast({ title: 'Snapshot Deleted', message: 'Backup archive removed.', severity: 'info' });
    } catch (err) {
      pushToast({
        title: 'Failed',
        message: err instanceof Error ? err.message : 'Unable to delete snapshot.',
        severity: 'critical',
      });
    } finally {
      setDeleting(false);
    }
  };

  if (!data) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--ink)]">
          Backups &amp; Recovery
        </h1>
        <p className="text-sm text-[var(--muted)] mt-1">
          Create downloadable <code className="font-mono text-xs">.sqlite</code> snapshots with SHA-256 verification.
        </p>
      </div>

      <form onSubmit={handleTriggerBackup} className="bento-card p-5 flex flex-col sm:flex-row gap-3">
        <input
          required
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Snapshot label..."
          aria-label="Backup snapshot label"
          className="field-input flex-1 text-xs"
        />
        <Button type="submit" loading={triggering} className="whitespace-nowrap">
          <DatabaseBackup className="w-4 h-4" aria-hidden="true" />
          Trigger Live Backup
        </Button>
      </form>

      {jobProgress && (
        <div className="bento-card border-[var(--brand)]/35 ambient-glow p-5 space-y-2.5">
          <div className="flex items-center justify-between text-xs gap-2">
            <div className="flex items-center gap-2">
              <Badge variant="lime" dot>
                {jobProgress.type}
              </Badge>
              <span className="font-bold text-[var(--ink)] uppercase">
                {jobProgress.stage}
              </span>
            </div>
            <span className="font-mono font-bold tabular-nums text-[var(--brand)]">
              {jobProgress.progress}%
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
            <div
              className="h-full bg-[var(--brand)] rounded-full transition-all duration-500"
              style={{ width: `${jobProgress.progress}%` }}
            />
          </div>
          <p className="text-xs text-[var(--muted)]">{jobProgress.detail}</p>
        </div>
      )}

      {data.backups.length === 0 ? (
        <EmptyState
          illustration="clean_audit"
          title="No snapshots created yet"
          description="Enter a snapshot label above and trigger a live SQLite backup with SHA-256 verification."
        />
      ) : (
        <div className="soft-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-2)]/60 text-[11px] font-semibold text-[var(--muted)] uppercase tracking-wider">
                <th className="py-3 px-4">Snapshot</th>
                <th className="py-3 px-4">SHA-256 Checksum</th>
                <th className="py-3 px-4">Size</th>
                <th className="py-3 px-4">Created</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-xs">
              {data.backups.map((b) => (
                <tr key={b.id} className="h-[52px] hover:bg-[var(--surface-2)]/45 transition-colors">
                  <td className="py-3 px-4">
                    <p className="font-semibold text-[var(--ink)]">{b.label}</p>
                    <p className="text-[11px] text-[var(--muted)] tabular-nums">
                      {b.tablesCount} tables · {b.createdBy}
                    </p>
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-[var(--muted)]">{b.checksum}</td>
                  <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap text-[var(--ink)]">
                    {b.sizeMb} MB
                  </td>
                  <td className="py-3 px-4 text-[var(--muted)] whitespace-nowrap">
                    {formatDateTime(b.createdAt)}
                  </td>
                  <td className="py-3 px-4">
                    <StatusText tone={b.status === 'completed' ? 'emerald' : b.status === 'orphaned' ? 'amber' : 'rose'}>
                      {b.status.toUpperCase()}
                    </StatusText>
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap space-x-3">
                    {b.status === 'completed' && b.backupFile && (
                      <button
                        type="button"
                        disabled={downloadingId === b.id}
                        onClick={() => void handleDownloadSnapshot(b)}
                        className="inline-flex items-center gap-1 text-[#047857] dark:text-[#34D399] font-semibold hover:underline cursor-pointer disabled:opacity-60"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        {downloadingId === b.id ? 'Downloading...' : 'Download'}
                      </button>
                    )}
                    {b.status === 'completed' && (
                      <button
                        type="button"
                        onClick={() => {
                          setRestoreTarget(b);
                          setConfirmText('');
                        }}
                        className="inline-flex items-center gap-1 text-[var(--brand)] font-semibold hover:underline cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        Verify
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isDemoAccount}
                      title={isDemoAccount ? DEMO_DELETE_TOOLTIP : 'Delete backup snapshot'}
                      onClick={() => setDeleteTarget(b)}
                      className="inline-flex items-center gap-1 text-[#E11D48] dark:text-[#FB7185] hover:underline font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:no-underline"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={Boolean(restoreTarget)}
        onClose={() => setRestoreTarget(null)}
        title="Verify Restore Snapshot"
        size="sm"
      >
        {restoreTarget && (
          <div className="space-y-4">
            <p className="text-xs text-[var(--muted)] leading-relaxed">
              Type <span className="font-mono font-bold text-[var(--ink)]">RESTORE</span> to run a real
              SHA-256 checksum and SQLite integrity check on &ldquo;{restoreTarget.label}&rdquo; ({restoreTarget.checksum}).
            </p>
            <input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="Type RESTORE"
              aria-label="Type RESTORE to confirm"
              className="field-input font-mono uppercase text-xs"
            />
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" size="sm" onClick={() => setRestoreTarget(null)}>
                Cancel
              </Button>
              <Button type="button" variant="danger" size="sm" onClick={() => void handleRestore()}>
                Verify Restore
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Backup Snapshot?"
        description={`Permanently remove "${deleteTarget?.label || ''}" (${deleteTarget?.checksum || ''})? This archive cannot be recovered once deleted.`}
        confirmLabel="Delete Snapshot"
        danger
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
