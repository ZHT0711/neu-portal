import { call, type BrowserSource } from '../../platform/native.ts';
import type { Tone, AppState } from '../../state/model.ts';
import { errText } from '../../shared/format.ts';

interface Ports {
  desktop: boolean;
  notice: (message: string, tone?: Tone) => void;
  state: Pick<AppState, 'serviceLabels'>;
}

export function createServiceEffects({ desktop, notice, state }: Ports) {
  async function openService(name: string, url: string): Promise<void> {
    if (!url) { notice(`${name}没有可用的服务地址。`, 'error'); return; }
    if (!desktop) { notice('浏览器预览不会导航到校园服务；请在桌面应用中打开。'); return; }
    try {
      const label = await call('open_service', { name, url });
      const host = new URL(url).hostname.toLowerCase();
      const source: BrowserSource | null = host === 'jwxt.neu.edu.cn' ? 'grades' : host.includes('neucsecg') || /\bCG\b/i.test(name) ? 'cg' : host.includes('icourse163') || /MOOC/i.test(name) ? 'mooc' : host.includes('chaoxing') || /学习通/.test(name) ? 'chaoxing' : host.includes('ecard') || /一卡通/.test(name) ? 'ecard' : null;
      if (source) state.serviceLabels[source] = label;
      notice(`已在服务窗口打开：${name}`, 'good');
    }
    catch (error) { notice(errText(error), 'error'); }
  }
  return { openService };
}
