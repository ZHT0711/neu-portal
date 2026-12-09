import { button, el } from '../elements.ts';

export function serviceGlyph(category: string): string { return /学习|教学/.test(category) ? '知' : /财务/.test(category) ? '账' : /生活/.test(category) ? '园' : /科研/.test(category) ? '研' : /办公/.test(category) ? '事' : '东'; }
export function serviceButton(service: { name: string; category: string; url: string; desc?: string; appId?: string; visits?: number }, compact = false): HTMLButtonElement {
  const item = button('', `service:${service.name}`, `service-card${compact ? ' compact' : ''}`); item.dataset.name = service.name; item.dataset.url = service.url; item.dataset.catalogItem = 'true'; item.dataset.category = service.category;
  item.dataset.searchText = `${service.name} ${service.desc ?? ''} ${service.category}`.toLocaleLowerCase('zh-CN');
  const icon = el('span', 'service-icon', serviceGlyph(service.category)); icon.setAttribute('aria-hidden', 'true');
  const details = el('span', 'service-details'); details.append(el('strong', '', service.name), el('small', '', service.desc || service.category));
  if (typeof service.visits === 'number' && service.visits > 0) details.append(el('small', 'service-visits', `${service.visits.toLocaleString('zh-CN')} 次访问`));
  item.append(icon, details, el('span', 'service-arrow', '↗')); item.setAttribute('aria-label', `打开${service.name}，${service.category}`); return item;
}
