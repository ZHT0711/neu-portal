import type { Page } from '../state/routes.ts';
import { anchorWeekNumber } from '../demo/index.ts';
import { weekNumberOf, isoDate } from '../domain/index.ts';
import type { AppState } from '../state/model.ts';

interface Ports {
  liveReady: () => boolean;
  loadGrades: (fromBrowser?: boolean) => Promise<void>;
  loadWeek: () => Promise<void>;
  nextSession: () => number;
  readScope: () => string;
  refreshDashboard: () => Promise<void>;
  render: (scrollTop?: number) => void;
  resetAccountData: (nextScope?: string) => void;
  state: Pick<AppState, 'page' | 'mobileMore' | 'mode' | 'pending' | 'captcha' | 'sms' | 'authChallenge' | 'weekNumber' | 'selectedDate' | 'notice' | 'tone'>;
}

export function createNavigation({ liveReady, loadGrades, loadWeek, nextSession, readScope, refreshDashboard, render, resetAccountData, state }: Ports) {
  const pageScrollPositions: Partial<Record<Page, number>> = {};

  function go(page: Page): void {
    const previous = state.page;
    pageScrollPositions[previous] = window.scrollY;
    state.page = page; state.mobileMore = false; render(previous === page ? 0 : pageScrollPositions[page] ?? 0);
    if (state.mode !== 'live' || !liveReady()) return;
    if (page === 'home') { void refreshDashboard(); void loadWeek(); }
    else if (page === 'schedule') void loadWeek();
    else if (page === 'grades') void loadGrades();
  }

  function toggleDemo(): void {
    nextSession();
    state.pending = false; state.captcha = null; state.sms = null; state.authChallenge = '';
    if (state.mode === 'demo') { state.mode = 'live'; resetAccountData(readScope()); state.weekNumber = weekNumberOf(new Date()); state.selectedDate = isoDate(new Date()); state.notice = '已退出离线示例。门户数据需要主动刷新。'; state.tone = 'info'; }
    else { state.mode = 'demo'; resetAccountData(readScope()); state.weekNumber = anchorWeekNumber; state.selectedDate = '2026-10-26'; state.notice = '离线示例已开启：数据来自随包演示快照，不是账号实时信息。'; state.tone = 'info'; }
    render();
  }
  return { go, toggleDemo };
}
