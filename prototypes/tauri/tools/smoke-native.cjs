const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

let browser;
const watchdog = setTimeout(() => { console.error('Native smoke exceeded 40 seconds'); process.exit(1); }, 40_000);

(async () => {
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      browser = await chromium.connectOverCDP(process.env.NEU_NATIVE_CDP || 'http://127.0.0.1:9237', { timeout: 1000 });
      break;
    } catch (error) {
      if (attempt === 29) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  const contexts = browser.contexts();
  const pages = () => browser.contexts().flatMap((context) => context.pages());
  let main;
  for (let attempt = 0; attempt < 30; attempt++) {
    main = pages().find((page) => page.url().startsWith('http://tauri.localhost'));
    if (main) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(main, 'the packaged app must load embedded assets');
  console.log('embedded production page found');
  await main.getByRole('heading', { name: /一站抵达/ }).waitFor();
  const output = path.resolve(__dirname, '../outputs');
  fs.mkdirSync(output, { recursive: true });
  const initial = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('load_local_state'));
  assert.equal(initial.hasSession, false, 'native smoke requires a fresh prototype profile');
  assert.equal(initial.profile, null);
  await main.screenshot({ path: path.join(output, 'native-home.png') });
  const rejected = await main.evaluate(async () => {
    try {
      await window.__TAURI_INTERNALS__.invoke('open_service', { name: 'Blocked', url: 'http://127.0.0.1:1420/' });
      return false;
    } catch { return true; }
  });
  assert.ok(rejected, 'unlisted local services must be rejected');
  console.log('local IPC and service scope passed');
  // Use an offline page at the CAS origin; this probe never authenticates an account.
  let serviceLoads = 0;
  for (const context of contexts) {
    await context.addInitScript(() => {
      const attachShadow = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function(init) {
        const root = attachShadow.call(this, init);
        if (this.localName === 'neu-tauri-service-toolbar') Object.defineProperty(window, '__neuSmokeToolbarRoot', { value: root, configurable: true });
        return root;
      };
      try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { window.__neuCopiedUrl = value; } } }); } catch {}
    });
    await context.route('https://**.neu.edu.cn/**', (route) => {
      if (route.request().url().startsWith('https://personal.neu.edu.cn/')) serviceLoads++;
      return route.fulfill({
        status: 200, contentType: 'text/html', body: '<!doctype html><title>Offline CAS smoke fixture</title><p>No authentication is performed.</p>',
      });
    });
  }
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('open_service', { name: 'Offline toolbar fixture', url: 'https://personal.neu.edu.cn/portal' }));
  let service;
  for (let attempt = 0; attempt < 30; attempt++) {
    service = pages().find((page) => page.url().startsWith('https://personal.neu.edu.cn/'));
    if (service) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(service, 'allowlisted service window opens');
  await service.waitForFunction(() => Boolean(document.querySelector('neu-tauri-service-toolbar')));
  const toolbar = await service.evaluate(() => {
    const host = document.querySelector('neu-tauri-service-toolbar');
    return host ? { position: getComputedStyle(host).position, label: host.shadowRoot ? 'open-shadow' : 'closed-shadow' } : null;
  });
  assert.equal(toolbar.position, 'fixed', 'desktop service navigation toolbar is injected and fixed');
  assert.equal(toolbar.label, 'closed-shadow', 'service toolbar controls are isolated from remote DOM');
  const clickToolbarButton = async (action) => {
    const clicked = await service.evaluate((name) => {
      const root = window.__neuSmokeToolbarRoot;
      const button = root?.querySelector(`[data-action="${name}"]`);
      if (!button) return false;
      button.click(); return true;
    }, action);
    assert.ok(clicked, `native toolbar button ${action} exists and activates`);
  };
  await service.evaluate(() => history.pushState({}, '', `${location.pathname}?fixture=2`));
  await clickToolbarButton('back');
  await service.waitForFunction(() => location.search === '');
  await clickToolbarButton('forward');
  await service.waitForFunction(() => location.search === '?fixture=2');
  const beforeReload = serviceLoads;
  await clickToolbarButton('reload');
  await service.waitForFunction(() => Boolean(document.querySelector('neu-tauri-service-toolbar')));
  assert.ok(serviceLoads > beforeReload, 'reload control requests the service page again');
  await clickToolbarButton('copy');
  await service.waitForFunction(() => window.__neuCopiedUrl === location.href);
  const serviceIpcDenied = await service.evaluate(async () => {
    if (!window.__TAURI_INTERNALS__) return true;
    try { await window.__TAURI_INTERNALS__.invoke('load_local_state'); return false; }
    catch { return true; }
  });
  assert.ok(serviceIpcDenied, 'remote service pages cannot read native session state');
  await clickToolbarButton('close').catch(() => {});
  for (let attempt = 0; attempt < 30 && pages().includes(service); attempt++) await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(!pages().includes(service), 'close control closes the native service window');
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('open_cas_login'));
  let remote;
  for (let attempt = 0; attempt < 30; attempt++) {
    remote = pages().find((page) => page.url().startsWith('https://pass.neu.edu.cn/'));
    if (remote) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.ok(remote, 'the independent authentication window must open');
  console.log('CAS window opened');
  const remoteDenied = await remote.evaluate(async () => {
    if (!window.__TAURI_INTERNALS__) return true;
    try { await window.__TAURI_INTERNALS__.invoke('load_local_state'); return false; }
    catch { return true; }
  });
  assert.ok(remoteDenied, 'remote pages must not read native session state');
  console.log('remote IPC denied');
  const capture = await main.evaluate(async () => {
    try { await window.__TAURI_INTERNALS__.invoke('capture_login_state'); return ''; }
    catch (error) { return String(error); }
  });
  assert.ok(capture.includes('尚未读取到认证票据'), 'native Cookie query must finish without a UI-thread deadlock');
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('clear_local_session'));
  const restored = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('load_local_state'));
  assert.equal(restored.hasSession, false);
  const result = { passed: true, embeddedOrigin: main.url(), accountLogin: false, checks: ['embedded production assets', 'local native IPC', 'blocked local service URL', 'allowlisted service window', 'isolated desktop service toolbar', 'service back/forward/reload/copy/close', 'remote service IPC denied', 'independent CAS window', 'remote native IPC denied', 'native Cookie API responds', 'clear local session'] };
  fs.writeFileSync(path.join(output, 'native-smoke.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
  await browser.close();
  clearTimeout(watchdog);
})().catch(async (error) => {
  console.error(error);
  if (browser) await browser.close().catch(() => {});
  clearTimeout(watchdog);
  process.exitCode = 1;
});
