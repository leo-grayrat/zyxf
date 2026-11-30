// Isolated #44 benchmark. Only the chart PR differs from the baseline build.
const {createRequire}=require('node:module');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium,firefox}=createRequire(path.join(process.env.PW_ROOT,'package.json'))('playwright');
const kind=process.env.BROWSER||'chromium',rate=Number(process.env.CPU_RATE||1);
const out='browser-results', records=[];
const round=n=>Math.round(n*100)/100;
const quantile=(v,q)=>{const a=v.filter(Number.isFinite).sort((x,y)=>x-y);return a.length?round(a[Math.ceil(q*a.length)-1]):null};
const median=v=>{const a=v.filter(Number.isFinite).sort((x,y)=>x-y);return a.length?round((a[Math.floor((a.length-1)/2)]+a[Math.ceil((a.length-1)/2)])/2):null};
function series(days){
  return Array.from({length:days},(_,i)=>{
    const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-days+1+i);
    return {date:(d.getMonth()+1)+'/'+d.getDate(),ts:d.getTime(),downloads:(i*7+3)%19,uploads:(i*3)%11};
  });
}
const daily=series(30),year=series(365);
const file={id:1,name:'fixture.pdf',ext:'pdf',size:1024,created_at:daily[0].ts,folder_id:1,type:'file'};
const folder={id:1,name:'Course 001',parent_id:null,size:1024,type:'folder'};
const stats={range:30,today_downloads:daily.at(-1).downloads,yesterday_downloads:daily.at(-2).downloads,total_downloads:120,
  downloads_7d:20,downloads_prev_7d:18,total_files:1,total_folders:1,total_size:1024,files_added_7d:5,size_added_7d:5120,
  series:daily,type_breakdown:[{ext:'pdf',count:1,size:1024}],type_total:1,top_downloads:[],recent_uploads:[],recent_downloads:[]};

async function setup(browser,url){
  const ctx=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1,locale:'zh-CN',colorScheme:'light',reducedMotion:'no-preference'});
  await ctx.addInitScript(()=>{
    localStorage.setItem('usage-notice-v2-agreed','1');
    localStorage.setItem('zyxf_lang','zh');
    // Count actual 2D drawing calls only in the daily chart. The hook is the
    // same for both versions. No synthetic animation loop in the idle phase.
    const bench=window.__chartBench={phase:null};
    for(const name of ['clearRect','stroke','fill','fillRect','fillText']){
      const original=CanvasRenderingContext2D.prototype[name];
      CanvasRenderingContext2D.prototype[name]=function(...args){
        const p=bench.phase;
        if(p&&this.canvas.closest('.insight-chart-stage')){
          p.calls[name]=(p.calls[name]||0)+1;
          if(name==='stroke'||name==='fill'||name==='fillRect'){
            const active=!p.expected||document.querySelector('.insight-chart-stage')?.parentElement.querySelector('button[aria-pressed="true"]')?.textContent.trim()===p.expected;
            if(active&&p.firstDraw===null){
              p.firstDraw=performance.now();
              requestAnimationFrame(()=>requestAnimationFrame(()=>{p.afterDrawFrame=performance.now()}));
            }
            if(p.pointerAt!==null){p.pointerLatencies.push(performance.now()-p.pointerAt);p.pointerAt=null;}
          }
        }
        return original.apply(this,args);
      };
    }
    document.addEventListener('mousemove',e=>{
      const p=bench.phase;
      if(p?.name==='hover'&&e.target.closest?.('.insight-chart-stage')){
        p.pointerEvents++;p.pointerAt=performance.now();
      }
    },true);
    bench.begin=(name,expected=null,frames=false)=>{
      const p=bench.phase={name,expected,start:performance.now(),firstDraw:null,afterDrawFrame:null,calls:{},
        pointerAt:null,pointerEvents:0,pointerLatencies:[],frames:[],tasks:[],observer:null,active:true};
      if(PerformanceObserver.supportedEntryTypes?.includes('longtask')){
        p.observer=new PerformanceObserver(list=>p.tasks.push(...list.getEntries().map(e=>e.duration)));
        p.observer.observe({type:'longtask'});
      }
      if(frames){
        let prev=null;
        const tick=t=>{if(!p.active)return;if(prev!==null)p.frames.push(t-prev);prev=t;requestAnimationFrame(tick)};
        requestAnimationFrame(tick);
      }
    };
    bench.end=()=>{
      const p=bench.phase;
      p.active=false;p.observer?.disconnect();bench.phase=null;
      return {elapsed:performance.now()-p.start,firstDraw:p.firstDraw===null?null:p.firstDraw-p.start,
        afterDrawFrame:p.afterDrawFrame===null?null:p.afterDrawFrame-p.start,calls:p.calls,frames:p.frames,
        longTaskMs:p.observer?p.tasks.reduce((a,b)=>a+b,0):null,pointerEvents:p.pointerEvents,pointerLatencies:p.pointerLatencies};
    };
  });
  await ctx.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==url){
      if(u.hostname==='api.github.com')return route.fulfill({json:{stargazers_count:5}});
      return route.abort();
    }
    const p=u.pathname;
    if(!p.startsWith('/api/'))return route.continue();
    if(p==='/api/folders/tree')return route.fulfill({json:{tree:[{...folder,children:[],files:[file]}],files:[]}});
    if(/^\/api\/folders\/\d+\/contents$/.test(p))return route.fulfill({json:{folder:{id:0,name:'Home',parent_id:null},folders:[folder],files:[],items:[folder]}});
    if(p==='/api/chat/status')return route.fulfill({json:{enabled:true}});
    if(p==='/api/stats/heatmap')return route.fulfill({json:{days:365,series:year}});
    if(p==='/api/stats')return route.fulfill({json:stats});
    return route.fulfill({status:404,json:{error:'Unmocked endpoint: '+p}});
  });
  const page=await ctx.newPage(),errors=[];
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
  let cdp=null;
  if(kind==='chromium'){
    cdp=await ctx.newCDPSession(page);
    await cdp.send('Performance.enable');
    await cdp.send('Emulation.setCPUThrottlingRate',{rate});
  }
  return {ctx,page,errors,cdp};
}
async function cpu(cdp){
  if(!cdp)return null;
  const {metrics}=await cdp.send('Performance.getMetrics');
  return Object.fromEntries(metrics.map(m=>[m.name,m.value]));
}
async function finish(page,cdp,before){
  const p=await page.evaluate(()=>window.__chartBench.end());
  const after=await cpu(cdp);
  p.taskCpuMs=before&&after&&Number.isFinite(after.TaskDuration)?round((after.TaskDuration-before.TaskDuration)*1000):null;
  p.scriptCpuMs=before&&after&&Number.isFinite(after.ScriptDuration)?round((after.ScriptDuration-before.ScriptDuration)*1000):null;
  p.frameP95Ms=quantile(p.frames,.95);
  p.pointerDrawP95Ms=quantile(p.pointerLatencies,.95);
  return p;
}
async function ready(page){
  await page.locator('main li[data-glide-row]').first().waitFor();
  await page.evaluate(()=>document.fonts.ready);
  await page.waitForTimeout(1000);
}
async function openMenu(page){
  await page.locator('.sm-toggle').click();
  await page.locator('#staggered-menu-panel a[href="/dashboard"]').waitFor();
  // Exclude menu entry animation from chart timing.
  await page.waitForTimeout(1800);
}
async function enter(page,cdp,name){
  await openMenu(page);
  const before=await cpu(cdp);
  await page.evaluate(name=>{
    window.__chartBench.begin(name);
    document.querySelector('#staggered-menu-panel a[href="/dashboard"]').click();
  },name);
  await page.waitForURL('**/dashboard');
  await page.locator('.insight-chart-stage canvas').waitFor();
  await page.waitForFunction(()=>window.__chartBench.phase?.afterDrawFrame!==null,{},{timeout:20000});
  return finish(page,cdp,before);
}
async function sample(browser,label,url,rep){
  const r={label,rep,rate,metrics:{},errors:[]},tag=label+'-'+rep;
  let ctx,page,cdp,errors;
  try{
    ({ctx,page,cdp,errors}=await setup(browser,url));
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await ready(page);
    r.metrics.first=await enter(page,cdp,'first');
    await page.waitForTimeout(1500);
    await page.screenshot({path:path.join(out,tag+'-chart.png')});
    await page.goBack();
    await page.waitForURL(url+'/');
    await ready(page);
    r.metrics.repeat=await enter(page,cdp,'repeat');
    await page.waitForTimeout(2000);
    // Both variants have finished their entry animation before measuring idle.
    await page.mouse.move(5,5);
    let before=await cpu(cdp);
    await page.evaluate(()=>window.__chartBench.begin('idle'));
    await page.waitForTimeout(10000);
    r.metrics.idle=await finish(page,cdp,before);
    r.metrics.switches=[];
    for(let i=0;i<6;i++){
      const label=i%2===0?'上传':'下载';
      const btn=page.locator('.insight-chart-stage').locator('..').getByRole('button',{name:label,exact:true});
      await btn.waitFor();
      before=await cpu(cdp);
      await btn.evaluate((el,label)=>{window.__chartBench.begin('switch',label);el.click()},label);
      await page.waitForFunction(()=>window.__chartBench.phase?.afterDrawFrame!==null,{},{timeout:20000});
      assert.equal(await btn.getAttribute('aria-pressed'),'true');
      r.metrics.switches.push(await finish(page,cdp,before));
      await page.waitForTimeout(900);
    }
    const chart=page.locator('.insight-chart-stage canvas');
    await chart.scrollIntoViewIfNeeded();
    const box=await chart.boundingBox();assert.ok(box&&box.width>20&&box.height>20);
    await page.mouse.move(5,5);
    before=await cpu(cdp);
    await page.evaluate(()=>window.__chartBench.begin('hover',null,true));
    for(let i=0;i<60;i++){
      await page.mouse.move(box.x+box.width*(.12+.76*i/59),box.y+box.height*.5);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(150);
    r.metrics.hover=await finish(page,cdp,before);
    assert.ok(r.metrics.hover.pointerEvents>=40,'hover did not reach chart');
    await page.screenshot({path:path.join(out,tag+'-hover.png')});
    assert.deepEqual(errors,[]);
    console.log(tag+' PASS '+JSON.stringify({first:r.metrics.first.afterDrawFrame,repeat:r.metrics.repeat.afterDrawFrame,
      idleCpu:r.metrics.idle.taskCpuMs,idleClears:r.metrics.idle.calls.clearRect||0,
      switch:median(r.metrics.switches.map(x=>x.afterDrawFrame)),hoverP95:r.metrics.hover.frameP95Ms}));
  }catch(e){
    r.failure=e.stack||String(e);console.error(tag+' FAIL '+r.failure);
    if(page)await page.screenshot({path:path.join(out,tag+'-failure.png')}).catch(()=>{});
  }finally{
    r.errors=errors||[];records.push(r);if(ctx)await ctx.close();
  }
}
(async()=>{
  fs.mkdirSync(out,{recursive:true});
  const browser=await ({chromium,firefox}[kind]).launch({headless:true});
  const versions={baseline:'http://127.0.0.1:4173',candidate:'http://127.0.0.1:4174'};
  try{
    for(let rep=0;rep<3;rep++)for(const label of rep%2?['candidate','baseline']:['baseline','candidate'])
      await sample(browser,label,versions[label],rep);
  }finally{
    await browser.close();
    const lines=['# Chart benchmark: '+kind+' / CPU '+rate+'x','',
      'Same 30-day stats and 365-day heatmap fixtures; three paired fresh contexts, alternating order. Cold = first in-app route entry; repeat = SPA return with loaded modules/data, not HTTP cache (routing disables cache). Draw-to-two-rAF is a first-draw proxy, not complete animation or display presentation. Local server, no real network latency. CPU counters are Chromium-only, renderer task durations under emulation, not power usage. Hover latency is pointer-to-next canvas draw, not tooltip completion. Idle counts actual canvas calls; not necessarily physical paints. No absolute speed gate.','',
      '| Revision | Samples | First entry ms | Repeat entry ms | Switch median ms | Hover p95 frame ms | Hover pointer→draw p95 ms | Hover CPU ms | Idle CPU ms / 10s | Idle clearRect / 10s |',
      '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|'];
    const medians={};
    for(const label of Object.keys(versions)){
      const rows=records.filter(r=>r.label===label&&!r.failure).map(r=>r.metrics);
      const m=f=>median(rows.map(f));
      const result={samples:rows.length,first:m(x=>x.first.afterDrawFrame),repeat:m(x=>x.repeat.afterDrawFrame),
        switch:m(x=>median(x.switches.map(y=>y.afterDrawFrame))),hoverFrame:m(x=>x.hover.frameP95Ms),
        hoverDraw:m(x=>x.hover.pointerDrawP95Ms),hoverCpu:m(x=>x.hover.taskCpuMs),
        idleCpu:m(x=>x.idle.taskCpuMs),idleClears:m(x=>x.idle.calls.clearRect||0),
        idleStrokes:m(x=>x.idle.calls.stroke||0),idleElapsed:m(x=>x.idle.elapsed),
        hoverElapsed:m(x=>x.hover.elapsed),hoverEvents:m(x=>x.hover.pointerEvents),
        hoverDrawSamples:m(x=>x.hover.pointerLatencies.length),idleScriptCpu:m(x=>x.idle.scriptCpuMs)};
      medians[label]=result;
      lines.push('| '+[label,...Object.values(result).slice(0,9)].map(x=>x??'N/A').join(' | ')+' |');
      lines.push('');
      console.log('METRICS '+label+' '+JSON.stringify(result));
    }
    for(const r of records.filter(r=>r.failure))lines.push('FAILED '+r.label+' '+r.rep+': '+r.failure.split('\n')[0]);
    const md=lines.join('\n')+'\n';
    fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({browser:kind,rate,base:process.env.BASE_SHA,head:process.env.HEAD_SHA,records,medians},null,2));
    fs.writeFileSync(path.join(out,'report.md'),md);
    if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,md);
    console.log(md);
  }
  if(records.some(r=>r.failure))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});
