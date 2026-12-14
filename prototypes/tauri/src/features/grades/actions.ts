import type { ActionRegistry } from '../../ui/actions.ts';

interface Ports {
  actions: ActionRegistry;
  loadGrades: (fromBrowser?: boolean) => Promise<void>;
  openService: (name: string, url: string) => Promise<void>;
}

export function registerGradesActions({ actions, loadGrades, openService }: Ports) {
  actions.on('load-grades', async () => { await loadGrades(); });
  actions.on('grades-open', async () => { await openService('教务成绩', 'https://jwxt.neu.edu.cn/jwapp/sys/homeapp/'); });
  actions.on('grades-browser-sync', async () => { await loadGrades(true); });
}
