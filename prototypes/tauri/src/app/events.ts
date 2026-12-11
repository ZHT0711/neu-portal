import type { AccessMode } from '../platform/native.ts';
import type { AppState } from '../state/model.ts';
import { createActions } from '../ui/actions.ts';

interface Ports {
  actions: Pick<ReturnType<typeof createActions>, 'run'>;
  addPlannerEvent: (form: HTMLFormElement) => Promise<void>;
  app: HTMLDivElement;
  onDirectoryKeyDown: (event: KeyboardEvent) => void;
  passwordAuth: (form: HTMLFormElement) => Promise<void>;
  refreshLearningResults: () => void;
  refreshServiceFilters: () => void;
  refreshSystemAccent: () => Promise<void>;
  render: (scrollTop?: number) => void;
  state: Pick<AppState, 'learningQuery' | 'query' | 'remember' | 'vpnOn' | 'reducedMotion' | 'largeText' | 'theme' | 'accent' | 'systemAccent' | 'interfaceStyle' | 'access' | 'notice'>;
  syncSearchInputs: () => void;
}

export function bindEvents(
  { actions, addPlannerEvent, app, onDirectoryKeyDown, passwordAuth, refreshLearningResults, refreshServiceFilters, refreshSystemAccent, render, state, syncSearchInputs }: Ports,
) {
  app.addEventListener('keydown', onDirectoryKeyDown);
  app.addEventListener('input', event => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.dataset.learningSearch) { state.learningQuery = target.value; refreshLearningResults(); return; }
    if (!(target instanceof HTMLInputElement) || !target.dataset.search) return;
    if (event instanceof InputEvent && event.isComposing) return;
    state.query = target.value; syncSearchInputs(); const selection = target.selectionStart; refreshServiceFilters(); target.focus(); if (selection !== null) target.setSelectionRange(selection, selection);
  });
  app.addEventListener('compositionend', event => {
    const target = event.target; if (!(target instanceof HTMLInputElement) || !target.dataset.search) return;
    state.query = target.value; syncSearchInputs(); refreshServiceFilters(); target.focus(); target.setSelectionRange(target.value.length, target.value.length);
  });
  app.addEventListener('change', event => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.dataset.remember) { state.remember = target.checked; return; }
    if (target instanceof HTMLInputElement && target.dataset.setting === 'vpn') { state.vpnOn = target.checked; render(); return; }
    if (target instanceof HTMLInputElement && target.dataset.setting === 'reducedMotion') { state.reducedMotion = target.checked; render(); return; }
    if (target instanceof HTMLInputElement && target.dataset.setting === 'largeText') { state.largeText = target.checked; render(); return; }
    if (!(target instanceof HTMLSelectElement)) return;
    if (target.dataset.setting === 'theme') { state.theme = target.value as 'light' | 'dark' | 'system'; render(); }
    if (target.dataset.setting === 'accent') { state.accent = target.value as typeof state.accent; state.systemAccent = ''; render(); void refreshSystemAccent(); }
    if (target.dataset.setting === 'interface') { state.interfaceStyle = target.value as typeof state.interfaceStyle; render(); }
    if (target.dataset.setting === 'access') { state.access = target.value as AccessMode; }
  });
  app.addEventListener('submit', event => {
    const form = event.target;
    if (form instanceof HTMLFormElement && form.dataset.form === 'planner') { event.preventDefault(); void addPlannerEvent(form); return; }
    if (!(form instanceof HTMLFormElement) || form.dataset.form !== 'password') return;
    event.preventDefault(); void passwordAuth(form);
  });

  app.addEventListener('click', async event => {
    const target = event.target; if (!(target instanceof Element)) return;
    const nav = target.closest<HTMLElement>('[data-action]'); if (!nav) return;
    const action = nav.dataset.action ?? '';
    await actions.run(action, nav);
  });
  window.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); document.querySelector<HTMLInputElement>('input[data-search="true"]')?.focus(); }
    if (event.key === '/' && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) { event.preventDefault(); document.querySelector<HTMLInputElement>('input[data-search="true"]')?.focus(); }
    if (event.key === 'Escape' && state.notice) { state.notice = ''; render(); }
  });
}
