import { invoke } from '@tauri-apps/api/core';
import type { CourseOccurrence } from '../domain/models.ts';
import type { GradeSemester } from '../domain/grades.ts';
import type { CardState } from '../domain/card.ts';

/* Parent-side contract: exact command names, camelCase arguments, and resolved JSON shapes. */
export type AccessMode = 'auto' | 'direct' | 'webvpn';
export type BrowserSource = 'cg' | 'mooc' | 'chaoxing' | 'ecard' | 'grades';
export type LearningSource = 'cg' | 'mooc' | 'chaoxing';
type BrowserCollectionArgs = { label: string; target: BrowserSource | 'card'; args: Record<string, unknown> };
export interface PortalDashboard { profile?: unknown; news?: unknown; todos?: unknown; dataCards?: unknown; apps?: unknown; services?: unknown; hotSearches?: unknown; errors?: unknown; staleFields?: string[] }
export type PortalWeek = CourseOccurrence[];
interface LocalCache { preferences?: Record<string, unknown>; portalCache?: PortalDashboard | null; weekCache?: Record<string, CourseOccurrence[]>; gradeCache?: PortalGradeReport | null; events?: unknown[] }
export interface LocalState { hasSession: boolean; recovery?: 'pending' | 'manual'; profile: unknown; syncError?: string | null; data?: LocalCache | null; accessMode?: AccessMode; vpnOn?: boolean }
export interface PortalGradeReport { semesters: GradeSemester[]; failedTerms: string[]; termErrors?: Record<string, string> | string[] }
type AuthOutcome = string | { requiresSecondAuth?: boolean; message?: string };
interface AuthResult { result: AuthOutcome; state: LocalState }
export type CaptchaResult = string;
export type SmsResult = { maskedPhone?: string };
type BrowserDataResult = { learning?: unknown; balance?: CardState['balance']; bills?: import('../domain/card.ts').CardBill[] | null; month?: string; truncated?: boolean; warnings?: string[] };
interface InvokeContract {
  load_local_state: { args: undefined; result: LocalState };
  portal_dashboard: { args: undefined; result: PortalDashboard };
  portal_week: { args: { startIso: string }; result: PortalWeek };
  portal_grades: { args: undefined; result: PortalGradeReport };
  authenticate_password: { args: { username: string; password: string; remember: boolean }; result: AuthResult };
  second_auth_captcha: { args: undefined; result: CaptchaResult };
  request_second_auth_sms: { args: { code: string }; result: void };
  submit_second_auth_sms: { args: { code: string; remember: boolean }; result: AuthResult };
  open_cas_login: { args: undefined; result: void };
  capture_login_state: { args: undefined; result: LocalState };
  refresh_portal_session: { args: undefined; result: LocalState };
  open_service: { args: { name: string; url: string }; result: string };
  set_access_mode: { args: { mode: AccessMode }; result: LocalState };
  save_data: { args: { data: unknown }; result: LocalState };
  get_system_accent: { args: undefined; result: { accent: string } };
  clear_local_session: { args: undefined; result: LocalState };
  collect_browser_data: { args: BrowserCollectionArgs; result: BrowserDataResult };
}
export async function call<K extends keyof InvokeContract>(command: K, ...args: InvokeContract[K]['args'] extends undefined ? [] : [InvokeContract[K]['args']]): Promise<InvokeContract[K]['result']> {
  return invoke<InvokeContract[K]['result']>(command, args[0] as InvokeContract[K]['args']);
}

export { isTauri } from '@tauri-apps/api/core';
