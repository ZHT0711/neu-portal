const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const base = process.env.NEU_PREVIEW_URL || 'http://127.0.0.1:1422';
const count = Number(process.env.NEU_PERF_APPS || 10000);
const samples = Number(process.env.NEU_PERF_SAMPLES || 25);
const width = Number(process.env.NEU_PERF_WIDTH || 1280);
const height = Number(process.env.NEU_PERF_HEIGHT || 900);
const percentile = (values, p) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1];

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width, height } });
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.addInitScript(({ count, topicCount }) => {
      const apps = Array.from({ length: count }, (_, i) => ({
        name: `Synthetic app ${i}`,
        appId: '',
        url: `https://example.invalid/app/${i}`,
        mobileUrl: '',
        iconUrl: '',
        desc: `Synthetic description with item number ${i}`,
        category: `Category ${i % 12}`,
        visits: i,
      })).concat(Array.from({ length: Number(topicCount) }, (_, i) => ({
        name: `Synthetic service ${i}`, appId: '', url: `https://example.invalid/service/${i}`,
        mobileUrl: '', iconUrl: '', desc: '', category: `Synthetic topic ${Math.floor(i / 100)}`, visits: 0,
      })));
      const local = { hasSession: true, profile: { uid: 'perf-fixture', name: 'Performance fixture' }, data: {}, accessMode: 'auto', vpnOn: false };
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = { invoke: async command => {
        if (command === 'load_local_state' || command === 'refresh_portal_session') return local;
        if (command === 'portal_dashboard') return { apps };
        if (command === 'portal_week') return [];
        if (command === 'save_data') return local;
        if (command === 'set_access_mode') return local;
        throw new Error(`unexpected performance-fixture command: ${command}`);
      } };
    }, { count, topicCount: Number(process.env.NEU_PERF_TOPICS || 2000) });

    const mountStart = performance.now();
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.locator('[data-action="go:services"]:visible').first().click();
    const directoryReady = await page.waitForFunction(expected => Number(document.querySelector('.directory-grid')?.dataset.totalResults) >= expected, count, { timeout: 30000 }).then(() => true).catch(() => false);
    if (!directoryReady) {
      console.error(JSON.stringify({ url: page.url(), title: await page.title(), main: await page.locator('.main-content').innerText().catch(() => ''), grid: await page.locator('.directory-grid').count(), results: await page.locator('.directory-grid').getAttribute('data-total-results').catch(() => null), pageErrors }));
      throw new Error(`directory did not publish ${count}+ results`);
    }
    const catalogItems = await page.locator('[data-catalog-item]').count();
    const totalResults = Number(await page.locator('.directory-grid').getAttribute('data-total-results'));
    const mountMs = performance.now() - mountStart;
    const input = page.locator('input[data-search="true"]').first();
    const measure = query => input.evaluate((element, value) => {
      const start = performance.now();
      element.value = value;
      element.dispatchEvent(new InputEvent('input', { bubbles: true, data: value, inputType: 'insertText' }));
      return (performance.now() - start) * 1000;
    }, query);
    const measureFrame = query => input.evaluate((element, value) => new Promise(resolve => {
      const start = performance.now();
      element.value = value;
      element.dispatchEvent(new InputEvent('input', { bubbles: true, data: value, inputType: 'insertText' }));
      requestAnimationFrame(() => requestAnimationFrame(() => resolve((performance.now() - start) * 1000)));
    }), query);
    const coldUs = await measure('synthetic-no-match-cold');
    const coldFrameUs = await measureFrame('synthetic-no-match-frame-cold');
    const shortUs = await measure('qz');
    const shortResults = Number(await page.locator('.directory-grid').getAttribute('data-total-results'));
    assert.equal(shortResults, 0);
    const relevantUs = await measure('synthetic app 42');
    const relevantFrameUs = await measureFrame('synthetic app 42');
    const relevantResults = Number(await page.locator('.directory-grid').getAttribute('data-total-results'));
    assert.ok(relevantResults > 0 && relevantResults < 1000, `unexpected relevant match count: ${relevantResults}`);
    await measure('');
    // Re-entering the same filter after an empty result must remount its matching window.
    await page.locator('.directory-grid [data-catalog-item]').first().focus();
    await measure('synthetic app 42');
    assert.match(await page.locator('.directory-grid [data-catalog-item]').first().getAttribute('data-name'), /synthetic app 42/i, 'a filter change must not reuse an unrelated focused card at the same index');
    await measure('');
    await measure('unmatched-viewport-regression');
    await measure('');
    assert.equal(Number(await page.locator('.directory-grid').getAttribute('data-total-results')), totalResults);
    assert.ok(await page.locator('.directory-grid [data-catalog-item]').count() > 0, 'clearing an empty result restores cards even if their previous window key is identical');
    assert.equal(await page.locator('.directory-grid .catalog-empty').count(), 0);
    const first = page.locator('.directory-grid [data-catalog-item]').first();
    await first.focus();
    await page.keyboard.press('ArrowDown');
    const expectedColumns = width <= 560 ? 1 : width <= 1140 ? 2 : 3;
    assert.equal(Number(await page.evaluate(() => document.activeElement.dataset.resultIndex)), expectedColumns, 'vertical navigation should advance one row');
    const initialWindow = await page.locator('.directory-grid [data-catalog-item]').count();
    const beforeVirtualEdge = Number(await page.locator('.directory-grid [data-catalog-item]').nth(initialWindow - 1).getAttribute('data-result-index'));
    await page.locator('.directory-grid [data-catalog-item]').nth(initialWindow - 1).focus();
    await page.keyboard.press('Tab');
    assert.equal(Number(await page.evaluate(() => document.activeElement.dataset.resultIndex)), beforeVirtualEdge + 1, 'Tab must continue through off-DOM virtual items');
    await page.keyboard.press('Shift+Tab');
    assert.equal(Number(await page.evaluate(() => document.activeElement.dataset.resultIndex)), beforeVirtualEdge, 'Shift+Tab must return to preceding virtual item');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(60);
    assert.equal(Number(await page.evaluate(() => document.activeElement.dataset.resultIndex)), beforeVirtualEdge, 'scrolling must not discard keyboard focus');
    await page.keyboard.press('End');
    assert.equal(await page.evaluate(() => (document.activeElement).dataset.resultIndex), String(totalResults - 1));
    assert.ok(await page.locator('.directory-grid [data-catalog-item]:focus').count());
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(60);
    await page.locator('.directory-grid [data-catalog-item]').first().focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.evaluate(() => (document.activeElement).dataset.resultIndex), '1', 'single-column mobile arrows should move one result');
    const warmUs = [];
    const warmFrameUs = [];
    for (let i = 0; i < samples; i++) {
      warmUs.push(await measure(`synthetic-no-match-warm-${i}`));
      warmFrameUs.push(await measureFrame(`synthetic-no-match-frame-warm-${i}`));
    }
    assert.equal(await page.locator('[data-catalog-item]:visible').count(), 0);
    assert.deepEqual(pageErrors, []);
    console.log(JSON.stringify({
      benchmark: 'Tauri Chromium service directory; real DOM event path',
      browser: browser.version(),
      topics: Number(process.env.NEU_PERF_TOPICS || 2000),
      viewport: `${width}x${height}`,
      total_catalog_entries: totalResults,
      totalResults,
      renderedItems: catalogItems,
      mount_ms: Number(mountMs.toFixed(3)),
      search_cold_dispatch_us: Number(coldUs.toFixed(1)),
      search_cold_to_frame_us: Number(coldFrameUs.toFixed(1)),
      search_two_char_dispatch_us: Number(shortUs.toFixed(1)),
      search_relevant_dispatch_us: Number(relevantUs.toFixed(1)),
      search_relevant_to_frame_us: Number(relevantFrameUs.toFixed(1)),
      relevantResults,
      search_warm_dispatch_median_us: Number(percentile(warmUs, 0.5).toFixed(1)),
      search_warm_to_frame_median_us: Number(percentile(warmFrameUs, 0.5).toFixed(1)),
      search_warm_to_frame_p95_us: Number(percentile(warmFrameUs, 0.95).toFixed(1)),
      samples: warmUs.length,
      visibleAfterNoMatch: await page.locator('[data-catalog-item]:visible').count(),
      pageErrors,
    }));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
