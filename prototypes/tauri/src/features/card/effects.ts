import type { AccountReads } from '../../state/requests.ts';
import { call } from '../../platform/native.ts';
import { services } from '../../shared/catalog.ts';
import { parsePortalUser } from '../../domain/index.ts';
import { mergeCardReport } from '../../domain/card.ts';
import type { Tone, AppState } from '../../state/model.ts';
import { errText } from '../../shared/format.ts';

interface Ports extends AccountReads {
  desktop: boolean;
  notice: (message: string, tone?: Tone) => void;
  openService: (name: string, url: string) => Promise<void>;
  render: (scrollTop?: number) => void;
  state: Pick<AppState, 'cardMonth' | 'mode' | 'local' | 'card' | 'serviceLabels'>;
}

export function createCardEffects(
  { beginAccountRequest, desktop, isCurrentAccountRequest, liveReady, notice, openService, readEpoch, readScope, render, state }: Ports,
) {
  async function cardAction(open = false, requestedMonth = state.cardMonth): Promise<void> {
    if (open) { const service = services.find(s => /一卡通/.test(s.name)); if (service) await openService(service.name, service.url); return; }
    if (state.mode === 'demo') { notice('离线示例不会读取校园卡账户。'); return; }
    if (!desktop || !liveReady()) { notice('请在桌面应用登录校园卡官方页面后再同步。', 'error'); return; }
    const who = state.local?.profile ? parsePortalUser(state.local.profile) : null;
    const accountKey = who?.uid || who?.sid || '';
    if (!accountKey) { notice('尚未确认当前校园账号，无法安全合并校园卡缓存。', 'error'); return; }
    const epoch = readEpoch(), scope = readScope(), generation = beginAccountRequest('card');
    state.card.status = 'loading'; state.card.error = ''; render();
    try {
      const month = requestedMonth;
      const report = await call('collect_browser_data', { label: state.serviceLabels.ecard ?? '', target: 'card', args: { month } });
      if (!isCurrentAccountRequest(epoch, scope, 'card', generation) || accountKey !== scope) return;
      const nextState = mergeCardReport({ balance: report.balance ?? null, bills: report.bills ?? null, month: report.month ?? month, truncated: report.truncated ?? false, warnings: report.warnings ?? [] }, accountKey, state.card.data);
      if (!nextState.balance && !nextState.months[month]) throw new Error(report.warnings?.join('；') || '校园卡页面没有返回有效数据。');
      state.card.data = nextState;
      state.card.status = 'ready'; state.card.error = ''; notice(nextState.warnings.length ? nextState.warnings.join('；') : '校园卡数据已更新。', nextState.warnings.length ? 'info' : 'good');
    } catch (error) {
      if (!isCurrentAccountRequest(epoch, scope, 'card', generation)) return;
      state.card.status = 'error'; state.card.error = errText(error); notice(state.card.error, 'error');
    }
    render();
  }
  return { cardAction };
}
