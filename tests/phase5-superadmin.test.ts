import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const tempDbPath = path.join(os.tmpdir(), `examshield-phase5-${Date.now()}.sqlite`);
process.env.DATABASE_PATH = tempDbPath;

const { createExpressApp } = await import('../server/app.ts');
const { resetRateLimitsForTests } = await import('../server/middleware/rateLimit.ts');
const { resetLockoutsForTests } = await import('../server/services/lockout.ts');
const { getRepository, getState, resetStateToEmpty } = await import('../server/store.ts');

const app = createExpressApp();

async function setupWorld() {
  const setup = await request(app).post('/api/auth/setup').send({
    firstName: 'Root',
    lastName: 'Admin',
    email: 'root@phase5.edu',
    password: 'Password123',
    institutionName: 'Summit University',
    institutionCode: 'SUMMIT',
    departmentName: 'Physics',
    departmentCode: 'PHYS',
  });
  expect(setup.status).toBe(201);
  const superToken = setup.body.token as string;
  const instId = setup.body.institutions[0].id as string;
  const deptId = setup.body.departments[0].id as string;

  await request(app)
    .post('/api/admin/users')
    .set('Authorization', `Bearer ${superToken}`)
    .send({
      firstName: 'Campus',
      lastName: 'Admin',
      email: 'admin@phase5.edu',
      password: 'Password123',
      role: 'admin',
      institutionId: instId,
      mustChangePassword: false,
    });
  const adminToken = (
    await request(app).post('/api/auth/login').send({
      email: 'admin@phase5.edu',
      password: 'Password123',
    })
  ).body.token as string;

  return { superToken, adminToken, instId, deptId };
}

describe('Phase 5 Super Admin Integrity: Departments, Password Requests & Backups', () => {
  beforeEach(() => {
    resetStateToEmpty();
    resetRateLimitsForTests();
    resetLockoutsForTests();
  });

  afterAll(() => {
    const repo = getRepository();
    repo.clearBackupFiles?.();
    repo.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${tempDbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
    const backupDir = `${path.join(path.dirname(tempDbPath), path.basename(tempDbPath, path.extname(tempDbPath)))}.backups`;
    if (fs.existsSync(backupDir)) {
      fs.rmSync(backupDir, { recursive: true, force: true });
    }
  });

  it('allows super_admin to create unassigned global departments and rejects invalid institutionId', async () => {
    const w = await setupWorld();

    const globalDept = await request(app)
      .post('/api/departments')
      .set('Authorization', `Bearer ${w.superToken}`)
      .send({ name: 'Cross-Campus Honors', code: 'HON' });
    expect(globalDept.status).toBe(201);
    expect(globalDept.body.department.institutionId).toBe('');

    const badInst = await request(app)
      .post('/api/departments')
      .set('Authorization', `Bearer ${w.superToken}`)
      .send({ name: 'Ghost Dept', code: 'GHOST', institutionId: 'inst_missing' });
    expect(badInst.status).toBe(400);
    expect(badInst.body.error.code).toBe('INVALID_INSTITUTION');

    const validDept = await request(app)
      .post('/api/departments')
      .set('Authorization', `Bearer ${w.superToken}`)
      .send({ name: 'Chemistry', code: 'CHEM', institutionId: w.instId });
    expect(validDept.status).toBe(201);
    expect(validDept.body.department.institutionId).toBe(w.instId);
  });

  it('rejects re-processing an already approved, rejected, or redeemed password reset request', async () => {
    const w = await setupWorld();

    const reqRes = await request(app).post('/api/auth/request-admin-reset').send({
      email: 'admin@phase5.edu',
      reason: 'Forgot password after device swap.',
    });
    expect(reqRes.status).toBe(201);
    const requestId = reqRes.body.request.id as string;

    // First approval succeeds and returns one-time code
    const approve1 = await request(app)
      .patch(`/api/password-requests/${requestId}`)
      .set('Authorization', `Bearer ${w.superToken}`)
      .send({ status: 'approved' });
    expect(approve1.status).toBe(200);
    expect(approve1.body.issuedCode).toMatch(/^TMP-/);

    // Second approval is rejected with 409 REQUEST_ALREADY_PROCESSED
    const approve2 = await request(app)
      .patch(`/api/password-requests/${requestId}`)
      .set('Authorization', `Bearer ${w.superToken}`)
      .send({ status: 'approved' });
    expect(approve2.status).toBe(409);
    expect(approve2.body.error.code).toBe('REQUEST_ALREADY_PROCESSED');

    // Rejecting an already approved request is also blocked
    const rejectAfter = await request(app)
      .patch(`/api/password-requests/${requestId}`)
      .set('Authorization', `Bearer ${w.superToken}`)
      .send({ status: 'rejected' });
    expect(rejectAfter.status).toBe(409);
    expect(rejectAfter.body.error.code).toBe('REQUEST_ALREADY_PROCESSED');
  });

  it('returns 404 when deleting a nonexistent backup snapshot without writing a bogus audit entry', async () => {
    const w = await setupWorld();
    const auditBefore = getState().auditLogs.filter((l) => l.action === 'BACKUP_DISMISSED').length;

    const delMissing = await request(app)
      .delete('/api/backups/bkp_does_not_exist')
      .set('Authorization', `Bearer ${w.superToken}`);
    expect(delMissing.status).toBe(404);
    expect(delMissing.body.error.code).toBe('SNAPSHOT_NOT_FOUND');

    const auditAfter = getState().auditLogs.filter((l) => l.action === 'BACKUP_DISMISSED').length;
    expect(auditAfter).toBe(auditBefore);

    // Non-super-admin cannot delete backups
    const adminDel = await request(app)
      .delete('/api/backups/bkp_does_not_exist')
      .set('Authorization', `Bearer ${w.adminToken}`);
    expect(adminDel.status).toBe(403);
  });
});
