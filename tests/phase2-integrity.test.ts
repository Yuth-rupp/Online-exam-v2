import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const tempDbPath = path.join(os.tmpdir(), `examshield-phase2-${Date.now()}.sqlite`);
process.env.DATABASE_PATH = tempDbPath;

const { createExpressApp } = await import('../server/app.ts');
const { resetRateLimitsForTests } = await import('../server/middleware/rateLimit.ts');
const { finalizeExpiredSessions, finalizeSubmissionFromSession } = await import('../server/services/examEngine.ts');
const { resetLockoutsForTests } = await import('../server/services/lockout.ts');
const { getRepository, getState, resetStateToEmpty, saveState } = await import('../server/store.ts');

const app = createExpressApp();

async function setupWorld() {
  const setup = await request(app).post('/api/auth/setup').send({
    firstName: 'Root',
    lastName: 'Admin',
    email: 'root@phase2.edu',
    password: 'Password123',
    institutionName: 'Harbor University',
    institutionCode: 'HARBOR',
    departmentName: 'CS',
    departmentCode: 'CS',
  });
  expect(setup.status).toBe(201);
  const superToken = setup.body.token as string;
  const instId = setup.body.institutions[0].id as string;
  const deptId = setup.body.departments[0].id as string;

  await request(app)
    .post('/api/admin/users')
    .set('Authorization', `Bearer ${superToken}`)
    .send({
      firstName: 'Prof',
      lastName: 'Ada',
      email: 'ada@phase2.edu',
      password: 'Password123',
      role: 'teacher',
      institutionId: instId,
      departmentId: deptId,
      mustChangePassword: false,
    });
  const teacherLogin = await request(app).post('/api/auth/login').send({
    email: 'ada@phase2.edu',
    password: 'Password123',
  });
  const teacherToken = teacherLogin.body.token as string;

  const stuReg = await request(app).post('/api/auth/register').send({
    firstName: 'Sam',
    lastName: 'Lee',
    email: 'sam@phase2.edu',
    password: 'Password123',
    role: 'student',
    institutionId: instId,
    departmentId: deptId,
  });
  const studentToken = stuReg.body.token as string;

  const courseRes = await request(app)
    .post('/api/courses')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ code: 'CS202', title: 'Databases', departmentId: deptId });
  const courseId = courseRes.body.course.id as string;

  const examRes = await request(app)
    .post('/api/exams')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({
      courseId,
      title: 'SQL Midterm',
      accessCode: 'SQL202',
      durationMinutes: 40,
      passingPercent: 60,
      status: 'live',
      requiresHandshake: true,
    });
  const examId = examRes.body.exam.id as string;

  const qRes = await request(app)
    .post('/api/questions')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({
      courseId,
      examId,
      type: 'mcq',
      points: 10,
      prompt: 'What is 2 + 2?',
      options: ['3', '4', '5'],
      correctAnswer: '4  ', // Trailing whitespace intentionally tests trimmed grading
    });
  const questionId = qRes.body.question.id as string;

  return { superToken, instId, deptId, teacherToken, studentToken, courseId, examId, questionId };
}

describe('Phase 2 Exam Engine Integrity, Backup Verification & Lifecycle Cleanup', () => {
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

  it('enforces valid session transitions, idempotent approve/force-end, trimmed MCQ grading, and blocks retakes', async () => {
    const w = await setupWorld();

    const reg = await request(app)
      .post('/api/sessions/register-key')
      .set('Authorization', `Bearer ${w.studentToken}`)
      .send({ examId: w.examId, accessCode: 'SQL202' });
    expect(reg.status).toBe(200);
    const sessionId = reg.body.session.id as string;

    // Cannot submit before proctor approval
    const earlySubmit = await request(app)
      .post(`/api/sessions/${sessionId}/submit`)
      .set('Authorization', `Bearer ${w.studentToken}`)
      .send({ answers: { [w.questionId]: '4' } });
    expect(earlySubmit.status).toBe(409);
    expect(earlySubmit.body.error.code).toBe('SESSION_NOT_STARTED');

    // Approve once -> captures expiresAt
    const approve1 = await request(app)
      .post(`/api/sessions/${sessionId}/approve-key`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({});
    expect(approve1.status).toBe(200);
    const firstExpiresAt = approve1.body.session.expiresAt as string;

    // Double-approve is idempotent and does NOT reset the active exam timer
    await new Promise((r) => setTimeout(r, 25));
    const approve2 = await request(app)
      .post(`/api/sessions/${sessionId}/approve-key`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({});
    expect(approve2.status).toBe(200);
    expect(approve2.body.session.expiresAt).toBe(firstExpiresAt);

    // Submit with answer matching trimmed answer key -> 100% pass
    const submitRes = await request(app)
      .post(`/api/sessions/${sessionId}/submit`)
      .set('Authorization', `Bearer ${w.studentToken}`)
      .send({ answers: { [w.questionId]: '4' } });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.submission.totalScore).toBe(10);
    expect(submitRes.body.submission.passed).toBe(true);

    // Calling finalizeSubmissionFromSession again returns the existing submission without duplicating
    const duplicate = finalizeSubmissionFromSession(
      sessionId,
      w.examId,
      submitRes.body.submission.studentId,
      { [w.questionId]: '4' },
      false
    );
    expect(duplicate.id).toBe(submitRes.body.submission.id);
    expect(getState().submissions.filter((s) => s.sessionId === sessionId)).toHaveLength(1);

    // Ended session blocks approve-key and heartbeat
    expect(
      (
        await request(app)
          .post(`/api/sessions/${sessionId}/approve-key`)
          .set('Authorization', `Bearer ${w.teacherToken}`)
          .send({})
      ).status
    ).toBe(409);
    expect(
      (
        await request(app)
          .post(`/api/sessions/${sessionId}/heartbeat`)
          .set('Authorization', `Bearer ${w.studentToken}`)
          .send({ cameraActive: true })
      ).status
    ).toBe(409);

    // Double force-end returns the existing submission without duplicating
    const fe = await request(app)
      .post(`/api/sessions/${sessionId}/force-end`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({});
    expect(fe.status).toBe(200);
    expect(fe.body.submission.id).toBe(submitRes.body.submission.id);

    // Cannot re-enter completed exam
    const retake = await request(app)
      .post('/api/sessions/register-key')
      .set('Authorization', `Bearer ${w.studentToken}`)
      .send({ examId: w.examId, accessCode: 'SQL202' });
    expect(retake.status).toBe(409);
    expect(retake.body.error.code).toBe('ALREADY_SUBMITTED');
  });

  it('auto-submits abandoned expired sessions during server sweep', async () => {
    const w = await setupWorld();
    const reg = await request(app)
      .post('/api/sessions/register-key')
      .set('Authorization', `Bearer ${w.studentToken}`)
      .send({ examId: w.examId, accessCode: 'SQL202' });
    const sessionId = reg.body.session.id as string;

    await request(app)
      .post(`/api/sessions/${sessionId}/approve-key`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({});

    const session = getState().sessions.find((s) => s.id === sessionId)!;
    session.draftAnswers = { [w.questionId]: '4' };
    session.expiresAt = new Date(Date.now() - 60_000).toISOString();
    saveState();

    const finalized = finalizeExpiredSessions();
    expect(finalized).toHaveLength(1);
    expect(finalized[0].session.status).toBe('submitted');
    expect(finalized[0].submission.totalScore).toBe(10);

    // Second sweep is a no-op
    expect(finalizeExpiredSessions()).toHaveLength(0);
  });

  it('performs real SHA-256 and SQLite integrity verification on backups and detects tampering', async () => {
    const w = await setupWorld();

    const trigger = await request(app)
      .post('/api/backups/trigger')
      .set('Authorization', `Bearer ${w.superToken}`)
      .send({ label: 'Integrity Verified Snapshot' });
    expect(trigger.status).toBe(202);
    const snapshot = trigger.body.snapshot as { id: string; backupFile: string; checksum: string };

    // Valid archive passes real verification
    const verifyOk = await request(app)
      .post(`/api/backups/${snapshot.id}/restore`)
      .set('Authorization', `Bearer ${w.superToken}`);
    expect(verifyOk.status).toBe(200);
    expect(verifyOk.body.verified).toBe(true);
    expect(verifyOk.body.verification.integrity).toBe('ok');
    expect(verifyOk.body.verification.actualChecksum).toBe(snapshot.checksum);

    // Tamper with archive bytes -> verification must fail with 409 BACKUP_CORRUPTED
    const filePath = getRepository().getBackupFilePath!(snapshot.backupFile)!;
    const raw = fs.readFileSync(filePath);
    raw[raw.length - 1] = raw[raw.length - 1] ^ 0xff;
    fs.writeFileSync(filePath, raw);

    const verifyFail = await request(app)
      .post(`/api/backups/${snapshot.id}/restore`)
      .set('Authorization', `Bearer ${w.superToken}`);
    expect(verifyFail.status).toBe(409);
    expect(verifyFail.body.error.code).toBe('BACKUP_CORRUPTED');
    expect(getState().backups.find((b) => b.id === snapshot.id)?.status).toBe('failed');
  });

  it('cleans up orphaned institution security policy when deleting an institution', async () => {
    const w = await setupWorld();

    const patch = await request(app)
      .patch('/api/policy')
      .set('Authorization', `Bearer ${w.superToken}`)
      .send({ institutionId: w.instId, maxTabSwitches: 6 });
    expect(patch.status).toBe(200);
    expect(getState().policiesByInstitution[w.instId]?.maxTabSwitches).toBe(6);

    const del = await request(app)
      .delete(`/api/institutions/${w.instId}`)
      .set('Authorization', `Bearer ${w.superToken}`);
    expect(del.status).toBe(200);
    expect(getState().policiesByInstitution[w.instId]).toBeUndefined();
  });
});
