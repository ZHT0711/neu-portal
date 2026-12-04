import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import * as d from '../src/domain/index.ts';
import * as demo from '../src/demo/index.ts';

const source = path => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
const slot = (start = 510, end = 555, extra = {}) => d.createCourseSlot({ weekday: 1, startMinutes: start, endMinutes: end, name: '数学', room: 'R', teacher: 'T', ...extra });
const occurrence = (start, end, extra = {}, date = '2026-10-26') => ({ date, slot: slot(start, end, extra) });
const course = { id: 'NEU-1', termId: '42', title: '示例课程', url: 'https://www.icourse163.org/learn/NEU-1?tid=42' };
const otherCourse = { ...course, id: 'NEU-2', termId: '43' };
const assignment = (id, c = course, extra = {}) => ({ id, courseKey: d.learningCourseKey(c), courseTitle: c.title, title: '同名作业', kind: '作业', url: c.url,
  deadline: null, deadlineText: '', statusText: '', completed: false, scoreText: '', ...extra });
const report = (extra = {}) => ({ accountKey: 'one', courses: [course], assignments: [], refreshedCourseKeys: [], warnings: [], ...extra });

test('models.dart: phased profiles preserve useful fields but never cross accounts', () => {
  const previous = d.parsePortalUser({ uid: '1', name: '姓名', xgh: '2025', identity: '本科生', depart: '学院', email: 'a@b' });
  assert.equal(d.hasCoreProfile(previous), true);
  assert.equal(d.userDetails(previous), '2025 · 本科生 · 学院');
  const merged = d.mergePortalUser(previous, d.parsePortalUser({ uid: '1', avatar: 'new' }));
  assert.equal(merged.name, '姓名');
  assert.equal(merged.avatarUrl, 'new');
  assert.deepEqual(d.mergePortalUser(previous, d.parsePortalUser({ uid: '2', name: '其他账号' })), d.parsePortalUser({ uid: '2', name: '其他账号' }));
  assert.equal(d.hasProfile(d.parsePortalUser(null)), false);
  assert.equal(d.userDisplayName(d.parsePortalUser({ xgh: '123' })), '123');
  assert.equal(d.userDisplayName(d.parsePortalUser({})), '东大师生');
  const identityA = d.parsePortalUser({ uid: 'u1', sid: 'same' });
  assert.equal(d.samePortalAccount(identityA, d.parsePortalUser({ uid: 'u1', sid: 'changed' })), true);
  assert.equal(d.samePortalAccount(identityA, d.parsePortalUser({ uid: 'u2', sid: 'same' })), false);
  assert.equal(d.samePortalAccount(d.parsePortalUser({ uid: 'u1' }), d.parsePortalUser({ sid: 'same' })), false);
  assert.equal(d.samePortalAccount(d.parsePortalUser({ sid: 'same' }), d.parsePortalUser({ sid: 'same', name: 'name' })), true);
  assert.deepEqual(d.mergePortalUser(identityA, d.parsePortalUser({ uid: 'u2', sid: 'same', name: 'different' })), d.parsePortalUser({ uid: 'u2', sid: 'same', name: 'different' }));
  assert.equal(d.mergePortalUser(d.parsePortalUser({ uid: 'u1', name: 'cached' }), d.parsePortalUser({ sid: 'same', avatar: 'new' })).name, 'cached');
});

test('semester.dart: Sunday anchor, arbitrary weeks and teaching/exam boundaries', () => {
  assert.equal(d.weekNumberOf('2026-10-25'), 9);
  assert.equal(d.weekNumberOf('2026-08-30'), 1);
  assert.equal(d.weekNumberOf('2026-08-29'), 0);
  for (const week of [-10, 0, 1, 9, 16, 17, 18, 30]) assert.equal(d.weekNumberOf(d.weekStartOf(week)), week);
  assert.equal(d.weekStartForDate('2026-11-06'), '2026-11-01');
  assert.equal(d.weekDates('2026-11-06').at(-1), '2026-11-07');
  assert.deepEqual([16, 17, 18, 19].map(d.isExamWeek), [false, true, true, false]);
  assert.equal(d.isHoliday('2026-10-01'), true);
  assert.equal(d.isHoliday('2026-10-08'), false);
  assert.equal(d.isHoliday('2027-01-01'), true);
  assert.equal(d.isoDate(new Date(2026, 9, 25, 23)), '2026-10-25');
  assert.equal(d.addDays('2028-02-28', 1), '2028-02-29');
  assert.throws(() => d.isoDate('2026-02-30'));
});

test('semester.dart: exact period arrays, break fallbacks and end inclusivity', () => {
  assert.deepEqual(d.periodStarts, [510, 565, 630, 685, 840, 895, 960, 1015, 1110, 1165]);
  assert.deepEqual(d.periodEnds, [555, 610, 675, 730, 885, 940, 1005, 1060, 1155, 1250]);
  d.periodStarts.forEach((minutes, i) => assert.equal(d.startPeriodOf(minutes), i + 1));
  d.periodEnds.forEach((minutes, i) => assert.equal(d.endPeriodOf(minutes), i + 1));
  assert.equal(d.periodOf(420), 1);
  assert.equal(d.periodOf(560), 10); // Flutter deliberately maps breaks to the fallback, not nearest period.
  assert.equal(d.endPeriodOf(1230), 10);
  assert.equal(d.courseTimeText(slot()), '08:30-09:15');
  assert.equal(d.coversWeek(slot(510, 555, { weekStart: 0, weekEnd: 0 }), 999), true);
});

test('models.dart: planner JSON defaults and slot conversion', () => {
  const event = d.parsePlannerEvent({ id: 'e', name: '例会', dateIso: '2026-10-26', startMinutes: '1140', endMinutes: '1200', room: '  ' });
  assert.equal(event.kind, 'custom');
  assert.equal(event.deletable, true);
  assert.equal(d.plannerToSlot(event).room, '待定');
  assert.equal(d.plannerToSlot(event).weekday, 1);
  assert.equal(d.plannerToSlot({ ...event, dateIso: 'invalid' }).weekday, 1);
  assert.equal(d.parsePlannerEvent({ deletable: false, kind: 'exam' }).deletable, false);
  assert.equal(d.createPlannerEvent(event).note, '');
});

test('models.dart / performance_regression_test.dart: merge unsorted adjacent courses without mutating input', () => {
  const input = [occurrence(700, 745, { name: '实验' }), occurrence(565, 610), occurrence(510, 555)];
  const before = structuredClone(input), merged = d.mergeConsecutive(input);
  assert.deepEqual(input, before);
  assert.equal(merged.length, 2);
  assert.deepEqual([merged[0].slot.startMinutes, merged[0].slot.endMinutes], [510, 610]);
  for (const extra of [{ name: '其他' }, { room: 'X' }, { teacher: 'X' }, { kind: 'exam' }]) assert.equal(d.mergeConsecutive([occurrence(510, 555), occurrence(565, 610, extra)]).length, 2);
  assert.equal(d.mergeConsecutive([occurrence(510, 555), occurrence(554, 610)]).length, 2);
  assert.equal(d.mergeConsecutive([occurrence(510, 555), occurrence(591, 620)]).length, 2);
  assert.equal(d.mergeConsecutive([occurrence(510, 555), occurrence(590, 620)]).length, 1);
  assert.equal(d.mergeConsecutive([occurrence(510, 555), occurrence(565, 610, {}, '2026-10-27')]).length, 2);
  assert.equal(d.mergeConsecutive([occurrence(510, 555), occurrence(565, 610, { name: ' 数学 ', room: ' R ', teacher: ' T ', weekEnd: 20 })])[0].slot.weekEnd, 99);
});

const agendaOptions = { demo: true, scheduleTemplate: demo.demoSchedule, demoExams: demo.demoExams };
test('app_state.dart / widget_test.dart: full demo agenda, holiday suppression and exams', () => {
  assert.equal(d.agendaForDate('2026-10-26', agendaOptions).length, 3);
  assert.equal(d.agendaForDate('2026-11-30', agendaOptions).some(o => o.slot.name.includes('心理')), false);
  assert.deepEqual(d.agendaForDate('2026-10-01', agendaOptions), []);
  assert.equal(d.agendaForDate('2026-11-04', agendaOptions).some(o => o.slot.kind === 'exam'), true);
  assert.deepEqual(d.agendaForDate('2027-01-13', agendaOptions).map(o => o.slot.kind), ['exam']);
  assert.deepEqual(d.agendaForDate('2026-08-24', agendaOptions), []);
});

test('app_state.dart: live week overrides template even when empty/on holiday; custom events survive', () => {
  const event = d.createPlannerEvent({ id: 'local', name: '本机例会', dateIso: '2026-10-01', startMinutes: 1140, endMinutes: 1200 });
  assert.deepEqual(d.agendaForDate('2026-10-26', { ...agendaOptions, liveWeek: [] }), []);
  const live = { date: '2026-10-01', slot: slot(510, 555, { kind: 'exam' }) };
  assert.deepEqual(d.agendaForDate('2026-10-01', { ...agendaOptions, liveWeek: [live], events: [event] }).map(o => o.slot.kind), ['exam', 'custom']);
  assert.equal(d.agendaForDate('2026-11-04', { ...agendaOptions, demo: false }).some(o => o.slot.kind === 'exam'), false);
  assert.equal(d.agendaForDate('2026-10-01', { events: [event] }).length, 1);
  assert.equal(d.agendaForDate('2026-10-01', { events: [] }).length, 0);
});

test('planner identities survive adjacent local events and collisions with portal exams', () => {
  const first = d.createPlannerEvent({ id: 'first', name: '考试', kind: 'exam', dateIso: '2026-10-26', startMinutes: 510, endMinutes: 555, room: 'R' });
  const second = { ...first, id: 'second', startMinutes: 565, endMinutes: 610 };
  const portal = occurrence(510, 555, { name: '考试', kind: 'exam', room: 'R', teacher: '' });
  const rows = d.agendaForDate('2026-10-26', { liveWeek: [portal], events: [first, second] });
  assert.deepEqual(rows.filter(row => row.plannerEventId).map(row => row.plannerEventId), ['first', 'second'], 'local IDs must survive agenda construction without merging');
  assert.equal(rows.length, 3, 'a server exam and two independently editable local exams remain distinct');
  assert.equal(rows.filter(row => !row.plannerEventId).length, 1, 'the portal exam never gains a local delete target');
});

test('app_state.dart: nextAgenda includes ongoing course and exact end minute, never another day', () => {
  const rows = [occurrence(510, 555), occurrence(565, 610)];
  assert.equal(d.nextAgenda(rows, new Date(2026, 9, 26, 9, 15)), rows[0]);
  assert.equal(d.nextAgenda(rows, new Date(2026, 9, 26, 9, 16)), rows[1]);
  assert.equal(d.nextAgenda(rows, new Date(2026, 9, 26, 20)), null);
  assert.equal(d.nextAgenda(rows, new Date(2026, 9, 27, 8)), null);
});

test('portal_client.dart: nested week day/period arrays, malformed rows and camelCase IPC adaptation', () => {
  const payload = { data: { day: { '2026-10-26': [{ a: { con: '数学', start_time: '2026-10-26 08:30:00', end: '2026-10-26 09:15:00', location: '' }, bad: {} },
    [{ con: '实验', start_time: '2026-10-26T14:00:00', end: '2026-10-26T15:40:00', location: ' R ' }]], bad: [] } } };
  const rows = d.parseWeekOccurrences(payload);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].slot.room, '待定');
  assert.equal(rows[1].slot.startMinutes, 840);
  assert.deepEqual(d.parseWeekOccurrences(rows), rows);
  assert.deepEqual(d.parseWeekOccurrences(null), []);
});

test('models.dart: service entry precedence, URL schemes and partial catalog merge', () => {
  const app = d.createPortalApp({ name: '教务', appId: '1', url: 'jwxt.neu.edu.cn', mobileUrl: '10.0.0.1/a', category: '教学', visits: 5 });
  assert.equal(d.appEntryUrl(app), 'http://10.0.0.1/a');
  assert.equal(d.appEntryUrl({ ...app, mobileUrl: '' }), 'https://jwxt.neu.edu.cn');
  assert.equal(d.appEntryUrl({ ...app, url: '', mobileUrl: '' }), `${d.portalBase}/pages/mimipath/mimipath?appId=1`);
  assert.equal(d.appEntryUrl(d.createPortalApp({ name: '仅有应用 ID', appId: '99' })), `${d.portalBase}/pages/mimipath/mimipath?appId=99`);
  assert.equal(d.withScheme('host:8080/path'), 'http://host:8080/path');
  const vpn = d.createPortalApp({ name: 'VPN', url: 'https://webvpn.neu.edu.cn' });
  const next = d.createPortalApp({ name: '教务新版', appId: '1', url: '', visits: 0 });
  const merged = d.mergePortalApps([[app, vpn], [next]]);
  assert.deepEqual(merged.map(a => a.name), ['教务新版', 'VPN']);
  assert.equal(merged[0].category, '教学');
  assert.equal(merged[0].mobileUrl, app.mobileUrl);
  assert.equal(merged[0].visits, 0);
  assert.equal(d.mergeServiceCatalog(merged, [{ name: '主题', entries: [{ name: '教务新版', desc: '', url: 'other' }, { name: '证明', desc: '', url: '' }] }]).length, 3);
  assert.equal(d.searchServices(merged, '教务', '教学').length, 1);
  const directory = d.mergeDirectoryCatalog(
    [d.createPortalApp({ name: ' 教务 ', url: 'https://jwxt.neu.edu.cn', desc: '本地描述', category: '本地分类', visits: 88 })],
    [d.createPortalApp({ name: '教务', appId: '42', url: '', mobileUrl: 'mobile.jwxt.neu.edu.cn', desc: '', category: '', visits: 0 }), d.createPortalApp({ name: '新增应用', appId: '99', url: '' })],
  );
  assert.equal(directory.length, 2);
  assert.deepEqual(directory[0], d.createPortalApp({ name: '教务', appId: '42', url: 'https://mobile.jwxt.neu.edu.cn', mobileUrl: 'mobile.jwxt.neu.edu.cn', desc: '本地描述', category: '本地分类', visits: 0 }));
  assert.equal(directory[1].url, `${d.portalBase}/pages/mimipath/mimipath?appId=99`);
  assert.equal(d.smartSearchUrl(' 奖学金 '), `https://so.neu.edu.cn/#/accessLogin?searchWord=${encodeURIComponent('奖学金')}`);

  assert.match(d.cgEntryUrl(demo.demoApps), /neucsecg/);
  assert.match(d.ecodeEntryUrl(demo.demoApps), /ecard/);
  assert.equal(d.parsePortalApps({ list: [{ id: 1, name: 'App', mobile_url: 'm.neu.edu.cn', category_name: '教学,服务', fwl: '12' }] })[0].visits, 12);
});

test('service search trigram index is equivalent to ordered full scan for long and short queries', () => {
  const apps = Array.from({ length: 10000 }, (_, i) => d.createPortalApp({
    name: `Synthetic app ${i}`, desc: `Synthetic description item ${i}`, category: `Category ${i % 12}`,
  }));
  const index = d.createServiceSearchIndex(apps);
  for (const query of ['synthetic-no-match-cold', 'synthetic-no-match-warm-5', 'app 42', 'app synthetic', 'synthetic description', 'description item 812', 'Category 4', 'synt', '42', '']) {
    for (const category of ['', 'Category 0', 'Category 11', 'missing']) {
      assert.deepEqual(d.searchIndexedServices(index, query, category), d.searchServices(apps, query, category), `${query} in ${category}`);
    }
  }
  const shortQueries = Array.from({ length: 100 }, (_, i) => `qz${i % 5}`.slice(0, 2));
  const shortScanUs = [];
  for (const query of shortQueries) {
    const start = performance.now(); d.searchServices(apps, query); shortScanUs.push((performance.now() - start) * 1000);
  }
  const shortIndexedUs = [];
  for (const query of shortQueries) {
    const start = performance.now(); d.searchIndexedServices(index, query); shortIndexedUs.push((performance.now() - start) * 1000);
  }
  const timed = [];
  for (let i = 0; i < 100; i++) {
    const start = performance.now(); d.searchIndexedServices(index, 'synthetic-no-match-warm-5'); timed.push((performance.now() - start) * 1000);
  }
  shortScanUs.sort((a, b) => a - b); shortIndexedUs.sort((a, b) => a - b); timed.sort((a, b) => a - b);
  console.log(`INDEXED_SERVICE_SEARCH_10K median_us=${timed[49].toFixed(1)} p95_us=${timed[94].toFixed(1)} samples=${timed.length} short_scan_median_us=${shortScanUs[49].toFixed(1)} short_index_median_us=${shortIndexedUs[49].toFixed(1)}`);
});

test('models.dart / widget_test.dart: weighted GPA ignores unscored credits, not zero scores', () => {
  const make = (name, credit, score, scoreRaw = '') => d.createGradeCourse({ name, credit, category: '必修', score, scoreRaw });
  const courses = [make('A', 4, 90), make('B', 2, 80), make('C', 2, null)];
  assert.deepEqual(d.gradeStatistics([]), { credits: 0, weightedAvg: 0, gpa: 0 });
  assert.equal(d.gradeStatistics(courses).credits, 6);
  assert.ok(Math.abs(d.gradeStatistics(courses).weightedAvg - 86.6666666667) < 1e-9);
  assert.ok(Math.abs(d.gradeStatistics(courses).gpa - 3.6666666667) < 1e-9);
  assert.equal(d.gradeStatistics([make('零分', 2, 0)]).credits, 2);
  assert.equal(d.gradeScoreText(make('零分', 2, 0)), '0');
  assert.equal(d.gradeScoreText(make('小数', 2, 88.25)), '88.3');
  assert.equal(d.gradeScoreText(courses[2]), '暂无');
  for (const [raw, value] of [['优', 95], ['优秀', 95], ['良', 85], ['良好', 85], ['中', 75], ['中等', 75], ['及格', 65], ['合格', 65], ['不及格', 50], ['不合格', 50], ['其他', 0]]) assert.equal(d.gradeScoreValue(make(raw, 2, null, raw)), value);
  assert.deepEqual([90, 85, 82, 78, 75, 72, 68, 64, 60, 59].map(d.gpaOf), [4, 3.7, 3.3, 3, 2.7, 2.3, 2, 1.5, 1, 0]);
});

test('grade_report.dart / data_layer_test.dart: numeric success, nested/empty semesters and failed-term retention', () => {
  const previous = { name: '旧学期', termCode: 'old', current: false, courses: [] };
  const parsed = d.parseGradeReport({ semesters: [
    { code: 'new', current: true, response: { code: 0, datas: [{ courseName: '数学', score: 0, credit: 3 }, { courseName: '体育', score: '良', credit: '1' }, { courseName: '未出分', score: '', credit: 2 }] } },
    { code: 'empty', response: { success: true, data: { rows: [] } } }, { code: 'old', response: { code: '-1' } }, { code: '', response: {} },
  ] });
  const merged = d.mergeGradeReport(parsed, [previous, { ...previous, termCode: 'not-failed' }]);
  assert.equal(merged.semesters.length, 3);
  assert.deepEqual(merged.failedTerms, ['old']);
  assert.equal(merged.semesters[0].courses[0].score, 0);
  assert.equal(merged.semesters[0].courses[1].scoreRaw, '良');
  assert.equal(merged.semesters[0].courses[2].score, null);
  assert.equal(d.gradeStatistics(merged.semesters[0].courses).credits, 4);
  assert.throws(() => d.parseGradeReport({ semesters: [{ code: 'bad', response: {} }] }), /未读取到成绩/);
  assert.throws(() => d.parseGradeReport({ error: 'offline' }), /offline/);
  assert.throws(() => d.validateAcademic(null));
  assert.equal(d.parseGradeSemester({ code: '200', list: [] }, '1', 'one').courses.length, 0);
  assert.equal(d.parseGradeReport({ semesters: [previous], failedTerms: ['bad'] }).semesters[0].termCode, 'old');
});

test('learning.dart: Beijing date parsing is independent of device time zone', () => {
  const expected = '2026-11-10T15:59:59.000Z', ms = Date.parse(expected);
  for (const value of ['2026-11-10 23:59:59', ms, ms / 1000]) assert.equal(d.learningDate(value), expected);
  assert.equal(d.learningDate('2026/11/10', true), expected);
  assert.equal(d.learningDate('2026/9/8 9:30'), '2026-09-08T01:30:00.000Z');
  assert.equal(d.learningDate('2026年9月8日 9:30'), '2026-09-08T01:30:00.000Z');
  assert.equal(d.learningDate('2026-09-08T01:30:00Z'), '2026-09-08T01:30:00.000Z');
  assert.equal(d.learningDateText(expected), '2026-11-10 23:59');
  for (const value of [null, '', 'unknown', 0, -1, Infinity, 8640000000000001]) assert.equal(d.learningDate(value), null);
});

test('learning.dart / data_layer_test.dart: Chaoxing counts unique leaves and rejects missing/impossible counts', () => {
  const payload = nodes => ({ data: [{ course: { data: [{ id: '1', knowledge: { data: nodes } }] } }] });
  const leaf = { id: '2', parentnodeid: '1', finishcount: '3', unfinishcount: '2' };
  const progress = d.chaoxingProgress(payload([{ id: '1', finishcount: 30, jobcount: 50 }, leaf, leaf, { id: '3', parentnodeid: '1', jobFinishedCount: 1, jobcount: 5 }]), '1');
  assert.deepEqual(progress, { completed: 4, total: 10 });
  assert.equal(d.progressFraction(progress), 0.4);
  assert.deepEqual(d.chaoxingProgress(payload([]), '1'), { completed: 0, total: 0 });
  assert.equal(d.progressFraction({ completed: 0, total: 0 }), 0);
  for (const nodes of [[{ id: 2 }], [{ id: 2, finishcount: 4, jobcount: 3 }], [{ id: 2, unfinishcount: 4, jobcount: 3 }], [{ id: 2, jobcount: -1 }]]) assert.throws(() => d.chaoxingProgress(payload(nodes), '1'));
  assert.throws(() => d.chaoxingProgress({}, '1'));
});

test('learning.dart: CG requires all expected problems/tests and prioritizes failures', () => {
  const status = value => d.cgProblemStatus({ id: 'p', title: '题', url: '', statusText: value });
  assert.equal(status('共有测试数据：2 测试数据1 完全正确'), 'submitted');
  assert.equal(status('共有测试数据：2 测试数据1 完全正确 测试数据2 完全正确'), 'complete');
  assert.equal(status('未提交'), 'notSubmitted');
  for (const value of ['部分正确', '超时', '超限', '异常', '完全正确 但未通过', '错误', '失败']) assert.equal(status(value), 'needsWork');
  assert.equal(status('评测中'), 'submitted');
  const row = { id: '1', loaded: true, expectedCount: 2, problems: [{ id: 'p', statusText: '完全正确' }] };
  assert.equal(d.cgAssignmentProgress(d.parseCGAssignment(row)).isComplete, false);
  assert.equal(d.cgAssignmentProgress(d.parseCGAssignment({ ...row, expectedCount: 1 })).isComplete, true);
  assert.equal(d.cgAssignmentProgress(d.parseCGAssignment({ ...row, expectedCount: 1, loaded: false })).isComplete, false);
  assert.equal(d.cgAssignmentProgress(d.parseCGAssignment({ loaded: true, problems: [] })).isComplete, false);
  assert.equal(d.cgStatusLabel('submitted'), '评判待确认');
  assert.throws(() => d.parseCGReport({ assignments: [] }));
  assert.equal(d.parseCGReport({ assignments: [row], warnings: ['partial'] }).warnings[0], 'partial');
});

test('learning.dart / data_layer_test.dart: partial success clears empty courses, retains failures, deduplicates within course', () => {
  const previous = report({ courses: [course, otherCourse], assignments: [assignment('shared'), assignment('shared', otherCourse)] });
  const next = d.mergeLearningReport(report({ refreshedCourseKeys: [d.learningCourseKey(course)] }), previous);
  assert.equal(next.assignments.length, 1);
  assert.equal(next.assignments[0].courseKey, d.learningCourseKey(otherCourse));
  assert.equal(next.courses.length, 2);
  assert.equal(d.mergeLearningReport(report({ accountKey: 'two' }), previous).assignments.length, 0);
  assert.equal(d.mergeLearningReport(report({ accountKey: '' }), previous).courses.length, 1);
  const repeated = d.mergeLearningReport(report({ assignments: [assignment('same'), assignment('same'), assignment('same', otherCourse)] }), previous);
  assert.equal(repeated.assignments.filter(a => a.id === 'same').length, 2);
  assert.equal(previous.assignments.length, 2);
});

test('learning.dart: account fingerprints are SHA-256, domain scoped, deduplicated and never anonymous', async () => {
  const cookies = [{ name: 'NTESSTUDYSI', value: 'secret', domain: '.icourse163.org' }];
  const key = await d.learningAccountKey('mooc', cookies);
  assert.equal(key, createHash('sha256').update('NTESSTUDYSI=secret').digest('hex'));
  assert.equal(key, await d.learningAccountKey('mooc', [...cookies, ...cookies]));
  assert.notEqual(key, await d.learningAccountKey('mooc', [{ ...cookies[0], value: 'other' }]));
  await assert.rejects(d.learningAccountKey('mooc', [{ ...cookies[0], domain: 'evil.example' }]));
  await assert.rejects(d.learningAccountKey('chaoxing', []));
  assert.equal(d.platformAccepts('chaoxing', 'https://evilchaoxing.com/'), false);
  assert.equal(d.platformAccepts('mooc', 'javascript://www.icourse163.org'), false);
  assert.equal(d.platformAccepts('cg', 'https://webvpn.neu.edu.cn/wrapped'), false);
  assert.equal(d.platformAccepts('cg', 'wrapped', () => d.learningPlatforms.cg.entryUrl), true);
});

test('learning.dart: browser wire adaptation, overdue/search/course summary and Chaoxing deadlines', () => {
  const date = '2026-11-10T15:59:59.000Z';
  const parsed = d.parseLearningAssignment(assignment('a', course, { deadline: Date.parse(date) }), 'mooc');
  assert.equal(parsed.deadline, date);
  assert.equal(d.assignmentOverdue(parsed, Date.parse(date) + 1), true);
  assert.equal(d.assignmentOverdue({ ...parsed, completed: true }, Date.parse(date) + 1), false);
  assert.equal(d.parseLearningCourse({ ...course, termId: undefined, termID: '42', activeTermID: '43' }).activeTermId, '43');
  assert.throws(() => d.parseLearningAssignment({ id: 'x', url: 'https://evil.example' }, 'mooc'));
  const rows = [parsed, assignment('b', course, { completed: true })];
  assert.equal(d.filterLearningAssignments(rows, { query: '示例', status: 'pending' }).length, 1);
  assert.equal(d.filterLearningAssignments(rows, { status: 'overdue' }, Date.parse(date) + 1).length, 1);
  assert.deepEqual(d.learningCourseSummary(course, rows), { completed: 1, total: 2, deadline: date });
  assert.equal(d.chaoxingTaskDeadline('截止 2026/11/10 23:59:59'), date);
  assert.equal(d.chaoxingTaskDeadline('剩余 1天 2小时 3分钟', 0), '1970-01-02T02:03:00.000Z');
  assert.equal(d.chaoxingTaskDeadline('不限时'), null);
  assert.equal(d.chaoxingTaskCompleted('待互评'), false);
  assert.equal(d.chaoxingTaskCompleted('待批阅'), true);
  assert.equal(d.parseLearningReport(report({ assignments: [parsed] }), 'mooc').assignments.length, 1);
  assert.throws(() => d.parseLearningReport(report({ courses: [{ ...course, url: 'https://evil.example/learn' }] }), 'mooc'), /课程链接/);
});

test('learning_reader.dart: MOOC pagination retains 51 ordinary courses plus SPOC', () => {
  const page = (ids, type, total) => ({ result: { result: ids.map(id => ({ id, name: `课程 ${id}`, mode: type === 2 ? 20 : 0, schoolPanel: { shortName: 'NEU' }, termPanel: { id: id + 100 } })), pagination: { totleCount: total } } });
  const one = d.decodeMoocCoursePage(page(Array.from({ length: 50 }, (_, i) => i + 1), 1, 51), 1, 1);
  const two = d.decodeMoocCoursePage(page([51], 1, 51), 2, 1);
  const spoc = d.decodeMoocCoursePage(JSON.stringify(page([52], 2, 1)), 1, 2);
  assert.equal(one.hasMore, true);
  assert.equal(two.hasMore, false);
  assert.equal(one.courses.length + two.courses.length + spoc.courses.length, 52);
  assert.match(spoc.courses[0].url, /\/spoc\/learn\/NEU-52\?tid=152$/);
  assert.throws(() => d.decodeMoocCoursePage({}, 1, 1));
  assert.throws(() => d.decodeMoocCoursePage({ result: { result: [{ id: 1 }] } }, 1, 1));
});

const bridgeHelpers = source('assets/bridges/mooc_parser.js');
const bridgeTasks = new Function('data', 'course', `${bridgeHelpers}\nreturn extractHomeworkFromTermDto(data, course);`);
const bridgeMeta = { courseId: course.id, termId: course.termId, courseName: course.title, pageUrl: course.url };
const deadline = Date.UTC(2026, 10, 10, 15, 59);
const taskPayload = { id: 99, name: '软件测试课程', endTime: deadline, chapters: [{ id: 1, name: '测试与作业', endTime: deadline, lessons: [
  { id: 2, name: '单元测验课程', contentType: 2, units: [
    { id: 3, name: '视频课程测试', contentType: 1 }, { id: 4, name: '本周测验', contentType: 2, test: { deadline, usedTryCount: 1 } },
    { id: 5, name: '简答任务', contentType: 3, test: { userSubmitStatus: 1 } }, { id: 6, name: '期末考试', contentType: 6, test: { deadline } },
    { id: 7, name: '测试讨论', contentType: 4 }], }], homeworks: [{ id: 8, name: '补充练习', deadline }] }] };

test('mooc_parser.js: typed extractor matches original bridge for task/container and submission semantics', () => {
  const selected = row => ({ uid: row.uid, title: row.title, type: row.type, checkedOff: row.checkedOff, score: row.score, totalScore: row.totalScore, deadline: row.deadline === null ? null : new Date(row.deadline).toISOString(), hwPhase: row.hwPhase });
  const fixtures = [taskPayload, { chapters: [
    { id: 1, lessons: [], homeworks: [{ id: 11, name: '本周作业', contentType: 3, test: { deadline, usedTryCount: 1 } }] },
    { id: 2, lessons: [], homeworks: [{ id: 12, name: '本周作业', contentType: 3, deadline }] },
  ] }, { chapters: [], exams: [{ id: 99, name: '期末考试', taskType: 'exam', parts: [{ endTime: deadline, usedTryCount: 1 }] }] }];
  for (const status of [{ userSubmitStatus: 1 }, { userSubmitStatus: '1' }, { userScore: 0 }, { usedTryCount: 1 }, { userSubmitStatus: 0, usedTryCount: 0, userScore: -1 }, { score: 0, totalScore: 10 }]) {
    fixtures.push({ chapters: [{ id: 1, lessons: [], homeworks: [{ id: 5, name: '简答作业', contentType: 3, test: { deadline, ...status } }] }] });
  }
  for (const fixture of fixtures) assert.deepEqual(d.extractMoocTasks(fixture, course).map(selected), bridgeTasks(fixture, bridgeMeta).map(selected));
});

test('mooc_course.js: Next Flight metadata cannot erase authenticated submission, quiz/homework only', () => {
  const metadata = { chapters: [{ id: 1, lessons: [], homeworks: [{ id: 5, name: '简答作业', contentType: 3, test: { deadline } }] }] };
  const personal = structuredClone(metadata); personal.chapters[0].homeworks[0].test.userSubmitStatus = 1;
  const flight = `self.__next_f.push([1,${JSON.stringify('1:["$","div",null,{"outline":' + JSON.stringify(metadata) + '}]\n')}])`;
  assert.equal(d.extractLearnOutlines(flight).length, 1);
  assert.equal(d.extractLearnOutlines(flight)[0].chapters.length, 1);
  const result = d.parseMoocCourse(course, flight, [{ raw: JSON.stringify(personal), termId: '42' }]);
  assert.equal(result.recognized, true);
  assert.equal(result.assignments.length, 1);
  assert.equal(result.assignments[0].completed, true);
  assert.equal(d.parseMoocCourse(course, '', [{ raw: taskPayload, termId: '42' }]).assignments.length, 3);
  assert.equal(d.parseMoocCourse({ ...course, url: course.url.replace('/learn/', '/spoc/learn/') }, 'termDto = {id: 99}', []).activeTermId, '99');
  assert.equal(d.parseMoocCourse(course, '', []).recognized, false);
  assert.equal(d.coerceMoocJson('prefix {"chapters":[]}').chapters.length, 0);
});

test('mooc_parser.js: peer review uses review deadline while preserving submission and zero personal score', () => {
  const payload = { chapters: [{ id: 1, lessons: [], homeworks: [{ id: 3, name: '互评作业', contentType: 3, deadline,
    enableEvaluation: true, evaluateStart: 100, evaluateEnd: 10000, userScore: 0 }] }] };
  const [item] = d.extractMoocTasks(payload, course, 5000);
  assert.equal(item.hwPhase, 'peerreview');
  assert.equal(item.deadline, new Date(10000).toISOString());
  assert.equal(item.checkedOff, true);
  assert.equal(d.extractMoocTasks(payload, course, 50)[0].hwPhase, 'submit');
  assert.equal(d.extractMoocTasks(payload, course, 20000)[0].hwPhase, 'results');
});

test('card.js / card.dart: strict money does not treat masks or malformed amounts as zero', () => {
  for (const [input, value] of [['￥1,234.56元', 1234.56], ['-10.20', -10.2], ['+0', 0], [0, 0]]) assert.equal(d.parseMoney(input), value);
  for (const input of ['***', '', '12,34', '1.234', '1e3', '余额10', null, Infinity]) assert.equal(d.parseMoney(input), null);
  assert.equal(d.parseCardBalance({ balance: 0 }).balance, 0);
  assert.throws(() => d.parseCardBalance({ balance: '0' }));
  const recharge = d.normalizeCardTransaction({ timeText: '2026-11-01 12:00', subject: '充值', amount: '-20.00' });
  assert.equal(recharge.amount, 20);
  assert.equal(d.normalizeCardTransaction({ timeText: '', subject: '消费', amount: 5 }).amount, -5);
  assert.equal(d.normalizeCardTransaction({ timeText: '', subject: '物联网采集', amount: 5 }), null);
});

test('card.dart / app_state.dart: failed sections retain zero wallet/month, empty success clears rows, account switch clears', () => {
  const initial = d.mergeCardReport(d.parseCardReport({ balance: { balance: 0 }, month: '2026-11', bills: [] }), 'one');
  assert.equal(initial.balance.balance, 0);
  assert.equal(initial.months['2026-11'].bills.length, 0);
  assert.throws(() => d.parseCardReport({ balance: null, month: '2026-11', bills: null, warnings: ['HTTP 403'] }), /HTTP 403/);
  const refreshed = d.mergeCardReport(d.parseCardReport({ balance: null, month: '2026-12', bills: [], truncated: true, warnings: ['余额未读取'] }), 'one', initial);
  assert.equal(refreshed.balance.balance, 0);
  assert.equal(Object.keys(refreshed.months).length, 2);
  assert.equal(refreshed.months['2026-12'].truncated, true);
  const switched = d.mergeCardReport(d.parseCardReport({ balance: { balance: 5 }, bills: null }), 'two', refreshed);
  assert.deepEqual(switched.months, {});
  assert.equal(switched.balance.balance, 5);
  assert.throws(() => d.mergeCardReport(d.parseCardReport({ balance: { balance: 5 } }), '', initial));
});

test('card.js: month navigation, leap month, ten-page cap, repeated-page rejection and cent totals', () => {
  assert.equal(d.shiftCardMonth('2026-01', -1), '2025-12');
  assert.equal(d.shiftCardMonth('2026-12', 1), '2027-01');
  assert.equal(d.cardMonthRange('2028-02').end, '2028-02-29');
  assert.equal(d.cardMonthRange('2026-02').end, '2026-02-28');
  assert.throws(() => d.shiftCardMonth('2026-13', 1));
  const pages = Array.from({ length: 11 }, (_, i) => [d.parseCardBill({ timeText: `2026-11-${String(i + 1).padStart(2, '0')} 12:00`, subject: '消费', amount: -0.1 })]);
  const month = d.collectCardPages('2026-11', pages, 11);
  assert.equal(month.bills.length, 10);
  assert.equal(month.truncated, true);
  assert.deepEqual(d.cardMonthTotals(month), { income: 0, expense: 1, net: -1 });
  assert.throws(() => d.collectCardPages('2026-11', [pages[0], pages[0]], 2), /翻页未推进/);
});

/** Constrained Dart-constant reader verifies every snapshot field, not just row counts. */
function dartConstant(input) {
  const tokens = input.match(/'(?:[^'\\]|\\.)*'|\/\/[^\n]*|\d+(?:\.\d+)?|[A-Za-z_]\w*|[^\s]/g).filter(token => !token.startsWith('//'));
  let i = 0;
  const defaults = {
    CourseSlot: { teacher: '', kind: 'course', weekStart: 1, weekEnd: 99 }, PlannerEvent: { room: '', note: '', kind: 'custom', deletable: true },
    NewsItem: { url: '', picUrl: '' }, PortalApp: { appId: '', mobileUrl: '', iconUrl: '', desc: '', category: '', visits: 0 }, TodoItem: { url: '' },
    DataCard: { unit: '' }, ServiceEntry: { desc: '', url: '' }, GradeCourse: { score: null, scoreRaw: '' }, GradeSemester: { termCode: '', current: false },
  };
  const positional = { DataCard: ['name', 'value'], ServiceEntry: ['name'], ServiceSection: ['name', 'entries'], GradeSemester: ['name'] };
  function atom() {
    const token = tokens[i++];
    if (token === 'const') return atom();
    if (token === '[') {
      const out = [];
      while (tokens[i] !== ']') { out.push(expression()); if (tokens[i] === ',') i++; }
      i++; return out;
    }
    if (token.startsWith("'")) return token.slice(1, -1).replace(/\\'/g, "'");
    if (token === 'true' || token === 'false') return token === 'true';
    if (/^\d/.test(token)) return Number(token);
    assert.equal(tokens[i++], '(');
    const out = { ...defaults[token] }, args = [];
    while (tokens[i] !== ')') {
      if (tokens[i + 1] === ':') { const key = tokens[i]; i += 2; out[key] = expression(); }
      else args.push(expression());
      if (tokens[i] === ',') i++;
    }
    i++;
    (positional[token] ?? []).forEach((key, index) => { out[key] = args[index]; });
    return out;
  }
  function expression() {
    let value = atom();
    while (tokens[i] === '*' || tokens[i] === '+') { const op = tokens[i++], right = atom(); value = op === '*' ? value * right : value + right; }
    return value;
  }
  return expression();
}

test('demo_data.dart: complete snapshot equals every Flutter constant, including all 39 apps and 22 local entries', () => {
  const dart = source('lib/core/demo_data.dart');
  for (const name of ['demoSchedule', 'demoExams', 'demoNews', 'demoApps', 'demoTodos', 'demoHotSearches', 'demoDataCards', 'demoServices', 'demoSemesters']) {
    const match = new RegExp(`${name}\\s*=\\s*<[^>]+>\\[`).exec(dart);
    assert.ok(match, name);
    const start = match.index + match[0].length - 1, end = dart.indexOf(';', start);
    assert.deepEqual(demo[name], dartConstant(dart.slice(start, end)), name);
  }
  assert.equal(demo.demoApps.length, 39);
  assert.equal(demo.demoServices.flatMap(section => section.entries).length, 22);
  const userSource = source('lib/core/models.dart');
  const start = userSource.indexOf('PortalUser(', userSource.indexOf('static const demo ='));
  assert.deepEqual(demo.demoUser, dartConstant(userSource.slice(start, userSource.indexOf(';', start))));
});

test('demo: clearly labelled, immutable baseline and isolated fresh snapshots; no fake card/learning data', () => {
  const one = demo.createDemoSnapshot(), two = demo.createDemoSnapshot();
  assert.equal(one.mode, 'demo');
  assert.equal(one.accountKey, 'demo');
  one.user.name = 'changed'; one.apps[0].name = 'changed'; one.services[0].entries.length = 0;
  assert.equal(two.user.name, '东大学子');
  assert.equal(two.apps[0].name, '教务系统（新）');
  assert.equal(two.services[0].entries.length, 4);
  assert.equal(Object.isFrozen(demo.demoApps[0]), true);
  assert.throws(() => { demo.demoApps.push(one.apps[0]); }, TypeError);
  assert.equal('cardBalance' in one, false);
  assert.equal('learningReports' in one, false);
});
