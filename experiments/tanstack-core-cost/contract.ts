import assert from 'node:assert/strict';
import {QueryClient,QueryCache,QueryObserver,hashKey,CancelledError} from './node_modules/@tanstack/query-core/src/index.ts';
import {createRetryer} from './node_modules/@tanstack/query-core/src/retryer.ts';
const events=[],client=new QueryClient({queryCache:new QueryCache(),defaultOptions:{queries:{gcTime:Infinity,retry:false,networkMode:'always'}}});
const unsub=client.getQueryCache().subscribe(e=>events.push(e.type+(e.action?':'+e.action.type:'')));
try{
 const key=['test',1],res={a:1};
 assert.equal(await client.fetchQuery({queryKey:key,queryFn:()=>res}),res);
 assert.deepEqual(events.slice(0,3),['added','updated:fetch','updated:success']);
 assert.equal(client.getQueryData(key),res);
 let signal,behaviorSignal;
 const key2=['behavior'];
 await client.fetchQuery({queryKey:key2,queryFn:ctx=>{signal=ctx.signal;return 1},behavior:{onFetch(ctx){behaviorSignal=ctx.signal;const orig=ctx.fetchFn;ctx.fetchFn=()=>orig()}}});
 assert.equal(signal,behaviorSignal);
 let abort;const k3=['cancel'];
 const p=client.fetchQuery({queryKey:k3,queryFn:ctx=>{abort=ctx.signal;return new Promise(()=>{})}});
 const handled=p.catch(e=>e);await client.cancelQueries({queryKey:k3});
 assert.equal(abort.aborted,true);assert.ok(await handled instanceof CancelledError);
 let tries=0;assert.equal(await client.fetchQuery({queryKey:['retry'],retry:1,retryDelay:0,queryFn:()=>{if(++tries===1)throw Error('retry');return 7}}),7);assert.equal(tries,2);
 await assert.rejects(client.fetchQuery({queryKey:['err'],queryFn:()=>{throw Error('bad')}}),/bad/);
 const k4=['initial'];client.getQueryCache().build(client,{queryKey:k4});let init=0;const q=client.getQueryCache().find({queryKey:k4});q.setOptions({queryKey:k4,initialData:()=>++init});assert.equal(q.state.data,1);assert.equal(init,1);
 client.setQueryDefaults(['group'],{staleTime:123});assert.equal(client.defaultQueryOptions({queryKey:['group',1]}).staleTime,123);
 assert.equal(hashKey(['r',1,null,undefined]),'["r",1,null,null]');assert.equal(hashKey(['r',{b:1,a:2}]),'["r",{"a":2,"b":1}]');
 assert.equal(hashKey(['r',new Date('2026-12-01')]),'["r","2026-12-01T00:00:00.000Z"]');
 assert.throws(()=>hashKey(['r',1n]),TypeError);
 const obs=new QueryObserver(client,{queryKey:['observed'],queryFn:()=>1});let observed=[];const stop=obs.subscribe(r=>observed.push(r.status));await obs.refetch();stop();assert.equal(observed.at(-1),'success');
 const r=createRetryer({fn:()=>2,retry:false,networkMode:'always',canRun:()=>true});assert.equal(await r.start(),2);
 console.log('CONTRACT_OK',events.length)
}finally{unsub();client.clear()}
