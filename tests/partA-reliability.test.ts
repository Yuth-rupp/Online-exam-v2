import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const tempDbPath = path.join(os.tmpdir(), `examshield-partA-${Date.now()}.sqlite`);
process.env.DATABASE_PATH = tempDbPath;

const { createExpressApp } = await import('../server/app.ts');
const { resetRateLimitsForTests } = await import('../server/middleware/rateLimit.ts');
const { ensureDailyBackupIfDue } = await import('../server/services/backupScheduler.ts');
const { resetLockoutsForTests } = await import('../server/services/lockout.ts');
const {
  getRepository,
  getState,
  issueToken,
  resetStateToEmpty,
  restoreStateFromBackup,
  saveState,
} = await import('../server/store.ts');

const app = createExpressApp();

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] * 100) / 100;
}

function summarize(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    count: sorted.length,
    minMs: Math.round((sorted[0] ?? 0) * 100) / 100,
    avgMs: sorted.length > 0 ? Math.round((sum / sorted.length) * 100) / 100 : 0,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    maxMs: Math.round((sorted[sorted.length - 1] ?? 0) * 100) / 100,
  };
}

async function setupExam() {
  const setup = await request(app).post('/api/auth/setup').send({
    firstName: 'Root',
    lastName: 'Admin',
    email: 'root@parta.edu',
    password: 'Password123',
    institutionName: 'Reliability Institute',
    institutionCode: 'REL',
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
      lastName: 'Grace',
      email: 'grace@parta.edu',
      password: 'Password123',
      role: 'teacher',
      institutionId: instId,
      departmentId: deptId,
      mustChangePassword: false,
    });
  const teacherToken = (
    await request(app).post('/api/auth/login').send({
      email: 'grace@parta.edu',
      password: 'Password123',
    })
  ).body.token as string;

  const courseRes = await request(app)
    .post('/api/courses')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ code: 'CS301', title: 'Distributed Systems', departmentId: deptId });
  const courseId = courseRes.body.course.id as string;

  const examRes = await request(app)
    .post('/api/exams')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({
      courseId,
      title: 'Part A Final Exam',
      accessCode: 'PARTA301',
      durationMinutes: 60,
      passingPercent: 60,
      status: 'live',
      requiresHandshake: true,
    });
  const examId = examRes.body.exam.id as string;

  const q1 = (
    await request(app)
      .post('/api/questions')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({
        courseId,
        examId,
        type: 'mcq',
        points: 10,
        prompt: 'Which protocol guarantees ordered delivery?',
        options: ['UDP', 'TCP'],
        correctAnswer: 'TCP',
      })
  ).body.question.id as string;

  const q2 = (
    await request(app)
      .post('/api/questions')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({
        courseId,
        examId,
        type: 'mcq',
        points: 10,
        prompt: 'What does WAL stand for in SQLite?',
        options: ['Write-Ahead Logging', 'Wide Area Lock'],
        correctAnswer: 'Write-Ahead Logging',
      })
  ).body.question.id as string;

  return { superToken, instId, deptId, teacherToken, courseId, examId, q1, q2 };
}

describe('Part A Reliability: Per-Record Writes, Monotonic Autosave, Daily Backups & 200-Student Load', () => {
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

  it('uses single-row writes for heartbeat, progress, flag, and submission without calling full save()', async () => {
    const w = await setupExam();
    const stu = await request(app).post('/api/auth/register').send({
      firstName: 'Ada',
      lastName: 'Student',
      email: 'ada@parta.edu',
      password: 'Password123',
      role: 'student',
      institutionId: w.instId,
      departmentId: w.deptId,
    });
    const studentToken = stu.body.token as string;

    const reg = await request(app)
      .post('/api/sessions/register-key')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ examId: w.examId, accessCode: 'PARTA301' });
    const sessionId = reg.body.session.id as string;

    await request(app)
      .post(`/api/sessions/${sessionId}/approve-key`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({});

    const repo = getRepository();
    const saveSpy = vi.spyOn(repo, 'save');
    saveSpy.mockClear();

    // Heartbeat must NOT invoke full repository.save()
    const hb = await request(app)
      .post(`/api/sessions/${sessionId}/heartbeat`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ cameraActive: false, frameLabel: 'Browser heartbeat active (no camera)' });
    expect(hb.status).toBe(200);
    expect(saveSpy).not.toHaveBeenCalled();

    // Progress autosave #1 (rev 1) must NOT invoke full repository.save()
    const p1 = await request(app)
      .post(`/api/sessions/${sessionId}/progress`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ currentQuestionIndex: 0, draftAnswers: { [w.q1]: 'UDP' }, clientRevision: 1 });
    expect(p1.status).toBe(200);
    expect(p1.body.draftRevision).toBe(1);
    expect(p1.body.ignoredStale).toBe(false);
    expect(saveSpy).not.toHaveBeenCalled();

    // Progress autosave #2 (rev 2)
    const p2 = await request(app)
      .post(`/api/sessions/${sessionId}/progress`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        currentQuestionIndex: 1,
        draftAnswers: { [w.q1]: 'TCP', [w.q2]: 'Write-Ahead Logging' },
        clientRevision: 2,
      });
    expect(p2.status).toBe(200);
    expect(p2.body.draftRevision).toBe(2);
    expect(saveSpy).not.toHaveBeenCalled();

    // Out-of-order stale retry (rev 1 arriving AFTER rev 2) must be ignored!
    const stale = await request(app)
      .post(`/api/sessions/${sessionId}/progress`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ currentQuestionIndex: 0, draftAnswers: { [w.q1]: 'UDP' }, clientRevision: 1 });
    expect(stale.status).toBe(200);
    expect(stale.body.ignoredStale).toBe(true);
    expect(stale.body.draftRevision).toBe(2);
    expect(stale.body.session.draftAnswers[w.q1]).toBe('TCP');
    expect(stale.body.session.draftAnswers[w.q2]).toBe('Write-Ahead Logging');

    // Verify SQLite persisted the newer answers + revision across a fresh DB read (simulating server restart)
    const reloaded = repo.load()!;
    const persistedSession = reloaded.sessions.find((s) => s.id === sessionId)!;
    expect(persistedSession.draftRevision).toBe(2);
    expect(persistedSession.draftAnswers[w.q1]).toBe('TCP');
    expect(persistedSession.draftAnswers[w.q2]).toBe('Write-Ahead Logging');

    // Integrity flag must NOT invoke full repository.save()
    const flg = await request(app)
      .post(`/api/sessions/${sessionId}/flag`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ type: 'window_blur', message: 'Window lost focus briefly' });
    expect(flg.status).toBe(200);
    expect(saveSpy).not.toHaveBeenCalled();

    // Submission must NOT invoke full repository.save()
    const sub = await request(app)
      .post(`/api/sessions/${sessionId}/submit`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ answers: persistedSession.draftAnswers });
    expect(sub.status).toBe(200);
    expect(sub.body.submission.totalScore).toBe(20);
    expect(saveSpy).not.toHaveBeenCalled();

    // Double submit returns the exact same submission with 1 row in SQLite
    const dup = await request(app)
      .post(`/api/sessions/${sessionId}/submit`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ answers: { [w.q1]: 'UDP' } });
    expect(dup.status).toBe(200);
    expect(dup.body.submission.id).toBe(sub.body.submission.id);
    expect(repo.load()!.submissions.filter((s) => s.sessionId === sessionId)).toHaveLength(1);

    saveSpy.mockRestore();
  });

  it('creates daily automatic backups, skips when fresh, and fully restores wiped data from archive', async () => {
    const w = await setupExam();
    const stu = await request(app).post('/api/auth/register').send({
      firstName: 'Backup',
      lastName: 'Tester',
      email: 'backup@parta.edu',
      password: 'Password123',
      role: 'student',
      institutionId: w.instId,
      departmentId: w.deptId,
    });
    const studentToken = stu.body.token as string;
    const reg = await request(app)
      .post('/api/sessions/register-key')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ examId: w.examId, accessCode: 'PARTA301' });
    const sessionId = reg.body.session.id as string;
    await request(app)
      .post(`/api/sessions/${sessionId}/approve-key`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({});
    await request(app)
      .post(`/api/sessions/${sessionId}/submit`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ answers: { [w.q1]: 'TCP', [w.q2]: 'Write-Ahead Logging' } });

    const before = getState();
    const beforeUsers = before.users.length;
    const beforeSubs = before.submissions.length;
    const expectedReceipt = before.submissions[0].receiptCode;

    // First daily check creates a backup snapshot
    const created = ensureDailyBackupIfDue();
    expect(created).not.toBeNull();
    expect(created!.backupFile).toBeTruthy();

    // Immediate second check skips because a fresh backup exists within 24h
    expect(ensureDailyBackupIfDue()).toBeNull();

    // Copy backup file aside, wipe database rows completely (simulating disaster), then restore!
    const backupFile = created!.backupFile!;
    const checksum = created!.checksum;
    const backupPath = getRepository().getBackupFilePath!(backupFile)!;
    const savedCopy = fs.readFileSync(backupPath);

    resetStateToEmpty();
    expect(getState().users).toHaveLength(0);
    expect(getState().submissions).toHaveLength(0);

    // Put backup archive back into backups dir and restore atomically
    fs.mkdirSync(path.dirname(backupPath), { recursive: true });
    fs.writeFileSync(backupPath, savedCopy);

    const restored = restoreStateFromBackup(backupFile, checksum);
    expect(restored.ok).toBe(true);
    expect(restored.integrity).toBe('ok');
    expect(restored.tablesRestored).toBeGreaterThanOrEqual(15);

    const after = getState();
    expect(after.users).toHaveLength(beforeUsers);
    expect(after.submissions).toHaveLength(beforeSubs);
    expect(after.submissions[0].receiptCode).toBe(expectedReceipt);
    expect(after.submissions[0].totalScore).toBe(20);
  });

  it('handles 200 concurrent students in one exam with zero errors, zero duplicates, and logs latency metrics', async () => {
    const w = await setupExam();
    const STUDENT_COUNT = 200;
    const passwordHash = bcrypt.hashSync('Password123', 4);
    const state = getState();
    const nowIso = new Date().toISOString();

    const students: Array<{ id: string; token: string; sessionId: string }> = [];
    for (let i = 0; i < STUDENT_COUNT; i += 1) {
      const id = `stu-load-${String(i + 1).padStart(3, '0')}`;
      state.users.push({
        id,
        firstName: 'Load',
        lastName: `Student${i + 1}`,
        fullName: `Load Student${i + 1}`,
        email: `load${i + 1}@parta.edu`,
        passwordHash,
        role: 'student',
        institutionalId: `STU-2026-${String(i + 1).padStart(4, '0')}`,
        institutionId: w.instId,
        departmentId: w.deptId,
        assignedDepartmentIds: [],
        status: 'active',
        mustChangePassword: false,
        telegramUsername: '',
        avatarKey: 'student',
        avatarUrl: null,
        lastLoginAt: nowIso,
        createdAt: nowIso,
      });
    }
    saveState();
    for (let i = 0; i < STUDENT_COUNT; i += 1) {
      const id = `stu-load-${String(i + 1).padStart(3, '0')}`;
      const issued = issueToken(id);
      students.push({ id, token: issued.token, sessionId: '' });
    }

    // 1. Register keys for all 200 students concurrently in batches of 25
    const regLatencies: number[] = [];
    for (let i = 0; i < STUDENT_COUNT; i += 25) {
      const chunk = students.slice(i, i + 25);
      await Promise.all(
        chunk.map(async (s) => {
          const t0 = performance.now();
          const res = await request(app)
            .post('/api/sessions/register-key')
            .set('Authorization', `Bearer ${s.token}`)
            .send({ examId: w.examId, accessCode: 'PARTA301' });
          regLatencies.push(performance.now() - t0);
          expect(res.status).toBe(200);
          s.sessionId = res.body.session.id as string;
        })
      );
    }

    // 2. Teacher approves all 200 handshake keys
    const approveLatencies: number[] = [];
    for (const s of students) {
      const t0 = performance.now();
      const res = await request(app)
        .post(`/api/sessions/${s.sessionId}/approve-key`)
        .set('Authorization', `Bearer ${w.teacherToken}`)
        .send({});
      approveLatencies.push(performance.now() - t0);
      expect(res.status).toBe(200);
    }

    // 3. All 200 students send heartbeats simultaneously (single-row writes)
    const hbLatencies: number[] = [];
    await Promise.all(
      students.map(async (s) => {
        const t0 = performance.now();
        const res = await request(app)
          .post(`/api/sessions/${s.sessionId}/heartbeat`)
          .set('Authorization', `Bearer ${s.token}`)
          .send({ cameraActive: false, frameLabel: 'Heartbeat active' });
        hbLatencies.push(performance.now() - t0);
        expect(res.status).toBe(200);
      })
    );

    // 4. All 200 students autosave answers simultaneously
    const saveLatencies: number[] = [];
    await Promise.all(
      students.map(async (s, idx) => {
        const t0 = performance.now();
        const res = await request(app)
          .post(`/api/sessions/${s.sessionId}/progress`)
          .set('Authorization', `Bearer ${s.token}`)
          .send({
            currentQuestionIndex: 1,
            draftAnswers: {
              [w.q1]: idx % 2 === 0 ? 'TCP' : 'UDP',
              [w.q2]: 'Write-Ahead Logging',
            },
            clientRevision: 1,
          });
        saveLatencies.push(performance.now() - t0);
        expect(res.status).toBe(200);
        expect(res.body.draftRevision).toBe(1);
      })
    );

    // 5. All 200 students submit simultaneously (with 20 intentional concurrent duplicate submits!)
    const submitLatencies: number[] = [];
    const raceRequests = students.flatMap((s, idx) => {
      const submitOnce = async () => {
        const t0 = performance.now();
        const res = await request(app)
          .post(`/api/sessions/${s.sessionId}/submit`)
          .set('Authorization', `Bearer ${s.token}`)
          .send({
            answers: {
              [w.q1]: idx % 2 === 0 ? 'TCP' : 'UDP',
              [w.q2]: 'Write-Ahead Logging',
            },
          });
        submitLatencies.push(performance.now() - t0);
        expect(res.status).toBe(200);
        return res.body.submission.totalScore as number;
      };
      return idx < 20 ? [submitOnce(), submitOnce()] : [submitOnce()];
    });
    await Promise.all(raceRequests);

    const persisted = getRepository().load()!;
    expect(persisted.submissions).toHaveLength(STUDENT_COUNT);
    const uniqueSessions = new Set(persisted.submissions.map((sub) => sub.sessionId));
    expect(uniqueSessions.size).toBe(STUDENT_COUNT);

    // Even indices got 20/20, odd indices got 10/20
    const score20 = persisted.submissions.filter((sub) => sub.totalScore === 20).length;
    const score10 = persisted.submissions.filter((sub) => sub.totalScore === 10).length;
    expect(score20).toBe(100);
    expect(score10).toBe(100);

    // Print measured latency report for Part A verification output
    const report = {
      students: STUDENT_COUNT,
      registerKey: summarize(regLatencies),
      approveKey: summarize(approveLatencies),
      heartbeat: summarize(hbLatencies),
      autosaveProgress: summarize(saveLatencies),
      submitWith20Duplicates: summarize(submitLatencies),
    };
    console.info('PART_A_LOAD_TEST_REPORT', JSON.stringify(report));
  }, 60_000);
});
