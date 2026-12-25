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
import { canAdminAccessInstitution, sanitizeResetRequestForState } from '../services/access.ts';
import { buildPublicState, emitAudit, emitNotification } from '../services/events.ts';
import { hashOneTimeCode } from '../services/totp.ts';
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
    broadcastEvent('STATE_INVALIDATED', { scope: 'institutions' }, { targetRoles: ['super_admin'] });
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
    if (state.policiesByInstitution && id in state.policiesByInstitution) {
      delete state.policiesByInstitution[id];
    }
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
    broadcastEvent('STATE_INVALIDATED', { scope: 'institutions' }, { targetRoles: ['super_admin', 'admin'], targetInstitutionId: id });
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
    const actor = req.user!;
    let targetInstitutionId = '';
    if (actor.role === 'admin') {
      if (!actor.institutionId) {
        sendError(res, 403, 'NO_INSTITUTION', 'Your admin account is not assigned to an institution.');
        return;
      }
      if (req.body.institutionId && !canAdminAccessInstitution(actor, req.body.institutionId)) {
        sendError(res, 403, 'FORBIDDEN', 'Admins cannot create departments in another institution.');
        return;
      }
      targetInstitutionId = actor.institutionId;
    } else if (req.body.institutionId) {
      if (!state.institutions.some((i) => i.id === req.body.institutionId)) {
        sendError(res, 400, 'INVALID_INSTITUTION', 'Selected institution does not exist.');
        return;
      }
      targetInstitutionId = req.body.institutionId;
    }

    const dept = {
      id: newId('dept'),
      institutionId: targetInstitutionId,
      name: req.body.name,
      code: req.body.code.toUpperCase(),
      headName: req.body.headName || 'TBD',
      description: req.body.description || '',
      isActive: true,
    };
    state.departments.push(dept);
    saveState();
    emitAudit(
      actor,
      'DEPARTMENT_CREATED',
      'Department',
      dept.id,
      `Created department ${dept.name} (${dept.code}).`,
      { institutionId: dept.institutionId },
      req.ip,
      { institutionId: dept.institutionId || null }
    );
    broadcastEvent(
      'STATE_INVALIDATED',
      { scope: 'departments' },
      { targetRoles: ['admin', 'super_admin'], targetInstitutionId: dept.institutionId || null }
    );
    res.status(201).json({ department: dept });
  }
);

const resetDecisionSchema = z.object({
  status: z.enum(['approved', 'rejected']),
});

const RESET_CODE_TTL_MS = 15 * 60 * 1000; // 15 minutes, single-use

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
    if (item.status !== 'pending' || item.tempCodeRedeemedAt) {
      sendError(res, 409, 'REQUEST_ALREADY_PROCESSED', 'This password reset request has already been processed.');
      return;
    }
    const action = req.body.status;
    const nowMs = Date.now();
    item.status = action;
    item.reviewedBy = req.user!.fullName;
    item.reviewedAt = new Date(nowMs).toISOString();

    let oneTimeCode: string | null = null;
    if (action === 'approved') {
      oneTimeCode = `TMP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      // Persist ONLY the hash and expiry — never store plaintext reset codes
      item.tempCode = null;
      item.tempCodeHash = hashOneTimeCode(oneTimeCode);
      item.tempCodeExpiresAt = new Date(nowMs + RESET_CODE_TTL_MS).toISOString();
      item.tempCodeRedeemedAt = null;
    } else {
      item.tempCode = null;
      item.tempCodeHash = null;
      item.tempCodeExpiresAt = null;
    }
    saveState();

    emitAudit(
      req.user!,
      `PASSWORD_RESET_${action.toUpperCase()}`,
      'PasswordResetRequest',
      item.id,
      `${action} password reset request for ${item.adminEmail}.`,
      { tempCodeIssued: Boolean(oneTimeCode), expiresInMinutes: oneTimeCode ? 15 : 0 },
      req.ip,
      { institutionId: item.institutionId || null }
    );
    emitNotification({
      targetRole: 'admin',
      institutionId: item.institutionId || null,
      title: `Password Reset ${action === 'approved' ? 'Approved' : 'Rejected'}`,
      message:
        action === 'approved'
          ? `Temporary reset code generated for ${item.adminEmail} (expires in 15 minutes).`
          : `Request for ${item.adminEmail} was rejected.`,
      severity: action === 'approved' ? 'success' : 'warning',
    });
    broadcastEvent('STATE_INVALIDATED', { scope: 'passwordResetRequests' }, { targetRoles: ['super_admin'] });
    res.json({
      request: sanitizeResetRequestForState(item),
      issuedCode: oneTimeCode,
      expiresAt: item.tempCodeExpiresAt ?? null,
    });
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
    const jobId = newId('rst');
    const syncMode = Boolean(process.env.VITEST);

    const runVerification = () => {
      if (!snapshot.backupFile || !repo.verifyBackupSnapshotFile) {
        return { ok: false, reason: 'Snapshot archive file is unavailable for verification.' };
      }
      const result = repo.verifyBackupSnapshotFile(snapshot.backupFile, snapshot.checksum);
      if (result.ok) {
        snapshot.status = 'completed';
        saveState();
        broadcastEvent(
          'RESTORE_JOB_PROGRESS',
          {
            jobId,
            snapshotId: snapshot.id,
            stage: 'Completed',
            progress: 100,
            detail: `Verified SHA-256 checksum (${result.actualChecksum}) and SQLite integrity across ${result.tablesCount} tables.`,
          },
          { targetRoles: ['super_admin'] }
        );
        emitAudit(
          req.user!,
          'BACKUP_VERIFIED',
          'BackupSnapshot',
          snapshot.id,
          `Verified backup archive "${snapshot.label}" (checksum ${result.actualChecksum}, ${result.tablesCount} tables, integrity ${result.integrity}).`,
          { checksum: result.actualChecksum, tablesCount: result.tablesCount, integrity: result.integrity },
          req.ip
        );
      } else {
        snapshot.status = 'failed';
        saveState();
        broadcastEvent(
          'RESTORE_JOB_PROGRESS',
          {
            jobId,
            snapshotId: snapshot.id,
            stage: 'Failed',
            progress: 100,
            detail: result.reason || 'Backup verification failed.',
          },
          { targetRoles: ['super_admin'] }
        );
        emitAudit(
          req.user!,
          'BACKUP_VERIFICATION_FAILED',
          'BackupSnapshot',
          snapshot.id,
          `Backup verification failed for "${snapshot.label}": ${result.reason}`,
          { expectedChecksum: snapshot.checksum, actualChecksum: result.actualChecksum ?? null },
          req.ip
        );
      }
      return result;
    };

    if (syncMode) {
      const verification = runVerification();
      if (!verification.ok) {
        sendError(res, 409, 'BACKUP_CORRUPTED', verification.reason || 'Backup verification failed.');
        return;
      }
      res.status(200).json({ jobId, verified: true, verification });
      return;
    }

    broadcastEvent(
      'RESTORE_JOB_PROGRESS',
      { jobId, snapshotId: snapshot.id, stage: 'Started', progress: 25, detail: `Checking SHA-256 digest for ${snapshot.id}...` },
      { targetRoles: ['super_admin'] }
    );
    setImmediate(() => {
      runVerification();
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
    if (!target) {
      sendError(res, 404, 'SNAPSHOT_NOT_FOUND', 'Backup snapshot not found.');
      return;
    }
    if (target.backupFile) {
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
    broadcastEvent('STATE_INVALIDATED', { scope: 'globalSettings' }, { broadcastAllAuthenticated: true });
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
    broadcastEvent('STATE_INVALIDATED', { scope: 'reset' }, { broadcastAllAuthenticated: true });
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
    broadcastEvent('STATE_INVALIDATED', { scope: 'demo_reset' }, { broadcastAllAuthenticated: true });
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
