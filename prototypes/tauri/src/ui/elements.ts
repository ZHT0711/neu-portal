import type { Page } from '../state/routes.ts';


export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}
export function button(label: string, action: string, className = 'button'): HTMLButtonElement {
  const result = el('button', className, label); result.type = 'button'; result.dataset.action = action; return result;
}

export function heading(eyebrow: string, title: string, description: string): HTMLElement {
  const box = el('header', 'page-heading'); box.append(el('span', 'eyebrow', eyebrow), el('h1', '', title), el('p', '', description)); return box;
}
export function sectionTitle(title: string, caption: string, action?: { label: string; page: Page }): HTMLElement {
  const row = el('div', 'section-heading'), copy = el('div'); copy.append(el('span', 'eyebrow', caption), el('h2', '', title)); row.append(copy);
  if (action) { const more = button(action.label, `go:${action.page}`, 'text-link'); row.append(more); }
  return row;
}

export function emptyState(title: string, detail: string, action?: string): HTMLElement {
  const box = el('div', 'empty-state'); box.append(el('span', 'empty-mark', '—'), el('strong', '', title), el('p', '', detail));
  if (action?.startsWith('go:')) box.append(button('前往设置', action, 'text-link')); else if (action) box.append(button('重新读取', action, 'text-link')); return box;
}
export function loadingState(label: string): HTMLElement { const box = el('div', 'loading-state'); const dot = el('span', 'spinner'); dot.setAttribute('aria-hidden', 'true'); box.append(dot, el('span', '', label)); box.setAttribute('role', 'status'); return box; }
export function metric(label: string, value: string, unit: string): HTMLElement { const box = el('div', 'metric'); box.append(el('span', '', label), el('strong', '', value), el('small', '', unit)); return box; }
export function serviceGlyph(category: string): string { return /学习|教学/.test(category) ? '知' : /财务/.test(category) ? '账' : /生活/.test(category) ? '园' : /科研/.test(category) ? '研' : /办公/.test(category) ? '事' : '东'; }
