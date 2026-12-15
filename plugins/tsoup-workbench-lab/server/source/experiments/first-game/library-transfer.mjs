import {readProtectedFileSync as readFileSync,writeProtectedFileSync as writeFileSync} from '../../src/protected-data.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {existsSync,renameSync,unlinkSync,mkdirSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {cleanupGame,storageFolder} from '../../src/library-layout.mjs';
import {z} from 'zod';
import {expansionsSchema} from '../../src/expansions.mjs';
import {materialType} from '../../src/library.mjs';
import {updatePlan} from './rule-updates.mjs';
import {pendingNotes} from './note-work.mjs';
import {strategySchema} from './strategy.mjs';
import {questionDraftSchema,questionAttachments,attachmentBytes} from './question-drafts.mjs';
import {boardAuditSchema} from './board-knowledge.mjs';
import {sealData,openData} from '../../src/protected-data.mjs';

export const packageLimit=256*1024*1024;
const expandedLimit=384*1024*1024,sourceLimit=40*1024*1024;
const hash=b=>createHash('sha256').update(b).digest('hex');
const sha=z.string().regex(/^[a-f0-9]{64}$/),text=z.string().max(4*1024*1024),title=z.string().trim().min(1).max(160);
const strings=z.array(text).max(5000);
const record=z.record(z.string(),z.unknown());
const preparationEntry=z.object({model:z.string(),effort:z.string(),at:z.string(),kind:z.string()});
const analysis=z.object({boardAudit:boardAuditSchema.optional(),rulesLanguage:z.literal('en').optional(),playerCounts:z.array(z.number().int().min(1).max(100)).max(100).optional(),playerCountNote:z.string().max(1000).optional(),preparationTime:z.object({activeMs:z.number().nonnegative().finite(),approximate:z.boolean()}).optional(),preparedWith:z.object({created:preparationEntry.nullable(),updated:preparationEntry,history:z.array(preparationEntry).max(200)}).optional(),expansions:expansionsSchema.optional(),digest:sha,guide:text,questions:strings,notes:strings,
 questionDrafts:z.array(questionDraftSchema).max(1000).optional(),
 deferredQuestions:z.array(record).max(1000).optional(),
 lastUpdate:z.object({at:z.string(),changedPassages:z.number().int().nonnegative(),addedPassages:z.number().int().nonnegative(),completedTasks:z.number().int().nonnegative()}).optional(),
 noteWork:z.object({protocol:z.string(),summary:text,sourceHashes:z.array(sha).max(1000),requests:z.array(record).max(8),results:z.array(record).max(8),completedAt:z.string()}).nullable().optional(),references:z.array(z.object({kind:z.literal('card_catalogue'),format:z.enum(['json','document']).optional(),originSha256:sha.optional(),url:z.string().url(),dataUrl:z.string().url(),retrievedAt:z.string(),sha256:sha,bytes:z.number().int().nonnegative(),entryCount:z.number().int().positive(),groupCount:z.number().int().positive(),groups:z.record(z.string(),z.number().int().positive()),authority:text,scope:text,reference:text})).max(20).optional(),
 materials:z.array(z.strictObject({name:title,sha256:sha})).max(1000).optional(),embeddedPlayerClarifications:z.number().int().nonnegative().max(2000).optional(),
 clarifications:z.array(record).max(1000).optional(),researchNotice:text.optional(),pendingResearch:z.array(record).max(1000).optional(),
 playerClarifications:z.array(z.object({id:z.string(),question:text,rule:text,status:z.enum(['accepted','needs_detail','deferred'])}).passthrough()).max(2000).optional(),
 questionItems:z.array(z.object({id:z.string(),question:text,reason:text.optional(),suggestion:text.optional(),previousAnswer:text.optional()})).max(1000).optional(),
 pendingAnswers:z.object({id:z.string().uuid(),at:z.string(),answers:z.array(z.object({id:z.string(),question:text,answer:text}).passthrough()).max(1000)}).nullable().optional()});
const source=z.strictObject({name:title.refine(s=>!/[\\/\x00-\x1f]/.test(s)),sha256:sha,mime:z.enum(['application/pdf','image/png','image/jpeg','text/plain','application/json']),bytes:z.number().int().positive().max(sourceLimit)});
const custom=z.strictObject({kind:z.literal('game'),name:title,expansions:expansionsSchema.optional(),playerNotes:z.string().max(6000).optional(),bggId:z.number().int().positive().max(9999999999).optional(),sources:z.array(source).max(1000),analysis:analysis.nullable(),
 sourceNotes:z.array(z.strictObject({key:sha,notes:strings})).max(1000),draft:text.nullable(),strategy:strategySchema.optional()});
const builtin=z.strictObject({kind:z.literal('builtin'),id:z.literal('santiago'),name:z.literal('Santiago de Cuba'),bggId:z.literal(104347),rules:text.optional(),strategy:strategySchema.optional()});
const payloadSchema=z.strictObject({preparationVersion:z.literal('materials-v1:rules-research-v1'),createdAt:z.string(),games:z.array(z.discriminatedUnion('kind',[builtin,custom])).min(1).max(200),
 assets:z.array(z.strictObject({sha256:sha,base64:z.string().max(4*Math.ceil(sourceLimit/3))})).max(2000)});
const fold=s=>s.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
// Validation must not reorder clarification properties: older saved matches use
// their serialized order as part of the prepared-rules fingerprint.
const copyAnalysis=value=>{analysis.parse(value);return Object.fromEntries(Object.entries(value).filter(([key])=>Object.hasOwn(analysis.shape,key)));};
const sameGame=(a,b)=>!!(a.bggId&&a.bggId===b.bggId)||(fold(a.name)===fold(b.name)&&(!a.bggId||!b.bggId));
const atomic=(file,bytes)=>{mkdirSync(dirname(file),{recursive:true});const tmp=file+'.'+randomUUID()+'.tmp';try{writeFileSync(tmp,bytes,{mode:0o600,flag:'wx'});renameSync(tmp,file);}finally{if(existsSync(tmp))unlinkSync(tmp);}};
const ready=p=>!!p&&!p.questions.length&&!p.pendingAnswers&&!p.pendingResearch?.length;
const fail=message=>{throw Error(message);};
function plainTree(value,depth=0){
 if(depth>30)fail('This game package is not valid.');
 if(value&&typeof value==='object')for(const [key,item]of Object.entries(value)){
  if(['__proto__','constructor','prototype'].includes(key))fail('This game package is not valid.');plainTree(item,depth+1);
 }
}
export function decodePackage(bytes,stamp){
 if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>packageLimit)fail('Choose a game package up to 256 MB.');
 let envelope;try{envelope=JSON.parse(gunzipSync(openData(bytes,{kind:'package',limit:packageLimit}),{maxOutputLength:expandedLimit}).toString('utf8'));}catch{fail('This game package is damaged or too large.');}
 if(!['tsoup-game-pack','chair2-game-pack'].includes(envelope?.format)||![1,2,3,4,5,6].includes(envelope.version))fail('This game package needs a compatible version of tsoup!');
 if(hash(JSON.stringify(envelope.payload))!==envelope.sha256)fail('This game package is damaged or incomplete.');
 plainTree(envelope.payload);
 let payload;try{payload=payloadSchema.parse(envelope.payload);}catch{fail('This game package is not valid or uses a newer preparation format.');}
 for(const [i,g]of payload.games.entries())if(g.kind==='game'&&g.analysis)g.analysis=copyAnalysis(envelope.payload.games[i].analysis);
 const assets=new Map();
 for(const a of payload.assets){const bytes=Buffer.from(a.base64,'base64');if(!bytes.length||bytes.length>sourceLimit||bytes.toString('base64')!==a.base64||hash(bytes)!==a.sha256||assets.has(a.sha256))fail('A material in this package failed its integrity check.');assets.set(a.sha256,bytes);}
 const needed=new Set();
 for(const [i,g]of payload.games.entries()){
  if(payload.games.slice(0,i).some(other=>sameGame(other,g)))fail('This package contains duplicate games.');
  for(const sources of [g.sources||[],g.strategy?.sources||[]])if(new Set(sources.map(s=>s.sha256)).size!==sources.length)fail('This game package contains duplicate materials.');
  for(const s of [...g.sources||[],...g.strategy?.sources||[],...questionAttachments(g.analysis)]){const bytes=assets.get(s.sha256);if(!bytes||bytes.length!==s.bytes)fail('A material is missing from this package.');needed.add(s.sha256);
   const type=materialType(s.name,bytes)===s.mime;
   if(!type)fail('A material in this package has an invalid format.'); // materialType validates both UTF-8 and packaged Office documents.
  }
  if(g.kind==='builtin')continue;
  if(g.analysis){if(!g.sources.length||(g.analysis.digest!==stamp(g)&&!updatePlan(g,g.analysis)))fail('The saved analysis does not match the materials.');
   if((g.analysis.embeddedPlayerClarifications||0)>(g.analysis.playerClarifications||[]).length)fail('The saved clarification questions do not match.');
   if(g.analysis.questionItems&&(g.analysis.questionItems.length!==g.analysis.questions.length||g.analysis.questionItems.some((q,n)=>q.question!==g.analysis.questions[n])))fail('The saved clarification questions do not match.');
  }
  const keys=new Set(g.sources.map(s=>hash(JSON.stringify(['materials-v1',g.name,s.name,s.sha256]))));
  if(g.sourceNotes.some(n=>!keys.has(n.key))||new Set(g.sourceNotes.map(n=>n.key)).size!==g.sourceNotes.length)fail('The saved material notes do not match.');
  if(g.draft){let d;try{d=JSON.parse(g.draft);}catch{fail('The saved draft is invalid.');}if(typeof d.guide!=='string'||!Array.isArray(d.questions)||!d.questions.every(q=>typeof q==='string'))fail('The saved draft is invalid.');}
 }
 if(needed.size!==assets.size)fail('This game package contains unrelated materials.');
 return {payload,assets};
}
export function libraryTransfer({lib,cache,prepared,preparation,jobs,stamp,builtIn,strategies,bundledGames=true,builtinRules=''}){
 const available=()=>[...lib.view().games,...(!bundledGames||lib.s.dismissedBuiltIns?.includes(builtIn.id)?[]:[builtIn])];
 function decode(bytes){
  const decoded=decodePackage(bytes,stamp);
  if(!bundledGames)decoded.payload.games=decoded.payload.games.map(g=>{
   if(g.kind!=='builtin')return g;
   if(!g.rules?.trim())fail('This old game export contains only a reference, not its rules. Export it again from the updated original application.');
   const data=Buffer.from(g.rules),sha256=hash(data),sources=[{name:'Imported rules.txt',sha256,mime:'text/plain',bytes:data.length}];
   decoded.assets.set(sha256,data);
   const game={kind:'game',name:g.name,bggId:g.bggId,sources,sourceNotes:[],draft:null,...(g.strategy?{strategy:g.strategy}:{})};
   game.analysis={digest:stamp(game),guide:g.rules,questions:[],notes:[],materials:sources.map(({name,sha256})=>({name,sha256}))};
   // Only the wrapper changed; retain already-current optional strategy without a new AI preparation.
   if(game.strategy?.analysis?.rulesDigest===hash(g.rules))game.strategy.analysis.rulesDigest=hash(g.rules+'\n\nSource notes:\n');
   return game;
  });
  return decoded;
 }
 const isReady=g=>g.kind==='builtin'||(g.analysis?.digest===stamp(g)&&ready(g.analysis)&&!pendingNotes(g,g.analysis).length);
 function preview(decoded){return {games:decoded.payload.games.map(g=>{const existing=available().find(x=>sameGame(g,x)&&(g.kind==='builtin'?x.id===builtIn.id:x.id!==builtIn.id)),builtin=g.kind==='builtin';return {name:g.name,bggId:g.bggId,ready:isReady(g),strategy:!!g.strategy,materials:(g.sources||[]).length+(g.strategy?.sources||[]).length,bytes:[...g.sources||[],...g.strategy?.sources||[]].reduce((n,s)=>n+s.bytes,0),existing:!!existing,builtin,action:builtin?(!existing?'add':g.strategy?'replace':'included'):existing?'replace':'add',existingId:existing?.id};})};}
 return {
  export(ids){
   if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||ids.length>200)fail('Select at least one game to export.');
   const assets=new Map(),games=[];
   for(const id of ids){
    if(jobs.has(id)||strategies?.busy(id))fail('Wait for game preparation to finish before exporting.');
    const strategy=strategies?.has(id)?strategies.read(id):null;
    if(strategy)for(const s of strategy.sources){const bytes=readFileSync(lib.assetPath(id===builtIn.id?builtIn:id,s));if(hash(bytes)!==s.sha256)fail('An existing material failed its integrity check.');assets.set(s.sha256,{sha256:s.sha256,base64:bytes.toString('base64')});}
    const extra=strategy?{strategy}:{};
    if(bundledGames&&id===builtIn.id){games.push({kind:'builtin',id:builtIn.id,name:builtIn.name,bggId:builtIn.bggId,rules:builtinRules,...extra});continue;}
    const g=lib.view().games.find(x=>x.id===id);if(!g)fail('Game not found.');if(jobs.has(id))fail('Wait for game preparation to finish before exporting.');
    const sources=g.sources.map(s=>{const {data}=lib.file(s.id);assets.set(s.sha256,{sha256:s.sha256,base64:data.toString('base64')});return {name:s.name,sha256:s.sha256,mime:s.mime,bytes:s.bytes};});
    const p=prepared.get(id),current=p&&(p.digest===stamp(g)||updatePlan(g,p)),sourceNotes=[];
    if(current)for(const s of questionAttachments(p)){const bytes=attachmentBytes(s,ref=>lib.assetPath(id,ref));assets.set(s.sha256,{sha256:s.sha256,base64:bytes.toString('base64')});}
    for(const s of sources){const key=hash(JSON.stringify(['materials-v1',g.name,s.name,s.sha256])),file=cache(id,key+'.notes.json');if(existsSync(file))sourceNotes.push({key,notes:JSON.parse(readFileSync(file,'utf8'))});}
    const draftPath=cache(id,stamp(g)+'.draft.json');
    games.push({kind:'game',name:g.name,expansions:g.expansions||[],playerNotes:g.playerNotes||'',...(g.bggId?{bggId:g.bggId}:{}),sources,analysis:current?copyAnalysis(p):null,sourceNotes,draft:existsSync(draftPath)?JSON.parse(readFileSync(draftPath,'utf8')):null,...extra});
   }
   const payload={preparationVersion:'materials-v1:rules-research-v1',createdAt:new Date().toISOString(),games,assets:[...assets.values()]};
   const raw=Buffer.from(JSON.stringify({format:'tsoup-game-pack',version:games.some(g=>g.kind==='builtin'&&g.rules)?6:games.some(g=>g.analysis?.preparedWith||g.sources?.some(s=>s.mime==='application/json')||g.analysis?.references?.some(r=>r.format))?5:games.some(g=>g.expansions?.length||g.playerNotes)?4:games.some(g=>g.analysis?.questionDrafts?.length||questionAttachments(g.analysis).length)?3:games.some(g=>g.strategy)?2:1,payload,sha256:hash(JSON.stringify(payload))}));
   if(raw.length>expandedLimit)fail('This selection is too large. Export fewer games at a time.');
   const bytes=sealData(gzipSync(raw),'package',{compress:false});if(bytes.length>packageLimit)fail('This selection is too large. Export fewer games at a time.');decodePackage(bytes,stamp);return bytes;
  },
  preview(bytes){return preview(decode(bytes));},
  import(bytes,selection){
   const decoded=decode(bytes);
   if(selection!==undefined){
    if(!Array.isArray(selection)||!selection.length||selection.length>200||new Set(selection).size!==selection.length||selection.some(i=>!Number.isInteger(i)||i<0||i>=decoded.payload.games.length))fail('Select at least one valid game to import.');
    const chosen=new Set(selection);decoded.payload.games=decoded.payload.games.filter((g,i)=>chosen.has(i));
   }
   const plan=preview(decoded),added=[],updated=[],skipped=plan.games.filter(x=>x.action==='included'),next=structuredClone(lib.s),undo=[];
   const records=decoded.payload.games.flatMap((g,i)=>plan.games[i].action==='included'?[]:[{g,id:g.kind==='builtin'?builtIn.id:plan.games[i].existingId||randomUUID(),replacing:plan.games[i].existing}]);
   if(records.some(r=>jobs.has(r.id)||strategies?.busy(r.id)))fail('Wait for game preparation to finish before importing.');
   // Every file change can be rolled back before the single library commit.
   const save=(path,value)=>{undo.push({path,before:existsSync(path)?readFileSync(path):null});if(value===null){if(existsSync(path))unlinkSync(path);}else atomic(path,value);};
   try{
    for(const r of records){
     const {g,id,replacing}=r,previous=next.games.find(x=>x.id===id);
     const local={...g,id,storageFolder:previous?.storageFolder||storageFolder({...g,id})};r.local=local;
     const localCache=name=>lib.cachePath(local,name),localAsset=s=>lib.assetPath(local,s);
     if(g.strategy&&!strategies)fail('This game package needs a compatible version of tsoup!');
     for(const s of g.strategy?.sources||[]){const dest=localAsset(s);if(existsSync(dest)){if(hash(readFileSync(dest))!==s.sha256)fail('An existing material failed its integrity check.');}else save(dest,decoded.assets.get(s.sha256));}
     if(strategies)save(localCache(id+'.strategy.json'),g.strategy?JSON.stringify(g.strategy):null);
     if(g.kind==='builtin'){next.dismissedBuiltIns=(next.dismissedBuiltIns||[]).filter(x=>x!==builtIn.id);(replacing?updated:added).push({id,name:g.name,ready:true});continue;}
     const sources=g.sources.map(s=>({...s,id:randomUUID(),imported_at:new Date().toISOString(),origin:'user_import'}));
     for(const s of questionAttachments(g.analysis)){const dest=localAsset(s);if(existsSync(dest)){if(hash(readFileSync(dest))!==s.sha256)fail('An existing material failed its integrity check.');}else save(dest,decoded.assets.get(s.sha256));}
     for(const s of sources){const dest=localAsset(s),data=decoded.assets.get(s.sha256);if(existsSync(dest)){if(hash(readFileSync(dest))!==s.sha256)fail('An existing material failed its integrity check.');}else save(dest,data);}
     save(localCache(id+'.json'),g.analysis?JSON.stringify(g.analysis):null);
     save(localCache(id+'.progress.json'),null);
     for(const s of g.sources){
      const key=hash(JSON.stringify(['materials-v1',g.name,s.name,s.sha256]));
      const notes=g.sourceNotes.find(n=>n.key===key)?.notes||g.analysis?.notes.filter(n=>n.startsWith(s.name+'\n'))||[];
      save(localCache(key+'.notes.json'),notes.length?JSON.stringify(notes):null);
     }
     if(g.draft)save(localCache(stamp(g)+'.draft.json'),JSON.stringify(g.draft));
     const replacement={id,name:g.name,storageFolder:local.storageFolder,expansions:g.expansions||[],playerNotes:g.playerNotes||'',...(g.bggId?{bggId:g.bggId}:{}),created_at:previous?.created_at||new Date().toISOString(),sources};
     if(replacing)next.games[next.games.findIndex(x=>x.id===id)]=replacement;else next.games.push(replacement);
     (replacing?updated:added).push({id,name:g.name,ready:isReady(g)});
    }
    if(records.length)lib.commit(next);
   }catch(e){for(const {path,before}of undo.reverse())try{if(before===null){if(existsSync(path))unlinkSync(path);}else atomic(path,before);}catch{}throw e;}
   for(const {g,id,local}of records){strategies?.imported(id);if(g.kind==='builtin')continue;if(g.analysis)prepared.set(id,g.analysis);else prepared.delete(id);preparation?.delete(id);cleanupGame(lib.dir,local,g.analysis,g.strategy);}
   return {added,updated,skipped:skipped.map(x=>({name:x.name,id:x.existingId})),games:plan.games};
  }
 };
}
