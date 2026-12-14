/** Pure portal data contracts. Wire data uses camelCase; dates are ISO strings. */
export const portalBase = 'https://personal.neu.edu.cn/portal';
export type JsonRecord = Record<string, unknown>;
export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function records(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}
export function text(value: unknown, fallback = ''): string {
  return value === null || value === undefined ? fallback : String(value);
}
export function finiteNumber(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
export function finiteInteger(value: unknown): number | null {
  if (typeof value === 'string' && !/^[+-]?\d+$/.test(value.trim())) return null;
  const number = finiteNumber(value);
  return number !== null && Number.isInteger(number) ? number : null;
}
export interface PortalUser {
  uid: string;
  name: string;
  sid: string;
  identity: string;
  department: string;
  email: string;
  avatarUrl: string;
}
export function parsePortalUser(raw: unknown): PortalUser {
  const row = isRecord(raw) ? raw : {};
  return {
    uid: text(row.uid).trim(), name: text(row.name).trim(),
    sid: text(row.sid ?? row.xgh).trim(), identity: text(row.identity).trim(),
    department: text(row.department ?? row.depart).trim(), email: text(row.email).trim(),
    avatarUrl: text(row.avatarUrl ?? row.avatar).trim(),
  };
}
export function hasProfile(user: PortalUser): boolean { return !!(user.name || user.sid); }
export function hasCoreProfile(user: PortalUser): boolean {
  return !!(user.name && user.sid && user.identity && user.department);
}
export function userDisplayName(user: PortalUser): string { return user.name || user.sid || '东大师生'; }
export function userDetails(user: PortalUser): string {
  return [user.sid, user.identity, user.department].filter(Boolean).join(' · ');
}
export function samePortalAccount(previous: PortalUser, next: PortalUser): boolean {
  if (previous.uid || next.uid) return !!previous.uid && previous.uid === next.uid;
  return !!previous.sid && previous.sid === next.sid;
}
export function mergePortalUser(previous: PortalUser, newer: PortalUser): PortalUser {
  if ((previous.uid && newer.uid && previous.uid !== newer.uid) ||
      (previous.sid && newer.sid && previous.sid !== newer.sid)) return { ...newer };
  return {
    uid: newer.uid || previous.uid, name: newer.name || previous.name,
    sid: newer.sid || previous.sid, identity: newer.identity || previous.identity,
    department: newer.department || previous.department, email: newer.email || previous.email,
    avatarUrl: newer.avatarUrl || previous.avatarUrl,
  };
}
export type EventKind = 'course' | 'exam' | 'custom';
export interface CourseSlot {
  weekday: number; // Monday=1 … Sunday=7
  startMinutes: number;
  endMinutes: number;
  name: string;
  room: string;
  teacher: string;
  kind: EventKind;
  weekStart: number;
  weekEnd: number;
}
export interface PlannerEvent {
  id: string;
  name: string;
  dateIso: string;
  startMinutes: number;
  endMinutes: number;
  room: string;
  note: string;
  kind: 'exam' | 'custom';
  deletable: boolean;
}
export interface CourseOccurrence { date: string; slot: CourseSlot; plannerEventId?: string }
export function createCourseSlot(
  slot: Pick<CourseSlot, 'weekday' | 'startMinutes' | 'endMinutes' | 'name' | 'room'> & Partial<CourseSlot>,
): CourseSlot {
  return { teacher: '', kind: 'course', weekStart: 1, weekEnd: 99, ...slot };
}
export function coversWeek(slot: CourseSlot, week: number): boolean {
  return slot.weekStart === 0 || (week >= slot.weekStart && week <= slot.weekEnd);
}
export interface NewsItem {
  id: string; title: string; date: string; category: string; url: string; picUrl: string;
}
export interface PortalApp {
  name: string; appId: string; url: string; mobileUrl: string; iconUrl: string;
  desc: string; category: string; visits: number;
}
export interface TodoItem {
  title: string; instance: string; node: string; percent: number; time: string; url: string;
}
export interface DataCard { name: string; value: string; unit: string }
export interface ServiceEntry { name: string; desc: string; url: string }
export interface ServiceSection { name: string; entries: ServiceEntry[] }
export function createPortalApp(app: Pick<PortalApp, 'name'> & Partial<PortalApp>): PortalApp {
  return { url: '', appId: '', mobileUrl: '', iconUrl: '', desc: '', category: '', visits: 0, ...app };
}
