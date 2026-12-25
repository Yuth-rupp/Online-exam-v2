import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const tempDbPath = path.join(os.tmpdir(), `examshield-phase4-${Date.now()}.sqlite`);
process.env.DATABASE_PATH = tempDbPath;

const { createExpressApp } = await import('../server/app.ts');
const { resetRateLimitsForTests } = await import('../server/middleware/rateLimit.ts');
const { resetLockoutsForTests } = await import('../server/services/lockout.ts');
const { getRepository, resetStateToEmpty } = await import('../server/store.ts');

const app = createExpressApp();

async function setupGradingWorld() {
  const setup = await request(app).post('/api/auth/setup').send({
    firstName: 'Root',
    lastName: 'Admin',
    email: 'root@phase4.edu',
    password: 'Password123',
    institutionName: 'Ridgeview College',
    institutionCode: 'RIDGE',
    departmentName: 'Computer Science',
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
      lastName: 'Lin',
      email: 'lin@phase4.edu',
      password: 'Password123',
      role: 'teacher',
      institutionId: instId,
      departmentId: deptId,
      mustChangePassword: false,
    });
  const teacherToken = (
    await request(app).post('/api/auth/login').send({
      email: 'lin@phase4.edu',
      password: 'Password123',
    })
  ).body.token as string;

  const studentToken = (
    await request(app).post('/api/auth/register').send({
      firstName: 'Maya',
      lastName: 'Patel',
      email: 'maya@phase4.edu',
      password: 'Password123',
      role: 'student',
      institutionId: instId,
      departmentId: deptId,
    })
  ).body.token as string;

  const courseARes = await request(app)
    .post('/api/courses')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ code: 'CS101', title: 'Intro CS', departmentId: deptId });
  const courseAId = courseARes.body.course.id as string;

  const courseBRes = await request(app)
    .post('/api/courses')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({ code: 'CS202', title: 'Algorithms', departmentId: deptId });
  const courseBId = courseBRes.body.course.id as string;

  const examARes = await request(app)
    .post('/api/exams')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({
      courseId: courseAId,
      title: 'CS101 Midterm',
      accessCode: 'CS101M',
      durationMinutes: 60,
      passingPercent: 60,
      status: 'live',
      requiresHandshake: true,
    });
  const examAId = examARes.body.exam.id as string;

  const examBRes = await request(app)
    .post('/api/exams')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({
      courseId: courseBId,
      title: 'CS202 Final',
      accessCode: 'CS202F',
      durationMinutes: 60,
      passingPercent: 60,
      status: 'live',
      requiresHandshake: true,
    });
  const examBId = examBRes.body.exam.id as string;

  const mcqRes = await request(app)
    .post('/api/questions')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({
      courseId: courseAId,
      examId: examAId,
      type: 'mcq',
      points: 20,
      prompt: 'Which structure is FIFO?',
      options: ['Stack', 'Queue'],
      correctAnswer: 'Queue',
    });
  const mcqId = mcqRes.body.question.id as string;

  const essayRes = await request(app)
    .post('/api/questions')
    .set('Authorization', `Bearer ${teacherToken}`)
    .send({
      courseId: courseAId,
      examId: examAId,
      type: 'essay',
      points: 30,
      prompt: 'Explain recursion.',
      rubric: [
        { id: 'r-clarity', name: 'Clarity', weightPercent: 50, maxPoints: 15, description: 'Clear explanation' },
        { id: 'r-depth', name: 'Depth', weightPercent: 50, maxPoints: 15, description: 'Base case & stack' },
      ],
    });
  const essayId = essayRes.body.question.id as string;

  return {
    superToken,
    instId,
    deptId,
    teacherToken,
    studentToken,
    courseAId,
    courseBId,
    examAId,
    examBId,
    mcqId,
    essayId,
  };
}

describe('Phase 4 Grading Bounds, Course-Exam Consistency & Empty-Rubric Grading', () => {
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

  it('rejects attaching a question to an exam from a different course on create and update', async () => {
    const w = await setupGradingWorld();

    const mismatchCreate = await request(app)
      .post('/api/questions')
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({
        courseId: w.courseAId,
        examId: w.examBId,
        type: 'essay',
        points: 10,
        prompt: 'Cross-course question should fail.',
      });
    expect(mismatchCreate.status).toBe(400);
    expect(mismatchCreate.body.error.code).toBe('EXAM_COURSE_MISMATCH');

    const mismatchPatch = await request(app)
      .patch(`/api/questions/${w.essayId}`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({ examId: w.examBId });
    expect(mismatchPatch.status).toBe(400);
    expect(mismatchPatch.body.error.code).toBe('EXAM_COURSE_MISMATCH');

    // Changing only courseId while attached to examA must also reject without mutating courseId
    const moveCourseOnly = await request(app)
      .patch(`/api/questions/${w.essayId}`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({ courseId: w.courseBId });
    expect(moveCourseOnly.status).toBe(400);
    expect(moveCourseOnly.body.error.code).toBe('EXAM_COURSE_MISMATCH');

    const teacherState = await request(app).get('/api/state').set('Authorization', `Bearer ${w.teacherToken}`);
    const savedEssay = teacherState.body.questions.find((q: { id: string }) => q.id === w.essayId);
    expect(savedEssay.courseId).toBe(w.courseAId);
    expect(savedEssay.examId).toBe(w.examAId);
  });

  it('clamps inflated rubric scores, ignores duplicates/unknown questions, and caps manualScoreOverride', async () => {
    const w = await setupGradingWorld();

    // Student submits WRONG answer to MCQ (0/20 autoScore, maxScore 50)
    const reg = await request(app)
      .post('/api/sessions/register-key')
      .set('Authorization', `Bearer ${w.studentToken}`)
      .send({ examId: w.examAId, accessCode: 'CS101M' });
    const sessionId = reg.body.session.id as string;
    await request(app)
      .post(`/api/sessions/${sessionId}/approve-key`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({});
    const subRes = await request(app)
      .post(`/api/sessions/${sessionId}/submit`)
      .set('Authorization', `Bearer ${w.studentToken}`)
      .send({ answers: { [w.mcqId]: 'Stack', [w.essayId]: 'Recursion calls itself until base case.' } });
    expect(subRes.status).toBe(200);
    const subId = subRes.body.submission.id as string;
    expect(subRes.body.submission.autoScore).toBe(0);
    expect(subRes.body.submission.maxScore).toBe(50);

    // Attempt to inflate criterion scores, spoof maxPoints, duplicate a criterion, and grade the MCQ
    const gradeRes = await request(app)
      .post(`/api/submissions/${subId}/grade`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({
        rubricScores: {
          [w.essayId]: [
            { criterionId: 'r-clarity', name: 'Hacked', score: 999, maxPoints: 999 },
            { criterionId: 'r-clarity', name: 'Duplicate', score: 15, maxPoints: 15 },
            { criterionId: 'r-depth', name: 'Depth', score: 100, maxPoints: 100 },
          ],
          [w.mcqId]: [{ criterionId: 'overall', name: 'Cheat', score: 20, maxPoints: 20 }],
          'q-nonexistent': [{ criterionId: 'overall', name: 'Ghost', score: 50, maxPoints: 50 }],
        },
        feedback: 'Solid attempt.',
      });

    expect(gradeRes.status).toBe(200);
    const graded = gradeRes.body.submission;
    expect(graded.manualScore).toBe(30); // Capped to essay's 30 pts, NOT 50 or 999
    expect(graded.totalScore).toBe(30); // 0 auto + 30 manual = 30/50 (60%)
    expect(graded.rubricScores[w.mcqId]).toBeUndefined();
    expect(graded.rubricScores['q-nonexistent']).toBeUndefined();
    expect(graded.rubricScores[w.essayId]).toHaveLength(2);
    expect(graded.rubricScores[w.essayId][0]).toMatchObject({
      criterionId: 'r-clarity',
      name: 'Clarity',
      score: 15,
      maxPoints: 15,
    });
    expect(graded.rubricScores[w.essayId][1]).toMatchObject({
      criterionId: 'r-depth',
      name: 'Depth',
      score: 15,
      maxPoints: 15,
    });

    // manualScoreOverride must also clamp to manualMax (30) and preserve existing rubricScores
    const overrideRes = await request(app)
      .post(`/api/submissions/${subId}/grade`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({ manualScoreOverride: 500, feedback: 'Overridden' });
    expect(overrideRes.status).toBe(200);
    expect(overrideRes.body.submission.manualScore).toBe(30);
    expect(overrideRes.body.submission.totalScore).toBe(30);
    expect(overrideRes.body.submission.rubricScores[w.essayId]).toHaveLength(2);
  });

  it('supports grading non-MCQ questions with an empty rubric via the overall fallback criterion', async () => {
    const w = await setupGradingWorld();

    const noRubricRes = await request(app)
      .post('/api/questions')
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({
        courseId: w.courseBId,
        examId: w.examBId,
        type: 'essay',
        points: 25,
        prompt: 'Analyze time complexity of mergesort.',
        rubric: [],
      });
    expect(noRubricRes.status).toBe(201);
    const noRubricQId = noRubricRes.body.question.id as string;

    const reg = await request(app)
      .post('/api/sessions/register-key')
      .set('Authorization', `Bearer ${w.studentToken}`)
      .send({ examId: w.examBId, accessCode: 'CS202F' });
    const sessionId = reg.body.session.id as string;
    await request(app)
      .post(`/api/sessions/${sessionId}/approve-key`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({});
    const subRes = await request(app)
      .post(`/api/sessions/${sessionId}/submit`)
      .set('Authorization', `Bearer ${w.studentToken}`)
      .send({ answers: { [noRubricQId]: 'O(n log n) due to log n splits and linear merge.' } });
    const subId = subRes.body.submission.id as string;

    const gradeRes = await request(app)
      .post(`/api/submissions/${subId}/grade`)
      .set('Authorization', `Bearer ${w.teacherToken}`)
      .send({
        rubricScores: {
          [noRubricQId]: [{ criterionId: 'overall', name: 'Spoofed', score: 22.5, maxPoints: 100 }],
        },
        feedback: 'Accurate analysis.',
      });
    expect(gradeRes.status).toBe(200);
    expect(gradeRes.body.submission.manualScore).toBe(22.5);
    expect(gradeRes.body.submission.totalScore).toBe(22.5);
    expect(gradeRes.body.submission.percentage).toBe(90);
    expect(gradeRes.body.submission.passed).toBe(true);
    expect(gradeRes.body.submission.rubricScores[noRubricQId]).toEqual([
      {
        criterionId: 'overall',
        name: 'Overall Score',
        score: 22.5,
        maxPoints: 25,
        justification: '',
      },
    ]);

    // Student cannot grade their own submission
    const stuGrade = await request(app)
      .post(`/api/submissions/${subId}/grade`)
      .set('Authorization', `Bearer ${w.studentToken}`)
      .send({ manualScoreOverride: 25 });
    expect(stuGrade.status).toBe(403);
  });
});
