import type { AppState } from '../../state/model.ts';

interface Ports {
  mobileDevice: boolean;
  state: Pick<AppState, 'theme' | 'accent' | 'systemAccent' | 'reducedMotion' | 'largeText' | 'interfaceStyle'>;
  systemColorScheme: MediaQueryList;
}

export function createPreferences({ mobileDevice, state, systemColorScheme }: Ports) {
  function effectiveTheme(): 'light' | 'dark' { return state.theme === 'system' ? (systemColorScheme.matches ? 'dark' : 'light') : state.theme; }
  function effectiveAccent(): string {
    if (state.accent === 'system') return /^#[0-9a-f]{6}$/i.test(state.systemAccent) ? state.systemAccent : '#3553a2';
    return ({ neu: '#3553a2', teal: '#0f766e', green: '#26745b', violet: '#6955a3', amber: '#925b11', rose: '#a84359' } as const)[state.accent];
  }

  function applyPreferences(value: unknown): void {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return;
    const preferences = value as Record<string, unknown>;
    if (preferences.theme === 'light' || preferences.theme === 'dark' || preferences.theme === 'system') state.theme = preferences.theme;
    if (preferences.accent === 'neu' || preferences.accent === 'teal' || preferences.accent === 'green' || preferences.accent === 'violet' || preferences.accent === 'amber' || preferences.accent === 'rose' || (preferences.accent === 'system' && mobileDevice)) state.accent = preferences.accent;
    if (typeof preferences.reducedMotion === 'boolean') state.reducedMotion = preferences.reducedMotion;
    if (typeof preferences.largeText === 'boolean') state.largeText = preferences.largeText;
    if (preferences.interfaceStyle === 'auto' || preferences.interfaceStyle === 'ios' || preferences.interfaceStyle === 'material') state.interfaceStyle = preferences.interfaceStyle;
  }
  return { effectiveTheme, effectiveAccent, applyPreferences };
}
