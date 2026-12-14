import { isTauri } from '../platform/native.ts';
import type { Page } from '../state/routes.ts';
import { createServiceDirectory } from '../features/directory/index.ts';
import { createState } from '../state/model.ts';
import { createActions } from '../ui/actions.ts';
import { renderMore } from '../ui/more.ts';
import { createPreferences } from '../features/settings/preferences.ts';
import { createPresentation } from './presentation.ts';
import { createSettingsView } from '../features/settings/view.ts';
import { createServiceEffects } from '../features/directory/effects.ts';
import { createSession } from './session.ts';
import { createSettingsEffects } from '../features/settings/effects.ts';
import { createHomeEffects } from '../features/home/effects.ts';
import { createScheduleEffects } from '../features/schedule/effects.ts';
import { createLearningView } from '../features/learning/view.ts';
import { createLearningEffects } from '../features/learning/effects.ts';
import { createGradesView } from '../features/grades/view.ts';
import { createGradesEffects } from '../features/grades/effects.ts';
import { createCardView } from '../features/card/view.ts';
import { createCardEffects } from '../features/card/effects.ts';
import { createAccountEffects } from '../features/account/effects.ts';
import { createNavigation } from './navigation.ts';
import { createHomeView } from '../features/home/view.ts';
import { createScheduleView } from '../features/schedule/view.ts';
import { createShell } from './shell.ts';
import { registerShellActions } from './actions.ts';
import { registerHomeActions } from '../features/home/actions.ts';
import { registerDirectoryActions } from '../features/directory/actions.ts';
import { registerLearningActions } from '../features/learning/actions.ts';
import { registerAccountActions } from '../features/account/actions.ts';
import { registerGradesActions } from '../features/grades/actions.ts';
import { registerScheduleActions } from '../features/schedule/actions.ts';
import { registerCardActions } from '../features/card/actions.ts';
import { registerSettingsActions } from '../features/settings/actions.ts';
import { bindEvents } from './events.ts';
import { startSession } from './startup.ts';

export function startApp() {
  const app = document.querySelector<HTMLDivElement>('#app')!;
  const desktop = isTauri();
  const mobileDevice = /android|iphone|ipad|ipod/i.test(navigator.userAgent) || (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const state = createState(desktop);
  const systemColorScheme = window.matchMedia('(prefers-color-scheme: dark)');
  const actions = createActions();
  // Event callbacks can request a render after the shell is composed (no event is attached before then).
  function render(scrollTop?: number): void { shell.render(scrollTop); }

  // Application-wide presentation and native/session capabilities.
  const { effectiveTheme, effectiveAccent, applyPreferences } = createPreferences({ mobileDevice, state, systemColorScheme });
  const { notice, setBusy, withSource, profile, listData, dashboardFieldIsStale } = createPresentation({ render, state });
  const { renderSettings } = createSettingsView({ desktop, mobileDevice, profile, state });
  const { openService } = createServiceEffects({ desktop, notice, state });
  const {
    searchBox, featuredServices, renderCatalogSection, renderServices, syncSearchInputs, refreshServiceFilters,
    resetViewport, refreshServiceViewport, scheduleServiceWindowRefresh, onKeyDown: onDirectoryKeyDown,
  } = createServiceDirectory(state, dashboardFieldIsStale);
  const { readEpoch, readScope, sessionNumber, nextSession, liveReady, beginAccountRequest, isCurrentIdentityRequest, isCurrentAccountRequest, isCurrentSessionRequest, resetAccountData, hydrateLocal } = createSession({ applyPreferences, state });
  const requestGuards = { beginAccountRequest, isCurrentAccountRequest, liveReady, readEpoch, readScope };
  const { refreshSystemAccent, saveSettings } = createSettingsEffects({ desktop, hydrateLocal, isCurrentIdentityRequest, mobileDevice, notice, readEpoch, readScope, render, sessionNumber, setBusy, state });

  // Per-feature effects and views (factories do not fetch or add listeners).
  const { refreshDashboard } = createHomeEffects({ ...requestGuards, desktop, notice, render, state });
  const { localAgenda, loadWeek, addPlannerEvent, deletePlannerEvent, loadBrowserEvents, selectScheduleDate, moveWeek, selectDay, selectOccurrence } = createScheduleEffects({ ...requestGuards, desktop, hydrateLocal, isCurrentIdentityRequest, notice, render, setBusy, state });
  const { renderLearning, refreshLearningResults } = createLearningView({ liveReady, state });
  const { syncLearning } = createLearningEffects({ ...requestGuards, desktop, notice, render, state });
  const { renderGrades } = createGradesView({ liveReady, state, withSource });
  const { loadGrades } = createGradesEffects({ ...requestGuards, desktop, notice, render, state });
  const { renderCardPage } = createCardView({ listData, liveReady, state, withSource });
  const { cardAction } = createCardEffects({ ...requestGuards, desktop, notice, openService, render, state });
  const { go, toggleDemo, refreshSessionPage } = createNavigation({ isCurrentSessionRequest, liveReady, loadGrades, loadWeek, nextSession, readScope, refreshDashboard, render, resetAccountData, state });
  const { refreshLocal, openCas, clearSession, loadCaptcha, passwordAuth, requestSms, submitSms } = createAccountEffects({ desktop, hydrateLocal, isCurrentSessionRequest, nextSession, notice, refreshSessionPage, render, resetAccountData, sessionNumber, setBusy, state });
  const { renderHome } = createHomeView({ dashboardFieldIsStale, featuredServices, listData, liveReady, localAgenda, profile, renderCatalogSection, state, withSource });
  const { renderSchedule } = createScheduleView({ liveReady, loadWeek, localAgenda, render, selectDay, selectOccurrence, selectScheduleDate, state, withSource });

  // Only the composition root knows every route.
  const pages: Record<Page, () => HTMLElement> = { home: renderHome, schedule: renderSchedule, services: renderServices, learning: renderLearning, grades: renderGrades, card: renderCardPage, settings: renderSettings,
    more: () => renderMore({
      user: state.mode === 'demo' || liveReady() ? profile() : null,
      demo: state.mode === 'demo', connected: liveReady(), stale: dashboardFieldIsStale('profile'),
    }), };
  const shell = createShell({ app, desktop, effectiveAccent, effectiveTheme, pages, refreshLearningResults, refreshServiceViewport, resetViewport, scheduleServiceWindowRefresh, searchBox, state });

  // Register commands before connecting delegated events and restoring the session.
  registerShellActions({ actions, effectiveTheme, go, render, state, toggleDemo });
  registerHomeActions({ actions, refreshDashboard });
  registerDirectoryActions({ actions, openService, refreshServiceFilters, state, syncSearchInputs });
  registerLearningActions({ actions, openService, render, state, syncLearning });
  registerAccountActions({ actions, clearSession, loadCaptcha, openCas, refreshLocal, requestSms, submitSms });
  registerGradesActions({ actions, loadGrades, openService });
  registerScheduleActions({ actions, deletePlannerEvent, loadWeek, moveWeek, render, selectScheduleDate, state });
  registerCardActions({ actions, cardAction, render, state });
  registerSettingsActions({ actions, notice, saveSettings });
  bindEvents({ actions, addPlannerEvent, app, onDirectoryKeyDown, passwordAuth, refreshLearningResults, refreshServiceFilters, refreshSystemAccent, render, state, syncSearchInputs });
  startSession({ applyPreferences, desktop, hydrateLocal, isCurrentSessionRequest, loadBrowserEvents, nextSession, refreshSessionPage, refreshSystemAccent, render, scheduleServiceWindowRefresh, state, systemColorScheme });
}
