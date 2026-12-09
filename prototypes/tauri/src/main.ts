import { invoke, isTauri } from '@tauri-apps/api/core';
import './style.css';
import catalog from './services.json';
import { demoDataCards, demoExams, demoUser, demoNews, demoSchedule, demoSemesters, demoTodos, demoApps, demoServices, demoHotSearches, anchorWeekNumber, anchorWeekStart } from './demo/index.ts';
import { agendaForDate, createPlannerEvent, parsePlannerEvent, weekDates, weekNumberOf, weekStartOf, addDays, hm, isoDate, gradeStatistics, gradeScoreText, parsePortalUser, parseWeekOccurrences, userDisplayName, userDetails, learningPlatforms, appEntryUrl, parsePortalApps, mergeDirectoryCatalog, createPortalApp, smartSearchUrl, parseLearningReport, mergeLearningReport, learningCourseKey, learningCourseSummary, cgAssignmentProgress, cgProblemStatus, cgStatusLabel, parseCGReport, periodStarts, periodEnds, periodOf, endPeriodOf, isHoliday, type CourseOccurrence, type PlannerEvent, type PortalUser, type NewsItem, type TodoItem, type DataCard, type CGReport } from './domain/index.ts';
import { parseGradeReport, mergeGradeReport, type GradeSemester } from './domain/grades.ts';
import type { LearningReport, LearningPlatform } from './domain/learning.ts';
import { createServiceSearchIndex, searchIndexedServices, type ServiceSearchIndex } from './domain/index.ts';
import { cardMonthTotals, mergeCardReport, shiftCardMonth, type CardState } from './domain/card.ts';

/* Parent-side contract: exact command names, camelCase arguments, and resolved JSON shapes. */
type AccessMode = 'auto' | 'direct' | 'webvpn';
type BrowserSource = 'cg' | 'mooc' | 'chaoxing' | 'ecard' | 'grades';
type LearningSource = 'cg' | 'mooc' | 'chaoxing';
type BrowserCollectionArgs = { label: string; target: BrowserSource | 'card'; args: Record<string, unknown> };
interface PortalDashboard { profile?: unknown; news?: unknown; todos?: unknown; dataCards?: unknown; apps?: unknown; services?: unknown; hotSearches?: unknown; errors?: unknown; staleFields?: string[] }
type PortalWeek = CourseOccurrence[];
interface LocalCache { preferences?: Record<string, unknown>; portalCache?: PortalDashboard | null; weekCache?: Record<string, CourseOccurrence[]>; gradeCache?: PortalGradeReport | null; events?: unknown[] }
interface LocalState { hasSession: boolean; profile: unknown; syncError?: string | null; data?: LocalCache | null; accessMode?: AccessMode; vpnOn?: boolean }
interface PortalGradeReport { semesters: GradeSemester[]; failedTerms: string[]; termErrors?: Record<string, string> | string[] }
type AuthOutcome = string | { requiresSecondAuth?: boolean; message?: string };
interface AuthResult { result: AuthOutcome; state: LocalState }
type CaptchaResult = string;
type SmsResult = { maskedPhone?: string };
type BrowserDataResult = { learning?: unknown; balance?: CardState['balance']; bills?: import('./domain/card.ts').CardBill[] | null; month?: string; truncated?: boolean; warnings?: string[] };
interface InvokeContract {
  load_local_state: { args: undefined; result: LocalState };
  portal_dashboard: { args: undefined; result: PortalDashboard };
  portal_week: { args: { startIso: string }; result: PortalWeek };
  portal_grades: { args: undefined; result: PortalGradeReport };
  authenticate_password: { args: { username: string; password: string; remember: boolean }; result: AuthResult };
  second_auth_captcha: { args: undefined; result: CaptchaResult };
  request_second_auth_sms: { args: { code: string }; result: void };
  submit_second_auth_sms: { args: { code: string; remember: boolean }; result: AuthResult };
  open_cas_login: { args: undefined; result: void };
  capture_login_state: { args: undefined; result: LocalState };
  refresh_portal_session: { args: undefined; result: LocalState };
  open_service: { args: { name: string; url: string }; result: string };
  set_access_mode: { args: { mode: AccessMode }; result: LocalState };
  save_data: { args: { data: unknown }; result: LocalState };
  get_system_accent: { args: undefined; result: { accent: string } };
  clear_local_session: { args: undefined; result: LocalState };
  collect_browser_data: { args: BrowserCollectionArgs; result: BrowserDataResult };
}
async function call<K extends keyof InvokeContract>(command: K, ...args: InvokeContract[K]['args'] extends undefined ? [] : [InvokeContract[K]['args']]): Promise<InvokeContract[K]['result']> {
  return invoke<InvokeContract[K]['result']>(command, args[0] as InvokeContract[K]['args']);
}

type Page = 'home' | 'schedule' | 'services' | 'learning' | 'grades' | 'card' | 'settings' | 'more';
type Mode = 'live' | 'demo';
type Tone = 'info' | 'good' | 'error';
type Resource<T> = { status: 'idle' | 'loading' | 'ready' | 'error'; data: T | null; error: string };
type Service = { name: string; url: string; category: string; kind: '应用' | '服务'; desc?: string; visits?: number; appId?: string; mobileUrl?: string; iconUrl?: string };
const services = catalog as Service[];
const app = document.querySelector<HTMLDivElement>('#app')!;
const desktop = isTauri();
const mobileDevice = /android|iphone|ipad|ipod/i.test(navigator.userAgent) || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const state: {
  page: Page; mode: Mode; local: LocalState | null; dashboard: Resource<PortalDashboard>;
  week: Resource<PortalWeek>; todayWeek: Resource<PortalWeek>; grades: Resource<PortalGradeReport>; cg: Resource<CGReport>; learningReports: Partial<Record<LearningPlatform, Resource<LearningReport>>>; learningPlatform: LearningPlatform; learningFilter: 'all' | 'pending' | 'completed' | 'overdue'; learningQuery: string;
  card: Resource<CardState>; events: PlannerEvent[]; notice: string; tone: Tone; query: string; category: string;
  weekNumber: number; selectedDate: string; selectedScheduleEvent: CourseOccurrence | null; cardMonth: string; theme: 'light' | 'dark' | 'system'; accent: 'neu' | 'teal' | 'green' | 'violet' | 'amber' | 'rose' | 'system'; systemAccent: string; reducedMotion: boolean; largeText: boolean; interfaceStyle: 'auto' | 'ios' | 'material'; access: AccessMode; vpnOn: boolean;
  serviceLabels: Partial<Record<BrowserSource, string>>; remember: boolean;
  captcha: CaptchaResult | null; sms: SmsResult | null; authChallenge: string;
  pending: boolean; loadingLocal: boolean; mobileMore: boolean;
} = {
  page: 'home', mode: 'live', local: null, dashboard: resource(), week: resource(), todayWeek: resource(), grades: resource(), cg: resource(), learningReports: {}, learningPlatform: 'mooc', learningFilter: 'pending', learningQuery: '', card: resource(), events: [],

  notice: '', tone: 'info', query: '', category: '全部', weekNumber: weekNumberOf(new Date()), selectedDate: isoDate(new Date()), selectedScheduleEvent: null, cardMonth: `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`,
  theme: 'system', accent: 'neu', systemAccent: '', reducedMotion: false, largeText: false, interfaceStyle: 'auto', access: 'auto', vpnOn: false, serviceLabels: {}, remember: false, captcha: null, sms: null, authChallenge: '', pending: false, loadingLocal: desktop, mobileMore: false,
};
function resource<T>(): Resource<T> { return { status: 'idle', data: null, error: '' }; }
let accountScope = '';
let scheduleView: 'days' | 'periods' = 'days';
const pageScrollPositions: Partial<Record<Page, number>> = {};
let accountEpoch = 0;
let sessionRequestEpoch = 0;
const systemColorScheme = window.matchMedia('(prefers-color-scheme: dark)');
function effectiveTheme(): 'light' | 'dark' { return state.theme === 'system' ? (systemColorScheme.matches ? 'dark' : 'light') : state.theme; }
function effectiveAccent(): string {
  if (state.accent === 'system') return /^#[0-9a-f]{6}$/i.test(state.systemAccent) ? state.systemAccent : '#3553a2';
  return ({ neu: '#3553a2', teal: '#0f766e', green: '#26745b', violet: '#6955a3', amber: '#925b11', rose: '#a84359' } as const)[state.accent];
}
const accountRequestGenerations: Record<AccountRequestKey, number> = { dashboard: 0, week: 0, todayWeek: 0, grades: 0, card: 0, cg: 0, mooc: 0, chaoxing: 0 };
type AccountRequestKey = 'dashboard' | 'week' | 'todayWeek' | 'grades' | 'card' | 'cg' | 'mooc' | 'chaoxing';
function beginAccountRequest(key: AccountRequestKey): number { return ++accountRequestGenerations[key]; }
function isCurrentSessionRequest(epoch: number): boolean { return epoch === sessionRequestEpoch && state.mode === 'live'; }
function resetAccountData(nextScope = ''): void {
  accountEpoch++;
  for (const key of Object.keys(accountRequestGenerations) as AccountRequestKey[]) accountRequestGenerations[key]++;
  accountScope = nextScope;
  state.dashboard = resource(); state.week = resource(); state.todayWeek = resource(); state.grades = resource(); state.cg = resource(); state.learningReports = {}; state.card = resource(); state.serviceLabels = {};
  state.selectedScheduleEvent = null;
  state.learningQuery = ''; state.learningFilter = 'pending'; state.cardMonth = monthNow();
}
function applyPreferences(value: unknown): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const preferences = value as Record<string, unknown>;
  if (preferences.theme === 'light' || preferences.theme === 'dark' || preferences.theme === 'system') state.theme = preferences.theme;
  if (preferences.accent === 'neu' || preferences.accent === 'teal' || preferences.accent === 'green' || preferences.accent === 'violet' || preferences.accent === 'amber' || preferences.accent === 'rose' || (preferences.accent === 'system' && mobileDevice)) state.accent = preferences.accent;
  if (typeof preferences.reducedMotion === 'boolean') state.reducedMotion = preferences.reducedMotion;
  if (typeof preferences.largeText === 'boolean') state.largeText = preferences.largeText;
  if (preferences.interfaceStyle === 'auto' || preferences.interfaceStyle === 'ios' || preferences.interfaceStyle === 'material') state.interfaceStyle = preferences.interfaceStyle;
}
function hydrateLocal(incoming: LocalState): void {
  const identity = incoming.hasSession && incoming.profile ? parsePortalUser(incoming.profile) : null;
  const nextScope = identity?.uid || identity?.sid || '';
  const sameAccount = incoming.hasSession && !!nextScope && accountScope === nextScope;
  const previousData = state.local?.data;
  if (!incoming.hasSession || !nextScope || (accountScope && accountScope !== nextScope)) resetAccountData(nextScope);
  else if (!accountScope) accountScope = nextScope;
  const data = incoming.data ?? (sameAccount ? previousData : previousData ? { preferences: previousData.preferences, events: previousData.events } : null);
  state.local = { ...incoming, data };
  const preferences = data?.preferences && typeof data.preferences === 'object' ? data.preferences as Record<string, unknown> : null;
  applyPreferences(preferences);
  if (incoming.accessMode) state.access = incoming.accessMode;
  if (data?.portalCache) state.dashboard = { status: 'ready', data: data.portalCache, error: '' };
  if (data?.weekCache) {
    const cached = data.weekCache[weekStartOf(state.weekNumber)] ?? data.weekCache[String(state.weekNumber)];
    if (cached) state.week = { status: 'ready', data: parseWeekOccurrences(cached), error: '' };
    const todayWeek = weekNumberOf(new Date());
    const todayCached = data.weekCache[weekStartOf(todayWeek)] ?? data.weekCache[String(todayWeek)];
    if (todayCached) state.todayWeek = { status: 'ready', data: parseWeekOccurrences(todayCached), error: '' };
  }
  if (data?.gradeCache) state.grades = { status: 'ready', data: data.gradeCache, error: '' };
  if (Array.isArray(data?.events)) state.events = data.events.map(parsePlannerEvent).filter(event => event.id && event.name && /^\d{4}-\d{2}-\d{2}$/.test(event.dateIso));
}
function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}
function button(label: string, action: string, className = 'button'): HTMLButtonElement {
  const result = el('button', className, label); result.type = 'button'; result.dataset.action = action; return result;
}
function fmtDate(value: string, options: Intl.DateTimeFormatOptions = { month: 'long', day: 'numeric', weekday: 'long' }): string {
  const date = new Date(`${value}T12:00:00`); return Number.isNaN(+date) ? value : new Intl.DateTimeFormat('zh-CN', options).format(date);
}
function errText(error: unknown): string { return typeof error === 'string' ? error : error instanceof Error ? error.message : '操作暂未完成，请稍后重试。'; }
function notice(message: string, tone: Tone = 'info'): void { state.notice = message; state.tone = tone; render(); }
function liveReady(): boolean { return state.mode === 'live' && !!state.local?.hasSession; }
function isCurrentIdentityRequest(epoch: number, scope: string): boolean { return epoch === accountEpoch && scope === accountScope; }
function isCurrentAccountRequest(epoch: number, scope: string, key: AccountRequestKey, generation: number): boolean {
  return isCurrentIdentityRequest(epoch, scope) && generation === accountRequestGenerations[key] && liveReady();
}
function withSource(label: string): HTMLElement { return el('span', `source-badge ${state.mode === 'demo' ? 'demo' : ''}`, state.mode === 'demo' ? '离线示例 · 非实时' : label); }
function setBusy(value: boolean): void { state.pending = value; if (value) state.loadingLocal = false; render(); }
function profile(): PortalUser | null {
  if (state.mode === 'demo') return demoUser;
  const raw = state.dashboard.data?.profile ?? state.local?.profile;
  return raw ? parsePortalUser(raw) : null;
}
function listData<T>(live: unknown, demo: readonly T[]): T[] { return state.mode === 'demo' ? [...demo] : Array.isArray(live) ? live as T[] : []; }
function dashboardFieldIsStale(field: string): boolean {
  const stale = state.dashboard.data?.staleFields;
  return Array.isArray(stale) && stale.includes(field);
}
let pageVisit = 0;
function go(page: Page): void {
  const previous = state.page;
  // Reselecting the current tab scrolls it to the top; it isn't a refresh.
  if (page === previous) { window.scrollTo({ top: 0, behavior: 'instant' }); return; }
  pageVisit++;
  pageScrollPositions[previous] = window.scrollY;
  state.page = page; state.mobileMore = false; render(pageScrollPositions[page] ?? 0);
  if (state.mode !== 'live' || !liveReady()) return;
  if (page === 'home') { void refreshDashboard(); void loadWeek(); }
  else if (page === 'schedule') void loadWeek();
  else if (page === 'grades') void loadGrades();
}
function heading(eyebrow: string, title: string, description: string): HTMLElement {
  const box = el('header', 'page-heading'); box.append(el('span', 'eyebrow', eyebrow), el('h1', '', title), el('p', '', description)); return box;
}
function sectionTitle(title: string, caption: string, action?: { label: string; page: Page }): HTMLElement {
  const row = el('div', 'section-heading'), copy = el('div'); copy.append(el('span', 'eyebrow', caption), el('h2', '', title)); row.append(copy);
  if (action) { const more = button(action.label, `go:${action.page}`, 'text-link'); row.append(more); }
  return row;
}
function serviceGlyph(category: string): string { return /学习|教学/.test(category) ? '知' : /财务/.test(category) ? '账' : /生活/.test(category) ? '园' : /科研/.test(category) ? '研' : /办公/.test(category) ? '事' : '东'; }
function serviceButton(service: { name: string; category: string; url: string; desc?: string; appId?: string; visits?: number }, compact = false): HTMLButtonElement {
  const item = button('', `service:${service.name}`, `service-card${compact ? ' compact' : ''}`); item.dataset.name = service.name; item.dataset.url = service.url; item.dataset.catalogItem = 'true'; item.dataset.category = service.category;
  item.dataset.searchText = `${service.name} ${service.desc ?? ''} ${service.category}`.toLocaleLowerCase('zh-CN');
  const icon = el('span', 'service-icon', serviceGlyph(service.category)); icon.setAttribute('aria-hidden', 'true');
  const details = el('span', 'service-details'); details.append(el('strong', '', service.name), el('small', '', service.desc || service.category));
  if (typeof service.visits === 'number' && service.visits > 0) details.append(el('small', 'service-visits', `${service.visits.toLocaleString('zh-CN')} 次访问`));
  item.append(icon, details, el('span', 'service-arrow', '↗')); item.setAttribute('aria-label', `打开${service.name}，${service.category}`); return item;
}
function serviceCatalog(rawApps: unknown): Service[] {
  const base = services.map(({ kind, ...service }) => createPortalApp(service));
  const localTopics = demoServices.flatMap(section => section.entries.map(entry => createPortalApp({ ...entry, category: section.name })));
  const localKinds = new Map(services.map(service => [service.name.trim().toLocaleLowerCase(), service.kind]));
  const topicNames = new Set(localTopics.map(topic => topic.name.trim().toLocaleLowerCase()));
  return mergeDirectoryCatalog(base, [...localTopics, ...parsePortalApps(rawApps)]).map(app => ({
    ...app, url: appEntryUrl(app), kind: localKinds.get(app.name.trim().toLocaleLowerCase()) ?? (topicNames.has(app.name.trim().toLocaleLowerCase()) ? '服务' : '应用'),
  }));
}
let dynamicServiceSource: unknown = Symbol('uninitialized-service-source');
let dynamicServices: Service[] = services;
let dynamicServiceIndex: ServiceSearchIndex<Service> = createServiceSearchIndex(services);
let dynamicCategories: string[] = [];
function indexedServiceCatalog(): Service[] {
  const source = state.mode === 'demo' ? demoApps : state.dashboard.data?.apps;
  if (source !== dynamicServiceSource) {
    dynamicServiceSource = source;
    dynamicServices = serviceCatalog(source);
    dynamicServiceIndex = createServiceSearchIndex(dynamicServices);
    const counts = new Map<string, number>();
    for (const service of dynamicServices) if (service.category.trim()) counts.set(service.category, (counts.get(service.category) ?? 0) + 1);
    dynamicCategories = ['全部', ...[...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)! || a.localeCompare(b, 'zh-CN'))];
  }
  return dynamicServices;
}
function categoriesForView(): string[] { indexedServiceCatalog(); return dynamicCategories; }
function hotSearches(): string[] {
  const raw = state.mode === 'demo' ? demoHotSearches : state.dashboard.data?.hotSearches;
  return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string' && !!item.trim()).slice(0, 8) : [];
}
function filteredServices(): readonly Service[] { return searchIndexedServices(dynamicServiceIndex, state.query, state.category === '全部' ? '' : state.category); }
function renderCategoryChips(): HTMLElement {
  const filters = el('div', 'category-chips');
  for (const category of categoriesForView()) { const chip = button(category, `category:${category}`, `chip${state.category === category ? ' selected' : ''}`); chip.setAttribute('aria-pressed', String(state.category === category)); filters.append(chip); }
  return filters;
}
function renderHotSearches(): HTMLElement | null {
  const rows = hotSearches();
  if (!rows.length) return null;
  const box = el('div', 'hot-searches'); box.hidden = !!state.query.trim(); box.append(el('span', 'eyebrow', 'HOT SEARCHES'));
  if (dashboardFieldIsStale('hotSearches')) box.append(el('p', 'safe-note', '热搜为上次成功读取的结果。'));
  for (const term of rows) { const item = button(term, `hot-search:${term}`, 'chip'); item.setAttribute('aria-label', `搜索${term}`); box.append(item); }
  return box;
}
// Only one page is mounted. Drop this reference on every full render (including account changes).
let virtualDirectory: { grid: HTMLElement; rows: readonly Service[] } | null = null;
function setVirtualResults(grid: HTMLElement, rows: readonly Service[]): void {
  const focused = grid.querySelector<HTMLButtonElement>('[data-catalog-item]:focus');
  if (focused) {
    const index = Number(focused.dataset.resultIndex);
    // An unfocused touch filter can leave focus on a card whose position now names another service.
    if (virtualDirectory?.rows[index] !== rows[index]) focused.remove();
  }
  virtualDirectory = { grid, rows };
  delete grid.dataset.windowKey;
  grid.setAttribute('aria-label', `校园服务目录，共 ${rows.length} 项。方向键可浏览，Home 和 End 可跳转。`);
  if (!rows.length) grid.replaceChildren(serviceEmptyState());
}
function renderServiceWindow(grid: HTMLElement, rows: readonly Service[]): void {
  const total = rows.length;
  if (!total) return;
  const columns = window.innerWidth <= 560 ? 1 : window.innerWidth <= 1140 ? 2 : 3;
  const style = getComputedStyle(grid), gap = parseFloat(style.rowGap) || 0, pitch = parseFloat(style.getPropertyValue('--virtual-item-height')) + gap;
  const gridTop = grid.getBoundingClientRect().top + window.scrollY;
  const overscan = 3, totalRows = Math.ceil(total / columns);
  const firstVisible = Math.max(0, Math.floor((window.scrollY - gridTop) / pitch));
  const firstRow = Math.min(totalRows - 1, Math.max(0, firstVisible - overscan));
  const lastRow = Math.min(totalRows, firstRow + Math.ceil(window.innerHeight / pitch) + overscan * 2);
  const windowKey = `${columns}:${firstRow}:${lastRow}`;
  if (grid.dataset.windowKey === windowKey) return;
  grid.dataset.windowKey = windowKey;
  const focused = grid.querySelector<HTMLButtonElement>('[data-catalog-item]:focus');
  const focusedIndex = focused ? Number(focused.dataset.resultIndex) : -1;
  const children: HTMLElement[] = [];
  const spacer = (height: number): HTMLElement => {
    const node = el('div', 'service-window-spacer'); node.style.height = `${Math.max(0, height)}px`; node.setAttribute('aria-hidden', 'true'); return node;
  };
  if (firstRow) children.push(spacer(firstRow * pitch - gap));
  const begin = firstRow * columns, end = Math.min(total, lastRow * columns);
  for (let index = begin; index < end; index++) {
    const item = index === focusedIndex ? focused! : serviceButton(rows[index]!);
    item.dataset.resultIndex = String(index); item.setAttribute('role', 'listitem');
    item.setAttribute('aria-setsize', String(total)); item.setAttribute('aria-posinset', String(index + 1));
    item.style.removeProperty('position'); item.style.removeProperty('inset-block-start'); item.style.removeProperty('inset-inline-start'); item.style.removeProperty('width');
    children.push(item);
  }
  if (lastRow < totalRows) children.push(spacer((totalRows - lastRow) * pitch - gap));
  if (focused && (focusedIndex < begin || focusedIndex >= end)) {
    const row = Math.floor(focusedIndex / columns), column = focusedIndex % columns;
    focused.style.position = 'absolute'; focused.style.insetBlockStart = `${row * pitch}px`;
    focused.style.insetInlineStart = `calc(${column * 100 / columns}% + ${column ? gap / 2 : 0}px)`;
    focused.style.width = `calc(${100 / columns}% - ${gap}px)`;
    children.push(focused);
  }
  grid.replaceChildren(...children);
  if (focused?.isConnected && focusedIndex >= 0) focused.focus({ preventScroll: true });
}
function focusVirtualService(index: number, grid: HTMLElement, rows: readonly Service[]): void {
  if (index < 0 || index >= rows.length) return;
  const columns = window.innerWidth <= 560 ? 1 : window.innerWidth <= 1140 ? 2 : 3;
  const row = Math.floor(index / columns), gap = parseFloat(getComputedStyle(grid).rowGap) || 0;
  const pitch = parseFloat(getComputedStyle(grid).getPropertyValue('--virtual-item-height')) + gap;
  const top = grid.getBoundingClientRect().top + window.scrollY + row * pitch;
  const bottom = top + pitch;
  if (top < window.scrollY) window.scrollTo({ top, behavior: 'instant' });
  else if (bottom > window.scrollY + window.innerHeight) window.scrollTo({ top: bottom - window.innerHeight, behavior: 'instant' });
  renderServiceWindow(grid, rows);
  grid.querySelector<HTMLButtonElement>(`[data-result-index="${index}"]`)?.focus({ preventScroll: true });
}
function createServiceResults(className: string, matches: readonly Service[]): HTMLElement {
  const grid = el('div', className), all = indexedServiceCatalog();
  grid.dataset.totalResults = String(matches.length);
  if (all.length > 300) {
    grid.dataset.virtualized = 'true'; grid.classList.add('virtual-service-grid');
    grid.setAttribute('role', 'list'); setVirtualResults(grid, matches);
    return grid;
  }
  const matching = new Set(matches);
  for (const service of all) { const item = serviceButton(service); item.hidden = !matching.has(service); grid.append(item); }
  if (!matches.length) grid.append(serviceEmptyState());
  return grid;
}
function serviceEmptyState(): HTMLElement {
  const box = el('div', 'catalog-empty');
  box.append(emptyState('没有匹配结果', '试试更短的关键词，或切换服务分类。'));
  if (state.query.trim()) box.append(button(`在学校智慧搜索中查询“${state.query.trim()}”`, 'smart-search', 'button quiet'));
  return box;
}
function serviceMatches(item: HTMLButtonElement, query: string): boolean {
  return (state.category === '全部' || item.dataset.category === state.category) && (!query || (item.dataset.searchText ?? '').includes(query));
}
function updateCatalogEmpty(grid: HTMLElement, visible: number, query: string): void {
  const empty = grid.querySelector('.catalog-empty');
  if (!visible && !empty) grid.append(serviceEmptyState());
  else if (visible && empty) empty.remove();
  else if (empty && query) empty.querySelector('.button')?.replaceWith(button(`在学校智慧搜索中查询“${state.query.trim()}”`, 'smart-search', 'button quiet'));
}
function syncSearchInputs(): void {
  const inputs = document.querySelectorAll<HTMLInputElement>('input[data-search="true"]');
  for (const input of inputs) if (input.value !== state.query) input.value = state.query;
}
function refreshServiceFilters(): void {
  if (state.page !== 'home' && state.page !== 'services') return;
  const grid = document.querySelector<HTMLElement>(state.page === 'home' ? '.catalog-results' : '.directory-grid');
  if (!grid) return;
  const query = state.query.trim().toLocaleLowerCase('zh-CN');
  let visible = 0;
  if (virtualDirectory?.grid === grid) {
    const matches = filteredServices();
    setVirtualResults(grid, matches);
    renderServiceWindow(grid, matches); visible = matches.length;
  } else {
    for (const item of grid.querySelectorAll<HTMLButtonElement>('[data-catalog-item]')) {
      const matches = serviceMatches(item, query);
      item.toggleAttribute('hidden', !matches);
      if (matches) visible++;
    }
    updateCatalogEmpty(grid, visible, query);
  }
  grid.dataset.totalResults = String(visible);
  const count = grid.parentElement?.querySelector<HTMLElement>('.result-meta');
  if (count) count.textContent = resultSummary(visible);
  const hot = grid.parentElement?.querySelector<HTMLElement>('.hot-searches'); if (hot) hot.hidden = !!query;
  for (const chip of document.querySelectorAll<HTMLButtonElement>('.category-chips [data-action^="category:"]')) {
    const selected = chip.dataset.action?.slice(9) === state.category;
    chip.classList.toggle('selected', selected); chip.setAttribute('aria-pressed', String(selected));
  }
}
let serviceWindowRefreshPending = false;
function refreshServiceViewport(): void {
  if (virtualDirectory) renderServiceWindow(virtualDirectory.grid, virtualDirectory.rows);
}
function scheduleServiceWindowRefresh(): void {
  // Scroll and resize only change which rows are on-screen, never the search result set.
  if (!virtualDirectory?.rows.length || serviceWindowRefreshPending) return;
  serviceWindowRefreshPending = true;
  requestAnimationFrame(() => { serviceWindowRefreshPending = false; refreshServiceViewport(); });
}
function searchBox(): HTMLElement {
  const label = el('label', 'search-box'); label.append(el('span', 'search-symbol', '⌕'));
  const input = el('input'); input.type = 'search'; input.value = state.query; input.placeholder = '搜索校园服务、课程与事务'; input.setAttribute('aria-label', '搜索校园服务'); input.setAttribute('role', 'searchbox'); input.dataset.search = 'true';
  label.append(input, el('kbd', '', 'Ctrl K')); return label;
}
function navItem(label: string, page: Page, glyph: string, mobile = false): HTMLButtonElement {
  const active = state.page === page || (page === 'more' && ['grades', 'card', 'settings'].includes(state.page));
  const item = button('', `go:${page}`, `${mobile ? 'mobile-nav-item' : 'rail-link'}${active ? ' active' : ''}`);
  item.setAttribute('aria-current', active ? 'page' : 'false'); item.append(el('span', 'nav-icon', glyph), el('span', 'nav-label', label)); return item;
}
function renderNav(): HTMLElement {
  const rail = el('aside', 'desktop-rail');
  const brand = el('a', 'brand'); brand.href = '#home'; brand.dataset.action = 'go:home'; brand.append(el('span', 'brand-seal', '东'), el('span', 'brand-name', '智慧东大')); rail.append(brand);
  const caption = el('span', 'rail-caption', '校园工作台'); const nav = el('nav', 'rail-nav'); nav.setAttribute('aria-label', '主导航');
  for (const [name, page, glyph] of [['总览', 'home', '⌂'], ['课程日历', 'schedule', '▦'], ['服务大厅', 'services', '◫'], ['学习任务', 'learning', '↗'], ['成绩单', 'grades', '▤'], ['校园卡', 'card', '◉']] as const) nav.append(navItem(name, page, glyph));
  const account = el('div', 'rail-account'); account.append(caption, nav);
  const support = el('div', 'rail-bottom'); support.append(el('div', 'campus-motto', '自强不息 · 知行合一'), navItem('账户与设置', 'settings', '⚙'));
  const status = el('div', 'rail-status'); const hasSession = !!state.local?.hasSession;
  status.append(el('span', `status-dot ${hasSession ? 'online' : ''}`), el('span', '', state.mode === 'demo' ? '离线示例已开启' : hasSession ? '加密会话已就绪' : desktop ? '尚未连接学校账户' : '浏览器预览 · 未连接桌面')); support.append(status);
  rail.append(account, support); return rail;
}
function renderHeader(): HTMLElement {
  const top = el('header', 'topbar'); const crumb = el('div', 'topbar-left'); crumb.append(el('span', 'breadcrumb', '东北大学'), el('span', 'breadcrumb-sep', '/'), el('span', 'breadcrumb-current', pageTitle()));
  const tools = el('div', 'topbar-tools'); tools.append(searchBox());
  const theme = button(effectiveTheme() === 'light' ? '☾' : '☼', 'theme', 'icon-button'); theme.setAttribute('aria-label', effectiveTheme() === 'light' ? '切换深色主题' : '切换浅色主题'); theme.title = theme.getAttribute('aria-label')!;
  const demo = button(state.mode === 'demo' ? '退出示例' : '离线示例', 'toggle-demo', 'demo-toggle'); demo.setAttribute('aria-pressed', String(state.mode === 'demo')); tools.append(theme, demo); top.append(crumb, tools); return top;
}
function pageTitle(): string { return ({ home: '今日总览', schedule: '课程日历', services: '校园服务', learning: '学习任务', grades: '成绩记录', card: '校园卡', settings: '账户设置', more: '更多工具' } as const)[state.page]; }
function mobileNavIcon(page: Page): SVGSVGElement {
  const paths: Partial<Record<Page, string[]>> = {
    home: ['m3 10 9-7 9 7', 'M5 9v11h5v-6h4v6h5V9'],
    schedule: ['M8 3v4m8-4v4', 'M4 10h16', 'M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1Z', 'M8 14h2m4 0h2m-8 3h2'],
    services: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h6v6h-6z'],
    learning: ['M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1Z', 'M12 6v14'],
    more: ['M5 11h.01M12 11h.01M19 11h.01'],
  };
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': page === 'more' ? '4' : '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' })) icon.setAttribute(key, value);
  for (const d of paths[page] ?? []) { const path = document.createElementNS(icon.namespaceURI, 'path'); path.setAttribute('d', d); icon.append(path); }
  return icon;
}
function renderMobileNav(): HTMLElement {
  // Keep the island between renders so its selected capsule can slide between tabs.
  const nav = app.querySelector<HTMLElement>('.mobile-nav') ?? el('nav', 'mobile-nav');
  nav.setAttribute('aria-label', '移动端主导航');
  if (!nav.childElementCount) {
    for (const [name, page] of [['首页', 'home'], ['日程', 'schedule'], ['服务', 'services'], ['学习', 'learning'], ['更多', 'more']] as const) {
      const item = navItem(name, page, '', true); item.querySelector('.nav-icon')!.replaceChildren(mobileNavIcon(page)); nav.append(item);
    }
  }
  let selected = 0;
  for (const [index, item] of Array.from(nav.children).entries()) {
    const page = (item as HTMLElement).dataset.action?.slice(3);
    const active = state.page === page || (page === 'more' && ['grades', 'card', 'settings'].includes(state.page));
    item.classList.toggle('active', active); item.setAttribute('aria-current', active ? 'page' : 'false');
    if (active) selected = index;
  }
  nav.style.setProperty('--nav-index', String(selected));
  return nav;
}
function renderNotice(): HTMLElement | null {
  if (!state.notice) return null; const banner = el('div', `notice ${state.tone}`, state.notice); banner.setAttribute('role', state.tone === 'error' ? 'alert' : 'status'); banner.setAttribute('aria-live', 'polite');
  const close = button('×', 'dismiss-notice', 'notice-close'); close.setAttribute('aria-label', '关闭提示'); banner.append(close); return banner;
}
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
  const card = el('section', 'card timeline-panel'); const head = el('div', 'card-heading'); head.append(el('div', '', ''));
  const title = el('div'); title.append(el('span', 'eyebrow', 'YOUR DAY'), el('h2', '', '今日行程'));
  const agenda = timelineFor(date); head.replaceChildren(title, withSource(state.mode === 'demo' ? 'fixture' : '门户课表')); card.append(head);
  if (state.mode === 'live' && state.todayWeek.status === 'error' && state.todayWeek.data) card.append(el('p', 'safe-note', '当前显示的是上次成功读取的课表。'));
  if (state.mode === 'live' && !liveReady() && !agenda.length) { card.append(emptyState('登录后查看个人课表', '此处不会用示例课程代替你的课表。', 'go:settings')); return card; }
  if (state.mode === 'live' && state.todayWeek.status === 'loading' && !agenda.length) { card.append(loadingState('正在读取本周课表…')); return card; }
  if (!agenda.length) { card.append(emptyState('今天没有已同步的安排', state.mode === 'demo' ? '此示例日期没有排课。' : '课表为空或尚未同步。', state.mode === 'live' ? 'load-week' : 'go:schedule')); return card; }
  const list = el('ol', 'timeline-list'); list.setAttribute('aria-label', `${fmtDate(date)}的课程安排`);
  for (const row of agenda.slice(0, 5)) {
    const item = el('li', `timeline-item ${row.slot.kind}`); const time = el('time', 'timeline-time', hm(row.slot.startMinutes)); time.dateTime = `${row.date}T${hm(row.slot.startMinutes)}:00`;
    const details = el('div', 'timeline-copy'); details.append(el('strong', '', row.slot.name), el('span', '', [hm(row.slot.startMinutes) + '—' + hm(row.slot.endMinutes), row.slot.room].filter(Boolean).join(' · ')));
    item.append(time, el('span', 'timeline-marker'), details); list.append(item);
  }
  card.append(list); if (agenda.length > 5) card.append(el('p', 'muted small', `还有 ${agenda.length - 5} 项安排`)); return card;
}
function emptyState(title: string, detail: string, action?: string): HTMLElement {
  const box = el('div', 'empty-state'); box.append(el('span', 'empty-mark', '—'), el('strong', '', title), el('p', '', detail));
  if (action?.startsWith('go:')) box.append(button('前往设置', action, 'text-link')); else if (action) box.append(button('重新读取', action, 'text-link')); return box;
}
function loadingState(label: string): HTMLElement { const box = el('div', 'loading-state'); const dot = el('span', 'spinner'); dot.setAttribute('aria-hidden', 'true'); box.append(dot, el('span', '', label)); box.setAttribute('role', 'status'); return box; }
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
function hero(): HTMLElement {
  const box = el('section', 'welcome-hero'); const content = el('div', 'hero-copy'); content.append(el('span', 'hero-kicker', 'NORTHEASTERN UNIVERSITY · EST. 1923'), el('h1', '', state.mode === 'demo' ? '校园日常，\n从容展开。' : '一站抵达，\n东大日常。'), el('p', '', state.mode === 'demo' ? '下方带有离线示例标记的数据仅供界面预览，不代表你的账号或学校实时信息。' : '课程、办事与校园生活，在一个安静可靠的工作台里衔接。你的数据只在明确连接后读取。'));
  content.append(button('浏览校园服务', 'go:services', 'hero-cta')); const art = el('div', 'hero-art'); art.append(el('span', 'art-ring'), el('span', 'art-monogram', 'NEU'), el('span', 'art-year', '知行合一 · 1923')); box.append(content, art); return box;
}
function featuredServices(): HTMLElement {
  const section = el('section', 'home-services'); section.append(sectionTitle('常用服务', 'QUICK ACCESS', { label: '全部服务 →', page: 'services' }));
  const names = ['教务系统（新）', '办事大厅', '缴费服务大厅', '邮件系统', '一卡通系统', '图书馆系统']; const grid = el('div', 'service-grid featured-grid');
  for (const name of names) { const service = services.find(item => item.name === name); if (service) grid.append(serviceButton(service, true)); }
  section.append(grid); return section;
}
function resultSummary(count: number): string {
  return `${count} 项 · ${state.mode === 'demo' ? '离线示例目录' : state.dashboard.data?.apps ? '门户目录与本地专题' : '本地服务目录'}`;
}
function renderCatalogSection(): HTMLElement {
  const section = el('section', 'catalog-section');
  section.append(sectionTitle('服务目录', 'CAMPUS DIRECTORY'));
  const hot = renderHotSearches(); if (hot) section.append(hot);
  section.append(renderCategoryChips());
  const rows = filteredServices(); const count = el('p', 'result-meta', resultSummary(rows.length)); section.append(count);
  if (dashboardFieldIsStale('apps')) section.append(el('p', 'safe-note', '校园目录为上次成功读取的结果。'));
  section.append(createServiceResults('directory-grid catalog-results', rows)); return section;
}
function renderHome(): HTMLElement {
  const page = el('div', 'page home-page'); page.append(hero()); const overview = el('div', 'overview-grid'); overview.append(renderProfileCard(), timelineCard()); page.append(overview, renderDataCards());
  const lower = el('div', 'lower-grid'); lower.append(featuredServices(), newsPanel()); page.append(lower, renderCatalogSection());
  const todos = state.mode === 'demo' ? demoTodos : (state.dashboard.data?.todos as TodoItem[] | undefined) ?? [];
  const todoCard = el('section', 'card todo-panel'); todoCard.append(sectionTitle('待办事项', 'NEXT STEPS', { label: '查看学习 →', page: 'learning' }));
  if (dashboardFieldIsStale('todos')) todoCard.append(el('p', 'safe-note', '待办事项为上次成功读取的结果。'));
  if (state.mode === 'live' && !liveReady() && !state.dashboard.data) todoCard.append(emptyState('尚未连接校园账户', '登录并同步门户后，才会显示个人待办。'));
  else if (state.dashboard.status === 'error' && state.mode === 'live') todoCard.append(emptyState('待办加载失败', state.dashboard.error, 'refresh-dashboard'));
  else if (!todos.length) todoCard.append(emptyState('目前没有待办', state.mode === 'demo' ? '示例快照里没有待办事项。' : '门户未返回待办记录。'));
  else { const list = el('ul', 'todo-list'); for (const todo of todos.slice(0, 4)) { const row = el('li'); row.append(el('span', `todo-progress ${todo.percent >= 100 ? 'done' : ''}`, todo.percent >= 100 ? '✓' : '·'), el('span', '', todo.title), el('small', '', todo.time)); list.append(row); } todoCard.append(list); }
  page.append(todoCard); return page;
}
function localAgenda(date: string, liveWeek: readonly CourseOccurrence[] | null): CourseOccurrence[] {
  if (state.mode === 'demo') return agendaForDate(date, { scheduleTemplate: demoSchedule, demo: true, demoExams, events: state.events });
  return agendaForDate(date, { liveWeek, events: state.events });
}
function renderSchedule(): HTMLElement {
  const page = el('div', 'page'); page.append(heading('WEEKLY PLANNER', '课程日历', '按周查看课程安排。实时课表仅在登录并成功读取后显示。'));
  const weekStart = state.mode === 'demo' ? addDays(anchorWeekStart, 7 * (state.weekNumber - anchorWeekNumber)) : weekStartOf(state.weekNumber); const dates = weekDates(weekStart); const weekNo = state.weekNumber;
  const toolbar = el('div', 'page-actions');
  const title = el('div'); title.append(el('span', 'eyebrow', '2026—2027 学年'), el('h2', '', `第 ${weekNo} 周`));
  const controls = el('div', 'week-controls'); controls.append(button('← 上一周', 'week-prev', 'button quiet'), button('本周', 'week-now', 'button quiet'), button('下一周 →', 'week-next', 'button quiet'));
  const periodView = button(scheduleView === 'days' ? '节次网格' : '按日浏览', 'schedule-view', 'button quiet');
  periodView.setAttribute('aria-label', scheduleView === 'days' ? '切换到节次网格' : '切换到按日浏览');
  toolbar.append(title, controls, periodView);
  const jump = el('label', 'week-date'); jump.append(el('span', '', '跳转到日期')); const dateInput = el('input'); dateInput.type = 'date'; dateInput.value = state.selectedDate; dateInput.dataset.scheduleDate = 'true'; jump.append(dateInput); toolbar.append(jump, withSource('门户课表'));
  page.append(toolbar);
  if (state.mode === 'live' && !liveReady() && !state.week.data && !state.events.length) page.append(emptyState('课表尚不可用', '可以添加本机日程；连接学校账户后可读取课程与考试。', 'go:settings'));
  if (state.mode === 'live' && state.week.status === 'loading') page.append(loadingState('正在读取课程与考试…'));
  else if (state.mode === 'live' && state.week.status === 'error') {
    page.append(emptyState('课表读取失败', state.week.error, 'load-week'));
    if (state.week.data) page.append(el('p', 'safe-note', '本机保留的上次成功课表仍显示在下方。'));
  }
  // One immutable view of this week per mount. New portal data, planner edits or account
  // changes still go through render(); a day tap needs only the already-sorted day's rows.
  const byDate = new Map(dates.map(date => [date, localAgenda(date, state.week.data)] as const));
  const calendar = scheduleView === 'periods' ? renderPeriodGrid(weekStart, byDate) : renderDayCalendar(weekNo, dates, byDate);
  page.append(calendar);
  let eventDetail = state.selectedScheduleEvent?.date === state.selectedDate
    ? renderScheduleEventDetail(state.selectedScheduleEvent) : null;
  if (eventDetail) page.append(eventDetail);
  const details = el('section', 'card day-details');
  const dayHeading = sectionTitle(fmtDate(state.selectedDate), 'SELECTED DAY'); details.append(dayHeading);
  const addForm = el('form', 'planner-form'); addForm.dataset.form = 'planner';
  const eventName = el('input'); eventName.name = 'name'; eventName.required = true; eventName.maxLength = 120; eventName.placeholder = '添加本地日程'; eventName.setAttribute('aria-label', '日程名称');
  const eventDate = el('input'); eventDate.type = 'date'; eventDate.name = 'dateIso'; eventDate.required = true; eventDate.defaultValue = state.selectedDate;
  const eventStart = el('input'); eventStart.type = 'time'; eventStart.name = 'start'; eventStart.required = true; eventStart.value = '08:00';
  const eventEnd = el('input'); eventEnd.type = 'time'; eventEnd.name = 'end'; eventEnd.required = true; eventEnd.value = '09:00';
  const eventRoom = el('input'); eventRoom.name = 'room'; eventRoom.maxLength = 120; eventRoom.placeholder = '地点（可选）';
  const eventKind = el('select'); eventKind.name = 'kind'; eventKind.setAttribute('aria-label', '日程类型');
  for (const [value, text] of [['custom', '本机日程'], ['exam', '本机考试']]) { const option = el('option', '', text); option.value = value; eventKind.append(option); }
  const addButton = button('添加日程', 'add-event', 'button quiet'); addButton.type = 'submit';
  addForm.append(eventName, eventDate, eventStart, eventEnd, eventRoom, eventKind, addButton); details.append(addForm);
  if (state.mode === 'live') {
    const official = button('在门户日程中添加（含提醒/重复）', 'official-calendar', 'button quiet');
    official.dataset.action = 'service:official-calendar'; official.dataset.name = '门户日程（官方）'; official.dataset.url = 'https://personal.neu.edu.cn/portal/pages/schedulesite/site/home?from=neu'; details.append(official);
  }
  let dayAgenda = renderDayAgenda(byDate.get(state.selectedDate) ?? []);
  details.append(dayAgenda); page.append(details);

  function selectInWeek(date: string, occurrence: CourseOccurrence | null = null): void {
    const rows = byDate.get(date);
    if (!rows) return;
    if (date !== state.selectedDate) {
      // Follow the selected day unless the draft already has a different date.
      const followsDay = eventDate.value === eventDate.defaultValue;
      eventDate.defaultValue = date;
      if (followsDay) eventDate.value = date;
      state.selectedDate = date; dateInput.value = date;
      for (const head of calendar.querySelectorAll<HTMLElement>('.day-head, .schedule-day-header')) {
        const selected = head.dataset.date === date;
        if (head.getAttribute('aria-pressed') === String(selected)) continue;
        head.setAttribute('aria-pressed', String(selected));
        head.closest('.calendar-day')?.classList.toggle('selected', selected);
      }
      dayHeading.querySelector('h2')!.textContent = fmtDate(date);
      const nextAgenda = renderDayAgenda(rows); dayAgenda.replaceWith(nextAgenda); dayAgenda = nextAgenda;
    }
    if (occurrence !== state.selectedScheduleEvent) {
      state.selectedScheduleEvent = occurrence;
      eventDetail?.remove();
      eventDetail = occurrence ? renderScheduleEventDetail(occurrence) : null;
      if (eventDetail) details.before(eventDetail);
    }
  }
  calendar.addEventListener('click', event => {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-date]') : null;
    const date = target?.dataset.date;
    if (!target || !date) return;
    if (target.dataset.scheduleEvent) {
      selectInWeek(date, byDate.get(date)?.[Number(target.dataset.eventIndex)] ?? null);
      target.focus({ preventScroll: true });
    } else selectInWeek(date);
  });
  dateInput.addEventListener('change', () => {
    if (byDate.has(dateInput.value)) { selectInWeek(dateInput.value); return; }
    if (selectScheduleDate(dateInput.value)) {
      if (state.mode === 'live') void loadWeek(); else render();
    }
  });
  return page;
}
function renderDayAgenda(agenda: readonly CourseOccurrence[]): HTMLElement {
  if (!agenda.length) return emptyState('当天没有课程或考试', '仅展示门户真实返回的行程；你也可以添加本地日程。');
  const list = el('ol', 'agenda-list'); for (const { slot, plannerEventId } of agenda) {
    const row = el('li'); row.append(el('time', '', `${hm(slot.startMinutes)}—${hm(slot.endMinutes)}`), el('strong', '', slot.name), el('span', '', slot.room || '地点待定'), el('small', '', slot.teacher || (slot.kind === 'exam' ? '考试安排' : slot.kind === 'custom' ? '本地日程' : '课程')));
    const source = plannerEventId ? state.events.find(event => event.id === plannerEventId) : null;
    if (source?.deletable) { const remove = button('删除', 'delete-event', 'text-link'); remove.dataset.id = source.id; row.append(remove); }
    list.append(row);
  } return list;
}
function renderScheduleEventDetail(occurrence: CourseOccurrence): HTMLElement {
  const card = el('section', 'card schedule-event-detail'); card.setAttribute('aria-label', '课程详情');
  const slot = occurrence.slot; const heading = el('div', 'schedule-event-detail-heading');
  heading.append(el('span', `schedule-event-dot ${slot.kind}`), el('strong', '', slot.name), el('small', '', slot.kind === 'exam' ? '考试安排' : slot.kind === 'custom' ? '本机日程' : '门户课程')); card.append(heading);
  const rows = el('dl', 'schedule-event-meta');
  for (const [label, value] of [['时间', `${hm(slot.startMinutes)}—${hm(slot.endMinutes)}`], ['地点', slot.room || '待定'], ...(slot.teacher ? [['教师', slot.teacher]] : [])]) { rows.append(el('dt', '', label), el('dd', '', value)); }
  card.append(rows);
  const source = occurrence.plannerEventId ? state.events.find(event => event.id === occurrence.plannerEventId) : null;
  if (source?.note) card.append(el('p', 'safe-note', source.note));
  if (source?.deletable) { const remove = button('删除此日程', 'delete-event', 'button danger-outline'); remove.dataset.id = source.id; card.append(remove); }
  else card.append(el('p', 'safe-note', '课程安排来自门户课表。'));
  return card;
}
type WeekAgenda = ReadonlyMap<string, readonly CourseOccurrence[]>;
function renderDayCalendar(weekNo: number, dates: readonly string[], byDate: WeekAgenda): HTMLElement {
  const grid = el('section', 'week-grid card'); grid.setAttribute('aria-label', `第 ${weekNo} 周课程日历`);
  dates.forEach(date => {
    const day = el('section', `calendar-day${date === state.selectedDate ? ' selected' : ''}${date === isoDate(new Date()) ? ' today' : ''}`); day.dataset.date = date;
    const head = button('', 'schedule-select-date', 'day-head'); head.dataset.date = date; head.setAttribute('aria-label', fmtDate(date)); head.setAttribute('aria-pressed', String(date === state.selectedDate)); head.append(el('small', '', ['日', '一', '二', '三', '四', '五', '六'][new Date(`${date}T12:00:00`).getDay()]), el('strong', '', String(Number(date.slice(8)))), ...(isHoliday(date) ? [el('em', 'holiday-label', '休')] : [])); day.append(head);
    const rows = byDate.get(date) ?? [];
    if (!rows.length) day.append(el('span', 'day-empty', '—')); else for (const [eventIndex, row] of rows.slice(0, 3).entries()) { const tile = button('', 'schedule-day-event', `course-tile ${row.slot.kind}`); tile.dataset.scheduleEvent = 'true'; tile.dataset.date = date; tile.dataset.eventIndex = String(eventIndex); tile.setAttribute('aria-label', `${row.slot.name}, ${hm(row.slot.startMinutes)}–${hm(row.slot.endMinutes)}, ${row.slot.room || '地点待定'}`); tile.append(el('strong', '', row.slot.name), el('small', '', `${hm(row.slot.startMinutes)} · ${row.slot.room}`)); day.append(tile); }
    day.setAttribute('aria-label', `${fmtDate(date)}，${rows.length} 项安排`); grid.append(day);
  });
  return grid;
}
function renderPeriodGrid(weekStart: string, byDate: WeekAgenda): HTMLElement {
  const wrap = el('div', 'schedule-grid-scroll card');
  const grid = el('section', 'schedule-grid'); grid.setAttribute('aria-label', '按周次展示的节次课表');
  const today = isoDate(new Date());
  const mondayToSunday = Array.from({ length: 7 }, (_, index) => addDays(weekStart, (index + 1) % 7));
  grid.append(el('div', 'schedule-grid-corner', '节次'));
  mondayToSunday.forEach((date, index) => {
    const header = button('', 'schedule-period-date', `schedule-day-header${date === today ? ' today' : ''}`);
    header.dataset.date = date; header.dataset.weekday = String(index + 1); header.setAttribute('aria-pressed', String(date === state.selectedDate));
    header.append(el('strong', '', ['一', '二', '三', '四', '五', '六', '日'][index]), el('small', '', `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}${isHoliday(date) ? ' · 休' : date === today ? ' · 今天' : ''}`));
    grid.append(header);
  });
  const periods = el('div', 'schedule-period-column');
  for (let pair = 0; pair < 5; pair++) {
    const row = el('div', 'schedule-period-row');
    row.append(el('strong', '', `第${pair * 2 + 1}—${pair * 2 + 2}节`), el('small', '', `${hm(periodStarts[pair * 2])} · ${hm(periodStarts[pair * 2 + 1])}`));
    periods.append(row);
  }
  grid.append(periods);
  for (const date of mondayToSunday) grid.append(renderPeriodDay(date, byDate.get(date) ?? []));
  const now = new Date(), minute = now.getHours() * 60 + now.getMinutes();
  if (mondayToSunday.includes(today) && minute >= periodStarts[0] && minute <= periodEnds.at(-1)!) {
    const index = periodOf(minute) - 1, within = index % 2;
    const ratio = Math.max(0, Math.min(1, (minute - periodStarts[index]) / (periodEnds[index] - periodStarts[index])));
    const top = Math.floor(index / 2) * 72 + (within + ratio) * 36;
    const marker = el('span', 'schedule-now-line'); marker.setAttribute('aria-label', `当前时间 ${hm(minute)}`); marker.style.top = `${46 + top}px`; grid.append(marker);
  }
  wrap.append(grid); return wrap;
}
function renderPeriodDay(date: string, rows: readonly CourseOccurrence[]): HTMLElement {
  const column = el('div', `schedule-day-column${date === isoDate(new Date()) ? ' today' : ''}`); column.dataset.date = date;
  if (!rows.length && isHoliday(date)) column.append(el('span', 'schedule-holiday', '假期'));
  const laneEnds: number[] = [];
  for (const [index, { slot }] of rows.entries()) {
    let first = Math.floor((periodOf(slot.startMinutes) - 1) / 2) + 1;
    let last = Math.floor((endPeriodOf(slot.endMinutes) - 1) / 2) + 1;
    first = Math.max(1, Math.min(5, first)); last = Math.max(first, Math.min(5, last));
    let lane = laneEnds.findIndex(end => end < first);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = last;
    const event = button('', 'schedule-period-event', `schedule-period-event ${slot.kind}`);
    event.dataset.date = date; event.dataset.scheduleEvent = 'true'; event.dataset.eventIndex = String(index); event.style.gridRow = `${first} / ${last + 1}`; event.style.gridColumn = String(lane + 1);
    event.setAttribute('aria-label', `${slot.name}, ${hm(slot.startMinutes)}–${hm(slot.endMinutes)}, ${slot.room || '地点待定'}`);
    event.append(el('strong', '', slot.name), el('small', '', `${hm(slot.startMinutes)}—${hm(slot.endMinutes)}`), el('small', '', slot.room || '地点待定'));
    column.append(event);
  }
  column.style.gridTemplateColumns = `repeat(${Math.max(1, laneEnds.length)}, minmax(0, 1fr))`;
  return column;
}
function renderServiceShortcuts(): HTMLElement {
  const box = el('section', 'service-shortcuts'); box.setAttribute('aria-label', '常用工具快捷入口');
  const learning = button('', 'go:learning', 'card service-shortcut'); learning.append(el('span', 'service-shortcut-icon', '知'), el('strong', '', '学习任务'), el('small', '', 'CG · 慕课与 SPOC · 学习通任务点'), el('span', 'service-arrow', '→'));
  const card = button('', 'go:card', 'card service-shortcut'); card.append(el('span', 'service-shortcut-icon', '账'), el('strong', '', '校园卡'), el('small', '', '主钱包余额 · 月流水查询'), el('span', 'service-arrow', '→'));
  box.append(learning, card); return box;
}
function renderServices(): HTMLElement {
  const page = el('div', 'page'); page.append(heading('CAMPUS DIRECTORY', '校园服务', '从官方校园服务目录中检索并打开。目录信息不代表该服务当前在线。'));
  page.append(renderServiceShortcuts());
  const controls = el('div', 'directory-controls'); const query = el('label', 'directory-search'); query.append(el('span', '', '⌕')); const input = el('input'); input.type = 'search'; input.dataset.search = 'true'; input.value = state.query; input.placeholder = '搜索服务名称或分类'; input.setAttribute('aria-label', '筛选校园服务目录'); query.append(input); controls.append(query); page.append(controls);
  const hot = renderHotSearches(); if (hot) page.append(hot);
  page.append(renderCategoryChips());
  const rows = filteredServices(); const count = el('p', 'result-meta', resultSummary(rows.length)); page.append(count);
  page.append(createServiceResults('directory-grid', rows)); return page;
}
function renderLearning(): HTMLElement {
  const page = el('div', 'page'); page.append(heading('LEARNING DESK', '学习任务', '课程平台需要各自的官方登录。仅在你主动选择同步后，读取对应页面的固定信息。'));
  const guard = el('div', 'privacy-callout'); guard.append(el('span', '', '↗'), el('p', '', '本机只请求预设的课程清单、作业标题、进度与截止时间，不执行页面脚本，也不上传原始 Cookie。')); page.append(guard);
  const providers: { id: LearningPlatform; label: string; category: string; subtitle: string; source: LearningSource }[] = [
    { id: 'cg', label: 'CG 实验平台', category: '教学学习', subtitle: '实验作业与提交状态', source: 'cg' },
    { id: 'mooc', label: '中国大学 MOOC', category: '教学学习', subtitle: '课程与作业截止时间', source: 'mooc' },
    { id: 'chaoxing', label: '学习通', category: '教学学习', subtitle: '课程任务点与截止时间', source: 'chaoxing' },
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
    const appEntry = demoApps.find(a => /CG|MOOC|学习通/.test(a.name) && (provider.id === 'cg' ? a.name.includes('CG') : provider.id === 'mooc' ? /MOOC/.test(a.name) : /学习通/.test(a.name)));
    const external = el('section', `card platform-card${state.learningPlatform === provider.id ? ' active' : ''}`);
    const providerLoading = provider.id === 'cg' ? state.cg.status === 'loading' : state.learningReports[provider.id]?.status === 'loading';
    external.append(el('span', 'platform-mark', serviceGlyph(provider.category)), el('span', 'eyebrow', `LEARNING · ${provider.id.toUpperCase()}`), el('h2', '', provider.label), el('p', '', provider.subtitle), button('打开官方平台', `learning-open:${provider.id}`, 'button quiet'), button(providerLoading ? '读取中…' : '同步任务', `learning-sync:${provider.source}`, 'button primary'));
    if (appEntry?.url) external.dataset.url = appEntry.url; cards.append(external);
  }
  page.append(cards);
  const filters = el('div', 'learning-filters');
  const filterLabels: [typeof state.learningFilter, string][] = [['pending', '待完成'], ['overdue', '已过期'], ['completed', '已完成'], ['all', '全部']];
  for (const [value, label] of filterLabels) { const chip = button(label, `learning-filter:${value}`, `chip${state.learningFilter === value ? ' selected' : ''}`); chip.setAttribute('aria-pressed', String(state.learningFilter === value)); filters.append(chip); }
  const search = el('label', 'directory-search learning-search'); search.append(el('span', '', '⌕')); const input = el('input'); input.type = 'search'; input.value = state.learningQuery; input.placeholder = '搜索课程或作业'; input.setAttribute('aria-label', '搜索课程或作业'); input.dataset.learningSearch = 'true'; search.append(input); filters.append(search); page.append(filters);
  const summary = el('section', 'card learning-results'); summary.append(sectionTitle('任务清单', `ASSIGNMENTS · ${active.label}`));
  if (state.mode === 'live' && !liveReady()) summary.append(emptyState('连接校园账户后开始', '学习平台仍需单独登录，应用不会猜测你的任务。', 'go:settings'));
  else if (state.mode === 'demo') summary.append(emptyState('此示例没有课程任务', '示例快照未包含学习平台账号，故不展示虚构任务。'));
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
function metric(label: string, value: string, unit: string): HTMLElement { const box = el('div', 'metric'); box.append(el('span', '', label), el('strong', '', value), el('small', '', unit)); return box; }
function monthNow(): string { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`; }
function renderCardPage(): HTMLElement {
  const page = el('div', 'page'); page.append(heading('CAMPUS CARD', '校园卡', '余额与交易明细仅从校园卡官方页面读取，不以空值或示例余额代替。'));
  const tools = el('div', 'page-actions'); tools.append(withSource('校园卡官方页面'), button('打开校园卡', 'card-open', 'button quiet'), button('同步校园卡', 'card-sync', 'button primary')); page.append(tools);
  if (state.mode === 'live' && !liveReady()) { page.append(emptyState('校园卡数据暂不可用', '连接校园账户并在官方校园卡页面登录后，再主动读取。', 'go:settings')); return page; }
  if (state.card.status === 'error' && state.mode === 'live') page.append(el('div', 'inline-error', `校园卡读取失败：${state.card.error}`));
  if (state.mode === 'live' && state.card.data) {
    for (const warning of state.card.data.warnings) page.append(el('p', 'inline-error', warning));
  }
  const snapshot = state.mode === 'demo' ? demoDataCards : listData<DataCard>(state.dashboard.data?.dataCards, []);
  const balance = state.card.data?.balance;
  const balanceCard = el('section', 'card balance-panel'); balanceCard.append(el('span', 'eyebrow', 'WALLET BALANCE'), el('h2', '', '主钱包余额'));
  if (state.card.status === 'loading' && state.mode === 'live') balanceCard.append(loadingState('正在读取余额…'));
  else if (balance && state.mode === 'live') { balanceCard.append(el('strong', 'balance-value', `¥ ${balance.balance.toFixed(2)}`)); if (balance.subsidy !== null) balanceCard.append(el('p', 'muted', `补助余额 ¥ ${balance.subsidy.toFixed(2)}`)); if (balance.status) balanceCard.append(el('p', 'muted', balance.status)); }
  else if (state.mode === 'demo') { const demoBalance = snapshot.find(item => item.name === '校园卡余额'); balanceCard.append(el('strong', 'balance-value masked', demoBalance?.value === '***' ? '¥ ＊＊＊' : '示例未提供')); balanceCard.append(el('p', 'muted', '此卡余额为离线示例，不是真实账户数据。')); }
  else balanceCard.append(emptyState('尚未读取余额', '只有同步成功后才显示金额。'));
  page.append(balanceCard);
  if (state.mode === 'live') {
    const bills = el('section', 'card bills-panel'); const month = state.card.data?.months[state.cardMonth]; bills.append(sectionTitle('交易流水', 'TRANSACTIONS'));
    const monthNav = el('div', 'month-nav'); const previous = button('←', 'card-month-prev', 'icon-button'), next = button('→', 'card-month-next', 'icon-button'); previous.setAttribute('aria-label', '上个月'); next.setAttribute('aria-label', '下个月'); previous.disabled = state.cardMonth <= '2000-01'; next.disabled = state.cardMonth >= monthNow(); monthNav.append(previous, el('strong', '', state.cardMonth), next); bills.append(monthNav, withSource('已读取的本地快照'));
    if (!month) bills.append(emptyState('尚无此月流水', '选择月份后点击同步校园卡，从官方页面读取。'));
    else {
      const totals = cardMonthTotals(month); bills.append(el('p', 'muted', `收入 ¥${totals.income.toFixed(2)} · 支出 ¥${totals.expense.toFixed(2)}${month.truncated ? ' · 仅显示前 10 页，更多流水请在卡务网页查看' : ''}`));
      if (!month.bills.length) bills.append(emptyState('该月没有流水记录', '官方页面返回了空的交易清单。'));
      for (const bill of month.bills) {
        const row = el('div', 'bill-row'); const detail = el('div'); detail.append(el('strong', '', bill.subject || '校园卡交易'), el('time', '', bill.timeText));
        const metadata = [bill.station, bill.balanceAfter !== null ? `余额 ¥${bill.balanceAfter.toFixed(2)}` : '', bill.fee !== null && bill.fee !== 0 ? `手续费 ¥${bill.fee.toFixed(2)}` : ''].filter(Boolean);
        if (metadata.length) detail.append(el('small', 'muted', metadata.join(' · ')));
        row.append(detail, el('strong', bill.amount < 0 ? 'expense' : 'income', `${bill.amount < 0 ? '−' : '+'}¥${Math.abs(bill.amount).toFixed(2)}`)); bills.append(row);
      }
    }
    page.append(bills);
  } else { const note = el('section', 'card bills-panel'); note.append(sectionTitle('交易流水', 'TRANSACTIONS'), emptyState('示例没有交易明细', '不会凭空生成校园消费记录。')); page.append(note); }
  return page;
}
function renderMore(): HTMLElement {
  const page = el('div', 'page'); page.append(heading('MORE FROM YOUR DESK', '更多工具', '学习之外的校园信息与本机偏好设置。'));
  const links = el('div', 'more-grid'); for (const [title, description, pageName, glyph] of [['成绩记录', '查看已发布的学期成绩', 'grades', '▤'], ['校园卡', '读取校园卡余额和流水', 'card', '◉'], ['账户与设置', '登录、安全、主题与访问方式', 'settings', '⚙']] as const) { const card = button('', `go:${pageName}`, 'card more-card'); card.append(el('span', 'more-icon', glyph), el('strong', '', title), el('p', '', description), el('span', 'service-arrow', '→')); links.append(card); } page.append(links); return page;
}
function renderAuthPanel(): HTMLElement {
  const panel = el('section', 'card auth-panel'); panel.append(sectionTitle('连接学校账户', 'OFFICIAL SIGN-IN'));
  panel.append(el('p', 'muted', '优先在东北大学统一身份认证官方页面登录。密码认证可选择将续期凭据在本机加密保存。认证完成后，可手动刷新加密会话。'));
  const buttons = el('div', 'auth-actions'); buttons.append(button('打开学校官方登录页', 'cas', 'button primary'), button(state.pending ? '正在验证…' : '刷新已保存会话', 'refresh', 'button quiet')); panel.append(buttons);
  if (desktop) {
    const disclosure = el('details', 'password-disclosure'); disclosure.open = !!state.authChallenge; const summary = el('summary', '', '使用密码认证（仅在明确提交时发送）'); disclosure.append(summary);
    const warning = el('p', 'security-warning', '密码只通过本机 Tauri 命令提交，不写入浏览器存储、页面日志或示例数据。学校验证码/二次认证仍由官方流程决定。'); disclosure.append(warning);
    const form = el('form', 'login-form'); form.dataset.form = 'password';
    const userLabel = el('label', 'form-field'); userLabel.append(el('span', '', '学号 / 统一身份账号')); const user = el('input'); user.name = 'username'; user.autocomplete = 'username'; user.required = true; user.maxLength = 128; userLabel.append(user);
    const passLabel = el('label', 'form-field'); passLabel.append(el('span', '', '密码')); const pass = el('input'); pass.type = 'password'; pass.name = 'password'; pass.autocomplete = 'current-password'; pass.required = true; pass.maxLength = 256; passLabel.append(pass);
    const keepLabel = el('label', 'remember-row'); const keep = el('input'); keep.type = 'checkbox'; keep.checked = state.remember; keep.dataset.remember = 'true'; keepLabel.append(keep, el('span', '', '记住认证账号并允许自动续期（凭据仅在本机加密）')); form.append(keepLabel);
    form.append(userLabel, passLabel);
    if (state.captcha) { const captcha = el('div', 'captcha-row'); const image = el('img'); image.src = `data:image/png;base64,${state.captcha}`; image.alt = '学校登录验证码'; const input = el('input'); input.name = 'captcha'; input.required = true; input.autocomplete = 'off'; input.placeholder = '填写验证码'; input.setAttribute('aria-label', '填写验证码'); captcha.append(image, input, button('换一张', 'load-captcha', 'text-link')); form.append(captcha); }
    if (state.authChallenge || state.sms) { const second = el('div', 'second-auth'); second.append(el('p', '', state.sms?.maskedPhone ? `验证码已发送至 ${state.sms.maskedPhone}` : '学校要求额外身份验证。')); const smsInput = el('input'); smsInput.name = 'smsCode'; smsInput.inputMode = 'numeric'; smsInput.autocomplete = 'one-time-code'; smsInput.placeholder = '短信验证码'; smsInput.setAttribute('aria-label', '短信验证码'); second.append(smsInput, button(state.sms ? '提交短信验证码' : '获取短信验证码', state.sms ? 'submit-sms' : 'request-sms', 'button quiet')); form.append(second); }
    const submit = el('button', 'button primary', state.pending ? '正在提交…' : '安全提交认证'); submit.type = 'submit'; submit.disabled = state.pending; form.append(submit); disclosure.append(form); panel.append(disclosure);
  } else panel.append(el('p', 'inline-error', '密码认证仅可由受信任的桌面客户端调用。此浏览器预览不会收集凭据。'));
  if (state.local?.hasSession) panel.append(button('清除此设备会话', 'clear-session', 'button danger-outline'));
  return panel;
}
function preferenceRow(title: string, description: string, control: HTMLElement): HTMLElement {
  const row = el('div', 'preference-row'), copy = el('div'); copy.append(el('strong', '', title), el('small', '', description)); row.append(copy, control); return row;
}
function preferenceSelect(setting: string, value: string, options: readonly (readonly [string, string])[]): HTMLSelectElement {
  const select = el('select'); select.dataset.setting = setting;
  for (const [key, label] of options) { const option = el('option', '', label); option.value = key; option.selected = key === value; select.append(option); }
  return select;
}
function preferenceToggle(setting: string, checked: boolean, label: string): HTMLElement {
  const wrapper = el('label', 'preference-toggle'), input = el('input'); input.type = 'checkbox'; input.dataset.setting = setting; input.checked = checked; wrapper.append(input, el('span', '', label)); return wrapper;
}
async function refreshSystemAccent(): Promise<void> {
  if (!desktop || !mobileDevice || state.accent !== 'system') return;
  try {
    const result = await call('get_system_accent');
    if (/^#[0-9a-f]{6}$/i.test(result.accent)) { state.systemAccent = result.accent; render(); }
  } catch { /* Unsupported platform falls back to the NEU accent. */ }
}
function renderSettings(): HTMLElement {
  const page = el('div', 'page'); page.append(heading('PREFERENCES & SECURITY', '账户与设置', '控制本机登录会话、门户访问路径及界面显示方式。'));
  const row = el('div', 'settings-grid'); row.append(renderAuthPanel());
  const preferences = el('section', 'card preferences-card'); preferences.append(sectionTitle('工作台偏好', 'THIS DEVICE'));
  const accentOptions: readonly (readonly [string, string])[] = mobileDevice
    ? [['neu', '东大蓝'], ['teal', '青色'], ['green', '松绿'], ['violet', '紫罗兰'], ['amber', '琥珀'], ['rose', '玫瑰'], ['system', '系统动态色']]
    : [['neu', '东大蓝'], ['teal', '青色'], ['green', '松绿'], ['violet', '紫罗兰'], ['amber', '琥珀'], ['rose', '玫瑰']];
  preferences.append(
    preferenceRow('外观', '跟随操作系统或固定主题', preferenceSelect('theme', state.theme, [['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']])),
    preferenceRow('主题色', '选择强调色；移动设备可使用系统动态色', preferenceSelect('accent', state.accent, accentOptions)),
    preferenceRow('界面偏好', '选择控件与圆角风格', preferenceSelect('interface', state.interfaceStyle, [['auto', '自动'], ['ios', 'iOS 风格'], ['material', 'Material 风格']])),
    preferenceRow('辅助功能', '减少动效与放大界面', (() => { const toggles = el('div', 'preference-toggle-group'); toggles.append(preferenceToggle('reducedMotion', state.reducedMotion, '减少动态'), preferenceToggle('largeText', state.largeText, '大字体')); return toggles; })()),
  );
  const accessRow = el('div', 'preference-row'); const accessCopy = el('div'); accessCopy.append(el('strong', '', '校园服务访问方式'), el('small', '', '自动探测、校园网直连或 WebVPN；不会更改系统网络。')); const accessSelect = el('select'); accessSelect.dataset.setting = 'access'; for (const [value, label] of [['auto', '自动选择'], ['direct', '直接访问'], ['webvpn', 'WebVPN 网关']] as const) { const option = el('option', '', label); option.value = value; option.selected = value === state.access; accessSelect.append(option); } accessRow.replaceChildren(accessCopy, accessSelect); preferences.append(accessRow);
  const save = button('保存本机偏好', 'save-settings', 'button primary'); preferences.append(save); preferences.append(el('p', 'muted small', '主题、强调色与辅助功能设置仅保存在本机；访问方式提交给桌面端执行。')); row.append(preferences); page.append(row);
  const currentUser = profile();
  if (currentUser && (currentUser.name || currentUser.sid)) {
    const account = el('section', 'card account-profile'); account.append(sectionTitle('当前账户', 'ACCOUNT PROFILE'));
    const avatar = el('span', 'profile-avatar', (currentUser.name || currentUser.sid).slice(0, 1));
    const details = el('div', 'profile-row'), identity = el('div'); identity.append(el('strong', '', currentUser.name || '校园用户'), el('p', 'profile-subtitle', userDetails(currentUser)));
    if (currentUser.email) identity.append(el('p', 'profile-subtitle', currentUser.email));
    details.append(avatar, identity); account.append(details); page.append(account);
  }
  const privacy = el('section', 'card privacy-panel'); privacy.append(sectionTitle('浏览器数据与隐私', 'FIXED-SCRIPT COLLECTION'));
  privacy.append(el('p', 'muted', '只读取应用内置固定来源与固定字段；不会接受脚本文本、任意 URL 或页面代码作为采集参数。原始 Cookie 不回传到界面。'));
  const opts = el('div', 'privacy-options'); for (const [source, label] of [['cg', 'CG'], ['mooc', 'MOOC'], ['chaoxing', '学习通'], ['ecard', '校园卡']] as const) { const badge = el('span', 'privacy-chip', label); badge.dataset.source = source; opts.append(badge); } privacy.append(opts, button('查看固定采集范围', 'collection-info', 'text-link')); page.append(privacy);
  if (state.local?.syncError) page.append(el('div', 'notice error', `会话资料同步提示：${state.local.syncError}`)); return page;
}
function render(scrollTop = window.scrollY): void {
  virtualDirectory = null;
  document.documentElement.dataset.theme = effectiveTheme(); document.documentElement.dataset.themeMode = state.theme;
  document.documentElement.dataset.mode = state.mode; document.documentElement.dataset.accent = state.accent;
  document.documentElement.dataset.reducedMotion = String(state.reducedMotion); document.documentElement.dataset.textScale = state.largeText ? 'large' : 'normal';
  document.documentElement.dataset.interface = state.interfaceStyle;
  document.documentElement.style.setProperty('--accent', effectiveAccent());
  const rail = renderNav(); const column = el('div', 'main-column'); column.append(renderHeader());
  const main = el('main', 'main-content'); main.id = 'main-content'; main.tabIndex = -1; const banner = renderNotice(); if (banner) main.append(banner);
  const pages: Record<Page, () => HTMLElement> = { home: renderHome, schedule: renderSchedule, services: renderServices, learning: renderLearning, grades: renderGrades, card: renderCardPage, settings: renderSettings, more: renderMore };
  main.append(pages[state.page]()); const footer = el('footer', 'app-footer'); footer.append(el('span', '', '东北大学 · 自强不息，知行合一'), el('span', '', '本机优先 · 明示数据来源')); column.append(main, footer);
  const nav = renderMobileNav(); const shell = app.querySelector<HTMLElement>('.app-shell');
  if (shell) {
    // Leave navigation connected: moving it would drop keyboard focus and reset its transition.
    shell.querySelector('.desktop-rail')!.replaceWith(rail); shell.querySelector('.main-column')!.replaceWith(column);
  } else {
    const initialShell = el('div', 'app-shell'); initialShell.append(rail, column, nav); app.replaceChildren(initialShell);
  }
  // Measure the attached grid and install its spacers before restoring a saved scroll position.
  refreshServiceViewport();
  window.scrollTo({ top: scrollTop, behavior: 'instant' }); refreshLearningResults();
  scheduleServiceWindowRefresh();
}
async function refreshDashboard(): Promise<void> {
  if (!desktop || !liveReady()) { if (!desktop) notice('请在桌面应用连接学校账户后刷新门户数据。'); return; }
  const epoch = accountEpoch, scope = accountScope, generation = beginAccountRequest('dashboard');
  state.dashboard.status = 'loading'; state.dashboard.error = ''; render();
  try {
    const data = await call('portal_dashboard');
    if (!isCurrentAccountRequest(epoch, scope, 'dashboard', generation)) return;
    state.dashboard.data = data; state.dashboard.status = 'ready'; state.dashboard.error = '';
  } catch (error) {
    if (!isCurrentAccountRequest(epoch, scope, 'dashboard', generation)) return;
    state.dashboard.status = 'error'; state.dashboard.error = errText(error);
  }
  // The data remains available on navigation. Don't replace an unrelated page
  // (and its live form controls) just because a background request completed.
  if (['home', 'services', 'card', 'settings'].includes(state.page)) render();
}
async function loadWeek(): Promise<void> {
  if (!desktop || !liveReady()) { render(); return; }
  const key = state.page === 'home' ? 'todayWeek' : 'week';
  const startIso = weekStartOf(key === 'todayWeek' ? weekNumberOf(new Date()) : state.weekNumber);
  const epoch = accountEpoch, scope = accountScope, generation = beginAccountRequest(key);
  state[key].status = 'loading'; state[key].error = ''; render();
  try {
    const data = await call('portal_week', { startIso });
    if (!isCurrentAccountRequest(epoch, scope, key, generation)) return;
    state[key].data = parseWeekOccurrences(data); state[key].status = 'ready'; state[key].error = '';
  } catch (error) {
    if (!isCurrentAccountRequest(epoch, scope, key, generation)) return;
    state[key].status = 'error'; state[key].error = errText(error);
  }
  if (state.page === (key === 'todayWeek' ? 'home' : 'schedule')) render();
}
async function refreshSessionPage(request: number): Promise<void> {
  if (state.page === 'home') {
    const visit = pageVisit;
    await refreshDashboard();
    // Campus reads are serialized by the native session. Do not enqueue a
    // week for another page/account after the home visit that requested it ended.
    if (pageVisit === visit && isCurrentSessionRequest(request)) await loadWeek();
  } else if (state.page === 'schedule') await loadWeek();
  else if (state.page === 'grades') await loadGrades();
}
async function refreshLocal(): Promise<void> {
  if (!desktop) { notice('桌面认证与加密会话仅在 Windows Tauri 应用中启用。', 'info'); return; }
  const request = ++sessionRequestEpoch;
  setBusy(true);
  try {
    let incoming: LocalState;
    try { incoming = await call('capture_login_state'); }
    catch { incoming = await call('refresh_portal_session'); }
    if (!isCurrentSessionRequest(request)) return;
    hydrateLocal(incoming);
    state.notice = state.local?.syncError || (state.local?.hasSession ? '校园会话已安全刷新。' : '尚未发现有效会话，请在官方认证页完成登录。'); state.tone = state.local?.syncError ? 'error' : 'good';
    if (state.local?.hasSession) await refreshSessionPage(request);
  } catch (error) {
    if (!isCurrentSessionRequest(request)) return;
    state.notice = errText(error); state.tone = 'error';
  } finally { if (isCurrentSessionRequest(request)) setBusy(false); }
}
async function openCas(): Promise<void> {
  if (!desktop) { notice('浏览器预览不打开认证窗口；请在 Windows 桌面应用中登录。'); return; }
  try { await call('open_cas_login'); notice('学校官方认证页已打开。完成认证后点击“刷新校园数据”以安全读取会话。', 'good'); }
  catch (error) { notice(errText(error), 'error'); }
}
async function clearSession(): Promise<void> {
  if (!desktop || !window.confirm('清除此设备的加密会话，并关闭相关校园服务窗口？')) return;
  const request = ++sessionRequestEpoch;
  setBusy(true);
  try {
    const local = await call('clear_local_session');
    if (!isCurrentSessionRequest(request)) return;
    state.local = local; resetAccountData(); notice('本机加密会话已清除。', 'good');
  } catch (error) { if (isCurrentSessionRequest(request)) notice(errText(error), 'error'); }
  finally { if (isCurrentSessionRequest(request)) setBusy(false); }
}
async function loadGrades(fromBrowser = false): Promise<void> {
  if (state.mode === 'demo') { notice('离线示例不会读取教务成绩。'); return; }
  if (!desktop || !liveReady()) { notice('请先连接学校账户，再读取教务成绩。'); return; }
  const epoch = accountEpoch, scope = accountScope, generation = beginAccountRequest('grades');
  state.grades.status = 'loading'; state.grades.error = ''; render();
  try {
    const raw = fromBrowser
      ? await call('collect_browser_data', { label: state.serviceLabels.grades ?? '', target: 'grades', args: {} })
      : await call('portal_grades');
    if (!isCurrentAccountRequest(epoch, scope, 'grades', generation)) return;
    const report = mergeGradeReport(parseGradeReport(raw), state.grades.data?.semesters ?? []);
    state.grades.data = report; state.grades.status = 'ready'; state.grades.error = '';
  } catch (error) {
    if (!isCurrentAccountRequest(epoch, scope, 'grades', generation)) return;
    state.grades.status = 'error'; state.grades.error = errText(error);
  }
  render();
}
async function syncLearning(source: LearningSource): Promise<void> {
  if (state.mode === 'demo') { notice('离线示例不访问学习平台。退出示例模式后可手动同步。'); return; }
  if (!desktop) { notice('浏览器预览不读取 Cookie 或课程网站数据。请使用桌面应用。'); return; }
  if (!liveReady()) { notice('请先连接学校账户，再在相应学习平台完成官方登录。', 'error'); return; }
  const requestEpoch = accountEpoch, requestScope = accountScope, requestGeneration = beginAccountRequest(source);
  state.learningPlatform = source;
  const loading = source === 'cg' ? state.cg : (state.learningReports[source] ??= resource<LearningReport>());
  loading.status = 'loading'; loading.error = ''; render();
  try {
    const previous = source === 'mooc' ? state.learningReports.mooc?.data : undefined;
    const data = await call('collect_browser_data', { label: state.serviceLabels[source] ?? '', target: source, args: source === 'mooc' && previous ? { platform: source, previous } : { platform: source } });
    if (!isCurrentAccountRequest(requestEpoch, requestScope, source, requestGeneration)) return;
    if (source === 'cg') {
      const report = parseCGReport(data);
      state.cg.data = report; state.cg.status = 'ready'; state.cg.error = '';
      notice(report.warnings.length ? report.warnings.join('；') : '已读取 CG 作业与题目。', report.warnings.length ? 'info' : 'good');
    } else {
      const report = parseLearningReport(data, source);
      const previousReport = state.learningReports[source]?.data;
      const merged = mergeLearningReport(report, previousReport);
      const target = state.learningReports[source]!;
      target.data = merged; target.status = 'ready'; target.error = '';
      notice(report.warnings.length ? report.warnings.join('；') : '已读取该平台返回的数据。', report.warnings.length ? 'info' : 'good');
    }
  } catch (error) {
    if (!isCurrentAccountRequest(requestEpoch, requestScope, source, requestGeneration)) return;
    loading.status = 'error'; loading.error = errText(error);
    notice(loading.error, 'error');
  }
  render();
}
async function openService(name: string, url: string): Promise<void> {
  if (!url) { notice(`${name}没有可用的服务地址。`, 'error'); return; }
  if (!desktop) { notice('浏览器预览不会导航到校园服务；请在桌面应用中打开。'); return; }
  try {
    const label = await call('open_service', { name, url });
    const host = new URL(url).hostname.toLowerCase();
    const source: BrowserSource | null = host === 'jwxt.neu.edu.cn' ? 'grades' : host.includes('neucsecg') || /\bCG\b/i.test(name) ? 'cg' : host.includes('icourse163') || /MOOC/i.test(name) ? 'mooc' : host.includes('chaoxing') || /学习通/.test(name) ? 'chaoxing' : host.includes('ecard') || /一卡通/.test(name) ? 'ecard' : null;
    if (source) state.serviceLabels[source] = label;
    notice(`已在服务窗口打开：${name}`, 'good');
  }
  catch (error) { notice(errText(error), 'error'); }
}
async function cardAction(open = false, requestedMonth = state.cardMonth): Promise<void> {
  if (open) { const service = services.find(s => /一卡通/.test(s.name)); if (service) await openService(service.name, service.url); return; }
  if (state.mode === 'demo') { notice('离线示例不会读取校园卡账户。'); return; }
  if (!desktop || !liveReady()) { notice('请在桌面应用登录校园卡官方页面后再同步。', 'error'); return; }
  const who = state.local?.profile ? parsePortalUser(state.local.profile) : null;
  const accountKey = who?.uid || who?.sid || '';
  if (!accountKey) { notice('尚未确认当前校园账号，无法安全合并校园卡缓存。', 'error'); return; }
  const epoch = accountEpoch, scope = accountScope, generation = beginAccountRequest('card');
  state.card.status = 'loading'; state.card.error = ''; render();
  try {
    const month = requestedMonth;
    const report = await call('collect_browser_data', { label: state.serviceLabels.ecard ?? '', target: 'card', args: { month } });
    if (!isCurrentAccountRequest(epoch, scope, 'card', generation) || accountKey !== scope) return;
    const nextState = mergeCardReport({ balance: report.balance ?? null, bills: report.bills ?? null, month: report.month ?? month, truncated: report.truncated ?? false, warnings: report.warnings ?? [] }, accountKey, state.card.data);
    if (!nextState.balance && !nextState.months[month]) throw new Error(report.warnings?.join('；') || '校园卡页面没有返回有效数据。');
    state.card.data = nextState;
    state.card.status = 'ready'; state.card.error = ''; notice(nextState.warnings.length ? nextState.warnings.join('；') : '校园卡数据已更新。', nextState.warnings.length ? 'info' : 'good');
  } catch (error) {
    if (!isCurrentAccountRequest(epoch, scope, 'card', generation)) return;
    state.card.status = 'error'; state.card.error = errText(error); notice(state.card.error, 'error');
  }
  render();
}
async function loadCaptcha(request = sessionRequestEpoch): Promise<void> {
  if (!desktop) return;
  try {
    const captcha = await call('second_auth_captcha');
    if (!isCurrentSessionRequest(request)) return;
    state.captcha = captcha; state.authChallenge = 'second-auth'; render();
  } catch (error) { if (isCurrentSessionRequest(request)) notice(errText(error), 'error'); }
}
async function passwordAuth(form: HTMLFormElement): Promise<void> {
  if (!desktop) return;
  const values = new FormData(form); const username = String(values.get('username') ?? '').trim(); const password = String(values.get('password') ?? '');
  if (!username || !password) { notice('请填写账号和密码。', 'error'); return; }
  const request = ++sessionRequestEpoch;
  setBusy(true);
  try {
    const result = await call('authenticate_password', { username, password, remember: state.remember });
    if (!isCurrentSessionRequest(request)) return;
    const outcome = result.result;
    const requiresSecondFactor = typeof outcome !== 'string' && outcome.requiresSecondAuth === true;
    hydrateLocal(result.state);
    state.captcha = null; state.sms = null; state.authChallenge = '';
    if (requiresSecondFactor) { const message = typeof outcome === 'string' ? '' : outcome.message ?? ''; state.authChallenge = 'second-auth'; state.notice = message || '需要完成学校二次验证。'; state.tone = 'info'; await loadCaptcha(request); }
    else { const message = typeof outcome === 'string' ? '' : outcome.message ?? ''; state.notice = message || '认证请求已完成。'; state.tone = 'good'; }
  } catch (error) { if (isCurrentSessionRequest(request)) notice(errText(error), 'error'); }
  finally { if (isCurrentSessionRequest(request)) setBusy(false); }
}
async function requestSms(): Promise<void> {
  const code = document.querySelector<HTMLInputElement>('input[name="captcha"]')?.value.trim() ?? '';
  if (!code) { notice('请先填写学校图形验证码。', 'error'); return; }
  const request = ++sessionRequestEpoch;
  setBusy(true);
  try { await call('request_second_auth_sms', { code }); if (isCurrentSessionRequest(request)) { state.sms = {}; notice('短信验证码请求已提交。', 'good'); } }
  catch (error) { if (isCurrentSessionRequest(request)) notice(errText(error), 'error'); }
  finally { if (isCurrentSessionRequest(request)) setBusy(false); }
}
async function submitSms(): Promise<void> {
  const code = document.querySelector<HTMLInputElement>('input[name="smsCode"]')?.value.trim();
  if (!code || !state.authChallenge) { notice('请填写短信验证码。', 'error'); return; }
  const request = ++sessionRequestEpoch;
  setBusy(true);
  try {
    const result = await call('submit_second_auth_sms', { code, remember: state.remember });
    if (!isCurrentSessionRequest(request)) return;
    hydrateLocal(result.state); state.captcha = null; state.sms = null; state.authChallenge = ''; notice('二次认证完成。', 'good');
  } catch (error) { if (isCurrentSessionRequest(request)) notice(errText(error), 'error'); }
  finally { if (isCurrentSessionRequest(request)) setBusy(false); }
}
async function saveSettings(): Promise<void> {
  if (!desktop) {
    const preferences = { theme: state.theme, accent: state.accent, reducedMotion: state.reducedMotion, largeText: state.largeText, interfaceStyle: state.interfaceStyle };
    localStorage.setItem('neu-workstation-preferences', JSON.stringify(preferences));
    localStorage.setItem('neu-workstation-theme', state.theme);
    notice('本机偏好已保存。'); return;
  }
  const epoch = accountEpoch, scope = accountScope, sessionEpoch = sessionRequestEpoch;
  setBusy(true); try {
    const saved = await call('save_data', { data: { preferences: { theme: state.theme, accent: state.accent, reducedMotion: state.reducedMotion, largeText: state.largeText, interfaceStyle: state.interfaceStyle } } });
    if (!isCurrentIdentityRequest(epoch, scope)) return;
    hydrateLocal(saved);
    const afterSaveEpoch = accountEpoch, afterSaveScope = accountScope;
    const result = await call('set_access_mode', { mode: state.access });
    if (!isCurrentIdentityRequest(afterSaveEpoch, afterSaveScope)) return;
    hydrateLocal(result); state.access = result.accessMode ?? state.access; state.vpnOn = result.vpnOn ?? state.access === 'webvpn'; notice('本机偏好已保存。', 'good');
  } catch (error) { if (sessionEpoch === sessionRequestEpoch) notice(errText(error), 'error'); }
  finally { if (sessionEpoch === sessionRequestEpoch) setBusy(false); }
}
async function persistEvents(events: PlannerEvent[]): Promise<void> {
  if (!desktop) {
    localStorage.setItem('neu-workstation-events', JSON.stringify(events));
    state.events = events;
    return;
  }
  const epoch = accountEpoch, scope = accountScope;
  const saved = await call('save_data', { data: { events } });
  if (!isCurrentIdentityRequest(epoch, scope)) return;
  hydrateLocal(saved);
  state.events = events;
}
function parseClock(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes <= 23 * 60 + 59 ? minutes : null;
}
async function addPlannerEvent(form: HTMLFormElement): Promise<void> {
  const values = new FormData(form);
  const name = String(values.get('name') ?? '').trim();
  let dateIso = String(values.get('dateIso') ?? '').trim();
  try { dateIso = isoDate(dateIso); } catch { dateIso = ''; }
  const startMinutes = parseClock(String(values.get('start') ?? ''));
  const endMinutes = parseClock(String(values.get('end') ?? ''));
  if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso) || startMinutes === null || endMinutes === null || endMinutes <= startMinutes) {
    notice('请填写有效的日程名称、日期和时间范围。', 'error');
    return;
  }
  const event = createPlannerEvent({
    id: globalThis.crypto?.randomUUID?.() ?? `local-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    name, dateIso, startMinutes, endMinutes,
    room: String(values.get('room') ?? '').trim(), kind: values.get('kind') === 'exam' ? 'exam' : 'custom',
  });
  setBusy(true);
  try {
    await persistEvents([...state.events, event]);
    const changedWeek = weekNumberOf(dateIso) !== state.weekNumber;
    selectScheduleDate(dateIso);
    notice('本地日程已添加。', 'good');
    if (changedWeek && state.mode === 'live') await loadWeek();
  } catch (error) {
    notice(errText(error), 'error');
  } finally { setBusy(false); }
}
async function deletePlannerEvent(id: string): Promise<void> {
  if (!id) return;
  const next = state.events.filter(event => event.id !== id);
  if (next.length === state.events.length) return;
  setBusy(true);
  try { await persistEvents(next); state.selectedScheduleEvent = state.selectedScheduleEvent?.plannerEventId === id ? null : state.selectedScheduleEvent; notice('本地日程已删除。', 'good'); }
  catch (error) { notice(errText(error), 'error'); }
  finally { setBusy(false); }
}
function loadBrowserEvents(): PlannerEvent[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem('neu-workstation-events') ?? '[]');
    return Array.isArray(raw) ? raw.map(parsePlannerEvent).filter(event => event.id && event.name && /^\d{4}-\d{2}-\d{2}$/.test(event.dateIso)) : [];
  } catch { return []; }
}
function selectScheduleDate(raw: string): boolean {
  try {
    const date = isoDate(raw), week = weekNumberOf(date);
    if (week !== state.weekNumber) {
      beginAccountRequest('week');
      const cached = state.local?.data?.weekCache?.[weekStartOf(week)] ?? state.local?.data?.weekCache?.[String(week)];
      state.week = state.mode === 'live' && cached ? { status: 'ready', data: parseWeekOccurrences(cached), error: '' } : resource();
    }
    if (date !== state.selectedDate) state.selectedScheduleEvent = null;
    state.weekNumber = week; state.selectedDate = date;
    return true;
  } catch { notice('请选择有效日期。', 'error'); return false; }
}
function moveWeek(delta: number): void { selectScheduleDate(addDays(state.selectedDate, 7 * delta)); }
function toggleDemo(): void {
  sessionRequestEpoch++;
  state.pending = false; state.captcha = null; state.sms = null; state.authChallenge = '';
  if (state.mode === 'demo') { state.mode = 'live'; resetAccountData(accountScope); state.weekNumber = weekNumberOf(new Date()); state.selectedDate = isoDate(new Date()); state.notice = '已退出离线示例。门户数据需要主动刷新。'; state.tone = 'info'; }
  else { state.mode = 'demo'; resetAccountData(accountScope); state.weekNumber = anchorWeekNumber; state.selectedDate = '2026-10-26'; state.notice = '离线示例已开启：数据来自随包演示快照，不是账号实时信息。'; state.tone = 'info'; }
  render();
}
app.addEventListener('keydown', event => {
  if (!(event.target instanceof HTMLButtonElement) || !event.target.matches('.virtual-service-grid [data-catalog-item][data-result-index]')) return;
  const grid = event.target.closest<HTMLElement>('.virtual-service-grid');
  if (!grid || !virtualDirectory || grid !== virtualDirectory.grid) return;
  const rows = virtualDirectory.rows, columns = window.innerWidth <= 560 ? 1 : window.innerWidth <= 1140 ? 2 : 3;
  const current = Number(event.target.dataset.resultIndex);
  const tabTarget = event.key === 'Tab' ? current + (event.shiftKey ? -1 : 1) : -1;
  if (tabTarget >= 0 && tabTarget < rows.length) { event.preventDefault(); focusVirtualService(tabTarget, grid, rows); return; }
  const next = event.key === 'ArrowRight' ? current + 1
    : event.key === 'ArrowLeft' ? current - 1
      : event.key === 'ArrowDown' ? current + columns
        : event.key === 'ArrowUp' ? current - columns
          : event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : current;
  if (next === current || next < 0 || next >= rows.length) return;
  event.preventDefault(); focusVirtualService(next, grid, rows);
});
app.addEventListener('input', event => {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.dataset.learningSearch) { state.learningQuery = target.value; refreshLearningResults(); return; }
  if (!(target instanceof HTMLInputElement) || !target.dataset.search) return;
  if (event instanceof InputEvent && event.isComposing) return;
  state.query = target.value; syncSearchInputs(); const selection = target.selectionStart; refreshServiceFilters(); target.focus(); if (selection !== null) target.setSelectionRange(selection, selection);
});
app.addEventListener('compositionend', event => {
  const target = event.target; if (!(target instanceof HTMLInputElement) || !target.dataset.search) return;
  state.query = target.value; syncSearchInputs(); refreshServiceFilters(); target.focus(); target.setSelectionRange(target.value.length, target.value.length);
});
app.addEventListener('change', event => {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.dataset.remember) { state.remember = target.checked; return; }
  if (target instanceof HTMLInputElement && target.dataset.setting === 'vpn') { state.vpnOn = target.checked; render(); return; }
  if (target instanceof HTMLInputElement && target.dataset.setting === 'reducedMotion') { state.reducedMotion = target.checked; render(); return; }
  if (target instanceof HTMLInputElement && target.dataset.setting === 'largeText') { state.largeText = target.checked; render(); return; }
  if (!(target instanceof HTMLSelectElement)) return;
  if (target.dataset.setting === 'theme') { state.theme = target.value as 'light' | 'dark' | 'system'; render(); }
  if (target.dataset.setting === 'accent') { state.accent = target.value as typeof state.accent; state.systemAccent = ''; render(); void refreshSystemAccent(); }
  if (target.dataset.setting === 'interface') { state.interfaceStyle = target.value as typeof state.interfaceStyle; render(); }
  if (target.dataset.setting === 'access') { state.access = target.value as AccessMode; }
});
app.addEventListener('submit', event => {
  const form = event.target;
  if (form instanceof HTMLFormElement && form.dataset.form === 'planner') { event.preventDefault(); void addPlannerEvent(form); return; }
  if (!(form instanceof HTMLFormElement) || form.dataset.form !== 'password') return;
  event.preventDefault(); void passwordAuth(form);
});
app.addEventListener('click', async event => {
  const target = event.target; if (!(target instanceof Element)) return;
  const nav = target.closest<HTMLElement>('[data-action]'); if (!nav) return;
  const action = nav.dataset.action ?? '';
  if (action.startsWith('go:')) { const page = action.slice(3) as Page; if (['home','schedule','services','learning','grades','card','settings','more'].includes(page)) go(page); return; }
  if (action.startsWith('category:')) { state.category = action.slice(9); refreshServiceFilters(); return; }
  if (action.startsWith('hot-search:')) { state.query = action.slice(11); syncSearchInputs(); refreshServiceFilters(); return; }
  if (action === 'smart-search') { await openService('学校智慧搜索', smartSearchUrl(state.query)); return; }
  if (action.startsWith('service:')) { await openService(nav.dataset.name ?? action.slice(8), nav.dataset.url ?? ''); return; }
  if (action.startsWith('learning-platform:')) { const platform = action.slice(18) as LearningPlatform; if (['cg', 'mooc', 'chaoxing'].includes(platform)) { state.learningPlatform = platform; render(); } return; }
  if (action.startsWith('learning-filter:')) { const filter = action.slice(16) as typeof state.learningFilter; if (['all', 'pending', 'completed', 'overdue'].includes(filter)) { state.learningFilter = filter; render(); } return; }
  if (action.startsWith('learning-course:')) { await openService('课程', action.slice(16)); return; }
  if (action.startsWith('learning-problem:')) { await openService('学习任务', action.slice(17)); return; }
  if (action.startsWith('learning-open:')) { const platform = action.slice(14) as LearningPlatform; const url = learningPlatforms[platform].entryUrl; await openService(learningPlatforms[platform].title, url); return; }
  if (action.startsWith('learning-sync:')) { const source = action.slice(14); if (source === 'cg' || source === 'mooc' || source === 'chaoxing') await syncLearning(source); return; }
  switch (action) {
    case 'toggle-demo': toggleDemo(); break;
    case 'theme': state.theme = effectiveTheme() === 'light' ? 'dark' : 'light'; render(); break;
    case 'dismiss-notice': state.notice = ''; render(); break;
    case 'cas': await openCas(); break;
    case 'refresh': await refreshLocal(); break;
    case 'clear-session': await clearSession(); break;
    case 'refresh-dashboard': await refreshDashboard(); break;
    case 'load-week': await loadWeek(); break;
    case 'load-grades': await loadGrades(); break;
    case 'grades-open': await openService('教务成绩', 'https://jwxt.neu.edu.cn/jwapp/sys/homeapp/'); break;
    case 'grades-browser-sync': await loadGrades(true); break;
  case 'schedule-view': scheduleView = scheduleView === 'days' ? 'periods' : 'days'; render(); break;
    case 'week-prev': moveWeek(-1); if (state.mode === 'live') await loadWeek(); else render(); break;
    case 'week-next': moveWeek(1); if (state.mode === 'live') await loadWeek(); else render(); break;
    case 'week-now': selectScheduleDate(state.mode === 'demo' ? addDays(anchorWeekStart, 1) : isoDate(new Date())); if (state.mode === 'live') await loadWeek(); else render(); break;
    case 'card-open': await cardAction(true); break;
    case 'card-sync': await cardAction(); break;
    case 'card-month-prev': if (state.cardMonth > '2000-01') state.cardMonth = shiftCardMonth(state.cardMonth, -1); render(); break;
    case 'card-month-next': if (state.cardMonth < monthNow()) state.cardMonth = shiftCardMonth(state.cardMonth, 1); render(); break;
    case 'load-captcha': await loadCaptcha(); break;
    case 'request-sms': await requestSms(); break;
    case 'submit-sms': await submitSms(); break;
    case 'save-settings': await saveSettings(); break;
    case 'add-event': { const form = nav.closest<HTMLFormElement>('form[data-form="planner"]'); if (form) { /* submit handles this button */ } break; }
    case 'delete-event': await deletePlannerEvent(nav.dataset.id ?? ''); break;
    case 'collection-info': notice('固定采集：CG 作业状态；MOOC / 学习通课程与任务；校园卡余额与指定月份流水。界面不执行任意脚本，也不接收任意来源地址。'); break;
      default: break;
  }
});
window.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); document.querySelector<HTMLInputElement>('input[data-search="true"]')?.focus(); }
  if (event.key === '/' && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) { event.preventDefault(); document.querySelector<HTMLInputElement>('input[data-search="true"]')?.focus(); }
  if (event.key === 'Escape' && state.notice) { state.notice = ''; render(); }
});
try {
  const preferences = JSON.parse(localStorage.getItem('neu-workstation-preferences') ?? 'null') as unknown;
  if (preferences) applyPreferences(preferences);
  else if (localStorage.getItem('neu-workstation-theme') === 'dark') state.theme = 'dark';
} catch { /* Storage may be disabled in preview. */ }
if (!desktop) state.events = loadBrowserEvents();
systemColorScheme.addEventListener('change', () => { if (state.theme === 'system') render(); });
window.addEventListener('scroll', scheduleServiceWindowRefresh, { passive: true });
window.addEventListener('resize', scheduleServiceWindowRefresh, { passive: true });
render();
if (desktop) {
  const startupRequest = ++sessionRequestEpoch;
  void call('load_local_state').then(async incoming => {
    if (!isCurrentSessionRequest(startupRequest)) return;
    hydrateLocal(incoming); state.loadingLocal = false; render(); void refreshSystemAccent();
    if (incoming.hasSession) {
      try {
        const refreshed = await call('refresh_portal_session');
        if (!isCurrentSessionRequest(startupRequest)) return;
        hydrateLocal(refreshed); render();
        await refreshSessionPage(startupRequest);
      } catch (error) {
        if (!isCurrentSessionRequest(startupRequest)) return;
        state.notice = `本机资料已显示，后台会话刷新未完成：${errText(error)}`; state.tone = 'error'; render();
      }
    }
  }).catch(error => {
    if (!isCurrentSessionRequest(startupRequest)) return;
    state.loadingLocal = false; state.notice = `读取本地加密会话失败：${errText(error)}`; state.tone = 'error'; render();
  });
} else {
  state.loadingLocal = false; render();
}
