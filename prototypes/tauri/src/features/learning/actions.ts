import type { LearningSource } from '../../platform/native.ts';
import { learningPlatforms } from '../../domain/index.ts';
import type { LearningPlatform } from '../../domain/learning.ts';
import type { AppState } from '../../state/model.ts';
import type { ActionRegistry } from '../../ui/actions.ts';

interface Ports {
  actions: ActionRegistry;
  openService: (name: string, url: string) => Promise<void>;
  render: (scrollTop?: number) => void;
  state: Pick<AppState, 'learningPlatform' | 'learningFilter'>;
  syncLearning: (source: LearningSource) => Promise<void>;
}

export function registerLearningActions({ actions, openService, render, state, syncLearning }: Ports) {
  actions.prefix('learning-platform:', (action) => { const platform = action.slice(18) as LearningPlatform; if (['cg', 'mooc', 'chaoxing'].includes(platform)) { state.learningPlatform = platform; render(); } });
  actions.prefix('learning-filter:', (action) => { const filter = action.slice(16) as typeof state.learningFilter; if (['all', 'pending', 'completed', 'overdue'].includes(filter)) { state.learningFilter = filter; render(); } });
  actions.prefix('learning-course:', async (action) => { await openService('课程', action.slice(16)); });
  actions.prefix('learning-problem:', async (action) => { await openService('学习任务', action.slice(17)); });
  actions.prefix('learning-open:', async (action) => { const platform = action.slice(14) as LearningPlatform; const url = learningPlatforms[platform].entryUrl; await openService(learningPlatforms[platform].title, url); });
  actions.prefix('learning-sync:', async (action) => { const source = action.slice(14); if (source === 'cg' || source === 'mooc' || source === 'chaoxing') await syncLearning(source); });
}
