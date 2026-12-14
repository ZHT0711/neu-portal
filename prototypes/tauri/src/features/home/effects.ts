import type { AccountReads } from '../../state/requests.ts';
import { call } from '../../platform/native.ts';
import type { Tone, AppState } from '../../state/model.ts';
import { errText } from '../../shared/format.ts';

interface Ports extends AccountReads {
  desktop: boolean;
  notice: (message: string, tone?: Tone) => void;
  render: (scrollTop?: number) => void;
  state: Pick<AppState, 'dashboard' | 'page'>;
}

export function createHomeEffects({ beginAccountRequest, desktop, isCurrentAccountRequest, liveReady, notice, readEpoch, readScope, render, state }: Ports) {
  async function refreshDashboard(): Promise<void> {
    if (!desktop || !liveReady()) { if (!desktop) notice('请在桌面应用连接学校账户后刷新门户数据。'); return; }
    const epoch = readEpoch(), scope = readScope(), generation = beginAccountRequest('dashboard');
    state.dashboard.status = 'loading'; state.dashboard.error = ''; render();
    try {
      const data = await call('portal_dashboard');
      if (!isCurrentAccountRequest(epoch, scope, 'dashboard', generation)) return;
      state.dashboard.data = data; state.dashboard.status = 'ready'; state.dashboard.error = '';
    } catch (error) {
      if (!isCurrentAccountRequest(epoch, scope, 'dashboard', generation)) return;
      state.dashboard.status = 'error'; state.dashboard.error = errText(error);
    }
    if (['home', 'services', 'card', 'settings'].includes(state.page)) render();
  }
  return { refreshDashboard };
}
