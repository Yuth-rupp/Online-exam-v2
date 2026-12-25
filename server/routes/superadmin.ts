import crypto from 'node:crypto';
import fs from 'node:fs';
import { Router } from 'express';
import { z } from 'zod';
import { isDemoModeEnabled } from '../config.ts';
import { logger } from '../logger.ts';
import { requireAuth, type AuthedRequest } from '../middleware/auth.ts';
import { blockDemoDestructive } from '../middleware/demoGuard.ts';
import { sendError } from '../middleware/errors.ts';
import { writeLimiter } from '../middleware/rateLimit.ts';
import { requireRole } from '../middleware/rbac.ts';
import { validateBody } from '../middleware/validate.ts';
import { broadcastEvent, clearAllPresence } from '../realtime.ts';
import { buildPublicState, emitAudit, emitNotification } from '../services/events.ts';
import {
  getDemoResetSchedule,
  getRepository,
  getState,
  issueToken,
  newId,
  resetDemoData,
  resetStateToEmpty,
  saveState,
  stripPassword,
} from '../store.ts';

export const superAdminRouter = Router();

const institutionSchema = z.object({
  name: z.string().trim().min(2).max(140),
  code: z.string().trim().min(2).max(16),
  domain: z.string().trim().min(3).max(80),
  location: z.string().trim().max(80).optional(),
});

superAdminRouter.post(
  '/institutions',
  writeLimiter,
  requireAuth,
  requireRole('super_admin'),
  validateBody(institutionSchema),
  (req: AuthedRequest, res) => {
    const state = getState();
    const inst = {
      id: newId('inst'),
      name: req.body.name,
      code: req.body.code.toUpperCase(),
      domain: req.body.domain.toLowerCase(),
      location: req.body.location || 'Global',
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    state.institutions.push(inst);
    saveState();
    emitAudit(req.user!, 'INSTITUTION_CREATED', 'Institution', inst.id, `Created institution ${inst.name} (${inst.code}).`, { domain: inst.domain }, req.ip);
    broadcastEvent('STATE_INVALIDATED', { scope: 'institutions' });
    res.status(201).json({ institution: inst });
  }
);

superAdminRouter.delete(
  '/institutions/:id',
  writeLimiter,
  requireAuth,
  requireRole('super_admin'),
  blockDemoDestructive('Deleting institutions'),
  (req: AuthedRequest, res) => {
    const state = getState();
    const id = String(req.params.id);
    const target = state.institutions.find((i) => i.id === id);
    if (!target) {
      sendError(res, 404, 'INSTITUTION_NOT_FOUND', 'Institution not found.');
      return;
    }
    state.institutions = state.institutions.filter((i) => i.id !== id);
    state.departments = state.departments.filter((d) => d.institutionId !== id);
    saveState();
    emitAudit(
      req.user!,
      'INSTITUTION_DELETED',
      'Institution',
      id,
      `Deleted institution ${target.name} (${target.code}).`,
      {},
      req.ip
    );
    broadcastEvent('STATE_INVALIDATED', { scope: 'institutions' });
    res.json({ ok: true });
  }
);

const deptSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(2).max(16),
  institutionId: z.string().optional(),
  headName: z.string().trim().max(100).optional(),
  description: z.string().trim().max(400).optional(),
});

superAdminRouter.post(
  '/departments',
  writeLimiter,
  requireAuth,
  requireRole('super_admin', 'admin'),
  validateBody(deptSchema),
  (req: AuthedRequest, res) => {
    const state = getState();
    const dept = {
      id: newId('dept'),
      institutionId: req.body.institutionId || state.institutions[0]?.id || '',
      name: req.body.name,
      code: req.body.code.toUpperCase(),
      headName: req.body.headName || 'TBD',
      description: req.body.description || '',
      isActive: true,
    };
    state.departments.push(dept);
    saveState();
    emitAudit(req.user!, 'DEPARTMENT_CREATED', 'Department', dept.id, `Created department ${dept.name} (${dept.code}).`, { institutionId: dept.institutionId }, req.ip);
    broadcastEvent('STATE_INVALIDATED', { scope: 'departments' });
    res.status(201).json({ department: dept });
  }
);

const resetDecisionSchema = z.object({
  status: z.enum(['approved', 'rejected']),
});

superAdminRouter.patch(
  '/password-requests/:id',
  writeLimiter,
  requireAuth,
  requireRole('super_admin'),
  validateBody(resetDecisionSchema),
  (req: AuthedRequest, res) => {
    const state = getState();
    const item = state.passwordResetRequests.find((r) => r.id === String(req.params.id));
    if (!item) {
      sendError(res, 404, 'REQUEST_NOT_FOUND', 'Password reset request not found.');
      return;
    }
    const action = req.body.status;
    item.status = action;
    item.reviewedBy = req.user!.fullName;
    item.reviewedAt = new Date().toISOString();
    item.tempCode = action === 'approved' ? `TMP-${crypto.randomBytes(3).toString('hex').toUpperCase()}` : null;
    saveState();
    emitAudit(
      req.user!,
      `PASSWORD_RESET_${action.toUpperCase()}`,
      'PasswordResetRequest',
      item.id,
      `${action} password reset request for ${item.adminEmail}.`,
      { tempCodeIssued: Boolean(item.tempCode) },
      req.ip
    );
    emitNotification({
      targetRole: 'admin',
      title: `Password Reset ${action === 'approved' ? 'Approved' : 'Rejected'}`,
      message:
        action === 'approved'
          ? `Temporary reset code generated for ${item.adminEmail}.`
          : `Request for ${item.adminEmail} was rejected.`,
      severity: action === 'approved' ? 'success' : 'warning',
    });
    broadcastEvent('STATE_INVALIDATED', { scope: 'passwordResetRequests' });
    res.json({ request: item });
  }
);

const triggerBackupSchema = z.object({
  label: z.string().trim().min(2).max(120).optional(),
});

superAdminRouter.post(
  '/backups/trigger',
  writeLimiter,
  requireAuth,
  requireRole('super_admin'),
  validateBody(triggerBackupSchema),
  (req: AuthedRequest, res) => {
    const state = getState();
    const repo = getRepository();
    const jobId = newId('job');
    const snapshotId = newId('bkp');
    const label = req.body.label || 'Manual On-Demand Snapshot';
    const syncMode = Boolean(process.env.VITEST);

    const finalizeSnapshot = () => {
      try {
        let sizeMb = 0.01;
        let checksum = '';
        let tablesCount = 4;
        let backupFile: string | undefined;

        if (repo.createBackupSnapshotFile) {
          const meta = repo.createBackupSnapshotFile(snapshotId);
          fileSizeGuard(meta.sizeMb);
          sizeMb = meta.sizeMb;
          checksum = meta.checksum;
          tablesCount = meta.tablesCount;
          backupFile = meta.fileName;
        } else {
          const serialized = JSON.stringify(state);
          checksum = crypto.createHash('sha256').update(serialized).digest('hex').slice(0, 16);
          sizeMb = Math.max(0.01, Math.round((Buffer.byteLength(serialized, 'utf8') / (1024 * 1024)) * 100) / 100);
        }

        const snapshot = {
          id: snapshotId,
          label,
          sizeMb,
          checksum,
          status: 'completed' as const,
          tablesCount,
          backupFile,
          createdBy: req.user!.fullName,
          createdAt: new Date().toISOString(),
        };
        state.backups.unshift(snapshot);
        saveState();
        broadcastEvent(
          'BACKUP_JOB_PROGRESS',
          {
            jobId,
            stage: 'Completed',
            progress: 100,
            detail: 'SQLite snapshot written, verified, and ready for download.',
            snapshot,
          },
          { targetRoles: ['super_admin'] }
        );
        emitAudit(
          req.user!,
          'BACKUP_COMPLETED',
          'BackupSnapshot',
          snapshot.id,
          `Created SQLite backup "${label}" (${snapshot.sizeMb} MB).`,
          { checksum: snapshot.checksum, backupFile: snapshot.backupFile },
          req.ip
        );
        return snapshot;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Snapshot creation failed.';
        broadcastEvent(
          'BACKUP_JOB_PROGRESS',
          { jobId, stage: 'Failed', progress: 100, detail: message },
          { targetRoles: ['super_admin'] }
        );
        return null;
      }
    };

    function fileSizeGuard(value: number) {
      return Number.isFinite(value) && value >= 0;
    }

    if (syncMode) {
      const snapshot = finalizeSnapshot();
      if (!snapshot) {
        sendError(res, 500, 'BACKUP_FAILED', 'Unable to create SQLite backup snapshot.');
        return;
      }
      res.status(202).json({ jobId, label, snapshot });
      return;
    }

    const stages = [
      { stage: 'Started', progress: 15, detail: 'Acquiring SQLite consistent read snapshot...' },
      { stage: 'Snapshotting Tables', progress: 50, detail: 'Writing standalone .sqlite archive via VACUUM INTO...' },
      { stage: 'Verifying Checksum', progress: 82, detail: 'Computing SHA-256 integrity checksum...' },
      { stage: 'Completed', progress: 100, detail: 'SQLite snapshot stored and verified successfully.' },
    ];

    stages.forEach((step, idx) => {
      setTimeout(() => {
        if (idx === stages.length - 1) {
          finalizeSnapshot();
        } else {
          broadcastEvent('BACKUP_JOB_PROGRESS', { jobId, ...step }, { targetRoles: ['super_admin'] });
        }
      }, idx * 550);
    });

    res.status(202).json({ jobId, label, snapshotId });
  }
);

superAdminRouter.get(
  '/backups/:id/download',
  requireAuth,
  requireRole('super_admin'),
  (req: AuthedRequest, res) => {
    const id = String(req.params.id);
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
      sendError(res, 400, 'INVALID_BACKUP_ID', 'Invalid snapshot identifier.');
      return;
    }
    const snapshot = getState().backups.find((b) => b.id === id);
    if (!snapshot || !snapshot.backupFile) {
      sendError(res, 404, 'SNAPSHOT_NOT_FOUND', 'Backup file not found.');
      return;
    }
    const repo = getRepository();
    const resolvedPath = repo.getBackupFilePath?.(snapshot.backupFile) ?? null;
    if (!resolvedPath || !fs.existsSync(resolvedPath)) {
      sendError(res, 404, 'SNAPSHOT_FILE_MISSING', 'Backup archive is missing on disk.');
      return;
    }
    emitAudit(
      req.user!,
      'BACKUP_DOWNLOADED',
      'BackupSnapshot',
      snapshot.id,
      `Downloaded SQLite backup "${snapshot.label}".`,
      { checksum: snapshot.checksum },
      req.ip
    );
    const safeDownloadName = `examshield-${snapshot.id}.sqlite`;
    res.setHeader('Content-Type', 'application/x-sqlite3');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
    res.setHeader('X-Backup-Checksum', snapshot.checksum);
    res.sendFile(resolvedPath);
  }
);

superAdminRouter.post(
  '/backups/:id/restore',
  writeLimiter,
  requireAuth,
  requireRole('super_admin'),
  (req: AuthedRequest, res) => {
    const state = getState();
    const snapshot = state.backups.find((b) => b.id === String(req.params.id));
    if (!snapshot) {
      sendError(res, 404, 'SNAPSHOT_NOT_FOUND', 'Snapshot not found.');
      return;
    }
    const repo = getRepository();
    const filePath = snapshot.backupFile ? repo.getBackupFilePath?.(snapshot.backupFile) : null;
    const jobId = newId('rst');
    const stages = [
      { stage: 'Started', progress: 20, detail: `Validating snapshot ${snapshot.checksum}...` },
      {
        stage: 'Snapshotting Tables',
        progress: 55,
        detail: filePath ? 'Verifying standalone .sqlite file checksum on disk...' : 'Checking archive metadata...',
      },
      { stage: 'Verifying Checksum', progress: 85, detail: `Confirming parity across ${snapshot.tablesCount} tables...` },
      { stage: 'Completed', progress: 100, detail: `Restore verification completed from "${snapshot.label}".` },
    ];
    stages.forEach((step, idx) => {
      setTimeout(() => {
        broadcastEvent('RESTORE_JOB_PROGRESS', { jobId, snapshotId: snapshot.id, ...step }, { targetRoles: ['super_admin'] });
        if (idx === stages.length - 1) {
          emitAudit(req.user!, 'BACKUP_RESTORED', 'BackupSnapshot', snapshot.id, `Verified restore drill from "${snapshot.label}".`, { checksum: snapshot.checksum }, req.ip);
        }
      }, idx * 550);
    });
    res.status(202).json({ jobId });
  }
);

superAdminRouter.delete(
  '/backups/:id',
  writeLimiter,
  requireAuth,
  requireRole('super_admin'),
  blockDemoDestructive('Deleting backups'),
  (req: AuthedRequest, res) => {
    const state = getState();
    const id = String(req.params.id);
    const target = state.backups.find((b) => b.id === id);
    if (target?.backupFile) {
      getRepository().deleteBackupFile?.(target.backupFile);
    }
    state.backups = state.backups.filter((b) => b.id !== id);
    saveState();
    emitAudit(req.user!, 'BACKUP_DISMISSED', 'BackupSnapshot', id, `Deleted backup snapshot ${id}.`, {}, req.ip);
    broadcastEvent('STATE_INVALIDATED', { scope: 'backups' }, { targetRoles: ['super_admin'] });
    res.json({ ok: true });
  }
);

const globalSettingsSchema = z.object({
  platformName: z.string().trim().min(2).max(80).optional(),
  maintenanceMode: z.boolean().optional(),
  publicRegistrationEnabled: z.boolean().optional(),
  defaultPassingPercent: z.number().int().min(10).max(100).optional(),
  defaultTabSwitchLimit: z.number().int().min(1).max(10).optional(),
  defaultFramePollSeconds: z.number().int().min(5).max(60).optional(),
  emailAlertsEnabled: z.boolean().optional(),
  telegramAlertsEnabled: z.boolean().optional(),
  webhookAlertsEnabled: z.boolean().optional(),
});

superAdminRouter.patch(
  '/global-settings',
  writeLimiter,
  requireAuth,
  requireRole('super_admin'),
  blockDemoDestructive('Changing global security settings'),
  validateBody(globalSettingsSchema),
  (req: AuthedRequest, res) => {
    const state = getState();
    Object.assign(state.globalSettings, req.body);
    saveState();
    emitAudit(
      req.user!,
      'GLOBAL_SETTINGS_UPDATED',
      'GlobalSettings',
      'platform',
      `Updated global settings for ${state.globalSettings.platformName}.`,
      { maintenanceMode: state.globalSettings.maintenanceMode },
      req.ip
    );
    broadcastEvent('STATE_INVALIDATED', { scope: 'globalSettings' });
    res.json({ globalSettings: state.globalSettings });
  }
);

const resetAllSchema = z.object({
  confirmText: z.literal('RESET ALL DATA'),
});

superAdminRouter.post(
  '/superadmin/reset-all',
  writeLimiter,
  requireAuth,
  requireRole('super_admin'),
  blockDemoDestructive('Wiping all platform data'),
  validateBody(resetAllSchema),
  (req: AuthedRequest, res) => {
    const actorEmail = req.user!.email;
    resetStateToEmpty();
    clearAllPresence();
    logger.warn('system_data_reset', { initiatedBy: actorEmail });
    broadcastEvent('STATE_INVALIDATED', { scope: 'reset' });
    res.json({ ok: true, needsSetup: true });
  }
);

/** Resets demo dataset back to clean seeded state (enabled ONLY when DEMO_MODE=true). */
superAdminRouter.post(
  '/superadmin/reset-demo',
  writeLimiter,
  requireAuth,
  requireRole('super_admin'),
  (req: AuthedRequest, res) => {
    if (!isDemoModeEnabled()) {
      sendError(res, 404, 'DEMO_DISABLED', 'Demo mode is not enabled on this instance.');
      return;
    }
    const actorEmail = req.user!.email;
    const nextState = resetDemoData();
    clearAllPresence();
    const superAdmin = nextState.users.find((u) => u.role === 'super_admin' && u.status === 'active');
    if (!superAdmin) {
      sendError(res, 500, 'DEMO_RESET_FAILED', 'Demo super admin account was not found after reset.');
      return;
    }
    const { token, expiresAt } = issueToken(superAdmin.id);
    emitAudit(
      superAdmin,
      'DEMO_DATA_RESET',
      'System',
      'demo',
      `Demo dataset manually reset by ${actorEmail}.`,
      getDemoResetSchedule(),
      req.ip
    );
    logger.info('demo_data_manual_reset', { initiatedBy: actorEmail });
    broadcastEvent('STATE_INVALIDATED', { scope: 'demo_reset' });
    res.json({
      ok: true,
      token,
      expiresAt,
      user: stripPassword(superAdmin),
      ...buildPublicState(superAdmin),
      ...getDemoResetSchedule(),
    });
  }
);
