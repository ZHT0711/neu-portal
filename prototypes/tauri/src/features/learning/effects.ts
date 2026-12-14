import type { AccountReads } from '../../state/requests.ts';
import { call, type LearningSource } from '../../platform/native.ts';
import { parseLearningReport, mergeLearningReport, parseCGReport } from '../../domain/index.ts';
import type { LearningReport } from '../../domain/learning.ts';
import { type Tone, type AppState, resource } from '../../state/model.ts';
import { errText } from '../../shared/format.ts';

interface Ports extends AccountReads {
  desktop: boolean;
  notice: (message: string, tone?: Tone) => void;
  render: (scrollTop?: number) => void;
  state: Pick<AppState, 'mode' | 'learningPlatform' | 'cg' | 'learningReports' | 'serviceLabels'>;
}

export function createLearningEffects({ beginAccountRequest, desktop, isCurrentAccountRequest, liveReady, notice, readEpoch, readScope, render, state }: Ports) {
  async function syncLearning(source: LearningSource): Promise<void> {
    if (state.mode === 'demo') { notice('离线示例不访问学习平台。退出示例模式后可手动同步。'); return; }
    if (!desktop) { notice('浏览器预览不读取 Cookie 或课程网站数据。请使用桌面应用。'); return; }
    if (!liveReady()) { notice('请先连接学校账户，再在相应学习平台完成官方登录。', 'error'); return; }
    const requestEpoch = readEpoch(), requestScope = readScope(), requestGeneration = beginAccountRequest(source);
    state.learningPlatform = source;
    const loading = source === 'cg' ? state.cg : (state.learningReports[source] ??= resource<LearningReport>());
    loading.status = 'loading'; loading.error = ''; render();
    try {
      const previous = source === 'mooc' ? state.learningReports.mooc?.data : undefined;
      const data = await call('collect_browser_data', { label: state.serviceLabels[source] ?? '', target: source, args: source === 'mooc' && previous ? { platform: source, previous } : { platform: source } });
      if (!isCurrentAccountRequest(requestEpoch, requestScope, source, requestGeneration)) return;
      if (source === 'cg') {
        const report = parseCGReport(data);
        state.cg.data = report; state.cg.status = 'ready'; state.cg.error = '';
        notice(report.warnings.length ? report.warnings.join('；') : '已读取 CG 作业与题目。', report.warnings.length ? 'info' : 'good');
      } else {
        const report = parseLearningReport(data, source);
        const previousReport = state.learningReports[source]?.data;
        const merged = mergeLearningReport(report, previousReport);
        const target = state.learningReports[source]!;
        target.data = merged; target.status = 'ready'; target.error = '';
        notice(report.warnings.length ? report.warnings.join('；') : '已读取该平台返回的数据。', report.warnings.length ? 'info' : 'good');
      }
    } catch (error) {
      if (!isCurrentAccountRequest(requestEpoch, requestScope, source, requestGeneration)) return;
      loading.status = 'error'; loading.error = errText(error);
      notice(loading.error, 'error');
    }
    render();
  }
  return { syncLearning };
}
