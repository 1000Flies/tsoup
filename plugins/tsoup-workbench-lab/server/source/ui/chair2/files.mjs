import {readFile} from 'node:fs/promises';
import {authoringManual} from './local-manual.mjs';
const types={'.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml'};
// Public artwork only. No arbitrary paths, project files or application data.
export async function chairAsset(req,res,path,reply){
  if(req.method==='GET'&&['/tsoup/user-manual.html','/tsoup/manual-behaviour.js','/tsoup/help-content.js'].includes(path)){
    const live=await authoringManual();
    if(live){reply(res,200,path.endsWith('.html')?live.html:path.endsWith('help-content.js')?live.module:live.script,path.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8');return true;}
  }
  // Only the packaged public manual is exposed; never arbitrary HTML paths.
  if(req.method==='GET'&&path==='/tsoup/user-manual.html'){
    try{reply(res,200,await readFile(new URL('./user-manual.html',import.meta.url)),'text/html; charset=utf-8');}
    catch{reply(res,404,{error:'NOT_FOUND'});}return true;
  }
  if(req.method!=='GET'||!/^\/tsoup\/(?:(?:assets|fonts)\/)?[A-Za-z0-9_-]+\.(?:css|js|woff2|webp|png|svg)$/.test(path))return false;
  const relative=path.slice('/tsoup/'.length),ext=relative.slice(relative.lastIndexOf('.'));
  try{const data=await readFile(new URL(relative,import.meta.url));reply(res,200,data,types[ext]);}
  catch{reply(res,404,{error:'NOT_FOUND'});}
  return true;
}
