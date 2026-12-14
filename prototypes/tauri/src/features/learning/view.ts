import { campusIcon } from '../../ui/campus-icon.ts';
import type { LearningSource } from '../../platform/native.ts';
import { el, button, sectionTitle, emptyState, loadingState } from '../../ui/elements.ts';
import { learningCourseKey, learningCourseSummary, cgAssignmentProgress, cgProblemStatus, cgStatusLabel } from '../../domain/index.ts';
import type { LearningReport, LearningPlatform } from '../../domain/learning.ts';
import { type AppState, resource } from '../../state/model.ts';

interface Ports {
  liveReady: () => boolean;
  state: Readonly<Pick<AppState, 'learningPlatform' | 'cg' | 'learningReports' | 'learningFilter' | 'learningQuery' | 'mode'>>;
}

export function createLearningView({ liveReady, state }: Ports) {
  function renderLearning(): HTMLElement {
    const page = el('div', 'page learning-page');
    page.append(el('h1', 'mobile-heading', '学习任务'));
    const guard = el('details', 'learning-privacy');
    guard.append(el('summary', '', '各平台需单独登录，点同步后才读取任务'),
      el('p', '', '本机只读取课程清单、作业标题、进度和截止时间，不执行页面脚本，也不上传原始 Cookie。'));
    const providers: { id: LearningPlatform; label: string; icon: 'code' | 'book' | 'course'; subtitle: string; source: LearningSource }[] = [
      { id: 'cg', label: 'CG 实验平台', icon: 'code', subtitle: '实验作业与提交状态', source: 'cg' },
      { id: 'mooc', label: '中国大学 MOOC', icon: 'book', subtitle: '课程与作业截止时间', source: 'mooc' },
      { id: 'chaoxing', label: '学习通', icon: 'course', subtitle: '课程任务点与截止时间', source: 'chaoxing' },
    ];
    const tabs = el('div', 'category-chips learning-platform-tabs');
    for (const provider of providers) {
      const tab = button(provider.label, `learning-platform:${provider.id}`, `chip${state.learningPlatform === provider.id ? ' selected' : ''}`);
      tab.setAttribute('aria-pressed', String(state.learningPlatform === provider.id)); tabs.append(tab);
    }
    page.append(tabs);
    const active = providers.find(provider => provider.id === state.learningPlatform)!;
    const cards = el('div', 'platform-grid');
    for (const provider of providers) {
      const external = el('section', `card platform-card${state.learningPlatform === provider.id ? ' active' : ''}`);
      const providerLoading = provider.id === 'cg' ? state.cg.status === 'loading' : state.learningReports[provider.id]?.status === 'loading';
      const mark = el('span', 'platform-mark');
      mark.append(campusIcon(provider.icon));
      const copy = el('div', 'platform-copy');
      copy.append(el('h2', '', provider.label), el('p', '', provider.subtitle));
      external.append(mark, copy,
        button('打开官方平台', `learning-open:${provider.id}`, 'button quiet'),
        button(providerLoading ? '读取中…' : '同步任务', `learning-sync:${provider.source}`, 'button primary'));
      cards.append(external);
    }
    page.append(cards, guard);
    const filters = el('div', 'learning-filters');
    const filterLabels: [typeof state.learningFilter, string][] = [['pending', '待完成'], ['overdue', '已过期'], ['completed', '已完成'], ['all', '全部']];
    for (const [value, label] of filterLabels) { const chip = button(label, `learning-filter:${value}`, `chip${state.learningFilter === value ? ' selected' : ''}`); chip.setAttribute('aria-pressed', String(state.learningFilter === value)); filters.append(chip); }
    const search = el('label', 'directory-search learning-search'); search.append(campusIcon('search')); const input = el('input'); input.type = 'search'; input.value = state.learningQuery; input.placeholder = '搜索课程或作业'; input.setAttribute('aria-label', '搜索课程或作业'); input.dataset.learningSearch = 'true'; search.append(input); filters.append(search); page.append(filters);
    const summary = el('section', 'card learning-results'); summary.append(sectionTitle('任务清单', `ASSIGNMENTS · ${active.label}`));
    if (state.mode === 'live' && !liveReady()) summary.append(emptyState('连接校园账户后开始', '连接后，请在所选平台完成登录，再同步任务。', 'go:settings'));
    else if (state.mode === 'demo') summary.append(emptyState('此示例没有课程任务', '切换到个人账户，登录平台并同步后可查看任务。'));
    else if (state.learningPlatform === 'cg') {
      if (state.cg.status === 'error') summary.append(el('div', 'inline-error', `CG 数据未更新：${state.cg.error}`));
      const report = state.cg.data;
      if (state.cg.status === 'loading') summary.append(loadingState('正在读取 CG 作业与题目…'));
      if (!report?.assignments.length && state.cg.status !== 'loading') summary.append(emptyState('尚无已读取的 CG 作业', '打开 CG 平台完成官方登录后，再主动同步。'));
      if (report?.assignments.length) {
        if (report.warnings.length) for (const warning of report.warnings) summary.append(el('p', 'inline-error', warning));
        const list = el('div', 'assignment-list');
        for (const assignment of report.assignments) {
          const progress = cgAssignmentProgress(assignment), status = progress.isComplete ? 'completed' : assignment.deadline && Date.parse(assignment.deadline) < Date.now() ? 'overdue' : 'pending';
          const row = el('details', 'assignment-row'); row.dataset.learningTask = 'true'; row.dataset.learningStatus = status; row.dataset.learningSearch = assignment.title.toLocaleLowerCase(); row.hidden = !learningTaskMatches(status, row.dataset.learningSearch); const summaryRow = el('summary'); summaryRow.append(el('span', `assignment-state ${progress.isComplete ? 'done' : ''}`, cgStatusLabel(progress.isComplete ? 'complete' : assignment.loaded ? 'submitted' : 'notSubmitted')), el('strong', '', assignment.title), el('small', '', `${progress.completed}/${progress.total} 题完成${assignment.late ? ' · 补交' : ''}${assignment.history ? ' · 历史作业' : ''}`)); row.append(summaryRow);
          for (const problem of assignment.problems) { const problemRow = el('div', 'learning-problem'); problemRow.append(el('span', '', `${problem.id}. ${problem.title}`), el('small', '', `${cgStatusLabel(cgProblemStatus(problem))} · ${problem.statusText}`)); if (problem.url) problemRow.append(button('打开', `learning-problem:${problem.url}`, 'text-link')); row.append(problemRow); }
          list.append(row);
        }
        const noResults = emptyState('当前筛选下没有作业', '切换状态或缩短搜索关键词。'); noResults.dataset.learningEmpty = 'true'; noResults.hidden = true; list.append(noResults); summary.append(list);
      }
    } else {
    const reportState = state.learningReports[state.learningPlatform] ?? resource<LearningReport>();
    const report = reportState.data;
    if (reportState.status === 'error') summary.append(el('div', 'inline-error', `学习数据未更新：${reportState.error}`));
    if (reportState.status === 'loading') summary.append(loadingState('正在整理已连接平台的数据…'));
    if (!report && reportState.status !== 'loading') summary.append(emptyState('尚无已读取的任务', '选择上方平台并主动同步。'));
    if (report) {
        const grouped = new Map<string, typeof report.assignments>();
        for (const task of report.assignments) { const tasks = grouped.get(task.courseKey) ?? []; tasks.push(task); grouped.set(task.courseKey, tasks); }
        if (report.warnings.length) for (const warning of report.warnings) summary.append(el('p', 'inline-error', warning));
        const list = el('div', 'assignment-list');
        for (const course of report.courses) {
          const courseRows = grouped.get(learningCourseKey(course)) ?? []; const progress = course.progress ?? learningCourseSummary(course, courseRows); const stale = !report.refreshedCourseKeys.includes(learningCourseKey(course));
          const card = el('article', 'course-task-group'); card.dataset.learningGroup = 'true'; card.dataset.learningProgress = String(!!course.progress || !!course.deadline || !!course.progressWarning); card.dataset.learningSearch = course.title.toLocaleLowerCase(); const head = el('div', 'course-task-heading'); head.append(el('strong', '', course.title), el('small', '', `${progress.completed}/${progress.total} 项完成${course.deadline ? ` · 课程截止 ${course.deadline.slice(0, 10)}` : ''}${stale ? ' · 本次未重新读取' : ''}`)); if (course.url) head.append(button('打开课程', `learning-course:${course.url}`, 'text-link')); card.append(head); if (course.progressWarning) card.append(el('p', 'inline-error', course.progressWarning));
          for (const task of courseRows) { const row = el('div', 'assignment-row'); row.dataset.learningTask = 'true'; row.dataset.learningStatus = task.completed ? 'completed' : assignmentOverdueLabel(task) === '已过期' ? 'overdue' : 'pending'; row.dataset.learningSearch = `${course.title} ${task.title}`.toLocaleLowerCase(); row.hidden = !learningTaskMatches(row.dataset.learningStatus, row.dataset.learningSearch); row.append(el('span', `assignment-state ${task.completed ? 'done' : ''}`, task.completed ? '已完成' : assignmentOverdueLabel(task)), el('strong', '', task.title), el('small', '', [task.kind, task.deadlineText || task.statusText, task.scoreText ? `得分 ${task.scoreText}` : ''].filter(Boolean).join(' · '))); if (task.url) row.append(button('打开', `learning-problem:${task.url}`, 'text-link')); card.append(row); }
          list.append(card);
        }
        const noResults = emptyState('当前筛选下没有任务', '切换状态或缩短搜索关键词。'); noResults.dataset.learningEmpty = 'true'; noResults.hidden = true; list.append(noResults); summary.append(list);
      }
    }
    page.append(summary); return page;
  }
  function learningTaskMatches(status: string | undefined, search: string | undefined): boolean {
    return (state.learningFilter === 'all' || state.learningFilter === status || (state.learningFilter === 'pending' && status === 'overdue')) && learningQueryMatches(search);
  }
  function learningQueryMatches(search: string | undefined): boolean {
    const query = state.learningQuery.trim().toLocaleLowerCase();
    return !query || (search ?? '').includes(query);
  }
  function refreshLearningResults(): void {
    const results = document.querySelector<HTMLElement>('.learning-results');
    if (!results) return;
    for (const row of results.querySelectorAll<HTMLElement>('[data-learning-task="true"]')) row.hidden = !learningTaskMatches(row.dataset.learningStatus, row.dataset.learningSearch);
    for (const group of results.querySelectorAll<HTMLElement>('[data-learning-group="true"]')) {
      const matchingProgress = group.dataset.learningProgress === 'true' && learningQueryMatches(group.dataset.learningSearch);
      group.hidden = !group.querySelector('[data-learning-task="true"]:not([hidden])') && !matchingProgress;
    }
    const hasVisibleTask = !!results.querySelector('[data-learning-task="true"]:not([hidden])');
    const hasVisibleProgress = !!results.querySelector('[data-learning-group="true"][data-learning-progress="true"]:not([hidden])');
    for (const empty of results.querySelectorAll<HTMLElement>('[data-learning-empty="true"]')) empty.hidden = hasVisibleTask || hasVisibleProgress;
  }
  function assignmentOverdueLabel(task: { completed: boolean; deadline: string | null }): string { return !task.completed && task.deadline && Date.parse(task.deadline) < Date.now() ? '已过期' : '待处理'; }
  return { renderLearning, refreshLearningResults };
}
