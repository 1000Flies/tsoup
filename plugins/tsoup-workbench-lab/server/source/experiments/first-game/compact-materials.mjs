import {readProtectedFileSync as readFileSync,writeProtectedFileSync as writeFileSync} from '../../src/protected-data.mjs';
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,renameSync,unlinkSync} from 'node:fs';
import {dirname} from 'node:path';
import {boardAuditSettled,validateBoardAudit} from './board-knowledge.mjs';
import {materialRefs,materialStamp} from './rule-updates.mjs';
import {officePattern,officeVisualParts} from '../../src/office-text.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
// Original images/PDF/Office containers are replaced only after successful
// cross-source review AND resolution of every question. Never runs at startup.
export function compactMaterials(lib,id,p){
 if(!boardAuditSettled(p))return p;
 const g=lib.gameRecord(id);
 if(p.digest!==materialStamp(g))return p;
 validateBoardAudit(p.boardAudit,g.sources);
 const replacements=[];
 for(const s of g.sources){
  if(g.sources.filter(other=>other.name===s.name).length!==1)continue;
  if(!(s.mime==='application/pdf'||s.mime.startsWith('image/')||/\.(xls|xlsx|docx|pptx|odt|ods|odp)$/i.test(s.name)))continue;
  // Keep board/map/player-board reference originals for later verification.
  // Old receipts without a retention decision cannot authorize deleting an
  // image/PDF: a filename alone cannot distinguish a board from a card.
  const coverage=p.boardAudit.coverage.find(r=>r.sha256===s.sha256);
  if(coverage?.retainOriginal===true)continue;
  if((s.mime==='application/pdf'||s.mime.startsWith('image/'))&&coverage?.retainOriginal!==false)continue;
  // The Office reader extracts cells/prose, not arbitrary drawings. Do not
  // discard a container with visual parts the extraction has not rendered.
  if(officePattern.test(s.name)&&officeVisualParts(lib.file(s.id).data).length)continue;
  const notes=p.notes.filter(n=>n.startsWith(s.name+'\n'));
  // Do not discard a source with no extraction, including skipped solo files.
  if(!notes.length)continue;
  const data=Buffer.from('Saved gameplay extraction. Original source: '+s.name+'\nOriginal SHA-256: '+s.sha256+'\nConsult the complete prepared rules for cross-source corrections and player rulings.\n\n'+notes.join('\n\n'));
  if(data.length>=s.bytes)continue;
  const name=s.name.slice(0,125)+' -- extracted.txt';
  replacements.push({old:s,source:{...s,name,sha256:hash(data),mime:'text/plain',bytes:data.length},data});
 }
 if(!replacements.length)return p;
 const mapped=new Map(replacements.map(r=>[r.old.sha256,r]));
 const next=structuredClone(lib.s),game=next.games.find(x=>x.id===id);
 game.sources=game.sources.map(s=>mapped.get(s.sha256)?.source||s);
 const value={...p,materials:materialRefs(game),digest:materialStamp(game),
  notes:p.notes.map(n=>{const r=replacements.find(r=>n.startsWith(r.old.name+'\n'));return r?r.source.name+'\nOriginal source: '+r.old.name+'\n'+n.slice(r.old.name.length+1):n;}),
  references:(p.references||[]).map(r=>mapped.has(r.originSha256)?{...r,originSha256:mapped.get(r.originSha256).source.sha256}:r),
  boardAudit:{...p.boardAudit,coverage:p.boardAudit.coverage.map(r=>({...r,sha256:mapped.get(r.sha256)?.source.sha256||r.sha256}))}};
 const file=lib.cachePath(id,id+'.json'),before=readFileSync(file),written=[];
 const atomic=(path,bytes)=>{mkdirSync(dirname(path),{recursive:true});const tmp=path+'.'+randomUUID()+'.tmp';try{writeFileSync(tmp,bytes,{flag:'wx',mode:0o600});renameSync(tmp,path);}finally{if(existsSync(tmp))unlinkSync(tmp);}};
 try{
  for(const r of replacements){const path=lib.assetPath(id,r.source);if(existsSync(path)){if(hash(readFileSync(path))!==r.source.sha256)throw Error('FILE_INTEGRITY');}else{atomic(path,r.data);written.push(path);}}
  // Originals stay on disk until both records are committed. A failed commit
  // restores rules and leaves the original library usable.
  atomic(file,JSON.stringify(value));lib.commit(next);
 }catch(e){atomic(file,before);for(const path of written)unlinkSync(path);throw e;}
 return value; // normal cleanup removes only assets no longer referenced
}
