import { coversWeek, createCourseSlot, finiteInteger, finiteNumber, isRecord, records, text } from './models.ts';
import type { CourseOccurrence, CourseSlot, EventKind, PlannerEvent } from './models.ts';
import { hm, isoDate, isHoliday, teachingWeeks, weekdayOf, weekNumberOf } from './semester.ts';
import type { CalendarDay } from './semester.ts';

export function courseTimeText(slot: CourseSlot): string { return `${hm(slot.startMinutes)}-${hm(slot.endMinutes)}`; }
export function parsePlannerEvent(raw: unknown): PlannerEvent {
  const row = isRecord(raw) ? raw : {};
  return {
    id: text(row.id), name: text(row.name), dateIso: text(row.dateIso),
    startMinutes: finiteInteger(row.startMinutes) ?? 0,
    endMinutes: finiteInteger(row.endMinutes) ?? 0,
    room: text(row.room), note: text(row.note),
    kind: row.kind === 'exam' ? 'exam' : 'custom', deletable: row.deletable !== false,
  };
}
export function createPlannerEvent(event: Pick<PlannerEvent, 'id' | 'name' | 'dateIso' | 'startMinutes' | 'endMinutes'> & Partial<PlannerEvent>): PlannerEvent {
  return { room: '', note: '', kind: 'custom', deletable: true, ...event };
}
export function plannerToSlot(event: PlannerEvent): CourseSlot {
  let weekday = 1;
  try { weekday = weekdayOf(event.dateIso); } catch { /* Flutter uses Monday for invalid stored dates. */ }
  return createCourseSlot({ weekday, startMinutes: event.startMinutes, endMinutes: event.endMinutes,
    name: event.name, room: event.room.trim() || '待定', kind: event.kind });
}
export function mergeConsecutive(occurrences: readonly CourseOccurrence[]): CourseOccurrence[] {
  const sorted = [...occurrences].sort((a, b) => a.date.localeCompare(b.date) || a.slot.startMinutes - b.slot.startMinutes);
  const merged: CourseOccurrence[] = [];
  for (const current of sorted) {
    const previous = merged.at(-1);
    const a = previous?.slot, b = current.slot;
    const gap = a ? b.startMinutes - a.endMinutes : -1;
    if (previous && !previous.plannerEventId && !current.plannerEventId && a && previous.date === current.date && a.name.trim() === b.name.trim() &&
        a.kind === b.kind && a.room.trim() === b.room.trim() && a.teacher.trim() === b.teacher.trim() && gap >= 0 && gap <= 35) {
      merged[merged.length - 1] = { date: previous.date, slot: { ...a, endMinutes: b.endMinutes,
        weekStart: Math.min(a.weekStart, b.weekStart), weekEnd: Math.max(a.weekEnd, b.weekEnd) } };
    } else merged.push(current);
  }
  return merged;
}
export interface AgendaOptions {
  scheduleTemplate?: readonly CourseSlot[];
  /** An explicitly empty live week suppresses template/demo fallback. */
  liveWeek?: readonly CourseOccurrence[] | null;
  demo?: boolean;
  demoExams?: readonly PlannerEvent[];
  events?: readonly PlannerEvent[];
}
export function agendaForDate(day: CalendarDay, options: AgendaOptions = {}): CourseOccurrence[] {
  const date = isoDate(day), week = weekNumberOf(day), out: CourseOccurrence[] = [];
  if (options.liveWeek != null) out.push(...options.liveWeek.filter(o => isoDate(o.date) === date));
  else if (week >= 1 && week <= teachingWeeks && !isHoliday(day)) {
    for (const slot of options.scheduleTemplate ?? []) {
      if (slot.weekday === weekdayOf(day) && slot.kind === 'course' && coversWeek(slot, week)) out.push({ date, slot });
    }
  }
  const planners = [
    ...(options.demo && options.liveWeek == null ? options.demoExams ?? [] : []),
    ...options.events ?? [],
  ];
  for (const event of planners) if (event.dateIso === date) out.push({ date, slot: plannerToSlot(event), plannerEventId: event.id });
  return mergeConsecutive(out);
}
/** Flutter homepage selects an ongoing or next event today, not tomorrow. */
export function nextAgenda(agenda: readonly CourseOccurrence[], now = new Date()): CourseOccurrence | null {
  const date = isoDate(now), minutes = now.getHours() * 60 + now.getMinutes();
  return [...agenda].sort((a, b) => a.slot.startMinutes - b.slot.startMinutes)
    .find(o => o.date === date && o.slot.endMinutes >= minutes) ?? null;
}
/** Parse portal data.day, or already camelCase occurrences from native transport. */
export function parseWeekOccurrences(raw: unknown): CourseOccurrence[] {
  if (Array.isArray(raw)) return records(raw).flatMap(row => {
    if (!isRecord(row.slot)) return [];
    try {
      const slot = row.slot;
      return [{ date: isoDate(text(row.date)), slot: createCourseSlot({
        weekday: finiteNumber(slot.weekday) ?? weekdayOf(text(row.date)),
        startMinutes: finiteNumber(slot.startMinutes) ?? 0, endMinutes: finiteNumber(slot.endMinutes) ?? 0,
        name: text(slot.name), room: text(slot.room).trim() || '待定', teacher: text(slot.teacher),
        kind: eventKind(slot.kind), weekStart: finiteNumber(slot.weekStart) ?? 1, weekEnd: finiteNumber(slot.weekEnd) ?? 99,
      }) }];
    } catch { return []; }
  });
  if (!isRecord(raw)) return [];
  const data = isRecord(raw.data) ? raw.data : raw;
  if (!isRecord(data.day)) return [];
  const out: CourseOccurrence[] = [];
  for (const [dateRaw, groups] of Object.entries(data.day)) {
    let date: string;
    try { date = isoDate(dateRaw); } catch { continue; }
    const slots = Array.isArray(groups) ? groups : isRecord(groups) ? Object.values(groups) : [];
    for (const group of slots) {
      const rows = Array.isArray(group) ? records(group) : isRecord(group) ? Object.values(group).filter(isRecord) : [];
      for (const row of rows) {
        const start = clockMinutes(row.startTime ?? row.start_time), end = clockMinutes(row.end);
        if (!text(row.con) || start === null || end === null) continue;
        out.push({ date, slot: createCourseSlot({ weekday: weekdayOf(date), startMinutes: start, endMinutes: end,
          name: text(row.con), room: text(row.location).trim() || '待定', teacher: text(row.teacher), kind: eventKind(row.kind) }) });
      }
    }
  }
  return out;
}
function eventKind(raw: unknown): EventKind { return raw === 'exam' || raw === 'custom' ? raw : 'course'; }
function clockMinutes(raw: unknown): number | null {
  const match = /(?:T|\s)(\d{1,2}):(\d{2})/.exec(text(raw));
  if (!match || +match[1] > 23 || +match[2] > 59) return null;
  return +match[1] * 60 + +match[2];
}
