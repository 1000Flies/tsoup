// Human-readable copies only. Never feed these files back into the AI or match
// engine. Internal saves, embedded rules and private model state stay protected.
import {mkdir,readFile,writeFile,rename,unlink,readdir,lstat,realpath,rm} from 'node:fs/promises';
import {resolve,join,relative,sep} from 'node:path';import {createHash,randomUUID} from 'node:crypto';
import {openData} from '../../src/protected-data.mjs';import {serverText} from './server-text.mjs';
const valid=id=>id==='recent'||/^[a-f0-9-]{36}$/.test(id);
const hash=b=>createHash('sha256').update(b).digest('hex');
const text=v=>typeof v==='string'?v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').trim():'';
const fields=a=>a?{message:text(a.message),details:text(a.details),steps:a.steps?.map(s=>({text:text(s.text),cards:s.cards})),cards:a.cards,issues:a.moveReview?.issues?.map(i=>text(i.message)).filter(Boolean)}:null;
export function readableState(s){
 const event=e=>({id:e.id,at:e.at,kind:e.kind,text:text(e.text),actor:e.actor,audience:e.audience,files:[...(e.files||[])],photoSources:e.photoSources?.map(p=>({role:p.role,owner:p.owner,audience:p.audience})),answer:fields(e.answer),chatReplies:e.chatReplies?.map(r=>({actor:r.actor,answer:fields(r.answer)})),waiting:!!e.errorCode});
 return {id:s.id,title:s.title,created:s.created,players:{humanName:s.players?.humanName||'',opponents:(s.players?.opponents||[]).map(p=>({id:p.id,name:p.name}))},personaName:s.persona?.name,events:(s.events||[]).map(event),pending:s.pending?event(s.pending):null,
  rulesDiscussions:(s.rulesDiscussions||[]).map(d=>({id:d.id,at:d.at,actor:d.actor,question:text(d.question),answer:text(d.answer)}))};
}
const kindNames={setup:'Send setup',prepare:'Start playing',declare:'Declare a move',finish:'Finish turn',chat:'Chat',react:'React',decline:'No reaction — continue',continue:'Continue',correct:'Correction',info:'Reply to AI',done:'Done'};
export function formatMatchText(state,{label='',savedAt='',locale='en-US',photos=new Map()}={}){
 const t=s=>serverText(s,locale),name=id=>id==='human'?(state.players?.humanName||t('You')):state.players?.opponents?.find(p=>p.id===id)?.name||state.personaName||'AI';
 const when=v=>{try{return new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'}).format(new Date(v));}catch{return '';}};
 const lines=['tsoup!',text(state.title), '='.repeat(60)];if(label&&label!==state.title)lines.push(text(label));if(state.created)lines.push(when(state.created));if(savedAt)lines.push(t('Saved match')+': '+when(savedAt));
 lines.push([name('human'),...(state.players?.opponents?.length?state.players.opponents.map(p=>name(p.id)):[name('ai-1')])].join(' · '),'');
 const cards=c=>{if(c?.selected?.length)lines.push(t('AI card positions')+' ('+c.count+'): '+c.selected.join(c.order==='sequence'?' → ':', '));};
 const answer=(a,actor)=>{if(!a)return;lines.push(name(actor));if(a.steps?.length){a.steps.forEach((s,i)=>{lines.push(t('Step')+' '+(i+1)+': '+s.text);cards(s.cards);});}else{if(a.message)lines.push(a.message);cards(a.cards);}if(a.details&&a.details!==a.message)lines.push(t('Details')+': '+a.details);for(const issue of a.issues||[])lines.push(t('Correction needed')+': '+issue);lines.push('');};
 const rows=[...state.events.map((e,i)=>({at:e.at,order:i,event:e})),...(state.rulesDiscussions||[]).map((d,i)=>({at:d.at,order:state.events.length+i,discussion:d}))].sort((a,b)=>(Date.parse(a.at)||0)-(Date.parse(b.at)||0)||a.order-b.order);
 const render=(e,pending=false)=>{lines.push(t(kindNames[e.kind]||'Chat')+(e.at?' · '+when(e.at):''));if(pending)lines.push(t('Move sent. Waiting for the reply…'));if(e.audience&&e.audience!=='public')lines.push(t('Private chat')+' → '+name(e.audience));if(e.text)lines.push(name('human'),e.text);for(let i=0;i<e.files.length;i++){const p=photos.get(e.files[i]);if(p)lines.push(t('Photo')+': Photos/'+p.name+(p.owner?' ['+t('Private hand')+' · '+name(p.owner)+']':''));}lines.push('');if(e.chatReplies?.length)e.chatReplies.forEach(r=>answer(r.answer,r.actor));else answer(e.answer,e.actor||'ai-1');};
 rows.forEach((row,i)=>{lines.push('— '+(i+1)+' '.repeat(2)+'—'.repeat(30));if(row.event)render(row.event);else{const d=row.discussion;lines.push(t('Talk about the rules')+' · '+when(d.at),name('human'),d.question,'',name(d.actor||'ai-1'),d.answer,'');}});
 if(state.pending&&!state.events.some(e=>e.id===state.pending.id)){lines.push('—'.repeat(35));render(state.pending,true);}
 return '\uFEFF'+lines.join('\r\n')+'\r\n';
}
export function matchFiles(directory,{locale=()=> 'en-US'}={}){
 const data=resolve(directory),root=join(data,'match-files'),queues=new Map(),latest=new Map(),photoCache=new Map(),retired=new Set();let error=null;
 const key=p=>process.platform==='win32'?p.toLowerCase():p;
 const under=(p,parent)=>key(p).startsWith(key(parent+sep));
 async function safe(path,{create=false}={}){
  path=resolve(path);if(path!==root&&!under(path,root))throw Error('Unsafe match files path.');
  if(create)await mkdir(data,{recursive:true});
  try{const base=await lstat(data);if(base.isSymbolicLink()||!base.isDirectory()||key(await realpath(data))!==key(data))throw Error('Unsafe match files path.');}catch(e){if(e.code==='ENOENT'&&!create)return false;throw e;}
  let at=data;for(const part of relative(data,path).split(sep)){at=join(at,part);try{const info=await lstat(at);if(!info.isDirectory()||info.isSymbolicLink()||key(await realpath(at))!==key(at))throw Error('Unsafe match files path.');}catch(e){if(e.code!=='ENOENT')throw e;if(!create)return false;await mkdir(at);}}
  return true;
 }
 function folder(kind,id){if(!['current','saved'].includes(kind)||!valid(id))throw Error('Invalid match files.');return join(root,kind,id);}
 function enqueue(path,task){const job=(queues.get(path)||Promise.resolve()).then(task);queues.set(path,job.catch(e=>{error=e;}));return job;}
 async function atomic(path,bytes){const temp=path+'.'+randomUUID()+'.tmp';try{await writeFile(temp,bytes,{flag:'wx',mode:0o600});await rename(temp,path);}finally{await unlink(temp).catch(e=>{if(e.code!=='ENOENT')throw e;});}}
 async function source(file){
  const path=/^[a-f0-9]{64}$/.test(file)?join(data,'saved-matches','photos',file+'.jpg'):resolve(file);
  if(![join(data,'photos'),join(data,'saved-matches','photos')].some(p=>under(path,p)))throw Error('Invalid match photo path.');
  if(key(await realpath(path))!==key(path))throw Error('Unsafe match photo path.');
  if(photoCache.has(path))return photoCache.get(path);
  const bytes=openData(await readFile(path)),value={path,sha:hash(bytes)};photoCache.set(path,value);return {...value,bytes};
 }
 async function write(state,kind,id,options={}){
  if(kind==='current'&&retired.has(id))throw Error('This match was discarded.');
  const dest=folder(kind,id);await safe(dest,{create:true});const images=join(dest,'Photos');await safe(images,{create:true});
  const photos=new Map(),all=[...state.events,state.pending].filter(Boolean);let index=0;
  for(const e of all)for(let i=0;i<e.files.length;i++){
   const file=e.files[i];if(photos.has(file))continue;
   const s=e.photoSources?.[i],owner=s?.audience&&s.audience!=='public'?s.audience:s?.role==='ai_cards'?s.owner||'ai-1':null;
   const value=await source(file),name=String(++index).padStart(3,'0')+'-'+(owner?'Private':'Table')+'-'+value.sha.slice(0,12)+'.jpg';
   const target=join(images,name);let existing=false;try{const stat=await lstat(target);if(!stat.isFile()||stat.isSymbolicLink())throw Error('Unsafe match photo copy.');existing=true;}catch(e){if(e.code!=='ENOENT')throw e;}
   if(!existing)await atomic(target,value.bytes||openData(await readFile(value.path)));photos.set(file,{name,owner});
  }
  const document=formatMatchText(state,{...options,locale:locale(),photos});await atomic(join(dest,'Match.txt'),document);
  const kept=new Set([...photos.values()].map(p=>p.name));for(const e of await readdir(images,{withFileTypes:true}))if(e.isFile()&&/^\d+-[A-Za-z]+-[a-f0-9]{12}\.jpg$/.test(e.name)&&!kept.has(e.name))await unlink(join(images,e.name));
  error=null;return dest;
 }
 return {
  path:folder,error:()=>error,
  validate:(kind,id)=>safe(folder(kind,id)),
  schedule(state){try{if(retired.has(state.id)||!state.events?.length&&!state.pending&&!state.rulesDiscussions?.length)return;const s=readableState(state),dest=folder('current',s.id);latest.set(dest,s);void enqueue(dest,async()=>{if(latest.get(dest)!==s)return;await write(s,'current',s.id);}).catch(()=>{});}catch(e){error=e;}},
  current(state){const s=readableState(state),dest=folder('current',s.id);latest.set(dest,s);return enqueue(dest,()=>write(s,'current',s.id));},
  saved(entry){return enqueue(folder('saved',entry.id),()=>write(readableState(entry.state),'saved',entry.id,{label:entry.label,savedAt:entry.savedAt}));},
  remove(kind,id){const dest=folder(kind,id);latest.delete(dest);if(kind==='current')retired.add(id);return enqueue(dest,async()=>{if(await safe(dest)){await rm(dest,{recursive:true});}});},
  async flush(){await Promise.all([...queues.values()]);}
 };
}
