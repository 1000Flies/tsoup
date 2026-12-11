import {readFile} from 'node:fs/promises';

// Only these fixed authoring locations are considered. Outside the project,
// the installer/portable build always uses its bundled, independent snapshot.
export async function authoringManual(){
  const directory=new URL('.',import.meta.url);
  let source;
  if(directory.pathname.endsWith('/Development/ui/chair2/'))source='../../tsoup-web/quick-guide.html';
  else if(directory.pathname.endsWith('/App/application/ui/'))source='../../../Development/tsoup-web/quick-guide.html';
  else return null;
  try{
    const html=await readFile(new URL(source,directory),'utf8');
    const data=html.match(/<script type="application\/json" id="tsoup-help-data">\s*([\s\S]*?)<\/script>/);
    const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    if(!data||scripts.length!==1)return null;
    const help=JSON.parse(data[1]);
    return {html:html.replace('</head>','<link rel="stylesheet" href="/tsoup/manual-theme.css"></head>').replace(scripts[0][0],'<script src="/tsoup/manual-behaviour.js"></script>'),script:scripts[0][1],module:Object.entries(help).map(([key,value])=>'export const '+key+' = '+JSON.stringify(value)+';').join('\n')};
  }catch{return null;}
}
