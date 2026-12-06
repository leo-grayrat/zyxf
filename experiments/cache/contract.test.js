import {describe,it,expect,vi,afterEach} from 'vitest';
import {renderHook,act,waitFor,cleanup} from '@testing-library/react';
import {useResource,invalidateResource,__resetResourceStore} from '../data/resource.js';
afterEach(()=>{cleanup();__resetResourceStore();});
describe('independent resource behavior contract',()=>{
  it('ordinary abandoned request completes and is immediately reusable',async()=>{
    const pending=[];const signals=[];
    const f=vi.fn((key,{signal})=>{signals.push(signal);return new Promise(resolve=>pending.push({key,resolve}));});
    const h=renderHook(({k})=>useResource(k,f,{revalidateOnMount:false}),{initialProps:{k:'a'}});
    await waitFor(()=>expect(pending.length).toBe(1));
    h.rerender({k:'b'});await waitFor(()=>expect(pending.length).toBe(2));
    expect(signals[0].aborted).toBe(false);
    await act(async()=>pending[0].resolve('A'));
    h.rerender({k:'a'});await waitFor(()=>expect(h.result.current.data).toBe('A'));
    expect(f).toHaveBeenCalledTimes(2);
    await act(async()=>pending[1].resolve('B'));
  });
  it('search abandonment aborts and reopening does not reuse the prior result',async()=>{
    const calls=[];const f=vi.fn((k,{signal})=>new Promise(resolve=>calls.push({signal,resolve})));
    const h=renderHook(()=>useResource('search:x',f,{cache:false}));await waitFor(()=>expect(calls.length).toBe(1));h.unmount();
    await waitFor(()=>expect(calls[0].signal.aborted).toBe(true));
    const h2=renderHook(()=>useResource('search:x',f,{cache:false}));expect(h2.result.current.data).toBeUndefined();
    await waitFor(()=>expect(calls.length).toBe(2));await act(async()=>calls[1].resolve('new'));await waitFor(()=>expect(h2.result.current.data).toBe('new'));await act(async()=>calls[0].resolve('stale'));expect(h2.result.current.data).toBe('new');
  });
  it('invalidating prefix aborts old transport and prevents late result from overwriting',async()=>{
    const calls=[];const f=vi.fn((k,{signal})=>new Promise(resolve=>calls.push({signal,resolve})));
    const h=renderHook(()=>useResource('contents:1',f));await waitFor(()=>expect(calls.length).toBe(1));act(()=>invalidateResource('contents:'));await waitFor(()=>expect(calls.length).toBe(2));expect(calls[0].signal.aborted).toBe(true);await act(async()=>calls[1].resolve('new'));await waitFor(()=>expect(h.result.current.data).toBe('new'));await act(async()=>calls[0].resolve('old'));expect(h.result.current.data).toBe('new');
  });
});
