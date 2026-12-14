import { services, type Service } from '../../shared/catalog.ts';
import { campusIcon } from '../../ui/campus-icon.ts';
import { el, button, sectionTitle, emptyState } from '../../ui/elements.ts';
import { createDirectoryModel, type DirectoryState } from './model.ts';
import { serviceButton } from './cards.ts';
import { createVirtualGrid } from './virtual-grid.ts';

/** One controller per application shell, shared by the home catalog and the services page. */
export function createServiceDirectory(state: DirectoryState, dashboardFieldIsStale: (field: string) => boolean) {
  const { indexedServiceCatalog, categoriesForView, hotSearches, filteredServices, resultSummary } = createDirectoryModel(state);
  const viewport = createVirtualGrid(serviceEmptyState);

  function renderCategoryChips(): HTMLElement {
    const filters = el('div', 'category-chips');
    for (const category of categoriesForView()) { const chip = button(category, `category:${category}`, `chip${state.category === category ? ' selected' : ''}`); chip.setAttribute('aria-pressed', String(state.category === category)); filters.append(chip); }
    return filters;
  }
  function renderHotSearches(): HTMLElement | null {
    const rows = hotSearches();
    if (!rows.length) return null;
    const box = el('div', 'hot-searches'); box.hidden = !!state.query.trim(); box.append(el('span', 'eyebrow', '热搜'));
    if (dashboardFieldIsStale('hotSearches')) box.append(el('p', 'safe-note', '热搜为上次成功读取的结果。'));
    for (const term of rows) { const item = button(term, `hot-search:${term}`, 'chip'); item.setAttribute('aria-label', `搜索${term}`); box.append(item); }
    return box;
  }

  function createServiceResults(className: string, matches: readonly Service[]): HTMLElement {
    const grid = el('div', className), all = indexedServiceCatalog();
    grid.dataset.totalResults = String(matches.length);
    if (all.length > 300) {
      grid.dataset.virtualized = 'true'; grid.classList.add('virtual-service-grid');
      grid.setAttribute('role', 'list'); viewport.setVirtualResults(grid, matches);
      return grid;
    }
    const matching = new Set(matches);
    const grouped = className === 'directory-grid';
    const groups = new Map<string, HTMLElement>();
    if (grouped) grid.classList.add('grouped-directory');
    for (const service of all) {
      const item = serviceButton(service);
      item.hidden = !matching.has(service);
      if (!grouped) { grid.append(item); continue; }
      const category = service.category || '其他服务';
      let group = groups.get(category);
      if (!group) {
        const section = el('section', 'app-category');
        section.append(el('h3', '', category));
        group = el('div', 'category-apps');
        section.append(group); groups.set(category, group); grid.append(section);
      }
      group.append(item);
    }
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
    if (state.page === 'home') grid.parentElement?.toggleAttribute('data-filtering', !!query);
    let visible = 0;
    if (viewport.owns(grid)) {
      const matches = filteredServices();
      viewport.setVirtualResults(grid, matches);
      viewport.renderServiceWindow(grid, matches); visible = matches.length;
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

  function searchBox(): HTMLElement {
    const label = el('label', state.page === 'services' ? 'search-box directory-search' : 'search-box');
    const symbol = el('span', 'search-symbol'); symbol.append(campusIcon('search')); label.append(symbol);
    const input = el('input'); input.type = 'search'; input.value = state.query; input.placeholder = '搜索校园服务或分类'; input.setAttribute('aria-label', '搜索校园服务'); input.setAttribute('role', 'searchbox'); input.dataset.search = 'true';
    label.append(input, el('kbd', '', 'Ctrl K')); return label;
  }

  function featuredServices(): HTMLElement {
    const section = el('section', 'home-services home-launcher');
    section.setAttribute('aria-label', '常用应用');
    const grid = el('div', 'service-grid featured-grid');
    const names = [
      '财务系统', '办事大厅', '一号通智能填报', '缴费服务大厅',
      '智慧教室', '邮件系统', '场馆中心', 'VPN服务',
      '教务系统（新）', '一卡通系统', '图书馆系统',
    ];
    for (const name of names) {
      const service = services.find(s => s.name === name);
      if (service) grid.append(serviceButton(service, true));
    }
    const more = button('', 'go:services', 'service-card compact launcher-more');
    const mark = el('span', 'service-icon');
    mark.dataset.tone = 'red'; mark.append(campusIcon('grid'));
    const label = el('span', 'service-details');
    label.append(el('strong', '', '查看更多')); more.append(mark, label); grid.append(more);
    section.append(grid);
    return section;
  }
  function renderCatalogSection(): HTMLElement {
    const section = el('section', 'catalog-section');
    section.toggleAttribute('data-filtering', !!state.query.trim());
    section.append(sectionTitle('服务目录', 'CAMPUS DIRECTORY'));
    const hot = renderHotSearches(); if (hot) section.append(hot);
    section.append(renderCategoryChips());
    const rows = filteredServices(); const count = el('p', 'result-meta', resultSummary(rows.length)); section.append(count);
    if (dashboardFieldIsStale('apps')) section.append(el('p', 'safe-note', '校园目录为上次成功读取的结果。'));
    section.append(createServiceResults('directory-grid catalog-results', rows)); return section;
  }

  function renderServiceShortcuts(): HTMLElement {
    const box = el('section', 'service-shortcuts');
    box.setAttribute('aria-label', '常用工具快捷入口');
    for (const [label, route, drawing, tone] of [
      ['学习任务', 'learning', 'book', 'blue'], ['校园卡', 'card', 'card', 'red'],
    ] as const) {
      const item = button('', 'go:' + route, 'service-shortcut');
      const icon = el('span', 'service-shortcut-icon');
      icon.dataset.tone = tone; icon.append(campusIcon(drawing));
      item.append(icon, el('strong', '', label)); box.append(item);
    }
    for (const name of ['办事大厅', '图书馆系统']) {
      const app = services.find(s => s.name === name);
      if (app) box.append(serviceButton(app, true));
    }
    return box;
  }
  function renderServices(): HTMLElement {
    const page = el('div', 'page services-page');
    page.append(el('h1', 'mobile-heading', '校园服务'));
    const common = el('section', 'common-apps');
    common.append(el('h2', '', '常用应用'), renderServiceShortcuts()); page.append(common);

    const rows = filteredServices();
    const grid = createServiceResults('directory-grid', rows);
    const total = el('header', 'all-apps-heading');
    total.append(el('h2', '', '全部应用'), el('span', 'result-meta', resultSummary(rows.length)));
    if (!grid.dataset.virtualized) {
      const show = el('label', 'details-toggle');
      const check = el('input'); check.type = 'checkbox';
      show.append(check, el('span', '', '显示详情')); total.append(show);
    }
    page.append(total, renderCategoryChips());
    if (dashboardFieldIsStale('apps')) page.append(el('p', 'safe-note', '校园目录为上次成功读取的结果。'));
    const hot = renderHotSearches(); if (hot) page.append(hot);
    page.append(grid);
    return page;
  }

  return {
    searchBox, featuredServices, renderCatalogSection, renderServices, syncSearchInputs, refreshServiceFilters,
    resetViewport: viewport.reset, refreshServiceViewport: viewport.refreshServiceViewport,
    scheduleServiceWindowRefresh: viewport.scheduleServiceWindowRefresh, onKeyDown: viewport.onKeyDown,
  };
}
