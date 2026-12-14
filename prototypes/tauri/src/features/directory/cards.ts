import { campusIcon } from '../../ui/campus-icon.ts';
import { serviceAppearance } from './appearance.ts';
import { button, el } from '../../ui/elements.ts';

export function serviceButton(service: { name: string; category: string; url: string; desc?: string; appId?: string; visits?: number }, compact = false): HTMLButtonElement {
  const item = button('', `service:${service.name}`, `service-card${compact ? ' compact' : ''}`);
  item.dataset.name = service.name; item.dataset.url = service.url; item.dataset.category = service.category;
  // A launcher shortcut stays available while searching. Only actual result rows
  // participate in catalog filtering, virtual focus and result counts.
  if (!compact) {
    item.dataset.catalogItem = 'true';
    item.dataset.searchText = `${service.name} ${service.desc ?? ''} ${service.category}`.toLocaleLowerCase('zh-CN');
  }
  const [drawing, tone] = serviceAppearance(service.name, service.category);
  const icon = el('span', 'service-icon');
  icon.setAttribute('aria-hidden', 'true'); icon.dataset.tone = tone; icon.append(campusIcon(drawing));
  const details = el('span', 'service-details'); details.append(el('strong', '', service.name), el('small', '', service.desc || service.category));
  if (typeof service.visits === 'number' && service.visits > 0) details.append(el('small', 'service-visits', `${service.visits.toLocaleString('zh-CN')} 次访问`));
  item.append(icon, details, el('span', 'service-arrow', '↗')); item.setAttribute('aria-label', `打开${service.name}，${service.category}`); return item;
}
