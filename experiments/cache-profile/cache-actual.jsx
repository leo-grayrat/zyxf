import React,{useLayoutEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {BrowserRouter} from 'react-router-dom';
import {I18nextProvider} from 'react-i18next';
import i18n from './src/i18n/index.js';
import './src/index.css';
import ItemList from './src/pages/Browse/ItemList.jsx';
import {useFolderContents} from './src/pages/Browse/useFolderContents.js';
import KnowledgeGraph from './src/components/KnowledgeGraph.jsx';
import {useFolderTree} from './src/hooks/useFolderTree.js';
import {invalidateResource,__resetResourceStore} from './src/data/resource.js';
const p=new URLSearchParams(location.search),size=Number(p.get('size')),scenario=p.get('scenario'),sort=p.get('sort')||'manual';
const root=createRoot(document.getElementById('root')),sleep=ms=>new Promise(r=>setTimeout(r,ms));
window.benchCounts={list:0,row:0,graphBuild:0,layout:0,layoutMs:0};
const noop=()=>{},callbacks=Object.fromEntries(['onEnterFolder','onPreviewFile','onDeleteFolder','onDeleteFile','onRenameFolder','onRenameFile','onDownloadFile','onDragStart','onDragEnd','onRowDragOver','onRowDragLeave','onRowDrop'].map(k=>[k,noop]));
let last,refresh;
function List(){
 const s=useFolderContents(1);
 useLayoutEffect(()=>{if(sort!=='manual')s.setSort(sort)},[s.setSort]);
 useLayoutEffect(()=>{last=s;refresh=s.refresh});
 return s.loading?<div>Loading</div>:s.err?<div data-error>{s.err}</div>:<ItemList data={s.data} isAdmin={false} dragging={null} dropZone={null} {...callbacks}/>;
}
function TreeWitness(){const s=useFolderTree();useLayoutEffect(()=>{last=s});return null}
function App(){return <I18nextProvider i18n={i18n}><BrowserRouter>{scenario==='graph'?<><TreeWitness/><KnowledgeGraph currentId={1}/></>:<List/>}</BrowserRouter></I18nextProvider>}
const wait=async fn=>{for(let i=0;i<600;i++){if(document.querySelector('[data-error]'))throw Error(document.querySelector('[data-error]').textContent);if(fn())return;await sleep(5)}throw Error('view not ready '+JSON.stringify({last:!!last,counts:window.benchCounts,rows:document.querySelectorAll('[data-glide-row]').length}));};
const ready=()=>scenario==='graph'?last?.tree&&!last.loading&&document.querySelector('svg g[transform]')&&window.benchCounts.layout>0:last?.data&&!last.loading&&document.querySelectorAll('[data-glide-row]').length===size&&last.sort===sort;
const frames=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
window.actual={
 async mount(){await i18n.changeLanguage('zh');flushSync(()=>root.render(<App/>));await wait(ready);await frames();return {...window.benchCounts}},
 async trigger(){if(scenario==='graph')window.dispatchEvent(new Event('folders-changed'));else refresh();},
 async settle(expectedName){await wait(()=>ready()&&(!expectedName||document.body.textContent.includes(expectedName)));await frames();return {...window.benchCounts}},
 counts(){return {...window.benchCounts}},
 async stop(){flushSync(()=>root.render(null));__resetResourceStore();}
};