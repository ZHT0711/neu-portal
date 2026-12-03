const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, spawn } = require('node:child_process');
const { chromium } = require('playwright');

const sessionDirectory = process.env.NEU_TEST_SESSION_DIRECTORY || path.join(process.env.LOCALAPPDATA, 'cn.neu.portal.desktop');
const sessionFile = path.join(sessionDirectory, 'session.dpapi');
const app = process.env.NEU_NATIVE_EXE || path.resolve(__dirname, '../outputs/neu-portal-tauri-0.1.0.exe');
const script = path.join(os.tmpdir(), `neu-dpapi-fixture-${process.pid}.ps1`);
let child;
let ownsFixture = false;
let browser;
async function connect() {
  for (let i = 0; i < 40; i++) {
    try {
      browser = await chromium.connectOverCDP('http://127.0.0.1:9237', { timeout: 600 });
      for (let j = 0; j < 30; j++) {
        const main = browser.contexts().flatMap((context) => context.pages()).find((page) => page.url().startsWith('http://tauri.localhost'));
        if (main) return main;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('native fixture could not connect');
}
function startApp() {
  child = spawn(app, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9237', NEU_TAURI_OFFLINE_SMOKE: '1' }, stdio: 'ignore' });
}
async function stopApp() {
  if (browser) { await browser.close().catch(() => {}); browser = undefined; }
  if (child && child.exitCode === null) {
    spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  child = undefined;
}

(async () => {
  assert.ok(!fs.existsSync(sessionFile), 'fixture requires no existing prototype session');
  ownsFixture = true;
  const fixture = {
    cookies: [{ name: 'CASTGC', value: 'offline-fixture-only', domain: 'pass.neu.edu.cn', path: '/tpass', secure: true, http_only: true, host_scope: 'pass.neu.edu.cn', host_only: true, expires: Math.floor(Date.now() / 1000) + 3600, same_site: 'Lax' }],
    profile: { uid: 'fixture', name: '离线恢复验证', xgh: 'fixture-0000', identity: '测试资料', depart: '', email: '', avatar: '' },
  };
  const encoded = Buffer.from(JSON.stringify(fixture)).toString('base64');
  const encodedDirectory = Buffer.from(sessionDirectory, 'utf8').toString('base64');
  fs.writeFileSync(script, `Add-Type -AssemblyName System.Security\n$bytes = [Convert]::FromBase64String('${encoded}')\n$encrypted = [Security.Cryptography.ProtectedData]::Protect($bytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)\n$folder = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encodedDirectory}'))\nNew-Item -ItemType Directory -Path $folder -Force | Out-Null\n[IO.File]::WriteAllBytes((Join-Path $folder 'session.dpapi'), $encrypted)\n`);
  const encrypted = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { encoding: 'utf8' });
  assert.equal(encrypted.status, 0, encrypted.stderr);
  assert.ok(!fs.readFileSync(sessionFile).includes(Buffer.from('offline-fixture-only')));
  for (let round = 0; round < 2; round++) {
    startApp();
    const main = await connect();
    const state = await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('load_local_state'));
    assert.ok(state.hasSession);
    assert.equal(state.profile.name, '离线恢复验证');
    for (const context of browser.contexts()) {
      await context.route('https://**.neu.edu.cn/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>Offline session restore fixture</p>' }));
    }
    await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('open_cas_login'));
    let remote;
    for (let j = 0; j < 30; j++) {
      remote = browser.contexts().flatMap((context) => context.pages()).find((page) => page.url().startsWith('https://pass.neu.edu.cn/'));
      if (remote) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(remote);
    const nativeSession = await remote.context().newCDPSession(remote);
    const { cookies } = await nativeSession.send('Network.getCookies', { urls: ['https://pass.neu.edu.cn/tpass/login'] });
    const ticket = cookies.find((cookie) => cookie.name === 'CASTGC');
    assert.ok(ticket, `restored native cookies: ${JSON.stringify(cookies.map(({ name, domain, path }) => ({ name, domain, path })))}`);
    assert.equal(ticket.value, 'offline-fixture-only');
    assert.equal(ticket.domain, 'pass.neu.edu.cn');
    assert.equal(ticket.path, '/tpass');
    assert.ok(ticket.httpOnly && ticket.secure && ticket.expires > Date.now() / 1000);
    if (round === 1) await main.evaluate(() => window.__TAURI_INTERNALS__.invoke('clear_local_session'));
    await stopApp();
  }
  assert.ok(!fs.existsSync(sessionFile));
  const result = { passed: true, syntheticOnly: true, offlineNetworkBlocked: true, processStarts: 2, cookieMetadata: ['host-only', 'Path=/tpass', 'Secure', 'HttpOnly', 'expiry'], checks: ['DPAPI ciphertext', 'cached profile after launch', 'native cookie restore', 'restore after process restart', 'clear removes snapshot'] };
  const output = path.resolve(__dirname, '../outputs');
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, 'native-session-smoke.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await stopApp();
  if (fs.existsSync(script)) fs.unlinkSync(script);
  if (ownsFixture && fs.existsSync(sessionFile)) fs.unlinkSync(sessionFile);
});
