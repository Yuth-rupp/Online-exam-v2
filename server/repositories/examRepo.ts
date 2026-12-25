import type { DatabaseSync } from 'node:sqlite';
import type { Course, Exam, Question, RubricCriterion } from '../types.ts';
import { safeParseJson } from './schema.ts';

export function loadCourses(db: DatabaseSync): Course[] {
  return (db.prepare('SELECT * FROM courses ORDER BY sort_order ASC').all() as Array<Record<string, unknown>>).map(
    (r): Course => ({
      id: String(r.id),
      code: String(r.code),
      title: String(r.title),
      departmentId: String(r.department_id || ''),
      teacherId: r.teacher_id ? String(r.teacher_id) : '',
      term: String(r.term || ''),
      enrolledCount: Number(r.enrolled_count || 0),
    })
  );
}

export function saveCourses(db: DatabaseSync, courses: Course[], userIdSet: Set<string>): void {
  const upsertCourse = db.prepare(`
    INSERT INTO courses (id, code, title, department_id, teacher_id, term, enrolled_count, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      code = excluded.code,
      title = excluded.title,
      department_id = excluded.department_id,
      teacher_id = excluded.teacher_id,
      term = excluded.term,
      enrolled_count = excluded.enrolled_count,
      sort_order = excluded.sort_order
  `);
  courses.forEach((c, idx) => {
    const teacherFk = c.teacherId && userIdSet.has(c.teacherId) ? c.teacherId : null;
    upsertCourse.run(c.id, c.code, c.title, c.departmentId || '', teacherFk, c.term || '', c.enrolledCount || 0, idx);
  });
}

export function loadExams(db: DatabaseSync): Exam[] {
  return (db.prepare('SELECT * FROM exams ORDER BY sort_order ASC').all() as Array<Record<string, unknown>>).map(
    (r): Exam => ({
      id: String(r.id),
      courseId: String(r.course_id),
      teacherId: r.teacher_id ? String(r.teacher_id) : '',
      departmentId: String(r.department_id || ''),
      title: String(r.title),
      description: String(r.description || ''),
      accessCode: String(r.access_code),
      durationMinutes: Number(r.duration_minutes),
      passingPercent: Number(r.passing_percent),
      status: String(r.status) as Exam['status'],
      shuffleQuestions: Boolean(r.shuffle_questions),
      requiresHandshake: Boolean(r.requires_handshake),
      startsAt: String(r.starts_at),
      endsAt: String(r.ends_at),
      createdAt: String(r.created_at),
    })
  );
}

export function saveExams(
  db: DatabaseSync,
  exams: Exam[],
  courseIdSet: Set<string>,
  userIdSet: Set<string>
): void {
  const upsertExam = db.prepare(`
    INSERT INTO exams (
      id, course_id, teacher_id, department_id, title, description, access_code,
      duration_minutes, passing_percent, status, shuffle_questions, requires_handshake,
      starts_at, ends_at, created_at, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      course_id = excluded.course_id,
      teacher_id = excluded.teacher_id,
      department_id = excluded.department_id,
      title = excluded.title,
      description = excluded.description,
      access_code = excluded.access_code,
      duration_minutes = excluded.duration_minutes,
      passing_percent = excluded.passing_percent,
      status = excluded.status,
      shuffle_questions = excluded.shuffle_questions,
      requires_handshake = excluded.requires_handshake,
      starts_at = excluded.starts_at,
      ends_at = excluded.ends_at,
      created_at = excluded.created_at,
      sort_order = excluded.sort_order
  `);
  exams.forEach((e, idx) => {
    if (!courseIdSet.has(e.courseId)) return;
    const teacherFk = e.teacherId && userIdSet.has(e.teacherId) ? e.teacherId : null;
    upsertExam.run(
      e.id,
      e.courseId,
      teacherFk,
      e.departmentId || '',
      e.title,
      e.description || '',
      e.accessCode,
      e.durationMinutes,
      e.passingPercent,
      e.status,
      e.shuffleQuestions ? 1 : 0,
      e.requiresHandshake ? 1 : 0,
      e.startsAt,
      e.endsAt,
      e.createdAt,
      idx
    );
  });
}

export function loadQuestions(db: DatabaseSync): Question[] {
  return (db.prepare('SELECT * FROM questions ORDER BY sort_order ASC').all() as Array<Record<string, unknown>>).map(
    (r): Question => ({
      id: String(r.id),
      courseId: String(r.course_id),
      examId: r.exam_id ? String(r.exam_id) : null,
      type: String(r.type) as Question['type'],
      difficulty: String(r.difficulty) as Question['difficulty'],
      points: Number(r.points),
      prompt: String(r.prompt),
      options: safeParseJson<string[]>(r.options_json as string, []),
      correctAnswer: String(r.correct_answer || ''),
      rubric: safeParseJson<RubricCriterion[]>(r.rubric_json as string, []),
      tags: safeParseJson<string[]>(r.tags_json as string, []),
      csvData: r.csv_data ? String(r.csv_data) : undefined,
      csvFilename: r.csv_filename ? String(r.csv_filename) : undefined,
      imageUrl: r.image_url ? String(r.image_url) : undefined,
      imageCaption: r.image_caption ? String(r.image_caption) : undefined,
      createdAt: String(r.created_at),
    })
  );
}

export function saveQuestions(
  db: DatabaseSync,
  questions: Question[],
  courseIdSet: Set<string>,
  examIdSet: Set<string>
): void {
  const upsertQuestion = db.prepare(`
    INSERT INTO questions (
      id, course_id, exam_id, type, difficulty, points, prompt, options_json,
      correct_answer, rubric_json, tags_json, csv_data, csv_filename,
      image_url, image_caption, created_at, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      course_id = excluded.course_id,
      exam_id = excluded.exam_id,
      type = excluded.type,
      difficulty = excluded.difficulty,
      points = excluded.points,
      prompt = excluded.prompt,
      options_json = excluded.options_json,
      correct_answer = excluded.correct_answer,
      rubric_json = excluded.rubric_json,
      tags_json = excluded.tags_json,
      csv_data = excluded.csv_data,
      csv_filename = excluded.csv_filename,
      image_url = excluded.image_url,
      image_caption = excluded.image_caption,
      created_at = excluded.created_at,
      sort_order = excluded.sort_order
  `);
  questions.forEach((q, idx) => {
    if (!courseIdSet.has(q.courseId)) return;
    const examFk = q.examId && examIdSet.has(q.examId) ? q.examId : null;
    upsertQuestion.run(
      q.id,
      q.courseId,
      examFk,
      q.type,
      q.difficulty,
      q.points,
      q.prompt,
      JSON.stringify(q.options || []),
      q.correctAnswer || '',
      JSON.stringify(q.rubric || []),
      JSON.stringify(q.tags || []),
      q.csvData || null,
      q.csvFilename || null,
      q.imageUrl || null,
      q.imageCaption || null,
      q.createdAt,
      idx
    );
  });
}
