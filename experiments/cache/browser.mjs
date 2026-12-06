import {createRequire} from 'node:module';
import fs from 'node:fs';
const require=createRequire(process.env.PW_ROOT+'/package.json');
const {chromium}=require('playwright');
const n=Number(process.env.SIZE),rows=[],browser=await chromium.launch({headless:true});
const urls={baseline:'http://127.0.0.1:4173/cache-bench.html',candidate:'http://127.0.0.1:4174/cache-bench.html'};
async function metrics(cdp){const r=await cdp.send('Performance.getMetrics');return Object.fromEntries(r.metrics.map(x=>[x.name,x.value]));}
async function heap(cdp){await cdp.send('HeapProfiler.collectGarbage');return (await cdp.send('Runtime.getHeapUsage')).usedSize;}
try{
  for(let rep=0;rep<3;rep++)for(const label of rep%2?['candidate','baseline']:['baseline','candidate']){
    const ctx=await browser.newContext(),page=await ctx.newPage();const cdp=await ctx.newCDPSession(page);await cdp.send('Performance.enable');
    try{
      await page.clock.install();await page.goto(urls[label]);await page.waitForFunction(()=>!!window.bench);
      const h0=await heap(cdp),m0=await metrics(cdp);
      const start=performance.now();
      const browse=await page.evaluate(n=>window.bench.browse(n),n);
      const wallMs=performance.now()-start,m1=await metrics(cdp),h1=await heap(cdp);
      if(browse.requests!==n||browse.immediate!==0)throw Error('unexpected cold navigation '+JSON.stringify(browse));
      const warm=await page.evaluate(n=>window.bench.revisit(n-1),n);
      await page.clock.fastForward(301000);await page.waitForTimeout(100);
      const h2=await heap(cdp),afterIdle=await page.evaluate(()=>window.bench.stats());
      const after=await page.evaluate(n=>window.bench.revisit(n-1),n);
      await page.evaluate(()=>window.bench.reset());const h3=await heap(cdp);
      const r={label,rep,n,browse,wallMs,taskMs:(m1.TaskDuration-m0.TaskDuration)*1000,heapStart:h0,heapAfterBrowse:h1,heapAfterIdle:h2,heapAfterReset:h3,warm,afterIdle,after};
      rows.push(r);console.log('CACHE_SAMPLE '+JSON.stringify(r));
      if(!warm.immediate)throw Error('expected instant warm return');
      if(label==='candidate'&&afterIdle.cacheEntries!==0)throw Error('inactive cache not collected');
    }finally{await ctx.close();}
  }
}finally{await browser.close();fs.mkdirSync('experiment-results',{recursive:true});fs.writeFileSync('experiment-results/cache-'+n+'.json',JSON.stringify(rows,null,2));}
