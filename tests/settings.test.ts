import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const tempDbPath = path.join(os.tmpdir(), `examshield-settings-${Date.now()}.sqlite`);
process.env.DATABASE_PATH = tempDbPath;

const { createExpressApp } = await import('../server/app.ts');
const { resetRateLimitsForTests } = await import('../server/middleware/rateLimit.ts');
const { resetLockoutsForTests } = await import('../server/services/lockout.ts');
const { getRepository, resetStateToEmpty } = await import('../server/store.ts');

const app = createExpressApp();

function binaryParser(res: request.Response, callback: (err: Error | null, body: Buffer) => void) {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}

async function setupWithTwoStudents() {
  const setup = await request(app).post('/api/auth/setup').send({
    firstName: 'Root',
    lastName: 'Admin',
    email: 'root@campus.edu',
    password: 'Password123',
    institutionName: 'Campus Tech',
    institutionCode: 'CT',
    departmentName: 'Computer Science',
    departmentCode: 'CS',
  });
  expect(setup.status).toBe(201);

  const studentA = await request(app).post('/api/auth/register').send({
    firstName: 'Alice',
    lastName: 'Park',
    email: 'alice@campus.edu',
    password: 'Password123',
    role: 'student',
  });
  expect(studentA.status).toBe(201);

  const studentB = await request(app).post('/api/auth/register').send({
    firstName: 'Ben',
    lastName: 'Cole',
    email: 'ben@campus.edu',
    password: 'Password123',
    role: 'student',
  });
  expect(studentB.status).toBe(201);

  return {
    adminToken: setup.body.token as string,
    userA: studentA.body.user as { id: string },
    tokenA: studentA.body.token as string,
    userB: studentB.body.user as { id: string },
    tokenB: studentB.body.token as string,
  };
}

describe('Empty-Start, Per-User Settings & Real SQLite Backups', () => {
  beforeEach(() => {
    resetStateToEmpty();
    resetRateLimitsForTests();
    resetLockoutsForTests();
  });

  afterAll(() => {
    getRepository().close();
    const backupsDir = path.join(path.dirname(tempDbPath), 'backups');
    if (fs.existsSync(backupsDir)) {
      fs.rmSync(backupsDir, { recursive: true, force: true });
    }
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${tempDbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it('boots strictly empty with zero users, demo mode disabled, and public registration open', async () => {
    const status = await request(app).get('/api/auth/status');
    expect(status.status).toBe(200);
    expect(status.body.needsSetup).toBe(true);
    expect(status.body.userCount).toBe(0);
    expect(status.body.demoModeEnabled).toBe(false);
    expect(status.body.demoAccounts).toEqual([]);
    expect(status.body.publicRegistrationEnabled).toBe(true);
  });

  it('isolates GET/PATCH /api/me/settings strictly per authenticated user', async () => {
    const { userA, tokenA, userB, tokenB } = await setupWithTwoStudents();

    const defaultB = await request(app)
      .get('/api/me/settings')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(defaultB.status).toBe(200);
    expect(defaultB.body.settings.userId).toBe(userB.id);
    expect(defaultB.body.settings.theme).toBe('light');
    expect(defaultB.body.settings.notifySound).toBe(true);

    const patchA = await request(app)
      .patch('/api/me/settings')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        theme: 'dark',
        notifySound: false,
        rolePreferences: {
          examFontSize: 'large',
          highContrastExamMode: true,
        },
      });
    expect(patchA.status).toBe(200);
    expect(patchA.body.settings.userId).toBe(userA.id);
    expect(patchA.body.settings.theme).toBe('dark');
    expect(patchA.body.settings.notifySound).toBe(false);
    expect(patchA.body.settings.rolePreferences.examFontSize).toBe('large');
    expect(patchA.body.settings.rolePreferences.highContrastExamMode).toBe(true);

    // User B must remain completely unaffected
    const checkB = await request(app)
      .get('/api/me/settings')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(checkB.status).toBe(200);
    expect(checkB.body.settings.userId).toBe(userB.id);
    expect(checkB.body.settings.theme).toBe('light');
    expect(checkB.body.settings.notifySound).toBe(true);
    expect(checkB.body.settings.rolePreferences.examFontSize).not.toBe('large');
  });

  it('ignores client-supplied userId spoofing and applies updates only to the session user', async () => {
    const { userA, tokenA, userB, tokenB } = await setupWithTwoStudents();

    await request(app)
      .patch('/api/me/settings')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ theme: 'dark', telegramUsername: 'real_ben' });

    const spoofAttempt = await request(app)
      .patch('/api/me/settings')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        userId: userB.id,
        id: userB.id,
        role: 'super_admin',
        theme: 'light',
        telegramUsername: 'spoofed_handle',
      });
    expect(spoofAttempt.status).toBe(200);
    expect(spoofAttempt.body.settings.userId).toBe(userA.id);
    expect(spoofAttempt.body.settings.theme).toBe('light');
    expect(spoofAttempt.body.settings.telegramUsername).toBe('spoofed_handle');

    const checkB = await request(app)
      .get('/api/me/settings')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(checkB.status).toBe(200);
    expect(checkB.body.settings.userId).toBe(userB.id);
    expect(checkB.body.settings.theme).toBe('dark');
    expect(checkB.body.settings.telegramUsername).toBe('real_ben');
  });

  it('rejects invalid non-image avatarUrl data URIs with 400 INVALID_AVATAR', async () => {
    const { tokenA } = await setupWithTwoStudents();

    const badHtml = await request(app)
      .patch('/api/me/settings')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ avatarUrl: 'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==' });
    expect(badHtml.status).toBe(400);
    expect(badHtml.body.error.code).toBe('INVALID_AVATAR');

    const badJs = await request(app)
      .patch('/api/me/settings')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ avatarUrl: 'javascript:alert(1)' });
    expect(badJs.status).toBe(400);
    expect(badJs.body.error.code).toBe('INVALID_AVATAR');
  });

  it('persists user_settings in SQLite and removes them via ON DELETE CASCADE when the user is deleted', async () => {
    const { adminToken, userA, tokenA } = await setupWithTwoStudents();

    const saved = await request(app)
      .patch('/api/me/settings')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ theme: 'dark', notifyInApp: false, telegramUsername: 'alice_p' });
    expect(saved.status).toBe(200);

    const repo = getRepository();
    const persisted = repo.getUserSettings?.(userA.id);
    expect(persisted).not.toBeNull();
    expect(persisted?.theme).toBe('dark');
    expect(persisted?.notifyInApp).toBe(false);
    expect(persisted?.telegramUsername).toBe('alice_p');

    const delRes = await request(app)
      .delete(`/api/admin/users/${userA.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.status).toBe(200);

    const afterDelete = repo.getUserSettings?.(userA.id);
    expect(afterDelete).toBeNull();
  });

  it('creates real downloadable .sqlite backups restricted to super_admin and blocks path traversal', async () => {
    const { adminToken, tokenA } = await setupWithTwoStudents();

    const triggerRes = await request(app)
      .post('/api/backups/trigger')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ label: 'CI Verification Snapshot' });
    expect(triggerRes.status).toBe(202);
    expect(triggerRes.body.snapshot).toBeTruthy();
    const snapshot = triggerRes.body.snapshot as { id: string; backupFile: string; checksum: string };
    expect(snapshot.backupFile).toMatch(/\.sqlite$/);
    expect(snapshot.checksum).toBeTruthy();

    // Student must be denied
    const studentDownload = await request(app)
      .get(`/api/backups/${snapshot.id}/download`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(studentDownload.status).toBe(403);

    // Unauthenticated must be denied
    const unauthDownload = await request(app).get(`/api/backups/${snapshot.id}/download`);
    expect(unauthDownload.status).toBe(401);

    // Super Admin receives a genuine SQLite database file
    const downloadRes = await request(app)
      .get(`/api/backups/${snapshot.id}/download`)
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(downloadRes.status).toBe(200);
    expect(downloadRes.headers['content-type']).toContain('application/x-sqlite3');
    expect(downloadRes.headers['content-disposition']).toContain('.sqlite');
    expect(downloadRes.headers['x-backup-checksum']).toBe(snapshot.checksum);
    const bytes = downloadRes.body as Buffer;
    expect(bytes.byteLength).toBeGreaterThan(1024);
    expect(bytes.subarray(0, 16).toString('latin1')).toBe('SQLite format 3\0');

    // Path traversal attempts must be rejected
    const traversal = await request(app)
      .get('/api/backups/..%2F..%2Fetc%2Fpasswd/download')
      .set('Authorization', `Bearer ${adminToken}`);
    expect([400, 404]).toContain(traversal.status);

    // Deleting snapshot removes the file from disk too
    const deleteRes = await request(app)
      .delete(`/api/backups/${snapshot.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(deleteRes.status).toBe(200);

    const missingRes = await request(app)
      .get(`/api/backups/${snapshot.id}/download`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(missingRes.status).toBe(404);
  });

  it('repairs legacy user_settings foreign keys referencing removed users_ref table on startup', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const { SqliteStateRepository } = await import('../server/repository.ts');

    const legacyDbPath = path.join(os.tmpdir(), `examshield-legacy-fk-${Date.now()}.sqlite`);
    try {
      const rawDb = new DatabaseSync(legacyDbPath);
      rawDb.exec(`
        PRAGMA foreign_keys = OFF;
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          first_name TEXT NOT NULL,
          last_name TEXT NOT NULL,
          full_name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL,
          institutional_id TEXT NOT NULL,
          institution_id TEXT NOT NULL DEFAULT '',
          department_id TEXT,
          assigned_department_ids_json TEXT NOT NULL DEFAULT '[]',
          status TEXT NOT NULL DEFAULT 'active',
          must_change_password INTEGER NOT NULL DEFAULT 0,
          is_demo_account INTEGER NOT NULL DEFAULT 0,
          telegram_username TEXT NOT NULL DEFAULT '',
          avatar_key TEXT,
          avatar_url TEXT,
          last_login_at TEXT,
          created_at TEXT NOT NULL
        );
        CREATE TABLE user_settings (
          user_id TEXT PRIMARY KEY,
          theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark')),
          notify_in_app INTEGER NOT NULL DEFAULT 1,
          notify_sound INTEGER NOT NULL DEFAULT 1,
          telegram_username TEXT NOT NULL DEFAULT '',
          avatar_url TEXT,
          role_preferences_json TEXT NOT NULL DEFAULT '{}',
          updated_at TEXT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users_ref(id) ON DELETE CASCADE
        );
        CREATE TABLE meta_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
        INSERT INTO meta_migrations (name, applied_at) VALUES ('normalized_relational_v5', '2026-01-01T00:00:00.000Z');
        INSERT INTO users (id, first_name, last_name, full_name, email, password_hash, role, institutional_id, created_at)
        VALUES ('usr-1', 'Ada', 'Lovelace', 'Ada Lovelace', 'ada@univ.edu', 'hash', 'super_admin', 'SA-1', '2026-01-01T00:00:00.000Z');
        INSERT INTO user_settings (user_id, theme, notify_in_app, notify_sound, telegram_username, avatar_url, role_preferences_json, updated_at)
        VALUES ('usr-1', 'dark', 1, 0, 'ada', NULL, '{}', '2026-01-01T00:00:00.000Z');
      `);
      rawDb.close();

      const repo = new SqliteStateRepository(legacyDbPath);
      expect(repo.getUserSettings('usr-1')?.theme).toBe('dark');

      const updated = repo.upsertUserSettings({
        userId: 'usr-1',
        theme: 'light',
        notifyInApp: true,
        notifySound: true,
        telegramUsername: 'ada_new',
        avatarUrl: null,
        rolePreferences: {},
        updatedAt: new Date().toISOString(),
      });
      expect(updated.theme).toBe('light');
      expect(repo.getUserSettings('usr-1')?.telegramUsername).toBe('ada_new');
      repo.close();
    } finally {
      for (const suffix of ['', '-wal', '-shm']) {
        try {
          fs.rmSync(`${legacyDbPath}${suffix}`, { force: true });
        } catch {
          // ignore cleanup
        }
      }
    }
  });
});
