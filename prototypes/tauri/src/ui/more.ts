import type { PortalUser } from '../domain/index.ts';
import { el, button } from './elements.ts';
import { campusIcon } from './campus-icon.ts';

interface Identity {
  user: PortalUser | null;
  demo: boolean;
  connected: boolean;
  stale: boolean;
}

export function renderMore({ user, demo, connected, stale }: Identity): HTMLElement {
  const page = el('div', 'page more-page');
  const header = el('header', 'more-header');
  header.append(el('h1', 'mobile-heading', '更多工具'));
  const profile = el('div', 'more-profile');
  const portrait = el('span', 'more-avatar');
  portrait.append(campusIcon('profile'));
  const summary = el('div', 'more-summary');
  // Leave student numbers, e-mail and other identifiers on the account screen.
  summary.append(el('strong', '', user?.name || (connected ? '校园账户' : '未登录')));
  const details = [user?.department, user?.identity].filter(Boolean).join(' · ');
  summary.append(el('span', '', details || (connected ? '已连接校园账户' : '登录后可查看成绩和校园卡')));
  if (demo || stale) summary.append(el('span', '', demo ? '离线示例 · 非实时' : '上次读取的个人资料'));
  profile.append(portrait, summary);
  header.append(profile);

  const links = el('div', 'more-grid');
  for (const [title, description, destination, drawing] of [
    ['成绩记录', '学期成绩', 'grades', 'grades'],
    ['校园卡', '余额和流水', 'card', 'card'],
    ['账户与设置', '登录、安全与外观', 'settings', 'settings'],
  ] as const) {
    const row = button('', `go:${destination}`, 'more-card');
    const icon = el('span', 'more-icon'), arrow = el('span', 'service-arrow');
    icon.append(campusIcon(drawing)); arrow.append(campusIcon('next'));
    row.append(icon, el('strong', '', title), el('span', 'more-hint', description), arrow);
    links.append(row);
  }
  page.append(header, links);
  return page;
}
