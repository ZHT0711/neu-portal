import { call, type LocalState } from '../platform/native.ts';
import type { PlannerEvent } from '../domain/index.ts';
import { readPreview } from '../platform/preview.ts';
import type { AppState } from '../state/model.ts';
import { errText } from '../shared/format.ts';

interface Ports {
  applyPreferences: (value: unknown) => void;
  desktop: boolean;
  hydrateLocal: (incoming: LocalState) => void;
  isCurrentSessionRequest: (epoch: number) => boolean;
  loadBrowserEvents: () => PlannerEvent[];
  loadGrades: (fromBrowser?: boolean) => Promise<void>;
  loadWeek: () => Promise<void>;
  nextSession: () => number;
  refreshDashboard: () => Promise<void>;
  refreshSystemAccent: () => Promise<void>;
  render: (scrollTop?: number) => void;
  scheduleServiceWindowRefresh: () => void;
  state: Pick<AppState, 'theme' | 'events' | 'loadingLocal' | 'page' | 'notice' | 'tone'>;
  systemColorScheme: MediaQueryList;
}

export function startSession(
  { applyPreferences, desktop, hydrateLocal, isCurrentSessionRequest, loadBrowserEvents, loadGrades, loadWeek, nextSession, refreshDashboard, refreshSystemAccent, render, scheduleServiceWindowRefresh, state, systemColorScheme }: Ports,
) {
  try {
    const preferences = JSON.parse(readPreview('neu-workstation-preferences') ?? 'null') as unknown;
    if (preferences) applyPreferences(preferences);
    else if (readPreview('neu-workstation-theme') === 'dark') state.theme = 'dark';
  } catch { /* Storage may be disabled in preview. */ }
  if (!desktop) state.events = loadBrowserEvents();
  systemColorScheme.addEventListener('change', () => { if (state.theme === 'system') render(); });
  window.addEventListener('scroll', scheduleServiceWindowRefresh, { passive: true });
  window.addEventListener('resize', scheduleServiceWindowRefresh, { passive: true });
  render();
  if (desktop) {
    const startupRequest = nextSession();
    void call('load_local_state').then(async incoming => {
      if (!isCurrentSessionRequest(startupRequest)) return;
      hydrateLocal(incoming); state.loadingLocal = false; render(); void refreshSystemAccent();
      if (incoming.hasSession) {
        try {
          const refreshed = await call('refresh_portal_session');
          if (!isCurrentSessionRequest(startupRequest)) return;
          hydrateLocal(refreshed); render();
          if (state.page === 'home') { await refreshDashboard(); await loadWeek(); }
          else if (state.page === 'schedule') await loadWeek();
          else if (state.page === 'grades') await loadGrades();
        } catch (error) {
          if (!isCurrentSessionRequest(startupRequest)) return;
          state.notice = `本机资料已显示，后台会话刷新未完成：${errText(error)}`; state.tone = 'error'; render();
        }
      }
    }).catch(error => {
      if (!isCurrentSessionRequest(startupRequest)) return;
      state.loadingLocal = false; state.notice = `读取本地加密会话失败：${errText(error)}`; state.tone = 'error'; render();
    });
  } else {
    state.loadingLocal = false; render();
  }
}
