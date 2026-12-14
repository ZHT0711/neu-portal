import { el, button, heading, sectionTitle, emptyState, loadingState } from '../../ui/elements.ts';
import { demoDataCards } from '../../demo/index.ts';
import type { DataCard } from '../../domain/index.ts';
import { cardMonthTotals } from '../../domain/card.ts';
import type { AppState } from '../../state/model.ts';
import { monthNow } from '../../shared/format.ts';

interface Ports {
  listData: <T>(live: unknown, demo: readonly T[]) => T[];
  liveReady: () => boolean;
  state: Readonly<Pick<AppState, 'mode' | 'card' | 'dashboard' | 'cardMonth'>>;
  withSource: (label: string) => HTMLElement;
}

export function createCardView({ listData, liveReady, state, withSource }: Ports) {
  function renderCardPage(): HTMLElement {
    const page = el('div', 'page'); page.append(heading('CAMPUS CARD', '校园卡', '余额与交易明细仅从校园卡官方页面读取，不以空值或示例余额代替。'));
    const tools = el('div', 'page-actions'); tools.append(withSource('校园卡官方页面'), button('打开校园卡', 'card-open', 'button quiet'), button('同步校园卡', 'card-sync', 'button primary')); page.append(tools);
    if (state.mode === 'live' && !liveReady()) { page.append(emptyState('校园卡数据暂不可用', '连接校园账户并在官方校园卡页面登录后，再主动读取。', 'go:settings')); return page; }
    if (state.card.status === 'error' && state.mode === 'live') page.append(el('div', 'inline-error', `校园卡读取失败：${state.card.error}`));
    if (state.mode === 'live' && state.card.data) {
      for (const warning of state.card.data.warnings) page.append(el('p', 'inline-error', warning));
    }
    const snapshot = state.mode === 'demo' ? demoDataCards : listData<DataCard>(state.dashboard.data?.dataCards, []);
    const balance = state.card.data?.balance;
    const balanceCard = el('section', 'card balance-panel'); balanceCard.append(el('span', 'eyebrow', 'WALLET BALANCE'), el('h2', '', '主钱包余额'));
    if (state.card.status === 'loading' && state.mode === 'live') balanceCard.append(loadingState('正在读取余额…'));
    else if (balance && state.mode === 'live') { balanceCard.append(el('strong', 'balance-value', `¥ ${balance.balance.toFixed(2)}`)); if (balance.subsidy !== null) balanceCard.append(el('p', 'muted', `补助余额 ¥ ${balance.subsidy.toFixed(2)}`)); if (balance.status) balanceCard.append(el('p', 'muted', balance.status)); }
    else if (state.mode === 'demo') { const demoBalance = snapshot.find(item => item.name === '校园卡余额'); balanceCard.append(el('strong', 'balance-value masked', demoBalance?.value === '***' ? '¥ ＊＊＊' : '示例未提供')); balanceCard.append(el('p', 'muted', '此卡余额为离线示例，不是真实账户数据。')); }
    else balanceCard.append(emptyState('尚未读取余额', '只有同步成功后才显示金额。'));
    page.append(balanceCard);
    if (state.mode === 'live') {
      const bills = el('section', 'card bills-panel'); const month = state.card.data?.months[state.cardMonth]; bills.append(sectionTitle('交易流水', 'TRANSACTIONS'));
      const monthNav = el('div', 'month-nav'); const previous = button('←', 'card-month-prev', 'icon-button'), next = button('→', 'card-month-next', 'icon-button'); previous.setAttribute('aria-label', '上个月'); next.setAttribute('aria-label', '下个月'); previous.disabled = state.cardMonth <= '2000-01'; next.disabled = state.cardMonth >= monthNow(); monthNav.append(previous, el('strong', '', state.cardMonth), next); bills.append(monthNav, withSource('已读取的本地快照'));
      if (!month) bills.append(emptyState('尚无此月流水', '选择月份后点击同步校园卡，从官方页面读取。'));
      else {
        const totals = cardMonthTotals(month); bills.append(el('p', 'muted', `收入 ¥${totals.income.toFixed(2)} · 支出 ¥${totals.expense.toFixed(2)}${month.truncated ? ' · 仅显示前 10 页，更多流水请在卡务网页查看' : ''}`));
        if (!month.bills.length) bills.append(emptyState('该月没有流水记录', '官方页面返回了空的交易清单。'));
        for (const bill of month.bills) {
          const row = el('div', 'bill-row'); const detail = el('div'); detail.append(el('strong', '', bill.subject || '校园卡交易'), el('time', '', bill.timeText));
          const metadata = [bill.station, bill.balanceAfter !== null ? `余额 ¥${bill.balanceAfter.toFixed(2)}` : '', bill.fee !== null && bill.fee !== 0 ? `手续费 ¥${bill.fee.toFixed(2)}` : ''].filter(Boolean);
          if (metadata.length) detail.append(el('small', 'muted', metadata.join(' · ')));
          row.append(detail, el('strong', bill.amount < 0 ? 'expense' : 'income', `${bill.amount < 0 ? '−' : '+'}¥${Math.abs(bill.amount).toFixed(2)}`)); bills.append(row);
        }
      }
      page.append(bills);
    } else { const note = el('section', 'card bills-panel'); note.append(sectionTitle('交易流水', 'TRANSACTIONS'), emptyState('示例没有交易明细', '不会凭空生成校园消费记录。')); page.append(note); }
    return page;
  }
  return { renderCardPage };
}
