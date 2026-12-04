import { invoke, isTauri } from '@tauri-apps/api/core';
import './style.css';
import catalog from './services.json';

type Service = { name: string; url: string; category: string; kind: '应用' | '服务' };
type Profile = {
  uid: string; name: string; xgh: string; identity: string;
  depart: string; email: string; avatar: string;
};
type LocalState = { has_session: boolean; profile: Profile | null; sync_error?: string | null };
type Preferences = { favorites: string[]; recent: string[] };
type Page = 'home' | 'services' | 'favorites';

const services = catalog as Service[];
const root = document.querySelector<HTMLDivElement>('#app')!;
const desktop = isTauri();
const PREFERENCES_KEY = 'neu-portal:preferences:v1';
const serviceNames = new Set(services.map((service) => service.name));
const searchIndex = new Map(services.map((service) => [
  service,
  `${service.name} ${service.category} ${service.kind}`.toLocaleLowerCase('zh-CN'),
]));
let activePage: Page = 'home';
let query = '';
let selectedCategory = '全部';
let localState: LocalState = { has_session: false, profile: null };
let preferences = loadPreferences();
let notice = '';
let noticeTone: 'info' | 'good' | 'error' = 'info';
let busy = false;

const featuredNames = ['教务系统（新）', '办事大厅', '缴费服务大厅', '邮件系统', '一卡通系统', '图书馆系统'];
const featured = featuredNames.map((name) => services.find((item) => item.name === name)).filter((item): item is Service => Boolean(item));
const categories = ['全部', ...new Set(services.map((service) => service.category))];

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function glyph(category: string): string {
  if (/教学|学习/.test(category)) return '學';
  if (/财务|资产/.test(category)) return '¥';
  if (/公共|校园生活/.test(category)) return '◎';
  if (/科研/.test(category)) return '研';
  if (/办公|人事/.test(category)) return '文';
  return '東';
}

function showNotice(message: string, tone: typeof noticeTone = 'info'): void {
  notice = message;
  noticeTone = tone;
  render();
  if (message) window.setTimeout(() => {
    if (notice === message) { notice = ''; render(); }
  }, 6200);
}

function loadPreferences(): Preferences {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? 'null');
    if (!parsed || typeof parsed !== 'object') return { favorites: [], recent: [] };
    const value = parsed as Record<string, unknown>;
    const validNames = (items: unknown, limit: number): string[] => {
      if (!Array.isArray(items)) return [];
      return [...new Set(items.filter((item): item is string => typeof item === 'string' && serviceNames.has(item)))].slice(0, limit);
    };
    return { favorites: validNames(value.favorites, services.length), recent: validNames(value.recent, 8) };
  } catch {
    return { favorites: [], recent: [] };
  }
}

function savePreferences(next: Preferences): boolean {
  try {
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(next));
    preferences = next;
    return true;
  } catch {
    return false;
  }
}

function serviceButton(service: Service, compact = false): HTMLButtonElement {
  const button = node('button', `service-card${compact ? ' compact' : ''}`);
  button.type = 'button';
  button.dataset.url = service.url;
  button.dataset.name = service.name;
  button.setAttribute('aria-label', `在独立窗口打开 ${service.name}`);
  const emblem = node('span', 'service-emblem', glyph(service.category));
  emblem.setAttribute('aria-hidden', 'true');
  const text = node('span', 'service-copy');
  text.append(node('strong', '', service.name), node('small', '', service.category));
  const arrow = node('span', 'service-arrow', '↗');
  arrow.setAttribute('aria-hidden', 'true');
  button.append(emblem, text, arrow);
  return button;
}

function serviceEntry(service: Service, compact = false): HTMLElement {
  const entry = node('div', 'service-entry');
  entry.append(serviceButton(service, compact));
  const favorite = preferences.favorites.includes(service.name);
  const toggle = node('button', `favorite-toggle${favorite ? ' selected' : ''}`, favorite ? '★' : '☆');
  toggle.type = 'button';
  toggle.dataset.action = 'favorite';
  toggle.dataset.name = service.name;
  toggle.setAttribute('aria-label', `${favorite ? '取消收藏' : '收藏'} ${service.name}`);
  toggle.setAttribute('aria-pressed', String(favorite));
  toggle.title = favorite ? '取消收藏' : '收藏服务';
  entry.append(toggle);
  return entry;
}

function toggleFavorite(name: string): void {
  if (!serviceNames.has(name)) return;
  const next = new Set(preferences.favorites);
  if (next.has(name)) next.delete(name);
  else next.add(name);
  if (!savePreferences({ ...preferences, favorites: [...next] })) {
    showNotice('本地存储不可用，收藏未保存。', 'error');
    return;
  }
  render();
}

function recordRecent(name: string): void {
  if (!serviceNames.has(name)) return;
  const recent = [name, ...preferences.recent.filter((item) => item !== name)].slice(0, 8);
  if (!savePreferences({ ...preferences, recent })) showNotice('服务已打开，但最近使用记录未能保存。', 'error');
}

function navButton(label: string, page: Page, glyphText: string): HTMLButtonElement {
  const button = node('button', `nav-link${activePage === page ? ' active' : ''}`);
  button.type = 'button';
  button.dataset.page = page;
  button.append(node('span', 'nav-glyph', glyphText), node('span', '', label));
  return button;
}

function renderTopbar(): HTMLElement {
  const topbar = node('header', 'topbar');
  const search = node('label', 'searchbox');
  const searchGlyph = node('span', 'search-glyph', '⌕');
  searchGlyph.setAttribute('aria-hidden', 'true');
  const input = node('input');
  input.type = 'search';
  input.placeholder = '搜索校园服务、系统名称…';
  input.value = query;
  input.setAttribute('aria-label', '搜索校园服务');
  const updateSearch = () => {
    query = input.value;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    render();
    const next = document.querySelector<HTMLInputElement>('.searchbox input');
    next?.focus();
    if (start !== null && end !== null) next?.setSelectionRange(start, end);
  };
  input.addEventListener('input', (event) => {
    if (!(event instanceof InputEvent) || !event.isComposing) updateSearch();
  });
  input.addEventListener('compositionend', updateSearch);
  search.append(searchGlyph, input, node('kbd', '', 'Ctrl K'));
  const actions = node('div', 'top-actions');
  const status = node('span', `sync-state${localState.has_session ? ' online' : ''}`);
  status.append(node('i'), node('span', '', localState.has_session ? '会话已加密保存' : '本地浏览'));
  actions.append(status);
  topbar.append(search, actions);
  return topbar;
}

function renderProfile(): HTMLElement {
  const card = node('section', 'profile-card');
  const head = node('div', 'profile-heading');
  const portrait = node('div', 'portrait');
  const crest = node('img');
  crest.src = '/assets/neu_crest.png';
  crest.alt = '东北大学校徽';
  portrait.append(crest);
  const identify = node('div', 'profile-identify');
  const profile = localState.profile;
  identify.append(node('span', 'eyebrow', profile ? 'WELCOME BACK' : 'CAMPUS IDENTITY'));
  identify.append(node('h2', '', profile?.name || '欢迎来到东大'));
  identify.append(node('p', 'profile-subtitle', profile ? [profile.xgh, profile.identity].filter(Boolean).join(' · ') || '认证资料已保存在本机' : '使用学校统一身份认证登录'));
  head.append(portrait, identify);
  card.append(head);
  if (profile?.depart) card.append(node('p', 'department', profile.depart));
  card.append(node('p', 'security-copy', '登录在学校官方页面完成。登录信息加密保存在这台电脑，客户端不收集密码。'));
  const actions = node('div', 'profile-actions');
  const login = node('button', 'button primary', profile ? '重新认证' : '学校统一认证');
  login.type = 'button'; login.dataset.action = 'login'; login.disabled = busy;
  const sync = node('button', 'button secondary', busy ? '正在验证…' : '同步登录状态');
  sync.type = 'button'; sync.dataset.action = 'sync'; sync.disabled = busy || !desktop;
  actions.append(login, sync);
  card.append(actions);
  if (localState.has_session) {
    const clear = node('button', 'text-button', '清除此设备的加密会话');
    clear.type = 'button'; clear.dataset.action = 'clear'; clear.disabled = busy;
    card.append(clear);
  }
  return card;
}

function renderHero(): HTMLElement {
  const hero = node('section', 'hero');
  const copy = node('div', 'hero-copy');
  copy.append(node('span', 'eyebrow hero-eyebrow', 'NORTHEASTERN UNIVERSITY · 1923'));
  copy.append(node('h1', '', '一站抵达，\n东大日常。'));
  copy.append(node('p', '', '把学习、办事与校园生活，收进一个安静而可靠的起点。服务目录可离线检索；需要认证时，再前往学校官方登录页。'));
  const cta = node('button', 'hero-cta', '探索校园服务');
  cta.type = 'button'; cta.dataset.page = 'services';
  copy.append(cta);
  const ornament = node('div', 'hero-mark');
  ornament.append(node('span', 'mark-ring'), node('span', 'mark-number', 'NEU'), node('span', 'mark-caption', '自强不息 · 知行合一'));
  hero.append(copy, ornament);
  return hero;
}

function renderFeatured(): HTMLElement {
  const section = node('section', 'content-section');
  const heading = node('div', 'section-heading');
  const title = node('div');
  title.append(node('span', 'eyebrow', 'QUICK ACCESS'), node('h2', '', '常用服务'));
  const more = node('button', 'text-link', '全部服务 →');
  more.type = 'button'; more.dataset.page = 'services';
  heading.append(title, more);
  const grid = node('div', 'featured-grid');
  for (const service of featured) grid.append(serviceEntry(service, true));
  section.append(heading, grid);
  return section;
}

function renderRecent(): HTMLElement | null {
  if (!preferences.recent.length) return null;
  const section = node('section', 'content-section');
  const heading = node('div', 'section-heading');
  const title = node('div');
  title.append(node('span', 'eyebrow', 'RECENTLY USED'), node('h2', '', '最近使用'));
  const more = node('button', 'text-link', '管理收藏 →');
  more.type = 'button'; more.dataset.page = 'favorites';
  heading.append(title, more);
  const grid = node('div', 'featured-grid');
  for (const name of preferences.recent) {
    const service = services.find((item) => item.name === name);
    if (service) grid.append(serviceEntry(service, true));
  }
  section.append(heading, grid);
  return section;
}

function renderCatalog(): HTMLElement {
  const section = node('section', 'content-section catalog-section');
  const items = filteredServices();
  const heading = node('div', 'section-heading');
  const title = node('div');
  let label = '校园服务目录';
  if (query) label = `“${query}” 的匹配结果`;
  else if (activePage === 'favorites') label = '我的收藏';
  else if (activePage === 'services') label = '全部服务';
  const directoryLabel = activePage === 'favorites' ? 'SAVED SERVICES' : 'DIRECTORY';
  title.append(node('span', 'eyebrow', directoryLabel), node('h2', '', label));
  heading.append(title, node('span', 'result-count', `${items.length} 项`));
  const filters = node('div', 'category-filter');
  for (const category of categories) {
    const chip = node('button', `category-chip${selectedCategory === category ? ' selected' : ''}`, category);
    chip.type = 'button'; chip.dataset.category = category;
    filters.append(chip);
  }
  const groups = new Map<string, Service[]>();
  for (const item of items) {
    let group = groups.get(item.category);
    if (!group) { group = []; groups.set(item.category, group); }
    group.push(item);
  }
  const list = node('div', 'service-groups');
  for (const [category, group] of groups) {
    const groupElement = node('section', 'service-group');
    const groupHeading = node('div', 'group-heading');
    groupHeading.append(node('span', 'group-emblem', glyph(category)), node('h3', '', category), node('span', 'group-count', String(group.length).padStart(2, '0')));
    const groupGrid = node('div', 'service-grid');
    for (const item of group) groupGrid.append(serviceEntry(item));
    groupElement.append(groupHeading, groupGrid);
    list.append(groupElement);
  }
  if (!items.length) {
    const message = activePage === 'favorites' && !query && selectedCategory === '全部'
      ? '还没有收藏服务。前往服务大厅，点选服务卡片上的星标即可收藏。'
      : '没有找到匹配服务，试试更短的关键词。';
    list.append(node('div', 'empty-state', message));
  }
  section.append(heading, filters, list);
  return section;
}

function filteredServices(): Service[] {
  const normalized = query.trim().toLocaleLowerCase('zh-CN');
  const source = activePage === 'favorites'
    ? services.filter((service) => preferences.favorites.includes(service.name))
    : services;
  return source.filter((service) => {
    const matchesCategory = selectedCategory === '全部' || service.category === selectedCategory;
    const matchesQuery = !normalized || (searchIndex.get(service)?.includes(normalized) ?? false);
    return matchesCategory && matchesQuery;
  });
}

function render(): void {
  const shell = node('div', 'shell');
  const rail = node('aside', 'rail');
  const brand = node('a', 'brand');
  brand.href = '#home';
  brand.dataset.page = 'home';
  const logo = node('img'); logo.src = '/assets/neu_crest.png'; logo.alt = '';
  brand.append(logo, node('span', 'brand-word', 'NEU'));
  rail.append(brand);
  const nav = node('nav', 'primary-nav');
  nav.append(
    node('span', 'rail-caption', '工作台'),
    navButton('首页', 'home', '⌂'),
    navButton('服务大厅', 'services', '◫'),
    navButton('收藏夹', 'favorites', '☆'),
  );
  rail.append(nav);
  const railBottom = node('div', 'rail-bottom');
  railBottom.append(node('span', 'campus-seal', '1923'), node('span', 'rail-motto', '知行合一'));
  rail.append(railBottom);

  const main = node('main', 'main-column');
  main.append(renderTopbar());
  const content = node('div', 'page-content');
  if (notice) {
    const banner = node('div', `notice ${noticeTone}`, notice);
    content.append(banner);
  }
  if (activePage === 'home' && !query) {
    content.append(renderHero());
    const overview = node('div', 'overview-grid');
    overview.append(renderProfile());
    const note = node('aside', 'note-card');
    note.append(node('span', 'eyebrow', 'LOCAL FIRST'), node('h2', '', '从这里，\n开始一天。'), node('p', '', '课程、办事与校园服务在独立窗口中打开，关闭后仍可回到这里继续查找。'), node('span', 'note-index', 'NEU / DESKTOP 01'));
    overview.append(note);
    content.append(overview, renderFeatured());
    const recent = renderRecent();
    if (recent) content.append(recent);
    content.append(renderCatalog());
  } else {
    const heading = node('div', 'page-intro');
    let pageTitle = '校园服务目录';
    let pageDescription = '搜索本地服务目录；选择条目后在独立校园服务窗口打开。';
    let pageEyebrow = 'CAMPUS DIRECTORY';
    if (activePage === 'services') pageTitle = '服务大厅';
    if (activePage === 'favorites') {
      pageTitle = '我的收藏';
      pageDescription = '收藏的校园服务保存在本机，可随时搜索、筛选或移除。';
      pageEyebrow = 'SAVED SERVICES';
    }
    heading.append(node('span', 'eyebrow', pageEyebrow), node('h1', '', pageTitle), node('p', '', pageDescription));
    content.append(heading);
    if (activePage === 'services' && !query) content.append(renderProfile());
    content.append(renderCatalog());
  }
  const footer = node('footer', 'footer');
  footer.append(node('span', '', '东北大学 · 自强不息，知行合一'), node('span', '', 'Windows 原型 · 0.1.0'));
  content.append(footer);
  main.append(content);
  shell.append(rail, main);
  root.replaceChildren(shell);
}

async function runAction(action: 'login' | 'sync' | 'clear'): Promise<void> {
  if (!desktop) {
    showNotice('桌面认证与会话保护仅在 Windows Tauri 应用中启用。', 'info');
    return;
  }
  if (busy) return;
  busy = true; render();
  try {
    if (action === 'login') {
      await invoke('open_cas_login');
      showNotice('已打开学校官方 CAS 登录页。请在该窗口完成登录（短信/扫码由学校页面处理），再返回同步状态。');
    } else if (action === 'sync') {
      showNotice('正在安全读取认证会话；这个过程不会读取密码…');
      const state = await invoke<LocalState>('capture_login_state');
      localState = state;
      showNotice(state.sync_error || (state.profile?.name ? `欢迎，${state.profile.name}。登录信息已加密保存。` : '已安全同步登录信息。'), state.sync_error ? 'error' : 'good');
    } else {
      localState = await invoke<LocalState>('clear_local_session');
      showNotice('本机加密会话已清除。', 'good');
    }
  } catch (error) {
    showNotice(typeof error === 'string' ? error : '操作未完成，请检查网络或认证窗口后重试。', 'error');
  } finally {
    busy = false; render();
  }
}

root.addEventListener('click', async (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const pageButton = target.closest<HTMLElement>('[data-page]');
  if (pageButton) {
    activePage = pageButton.dataset.page as Page;
    query = '';
    selectedCategory = '全部';
    render();
    return;
  }
  const categoryButton = target.closest<HTMLElement>('[data-category]');
  if (categoryButton) { selectedCategory = categoryButton.dataset.category ?? '全部'; render(); return; }
  const favoriteButton = target.closest<HTMLElement>('[data-action="favorite"]');
  if (favoriteButton) { toggleFavorite(favoriteButton.dataset.name ?? ''); return; }
  const actionButton = target.closest<HTMLElement>('[data-action]');
  if (actionButton) { await runAction(actionButton.dataset.action as 'login' | 'sync' | 'clear'); return; }
  const service = target.closest<HTMLButtonElement>('[data-url]');
  if (service) {
    if (!desktop) { showNotice('服务窗口由 Windows Tauri 应用创建；当前是浏览器预览。'); return; }
    try {
      const name = service.dataset.name ?? '';
      await invoke('open_service', { name: name || '校园服务', url: service.dataset.url ?? '' });
      if (name) recordRecent(name);
    } catch (error) {
      showNotice(typeof error === 'string' ? error : '无法打开该校园服务。', 'error');
    }
  }
});

window.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault(); document.querySelector<HTMLInputElement>('.searchbox input')?.focus();
  }
  if (event.key === '/' && !(event.target instanceof HTMLInputElement)) {
    event.preventDefault(); document.querySelector<HTMLInputElement>('.searchbox input')?.focus();
  }
});

render();
if (desktop) {
  void invoke<LocalState>('load_local_state').then((state: LocalState) => { localState = state; render(); }).catch(() => {
    showNotice('读取本地加密会话失败；请检查 Windows 用户配置后重新打开应用。', 'error');
  });
}
