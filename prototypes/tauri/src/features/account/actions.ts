import type { ActionRegistry } from '../../ui/actions.ts';

interface Ports {
  actions: ActionRegistry;
  clearSession: () => Promise<void>;
  loadCaptcha: (request?: number) => Promise<void>;
  openCas: () => Promise<void>;
  refreshLocal: () => Promise<void>;
  requestSms: () => Promise<void>;
  submitSms: () => Promise<void>;
}

export function registerAccountActions({ actions, clearSession, loadCaptcha, openCas, refreshLocal, requestSms, submitSms }: Ports) {
  actions.on('cas', async () => { await openCas(); });
  actions.on('refresh', async () => { await refreshLocal(); });
  actions.on('clear-session', async () => { await clearSession(); });
  actions.on('load-captcha', async () => { await loadCaptcha(); });
  actions.on('request-sms', async () => { await requestSms(); });
  actions.on('submit-sms', async () => { await submitSms(); });
}
