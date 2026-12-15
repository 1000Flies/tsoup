import {t,currentLocale} from '/i18n/client.mjs';
const el=(tag,id,text,cls)=>{const n=document.createElement(tag);if(id)n.id=id;if(text)n.textContent=t(text);if(cls)n.className=cls;return n;};
const $=id=>document.getElementById(id);
const file64=file=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=()=>reject(Error('The file could not be opened.'));r.readAsDataURL(file);});
export function gameStrategyUI({post,refresh}){
 const section=el('details','strategyDetails',null,'details'),summary=el('summary',null,'Strategy (optional)'),body=el('div',null,null,'details-body');section.append(summary,body);$('materialsDetails').after(section);
 body.append(el('p',null,'Add strategic advice separately from rules. You choose whether to use it when creating a match.','hint'));
 const filesLabel=el('label',null,'Strategy files','field'),files=el('input','strategyFiles');files.type='file';files.accept='.pdf,.jpg,.jpeg,.png,.txt,.md,.markdown,.csv,.tsv,.html,.htm,.json,.jsonl,.xml,.yaml,.yml,.log,.xls,.xlsx,.docx,.pptx,.odt,.ods,.odp';files.multiple=true;filesLabel.append(files);
 const list=el('ul','strategyFilesList'),notesLabel=el('label',null,'Your strategy notes','field'),notes=el('textarea','strategyNotes');notes.maxLength=20000;notes.rows=5;notesLabel.append(notes);
 const onlineLabel=el('label',null,null,'strategy-check'),online=el('input','strategyOnline');online.type='checkbox';onlineLabel.append(online,el('span',null,'Search online for strategies'));
 const actions=el('div',null,null,'actions'),save=el('button','saveStrategy','Save strategy materials','button'),prepare=el('button','prepareStrategy','Prepare strategy with AI','button primary'),cancel=el('button','cancelStrategy','Stop strategy preparation','button');for(const b of [save,prepare,cancel])b.type='button';actions.append(save,prepare,cancel);
 const hint=el('p','strategyHint',null,'hint'),status=el('p','strategyStatus'),bar=el('progress','strategyProgress'),notice=el('p','strategyNotice'),usage=el('p','strategyUsage',null,'token-usage');status.setAttribute('role','status');notice.setAttribute('role','status');bar.setAttribute('aria-labelledby','strategyStatus');
 const guide=el('details','strategyGuide',null,'details'),guideSummary=el('summary',null,'Strategy guide and sources'),guideBody=el('div',null,null,'details-body'),text=el('p','strategyText'),warnings=el('ul','strategyWarnings'),refs=el('ul','strategySources');guideBody.append(text,warnings,refs);guide.append(guideSummary,guideBody);
 body.append(list,filesLabel,el('small',null,'PDF, JPG, PNG, text, HTML, XLSX, DOCX, PPTX, ODT, ODS, ODP: up to 40 MB. JSON: up to 4 MB. Office files: text and saved cell values; use PDF for diagrams. Text files must use UTF-8.'),notesLabel,onlineLabel,actions,hint,status,bar,notice,usage,guide);
 const choice=el('div','strategyChoice'),choiceLabel=el('label',null,null,'strategy-check'),use=el('input','useStrategy');use.type='checkbox';choiceLabel.append(use,el('span',null,'Use the prepared strategy for this match'));const choiceHint=el('p','strategyChoiceHint',null,'hint');choice.append(choiceLabel,choiceHint);$('gameChoiceHint').after(choice);
 let id='',busy=false,dirty=false,lastGame,lastState,choiceKey='',sourceSignature='',guideSignature='';const drafts=new Map();
 const draft=()=>({notes:notes.value,online:online.checked,files:[...files.files]});
 const remember=()=>{if(id&&dirty)drafts.set(id,draft());};notes.oninput=online.onchange=files.onchange=()=>{dirty=true;remember();render();};
 function render(){if(lastGame)api.draw(lastGame,lastState);}
 async function task(fn){if(busy)return;const target=id;busy=true;notice.textContent=t('Saving strategy materials…');render();try{await fn(target);await refresh();if(id===target)notice.textContent=t('Strategy materials saved.');}catch(e){if(id===target)notice.textContent=t(e.message);}finally{busy=false;render();}}
 async function saveInputs(target){
  const d=draft();drafts.set(target,d);await post('/pc/library/strategy/save',{id:target,notes:d.notes,online:d.online});
  for(const f of [...d.files]){if(f.size>(/\.json$/i.test(f.name)?4:40)*1024*1024)throw Error(t('File too large: ')+f.name);await post('/pc/library/strategy/file',{id:target,name:f.name,base64:await file64(f)});d.files=d.files.filter(x=>x!==f);drafts.set(target,d);if(id===target){const dt=new DataTransfer();for(const f of d.files)dt.items.add(f);files.files=dt.files;}}
  drafts.delete(target);if(id===target)dirty=false;
 }
 save.onclick=()=>task(saveInputs);
 prepare.onclick=()=>task(async target=>{await saveInputs(target);await post('/pc/library/strategy/prepare',{id:target});});
 cancel.onclick=()=>task(target=>post('/pc/library/strategy/cancel',{id:target}));
 const api={
  draw(g,s){lastGame=g;lastState=s;const v=g.strategy||{},p=v.progress||{},running=p.status==='running',locked=busy||running||!!g.progress||s.editingLibrary;
   if(id!==g.id){remember();id=g.id;dirty=drafts.has(id);const d=drafts.get(id)||{notes:v.notes||'',online:!!v.online,files:[]};notes.value=d.notes;online.checked=d.online;const dt=new DataTransfer();for(const f of d.files)dt.items.add(f);files.files=dt.files;notice.textContent='';sourceSignature='';guideSignature='';}
   if(!dirty&&!busy){notes.value=v.notes||'';online.checked=!!v.online;}
   const sig=JSON.stringify([v.sources,locked,currentLocale()]);if(sig!==sourceSignature){sourceSignature=sig;list.replaceChildren(...(v.sources||[]).map(f=>{const li=el('li'),label=el('span',null,f.name),remove=el('button',null,'Remove','text-button');remove.type='button';remove.disabled=locked;remove.onclick=()=>task(target=>post('/pc/library/strategy/remove',{id:target,sha256:f.sha256}));li.append(label,remove);return li;}));}
   files.disabled=notes.disabled=online.disabled=save.disabled=locked;
   prepare.disabled=locked||!s.signedIn||!g.ready||(!(v.sources||[]).length&&!files.files.length&&!notes.value.trim()&&!online.checked);
   prepare.textContent=t(v.analysis?'Update strategy with AI':'Prepare strategy with AI');cancel.hidden=!running;cancel.disabled=busy;
   hint.textContent=t(!g.ready?'Prepare or update the rules first. Strategy materials can already be saved.':!s.signedIn?'Connect your AI account to prepare strategy.':'Rules remain authoritative. Strategy is optional advice for every AI opponent.');
   const unsaved=dirty&&(notes.value!==(v.notes||'')||online.checked!==!!v.online||files.files.length);
   const title=busy?'Saving strategy materials…':running?p.stage:p.status==='failed'?p.stage:unsaved?'Unsaved strategy changes':v.ready?'Strategy ready':v.stale?'Strategy needs updating':p.status==='cancelled'?p.stage:'No prepared strategy';
   status.textContent=t(title)+(running?' · '+Math.floor((Date.now()-p.startedAt)/1000)+'s':'')+(p.source?' · '+p.source:'');status.dataset.status=running||busy?'running':p.status==='failed'?'failed':v.ready&&!unsaved?'ready':'idle';bar.hidden=!running&&!busy;
   if(p.status==='failed'&&!busy)notice.textContent=t(p.error);const known=(v.usage||[]).filter(r=>Number.isFinite(r.total)),unknown=(v.usage||[]).length-known.length;usage.textContent=t('Strategy tokens')+' · '+(known.length?known.reduce((n,r)=>n+r.total,0).toLocaleString(currentLocale()):unknown?'—':'0')+(unknown?' · '+t('Some requests did not report tokens.'):'');
   guide.hidden=!v.analysis;const gs=JSON.stringify([v.analysis,currentLocale()]);if(gs!==guideSignature){guideSignature=gs;text.textContent=v.analysis?.guide||'';warnings.replaceChildren(...(v.analysis?.warnings||[]).map(w=>el('li',null,w)));refs.replaceChildren(...(v.analysis?.sources||[]).map(r=>{const li=el('li'),a=el('a',null,r.title);a.href=r.url;a.target='_blank';a.rel='noopener noreferrer';li.append(a);return li;}));}
  },
  select(g,matchId){const key=matchId+':'+g?.id;if(key!==choiceKey){choiceKey=key;use.checked=false;}const ready=!!g?.strategy?.ready;choice.hidden=!g;use.disabled=!ready;if(!ready)use.checked=false;choiceHint.textContent=t(ready?'A prepared strategy is available. Leave unchecked to play using rules only.':g?.strategy?.stale?'Strategy needs updating in Library before it can be used.':'No prepared strategy. You can add one in Library.');},
  get busy(){return busy;},
  get selected(){return use.checked&&!use.disabled;}
 };return api;
}
