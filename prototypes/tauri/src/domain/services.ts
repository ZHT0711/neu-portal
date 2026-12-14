import { createPortalApp, finiteNumber, isRecord, portalBase, records, text } from './models.ts';
import type { PortalApp, ServiceSection } from './models.ts';
export function withScheme(raw: string): string {
  const url = raw.trim();
  if (!url || /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(url)) return url;
  return (/^\d{1,3}(\.\d{1,3}){3}/.test(url) || /:\d+/.test(url.split('/')[0]) || url.startsWith('10.') ? 'http://' : 'https://') + url;
}
export function appEntryUrl(app: PortalApp): string {
  if (app.mobileUrl.trim()) return withScheme(app.mobileUrl);
  if (app.url.trim()) return withScheme(app.url);
  return app.appId.trim() ? `${portalBase}/pages/mimipath/mimipath?appId=${app.appId}` : '';
}
export function parsePortalApps(raw: unknown): PortalApp[] {
  const rows = isRecord(raw) ? raw.list : raw;
  return records(rows).map(row => createPortalApp({
    name: text(row.name), appId: text(row.appId ?? row.id), url: text(row.url ?? row.mobile_url),
    mobileUrl: text(row.mobileUrl ?? row.mobile_url), iconUrl: text(row.iconUrl ?? row.icon),
    desc: text(row.desc ?? row.dsc), category: text(row.category ?? row.category_name).split(',')[0].trim(),
    visits: Math.trunc(finiteNumber(row.visits ?? row.fwl) ?? 0),
  })).filter(app => !!app.name);
}
/** Short/partial responses never delete baseline entries or overwrite useful fields with blanks. */
export function mergePortalApps(catalogs: Iterable<readonly PortalApp[]>): PortalApp[] {
  const merged = new Map<string, PortalApp>();
  for (const catalog of catalogs) for (const app of catalog) {
    if (!app.name.trim()) continue;
    const key = app.appId ? `id:${app.appId}` : `name:${app.name.trim()}`, old = merged.get(key);
    merged.set(key, old ? { ...app, url: app.url || old.url, mobileUrl: app.mobileUrl || old.mobileUrl,
      iconUrl: app.iconUrl || old.iconUrl, desc: app.desc || old.desc, category: app.category || old.category } : { ...app });
  }
  return [...merged.values()];
}
/** Merge the live portal list into the bundled directory by display name, retaining usable baseline fields. */
export function mergeDirectoryCatalog(base: readonly PortalApp[], live: readonly PortalApp[]): PortalApp[] {
  const merged = new Map<string, PortalApp>();
  for (const app of base) if (app.name.trim()) merged.set(app.name.trim().toLocaleLowerCase(), { ...app });
  for (const app of live) {
    const key = app.name.trim().toLocaleLowerCase();
    if (!key) continue;
    const previous = merged.get(key);
    merged.set(key, previous ? {
      ...previous, ...app, name: app.name.trim(), url: appEntryUrl(app) || previous.url,
      appId: app.appId || previous.appId, mobileUrl: app.mobileUrl || previous.mobileUrl,
      iconUrl: app.iconUrl || previous.iconUrl, desc: app.desc || previous.desc,
      category: app.category || previous.category,
    } : { ...app, name: app.name.trim(), url: appEntryUrl(app) });
  }
  return [...merged.values()];
}

export function mergeServiceCatalog(apps: readonly PortalApp[], sections: readonly ServiceSection[]): PortalApp[] {
  return mergePortalApps([apps, sections.flatMap(section => section.entries.map(entry =>
    createPortalApp({ ...entry, category: section.name }))).filter(entry => !apps.some(app => app.name.trim() === entry.name.trim()))]);
}
export interface SearchableService { name: string; desc?: string; category: string }
export interface ServiceSearchIndex<T extends SearchableService> {
  entries: readonly T[];
  text: readonly string[];
  bigrams: ReadonlyMap<string, readonly number[]>;
  trigrams: ReadonlyMap<string, readonly number[]>;
  categories: ReadonlyMap<string, readonly number[]>;
}
export function createServiceSearchIndex<T extends SearchableService>(entries: readonly T[]): ServiceSearchIndex<T> {
  const text = new Array<string>(entries.length), bigrams = new Map<string, number[]>(), trigrams = new Map<string, number[]>(), categories = new Map<string, number[]>();
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index]!;
    const searchable = `${entry.name} ${entry.desc ?? ''} ${entry.category}`.toLocaleLowerCase('zh-CN');
    text[index] = searchable;
    let category = categories.get(entry.category);
    if (!category) { category = []; categories.set(entry.category, category); }
    category.push(index);
    for (let offset = 0; offset + 1 < searchable.length; offset++) {
      const gram = searchable.slice(offset, offset + 2);
      let matches = bigrams.get(gram);
      if (!matches) { matches = []; bigrams.set(gram, matches); }
      const last = matches.length - 1;
      if (last < 0 || matches[last] !== index) matches.push(index);
    }
    for (let offset = 0; offset + 2 < searchable.length; offset++) {
      const gram = searchable.slice(offset, offset + 3);
      let matches = trigrams.get(gram);
      if (!matches) { matches = []; trigrams.set(gram, matches); }
      const last = matches.length - 1;
      if (last < 0 || matches[last] !== index) matches.push(index);
    }
  }
  return { entries: [...entries], text, bigrams, trigrams, categories };
}
function containsIndex(sorted: readonly number[], value: number): boolean {
  let low = 0, high = sorted.length - 1;
  while (low <= high) { const middle = low + ((high - low) >> 1), current = sorted[middle]!; if (current === value) return true; if (current < value) low = middle + 1; else high = middle - 1; }
  return false;
}
export function searchIndexedServices<T extends SearchableService>(index: ServiceSearchIndex<T>, query: string, category = ''): readonly T[] {
  const needle = query.trim().toLocaleLowerCase('zh-CN');
  if (!needle && !category) return index.entries;
  const gramLength = needle.length === 2 ? 2 : needle.length >= 3 ? 3 : 0;
  const postings: (readonly number[])[] = [];
  if (category) { const matches = index.categories.get(category); if (!matches) return []; postings.push(matches); }
  if (gramLength) {
    const grams = [...new Set(Array.from({ length: needle.length - gramLength + 1 }, (_, offset) => needle.slice(offset, offset + gramLength)))];
    for (const gram of grams) {
      const matches = gramLength === 2 ? index.bigrams.get(gram) : index.trigrams.get(gram);
      if (!matches) return [];
      postings.push(matches);
    }
  }
  postings.sort((a, b) => a.length - b.length);
  const result: T[] = [];
  if (!postings.length) {
    for (let id = 0; id < index.entries.length; id++) {
      if (needle && !index.text[id]!.includes(needle)) continue;
      result.push(index.entries[id]!);
    }
    return result;
  }
  const candidates = postings[0]!;
  for (const id of candidates) {
    if (postings.length > 1 && postings.slice(1).some(posting => !containsIndex(posting, id))) continue;
    if (needle && !index.text[id]!.includes(needle)) continue;
    if (category && index.entries[id]!.category !== category) continue;
    result.push(index.entries[id]!);
  }
  return result;
}
export function searchServices(apps: readonly PortalApp[], query: string, category = ''): PortalApp[] {
  const needle = query.trim().toLocaleLowerCase('zh-CN');
  return apps.filter(app => (!category || app.category === category) &&
    (!needle || `${app.name} ${app.desc} ${app.category}`.toLocaleLowerCase('zh-CN').includes(needle)));
}
export function smartSearchUrl(query: string): string {
  return `https://so.neu.edu.cn/#/accessLogin?searchWord=${encodeURIComponent(query.trim())}`;
}
export function cgEntryUrl(apps: readonly PortalApp[]): string {
  return apps.map(appEntryUrl).find(url => { try { return new URL(url).hostname === 'neucsecg.neu.edu.cn'; } catch { return false; } })
    ?? 'http://neucsecg.neu.edu.cn/assignment/index.jsp';
}
export function ecodeEntryUrl(apps: readonly PortalApp[]): string {
  const named = apps.find(app => (app.name.includes('e码通') || app.name.includes('校园码')) && appEntryUrl(app));
  const card = named ?? apps.find(app => app.url.includes('ecard.neu.edu.cn') && appEntryUrl(app));
  return card ? appEntryUrl(card) : 'http://ecard.neu.edu.cn/selflogin/login.aspx';
}
