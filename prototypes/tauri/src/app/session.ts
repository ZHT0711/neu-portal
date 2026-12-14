import type { LocalState } from '../platform/native.ts';
import { parsePlannerEvent, weekNumberOf, weekStartOf, parsePortalUser, parseWeekOccurrences } from '../domain/index.ts';
import { type AppState, type AccountRequestKey, resource } from '../state/model.ts';
import { monthNow } from '../shared/format.ts';

interface Ports {
  applyPreferences: (value: unknown) => void;
  state: Pick<AppState, 'mode' | 'dashboard' | 'week' | 'todayWeek' | 'grades' | 'cg' | 'learningReports' | 'card' | 'serviceLabels' | 'selectedScheduleEvent' | 'learningQuery' | 'learningFilter' | 'cardMonth' | 'local' | 'access' | 'weekNumber' | 'events'>;
}

export function createSession({ applyPreferences, state }: Ports) {
  let accountScope = '';

  let accountEpoch = 0;

  let sessionRequestEpoch = 0;

  const accountRequestGenerations: Record<AccountRequestKey, number> = { dashboard: 0, week: 0, todayWeek: 0, grades: 0, card: 0, cg: 0, mooc: 0, chaoxing: 0 };

  function beginAccountRequest(key: AccountRequestKey): number { return ++accountRequestGenerations[key]; }
  function isCurrentSessionRequest(epoch: number): boolean { return epoch === sessionRequestEpoch && state.mode === 'live'; }
  function resetAccountData(nextScope = ''): void {
    accountEpoch++;
    for (const key of Object.keys(accountRequestGenerations) as AccountRequestKey[]) accountRequestGenerations[key]++;
    accountScope = nextScope;
    state.dashboard = resource(); state.week = resource(); state.todayWeek = resource(); state.grades = resource(); state.cg = resource(); state.learningReports = {}; state.card = resource(); state.serviceLabels = {};
    state.selectedScheduleEvent = null;
    state.learningQuery = ''; state.learningFilter = 'pending'; state.cardMonth = monthNow();
  }

  function hydrateLocal(incoming: LocalState): void {
    const identity = incoming.hasSession && incoming.profile ? parsePortalUser(incoming.profile) : null;
    const nextScope = identity?.uid || identity?.sid || '';
    const sameAccount = incoming.hasSession && !!nextScope && accountScope === nextScope;
    const previousData = state.local?.data;
    if (!incoming.hasSession || !nextScope || (accountScope && accountScope !== nextScope)) resetAccountData(nextScope);
    else if (!accountScope) accountScope = nextScope;
    const data = incoming.data ?? (sameAccount ? previousData : previousData ? { preferences: previousData.preferences, events: previousData.events } : null);
    state.local = { ...incoming, data };
    const preferences = data?.preferences && typeof data.preferences === 'object' ? data.preferences as Record<string, unknown> : null;
    applyPreferences(preferences);
    if (incoming.accessMode) state.access = incoming.accessMode;
    if (data?.portalCache) state.dashboard = { status: 'ready', data: data.portalCache, error: '' };
    if (data?.weekCache) {
      const cached = data.weekCache[weekStartOf(state.weekNumber)] ?? data.weekCache[String(state.weekNumber)];
      if (cached) state.week = { status: 'ready', data: parseWeekOccurrences(cached), error: '' };
      const todayWeek = weekNumberOf(new Date());
      const todayCached = data.weekCache[weekStartOf(todayWeek)] ?? data.weekCache[String(todayWeek)];
      if (todayCached) state.todayWeek = { status: 'ready', data: parseWeekOccurrences(todayCached), error: '' };
    }
    if (data?.gradeCache) state.grades = { status: 'ready', data: data.gradeCache, error: '' };
    if (Array.isArray(data?.events)) state.events = data.events.map(parsePlannerEvent).filter(event => event.id && event.name && /^\d{4}-\d{2}-\d{2}$/.test(event.dateIso));
  }

  function liveReady(): boolean { return state.mode === 'live' && !!state.local?.hasSession && !state.local.recovery; }
  function isCurrentIdentityRequest(epoch: number, scope: string): boolean { return epoch === accountEpoch && scope === accountScope; }
  function isCurrentAccountRequest(epoch: number, scope: string, key: AccountRequestKey, generation: number): boolean {
    return isCurrentIdentityRequest(epoch, scope) && generation === accountRequestGenerations[key] && liveReady();
  }
    function readEpoch() { return accountEpoch; }
    function readScope() { return accountScope; }
    function sessionNumber() { return sessionRequestEpoch; }
    function nextSession() { return ++sessionRequestEpoch; }
  return { readEpoch, readScope, sessionNumber, nextSession, liveReady, beginAccountRequest, isCurrentIdentityRequest, isCurrentAccountRequest, isCurrentSessionRequest, resetAccountData, hydrateLocal };
}
