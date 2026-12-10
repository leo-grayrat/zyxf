import React,{useLayoutEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {QueryClient,notifyManager,timeoutManager} from '@tanstack/query-core';
import {useQuery} from '@tanstack/react-query';
import {fetchResource,useResource,__resetResourceStore,cacheCount} from './self.js';
const p=new URLSearchParams(location.search);
const self=p.get('self')==='1',ui=p.get('ui')==='1',gc=p.get('gc')==='infinite'?Infinity:300000;
let data=[],client,requests=0,renders=0,last=null,root,counts={};
if(p.get('scheduler')==='micro')notifyManager.setScheduler(queueMicrotask);
const key=i=>['resource','contents:'+i];
const opts=i=>({queryKey:key(i),queryFn:()=>get(i),gcTime:gc,staleTime:0,refetchOnMount:'always'});
async function get(i){requests++;await Promise.resolve();return data[i]}
async function getSelf(k){return get(Number(k.split(':').at(-1)))}
function libraryHook(i){const q=useQuery(opts(i),client);return {data:q.data,error:q.error,loading:q.isPending}}
function selfHook(i){return useResource('contents:'+i,getSelf)}
const useData=self?selfHook:libraryHook;
function View({i,done}){
 const r=useData(i);renders++;last=r;
 useLayoutEffect(()=>{if(r.error)done.reject(r.error);else if(!r.loading&&r.data===data[i])done.resolve();},[r.data,r.error,r.loading,i,done]);
 return <div>{r.data?.id??'loading'}</div>;
}
window.prepare=n=>{
 data=Array.from({length:n},(_,i)=>({id:i,files:Array.from({length:50},(_,j)=>({id:i+'-'+j,name:'课程资料-'+i+'-'+j+'.pdf',size:j*1024,description:'description-'+i+'-'+j+'-'.repeat(40)}))}));
 client=new QueryClient({defaultOptions:{queries:{gcTime:gc,staleTime:0,retry:false,networkMode:'always',refetchOnWindowFocus:false,refetchOnReconnect:false}}});
 if(ui)root=createRoot(document.getElementById('root'));
};
window.run=async n=>{
 const execute=typeof client.fetchQuery==='function'?client.fetchQuery.bind(client):client.query.bind(client);
 const t=performance.now();
 for(let i=0;i<n;i++){
  if(ui){const done={};const ready=new Promise((resolve,reject)=>Object.assign(done,{resolve,reject}));flushSync(()=>root.render(<View i={i} done={done}/>));await ready;if(last.data!==data[i])throw Error('wrong UI result');}
  else {const r=self?await fetchResource('contents:'+i,getSelf):await execute(opts(i));if(r!==data[i])throw Error('wrong result '+i);}
 }
 const elapsed=performance.now()-t;
 if(ui)flushSync(()=>root.render(null));
 const cache=client.getQueryCache().getAll();
 if(!self&&(cache.length!==n||cache.some(q=>q.state.status!=='success'||q.state.fetchStatus!=='idle')))throw Error('wrong cache state');
 if(requests!==n)throw Error('wrong request count '+requests);
 if(self&&cacheCount()!==n)throw Error('wrong self cache count');
 if(ui&&renders<n)throw Error('too few renders '+renders);
 return {elapsed,requests,renders,cacheEntries:self?cacheCount():cache.length,counts};
};
window.probe=()=>{
 for(const [obj,names] of [[client,['defaultQueryOptions','getQueryDefaults',typeof client.fetchQuery==='function'?'fetchQuery':'query']],[client.getQueryCache(),['build','notify']],[timeoutManager,['setTimeout','clearTimeout']]]){
  for(const name of names){const orig=obj[name];if(typeof orig!=='function')continue;obj[name]=function(...args){counts[name]=(counts[name]||0)+1;return orig.apply(this,args)}}
 }
};
window.cleanup=()=>{if(ui)root.unmount();client.clear();__resetResourceStore();data=[]};
window.census=()=>{const result={},unique={};for(const q of client.getQueryCache().getAll()){const fields=q.benchFields();for(const [k,v] of Object.entries(fields)){const row=result[k]??(result[k]={defined:0,objects:0,unique:0});if(v!==undefined)row.defined++;if(v!==null&&typeof v==='object'){row.objects++;(unique[k]??=new Set()).add(v);}}}for(const [k,v] of Object.entries(unique))result[k].unique=v.size;return result};
window.ready=true;