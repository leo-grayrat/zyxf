import {createSseSplitter as original} from '../../backend/src/llmProtocols.js';
import {createSseSplitter as strict} from './strict.mjs';
import {createSseSplitter as legacy} from './legacy.mjs';
import {createSseSplitter as old} from './historical-a.mjs';
import {createSseSplitter as submitted} from './historical-c.mjs';
export const variants={A:old,B:original,C:submitted,D_standard:strict,D_legacy:legacy};
const enc=new TextEncoder();
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fixtures=[
 ['standard','single','data: {"x":1}\n\n',['{"x":1}']],
 ['standard','multiline-json','data: {\ndata: "x":1\ndata: }\n\n',['{\n"x":1\n}']],
 ['standard','crlf','data: 中文😀\r\n\r\ndata: second\r\n\r\n',['中文😀','second']],
 ['standard','cr-only','data: first\r\rdata: second\r\r',['first','second']],
 ['standard','comment-event-id',': heartbeat\nevent: message\nid: 4\ndata: ok\n\n',['ok']],
 ['standard','empty-data','data:\n\n',['']],
 ['standard','space-preservation','data:  keep  \n\n',[' keep  ']],
 ['standard','field-without-colon','data\n\n',['']],
 ['standard','leading-bom','\ufeffdata: hello\n\n',['hello']],
 ['standard','unknown-leading-space',' data: wrong\ndata: right\n\n',['right']],
 ['standard','unterminated-eof','data: incomplete\n',[]],
 ['legacy','no-blank-lines','data: {"x":1}\ndata: {"x":2}\ndata: [DONE]\n',['{"x":1}','{"x":2}','[DONE]']],
 ['legacy','missing-final-newline','data: {"x":1}\ndata: [DONE]',['{"x":1}','[DONE]']],
 ['legacy','trimming',' data:  hi  \n',['hi']],
 ['legacy','ordinary','data: {"x":1}\n\n',['{"x":1}']],
];
function chunks(text,seed){
  const bytes=enc.encode(text),dec=new TextDecoder(),out=[];
  let i=0;while(i<bytes.length){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const n=1+seed%19;out.push(dec.decode(bytes.subarray(i,i+n),{stream:true}));i+=n}
  out.push(dec.decode());return out;
}
function collect(factory,parts,opts){
  const p=factory(opts),out=[];for(const s of parts)out.push(...p.push(s));out.push(...p.end());return out;
}
export function correctness(names=Object.keys(variants)){
  const rows=[];
  for(const [kind,name,input,expected] of fixtures){
    const row={kind,name};
    for(const label of names){
      let pass=0,example=null;
      for(let seed=1;seed<=64;seed++){
        try{const got=collect(variants[label],chunks(input,seed));if(same(got,expected))pass++;else if(example===null)example=got}catch(e){if(example===null)example=String(e)}
      }
      row[label]={pass,total:64,example};
    }
    rows.push(row);
  }
  // Generated valid streams: oracle constructed from data fields, not another parser.
  const random={kind:'standard',name:'generated-128-streams'};
  for(const label of names){
    let pass=0,example=null;
    for(let i=1;i<=128;i++){
      const nl=['\n','\r\n','\r'][i%3],expected=['中文😀 '+i,'a\nb '+i,''];
      const s=expected.map(d=>d.split('\n').map(v=>'data: '+v).join(nl)+nl+nl).join('');
      try{const got=collect(variants[label],chunks(s,i));if(same(got,expected))pass++;else if(example===null)example=got}catch(e){if(example===null)example=String(e)}
    }
    random[label]={pass,total:128,example};
  }
  rows.push(random);
  const limits=[];
  for(const label of names){
    const tests=[['line/event', 'data: '+'中'.repeat(100),{maxLineBytes:64,maxEventBytes:64,maxStreamBytes:4096}],['total', 'data: x\n\n'.repeat(50),{maxStreamBytes:128,maxLineBytes:64,maxEventBytes:64}]];
    for(const [name,input,opts] of tests){
      const p=variants[label](opts);let rejected=false,sticky=false;
      try{for(const s of chunks(input,8))p.push(s);p.end()}catch(e){rejected=e.status===502;try{p.end()}catch(e){sticky=e.status===502}}
      limits.push({label,name,rejected,sticky});
    }
  }
  return {rows,limits};
}
export function commonInput(count=4000,seed=42){
  const payload=Array.from({length:count},(_,i)=>JSON.stringify({choices:[{delta:{content:'资料😀'+i}}]}));
  const text=payload.map(x=>'data: '+x+'\n\n').join('');
  return {parts:chunks(text,seed),payload,bytes:enc.encode(text).length};
}
export function runCommon(label,input,loops=1){
  let count=0;const factory=variants[label];
  for(let i=0;i<loops;i++){const out=collect(factory,input.parts);if(!same(out,input.payload))throw Error('wrong common stream: '+label);count+=out.length}
  return count;
}
export function measure(label,input,loops=8){
  const f=variants[label];let count=0,first=null;const start=performance.now();
  for(let i=0;i<loops;i++){const p=f();for(const chunk of input.parts){const out=p.push(chunk);count+=out.length;if(out.length&&first===null)first=performance.now()-start;}count+=p.end().length;}
  if(count!==input.payload.length*loops)throw Error('wrong count: '+label);
  return {ms:performance.now()-start,firstMs:first,events:count,bytes:input.bytes*loops};
}
