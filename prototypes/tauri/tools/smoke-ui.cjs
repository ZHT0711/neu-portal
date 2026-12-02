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
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    const evidence = { passed: true, services: count, browser: browser.version(), checks: ['home', 'catalog', 'search', 'empty results', 'IME composition', 'Ctrl K', 'category reset', '920px layout', 'return home', 'no external requests', 'no page exceptions'] };
    fs.writeFileSync(path.join(output, 'ui-smoke.json'), JSON.stringify(evidence, null, 2));
    console.log(JSON.stringify(evidence));
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
