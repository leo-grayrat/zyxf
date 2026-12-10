import fs from 'node:fs';
import {createRequire,SourceMap} from 'node:module';
const require=createRequire(process.env.PW_ROOT+'/package.json');
const {chromium}=require('playwright');
const group=process.env.GROUP;
const browser=await chromium.launch({headless:true});
const variants=[{label:'self',port:4173,params:{gc:'ttl'}},{label:'library',port:4174,params:{scheduler:'micro'}},{label:'library-no-share',port:4174,params:{scheduler:'micro',share:'off'}}];
const rows=[];fs.mkdirSync('experiment-results',{recursive:true});
const med=a=>a.sort((a,b)=>a-b)[Math.floor(a.length/2)];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function metrics(cdp){return Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]));}
const sources=new Map();
function resolve(node,port){
 const f=node.callFrame,raw=f.url||'',fn=f.functionName||'(anonymous)';
 if(!raw.includes('/assets/')||!raw.endsWith('.js'))return {file:raw||fn,fn};
 const filename=raw.split('/').at(-1),dir=port===4173?'dist-cache-baseline':'dist-cache-candidate',path='frontend/'+dir+'/assets/'+filename+'.map';
 let map=sources.get(path);if(!map){try{map=new SourceMap(JSON.parse(fs.readFileSync(path,'utf8')))}catch{map=false}sources.set(path,map)}
 const loc=map&&map.findEntry(f.lineNumber,f.columnNumber);
 return {file:loc?.originalSource||raw,fn:loc?.name||fn,line:loc?.originalLine};
}
function category(file){if(file.includes('@tanstack'))return 'TanStack Query';if(/node_modules\/(react-dom|react|scheduler)\//.test(file))return 'React';if(file.includes('/data/resource.js'))return 'resource adapter';if(file.includes('cache-bench.jsx'))return 'harness';if(file.startsWith('('))return file;return 'other JS/native'}
function summarize(profile,port){
 const byId=new Map(profile.nodes.map(n=>[n.id,n])),parents=new Map();for(const n of profile.nodes)for(const child of n.children||[])parents.set(child,n.id);
 const leaf={},stack={},functions={};
 for(let i=0;i<(profile.samples||[]).length;i++){
   const id=profile.samples[i],n=byId.get(id);if(!n)continue;const ms=(profile.timeDeltas?.[i]||0)/1000;
   const loc=resolve(n,port),cat=category(loc.file);leaf[cat]=(leaf[cat]||0)+ms;
   const key=loc.file+'::'+loc.fn+':'+(loc.line??'');functions[key]=(functions[key]||0)+ms;
   const cats=new Set();for(let j=id;j&&byId.has(j);j=parents.get(j))cats.add(category(resolve(byId.get(j),port).file));for(const k of cats)stack[k]=(stack[k]||0)+ms;
 }
 return {samples:profile.samples?.length||0,leaf,stack,top:Object.entries(functions).sort((a,b)=>b[1]-a[1]).slice(0,25)};
}
function data(n,revision,sort){
 const files=Array.from({length:n},(_,i)=>({id:i+1,name:i===0&&revision?'changed-'+revision+'.pdf':'课程资料-'+i+'.pdf',ext:'pdf',size:1024*(i+1),created_at:'2026-11-01T00:00:00Z',folder_id:1}));
 return {folders:[],files,...(sort==='manual'?{items:files.map(f=>({...f,type:'file'}))}:{})};
}
function tree(n){return {tree:Array.from({length:Math.ceil(n/20)},(_,i)=>({id:i+1,name:'目录'+i,children:[],files:Array.from({length:Math.min(20,n-i*20)},(_,j)=>({id:i*20+j+1,name:'资料'+(i*20+j)+'.pdf',ext:'pdf',size:1024}))})),files:[]}}
async function runProfile(v,rep){
 const ctx=await browser.newContext(),page=await ctx.newPage(),cdp=await ctx.newCDPSession(page);
 try{
   await cdp.send('Performance.enable');await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:100});
   await page.goto('http://127.0.0.1:'+v.port+'/cache-bench.html?'+new URLSearchParams(v.params));
   await page.waitForFunction(()=>!!window.bench);await page.evaluate(()=>window.bench.browse(300));await page.evaluate(()=>window.bench.reset());
   // Reload resets harness counters and warm-up entries; V8 may not preserve JIT across reload.
   await page.reload();await page.waitForFunction(()=>!!window.bench);
   const m0=await metrics(cdp);await cdp.send('Profiler.start');const result=await page.evaluate(()=>window.bench.browse(5000));const {profile}=await cdp.send('Profiler.stop');const m1=await metrics(cdp);
   if(result.requests!==5000||result.renders!==10000)throw Error('wrong workload '+JSON.stringify(result));
   const summary=summarize(profile,v.port);
   fs.writeFileSync('experiment-results/'+v.label+'-'+rep+'.cpuprofile',JSON.stringify(profile));
   const row={group:'profile',label:v.label,rep,taskMs:(m1.TaskDuration-m0.TaskDuration)*1000,elapsedMs:result.elapsedMs,...summary};rows.push(row);console.log('PROFILE '+JSON.stringify(row));
 }finally{await ctx.close()}
}
async function runActual(v,rep,test){
 const ctx=await browser.newContext(),page=await ctx.newPage(),cdp=await ctx.newCDPSession(page);
 let requests=0,revision=0;
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 try{
   await page.route('**/api/folders/**',async route=>{
     const url=new URL(route.request().url());
     if(test.scenario==='graph'&&url.pathname.endsWith('/tree')){requests++;await route.fulfill({json:tree(test.n)});}
     else if(url.pathname.endsWith('/contents')){const sort=url.searchParams.get('sort');requests++;await route.fulfill({json:data(test.n,revision,sort)});}
     else await route.fulfill({status:404,body:'unexpected route'});
   });
   await cdp.send('Performance.enable');
   await page.goto('http://127.0.0.1:'+v.port+'/cache-actual.html?'+new URLSearchParams({...v.params,size:test.n,scenario:test.scenario,sort:test.sort||'manual'}));
   await page.waitForFunction(()=>!!window.actual);await page.evaluate(()=>window.actual.mount());
   await sleep(100);const initial=await page.evaluate(()=>window.actual.counts()),initialRequests=requests;
   const m0=await metrics(cdp);const start=performance.now();
   for(let i=1;i<=test.rounds;i++){
     revision=test.changed?i:0;const before=requests;
     const response=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith(test.scenario==='graph'?'/tree':'/contents')&&r.ok());
     await page.evaluate(()=>window.actual.trigger());
     await (await response).finished();
     for(let k=0;requests===before&&k<500;k++)await sleep(5);
     if(requests!==before+1)throw Error('expected one request: '+before+' -> '+requests);
     // route fulfillment and React updates complete before sampling; identical data may not rerender.
     await sleep(50);
     await page.evaluate(name=>window.actual.settle(name),test.changed?'changed-'+revision+'.pdf':null);
   }
   const wallMs=performance.now()-start,m1=await metrics(cdp),end=await page.evaluate(()=>window.actual.counts());
   if(errors.length)throw Error(errors.join('\n'));if(requests-initialRequests!==test.rounds)throw Error('request mismatch');
   const delta=Object.fromEntries(Object.keys(end).map(k=>[k,end[k]-initial[k]]));
   const row={group:'actual',label:v.label,rep,...test,requests:requests-initialRequests,initial,delta,wallMs,taskMs:(m1.TaskDuration-m0.TaskDuration)*1000,layoutMs:(m1.LayoutDuration-m0.LayoutDuration)*1000,scriptMs:(m1.ScriptDuration-m0.ScriptDuration)*1000};
   rows.push(row);console.log('ACTUAL '+JSON.stringify(row));await page.evaluate(()=>window.actual.stop());
 }finally{await ctx.close()}
}
try{
 if(group==='profile'){for(let rep=0;rep<3;rep++)for(const v of rep%2?[variants[1],variants[0]]:variants.slice(0,2))await runProfile(v,rep);}
 else{
   const n=Number(group.split('-')[1]||0);
   const tests=group==='graph'?[{scenario:'graph',n:1000,rounds:5,changed:false}]:['manual','name'].flatMap(sort=>[false,true].map(changed=>({scenario:'list',n,sort,changed,rounds:n===5000?3:8})));
   for(const test of tests)for(let rep=0;rep<3;rep++)for(const v of (rep%2?[...variants].reverse():variants))await runActual(v,rep,test);
 }
}finally{await browser.close();fs.writeFileSync('experiment-results/'+group+'.json',JSON.stringify(rows,null,2));}
