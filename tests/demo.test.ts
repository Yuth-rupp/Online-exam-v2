import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

const tempDbPath = path.join(os.tmpdir(), `examshield-demo-${Date.now()}.sqlite`);
process.env.DATABASE_PATH = tempDbPath;

const { createExpressApp } = await import('../server/app.ts');
const { canSendRealEmail } = await import('../server/middleware/demoGuard.ts');
const { resetRateLimitsForTests } = await import('../server/middleware/rateLimit.ts');
const { resetLockoutsForTests } = await import('../server/services/lockout.ts');
const { getRepository, getState, resetStateToEmpty, stopDemoAutoResetScheduler } = await import('../server/store.ts');

const app = createExpressApp();

const envSnapshot = {
  DEMO_MODE: process.env.DEMO_MODE,
  NODE_ENV: process.env.NODE_ENV,
  SEED_DEMO_PASSWORD: process.env.SEED_DEMO_PASSWORD,
};

function restoreEnv() {
  for (const [key, val] of Object.entries(envSnapshot)) {
    if (val === undefined) delete process.env[key];
    else process.env[key] = val;
  }
}

describe('Phase 1 Opt-In DEMO_MODE Tests', () => {
  beforeEach(() => {
    delete process.env.DEMO_MODE;
    resetStateToEmpty();
    resetRateLimitsForTests();
    resetLockoutsForTests();
  });

  afterEach(() => {
    stopDemoAutoResetScheduler();
    restoreEnv();
  });

  afterAll(() => {
    stopDemoAutoResetScheduler();
    getRepository().close();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${tempDbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it('keeps strict empty-start behavior when DEMO_MODE is unset or false', async () => {
    for (const envMode of ['development', 'production'] as const) {
      process.env.NODE_ENV = envMode;
      delete process.env.DEMO_MODE;

      const status = await request(app).get('/api/auth/status');
      expect(status.status).toBe(200);
      expect(status.body.needsSetup).toBe(true);
      expect(status.body.userCount).toBe(0);
      expect(status.body.demoModeEnabled).toBe(false);
      expect(status.body.demoAccounts).toEqual([]);

      const switchRes = await request(app).post('/api/auth/demo-switch').send({ role: 'student' });
      expect(switchRes.status).toBe(404);
      expect(switchRes.body.error.code).toBe('DEMO_DISABLED');
    }
  });

  it('auto-seeds full portfolio dataset and exposes four demo accounts when DEMO_MODE=true', async () => {
    process.env.DEMO_MODE = 'true';
    process.env.SEED_DEMO_PASSWORD = 'PortfolioDemo9';

    const status = await request(app).get('/api/auth/status');
    expect(status.status).toBe(200);
    expect(status.body.needsSetup).toBe(false);
    expect(status.body.demoModeEnabled).toBe(true);
    expect(status.body.demoResetIntervalHours).toBe(6);
    expect(status.body.demoLastResetAt).toBeTruthy();
    expect(status.body.demoNextResetAt).toBeTruthy();
    expect(status.body.demoAccounts).toHaveLength(4);
    expect(status.body.demoAccounts.map((a: { role: string }) => a.role)).toEqual([
      'student',
      'teacher',
      'admin',
      'super_admin',
    ]);
    for (const acct of status.body.demoAccounts) {
      expect(acct.passwordHash).toBeUndefined();
    }

    const state = getState();
    expect(state.institutions.length).toBeGreaterThanOrEqual(1);
    expect(state.departments.length).toBeGreaterThanOrEqual(2);
    expect(state.courses.length).toBeGreaterThanOrEqual(1);
    expect(state.exams.length).toBeGreaterThanOrEqual(1);
    expect(state.questions.length).toBeGreaterThanOrEqual(5);
    expect(state.sessions.length).toBeGreaterThanOrEqual(1);
    expect(state.submissions.length).toBeGreaterThanOrEqual(1);
    expect(state.globalSettings.emailAlertsEnabled).toBe(false);

    // Demo accounts can never send real email
    expect(canSendRealEmail(state.users[0])).toBe(false);
  });

  it('supports one-click demo-switch across all four roles and rate limits rapid bursts', async () => {
    process.env.DEMO_MODE = 'true';

    for (const role of ['student', 'teacher', 'admin', 'super_admin'] as const) {
      const res = await request(app).post('/api/auth/demo-switch').send({ role });
      expect(res.status).toBe(200);
      expect(res.body.token).toBeTruthy();
      expect(res.body.user.role).toBe(role);
      expect(res.body.user.isDemoAccount).toBe(true);
      expect(res.body.user.mustChangePassword).toBe(false);
      expect(res.body.user.passwordHash).toBeUndefined();
    }

    // Trigger demoSwitchLimiter (>12 switches/min)
    let limitedStatus = 200;
    for (let i = 0; i < 12; i++) {
      const burst = await request(app).post('/api/auth/demo-switch').send({ role: 'student' });
      limitedStatus = burst.status;
      if (limitedStatus === 429) break;
    }
    expect(limitedStatus).toBe(429);
  });

  it('blocks destructive super-admin actions for demo accounts with 403 DEMO_ACTION_DISABLED', async () => {
    process.env.DEMO_MODE = 'true';

    const login = await request(app).post('/api/auth/demo-switch').send({ role: 'super_admin' });
    expect(login.status).toBe(200);
    const token = login.body.token as string;
    const firstBackupId = login.body.backups[0].id as string;
    const firstInstId = login.body.institutions[0].id as string;

    const delBackup = await request(app)
      .delete(`/api/backups/${firstBackupId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(delBackup.status).toBe(403);
    expect(delBackup.body.error.code).toBe('DEMO_ACTION_DISABLED');

    const patchGlobal = await request(app)
      .patch('/api/global-settings')
      .set('Authorization', `Bearer ${token}`)
      .send({ publicRegistrationEnabled: false });
    expect(patchGlobal.status).toBe(403);
    expect(patchGlobal.body.error.code).toBe('DEMO_ACTION_DISABLED');

    const delInst = await request(app)
      .delete(`/api/institutions/${firstInstId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(delInst.status).toBe(403);
    expect(delInst.body.error.code).toBe('DEMO_ACTION_DISABLED');

    const resetAll = await request(app)
      .post('/api/superadmin/reset-all')
      .set('Authorization', `Bearer ${token}`)
      .send({ confirmText: 'RESET ALL DATA' });
    expect(resetAll.status).toBe(403);
    expect(resetAll.body.error.code).toBe('DEMO_ACTION_DISABLED');
  });

  it('resets mutated demo data via POST /api/superadmin/reset-demo and blocks it when DEMO_MODE is unset', async () => {
    process.env.DEMO_MODE = 'true';

    const login = await request(app).post('/api/auth/demo-switch').send({ role: 'super_admin' });
    const token = login.body.token as string;

    // Mutate state by creating a custom institution
    const created = await request(app)
      .post('/api/institutions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Temporary Visitor University',
        code: 'TVU',
        domain: 'tvu.example.edu',
        location: 'Remote',
      });
    expect(created.status).toBe(201);
    expect(getState().institutions.some((i) => i.code === 'TVU')).toBe(true);

    // Reset demo data via Super Admin endpoint
    const resetRes = await request(app)
      .post('/api/superadmin/reset-demo')
      .set('Authorization', `Bearer ${token}`);
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.ok).toBe(true);
    expect(resetRes.body.token).toBeTruthy();
    expect(resetRes.body.demoLastResetAt).toBeTruthy();
    expect(resetRes.body.demoNextResetAt).toBeTruthy();
    expect(getState().institutions.some((i) => i.code === 'TVU')).toBe(false);

    // Turning DEMO_MODE off disables reset-demo with 404 DEMO_DISABLED
    delete process.env.DEMO_MODE;
    const disabledReset = await request(app)
      .post('/api/superadmin/reset-demo')
      .set('Authorization', `Bearer ${resetRes.body.token as string}`);
    expect(disabledReset.status).toBe(404);
    expect(disabledReset.body.error.code).toBe('DEMO_DISABLED');
  });
});
