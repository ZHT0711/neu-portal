import type { AccessMode, BrowserSource, LocalState, PortalDashboard, PortalWeek, PortalGradeReport, CaptchaResult, SmsResult } from '../platform/native.ts';
import type { Page } from './routes.ts';
import { weekNumberOf, isoDate, type CourseOccurrence, type PlannerEvent, type CGReport } from '../domain/index.ts';
import type { LearningReport, LearningPlatform } from '../domain/learning.ts';
import type { CardState } from '../domain/card.ts';

export type Mode = 'live' | 'demo';
export type Tone = 'info' | 'good' | 'error';
export type Resource<T> = { status: 'idle' | 'loading' | 'ready' | 'error'; data: T | null; error: string };
export type AccountRequestKey = 'dashboard' | 'week' | 'todayWeek' | 'grades' | 'card' | 'cg' | 'mooc' | 'chaoxing';

export interface AppState {
  scheduleView: 'days' | 'periods';
  page: Page; mode: Mode; local: LocalState | null; dashboard: Resource<PortalDashboard>;
  week: Resource<PortalWeek>; todayWeek: Resource<PortalWeek>; grades: Resource<PortalGradeReport>; cg: Resource<CGReport>; learningReports: Partial<Record<LearningPlatform, Resource<LearningReport>>>; learningPlatform: LearningPlatform; learningFilter: 'all' | 'pending' | 'completed' | 'overdue'; learningQuery: string;
  card: Resource<CardState>; events: PlannerEvent[]; notice: string; tone: Tone; query: string; category: string;
  weekNumber: number; selectedDate: string; selectedScheduleEvent: CourseOccurrence | null; cardMonth: string; theme: 'light' | 'dark' | 'system'; accent: 'neu' | 'teal' | 'green' | 'violet' | 'amber' | 'rose' | 'system'; systemAccent: string; reducedMotion: boolean; largeText: boolean; interfaceStyle: 'auto' | 'ios' | 'material'; access: AccessMode; vpnOn: boolean;
  serviceLabels: Partial<Record<BrowserSource, string>>; remember: boolean;
  captcha: CaptchaResult | null; sms: SmsResult | null; authChallenge: string;
  pending: boolean; loadingLocal: boolean; mobileMore: boolean;
}

export function createState(desktop: boolean): AppState {
  return {
    scheduleView: 'days',
    page: 'home', mode: 'live', local: null, dashboard: resource(), week: resource(), todayWeek: resource(), grades: resource(), cg: resource(), learningReports: {}, learningPlatform: 'mooc', learningFilter: 'pending', learningQuery: '', card: resource(), events: [],

    notice: '', tone: 'info', query: '', category: '全部', weekNumber: weekNumberOf(new Date()), selectedDate: isoDate(new Date()), selectedScheduleEvent: null, cardMonth: `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`,
    theme: 'system', accent: 'neu', systemAccent: '', reducedMotion: false, largeText: false, interfaceStyle: 'auto', access: 'auto', vpnOn: false, serviceLabels: {}, remember: false, captcha: null, sms: null, authChallenge: '', pending: false, loadingLocal: desktop, mobileMore: false,
  };
}
export function resource<T>(): Resource<T> { return { status: 'idle', data: null, error: '' }; }
