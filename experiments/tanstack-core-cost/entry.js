import {QueryClient,QueryObserver,hashKey,notifyManager,timeoutManager} from './node_modules/@tanstack/query-core/src/index.ts';
import {createRetryer} from './node_modules/@tanstack/query-core/src/retryer.ts';
import {fetchResource,__resetResourceStore} from './self.js';
const query=new URLSearchParams(location.search);
const mode=query.get('mode')||'fetch',gc=query.get('gc')==='infinite'?Infinity:300000;
let prepared=[],client=null,requests=0,counts={},profileEvents=[];
notifyManager.setScheduler(queueMicrotask);
function newClient(){return new QueryClient({defaultOptions:{queries:{gcTime:gc,retry:false,networkMode:'always',staleTime:0,refetchOnWindowFocus:false,refetchOnReconnect:false}}})}
function inc(key){counts[key]=(counts[key]||0)+1;}
window.prepare=(n)=>{
  prepared=Array.from({length:n},(_,i)=>({id:i,files:Array.from({length:50},(_,j)=>({id:i+'-'+j,name:'课程资料-'+i+'-'+j+'.pdf',size:j*1024,description:'description-'+i+'-'+j+'-'.repeat(40)}))}));
  client=newClient();
};
function options(i){return {queryKey:['resource','contents:'+i],queryFn:()=>get(i),gcTime:gc,staleTime:0,refetchOnMount:'always'}}
async function get(i){requests++;await Promise.resolve();return prepared[i]}
window.run=async(n)=>{
 const start=performance.now();
 if(mode==='self'){
  for(let i=0;i<n;i++){const d=await fetchResource('contents:'+i,()=>get(i));if(d!==prepared[i])throw Error('wrong result')}
 }else if(mode==='direct'){
  for(let i=0;i<n;i++){const d=await get(i);if(d!==prepared[i])throw Error('wrong result')}
 }else if(mode==='retryer'){
  for(let i=0;i<n;i++){const d=await createRetryer({fn:()=>get(i),retry:false,networkMode:'always',canRun:()=>true}).start();if(d!==prepared[i])throw Error('wrong result')}
 }else if(mode==='defaults'){
  for(let i=0;i<n;i++){const o=client.defaultQueryOptions(options(i));if(!o.queryHash)throw Error('missing hash')}
 }else if(mode==='build'){
  for(let i=0;i<n;i++){const o=client.defaultQueryOptions(options(i));const q=client.getQueryCache().build(client,o);if(q.queryHash!==o.queryHash)throw Error('wrong key')}
 }else if(mode==='prebuilt'){
  // This mode is called only after preload(), which constructs every Query.
  for(let i=0;i<n;i++){const d=await client.fetchQuery(prebuilt[i]);if(d!==prepared[i])throw Error('wrong result')}
 }else{
  for(let i=0;i<n;i++){const d=await client.fetchQuery(options(i));if(d!==prepared[i])throw Error('wrong result')}
 }
 const elapsed=performance.now()-start;
 const cache=client.getQueryCache().getAll();
 if(['fetch','prebuilt','build'].includes(mode)&&cache.length!==n)throw Error('wrong cache size '+cache.length);
 if(!['defaults','build'].includes(mode)&&requests!==n)throw Error('wrong requests '+requests);
 if(['fetch','prebuilt'].includes(mode)&&cache.some(q=>q.state.status!=='success'||q.state.fetchStatus!=='idle'))throw Error('wrong state');
 return {elapsed,requests,cacheEntries:cache.length,counts,events:profileEvents};
};
let prebuilt=[];
window.preload=n=>{prebuilt=Array.from({length:n},(_,i)=>client.defaultQueryOptions(options(i)));for(const o of prebuilt)client.getQueryCache().build(client,o)};
window.probe=()=>{
 for(const [obj,names] of [[client,['defaultQueryOptions','getQueryDefaults','fetchQuery']],[client.getQueryCache(),['build','notify']]]){
   for(const name of names){const orig=obj[name];obj[name]=function(...args){inc(name);if(name==='notify')inc('event:'+args[0].type+(args[0].action?':'+args[0].action.type:''));return orig.apply(this,args)}}
 }
 const proto=Object.getPrototypeOf(timeoutManager);
 for(const name of ['setTimeout','clearTimeout']){const orig=proto[name];proto[name]=function(...args){inc(name);return orig.apply(this,args)}}
};
window.cleanup=()=>{client.clear();__resetResourceStore();prepared=[];prebuilt=[]};
window.ready=true;
