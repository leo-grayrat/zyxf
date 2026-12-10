import fs from 'node:fs';
const root='frontend/node_modules/@tanstack/';
for(const pkg of ['query-core','react-query']){
 const dir=root+pkg;const p=JSON.parse(fs.readFileSync(dir+'/package.json','utf8'));console.log('SOURCE_VERSION',pkg,p.version);
 for(const file of pkg==='query-core'?['notifyManager.ts','removable.ts','query.ts','utils.ts']:['useBaseQuery.ts']){
   const path=dir+'/src/'+file;if(!fs.existsSync(path)){console.log('missing source',path);continue;}
   const text=fs.readFileSync(path,'utf8');fs.mkdirSync('experiment-results/source/'+pkg,{recursive:true});fs.writeFileSync('experiment-results/source/'+pkg+'/'+file,text);
   const lines=text.split('\n');const matches=lines.map((s,i)=>[s,i]).filter(([s])=>/setTimeout|scheduleFn|systemSetTimeout|batchCalls|notifyManager|scheduleGc|structuralSharing|replaceEqualDeep/.test(s));
   const wanted=new Set();for(const [,i] of matches)for(let j=Math.max(0,i-2);j<Math.min(lines.length,i+4);j++)wanted.add(j);
   console.log('SOURCE',pkg,file,[...wanted].sort((a,b)=>a-b).map(i=>(i+1)+': '+lines[i]).join('\n').slice(0,16000));
 }
}
