import fs from 'node:fs';
import {correctness,commonInput,runCommon,measure,variants} from './suite.mjs';
const input=commonInput(), names=Object.keys(variants), checks=correctness(), runs=[];
for(const label of names)runCommon(label,input);
for(let r=0;r<7;r++)for(const label of r%2?[...names].reverse():names){
  global.gc?.();const start=process.memoryUsage().heapUsed;const m=measure(label,input);
  const after=process.memoryUsage().heapUsed;
  runs.push({rep:r,label,...m,heapDeltaBytes:after-start});
}
const result={runtime:process.version,checks,runs,inputBytes:input.bytes,chunks:input.parts.length};
fs.mkdirSync('experiment-results',{recursive:true});fs.writeFileSync('experiment-results/sse-node.json',JSON.stringify(result,null,2));
console.log('SSE_CORRECTNESS '+JSON.stringify(checks));
console.log('SSE_PERF '+JSON.stringify(runs));
const bad=checks.rows.filter(r=>r.kind==='standard'?r.D_standard.pass!==r.D_standard.total:r.D_legacy.pass!==r.D_legacy.total);
if(bad.length)throw Error('candidate contract failure: '+bad.map(r=>r.name).join(', '));
if(checks.limits.some(x=>x.label.startsWith('D_')&&(!x.rejected||!x.sticky)))throw Error('candidate limit failure');
