import type { ActionRegistry } from '../../ui/actions.ts';

interface Ports {
  actions: ActionRegistry;
  refreshDashboard: () => Promise<void>;
}

export function registerHomeActions({ actions, refreshDashboard }: Ports) {
  actions.on('refresh-dashboard', async () => { await refreshDashboard(); });
}
