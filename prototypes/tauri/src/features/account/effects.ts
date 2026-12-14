import { call, type LocalState } from '../../platform/native.ts';
import type { Tone, AppState } from '../../state/model.ts';
import { errText } from '../../shared/format.ts';

interface Ports {
  refreshSessionPage: (request: number) => Promise<void>;
  desktop: boolean;
  hydrateLocal: (incoming: LocalState) => void;
  isCurrentSessionRequest: (epoch: number) => boolean;
  nextSession: () => number;
  notice: (message: string, tone?: Tone) => void;
  render: (scrollTop?: number) => void;
  resetAccountData: (nextScope?: string) => void;
  sessionNumber: () => number;
  setBusy: (value: boolean) => void;
  state: Pick<AppState, 'notice' | 'local' | 'tone' | 'captcha' | 'authChallenge' | 'remember' | 'sms'>;
}

export function createAccountEffects(
  { desktop, hydrateLocal, isCurrentSessionRequest, nextSession, notice, refreshSessionPage, render, resetAccountData, sessionNumber, setBusy, state }: Ports,
) {
  async function refreshLocal(): Promise<void> {
    if (!desktop) { notice('桌面认证与加密会话仅在 Windows Tauri 应用中启用。', 'info'); return; }
    const request = nextSession();
    setBusy(true);
    try {
      let incoming: LocalState;
      try { incoming = await call('capture_login_state'); }
      catch {
        if (!isCurrentSessionRequest(request)) return;
        incoming = await call('refresh_portal_session');
      }
      if (!isCurrentSessionRequest(request)) return;
      hydrateLocal(incoming);
      state.notice = state.local?.syncError || (state.local?.hasSession ? '校园会话已安全刷新。' : '尚未发现有效会话，请在官方认证页完成登录。'); state.tone = state.local?.syncError ? 'error' : 'good';
      if (state.local?.hasSession) await refreshSessionPage(request);
    } catch (error) {
      if (!isCurrentSessionRequest(request)) return;
      state.notice = errText(error); state.tone = 'error';
    } finally { if (isCurrentSessionRequest(request)) setBusy(false); }
  }
  async function openCas(): Promise<void> {
    if (!desktop) { notice('浏览器预览不打开认证窗口；请在 Windows 桌面应用中登录。'); return; }
    const request = nextSession();
    try { await call('open_cas_login'); if (isCurrentSessionRequest(request)) notice('学校官方认证页已打开。完成认证后点击“刷新校园数据”以安全读取会话。', 'good'); }
    catch (error) { if (isCurrentSessionRequest(request)) notice(errText(error), 'error'); }
    finally { if (isCurrentSessionRequest(request)) setBusy(false); }
  }
  async function clearSession(): Promise<void> {
    if (!desktop || !window.confirm('清除此设备的加密会话，并关闭相关校园服务窗口？')) return;
    const request = nextSession();
    setBusy(true);
    try {
      const local = await call('clear_local_session');
      if (!isCurrentSessionRequest(request)) return;
      state.local = local; resetAccountData();
      state.captcha = null; state.sms = null; state.authChallenge = ''; state.remember = false;
      notice(local.syncError || '本机加密会话已清除。', local.syncError ? 'error' : 'good');
    } catch (error) { if (isCurrentSessionRequest(request)) notice(errText(error), 'error'); }
    finally { if (isCurrentSessionRequest(request)) setBusy(false); }
  }

  async function loadCaptcha(request = sessionNumber()): Promise<void> {
    if (!desktop) return;
    try {
      const captcha = await call('second_auth_captcha');
      if (!isCurrentSessionRequest(request)) return;
      state.captcha = captcha; state.authChallenge = 'second-auth'; render();
    } catch (error) { if (isCurrentSessionRequest(request)) notice(errText(error), 'error'); }
  }
  async function passwordAuth(form: HTMLFormElement): Promise<void> {
    if (!desktop) return;
    const values = new FormData(form); const username = String(values.get('username') ?? '').trim(); const password = String(values.get('password') ?? '');
    if (!username || !password) { notice('请填写账号和密码。', 'error'); return; }
    const request = nextSession();
    setBusy(true);
    try {
      const result = await call('authenticate_password', { username, password, remember: state.remember });
      if (!isCurrentSessionRequest(request)) return;
      const outcome = result.result;
      const requiresSecondFactor = typeof outcome !== 'string' && outcome.requiresSecondAuth === true;
      hydrateLocal(result.state);
      state.captcha = null; state.sms = null; state.authChallenge = '';
      if (requiresSecondFactor) { const message = typeof outcome === 'string' ? '' : outcome.message ?? ''; state.authChallenge = 'second-auth'; state.notice = message || '需要完成学校二次验证。'; state.tone = 'info'; await loadCaptcha(request); }
      else { const message = typeof outcome === 'string' ? '' : outcome.message ?? ''; state.notice = message || '认证请求已完成。'; state.tone = 'good'; }
    } catch (error) { if (isCurrentSessionRequest(request)) notice(errText(error), 'error'); }
    finally { if (isCurrentSessionRequest(request)) setBusy(false); }
  }
  async function requestSms(): Promise<void> {
    const code = document.querySelector<HTMLInputElement>('input[name="captcha"]')?.value.trim() ?? '';
    if (!code) { notice('请先填写学校图形验证码。', 'error'); return; }
    const request = nextSession();
    setBusy(true);
    try { await call('request_second_auth_sms', { code }); if (isCurrentSessionRequest(request)) { state.sms = {}; notice('短信验证码请求已提交。', 'good'); } }
    catch (error) { if (isCurrentSessionRequest(request)) notice(errText(error), 'error'); }
    finally { if (isCurrentSessionRequest(request)) setBusy(false); }
  }
  async function submitSms(): Promise<void> {
    const code = document.querySelector<HTMLInputElement>('input[name="smsCode"]')?.value.trim();
    if (!code || !state.authChallenge) { notice('请填写短信验证码。', 'error'); return; }
    const request = nextSession();
    setBusy(true);
    try {
      const result = await call('submit_second_auth_sms', { code, remember: state.remember });
      if (!isCurrentSessionRequest(request)) return;
      hydrateLocal(result.state); state.captcha = null; state.sms = null; state.authChallenge = ''; notice('二次认证完成。', 'good');
    } catch (error) { if (isCurrentSessionRequest(request)) notice(errText(error), 'error'); }
    finally { if (isCurrentSessionRequest(request)) setBusy(false); }
  }
  return { refreshLocal, openCas, clearSession, loadCaptcha, passwordAuth, requestSms, submitSms };
}
