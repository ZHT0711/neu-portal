type Handler = (action: string, target: HTMLElement) => void | Promise<void>;
export interface ActionRegistry {
  on(name: string, handle: Handler): void;
  prefix(prefix: string, handle: Handler): void;
}
export function createActions() {
  const exact = new Map<string, Handler>(), prefixes = new Map<string, Handler>();
  return {
    on(name: string, handle: Handler) { if (exact.has(name)) throw new Error('Duplicate action: ' + name); exact.set(name, handle); },
    prefix(prefix: string, handle: Handler) { if ([...prefixes.keys()].some(p => p.startsWith(prefix) || prefix.startsWith(p))) throw new Error('Overlapping action prefix: ' + prefix); prefixes.set(prefix, handle); },
    run(action: string, target: HTMLElement) {
      for (const [prefix, handle] of prefixes) if (action.startsWith(prefix)) return handle(action, target);
      return exact.get(action)?.(action, target);
    },
  };
}
