import { call, type LocalState } from '../../platform/native.ts';
import { writePreview } from '../../platform/preview.ts';
import type { Tone, AppState } from '../../state/model.ts';
import { errText } from '../../shared/format.ts';

interface Ports {
  desktop: boolean;
  hydrateLocal: (incoming: LocalState) => void;
  isCurrentIdentityRequest: (epoch: number, scope: string) => boolean;
  mobileDevice: boolean;
  notice: (message: string, tone?: Tone) => void;
  readEpoch: () => number;
  readScope: () => string;
  render: (scrollTop?: number) => void;
  sessionNumber: () => number;
  setBusy: (value: boolean) => void;
  state: Pick<AppState, 'accent' | 'systemAccent' | 'theme' | 'reducedMotion' | 'largeText' | 'interfaceStyle' | 'access' | 'vpnOn'>;
}

export function createSettingsEffects(
  { desktop, hydrateLocal, isCurrentIdentityRequest, mobileDevice, notice, readEpoch, readScope, render, sessionNumber, setBusy, state }: Ports,
) {
  async function refreshSystemAccent(): Promise<void> {
    if (!desktop || !mobileDevice || state.accent !== 'system') return;
    try {
      const result = await call('get_system_accent');
      if (/^#[0-9a-f]{6}$/i.test(result.accent)) { state.systemAccent = result.accent; render(); }
    } catch { /* Unsupported platform falls back to the NEU accent. */ }
  }

  async function saveSettings(): Promise<void> {
    if (!desktop) {
      const preferences = { theme: state.theme, accent: state.accent, reducedMotion: state.reducedMotion, largeText: state.largeText, interfaceStyle: state.interfaceStyle };
      writePreview('neu-workstation-preferences', JSON.stringify(preferences));
      writePreview('neu-workstation-theme', state.theme);
      notice('本机偏好已保存。'); return;
    }
    const epoch = readEpoch(), scope = readScope(), sessionEpoch = sessionNumber();
    setBusy(true); try {
      const saved = await call('save_data', { data: { preferences: { theme: state.theme, accent: state.accent, reducedMotion: state.reducedMotion, largeText: state.largeText, interfaceStyle: state.interfaceStyle } } });
      if (!isCurrentIdentityRequest(epoch, scope)) return;
      hydrateLocal(saved);
      const afterSaveEpoch = readEpoch(), afterSaveScope = readScope();
      const result = await call('set_access_mode', { mode: state.access });
      if (!isCurrentIdentityRequest(afterSaveEpoch, afterSaveScope)) return;
      hydrateLocal(result); state.access = result.accessMode ?? state.access; state.vpnOn = result.vpnOn ?? state.access === 'webvpn'; notice('本机偏好已保存。', 'good');
    } catch (error) { if (sessionEpoch === sessionNumber()) notice(errText(error), 'error'); }
    finally { if (sessionEpoch === sessionNumber()) setBusy(false); }
  }
  return { refreshSystemAccent, saveSettings };
}
