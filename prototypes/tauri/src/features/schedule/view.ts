import { el, button, heading, sectionTitle, emptyState, loadingState } from '../../ui/elements.ts';
import { anchorWeekNumber, anchorWeekStart } from '../../demo/index.ts';
import { weekDates, weekStartOf, addDays, hm, isoDate, periodStarts, periodEnds, periodOf, endPeriodOf, isHoliday, type CourseOccurrence } from '../../domain/index.ts';
import type { AppState } from '../../state/model.ts';
import { fmtDate } from '../../shared/format.ts';

interface Ports {
  liveReady: () => boolean;
  loadWeek: () => Promise<void>;
  localAgenda: (date: string, liveWeek: readonly CourseOccurrence[] | null) => CourseOccurrence[];
  render: (scrollTop?: number) => void;
  selectDay: (date: string) => void;
  selectOccurrence: (occurrence: CourseOccurrence | null) => void;
  selectScheduleDate: (raw: string) => boolean;
  state: Readonly<Pick<AppState, 'mode' | 'weekNumber' | 'scheduleView' | 'selectedDate' | 'week' | 'events' | 'selectedScheduleEvent'>>;
  withSource: (label: string) => HTMLElement;
}

export function createScheduleView({ liveReady, loadWeek, localAgenda, render, selectDay, selectOccurrence, selectScheduleDate, state, withSource }: Ports) {
  function renderSchedule(): HTMLElement {
    const page = el('div', 'page'); page.append(heading('WEEKLY PLANNER', '课程日历', '按周查看课程安排。实时课表仅在登录并成功读取后显示。'));
    const weekStart = state.mode === 'demo' ? addDays(anchorWeekStart, 7 * (state.weekNumber - anchorWeekNumber)) : weekStartOf(state.weekNumber); const dates = weekDates(weekStart); const weekNo = state.weekNumber;
    const toolbar = el('div', 'page-actions');
    const title = el('div'); title.append(el('span', 'eyebrow', '2026—2027 学年'), el('h2', '', `第 ${weekNo} 周`));
    const controls = el('div', 'week-controls'); controls.append(button('← 上一周', 'week-prev', 'button quiet'), button('本周', 'week-now', 'button quiet'), button('下一周 →', 'week-next', 'button quiet'));
    const periodView = button(state.scheduleView === 'days' ? '节次网格' : '按日浏览', 'schedule-view', 'button quiet');
    periodView.setAttribute('aria-label', state.scheduleView === 'days' ? '切换到节次网格' : '切换到按日浏览');
    toolbar.append(title, controls, periodView);
    const jump = el('label', 'week-date'); jump.append(el('span', '', '跳转到日期')); const dateInput = el('input'); dateInput.type = 'date'; dateInput.value = state.selectedDate; dateInput.dataset.scheduleDate = 'true'; jump.append(dateInput); toolbar.append(jump, withSource('门户课表'));
    page.append(toolbar);
    if (state.mode === 'live' && !liveReady() && !state.week.data && !state.events.length) page.append(emptyState('课表尚不可用', '可以添加本机日程；连接学校账户后可读取课程与考试。', 'go:settings'));
    if (state.mode === 'live' && state.week.status === 'loading') page.append(loadingState('正在读取课程与考试…'));
    else if (state.mode === 'live' && state.week.status === 'error') {
      page.append(emptyState('课表读取失败', state.week.error, 'load-week'));
      if (state.week.data) page.append(el('p', 'safe-note', '本机保留的上次成功课表仍显示在下方。'));
    }
    // One immutable view of this week per mount. New portal data, planner edits or account
    // changes still go through render(); a day tap needs only the already-sorted day's rows.
    const byDate = new Map(dates.map(date => [date, localAgenda(date, state.week.data)] as const));
    const calendar = state.scheduleView === 'periods' ? renderPeriodGrid(weekStart, byDate) : renderDayCalendar(weekNo, dates, byDate);
    page.append(calendar);
    let eventDetail = state.selectedScheduleEvent?.date === state.selectedDate
      ? renderScheduleEventDetail(state.selectedScheduleEvent) : null;
    if (eventDetail) page.append(eventDetail);
    const details = el('section', 'card day-details');
    const dayHeading = sectionTitle(fmtDate(state.selectedDate), 'SELECTED DAY'); details.append(dayHeading);
    const addForm = el('form', 'planner-form'); addForm.dataset.form = 'planner';
    const eventName = el('input'); eventName.name = 'name'; eventName.required = true; eventName.maxLength = 120; eventName.placeholder = '添加本地日程'; eventName.setAttribute('aria-label', '日程名称');
    const eventDate = el('input'); eventDate.type = 'date'; eventDate.name = 'dateIso'; eventDate.required = true; eventDate.defaultValue = state.selectedDate;
    const eventStart = el('input'); eventStart.type = 'time'; eventStart.name = 'start'; eventStart.required = true; eventStart.value = '08:00';
    const eventEnd = el('input'); eventEnd.type = 'time'; eventEnd.name = 'end'; eventEnd.required = true; eventEnd.value = '09:00';
    const eventRoom = el('input'); eventRoom.name = 'room'; eventRoom.maxLength = 120; eventRoom.placeholder = '地点（可选）';
    const eventKind = el('select'); eventKind.name = 'kind'; eventKind.setAttribute('aria-label', '日程类型');
    for (const [value, text] of [['custom', '本机日程'], ['exam', '本机考试']]) { const option = el('option', '', text); option.value = value; eventKind.append(option); }
    const addButton = button('添加日程', 'add-event', 'button quiet'); addButton.type = 'submit';
    addForm.append(eventName, eventDate, eventStart, eventEnd, eventRoom, eventKind, addButton); details.append(addForm);
    if (state.mode === 'live') {
      const official = button('在门户日程中添加（含提醒/重复）', 'official-calendar', 'button quiet');
      official.dataset.action = 'service:official-calendar'; official.dataset.name = '门户日程（官方）'; official.dataset.url = 'https://personal.neu.edu.cn/portal/pages/schedulesite/site/home?from=neu'; details.append(official);
    }
    let dayAgenda = renderDayAgenda(byDate.get(state.selectedDate) ?? []);
    details.append(dayAgenda); page.append(details);

    function selectInWeek(date: string, occurrence: CourseOccurrence | null = null): void {
      const rows = byDate.get(date);
      if (!rows) return;
      if (date !== state.selectedDate) {
        // Follow the selected day unless the draft already has a different date.
        const followsDay = eventDate.value === eventDate.defaultValue;
        eventDate.defaultValue = date;
        if (followsDay) eventDate.value = date;
        selectDay(date); dateInput.value = date;
        for (const head of calendar.querySelectorAll<HTMLElement>('.day-head, .schedule-day-header')) {
          const selected = head.dataset.date === date;
          if (head.getAttribute('aria-pressed') === String(selected)) continue;
          head.setAttribute('aria-pressed', String(selected));
          head.closest('.calendar-day')?.classList.toggle('selected', selected);
        }
        dayHeading.querySelector('h2')!.textContent = fmtDate(date);
        const nextAgenda = renderDayAgenda(rows); dayAgenda.replaceWith(nextAgenda); dayAgenda = nextAgenda;
      }
      if (occurrence !== state.selectedScheduleEvent) {
        selectOccurrence(occurrence);
        eventDetail?.remove();
        eventDetail = occurrence ? renderScheduleEventDetail(occurrence) : null;
        if (eventDetail) details.before(eventDetail);
      }
    }
    calendar.addEventListener('click', event => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-date]') : null;
      const date = target?.dataset.date;
      if (!target || !date) return;
      if (target.dataset.scheduleEvent) {
        selectInWeek(date, byDate.get(date)?.[Number(target.dataset.eventIndex)] ?? null);
        target.focus({ preventScroll: true });
      } else selectInWeek(date);
    });
    dateInput.addEventListener('change', () => {
      if (byDate.has(dateInput.value)) { selectInWeek(dateInput.value); return; }
      if (selectScheduleDate(dateInput.value)) {
        if (state.mode === 'live') void loadWeek(); else render();
      }
    });
    return page;
  }
  function renderDayAgenda(agenda: readonly CourseOccurrence[]): HTMLElement {
    if (!agenda.length) return emptyState('当天没有课程或考试', '仅展示门户真实返回的行程；你也可以添加本地日程。');
    const list = el('ol', 'agenda-list'); for (const { slot, plannerEventId } of agenda) {
      const row = el('li'); row.append(el('time', '', `${hm(slot.startMinutes)}—${hm(slot.endMinutes)}`), el('strong', '', slot.name), el('span', '', slot.room || '地点待定'), el('small', '', slot.teacher || (slot.kind === 'exam' ? '考试安排' : slot.kind === 'custom' ? '本地日程' : '课程')));
      const source = plannerEventId ? state.events.find(event => event.id === plannerEventId) : null;
      if (source?.deletable) { const remove = button('删除', 'delete-event', 'text-link'); remove.dataset.id = source.id; row.append(remove); }
      list.append(row);
    } return list;
  }
  function renderScheduleEventDetail(occurrence: CourseOccurrence): HTMLElement {
    const card = el('section', 'card schedule-event-detail'); card.setAttribute('aria-label', '课程详情');
    const slot = occurrence.slot; const heading = el('div', 'schedule-event-detail-heading');
    heading.append(el('span', `schedule-event-dot ${slot.kind}`), el('strong', '', slot.name), el('small', '', slot.kind === 'exam' ? '考试安排' : slot.kind === 'custom' ? '本机日程' : '门户课程')); card.append(heading);
    const rows = el('dl', 'schedule-event-meta');
    for (const [label, value] of [['时间', `${hm(slot.startMinutes)}—${hm(slot.endMinutes)}`], ['地点', slot.room || '待定'], ...(slot.teacher ? [['教师', slot.teacher]] : [])]) { rows.append(el('dt', '', label), el('dd', '', value)); }
    card.append(rows);
    const source = occurrence.plannerEventId ? state.events.find(event => event.id === occurrence.plannerEventId) : null;
    if (source?.note) card.append(el('p', 'safe-note', source.note));
    if (source?.deletable) { const remove = button('删除此日程', 'delete-event', 'button danger-outline'); remove.dataset.id = source.id; card.append(remove); }
    else card.append(el('p', 'safe-note', '课程安排来自门户课表。'));
    return card;
  }
  type WeekAgenda = ReadonlyMap<string, readonly CourseOccurrence[]>;
  function renderDayCalendar(weekNo: number, dates: readonly string[], byDate: WeekAgenda): HTMLElement {
    const grid = el('section', 'week-grid card'); grid.setAttribute('aria-label', `第 ${weekNo} 周课程日历`);
    dates.forEach(date => {
      const day = el('section', `calendar-day${date === state.selectedDate ? ' selected' : ''}${date === isoDate(new Date()) ? ' today' : ''}`); day.dataset.date = date;
      const head = button('', 'schedule-select-date', 'day-head'); head.dataset.date = date; head.setAttribute('aria-label', fmtDate(date)); head.setAttribute('aria-pressed', String(date === state.selectedDate)); head.append(el('small', '', ['日', '一', '二', '三', '四', '五', '六'][new Date(`${date}T12:00:00`).getDay()]), el('strong', '', String(Number(date.slice(8)))), ...(isHoliday(date) ? [el('em', 'holiday-label', '休')] : [])); day.append(head);
      const rows = byDate.get(date) ?? [];
      if (!rows.length) day.append(el('span', 'day-empty', '—')); else for (const [eventIndex, row] of rows.slice(0, 3).entries()) { const tile = button('', 'schedule-day-event', `course-tile ${row.slot.kind}`); tile.dataset.scheduleEvent = 'true'; tile.dataset.date = date; tile.dataset.eventIndex = String(eventIndex); tile.setAttribute('aria-label', `${row.slot.name}, ${hm(row.slot.startMinutes)}–${hm(row.slot.endMinutes)}, ${row.slot.room || '地点待定'}`); tile.append(el('strong', '', row.slot.name), el('small', '', `${hm(row.slot.startMinutes)} · ${row.slot.room}`)); day.append(tile); }
      day.setAttribute('aria-label', `${fmtDate(date)}，${rows.length} 项安排`); grid.append(day);
    });
    return grid;
  }
  function renderPeriodGrid(weekStart: string, byDate: WeekAgenda): HTMLElement {
    const wrap = el('div', 'schedule-grid-scroll card');
    const grid = el('section', 'schedule-grid'); grid.setAttribute('aria-label', '按周次展示的节次课表');
    const today = isoDate(new Date());
    const mondayToSunday = Array.from({ length: 7 }, (_, index) => addDays(weekStart, (index + 1) % 7));
    grid.append(el('div', 'schedule-grid-corner', '节次'));
    mondayToSunday.forEach((date, index) => {
      const header = button('', 'schedule-period-date', `schedule-day-header${date === today ? ' today' : ''}`);
      header.dataset.date = date; header.dataset.weekday = String(index + 1); header.setAttribute('aria-pressed', String(date === state.selectedDate));
      header.append(el('strong', '', ['一', '二', '三', '四', '五', '六', '日'][index]), el('small', '', `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}${isHoliday(date) ? ' · 休' : date === today ? ' · 今天' : ''}`));
      grid.append(header);
    });
    const periods = el('div', 'schedule-period-column');
    for (let pair = 0; pair < 5; pair++) {
      const row = el('div', 'schedule-period-row');
      row.append(el('strong', '', `第${pair * 2 + 1}—${pair * 2 + 2}节`), el('small', '', `${hm(periodStarts[pair * 2])} · ${hm(periodStarts[pair * 2 + 1])}`));
      periods.append(row);
    }
    grid.append(periods);
    for (const date of mondayToSunday) grid.append(renderPeriodDay(date, byDate.get(date) ?? []));
    const now = new Date(), minute = now.getHours() * 60 + now.getMinutes();
    if (mondayToSunday.includes(today) && minute >= periodStarts[0] && minute <= periodEnds.at(-1)!) {
      const index = periodOf(minute) - 1, within = index % 2;
      const ratio = Math.max(0, Math.min(1, (minute - periodStarts[index]) / (periodEnds[index] - periodStarts[index])));
      const top = Math.floor(index / 2) * 72 + (within + ratio) * 36;
      const marker = el('span', 'schedule-now-line'); marker.setAttribute('aria-label', `当前时间 ${hm(minute)}`); marker.style.top = `${46 + top}px`; grid.append(marker);
    }
    wrap.append(grid); return wrap;
  }
  function renderPeriodDay(date: string, rows: readonly CourseOccurrence[]): HTMLElement {
    const column = el('div', `schedule-day-column${date === isoDate(new Date()) ? ' today' : ''}`); column.dataset.date = date;
    if (!rows.length && isHoliday(date)) column.append(el('span', 'schedule-holiday', '假期'));
    const laneEnds: number[] = [];
    for (const [index, { slot }] of rows.entries()) {
      let first = Math.floor((periodOf(slot.startMinutes) - 1) / 2) + 1;
      let last = Math.floor((endPeriodOf(slot.endMinutes) - 1) / 2) + 1;
      first = Math.max(1, Math.min(5, first)); last = Math.max(first, Math.min(5, last));
      let lane = laneEnds.findIndex(end => end < first);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = last;
      const event = button('', 'schedule-period-event', `schedule-period-event ${slot.kind}`);
      event.dataset.date = date; event.dataset.scheduleEvent = 'true'; event.dataset.eventIndex = String(index); event.style.gridRow = `${first} / ${last + 1}`; event.style.gridColumn = String(lane + 1);
      event.setAttribute('aria-label', `${slot.name}, ${hm(slot.startMinutes)}–${hm(slot.endMinutes)}, ${slot.room || '地点待定'}`);
      event.append(el('strong', '', slot.name), el('small', '', `${hm(slot.startMinutes)}—${hm(slot.endMinutes)}`), el('small', '', slot.room || '地点待定'));
      column.append(event);
    }
    column.style.gridTemplateColumns = `repeat(${Math.max(1, laneEnds.length)}, minmax(0, 1fr))`;
    return column;
  }
  return { renderSchedule };
}
