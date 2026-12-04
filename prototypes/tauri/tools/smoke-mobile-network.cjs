// Optional live-network probe; native WebView fixture smoke remains offline.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
assert.match(process.env.NEU_ANDROID_SERIAL || '', /^emulator-\d+$/);
let browser;
const watchdog = setTimeout(() => { console.error('Rust HTTPS IPC did not settle within 35 seconds'); process.exit(1); }, 35_000);
(async () => {
  browser = await chromium.connectOverCDP(process.env.NEU_ANDROID_CDP || 'http://127.0.0.1:9247', { noDefaults: true, timeout: 10_000 });
  const main = browser.contexts().flatMap(context => context.pages()).find(page => /^https?:\/\/(tauri\.localhost|localhost)\//.test(page.url()));
  assert.ok(main);
  const state = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('load_local_state'));
  assert.equal(state.hasSession, false, 'live public endpoint probe requires an isolated signed-out app');
  const started = Date.now();
  const result = await main.evaluate(async () => {
    try {
      const value = await window.__TAURI_INTERNALS__.invoke('portal_hot_search');
      return { settled: true, success: true, array: Array.isArray(value) };
    } catch (error) {
      return { settled: true, success: false, error: String(error) };
    }
  });
  assert.equal(result.settled, true);
  // The public endpoint can issue anonymous cookies; remove probe-owned state.
  await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('clear_local_session'));
  const report = { ...result, elapsedMs: Date.now() - started, scope: 'Rust public portal HTTPS request, no account credentials; a returned error proves settlement, not a successful TLS handshake' };
  fs.writeFileSync(path.resolve(__dirname, '../outputs/mobile-network-smoke.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  clearTimeout(watchdog);
  if (browser) await browser.close().catch(() => {});
});
