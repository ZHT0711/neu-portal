import { shiftCardMonth } from '../../domain/card.ts';
import type { AppState } from '../../state/model.ts';
import { monthNow } from '../../shared/format.ts';
import type { ActionRegistry } from '../../ui/actions.ts';

interface Ports {
  actions: ActionRegistry;
  cardAction: (open?: boolean, requestedMonth?: string) => Promise<void>;
  render: (scrollTop?: number) => void;
  state: Pick<AppState, 'cardMonth'>;
}

export function registerCardActions({ actions, cardAction, render, state }: Ports) {
  actions.on('card-open', async () => { await cardAction(true); });
  actions.on('card-sync', async () => { await cardAction(); });
  actions.on('card-month-prev', () => { if (state.cardMonth > '2000-01') state.cardMonth = shiftCardMonth(state.cardMonth, -1); render(); });
  actions.on('card-month-next', () => { if (state.cardMonth < monthNow()) state.cardMonth = shiftCardMonth(state.cardMonth, 1); render(); });
}
