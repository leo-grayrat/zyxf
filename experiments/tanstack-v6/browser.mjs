import fs from 'node:fs';
import {createRequire,SourceMap} from 'node:module';
const {chromium}=createRequire(process.env.PW_ROOT+'/package.json')('playwright');
const group=process.env.GROUP,browser=await chromium.launch({headless:true});
const variants=[{label:'self',version:'old',self:true},{label:'v5.107.1',version:'old'},{label:'v5-main',version:'main'},{label:'v6',version:'v6'},{label:'v6-split',version:'v6-split'}];
const cases=group==='core'?[{n:5000,reps:9,gc:'finite',variants},{n:5000,reps:9,gc:'infinite',variants}]:
 group==='ui'?[{n:5000,reps:7,gc:'finite',ui:true,variants}]:
 group==='probe'?[{n:1000,reps:1,gc:'finite',probe:true,variants:variants.slice(1)}]:
 [{n:20000,reps:3,gc:'finite',profile:true,variants:variants.slice(1)}];
const rows=[],maps=new Map();fs.mkdirSync('experiment-results',{recursive:true});
async function metrics(cdp){return Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]));}
async function heap(cdp){await cdp.send('HeapProfiler.collectGarbage');return (await cdp.send('Runtime.getHeapUsage')).usedSize;}
function summarize(profile,v){
 if(!maps.has(v))maps.set(v,new SourceMap(JSON.parse(fs.readFileSync('version-dist/'+v+'.js.map','utf8'))));
 const map=maps.get(v),ids=new Map(profile.nodes.map(n=>[n.id,n])),files={},functions={};
 for(let i=0;i<profile.samples.length;i++){
  const f=ids.get(profile.samples[i]).callFrame,loc=f.url?.endsWith('/'+v+'.js')?map.findEntry(f.lineNumber,f.columnNumber):{};
  const file=loc.originalSource||f.url||f.functionName||'(anonymous)',fn=loc.name||f.functionName||'(anonymous)',name=file+'::'+fn+':'+(loc.originalLine??''),ms=(profile.timeDeltas[i]||0)/1000;
  files[file]=(files[file]||0)+ms;functions[name]=(functions[name]||0)+ms;
 }
 const top=x=>Object.entries(x).sort((a,b)=>b[1]-a[1]).slice(0,35);
 return {samples:profile.samples.length,files:top(files),functions:top(functions)};
}
try{for(const t of cases)for(let rep=0;rep<t.reps;rep++){
 const off=rep%t.variants.length,order=[...t.variants.slice(off),...t.variants.slice(0,off)];if(rep%2)order.reverse();
 for(const v of order){
  const ctx=await browser.newContext(),page=await ctx.newPage(),cdp=await ctx.newCDPSession(page);
  try{
   await cdp.send('Performance.enable');
   if(t.profile){await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:100});}
   const params=new URLSearchParams({self:v.self?'1':'0',ui:t.ui?'1':'0',gc:v.self&&t.gc==='finite'?'ttl':t.gc,scheduler:v.version==='old'||v.version==='main'?'micro':'default'});
   await page.goto('http://127.0.0.1:4173/'+v.version+'.html?'+params);
   await page.waitForFunction(()=>window.ready===true);
   await page.evaluate(n=>window.prepare(n),t.n);
   if(t.probe)await page.evaluate(()=>window.probe());
   const h0=await heap(cdp),m0=await metrics(cdp);
   if(t.profile)await cdp.send('Profiler.start');
   const r=await page.evaluate(n=>window.run(n),t.n);
   let profile=null;if(t.profile){const p=(await cdp.send('Profiler.stop')).profile;profile=summarize(p,v.version);fs.writeFileSync('experiment-results/'+v.version+'-'+rep+'.cpuprofile',JSON.stringify(p))}
   const m1=await metrics(cdp),h1=await heap(cdp);
   const row={group,rep,label:v.label,gc:t.gc,n:t.n,...r,taskMs:(m1.TaskDuration-m0.TaskDuration)*1000,heapDelta:h1-h0,profile};
   rows.push(row);console.log('VERSION '+JSON.stringify(row));
   await page.evaluate(()=>window.cleanup());
  }finally{await ctx.close()}
 }
}}finally{await browser.close();fs.writeFileSync('experiment-results/'+group+'.json',JSON.stringify(rows,null,2))}
