import {writeFile,rename,mkdir,readdir,unlink,rm,lstat,realpath} from 'node:fs/promises';
import {readProtectedFile as readFile,sealData} from '../../src/protected-data.mjs';
import {resolve,join,sep} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {tokenSummary} from './usage.mjs';
import {matchFiles} from './match-files.mjs';

const digest=data=>createHash('sha256').update(data).digest('hex');
const validId=id=>id==='recent'||/^[a-f0-9-]{36}$/.test(id);
const useful=s=>s && !['lobby','finished'].includes(s.phase) && Boolean(s.events?.length||s.pending);
export {useful as resumableMatch};
async function atomic(file,data){const temp=file+'.'+randomUUID()+'.tmp';await writeFile(temp,file.endsWith('.json')?sealData(Buffer.from(data),'match'):data,{mode:0o600});await rename(temp,file);}
export async function savedMatches(directory,{files=matchFiles(directory)}={}){
  const root=resolve(directory,'saved-matches'),assets=join(root,'photos'),records=new Map();await mkdir(assets,{recursive:true});
  const pathKey=p=>process.platform==='win32'?p.toLowerCase():p;
  const allowed=[resolve(directory,'photos')+sep,assets+sep].map(pathKey);
  const summary=s=>({id:s.id,label:s.label,title:s.state.title,savedAt:s.savedAt,moves:s.state.events.length,phase:s.state.phase,photoCount:s.photoCount,tokenUsage:tokenSummary(s.state.usageHistory||s.state.events.map(e=>e.usage).filter(Boolean))});
  for(const file of await readdir(root))if(file.endsWith('.json')&&validId(file.slice(0,-5))){
    const s=JSON.parse(await readFile(join(root,file),'utf8'));if(s.schema===1 && s.id===file.slice(0,-5))records.set(s.id,s);
  }
  function record(id){if(!validId(id)||!records.has(id))throw Error('Saved match not found.');return records.get(id);}
  async function photo(hash){if(!/^[a-f0-9]{64}$/.test(hash))throw Error('Invalid saved photo.');const bytes=await readFile(join(assets,hash+'.jpg'));if(digest(bytes)!==hash)throw Error('A saved photo is missing or changed.');return bytes;}
  async function preparePurge({matchId,removeId,abandoned,currentOverride,keepCurrent=true,protectedPhotoFolders=[]}){
    const read=async p=>{try{return JSON.parse(await readFile(p,'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}};
    const names=async p=>{try{return await readdir(p);}catch(e){if(e.code==='ENOENT')return [];throw e;}};
    const discarded=abandoned?[abandoned]:[record(removeId).state],retainedStates=[],deletions=[];
    const otherSave=[...records.values()].some(r=>r.id!==removeId&&r.id!=='recent'&&r.state.id===matchId);
    const dropHistory=!!abandoned||!otherSave;
    const current=currentOverride??await read(join(directory,'match.json'));
    const currentRemoved=!keepCurrent&&!otherSave&&current?.id===matchId;
    if(currentRemoved){discarded.push(current);deletions.push(join(directory,'match.json'));}else if(current)retainedStates.push(current);
    const droppedRecords=[];
    for(const r of records.values()){
      if(r.id===removeId||(r.id==='recent'&&r.state.id===matchId&&dropHistory)){
        discarded.push(r.state);droppedRecords.push(r.id);deletions.push(join(root,r.id+'.json'));
      }else retainedStates.push(r.state);
    }
    for(const folder of ['completed','interrupted'])for(const name of await names(join(directory,folder))){
      if(!name.endsWith('.json'))continue;
      const path=join(directory,folder,name),s=await read(path),state=s?.state||s;
      if(state?.id===matchId&&dropHistory){discarded.push(state);deletions.push(path);}else if(state)retainedStates.push(state);
    }
    // Validate every reference before changing the current match or deleting files.
    const diagnosticRoot=join(directory,'diagnostics','rejected-answers');
    const purgeUsage=!!abandoned||!retainedStates.some(s=>s.id===matchId);
    if(purgeUsage)for(const name of await names(diagnosticRoot))if(name.endsWith('.json')){
      const path=join(diagnosticRoot,name),s=await read(path);if(s?.matchId===matchId)deletions.push(path);
    }
    const photoFiles=s=>[...(s?.events||[]),s?.pending].filter(Boolean).flatMap(e=>e.files||[]);
    const hashes=states=>new Set(states.flatMap(photoFiles).map(file=>String(file).replaceAll('\\','/').split('/').at(-1).replace(/\.jpg$/,'')).filter(h=>/^[a-f0-9]{64}$/.test(h)));
    const retainedHashes=hashes(retainedStates),discardedHashes=hashes(discarded);
    const photosRoot=resolve(directory,'photos'),prefix=pathKey(photosRoot+sep);
    const folderFor=file=>{
      const p=resolve(file);if(!pathKey(p).startsWith(prefix))return null;
      const first=p.slice(photosRoot.length+1).split(sep)[0];
      return /^[a-f0-9-]{36}$/.test(first)?join(photosRoot,first):null;
    };
    const keptFiles=retainedStates.flatMap(photoFiles).filter(f=>folderFor(f)).map(f=>pathKey(resolve(f)));
    const protectedFolders=new Set(protectedPhotoFolders.map(p=>pathKey(resolve(p))));
    const candidates=new Set(discarded.flatMap(photoFiles).map(folderFor).filter(Boolean));
    async function safeFolder(folder){
      const full=resolve(folder);
      if(folderFor(join(full,'photo.jpg'))!==full)throw Error('Unsafe match photo directory.');
      try{
        if((await lstat(full)).isSymbolicLink()||pathKey(await realpath(full))!==pathKey(full))throw Error('Unsafe match photo directory.');
        return true;
      }catch(e){if(e.code==='ENOENT')return false;throw e;}
    }
    // Include queued photos from a previous app session, even if they were
    // never submitted as a move. Only this explicitly discarded match qualifies.
    for(const name of await names(photosRoot))if(/^[a-f0-9-]{36}$/.test(name)){
      const folder=join(photosRoot,name);
      if((await lstat(folder)).isSymbolicLink())continue;
      if(!await safeFolder(folder))continue;
      const session=await read(join(folder,'session.json'));
      if(session?.matchId===matchId)candidates.add(folder);
    }
    for(const folder of candidates)await safeFolder(folder);
    for(const id of droppedRecords)await files.validate('saved',id);
    if(abandoned||currentRemoved)await files.validate('current',matchId);
    return async({photoFolders=[]}={})=>{
      for(const folder of photoFolders){await safeFolder(folder);candidates.add(resolve(folder));}
      for(const path of deletions)await unlink(path).catch(e=>{if(e.code!=='ENOENT')throw e;});
      for(const id of droppedRecords){await files.remove('saved',id);records.delete(id);}
      if(abandoned||currentRemoved)await files.remove('current',matchId);
      for(const hash of discardedHashes)if(!retainedHashes.has(hash))await unlink(join(assets,hash+'.jpg')).catch(e=>{if(e.code!=='ENOENT')throw e;});
      for(const folder of candidates){
        if(protectedFolders.has(pathKey(folder))||!await safeFolder(folder))continue;
        const kept=keptFiles.filter(p=>p.startsWith(pathKey(folder+sep)));
        if(!kept.length){await rm(folder,{recursive:true});continue;}
        // Legacy sessions could contain several matches. Retain the other
        // match's uploads, but remove discarded uploads and their receipts.
        for(const entry of await readdir(folder,{withFileTypes:true})){
          const path=join(folder,entry.name),key=pathKey(path);
          if(/^[a-f0-9]{32}$/.test(entry.name)&&entry.isDirectory()&&!kept.some(p=>p.startsWith(key+sep))){
            if(pathKey(await realpath(path))!==key)throw Error('Unsafe match photo directory.');
            await rm(path,{recursive:true});
          }else if(entry.isFile()&&(entry.name==='session.json'||discarded.flatMap(photoFiles).some(f=>pathKey(resolve(f))===key))&&!kept.includes(key))await unlink(path);
        }
      }
      return {removed:removeId,matchId,currentRemoved,purgeUsage};
    };
  }
  return{
    list:()=>[...records.values()].filter(s=>s.id!=='recent').map(summary).sort((a,b)=>b.savedAt.localeCompare(a.savedAt)),
    recent:()=>records.has('recent')?summary(records.get('recent')):null,
    async remove(id,{keepCurrent=true,protectedPhotoFolders=[]}={}){
      return (await preparePurge({matchId:record(id).state.id,removeId:id,keepCurrent,protectedPhotoFolders}))();
    },
    prepareDiscard:(state,next)=>preparePurge({matchId:state.id,abandoned:state,currentOverride:next}),
    async capture(state,{label='',automatic=false}={}){
      if(!useful(state))throw Error('There is no match to save yet.');
      if(typeof label!=='string'||label.length>120)throw Error('Use a shorter save name.');
      const copy=structuredClone(state),photos=new Set();
      for(const item of [...copy.events,copy.pending].filter(Boolean))for(let i=0;i<(item.files||[]).length;i++){
        const path=resolve(item.files[i]);if(!allowed.some(folder=>pathKey(path).startsWith(folder)))throw Error('Invalid match photo path.');
        const bytes=await readFile(path),hash=digest(bytes);photos.add(hash);const dest=join(assets,hash+'.jpg');
        try{await photo(hash);}catch(e){if(e.code!=='ENOENT')throw e;await atomic(dest,bytes);}
        item.files[i]=hash;
      }
      const entry={schema:1,id:automatic?'recent':randomUUID(),label:label.trim()||state.title,savedAt:new Date().toISOString(),photoCount:photos.size,state:copy};
      await atomic(join(root,entry.id+'.json'),JSON.stringify(entry));records.set(entry.id,entry);
      // The resumable checkpoint is already durable. A copy/export failure
      // must not report the save itself as failed and cause duplicate saves.
      let filesAvailable=true;try{await files.saved(entry);}catch{filesAvailable=false;}
      return {...summary(entry),filesAvailable};
    },
    async load(id){
      const copy=structuredClone(record(id).state);
      for(const item of [...copy.events,copy.pending].filter(Boolean))for(let i=0;i<(item.files||[]).length;i++){
        const hash=item.files[i];await photo(hash);item.files[i]=join(assets,hash+'.jpg');
      }
      return copy;
    },
    files:id=>files.saved(record(id)),
    preview(id){
      const s=record(id),events=s.state.events,latest=[...events].reverse().find(e=>e.files?.length);
      return {...summary(s),lastDeclaration:events.at(-1)?.text||'',lastAnswer:events.at(-1)?.answer?.message||'',pendingMove:s.state.pendingMove?.text||'',
        photoMove:latest?latest.revision+1:null,photos:latest?.files||[],interrupted:!!s.state.pending};
    },
    async picture(id,hash){const s=record(id);if(![...s.state.events,s.state.pending].filter(Boolean).some(e=>e.files?.includes(hash)))throw Error('Saved photo not found.');return photo(hash);}
  };
}
