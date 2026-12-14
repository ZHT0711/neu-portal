const assert = require('node:assert/strict');
const { chromium } = require('playwright');

// Run against a local production preview. No school account or network traffic required.
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const base = process.env.NEU_PREVIEW_URL || 'http://127.0.0.1:1422';
    const external = [];
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin === new URL(base).origin) return route.continue();
      external.push(route.request().url()); return route.abort();
    });
    await page.addInitScript(() => {
      const local = { hasSession: true, profile: { uid: 'schedule-perf', name: 'Fixture' }, data: {} };
      window.isTauri = true;
      window.__scheduleCalls = 0;
      window.__TAURI_INTERNALS__ = { invoke: async (cmd, args) => {
        if (['load_local_state', 'refresh_portal_session'].includes(cmd)) return local;
        if (cmd === 'get_system_accent') return { accent: '' };
        if (cmd === 'portal_dashboard') return {};
        if (cmd === 'portal_week') {
          window.__scheduleCalls++;
          return [{ date: args.startIso, slot: { weekday: 0, startMinutes: 480, endMinutes: 525, name: 'Fixture class', room: 'A', kind: 'course' } }];
        }
        throw new Error('Unexpected fixture command: ' + cmd);
      }};
    });
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.locator('.mobile-nav-item[data-action="go:schedule"]').click();
    const jump = page.locator('[data-schedule-date]');
    await jump.fill('2027-01-05');
    await page.locator('.calendar-day[data-date="2027-01-03"] .course-tile').waitFor();
    const stats = await page.evaluate(async () => {
      const originalGrid = document.querySelector('.week-grid');
      const originalForm = document.querySelector('.planner-form');
      const dates = [...originalGrid.querySelectorAll('.day-head')].map(el => el.dataset.date);
      let elements = 0;
      const create = document.createElement;
      document.createElement = function (...args) { elements++; return create.apply(this, args); };
      try {
        const timings = [];
        for (let i = 0; i < 21; i++) {
          const day = document.querySelector(`.day-head[data-date="${dates[i % 7]}"]`);
          const start = performance.now();
          day.click(); timings.push(performance.now() - start);
        }
        const dayElements = elements;
        const before = window.__scheduleCalls;
        for (const date of dates.slice(0, 6)) {
          const input = document.querySelector('[data-schedule-date]');
          input.value = date; input.dispatchEvent(new Event('change', { bubbles: true }));
          await new Promise(resolve => setTimeout(resolve, 0));
        }
        return { dayClicks: timings.length, dayElements, medianDispatchMs: timings.sort((a, b) => a - b)[10],
          pickerChanges: 6, weekRequests: window.__scheduleCalls - before, retainedWeek: originalGrid.isConnected,
          retainedPlanner: originalForm.isConnected, finalDate: document.querySelector('[data-schedule-date]').value };
      } finally { document.createElement = create; }
    });
    console.log(JSON.stringify(stats));
    assert.deepEqual(external, []);
    assert.equal(stats.finalDate, '2027-01-08');
    if (!process.argv.includes('--baseline')) {
      assert.equal(stats.weekRequests, 0);
      assert.ok(stats.retainedWeek && stats.retainedPlanner);
    }
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
