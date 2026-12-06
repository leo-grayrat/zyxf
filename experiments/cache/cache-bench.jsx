import React,{useLayoutEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import * as resource from './src/data/resource.js';
const root=createRoot(document.getElementById('root'));
let requests=0,bytes=0,renders=0,last=null,pending=0;
const encoder=new TextEncoder();
const fetcher=async key=>{
  requests++;pending++;
  const id=key.split(':').at(-1);
  const data={id,files:Array.from({length:50},(_,i)=>({id:id+'-'+i,name:'课程资料-'+id+'-'+i+'.pdf',size:i*1024,description:'description-'+id+'-'+i+'-'.repeat(40)}))};
  bytes+=encoder.encode(JSON.stringify(data)).length;
  await Promise.resolve();pending--;return data;
};
function View({id,notify}) {
  const state=resource.useResource('contents:'+id,fetcher);
  renders++;last={id,data:state.data?.id,loading:state.loading,error:state.error?.message};
  useLayoutEffect(()=>{if(state.data?.id===String(id)&&!state.loading)notify()},[state.data,state.loading,id,notify]);
  return <div>{state.data?.id??'loading'}</div>;
}
function visit(id){
  let resolve;
  const ready=new Promise(r=>resolve=r);
  flushSync(()=>root.render(<View id={id} notify={resolve}/>));
  const instant=last?.data===String(id)&&last.loading===false;
  return {ready,instant};
}
function unmount(){flushSync(()=>root.render(null));last=null;}
function stats(){return {requests,bytes,renders,pending,cacheEntries:resource.resourceClient?.getQueryCache().getAll().filter(q=>q.queryKey[0]==='resource').length??null}}
async function settle(){for(let i=0;i<100&&pending;i++)await new Promise(r=>setTimeout(r,5));await new Promise(r=>setTimeout(r,50))}
window.bench={
  stats,unmount,
  async browse(n){
    const start=performance.now();
    let immediate=0;
    for(let i=0;i<n;i++){const v=visit(i);if(v.instant)immediate++;await v.ready;if(last?.data!==String(i))throw Error('stale data '+i);}
    await settle();
    unmount();return {elapsedMs:performance.now()-start,immediate,...stats()};
  },
  async revisit(id){const start=performance.now(),before=requests;const v=visit(id);await v.ready;const elapsedMs=performance.now()-start;await settle();unmount();return {immediate:v.instant,elapsedMs,requests:requests-before}},
  async reset(){unmount();resource.__resetResourceStore();await settle();}
};
