import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const tempDbPath = path.join(os.tmpdir(), `examshield-partB-${Date.now()}.sqlite`);
process.env.DATABASE_PATH = tempDbPath;

const { createExpressApp } = await import('../server/app.ts');
const { resetRateLimitsForTests } = await import('../server/middleware/rateLimit.ts');
const { resetLockoutsForTests } = await import('../server/services/lockout.ts');
const {
  pruneExpiredSnapshots,
  recordSessionSnapshot,
  resetSnapshotsForTests,
  SNAPSHOT_MAX_BYTES,
  SNAPSHOT_MAX_FRAMES_PER_SESSION,
  SNAPSHOT_RETENTION_MINUTES,
  SNAPSHOT_RETENTION_MS,
} = await import('../server/services/proctorSnapshots.ts');
const { getState, resetStateToEmpty } = await import('../server/store.ts');

const app = createExpressApp();

// Minimal valid JPEG magic bytes (FF D8 FF E0 ... FF D9)
function makeJpegDataUrl(fillBytes = 64, tag = 0x11): string {
  const buf = Buffer.alloc(Math.max(16, fillBytes), tag);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xe0;
  buf[buf.length - 2] = 0xff;
  buf[buf.length - 1] = 0xd9;
  return `data:image/jpeg;base64,${buf.toString('base64')}`;
}

async function seedWorld() {
  const setup = await request(app).post('/api/auth/setup').send({
    firstName: 'Root',
    lastName: 'Super',
    email: 'root@partb.edu',
    password: 'Password123',
    institutionName: 'Inst A',
    institutionCode: 'INSTA',
    departmentName: 'CS',
    departmentCode: 'CS',
  });
  expect(setup.status).toBe(201);
  const superToken = setup.body.token as string;
  const instAId = setup.body.institutions[0].id as string;
  const deptAId = setup.body.departments[0].id as string;

  const instBRes = await request(app)
    .post('/api/institutions')
    .set('Authorization', `Bearer ${superToken}`)
    .send({ name: 'Inst B', code: 'INSTB', domain: 'instb.edu' });
  expect(instBRes.status).toBe(201);
  const instBId = instBRes.body.institution.id as string;

  const deptBRes = await request(app)
    .post('/api/departments')
    .set('Authorization', `Bearer ${superToken}`)
    .send({ institutionId: instBId, name: 'Math', code: 'MATH' });
  expect(deptBRes.status).toBe(201);
  const deptBId = deptBRes.body.department.id as string;

  const createUser = async (payload: Record<string, unknown>) => {
    const r = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ password: 'Password123', mustChangePassword: false, ...payload });
    expect(r.status).toBe(201);
    const login = await request(app).post('/api/auth/login').send({
      email: payload.email,
      password: 'Password123',
    });
    expect(login.status).toBe(200);
    return { id: r.body.user.id as string, token: login.body.token as string };
  };

  const teacherA = await createUser({
    firstName: 'Owner',
    lastName: 'Teacher',
    email: 'teachera@partb.edu',
    role: 'teacher',
    institutionId: instAId,
    departmentId: deptAId,
  });
  const teacherOther = await createUser({
    firstName: 'Other',
    lastName: 'Teacher',
    email: 'teacherb@partb.edu',
    role: 'teacher',
    institutionId: instAId,
    departmentId: deptAId,
  });
  const adminA = await createUser({
    firstName: 'Admin',
    lastName: 'A',
    email: 'admina@partb.edu',
    role: 'admin',
    institutionId: instAId,
    departmentId: deptAId,
    assignedDepartmentIds: [deptAId],
  });
  const adminB = await createUser({
    firstName: 'Admin',
    lastName: 'B',
    email: 'adminb@partb.edu',
    role: 'admin',
    institutionId: instBId,
    departmentId: deptBId,
    assignedDepartmentIds: [deptBId],
  });
  const student1 = await createUser({
    firstName: 'Alice',
    lastName: 'One',
    email: 'alice@partb.edu',
    role: 'student',
    institutionId: instAId,
    departmentId: deptAId,
  });
  const student2 = await createUser({
    firstName: 'Bob',
    lastName: 'Two',
    email: 'bob@partb.edu',
    role: 'student',
    institutionId: instAId,
    departmentId: deptAId,
  });

  const courseRes = await request(app)
    .post('/api/courses')
    .set('Authorization', `Bearer ${teacherA.token}`)
    .send({ code: 'CS202', title: 'Systems', departmentId: deptAId });
  const courseId = courseRes.body.course.id as string;

  const examRes = await request(app)
    .post('/api/exams')
    .set('Authorization', `Bearer ${teacherA.token}`)
    .send({
      courseId,
      title: 'Webcam Exam',
      accessCode: 'CAM202',
      durationMinutes: 45,
      passingPercent: 60,
      status: 'live',
      requiresHandshake: false,
    });
  const examId = examRes.body.exam.id as string;

  await request(app)
    .post('/api/questions')
    .set('Authorization', `Bearer ${teacherA.token}`)
    .send({
      courseId,
      examId,
      type: 'mcq',
      points: 10,
      prompt: 'HTTP status for forbidden?',
      options: ['401', '403'],
      correctAnswer: '403',
    });

  const regRes = await request(app)
    .post('/api/sessions/register-key')
    .set('Authorization', `Bearer ${student1.token}`)
    .send({ examId, accessCode: 'CAM202', cameraActive: false, cameraState: 'off' });
  expect(regRes.status).toBe(200);
  const sessionId = regRes.body.session.id as string;

  return { superToken, teacherA, teacherOther, adminA, adminB, student1, student2, examId, sessionId };
}

describe('Part B Real Webcam Proctoring: Validation, RBAC, Retention & Honest States', () => {
  beforeEach(() => {
    resetRateLimitsForTests();
    resetLockoutsForTests();
    resetSnapshotsForTests();
    resetStateToEmpty();
  });

  afterAll(() => {
    resetSnapshotsForTests();
    try {
      fs.rmSync(tempDbPath, { force: true });
      fs.rmSync(`${tempDbPath}-wal`, { force: true });
      fs.rmSync(`${tempDbPath}-shm`, { force: true });
    } catch {
      // Ignore temp cleanup errors
    }
  });

  it('declares camera requestFramePermissions in metadata.json', () => {
    const metadata = JSON.parse(fs.readFileSync(path.resolve('metadata.json'), 'utf8'));
    expect(metadata.requestFramePermissions).toContain('camera');
  });

  it('validates snapshot format, magic bytes, and size cap strictly on the server', async () => {
    const w = await seedWorld();

    // Reject SVG/script injection
    const svg = await request(app)
      .post(`/api/sessions/${w.sessionId}/snapshot`)
      .set('Authorization', `Bearer ${w.student1.token}`)
      .send({
        cameraState: 'on',
        imageDataUrl: 'data:image/svg+xml;base64,PHN2Zy8+',
      });
    expect(svg.status).toBe(400);
    expect(svg.body.error.code).toBe('INVALID_SNAPSHOT');

    // Reject fake JPEG magic bytes
    const fakeJpeg = Buffer.from('NOT_A_REAL_JPEG_BYTES_AT_ALL').toString('base64');
    const badMagic = await request(app)
      .post(`/api/sessions/${w.sessionId}/snapshot`)
      .set('Authorization', `Bearer ${w.student1.token}`)
      .send({
        cameraState: 'on',
        imageDataUrl: `data:image/jpeg;base64,${fakeJpeg}`,
      });
    expect(badMagic.status).toBe(400);
    expect(badMagic.body.error.code).toBe('INVALID_SNAPSHOT');

    // Reject oversized > 64KB JPEG
    const tooLarge = await request(app)
      .post(`/api/sessions/${w.sessionId}/snapshot`)
      .set('Authorization', `Bearer ${w.student1.token}`)
      .send({
        cameraState: 'on',
        imageDataUrl: makeJpegDataUrl(SNAPSHOT_MAX_BYTES + 1024, 0x22),
      });
    expect(tooLarge.status).toBe(400);
    expect(tooLarge.body.error.code).toBe('INVALID_SNAPSHOT');

    // Accept valid small JPEG snapshot
    const ok = await request(app)
      .post(`/api/sessions/${w.sessionId}/snapshot`)
      .set('Authorization', `Bearer ${w.student1.token}`)
      .send({
        cameraState: 'on',
        imageDataUrl: makeJpegDataUrl(512, 0x33),
      });
    expect(ok.status).toBe(200);
    expect(ok.body.cameraState).toBe('on');
    expect(ok.body.retentionMinutes).toBe(SNAPSHOT_RETENTION_MINUTES);
    expect(ok.body.maxFramesPerSession).toBe(SNAPSHOT_MAX_FRAMES_PER_SESSION);
    expect(ok.body.snapshotCount).toBe(1);
  });

  it('restricts snapshot viewing strictly to that exam proctors and never embeds bytes in /api/state', async () => {
    const w = await seedWorld();
    const frame = makeJpegDataUrl(256, 0x44);

    // Other student cannot upload to Alice's session
    const spoofStudent = await request(app)
      .post(`/api/sessions/${w.sessionId}/snapshot`)
      .set('Authorization', `Bearer ${w.student2.token}`)
      .send({ cameraState: 'on', imageDataUrl: frame });
    expect(spoofStudent.status).toBe(403);

    // Teacher cannot upload a snapshot impersonating a student
    const spoofTeacher = await request(app)
      .post(`/api/sessions/${w.sessionId}/snapshot`)
      .set('Authorization', `Bearer ${w.teacherA.token}`)
      .send({ cameraState: 'on', imageDataUrl: frame });
    expect(spoofTeacher.status).toBe(403);

    // Owning student uploads valid snapshot
    const upload = await request(app)
      .post(`/api/sessions/${w.sessionId}/snapshot`)
      .set('Authorization', `Bearer ${w.student1.token}`)
      .send({ cameraState: 'on', imageDataUrl: frame });
    expect(upload.status).toBe(200);

    // Students cannot read snapshot endpoint
    const studentRead = await request(app)
      .get(`/api/sessions/${w.sessionId}/snapshots`)
      .set('Authorization', `Bearer ${w.student1.token}`);
    expect(studentRead.status).toBe(403);

    // Unrelated teacher cannot view snapshots
    const otherTeacherRead = await request(app)
      .get(`/api/sessions/${w.sessionId}/snapshots`)
      .set('Authorization', `Bearer ${w.teacherOther.token}`);
    expect(otherTeacherRead.status).toBe(403);

    // Admin from another institution cannot view snapshots
    const otherAdminRead = await request(app)
      .get(`/api/sessions/${w.sessionId}/snapshots`)
      .set('Authorization', `Bearer ${w.adminB.token}`);
    expect(otherAdminRead.status).toBe(403);

    // Exam's owning teacher, scoped admin, and super_admin can view snapshots with no-store
    const ownerRead = await request(app)
      .get(`/api/sessions/${w.sessionId}/snapshots`)
      .set('Authorization', `Bearer ${w.teacherA.token}`);
    expect(ownerRead.status).toBe(200);
    expect(ownerRead.headers['cache-control']).toBe('no-store');
    expect(ownerRead.body.frames).toHaveLength(1);
    expect(ownerRead.body.frames[0].dataUrl).toBe(frame);

    const adminRead = await request(app)
      .get(`/api/sessions/${w.sessionId}/snapshots`)
      .set('Authorization', `Bearer ${w.adminA.token}`);
    expect(adminRead.status).toBe(200);
    expect(adminRead.body.frames).toHaveLength(1);

    const superRead = await request(app)
      .get(`/api/sessions/${w.sessionId}/snapshots`)
      .set('Authorization', `Bearer ${w.superToken}`);
    expect(superRead.status).toBe(200);

    // /api/state NEVER embeds raw image bytes
    const teacherState = await request(app)
      .get('/api/state')
      .set('Authorization', `Bearer ${w.teacherA.token}`);
    expect(teacherState.status).toBe(200);
    expect(JSON.stringify(teacherState.body)).not.toContain('data:image/jpeg;base64,');
  });

  it('caps stored frames at 3, expires old frames after retention TTL, tracks honest camera states, and clears on submit', async () => {
    const w = await seedWorld();

    // Upload 5 distinct frames -> only latest 3 retained
    for (let i = 1; i <= 5; i += 1) {
      const res = await request(app)
        .post(`/api/sessions/${w.sessionId}/snapshot`)
        .set('Authorization', `Bearer ${w.student1.token}`)
        .send({ cameraState: 'on', imageDataUrl: makeJpegDataUrl(128, i) });
      expect(res.status).toBe(200);
    }

    const afterFive = await request(app)
      .get(`/api/sessions/${w.sessionId}/snapshots`)
      .set('Authorization', `Bearer ${w.teacherA.token}`);
    expect(afterFive.status).toBe(200);
    expect(afterFive.body.frames).toHaveLength(SNAPSHOT_MAX_FRAMES_PER_SESSION);
    expect(afterFive.body.frames[0].dataUrl).toBe(makeJpegDataUrl(128, 5));

    // Report honest non-active states
    for (const st of ['blocked', 'not_found', 'disconnected'] as const) {
      const r = await request(app)
        .post(`/api/sessions/${w.sessionId}/snapshot`)
        .set('Authorization', `Bearer ${w.student1.token}`)
        .send({ cameraState: st });
      expect(r.status).toBe(200);
      expect(r.body.cameraState).toBe(st);
      const saved = getState().sessions.find((s) => s.id === w.sessionId)!;
      expect(saved.cameraActive).toBe(false);
      expect(saved.cameraState).toBe(st);
    }

    // Old frames beyond retention TTL are pruned
    const oldMs = Date.now() - SNAPSHOT_RETENTION_MS - 5000;
    recordSessionSnapshot({
      sessionId: 'ses-expired-test',
      dataUrl: makeJpegDataUrl(64, 0xaa),
      mimeType: 'image/jpeg',
      byteSize: 64,
      nowMs: oldMs,
    });
    expect(pruneExpiredSnapshots(Date.now())).toBeGreaterThanOrEqual(1);

    // Submitting clears session snapshots immediately
    const submitRes = await request(app)
      .post(`/api/sessions/${w.sessionId}/submit`)
      .set('Authorization', `Bearer ${w.student1.token}`)
      .send({ answers: {} });
    expect(submitRes.status).toBe(200);

    const afterSubmit = await request(app)
      .get(`/api/sessions/${w.sessionId}/snapshots`)
      .set('Authorization', `Bearer ${w.teacherA.token}`);
    expect(afterSubmit.status).toBe(200);
    expect(afterSubmit.body.frames).toHaveLength(0);
  });
});
