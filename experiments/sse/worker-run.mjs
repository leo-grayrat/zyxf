import {createRequire} from 'node:module';
import fs from 'node:fs';
const require=createRequire(new URL('../../worker/package.json',import.meta.url));
const {Miniflare}=require('miniflare');
const mf=new Miniflare({workers:[{name:'sse-bench',modules:true,scriptPath:'experiments/sse/worker.bundle.mjs',compatibilityDate:'2026-11-01'}]});
const names=['A','B','D_standard','D_legacy'],runs=[];
try{
  const checks=await (await mf.dispatchFetch('http://local/checks')).json();
  for(let r=0;r<7;r++)for(const label of r%2?[...names].reverse():names){
    const start=performance.now();const resp=await mf.dispatchFetch('http://local/perf?label='+label);if(!resp.ok)throw Error(await resp.text());const result=await resp.json();runs.push({rep:r,label,wallMs:performance.now()-start,...result});
  }
  fs.writeFileSync('experiment-results/sse-worker.json',JSON.stringify({checks,runs},null,2));
  console.log('WORKER_CORRECTNESS '+JSON.stringify(checks));console.log('WORKER_PERF '+JSON.stringify(runs));
  const bad=checks.rows.filter(r=>r.kind==='standard'?r.D_standard.pass!==r.D_standard.total:r.D_legacy.pass!==r.D_legacy.total);
  if(bad.length)throw Error('worker candidate contract failure: '+bad.map(x=>x.name).join(', '));
  if(checks.limits.some(x=>x.label.startsWith('D_')&&(!x.rejected||!x.sticky)))throw Error('worker candidate limit failure');
}finally{await mf.dispose()}
