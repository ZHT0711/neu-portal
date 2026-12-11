// Port of LearningProgress.chaoxing and learningDate from lib/core/learning.dart.
function records(raw) {
  if (Array.isArray(raw)) return raw.filter(row => row && typeof row === 'object');
  if (!raw || typeof raw !== 'object') return [];
  if ('data' in raw || 'msg' in raw) return records(raw.data ?? raw.msg);
  return [raw];
}
function progress() {
  const course = records(payload).flatMap(row => records(row.course)).find(row => String(row.id) === courseID);
  if (!course || !('knowledge' in course)) throw new Error('课程进度返回格式异常');
  const nodes = records(course.knowledge);
  if (!nodes.length) return {completed: 0, total: 0};
  const parents = new Set(nodes.map(node => String(node.parentnodeid)));
  const seen = new Set();
  let completed = 0, total = 0;
  const count = raw => /^\d+$/.test(String(raw)) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;
  for (const node of nodes) {
    const id = String(node.id ?? '');
    if (!id || parents.has(id) || seen.has(id)) continue;
    seen.add(id);
    const done = count(node.finishcount ?? node.jobFinishedCount);
    const left = count(node.unfinishcount ?? node.jobUnfinishedCount);
    const all = count(node.jobcount) ?? (done !== null && left !== null ? done + left : null);
    const finished = done ?? (all !== null && left !== null ? all - left : null);
    if (all === null || finished === null || finished < 0 || finished > all) throw new Error('平台未提供完整的课程任务点统计');
    completed += finished; total += all;
  }
  if (!seen.size) throw new Error('课程任务点未读取');
  return {completed, total};
}
function deadline(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (/^\d+(?:\.\d+)?$/.test(String(raw))) {
    const number = Number(raw), millis = number > 100000000000 ? number : number * 1000;
    return number > 0 && Number.isFinite(millis) && millis <= 8640000000000000 ? new Date(millis).toISOString() : null;
  }
  let text = String(raw).trim().replace(/\//g, '-').replace(/年/g, '-').replace(/月/g, '-').replace(/日/g, ' ').trim().replace(/\s+/, 'T')
    .replace(/^(\d{4})-(\d{1,2})-(\d{1,2})/, (_, y, m, d) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`)
    .replace(/T(\d{1,2}):/, (_, h) => `T${h.padStart(2, '0')}:`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) text += 'T23:59:59+08:00';
  else if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(text)) text += '+08:00';
  const millis = Date.parse(text);
  return Number.isFinite(millis) ? new Date(millis).toISOString() : null;
}
let result = null, progressWarning = null;
try { result = progress(); } catch (error) { progressWarning = String(error.message || error); }
return {progress: result, progressWarning, deadline: deadline(rawDate)};
