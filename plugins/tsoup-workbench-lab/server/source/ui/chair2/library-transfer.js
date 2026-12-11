import {saveGamePackage} from './save-game-package.js';
import {t} from '/i18n/client.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=t(text);if(cls)e.className=cls;return e;};
export function libraryTransferUI({state,refresh}){
 let dialog,busy=false;
 function panel(title){dialog?.remove();dialog=el('dialog',null,'transfer-dialog');const h=el('h2',title),close=el('button','Close','text-button');close.type='button';close.onclick=()=>{if(!busy)dialog.close();};const header=el('div',null,'transfer-heading');header.append(h,close);dialog.append(header);dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});document.body.append(dialog);dialog.showModal();return dialog;}
 function feedback(box){const text=el('p',null,'transfer-status'),bar=el('progress');text.setAttribute('role','status');bar.hidden=true;bar.max=100;box.append(text,bar);return {text,bar,set(message,waiting=false){text.textContent=t(message);bar.hidden=!waiting;bar.removeAttribute('value');}};}
 function upload(path,file,status,selection){return new Promise((resolve,reject)=>{const req=new XMLHttpRequest();req.open('POST',path);req.setRequestHeader('content-type','application/octet-stream');req.setRequestHeader('x-game-desktop','1');req.responseType='json';if(selection!==undefined)req.setRequestHeader('x-tsoup-games',JSON.stringify(selection));
  req.upload.onprogress=e=>{if(e.lengthComputable){status.bar.value=e.loaded/e.total*100;status.text.textContent=t('Transferring package…')+' '+Math.round(status.bar.value)+'%';}};
  req.upload.onload=()=>status.set('Checking and saving package…',true);req.onerror=()=>reject(Error('The package could not be transferred. Try again.'));
  req.onload=()=>req.status>=200&&req.status<300?resolve(req.response):reject(Error(req.response?.error||'The package could not be transferred. Try again.'));req.send(file);
 });}
 function selectionControls(box,checks,onChange=()=>{}){
  const controls=el('div',null,'transfer-selection');
  for(const [text,value] of [['Select all',true],['Deselect all',false]]){const button=el('button',text,'text-button');button.type='button';button.onclick=()=>{if(busy)return;for(const check of checks)if(!check.disabled)check.checked=value;onChange();};controls.append(button);}
  box.append(controls);
 }
 function exportGame(id){
  const box=panel(id?'Export this game':'Export games');box.append(el('p','Rules, materials and prepared strategy, when available, travel together.','hint'));
  const list=el('div',null,'transfer-list'),checks=[];
  for(const g of state().games.filter(g=>!id||g.id===id)){const label=el('label',null,'transfer-item'),check=el('input');check.type='checkbox';check.value=g.id;const preparing=!!g.progress||g.strategy?.progress?.status==='running';check.checked=!preparing;check.disabled=preparing;const copy=el('span'),name=el('strong',g.name),detail=el('small',preparing?'Preparing the game…':g.ready?'Ready to play':'Preparation or clarification pending');copy.append(name,detail);if(g.strategy?.analysis||g.strategy?.sources?.length||g.strategy?.notes||g.strategy?.online)copy.append(el('small','Includes strategy materials'));label.append(check,copy);list.append(label);checks.push(check);}
  selectionControls(box,checks);box.append(list);const status=feedback(box),download=el('button','Export games','button primary');download.type='button';box.append(download);
  download.onclick=async()=>{if(busy)return;const ids=checks.filter(x=>x.checked&&!x.disabled).map(x=>x.value);if(!ids.length){status.set('Select at least one game to export.');return;}
   busy=true;download.disabled=true;status.set('Creating game package…',true);
   try{const name=await saveGamePackage(ids,{gameName:ids.length===1?state().games.find(g=>g.id===ids[0])?.name:''});status.set(t('Package saved in the location you chose:')+' '+name);}
   catch(e){status.set(e.name==='AbortError'?'Export cancelled.':e.message);}finally{busy=false;download.disabled=false;status.bar.hidden=true;}

  };
 };
 $('exportGames').onclick=()=>exportGame();
 $('importGames').onclick=()=>{
  const box=panel('Import game package');box.append(el('p','Rules and strategy materials in this package replace the existing game. Active matches keep their own copy.','hint'));
  const label=el('label','Game package','field'),input=el('input');input.type='file';input.accept='.tsoup,.chair2';input.id='gamePackageFile';label.append(input);box.append(label);
  const list=el('div',null,'transfer-list'),checks=[];selectionControls(box,checks,()=>{commit.disabled=!checks.some(c=>c.checked&&!c.disabled);});box.append(list);const status=feedback(box),commit=el('button','Import / update games','button primary');commit.id='confirmGameImport';commit.disabled=true;box.append(commit);let selected;
  input.onchange=async()=>{if(busy)return;commit.disabled=true;selected=input.files[0];list.replaceChildren();checks.length=0;if(!selected)return;if(selected.size>256*1024*1024){status.set('Choose a game package up to 256 MB.');selected=null;return;}
   busy=true;input.disabled=true;status.set('Checking game package…',true);
   try{const preview=await upload('/pc/library/preview-package',selected,status);for(const [index,g] of preview.games.map((game,index)=>[index,game]).sort((a,b)=>a[1].name.localeCompare(b[1].name,document.documentElement.lang,{sensitivity:'base',numeric:true}))){const row=el('label',null,'transfer-item'),copy=el('span'),check=el('input');check.type='checkbox';check.value=index;check.disabled=g.action==='included';check.checked=!check.disabled;check.onchange=()=>{commit.disabled=!checks.some(c=>c.checked&&!c.disabled);};checks.push(check);row.append(check);copy.append(el('strong',g.name),el('small',g.action==='included'?'Included with tsoup!':g.existing?'Replace existing game':g.ready?'Ready to play':'Preparation or clarification pending'));if(g.strategy)copy.append(el('small','Includes strategy materials'));if(g.existing&&!g.builtin&&!g.ready)copy.append(el('small','Imported rules still need preparation or clarification.'));row.append(copy);list.append(row);}commit.disabled=!preview.games.some(g=>g.action!=='included');status.set(commit.disabled?'All games are already included with tsoup!':'Review the list, then import or replace the games.');}
   catch(e){status.set(e.message);selected=null;}finally{busy=false;input.disabled=false;status.bar.hidden=true;}
  };
  commit.onclick=async()=>{if(busy||!selected)return;const indices=checks.filter(c=>c.checked&&!c.disabled).map(c=>Number(c.value));if(!indices.length)return;busy=true;commit.disabled=true;input.disabled=true;status.set('Importing games…',true);
   try{const result=await upload('/pc/library/import-package',selected,status,indices);await refresh();status.set(t('Games imported:')+' '+result.added.length+'. '+t('Games updated:')+' '+result.updated.length+'. '+t('Prepared games are ready to play.'));selected=null;for(const check of checks)check.disabled=true;}
   catch(e){status.set(e.message);commit.disabled=false;}finally{busy=false;input.disabled=false;status.bar.hidden=true;}
  };
 };
 return {exportGame,get busy(){return busy;}};
}
