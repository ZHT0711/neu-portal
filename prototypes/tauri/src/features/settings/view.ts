import { el, button, heading, sectionTitle } from '../../ui/elements.ts';
import { userDetails, type PortalUser } from '../../domain/index.ts';
import type { AppState } from '../../state/model.ts';

interface Ports {
  desktop: boolean;
  mobileDevice: boolean;
  profile: () => PortalUser | null;
  state: Readonly<Pick<AppState, 'pending' | 'authChallenge' | 'remember' | 'captcha' | 'sms' | 'local' | 'theme' | 'accent' | 'interfaceStyle' | 'reducedMotion' | 'largeText' | 'access'>>;
}

export function createSettingsView({ desktop, mobileDevice, profile, state }: Ports) {
  function renderAuthPanel(): HTMLElement {
    const panel = el('section', 'card auth-panel'); panel.append(sectionTitle('连接学校账户', 'OFFICIAL SIGN-IN'));
    panel.append(el('p', 'muted', '优先在东北大学统一身份认证官方页面登录。密码认证可选择将续期凭据在本机加密保存。认证完成后，可手动刷新加密会话。'));
    const buttons = el('div', 'auth-actions'); buttons.append(button('打开学校官方登录页', 'cas', 'button primary'), button(state.pending ? '正在验证…' : '刷新已保存会话', 'refresh', 'button quiet')); panel.append(buttons);
    if (desktop) {
      const disclosure = el('details', 'password-disclosure'); disclosure.open = !!state.authChallenge; const summary = el('summary', '', '使用密码认证（仅在明确提交时发送）'); disclosure.append(summary);
      const warning = el('p', 'security-warning', '密码只通过本机 Tauri 命令提交，不写入浏览器存储、页面日志或示例数据。学校验证码/二次认证仍由官方流程决定。'); disclosure.append(warning);
      const form = el('form', 'login-form'); form.dataset.form = 'password';
      const userLabel = el('label', 'form-field'); userLabel.append(el('span', '', '学号 / 统一身份账号')); const user = el('input'); user.name = 'username'; user.autocomplete = 'username'; user.required = true; user.maxLength = 128; userLabel.append(user);
      const passLabel = el('label', 'form-field'); passLabel.append(el('span', '', '密码')); const pass = el('input'); pass.type = 'password'; pass.name = 'password'; pass.autocomplete = 'current-password'; pass.required = true; pass.maxLength = 256; passLabel.append(pass);
      const keepLabel = el('label', 'remember-row'); const keep = el('input'); keep.type = 'checkbox'; keep.checked = state.remember; keep.dataset.remember = 'true'; keepLabel.append(keep, el('span', '', '记住认证账号并允许自动续期（凭据仅在本机加密）')); form.append(keepLabel);
      form.append(userLabel, passLabel);
      if (state.captcha) { const captcha = el('div', 'captcha-row'); const image = el('img'); image.src = `data:image/png;base64,${state.captcha}`; image.alt = '学校登录验证码'; const input = el('input'); input.name = 'captcha'; input.required = true; input.autocomplete = 'off'; input.placeholder = '填写验证码'; input.setAttribute('aria-label', '填写验证码'); captcha.append(image, input, button('换一张', 'load-captcha', 'text-link')); form.append(captcha); }
      if (state.authChallenge || state.sms) { const second = el('div', 'second-auth'); second.append(el('p', '', state.sms?.maskedPhone ? `验证码已发送至 ${state.sms.maskedPhone}` : '学校要求额外身份验证。')); const smsInput = el('input'); smsInput.name = 'smsCode'; smsInput.inputMode = 'numeric'; smsInput.autocomplete = 'one-time-code'; smsInput.placeholder = '短信验证码'; smsInput.setAttribute('aria-label', '短信验证码'); second.append(smsInput, button(state.sms ? '提交短信验证码' : '获取短信验证码', state.sms ? 'submit-sms' : 'request-sms', 'button quiet')); form.append(second); }
      const submit = el('button', 'button primary', state.pending ? '正在提交…' : '安全提交认证'); submit.type = 'submit'; submit.disabled = state.pending; form.append(submit); disclosure.append(form); panel.append(disclosure);
    } else panel.append(el('p', 'inline-error', '密码认证仅可由受信任的桌面客户端调用。此浏览器预览不会收集凭据。'));
    if (state.local?.hasSession || state.local?.recovery) panel.append(button('清除此设备会话', 'clear-session', 'button danger-outline'));
    return panel;
  }
  function preferenceRow(title: string, description: string, control: HTMLElement): HTMLElement {
    const row = el('div', 'preference-row'), copy = el('div'); copy.append(el('strong', '', title), el('small', '', description)); row.append(copy, control); return row;
  }
  function preferenceSelect(setting: string, value: string, options: readonly (readonly [string, string])[]): HTMLSelectElement {
    const select = el('select'); select.dataset.setting = setting;
    for (const [key, label] of options) { const option = el('option', '', label); option.value = key; option.selected = key === value; select.append(option); }
    return select;
  }
  function preferenceToggle(setting: string, checked: boolean, label: string): HTMLElement {
    const wrapper = el('label', 'preference-toggle'), input = el('input'); input.type = 'checkbox'; input.dataset.setting = setting; input.checked = checked; wrapper.append(input, el('span', '', label)); return wrapper;
  }

  function renderSettings(): HTMLElement {
    const page = el('div', 'page'); page.append(heading('PREFERENCES & SECURITY', '账户与设置', '控制本机登录会话、门户访问路径及界面显示方式。'));
    const row = el('div', 'settings-grid'); row.append(renderAuthPanel());
    const preferences = el('section', 'card preferences-card'); preferences.append(sectionTitle('工作台偏好', 'THIS DEVICE'));
    const accentOptions: readonly (readonly [string, string])[] = mobileDevice
      ? [['neu', '东大蓝'], ['teal', '青色'], ['green', '松绿'], ['violet', '紫罗兰'], ['amber', '琥珀'], ['rose', '玫瑰'], ['system', '系统动态色']]
      : [['neu', '东大蓝'], ['teal', '青色'], ['green', '松绿'], ['violet', '紫罗兰'], ['amber', '琥珀'], ['rose', '玫瑰']];
    preferences.append(
      preferenceRow('外观', '跟随操作系统或固定主题', preferenceSelect('theme', state.theme, [['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']])),
      preferenceRow('主题色', '选择强调色；移动设备可使用系统动态色', preferenceSelect('accent', state.accent, accentOptions)),
      preferenceRow('界面偏好', '选择控件与圆角风格', preferenceSelect('interface', state.interfaceStyle, [['auto', '自动'], ['ios', 'iOS 风格'], ['material', 'Material 风格']])),
      preferenceRow('辅助功能', '减少动效与放大界面', (() => { const toggles = el('div', 'preference-toggle-group'); toggles.append(preferenceToggle('reducedMotion', state.reducedMotion, '减少动态'), preferenceToggle('largeText', state.largeText, '大字体')); return toggles; })()),
    );
    const accessRow = el('div', 'preference-row'); const accessCopy = el('div'); accessCopy.append(el('strong', '', '校园服务访问方式'), el('small', '', '自动探测、校园网直连或 WebVPN；不会更改系统网络。')); const accessSelect = el('select'); accessSelect.dataset.setting = 'access'; for (const [value, label] of [['auto', '自动选择'], ['direct', '直接访问'], ['webvpn', 'WebVPN 网关']] as const) { const option = el('option', '', label); option.value = value; option.selected = value === state.access; accessSelect.append(option); } accessRow.replaceChildren(accessCopy, accessSelect); preferences.append(accessRow);
    const save = button('保存本机偏好', 'save-settings', 'button primary'); preferences.append(save); preferences.append(el('p', 'muted small', '主题、强调色与辅助功能设置仅保存在本机；访问方式提交给桌面端执行。')); row.append(preferences); page.append(row);
    const currentUser = profile();
    if (currentUser && (currentUser.name || currentUser.sid)) {
      const account = el('section', 'card account-profile'); account.append(sectionTitle('当前账户', 'ACCOUNT PROFILE'));
      const avatar = el('span', 'profile-avatar', (currentUser.name || currentUser.sid).slice(0, 1));
      const details = el('div', 'profile-row'), identity = el('div'); identity.append(el('strong', '', currentUser.name || '校园用户'), el('p', 'profile-subtitle', userDetails(currentUser)));
      if (currentUser.email) identity.append(el('p', 'profile-subtitle', currentUser.email));
      details.append(avatar, identity); account.append(details); page.append(account);
    }
    const privacy = el('section', 'card privacy-panel'); privacy.append(sectionTitle('浏览器数据与隐私', 'FIXED-SCRIPT COLLECTION'));
    privacy.append(el('p', 'muted', '只读取应用内置固定来源与固定字段；不会接受脚本文本、任意 URL 或页面代码作为采集参数。原始 Cookie 不回传到界面。'));
    const opts = el('div', 'privacy-options'); for (const [source, label] of [['cg', 'CG'], ['mooc', 'MOOC'], ['chaoxing', '学习通'], ['ecard', '校园卡']] as const) { const badge = el('span', 'privacy-chip', label); badge.dataset.source = source; opts.append(badge); } privacy.append(opts, button('查看固定采集范围', 'collection-info', 'text-link')); page.append(privacy);
    if (state.local?.syncError) page.append(el('div', 'notice error', `会话资料同步提示：${state.local.syncError}`)); return page;
  }
  return { renderSettings };
}
