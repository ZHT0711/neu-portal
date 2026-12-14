import { finiteNumber, isRecord, records, text } from './models.ts';
export interface GradeCourse { name: string; credit: number; category: string; score: number | null; scoreRaw: string }
export interface GradeSemester { name: string; termCode: string; current: boolean; courses: GradeCourse[] }
export interface GradeReport { semesters: GradeSemester[]; failedTerms: string[] }
export interface GradeStatistics { credits: number; weightedAvg: number; gpa: number }
export function createGradeCourse(course: Pick<GradeCourse, 'name' | 'credit' | 'category'> & Partial<GradeCourse>): GradeCourse {
  return { score: null, scoreRaw: '', ...course };
}
export function gradeScoreText(course: GradeCourse): string {
  return course.score !== null ? course.score.toFixed(Number.isInteger(course.score) ? 0 : 1) : course.scoreRaw || '暂无';
}
export function gradeHasScore(course: GradeCourse): boolean { return course.score !== null || !!course.scoreRaw; }
export function gradeScoreValue(course: GradeCourse): number {
  if (course.score !== null) return course.score;
  const values: Record<string, number> = { '优': 95, '优秀': 95, '良': 85, '良好': 85, '中': 75, '中等': 75, '及格': 65, '合格': 65, '不及格': 50, '不合格': 50 };
  return values[course.scoreRaw.trim()] ?? 0;
}
export function gpaOf(score: number): number {
  for (const [threshold, gpa] of [[90, 4], [85, 3.7], [82, 3.3], [78, 3], [75, 2.7], [72, 2.3], [68, 2], [64, 1.5], [60, 1]]) {
    if (score >= threshold) return gpa;
  }
  return 0;
}
export function gradeStatistics(courses: readonly GradeCourse[]): GradeStatistics {
  let credits = 0, weightedScore = 0, weightedGpa = 0;
  for (const course of courses) if (gradeHasScore(course)) {
    credits += course.credit;
    weightedScore += gradeScoreValue(course) * course.credit;
    weightedGpa += gpaOf(gradeScoreValue(course)) * course.credit;
  }
  return { credits, weightedAvg: credits === 0 ? 0 : weightedScore / credits, gpa: credits === 0 ? 0 : weightedGpa / credits };
}
export function academicRecords(raw: unknown): Record<string, unknown>[] {
  if (Array.isArray(raw)) return records(raw);
  if (isRecord(raw)) for (const key of ['datas', 'data', 'rows', 'list']) if (key in raw) return academicRecords(raw[key]);
  return [];
}
export function validateAcademic(raw: unknown): asserts raw is Record<string, unknown> {
  if (!isRecord(raw)) throw new Error('教务返回格式异常');
  if (!['0', '200'].includes(text(raw.code)) && raw.success !== true) throw new Error(text(raw.msg ?? raw.message, '教务数据读取失败'));
}
export function parseGradeSemester(payload: unknown, code: string, name: string, current = false): GradeSemester {
  validateAcademic(payload);
  const courses = academicRecords(payload).map(row => {
    const raw = text(row.score).trim(), score = finiteNumber(raw);
    return createGradeCourse({ name: text(row.courseName), credit: finiteNumber(row.credit) ?? 0,
      category: text(row.courseType), score, scoreRaw: score === null ? raw : '' });
  }).filter(course => !!course.name);
  return { name, termCode: code, current, courses };
}
export function parseGradeReport(payload: unknown): GradeReport {
  if (!isRecord(payload)) throw new Error('教务返回格式异常');
  if (payload.error != null) throw new Error(text(payload.error));
  const semesters: GradeSemester[] = [], failedTerms: string[] = [];
  for (const row of records(payload.semesters)) {
    const code = text(row.code ?? row.termCode);
    if (!code) continue;
    try {
      if (Array.isArray(row.courses)) {
        semesters.push({ name: text(row.name, code), termCode: code, current: row.current === true,
          courses: records(row.courses).map(course => createGradeCourse({ name: text(course.name),
            credit: finiteNumber(course.credit) ?? 0, category: text(course.category), score: finiteNumber(course.score), scoreRaw: text(course.scoreRaw) })) });
      } else semesters.push(parseGradeSemester(row.response, code, text(row.name, code), row.current === true));
    } catch { failedTerms.push(code); }
  }
  for (const term of Array.isArray(payload.failedTerms) ? payload.failedTerms : []) if (!failedTerms.includes(text(term))) failedTerms.push(text(term));
  if (!semesters.length) throw new Error('本次未读取到成绩，请在教务网页完成认证后重试');
  return { semesters, failedTerms };
}
export function mergeGradeReport(report: GradeReport, previous: readonly GradeSemester[]): GradeReport {
  const semesters = new Map(report.semesters.map(semester => [semester.termCode, semester]));
  for (const semester of previous) if (report.failedTerms.includes(semester.termCode) && !semesters.has(semester.termCode)) semesters.set(semester.termCode, semester);
  return { semesters: [...semesters.values()], failedTerms: [...report.failedTerms] };
}
