import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

const tempDbPath = path.join(os.tmpdir(), `examshield-phase1-${Date.now()}.sqlite`);
process.env.DATABASE_PATH = tempDbPath;

const { createExpressApp } = await import('../server/app.ts');
const { resetRateLimitsForTests } = await import('../server/middleware/rateLimit.ts');
const { resetLockoutsForTests } = await import('../server/services/lockout.ts');
const { isEventVisibleToClient } = await import('../server/realtime.ts');
const { computeTotpCode } = await import('../server/services/totp.ts');
const { getRepository, getState, resetStateToEmpty, saveState } = await import('../server/store.ts');

const app = createExpressApp();

const envSnapshot = {
  NODE_ENV: process.env.NODE_ENV,
  DEV_SHOW_OTP: process.env.DEV_SHOW_OTP,
};

function restoreEnv() {
  for (const [k, v] of Object.entries(envSnapshot)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

async function setupMultiInstitutionWorld() {
  const setup = await request(app).post('/api/auth/setup').send({
    firstName: 'Root',
    lastName: 'Super',
    email: 'super@root.edu',
    password: 'Password123',
    institutionName: 'Alpha University',
    institutionCode: 'ALPHA',
    departmentName: 'Computer Science',
    departmentCode: 'CS',
  });
  expect(setup.status).toBe(201);
  const superToken = setup.body.token as string;
  const instA = setup.body.institutions[0].id as string;
  const deptA = setup.body.departments[0].id as string;

  const instBRes = await request(app)
    .post('/api/institutions')
    .set('Authorization', `Bearer ${superToken}`)
    .send({ name: 'Beta Institute', code: 'BETA', domain: 'beta.edu', location: 'West' });
  expect(instBRes.status).toBe(201);
  const instB = instBRes.body.institution.id as string;

  const deptBRes = await request(app)
    .post('/api/departments')
    .set('Authorization', `Bearer ${superToken}`)
    .send({ institutionId: instB, name: 'Physics', code: 'PHY' });
  expect(deptBRes.status).toBe(201);
  const deptB = deptBRes.body.department.id as string;

  const createUser = async (payload: Record<string, unknown>) => {
    const created = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ password: 'Password123', mustChangePassword: false, ...payload });
    expect(created.status).toBe(201);
    const login = await request(app).post('/api/auth/login').send({
      email: payload.email,
      password: 'Password123',
    });
    expect(login.status).toBe(200);
    return { user: created.body.user, token: login.body.token as string };
  };

  const adminA = await createUser({
    firstName: 'Alice',
    lastName: 'Admin',
    email: 'admin.a@alpha.edu',
    role: 'admin',
    institutionId: instA,
    departmentId: deptA,
  });
  const adminB = await createUser({
    firstName: 'Bob',
    lastName: 'Admin',
    email: 'admin.b@beta.edu',
    role: 'admin',
    institutionId: instB,
    departmentId: deptB,
  });
  const teacherA = await createUser({
    firstName: 'Tessa',
    lastName: 'Teacher',
    email: 'teacher.a@alpha.edu',
    role: 'teacher',
    institutionId: instA,
    departmentId: deptA,
  });
  const teacherB = await createUser({
    firstName: 'Tom',
    lastName: 'Teacher',
    email: 'teacher.b@alpha.edu',
    role: 'teacher',
    institutionId: instA,
    departmentId: deptA,
  });
  const studentAReg = await request(app).post('/api/auth/register').send({
    firstName: 'Sam',
    lastName: 'Student',
    email: 'student.a@alpha.edu',
    password: 'Password123',
    role: 'student',
    institutionId: instA,
    departmentId: deptA,
  });
  expect(studentAReg.status).toBe(201);

  return {
    superToken,
    superUser: setup.body.user,
    instA,
    deptA,
    instB,
    deptB,
    adminA,
    adminB,
    teacherA,
    teacherB,
    studentA: { user: studentAReg.body.user, token: studentAReg.body.token as string },
  };
}

describe('Phase 1 Comprehensive Authorization & Auth Hardening', () => {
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

  it('prevents students from reading access codes, correct answers, rubric notes, or questions before session starts, and blocks self-approval', async () => {
    const w = await setupMultiInstitutionWorld();

    const courseRes = await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${w.teacherA.token}`)
      .send({ code: 'CS101', title: 'Algorithms', departmentId: w.deptA });
    const courseId = courseRes.body.course.id as string;

    const examRes = await request(app)
      .post('/api/exams')
      .set('Authorization', `Bearer ${w.teacherA.token}`)
      .send({
        courseId,
        title: 'Algorithms Final',
        accessCode: 'SECRET99',
        durationMinutes: 60,
        status: 'live',
        requiresHandshake: true,
      });
    const examId = examRes.body.exam.id as string;

    await request(app)
      .post('/api/questions')
      .set('Authorization', `Bearer ${w.teacherA.token}`)
      .send({
        courseId,
        examId,
        type: 'mcq',
        points: 10,
        prompt: 'What is the time complexity of merge sort?',
        options: ['O(n)', 'O(n log n)', 'O(n^2)'],
        correctAnswer: 'O(n log n)',
        rubric: [
          {
            id: 'rub-1',
            name: 'Correctness',
            weightPercent: 100,
            maxPoints: 10,
            description: 'PRIVATE_RUBRIC_ANSWER_KEY',
          },
        ],
      });

    // Before starting exam: student sees exam metadata WITHOUT accessCode and NO questions
    const preState = await request(app)
      .get('/api/state')
      .set('Authorization', `Bearer ${w.studentA.token}`);
    expect(preState.status).toBe(200);
    const preExam = preState.body.exams.find((e: { id: string }) => e.id === examId);
    expect(preExam).toBeTruthy();
    expect(preExam.accessCode).toBeUndefined();
    expect(preState.body.questions).toEqual([]);
    const preJson = JSON.stringify(preState.body);
    expect(preJson).not.toContain('SECRET99');
    expect(preJson).not.toContain('PRIVATE_RUBRIC_ANSWER_KEY');
    expect(preJson).not.toContain('correctAnswer');

    // Register handshake key -> still waiting_handshake, no questions yet, no self-approval allowed
    const regKey = await request(app)
      .post('/api/sessions/register-key')
      .set('Authorization', `Bearer ${w.studentA.token}`)
      .send({ examId, accessCode: 'SECRET99' });
    expect(regKey.status).toBe(200);
    const sessionId = regKey.body.session.id as string;
    expect(regKey.body.session.status).toBe('waiting_handshake');

    const selfApprove = await request(app)
      .post(`/api/sessions/${sessionId}/approve-key`)
      .set('Authorization', `Bearer ${w.studentA.token}`)
      .send({ selfSimulate: true });
    expect(selfApprove.status).toBe(403);

    const stillWaiting = await request(app)
      .get('/api/state')
      .set('Authorization', `Bearer ${w.studentA.token}`);
    expect(stillWaiting.body.questions).toEqual([]);

    // Teacher approves -> student receives question prompt, still NO correctAnswer/accessCode/rubric description
    const approved = await request(app)
      .post(`/api/sessions/${sessionId}/approve-key`)
      .set('Authorization', `Bearer ${w.teacherA.token}`)
      .send({});
    expect(approved.status).toBe(200);

    const activeState = await request(app)
      .get('/api/state')
      .set('Authorization', `Bearer ${w.studentA.token}`);
    expect(activeState.body.questions).toHaveLength(1);
    expect(activeState.body.questions[0].prompt).toBe('What is the time complexity of merge sort?');
    expect(activeState.body.questions[0].correctAnswer).toBeUndefined();
    const activeJson = JSON.stringify(activeState.body);
    expect(activeJson).not.toContain('SECRET99');
    expect(activeJson).not.toContain('PRIVATE_RUBRIC_ANSWER_KEY');
    expect(activeJson).not.toContain('correctAnswer');
  });

  it('enforces strict teacher ownership across courses, exams, questions, sessions, and submissions', async () => {
    const w = await setupMultiInstitutionWorld();

    const courseRes = await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${w.teacherA.token}`)
      .send({ code: 'OWN101', title: 'Teacher A Course', departmentId: w.deptA });
    const courseId = courseRes.body.course.id as string;

    const examRes = await request(app)
      .post('/api/exams')
      .set('Authorization', `Bearer ${w.teacherA.token}`)
      .send({
        courseId,
        title: 'Teacher A Exam',
        accessCode: 'OWNCODE1',
        status: 'live',
        requiresHandshake: true,
      });
    const examId = examRes.body.exam.id as string;

    const qRes = await request(app)
      .post('/api/questions')
      .set('Authorization', `Bearer ${w.teacherA.token}`)
      .send({
        courseId,
        examId,
        type: 'mcq',
        points: 10,
        prompt: 'Owner question?',
        options: ['Yes', 'No'],
        correctAnswer: 'Yes',
      });
    const questionId = qRes.body.question.id as string;

    // Student starts exam -> waiting handshake
    const regKey = await request(app)
      .post('/api/sessions/register-key')
      .set('Authorization', `Bearer ${w.studentA.token}`)
      .send({ examId, accessCode: 'OWNCODE1' });
    const sessionId = regKey.body.session.id as string;

    // Teacher B cannot view Teacher A's exam/question/session in /api/state
    const tbState = await request(app)
      .get('/api/state')
      .set('Authorization', `Bearer ${w.teacherB.token}`);
    expect(tbState.body.exams.some((e: { id: string }) => e.id === examId)).toBe(false);
    expect(tbState.body.questions.some((q: { id: string }) => q.id === questionId)).toBe(false);
    expect(tbState.body.sessions.some((s: { id: string }) => s.id === sessionId)).toBe(false);

    // Teacher B blocked from mutating Teacher A's resources
    expect(
      (
        await request(app)
          .post('/api/exams')
          .set('Authorization', `Bearer ${w.teacherB.token}`)
          .send({ courseId, title: 'Hijack Exam', accessCode: 'HIJACK1' })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/exams/${examId}`)
          .set('Authorization', `Bearer ${w.teacherB.token}`)
          .send({ title: 'Tampered' })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/questions/${questionId}`)
          .set('Authorization', `Bearer ${w.teacherB.token}`)
          .send({ prompt: 'Tampered' })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .delete(`/api/questions/${questionId}`)
          .set('Authorization', `Bearer ${w.teacherB.token}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/sessions/${sessionId}/approve-key`)
          .set('Authorization', `Bearer ${w.teacherB.token}`)
          .send({})
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/sessions/${sessionId}/warn`)
          .set('Authorization', `Bearer ${w.teacherB.token}`)
          .send({ message: 'Unauthorized warning' })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/sessions/${sessionId}/force-end`)
          .set('Authorization', `Bearer ${w.teacherB.token}`)
      ).status
    ).toBe(403);

    // Teacher A approves, student submits, Teacher B cannot grade it
    await request(app)
      .post(`/api/sessions/${sessionId}/approve-key`)
      .set('Authorization', `Bearer ${w.teacherA.token}`)
      .send({});
    const subRes = await request(app)
      .post(`/api/sessions/${sessionId}/submit`)
      .set('Authorization', `Bearer ${w.studentA.token}`)
      .send({ answers: { [questionId]: 'Yes' } });
    expect(subRes.status).toBe(200);
    const submissionId = subRes.body.submission.id as string;

    expect(
      (
        await request(app)
          .post(`/api/submissions/${submissionId}/grade`)
          .set('Authorization', `Bearer ${w.teacherB.token}`)
          .send({ score: 0, feedback: 'Malicious override' })
      ).status
    ).toBe(403);

    // Teacher B also cannot run AI rubric grading referencing Teacher A's question
    expect(
      (
        await request(app)
          .post('/api/ai/grade-essay')
          .set('Authorization', `Bearer ${w.teacherB.token}`)
          .send({
            questionId,
            questionPrompt: 'Owner question?',
            studentAnswer: 'Test essay answer',
            rubric: [
              { id: 'r1', name: 'Accuracy', weightPercent: 100, maxPoints: 10, description: 'Check' },
            ],
          })
      ).status
    ).toBe(403);
  });

  it('isolates admins by institution and blocks modifying super_admin accounts or other institutions policy', async () => {
    const w = await setupMultiInstitutionWorld();

    // Admin A cannot create a department in Institution B
    expect(
      (
        await request(app)
          .post('/api/departments')
          .set('Authorization', `Bearer ${w.adminA.token}`)
          .send({ institutionId: w.instB, name: 'Bad Dept', code: 'BAD' })
      ).status
    ).toBe(403);

    // Admin A cannot modify or delete Admin B or Super Admin
    expect(
      (
        await request(app)
          .patch(`/api/admin/users/${w.adminB.user.id}`)
          .set('Authorization', `Bearer ${w.adminA.token}`)
          .send({ status: 'suspended' })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .delete(`/api/admin/users/${w.adminB.user.id}`)
          .set('Authorization', `Bearer ${w.adminA.token}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/admin/users/${w.superUser.id}`)
          .set('Authorization', `Bearer ${w.adminA.token}`)
          .send({ status: 'suspended' })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .delete(`/api/admin/users/${w.superUser.id}`)
          .set('Authorization', `Bearer ${w.adminA.token}`)
      ).status
    ).toBe(403);

    // Admin A cannot create an admin (403), super_admin (400 rejected by schema), or cross-institution user (403)
    expect(
      (
        await request(app)
          .post('/api/admin/users')
          .set('Authorization', `Bearer ${w.adminA.token}`)
          .send({ firstName: 'X', lastName: 'Y', email: 'esc-adm@alpha.edu', role: 'admin' })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/admin/users')
          .set('Authorization', `Bearer ${w.adminA.token}`)
          .send({ firstName: 'X', lastName: 'Y', email: 'esc-sup@alpha.edu', role: 'super_admin' })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/admin/users')
          .set('Authorization', `Bearer ${w.adminA.token}`)
          .send({
            firstName: 'X',
            lastName: 'Y',
            email: 'cross@beta.edu',
            role: 'student',
            institutionId: w.instB,
          })
      ).status
    ).toBe(403);

    // Ticket cross-institution isolation
    const studentTicket = await request(app)
      .post('/api/tickets')
      .set('Authorization', `Bearer ${w.studentA.token}`)
      .send({ subject: 'Alpha Help', message: 'Need help in Alpha.' });
    const ticketId = studentTicket.body.ticket.id as string;

    expect(
      (
        await request(app)
          .patch(`/api/tickets/${ticketId}`)
          .set('Authorization', `Bearer ${w.adminB.token}`)
          .send({ status: 'resolved' })
      ).status
    ).toBe(403);

    // Per-institution security policy isolation
    expect(
      (
        await request(app)
          .patch('/api/policy')
          .set('Authorization', `Bearer ${w.adminA.token}`)
          .send({ institutionId: w.instB, maxTabSwitches: 8 })
      ).status
    ).toBe(403);

    const patchA = await request(app)
      .patch('/api/policy')
      .set('Authorization', `Bearer ${w.adminA.token}`)
      .send({ maxTabSwitches: 7 });
    expect(patchA.status).toBe(200);
    expect(patchA.body.policy.maxTabSwitches).toBe(7);

    const stateB = await request(app)
      .get('/api/state')
      .set('Authorization', `Bearer ${w.adminB.token}`);
    expect(stateB.body.policy.maxTabSwitches).not.toBe(7);
  });

  it('always requires second factor for super_admin, gates previewCode, and supports TOTP + single-use recovery codes', async () => {
    const w = await setupMultiInstitutionWorld();

    // Without DEV_SHOW_OTP: previewCode is NEVER leaked, and requireOtp:false is ignored
    delete process.env.DEV_SHOW_OTP;
    const loginNoBypass = await request(app).post('/api/auth/login').send({
      email: 'super@root.edu',
      password: 'Password123',
      requireOtp: false,
    });
    expect(loginNoBypass.status).toBe(200);
    expect(loginNoBypass.body.requiresOtp).toBe(true);
    expect(loginNoBypass.body.token).toBeUndefined();
    expect(loginNoBypass.body.previewCode).toBeUndefined();

    // Even with DEV_SHOW_OTP=true in production: previewCode is NEVER leaked
    process.env.DEV_SHOW_OTP = 'true';
    process.env.NODE_ENV = 'production';
    const prodLogin = await request(app).post('/api/auth/login').send({
      email: 'super@root.edu',
      password: 'Password123',
    });
    expect(prodLogin.body.requiresOtp).toBe(true);
    expect(prodLogin.body.previewCode).toBeUndefined();

    // Enroll TOTP
    process.env.NODE_ENV = 'test';
    const totpSetup = await request(app)
      .post('/api/auth/totp/setup')
      .set('Authorization', `Bearer ${w.superToken}`);
    expect(totpSetup.status).toBe(200);
    const secret = totpSetup.body.secret as string;
    const currentCode = computeTotpCode(secret);

    const totpEnable = await request(app)
      .post('/api/auth/totp/enable')
      .set('Authorization', `Bearer ${w.superToken}`)
      .send({ code: currentCode });
    expect(totpEnable.status).toBe(200);
    const recoveryCodes = totpEnable.body.recoveryCodes as string[];
    expect(recoveryCodes.length).toBeGreaterThanOrEqual(8);

    // Secrets never leak in /api/state
    const saState = await request(app)
      .get('/api/state')
      .set('Authorization', `Bearer ${w.superToken}`);
    const saJson = JSON.stringify(saState.body);
    expect(saJson).not.toContain(secret);
    expect(saJson).not.toContain('totpSecret');
    expect(saJson).not.toContain('totpRecoveryCodeHashes');

    // Login with TOTP code
    const totpChallenge = await request(app).post('/api/auth/login').send({
      email: 'super@root.edu',
      password: 'Password123',
    });
    expect(totpChallenge.body.requiresOtp).toBe(true);
    expect(totpChallenge.body.otpMethod).toBe('totp');
    const totpVerify = await request(app).post('/api/auth/verify-otp').send({
      challengeId: totpChallenge.body.challengeId,
      code: computeTotpCode(secret),
    });
    expect(totpVerify.status).toBe(200);
    expect(typeof totpVerify.body.token).toBe('string');

    // Login with single-use recovery code works once, fails on reuse
    const recChallenge1 = await request(app).post('/api/auth/login').send({
      email: 'super@root.edu',
      password: 'Password123',
    });
    const recOk = await request(app).post('/api/auth/verify-otp').send({
      challengeId: recChallenge1.body.challengeId,
      code: recoveryCodes[0],
    });
    expect(recOk.status).toBe(200);

    resetRateLimitsForTests();
    const recChallenge2 = await request(app).post('/api/auth/login').send({
      email: 'super@root.edu',
      password: 'Password123',
    });
    const recReuse = await request(app).post('/api/auth/verify-otp').send({
      challengeId: recChallenge2.body.challengeId,
      code: recoveryCodes[0],
    });
    expect(recReuse.status).toBe(401);
  });

  it('stores password reset codes hashed with 15-minute expiry and rejects expired codes', async () => {
    const w = await setupMultiInstitutionWorld();

    const resetReq = await request(app).post('/api/auth/request-admin-reset').send({
      email: 'student.a@alpha.edu',
      reason: 'Locked out of account',
    });
    expect(resetReq.status).toBe(201);
    const reqId = resetReq.body.request.id as string;

    const approve = await request(app)
      .patch(`/api/password-requests/${reqId}`)
      .set('Authorization', `Bearer ${w.superToken}`)
      .send({ status: 'approved' });
    expect(approve.status).toBe(200);
    expect(approve.body.request.tempCode).toBeNull();
    const issuedCode = approve.body.issuedCode as string;
    expect(issuedCode).toMatch(/^TMP-/);

    // Raw DB row has temp_code = NULL and hashed temp_code_hash
    const rawState = getState().passwordResetRequests.find((r) => r.id === reqId)!;
    expect(rawState.tempCode).toBeNull();
    expect(typeof rawState.tempCodeHash).toBe('string');
    expect(rawState.tempCodeHash).not.toBe(issuedCode);

    // Force expiry into the past -> redemption fails
    rawState.tempCodeExpiresAt = new Date(Date.now() - 60_000).toISOString();
    saveState();

    const expiredRedeem = await request(app).post('/api/auth/redeem-reset-code').send({
      email: 'student.a@alpha.edu',
      tempCode: issuedCode,
      newPassword: 'FreshPassword9',
    });
    expect(expiredRedeem.status).toBe(401);
  });

  it('enforces deny-by-default realtime event visibility', () => {
    const studentClient = {
      userId: 'u-stu',
      role: 'student' as const,
      institutionId: 'inst-a',
      assignedDepartmentIds: ['dept-a'],
    };
    const adminAClient = {
      userId: 'u-adm-a',
      role: 'admin' as const,
      institutionId: 'inst-a',
      assignedDepartmentIds: [],
    };
    const adminBClient = {
      userId: 'u-adm-b',
      role: 'admin' as const,
      institutionId: 'inst-b',
      assignedDepartmentIds: [],
    };
    const superClient = {
      userId: 'u-sup',
      role: 'super_admin' as const,
      institutionId: '',
      assignedDepartmentIds: [],
    };

    // Unaddressed event is denied for non-super_admin clients
    const unaddressedEvent = {
      eventId: 'evt-1',
      seq: 1,
      type: 'STATE_INVALIDATED' as const,
      payload: {},
      timestamp: new Date().toISOString(),
    };
    expect(isEventVisibleToClient(unaddressedEvent, studentClient)).toBe(false);
    expect(isEventVisibleToClient(unaddressedEvent, adminAClient)).toBe(false);
    expect(isEventVisibleToClient(unaddressedEvent, adminBClient)).toBe(false);

    // Institution-scoped admin event reaches only Admin A and Super Admin
    const scope = {
      ...unaddressedEvent,
      targetRoles: ['admin', 'super_admin'] as ('admin' | 'super_admin')[],
      targetInstitutionId: 'inst-a',
    };
    expect(isEventVisibleToClient(scope, studentClient)).toBe(false);
    expect(isEventVisibleToClient(scope, adminAClient)).toBe(true);
    expect(isEventVisibleToClient(scope, adminBClient)).toBe(false);
    expect(isEventVisibleToClient(scope, superClient)).toBe(true);

    // Explicit user target reaches only that user
    const direct = { ...unaddressedEvent, targetUserId: 'u-stu' };
    expect(isEventVisibleToClient(direct, studentClient)).toBe(true);
    expect(isEventVisibleToClient(direct, adminAClient)).toBe(false);
  });
});
