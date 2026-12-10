import assert from 'node:assert/strict';
import {QueryClient,QueryCache,QueryObserver,CancelledError,environmentManager} from '@tanstack/query-core';
environmentManager.setIsServer(()=>false);
const c=new QueryClient({defaultOptions:{queries:{gcTime:Infinity,retry:false,networkMode:'always'}}});
function check(ctx){
 const desc=Object.getOwnPropertyDescriptor(ctx,'signal');
 assert.ok(desc?.enumerable);assert.equal(desc.configurable,false);assert.equal(typeof desc.get,'function');assert.equal(desc.set,undefined);
 const sig=ctx.signal;assert.ok(sig instanceof AbortSignal);
 const sym=Object.getOwnPropertySymbols(ctx).find(k=>Object.getOwnPropertyDescriptor(ctx,k)?.value===sig);
 assert.ok(sym);const d=Object.getOwnPropertyDescriptor(ctx,sym);assert.equal(d.enumerable,true);assert.equal(d.configurable,false);assert.equal(d.writable,false);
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
 const events=[];const off=c.getQueryCache().subscribe(e=>events.push(e.type+(e.action?':'+e.action.type:'')));
 await c.query({queryKey:['events'],queryFn:()=>42});
 assert.deepEqual(events,['added','updated:fetch','updated:success']);off();
 c.setQueryDefaults(['configured'],{staleTime:12345});await c.query({queryKey:['configured',1],queryFn:()=>2});const configured=c.getQueryCache().find({queryKey:['configured',1]});assert.equal(configured.options.staleTime,12345);
 const reset=['reset'];await c.query({queryKey:reset,initialData:10,staleTime:0,queryFn:()=>11});const q=c.getQueryCache().find({queryKey:reset});q.reset();assert.equal(q.state.data,10);
 const initial=['late-initial'];const qi=c.getQueryCache().build(c,{queryKey:initial});qi.setOptions({queryKey:initial,initialData:()=>99});assert.equal(qi.state.data,99);
 console.log('SIGNAL_CONTRACT_OK');
}finally{c.clear()}
