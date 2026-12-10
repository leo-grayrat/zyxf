import fs from 'node:fs';
function edit(path,from,to){const s=fs.readFileSync(path,'utf8');if(!s.includes(from))throw Error('anchor missing '+path+' '+from);fs.writeFileSync(path,s.replace(from,to))}
const list='frontend/src/pages/Browse/ItemList.jsx';
edit(list,'  const { t } = useTranslation();','  if(window.benchCounts)window.benchCounts.list++;\n  const { t } = useTranslation();');
edit(list,"  const { t } = useTranslation();\n  const isFolder = item.type === 'folder';","  if(window.benchCounts)window.benchCounts.row++;\n  const { t } = useTranslation();\n  const isFolder = item.type === 'folder';");
const graph='frontend/src/components/KnowledgeGraph.jsx';
edit(graph,'export function buildGraph(tree, rootFiles, rootName) {','export function buildGraph(tree, rootFiles, rootName) {\n  if(window.benchCounts)window.benchCounts.graphBuild++;');
edit(graph,'    sim.tick(300); // settle deterministically','    const benchStart=performance.now();\n    sim.tick(300); // settle deterministically\n    if(window.benchCounts){window.benchCounts.layout++;window.benchCounts.layoutMs+=performance.now()-benchStart;}');
