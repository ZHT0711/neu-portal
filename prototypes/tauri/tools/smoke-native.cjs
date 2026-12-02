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
  assert.equal(initial.has_session, false, 'native smoke requires a fresh prototype profile');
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
  for (const context of contexts) {
    await context.route('https://**.neu.edu.cn/**', (route) => route.fulfill({
      status: 200, contentType: 'text/html', body: '<!doctype html><title>Offline CAS smoke fixture</title><p>No authentication is performed.</p>',
    }));
  }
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
  assert.equal(restored.has_session, false);
  const result = { passed: true, embeddedOrigin: main.url(), accountLogin: false, checks: ['embedded production assets', 'local native IPC', 'blocked local service URL', 'independent CAS window', 'remote native IPC denied', 'native Cookie API responds', 'clear local session'] };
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
