// Browser preview only. Keep each storage access inside its caller's original error boundary.
type PreviewKey = 'neu-workstation-preferences' | 'neu-workstation-theme' | 'neu-workstation-events';
export function readPreview(key: PreviewKey): string | null { return localStorage.getItem(key); }
export function writePreview(key: PreviewKey, value: string): void { localStorage.setItem(key, value); }
