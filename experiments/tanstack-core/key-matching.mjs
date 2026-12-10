import fs from 'node:fs';
import assert from 'node:assert/strict';
const rows=[];
const A='2026-12-01T00:00:00.000Z',B='2026-12-02T00:00:00.000Z';
for(const version of ['v5','v6']){
 const {QueryClient,QueryCache,hashKey}=await import('./built/'+version+'-original.mjs');
 const variants=[
  {case:'top-level Date',keys:[['report',new Date(A)],['report',new Date(B)]],filter:['report',new Date(A)]},
  {case:'nested Date',keys:[['report',{day:new Date(A),region:'north'}],['report',{day:new Date(B),region:'north'}]],filter:['report',{day:new Date(A),region:'north'}]},
  {case:'Date vs plain object',keys:[['report',new Date(A)],['report',{day:B}]],filter:['report',new Date(A)]},
  {case:'ISO string control',keys:[['report',A],['report',B]],filter:['report',A]},
  {case:'plain object control',keys:[['report',{day:A,region:'north'}],['report',{day:B,region:'north'}]],filter:['report',{day:A,region:'north'}]},
  {case:'intentional prefix',keys:[['report',new Date(A)],['report',new Date(B)]],filter:['report']},
  {case:'serialized key vs filter',keys:[['report',new Date(A)],['report',new Date(B)]],filter:['report',A]},
 ];
 function seed(keys){const client=new QueryClient({defaultOptions:{queries:{gcTime:Infinity,staleTime:Infinity,retry:false}}});keys.forEach((k,i)=>client.setQueryData(k,i+1));assert.equal(client.getQueryCache().getAll().length,keys.length);return client;}
 for(const v of variants){
  const client=seed(v.keys);
  try{
   const matched=client.getQueryCache().findAll({queryKey:v.filter}).map(q=>q.state.data);
   const exact=client.getQueryCache().findAll({queryKey:v.filter,exact:true}).map(q=>q.state.data);
   await client.invalidateQueries({queryKey:v.filter,refetchType:'none'});
   const invalidated=client.getQueryCache().getAll().filter(q=>q.state.isInvalidated).map(q=>q.state.data);
   assert.deepEqual(matched,invalidated);
   client.removeQueries({queryKey:v.filter});
   const remaining=client.getQueryCache().getAll().map(q=>q.state.data);
   const expected=v.case==='intentional prefix'?[1,2]:[1];
   const row={version,case:v.case,hashes:v.keys.map(hashKey),filterHash:hashKey(v.filter),expected,matched,exact,invalidated,remaining,consistent:JSON.stringify(expected)===JSON.stringify(matched)};
   rows.push(row);console.log('KEY_CASE '+JSON.stringify(row));
   if(v.case.endsWith('control'))assert.deepEqual(matched,[1]);
   if(v.case==='intentional prefix')assert.deepEqual(matched,[1,2]);
   if(v.case!=='intentional prefix')assert.deepEqual(exact,[1]);
  }finally{client.clear()}
 }
 // Prove practical consequence using active query observers and actual refetch counters.
 const client=new QueryClient({defaultOptions:{queries:{gcTime:Infinity,staleTime:Infinity,retry:false}}});
 const {QueryObserver}=await import('./built/'+version+'-original.mjs');
 const calls=[0,0],keys=[['report',new Date(A)],['report',new Date(B)]];
 const observers=keys.map((queryKey,i)=>new QueryObserver(client,{queryKey,queryFn:async()=>++calls[i],initialData:0,staleTime:Infinity}));
 const unsub=observers.map(o=>o.subscribe(()=>{}));
 try{
  assert.deepEqual(calls,[0,0]);
  await client.invalidateQueries({queryKey:['report',new Date(A)]});
  const row={version,case:'active invalidation refetch',expected:[1,0],calls:[...calls]};rows.push(row);console.log('KEY_CASE '+JSON.stringify(row));
  assert.deepEqual(calls,version==='v5'?[1,1]:[0,0]);
 }finally{unsub.forEach(f=>f());client.clear()}
 if(version==='v6'){
  for(const custom of [false,true]){
   const equalityFn=(a,b)=>a===b||(a instanceof Date&&b instanceof Date&&a.getTime()===b.getTime());
   const cache=new QueryCache(custom?{queryKey:{equalityFn}}:{});
   const client=new QueryClient({queryCache:cache,defaultOptions:{queries:{gcTime:Infinity,staleTime:Infinity,retry:false}}});
   const d=new Date(A);
   client.setQueryData(['report',d],1);client.setQueryData(['report',new Date(B)],2);
   const matches=key=>cache.findAll({queryKey:['report',key]}).map(q=>q.state.data);
   try{
    const row={version,case:custom?'custom Date equality':'default Date equality',sameReference:matches(d),newDateSameValue:matches(new Date(A)),differentDate:matches(new Date(B)),serializedString:matches(A)};
    rows.push(row);console.log('KEY_CASE '+JSON.stringify(row));
    assert.deepEqual(row.sameReference,[1]);assert.deepEqual(row.newDateSameValue,custom?[1]:[]);assert.deepEqual(row.differentDate,custom?[2]:[]);
   }finally{client.clear()}
  }
 }
}
fs.mkdirSync('experiment-results',{recursive:true});fs.writeFileSync('experiment-results/key-matching.json',JSON.stringify(rows,null,2));
