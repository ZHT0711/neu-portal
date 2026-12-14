import { call, type LocalState } from '../platform/native.ts';
import type { PlannerEvent } from '../domain/index.ts';
import { readPreview } from '../platform/preview.ts';
import type { AppState } from '../state/model.ts';
import { errText } from '../shared/format.ts';

interface Ports {
  refreshSessionPage: (request: number) => Promise<void>;
  applyPreferences: (value: unknown) => void;
  desktop: boolean;
  hydrateLocal: (incoming: LocalState) => void;
  isCurrentSessionRequest: (epoch: number) => boolean;
  loadBrowserEvents: () => PlannerEvent[];
  nextSession: () => number;
  refreshSystemAccent: () => Promise<void>;
  render: (scrollTop?: number) => void;
  scheduleServiceWindowRefresh: () => void;
  state: Pick<AppState, 'theme' | 'events' | 'loadingLocal' | 'notice' | 'tone'>;
  systemColorScheme: MediaQueryList;
}

export function startSession(
  { applyPreferences, desktop, hydrateLocal, isCurrentSessionRequest, loadBrowserEvents, nextSession, refreshSessionPage, refreshSystemAccent, render, scheduleServiceWindowRefresh, state, systemColorScheme }: Ports,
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
      // A cached profile is not evidence of an authenticated connection. The
      // native side alone decides whether a ticketless snapshot can be renewed.
      hydrateLocal(incoming.hasSession ? { ...incoming, recovery: 'pending' } : incoming);
      state.loadingLocal = false; render(); void refreshSystemAccent();
      if (incoming.hasSession || incoming.recovery === 'pending') {
        try {
          const refreshed = await call('refresh_portal_session');
          if (!isCurrentSessionRequest(startupRequest)) return;
          hydrateLocal(refreshed);
          if (refreshed.syncError) { state.notice = refreshed.syncError; state.tone = 'error'; }
          render();
          if (refreshed.hasSession && !refreshed.syncError) await refreshSessionPage(startupRequest);
        } catch (error) {
          if (!isCurrentSessionRequest(startupRequest)) return;
          state.notice = `后台会话刷新未完成：${errText(error)}`; state.tone = 'error'; render();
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
