import {readProtectedFileSync as readFileSync} from '../../src/protected-data.mjs';
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {z} from 'zod';
import {questionItems,questionsKey} from './rule-answers.mjs';
import {materialType} from '../../src/library.mjs';

export const attachmentSchema=z.object({name:z.string().trim().min(1).max(160).refine(s=>!/[\\/\x00-\x1f]/.test(s)),sha256:z.string().regex(/^[a-f0-9]{64}$/),mime:z.enum(['application/pdf','image/png','image/jpeg','text/plain','application/json']),bytes:z.number().int().positive().max(40*1024*1024)});
export const questionDraftSchema=z.object({id:z.string().min(1).max(100),question:z.string().max(100000),answer:z.string().max(20000),certainty:z.enum(['sure','unsure','in_game']).nullable(),attachments:z.array(attachmentSchema).max(12),confirmed:z.boolean(),revision:z.number().int().nonnegative(),at:z.string()});
export const activeDrafts=p=>(p?.questionDrafts||[]).filter(d=>questionItems(p).some(q=>q.id===d.id&&q.question===d.question));
export const draftFor=(p,q)=>activeDrafts(p).find(d=>d.id===q.id);
export const confirmedAnswers=p=>questionItems(p).flatMap(q=>{const d=draftFor(p,q);return d?.confirmed&&(d.answer.trim()||d.attachments.length||d.certainty==='in_game')?[{...q,answer:d.answer.trim(),certainty:d.certainty,attachments:d.attachments}]:[];});
export function deferAnswers(p,answers){
 const deferred=answers.filter(a=>a.certainty==='in_game');if(!deferred.length)return p;
 const ids=new Set(deferred.map(a=>a.id)),items=questionItems(p).filter(q=>!ids.has(q.id));
 const previous=(p.playerClarifications||[]).map(a=>ids.has(a.id)&&a.status==='accepted'?{...a,superseded:true}:a);
 const entries=deferred.map(a=>({...a,status:'deferred',rule:'',at:new Date().toISOString(),supersededRules:(p.playerClarifications||[]).filter(h=>h.id===a.id&&h.status==='accepted'&&!h.superseded).map(h=>h.rule)}));
 return {...p,questions:items.map(q=>q.question),questionItems:items,playerClarifications:[...previous,...entries],deferredQuestions:[...(p.deferredQuestions||[]).filter(q=>!ids.has(q.id)),...entries]};
}
export function deferredRules(p){return p.deferredQuestions?.length?'\n\nRULE QUESTIONS DEFERRED BY THE PLAYER — ASK ONLY WHEN NEEDED DURING PLAY:\nThe player explicitly chose "Ask in game — I do not know". These rules are UNRESOLVED. Do not ask about them at setup or start, do not invent a ruling, and do not block unrelated play. Only when a concrete pending move/scoring/trigger needs one of these rules, ask a focused question with the current situation BEFORE resolving that affected action. Record the agreed ruling for the rest of this match. These unresolved flags supersede conflicting assumptions in the earlier guide or source notes.\n'+p.deferredQuestions.map(q=>q.question+(q.supersededRules?.length?'\nPrevious player rulings are withdrawn: '+q.supersededRules.join('; '):'')).join('\n\n'):'';}
export function questionAttachments(p){
 const refs=[...(p?.questionDrafts||[]),...(p?.pendingAnswers?.answers||[]),...(p?.playerClarifications||[])].flatMap(a=>a.attachments||[]);
 return [...new Map(refs.map(s=>{const ref=attachmentSchema.parse(s);return [ref.sha256,ref];})).values()];
}
export function attachmentBytes(ref,blobs){const s=attachmentSchema.parse(ref),data=readFileSync(typeof blobs==='function'?blobs(s):join(blobs,s.sha256));if(data.length!==s.bytes||createHash('sha256').update(data).digest('hex')!==s.sha256)throw Error('An answer attachment is missing or changed.');return data;}
export function saveDraft(p,input,{storeAttachment}){
 if(input.questionsKey!==questionsKey(p)||p.pendingAnswers)throw Error('The questions have changed. Review them again.');
 const q=questionItems(p).find(q=>q.id===input.questionId);if(!q)throw Error('The questions have changed. Review them again.');
 const old=draftFor(p,q),revision=old?.revision||0;
 if(input.revision!==revision)throw Error('This answer changed in another window. Reload before editing it.');
 if(typeof input.answer!=='string'||input.answer.length>20000||typeof input.confirmed!=='boolean')throw Error('Enter an answer up to 20000 characters.');
 let attachments=[...(old?.attachments||[])];
 if(input.remove){if(!attachments.some(s=>s.sha256===input.remove))throw Error('Attachment not found.');attachments=attachments.filter(s=>s.sha256!==input.remove);}
 if(input.file){if(attachments.length>=12)throw Error('Use up to 12 files per answer.');const ref=storeAttachment(input.file);if(!attachments.some(s=>s.sha256===ref.sha256))attachments.push(ref);}
 if(input.confirmed&&!input.answer.trim()&&!attachments.length&&input.certainty!=='in_game')throw Error('Write an answer or attach a relevant file before pressing OK.');
 const draft=questionDraftSchema.parse({id:q.id,question:q.question,answer:input.answer,certainty:input.certainty??null,attachments,confirmed:input.confirmed,revision:revision+1,at:new Date().toISOString()});
 return {...p,questionDrafts:[...(p.questionDrafts||[]).filter(d=>d.id!==q.id||d.question!==q.question),draft]};
}

// Attachments belong to a specific answer, not the rulebook manifest. Their
// content is immutable and addressed by hash, like the existing material store.
export function storeAnswerAttachment(file,blobs,write){
 if(!file||typeof file.name!=='string'||typeof file.base64!=='string'||file.base64.length>4*Math.ceil(40*1024*1024/3))throw Error('Choose a PDF, image or UTF-8 text file up to 40 MB.');
 const data=Buffer.from(file.base64,'base64');if(!data.length||data.length>40*1024*1024||data.toString('base64')!==file.base64)throw Error('Choose a PDF, image or UTF-8 text file up to 40 MB.');
 const mime=materialType(file.name,data);
 const ref=attachmentSchema.parse({name:file.name,sha256:createHash('sha256').update(data).digest('hex'),mime,bytes:data.length}),path=(typeof blobs==='function'?blobs(ref):join(blobs,ref.sha256));
 if(existsSync(path))attachmentBytes(ref,blobs);else write(path,data,true);return ref;
}
