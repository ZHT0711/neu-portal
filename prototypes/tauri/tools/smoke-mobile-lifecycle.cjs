// Runs only against the CI emulator after the native fixture regressions.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const serial = process.env.NEU_ANDROID_SERIAL;
assert.match(serial || '', /^emulator-\d+$/, 'lifecycle smoke requires an explicitly selected isolated emulator');
const adb = process.env.NEU_ADB || 'adb';
const endpoint = process.env.NEU_ANDROID_CDP || 'http://127.0.0.1:9247';
const output = path.resolve(__dirname, '../outputs');
const app = 'cn.neu.portal.desktop';
const command = (...args) => execFileSync(adb, ['-s', serial, ...args], { encoding: 'utf8', timeout: 20_000 }).trim();
const shell = (...args) => command('shell', ...args);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const pid = () => { try { return shell('pidof', app); } catch { return ''; } };
const report = { passed: false, syntheticOnly: true, checks: [], processes: [],
  scope: 'Android 36 emulator: Home/foreground document and IPC continuity, force-stop/cold launch readiness; no graceful Activity destruction, physical device or campus business assertion' };
let browser;
const watchdog = setTimeout(() => { console.error('Lifecycle smoke exceeded 100 seconds'); process.exit(1); }, 100_000);

async function until(description, check, timeout = 15_000) {
  const deadline = Date.now() + timeout;
  do {
    if (await check()) return;
    await pause(100);
  } while (Date.now() < deadline);
  assert.fail(description);
}
async function connect() {
  await until('app process must start', () => /^\d+$/.test(pid()));
  const currentPid = pid();
  command('forward', 'tcp:9247', `localabstract:webview_devtools_remote_${currentPid}`);
  await until('WebView DevTools endpoint must start', async () => {
    try { return (await fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(1000) })).ok; } catch { return false; }
  });
  browser = await chromium.connectOverCDP(endpoint, { timeout: 10_000, noDefaults: true });
  let main;
  await until('main WebView must become available', () => {
    main = browser.contexts().flatMap(context => context.pages()).find(page => /^https?:\/\/(tauri\.localhost|localhost)\//.test(page.url()));
    return !!main;
  });
  await main.waitForFunction(() => !!window.__TAURI_INTERNALS__ && !!document.querySelector('main'), null, { timeout: 15_000 });
  const state = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('load_local_state'));
  assert.equal(state.hasSession, false, 'lifecycle probe must not use a real campus session');
  return { main, currentPid };
}
function collectProcess(currentPid, label) {
  const text = command('logcat', '-d', '-b', 'main', '-b', 'system', '-b', 'crash', '-v', 'threadtime', '--pid', currentPid);
  const filename = `mobile-lifecycle-${label}.log`;
  fs.writeFileSync(path.join(output, filename), text + '\n');
  report.processes.push({ pid: currentPid, log: filename });
  assert.doesNotMatch(text, /FATAL EXCEPTION|FORTIFY:|Fatal signal|ANR in cn\.neu\.portal\.desktop/, `app process ${currentPid} must have no fatal log during ${label}`);
}

(async () => {
  const { main, currentPid } = await connect();
  const token = `lifecycle-${Date.now()}`;
  await main.evaluate(value => { window.__neuLifecycleProbe = value; }, token);
  for (let round = 1; round <= 2; round++) {
    shell('input', 'keyevent', 'KEYCODE_HOME');
    await until('Home must hide the actual main document', () => main.evaluate(() => document.visibilityState === 'hidden'));
    // Leave enough time for Activity.onStop and delayed results, then inspect the same process.
    await pause(1000);
    assert.equal(pid(), currentPid, 'background transition must preserve the app process');
    shell('am', 'start', '-W', '-n', `${app}/.MainActivity`);
    await until('resumed document must be visible', () => main.evaluate(() => document.visibilityState === 'visible'));
    assert.equal(pid(), currentPid, 'warm resume must not restart the app');
    assert.equal(await main.evaluate(() => window.__neuLifecycleProbe), token, 'warm resume preserves the original document');
    const state = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('load_local_state'));
    assert.equal(state.hasSession, false, 'Rust IPC still responds after warm resume');
    report.checks.push(`Home and warm resume ${round}: same PID, same document, Rust IPC`);
  }
  collectProcess(currentPid, 'warm');
  await browser.close(); browser = null;
  // Force-stop is an intentional OS process kill, not a graceful exit test.
  shell('am', 'force-stop', app);
  await until('force-stop must remove the original process', () => pid() === '');
  shell('am', 'start', '-W', '-n', `${app}/.MainActivity`);
  const cold = await connect();
  assert.notEqual(cold.currentPid, currentPid, 'cold launch must use a fresh process');
  assert.equal(await cold.main.evaluate(() => window.__neuLifecycleProbe === undefined), true, 'cold launch creates a new document');
  await pause(1500);
  assert.equal(pid(), cold.currentPid, 'cold process remains alive after IPC');
  collectProcess(cold.currentPid, 'cold');
  report.checks.push('intentional OS force-stop and cold launch: fresh PID/document, ready main, Rust IPC');
  report.passed = true;
})().catch(error => { report.error = String(error.stack || error); console.error(error); process.exitCode = 1; }).finally(async () => {
  clearTimeout(watchdog);
  fs.writeFileSync(path.join(output, 'mobile-lifecycle-smoke.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
  if (browser) await browser.close().catch(() => {});
});
