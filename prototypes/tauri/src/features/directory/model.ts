import { services, type Service } from '../../shared/catalog.ts';
import { demoApps, demoServices, demoHotSearches } from '../../demo/index.ts';
import { appEntryUrl, parsePortalApps, mergeDirectoryCatalog, createPortalApp, createServiceSearchIndex, searchIndexedServices, type ServiceSearchIndex } from '../../domain/index.ts';
import type { PortalDashboard } from '../../platform/native.ts';
import type { Page } from '../../state/routes.ts';

export interface DirectoryState {
  readonly page: Page;
  readonly mode: 'demo' | 'live';
  readonly query: string;
  readonly category: string;
  readonly dashboard: { readonly data: PortalDashboard | null };
}

function serviceCatalog(rawApps: unknown): Service[] {
  const base = services.map(({ kind, ...service }) => createPortalApp(service));
  const localTopics = demoServices.flatMap(section => section.entries.map(entry => createPortalApp({ ...entry, category: section.name })));
  const localKinds = new Map(services.map(service => [service.name.trim().toLocaleLowerCase(), service.kind]));
  const topicNames = new Set(localTopics.map(topic => topic.name.trim().toLocaleLowerCase()));
  return mergeDirectoryCatalog(base, [...localTopics, ...parsePortalApps(rawApps)]).map(app => ({
    ...app, url: appEntryUrl(app), kind: localKinds.get(app.name.trim().toLocaleLowerCase()) ?? (topicNames.has(app.name.trim().toLocaleLowerCase()) ? '服务' : '应用'),
  }));
}

export function createDirectoryModel(state: DirectoryState) {
  let dynamicServiceSource: unknown = Symbol('uninitialized-service-source');
  let dynamicServices: Service[] = services;
  let dynamicServiceIndex: ServiceSearchIndex<Service> = createServiceSearchIndex(services);
  let dynamicCategories: string[] = [];
  function indexedServiceCatalog(): Service[] {
    const source = state.mode === 'demo' ? demoApps : state.dashboard.data?.apps;
    if (source !== dynamicServiceSource) {
      dynamicServiceSource = source;
      dynamicServices = serviceCatalog(source);
      dynamicServiceIndex = createServiceSearchIndex(dynamicServices);
      const counts = new Map<string, number>();
      for (const service of dynamicServices) if (service.category.trim()) counts.set(service.category, (counts.get(service.category) ?? 0) + 1);
      dynamicCategories = ['全部', ...[...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)! || a.localeCompare(b, 'zh-CN'))];
    }
    return dynamicServices;
  }
  function categoriesForView(): string[] { indexedServiceCatalog(); return dynamicCategories; }
  function hotSearches(): string[] {
    const raw = state.mode === 'demo' ? demoHotSearches : state.dashboard.data?.hotSearches;
    return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string' && !!item.trim()).slice(0, 8) : [];
  }
  function filteredServices(): readonly Service[] {
    // A demo/account transition may replace the catalog before categories are rendered.
    indexedServiceCatalog();
    return searchIndexedServices(dynamicServiceIndex, state.query, state.category === '全部' ? '' : state.category);
  }

  function resultSummary(count: number): string {
    return `${count} 项 · ${state.mode === 'demo' ? '离线示例目录' : state.dashboard.data?.apps ? '门户目录与本地专题' : '本地服务目录'}`;
  }

  return { indexedServiceCatalog, categoriesForView, hotSearches, filteredServices, resultSummary };
}
