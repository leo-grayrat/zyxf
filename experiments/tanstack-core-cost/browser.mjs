import fs from 'node:fs';
import {createRequire,SourceMap} from 'node:module';
const require=createRequire(process.env.PW_ROOT+'/package.json');
const {chromium}=require('playwright');
const browser=await chromium.launch({headless:true});
const group=process.env.GROUP,rows=[];
const variants=['original','hash','defaults','context','notify','promise','all'];
const cases=group==='profile'?[{n:20000,rounds:3,cases:[{variant:'original',mode:'fetch',profile:true}]}]:
 group==='layers'?[{n:5000,rounds:7,cases:['self','direct','retryer','defaults','build','prebuilt','fetch'].map(mode=>({variant:'original',mode}))},{n:5000,rounds:7,cases:['self','build','prebuilt','fetch'].map(mode=>({variant:'original',mode,gc:'infinite'}))}]:
 group==='probe'?[{n:1000,rounds:1,cases:[{variant:'original',mode:'fetch',probe:true},{variant:'original',mode:'fetch',gc:'infinite',probe:true}]}]:
 [{n:5000,rounds:9,cases:variants.map(variant=>({variant,mode:'fetch'}))}];
const maps=new Map();
function source(node,variant){
 const f=node.callFrame;if(!f.url?.endsWith('/'+variant+'.js'))return {file:f.url||f.functionName,fn:f.functionName||'(anonymous)'};
 if(!maps.has(variant))maps.set(variant,new SourceMap(JSON.parse(fs.readFileSync('core-dist/'+variant+'.js.map','utf8'))));
 const x=maps.get(variant).findEntry(f.lineNumber,f.columnNumber);
 return {file:x.originalSource||f.url,fn:x.name||f.functionName||'(anonymous)',line:x.originalLine};
}
function profileSummary(p,variant){
 const ids=new Map(p.nodes.map(n=>[n.id,n])),byFile={},byFn={};
 for(let i=0;i<p.samples.length;i++){const node=ids.get(p.samples[i]),loc=source(node,variant),ms=(p.timeDeltas[i]||0)/1000;const key=loc.file+'::'+loc.fn+':'+(loc.line??'');byFile[loc.file]=(byFile[loc.file]||0)+ms;byFn[key]=(byFn[key]||0)+ms;}
 return {samples:p.samples.length,files:Object.entries(byFile).sort((a,b)=>b[1]-a[1]).slice(0,30),functions:Object.entries(byFn).sort((a,b)=>b[1]-a[1]).slice(0,40)};
}
async function metrics(cdp){return Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]));}
async function heap(cdp){await cdp.send('HeapProfiler.collectGarbage');return (await cdp.send('Runtime.getHeapUsage')).usedSize;}
fs.mkdirSync('experiment-results',{recursive:true});
try{for(const t of cases)for(let rep=0;rep<t.rounds;rep++){
 const off=rep%t.cases.length,order=[...t.cases.slice(off),...t.cases.slice(0,off)];if(rep%2)order.reverse();
 for(const v of order){const ctx=await browser.newContext(),page=await ctx.newPage(),cdp=await ctx.newCDPSession(page);
  try{
   await cdp.send('Performance.enable');if(v.profile){await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:100});}
   const url='http://127.0.0.1:4173/'+v.variant+'.html?'+new URLSearchParams({mode:v.mode,gc:v.gc||'finite'});
   // Self benchmark enables the same five-minute expiry as #64 unless infinite.
   await page.goto(url+(v.mode==='self'&&v.gc!=='infinite'?'&gc=ttl':''));
   await page.waitForFunction(()=>window.ready===true);
   await page.evaluate(n=>window.prepare(n),t.n);
   if(v.mode==='prebuilt')await page.evaluate(n=>window.preload(n),t.n);
   if(v.probe)await page.evaluate(()=>window.probe());
   const h0=await heap(cdp),m0=await metrics(cdp);
   if(v.profile)await cdp.send('Profiler.start');
   const r=await page.evaluate(n=>window.run(n),t.n);
   let profile=null;if(v.profile){const p=(await cdp.send('Profiler.stop')).profile;profile=profileSummary(p,v.variant);fs.writeFileSync('experiment-results/core-'+rep+'.cpuprofile',JSON.stringify(p));}
   const m1=await metrics(cdp),h1=await heap(cdp);
   const row={group,rep,n:t.n,...v,gc:v.gc||'finite',...r,taskMs:(m1.TaskDuration-m0.TaskDuration)*1000,heapDelta:h1-h0,profile};rows.push(row);console.log('CORE '+JSON.stringify(row));
   await page.evaluate(()=>window.cleanup());
  }finally{await ctx.close()}
 }
}}finally{await browser.close();fs.writeFileSync('experiment-results/'+group+'.json',JSON.stringify(rows,null,2))}
