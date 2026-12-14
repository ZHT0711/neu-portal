import { el, button } from '../ui/elements.ts';
import { bindMobileNavGesture } from '../ui/mobile-nav-gesture.ts';
import type { Page } from '../state/routes.ts';
import type { AppState } from '../state/model.ts';

import { campusIcon } from '../ui/campus-icon.ts';

interface Ports {
  app: HTMLDivElement;
  desktop: boolean;
  effectiveAccent: () => string;
  effectiveTheme: () => "light" | "dark";
  pages: Record<Page, () => HTMLElement>;
  refreshLearningResults: () => void;
  refreshServiceViewport: () => void;
  resetViewport: () => void;
  scheduleServiceWindowRefresh: () => void;
  searchBox: () => HTMLElement;
  state: Readonly<Pick<AppState, 'page' | 'local' | 'mode' | 'notice' | 'tone' | 'theme' | 'accent' | 'reducedMotion' | 'largeText' | 'interfaceStyle'>>;
}

export function createShell(
  { app, desktop, effectiveAccent, effectiveTheme, pages, refreshLearningResults, refreshServiceViewport, resetViewport, scheduleServiceWindowRefresh, searchBox, state }: Ports,
) {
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
    const top = el('header', 'topbar');
    top.dataset.page = state.page;
    const mobile = el('div', 'campus-title');
    mobile.setAttribute('aria-hidden', 'true'); // Each page already has a semantic h1.
    mobile.append(el('strong', '', state.page === 'home' ? '东大一号通' : pageTitle()), el('span', '', '第三方校园客户端'));
    const crumb = el('div', 'topbar-left'); crumb.append(el('span', 'breadcrumb', '东北大学'), el('span', 'breadcrumb-sep', '/'), el('span', 'breadcrumb-current', pageTitle()));
    const tools = el('div', 'topbar-tools'); tools.append(searchBox());
    const theme = button('', 'theme', 'icon-button');
    theme.append(campusIcon(effectiveTheme() === 'light' ? 'moon' : 'sun')); theme.setAttribute('aria-label', effectiveTheme() === 'light' ? '切换深色主题' : '切换浅色主题'); theme.title = theme.getAttribute('aria-label')!;
    const demo = button(state.mode === 'demo' ? '退出示例' : '离线示例', 'toggle-demo', 'demo-toggle'); demo.setAttribute('aria-pressed', String(state.mode === 'demo')); tools.append(theme, demo); top.append(crumb, mobile, tools); return top;
  }
  function pageTitle(): string { return ({ home: '今日总览', schedule: '课程日历', services: '校园服务', learning: '学习任务', grades: '成绩记录', card: '校园卡', settings: '账户与设置', more: '更多工具' } as const)[state.page]; }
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
      bindMobileNavGesture(nav);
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

  function render(scrollTop = window.scrollY): void {
    resetViewport();
    document.documentElement.dataset.theme = effectiveTheme(); document.documentElement.dataset.themeMode = state.theme;
    document.documentElement.dataset.mode = state.mode; document.documentElement.dataset.accent = state.accent;
    document.documentElement.dataset.reducedMotion = String(state.reducedMotion); document.documentElement.dataset.textScale = state.largeText ? 'large' : 'normal';
    document.documentElement.dataset.interface = state.interfaceStyle;
    document.documentElement.style.setProperty('--accent', effectiveAccent());
    const rail = renderNav(); const column = el('div', 'main-column'); column.append(renderHeader());
    const main = el('main', 'main-content'); main.id = 'main-content'; main.tabIndex = -1; const banner = renderNotice(); if (banner) main.append(banner);
    main.append(pages[state.page]()); const footer = el('footer', 'app-footer'); footer.append(el('span', '', '东北大学 · 自强不息，知行合一'), el('span', '', '第三方校园客户端 · 非校方出品')); column.append(main, footer);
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
  return { render };
}
