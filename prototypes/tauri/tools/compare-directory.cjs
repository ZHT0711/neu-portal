// Compile both revisions, then: node tools/compare-directory.cjs /path/to/old/dist /path/to/new/dist
// Serves only the supplied local bundles through Playwright routing. No school service or account is used.
const assert = require('node:assert/strict');
const { readFile, writeFile, mkdir } = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { chromium } = require('playwright');

const sha = bytes => createHash('sha256').update(bytes).digest('hex');

async function trace(browser, dist, width, source) {
  const context = await browser.newContext({ viewport: { width, height: 820 }, locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const page = await context.newPage(), errors = [], snapshots = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
      const url = new URL(route.request().url()), relative = url.pathname.slice(1) || 'index.html';
      if (url.origin !== 'http://portal.test' || !/^(index\.html|assets\/[\w.-]+)$/.test(relative)) {
        return route.abort();
      }
      await route.fulfill({ path: path.join(dist, relative) });
    });
    await page.clock.setFixedTime(new Date('2026-10-27T00:15:00Z'));
    await page.addInitScript(({ source }) => {
      window.fixtureCalls = [];
      if (source !== 'large') return;
      const local = { hasSession: true, profile: { uid: 'fixture', name: 'Fixture' }, data: {}, accessMode: 'auto', vpnOn: false };
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = { invoke: async (command, args) => {
        window.fixtureCalls.push([command, args ?? null]);
        if (['load_local_state', 'refresh_portal_session'].includes(command)) return local;
        if (command === 'get_system_accent') return { accent: '#123456' };
        if (command === 'portal_week') return [];
        if (command === 'open_service') return 'fixture-label';
        if (command === 'portal_dashboard') return { staleFields: ['apps', 'hotSearches'], hotSearches: ['fixture'],
          apps: Array.from({ length: 420 }, (_, i) => ({ name: 'Fixture ' + i, desc: '', category: 'Test ' + i % 3, url: 'https://example.invalid/' + i })) };
        throw new Error('Unexpected fixture command: ' + command);
      } };
    }, { source });
    const frame = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const snap = async name => {
      await page.mouse.move(0, 0); // Keep hover coordinates identical after scroll or responsive relayout.
      await frame();
      const data = await page.evaluate(() => ({
        html: document.querySelector('#app').outerHTML,
        values: [...document.querySelectorAll('input,select,textarea')].map(e => [e.value, e.checked ?? null]),
        focus: document.activeElement === document.body ? 'body' : document.activeElement.outerHTML,
        scroll: [scrollX, scrollY], storage: { ...localStorage }, calls: window.fixtureCalls,
      }));
      data.html = sha(data.html); data.focus = sha(data.focus);
      // Wait for the compositor to finish style/scroll changes before comparing exact pixels.
      let png, previous, stable = false;
      for (let i = 0; i < 10; i++) {
        png = await page.screenshot({ animations: 'disabled', caret: 'hide' });
        if (previous?.equals(png)) { stable = true; break; }
        previous = png;
        await frame();
      }
      assert.ok(stable, 'Compositor did not settle at ' + name);
      if (process.env.PORTAL_TRACE_IMAGES) {
        const dir = path.join(process.env.PORTAL_TRACE_IMAGES, path.basename(dist), source + '-' + width);
        await mkdir(dir, { recursive: true });
        await writeFile(path.join(dir, name + '.png'), png);
      }
      snapshots.push({ name, ...data, pixels: sha(png) });
    };
    const click = action => page.locator('[data-action="' + action + '"]:visible').first().click();
    await page.goto('http://portal.test/', { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    if (source === 'large') await page.locator('.catalog-results[data-virtualized=true]').waitFor();
    await snap('home');
    await click('go:services');
    const search = page.locator('.directory-search input');
    if (source === 'large') {
      const grid = page.locator('.directory-grid[data-virtualized=true]');
      await grid.waitFor(); await snap('mounted virtual catalog');
      const first = grid.locator('[data-result-index="0"]');
      await first.focus();
      await page.keyboard.press('End'); await snap('focused last result');
      await page.keyboard.press('ArrowLeft'); await snap('previous result');
      await page.keyboard.press('Home'); await snap('focused first result');
      await page.keyboard.press('Tab'); await snap('tab to next');
      await page.keyboard.press('Shift+Tab'); await snap('backtab');
      await page.setViewportSize({ width: width === 390 ? 768 : 390, height: 820 }); await snap('resize grid');
      await click('hot-search:fixture'); await snap('hot search');
      await search.fill(''); await grid.locator('[data-result-index="0"]').click(); await snap('open service');
    } else {
      await snap('local catalog');
      await click('toggle-demo'); await snap('demo catalog');
      await page.locator('.category-chips .chip').nth(1).click(); await snap('select category');
      await click('category:全部');
      await search.evaluate(input => {
        input.focus(); input.value = '图';
        input.dispatchEvent(new InputEvent('input', { data: '图', isComposing: true, bubbles: true }));
      }); await snap('composing');
      await search.evaluate(input => {
        input.value = '图书'; input.dispatchEvent(new CompositionEvent('compositionend', { data: '图书', bubbles: true }));
      }); await snap('composition end');
    }
    await search.fill('not-a-service-name-XYZ'); await snap('empty results');
    await search.fill(''); await snap('clear query');
    await click('go:schedule'); await click('go:services'); await snap('leave and return');
    assert.deepEqual(errors, []);
    return snapshots;
  } finally { await context.close(); }
}

(async () => {
  const dirs = process.argv.slice(2).map(value => path.resolve(value));
  assert.equal(dirs.length, 2, 'Pass the old and new dist directories.');
  await Promise.all(dirs.map(d => readFile(path.join(d, 'index.html'))));
  const browser = await chromium.launch({ headless: true,
    ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}) });
  try {
    for (const width of [390, 1280]) {
      for (const source of ['local', 'large']) {
        const baseline = await trace(browser, dirs[0], width, source);
        const current = await trace(browser, dirs[1], width, source);
        assert.deepEqual(current, baseline, 'Mismatch: ' + width + 'px / ' + source);
        console.log(width + 'px / ' + source + ': ' + current.length + ' matching DOM, pixel, focus, storage and IPC checkpoints.');
      }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
