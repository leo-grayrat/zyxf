import fs from 'node:fs';
import zlib from 'node:zlib';
const dir='frontend/dist';const files=fs.readdirSync(dir+'/assets').filter(x=>x.endsWith('.js'));const size=f=>zlib.gzipSync(fs.readFileSync(dir+'/'+f)).length;
const manifest=JSON.parse(fs.readFileSync(dir+'/.vite/manifest.json','utf8'));
const root=Object.keys(manifest).find(k=>manifest[k].isEntry);const seen=new Set();
function walk(k){if(seen.has(k))return;seen.add(k);for(const i of manifest[k]?.imports??[])walk(i)}
walk(root);const entryFiles=[...seen].map(k=>manifest[k]?.file).filter(f=>f?.endsWith('.js'));
const out={variant:process.argv[2],entryFiles,initialJsGzip:entryFiles.reduce((s,f)=>s+size(f),0),allJsGzip:files.reduce((s,f)=>s+size('assets/'+f),0)};
fs.mkdirSync('experiment-results',{recursive:true});fs.writeFileSync('experiment-results/bundle-'+process.argv[2]+'.json',JSON.stringify(out,null,2));console.log('CACHE_BUNDLE '+JSON.stringify(out));
