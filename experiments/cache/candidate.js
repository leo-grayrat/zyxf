// Compatibility adapter: the query library owns cache, subscriptions and cancellation.
import { QueryClient, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo } from 'react';

export const resourceClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: 5 * 60 * 1000,
      staleTime: 0,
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
    gcTime: cache ? 5 * 60 * 1000 : 0,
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
      staleTime: 0, gcTime: cache ? 5 * 60 * 1000 : 0,
    })).catch(() => { /* errors are exposed through the query state */ });
  }, [enabled, key, fetcherCell, cache]);
  return {
    data: enabled ? query.data : undefined,
    error: enabled ? query.error : null,
    loading: enabled && query.isPending,
    reload,
  };
}
