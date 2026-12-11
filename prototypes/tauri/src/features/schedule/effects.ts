import type { AccountReads } from '../../state/requests.ts';
import { call, type LocalState } from '../../platform/native.ts';
import { demoExams, demoSchedule } from '../../demo/index.ts';
import { agendaForDate, createPlannerEvent, parsePlannerEvent, weekNumberOf, weekStartOf, addDays, isoDate, parseWeekOccurrences, type CourseOccurrence, type PlannerEvent } from '../../domain/index.ts';
import { readPreview, writePreview } from '../../platform/preview.ts';
import { type Tone, type AppState, resource } from '../../state/model.ts';
import { errText } from '../../shared/format.ts';

interface Ports extends AccountReads {
  desktop: boolean;
  hydrateLocal: (incoming: LocalState) => void;
  isCurrentIdentityRequest: (epoch: number, scope: string) => boolean;
  notice: (message: string, tone?: Tone) => void;
  render: (scrollTop?: number) => void;
  setBusy: (value: boolean) => void;
  state: Pick<AppState, 'mode' | 'events' | 'page' | 'weekNumber' | 'selectedScheduleEvent' | 'local' | 'week' | 'selectedDate' | 'todayWeek'>;
}

export function createScheduleEffects(
  { beginAccountRequest, desktop, hydrateLocal, isCurrentAccountRequest, isCurrentIdentityRequest, liveReady, notice, readEpoch, readScope, render, setBusy, state }: Ports,
) {
  function localAgenda(date: string, liveWeek: readonly CourseOccurrence[] | null): CourseOccurrence[] {
    if (state.mode === 'demo') return agendaForDate(date, { scheduleTemplate: demoSchedule, demo: true, demoExams, events: state.events });
    return agendaForDate(date, { liveWeek, events: state.events });
  }

  async function loadWeek(): Promise<void> {
    if (!desktop || !liveReady()) { render(); return; }
    const key = state.page === 'home' ? 'todayWeek' : 'week';
    const startIso = weekStartOf(key === 'todayWeek' ? weekNumberOf(new Date()) : state.weekNumber);
    const epoch = readEpoch(), scope = readScope(), generation = beginAccountRequest(key);
    state[key].status = 'loading'; state[key].error = ''; render();
    try {
      const data = await call('portal_week', { startIso });
      if (!isCurrentAccountRequest(epoch, scope, key, generation)) return;
      state[key].data = parseWeekOccurrences(data); state[key].status = 'ready'; state[key].error = '';
    } catch (error) {
      if (!isCurrentAccountRequest(epoch, scope, key, generation)) return;
      state[key].status = 'error'; state[key].error = errText(error);
    }
    if (state.page === (key === 'todayWeek' ? 'home' : 'schedule')) render();
  }

  async function persistEvents(events: PlannerEvent[]): Promise<void> {
    if (!desktop) {
      writePreview('neu-workstation-events', JSON.stringify(events));
      state.events = events;
      return;
    }
    const epoch = readEpoch(), scope = readScope();
    const saved = await call('save_data', { data: { events } });
    if (!isCurrentIdentityRequest(epoch, scope)) return;
    hydrateLocal(saved);
    state.events = events;
  }
  function parseClock(value: string): number | null {
    const match = /^(\d{2}):(\d{2})$/.exec(value);
    if (!match) return null;
    const minutes = Number(match[1]) * 60 + Number(match[2]);
    return minutes <= 23 * 60 + 59 ? minutes : null;
  }
  async function addPlannerEvent(form: HTMLFormElement): Promise<void> {
    const values = new FormData(form);
    const name = String(values.get('name') ?? '').trim();
    let dateIso = String(values.get('dateIso') ?? '').trim();
    try { dateIso = isoDate(dateIso); } catch { dateIso = ''; }
    const startMinutes = parseClock(String(values.get('start') ?? ''));
    const endMinutes = parseClock(String(values.get('end') ?? ''));
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso) || startMinutes === null || endMinutes === null || endMinutes <= startMinutes) {
      notice('请填写有效的日程名称、日期和时间范围。', 'error');
      return;
    }
    const event = createPlannerEvent({
      id: globalThis.crypto?.randomUUID?.() ?? `local-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      name, dateIso, startMinutes, endMinutes,
      room: String(values.get('room') ?? '').trim(), kind: values.get('kind') === 'exam' ? 'exam' : 'custom',
    });
    setBusy(true);
    try {
      await persistEvents([...state.events, event]);
      const changedWeek = weekNumberOf(dateIso) !== state.weekNumber;
      selectScheduleDate(dateIso);
      notice('本地日程已添加。', 'good');
      if (changedWeek && state.mode === 'live') await loadWeek();
    } catch (error) {
      notice(errText(error), 'error');
    } finally { setBusy(false); }
  }
  async function deletePlannerEvent(id: string): Promise<void> {
    if (!id) return;
    const next = state.events.filter(event => event.id !== id);
    if (next.length === state.events.length) return;
    setBusy(true);
    try { await persistEvents(next); state.selectedScheduleEvent = state.selectedScheduleEvent?.plannerEventId === id ? null : state.selectedScheduleEvent; notice('本地日程已删除。', 'good'); }
    catch (error) { notice(errText(error), 'error'); }
    finally { setBusy(false); }
  }
  function loadBrowserEvents(): PlannerEvent[] {
    try {
      const raw: unknown = JSON.parse(readPreview('neu-workstation-events') ?? '[]');
      return Array.isArray(raw) ? raw.map(parsePlannerEvent).filter(event => event.id && event.name && /^\d{4}-\d{2}-\d{2}$/.test(event.dateIso)) : [];
    } catch { return []; }
  }
  function selectScheduleDate(raw: string): boolean {
    try {
      const date = isoDate(raw), week = weekNumberOf(date);
      if (week !== state.weekNumber) {
        beginAccountRequest('week');
        const cached = state.local?.data?.weekCache?.[weekStartOf(week)] ?? state.local?.data?.weekCache?.[String(week)];
        state.week = state.mode === 'live' && cached ? { status: 'ready', data: parseWeekOccurrences(cached), error: '' } : resource();
      }
      if (date !== state.selectedDate) state.selectedScheduleEvent = null;
      state.weekNumber = week; state.selectedDate = date;
      return true;
    } catch { notice('请选择有效日期。', 'error'); return false; }
  }
  function moveWeek(delta: number): void { selectScheduleDate(addDays(state.selectedDate, 7 * delta)); }
  function selectDay(date: string) { state.selectedDate = date; }
  function selectOccurrence(occurrence: CourseOccurrence | null) { state.selectedScheduleEvent = occurrence; }
  return { localAgenda, loadWeek, addPlannerEvent, deletePlannerEvent, loadBrowserEvents, selectScheduleDate, moveWeek, selectDay, selectOccurrence };
}
