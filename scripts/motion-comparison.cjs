// Isolated #137 benchmark. Both revisions use the same security-updated lockfile.
const {createRequire}=require('node:module');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium,firefox}=createRequire(path.join(process.env.PW_ROOT,'package.json'))('playwright');
const kind=process.env.BROWSER||'chromium',rate=Number(process.env.CPU_RATE||1),out='browser-results';
const records=[],delay=ms=>new Promise(r=>setTimeout(r,ms));
const round=n=>Math.round(n*100)/100;
const quantile=(v,q)=>{const a=v.filter(Number.isFinite).sort((x,y)=>x-y);return a.length?round(a[Math.ceil(q*a.length)-1]):null};
const median=v=>{const a=v.filter(Number.isFinite).sort((x,y)=>x-y);return a.length?round((a[Math.floor((a.length-1)/2)]+a[Math.ceil((a.length-1)/2)])/2):null};
function fixture(size){
  const files=Array.from({length:size},(_,i)=>({id:i+1,name:'fixture-'+String(i+1).padStart(5,'0')+'.pdf',ext:'pdf',size:1024*(i+1),created_at:1700000000000,folder_id:1}));
  // Keep the unrelated knowledge graph small while the contents response has all N rows.
  const tree=[{id:1,name:'Course 001',parent_id:null,size:files.reduce((s,f)=>s+f.size,0),children:[],files:[]}];
  return {files,tree};
}
async function setup(browser,url,size,mobile=false,reducedMotion='no-preference'){
  const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1000,height:900},
    deviceScaleFactor:1,locale:'zh-CN',reducedMotion,colorScheme:'light'});
  const {files,tree}=fixture(size);
  await ctx.addInitScript(()=>{
    localStorage.setItem('usage-notice-v2-agreed','1');
    localStorage.setItem('zyxf_lang','zh');
  });
  await ctx.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==url){
      if(u.hostname==='api.github.com')return route.fulfill({json:{stargazers_count:5}});
      return route.abort();
    }
    const p=u.pathname;
    if(!p.startsWith('/api/'))return route.continue();
    if(p==='/api/folders/tree')return route.fulfill({json:{tree,files:[]}});
    const match=p.match(/^\/api\/folders\/(\d+)\/contents$/);
    if(match){
      const id=Number(match[1]),folder=tree.find(f=>f.id===id);
      const folders=id?[]:tree.map(({files,children,...f})=>f);
      const list=id===1?files:[];
      return route.fulfill({json:{folder:folder||{id:0,name:'Home',parent_id:null},folders,files:list,
        items:[...folders.map(f=>({...f,type:'folder'})),...list.map(f=>({...f,type:'file'}))]}});
    }
    if(p==='/api/chat/status')return route.fulfill({json:{enabled:true}});
    if(p==='/api/search')return route.fulfill({json:{folders:[],files:[]}});
    if(p==='/api/chat'){
      await delay(500);
      return route.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify({type:'files',files:[{...files[0],type:'file'}]})+'\n\ndata: '+JSON.stringify({type:'done'})+'\n\n'});
    }
    return route.fulfill({status:404,json:{error:'Unmocked fixture endpoint: '+p}});
  });
  const page=await ctx.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  return {ctx,page,errors,ready:async()=>{
    await page.goto(url,{waitUntil:'domcontentloaded'});
    page.setDefaultTimeout(30000);
    await page.locator('main li[data-glide-row]').first().waitFor();
    await page.evaluate(()=>document.fonts.ready);
  }};
}

async function cpu(cdp){
  if(!cdp)return null;
  const {metrics}=await cdp.send('Performance.getMetrics');
  return Object.fromEntries(metrics.map(m=>[m.name,m.value]));
}
async function beginTrace(cdp){
  if(!cdp)return;
  await cdp.send('Tracing.start',{categories:'devtools.timeline',transferMode:'ReturnAsStream'});
}
async function endTrace(cdp){
  if(!cdp)return null;
  const finished=new Promise(resolve=>cdp.once('Tracing.tracingComplete',resolve));
  await cdp.send('Tracing.end');
  const {stream}=await finished;
  let data='',eof=false;
  while(!eof){const r=await cdp.send('IO.read',{handle:stream});data+=r.base64Encoded?Buffer.from(r.data,'base64').toString('utf8'):r.data;eof=r.eof;}
  await cdp.send('IO.close',{handle:stream});
  const events=JSON.parse(data).traceEvents;
  const main=new Set(events.filter(e=>e.name==='thread_name'&&e.args?.name==='CrRendererMain').map(e=>e.pid+':'+e.tid));
  // Timeline events on renderer main threads only. Event durations may overlap other categories.
  const result={rendererThreads:main.size};
  for(const name of ['Layout','UpdateLayoutTree','Paint','PrePaint']){
    const xs=events.filter(e=>e.name===name&&e.ph==='X'&&main.has(e.pid+':'+e.tid));
    result[name+'Count']=xs.length;result[name+'Ms']=round(xs.reduce((s,e)=>s+(e.dur||0),0)/1000);
  }
  return result;
}
async function measure(page,cdp,frames,fn){
  await beginTrace(cdp);
  const before=await cpu(cdp);
  await page.evaluate(frames=>{
    const p=window.__motionBench={start:performance.now(),frames:[],tasks:[],moves:0,active:true};
    p.onMove=e=>{if(e.target.closest?.('main li[data-glide-row]'))p.moves++};
    document.addEventListener('mousemove',p.onMove,true);
    if(PerformanceObserver.supportedEntryTypes?.includes('longtask')){
      p.observer=new PerformanceObserver(list=>p.tasks.push(...list.getEntries().map(e=>e.duration)));
      p.observer.observe({type:'longtask'});
    }
    if(frames){let prev=null;const tick=t=>{if(!p.active)return;if(prev!==null)p.frames.push(t-prev);prev=t;requestAnimationFrame(tick)};requestAnimationFrame(tick);}
  },frames);
  await fn();
  const p=await page.evaluate(()=>{
    const p=window.__motionBench;const elapsed=performance.now()-p.start;
    p.active=false;document.removeEventListener('mousemove',p.onMove,true);
    if(p.observer){p.tasks.push(...p.observer.takeRecords().map(e=>e.duration));p.observer.disconnect();}
    return {elapsed,frames:p.frames,moves:p.moves,longTaskMs:p.observer?p.tasks.reduce((s,n)=>s+n,0):null};
  });
  const after=await cpu(cdp),trace=await endTrace(cdp);
  const diff=(k,scale=1)=>before&&after&&Number.isFinite(before[k])&&Number.isFinite(after[k])?round((after[k]-before[k])*scale):null;
  return {...p,frameP95Ms:quantile(p.frames,.95),maxFrameMs:quantile(p.frames,1),slowFramesPct:p.frames.length?round(100*p.frames.filter(n=>n>25).length/p.frames.length):null,
    taskMs:diff('TaskDuration',1000),layoutMs:diff('LayoutDuration',1000),styleMs:diff('RecalcStyleDuration',1000),layoutCount:diff('LayoutCount'),styleCount:diff('RecalcStyleCount'),trace};
}
async function alignment(row){
  return row.evaluate(el=>{const b=el.parentElement.querySelector(':scope > span[aria-hidden]'),a=el.getBoundingClientRect(),r=b.getBoundingClientRect();return {dx:Math.abs(a.left-r.left),dy:Math.abs(a.top-r.top),dw:Math.abs(a.width-r.width),dh:Math.abs(a.height-r.height),opacity:Number(getComputedStyle(b).opacity)}});
}
async function sample(browser,label,url,size,rep){
  let ctx,page,errors,cdp;const r={label,size,rep,rate,metrics:{},checks:{}},tag=label+'-'+size+'-'+rep;
  try{
    const s=await setup(browser,url,size);({ctx,page,errors}=s);
    if(kind==='chromium'){cdp=await ctx.newCDPSession(page);await cdp.send('Performance.enable');await cdp.send('Emulation.setCPUThrottlingRate',{rate});}
    await s.ready();
    const rows=page.locator('main li[data-glide-row]');
    await rows.filter({hasText:'Course 001'}).click();await page.waitForURL('**/folder/1');
    await rows.filter({hasText:'fixture-00001.pdf'}).waitFor();
    assert.equal(await rows.count(),size,'wrong actual row count');
    r.checks.rows=size;
    await page.waitForTimeout(1500);
    await rows.first().scrollIntoViewIfNeeded();
    // Select the first six visible, non-overlapping row centers before timing.
    const pts=await rows.evaluateAll(els=>els.slice(0,12).map((el,i)=>{const b=el.getBoundingClientRect();return {i,x:b.left+b.width*.4,y:b.top+b.height*.5}}).filter(p=>p.y>100&&p.y<innerHeight-80&&document.elementFromPoint(p.x,p.y)?.closest('li[data-glide-row]')===els[p.i]).slice(0,6));
    assert.ok(pts.length>=4,'not enough visible rows: '+JSON.stringify(pts));
    await page.mouse.move(5,5);await page.waitForTimeout(300);
    const last=pts[59%pts.length];
    r.metrics.hover=await measure(page,cdp,true,async()=>{
      for(let i=0;i<60;i++){const p=pts[i%pts.length];await page.mouse.move(p.x,p.y);await page.waitForTimeout(20);}
      await page.waitForTimeout(350);
    });
    assert.ok(r.metrics.hover.moves>=55,'hover events missed: '+r.metrics.hover.moves);
    r.checks.align=await alignment(rows.nth(last.i));
    assert.ok(['dx','dy','dw','dh'].every(k=>r.checks.align[k]<3)&&r.checks.align.opacity>.9,'highlight alignment: '+JSON.stringify(r.checks.align));
    if(rep===0)await page.screenshot({path:path.join(out,tag+'-list.png')});
    if(size===100){
      // Measure result card with no pointer movement and no benchmark rAF loop.
      await page.evaluate(()=>scrollTo(0,0));await page.mouse.move(5,5);
      await page.getByPlaceholder('搜索文字').filter({visible:true}).fill('fixture');
      await page.locator('.rb-ai-card--idle button').click();
      await page.locator('.rb-ai-card__halo').waitFor();
      r.checks.loadingAnimation=await page.locator('.rb-ai-card').evaluate(el=>getComputedStyle(el).animationName);
      await page.locator('.rb-ai-card__halo').waitFor({state:'detached'});
      await page.locator('.rb-ai-card').getByText('fixture-00001.pdf').waitFor();
      await page.waitForTimeout(1000);
      r.checks.resultAnimation=await page.locator('.rb-ai-card').evaluate(el=>getComputedStyle(el).animationName);
      assert.ok(r.checks.loadingAnimation.includes('rb-ai-flow'),'loading animation missing');
      assert.equal(r.checks.resultAnimation,label==='candidate'?'none':'rb-ai-flow');
      await page.mouse.move(5,5);
      r.metrics.idle=await measure(page,cdp,false,async()=>{await page.waitForTimeout(10000);});
      if(rep===0)await page.screenshot({path:path.join(out,tag+'-search.png')});
    }
    assert.deepEqual(errors,[],'uncaught browser errors');
    console.log('SAMPLE '+JSON.stringify({label,size,rep,hover:{...r.metrics.hover,frames:undefined},idle:r.metrics.idle,checks:r.checks}));
  }catch(e){r.failure=e.stack||String(e);console.error(tag+' FAIL '+r.failure);if(page)await page.screenshot({path:path.join(out,tag+'-failure.png')}).catch(()=>{});}
  finally{r.errors=errors||[];records.push(r);if(ctx)await ctx.close();}
}
(async()=>{
  fs.mkdirSync(out,{recursive:true});
  const browser=await ({chromium,firefox}[kind]).launch({headless:true});
  const versions={baseline:'http://127.0.0.1:4173',candidate:'http://127.0.0.1:4174'};
  try{for(const size of [100,1000,5000])for(let rep=0;rep<3;rep++)for(const label of rep%2?['candidate','baseline']:['baseline','candidate'])await sample(browser,label,versions[label],size,rep);}
  finally{
    await browser.close();
    const medians=[];
    for(const size of [100,1000,5000])for(const label of Object.keys(versions)){
      const rows=records.filter(r=>r.size===size&&r.label===label&&!r.failure);
      const m=(phase,k)=>median(rows.map(r=>r.metrics[phase]?.[k]));
      const tr=(phase,k)=>median(rows.map(r=>r.metrics[phase]?.trace?.[k]));
      const a={size,label,samples:rows.length,hoverMs:m('hover','elapsed'),hoverMoves:m('hover','moves'),hoverFrame:m('hover','frameP95Ms'),hoverSlow:m('hover','slowFramesPct'),hoverTask:m('hover','taskMs'),hoverLayout:m('hover','layoutMs'),hoverStyle:m('hover','styleMs'),hoverLayouts:m('hover','layoutCount'),hoverPaints:tr('hover','PaintCount'),hoverPaintMs:tr('hover','PaintMs'),hoverTraceThreads:tr('hover','rendererThreads'),idleMs:m('idle','elapsed'),idleTask:m('idle','taskMs'),idleLayout:m('idle','layoutMs'),idleStyle:m('idle','styleMs'),idlePaints:tr('idle','PaintCount'),idlePaintMs:tr('idle','PaintMs'),idleTraceThreads:tr('idle','rendererThreads')};
      medians.push(a);console.log('METRICS '+JSON.stringify(a));
    }
    const report={browser:kind,rate,base:process.env.BASE_SHA,head:process.env.HEAD_SHA,records,medians};
    fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
    const keys=['size','label','samples','hoverFrame','hoverTask','hoverLayout','hoverStyle','hoverLayouts','hoverPaints','hoverPaintMs','idleTask','idlePaints','idlePaintMs'];
    const md=['# Motion benchmark '+kind+' / '+rate+'x','', 'Three alternating pairs per actual directory size; 60 visible-row pointer moves per sample, 10 seconds idle only in 100-row condition. Graph tree deliberately small. CDP timings and trace events are renderer measurements, not physical display or power. Firefox has no CDP counters.','', '| '+keys.join(' | ')+' |','| '+keys.map(()=> '---').join(' | ')+' |',...medians.map(a=>'| '+keys.map(k=>a[k]??'N/A').join(' | ')+' |'),...records.filter(r=>r.failure).map(r=>'FAILED '+r.label+' '+r.size+' '+r.rep+': '+r.failure.split('\n')[0])].join('\n')+'\n';
    fs.writeFileSync(path.join(out,'report.md'),md);if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,md);console.log(md);
  }
  if(records.some(r=>r.failure))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});
