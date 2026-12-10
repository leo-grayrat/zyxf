import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(process.env.PW_ROOT+'/package.json');
const {chromium}=require('playwright');
const browser=await chromium.launch({headless:true});
const group=process.env.GROUP,rows=[];
const libs=[
 {label:'self-react',path:'self',q:{gc:'ttl'}},
 {label:'library-react',path:'original',q:{scheduler:'micro'}},
 {label:'library-native',path:'original',q:{scheduler:'micro',native:'1'}},
 {label:'library-keys',path:'keys',q:{scheduler:'micro'}},
 {label:'library-copy',path:'copy',q:{scheduler:'micro'}},
 {label:'library-both',path:'both',q:{scheduler:'micro'}},
];
const layers=[
 {label:'self-core',path:'self',q:{gc:'ttl',core:'client'}},
 {label:'library-client',path:'original',q:{scheduler:'micro',core:'client'}},
 {label:'library-observer',path:'original',q:{scheduler:'micro',core:'observer'}},
 ...libs.slice(0,3)
];
const cases=group==='layers'?[{payload:'prepared',variants:layers,n:5000,rounds:7}]:
group==='patch'?[{payload:'full',variants:libs,n:5000,rounds:7},{payload:'prepared',variants:libs,n:5000,rounds:7}]:
[{payload:'full',variants:[{label:'probe-adapter',path:'probe',q:{scheduler:'micro',probe:'1'}},{label:'probe-native',path:'probe',q:{scheduler:'micro',probe:'1',native:'1'}}],n:1000,rounds:1}];
async function metrics(cdp){return Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value]));}
async function heap(cdp){await cdp.send('HeapProfiler.collectGarbage');return (await cdp.send('Runtime.getHeapUsage')).usedSize;}
try{
 for(const test of cases)for(let rep=0;rep<test.rounds;rep++){
   const v=test.variants,offset=rep%v.length,order=[...v.slice(offset),...v.slice(0,offset)];if(rep%2)order.reverse();
   for(const variant of order){
     const ctx=await browser.newContext(),page=await ctx.newPage(),cdp=await ctx.newCDPSession(page);
     try{
       await cdp.send('Performance.enable');
       const port={self:4173,original:4174,keys:4175,copy:4176,both:4177,probe:4178}[variant.path];
       const url='http://127.0.0.1:'+port+'/cache-bench.html?'+new URLSearchParams({...variant.q,payload:test.payload});
       await page.goto(url);await page.waitForFunction(()=>!!window.bench);
       await page.evaluate(n=>window.prepare(n),test.n);
       const h0=await heap(cdp),m0=await metrics(cdp),start=performance.now();
       const result=await page.evaluate(n=>window.bench.browse(n),test.n);
       const wall=performance.now()-start,m1=await metrics(cdp),h1=await heap(cdp);
       if(result.requests!==test.n||result.cacheEntries!==test.n)throw Error('wrong work '+JSON.stringify(result));
       if(!variant.q.core&&result.renders!==2*test.n)throw Error('wrong renders '+JSON.stringify(result));
       const row={group,rep,label:variant.label,n:test.n,payload:test.payload,wallMs:wall,taskMs:(m1.TaskDuration-m0.TaskDuration)*1000,heapDelta:h1-h0,loopMs:result.loopMs,requests:result.requests,renders:result.renders,bytes:result.bytes,probe:result.probe};
       rows.push(row);console.log('LAYER '+JSON.stringify(row));await page.evaluate(()=>window.bench.reset());
     }finally{await ctx.close();}
   }
 }
}finally{await browser.close();fs.mkdirSync('experiment-results',{recursive:true});fs.writeFileSync('experiment-results/'+group+'.json',JSON.stringify(rows,null,2));}
