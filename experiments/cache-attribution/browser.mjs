import {createRequire} from 'node:module';
import fs from 'node:fs';
const require=createRequire(process.env.PW_ROOT+'/package.json');
const {chromium}=require('playwright');
const group=process.env.GROUP,rows=[],browser=await chromium.launch({headless:true});
const all=[
 {label:'self',port:4173},{label:'self-ttl',port:4173,gc:'ttl'},
 {label:'library',port:4174},{label:'library-infinite',port:4174,gc:'infinite'},
 {label:'library-observed',port:4174,scheduler:'observed'},{label:'library-micro',port:4174,scheduler:'micro'},
 {label:'library-micro-infinite',port:4174,scheduler:'micro',gc:'infinite'},
 {label:'library-native',port:4174,native:1},{label:'library-no-share',port:4174,share:'off'}
];
const pick=(...labels)=>all.filter(v=>labels.includes(v.label));
const cases=group==='cold1000'?[{n:1000,variants:all},{n:1000,fake:true,variants:pick('self','library','library-micro','library-infinite')}]:
group==='cold5000'?[{n:5000,variants:pick('self','self-ttl','library','library-infinite','library-micro','library-micro-infinite','library-native')}]:
group==='repeat'?[{n:30,scenario:'repeat',variants:pick('self','library','library-no-share','library-micro','library-native')}]:
[20,100,300].map(delay=>({n:20,delay,variants:pick('self','library','library-micro')}));
async function metrics(cdp){const r=await cdp.send('Performance.getMetrics');return Object.fromEntries(r.metrics.map(x=>[x.name,x.value]));}
async function heap(cdp){await cdp.send('HeapProfiler.collectGarbage');return (await cdp.send('Runtime.getHeapUsage')).usedSize;}
try{
 for(const test of cases)for(let rep=0;rep<3;rep++){
   // Rotate and reverse so variant does not always occupy the same slot.
   const v=test.variants,shift=rep%v.length,order=[...v.slice(shift),...v.slice(0,shift)];if(rep%2)order.reverse();
   for(const {label,port,...params} of order){
     const ctx=await browser.newContext(),page=await ctx.newPage(),cdp=await ctx.newCDPSession(page);
     try{
       await cdp.send('Performance.enable');
       if(test.fake)await page.clock.install();
       const query=new URLSearchParams({...params,delay:String(test.delay||0),scenario:test.scenario||'cold'});
       await page.goto('http://127.0.0.1:'+port+'/cache-bench.html?'+query);
       await page.waitForFunction(()=>!!window.bench);
       const h0=await heap(cdp),m0=await metrics(cdp);
       const start=performance.now();const browse=await page.evaluate(n=>window.bench.browse(n),test.n);const wallMs=performance.now()-start;
       const m1=await metrics(cdp),h1=await heap(cdp);
       if(browse.requests!==test.n)throw Error('wrong request count '+JSON.stringify(browse));
       if(test.scenario!=='repeat'&&browse.immediate!==0)throw Error('unexpected warm visit');
       const row={group,rep,label,n:test.n,fake:!!test.fake,delay:test.delay||0,scenario:test.scenario||'cold',wallMs,taskMs:(m1.TaskDuration-m0.TaskDuration)*1000,heapStart:h0,heapAfter:h1,...browse};
       rows.push(row);console.log('ABLATION '+JSON.stringify(row));
       await page.evaluate(()=>window.bench.reset());
     }finally{await ctx.close();}
   }
 }
}finally{await browser.close();fs.mkdirSync('experiment-results',{recursive:true});fs.writeFileSync('experiment-results/ablation-'+group+'.json',JSON.stringify(rows,null,2));}
