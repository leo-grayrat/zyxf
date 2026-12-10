import fs from 'node:fs';
const mode=process.argv[2],base='frontend/bench-core/src/';
function edit(name,from,to){const p=base+name+'.ts',s=fs.readFileSync(p,'utf8');if(s.split(from).length!==2)throw Error('anchor '+name+' '+from);fs.writeFileSync(p,s.replace(from,to))}
const enabled=x=>mode===x||mode==='all';
if(enabled('lazy')){
 edit('query','    const abortController = new AbortController()',
 `    let abortController: AbortController | undefined
    let aborted = false
    const getSignal = () => {
      if (!abortController) {
        abortController = new AbortController()
        if (aborted) abortController.abort()
      }
      return abortController.signal
    }`);
 edit('query','        [fetchSignal]: { value: abortController.signal, enumerable: true },',
 `        [fetchSignal]: { get: getSignal, enumerable: true },`);
 edit('query','            return abortController.signal','            return getSignal()');
 edit('query','        abortController.abort()','        aborted = true\n        abortController?.abort()');
}
if(enabled('options')){
 edit('queryClient','      const query = this.#queryCache.build(this, defaultedOptions)\n\n      const isStale',
 `      // A new ordinary query with no user callback at construction already has
      // the merged options. Existing queries must still receive new options.
      const existing = this.#queryCache.get<TQueryFnData, TError, TQueryData, TQueryKey>(defaultedOptions.queryHash)
      const query = existing ?? this.#queryCache.build(this, defaultedOptions)
      const initialized = !existing &&
        !this.#queryCache.hasListeners() &&
        defaultedOptions.initialData === undefined &&
        typeof defaultedOptions.staleTime !== 'function'

      const isStale`);
 edit('queryClient','        ? await query.fetch(defaultedOptions)','        ? await query.fetch(initialized ? undefined : defaultedOptions)');
}
