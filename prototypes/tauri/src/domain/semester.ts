/** Civil calendar arithmetic uses UTC internally, never device DST or UTC date slicing. */
export type CalendarDay = string | Date;
export function isoDate(day: CalendarDay): string {
  if (typeof day === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/.exec(day);
    if (!match) throw new Error('日期格式异常');
    const date = new Date(`${match[0].slice(0, 10)}T00:00:00Z`);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day.slice(0, 10)) throw new Error('日期无效');
    return day.slice(0, 10);
  }
  if (!Number.isFinite(day.getTime())) throw new Error('日期无效');
  return `${day.getFullYear().toString().padStart(4, '0')}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
}
function civilTime(day: CalendarDay): number { return Date.parse(`${isoDate(day)}T00:00:00Z`); }
export function addDays(day: CalendarDay, days: number): string {
  return new Date(civilTime(day) + days * 86400000).toISOString().slice(0, 10);
}
export function weekdayOf(day: CalendarDay): number { return new Date(civilTime(day)).getUTCDay() || 7; }
export const week1Start = '2026-08-30';
export const teachingWeeks = 16;
export const examWeeks = 2;
export const totalWeeks = teachingWeeks + examWeeks;
export const holidays: ReadonlySet<string> = new Set([
  '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04',
  '2026-10-05', '2026-10-06', '2026-10-07', '2027-01-01',
]);
export function weekNumberOf(day: CalendarDay): number {
  const sunday = civilTime(day) - (weekdayOf(day) % 7) * 86400000;
  return Math.trunc((sunday - civilTime(week1Start)) / (7 * 86400000)) + 1;
}
export function weekStartOf(week: number): string { return addDays(week1Start, 7 * (week - 1)); }
export function weekStartForDate(day: CalendarDay): string { return addDays(day, -(weekdayOf(day) % 7)); }
export function weekDates(day: CalendarDay): string[] {
  const start = weekStartForDate(day);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}
export function isHoliday(day: CalendarDay): boolean { return holidays.has(isoDate(day)); }
export function isExamWeek(week: number): boolean { return week > teachingWeeks && week <= totalWeeks; }
// Exact Flutter/portal timetable, including period 10's 20:50 end.
export const periodStarts: readonly number[] = [510, 565, 630, 685, 840, 895, 960, 1015, 1110, 1165];
export const periodEnds: readonly number[] = [555, 610, 675, 730, 885, 940, 1005, 1060, 1155, 1250];
export function hm(minutes: number): string {
  return `${String(Math.trunc(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
export function periodOf(minutes: number): number {
  const index = periodStarts.findIndex((start, i) => minutes >= start && minutes < periodEnds[i]);
  return index >= 0 ? index + 1 : minutes < periodStarts[0] ? 1 : periodStarts.length;
}
export const startPeriodOf = periodOf;
export function endPeriodOf(minutes: number): number {
  const index = periodStarts.findIndex((start, i) => minutes > start && minutes <= periodEnds[i]);
  return index >= 0 ? index + 1 : minutes < periodStarts[0] ? 1 : periodStarts.length;
}
export const Semester = {
  week1Start, teachingWeeks, examWeeks, totalWeeks, holidays, periodStarts, periodEnds,
  iso: isoDate, weekNumberOf, weekStartOf, isHoliday, isExamWeek, hm, periodOf, startPeriodOf, endPeriodOf,
} as const;
