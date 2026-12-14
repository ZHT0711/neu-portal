import type { Page } from '../state/routes.ts';
import type { AppState } from '../state/model.ts';
import type { ActionRegistry } from '../ui/actions.ts';

interface Ports {
  actions: ActionRegistry;
  effectiveTheme: () => "light" | "dark";
  go: (page: Page) => void;
  render: (scrollTop?: number) => void;
  state: Pick<AppState, 'theme' | 'notice'>;
  toggleDemo: () => void;
}

export function registerShellActions({ actions, effectiveTheme, go, render, state, toggleDemo }: Ports) {
  actions.prefix('go:', (action) => { const page = action.slice(3) as Page; if (['home','schedule','services','learning','grades','card','settings','more'].includes(page)) go(page); });
  actions.on('toggle-demo', () => { toggleDemo(); });
  actions.on('theme', () => { state.theme = effectiveTheme() === 'light' ? 'dark' : 'light'; render(); });
  actions.on('dismiss-notice', () => { state.notice = ''; render(); });
}
