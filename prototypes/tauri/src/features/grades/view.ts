import { el, button, heading, emptyState, loadingState, metric } from '../../ui/elements.ts';
import { demoSemesters } from '../../demo/index.ts';
import { gradeStatistics, gradeScoreText } from '../../domain/index.ts';
import type { GradeSemester } from '../../domain/grades.ts';
import type { AppState } from '../../state/model.ts';

interface Ports {
  liveReady: () => boolean;
  state: Readonly<Pick<AppState, 'mode' | 'grades'>>;
  withSource: (label: string) => HTMLElement;
}

export function createGradesView({ liveReady, state, withSource }: Ports) {
  function gradeData(): GradeSemester[] { return state.mode === 'demo' ? demoSemesters : state.grades.data?.semesters ?? []; }
  function renderGrades(): HTMLElement {
    const page = el('div', 'page'); page.append(heading('ACADEMIC RECORD', '成绩记录', '成绩从教务门户读取。未授权、缺失与零分会分别呈现。'));
    const action = el('div', 'page-actions'); action.append(withSource('教务门户'), button(state.grades.status === 'loading' ? '读取中…' : '同步成绩', 'load-grades', 'button primary'), button('打开教务网页', 'grades-open', 'button quiet'), button('从网页同步', 'grades-browser-sync', 'button quiet')); page.append(action);
    if (state.grades.status === 'error' && state.mode === 'live') page.append(el('div', 'inline-error', `成绩读取失败：${state.grades.error}`));
    if (state.mode === 'live' && !liveReady() && !state.grades.data) { page.append(emptyState('成绩暂不可用', '登录并连接教务门户后读取；不会展示演示分数。', 'go:settings')); return page; }
    if (state.grades.status === 'loading' && state.mode === 'live') page.append(loadingState('正在安全读取成绩…'));
    if (state.mode === 'live' && state.grades.data?.failedTerms.length) {
      const failed = state.grades.data.failedTerms.map(code => state.grades.data?.semesters.find(term => term.termCode === code)?.name || code);
      page.append(el('p', 'inline-error', `以下学期本次未读取，已有成绩保留：${failed.join('、')}`));
    }
    const semesters = gradeData(); if (!semesters.length) { page.append(emptyState('暂时没有成绩记录', state.mode === 'demo' ? '示例成绩文件为空。' : '门户没有返回已发布成绩。')); return page; }
    for (const semester of semesters) {
      const stats = gradeStatistics(semester.courses); const card = el('section', 'card semester-card'); const head = el('div', 'semester-heading'); head.append(el('div', '', ''), withSource(semester.current ? '当前学期' : '已发布成绩'));
      const copy = el('div'); copy.append(el('span', 'eyebrow', semester.current ? 'CURRENT SEMESTER' : 'SEMESTER'), el('h2', '', semester.name), el('p', '', `${semester.courses.length} 门课程 · 已计入 ${stats.credits} 学分`)); head.replaceChildren(copy, withSource('学期数据')); card.append(head);
      const metrics = el('div', 'grade-metrics'); metrics.append(metric('加权平均分', stats.credits ? stats.weightedAvg.toFixed(1) : '—', '分'), metric('加权 GPA', stats.credits ? stats.gpa.toFixed(2) : '—', '/ 4.0'), metric('已计分学分', stats.credits.toFixed(1), '学分')); card.append(metrics);
      const table = el('div', 'grade-table'); table.setAttribute('role', 'table'); table.setAttribute('aria-label', `${semester.name}成绩`);
      const header = el('div', 'grade-row grade-header'); header.setAttribute('role', 'row'); for (const label of ['课程名称', '课程类别', '学分', '成绩']) { const cell = el('span', '', label); cell.setAttribute('role', 'columnheader'); header.append(cell); } table.append(header);
      for (const course of semester.courses) { const row = el('div', 'grade-row'); row.setAttribute('role', 'row'); for (const [i, value] of [course.name, course.category || '—', course.credit.toFixed(1), gradeScoreText(course)].entries()) { const cell = el('span', i === 3 ? `score ${course.score === null && !course.scoreRaw ? 'pending' : ''}` : '', value); cell.setAttribute('role', 'cell'); row.append(cell); } table.append(row); }
      card.append(table); page.append(card);
    } return page;
  }
  return { renderGrades };
}
