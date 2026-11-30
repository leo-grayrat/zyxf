// Compare production builds using identical synthetic API responses.
const {createRequire}=require('node:module');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {pairedRows}=require('./browser-pairs.cjs');
const checksDir=path.join(__dirname,'browser-checks');
const checks=fs.existsSync(checksDir)?fs.readdirSync(checksDir).filter(name=>name.endsWith('.cjs')).sort().map(name=>require(path.join(checksDir,name))):[];
function checkCandidate(record){
  if(record.label==='candidate')for(const check of checks)check(record);
}
const {chromium,firefox}=createRequire(path.join(process.env.PW_ROOT,'package.json'))('playwright');
const kind=process.env.BROWSER||'chromium', out='browser-results', records=[];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const round=n=>Math.round(n*100)/100;
const median=values=>{
  const a=[...values].filter(Number.isFinite).sort((x,y)=>x-y);
  return a.length?round((a[Math.floor((a.length-1)/2)]+a[Math.ceil((a.length-1)/2)])/2):null;
};
function fixture(size){
  const files=Array.from({length:size},(_,i)=>({
    id:i+1,name:'fixture-'+String(i+1).padStart(5,'0')+'.pdf',ext:'pdf',
    size:1024*(i+1),created_at:'2026-01-01T00:00:00Z',folder_id:Math.floor(i/50)+1
  }));
  const tree=Array.from({length:Math.ceil(size/50)},(_,i)=>({
    id:i+1,name:'Course '+String(i+1).padStart(3,'0'),parent_id:null,
    size:files.slice(i*50,(i+1)*50).reduce((sum,f)=>sum+f.size,0),
    children:[],files:files.slice(i*50,(i+1)*50)
  }));
  return {files,tree};
}
async function setup(browser,url,size,mobile=false,reducedMotion='no-preference',acceptNotice=true){
  const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},
    deviceScaleFactor:1,locale:'zh-CN',reducedMotion,colorScheme:'light'});
  const {files,tree}=fixture(size);
  await ctx.addInitScript(acceptNotice=>{
    if(acceptNotice)localStorage.setItem('usage-notice-v2-agreed','1');
    localStorage.setItem('zyxf_lang','zh');
  },acceptNotice);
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
      const list=folder?.files||[];
      return route.fulfill({json:{folder:folder||{id:0,name:'Home',parent_id:null},folders,files:list,
        items:[...folders.map(f=>({...f,type:'folder'})),...list.map(f=>({...f,type:'file'}))]}});
    }
    if(p==='/api/chat/status')return route.fulfill({json:{enabled:true}});
    if(p==='/api/search')return route.fulfill({json:u.searchParams.get('q')==='Course'
      ? {folders:tree.slice(0,2).map(({files,children,...f})=>({...f,type:'folder'})),files:[]}
      : {folders:[],files:[]}}); 
    if(p==='/api/stats'||p==='/api/stats/heatmap'){
      const days=p.endsWith('/heatmap')?365:30;
      const series=Array.from({length:days},(_,i)=>{
        const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-days+1+i);
        return {date:(d.getMonth()+1)+'/'+d.getDate(),ts:d.getTime(),downloads:i%7,uploads:i%5};
      });
      return route.fulfill({json:p.endsWith('/heatmap')?{days,series}:{
        range:30,today_downloads:1,yesterday_downloads:2,total_downloads:120,
        downloads_7d:20,downloads_prev_7d:18,total_files:size,total_folders:tree.length,
        total_size:files.reduce((n,f)=>n+f.size,0),files_added_7d:5,size_added_7d:5120,
        series,type_breakdown:[{ext:'pdf',count:size,size:1024*size}],
        top_downloads:[],recent_uploads:[],recent_downloads:[]
      }});
    }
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
    page.setDefaultTimeout(10000);
    await page.locator('main li[data-glide-row]').first().waitFor();
    await page.evaluate(()=>document.fonts.ready);
  }};
}
async function measure(page,metrics,name,fn){
  await page.evaluate(()=>{
    const s={frames:[],tasks:[],start:performance.now(),last:null,active:true,observer:null};
    window.__browserSample=s;
    if(PerformanceObserver.supportedEntryTypes?.includes('longtask')){
      s.observer=new PerformanceObserver(list=>s.tasks.push(...list.getEntries().map(x=>x.duration)));
      s.observer.observe({type:'longtask'});
    }
    const tick=t=>{
      if(!s.active)return;
      if(s.last!==null)s.frames.push(t-s.last);
      s.last=t;requestAnimationFrame(tick);
    };
    // Establish a frame timestamp before the interaction can block the thread.
    return new Promise(resolve=>requestAnimationFrame(t=>{
      s.start=performance.now();
      tick(t);
      resolve();
    }));
  });
  try{await fn();}finally{
    const s=await page.evaluate(async()=>{
      const s=window.__browserSample;
      const elapsed=performance.now()-s.start;
      // Close the final frame interval even if the interaction finished before
      // the next rAF. Do not include this measurement-only wait in elapsed.
      await new Promise(resolve=>requestAnimationFrame(resolve));
      s.active=false;
      if(s.observer){
        s.tasks.push(...s.observer.takeRecords().map(x=>x.duration));
        s.observer.disconnect();
      }
      return {frames:s.frames,tasks:s.tasks,supported:!!s.observer,elapsed};
    });
    const a=[...s.frames].sort((x,y)=>x-y);
    metrics[name]={elapsedMs:round(s.elapsed),frameCount:a.length,
      p95FrameMs:a.length?round(a[Math.floor((a.length-1)*.95)]):null,
      slowFramesPct:a.length?round(100*a.filter(x=>x>25).length/a.length):null,
      maxFrameMs:a.length?round(a.at(-1)):null,
      longTaskMs:s.supported?round(s.tasks.reduce((x,y)=>x+y,0)):null};
  }
}
async function panelState(page,open){
  await page.waitForFunction(open=>{
    const panel=document.querySelector('#staggered-menu-panel'),wrapper=document.querySelector('.staggered-menu-wrapper');
    if(!panel||!wrapper||wrapper.hasAttribute('data-open')!==open)return false;
    const r=panel.getBoundingClientRect(),opacity=Number(getComputedStyle(panel).opacity);
    if(open)return opacity>.95&&Math.abs(r.right-innerWidth)<3;
    return [panel,...document.querySelectorAll('.sm-prelayer')].every(el=>{
      const rect=el.getBoundingClientRect();
      return Number(getComputedStyle(el).opacity)<.05||rect.left>=innerWidth-2||rect.right<=2;
    });
  },open,{timeout:10000});
}
async function shot(page,tag,name){
  await page.screenshot({path:path.join(out,tag+'-'+name+'.png')});
}
async function desktop(browser,label,url,size,rep){
  const tag=label+'-'+size+'-'+rep,r={label,size,rep,metrics:{},checks:{},errors:[]};
  let ctx,page,errors;
  try{
    const s=await setup(browser,url,size);({ctx,page,errors}=s);await s.ready();
    const m=r.metrics,c=r.checks,toggle=page.locator('.sm-toggle'),rows=page.locator('main li[data-glide-row]');
    await measure(page,m,'firstMenu',async()=>{
      const start=Date.now();await toggle.click();await panelState(page,true);
      c.menuPanelMs=Date.now()-start;await page.waitForTimeout(1100);
    });
    assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    if(rep===0)await shot(page,tag,'menu');
    await toggle.click();await panelState(page,false);
    await measure(page,m,'rapidMenu',async()=>{
      for(let i=0;i<6;i++){await toggle.click({force:true});await page.waitForTimeout(70);}
      await panelState(page,false);
    });
    c.rapidMenu=true;
    console.log(tag+' menu OK; opening first folder');
    await rows.filter({hasText:'Course 001'}).click();
    await page.waitForURL('**/folder/1');
    await rows.filter({hasText:'fixture-00001.pdf'}).waitFor();
    await measure(page,m,'hover50',async()=>{
      for(let i=0;i<50;i++)await rows.nth(i).hover({force:true});
      await page.waitForTimeout(250);
    });
    console.log(tag+' hover complete; checking alignment');
    c.highlight=await rows.nth(49).evaluate(row=>{
      const bar=row.parentElement.querySelector(':scope > span[aria-hidden]');
      const a=row.getBoundingClientRect(),b=bar.getBoundingClientRect();
      return {dx:Math.abs(a.left-b.left),dy:Math.abs(a.top-b.top),dw:Math.abs(a.width-b.width),
        dh:Math.abs(a.height-b.height),opacity:Number(getComputedStyle(bar).opacity)};
    });
    assert.ok(c.highlight.dx<3&&c.highlight.dy<3&&c.highlight.dw<3&&c.highlight.dh<3&&c.highlight.opacity>.9,'highlight not aligned');
    if(rep===0)await shot(page,tag,'list');
    await page.evaluate(()=>scrollTo(0,0));
    await page.getByRole('button',{name:'收起图谱'}).click();
    await measure(page,m,'collapsedNavigation',async()=>{
      for(let i=0;i<3;i++){
        await page.goBack();await page.waitForURL(url+'/');
        await rows.filter({hasText:'Course 002'}).click();await page.waitForURL('**/folder/2');
        await rows.filter({hasText:'fixture-00051.pdf'}).waitFor();
      }
      await page.waitForTimeout(450);
    });
    console.log(tag+' collapsed navigation complete');
    c.hiddenGraphNodes=await page.locator('.kg-graph g[data-node]').count();
    await page.getByRole('button',{name:'展开图谱'}).click();
    await page.locator('.kg-graph g[data-node]').first().waitFor();
    await page.getByRole('button',{name:'放大当前图谱'}).click();
    await page.waitForFunction(()=>document.querySelectorAll('.kg-graph').length===2);
    await page.locator('.kg-graph').last().locator('g[data-node]').first().waitFor();
    await page.getByRole('button',{name:'关闭',exact:true}).click();
    c.localGraph=true;
    if(size<=1000){
      let workerStarts=0;
      const onWorker=()=>workerStarts++;
      page.on('worker',onWorker);
      await measure(page,m,'fullGraph',async()=>{
        await page.getByRole('button',{name:'查看全库图谱'}).click();
        await page.waitForFunction(n=>document.querySelectorAll('.kg-graph').length===2&&document.querySelectorAll('.kg-graph')[1].querySelectorAll('g[data-node]').length===n,size+Math.ceil(size/50)+1,{timeout:60000});
        await page.waitForTimeout(350);
      });
      if(rep===0)await shot(page,tag,'graph');
      await page.getByRole('button',{name:'关闭',exact:true}).click();
      c.fullGraph=true;
      c.fullGraphWorkers=workerStarts;
      await measure(page,m,'reopenGraph',async()=>{
        await page.getByRole('button',{name:'查看全库图谱'}).click();
        await page.waitForFunction(n=>document.querySelectorAll('.kg-graph').length===2&&document.querySelectorAll('.kg-graph')[1].querySelectorAll('g[data-node]').length===n,size+Math.ceil(size/50)+1,{timeout:60000});
      });
      c.reopenGraphWorkers=workerStarts;
      await page.getByRole('button',{name:'关闭',exact:true}).click();
      page.off('worker',onWorker);
    }
    console.log(tag+' graph complete; testing search');
    await page.getByPlaceholder('搜索文字').filter({visible:true}).fill('fixture');
    await page.locator('.rb-ai-card--idle button').click();
    await page.locator('.rb-ai-card__halo').waitFor();
    await page.locator('.rb-ai-card__halo').waitFor({state:'detached'});
    await page.locator('.rb-ai-card').getByText('fixture-00001.pdf').waitFor();
    c.resultAnimation=await page.locator('.rb-ai-card').evaluate(el=>getComputedStyle(el).animationName);
    c.aiResult=true;
    if(rep===0)await shot(page,tag,'search');
    assert.deepEqual(errors,[],'uncaught browser errors');
    checkCandidate(r);
  }catch(e){r.failure=e.stack||String(e);console.error(tag+' '+r.failure);if(page)await shot(page,tag,'failure').catch(()=>{});}
  finally{r.errors=errors||[];records.push(r);if(ctx)await ctx.close();}
}
async function mobile(browser,label,url,reducedMotion){
  const tag=label+'-mobile-'+reducedMotion,r={label,scenario:'mobile',reducedMotion,checks:{},metrics:{},errors:[]};
  let ctx,page,errors;
  try{
    const s=await setup(browser,url,100,true,reducedMotion);({ctx,page,errors}=s);await s.ready();
    const toggle=page.locator('.sm-toggle');
    await toggle.click();await panelState(page,true);await shot(page,tag,'menu');
    r.checks.transition=await page.locator('#staggered-menu-panel').evaluate(el=>getComputedStyle(el).transitionDuration);
    await toggle.click();await panelState(page,false);r.checks.closed=true;
    assert.deepEqual(errors,[]);
    checkCandidate(r);
  }catch(e){r.failure=e.stack||String(e);console.error(tag+' '+r.failure);if(page)await shot(page,tag,'failure').catch(()=>{});}
  finally{r.errors=errors||[];records.push(r);if(ctx)await ctx.close();}
}
// Integration-only checks, separated from timed comparison.
async function integration(browser,url,mobileView=false){
  const tag='candidate-integration-'+(mobileView?'mobile':'desktop');
  const r={label:'candidate',scenario:tag,checks:{},metrics:{},errors:[]};
  let ctx,page,errors;
  try{
    const s=await setup(browser,url,100,mobileView,'no-preference',false);({ctx,page,errors}=s);
    await s.ready();
    const notice=page.getByRole('dialog',{name:'使用须知'});
    await notice.waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await notice.isVisible(),true,'mandatory notice closed on Escape');
    assert.ok(await notice.evaluate(el=>el.matches(':modal')),'notice not in top layer');
    await notice.getByRole('button',{name:/我已阅读并同意/}).click();
    await notice.waitFor({state:'detached'});
    r.checks.notice=true;
    const toggle=page.locator('.sm-toggle');
    await toggle.click();await panelState(page,true);
    await page.getByRole('button',{name:'设置',exact:true}).click();
    const settings=page.getByRole('dialog',{name:'设置'});
    await settings.waitFor();
    assert.ok(await settings.evaluate(el=>el.matches(':modal')&&el.contains(document.activeElement)),'settings focus not inside modal');
    await settings.getByRole('button',{name:'外观',exact:true}).click();
    const lang=settings.getByRole('combobox',{name:'语言'});
    await lang.waitFor();
    assert.equal(await lang.evaluate(el=>el.tagName),'SELECT');
    await lang.selectOption('en');
    await page.waitForFunction(()=>localStorage.getItem('zyxf_lang')==='en');
    await page.waitForFunction(()=>document.documentElement.lang.startsWith('en'));
    await page.locator('.settings-card select.settings-lang-value').selectOption('zh');
    await page.waitForFunction(()=>localStorage.getItem('zyxf_lang')==='zh' && document.documentElement.lang.startsWith('zh'));
    await shot(page,tag,'settings');
    if(!mobileView){
      await settings.getByRole('button',{name:'暗色',exact:true}).click();
      await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
      await shot(page,tag,'settings-dark');
      await settings.getByRole('button',{name:'亮色',exact:true}).click();
    }
    for(let i=0;i<12;i++){
      await page.keyboard.press('Tab');
      assert.ok(await settings.evaluate(el=>el.contains(document.activeElement)||document.activeElement===document.body),'focus escaped modal');
    }
    if(mobileView)await settings.locator('.settings-close').click();
    await settings.getByRole('button',{name:'AI 搜索配置',exact:true}).click();
    await settings.getByRole('radio',{name:'使用自定义配置'}).check();
    const protocol=settings.getByRole('combobox',{name:'API 协议'});
    await protocol.selectOption('openai-responses');
    assert.equal(await protocol.inputValue(),'openai-responses');
    await shot(page,tag,'protocol');
    await page.keyboard.press('Escape');
    await settings.waitFor({state:'detached'});
    r.checks.settings=true;
    if(!mobileView){
      const input=page.getByPlaceholder('搜索文字').filter({visible:true});
      await input.fill('Course');
      const results=page.locator('[data-search-result]');
      await results.nth(1).waitFor();
      await input.press('ArrowDown');
      assert.ok(await results.first().evaluate(el=>el===document.activeElement));
      await page.keyboard.press('ArrowDown');
      assert.ok(await results.nth(1).evaluate(el=>el===document.activeElement));
      await shot(page,tag,'search-keyboard');
      await page.keyboard.press('Escape');
      await page.locator('.rb-search-dropdown').waitFor({state:'detached'});
      assert.ok(await input.evaluate(el=>el===document.activeElement));
      r.checks.searchKeyboard=true;
      await page.goto(url+'/dashboard',{waitUntil:'domcontentloaded'});
      const chart=page.locator('.insight-chart-stage canvas');
      await chart.waitFor();
      assert.ok(await chart.evaluate(el=>el.width>0&&el.height>0));
      await page.locator('.insight-chart-stage ul.sr-only li').first().waitFor({state:'attached'});
      assert.equal(await page.locator('.insight-chart-stage ul.sr-only li').count(),30);
      await shot(page,tag,'chart');
      r.checks.chart=true;
    }
    assert.deepEqual(errors,[]);
  }catch(e){r.failure=e.stack||String(e);console.error(tag+' '+r.failure);if(page)await shot(page,tag,'failure').catch(()=>{});}
  finally{r.errors=errors||[];records.push(r);if(ctx)await ctx.close();}
}
(async()=>{
  fs.mkdirSync(out,{recursive:true});
  const browser=await ({chromium,firefox}[kind]).launch({headless:true});
  const versions={baseline:'http://127.0.0.1:4173',candidate:'http://127.0.0.1:4174'};
  try{
    for(const size of [100,1000,5000])for(let rep=0;rep<(size===1000?3:1);rep++)
      for(const label of rep%2?['candidate','baseline']:['baseline','candidate'])
        await desktop(browser,label,versions[label],size,rep);
    for(const label of Object.keys(versions)){
      await mobile(browser,label,versions[label],'no-preference');
      await mobile(browser,label,versions[label],'reduce');
    }
    await integration(browser,versions.candidate,false);
    await integration(browser,versions.candidate,true);
  }finally{
    await browser.close();
    const summary={browser:kind,base:process.env.BASE_SHA,head:process.env.HEAD_SHA,records,medians:{}};
    const lines=['# Browser comparison: '+kind,'','Synthetic fixture: 50 files per folder; full graph at 100/1000 only. rAF is a responsiveness proxy, not display FPS. Firefox may not expose Long Tasks API. No absolute FPS threshold. Partial measurements from failed runs are diagnostic only, not valid paired results.','','| Files | Revision | Samples | Menu panel ms | Hover p95 frame ms | Hidden navigation long tasks ms | Full graph long tasks ms | Reopen graph elapsed ms |','|---:|---|---:|---:|---:|---:|---:|---:|'];
    for(const size of [100,1000,5000]){
      summary.medians[size]={};
      for(const label of Object.keys(versions)){
        const attempted=records.filter(r=>r.size===size&&r.label===label).length;
        const rows=pairedRows(records,size,label);
        const complete=rows.length;
        const metrics={};
        for(const name of new Set(rows.flatMap(r=>Object.keys(r.metrics)))){
          metrics[name]={};
          for(const key of Object.keys(rows.find(r=>r.metrics[name]).metrics[name]))metrics[name][key]=median(rows.map(r=>r.metrics[name]?.[key]));
        }
        const v={samples:complete,attempted,menuPanelMs:median(rows.map(r=>r.checks.menuPanelMs)),metrics};
        summary.medians[size][label]=v;
        lines.push('| '+[size,label,v.samples,v.menuPanelMs,v.metrics.hover50?.p95FrameMs,v.metrics.collapsedNavigation?.longTaskMs,v.metrics.fullGraph?.longTaskMs,v.metrics.reopenGraph?.elapsedMs].map(x=>x??'N/A').join(' | ')+' |');
      }
    }
    for(const r of records.filter(r=>r.scenario?.startsWith('candidate-integration')))lines.push('',r.scenario+': '+(r.failure?'FAIL':'PASS')+' '+JSON.stringify(r.checks));
    for(const r of records.filter(r=>r.failure))lines.push('','FAILED '+r.label+' '+(r.size||r.scenario)+': '+r.failure.split('\n')[0]);
    fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(summary,null,2));
    const md=lines.join('\n')+'\n';
    fs.writeFileSync(path.join(out,'report.md'),md);
    if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,md);
    console.log(md);
  }
  if(records.some(r=>r.failure))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
