import type { AccountReads } from '../../state/requests.ts';
import { call } from '../../platform/native.ts';
import { parseGradeReport, mergeGradeReport } from '../../domain/grades.ts';
import type { Tone, AppState } from '../../state/model.ts';
import { errText } from '../../shared/format.ts';

interface Ports extends AccountReads {
  desktop: boolean;
  notice: (message: string, tone?: Tone) => void;
  render: (scrollTop?: number) => void;
  state: Pick<AppState, 'mode' | 'grades' | 'serviceLabels'>;
}

export function createGradesEffects({ beginAccountRequest, desktop, isCurrentAccountRequest, liveReady, notice, readEpoch, readScope, render, state }: Ports) {
  async function loadGrades(fromBrowser = false): Promise<void> {
    if (state.mode === 'demo') { notice('离线示例不会读取教务成绩。'); return; }
    if (!desktop || !liveReady()) { notice('请先连接学校账户，再读取教务成绩。'); return; }
    const epoch = readEpoch(), scope = readScope(), generation = beginAccountRequest('grades');
    state.grades.status = 'loading'; state.grades.error = ''; render();
    try {
      const raw = fromBrowser
        ? await call('collect_browser_data', { label: state.serviceLabels.grades ?? '', target: 'grades', args: {} })
        : await call('portal_grades');
      if (!isCurrentAccountRequest(epoch, scope, 'grades', generation)) return;
      const report = mergeGradeReport(parseGradeReport(raw), state.grades.data?.semesters ?? []);
      state.grades.data = report; state.grades.status = 'ready'; state.grades.error = '';
    } catch (error) {
      if (!isCurrentAccountRequest(epoch, scope, 'grades', generation)) return;
      state.grades.status = 'error'; state.grades.error = errText(error);
    }
    render();
  }
  return { loadGrades };
}
