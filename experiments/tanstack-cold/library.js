// Compatibility adapter: the query library owns cache, subscriptions and cancellation.
import { QueryClient, QueryObserver, useQuery, notifyManager } from '@tanstack/react-query';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo } from 'react';

const benchParams=new URLSearchParams(globalThis.location?.search||'');
const benchEnv=globalThis.process?.env||{};
const gc=benchParams.get('gc')==='infinite'?Infinity:5*60*1000;
const share=benchParams.get('share')!=='off';
const scheduler=benchParams.get('scheduler')||benchEnv.CACHE_BENCH_SCHEDULER||'default';
const scheduleStats={count:0,completed:0,delayMs:0,callbackMs:0,maxDelayMs:0};
if(scheduler==='micro'||scheduler==='observed'){
  notifyManager.setScheduler(callback=>{
    const start=performance.now();scheduleStats.count++;
    const run=()=>{const delay=performance.now()-start;scheduleStats.completed++;scheduleStats.delayMs+=delay;scheduleStats.maxDelayMs=Math.max(scheduleStats.maxDelayMs,delay);const t=performance.now();try{callback();}finally{scheduleStats.callbackMs+=performance.now()-t;}};
    if(scheduler==='micro')queueMicrotask(run);else setTimeout(run,0);
  });
}
export function schedulerStats(){return {...scheduleStats};}
export const resourceClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: gc,
      staleTime: 0,
      structuralSharing: share,
      // Preserve existing traffic/error behavior; configure retries explicitly
      // if a particular endpoint can safely retry.
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      networkMode: 'always',
    },
  },
});

// Cached directory requests deliberately continue when their last observer
// leaves, as in upstream's existing contract. Explicit replacement/invalidation
// still aborts transport. Zero-retention searches consume TanStack's signal.
const inFlight = new Map();
function abortKey(key) { inFlight.get(key)?.abort(); }
function runFetch(key, fetcher, cache, context) {
  const controller=new AbortController();
  inFlight.set(key,controller);
  const signal=cache?null:context.signal;
  const abort=()=>controller.abort();
  if(signal){if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true});}
  return Promise.resolve().then(()=>fetcher(key,{signal:controller.signal})).finally(()=>{
    signal?.removeEventListener('abort',abort);
    if(inFlight.get(key)===controller)inFlight.delete(key);
  });
}
const keyOf = key => ['resource', key];
const filterOf = prefix => ({
  predicate: query => query.queryKey[0] === 'resource' &&
    typeof query.queryKey[1] === 'string' && query.queryKey[1].startsWith(prefix),
});

export function invalidateResource(prefix = '') {
  const filter = filterOf(prefix);
  for(const key of inFlight.keys())if(key.startsWith(prefix))abortKey(key);
  resourceClient.removeQueries({ ...filter, type: 'inactive' });
  // Reset active data and cancel/refetch in-flight work, including initial loads.
  void resourceClient.resetQueries({ ...filter, type: 'active' });
}

export function __resetResourceStore() {
  for(const key of inFlight.keys())abortKey(key);
  inFlight.clear();resourceClient.clear();
}

export function useResource(key, fetcher, {
  enabled = true, revalidateOnMount = true, cache = true,
} = {}) {
  // Each key has its own fetcher cell. Old callbacks keep the old key's cell,
  // while renders of the same key update its fetcher without changing reload.
  const fetcherCell = useMemo(() => ({ current: fetcher }), [key]);
  useLayoutEffect(() => { fetcherCell.current = fetcher; }, [fetcherCell, fetcher]);
  const disabledId = useId();
  const queryKey = !enabled && !cache ? ['resource-disabled', disabledId] : keyOf(key);
  const query = useQuery({
    queryKey,
    queryFn: context => runFetch(key, fetcher, cache, context),
    enabled,
    refetchOnMount: revalidateOnMount === false ? false : 'always',
    // A key change is an optional fetch in TanStack, not necessarily a mount.
    // The upstream false policy uses cached data until explicit invalidation.
    staleTime: revalidateOnMount === false ? Infinity : 0,
    gcTime: cache ? gc : 0,
  }, resourceClient);

  // A zero-retention search must not display results from an earlier mount,
  // even when it is reopened before the library's GC timer runs.
  useEffect(() => {
    if (cache || !enabled) return undefined;
    return () => {
      const filters = { queryKey: keyOf(key), exact: true, type: 'inactive' };
      // Observer option changes can be committed after this cleanup runs.
      // Check again after the entire effect flush; never evict an active peer.
      resourceClient.removeQueries(filters);
      queueMicrotask(() => resourceClient.removeQueries(filters));
    };
  }, [cache, enabled, key]);

  const reload = useCallback(() => {
    if (!enabled) return;
    const filters = { queryKey: keyOf(key), exact: true };
    // refetch alone deduplicates an initial fetch; explicit refresh replaces it.
    abortKey(key);
    void resourceClient.cancelQueries(filters).then(() => resourceClient.fetchQuery({
      queryKey: keyOf(key), queryFn: context => runFetch(key, fetcherCell.current, cache, context),
      staleTime: 0, gcTime: cache ? gc : 0,
    })).catch(() => { /* errors are exposed through the query state */ });
  }, [enabled, key, fetcherCell, cache]);
  return {
    data: enabled ? query.data : undefined,
    error: enabled ? query.error : null,
    loading: enabled && query.isPending,
    reload,
  };
}

export function cacheCount(){return resourceClient.getQueryCache().getAll().filter(q=>q.queryKey[0]==='resource').length;}
// Isolates adapter overhead for ordinary directory browsing only. Not a full replacement.
export function useNativeResource(key,fetcher){
  const q=useQuery({queryKey:keyOf(key),queryFn:()=>fetcher(key,{signal:undefined}),refetchOnMount:'always'},resourceClient);
  return {data:q.data,error:q.error,loading:q.isPending,reload:q.refetch};
}

export async function coreBrowse(n,fetcher,mode){
  const options=i=>({queryKey:keyOf('contents:'+i),queryFn:()=>fetcher('contents:'+i),staleTime:0,gcTime:gc,refetchOnMount:'always'});
  if(mode==='client'){
    for(let i=0;i<n;i++){const d=await resourceClient.fetchQuery(options(i));if(d.id!==String(i))throw Error('wrong query data');}
    return;
  }
  let waiter=null,observer=new QueryObserver(resourceClient,options(0)),unsub;
  try{
    for(let i=0;i<n;i++){
      const ready=new Promise((resolve,reject)=>{waiter={resolve,reject,id:String(i)};});
      if(i===0)unsub=observer.subscribe(r=>{
        if(r.isError)waiter?.reject(r.error);
        else if(r.isSuccess&&r.data?.id===waiter?.id)waiter.resolve(r.data);
      });
      else observer.setOptions(options(i));
      const d=await ready;if(d.id!==String(i))throw Error('wrong observer data');
    }
  }finally{unsub?.();observer.destroy();}
}
// Probe is used only in an untimed build.
if(benchParams.get('probe')==='1'){
 const counts=globalThis.__benchProbe={methods:{},equal:{},stack:[]};
 for(const name of ['setOptions','getOptimisticResult','updateResult','createResult','trackResult']){
   const original=QueryObserver.prototype[name];
   if(typeof original!=='function')throw Error('missing probe '+name);
   QueryObserver.prototype[name]=function(...args){
     const path=[...counts.stack,name].join(' > ');
     counts.methods[path]=(counts.methods[path]||0)+1;
     counts.stack.push(name);
     try{return original.apply(this,args)}finally{counts.stack.pop();}
   };
 }
}
