import { finiteNumber, isRecord, records, text } from './models.ts';
export type LearningPlatform = 'cg' | 'mooc' | 'chaoxing';
export const learningPlatforms = {
  cg: { title: 'CG 实验', entryUrl: 'http://neucsecg.neu.edu.cn/assignment/index.jsp' },
  mooc: { title: '中国大学 MOOC', entryUrl: 'https://www.icourse163.org/home.htm#/home/course' },
  chaoxing: { title: '学习通', entryUrl: 'https://i.chaoxing.com/' },
} as const;
/** Pass transport's WebVPN unwrap function for gateway links; never trust the gateway host itself. */
export function platformAccepts(platform: LearningPlatform, raw: string, unwrap: (url: string) => string = url => url): boolean {
  try {
    const url = new URL(unwrap(raw));
    if (!['http:', 'https:'].includes(url.protocol)) return false;
    const host = url.hostname;
    return platform === 'cg' ? host === 'neucsecg.neu.edu.cn' : platform === 'mooc'
      ? host === 'www.icourse163.org' || host === 'icourse163.org'
      : host === 'chaoxing.com' || host.endsWith('.chaoxing.com');
  } catch { return false; }
}
/** Platform wall clocks without an explicit zone always mean Beijing time. Returns UTC ISO. */
export function learningDate(raw: unknown, endOfDay = false): string | null {
  if (raw == null) return null;
  const source = text(raw).trim(), number = finiteNumber(source);
  if (number !== null) {
    if (number <= 0) return null;
    const ms = number > 100000000000 ? number : number * 1000;
    if (ms > 8640000000000000) return null;
    return new Date(Math.round(ms)).toISOString();
  }
  let normalized = source.replace(/\//g, '-').replace(/年|月/g, '-').replace(/日/g, ' ').trim().replace(/\s+/, 'T')
    .replace(/^(\d{4})-(\d{1,2})-(\d{1,2})/, (_, y, m, d) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`)
    .replace(/T(\d{1,2}):/, (_, h) => `T${h.padStart(2, '0')}:`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) normalized += endOfDay ? 'T23:59:59+08:00' : 'T00:00:00+08:00';
  else if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(normalized)) normalized += '+08:00';
  const timestamp = Date.parse(normalized);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}
export function learningDateText(date: string | null): string {
  if (!date) return '';
  const ms = Date.parse(date);
  return Number.isFinite(ms) ? new Date(ms + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ') : '';
}
export interface LearningProgress { completed: number; total: number }
export function progressFraction(progress: LearningProgress): number { return progress.total === 0 ? 0 : progress.completed / progress.total; }
function wrappedRecords(raw: unknown): Record<string, unknown>[] {
  if (Array.isArray(raw)) return records(raw);
  if (!isRecord(raw)) return [];
  return 'data' in raw || 'msg' in raw ? wrappedRecords(raw.data ?? raw.msg) : [raw];
}
export function chaoxingProgress(payload: unknown, courseId: string): LearningProgress {
  const course = wrappedRecords(payload).flatMap(c => wrappedRecords(c.course)).find(c => text(c.id) === courseId);
  if (!course || !('knowledge' in course)) throw new Error('课程进度返回格式异常');
  const nodes = wrappedRecords(course.knowledge);
  if (!nodes.length) return { completed: 0, total: 0 };
  const parents = new Set(nodes.map(n => text(n.parentnodeid))), seen = new Set<string>();
  let completed = 0, total = 0;
  const count = (raw: unknown): number | null => { const n = finiteNumber(raw); return n !== null && Number.isInteger(n) && n >= 0 ? n : null; };
  for (const node of nodes) {
    const id = text(node.id);
    if (!id || parents.has(id) || seen.has(id)) continue;
    seen.add(id);
    const done = count(node.finishcount ?? node.jobFinishedCount), undone = count(node.unfinishcount ?? node.jobUnfinishedCount);
    const all = count(node.jobcount) ?? (done !== null && undone !== null ? done + undone : null);
    const finished = done ?? (all !== null && undone !== null ? all - undone : null);
    if (all === null || finished === null || finished < 0 || finished > all) throw new Error('平台未提供完整的课程任务点统计');
    completed += finished; total += all;
  }
  if (!seen.size) throw new Error('课程任务点未读取');
  return { completed, total };
}
export interface LearningCourse {
  id: string; termId: string; title: string; url: string;
  activeTermId?: string; progress?: LearningProgress; deadline?: string | null; progressWarning?: string;
}
export function learningCourseKey(course: LearningCourse): string { return `${course.id}.${course.termId}`; }
export function parseLearningCourse(raw: unknown): LearningCourse {
  const row = isRecord(raw) ? raw : {};
  return { id: text(row.id), termId: text(row.termId ?? row.termID), title: text(row.title), url: text(row.url),
    ...(row.activeTermId ?? row.activeTermID ? { activeTermId: text(row.activeTermId ?? row.activeTermID) } : {}),
    ...(isRecord(row.progress) ? { progress: { completed: finiteNumber(row.progress.completed) ?? 0, total: finiteNumber(row.progress.total) ?? 0 } } : {}),
    ...(row.deadline != null ? { deadline: learningDate(row.deadline, true) } : {}),
    ...(row.progressWarning != null ? { progressWarning: text(row.progressWarning) } : {}),
  };
}
export interface LearningAssignment {
  id: string; courseKey: string; courseTitle: string; title: string; kind: string; url: string;
  deadline: string | null; deadlineText: string; statusText: string; completed: boolean; scoreText: string;
}
export function parseLearningAssignment(raw: unknown, platform: LearningPlatform, unwrap?: (url: string) => string): LearningAssignment {
  const row = isRecord(raw) ? raw : {}, url = text(row.url), id = text(row.id);
  if (!id || !platformAccepts(platform, url, unwrap)) throw new Error('作业记录或链接无效');
  return { id, courseKey: text(row.courseKey), courseTitle: text(row.courseTitle), title: text(row.title), kind: text(row.kind, '作业'), url,
    deadline: typeof row.deadline === 'number' && Number.isFinite(row.deadline) && Math.abs(row.deadline) <= 8640000000000000
      ? new Date(Math.round(row.deadline)).toISOString() : typeof row.deadline === 'string' ? learningDate(row.deadline) : null,
    deadlineText: text(row.deadlineText), statusText: text(row.statusText), completed: row.completed === true, scoreText: text(row.scoreText) };
}
export function assignmentOverdue(assignment: LearningAssignment, now: Date | number = Date.now()): boolean {
  return !assignment.completed && assignment.deadline !== null && Date.parse(assignment.deadline) < +now;
}
export interface LearningReport {
  accountKey: string; courses: LearningCourse[]; assignments: LearningAssignment[]; refreshedCourseKeys: string[]; warnings: string[];
}
export function parseLearningReport(payload: unknown, platform: LearningPlatform, unwrap?: (url: string) => string): LearningReport {
  if (!isRecord(payload)) throw new Error('学习任务返回格式异常');
  if (payload.error != null) throw new Error(text(payload.error));
  if (!text(payload.accountKey)) throw new Error('请先在平台网页完成登录后同步');
  const courses = records(payload.courses).map(parseLearningCourse);
  if (courses.some(course => !platformAccepts(platform, course.url, unwrap))) throw new Error('课程链接不属于当前学习平台');
  return { accountKey: text(payload.accountKey), courses,
    assignments: records(payload.assignments).map(row => parseLearningAssignment(row, platform, unwrap)),
    refreshedCourseKeys: Array.isArray(payload.refreshedCourseKeys) ? payload.refreshedCourseKeys.map(v => text(v)) : [],
    warnings: Array.isArray(payload.warnings) ? payload.warnings.map(v => text(v)) : [] };
}
export function mergeLearningReport(report: LearningReport, previous?: LearningReport | null): LearningReport {
  const same = !!report.accountKey && previous?.accountKey === report.accountKey;
  const courses = new Map<string, LearningCourse>(), assignments = new Map<string, LearningAssignment>();
  if (same && previous) {
    for (const course of previous.courses) courses.set(learningCourseKey(course), course);
    for (const row of previous.assignments) if (!report.refreshedCourseKeys.includes(row.courseKey)) assignments.set(`${row.courseKey}|${row.id}`, row);
  }
  for (const course of report.courses) courses.set(learningCourseKey(course), course);
  for (const row of report.assignments) assignments.set(`${row.courseKey}|${row.id}`, row);
  return { ...report, courses: [...courses.values()], assignments: [...assignments.values()], refreshedCourseKeys: [...report.refreshedCourseKeys], warnings: [...report.warnings] };
}
/** No cookies or raw account identifiers are retained in a report/cache key. */
export async function learningAccountKey(platform: LearningPlatform, cookies: readonly { name: string; value: string; domain: string }[]): Promise<string> {
  const names = platform === 'mooc' ? ['NTESSTUDYSI'] : ['_uid', 'UID'];
  const identity = [...new Set(cookies.filter(cookie => names.includes(cookie.name) && !!cookie.value &&
    platformAccepts(platform, `https://${cookie.domain.replace(/^\./, '')}/`)).map(cookie => `${cookie.name}=${cookie.value}`))].sort();
  if (!identity.length) throw new Error('请先在平台网页完成登录后同步');
  const hash = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity.join('|')));
  return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
export type CGStatus = 'notSubmitted' | 'needsWork' | 'complete' | 'submitted';
export interface CGProblem { id: string; title: string; url: string; statusText: string }
export function cgProblemStatus(problem: CGProblem): CGStatus {
  const status = problem.statusText;
  if (/还未提交|尚未提交|未提交/.test(status)) return 'notSubmitted';
  if (/未通过|错误|部分正确|超时|超限|异常|失败/.test(status)) return 'needsWork';
  const tests = status.match(/测试数据\s*\d+\s*[^测]+?(?=测试数据\s*\d+|详细|$)/g) ?? [];
  if (tests.length) {
    const expected = Number(/共有测试数据\s*[:：]\s*(\d+)/.exec(status)?.[1]);
    if (expected > tests.length) return 'submitted';
    return tests.every(test => test.includes('完全正确')) ? 'complete' : 'submitted';
  }
  return status.includes('完全正确') ? 'complete' : 'submitted';
}
export function cgStatusLabel(status: CGStatus): string {
  return { notSubmitted: '未提交', needsWork: '需完善', complete: '已完成', submitted: '评判待确认' }[status];
}
export interface CGAssignment {
  id: string; title: string; url: string; deadline: string | null; loaded: boolean; late: boolean; history: boolean;
  expectedProblemCount: number | null; problems: CGProblem[];
}
export function parseCGAssignment(raw: unknown): CGAssignment {
  const row = isRecord(raw) ? raw : {};
  return { id: text(row.id), title: text(row.title), url: text(row.url), deadline: learningDate(row.deadline),
    loaded: row.loaded === true, late: row.late === true, history: row.history === true,
    expectedProblemCount: finiteNumber(row.expectedProblemCount ?? row.expectedCount),
    problems: records(row.problems).map(p => ({ id: text(p.id), title: text(p.title), url: text(p.url), statusText: text(p.statusText) })) };
}
export function cgAssignmentProgress(assignment: CGAssignment): LearningProgress & { isComplete: boolean } {
  const completed = assignment.problems.filter(p => cgProblemStatus(p) === 'complete').length;
  const total = Math.max(assignment.expectedProblemCount ?? 0, assignment.problems.length);
  return { completed, total, isComplete: assignment.loaded && assignment.problems.length > 0 && completed === total };
}
export interface CGReport { assignments: CGAssignment[]; warnings: string[] }
export function parseCGReport(payload: unknown): CGReport {
  if (!isRecord(payload)) throw new Error('CG 数据返回格式异常');
  if (payload.error != null) throw new Error(text(payload.error));
  const assignments = records(payload.assignments).map(parseCGAssignment);
  if (!assignments.length) throw new Error('未读取到 CG 作业，请完成登录后重试');
  return { assignments, warnings: Array.isArray(payload.warnings) ? payload.warnings.map(v => text(v)) : [] };
}
export function decodeMoocCoursePage(input: string | unknown, page: number, type: number): { courses: LearningCourse[]; hasMore: boolean } {
  const payload: unknown = typeof input === 'string' ? JSON.parse(input) : input;
  const result = isRecord(payload) ? payload.result : null;
  if (!isRecord(result)) throw new Error('慕课登录已失效，请重新登录');
  const pagination = isRecord(result.pagination) ? result.pagination : {};
  const total = finiteNumber(pagination.total ?? pagination.totleCount ?? pagination.totalCount);
  const rows = result.result;
  if (rows == null && (page > 1 || (total ?? 0) > 0)) return { courses: [], hasMore: false };
  if (!Array.isArray(rows)) throw new Error('慕课课程列表格式异常');
  const courses = records(rows).map(row => {
    const school = isRecord(row.schoolPanel) ? row.schoolPanel : {}, term = isRecord(row.termPanel) ? row.termPanel : {};
    const id = text(row.id), tid = text(term.id), abbreviation = text(school.shortName);
    if (!/^[1-9]\d*$/.test(id) || !/^[1-9]\d*$/.test(tid) || !/^[A-Za-z0-9_-]+$/.test(abbreviation) || abbreviation === 'null') throw new Error('部分课程缺少学校或学期信息');
    const key = `${abbreviation}-${id}`, mode = finiteNumber(row.mode) ?? (type === 2 ? 20 : 0);
    return { id: key, termId: tid, title: text(row.name, key), url: `https://www.icourse163.org/${mode === 0 ? '' : 'spoc/'}learn/${key}?tid=${tid}` };
  });
  return { courses, hasMore: rows.length >= 50 && (total === null || page * 50 < total) };
}
export interface LearningFilter { query?: string; courseKey?: string; status?: 'all' | 'pending' | 'completed' | 'overdue' }
export function filterLearningAssignments(assignments: readonly LearningAssignment[], filter: LearningFilter = {}, now: Date | number = Date.now()): LearningAssignment[] {
  const query = filter.query?.trim().toLocaleLowerCase() ?? '';
  return assignments.filter(row => (!filter.courseKey || row.courseKey === filter.courseKey) &&
    (!query || `${row.courseTitle}\n${row.title}`.toLocaleLowerCase().includes(query)) &&
    (filter.status === 'completed' ? row.completed : filter.status === 'pending' ? !row.completed : filter.status === 'overdue' ? assignmentOverdue(row, now) : true));
}
export function learningCourseSummary(course: LearningCourse, assignments: readonly LearningAssignment[]): LearningProgress & { deadline: string | null } {
  const rows = assignments.filter(row => row.courseKey === learningCourseKey(course));
  const deadlines = rows.filter(row => !row.completed && row.deadline).map(row => row.deadline!).sort();
  return { completed: rows.filter(row => row.completed).length, total: rows.length, deadline: deadlines[0] ?? course.deadline ?? null };
}
/** Pure counterpart of the Chaoxing browser parser's time/status interpretation. */
export function chaoxingTaskDeadline(timeText: string, now: Date | number = Date.now()): string | null {
  const absolute = /\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?/.exec(timeText);
  if (absolute) return learningDate(absolute[0]);
  const duration = /剩余\s*(?:(\d+)天)?\s*(?:(\d+)小时)?\s*(?:(\d+)分钟)?/.exec(timeText);
  if (!duration || !duration.slice(1).some(Boolean)) return null;
  return new Date(+now + ((+(duration[1] || 0) * 24 + +(duration[2] || 0)) * 60 + +(duration[3] || 0)) * 60000).toISOString();
}
export function chaoxingTaskCompleted(status: string): boolean {
  return !/未交|未提交|待互[评評]/.test(status) && /已完成|已批[改阅閱]|已互[评評]|待批[改阅閱]|已提交/.test(status);
}
