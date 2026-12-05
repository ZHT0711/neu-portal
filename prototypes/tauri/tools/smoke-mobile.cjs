const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');

const serial = process.env.NEU_ANDROID_SERIAL;
assert.match(serial || '', /^emulator-\d+$/, 'mobile smoke requires an explicitly selected isolated emulator');
const adb = process.env.NEU_ADB || 'D:/android-sdk/platform-tools/adb.exe';
const output = path.resolve(__dirname, '../outputs');
fs.mkdirSync(output, { recursive: true });
const shell = (...args) => execFileSync(adb, ['-s', serial, 'shell', ...args], { encoding: 'utf8', timeout: 20_000 });
let browser;
const watchdog = setTimeout(() => { console.error('Mobile smoke exceeded 150 seconds'); process.exit(1); }, 150_000);

(async () => {
  browser = await chromium.connectOverCDP(process.env.NEU_ANDROID_CDP || 'http://127.0.0.1:9247', { timeout: 10_000, noDefaults: true });
  const pages = () => browser.contexts().flatMap(c => c.pages());
  const main = pages().find(p => /https?:\/\/(tauri\.localhost|localhost)\/?/.test(p.url()));
  assert.ok(main, 'embedded main WebView is available');
  await main.waitForFunction(() => !!window.__TAURI_INTERNALS__);
  const initial = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('load_local_state'));
  assert.equal(initial.hasSession, false, 'isolated emulator has no real school session');
  for (const host of ['pass.neu.edu.cn', 'personal.neu.edu.cn', 'webvpn.neu.edu.cn']) {
    for (const authority of [host, host.toUpperCase(), `${host}.`]) {
      const denied = await main.evaluate(url => window.__TAURI_INTERNALS__.invoke('open_service', {
        name: '认证协议反例', url,
      }).then(() => false, () => true), `http://${authority}/`);
      assert.ok(denied, `identity origin must require HTTPS: ${authority}`);
    }
  }
  let blocked = 0, calendarSeen = 0, releaseCalendar, holdCalendar = false;
  let nativeDumpCleanupFailures = 0;
  const requests = [], documentUserAgents = [];
  const nativeHierarchy = () => {
    const remoteFile = '/sdcard/neu-mobile-smoke.xml';
    shell('rm', '-f', remoteFile);
    try { shell('uiautomator', 'dump', '--compressed', remoteFile); }
    catch (error) {
      // Android 36 can kill the dumper during cleanup after writing its result.
      // Require that exact condition, then validate the fresh file below.
      if (error.status !== 137 || !String(error.stdout).includes(`dumped to: ${remoteFile}`)) throw error;
      nativeDumpCleanupFailures++;
    }
    const xmlFile = path.join(output, 'mobile-native-controls.xml');
    execFileSync(adb, ['-s', serial, 'pull', remoteFile, xmlFile], { stdio: 'ignore', timeout: 10_000 });
    const xml = fs.readFileSync(xmlFile, 'utf8');
    assert.match(xml, /<hierarchy\b/);
    assert.match(xml, /<\/hierarchy>\s*$/, 'native control dump must be complete and from this invocation');
    return xml;
  };
  const tapNative = (pattern, description) => {
    const node = nativeHierarchy().match(/<node\b[^>]*>/g)?.find(node => pattern.test(node));
    assert.ok(node, description);
    const bounds = node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
    assert.ok(bounds);
    shell('input', 'tap', String(Math.floor((+bounds[1] + +bounds[3]) / 2)), String(Math.floor((+bounds[2] + +bounds[4]) / 2)));
    return { width: +bounds[3] - +bounds[1], height: +bounds[4] - +bounds[2] };
  };
  for (const context of browser.contexts()) {
    await context.route(/^https?:\/\/(?!tauri\.localhost|localhost)/, async route => {
      const url = new URL(route.request().url());
      requests.push(url.origin + url.pathname);
      if (route.request().isNavigationRequest()) documentUserAgents.push(route.request().headers()['user-agent']);
      if (!['pass.neu.edu.cn', 'jwxt.neu.edu.cn', 'www.icourse163.org', 'mooc1.chaoxing.com', 'webvpn.neu.edu.cn'].includes(url.host)) { blocked++; await route.abort(); return; }
      if (url.pathname.endsWith('schoolCalendars.do')) {
        calendarSeen++;
        if (holdCalendar) await new Promise(resolve => { releaseCalendar = resolve; });
        await route.fulfill({ json: { success: true, datas: [{ itemCode: 'fixture-term', itemName: '离线学期', selected: 'true' }] } }).catch(() => {});
      } else if (url.pathname.endsWith('scores.do')) {
        await route.fulfill({ json: { success: true, data: [{ courseName: '离线课程', score: 93, credit: 2 }] } });
      } else {
        await route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Offline mobile fixture</title><p>Fixture only; no school authentication.</p>' });
      }
    });
  }
  // The authentication window has a narrower scope than the service browser.
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('open_cas_login'));
  try {
    let login;
    for (let i = 0; i < 60; i++) {
      login = pages().find(p => p.url().startsWith('https://pass.neu.edu.cn/'));
      if (login) break;
      await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(login, 'native CAS window is inspectable');
    await login.waitForLoadState('domcontentloaded');
    const original = login.url();
    for (const forbidden of ['https://www.icourse163.org/login-scope-fixture', 'http://jwxt.neu.edu.cn/login-scope-fixture', 'https://pass.neu.edu.cn:4443/login-scope-fixture']) {
      const escaped = login.waitForURL(forbidden, { timeout: 2000 }).then(() => true, error => {
        if (error.name === 'TimeoutError') return false;
        throw error;
      });
      await login.evaluate(url => { location.href = url; }, forbidden);
      assert.equal(await escaped, false, `authentication navigation rejects ${forbidden}`);
      assert.equal(login.url(), original, 'rejected auth navigation keeps original page');
      assert.ok(!requests.includes(forbidden), 'rejected authentication navigation never reaches the fixture transport');
    }
  } finally {
    await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('clear_local_session'));
  }

  const label = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('open_service', {
    name: '离线采集验证', url: 'https://jwxt.neu.edu.cn/jwapp/sys/homeapp/index.html',
  }));
  assert.equal(label, 'service-native');
  let service;
  for (let i = 0; i < 60; i++) {
    service = pages().find(p => p.url().startsWith('https://jwxt.neu.edu.cn/'));
    if (service) break;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.ok(service, 'native service WebView is separately inspectable');
  await service.waitForLoadState('domcontentloaded');
  const denied = await service.evaluate(async () => {
    if (!window.__TAURI_INTERNALS__) return true;
    try { await window.__TAURI_INTERNALS__.invoke('load_local_state'); return false; } catch { return true; }
  });
  assert.ok(denied, 'remote service has no app IPC');
  const arbitraryScriptDenied = await main.evaluate(async () => {
    try { await window.__TAURI_INTERNALS__.invoke('plugin:session_cookie_bridge|evaluateService', { script: 'true' }); return false; } catch { return true; }
  });
  assert.ok(arbitraryScriptDenied, 'private native evaluation is not a public script command');

  // Exercise real Chromium permission callbacks, the production native prompt,
  // and a JS rejection even though instrumentation already granted OS camera/location.
  await service.evaluate(() => {
    window.permissionOutcome = 'pending';
    navigator.mediaDevices.getUserMedia({ video: true }).then(stream => {
      stream.getTracks().forEach(track => track.stop()); window.permissionOutcome = 'unexpected-grant';
    }, error => { window.permissionOutcome = error.name; });
  });
  tapNative(/text="不允许"/, 'real camera request requires site consent despite OS permission');
  await service.waitForFunction(() => window.permissionOutcome !== 'pending');
  assert.equal(await service.evaluate(() => window.permissionOutcome), 'NotAllowedError');
  await service.evaluate(() => {
    window.locationOutcome = 'pending';
    navigator.geolocation.getCurrentPosition(() => { window.locationOutcome = 'unexpected-grant'; },
      error => { window.locationOutcome = String(error.code); });
  });
  tapNative(/text="不允许"/, 'real geolocation request requires site consent despite approximate OS permission');
  await service.waitForFunction(() => window.locationOutcome !== 'pending');
  assert.equal(await service.evaluate(() => window.locationOutcome), '1', 'site refusal returns PERMISSION_DENIED to the page');

  // Change UA through the actual native menu and verify both the document and
  // outgoing navigation header; the authenticated Cookie store must survive.
  const mobileAgent = await service.evaluate(() => {
    document.cookie = 'NEU_SMOKE_UA=synthetic; Secure; SameSite=Lax; Path=/';
    return navigator.userAgent;
  });
  assert.match(mobileAgent, /Android.*Mobile/);
  const toolBounds = tapNative(/content-desc="浏览器工具"/, 'native browser tools exists');
  const densityReport = shell('wm', 'density');
  const density = Number(densityReport.match(/Override density: (\d+)/)?.[1] || densityReport.match(/Physical density: (\d+)/)?.[1]);
  assert.ok(density > 0);
  assert.ok(toolBounds.height >= Math.floor(48 * density / 160), 'native toolbar uses a 48dp touch height at device density');
  const desktopLoaded = service.waitForEvent('domcontentloaded');
  tapNative(/text="桌面版网站"/, 'desktop mode menu exists');
  await desktopLoaded;
  assert.match(await service.evaluate(() => navigator.userAgent), /Windows NT/);
  assert.match(documentUserAgents.at(-1), /Windows NT/);
  assert.ok(await service.evaluate(() => document.cookie.includes('NEU_SMOKE_UA=synthetic')));
  tapNative(/content-desc="浏览器工具"/, 'native tools can reopen');
  const mobileLoaded = service.waitForEvent('domcontentloaded');
  tapNative(/text="桌面版网站"/, 'desktop mode can be turned off');
  await mobileLoaded;
  assert.equal(await service.evaluate(() => navigator.userAgent), mobileAgent, 'restore actual device UA');
  assert.equal(documentUserAgents.at(-1), mobileAgent, 'restore outgoing device UA');
  assert.ok(await service.evaluate(() => document.cookie.includes('NEU_SMOKE_UA=synthetic')));
  await service.evaluate(() => { document.cookie = 'NEU_SMOKE_UA=; Max-Age=0; Secure; Path=/'; });
  tapNative(/content-desc="浏览器工具"/, 'copy action is available in native menu');
  tapNative(/text="复制链接"/, 'native copy action exists');
  await service.evaluate(() => {
    const field = document.createElement('textarea'); field.id = 'clipboard-fixture'; document.body.append(field); field.focus();
  });
  await service.locator('#clipboard-fixture').press('Control+V'); // Paste from emulator clipboard only.
  await service.waitForFunction(() => document.querySelector('#clipboard-fixture').value === location.href);

  // A real user-activated new-window link reuses the authorized service view.
  const popupUrl = 'https://jwxt.neu.edu.cn/jwapp/sys/homeapp/native-popup';
  await service.evaluate(url => { const link = document.createElement('a'); link.href = url; link.target = '_blank'; link.id = 'popup-link'; link.textContent = 'Popup fixture'; document.body.append(link); }, popupUrl);
  await service.locator('#popup-link').click();
  await service.waitForURL(popupUrl);
  await service.waitForLoadState('domcontentloaded');
  assert.ok(!service.isClosed(), 'popup navigates within the original service WebView');
  await service.evaluate(() => { const link = document.createElement('a'); link.href = 'https://example.org/denied-popup'; link.target = '_blank'; link.id = 'denied-popup'; link.textContent = 'Denied popup'; document.body.append(link); });
  await service.locator('#denied-popup').click();
  await service.waitForTimeout(300);
  assert.equal(service.url(), popupUrl, 'untrusted popup does not replace the current page');
  assert.ok(!requests.some(url => url.includes('example.org/denied-popup')), 'untrusted popup never reaches transport');
  // Native HTTP error/retry uses real responses in BrowserRecoveryTest, not CDP fulfill.
  await service.goto('https://jwxt.neu.edu.cn/jwapp/sys/homeapp/index.html');

  // Return through the actual Android native control. The authenticated document
  // must survive while the user starts fixed-script sync from the app.
  tapNative(/text="返回智慧东大/, 'native return control exists');
  const report = await main.evaluate(label => window.__TAURI_INTERNALS__.invoke('collect_browser_data', { label, target: 'grades', args: {} }), label);
  assert.equal(report.semesters[0].code, 'fixture-term');
  assert.equal(report.semesters[0].response.data[0].score, 93);
  assert.ok(calendarSeen > 0);

  // A cancelled collection cannot finish after a delayed page response arrives.
  holdCalendar = true;
  const before = calendarSeen;
  const pending = main.evaluate(label => window.__TAURI_INTERNALS__.invoke('collect_browser_data', { label, target: 'grades', args: {} }).then(() => 'accepted', error => String(error)), label);
  for (let i = 0; i < 60 && calendarSeen === before; i++) await new Promise(r => setTimeout(r, 50));
  assert.ok(calendarSeen > before, 'delayed collection started');
  await main.evaluate(label => window.__TAURI_INTERNALS__.invoke('cancel_browser_data', { label }), label);
  releaseCalendar?.();
  const cancelled = await pending;
  assert.match(cancelled, /取消|切换/);

  // Replacing the service must revoke an old request even at the same URL.
  releaseCalendar = undefined;
  const beforeReplacement = calendarSeen;
  const replaced = main.evaluate(label => window.__TAURI_INTERNALS__.invoke('collect_browser_data', { label, target: 'grades', args: {} }).then(() => 'accepted', error => String(error)), label);
  for (let i = 0; i < 60 && calendarSeen === beforeReplacement; i++) await new Promise(r => setTimeout(r, 50));
  assert.ok(calendarSeen > beforeReplacement);
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('open_service', {
    name: '替换页面验证', url: 'https://jwxt.neu.edu.cn/jwapp/sys/homeapp/index.html',
  }));
  releaseCalendar?.();
  assert.match(await replaced, /取消|切换|关闭|替换/);
  holdCalendar = false;
  let replacement;
  for (let i = 0; i < 60; i++) {
    replacement = pages().find(p => p !== service && p.url().startsWith('https://jwxt.neu.edu.cn/'));
    if (replacement && service.isClosed()) break;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.ok(service.isClosed(), 'replacement destroys the previous native WebView');
  assert.ok(replacement);
  await replacement.waitForLoadState('domcontentloaded');
  await replacement.evaluate(() => { location.hash = 'history-step'; });
  shell('input', 'keyevent', '4');
  await replacement.waitForURL(url => !url.hash);
  shell('input', 'keyevent', '4');
  await replacement.waitForFunction(() => document.visibilityState === 'hidden');
  const afterBack = await main.evaluate(label => window.__TAURI_INTERNALS__.invoke('collect_browser_data', { label, target: 'grades', args: {} }), label);
  assert.equal(afterBack.semesters[0].code, 'fixture-term', 'system Back retains the final service document for sync');

  await main.evaluate(label => window.__TAURI_INTERNALS__.invoke('close_service_window', { label }), label);
  const closed = await main.evaluate(label => window.__TAURI_INTERNALS__.invoke('collect_browser_data', { label, target: 'grades', args: {} }).then(() => false, () => true), label);
  assert.ok(closed, 'closed native service is rejected');
  for (const [target, url] of [['mooc', 'https://www.icourse163.org/'], ['chaoxing', 'https://mooc1.chaoxing.com/']]) {
    await main.evaluate(({ url, target }) => window.__TAURI_INTERNALS__.invoke('open_service', { name: target, url }), { url, target });
    let platform;
    for (let i = 0; i < 60; i++) {
      platform = pages().find(p => p.url().startsWith(url));
      if (platform) break;
      await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(platform);
    await platform.waitForLoadState('domcontentloaded');
    const loginRequired = await main.evaluate(({ label, target }) => window.__TAURI_INTERNALS__.invoke('collect_browser_data', { label, target, args: {} }).then(() => 'accepted', error => String(error)), { label, target });
    assert.match(loginRequired, /请先在平台网页完成登录后同步/, `${target} native cookie callback works and rejects absent identity before network I/O`);
    await main.evaluate(label => window.__TAURI_INTERNALS__.invoke('close_service_window', { label }), label);
  }
  // A webpage can acquire session Cookies before any Rust snapshot captures
  // them. Logout must clear those too, even when StoredState.cookies is empty.
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('open_service', { name: '退出边界夹具', url: 'https://www.icourse163.org/' }));
  let logoutPage;
  for (let i = 0; i < 60; i++) {
    logoutPage = pages().find(p => p.url().startsWith('https://www.icourse163.org/'));
    if (logoutPage) break;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.ok(logoutPage);
  await logoutPage.waitForLoadState('domcontentloaded');
  assert.ok(await logoutPage.evaluate(() => {
    document.cookie = 'NEU_SMOKE_UNCAPTURED=synthetic; Secure; SameSite=Lax; Path=/';
    return document.cookie.includes('NEU_SMOKE_UNCAPTURED=');
  }), 'fixture Cookie exists without being saved to the Rust session');
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('clear_local_session'));
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('open_service', { name: '退出后重开夹具', url: 'https://www.icourse163.org/' }));
  let reopened;
  for (let i = 0; i < 60; i++) {
    reopened = pages().find(p => p !== logoutPage && p.url().startsWith('https://www.icourse163.org/'));
    if (reopened) break;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.ok(reopened);
  await reopened.waitForLoadState('domcontentloaded');
  const retainedUncapturedCookie = await reopened.evaluate(() => {
    const retained = document.cookie.includes('NEU_SMOKE_UNCAPTURED=');
    // Clean up the synthetic marker before a failed assertion exits the probe.
    document.cookie = 'NEU_SMOKE_UNCAPTURED=; Secure; SameSite=Lax; Path=/; Max-Age=0';
    return retained;
  });
  await main.evaluate(label => window.__TAURI_INTERNALS__.invoke('close_service_window', { label }), label);
  assert.equal(retainedUncapturedCookie, false, 'logout clears webpage Cookies missing from the persisted Rust snapshot');
  // Selecting a browser route must affect the actual native destination.
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('set_access_mode', { mode: 'webvpn' }));
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('open_service', { name: '网关线路夹具', url: 'http://jwxt.neu.edu.cn/path?q=fixture#route' }));
  let gatewayPage;
  for (let i = 0; i < 60; i++) {
    gatewayPage = pages().find(p => p.url().startsWith('https://webvpn.neu.edu.cn/http/'));
    if (gatewayPage) break;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.ok(gatewayPage, 'WebVPN selection changes the native service URL');
  await gatewayPage.waitForLoadState('domcontentloaded');
  const gatewayUrl = gatewayPage.url();
  assert.equal(new URL(gatewayUrl).search, '?q=fixture');
  assert.equal(new URL(gatewayUrl).hash, '#route');
  await main.evaluate(label => window.__TAURI_INTERNALS__.invoke('close_service_window', { label }), label);
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('set_access_mode', { mode: 'direct' }));
  await main.evaluate(url => window.__TAURI_INTERNALS__.invoke('open_service', { name: '直连还原夹具', url }), gatewayUrl);
  let directPage;
  for (let i = 0; i < 60; i++) {
    directPage = pages().find(p => p.url() === 'http://jwxt.neu.edu.cn/path?q=fixture#route');
    if (directPage) break;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.ok(directPage, 'direct selection unwraps the gateway URL');
  await directPage.waitForLoadState('domcontentloaded');
  await main.evaluate(label => window.__TAURI_INTERNALS__.invoke('close_service_window', { label }), label);
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('clear_local_session'));
  const installedApk = shell('pm', 'path', 'cn.neu.portal.desktop').trim().match(/^package:(\/data\/app\/[a-zA-Z0-9_./=+~-]+\/base\.apk)$/)?.[1];
  assert.ok(installedApk, 'installed package has a single base APK in the isolated emulator');
  const installedApkSha256 = shell('sha256sum', installedApk).trim().split(/\s+/)[0];
  assert.match(installedApkSha256, /^[a-f0-9]{64}$/);
  const result = {
    passed: true, syntheticOnly: true, serial, sdk: shell('getprop', 'ro.build.version.sdk').trim(),
    installedApkSha256,
    browser: browser.version(), nativeDumpCleanupFailures, nativeToolbar: { densityDpi: density, buttonHeightPx: toolBounds.height }, interceptedRequests: requests, blockedOtherRequests: blocked,
    checks: ['identity origins reject HTTP including case and trailing-dot variants', 'embedded Android main WebView', 'native service WebView', 'remote IPC denied', 'arbitrary script command denied', 'actual native return preserves service document', 'fixed grade script and callbacks', 'cancellation rejects delayed result', 'same-URL replacement revokes request and destroys old WebView', 'system Back navigates before returning to app and preserving sync', 'closed service rejected', 'MOOC and Chaoxing native cookie callbacks reject absent identity before HTTP', 'logout clears uncaptured native webpage Cookies', 'native WebVPN selection and direct unwrapping preserve query and fragment', 'native UA toggle updates navigator and request headers, restores device UA, retains Cookies', 'native copy action pastes current URL through emulator clipboard', 'native authentication navigation rejects external platform, campus HTTP and nonstandard TLS port', 'user-activated popup reuses service view and untrusted popup makes no request'],
  };
  fs.writeFileSync(path.join(output, 'mobile-native-smoke.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  clearTimeout(watchdog);
  if (browser) await browser.close().catch(() => {});
});
