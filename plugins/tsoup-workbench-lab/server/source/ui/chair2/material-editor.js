import {t,currentLocale} from '/i18n/client.mjs';
const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
export function materialEditor({metadata,onChange}){
 const files=document.getElementById('materials'),notes=document.getElementById('notes'),form=document.getElementById('materialForm');
 const picker=el('span'),choose=el('button'),selection=el('span');picker.className='localized-file-picker';choose.type='button';choose.className='button';choose.id='chooseMaterials';selection.className='file-selection';selection.setAttribute('role','status');
 files.before(picker);picker.append(choose,files,selection);files.tabIndex=-1;files.setAttribute('aria-hidden','true');
 choose.onclick=e=>{e.preventDefault();files.click();};
 const folder=el('input'),chooseFolder=el('button'),folderNotice=el('p');folder.type='file';folder.multiple=true;folder.setAttribute('webkitdirectory','');folder.id='materialFolder';folder.tabIndex=-1;folder.setAttribute('aria-hidden','true');chooseFolder.id='chooseMaterialFolder';chooseFolder.type='button';chooseFolder.className='button';folderNotice.id='folderMaterialNotice';folderNotice.className='hint';folderNotice.setAttribute('role','status');selection.before(chooseFolder,folder);picker.after(folderNotice);chooseFolder.onclick=e=>{e.preventDefault();folder.click();};
 folder.onchange=()=>{const ignored=[],incoming=[];const extensions=files.accept.toLowerCase().split(',');for(const f of [...folder.files].sort((a,b)=>(a.webkitRelativePath||a.name).localeCompare(b.webkitRelativePath||b.name,undefined,{numeric:true}))){const path=f.webkitRelativePath||f.name,name=path.replace(/[\\/]/g,' › ');if(!extensions.includes('.'+f.name.split('.').at(-1).toLowerCase())||name.length>160||!f.size){ignored.push(path);continue;}const copy=new File([f],name,{type:f.type,lastModified:f.lastModified});incoming.push(copy);}folder.value='';void merge(incoming,added=>{folderNotice.textContent=t('Files added from folder:')+' '+added+(ignored.length?' · '+t('Skipped unsupported, empty or excessively long file names:')+' '+ignored.join(', '):'');});};
 const pending=el('ul'),saved=document.getElementById('sources'),status=el('p'),discard=el('button',t('Discard changes'));
 pending.id='pendingMaterials';status.id='materialDraftStatus';status.setAttribute('role','status');discard.id='discardMaterials';discard.type='button';discard.className='button';
 notes.closest('label').after(pending,saved,metadata.notesElement,status,discard);
 let selected=[],removed=new Set(),key='',game=null,loading=false,locked=false,generation=0;
 // Keep unsaved work only while this panel is open. Never restore files from another chat.
 const drafts=new Map(),hashes=new WeakMap();
 window.addEventListener('tsoup-workbench-closed',()=>{generation++;drafts.clear();selected=[];});
 const fileKey=f=>[f.name,f.size,f.lastModified].join(':');
 const dirty=()=>selected.length>0||removed.size>0||!!notes.value.trim()||metadata.changed();
 function snapshot(){let expansions;try{expansions=metadata.read();}catch{return null;}return {files:selected,remove:[...removed],notes:notes.value,expansions,playerNotes:metadata.notes(),expected:(game?.sourceDetails||[]).map(s=>s.id)};}
 function remember(){if(!key||loading)return;const d=snapshot();if(d&&dirty()){drafts.set(key,d);}else if(!dirty()){drafts.delete(key);} }
 function changed(){remember();render();onChange();}
 async function digest(file){
  if(!hashes.has(file)){
   const bytes=await file.arrayBuffer();
   const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
   hashes.set(file,Array.from(hash,v=>v.toString(16).padStart(2,'0')).join(''));
  }
  return hashes.get(file);
 }
 async function merge(incoming,done){
  const n=generation,previous=selected.length;
  loading=true;folderNotice.textContent='';render();onChange();
  try{
   const next=[],index=new Map(),savedHashes=new Set((game.sourceDetails||[]).filter(s=>!removed.has(s.id)).flatMap(s=>[s.sha256,s.originalSha256].filter(Boolean)));
   let skipped=0;
   for(const file of [...selected,...incoming]){
    if(n!==generation)return;
    if(file.size>(/\.json$/i.test(file.name)?4:40)*1024*1024)throw Error(t('File too large: ')+file.name);
    let hash;
    try{hash=await digest(file);}catch{throw Error(t('Could not read the file.')+' '+file.name);}
    if(savedHashes.has(hash)){skipped++;continue;}
    if(index.has(hash)){
     const i=index.get(hash);
     if(file.name.includes(' › ')&&!next[i].name.includes(' › '))next[i]=file;
     skipped++;continue;
    }
    index.set(hash,next.length);next.push(file);
   }
   if(n!==generation)return;
   selected=next;done?.(Math.max(0,next.length-previous));
   if(skipped)folderNotice.textContent+=(folderNotice.textContent?' · ':'')+t('Duplicates skipped:')+' '+skipped;
  }catch(e){if(n===generation)folderNotice.textContent=e.message;}
  finally{if(n===generation){loading=false;changed();}}
 }
 files.onchange=()=>{const incoming=[...files.files];files.value='';void merge(incoming);};notes.oninput=changed;
 function render(){
  choose.textContent=t('Choose files');chooseFolder.textContent=t('Choose folder and subfolders');chooseFolder.disabled=folder.disabled=choose.disabled=locked||loading;selection.textContent=selected.length?selected.length+' · '+t('Selected files'):t('No files selected');
  const pendingSig=JSON.stringify([selected.map(fileKey),locked,loading,currentLocale()]);if(pending.dataset.signature!==pendingSig){pending.dataset.signature=pendingSig;pending.replaceChildren();for(const f of selected){const row=el('li',f.name);const b=el('button','×');b.type='button';b.className='text-button';b.title=t('Remove file');b.setAttribute('aria-label',t('Remove file')+' '+f.name);b.disabled=locked||loading;b.onclick=()=>{selected=selected.filter(s=>s!==f);changed();};row.append(b);pending.append(row);}}
  const savedSig=JSON.stringify([game?.id,game?.sourceDetails,[...removed],locked,loading,currentLocale()]);if(saved.dataset.signature!==savedSig){saved.dataset.signature=savedSig;const opened=new Set([...saved.querySelectorAll('details[open]')].map(d=>d.dataset.source));saved.replaceChildren();for(const s of game?.sourceDetails||[]){const row=el('li'),label=s.noteNumber?el('details'):el('span',s.name);if(s.noteNumber){label.dataset.source=s.id;label.open=opened.has(s.id);label.append(el('summary',t('Note / instruction')+' '+s.noteNumber),el('p',s.text));}row.append(label);row.classList.toggle('material-removed',removed.has(s.id));const b=el('button',t(removed.has(s.id)?'Undo removal':'Remove file'));b.type='button';b.className='text-button';b.disabled=locked||loading;b.onclick=()=>{removed.has(s.id)?removed.delete(s.id):removed.add(s.id);changed();};row.append(b);saved.append(row);}}
  status.textContent=loading?t('Checking files…'):dirty()?t('Unsaved changes'):'';discard.hidden=!dirty();discard.disabled=locked||loading;choose.disabled=chooseFolder.disabled=files.disabled=notes.disabled=locked||loading;
 }
 discard.onclick=()=>{if(locked)return;folderNotice.textContent='';selected=[];removed.clear();notes.value='';metadata.discard();drafts.delete(key);render();onChange();};
 return {changed:dirty,notify:changed,get loading(){return loading;},get files(){return selected;},get removed(){return removed;},discard:()=>discard.click(),
  async save(post,id){if(loading)throw Error(t('Checking files…'));if(!dirty())return false;
   const snapshotGame=game,uploads=[];
   if(selected.length+(notes.value.trim()?1:0)>1000||selected.reduce((sum,f)=>sum+f.size,0)>140*1024*1024)throw Error(t('Select up to 1000 files and 140 MB per update. Remove some files and add them in a later update.'));
   const notice=document.getElementById('libNotice');
   for(const file of selected){
    if(notice)notice.textContent='Reading files... '+(uploads.length+1)+' / '+selected.length;
    if(file.size>(/\.json$/i.test(file.name)?4:40)*1024*1024)throw Error(t('File too large: ')+file.name);uploads.push({name:file.name,base64:await new Promise((resolve,reject)=>{const r=new FileReader();const timer=setTimeout(()=>r.abort(),45000);
    r.onload=()=>{clearTimeout(timer);resolve(r.result.split(',')[1]);};
    r.onerror=r.onabort=()=>{clearTimeout(timer);reject(Error('Could not read '+file.name+'. Select the file again.'));};r.readAsDataURL(file);})});}
   if(notes.value.trim())uploads.push({name:'Player instructions.txt',playerNote:true,base64:btoa(String.fromCharCode(...new TextEncoder().encode(notes.value.trim())))});
   if(uploads.reduce((n,f)=>n+f.base64.length,0)>190*1024*1024)throw Error(t('Select fewer files for this update.'));
   if(notice)notice.textContent="Saving materials...";
   await post('/pc/library/materials',{id,expected_sources:(snapshotGame.sourceDetails||[]).map(s=>s.id),remove:[...removed],uploads,expansions:metadata.read(),playerNotes:metadata.notes()});
   if(notice)notice.textContent='';
   selected=[];removed.clear();notes.value='';metadata.markSaved();drafts.delete(id);folderNotice.textContent='';render();return true;
  },
  update(g,busy){
   locked=busy;game=g;
   if(key!==g.id){
    ++generation;key=g.id;loading=false;folderNotice.textContent='';
    const d=drafts.get(key);
    selected=d?.files||[];removed=new Set((d?.remove||[]).filter(id=>g.sourceDetails?.some(s=>s.id===id)));
    notes.value=d?.notes||'';
    if(d)metadata.restore(d.expansions,d.playerNotes);
   }
   const savedHashes=new Set((g.sourceDetails||[]).filter(s=>!removed.has(s.id)).flatMap(s=>[s.sha256,s.originalSha256].filter(Boolean)));
   if(savedHashes.size&&!loading&&selected.some(f=>savedHashes.has(hashes.get(f)))){
    selected=selected.filter(f=>!savedHashes.has(hashes.get(f)));remember();
   }
   render();
  }
 };
}
