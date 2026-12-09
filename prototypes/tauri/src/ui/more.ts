import { el, button, heading } from './elements.ts';

export function renderMore(): HTMLElement {
  const page = el('div', 'page'); page.append(heading('MORE FROM YOUR DESK', '更多工具', '学习之外的校园信息与本机偏好设置。'));
  const links = el('div', 'more-grid'); for (const [title, description, pageName, glyph] of [['成绩记录', '查看已发布的学期成绩', 'grades', '▤'], ['校园卡', '读取校园卡余额和流水', 'card', '◉'], ['账户与设置', '登录、安全、主题与访问方式', 'settings', '⚙']] as const) { const card = button('', `go:${pageName}`, 'card more-card'); card.append(el('span', 'more-icon', glyph), el('strong', '', title), el('p', '', description), el('span', 'service-arrow', '→')); links.append(card); } page.append(links); return page;
}
