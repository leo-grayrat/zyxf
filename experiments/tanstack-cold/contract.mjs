import assert from 'node:assert/strict';
import {QueryClient,QueryObserver} from '../frontend/node_modules/@tanstack/query-core/build/modern/index.js';
import {shallowEqualObjects} from '../frontend/node_modules/@tanstack/query-core/build/modern/utils.js';
const equal=(a,b)=>{if(!b||Object.keys(a).length!==Object.keys(b).length)return false;for(const key of Object.keys(a)){if(!Object.prototype.hasOwnProperty.call(b,key)||a[key]!==b[key])return false;}return true;};
const objects=[{}, {a:1},{a:undefined},{b:undefined},{a:NaN},{a:0},{a:-0},{a:1,b:2},Object.assign(Object.create(null),{a:1}),{a:null},{a:[1]},['x']];
for(const a of objects)for(const b of [...objects,undefined])assert.equal(shallowEqualObjects(a,b),equal(a,b));
const client=new QueryClient({defaultOptions:{queries:{gcTime:Infinity,retry:false}}});
try{
 let resolve;const options={queryKey:['test'],queryFn:()=>new Promise(r=>resolve=r),enabled:true};
 const observer=new QueryObserver(client,options);
 const un=observer.subscribe(()=>{});
 try{
  const query=observer.getCurrentQuery();
  assert.equal(query.state.fetchStatus,'fetching');
  const before={...query.state};
  const restoring=observer.getOptimisticResult({...client.defaultQueryOptions(options),_optimisticResults:'isRestoring'});
  assert.equal(restoring.fetchStatus,'idle');
  assert.deepEqual(query.state,before); // restore view must not mutate live query
  resolve({value:1});await query.promise;
  assert.equal(observer.getCurrentResult().data.value,1);
 }finally{un();observer.destroy();}
}finally{client.clear();}
console.log('PATCH_CONTRACT_OK',process.argv[2]);
