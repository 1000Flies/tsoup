import {t} from '/i18n/client.mjs';
export function expansionEditor({before,id,save,playerNotes=true,onChange=()=>{}}){
 const section=document.createElement('section');section.id=id;section.className='expansion-editor';
 const title=document.createElement('h3'),list=document.createElement('div'),add=document.createElement('button'),status=document.createElement('p');
 title.textContent=t('Expansions');add.type='button';add.className='button';add.textContent='+ '+t('Add expansion');status.setAttribute('role','status');
 section.append(title,list,add,status);before.before(section);
 const notesLabel=document.createElement('label');notesLabel.className='field';notesLabel.textContent=t('Notes for the player');
 const notes=document.createElement('textarea');notes.maxLength=6000;notes.rows=3;notes.placeholder=t('For example: includes digital text for every card.');notesLabel.append(notes);section.insertBefore(notesLabel,status);
 const help=document.createElement('p');help.className='hint';help.textContent=t('Shown when choosing this game. These are player-facing notes, not instructions for the AI.');notesLabel.after(help);
 const notesElement=document.createElement('section');notesElement.append(notesLabel,help);section.append(notesElement);notesElement.hidden=!playerNotes;
 const drafts=new Map();let key='',baseline='[]',notesBaseline='',locked=false,saving=false;
 const values=()=>[...list.children].map(row=>({id:row.dataset.id,name:row.querySelector('[data-name]').value.trim(),link:row.querySelector('[data-link]').value.trim()}));
 const changed=()=>JSON.stringify(values())!==baseline||notes.value!==notesBaseline;
 notes.oninput=()=>{status.textContent=t('Unsaved changes');buttons();};
 const saveButton=save?document.createElement('button'):null;
 function buttons(){add.disabled=locked||saving;if(saveButton){saveButton.disabled=locked||saving||!changed();saveButton.hidden=!changed();}}
 section.addEventListener('input',()=>onChange());section.addEventListener('click',()=>queueMicrotask(onChange));notesElement.addEventListener('input',()=>onChange());
 function row(item={id:crypto.randomUUID(),name:'',link:''}){
  const box=document.createElement('div');box.className='expansion-row';box.dataset.id=item.id;
  for(const [field,text,value]of [['name','Expansion name',item.name],['link','Web link or BGG ID (optional)',item.link||'']]){
   const label=document.createElement('label');label.className='field';label.textContent=t(text);
   const input=document.createElement('input');input.dataset[field]='';input.value=value;input.maxLength=field==='name'?160:2000;input.disabled=locked;input.oninput=()=>{status.textContent=t('Unsaved changes');buttons();};label.append(input);box.append(label);
  }
  const remove=document.createElement('button');remove.type='button';remove.className='text-button';remove.textContent='×';remove.title=t('Remove expansion');remove.setAttribute('aria-label',t('Remove expansion'));remove.onclick=()=>{box.remove();buttons();};remove.disabled=locked;box.append(remove);list.append(box);return box;
 }
 add.onclick=()=>{row().querySelector('input').focus();buttons();};
 if(saveButton){saveButton.type='button';saveButton.className='button primary';saveButton.textContent=t('Save expansions & player notes');section.append(saveButton);saveButton.onclick=()=>void persist().catch(()=>{});}
 async function persist(){
  if(!save||!changed())return false;
  const items=read();saving=true;buttons();status.textContent=t('Saving…');
  try{await save(key,items,notes.value);baseline=JSON.stringify(items);notesBaseline=notes.value;drafts.delete(key);status.textContent=t('Expansions saved. Add their rule files below, then update the rules.');return true;}
  catch(e){status.textContent=t(e.message);throw e;}finally{saving=false;buttons();}
 }
 function read(){const items=values();if(items.some(x=>!x.name))throw Error(t('Enter a name for every expansion.'));if(new Set(items.map(x=>x.name.toLocaleLowerCase())).size!==items.length)throw Error(t('Use each expansion only once.'));return items;}
 return {read,persist,changed,notes:()=>notes.value,element:section,notesElement,
  discard(){drafts.delete(key);list.replaceChildren();for(const item of JSON.parse(baseline))row(item);notes.value=notesBaseline;status.textContent='';buttons();},
  markSaved(){baseline=JSON.stringify(read());notesBaseline=notes.value;drafts.delete(key);status.textContent='';buttons();},
  restore(items,playerNotes){list.replaceChildren();for(const item of items||[])row(item);notes.value=playerNotes||'';buttons();},
  reset(){key='';baseline='[]';notes.value=notesBaseline='';list.replaceChildren();status.textContent='';buttons();},
  update(game,disabled=false){
   if(!game)return;const next=JSON.stringify((game.expansions||[]).map(x=>({...x,link:x.link||''})));
   if(game.id!==key){if(key&&changed())drafts.set(key,{items:values(),notes:notes.value});key=game.id;baseline=next;notesBaseline=game.playerNotes||'';notes.value=drafts.get(key)?.notes??notesBaseline;list.replaceChildren();for(const item of drafts.get(key)?.items||JSON.parse(next))row(item);status.textContent=drafts.has(key)?t('Unsaved changes'):'';}
   else if(!changed()&&(next!==baseline||(game.playerNotes||'')!==notesBaseline)){baseline=next;notes.value=notesBaseline=game.playerNotes||'';list.replaceChildren();for(const item of JSON.parse(next))row(item);}
   locked=disabled;notes.disabled=locked||saving;for(const el of list.querySelectorAll('input,button'))el.disabled=locked||saving;buttons();
  }
 };
}
