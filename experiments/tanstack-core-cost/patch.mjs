import fs from 'node:fs';
const base='frontend/node_modules/@tanstack/query-core';
if(JSON.parse(fs.readFileSync(base+'/package.json')).version!=='5.107.1')throw Error('wrong version');
const mode=process.argv[2],dir=base+'/src';
const enabled=name=>mode===name||mode==='all';
function replace(file,old,next){const path=dir+'/'+file+'.ts',s=fs.readFileSync(path,'utf8');if(s.split(old).length!==2)throw Error('anchor mismatch '+file+' '+old);fs.writeFileSync(path,s.replace(old,next));}
if(enabled('hash'))replace('utils','export function hashKey(queryKey: QueryKey | MutationKey): string {\n  return JSON.stringify(queryKey, (_, val) =>','export function hashKey(queryKey: QueryKey | MutationKey): string {\n  // Ordinary primitive-only arrays: avoid invoking the replacer for every value.\n  if (Array.isArray(queryKey) && queryKey.every(part => part === null || (typeof part !== "object" && typeof part !== "function"))) return JSON.stringify(queryKey)\n  return JSON.stringify(queryKey, (_, val) =>');
if(enabled('defaults')){
 replace('queryClient','    const defaults = [...this.#queryDefaults.values()]','    if (!this.#queryDefaults.size) return {}\n    const defaults = [...this.#queryDefaults.values()]');
 replace('query','    if (this.state && this.state.data === undefined) {\n      const defaultState = getDefaultState(this.options)','    if (this.state && this.state.data === undefined && this.options.initialData !== undefined) {\n      const defaultState = getDefaultState(this.options)');
}
if(enabled('context')){
 replace('query','      addSignalProperty(context)\n      return context as FetchContext','      return context as FetchContext');
 replace('query','    behavior?.onFetch(context, this as unknown as Query)','    if (behavior) {\n      addSignalProperty(context)\n      behavior.onFetch(context, this as unknown as Query)\n    }');
}
if(enabled('notify')){
 replace('queryCache','  notify(event: QueryCacheNotifyEvent): void {\n    notifyManager.batch','  notify(event: QueryCacheNotifyEvent): void {\n    if (!this.hasListeners()) return\n    notifyManager.batch');
 replace('query','      this.observers.slice().forEach((observer) => {\n        observer.onQueryUpdate()\n      })','      if (this.observers.length) {\n        this.observers.slice().forEach((observer) => {\n          observer.onQueryUpdate()\n        })\n      }');
}
if(enabled('promise')){
 // Only alter allocation of the deferred promise, retaining all cancellation/retry logic.
 replace('retryer','  let promiseResolve: (data: TData) => void\n  let promiseReject: (error: TError) => void\n\n  const promise = new Promise<TData>((resolve, reject) => {\n    promiseResolve = resolve\n    promiseReject = reject\n  })','  const { promise, resolve: promiseResolve, reject: promiseReject } = Promise.withResolvers<TData>()');
}
