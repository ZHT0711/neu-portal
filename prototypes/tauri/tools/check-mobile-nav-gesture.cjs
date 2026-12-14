const assert = require('node:assert/strict');
const { chromium } = require('playwright');
module.exports = async function checkMobileNavGesture(browser, base) {
  for (const [width,height] of [[320,640],[390,844],[430,932]]) {
   const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:2});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort());
   await page.goto(base);
   const nav=page.locator('.mobile-nav'), tabs=nav.locator('button'); await nav.waitFor();
   const selected=()=>tabs.evaluateAll(ts=>ts.findIndex(t=>t.getAttribute('aria-current')==='page'));
   const drag=()=>nav.evaluate(n=>n.hasAttribute('data-nav-dragging')?Number(n.style.getPropertyValue('--nav-drag-index')):null);
   const points=await tabs.evaluateAll(ts=>ts.map(t=>{const r=t.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}}));
   const cdp=await page.context().newCDPSession(page);
   const send=(type,p)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:p?[{...p,id:3}]:[]});
   const move=async(x,y)=>{await send('touchMove',{x,y}); await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));};
   const check=(v,label)=>assert.equal(v[0],v[1],label);
   await page.evaluate(()=>{window.navMounts=0;new MutationObserver(records=>{for(const r of records)for(const node of r.removedNodes)if(node.nodeType===1&&node.classList.contains('main-column'))window.navMounts++}).observe(document.querySelector('.app-shell'),{childList:true})});
   const mounts=()=>page.evaluate(()=>window.navMounts);
   assert.equal(await selected(),0);
   await send('touchStart',points[0]); await move(points[0].x+4,points[0].y);
   assert.equal(await drag(),null,'slop does not start drag');
   await move(points[1].x+10,points[0].y); assert.equal(await selected(),0,'page unchanged while dragging');
   assert.ok((await drag())>1&&(await drag())<2,'continuous interpolation');
   assert.equal(await mounts(),0,'no remount while dragging');
   await move(points[3].x,points[3].y);assert.ok(Math.abs((await drag())-3)<0.03,'drag index '+await drag());
   await send('touchEnd');check([await selected(),3],'release selects target');check([await mounts(),1],'single commit');
   assert.equal(await drag(),null);
   await send('touchStart',points[3]);await move(points[1].x,points[1].y);await send('touchCancel');
   check([await selected(),3],'cancel retains route');assert.equal(await drag(),null);check([await mounts(),1],'cancel does not remount');
   await send('touchStart',points[3]);await move(points[2].x,points[2].y);await move(points[3].x,points[3].y);
   await send('touchEnd');check([await selected(),3],'same tab drag retains route');check([await mounts(),1],'same tab drag is not retap');
   await send('touchStart',points[3]);await move(points[2].x,points[2].y);await move(points[2].x,points[2].y-95);await send('touchEnd');
   check([await selected(),3],'drag too far vertically cancels');assert.equal(await drag(),null);check([await mounts(),1],'drop away does not remount');
   await tabs.nth(4).tap();check([await selected(),4],'next normal tap is not swallowed');
   await tabs.nth(1).focus();await page.keyboard.press('Enter');check([await selected(),1],'keyboard path retained');
   await send('touchStart',points[1]);await move(points[1].x+1,points[1].y-120);await send('touchEnd');
   check([await selected(),1],'vertical swipe never changes tab');assert.equal(await drag(),null);
   const slot = points[1].x - points[0].x;
   await send('touchStart',{x:points[1].x+Math.floor(slot/2)-2,y:points[1].y});
   await move(points[2].x-Math.floor(slot/2)+12,points[2].y); await send('touchEnd');
   check([await selected(),2],'drag right from the 95% edge snaps to finger destination');
   await send('touchStart',{x:points[2].x-Math.floor(slot/2)+2,y:points[2].y});
   await move(points[1].x+Math.floor(slot/2)-12,points[1].y); await send('touchEnd');
   check([await selected(),1],'drag left from the 5% edge snaps to finger destination');
   await page.emulateMedia({reducedMotion:'reduce'});
   await tabs.nth(2).tap();check([await selected(),2],'reduced-motion direct tab switching');
   assert.deepEqual(errors,[]);
   console.log(width+' px: slop, interpolation, release-once, cancellation, same-tab, vertical, tap, keyboard, reduced motion PASS');
   await page.close();
  }
};

if (require.main === module) {
  (async () => {
    const base = process.env.NEU_PREVIEW_URL || 'http://127.0.0.1:1421/';
    const runtime = process.env.PORTAL_BROWSER ? { executablePath: process.env.PORTAL_BROWSER } : {};
    const browser = await chromium.launch({ ...runtime, headless: true });
    try {
      await module.exports(browser, base);
    } finally {
      await browser.close();
    }
  })().catch(error => { console.error(error); process.exitCode = 1; });
}
