import fs from 'node:fs';
const root='frontend/node_modules/@tanstack/query-core';
const version=JSON.parse(fs.readFileSync(root+'/package.json','utf8')).version;
if(version!=='5.107.1')throw Error('unexpected installed version '+version);
const mode=process.argv[2];
if(!['keys','copy','both','probe'].includes(mode))throw Error('invalid patch mode');
const utils=root+'/build/modern/utils.js',obs=root+'/build/modern/queryObserver.js';
function replace(path,fn){const before=fs.readFileSync(path,'utf8'),after=fn(before);if(before===after)throw Error('no edit '+path);fs.writeFileSync(path,after);console.log('PATCH',mode,path);}
if(mode==='keys'||mode==='both')replace(utils,s=>{
 const re=/function shallowEqualObjects\(a, b\) \{\s*if \(!b \|\| Object\.keys\(a\)\.length !== Object\.keys\(b\)\.length\) return false;\s*for \(const key of Object\.keys\(a\)\) if \(!hasOwn\.call\(b, key\) \|\| a\[key\] !== b\[key\]\) return false;\s*return true;\s*\}/;
 if(!re.test(s))throw Error('published keys anchor missing');
 return s.replace(re,'function shallowEqualObjects(a,b) {\n  if (!b) return false;\n  const keys = Object.keys(a);\n  if (keys.length !== Object.keys(b).length) return false;\n  for (const key of keys) if (!hasOwn.call(b,key) || a[key] !== b[key]) return false;\n  return true;\n}');
});
if(mode==='copy'||mode==='both')replace(obs,s=>{
 const a=/let newState = \{\s*\.\.\.state\s*\};?/;
 const b=/newState\.fetchStatus = ['"]idle['"];?/;
 if(!a.test(s)||!b.test(s)){const i=s.indexOf('let newState');console.log('ACTUAL_STATE_SOURCE',s.slice(Math.max(0,i-100),Math.max(0,i)+1800));throw Error('copy anchor missing');}
 return s.replace(a,'let newState = state;').replace(b,'newState = { ...newState, fetchStatus: "idle" };');
});
if(mode==='probe')replace(utils,s=>{
 const re=/function shallowEqualObjects\(a, b\)\s*\{/;
 if(!re.test(s))throw Error('probe anchor missing');
 return s.replace(re,`function shallowEqualObjects(a, b) {
   const result = benchShallowEqualObjects(a, b);
   const p=globalThis.__benchProbe;
   if(p){
     const key=p.stack.join(' > ')||'outside observer';
     const row=p.equal[key]??(p.equal[key]={calls:0,equal:0,keys:0});
     row.calls++;row.equal+=Number(result);row.keys+=Object.keys(a).length;
   }
   return result;
 }
 function benchShallowEqualObjects(a, b) {`);
});
