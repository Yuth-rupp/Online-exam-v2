import { logger } from '../logger.ts';
import { appendAuditLog, getRepository, getState, newId, saveBackupRecord } from '../store.ts';
import type { BackupSnapshot } from '../types.ts';

export const DAILY_BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
const CHECK_INTERVAL_MS = 60 * 60 * 1000; // Check hourly
const DAILY_BACKUP_PREFIX = 'Daily Automatic Backup';
const DEFAULT_RETENTION = 14;

let dailyBackupTimer: ReturnType<typeof setInterval> | null = null;

export interface DailyBackupOptions {
  maxAgeMs?: number;
  keepCount?: number;
  nowMs?: number;
  force?: boolean;
}

/**
 * Creates an automatic SQLite snapshot when no completed backup exists within `maxAgeMs`.
 * Retains up to `keepCount` daily automatic backups and skips empty installs.
 */
export function ensureDailyBackupIfDue(options: DailyBackupOptions = {}): BackupSnapshot | null {
  const maxAgeMs = options.maxAgeMs ?? DAILY_BACKUP_INTERVAL_MS;
  const keepCount = options.keepCount ?? DEFAULT_RETENTION;
  const nowMs = options.nowMs ?? Date.now();
  const state = getState();
  const repo = getRepository();

  if (state.users.length === 0 || !repo.createBackupSnapshotFile) {
    return null;
  }

  if (!options.force) {
    const latestCompleted = state.backups
      .filter((b) => b.status === 'completed')
      .map((b) => Date.parse(b.createdAt))
      .filter((ts) => Number.isFinite(ts))
      .sort((a, b) => b - a)[0];

    if (latestCompleted !== undefined && nowMs - latestCompleted < maxAgeMs) {
      return null;
    }
  }

  const snapshotId = newId('bkp');
  const dateLabel = new Date(nowMs).toISOString().slice(0, 10);
  const meta = repo.createBackupSnapshotFile(snapshotId);
  const snapshot: BackupSnapshot = {
    id: snapshotId,
    label: `${DAILY_BACKUP_PREFIX} (${dateLabel})`,
    sizeMb: meta.sizeMb,
    checksum: meta.checksum,
    status: 'completed',
    tablesCount: meta.tablesCount,
    backupFile: meta.fileName,
    createdBy: 'System Scheduler',
    createdAt: new Date(nowMs).toISOString(),
  };

  state.backups.unshift(snapshot);
  saveBackupRecord(snapshot);

  // Prune old daily automatic backups beyond retention window
  const autoBackups = state.backups
    .filter((b) => b.label.startsWith(DAILY_BACKUP_PREFIX))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  for (const stale of autoBackups.slice(keepCount)) {
    if (stale.backupFile) repo.deleteBackupFile?.(stale.backupFile);
    repo.deleteBackupRow?.(stale.id);
    state.backups = state.backups.filter((b) => b.id !== stale.id);
  }

  appendAuditLog({
    actorId: null,
    actorName: 'System Scheduler',
    role: 'system',
    action: 'BACKUP_DAILY_AUTO_COMPLETED',
    targetModel: 'BackupSnapshot',
    targetId: snapshot.id,
    summary: `Created automatic backup "${snapshot.label}" (${snapshot.sizeMb} MB).`,
    ipAddress: 'system',
    payload: { checksum: snapshot.checksum, backupFile: snapshot.backupFile, tablesCount: snapshot.tablesCount },
  });

  logger.info('daily_backup_completed', {
    id: snapshot.id,
    sizeMb: snapshot.sizeMb,
    checksum: snapshot.checksum,
  });

  return snapshot;
}

export function startDailyBackupScheduler(): void {
  if (dailyBackupTimer) clearInterval(dailyBackupTimer);

  // Run initial check shortly after boot without blocking startup
  setTimeout(() => {
    try {
      ensureDailyBackupIfDue();
    } catch (err) {
      logger.warn('daily_backup_failed', {
        message: err instanceof Error ? err.message : 'Unable to run daily backup check.',
      });
    }
  }, 5_000).unref?.();

  dailyBackupTimer = setInterval(() => {
    try {
      ensureDailyBackupIfDue();
    } catch (err) {
      logger.warn('daily_backup_failed', {
        message: err instanceof Error ? err.message : 'Unable to run scheduled daily backup.',
      });
    }
  }, CHECK_INTERVAL_MS);
  dailyBackupTimer.unref?.();
}

export function stopDailyBackupScheduler(): void {
  if (dailyBackupTimer) {
    clearInterval(dailyBackupTimer);
    dailyBackupTimer = null;
  }
}
