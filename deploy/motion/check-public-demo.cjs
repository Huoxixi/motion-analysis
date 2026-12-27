// Direct HTTPS test. No credentials, personal footage or permanent account changes.
const {chromium}=require(process.env.TRIAL_PLAYWRIGHT || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const origin='https://www.panyandingxian.cn';
const out=path.resolve(process.argv[2]);
const expected=process.argv[3];
async function main(){
  assert.match(expected,/^[a-f0-9]{16}$/);
  fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.TRIAL_BROWSER || undefined,headless:true,
    args:['--no-proxy-server','--disable-background-networking','--enable-unsafe-swiftshader','--disable-sync']});
  const report={origin, direct:true, timestamp:new Date().toISOString(),errors:[]};
  try{
    const page=await browser.newPage({viewport:{width:1366,height:820}});
    page.setDefaultTimeout(45000);
    page.on('pageerror',e=>report.errors.push(e.message));
    page.on('response',r=>{if(r.status()>=400&&r.status()!==401)report.errors.push([new URL(r.url()).pathname,r.status()]);});
    await page.route('**/*',r=>{
      const u=new URL(r.request().url());
      return u.origin===origin||['data:','blob:'].includes(u.protocol)?r.continue():r.abort();
    });
    assert.equal((await page.goto(origin+'/')).status(),200);
    const enter=page.getByRole('button',{name:'免登录演示',exact:true});
    await enter.waitFor();
    await page.screenshot({path:path.join(out,'home.png')});
    const history=()=>page.evaluate(async()=> (await fetch('/api/app/motion/history')).status);
    report.before=await history();
    assert.equal(report.before,401);
    await enter.click();
    await page.locator('html[data-motion-demo]').waitFor();
    await page.locator('#atlas-categories button').first().waitFor();
    const status=await page.evaluate(async()=> (await fetch('/api/app/motion/version')).json());
    assert.ok(status.current && status.app_revision===expected);
    report.version=status.app_revision;
    console.log('PUBLIC_DEMO_ACTIVE',report.version);
    await page.locator('#atlas-categories [data-cat="0"]').click();
    report.lessons=[];
    for(const id of [0,1,2,3,4]){
      await page.locator('a[href="#atlas/move-'+id+'"]').click();
      const entry=page.locator('#atlas-detail');
      const name=await entry.locator('h1').innerText();
      assert.deepEqual(await entry.locator('[data-lesson]').evaluateAll(nodes=>nodes.map(e=>e.dataset.lesson)),['muscles','steps','checks']);
      assert.equal(await entry.locator('.atlas-roles dd:visible').count(),2);
      assert.doesNotMatch(await entry.innerText(),/[？?]/);
      await entry.locator('img').evaluate(img=>img.decode());
      if(id===0)await page.screenshot({path:path.join(out,'squat.png')});
      await entry.locator('[data-demo]').click();
      await page.locator('#demo-marks circle').first().waitFor({state:'attached',timeout:90000});
      assert.equal(await page.locator('#demo-compare').isVisible(),id===0);
      if(id===0){
        await page.locator('#demo-time').evaluate(input=>{input.value=500;input.dispatchEvent(new Event('input'));});
        await page.locator('#demo-compare').click();
        await page.locator('#demo-recording video').waitFor();
        await page.waitForFunction(()=>{const v=document.querySelector('#demo-recording video');return v.readyState>=2&&!v.seeking&&Math.abs(v.currentTime-3.466667)<.04;});
        await page.screenshot({path:path.join(out,'squat-compare.png')});
      }else assert.match(await page.locator('#demo-note').innerText(),/暂无实拍/);
      await page.locator('#demo-close').click();
      await page.locator('#atlas-player').waitFor({state:'hidden'});
      await entry.locator('[data-back]').click();
      await page.locator('#atlas-input').waitFor();
      report.lessons.push(name);
    }
    console.log('ATLAS_OK',report.lessons);
    await page.locator('nav a[href="#train"]').click();
    await page.frameLocator('#train').locator('#motion-sampling').waitFor({state:'attached'});
    report.tabs=await page.locator('.top nav a').allTextContents();
    assert.deepEqual(report.tabs,['动作百科','数字分身','视频分析','训练记录']);
    await page.screenshot({path:path.join(out,'training.png')});
    await page.locator('nav a[href="#twin"]').click();
    await page.frameLocator('#room').getByRole('button',{name:'示例复盘',exact:true}).click();
    const sample=page.frameLocator('#sample');
    await sample.getByRole('button',{name:/第 2 段，/}).click();
    const video=sample.locator('#review-video');
    await video.evaluate(v=>new Promise((resolve,reject)=>{
      const limit=setTimeout(()=>reject(Error('Expected the second repetition')),30000);
      function check(){if(v.readyState>=2 && Math.abs(v.currentTime-3.466667)<.02 && !v.seeking){
        clearTimeout(limit);resolve();}else requestAnimationFrame(check);}
      check();
    }));
    report.time=await video.evaluate(v=>v.currentTime);
    await page.screenshot({path:path.join(out,'sample.png')});
    await sample.locator('#room-from-review').click();
    const room=sample.frameLocator('#squat-room-dialog iframe');
    await room.locator('#app.fromMotion #tools [data-do="skeleton"]').waitFor({timeout:90000});
    report.compare=await room.locator('#keys').innerText();
    assert.match(report.compare,/双侧还原/);
    await room.locator('#soloToggle').click();
    await page.waitForTimeout(600);
    await page.screenshot({path:path.join(out,'3d.png')});
    await room.locator('#task [data-do="toggleOverlap"]').click();
    await room.locator('#tools [data-do="skeleton"]').click();
    await page.setViewportSize({width:390,height:844});
    await page.waitForTimeout(600);
    await page.screenshot({path:path.join(out,'phone.png')});
    await room.locator('#head [data-do="exitPair"]').click();
    await room.locator('#head [data-do="exitPair"]').click();
    await room.locator('#head [data-do="leaveRoom"]').click();
    await page.locator('nav a[href="#history"]').click();
    await page.frameLocator('#history').locator('#records').waitFor();
    report.records=await page.evaluate(async()=> (await (await fetch('/api/app/motion/history')).json()).results.length);
    assert.equal(report.records,0);
    await page.locator('#settings').click();
    await page.locator('form[action="/logout"] button').click();
    await enter.waitFor();
    report.after=await history();
    assert.equal(report.after,401);
    assert.deepEqual(report.errors,[]);
    report.passed=true;
  }finally{
    fs.writeFileSync(path.join(out,'public-check.json'),JSON.stringify(report,null,2));
    console.log(report);
    await browser.close();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
