import {createParser} from 'eventsource-parser';
const encoder=new TextEncoder();
// Explicit legacy mode: preserve historical per-data-line behavior. Ambiguous
// newline-only JSON streams cannot in general be autodetected as SSE.
export function createSseSplitter({maxLineBytes=256*1024,maxStreamBytes=4*1024*1024}={}){
  let buffer='',total=0,failed=false,out=[];
  const parser=createParser({onEvent:e=>out.push(e.data)});
  const reject=()=>{failed=true;buffer='';parser.reset();out=[];throw Object.assign(new Error('size limit'),{status:502})};
  function line(raw){
    if(encoder.encode(raw).byteLength>maxLineBytes)reject();
    const s=raw.trim();
    if(s.startsWith('data:'))parser.feed('data: '+s.slice(5).trim()+'\n\n');
  }
  const drain=()=>{const v=out;out=[];return v};
  return {push(text){
    if(failed)reject();
    total+=encoder.encode(text).byteLength;if(total>maxStreamBytes)reject();
    buffer+=text;let n;while((n=buffer.indexOf('\n'))>=0){line(buffer.slice(0,n));buffer=buffer.slice(n+1)}
    if(encoder.encode(buffer).byteLength>maxLineBytes)reject();
    return drain();
  },end(){if(failed)reject();if(buffer)line(buffer);buffer='';parser.reset();return drain()}};
}
