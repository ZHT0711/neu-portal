import { el } from '../ui/elements.ts';
import { demoUser } from '../demo/index.ts';
import { parsePortalUser, type PortalUser } from '../domain/index.ts';
import type { Tone, AppState } from '../state/model.ts';

interface Ports {
  render: (scrollTop?: number) => void;
  state: Pick<AppState, 'notice' | 'tone' | 'mode' | 'pending' | 'loadingLocal' | 'dashboard' | 'local'>;
}

export function createPresentation({ render, state }: Ports) {
  function notice(message: string, tone: Tone = 'info'): void { state.notice = message; state.tone = tone; render(); }

  function withSource(label: string): HTMLElement { return el('span', `source-badge ${state.mode === 'demo' ? 'demo' : ''}`, state.mode === 'demo' ? '离线示例 · 非实时' : label); }

  function setBusy(value: boolean): void { state.pending = value; if (value) state.loadingLocal = false; render(); }

  function profile(): PortalUser | null {
    if (state.mode === 'demo') return demoUser;
    const raw = state.dashboard.data?.profile ?? state.local?.profile;
    return raw ? parsePortalUser(raw) : null;
  }
  function listData<T>(live: unknown, demo: readonly T[]): T[] { return state.mode === 'demo' ? [...demo] : Array.isArray(live) ? live as T[] : []; }
  function dashboardFieldIsStale(field: string): boolean {
    const stale = state.dashboard.data?.staleFields;
    return Array.isArray(stale) && stale.includes(field);
  }
  return { notice, setBusy, withSource, profile, listData, dashboardFieldIsStale };
}
