import { smartSearchUrl } from '../../domain/index.ts';
import type { AppState } from '../../state/model.ts';
import type { ActionRegistry } from '../../ui/actions.ts';

interface Ports {
  actions: ActionRegistry;
  openService: (name: string, url: string) => Promise<void>;
  refreshServiceFilters: () => void;
  state: Pick<AppState, 'category' | 'query'>;
  syncSearchInputs: () => void;
}

export function registerDirectoryActions({ actions, openService, refreshServiceFilters, state, syncSearchInputs }: Ports) {
  actions.prefix('category:', (action) => { state.category = action.slice(9); refreshServiceFilters(); });
  actions.prefix('hot-search:', (action) => { state.query = action.slice(11); syncSearchInputs(); refreshServiceFilters(); });
  actions.on('smart-search', async () => { await openService('学校智慧搜索', smartSearchUrl(state.query)); });
  actions.prefix('service:', async (action, nav) => { await openService(nav.dataset.name ?? action.slice(8), nav.dataset.url ?? ''); });
}
