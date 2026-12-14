const assert = require('node:assert/strict');

// The test bridge has only the public LocalState contract. No real identity,
// campus endpoint, password, cookie or browser storage is involved.
module.exports = async function checkColdStart(browser, base) {
  const result = [];
  for (const scenario of ['pending', 'ticket', 'offline', 'challenge', 'manual', 'logout', 'switch']) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    page.setDefaultTimeout(6000);
    const external = [], errors = [];
    let cleared = false;
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin === new URL(base).origin) return route.continue();
      external.push(route.request().url()); return route.abort();
    });
    await page.exposeFunction('fixtureLogout', () => { cleared = true; });
    await page.exposeFunction('fixtureCleared', () => cleared);
    await page.addInitScript(mode => {
      window.isTauri = true;
      const user = { uid: 'A', xgh: '0042', name: '续登甲' };
      const ticket = { hasSession: true, profile: user, data: {} };
      const empty = { hasSession: false, profile: null, data: {} };
      const pending = { ...empty, recovery: 'pending' };
      const manual = { ...empty, recovery: 'manual' };
      const fixture = window.__coldStart = { calls: [] };
      window.__TAURI_INTERNALS__ = { invoke: async (command, args) => {
        fixture.calls.push(command);
        if (command === 'load_local_state') {
          const signedOut = await window.fixtureCleared();
          fixture.loaded = true;
          return signedOut ? empty : mode === 'ticket' ? ticket : mode === 'manual' ? manual : pending;
        }
        if (command === 'refresh_portal_session') {
          if (args != null && Object.keys(args).length) throw new Error('unexpected refresh arguments');
          if (mode === 'offline') throw new Error('离线夹具');
          if (mode === 'challenge') return { ...manual, syncError: '请在学校官方认证页完成验证' };
          await new Promise(resolve => { fixture.finish = resolve; });
          return ticket;
        }
        if (command === 'clear_local_session') { await window.fixtureLogout(); return empty; }
        if (command === 'authenticate_password' && mode === 'switch') {
          return { result: 'ok', state: { ...ticket, profile: { uid: 'B', xgh: '31', name: '新用户乙' } } };
        }
        if (command === 'portal_dashboard') return { profile: user };
        if (command === 'portal_week') return [];
        if (command === 'get_system_accent') return { accent: '' };
        throw new Error('unexpected native command: ' + command);
      }};
    }, scenario);
    const tab = name => page.locator('.mobile-nav-item[data-action="go:' + name + '"]');
    const settings = async () => {
      await tab('more').click();
      await page.locator('.more-card[data-action="go:settings"]').click();
    };
    const calls = () => page.evaluate(() => window.__coldStart.calls.filter(c => c !== 'get_system_accent'));
    const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const clear = async () => {
      page.once('dialog', dialog => dialog.accept());
      await page.locator('[data-action="clear-session"]').first().click();
      await page.getByText('本机加密会话已清除。', { exact: false }).first().waitFor();
    };
    try {
      await page.goto(base, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__coldStart.loaded);
      await settle();
      if (scenario === 'manual') {
        assert.deepEqual(await calls(), ['load_local_state']);
        await settings(); await clear();
      } else if (scenario === 'offline' || scenario === 'challenge') {
        await page.getByRole('alert').filter({ hasText: scenario === 'offline' ? '离线夹具' : '官方认证页' }).waitFor();
        assert.deepEqual(await calls(), ['load_local_state', 'refresh_portal_session']);
        await settings(); await clear();
      } else {
        await page.waitForFunction(() => !!window.__coldStart.finish);
        await tab('schedule').click();
        assert.deepEqual(await calls(), ['load_local_state', 'refresh_portal_session'], 'no data fetch before validation');
        if (scenario === 'logout' || scenario === 'switch') {
          await settings();
          if (scenario === 'logout') await clear();
          else {
            await page.locator('.password-disclosure > summary').click();
            await page.locator('[name=username]').fill('31');
            await page.locator('[name=password]').fill('fixture-only');
            await page.locator('.login-form button[type=submit]').click();
            await page.locator('.account-profile').filter({ hasText: '新用户乙' }).waitFor();
          }
          await page.evaluate(() => window.__coldStart.finish()); await settle();
          assert.equal(await page.getByText('续登甲').count(), 0, 'a late result must not restore the old user');
          if (scenario === 'switch') assert.match(await page.locator('.account-profile').innerText(), /新用户乙/);
          assert.deepEqual(await calls(), ['load_local_state', 'refresh_portal_session', scenario === 'switch' ? 'authenticate_password' : 'clear_local_session']);
        } else {
          await page.evaluate(() => window.__coldStart.finish());
          await page.waitForFunction(() => window.__coldStart.calls.includes('portal_week'));
          assert.deepEqual(await calls(), ['load_local_state', 'refresh_portal_session', 'portal_week']);
          await settings();
          assert.match(await page.locator('.account-profile').innerText(), /续登甲/);
        }
      }
      if (cleared) {
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.__coldStart.loaded);
        await settle(); await settings();
        assert.deepEqual(await calls(), ['load_local_state'], 'explicit logout persists across restart');
        assert.equal(await page.locator('[data-action="clear-session"]').count(), 0);
      }
      assert.deepEqual(external, []); assert.deepEqual(errors, []);
      result.push(scenario);
    } finally { await page.close(); }
  }
  return result;
};
