const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await context.newPage();
  const errors = [];
  const external = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (!new URL(request.url()).hostname.match(/^(127\.0\.0\.1|localhost)$/)) external.push(request.url());
  });
  const output = path.resolve(__dirname, '../outputs');
  fs.mkdirSync(output, { recursive: true });
  try {
    await page.goto(process.env.NEU_PREVIEW_URL || 'http://127.0.0.1:1420', { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: /一站抵达/ }).waitFor();
    const count = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../src/services.json'), 'utf8')).length;
    assert.equal(await page.locator('.catalog-section .service-card').count(), count);
    await page.screenshot({ path: path.join(output, 'home.png'), fullPage: true });
    await page.getByRole('button', { name: '学校统一认证', exact: true }).click();
    await page.getByText('桌面认证与会话保护仅在 Windows Tauri 应用中启用。', { exact: true }).waitFor();
    await page.getByRole('button', { name: /服务大厅/, exact: false }).first().click();
    await page.getByRole('heading', { name: '服务大厅', exact: true }).waitFor();
    const input = page.getByRole('searchbox', { name: '搜索校园服务' });
    await input.fill('教务');
    assert.ok(await page.locator('.catalog-section .service-card').count() > 0);
    assert.ok((await page.locator('.catalog-section').innerText()).includes('教务系统'));
    await input.fill('nothing-matches-20261202');
    await page.getByText('没有找到匹配服务，试试更短的关键词。').waitFor();
    await input.fill('');
    const composed = await input.evaluate((element) => {
      element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      element.value = '教';
      element.dispatchEvent(new InputEvent('input', { bubbles: true, data: '教', isComposing: true }));
      const retainedDuringComposition = element.isConnected;
      element.value = '教务';
      element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '教务' }));
      return retainedDuringComposition;
    });
    assert.ok(composed, 'IME input must retain its DOM node until composition ends');
    assert.equal(await input.inputValue(), '教务');
    await input.fill('');
    await page.getByRole('button', { name: '教学学习', exact: true }).click();
    await page.keyboard.press('Control+k');
    assert.ok(await input.evaluate((element) => element === document.activeElement));
    await page.getByRole('button', { name: '全部', exact: true }).click();
    assert.equal(await page.locator('.catalog-section .service-card').count(), count);
    await page.screenshot({ path: path.join(output, 'services.png'), fullPage: true });
    await page.setViewportSize({ width: 920, height: 660 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'minimum desktop size must not overflow horizontally');
    await page.getByRole('link', { name: 'NEU', exact: true }).click();
    await page.getByRole('heading', { name: /一站抵达/ }).waitFor();

    await page.locator('.nav-link[data-page="favorites"]').click();
    await page.getByText('还没有收藏服务。前往服务大厅，点选服务卡片上的星标即可收藏。', { exact: true }).waitFor();
    await page.locator('.nav-link[data-page="services"]').click();
    const favorite = page.getByRole('button', { name: '收藏 教务系统（新）', exact: true });
    await favorite.click();
    assert.equal(await page.getByRole('button', { name: '取消收藏 教务系统（新）', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('neu-portal:preferences:v1') || '{}').favorites), ['教务系统（新）']);
    await page.locator('.nav-link[data-page="favorites"]').click();
    assert.equal(await page.locator('.catalog-section .service-card').count(), 1);
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.nav-link[data-page="favorites"]').click();
    assert.equal(await page.locator('.catalog-section .service-card').count(), 1, 'favorites must survive a reload');
    await page.getByRole('button', { name: '取消收藏 教务系统（新）', exact: true }).click();
    await page.getByText('还没有收藏服务。前往服务大厅，点选服务卡片上的星标即可收藏。', { exact: true }).waitFor();
    await page.evaluate(() => localStorage.setItem('neu-portal:preferences:v1', '{invalid json'));
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.nav-link[data-page="favorites"]').click();
    await page.getByText('还没有收藏服务。前往服务大厅，点选服务卡片上的星标即可收藏。', { exact: true }).waitFor();

    const desktopPage = await context.newPage();
    await desktopPage.addInitScript(() => localStorage.removeItem('neu-portal:preferences:v1'));
    await desktopPage.addInitScript(() => {
      Object.defineProperty(window, 'isTauri', { value: true });
      Object.defineProperty(window, '__TAURI_INTERNALS__', {
        value: { invoke: async (command) => command === 'load_local_state' ? { has_session: false, profile: null } : null },
      });
    });
    await desktopPage.goto(process.env.NEU_PREVIEW_URL || 'http://127.0.0.1:1420', { waitUntil: 'networkidle' });
    await desktopPage.locator('.nav-link[data-page="services"]').click();
    await desktopPage.getByRole('button', { name: '在独立窗口打开 教务系统（新）', exact: true }).click();
    assert.deepEqual(await desktopPage.evaluate(() => JSON.parse(localStorage.getItem('neu-portal:preferences:v1') || '{}').recent), ['教务系统（新）']);
    await desktopPage.locator('.nav-link[data-page="home"]').click();
    await desktopPage.getByRole('heading', { name: '最近使用', exact: true }).waitFor();
    assert.equal(await desktopPage.locator('.content-section').filter({ has: desktopPage.getByRole('heading', { name: '最近使用' }) }).locator('.service-card').count(), 1);
    await desktopPage.close();

    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    const evidence = { passed: true, services: count, browser: browser.version(), checks: ['home', 'catalog', 'search', 'empty results', 'IME composition', 'Ctrl K', 'category reset', '920px layout', 'favorites add/remove', 'favorites persistence', 'corrupt preference recovery', 'recent service on mocked Tauri bridge', 'return home', 'no external requests', 'no page exceptions'] };
    fs.writeFileSync(path.join(output, 'ui-smoke.json'), JSON.stringify(evidence, null, 2));
    console.log(JSON.stringify(evidence));
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
