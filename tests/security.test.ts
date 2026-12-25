import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

const tempDbPath = path.join(os.tmpdir(), `examshield-sec-${Date.now()}.sqlite`);
process.env.DATABASE_PATH = tempDbPath;

const { createExpressApp } = await import('../server/app.ts');
const { resetRateLimitsForTests } = await import('../server/middleware/rateLimit.ts');
const { resetLockoutsForTests } = await import('../server/services/lockout.ts');
const { expireTokenForTests, getRepository, resetStateToEmpty } = await import('../server/store.ts');
const { escapeCsvCell, sanitizeCsvCell } = await import('../src/lib/csv.ts');

const app = createExpressApp();

const envSnapshot = {
  NODE_ENV: process.env.NODE_ENV,
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  ALLOW_AI_STUDIO_EMBED: process.env.ALLOW_AI_STUDIO_EMBED,
};

function restoreEnv() {
  for (const [k, v] of Object.entries(envSnapshot)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

describe('Phase 1 Security Hardening Regression Tests', () => {
  beforeEach(() => {
    resetStateToEmpty();
    resetRateLimitsForTests();
    resetLockoutsForTests();
    restoreEnv();
  });

  afterEach(() => {
    restoreEnv();
  });

  afterAll(() => {
    getRepository().close();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${tempDbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it('never reflects unlisted CORS origins and never combines wildcard * with credentials', async () => {
    process.env.ALLOWED_ORIGINS = 'https://trusted.example.edu';

    const evilRes = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example');
    expect(evilRes.status).toBe(200);
    expect(evilRes.headers['access-control-allow-origin']).toBeUndefined();
    expect(evilRes.headers['access-control-allow-credentials']).toBeUndefined();

    const evilPreflight = await request(app)
      .options('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'POST');
    expect(evilPreflight.status).toBe(403);
    expect(evilPreflight.headers['access-control-allow-origin']).toBeUndefined();

    const noOriginRes = await request(app).get('/api/health');
    expect(noOriginRes.headers['access-control-allow-origin']).toBeUndefined();

    const trustedRes = await request(app)
      .get('/api/health')
      .set('Origin', 'https://trusted.example.edu');
    expect(trustedRes.headers['access-control-allow-origin']).toBe('https://trusted.example.edu');
    expect(trustedRes.headers['access-control-allow-credentials']).toBe('true');

    // Wildcard entries in ALLOWED_ORIGINS must be ignored
    process.env.ALLOWED_ORIGINS = '*, https://allowed.example.edu';
    const wildcardAttempt = await request(app)
      .get('/api/health')
      .set('Origin', 'https://random.example');
    expect(wildcardAttempt.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('enforces strict CSP, HSTS, and X-Frame-Options in production mode', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.ALLOW_AI_STUDIO_EMBED;

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['strict-transport-security']).toContain('max-age=31536000');

    const csp = res.headers['content-security-policy'];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("img-src 'self' data: blob:");
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).not.toContain('aistudio.google.com');
    expect(csp).not.toContain('frame-ancestors *');
  });

  it('relaxes frame-ancestors only when ALLOW_AI_STUDIO_EMBED=true without loosening CORS', async () => {
    process.env.NODE_ENV = 'production';
    process.env.ALLOW_AI_STUDIO_EMBED = 'true';
    delete process.env.ALLOWED_ORIGINS;

    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example');
    expect(res.status).toBe(200);
    expect(res.headers['x-frame-options']).toBeUndefined();
    expect(res.headers['content-security-policy']).toContain('https://aistudio.google.com');
    expect(res.headers['content-security-policy']).not.toContain('frame-ancestors *');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects bearer tokens in query strings across all /api routes', async () => {
    const eventsRes = await request(app).get('/api/events?token=secret-token');
    expect(eventsRes.status).toBe(400);
    expect(eventsRes.body.error.code).toBe('QUERY_TOKEN_FORBIDDEN');

    const stateRes = await request(app).get('/api/state?token=secret-token');
    expect(stateRes.status).toBe(400);
    expect(stateRes.body.error.code).toBe('QUERY_TOKEN_FORBIDDEN');

    const accessTokenRes = await request(app).get('/api/presence?access_token=secret-token');
    expect(accessTokenRes.status).toBe(400);
    expect(accessTokenRes.body.error.code).toBe('QUERY_TOKEN_FORBIDDEN');
  });

  it('applies progressive login lockout per account and gives uniform errors for unknown emails', async () => {
    await request(app).post('/api/auth/setup').send({
      firstName: 'Admin',
      lastName: 'User',
      email: 'admin@test.edu',
      password: 'Password123',
    });

    const unknownRes = await request(app).post('/api/auth/login').send({
      email: 'nobody@test.edu',
      password: 'Password123',
    });
    expect(unknownRes.status).toBe(401);
    expect(unknownRes.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknownRes.body.error.message).toBe('Invalid email or password.');

    // Trigger 5 consecutive failures on admin@test.edu
    for (let i = 0; i < 5; i++) {
      const fail = await request(app).post('/api/auth/login').send({
        email: 'admin@test.edu',
        password: 'WrongPassword1',
      });
      expect(fail.status).toBe(401);
      expect(fail.body.error.code).toBe('INVALID_CREDENTIALS');
    }

    // 6th attempt (even with correct password) must be locked out with Retry-After
    const lockedRes = await request(app).post('/api/auth/login').send({
      email: 'admin@test.edu',
      password: 'Password123',
    });
    expect(lockedRes.status).toBe(429);
    expect(lockedRes.body.error.code).toBe('ACCOUNT_LOCKED');
    expect(Number(lockedRes.headers['retry-after'])).toBeGreaterThanOrEqual(1);
  });

  it('supports token expiry, refresh rotation, and logout-all session revocation', async () => {
    await request(app).post('/api/auth/setup').send({
      firstName: 'Super',
      lastName: 'Admin',
      email: 'super@test.edu',
      password: 'Password123',
    });

    const reg = await request(app).post('/api/auth/register').send({
      firstName: 'Stu',
      lastName: 'One',
      email: 'stu1@test.edu',
      password: 'Password123',
      role: 'student',
    });
    expect(reg.status).toBe(201);
    const firstToken = reg.body.token as string;

    // Refresh rotates the old token so the old token stops working
    const refresh = await request(app)
      .post('/api/auth/refresh')
      .set('Authorization', `Bearer ${firstToken}`);
    expect(refresh.status).toBe(200);
    const rotatedToken = refresh.body.token as string;
    expect(rotatedToken).not.toBe(firstToken);

    const oldCheck = await request(app).get('/api/state').set('Authorization', `Bearer ${firstToken}`);
    expect(oldCheck.status).toBe(401);

    const newCheck = await request(app).get('/api/state').set('Authorization', `Bearer ${rotatedToken}`);
    expect(newCheck.status).toBe(200);

    // Open a second session, then call logout-all -> both sessions must be revoked
    const login2 = await request(app).post('/api/auth/login').send({
      email: 'stu1@test.edu',
      password: 'Password123',
    });
    expect(login2.status).toBe(200);
    const secondToken = login2.body.token as string;

    const logoutAll = await request(app)
      .post('/api/auth/logout-all')
      .set('Authorization', `Bearer ${secondToken}`);
    expect(logoutAll.status).toBe(200);
    expect(logoutAll.body.revokedCount).toBe(2);

    expect((await request(app).get('/api/state').set('Authorization', `Bearer ${rotatedToken}`)).status).toBe(401);
    expect((await request(app).get('/api/state').set('Authorization', `Bearer ${secondToken}`)).status).toBe(401);

    // Expired token is rejected
    const login3 = await request(app).post('/api/auth/login').send({
      email: 'stu1@test.edu',
      password: 'Password123',
    });
    const expiringToken = login3.body.token as string;
    expireTokenForTests(expiringToken);
    expect((await request(app).get('/api/state').set('Authorization', `Bearer ${expiringToken}`)).status).toBe(401);
  });

  it('generates random temp passwords for admin-created users and enforces forced password change', async () => {
    const setup = await request(app).post('/api/auth/setup').send({
      firstName: 'Root',
      lastName: 'Admin',
      email: 'root@test.edu',
      password: 'Password123',
    });
    const adminToken = setup.body.token as string;

    const created = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: 'Temp',
        lastName: 'Student',
        email: 'temp@test.edu',
        role: 'student',
      });
    expect(created.status).toBe(201);
    expect(created.body.user.mustChangePassword).toBe(true);
    expect(typeof created.body.temporaryPassword).toBe('string');
    expect(created.body.temporaryPassword).not.toBe('TempInit!2026');

    const tempLogin = await request(app).post('/api/auth/login').send({
      email: 'temp@test.edu',
      password: created.body.temporaryPassword,
    });
    expect(tempLogin.status).toBe(200);
    const tempToken = tempLogin.body.token as string;

    // Blocked from regular mutations until password is changed
    const blocked = await request(app)
      .post('/api/tickets')
      .set('Authorization', `Bearer ${tempToken}`)
      .send({ subject: 'Test', message: 'Trying before password change.' });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    // Allowed to change password
    const changed = await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${tempToken}`)
      .send({ newPassword: 'NewSecurePassword9' });
    expect(changed.status).toBe(200);
    expect(changed.body.user.mustChangePassword).toBe(false);

    // Now mutations work
    const allowed = await request(app)
      .post('/api/tickets')
      .set('Authorization', `Bearer ${tempToken}`)
      .send({ subject: 'Unlocked', message: 'Password updated successfully.' });
    expect(allowed.status).toBe(201);
  });

  it('rejects oversized JSON payloads and spoofed image MIME types', async () => {
    const setup = await request(app).post('/api/auth/setup').send({
      firstName: 'Teach',
      lastName: 'Lead',
      email: 'lead@test.edu',
      password: 'Password123',
    });
    const token = setup.body.token as string;

    const course = await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'SEC-101', title: 'Security Basics' });
    expect(course.status).toBe(201);

    // Spoofed PNG header (actually plain text/HTML bytes)
    const spoofed = Buffer.from('<script>alert(1)</script>').toString('base64');
    const badImg = await request(app)
      .post('/api/questions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        courseId: course.body.course.id,
        prompt: 'Inspect the uploaded diagram.',
        imageUrl: `data:image/png;base64,${spoofed}`,
      });
    expect(badImg.status).toBe(400);
    expect(badImg.body.error.code).toBe('INVALID_UPLOAD');

    // Oversized non-upload payload (>1 MB)
    const huge = await request(app)
      .post('/api/tickets')
      .set('Authorization', `Bearer ${token}`)
      .send({ subject: 'Huge', message: 'x'.repeat(1_200_000) });
    expect(huge.status).toBe(413);
  });

  it('enforces publicRegistrationEnabled toggle in Global Settings and records institution/department on register', async () => {
    const setup = await request(app).post('/api/auth/setup').send({
      firstName: 'Root',
      lastName: 'Admin',
      email: 'regadmin@test.edu',
      password: 'Password123',
      institutionName: 'Harbor University',
      institutionCode: 'HU',
      departmentName: 'Physics',
      departmentCode: 'PHY',
    });
    expect(setup.status).toBe(201);
    const adminToken = setup.body.token as string;
    const instId = setup.body.institutions[0].id as string;
    const deptId = setup.body.departments[0].id as string;

    // Default status allows registration and exposes institutions/departments
    const statusOpen = await request(app).get('/api/auth/status');
    expect(statusOpen.body.publicRegistrationEnabled).toBe(true);
    expect(statusOpen.body.institutions).toHaveLength(1);
    expect(statusOpen.body.departments).toHaveLength(1);

    // Public teacher self-registration is blocked; admins provision teacher accounts
    const blockedTeacher = await request(app).post('/api/auth/register').send({
      firstName: 'Nadia',
      lastName: 'Chen',
      email: 'nadia@harbor.edu',
      password: 'Password123',
      role: 'teacher',
      institutionId: instId,
      departmentId: deptId,
    });
    expect(blockedTeacher.status).toBe(403);
    expect(blockedTeacher.body.error.code).toBe('ROLE_NOT_ALLOWED');

    // Student self-registration records institution + department
    const regStudent = await request(app).post('/api/auth/register').send({
      firstName: 'Nadia',
      lastName: 'Chen',
      email: 'nadia@harbor.edu',
      password: 'Password123',
      role: 'student',
      institutionId: instId,
      departmentId: deptId,
    });
    expect(regStudent.status).toBe(201);
    expect(regStudent.body.user.role).toBe('student');
    expect(regStudent.body.user.institutionId).toBe(instId);
    expect(regStudent.body.user.departmentId).toBe(deptId);

    // Admin disables public registration
    const disableRes = await request(app)
      .patch('/api/global-settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ publicRegistrationEnabled: false });
    expect(disableRes.status).toBe(200);
    expect(disableRes.body.globalSettings.publicRegistrationEnabled).toBe(false);

    const statusClosed = await request(app).get('/api/auth/status');
    expect(statusClosed.body.publicRegistrationEnabled).toBe(false);

    const blockedReg = await request(app).post('/api/auth/register').send({
      firstName: 'Blocked',
      lastName: 'Student',
      email: 'blocked@harbor.edu',
      password: 'Password123',
      role: 'student',
    });
    expect(blockedReg.status).toBe(403);
    expect(blockedReg.body.error.code).toBe('REGISTRATION_DISABLED');
  });

  it('enforces strict empty-start zero-auto-seed behavior and disables demo switching in all environments', async () => {
    for (const mode of ['development', 'production'] as const) {
      process.env.NODE_ENV = mode;

      const statusRes = await request(app).get('/api/auth/status');
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.needsSetup).toBe(true);
      expect(statusRes.body.userCount).toBe(0);
      expect(statusRes.body.demoModeEnabled).toBe(false);
      expect(statusRes.body.demoAccounts).toEqual([]);

      const switchRes = await request(app).post('/api/auth/demo-switch').send({ role: 'teacher' });
      expect(switchRes.status).toBe(404);
      expect(switchRes.body.error.code).toBe('DEMO_DISABLED');
    }
  });

  it('neutralizes CSV formula injection triggers (CWE-1236)', () => {
    expect(sanitizeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(sanitizeCsvCell('+1+1')).toBe("'+1+1");
    expect(sanitizeCsvCell('-cmd|calc')).toBe("'-cmd|calc");
    expect(sanitizeCsvCell('@HYPERLINK("http://evil")')).toBe("'@HYPERLINK(\"http://evil\")");
    expect(sanitizeCsvCell('  =1+1')).toBe("'  =1+1");
    expect(sanitizeCsvCell('\t=1+1')).toBe("'\t=1+1");
    expect(sanitizeCsvCell('Normal text')).toBe('Normal text');
    expect(sanitizeCsvCell(-42)).toBe('-42');
    expect(escapeCsvCell('=HYPERLINK("a","b")')).toBe('"\'=HYPERLINK(""a"",""b"")"');
  });

  it('blocks public self-registration for admin/super_admin roles', async () => {
    await request(app).post('/api/auth/setup').send({
      firstName: 'Root',
      lastName: 'Admin',
      email: 'root@univ.edu',
      password: 'Password123',
    });

    for (const forbiddenRole of ['teacher', 'admin', 'super_admin']) {
      const res = await request(app).post('/api/auth/register').send({
        firstName: 'Esc',
        lastName: 'User',
        email: `${forbiddenRole}@univ.edu`,
        password: 'Password123',
        role: forbiddenRole,
      });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ROLE_NOT_ALLOWED');
    }
  });

  it('supports hidden exam unhide, reset code redemption, maintenance mode blocking, and violation auto-submit', async () => {
    const setup = await request(app).post('/api/auth/setup').send({
      firstName: 'Root',
      lastName: 'Admin',
      email: 'root@univ.edu',
      password: 'Password123',
    });
    const superToken = setup.body.token as string;

    const teacherCreate = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        firstName: 'Prof',
        lastName: 'Lee',
        email: 'lee@univ.edu',
        password: 'Password123',
        role: 'teacher',
        mustChangePassword: false,
      });
    expect(teacherCreate.status).toBe(201);
    const teacherLogin = await request(app).post('/api/auth/login').send({
      email: 'lee@univ.edu',
      password: 'Password123',
    });
    expect(teacherLogin.status).toBe(200);
    const teacherToken = teacherLogin.body.token as string;

    const studentReg = await request(app).post('/api/auth/register').send({
      firstName: 'Sam',
      lastName: 'Student',
      email: 'sam@univ.edu',
      password: 'Password123',
      role: 'student',
    });
    const studentToken = studentReg.body.token as string;

    // 1. Create course, question, and live exam
    const courseRes = await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ code: 'CS201', title: 'Systems', term: 'Spring 2026' });
    const courseId = courseRes.body.course.id as string;

    const examRes = await request(app)
      .post('/api/exams')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({
        courseId,
        title: 'Systems Midterm',
        accessCode: 'SYS201',
        durationMinutes: 45,
        passingPercent: 60,
        status: 'live',
        requiresHandshake: false,
      });
    const examId = examRes.body.exam.id as string;

    await request(app)
      .post('/api/questions')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({
        courseId,
        examId,
        type: 'mcq',
        difficulty: 'Easy',
        points: 10,
        prompt: 'What is 2+2?',
        options: ['3', '4', '5', '6'],
        correctAnswer: '4',
      });

    // 2. Hide then unhide exam
    const hideRes = await request(app)
      .post(`/api/exams/${examId}/toggle-hidden`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(hideRes.status).toBe(200);
    expect(hideRes.body.hiddenExamIds).toContain(examId);

    const unhideRes = await request(app)
      .post(`/api/exams/${examId}/unhide`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(unhideRes.status).toBe(200);
    expect(unhideRes.body.hiddenExamIds).not.toContain(examId);

    // 3. Maintenance mode blocks student exam start with 503 MAINTENANCE_MODE
    await request(app)
      .patch('/api/global-settings')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ maintenanceMode: true });

    const blockedStart = await request(app)
      .post('/api/sessions/register-key')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ examId, accessCode: 'SYS201' });
    expect(blockedStart.status).toBe(503);
    expect(blockedStart.body.error.code).toBe('MAINTENANCE_MODE');

    await request(app)
      .patch('/api/global-settings')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ maintenanceMode: false });

    // 4. Enable autoSubmitOnViolationLimit with maxTabSwitches = 1 and trigger critical flag
    await request(app)
      .patch('/api/policy')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        requireProctorHandshake: false,
        autoSubmitOnViolationLimit: true,
        maxTabSwitches: 1,
      });

    const startRes = await request(app)
      .post('/api/sessions/register-key')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ examId, accessCode: 'SYS201' });
    expect(startRes.status).toBe(200);
    const sessionId = startRes.body.session.id as string;

    const flagRes = await request(app)
      .post(`/api/sessions/${sessionId}/flag`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ type: 'tab_switch', message: 'Switched browser tab during exam' });
    expect(flagRes.status).toBe(200);
    expect(flagRes.body.autoSubmitted).toBe(true);
    expect(flagRes.body.submission).toBeTruthy();
    expect(flagRes.body.session.status).toBe('force_ended');

    // 5. Complete Password Reset Redemption flow
    const resetReq = await request(app).post('/api/auth/request-admin-reset').send({
      email: 'sam@univ.edu',
      reason: 'Forgot my campus password',
    });
    expect(resetReq.status).toBe(201);
    const reqId = resetReq.body.request.id as string;

    const approveRes = await request(app)
      .patch(`/api/password-requests/${reqId}`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ status: 'approved' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.request.tempCode).toBeNull();
    const tempCode = approveRes.body.issuedCode as string;
    expect(tempCode).toMatch(/^TMP-/);

    const stateAfterApprove = await request(app)
      .get('/api/state')
      .set('Authorization', `Bearer ${superToken}`);
    expect(JSON.stringify(stateAfterApprove.body)).not.toContain(tempCode);

    const redeemRes = await request(app).post('/api/auth/redeem-reset-code').send({
      email: 'sam@univ.edu',
      tempCode,
      newPassword: 'NewPassword99',
    });
    expect(redeemRes.status).toBe(200);
    expect(redeemRes.body.ok).toBe(true);

    // Old token must be revoked
    const oldTokenCheck = await request(app)
      .get('/api/state')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(oldTokenCheck.status).toBe(401);

    // Code cannot be reused
    const reuseRes = await request(app).post('/api/auth/redeem-reset-code').send({
      email: 'sam@univ.edu',
      tempCode,
      newPassword: 'AnotherPassword99',
    });
    expect(reuseRes.status).toBe(401);

    // New password works for sign-in
    const loginNew = await request(app).post('/api/auth/login').send({
      email: 'sam@univ.edu',
      password: 'NewPassword99',
    });
    expect(loginNew.status).toBe(200);
  });
});
