import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const tempDbPath = path.join(os.tmpdir(), `examshield-test-${Date.now()}.sqlite`);
process.env.DATABASE_PATH = tempDbPath;

const { createExpressApp } = await import('../server/app.ts');
const { resetRateLimitsForTests } = await import('../server/middleware/rateLimit.ts');
const { resetLockoutsForTests } = await import('../server/services/lockout.ts');
const {
  computeSessionRemainingSeconds,
  isSessionExpired,
  validateAndRecordFlags,
} = await import('../server/services/examEngine.ts');
const { consumeStreamTicket, getRepository, getState, resetStateToEmpty, saveState } = await import('../server/store.ts');
const { SqliteStateRepository } = await import('../server/repository.ts');

const app = createExpressApp();

const tokens: Partial<Record<'student' | 'teacher' | 'admin' | 'super_admin', string>> = {};

async function ensureRoleToken(role: 'student' | 'teacher' | 'admin' | 'super_admin'): Promise<string> {
  if (tokens[role]) return tokens[role]!;

  if (role === 'super_admin') {
    const setupRes = await request(app).post('/api/auth/setup').send({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'super@test.edu',
      password: 'Password123',
    });
    expect(setupRes.status).toBe(201);
    expect(setupRes.body.user.institutionalId).toBe('SUP-2026-0001');
    tokens.super_admin = setupRes.body.token as string;
    return tokens.super_admin;
  }

  if (role === 'admin') {
    const superToken = await ensureRoleToken('super_admin');
    const createRes = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        firstName: 'Admin',
        lastName: 'User',
        email: 'admin@test.edu',
        password: 'Password123',
        role: 'admin',
        mustChangePassword: false,
      });
    expect(createRes.status).toBe(201);
    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'admin@test.edu',
      password: 'Password123',
    });
    expect(loginRes.status).toBe(200);
    tokens.admin = loginRes.body.token as string;
    return tokens.admin;
  }

  if (role === 'teacher') {
    const superToken = await ensureRoleToken('super_admin');
    const createRes = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        firstName: 'Teacher',
        lastName: 'User',
        email: 'teacher@test.edu',
        password: 'Password123',
        role: 'teacher',
        mustChangePassword: false,
      });
    expect(createRes.status).toBe(201);
    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'teacher@test.edu',
      password: 'Password123',
    });
    expect(loginRes.status).toBe(200);
    tokens.teacher = loginRes.body.token as string;
    return tokens.teacher;
  }

  const regRes = await request(app).post('/api/auth/register').send({
    firstName: role[0].toUpperCase() + role.slice(1),
    lastName: 'User',
    email: `${role}@test.edu`,
    password: 'Password123',
    role,
  });
  expect(regRes.status).toBe(201);
  tokens[role] = regRes.body.token as string;
  return tokens[role]!;
}

describe('ExamShield Pro Clean-Slate Real-Data API & Security', () => {
  beforeEach(() => {
    resetRateLimitsForTests();
    resetLockoutsForTests();
  });

  afterAll(() => {
    getRepository().close();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${tempDbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it('starts completely empty with 0 rows across every collection and needsSetup=true', async () => {
    const statusRes = await request(app).get('/api/auth/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.needsSetup).toBe(true);
    expect(statusRes.body.userCount).toBe(0);

    const state = getState();
    expect(state.institutions.length).toBe(0);
    expect(state.departments.length).toBe(0);
    expect(state.users.length).toBe(0);
    expect(state.courses.length).toBe(0);
    expect(state.exams.length).toBe(0);
    expect(state.questions.length).toBe(0);
    expect(state.sessions.length).toBe(0);
    expect(state.submissions.length).toBe(0);
    expect(state.notifications.length).toBe(0);
    expect(state.tickets.length).toBe(0);
    expect(state.passwordResetRequests.length).toBe(0);
    expect(state.auditLogs.length).toBe(0);
    expect(state.backups.length).toBe(0);

    const demoRes = await request(app).post('/api/auth/demo-switch').send({ role: 'student' });
    expect(demoRes.status).toBe(404);
    expect(demoRes.body.error.code).toBe('DEMO_DISABLED');
  });

  it('exposes health endpoint using SQLite driver and sets iframe-friendly security headers in non-production', async () => {
    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'https://aistudio.google.com');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.storageDriver).toBe(getRepository().driver);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeUndefined();
    expect(res.headers['content-security-policy']).toContain("object-src 'none'");
    expect(res.headers['content-security-policy']).toContain('https://aistudio.google.com');
    expect(res.headers['content-security-policy']).not.toContain('frame-ancestors *');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('initializes first Super Admin via /api/auth/setup and blocks duplicate setup', async () => {
    const token = await ensureRoleToken('super_admin');
    expect(typeof token).toBe('string');

    const statusRes = await request(app).get('/api/auth/status');
    expect(statusRes.body.needsSetup).toBe(false);
    expect(statusRes.body.userCount).toBe(1);

    const secondSetup = await request(app).post('/api/auth/setup').send({
      firstName: 'Second',
      lastName: 'Admin',
      email: 'second@test.edu',
      password: 'Password123',
    });
    expect(secondSetup.status).toBe(409);
    expect(secondSetup.body.error.code).toBe('ALREADY_INITIALIZED');
  });

  it('rejects bearer tokens passed in query strings on /api/events', async () => {
    const res = await request(app).get('/api/events?token=should-never-work');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('QUERY_TOKEN_FORBIDDEN');
  });

  it('issues a single-use SSE stream ticket, rejects reuse, and refuses missing/invalid tickets', async () => {
    const token = await ensureRoleToken('student');
    const ticketRes = await request(app)
      .post('/api/realtime/ticket')
      .set('Authorization', `Bearer ${token}`);
    expect(ticketRes.status).toBe(200);
    expect(typeof ticketRes.body.ticket).toBe('string');

    const ticket = ticketRes.body.ticket as string;
    const firstConsume = consumeStreamTicket(ticket);
    expect(firstConsume).not.toBeNull();
    expect(firstConsume?.role).toBe('student');

    // Replaying the same ticket over SSE must be rejected with 401
    const replayRes = await request(app).get(`/api/events?ticket=${encodeURIComponent(ticket)}`);
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe('INVALID_STREAM_TICKET');

    const badRes = await request(app).get('/api/events?ticket=invalid-ticket');
    expect(badRes.status).toBe(401);
    expect(badRes.body.error.code).toBe('INVALID_STREAM_TICKET');
  });

  it('revokes bearer token on logout', async () => {
    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'student@test.edu',
      password: 'Password123',
    });
    expect(loginRes.status).toBe(200);
    const token = loginRes.body.token as string;

    const okRes = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(okRes.status).toBe(200);

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${token}`);
    expect(logoutRes.status).toBe(200);

    const afterRes = await request(app).get('/api/state').set('Authorization', `Bearer ${token}`);
    expect(afterRes.status).toBe(401);
  });

  it('supports creating a course with 0 departments, publishing an exam, and enforcing RBAC', async () => {
    const studentToken = await ensureRoleToken('student');
    const teacherToken = await ensureRoleToken('teacher');
    const adminToken = await ensureRoleToken('admin');
    const superToken = await ensureRoleToken('super_admin');

    // Teacher creates a course before any department exists
    const courseRes = await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ code: 'CS-101', title: 'Intro to Computing' });
    expect(courseRes.status).toBe(201);
    expect(courseRes.body.course.departmentId).toBe('');

    const examRes = await request(app)
      .post('/api/exams')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ courseId: courseRes.body.course.id, title: 'Midterm 1', accessCode: 'MID101' });
    expect(examRes.status).toBe(201);
    expect(examRes.body.exam.accessCode).toBe('MID101');

    // Student cannot mutate departments or institutions
    const sToAdmin = await request(app)
      .post('/api/departments')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ name: 'Unauthorized Dept', code: 'BAD' });
    expect(sToAdmin.status).toBe(403);

    const sToSuper = await request(app)
      .post('/api/institutions')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ name: 'Nope Univ', code: 'NOPE', domain: 'nope.edu' });
    expect(sToSuper.status).toBe(403);

    // Teacher cannot access global settings
    const tToSuper = await request(app)
      .patch('/api/global-settings')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ maintenanceMode: true });
    expect(tToSuper.status).toBe(403);

    // Admin can fetch presence snapshot
    const aPresence = await request(app).get('/api/presence').set('Authorization', `Bearer ${adminToken}`);
    expect(aPresence.status).toBe(200);
    expect(Array.isArray(aPresence.body.presence)).toBe(true);

    // Super Admin sees sqlite driver
    const saState = await request(app).get('/api/state').set('Authorization', `Bearer ${superToken}`);
    expect(saState.status).toBe(200);
    expect(saState.body.systemHealth.storageDriver).toBe('sqlite');
    expect(saState.body.user.passwordHash).toBeUndefined();
    expect('passwordHash' in saState.body.user).toBe(false);

    // Enforce HTTP 410 EXAM_EXPIRED and auto-submit when progress is saved past the grace period
    const regKeyRes = await request(app)
      .post('/api/sessions/register-key')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ examId: examRes.body.exam.id, accessCode: 'MID101', cameraActive: true });
    expect(regKeyRes.status).toBe(200);
    const sessionId = regKeyRes.body.session.id as string;

    const approveRes = await request(app)
      .post(`/api/sessions/${sessionId}/approve-key`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({});
    expect(approveRes.status).toBe(200);

    // Record an integrity flag so it is persisted relationally in integrity_flags
    const flagRes = await request(app)
      .post(`/api/sessions/${sessionId}/flag`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ type: 'tab_switch', message: 'Left exam tab briefly.' });
    expect(flagRes.status).toBe(200);

    // Force deadline past the 15s grace period
    const liveSession = getState().sessions.find((s) => s.id === sessionId)!;
    liveSession.expiresAt = new Date(Date.now() - 30_000).toISOString();
    liveSession.draftAnswers = { 'q-1': 'Saved answer before expiry' };
    saveState();

    const expiredRes = await request(app)
      .post(`/api/sessions/${sessionId}/progress`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ draftAnswers: { 'q-1': 'Late answer' } });
    expect(expiredRes.status).toBe(410);
    expect(expiredRes.body.error.code).toBe('EXAM_EXPIRED');
    expect(expiredRes.body.error.details?.submission?.receiptCode).toMatch(/^RCP-2026-/);
  });

  it('uses normalized relational SQLite tables (no app_state blob) and persists auth_sessions across restarts', async () => {
    const repo = getRepository();
    const tables = repo.getTableNames?.() ?? [];
    const requiredTables = [
      'institutions',
      'departments',
      'users',
      'user_settings',
      'auth_sessions',
      'courses',
      'exams',
      'questions',
      'exam_sessions',
      'integrity_flags',
      'submissions',
      'notifications',
      'tickets',
      'password_reset_requests',
      'audit_logs',
      'backups',
      'security_policy',
      'global_settings',
    ];
    for (const table of requiredTables) {
      expect(tables).toContain(table);
    }
    expect(tables).not.toContain('app_state');
    expect(tables).not.toContain('users_ref');

    // Reopen the same SQLite database file to simulate a server restart
    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'student@test.edu',
      password: 'Password123',
    });
    expect(loginRes.status).toBe(200);
    const rawToken = loginRes.body.token as string;
    const crypto = await import('node:crypto');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const reopened = new SqliteStateRepository(tempDbPath);
    try {
      const persistedSession = reopened.getAuthSession(tokenHash);
      expect(persistedSession).not.toBeNull();
      expect(persistedSession?.userId).toBe(loginRes.body.user.id);
      // Raw token must never be stored directly
      expect(reopened.getAuthSession(rawToken)).toBeNull();

      const loaded = reopened.load();
      expect(loaded).not.toBeNull();
      expect(loaded!.users.length).toBeGreaterThanOrEqual(4);
      expect(loaded!.sessions.some((s) => s.flags.length === 1)).toBe(true);
    } finally {
      reopened.close();
    }
  });

  it('requires super_admin and exact RESET ALL DATA confirmation for full reset', async () => {
    const teacherToken = await ensureRoleToken('teacher');
    const superToken = await ensureRoleToken('super_admin');

    const forbidden = await request(app)
      .post('/api/superadmin/reset-all')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ confirmText: 'RESET ALL DATA' });
    expect(forbidden.status).toBe(403);

    const badConfirm = await request(app)
      .post('/api/superadmin/reset-all')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ confirmText: 'nope' });
    expect(badConfirm.status).toBe(400);

    const ok = await request(app)
      .post('/api/superadmin/reset-all')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ confirmText: 'RESET ALL DATA' });
    expect(ok.status).toBe(200);
    expect(ok.body.needsSetup).toBe(true);

    const statusAfter = await request(app).get('/api/auth/status');
    expect(statusAfter.body.needsSetup).toBe(true);
    expect(statusAfter.body.userCount).toBe(0);
    expect(getState().courses.length).toBe(0);
    expect(getState().exams.length).toBe(0);
    expect(getState().auditLogs.length).toBe(0);
  });

  it('enforces server-authoritative exam timers and deduplicates integrity flags', () => {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const state = getState();
    state.institutions.push({
      id: 'inst-unit',
      name: 'Unit Institute',
      code: 'UNIT',
      domain: 'unit.edu',
      createdAt: nowIso,
    });
    state.departments.push({
      id: 'dept-unit',
      institutionId: 'inst-unit',
      name: 'CS',
      code: 'CS',
      createdAt: nowIso,
    });
    state.users.push({
      id: 'usr-unit',
      firstName: 'Unit',
      lastName: 'Student',
      fullName: 'Unit Student',
      email: 'unit@unit.edu',
      passwordHash: 'unused-unit-hash',
      role: 'student',
      institutionalId: 'STU-UNIT-001',
      institutionId: 'inst-unit',
      departmentId: 'dept-unit',
      assignedDepartmentIds: [],
      status: 'active',
      mustChangePassword: false,
      telegramUsername: '',
      avatarKey: 'student',
      avatarUrl: null,
      lastLoginAt: nowIso,
      createdAt: nowIso,
    });
    state.courses.push({
      id: 'crs-unit',
      code: 'UNIT101',
      title: 'Unit Course',
      departmentId: 'dept-unit',
      teacherId: 'usr-unit',
      term: 'Fall 2026',
      enrolledStudentIds: ['usr-unit'],
      createdAt: nowIso,
    });
    state.exams.push({
      id: 'exm-unit',
      courseId: 'crs-unit',
      departmentId: 'dept-unit',
      teacherId: 'usr-unit',
      title: 'Unit Exam',
      description: 'Unit test exam',
      accessCode: 'UNIT01',
      durationMinutes: 10,
      passingPercent: 60,
      status: 'live',
      requiresHandshake: false,
      shuffleQuestions: false,
      startsAt: nowIso,
      endsAt: new Date(now + 600_000).toISOString(),
      createdAt: nowIso,
    });
    const session = {
      id: 'ses-unit',
      examId: 'exm-unit',
      studentId: 'usr-unit',
      handshakeKey: 'HK-1234',
      status: 'in_progress' as const,
      cameraActive: true,
      lastHeartbeatAt: nowIso,
      lastFrameLabel: 'Nominal',
      currentQuestionIndex: 0,
      totalQuestions: 1,
      answeredCount: 0,
      timeRemainingSeconds: 120,
      expiresAt: new Date(now + 120_000).toISOString(),
      riskScore: 0,
      trustScore: 100,
      flags: [],
      draftAnswers: {},
      draftRevision: 0,
      flaggedQuestionIds: [],
      warningsFromTeacher: [],
      startedAt: nowIso,
      submittedAt: null,
    };
    state.sessions.push(session);
    saveState();

    expect(computeSessionRemainingSeconds(session, now)).toBe(120);
    expect(isSessionExpired(session, now)).toBe(false);

    const expiredWithinGrace = { ...session, expiresAt: new Date(now - 5_000).toISOString() };
    expect(isSessionExpired(expiredWithinGrace, now, true)).toBe(false);
    expect(isSessionExpired(expiredWithinGrace, now, false)).toBe(true);

    const first = validateAndRecordFlags(
      session,
      [
        { type: 'tab_switch', message: 'Switched tab once.' },
        { type: 'tab_switch', message: 'Duplicate burst event.' },
      ],
      now
    );
    expect(first.accepted.length).toBe(1);
    expect(first.deduplicated).toBe(1);
    expect(first.accepted[0].severity).toBe('critical');

    session.status = 'submitted' as any;
    expect(() =>
      validateAndRecordFlags(session, [{ type: 'window_blur', message: 'Late blur' }], now)
    ).toThrow('SESSION_NOT_ACTIVE');

    resetStateToEmpty();
  });

  it('rate limits excessive login attempts with HTTP 429 and Retry-After', async () => {
    let lastRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'notfound@example.com', password: 'wrongpassword1' });

    for (let i = 0; i < 11; i++) {
      lastRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'notfound@example.com', password: 'wrongpassword1' });
    }

    expect(lastRes.status).toBe(429);
    expect(lastRes.body.error.code).toBe('RATE_LIMITED');
    expect(Number(lastRes.headers['retry-after'])).toBeGreaterThanOrEqual(1);
  });

  it('returns structured 404 JSON on unknown /api routes', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('uses safe fallback defaults when env vars are missing and falls back locally without GEMINI_API_KEY', async () => {
    const { DEFAULT_DATABASE_PATH, DEFAULT_SEED_DEMO_PASSWORD, getAppUrl, getDatabasePath, getSeedDemoPassword } =
      await import('../server/config.ts');
    const { gradeEssayWithAi, generateCohortSummaryWithAi } = await import('../server/gemini.ts');

    const prevDb = process.env.DATABASE_PATH;
    const prevPw = process.env.SEED_DEMO_PASSWORD;
    const prevUrl = process.env.APP_URL;
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.DATABASE_PATH;
    delete process.env.SEED_DEMO_PASSWORD;
    delete process.env.APP_URL;
    delete process.env.GEMINI_API_KEY;

    try {
      expect(getDatabasePath()).toBe(DEFAULT_DATABASE_PATH);
      expect(DEFAULT_DATABASE_PATH).toBe('/tmp/examshield.sqlite');
      expect(getSeedDemoPassword()).toBe(DEFAULT_SEED_DEMO_PASSWORD);
      expect(DEFAULT_SEED_DEMO_PASSWORD).toBe('DemoPass@2026');
      expect(getAppUrl(3000)).toBe('http://127.0.0.1:3000');

      const grade = await gradeEssayWithAi({
        questionPrompt: 'Explain bias vs variance.',
        studentAnswer: 'Bias measures systematic error while variance measures sensitivity to training data overfitting.',
        rubric: [{ id: 'r1', name: 'Accuracy', weightPercent: 100, maxPoints: 10, description: 'Correct concepts.' }],
      });
      expect(grade.source).toBe('local-fallback');
      expect(grade.totalSuggested).toBeGreaterThan(0);

      const cohort = await generateCohortSummaryWithAi({
        totalSubmissions: 4,
        avgScore: 78,
        passRate: 75,
        flaggedCount: 1,
        courseBreakdown: [{ course: 'CS-301', avgScore: 82, passRate: 80, count: 4 }],
        difficultyBreakdown: [{ difficulty: 'Hard', accuracy: 62 }],
      });
      expect(cohort.source).toBe('local-fallback');
      expect(cohort.summary).toContain('78%');
    } finally {
      if (prevDb !== undefined) process.env.DATABASE_PATH = prevDb;
      if (prevPw !== undefined) process.env.SEED_DEMO_PASSWORD = prevPw;
      if (prevUrl !== undefined) process.env.APP_URL = prevUrl;
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });
});
