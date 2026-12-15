import {t,currentLocale} from '/i18n/client.mjs';
const el=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
const link=url=>{if(!/^https?:/i.test(url))return el('span',t('Uploaded game file'));const a=el('a',new URL(url).hostname);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;};
export function drawNoteWork(g){
 let box=document.getElementById('noteWorkSummary');if(!box){box=el('section');box.id='noteWorkSummary';box.className='note-work-summary';document.getElementById('preparationFeedback').after(box);}
 const noteFailure=g.preparation?.stage==='note_failed',issue=g.preparation?.status==='failed'?g.preparation.noteIssue:null,signature=JSON.stringify([g.id,noteFailure,g.noteWork,g.references,g.lastUpdate,issue,currentLocale()]);
 box.hidden=!g.noteWork&&!g.references?.length&&!issue?.length;if(box.dataset.signature===signature)return;box.dataset.signature=signature;box.replaceChildren();
 if(issue?.length&&noteFailure){box.append(el('h3',t('Your instruction is not complete')),el('p',t('Saved rules are kept. The missing work is shown below.')));const ul=el('ul');for(const q of issue)ul.append(el('li',t(q)));box.append(ul);}
 if(issue?.length&&!noteFailure&&g.preparation.stage==='failed'){
  const message=String(issue[0]);
  const dependency=/Cannot find (package|module)|ERR_MODULE_NOT_FOUND/i.test(message);
  const technical=dependency||/[A-Za-z]:[\\/]|file:\/\//.test(message);
  box.append(el('p',t(dependency?'A plugin component is missing. Update the plugin and continue preparation.':technical?'The plugin could not process these materials.':message)));
 }
 if(g.noteWork||g.references?.length){box.append(el('h3',t('Completed work from your notes')));
  for(const c of g.references||[]){const d=el('details'),s=el('summary',t(c.format?'Saved game reference':'Saved card catalogue')+': '+c.entryCount+' '+t(c.format?'records':'card entries')+' · '+c.groupCount+' '+t('source categories'));d.append(s,el('p',c.format?t(c.scope):t('All entries from this source were saved. This is a community reference, not publisher verification.')),link(c.url));const ul=el('ul');for(const [name,count]of Object.entries(c.groups))ul.append(el('li',name+' · '+count));d.append(ul);box.append(d);}
  for(const r of g.noteWork?.results||[]){if(r.kind!=='research')continue;const d=el('details');d.append(el('summary',r.summary),el('p',r.findings));for(const s of r.sources||[])d.append(link(s.url));box.append(d);}
  if(g.lastUpdate)box.append(el('p',t('Rule passages changed')+': '+g.lastUpdate.changedPassages+' · '+t('Added')+': '+g.lastUpdate.addedPassages));
  if(g.noteWork){const request=el('details');request.append(el('summary',t('Your instruction')),el('p',g.noteWork.summary));box.append(request);}
 }
}
export function drawMaterials(g){
 const box=document.getElementById('sources'),items=g.sourceDetails||(g.sources||[]).map(name=>({name})),signature=JSON.stringify([g.id,items,currentLocale()]);
 if(box.dataset.signature===signature)return;box.dataset.signature=signature;box.replaceChildren();
 for(const s of items){const li=el('li');if(s.noteNumber){const d=el('details'),date=s.at?new Date(s.at).toLocaleString(currentLocale()):'';d.append(el('summary',t('Note / instruction')+' '+s.noteNumber+(date?' · '+date:'')));const p=el('p',s.text);p.style.whiteSpace='pre-wrap';p.style.overflowWrap='anywhere';d.append(p);li.append(d);}else li.textContent=s.name;box.append(li);}
}
