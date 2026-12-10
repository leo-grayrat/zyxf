import fs from 'node:fs';
const mode=process.argv[2],base='frontend/bench-core/src/';
function edit(name,from,to){const p=base+name+'.ts',s=fs.readFileSync(p,'utf8');if(s.split(from).length!==2)throw Error('anchor '+name+' '+from);fs.writeFileSync(p,s.replace(from,to))}
const enabled=x=>mode===x||mode==='all';
if(enabled('defaults')){
 edit('queryCache','      query = new Query({','      const registeredDefaults = client.getQueryDefaults(queryKey)\n      query = new Query({');
 edit('queryCache','        defaultOptions: client.getQueryDefaults(queryKey),','        defaultOptions: Reflect.ownKeys(registeredDefaults).length ? registeredDefaults : undefined,');
 edit('query','    if (this.state && this.state.data === undefined) {','    if (this.state && this.state.data === undefined && this.options.initialData !== undefined) {');
}
if(enabled('notify')){
 edit('queryCache','  notify(event: QueryCacheNotifyEvent): void {\n    notifyManager.batch','  notify(event: QueryCacheNotifyEvent): void {\n    if (!this.hasListeners()) return\n    notifyManager.batch');
 edit('query','    this.state = reducer(this.state)\n\n    notifyManager.batch','    this.state = reducer(this.state)\n\n    if (!this.observers.length && !this.#cache.hasListeners()) return\n    notifyManager.batch');
}
if(enabled('state')){
 // The default state is already the current state during creation. For the normal fetch
 // with no initial data, avoid the extra temporary fetchState object via direct fields.
 // Preserve key insertion order and the existing success/error/revert semantics.
 const p=base+'query.ts',s=fs.readFileSync(p,'utf8');
 const a=s.indexOf("        case 'fetch':"),b=s.indexOf("        case ",a+20);
 if(a<0||b<0)throw Error('fetch reducer anchor');
 const block=s.slice(a,b);
 console.log('FETCH_REDUCER',block);
 const old='...fetchState(state.data, this.options),';
 if(!block.includes(old))throw Error('fetch state anchor');
 fs.writeFileSync(p,s.slice(0,a)+block.replace(old,`fetchFailureCount: 0,
            fetchFailureReason: null,
            fetchStatus: canFetch(this.options.networkMode) ? 'fetching' : 'paused',
            ...(state.data === undefined ? { error: null, status: 'pending' as const } : {}),`)+s.slice(b));
}
if(mode==='census')edit('query','  get meta(): QueryMeta | undefined {',`  benchFields() {
    return {query:this, options:this.options, state:this.state, initialState:this.#initialState, revertState:this.#revertState, defaults:this.#defaultOptions, observers:this.observers, retryer:this.#retryer, fetchPromise:this.#fetchPromise, queryKey:this.queryKey, queryFn:this.options.queryFn}
  }
  get meta(): QueryMeta | undefined {`);
