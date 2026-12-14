/** Pure port of Flutter assets/bridges/mooc_parser.js / mooc_course.js (MIT, MOOC_reminder). */
import { finiteNumber, isRecord, records, text } from './models.ts';
import type { JsonRecord } from './models.ts';
import { learningCourseKey } from './learning.ts';
import type { LearningAssignment, LearningCourse } from './learning.ts';
const deadlineFields = ['deadline', 'endTime', 'submitEndTime', 'evaluationEndTime', 'examEndTime', 'testEndTime', 'homeworkEndTime', 'jobDeadline', 'closeTime'];
const scoreFields = ['mark', 'score', 'studentScore', 'finalMark', 'userScore'];
const totalFields = ['totalMark', 'totalScore', 'fullMark', 'allMark'];
export type MoocContainer = JsonRecord | unknown[];
export function coerceMoocJson(input: unknown): MoocContainer | null {
  if (isRecord(input) || Array.isArray(input)) return input;
  if (typeof input !== 'string') return null;
  try { return coerceMoocJson(JSON.parse(input)); } catch { /* Some RPC responses have a prefix. */ }
  const index = input.search(/[{[]/);
  if (index > 0) try { return coerceMoocJson(JSON.parse(input.slice(index))); } catch { return null; }
  return null;
}
function firstNumber(node: JsonRecord, fields: readonly string[]): number | null {
  for (const field of fields) {
    const value = node[field];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
    if (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value)) return Number(value);
  }
  return null;
}
function firstPartNumber(node: JsonRecord, fields: readonly string[]): number | null {
  for (const part of records(node.parts)) { const value = firstNumber(part, fields); if (value !== null) return value; }
  return null;
}
function explicitExam(node: JsonRecord): boolean {
  return text(node.taskType).toLowerCase() === 'exam' || ['exam', 'legacy-exam'].includes(text(node.nodeType).toLowerCase()) ||
    (typeof node.examId === 'number' && node.examId > 0) || (typeof node.examId === 'string' && /^\d+$/.test(node.examId) && node.examId !== '0');
}
export type MoocPhase = 'submit' | 'peerreview' | 'results' | null;
function detectPhase(node: JsonRecord, now: number): MoocPhase {
  const test = isRecord(node.test) ? node.test : {};
  if (text(node.type || test.type || node.contentType) !== '3') return null;
  const enabled = node.enableEvaluation ?? test.enableEvaluation, start = finiteNumber(node.evaluateStart ?? test.evaluateStart);
  if (!enabled || start === null) return null;
  const published = finiteNumber(node.scorePubStatus ?? test.scorePubStatus) ?? 0;
  const end = finiteNumber(node.evaluateScoreReleaseTime || test.evaluateScoreReleaseTime || node.evaluateEnd || test.evaluateEnd);
  if (published === 2 || (end && now >= end)) return 'results';
  if (start && now < start) return 'submit';
  return 'peerreview';
}
function completedText(node: unknown, depth = 0): boolean {
  if (!node || typeof node !== 'object' || depth > 6) return false;
  return Object.entries(node).some(([key, value]) => typeof value === 'string'
    ? /status|state|submit|result|complete|finish/i.test(key) && /已完成|已成功提交|已提交|已批阅|已通过|已互评/i.test(value)
    : value && typeof value === 'object' && completedText(value, depth + 1));
}
export interface MoocTask {
  uid: string; chapterId: string; lessonId: string; homeworkId: string; title: string;
  type: 'exam' | 'quiz' | 'homework' | 'discussion'; checkedOff: boolean; hwPhase: MoocPhase;
  deadline: string | null; score: number | null; totalScore: number | null;
}
function classifyType(name: string, raw: string): MoocTask['type'] {
  if (raw === '6') return 'exam';
  if (raw === '2') return 'quiz';
  if (raw === '3') return 'homework';
  if (/期末|考试|exam/i.test(name)) return 'exam';
  if (/测验|quiz|测试/i.test(name)) return 'quiz';
  if (/讨论|discussion/i.test(name)) return 'discussion';
  return 'homework';
}
export function extractMoocTasks(input: unknown, course: Pick<LearningCourse, 'id' | 'termId'>, now = Date.now()): MoocTask[] {
  const out: MoocTask[] = [], seen = new Set<string>();
  let visited = 0;
  const isChapter = (node: JsonRecord) => Array.isArray(node.lessons) || /chapter/i.test(text(node.type));
  const isLesson = (node: JsonRecord) => Array.isArray(node.units) || /lesson/i.test(text(node.type));
  function visit(raw: unknown, chapterId = '', lessonId = '', collectionType = ''): void {
    if (!raw || typeof raw !== 'object' || visited > 5000) return;
    visited++;
    if (Array.isArray(raw)) { for (const child of raw) visit(child, chapterId, lessonId, collectionType); return; }
    if (!isRecord(raw)) return;
    const node = raw, test = isRecord(node.test) ? node.test : {}, name = node.name || node.title || node.unitName || '';
    const deadlineMs = firstNumber(node, deadlineFields) || firstNumber(test, deadlineFields) || firstPartNumber(node, deadlineFields);
    const score = firstNumber(node, scoreFields) ?? firstNumber(test, scoreFields) ?? firstPartNumber(node, scoreFields);
    const totalScore = firstNumber(node, totalFields) ?? firstNumber(test, totalFields) ?? firstPartNumber(node, totalFields);
    const submitted = [node, test, ...records(node.parts)].some(part => Number(part.userSubmitStatus) > 0 || Number(part.usedTryCount) > 0);
    const contentType = text(node.contentType || test.type || collectionType), exam = explicitExam(node);
    const container = Array.isArray(node.chapters) || isChapter(node) || isLesson(node), taskType = text(node.taskType).toLowerCase();
    if (!container && typeof name === 'string' && name.trim() && (['2', '3', '6'].includes(contentType) || exam || ['quiz', 'homework'].includes(taskType))) {
      const homeworkId = text(node.id || node.jobId || node.quizId || node.testId || node.homeworkId) || `h${out.length + 1}`;
      const uid = `${course.id}_tid${course.termId}_ch${chapterId}_le${lessonId}_hw${homeworkId}`;
      if (!seen.has(uid)) {
        seen.add(uid);
        const phase = detectPhase(node, now);
        const peerEnd = finiteNumber(node.evaluateEnd || test.evaluateEnd);
        const deadline = phase === 'peerreview' && peerEnd && peerEnd > 0 ? peerEnd : deadlineMs;
        const personal = ['userScore', 'studentScore', 'finalMark'];
        const graded = firstNumber(node, personal) !== null || firstNumber(test, personal) !== null || firstPartNumber(node, personal) !== null;
        let assessedType = contentType;
        if (taskType === 'homework') assessedType = '3';
        if (taskType === 'quiz') assessedType = '2';
        if (exam) assessedType = '6';
        out.push({ uid, chapterId, lessonId, homeworkId, title: name.trim(),
          type: classifyType(name, assessedType),
          checkedOff: graded || (score !== null && score > 0) || submitted || completedText(node), hwPhase: phase,
          deadline: deadline && deadline > 0 && deadline <= 8640000000000000 ? new Date(deadline).toISOString() : null, score, totalScore });
      }
    }
    const nextChapter = text(node.chapterId || (isChapter(node) ? node.id : chapterId));
    const nextLesson = text(node.lessonId || (isLesson(node) ? node.id : lessonId));
    const types: Record<string, string> = { homeworks: '3', quizzes: '2', tests: '2', exams: '6' };
    for (const [key, value] of Object.entries(node)) {
      if (key === 'test' || (exam && key === 'parts')) continue;
      if (value && typeof value === 'object') visit(value, nextChapter, nextLesson, types[key] || (key === 'data' ? collectionType : ''));
      else if (typeof value === 'string' && value.length > 50 && /^[{[]/.test(value)) visit(coerceMoocJson(value), nextChapter, nextLesson);
    }
  }
  visit(coerceMoocJson(input));
  const groups = new Map<string, MoocTask[]>(), dropped = new Set<MoocTask>();
  for (const item of out) if (item.chapterId) {
    const key = `${item.chapterId}|${item.lessonId}`;
    groups.set(key, [...groups.get(key) ?? [], item]);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => a.title.length - b.title.length);
    for (let i = 1; i < group.length; i++) for (let j = 0; j < i; j++) {
      if (!dropped.has(group[j]) && group[j].title && group[i].title.startsWith(group[j].title) && group[i].title.length - group[j].title.length <= 2) {
        dropped.add(group[i]); break;
      }
    }
  }
  return out.filter(item => !dropped.has(item));
}
export function decodeNextFlight(scriptText: string): string {
  const chunks: string[] = [];
  const pattern = /self\.__next_f\.push\(\s*\[\s*1\s*,\s*("(?:[^"\\]|\\.)*")\s*\]\s*\)/g;
  for (const match of scriptText.matchAll(pattern)) try { chunks.push(JSON.parse(match[1])); } catch { /* Ignore malformed chunks. */ }
  return chunks.join('');
}
export function readJsonValueAt(source: string, start: number): MoocContainer | null {
  let i = start;
  while (/\s/.test(source[i] ?? '') && i < source.length) i++;
  if (source[i] !== '{' && source[i] !== '[') return null;
  const open = source[i], close = open === '{' ? '}' : ']';
  let depth = 0, inString = false, escaped = false;
  for (let j = i; j < source.length; j++) {
    const char = source[j];
    if (inString) { if (escaped) escaped = false; else if (char === '\\') escaped = true; else if (char === '"') inString = false; continue; }
    if (char === '"') inString = true;
    else if (char === open) depth++;
    else if (char === close && --depth === 0) return coerceMoocJson(source.slice(i, j + 1));
  }
  return null;
}
export function extractLearnOutlines(scriptText: string): JsonRecord[] {
  const source = decodeNextFlight(scriptText), out: JsonRecord[] = [];
  let index = 0;
  while (index < source.length) {
    const next = source.indexOf('"outline":', index);
    if (next === -1) break;
    index = next + '"outline":'.length;
    const outline = readJsonValueAt(source, index);
    if (isRecord(outline) && Array.isArray(outline.chapters)) out.push(outline);
  }
  return out;
}
function hasOutline(raw: unknown, depth = 0): boolean {
  if (!raw || typeof raw !== 'object' || depth > 12) return false;
  if (isRecord(raw) && Array.isArray(raw.chapters)) return true;
  return Object.values(raw).some(value => hasOutline(value, depth + 1));
}
export interface MoocCourseResult { recognized: boolean; activeTermId: string; assignments: LearningAssignment[] }
/** Input HTML is parsed only for fixed metadata/Next Flight, never evaluated as script. */
export function parseMoocCourse(course: LearningCourse, html: string, responses: readonly { raw: unknown; termId: string }[], now = Date.now()): MoocCourseResult {
  const outlines = extractLearnOutlines(html), items = new Map<string, MoocTask>();
  let recognized = outlines.length > 0;
  const merge = (item: MoocTask) => {
    const old = items.get(item.uid);
    items.set(item.uid, old?.checkedOff && !item.checkedOff ? { ...item, checkedOff: true, score: old.score ?? item.score, totalScore: old.totalScore ?? item.totalScore } : item);
  };
  for (const response of responses) {
    const data = coerceMoocJson(response.raw);
    if (!hasOutline(data)) continue;
    recognized = true;
    for (const item of extractMoocTasks(data, { id: course.id, termId: response.termId }, now)) merge(item);
  }
  for (const outline of outlines) for (const item of extractMoocTasks(outline, course, now)) merge(item);
  const route = new URL(course.url), destination = new URL(course.url);
  if (/\/learn\/[^/]+\//.test(destination.pathname)) {
    destination.pathname = destination.pathname.replace(/(\/learn\/[^/]+)\/.*/, '$1/assessments'); destination.hash = '';
  } else destination.hash = '/learn/testlist';
  const term = html.match(/(?:moocTerm|term)Dto\s*=\s*\{\s*["']?id["']?\s*:\s*(\d+)/)
    || html.match(/"(?:moocTerm|term)Dto"\s*:\s*\{[^}]*?"id"\s*:\s*(\d+)/)
    || html.match(/(?:moocTerm|term)Dto\s*=\s*new\s+\w+\s*[({]\s*(\d+)/);
  return { recognized, activeTermId: route.pathname.includes('/spoc/') && term ? term[1] : '',
    assignments: [...items.values()].filter(item => item.type === 'quiz' || item.type === 'homework').map(item => ({
      id: item.uid, courseKey: learningCourseKey(course), courseTitle: course.title, title: item.title,
      kind: item.type === 'quiz' ? '测验' : '作业', url: destination.href, deadline: item.deadline, deadlineText: '', completed: item.checkedOff,
      statusText: (item.checkedOff ? '已提交 / 已完成' : '未发现提交记录') + (item.hwPhase === 'peerreview' ? ' · 当前互评期' : ''),
      scoreText: item.score === null ? '' : String(item.score) + (item.totalScore === null ? '' : ` / ${item.totalScore}`),
    })) };
}
