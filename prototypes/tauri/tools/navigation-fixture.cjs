const assert = require('node:assert/strict');

// Drive the actual mobile navigation. All native commands use local fixture data;
// delaying their completion lets the test change pages without a timing race.
module.exports = async function navigationFixture(browser, base) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const external = [], errors = [];
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === new URL(base).origin) return route.continue();
    external.push(route.request().url()); return route.abort();
  });
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.addInitScript(() => {
      const local = { hasSession: true, profile: { uid: 'navigation-fixture', name: '测试用户' }, data: {} };
      const nav = window.__navFixture = { weeks: [], dashboards: 0 };
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = { invoke: async (command, args) => {
        if (command === 'load_local_state' || command === 'refresh_portal_session') return local;
        if (command === 'get_system_accent') return { accent: '' };
        if (command === 'portal_dashboard') {
          if (++nav.dashboards === 1) await new Promise(resolve => { nav.finishDashboard = resolve; });
          return { apps: [{ name: '后台更新的校园服务', category: '测试', url: 'https://example.invalid/navigation' }] };
        }
        if (command === 'portal_week') {
          nav.weeks.push(args.startIso);
          if (nav.holdNextWeek) {
            nav.holdNextWeek = false;
            await new Promise(resolve => { nav.finishWeek = resolve; });
          }
          return [{ date: args.startIso, slot: { name: '周课表夹具 ' + args.startIso, startMinutes: 480, endMinutes: 525, kind: 'course' } }];
        }
        throw new Error('Unexpected fixture command: ' + command);
      }};
    });
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!window.__navFixture.finishDashboard);
    const tab = name => page.locator('.mobile-nav-item[data-action="go:' + name + '"]');
    const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const counts = () => page.evaluate(() => ({ weeks: window.__navFixture.weeks.length, dashboards: window.__navFixture.dashboards }));
    await tab('schedule').click();
    await page.locator('.course-tile').filter({ hasText: '周课表夹具' }).waitFor();
    const nextWeek = days => page.locator('[data-schedule-date]').evaluate((input, days) => {
      const date = new Date(input.value + 'T12:00:00Z');
      date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10);
    }, days);
    const draft = page.locator('.planner-form [name="name"]');
    await draft.fill('未保存的日程');
    const form = await draft.elementHandle();
    const initialScroll = await page.evaluate(() => { window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }); return window.scrollY; });
    assert.ok(initialScroll > 0, 'the fixture really scrolls before the active-tab tap');
    const beforeRetap = await counts();
    await tab('schedule').click(); await settle();
    const result = {
      returnedToTop: await page.evaluate(() => window.scrollY === 0),
      retapWeekRequests: (await counts()).weeks - beforeRetap.weeks,
      retapKeptDraft: await form.evaluate(node => node.isConnected && node.value === '未保存的日程'),
    };

    // The initial Home summary is still pending. Changing to a different week
    // must not make its continuation fetch or redraw that future week.
    await page.locator('[data-schedule-date]').fill(await nextWeek(21)); await settle();
    await draft.fill('等待后台时写的日程'); const secondForm = await draft.elementHandle();
    const beforeResponse = await counts();
    await page.evaluate(() => window.__navFixture.finishDashboard()); await settle();
    result.backgroundWeekRequests = (await counts()).weeks - beforeResponse.weeks;
    result.backgroundKeptDraft = await secondForm.evaluate(node => node.isConnected && node.value === '等待后台时写的日程');

    // Explicitly changing week still fetches fresh data. While it is pending,
    // the directory can open and use the completed dashboard's updated catalogue.
    await page.evaluate(() => { window.__navFixture.holdNextWeek = true; });
    await page.locator('[data-schedule-date]').fill(await nextWeek(7));
    await page.waitForFunction(() => !!window.__navFixture.finishWeek);
    await tab('services').click();
    const search = page.locator('.directory-search input[data-search]');
    await search.fill('后台更新');
    await page.locator('.directory-grid [data-catalog-item]:visible').filter({ hasText: '后台更新的校园服务' }).waitFor();
    const searchNode = await search.elementHandle();
    await page.evaluate(() => window.__navFixture.finishWeek()); await settle();
    result.inactiveWeekKeptSearchFocus = await searchNode.evaluate(node => node === document.activeElement && node.value === '后台更新');

    const beforeHome = await counts();
    await tab('home').click(); await settle();
    const entered = await counts(); result.homeNavigationDashboardRequests = entered.dashboards - beforeHome.dashboards;
    result.homeNavigationWeekRequests = entered.weeks - beforeHome.weeks;
    await page.evaluate(() => {
      const nav = window.__navFixture;
      nav.remounts = 0;
      nav.observer = new MutationObserver(changes => {
        for (const change of changes) for (const node of change.removedNodes) {
          if (node.nodeType === 1 && node.classList.contains('main-column')) nav.remounts++;
        }
      });
      nav.observer.observe(document.querySelector('.app-shell'), { childList: true });
    });
    for (let i = 0; i < 3; i++) { await tab('home').click(); await settle(); }
    result.threeHomeRetapsRemounts = await page.evaluate(() => {
      window.__navFixture.observer.disconnect(); return window.__navFixture.remounts;
    });
    const after = await counts();
    result.threeHomeRetapsDashboardRequests = after.dashboards - entered.dashboards;
    result.threeHomeRetapsWeekRequests = after.weeks - entered.weeks;
    // A current page name alone isn't enough: returning Home starts a newer visit.
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!window.__navFixture.finishDashboard);
    await tab('schedule').click(); await tab('home').click(); await settle();
    const beforeObsoleteVisit = await counts();
    await page.evaluate(() => window.__navFixture.finishDashboard()); await settle();
    result.supersededHomeVisitWeekRequests = (await counts()).weeks - beforeObsoleteVisit.weeks;
    assert.deepEqual(external, []); assert.deepEqual(errors, []);
    return result;
  } finally { await page.close(); }
};
