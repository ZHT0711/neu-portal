const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const runtime = process.env.PORTAL_BROWSER ? { executablePath: process.env.PORTAL_BROWSER } : {};
  const browser = await chromium.launch({ ...runtime, headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await context.newPage();
  const errors = [];
  const external = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    const hostname = new URL(request.url()).hostname;
    if (!/^(127\.0\.0\.1|localhost)$/.test(hostname)) external.push(request.url());
  });
  const output = path.resolve(__dirname, '../outputs');
  fs.mkdirSync(output, { recursive: true });
  const base = process.env.NEU_PREVIEW_URL || 'http://127.0.0.1:1421';
  try {
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: '东大一号通', level: 1, exact: true }).waitFor();
    const count = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../src/services.json'), 'utf8')).length;
    const expectedDirectoryCount = count + 3;
    assert.equal(await page.locator('.catalog-results .service-card:visible').count(), expectedDirectoryCount);
    for (const localOnly of ['微软office办公', '福昕高级PDF', '宿舍服务']) await page.getByRole('button', { name: new RegExp(`打开${localOnly}`) }).first().waitFor();
    await page.screenshot({ path: path.join(output, 'home.png'), fullPage: true });

    const topSearch = page.locator('.topbar input[data-search="true"]');
    const retainedCatalogCard = await page.locator('.catalog-results [data-catalog-item]').first().elementHandle();
    const startScroll = await page.evaluate(() => window.scrollY);
    await topSearch.fill('教务');
    assert.ok(await page.locator('.catalog-results .service-card:visible').count() > 0);
    assert.match(await page.locator('.catalog-results').innerText(), /教务系统/);
    assert.equal(await retainedCatalogCard.evaluate(element => element.isConnected), true, 'search filters existing catalog cards without rebuilding the page');
    assert.ok(Math.abs(await page.evaluate(() => window.scrollY) - startScroll) < 2, 'search retains the current scroll position');
    assert.ok(await page.locator('.catalog-results .service-card:visible').count() > 0, 'search updates the home catalog results');
    await topSearch.fill('nothing-matches-20261203');
    await page.getByText('没有匹配结果', { exact: true }).first().waitFor();
    await topSearch.fill('');
    const composed = await topSearch.evaluate(element => {
      element.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      element.value = '教';
      element.dispatchEvent(new InputEvent('input', { bubbles: true, data: '教', isComposing: true }));
      const retained = element.isConnected;
      element.value = '教务';
      element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '教务' }));
      return retained;
    });
    assert.equal(composed, true);
    assert.equal(await topSearch.inputValue(), '教务');
    await page.keyboard.press('Control+k');
    assert.ok(await page.locator('input[data-search="true"]').first().evaluate(element => element === document.activeElement));
    await page.locator('[data-action="go:services"]').first().click();
    await page.getByRole('heading', { name: '校园服务', exact: true }).waitFor();
    assert.equal(await page.locator('.directory-search input[data-search]').count(), 1, 'directory uses one search field');
    assert.equal(await page.locator('.app-category:visible').count(), 1, 'the retained 教务 query shows only its matching category');
    assert.equal(await page.locator('.service-shortcut').count(), 2, 'services page exposes migrated learning and card shortcuts');
    await page.locator('.service-shortcut').filter({ hasText: '学习任务' }).click();
    await page.getByRole('heading', { name: '学习任务', exact: true }).waitFor();
    await page.locator('[data-action="go:services"]').first().click();
    await page.getByRole('heading', { name: '校园服务', exact: true }).waitFor();
    await page.locator('.service-shortcut').filter({ hasText: '校园卡' }).click();
    await page.getByRole('heading', { name: '校园卡', exact: true }).waitFor();
    await page.locator('[data-action="go:services"]').first().click();
    const serviceSearch = page.locator('input[data-search="true"]').last();
    await serviceSearch.fill('教务');
    assert.ok(await page.locator('.directory-grid .service-card').count() > 0);
    await page.locator('.category-chips .chip').filter({ hasText: '全部' }).first().click();
    await serviceSearch.fill('');
    assert.equal(await page.locator('.directory-grid .service-card:visible').count(), expectedDirectoryCount);
    const detailToggle = page.getByLabel('显示详情', { exact: true });
    await detailToggle.check();
    assert.ok(await page.locator('.category-apps .service-details small:visible').count() >= expectedDirectoryCount);
    await detailToggle.uncheck();
    assert.equal(await page.locator('.category-apps .service-details small:visible').count(), 0);
    await page.screenshot({ path: path.join(output, 'services.png'), fullPage: true });
    const { savedServiceScroll, directoryWrites } = await page.evaluate(async () => {
      const grid = document.querySelector('.directory-grid');
      let writes = 0;
      const observer = new MutationObserver(records => { writes += records.length; });
      observer.observe(grid, { subtree: true, attributes: true, childList: true });
      window.scrollTo({ top: 400, behavior: 'instant' });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      observer.disconnect();
      return { savedServiceScroll: window.scrollY, directoryWrites: writes };
    });
    assert.equal(directoryWrites, 0, 'scrolling the ordinary directory leaves cards and metadata untouched');
    assert.ok(savedServiceScroll > 200, 'directory fixture has enough rows to scroll');
    await page.locator('[data-action="go:schedule"]').first().click();
    await page.getByRole('heading', { name: '课程日历', exact: true }).waitFor();
    assert.ok(await page.evaluate(() => window.scrollY) < 2, 'a newly visited tab starts at its own top');
    await page.locator('[data-action="go:services"]').first().click();
    assert.ok(Math.abs(await page.evaluate(() => window.scrollY) - savedServiceScroll) < 2, 'returning to a tab restores its saved scroll position');
    await page.locator('input[data-search="true"]').last().fill('图书馆');
    await page.locator('[data-action="go:schedule"]').first().click();
    await page.getByRole('heading', { name: '课程日历', exact: true }).waitFor();
    await page.locator('[data-action="go:services"]').first().click();
    await page.getByRole('heading', { name: '校园服务', exact: true }).waitFor();
    assert.equal(await page.locator('input[data-search="true"]').last().inputValue(), '图书馆', 'service query survives navigation to another page and back');
    await page.locator('input[data-search="true"]').last().fill('');
    await page.locator('[data-action="go:schedule"]').first().click();
    assert.equal(await page.locator('form[data-form="planner"]').count(), 1, 'an anonymous user can add the first local event without a campus session');
    await page.getByLabel('跳转到日期', { exact: true }).fill('2027-01-05');
    await page.locator('.calendar-day.selected[data-date="2027-01-05"]').waitFor();
    assert.equal(await page.locator('.page-actions h2').innerText(), '第 19 周');
    const anonymousPlanner = page.locator('form[data-form="planner"]');
    await anonymousPlanner.locator('[name="name"]').fill('离线跨周日程');
    await anonymousPlanner.locator('[name="dateIso"]').fill('2027-01-12');
    await anonymousPlanner.getByRole('button', { name: '添加日程', exact: true }).click();
    await page.locator('.notice').filter({ hasText: '本地日程已添加。' }).waitFor();
    assert.equal(await page.locator('.page-actions h2').innerText(), '第 20 周', 'adding an event in another week aligns the visible week');
    await page.locator('.calendar-day.selected[data-date="2027-01-12"]').waitFor();
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('[data-action="go:schedule"]').first().click();
    await page.getByLabel('跳转到日期', { exact: true }).fill('2027-01-12');
    await page.getByRole('button', { name: '删除', exact: true }).click();
    await page.locator('.notice').filter({ hasText: '本地日程已删除。' }).waitFor();
    assert.equal(await page.locator('form[data-form="planner"]').count(), 1, 'deleting the last local event keeps the planner available');
    for (const [start, end] of [['08:30', '09:15'], ['09:25', '10:10']]) {
      await anonymousPlanner.locator('[name="name"]').fill('同名本机考试');
      await anonymousPlanner.locator('[name="start"]').fill(start); await anonymousPlanner.locator('[name="end"]').fill(end);
      await anonymousPlanner.getByLabel('日程类型', { exact: true }).selectOption('exam');
      await anonymousPlanner.getByRole('button', { name: '添加日程', exact: true }).click();
      await page.locator('.notice').filter({ hasText: '本地日程已添加。' }).waitFor();
    }
    assert.equal(await page.locator('[data-action="delete-event"]').count(), 2, 'adjacent same-name local exams each retain a delete action');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('neu-workstation-events')).map(event => event.kind)), ['exam', 'exam']);
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('[data-action="go:schedule"]').first().click();
    await page.getByLabel('跳转到日期', { exact: true }).fill('2027-01-12');
    assert.equal(await page.locator('[data-action="delete-event"]').count(), 2, 'exam identity and kind survive reload');
    for (let remaining = 1; remaining >= 0; remaining--) {
      await page.locator('[data-action="delete-event"]').first().click();
      await page.waitForFunction(count => JSON.parse(localStorage.getItem('neu-workstation-events')).length === count, remaining);
      assert.equal(await page.locator('[data-action="delete-event"]').count(), remaining);
    }
    await page.locator('[data-action="go:services"]').first().click();


    await page.locator('[data-action="toggle-demo"]').click();
    await page.locator('.notice').filter({ hasText: '离线示例已开启：数据来自随包演示快照，不是账号实时信息。' }).waitFor();
    assert.equal(await page.locator('.directory-grid .service-card:visible').count(), expectedDirectoryCount + 1);
    await page.getByRole('button', { name: /打开数字党校/ }).waitFor();
    await page.locator('[data-action="go:home"]').first().click();
    await page.getByRole('heading', { name: '东大一号通', level: 1, exact: true }).waitFor();
    assert.equal(await page.locator('.data-card').count(), 4, 'demo snapshot renders the four migrated campus data cards');
    await page.locator('[data-action="go:services"]').first().click();
    await page.getByRole('heading', { name: '校园服务', exact: true }).waitFor();
    const hotTerm = await page.locator('.hot-searches .chip').first().innerText();
    await page.locator('.hot-searches .chip').first().click();
    assert.equal(await page.locator('input[data-search="true"]').first().inputValue(), hotTerm);
    assert.equal(await page.locator('.hot-searches:visible').count(), 0, 'hot searches hide while querying');
    await page.locator('[data-action="go:schedule"]').first().click();
    await page.locator('[data-action="go:services"]').first().click();
    await page.locator('input[data-search="true"]').first().fill('');
    await page.locator('.hot-searches:visible .chip').first().waitFor();
    await page.locator('input[data-search="true"]').first().fill('no-local-match-20261203');
    await page.getByText('没有匹配结果', { exact: true }).waitFor();
    assert.equal(await page.locator('[data-catalog-item]:visible').count(), 0, 'no unrelated result survives an empty search');
    assert.equal(await page.locator('.service-shortcuts [data-action]:visible').count(), 4, 'static shortcuts stay usable outside filtered results');
    await page.getByRole('button', { name: /在学校智慧搜索中查询/ }).click();
    await page.locator('.notice').filter({ hasText: '浏览器预览不会导航到校园服务' }).waitFor();
    await page.locator('input[data-search="true"]').first().fill('');
    await page.locator('[data-action="go:schedule"]').first().click();
    await page.getByRole('heading', { name: '课程日历', exact: true }).waitFor();
    const planner = page.locator('form[data-form="planner"]');
    await planner.locator('input[name="name"]').fill('测试本地提醒');
    await planner.locator('input[name="dateIso"]').fill('2026-10-27');
    await planner.locator('input[name="start"]').fill('10:00');
    await planner.locator('input[name="end"]').fill('11:00');
    await planner.locator('input[name="room"]').fill('图书馆');
    await planner.getByRole('button', { name: '添加日程', exact: true }).click();
    await page.locator('.notice').filter({ hasText: '本地日程已添加。' }).waitFor();
    assert.equal(await page.locator('[data-action="delete-event"]').count(), 1);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('neu-workstation-events') || '[]').map(item => item.name)), ['测试本地提醒']);
    await page.locator('[data-action="delete-event"]').click();
    await page.locator('.notice').filter({ hasText: '本地日程已删除。' }).waitFor();
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('neu-workstation-events') || '[]')), []);
    for (const width of [1280, 1024, 850, 700, 390]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `planner page fits ${width}px viewport`);
      assert.ok(await planner.evaluate(element => element.scrollWidth <= element.clientWidth + 1), `planner controls fit their form at ${width}px`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'planner fits narrow mobile viewport');
    const plannerBox = await planner.boundingBox();
    assert.ok(plannerBox && plannerBox.x + plannerBox.width <= 390, 'planner form stays inside viewport');
    await page.setViewportSize({ width: 1280, height: 860 });

    await page.locator('[data-action="go:grades"]').first().click();
    await page.getByRole('heading', { name: '成绩记录', exact: true }).waitFor();
    assert.match(await page.locator('.main-content').innerText(), /示例|成绩记录|课程名称/);
    await page.locator('[data-action="go:card"]').first().click();
    await page.getByRole('heading', { name: '校园卡', exact: true }).waitFor();
    assert.match(await page.locator('.main-content').innerText(), /示例|校园卡/);
    await page.locator('[data-action="go:learning"]').first().click();
    await page.getByRole('heading', { name: '学习任务', exact: true }).waitFor();
    assert.match(await page.locator('.main-content').innerText(), /示例|学习任务/);
    await page.locator('[data-action="go:settings"]').first().click();
    await page.getByRole('heading', { name: '账户与设置', exact: true }).waitFor();
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.locator('select[data-setting="theme"]').selectOption('system');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark', 'system theme follows the OS preference');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    await page.locator('select[data-setting="accent"]').selectOption('rose');
    assert.equal(await page.locator('html').getAttribute('data-accent'), 'rose');
    await page.locator('select[data-setting="interface"]').selectOption('ios');
    assert.equal(await page.locator('html').getAttribute('data-interface'), 'ios');
    await page.locator('input[data-setting="reducedMotion"]').check();
    assert.ok(Number.parseFloat(await page.locator('button.primary').first().evaluate(element => getComputedStyle(element).transitionDuration)) < 0.001);
    await page.locator('input[data-setting="largeText"]').check();
    assert.equal(await page.locator('html').getAttribute('data-text-scale'), 'large');
    await page.getByRole('button', { name: '保存本机偏好', exact: true }).click();
    await page.locator('.notice').filter({ hasText: '本机偏好已保存。' }).waitFor();
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('neu-workstation-preferences') || '{}')), { theme: 'system', accent: 'rose', reducedMotion: true, largeText: true, interfaceStyle: 'ios' });

    const mobileContext = await browser.newContext({ viewport: { width: 1000, height: 820 }, userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36' });
    await mobileContext.addInitScript(() => {
      window.isTauri = true;
      window.__accentCalls = 0;
      window.__TAURI_INTERNALS__ = { invoke: async command => {
        if (command === 'load_local_state') return { hasSession: false, profile: null, data: {}, accessMode: 'auto', vpnOn: false };
        if (command === 'get_system_accent') { window.__accentCalls++; return { accent: '#123456' }; }
        throw new Error(`unexpected accent fixture command: ${command}`);
      } };
    });
    const mobilePage = await mobileContext.newPage();
    await mobilePage.goto(base, { waitUntil: 'networkidle' });
    await mobilePage.locator('[data-action="go:settings"]').first().click();
    await mobilePage.locator('select[data-setting="accent"]').selectOption('system');
    await mobilePage.waitForFunction(() => window.__accentCalls === 1 && document.documentElement.style.getPropertyValue('--accent') === '#123456');
    await mobilePage.close(); await mobileContext.close();

    const nativeContext = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    await nativeContext.addInitScript(() => {
      const accountA = { hasSession: true, profile: { uid: 'fixture-user-a', sid: 'A-001', name: '测试用户甲' }, data: { portalCache: { profile: { uid: 'fixture-user-a', sid: 'A-001', name: '测试用户甲' } } }, accessMode: 'auto', vpnOn: false };
      const accountB = { hasSession: true, profile: { uid: 'fixture-user-b', sid: 'B-002', name: '测试用户乙' }, accessMode: 'auto', vpnOn: false };
      const signedOut = { hasSession: false, profile: null, data: {}, accessMode: 'auto', vpnOn: false };
      let activeLocal = accountA;
      window.__portalWeekCalls = 0;
      window.__portalWeekStarts = [];
      const today = new Date();
      const dateText = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      window.__todayIso = dateText(today); today.setDate(today.getDate() - today.getDay()); window.__todayStart = dateText(today);
      const mooc = { accountKey: 'mooc-fixture', courses: [{ id: 'NEU-1', termId: '1', title: '算法课程', url: 'https://www.icourse163.org/learn/NEU-1?tid=1' }], assignments: [
        { id: 'm1', courseKey: 'NEU-1.1', courseTitle: '算法课程', title: 'Alpha homework', kind: '作业', url: 'https://www.icourse163.org/learn/NEU-1?tid=1', deadline: '2099-01-01T00:00:00Z', completed: false },
        { id: 'm2', courseKey: 'NEU-1.1', courseTitle: '算法课程', title: 'Beta quiz', kind: '测验', url: 'https://www.icourse163.org/learn/NEU-1?tid=1', deadline: null, completed: true },
        { id: 'm3', courseKey: 'NEU-1.1', courseTitle: '算法课程', title: 'Gamma overdue', kind: '作业', url: 'https://www.icourse163.org/learn/NEU-1?tid=1', deadline: '2020-01-01T00:00:00Z', completed: false },
      ], refreshedCourseKeys: ['NEU-1.1'], warnings: [] };
      const staleMooc = { ...mooc, assignments: mooc.assignments.map(task => ({ ...task, title: `stale ${task.title}` })) };
      const chaoxing = { accountKey: 'chaoxing-fixture', courses: [{ id: '10', termId: '20', title: '数据结构', url: 'https://mooc1.chaoxing.com/course/10' }], assignments: [
        { id: 'x1', courseKey: '10.20', courseTitle: '数据结构', title: 'CX pending task', kind: '任务点', url: 'https://mooc1.chaoxing.com/course/10', deadline: '2099-01-01T00:00:00Z', completed: false },
      ], refreshedCourseKeys: ['10.20'], warnings: [] };
      const cg = { assignments: [
        { id: 'c1', title: 'CG Pending Alpha', loaded: false, expectedProblemCount: 1, problems: [{ id: 'p1', title: '题目一', url: 'http://neucsecg.neu.edu.cn/assignment/one.jsp', statusText: '未提交' }] },
        { id: 'c2', title: 'CG done Beta', loaded: true, expectedProblemCount: 1, problems: [{ id: 'p2', title: '题目二', url: 'http://neucsecg.neu.edu.cn/assignment/two.jsp', statusText: '共有测试数据：1 测试数据1 完全正确' }] },
      ], warnings: [] };
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = { invoke: async (command, args = {}) => {
        if (command === 'load_local_state' || command === 'refresh_portal_session') return activeLocal;
        if (command === 'clear_local_session') { activeLocal = signedOut; return signedOut; }
        if (command === 'capture_login_state') return activeLocal;
        if (command === 'authenticate_password') {
          if (window.__challengeNextPassword) {
            window.__challengeNextPassword = false;
            activeLocal = signedOut;
            return { result: { requiresSecondAuth: true }, state: signedOut };
          }
          activeLocal = accountB; return { result: 'ok', state: accountB };
        }
        if (command === 'second_auth_captcha') return 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
        if (command === 'request_second_auth_sms') { window.__smsRequested = args.code; return; }
        if (command === 'submit_second_auth_sms') { activeLocal = accountB; return { result: 'ok', state: accountB }; }
        if (command === 'portal_dashboard') {
          if (window.__delayNextDashboard) { window.__delayNextDashboard = false; window.__dashboardPending = true; return new Promise(resolve => { window.__resolveDashboard = () => resolve({ profile: accountA.profile }); }); }
          return activeLocal.profile ? { profile: activeLocal.profile } : {};
        }
        if (command === 'portal_week') {
          window.__portalWeekCalls++; window.__portalWeekStarts.push(args.startIso);
          const currentWeek = args.startIso === window.__todayStart;
          const rows = currentWeek
            ? [
                { date: window.__todayIso, slot: { name: '今日课程夹具', startMinutes: 510, endMinutes: 555, room: 'A101', kind: 'course' } },
                { date: window.__todayIso, slot: { name: '今日课程夹具', startMinutes: 510, endMinutes: 555, room: 'B202', kind: 'course' } },
                { date: window.__todayIso, slot: { name: '跨双节课程夹具', startMinutes: 630, endMinutes: 730, kind: 'course' } },
              ]
            : [{ date: args.startIso, slot: { name: `课表 ${args.startIso}`, startMinutes: 480, endMinutes: 540, kind: 'course' } }];
          if (window.__delayNextWeek) { window.__delayNextWeek = false; window.__weekPending = true; return new Promise(resolve => { window.__resolveWeek = () => resolve(rows); }); }
          return rows;
        }
        if (command === 'portal_grades') {
          if (window.__failGrades) throw new Error('成绩网络夹具失败');
          const report = { semesters: [
            { name: '本学期', termCode: 'current', current: true, courses: [{ name: '数学夹具', credit: 3, category: '必修', score: 0, scoreRaw: '' }] },
            ...(!window.__partialGrades ? [{ name: '旧学期', termCode: 'old', current: false, courses: [{ name: '历史成绩夹具', credit: 2, category: '选修', score: null, scoreRaw: '优秀' }] }] : []),
          ], failedTerms: window.__partialGrades ? ['old'] : [] };
          if (window.__delayGrades) { window.__delayGrades = false; window.__gradesPending = true; return new Promise(resolve => { window.__resolveGrades = () => resolve({ ...report, semesters: [{ ...report.semesters[0], courses: [{ name: '迟到成绩夹具', credit: 1, category: '', score: 60 }] }] }); }); }
          return report;
        }
        if (command === 'open_service') { window.__lastOpenedService = args; return `${args.name}-window`; }
        if (command === 'collect_browser_data') {
          if (args.target === 'grades') return { semesters: [
            { code: 'current', name: '本学期', current: true, response: { success: true, data: [{ courseName: '网页成绩夹具', credit: 3, courseType: '必修', score: 95 }] } },
            { code: 'old', response: { code: 401 } },
          ] };
          if (args.target === 'card') {
            if (window.__failCard) throw new Error('卡务网络夹具失败');
            window.__cardCalls = (window.__cardCalls || 0) + 1;
            return { balance: { balance: 123.45, subsidy: 0, status: '正常' }, month: args.args.month, bills: window.__emptyCard ? [] : [{ timeText: '2026-12-01 12:30', subject: '食堂夹具', amount: -10.5, fee: 0.2, balanceAfter: 123.45, station: '食堂一号终端夹具' }], truncated: !window.__emptyCard, warnings: ['余额更新成功，流水已达页数上限夹具'] };
          }
          if (window.__delayNextCollect) { window.__delayNextCollect = false; window.__collectPending = true; return new Promise(resolve => { window.__resolveCollect = () => resolve(staleMooc); }); }
          return args.target === 'mooc' ? mooc : args.target === 'chaoxing' ? chaoxing : cg;
        }
        if (command === 'save_data') return activeLocal;
        throw new Error(`unexpected mocked command: ${command}`);
      } };
    });
    const nativePage = await nativeContext.newPage();
    await nativePage.goto(base, { waitUntil: 'networkidle' });
    await nativePage.waitForFunction(() => window.__portalWeekCalls >= 1);
    const weekCallsBeforeNavigation = await nativePage.evaluate(() => window.__portalWeekCalls);
    await nativePage.locator('[data-action="go:schedule"]').first().click();
    await nativePage.getByRole('heading', { name: '课程日历', exact: true }).waitFor();
    await nativePage.waitForFunction(before => window.__portalWeekCalls === before + 1, weekCallsBeforeNavigation);
    await nativePage.waitForTimeout(40);
    assert.equal(await nativePage.evaluate(() => window.__portalWeekCalls), weekCallsBeforeNavigation + 1, 'one schedule navigation issues exactly one week request');
    await nativePage.getByRole('button', { name: '切换到节次网格', exact: true }).click();
    await nativePage.locator('.schedule-grid').waitFor();
    assert.deepEqual(await nativePage.locator('.schedule-day-header').evaluateAll(headers => headers.map(header => Number(header.dataset.weekday))), [1, 2, 3, 4, 5, 6, 7], 'period view orders weekdays Monday through Sunday');
    assert.equal(await nativePage.locator('.schedule-period-row').count(), 5, 'period view renders all five paired class sections');
    const duplicateCourses = nativePage.locator('.schedule-period-event').filter({ hasText: '今日课程夹具' });
    await duplicateCourses.first().waitFor();
    assert.equal(await duplicateCourses.count(), 2, 'both same-time courses remain visible');
    assert.equal(await duplicateCourses.first().evaluate(element => element.style.gridRow), '1 / 2', 'early event maps to the first paired class periods');
    const duplicateBoxes = await duplicateCourses.evaluateAll(elements => elements.map(element => { const rect = element.getBoundingClientRect(), parent = element.parentElement.getBoundingClientRect(); return { left: rect.left, right: rect.right, parentLeft: parent.left, parentRight: parent.right }; }));
    assert.ok(duplicateBoxes[0].right <= duplicateBoxes[1].left, 'same-period courses use separate non-overlapping lanes');
    assert.ok(duplicateBoxes.every(box => box.left >= box.parentLeft && box.right <= box.parentRight), 'course lanes stay within their day column');
    for (const width of [1280, 1024, 850, 700, 390]) {
      await nativePage.setViewportSize({ width, height: 860 });
      assert.ok(await nativePage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `period grid stays within page at ${width}px`);
      assert.ok(await duplicateCourses.evaluateAll(elements => elements.every(element => { const rect = element.getBoundingClientRect(), parent = element.parentElement.getBoundingClientRect(); return rect.width > 0 && rect.left >= parent.left && rect.right <= parent.right; })), `same-time courses fit their day at ${width}px`);
    }
    await nativePage.screenshot({ path: path.join(output, 'schedule-conflicts-390.png'), fullPage: true });
    await nativePage.setViewportSize({ width: 1280, height: 860 });
    assert.equal(await nativePage.locator('.schedule-period-event').filter({ hasText: '跨双节课程夹具' }).evaluate(element => (element).style.gridRow), '2 / 3', '10:30–12:10 course spans paired periods three and four');
    await nativePage.locator('.schedule-period-event[aria-label*="B202"]').click();
    await nativePage.locator('.schedule-event-detail').filter({ hasText: '今日课程夹具' }).waitFor();
    assert.equal(await nativePage.locator('.schedule-event-meta dd').nth(1).textContent(), 'B202', 'period view opens the exact duplicate same-time course');
    assert.equal(await nativePage.locator('.schedule-event-meta dd').first().textContent(), '08:30—09:15', 'event detail shows period time');
    const markerExpected = await nativePage.evaluate(() => { const now = new Date(), minutes = now.getHours() * 60 + now.getMinutes(); return minutes >= 510 && minutes <= 1250; });
    assert.equal(await nativePage.locator('.schedule-now-line').count(), markerExpected ? 1 : 0, 'current-time marker is shown only within the academic day');
    await nativePage.getByRole('button', { name: '切换到按日浏览', exact: true }).click();
    await nativePage.locator('.calendar-day.selected').waitFor();
    await nativePage.locator('.course-tile').filter({ hasText: '今日课程夹具' }).nth(1).click();
    await nativePage.locator('.schedule-event-detail').filter({ hasText: '今日课程夹具' }).waitFor();
    assert.equal(await nativePage.locator('.schedule-event-meta dd').nth(1).textContent(), 'B202', 'day view opens the exact duplicate same-time course');
    const firstDayCourse = nativePage.getByRole('button', { name: /今日课程夹具.*A101/ });
    await firstDayCourse.focus(); await firstDayCourse.press('Enter');
    assert.equal(await nativePage.locator('.schedule-event-meta dd').nth(1).textContent(), 'A101', 'Enter opens the focused exact course');
    assert.equal(await firstDayCourse.evaluate(element => element === document.activeElement), true, 'course selection retains keyboard focus after rendering');
    const secondDayCourse = nativePage.getByRole('button', { name: /今日课程夹具.*B202/ });
    await secondDayCourse.focus(); await secondDayCourse.press('Space');
    assert.equal(await nativePage.locator('.schedule-event-meta dd').nth(1).textContent(), 'B202', 'Space opens the focused exact course');
    await nativePage.screenshot({ path: path.join(output, 'schedule-details-1280.png'), fullPage: true });
    assert.equal(await nativePage.locator('button button').count(), 0, 'calendar does not nest interactive buttons');
    await nativePage.getByRole('button', { name: '在门户日程中添加（含提醒/重复）', exact: true }).click();
    await nativePage.locator('.notice').filter({ hasText: '已在服务窗口打开：门户日程（官方）' }).waitFor();
    assert.deepEqual(await nativePage.evaluate(() => window.__lastOpenedService), { name: '门户日程（官方）', url: 'https://personal.neu.edu.cn/portal/pages/schedulesite/site/home?from=neu' });
    await nativePage.getByLabel('跳转到日期', { exact: true }).fill('2027-01-05');
    await nativePage.getByText('课表 2027-01-03', { exact: true }).waitFor();
    assert.equal(await nativePage.evaluate(() => window.__portalWeekCalls), weekCallsBeforeNavigation + 2, 'date jump issues exactly one request for the selected week');
    assert.equal(await nativePage.evaluate(() => window.__portalWeekStarts.at(-1)), '2027-01-03');
    const draft = nativePage.locator('form[data-form="planner"]');
    const draftNode = await draft.elementHandle();
    await draft.locator('[name="name"]').fill('尚未保存的本机日程');
    await nativePage.locator('.day-head[data-date="2027-01-06"]').click();
    assert.equal(await draft.locator('[name="dateIso"]').inputValue(), '2027-01-06', 'untouched draft date follows the selected day');
    await draft.locator('[name="dateIso"]').fill('2027-01-16');
    await nativePage.getByLabel('跳转到日期', { exact: true }).fill('2027-01-07');
    assert.equal(await nativePage.evaluate(() => window.__portalWeekCalls), weekCallsBeforeNavigation + 2, 'another date in the mounted week needs no additional native request');
    assert.ok(await draftNode.evaluate(node => node.isConnected), 'same-week day and date-picker changes retain the planner');
    assert.equal(await draft.locator('[name="name"]').inputValue(), '尚未保存的本机日程');
    assert.equal(await draft.locator('[name="dateIso"]').inputValue(), '2027-01-16', 'preserve a manually chosen planner date');
    await nativePage.locator('.day-head[data-date="2027-01-07"][aria-pressed="true"]').waitFor();
    await nativePage.evaluate(() => { window.__delayNextWeek = true; });
    await nativePage.getByLabel('跳转到日期', { exact: true }).fill('2027-02-01');
    await nativePage.waitForFunction(() => window.__weekPending);
    const pendingWeekCalls = await nativePage.evaluate(() => window.__portalWeekCalls);
    await nativePage.getByLabel('跳转到日期', { exact: true }).fill('2027-02-02');
    assert.equal(await nativePage.evaluate(() => window.__portalWeekCalls), pendingWeekCalls, 'keep the outstanding week request when only the selected day changes');
    assert.equal(await nativePage.getByText('课表 2027-01-03', { exact: true }).count(), 0, 'changing weeks clears unrelated previous-week rows while loading');
    await nativePage.getByLabel('跳转到日期', { exact: true }).fill('2027-02-08');
    await nativePage.getByText('课表 2027-02-07', { exact: true }).waitFor();
    await nativePage.evaluate(() => window.__resolveWeek());
    await nativePage.waitForTimeout(40);
    await nativePage.getByText('课表 2027-02-07', { exact: true }).waitFor();
    assert.equal(await nativePage.getByText('课表 2027-01-31', { exact: true }).count(), 0, 'a late prior-week response cannot replace the current week');
    await nativePage.locator('.calendar-day.selected[data-date="2027-02-08"]').waitFor();
    const todayStart = await nativePage.evaluate(() => {
      const date = new Date(); date.setDate(date.getDate() - date.getDay());
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    });
    const weekCallsBeforeHome = await nativePage.evaluate(() => window.__portalWeekCalls);
    await nativePage.locator('[data-action="go:home"]').first().click();
    await nativePage.waitForFunction(before => window.__portalWeekCalls === before + 1, weekCallsBeforeHome);
    assert.equal(await nativePage.evaluate(() => window.__portalWeekStarts.at(-1)), todayStart, 'home requests the real current week after browsing a future schedule week');
    await nativePage.locator('.timeline-panel').getByText('今日课程夹具', { exact: true }).first().waitFor();
    assert.equal(await nativePage.locator('.timeline-panel').getByText('课表 2027-02-07', { exact: true }).count(), 0, 'future selected-week entries are never labelled as today');
    await nativePage.locator('[data-action="go:schedule"]').first().click();
    await nativePage.locator('.calendar-day.selected[data-date="2027-02-08"]').waitFor();
    await nativePage.locator('[data-action="go:grades"]').first().click();
    await nativePage.getByText('历史成绩夹具', { exact: true }).waitFor();
    assert.equal(await nativePage.getByText('优秀', { exact: true }).count(), 1);
    assert.equal(await nativePage.locator('.grade-row .score').first().textContent(), '0', 'numeric zero remains a real score');
    await nativePage.evaluate(() => { window.__partialGrades = true; });
    await nativePage.locator('[data-action="load-grades"]').click();
    await nativePage.getByText('以下学期本次未读取，已有成绩保留：旧学期', { exact: true }).waitFor();
    await nativePage.getByText('历史成绩夹具', { exact: true }).waitFor();
    await nativePage.evaluate(() => { window.__failGrades = true; });
    await nativePage.locator('[data-action="load-grades"]').click();
    await nativePage.getByText('成绩读取失败：成绩网络夹具失败', { exact: true }).waitFor();
    await nativePage.getByText('历史成绩夹具', { exact: true }).waitFor();
    await nativePage.locator('[data-action="grades-open"]').click();
    assert.deepEqual(await nativePage.evaluate(() => window.__lastOpenedService), { name: '教务成绩', url: 'https://jwxt.neu.edu.cn/jwapp/sys/homeapp/' });
    await nativePage.evaluate(() => { window.__failGrades = false; window.__delayGrades = true; });
    await nativePage.locator('[data-action="load-grades"]').click();
    await nativePage.waitForFunction(() => window.__gradesPending);
    await nativePage.locator('[data-action="grades-browser-sync"]').click();
    await nativePage.getByText('网页成绩夹具', { exact: true }).waitFor();
    await nativePage.evaluate(() => window.__resolveGrades());
    await nativePage.waitForTimeout(40);
    assert.equal(await nativePage.getByText('迟到成绩夹具', { exact: true }).count(), 0, 'browser sync supersedes earlier HTTP results');
    await nativePage.getByText('历史成绩夹具', { exact: true }).waitFor();
    await nativePage.locator('[data-action="go:card"]').first().click();
    await nativePage.getByRole('button', { name: '下个月', exact: true }).waitFor();
    assert.ok(await nativePage.getByRole('button', { name: '下个月', exact: true }).isDisabled());
    await nativePage.getByRole('button', { name: '上个月', exact: true }).click();
    assert.equal(await nativePage.evaluate(() => window.__cardCalls || 0), 0, 'month selection does not silently collect');
    await nativePage.locator('[data-action="card-sync"]').click();
    await nativePage.getByText('食堂夹具', { exact: true }).waitFor();
    await nativePage.getByText('补助余额 ¥ 0.00', { exact: true }).waitFor();
    assert.match(await nativePage.locator('.bills-panel').innerText(), /手续费 ¥0.20/);
    assert.match(await nativePage.locator('.bills-panel').innerText(), /余额 ¥123.45/);
    assert.match(await nativePage.locator('.bills-panel').innerText(), /食堂一号终端夹具/);
    assert.match(await nativePage.locator('.bills-panel').innerText(), /前 10 页/);
    assert.ok(await nativePage.getByText('余额更新成功，流水已达页数上限夹具', { exact: true }).count() >= 1);
    await nativePage.evaluate(() => { window.__failCard = true; });
    await nativePage.locator('[data-action="card-sync"]').click();
    await nativePage.getByText('校园卡读取失败：卡务网络夹具失败', { exact: true }).waitFor();
    await nativePage.getByText('食堂夹具', { exact: true }).waitFor();
    await nativePage.getByRole('button', { name: '上个月', exact: true }).click();
    await nativePage.getByText('尚无此月流水', { exact: true }).waitFor();
    await nativePage.evaluate(() => { window.__failCard = false; window.__emptyCard = true; });
    await nativePage.locator('[data-action="card-sync"]').click();
    await nativePage.getByText('该月没有流水记录', { exact: true }).waitFor();
    await nativePage.getByRole('button', { name: '下个月', exact: true }).click();
    await nativePage.getByText('食堂夹具', { exact: true }).waitFor();
    await nativePage.setViewportSize({ width: 390, height: 860 });
    assert.ok(await nativePage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'card transaction metadata fits a narrow viewport');
    await nativePage.setViewportSize({ width: 1280, height: 860 });
    await nativePage.locator('[data-action="go:learning"]').first().click();
    await nativePage.locator('[data-action="learning-open:mooc"]').click();
    await nativePage.locator('[data-action="learning-sync:mooc"]').click();
    await nativePage.getByText('Alpha homework', { exact: true }).waitFor();
    assert.equal(await nativePage.locator('[data-learning-task]:visible').count(), 2, 'pending includes uncompleted overdue work');
    await nativePage.locator('[data-action^="learning-course:"]').click();
    await nativePage.locator('.notice').filter({ hasText: '已在服务窗口打开：课程' }).waitFor();
    const learningInput = nativePage.locator('input[data-learning-search="true"]');
    const retainedTask = await nativePage.locator('[data-learning-task]').first().elementHandle();
    await learningInput.fill('Alpha');
    assert.equal(await nativePage.locator('[data-learning-task]:visible').count(), 1, 'learning search filters existing task rows immediately');
    assert.equal(await retainedTask.evaluate(element => element.isConnected), true, 'learning search keeps existing task DOM connected');
    assert.ok(await learningInput.evaluate(element => element === document.activeElement), 'learning search retains input focus');
    await learningInput.fill('no-learning-match');
    assert.equal(await nativePage.locator('[data-learning-task]:visible').count(), 0);
    await nativePage.getByText('当前筛选下没有任务', { exact: true }).waitFor();
    await learningInput.fill('');
    await nativePage.locator('[data-action="learning-filter:completed"]').click();
    assert.equal(await nativePage.locator('[data-learning-task]:visible').count(), 1);
    assert.match(await nativePage.locator('[data-learning-task]:visible').innerText(), /Beta quiz/);
    await nativePage.locator('[data-action="learning-filter:overdue"]').click();
    assert.equal(await nativePage.locator('[data-learning-task]:visible').count(), 1);
    assert.match(await nativePage.locator('[data-learning-task]:visible').innerText(), /Gamma overdue/);
    await nativePage.locator('[data-action="learning-platform:chaoxing"]').click();
    assert.equal(await nativePage.locator('[data-action="learning-filter:overdue"]').getAttribute('aria-pressed'), 'true', 'platform switching preserves the selected filter');
    assert.equal(await nativePage.locator('[data-learning-task]').count(), 0, 'reports remain platform scoped');
    await nativePage.locator('[data-action="learning-filter:pending"]').click();
    await nativePage.locator('[data-action="learning-open:chaoxing"]').click();
    await nativePage.locator('[data-action="learning-sync:chaoxing"]').click();
    await nativePage.getByText('CX pending task', { exact: true }).waitFor();
    await nativePage.locator('[data-action="learning-platform:mooc"]').click();
    assert.equal(await nativePage.getByText('Gamma overdue', { exact: true }).count(), 1, 'switching platforms preserves the other platform report');
    await nativePage.locator('[data-action="learning-platform:cg"]').click();
    await nativePage.locator('[data-action="learning-open:cg"]').click();
    await nativePage.locator('[data-action="learning-sync:cg"]').click();
    await nativePage.getByText('CG Pending Alpha', { exact: true }).waitFor();
    await nativePage.locator('[data-action="learning-filter:completed"]').click();
    assert.equal(await nativePage.locator('[data-learning-task]:visible').count(), 1);
    await nativePage.locator('input[data-learning-search]').fill('prior-account-only');
    await nativePage.evaluate(() => { window.__delayNextDashboard = true; });
    await nativePage.locator('[data-action="go:home"]').first().click();
    await nativePage.waitForFunction(() => window.__dashboardPending === true);
    await nativePage.locator('[data-action="go:settings"]').first().click();
    await nativePage.locator('.password-disclosure > summary').click();
    await nativePage.locator('input[name="username"]').fill('B-002');
    await nativePage.locator('input[name="password"]').fill('fixture-only');
    await nativePage.locator('.login-form button[type="submit"]').click();
    await nativePage.locator('.notice').filter({ hasText: '认证请求已完成。' }).waitFor();
    assert.match(await nativePage.locator('.account-profile').innerText(), /测试用户乙/);
    await nativePage.evaluate(() => window.__resolveDashboard?.());
    await nativePage.waitForTimeout(30);
    assert.match(await nativePage.locator('.account-profile').innerText(), /测试用户乙/, 'late dashboard response from prior account is ignored');
    assert.doesNotMatch(await nativePage.locator('.account-profile').innerText(), /测试用户甲/);
    await nativePage.locator('[data-action="go:learning"]').first().click();
    assert.equal(await nativePage.locator('[data-learning-task]').count(), 0, 'account switch clears reports from the prior identity');
    assert.equal(await nativePage.locator('[data-action="learning-filter:pending"]').getAttribute('aria-pressed'), 'true', 'account switch resets the private learning filter');
    assert.equal(await nativePage.locator('input[data-learning-search]').inputValue(), '', 'account switch clears the prior learning query');
    await nativePage.locator('[data-action="learning-platform:mooc"]').click();
    await nativePage.evaluate(() => { window.__delayNextCollect = true; window.__collectPending = false; });
    await nativePage.locator('[data-action="learning-sync:mooc"]').click();
    await nativePage.waitForFunction(() => window.__collectPending === true);
    await nativePage.locator('[data-action="learning-sync:mooc"]').click();
    await nativePage.getByText('Alpha homework', { exact: true }).waitFor();
    await nativePage.evaluate(() => window.__resolveCollect?.());
    await nativePage.waitForTimeout(30);
    assert.equal(await nativePage.getByText('stale Alpha homework', { exact: true }).count(), 0, 'a superseded same-account learning sync cannot overwrite the latest report');
    await nativePage.locator('[data-action="go:settings"]').first().click();
    await nativePage.locator('.password-disclosure > summary').click();
    await nativePage.locator('input[name="username"]').fill('B-002');
    await nativePage.locator('input[name="password"]').fill('fixture-only');
    await nativePage.evaluate(() => { window.__challengeNextPassword = true; });
    await nativePage.locator('.login-form button[type="submit"]').click();
    await nativePage.locator('.captcha-row').waitFor({ state: 'attached' });
    assert.equal(await nativePage.locator('.account-profile').count(), 0, 'a second-factor challenge invalidates the old signed-in identity');
    await nativePage.locator('[data-action="go:learning"]').first().click();
    assert.equal(await nativePage.locator('[data-learning-task]').count(), 0, 'a second-factor challenge clears private learning reports');
    await nativePage.locator('[data-action="go:settings"]').first().click();
    await nativePage.locator('input[name="captcha"]').fill('graphic-fixture');
    await nativePage.locator('[data-action="request-sms"]').click();
    await nativePage.waitForFunction(() => window.__smsRequested === 'graphic-fixture');
    await nativePage.locator('input[name="smsCode"]').fill('123456');
    await nativePage.locator('[data-action="submit-sms"]').click();
    await nativePage.locator('.notice').filter({ hasText: '二次认证完成。' }).waitFor();
    assert.match(await nativePage.locator('.account-profile').innerText(), /测试用户乙/);
    assert.equal(await nativePage.locator('.captcha-row').count(), 0, 'successful SMS authentication clears the challenge');
    await nativePage.locator('[data-action="go:learning"]').first().click();
    await nativePage.evaluate(() => { window.__delayNextCollect = true; window.__collectPending = false; });
    await nativePage.locator('[data-action="learning-sync:mooc"]').click();
    await nativePage.waitForFunction(() => window.__collectPending === true);
    await nativePage.locator('[data-action="go:settings"]').first().click();
    nativePage.once('dialog', dialog => dialog.accept());
    await nativePage.locator('[data-action="clear-session"]').first().click();
    await nativePage.evaluate(() => window.__resolveCollect?.());
    await nativePage.locator('[data-action="go:learning"]').first().click();
    assert.equal(await nativePage.locator('[data-learning-task]').count(), 0, 'late sync response cannot repopulate state after logout');
    await nativePage.close(); await nativeContext.close();

    const staleContext = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const staleNow = new Date();
    const staleToday = `${staleNow.getFullYear()}-${String(staleNow.getMonth() + 1).padStart(2, '0')}-${String(staleNow.getDate()).padStart(2, '0')}`;
    const staleUtcDay = Date.UTC(staleNow.getFullYear(), staleNow.getMonth(), staleNow.getDate());
    const staleSunday = staleUtcDay - new Date(staleUtcDay).getUTCDay() * 86400000;
    const staleAnchor = Date.parse('2026-08-30T00:00:00Z');
    const staleWeekNumber = Math.trunc((staleSunday - staleAnchor) / (7 * 86400000)) + 1;
    const staleWeekStart = new Date(staleAnchor + (staleWeekNumber - 1) * 7 * 86400000).toISOString().slice(0, 10);
    const staleProfile = { uid: 'stale-fixture', sid: 'stale-001', name: '缓存用户' };
    const staleDashboard = {
      profile: staleProfile,
      news: [{ date: staleToday, title: '上次缓存快讯' }],
      todos: [{ title: '上次缓存待办', time: '本周', percent: 25 }],
      dataCards: [
        { name: '缓存统计一', value: '1', unit: '项' },
        { name: '缓存统计二', value: '2', unit: '项' },
        { name: '缓存统计三', value: '3', unit: '项' },
        { name: '缓存统计四', value: '4', unit: '项' },
        { name: '缓存统计五', value: '5', unit: '项' },
      ],
      apps: [], hotSearches: ['缓存热搜'],
      staleFields: ['profile', 'news', 'todos', 'dataCards', 'apps', 'hotSearches'],
    };
    const staleLocal = {
      hasSession: true, profile: staleProfile, accessMode: 'auto', vpnOn: false,
      data: {
        portalCache: staleDashboard,
        weekCache: { [staleWeekStart]: [{ date: staleToday, slot: { weekday: new Date(staleUtcDay).getUTCDay(), startMinutes: 600, endMinutes: 660, name: '上次缓存课程', room: '旧教室', kind: 'course' } }] },
        events: [],
      },
    };
    await staleContext.addInitScript(({ local, dashboard }) => {
      window.isTauri = true;
      window.__staleWeekCalls = 0;
      window.__TAURI_INTERNALS__ = { invoke: async command => {
        if (command === 'load_local_state' || command === 'refresh_portal_session') return local;
        if (command === 'portal_dashboard') return dashboard;
        if (command === 'portal_week') { window.__staleWeekCalls++; throw new Error('offline fixture'); }
        if (command === 'get_system_accent') return { accent: '#3553a2' };
        throw new Error(`unexpected stale fixture command: ${command}`);
      } };
    }, { local: staleLocal, dashboard: staleDashboard });
    const stalePage = await staleContext.newPage();
    await stalePage.goto(base, { waitUntil: 'networkidle' });
    await stalePage.getByText('上次缓存课程', { exact: true }).waitFor();
    assert.equal(await stalePage.locator('.data-card').count(), 5, 'home renders every returned data card');
    for (const note of [
      '当前显示的是上次成功读取的身份资料。',
      '当前显示的是上次成功读取的校园数据。',
      '当前显示的是上次成功读取的校园快讯。',
      '当前显示的是上次成功读取的身份资料。',
      '校园目录为上次成功读取的结果。',
      '热搜为上次成功读取的结果。',
      '待办事项为上次成功读取的结果。',
      '当前显示的是上次成功读取的课表。',
    ]) await stalePage.getByText(note, { exact: true }).first().waitFor();
    assert.ok(await stalePage.evaluate(() => window.__staleWeekCalls > 0), 'offline week refresh fails after loading a cached week');
    await stalePage.locator('[data-action="go:schedule"]').first().click();
    await stalePage.getByText('上次缓存课程', { exact: true }).last().waitFor();
    assert.ok(await stalePage.getByText('本机保留的上次成功课表仍显示在下方。').count(), 'schedule page labels and retains cached content after refresh failure');
    await stalePage.close(); await staleContext.close();

    // A fresh mobile profile keeps visual checks independent of the preferences above.
    const islandContext = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
    const islandPage = await islandContext.newPage();
    islandPage.on('pageerror', error => errors.push(error.message));
    await islandPage.goto(base, { waitUntil: 'networkidle' });
    await islandPage.locator('[data-action="toggle-demo"]').click();
    const island = islandPage.getByRole('navigation', { name: '移动端主导航', exact: true });
    const islandLayouts = [];
    for (const width of [320, 390, 700, 850]) {
      await islandPage.setViewportSize({ width, height: 844 });
      const layout = await island.evaluate(nav => {
        const box = nav.getBoundingClientRect();
        return { left: box.left, right: box.right, bottom: innerHeight - box.bottom, width: box.width, height: box.height,
          overflow: document.documentElement.scrollWidth > innerWidth,
          targets: Array.from(nav.querySelectorAll('button')).map(item => { const b = item.getBoundingClientRect(); return { width: b.width, height: b.height }; }) };
      });
      assert.ok(!layout.overflow && layout.left >= 11 && layout.right <= width - 11, `island floats inside ${width}px screen`);
      assert.ok(layout.width <= 421 && layout.bottom >= 11, `island stays compact and clear of screen edge at ${width}px`);
      assert.ok(layout.targets.length === 5 && layout.targets.every(box => box.width >= 44 && box.height >= 44), 'all five navigation targets remain touch sized');
      islandLayouts.push({ viewport: width, ...layout });
    }
    await islandPage.setViewportSize({ width: 390, height: 844 });
    await islandPage.screenshot({ path: path.join(output, 'island-light.png') });
    assert.equal(await islandPage.locator('.campus-actions .campus-action:visible').count(), 4);
    assert.equal(await islandPage.locator('.featured-grid .service-card:visible').count(), 12);
    assert.equal(await islandPage.locator('.campus-week time').count(), 7);
    assert.equal(await islandPage.locator('.campus-week [aria-current="date"]').getAttribute('datetime'), '2026-10-26');
    const retainedIsland = await island.elementHandle();
    for (const [tab, title] of [['日程', '课程日历'], ['服务', '校园服务'], ['学习', '学习任务'], ['更多', '更多工具'], ['首页', '东大一号通']]) {
      await island.getByRole('button', { name: tab, exact: true }).click();
      await islandPage.getByRole('heading', { name: title, exact: true }).waitFor();
      if (tab === '学习') {
        assert.equal(await islandPage.locator('.platform-card:visible').count(), 1);
        assert.equal(await islandPage.locator('.platform-card.active [data-action^="learning-sync:"]:visible').count(), 1);
        assert.ok(await islandPage.locator('.learning-results').evaluate(el => el.getBoundingClientRect().top < innerHeight / 2));
      }
      if (tab === '更多') {
        assert.equal(await islandPage.locator('.more-card:visible').count(), 3);
        assert.equal(await islandPage.locator('.more-profile').getByText('离线示例 · 非实时').count(), 1);
      }
      assert.equal(await island.locator('[aria-current="page"]').count(), 1);
      assert.equal(await island.locator('[aria-current="page"] .nav-label').innerText(), tab);
      assert.equal(await retainedIsland.evaluate(nav => nav.isConnected), true, 'navigation keeps its island node between pages');
      assert.ok(await island.locator('[aria-current="page"]').evaluate(item => item === document.activeElement), 'tab activation keeps keyboard focus on the island');
    }
    await island.getByRole('button', { name: '更多', exact: true }).click();
    await islandPage.locator('.more-card[data-action="go:grades"]').click();
    assert.equal(await island.locator('[aria-current="page"] .nav-label').innerText(), '更多', 'secondary pages keep More selected');
    await island.getByRole('button', { name: '更多', exact: true }).click();
    await islandPage.locator('.more-card[data-action="go:settings"]').click();
    await islandPage.locator('select[data-setting="theme"]').selectOption('dark');
    await islandPage.waitForFunction(() => getComputedStyle(document.querySelector('.mobile-nav .active')).color === 'rgb(184, 202, 255)');
    assert.equal(await island.locator('.active').evaluate(item => getComputedStyle(item).color), 'rgb(184, 202, 255)', 'dark island uses a readable blue highlight');
    await islandPage.screenshot({ path: path.join(output, 'island-dark.png') });
    await islandPage.locator('input[data-setting="largeText"]').check();
    const largeIsland = await island.boundingBox();
    assert.ok(largeIsland && largeIsland.x >= 0 && largeIsland.x + largeIsland.width <= 391, 'large text island fits the viewport');
    await islandPage.locator('input[data-setting="largeText"]').uncheck();
    await islandPage.locator('input[data-setting="reducedMotion"]').check();
    assert.ok(await island.evaluate(nav => Number.parseFloat(getComputedStyle(nav, '::before').transitionDuration) < .001), 'reduced motion disables capsule sliding');
    await islandPage.locator('select[data-setting="theme"]').selectOption('light');
    await island.getByRole('button', { name: '首页', exact: true }).click();
    // Inject an inset because headless Chromium has no physical home indicator.
    await islandPage.evaluate(async () => {
      document.documentElement.style.setProperty('--nav-safe-bottom', '34px');
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    const safeAreaLayout = await island.evaluate(nav => ({
      bottom: innerHeight - nav.getBoundingClientRect().bottom, viewport: innerHeight, rect: nav.getBoundingClientRect().toJSON(),
      inset: getComputedStyle(nav).getPropertyValue('--nav-safe-bottom'), cssBottom: getComputedStyle(nav).bottom,
      zoom: getComputedStyle(document.body).zoom, textScale: document.documentElement.dataset.textScale,
    }));
    console.log('ISLAND_SAFE_AREA', JSON.stringify(safeAreaLayout));
    await islandPage.screenshot({ path: path.join(output, 'island-safe-area-before-scroll.png') });
    assert.ok(safeAreaLayout.bottom >= 45, `home indicator inset lifts the island: ${JSON.stringify(safeAreaLayout)}`);
    await islandPage.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    const footerBottom = await islandPage.locator('.app-footer').evaluate(footer => footer.getBoundingClientRect().bottom);
    const insetIsland = await island.boundingBox();
    assert.ok(footerBottom <= insetIsland.y - 10, 'last page content scrolls fully above the island');
    await islandPage.screenshot({ path: path.join(output, 'island-safe-area.png') });
    await islandContext.close();

    await page.setViewportSize({ width: 700, height: 720 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mobile layout must not overflow');
    await page.screenshot({ path: path.join(output, 'mobile.png'), fullPage: true });
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    const recovery = await require('./check-session-recovery.cjs')(browser, base);
    const navigation = await require('./navigation-fixture.cjs')(browser, base);
    await require('./check-mobile-nav-gesture.cjs')(browser, base);
    assert.deepEqual(navigation, {
      returnedToTop: true, retapWeekRequests: 0, retapKeptDraft: true,
      backgroundWeekRequests: 0, backgroundKeptDraft: true, inactiveWeekKeptSearchFocus: true,
      homeNavigationDashboardRequests: 1, homeNavigationWeekRequests: 1,
      threeHomeRetapsDashboardRequests: 0, threeHomeRetapsWeekRequests: 0,
      threeHomeRetapsRemounts: 0, supersededHomeVisitWeekRequests: 0,
    }, 'navigation keeps active input and requests only the intended page data');
    const evidence = {
      recovery, navigation,
      passed: true,
      services: expectedDirectoryCount,
      islandLayouts,
      browser: browser.version(),
      checks: ['home', 'merged campus/local service directory and missing topic links', 'incremental indexed search keeps catalog DOM stable', 'empty results and official smart search action', 'IME composition', 'Ctrl K', 'category filter', 'learning and card shortcuts remain reachable with a retained search query', 'exact same-time course details in both schedule views', 'same-period courses stay within separate day lanes', 'Enter and Space activate day courses and retain focus', 'service query survives page navigation', 'schedule navigation issues a single week request', 'complete demo application catalog', 'demo hot-search chips', 'planner add/delete persistence', 'anonymous first and last planner event, reload persistence and cross-week selection', 'adjacent same-name local exams retain independent delete actions after reload', 'schedule offers standard paired periods, Monday-Sunday and current-time line', 'official calendar uses the native service browser contract', 'date jump requests selected week once and rejects late prior-week response', 'home requests and shows today while preserving future schedule selection', 'narrow planner viewport', 'grades page', 'card page', 'learning page', 'mocked CG/MOOC/Chaoxing sync, per-platform isolation, incremental search, account-switch clearing and stale-response rejection', 'cached dashboard field and week stale-state labeling', 'settings theme and accessibility preferences', 'mobile system dynamic accent', 'mobile layout', 'NEU blue floating island: 320/390/700/850px touch targets, five-tab routing, More selection, dark theme, large text, reduced motion and simulated 34px safe area with unobscured footer', 'five-tab touch drag at 320/390/430px', 'no external requests or page exceptions'],
    };
    fs.writeFileSync(path.join(output, 'ui-smoke.json'), JSON.stringify(evidence, null, 2));
    console.log(JSON.stringify(evidence));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
