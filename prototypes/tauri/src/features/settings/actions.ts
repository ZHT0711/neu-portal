import type { Tone } from '../../state/model.ts';
import type { ActionRegistry } from '../../ui/actions.ts';

interface Ports {
  actions: ActionRegistry;
  notice: (message: string, tone?: Tone) => void;
  saveSettings: () => Promise<void>;
}

export function registerSettingsActions({ actions, notice, saveSettings }: Ports) {
  actions.on('save-settings', async () => { await saveSettings(); });
  actions.on('collection-info', () => { notice('固定采集：CG 作业状态；MOOC / 学习通课程与任务；校园卡余额与指定月份流水。界面不执行任意脚本，也不接收任意来源地址。'); });
}
