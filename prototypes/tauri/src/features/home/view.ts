import { el, button, sectionTitle, emptyState, loadingState } from '../../ui/elements.ts';
import { campusIcon } from '../../ui/campus-icon.ts';
import { demoDataCards, demoNews, demoTodos, anchorWeekStart } from '../../demo/index.ts';
import { addDays, hm, isoDate, weekDates, weekNumberOf, userDisplayName, userDetails, type CourseOccurrence, type PortalUser, type NewsItem, type TodoItem, type DataCard } from '../../domain/index.ts';
import type { AppState } from '../../state/model.ts';
import { fmtDate } from '../../shared/format.ts';

interface Ports {
  dashboardFieldIsStale: (field: string) => boolean;
  featuredServices: () => HTMLElement;
  listData: <T>(live: unknown, demo: readonly T[]) => T[];
  liveReady: () => boolean;
  localAgenda: (date: string, liveWeek: readonly CourseOccurrence[] | null) => CourseOccurrence[];
  profile: () => PortalUser | null;
  renderCatalogSection: () => HTMLElement;
  state: Readonly<Pick<AppState, 'loadingLocal' | 'local' | 'dashboard' | 'mode' | 'pending' | 'todayWeek'>>;
  withSource: (label: string) => HTMLElement;
}

export function createHomeView(
  { dashboardFieldIsStale, featuredServices, listData, liveReady, localAgenda, profile, renderCatalogSection, state, withSource }: Ports,
) {
  function renderProfileCard(): HTMLElement {
    const card = el('section', 'profile-panel card'); const who = profile(); const row = el('div', 'profile-row'); const avatar = el('span', 'profile-avatar', who?.name?.slice(0, 1) || '东'); avatar.setAttribute('aria-hidden', 'true');
    const intro = el('div'); intro.append(el('span', 'eyebrow', who ? 'CAMPUS IDENTITY' : 'WELCOME TO NEU'), el('h2', '', who ? userDisplayName(who) : state.loadingLocal ? '正在读取本机会话…' : '欢迎来到东大'), el('p', 'profile-subtitle', who ? userDetails(who) || '校园身份信息' : state.local?.hasSession ? '认证资料尚未同步' : '连接学校账户，查看个人校园数据'));
    if (dashboardFieldIsStale('profile')) card.append(el('p', 'safe-note', '当前显示的是上次成功读取的身份资料。'));
    row.append(avatar, intro); card.append(row, withSource('本机身份资料'));
    if (state.dashboard.status === 'error' && state.mode === 'live') card.append(el('p', 'inline-error', `门户数据暂不可用：${state.dashboard.error}`));
    const actions = el('div', 'profile-actions'); actions.append(button(state.local?.hasSession ? '刷新校园数据' : '学校统一认证', state.local?.hasSession ? 'refresh' : 'cas', 'button primary'));
    if (state.local?.hasSession) actions.append(button('退出此设备会话', 'clear-session', 'button quiet')); else actions.append(el('span', 'safe-note', '认证在独立的学校官方页面完成。'));
    for (const action of actions.querySelectorAll('button')) (action as HTMLButtonElement).disabled = state.pending;
    card.append(actions); return card;
  }
  function renderDataCards(): HTMLElement {
    const panel = el('section', 'data-cards card');
    panel.append(sectionTitle('校园数据', 'CAMPUS SNAPSHOT'));
    if (dashboardFieldIsStale('dataCards')) panel.append(el('p', 'safe-note', '当前显示的是上次成功读取的校园数据。'));
    if (state.mode === 'live' && !liveReady() && !state.dashboard.data) {
      panel.append(emptyState('连接账户后查看', '校园数据卡只显示门户返回的真实摘要。'));
      return panel;
    }
    if (state.mode === 'live' && state.dashboard.status === 'loading' && !state.dashboard.data) {
      panel.append(loadingState('正在读取校园摘要…'));
      return panel;
    }
    const cards = listData<DataCard>(state.dashboard.data?.dataCards, demoDataCards);
    if (!cards.length) {
      panel.append(emptyState('暂时没有数据卡', state.mode === 'demo' ? '示例快照未提供校园统计。' : '门户没有返回可展示的统计数据。'));
      return panel;
    }
    const glyphs = ['◎', '▣', '◈', '⌁'];
    const tones = ['blue', 'green', 'amber', 'violet'];
    const list = el('div', 'data-card-list'); list.setAttribute('role', 'list');
    for (const [index, item] of cards.entries()) {
      const card = el('article', `data-card ${tones[index % tones.length]}`); card.setAttribute('role', 'listitem');
      card.append(el('span', 'data-card-glyph', glyphs[index % glyphs.length]), el('strong', '', item.value || '—'), el('span', '', `${item.name}${item.unit ? ` · ${item.unit}` : ''}`));
      list.append(card);
    }
    panel.append(list, withSource(state.mode === 'demo' ? '演示快照' : '校园门户摘要'));
    return panel;
  }
  function timelineFor(date: string): CourseOccurrence[] {
    return localAgenda(date, state.todayWeek.data);
  }
  function timelineCard(): HTMLElement {
    const date = state.mode === 'demo' ? addDays(anchorWeekStart, 1) : isoDate(new Date());
    const card = el('section', 'card timeline-panel');
    const head = el('div', 'card-heading'), title = el('h2', '', '我的日程');
    title.prepend(campusIcon('calendar'));
    head.append(title, button('更多 ›', 'go:schedule', 'text-link'));

    const sheet = el('div', 'campus-week');
    sheet.append(el('strong', '', fmtDate(date, { year: 'numeric', month: 'long' })));
    const strip = el('div', 'campus-week-dates'), week = el('div');
    week.append(el('small', '', '教学周'), el('span', '', '第' + weekNumberOf(date) + '周'));
    strip.append(week);
    for (const [index, day] of weekDates(date).entries()) {
      const col = el('div');
      const time = el('time', '', String(Number(day.slice(-2))));
      time.dateTime = day;
      if (day === date) time.setAttribute('aria-current', 'date');
      col.append(el('small', '', '周' + '日一二三四五六'[index]), time);
      strip.append(col);
    }
    sheet.append(strip);
    const agenda = timelineFor(date), meta = el('div', 'agenda-source');
    // A list that has not been fetched must not be labelled as an empty day.
    meta.append(el('strong', '', agenda.length ? `当日共 ${agenda.length} 项安排` : '当日日程'), withSource(state.mode === 'demo' ? 'fixture' : '门户课表'));
    card.append(head, sheet, meta);
    if (state.mode === 'live' && state.todayWeek.status === 'error' && state.todayWeek.data) card.append(el('p', 'safe-note', '当前显示的是上次成功读取的课表。'));
    if (state.mode === 'live' && !liveReady() && !agenda.length) { card.append(emptyState('登录后查看个人课表', '此处不会用示例课程代替你的课表。', 'go:settings')); return card; }
    if (state.mode === 'live' && state.todayWeek.status === 'loading' && !agenda.length) { card.append(loadingState('正在读取本周课表…')); return card; }
    if (!agenda.length) { card.append(emptyState('今天没有已同步的安排', state.mode === 'demo' ? '此示例日期没有排课。' : '课表为空或尚未同步。', state.mode === 'live' ? 'load-week' : 'go:schedule')); return card; }
    const list = el('ol', 'timeline-list'); list.setAttribute('aria-label', `${fmtDate(date)}的课程安排`);
    for (const row of agenda.slice(0, 5)) {
      const item = el('li', `timeline-item ${row.slot.kind}`); const time = el('time', 'timeline-time', hm(row.slot.startMinutes)); time.dateTime = `${row.date}T${hm(row.slot.startMinutes)}:00`;
      const details = el('div', 'timeline-copy');
      details.append(el('strong', '', row.slot.name), el('span', '', row.slot.room || ''));
      time.append(el('small', '', hm(row.slot.endMinutes)));
      item.append(time, el('span', 'timeline-marker'), details); list.append(item);
    }
    card.append(list); if (agenda.length > 5) card.append(el('p', 'muted small', `还有 ${agenda.length - 5} 项安排`)); return card;
  }
  function newsPanel(): HTMLElement {
    const panel = el('section', 'card news-panel'); panel.append(sectionTitle('校园快讯', 'CAMPUS JOURNAL', { label: '更多服务 →', page: 'services' }));
    if (dashboardFieldIsStale('news')) panel.append(el('p', 'safe-note', '当前显示的是上次成功读取的校园快讯。'));
    if (state.mode === 'live' && !liveReady() && !state.dashboard.data) { panel.append(emptyState('连接账户后查看', '门户快讯与个性化门户数据分开显示。')); return panel; }
    if (state.dashboard.status === 'loading') { panel.append(loadingState('正在读取门户摘要…')); return panel; }
    if (state.dashboard.status === 'error' && state.mode === 'live') { panel.append(emptyState('门户暂时不可用', state.dashboard.error, 'refresh-dashboard')); return panel; }
    const news = listData<NewsItem>(state.dashboard.data?.news, demoNews); const list = el('ul', 'news-list');
    for (const item of news.slice(0, 4)) { const row = el('li'); row.append(el('time', '', item.date), el('span', '', item.title)); list.append(row); }
    if (!news.length) panel.append(emptyState('暂时没有新闻', '门户尚未返回快讯数据。')); else panel.append(list); return panel;
  }
  function shortcuts(): HTMLElement {
    const box = el('section', 'campus-mast');
    const label = el('div', 'mast-label');
    label.append(el('h1', 'mobile-heading', '东大一号通'), el('span', '', '第三方校园客户端'));
    const row = el('div', 'campus-actions');
    for (const [name, action, icon] of [
      ['日程', 'go:schedule', 'calendar'], ['资讯', '#campus-news', 'news'],
      ['学习任务', 'go:learning', 'book'], ['校园卡', 'go:card', 'card'],
    ] as const) {
      const link = action.startsWith('#') ? el('a', 'campus-action') : button('', action, 'campus-action');
      if (link instanceof HTMLAnchorElement) link.href = action;
      link.append(campusIcon(icon), el('span', '', name)); row.append(link);
    }
    box.append(label, row);
    return box;
  }
  function renderHome(): HTMLElement {
    const page = el('div', 'page home-page');
    page.append(shortcuts(), featuredServices());
    const overview = el('div', 'overview-grid');
    overview.append(timelineCard(), renderProfileCard()); page.append(overview, renderDataCards());
    const news = newsPanel(); news.id = 'campus-news';
    page.append(news, renderCatalogSection());
    const todos = state.mode === 'demo' ? demoTodos : (state.dashboard.data?.todos as TodoItem[] | undefined) ?? [];
    const todoCard = el('section', 'card todo-panel'); todoCard.append(sectionTitle('待办事项', 'NEXT STEPS', { label: '查看学习 →', page: 'learning' }));
    if (dashboardFieldIsStale('todos')) todoCard.append(el('p', 'safe-note', '待办事项为上次成功读取的结果。'));
    if (state.mode === 'live' && !liveReady() && !state.dashboard.data) todoCard.append(emptyState('尚未连接校园账户', '登录并同步门户后，才会显示个人待办。'));
    else if (state.dashboard.status === 'error' && state.mode === 'live') todoCard.append(emptyState('待办加载失败', state.dashboard.error, 'refresh-dashboard'));
    else if (!todos.length) todoCard.append(emptyState('目前没有待办', state.mode === 'demo' ? '示例快照里没有待办事项。' : '门户未返回待办记录。'));
    else { const list = el('ul', 'todo-list'); for (const todo of todos.slice(0, 4)) { const row = el('li'); row.append(el('span', `todo-progress ${todo.percent >= 100 ? 'done' : ''}`, todo.percent >= 100 ? '✓' : '·'), el('span', '', todo.title), el('small', '', todo.time)); list.append(row); } todoCard.append(list); }
    page.append(todoCard); return page;
  }
  return { renderHome };
}
