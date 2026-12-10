import fs from 'node:fs';
import assert from 'node:assert/strict';
const variants=['v5-original','v5-candidate','v6-original','v6-candidate'];
const modules=Object.fromEntries(await Promise.all(variants.map(async v=>[v,await import('./built/'+v+'.mjs')])));
function setup(lib,n,combine){
 const client=new lib.QueryClient({defaultOptions:{queries:{gcTime:Infinity,staleTime:Infinity,retry:false,enabled:false}}});
 const keys=Array.from({length:n},(_,i)=>['item',i]);
 for(let i=0;i<n;i++)client.setQueryData(keys[i],{id:i,value:0});
 const queries=keys.map(queryKey=>({queryKey,enabled:false}));
 const observer=new lib.QueriesObserver(client,queries,combine?{combine}:undefined);
 return {client,keys,queries,observer,dispose(){observer.destroy();client.clear();}};
}
function contract(lib){
 const s=setup(lib,5);const snapshots=[];
 const un=s.observer.subscribe(r=>snapshots.push(r));
 try{
  const initial=s.observer.getCurrentResult();
  s.client.setQueryData(s.keys[2],{id:2,value:1});
  const updated=s.observer.getCurrentResult();
  assert.equal(snapshots.length,1);assert.equal(snapshots[0],updated);
  assert.notEqual(initial,updated);assert.equal(initial[2].data.value,0);assert.equal(updated[2].data.value,1);
  assert.equal(initial[0],updated[0]);
  s.client.setQueryData(s.keys[4],{id:4,value:2});
  assert.equal(snapshots.length,2);assert.equal(snapshots[0][4].data.value,0);
  // Access tracking through the public optimistic result interface must remain.
  const options=s.queries.map(q=>s.client.defaultQueryOptions(q));
  const optimistic=s.observer.getOptimisticResult(options,undefined);
  // v5 returns tuple, v6 may return named fields; avoid assuming same public internal API.
  if(Array.isArray(optimistic)&&typeof optimistic[2]==='function'){
   const tracked=optimistic[2]();assert.equal(tracked[2].data.value,1);
  }
  return {rawSnapshots:snapshots.length};
 }finally{un();s.dispose()}
}
function combined(lib){
 const combine=r=>r.map(x=>x.data?.value);
 const s=setup(lib,5,combine);let notifications=0;const un=s.observer.subscribe(()=>notifications++);
 try{
   s.client.setQueryData(s.keys[2],{id:2,value:1});
   assert.equal(s.observer.getCurrentResult()[2].data.value,1);
   const before=notifications;
   // identical combined output, different cached object
   s.client.setQueryData(s.keys[2],{id:2,value:1,extra:true});
   assert.equal(notifications,before);
   // Switch combine off: raw updates must be delivered.
   s.observer.setQueries(s.queries);
   const old=notifications;s.client.setQueryData(s.keys[0],{id:0,value:3});
   assert.equal(notifications,old+1);
   s.observer.setQueries(s.queries,{combine});
   const prior=notifications;s.client.setQueryData(s.keys[1],{id:1,value:4});
   assert.equal(notifications,prior+1);
   return {notifications};
 }finally{un();s.dispose()}
}
function workload(lib,n,count,instrument,combineEnabled=false){
 const combine=combineEnabled?r=>r.map(x=>x.data?.value):undefined;
 const s=setup(lib,n,combine);let notifications=0,tracks=0;
 const original=lib.QueryObserver.prototype.trackResult;
 if(instrument)lib.QueryObserver.prototype.trackResult=function(...args){tracks++;return original.apply(this,args)};
 const un=s.observer.subscribe(()=>notifications++);
 try{
   // Every update changes exactly one resource; collect raw snapshots via the normal subscription.
   const start=performance.now();
   for(let j=0;j<count;j++){const i=j%n;s.client.setQueryData(s.keys[i],{id:i,value:j+1})}
   const ms=performance.now()-start;
   assert.equal(notifications,count);
   assert.equal(s.observer.getCurrentResult()[(count-1)%n].data.value,count);
   return {ms,notifications,tracks:instrument?tracks:null};
 }finally{un();lib.QueryObserver.prototype.trackResult=original;s.dispose()}
}
const contracts={};
for(const v of variants){contracts[v]={raw:contract(modules[v]),combined:combined(modules[v])};workload(modules[v],50,100,false);console.log('CONTRACT',v,JSON.stringify(contracts[v]));}
const rows=[];
for(const n of [50,100,250,500,1000]){
 for(const v of variants){
  const row={variant:v,n,kind:'count',...workload(modules[v],n,n,true)};
  rows.push(row);console.log('RESULT '+JSON.stringify(row));
 }
 for(let rep=0;rep<7;rep++){
  const ordered=rep%2?[...variants].reverse():variants;
  for(const v of ordered){
   global.gc?.();
   const row={variant:v,n,rep,kind:'timed',...workload(modules[v],n,n,false)};
   rows.push(row);console.log('RESULT '+JSON.stringify(row));
  }
 }
}
// Combined scenario: both versions should still track per-result properties.
for(const v of variants){const row={variant:v,n:100,kind:'combined-count',...workload(modules[v],100,100,true,true)};rows.push(row);console.log('RESULT '+JSON.stringify(row));}
fs.mkdirSync('experiment-results',{recursive:true});fs.writeFileSync('experiment-results/core-notify.json',JSON.stringify({node:process.version,contracts,rows},null,2));
