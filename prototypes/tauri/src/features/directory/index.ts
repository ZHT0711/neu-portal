import { services, type Service } from '../../shared/catalog.ts';
import { el, button, heading, sectionTitle, emptyState } from '../../ui/elements.ts';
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
    const box = el('div', 'hot-searches'); box.hidden = !!state.query.trim(); box.append(el('span', 'eyebrow', 'HOT SEARCHES'));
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
    const label = el('label', 'search-box'); label.append(el('span', 'search-symbol', '⌕'));
    const input = el('input'); input.type = 'search'; input.value = state.query; input.placeholder = '搜索校园服务、课程与事务'; input.setAttribute('aria-label', '搜索校园服务'); input.setAttribute('role', 'searchbox'); input.dataset.search = 'true';
    label.append(input, el('kbd', '', 'Ctrl K')); return label;
  }

  function featuredServices(): HTMLElement {
    const section = el('section', 'home-services'); section.append(sectionTitle('常用服务', 'QUICK ACCESS', { label: '全部服务 →', page: 'services' }));
    const names = ['教务系统（新）', '办事大厅', '缴费服务大厅', '邮件系统', '一卡通系统', '图书馆系统']; const grid = el('div', 'service-grid featured-grid');
    for (const name of names) { const service = services.find(item => item.name === name); if (service) grid.append(serviceButton(service, true)); }
    section.append(grid); return section;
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

  return {
    searchBox, featuredServices, renderCatalogSection, renderServices, syncSearchInputs, refreshServiceFilters,
    resetViewport: viewport.reset, refreshServiceViewport: viewport.refreshServiceViewport,
    scheduleServiceWindowRefresh: viewport.scheduleServiceWindowRefresh, onKeyDown: viewport.onKeyDown,
  };
}
