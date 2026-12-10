import assert from 'node:assert/strict';
import {QueryClient,QueryObserver,CancelledError,environmentManager} from '@tanstack/query-core';
environmentManager.setIsServer(()=>false);
const c=new QueryClient({defaultOptions:{queries:{gcTime:Infinity,retry:false,networkMode:'always'}}});
function check(ctx){
 const desc=Object.getOwnPropertyDescriptor(ctx,'signal');
 assert.ok(desc?.enumerable);assert.equal(desc.configurable,false);assert.equal(typeof desc.get,'function');assert.equal(desc.set,undefined);
 const sig=ctx.signal;assert.ok(sig instanceof AbortSignal);
 const sym=Object.getOwnPropertySymbols(ctx).find(k=>ctx[k]===sig);
 assert.ok(sym);const d=Object.getOwnPropertyDescriptor(ctx,sym);assert.equal(d.enumerable,true);assert.equal(d.configurable,false);if('value' in d)assert.equal(d.writable,false);else assert.equal(d.set,undefined);
 assert.equal({...ctx}.signal,sig);assert.equal(ctx.signal,sig);return sig;
}
try{
 let sig;const pending=c.query({queryKey:['abort'],queryFn:ctx=>{sig=check(ctx);return new Promise(()=>{})}});
 const handled=pending.catch(e=>e);await c.cancelQueries({queryKey:['abort']});assert.ok(sig.aborted);assert.ok(await handled instanceof CancelledError);
 let release,read=false;const q1=['unused'];const ob1=new QueryObserver(c,{queryKey:q1,queryFn:()=>new Promise(r=>{release=r})});
 const off1=ob1.subscribe(()=>{});off1();release(7);await c.getQueryCache().find({queryKey:q1}).promise;await new Promise(r=>setTimeout(r,0));assert.equal(c.getQueryData(q1),7);
 let used;const q2=['used'];const ob2=new QueryObserver(c,{queryKey:q2,queryFn:ctx=>{used=check(ctx);return new Promise(()=>{})}});const off2=ob2.subscribe(()=>{});off2();assert.equal(used.aborted,true);
 const pages=await c.infiniteQuery({queryKey:['pages'],initialPageParam:0,pages:2,getNextPageParam:x=>x+1,queryFn:ctx=>{assert.ok(ctx.signal instanceof AbortSignal);return ctx.pageParam}});
 assert.deepEqual(pages.pages,[0,1]);
 let retries=0;assert.equal(await c.query({queryKey:['retry'],retry:1,retryDelay:0,queryFn:ctx=>{check(ctx);if(++retries===1)throw Error('retry');return 8}}),8);assert.equal(retries,2);
 let later;const late=c.query({queryKey:['late-read'],queryFn:ctx=>{later=ctx;return new Promise(()=>{})}});const lateHandled=late.catch(e=>e);await c.cancelQueries({queryKey:['late-read']});assert.ok(await lateHandled instanceof CancelledError);assert.ok(later.signal.aborted);
 const changing=['changing'];await c.query({queryKey:changing,queryFn:()=>1});assert.equal(await c.query({queryKey:changing,queryFn:()=>2}),2);
 const off=c.getQueryCache().subscribe(e=>{if(e.type==='added'&&e.query.queryKey[0]==='listener'){e.query.setOptions({queryKey:['listener'],queryFn:()=>99})}});
 assert.equal(await c.query({queryKey:['listener'],queryFn:()=>3}),3);off();
 let staleCalled=0;assert.equal(await c.query({queryKey:['stale-callback'],staleTime:q=>{staleCalled++;q.setOptions({queryKey:['stale-callback'],queryFn:()=>99});return 0},queryFn:()=>4}),4);assert.equal(staleCalled,1);
 c.setQueryDefaults(['defaults'],{staleTime:100});assert.equal(await c.query({queryKey:['defaults',1],queryFn:()=>5}),5);
 const a=c.getQueryCache().find({queryKey:['defaults',1]});assert.equal(a.options.staleTime,100);
 console.log('SIGNAL_CONTRACT_OK');
}finally{c.clear()}
