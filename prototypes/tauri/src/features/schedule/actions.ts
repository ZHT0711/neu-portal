import { anchorWeekStart } from '../../demo/index.ts';
import { addDays, isoDate } from '../../domain/index.ts';
import type { AppState } from '../../state/model.ts';
import type { ActionRegistry } from '../../ui/actions.ts';

interface Ports {
  actions: ActionRegistry;
  deletePlannerEvent: (id: string) => Promise<void>;
  loadWeek: () => Promise<void>;
  moveWeek: (delta: number) => void;
  render: (scrollTop?: number) => void;
  selectScheduleDate: (raw: string) => boolean;
  state: Pick<AppState, 'scheduleView' | 'mode'>;
}

export function registerScheduleActions({ actions, deletePlannerEvent, loadWeek, moveWeek, render, selectScheduleDate, state }: Ports) {
  actions.on('load-week', async () => { await loadWeek(); });
  actions.on('schedule-view', () => { state.scheduleView = state.scheduleView === 'days' ? 'periods' : 'days'; render(); });
  actions.on('week-prev', async () => { moveWeek(-1); if (state.mode === 'live') await loadWeek(); else render(); });
  actions.on('week-next', async () => { moveWeek(1); if (state.mode === 'live') await loadWeek(); else render(); });
  actions.on('week-now', async () => { selectScheduleDate(state.mode === 'demo' ? addDays(anchorWeekStart, 1) : isoDate(new Date())); if (state.mode === 'live') await loadWeek(); else render(); });
  actions.on('add-event', (_action, nav) => { const form = nav.closest<HTMLFormElement>('form[data-form="planner"]'); if (form) { /* submit handles this button */ } });
  actions.on('delete-event', async (_action, nav) => { await deletePlannerEvent(nav.dataset.id ?? ''); });
}
