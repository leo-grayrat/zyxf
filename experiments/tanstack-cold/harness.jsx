import React,{useLayoutEffect,memo} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import * as resource from './src/data/resource.js';
const params=new URLSearchParams(location.search);
const delay=Number(params.get('delay')||0),mode=params.get('scenario')||'cold';
const useResource=params.get('native')==='1'?resource.useNativeResource:resource.useResource;
const root=createRoot(document.getElementById('root'));
let requests=0,bytes=0,renders=0,listRenders=0,last=null,pending=0;
let starts=new Map(),finishes=new Map(),latencies=[],readyMs=[];
const encoder=new TextEncoder(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const coreMode=params.get('core');const payloadMode=params.get('payload')||'full';
const makeData=id=>({id,files:Array.from({length:50},(_,i)=>({id:id+'-'+i,name:'课程资料-'+id+'-'+i+'.pdf',size:i*1024,description:'description-'+id+'-'+i+'-'.repeat(40)}))});
let prepared=null;window.prepare=n=>{if(payloadMode==='prepared')prepared=Array.from({length:n},(_,i)=>{const d=makeData(String(i));return {d,bytes:encoder.encode(JSON.stringify(d)).length};});};
const fetcher=async key=>{
  requests++;pending++;
  const id=key.split(':').at(-1);
  const item=prepared?.[Number(id)];const data=item?.d??makeData(id);
  bytes+=item?.bytes??encoder.encode(JSON.stringify(data)).length;
  if(delay)await sleep(delay);else await Promise.resolve();
  finishes.set(id,performance.now());pending--;return data;
};
const FileList=memo(function FileList({files}){listRenders++;return <ul>{files.map(f=><li key={f.id}>{f.name}</li>)}</ul>});
function View({id,notify}) {
  const state=useResource('contents:'+id,fetcher);
  renders++;last={id,data:state.data?.id,loading:state.loading,error:state.error?.message,reload:state.reload};
  useLayoutEffect(()=>{
    if(state.error){notify.reject(state.error);return;}
    if(state.data?.id===String(id)&&!state.loading){
      if(!notify.done){const now=performance.now(),finish=finishes.get(String(id));if(finish!=null&&finish>=starts.get(String(id)))latencies.push(now-finish);readyMs.push(now-starts.get(String(id)));notify.done=true;notify.resolve();}
    }
  },[state.data,state.loading,state.error,id,notify]);
  return <><div>{state.data?.id??'loading'}</div>{mode==='repeat'&&state.data&&<FileList files={state.data.files}/>}</>;
}
function visit(id){
  const notify={done:false};const ready=new Promise((resolve,reject)=>Object.assign(notify,{resolve,reject}));
  starts.set(String(id),performance.now());
  flushSync(()=>root.render(<View id={id} notify={notify}/>));
  return {ready,instant:last?.data===String(id)&&last.loading===false};
}
function unmount(){flushSync(()=>root.render(null));last=null;}
async function settle(){for(let i=0;i<200&&pending;i++)await sleep(5);if(pending)throw Error('pending requests');await sleep(50);}
function stats(){return {requests,bytes,renders,listRenders,pending,cacheEntries:resource.cacheCount(),scheduler:resource.schedulerStats()};}
function distribution(xs){const a=[...xs].sort((x,y)=>x-y);return {count:a.length,sum:a.reduce((s,n)=>s+n,0),p50:a[Math.floor(a.length/2)]??null,p95:a[Math.max(0,Math.ceil(a.length*.95)-1)]??null};}
window.bench={
  stats,unmount,
  async browse(n){
    const start=performance.now();let immediate=0;
    if(coreMode){await resource.coreBrowse(n,fetcher,coreMode);const loopMs=performance.now()-start;await settle();return {loopMs,elapsedMs:performance.now()-start,...stats(),probe:globalThis.__benchProbe??null};}
    for(let i=0;i<n;i++){const id=mode==='repeat'?0:i;const v=visit(id);if(v.instant)immediate++;await v.ready;if(last?.data!==String(id))throw Error('stale data '+id);
      if(mode==='repeat'&&i>0){const before=requests;last.reload();for(let j=0;j<100&&requests===before;j++)await sleep(1);if(requests===before)throw Error('reload not started');await settle();}
    }
    const loopMs=performance.now()-start;await settle();unmount();
    return {loopMs,elapsedMs:performance.now()-start,immediate,...stats(),probe:globalThis.__benchProbe??null,completionToCommit:distribution(latencies),navigation:distribution(readyMs)};
  },
  async reset(){unmount();resource.__resetResourceStore();await settle();}
};
