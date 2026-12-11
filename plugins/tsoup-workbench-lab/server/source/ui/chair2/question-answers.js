import {t,currentLocale} from '/i18n/client.mjs';
import {setText} from './stable-text.js';
const $=id=>document.getElementById(id);
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text)e.textContent=t(text);if(cls)e.className=cls;return e;};
const storageKey=(game,q)=>'tsoup-rule-draft:'+game+':'+q.id;
const fileData=file=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=()=>reject(Error(t('The file could not be opened.')));r.readAsDataURL(file);});

export function questionAnswers({post,refresh,game,route}){
 const records=new Map(),historyRows=new Map();let viewKey='',currentGame,locked=false,signedIn=false,provider='chatgpt',legacyKey='';
 const history=node('details',null,'details');history.id='savedRuleAnswers';const historyTitle=node('summary','Saved questions and answers'),historyBody=node('div',null,'details-body');history.append(historyTitle,historyBody);$('ruleQuestions').after(history);
 const recovery=node('details',null,'details');recovery.id='recoveredRuleAnswers';const recoveryTitle=node('summary','Recovered answer draft'),recoveryText=node('textarea');recoveryText.readOnly=true;recovery.append(recoveryTitle,node('p','This older draft could not be matched safely. Copy the relevant answer into each question.','hint'),recoveryText);$('ruleQuestions').prepend(recovery);recovery.hidden=true;
 const help=node('p','Answer one question at a time. OK saves your answer and its files. Review the saved answers when you are ready.','hint');$('questions').before(help);
 $('questions').before($('ruleAnswerStatus'),$('submitRuleAnswers').parentElement);
 const applyNotice=node('p',null,'answer-apply-notice');applyNotice.id='answerApplyNotice';applyNotice.setAttribute('role','status');$('submitRuleAnswers').before(applyNotice);
 const browseSaved=node('button','All saved answers','button');browseSaved.type='button';browseSaved.id='browseSavedAnswers';$('questionCount').after(browseSaved);browseSaved.onclick=()=>{history.open=true;history.scrollIntoView({block:'start',behavior:'instant'});};
 const acceptAll=node('button','Use all suggestions · I am not sure','button');acceptAll.type='button';acceptAll.id='acceptAllSuggestions';browseSaved.after(acceptAll);
 let bulkSaving=false;
 const eligible=r=>r.game===currentGame?.id&&currentGame.questionItems?.some(q=>q.id===r.q.id&&q.question===r.q.question)&&!r.confirmed&&!r.answer.trim()&&!r.attachments.length&&!r.files.length&&!!r.q.suggestion;
 acceptAll.onclick=async()=>{
  if(locked||bulkSaving)return;bulkSaving=true;acceptAll.disabled=true;
  try{for(const r of records.values())if(eligible(r)){
   r.answer=t('Agreed table ruling — not a verified official rule')+': '+r.q.suggestion;r.certainty='unsure';r.version++;r.dirty=true;
   if(r.text)r.text.value=r.answer;persist(r);await save(r,true);render(r);
  }}catch(e){$('ruleAnswerStatus').textContent=t(e.message);}finally{bulkSaving=false;await refresh();}
 };
 const certaintyText=value=>value==='sure'?'I am sure':value==='unsure'?'I am not sure':value==='in_game'?"Ask in game — I don't know":'Certainty not specified';
 const key=(id,q)=>JSON.stringify([id,q.id,q.question]);
 function answerStatus(answer,stored=false){
  if(answer.error)return ['error',answer.error];
  if(answer.uploading)return ['saving',t('Uploading answer file…')+' '+answer.uploading];
  if(answer.saving)return ['saving',t('Saving answer…')];
  if(answer.dirty||answer.files?.length)return ['dirty',t('Answer not yet saved')];
  if(stored&&answer.status==='accepted'&&!answer.superseded)return ['applied',t('Applied to rules')];
  if(stored&&answer.status==='deferred')return ['deferred',t('Saved — ask only when needed during play')];
  if(stored&&answer.status==='needs_detail')return ['clarification',t('Further clarification is needed')];
  if(answer.confirmed)return ['saved',t('Saved — not yet applied to rules')];
  if(answer.answer||answer.attachments?.length||answer.certainty==='in_game')return ['draft',t('Draft saved — press OK to confirm')];
  return ['unanswered',t('Not answered yet')];
 }
 function paintStatus(el,status,answer,stored=false){
  const [state,label]=answerStatus(answer,stored);el.dataset.answerState=state;el.dataset.saved=String(state==='saved');
  setText(status,label);status.dataset.error=String(state==='error');status.setAttribute('role',state==='error'?'alert':'status');
 }
 function paintHistory(row,answer,stored){
  paintStatus(row.el,row.status,answer,stored);
  setText(row.text,answer.answer||t(answer.certainty==='in_game'?'Ask only when needed during play':answer.attachments?.length?'Answer supplied in attached files':'Not answered yet'));
  setText(row.certainty,t(certaintyText(answer.certainty)));setText(row.files,(answer.attachments||[]).map(f=>f.name).join(' · '));row.files.hidden=!answer.attachments?.length;
  row.status.classList.toggle('answer-pending-status',!stored);
 }
 function persist(r){try{localStorage.setItem(storageKey(r.game,r.q),JSON.stringify({question:r.q.question,answer:r.answer,certainty:r.certainty,revision:r.revision,dirty:r.dirty}));r.storageFailed=false;}catch{r.storageFailed=true;}}
 function changed(r){r.version++;r.dirty=true;r.confirmed=false;r.error='';persist(r);clearTimeout(r.timer);r.timer=setTimeout(()=>save(r).catch(()=>{}),500);render(r);}
 function record(g,q){
  const k=key(g.id,q),remote=g.questionDrafts?.find(d=>d.id===q.id&&d.question===q.question);let r=records.get(k);
  if(!r){let local;try{local=JSON.parse(localStorage.getItem(storageKey(g.id,q))||'null');}catch{}
   const recover=local?.question===q.question&&local.dirty&&local.revision===(remote?.revision||0);
   r={game:g.id,q,answer:recover?local.answer:remote?.answer||'',certainty:recover?local.certainty:remote?.certainty??null,revision:remote?.revision||0,confirmed:recover?false:!!remote?.confirmed,attachments:remote?.attachments||[],version:0,dirty:!!recover,files:[],error:'',pending:Promise.resolve()};records.set(k,r);
   if(local?.dirty&&local.question===q.question&&!recover&&local.answer!==remote?.answer){recovery.hidden=false;recoveryText.value=(recoveryText.value?recoveryText.value+'\n\n':'')+q.question+'\n'+local.answer;}
   if(recover)r.timer=setTimeout(()=>save(r).catch(()=>{}),500);
  }else if(!r.dirty&&!r.saving&&(remote?.revision||0)>r.revision){Object.assign(r,{answer:remote.answer,certainty:remote.certainty,revision:remote.revision,confirmed:remote.confirmed,attachments:remote.attachments});if(r.text)r.text.value=r.answer;}
  r.questionsKey=g.questionsKey;return r;
 }
 async function requestSave(r,confirmed,extra={}){
  const version=r.version,answer=r.answer,certainty=r.certainty;
  const {draft}=await post('/pc/library/answer-draft',{id:r.game,questionId:r.q.id,questionsKey:r.questionsKey,revision:r.revision,answer,certainty,confirmed,...extra});
  r.revision=draft.revision;r.attachments=draft.attachments;r.confirmed=version===r.version&&draft.confirmed;
  if(version===r.version)r.dirty=false;persist(r);
 }
 function save(r,confirmed=false,extra={}){
  clearTimeout(r.timer);
  r.pending=r.pending.catch(()=>{}).then(async()=>{
   r.saving=true;r.error='';render(r);
   try{
    while(r.files.length){const file=r.files[0];if(file.size>(/\.json$/i.test(file.name)?4:40)*1024*1024)throw Error(t('File too large: ')+file.name);
     r.uploading=file.name;render(r);await requestSave(r,false,{file:{name:file.name,base64:await fileData(file)}});r.files.shift();
    }
    r.uploading='';if(r.dirty||confirmed||extra.remove)await requestSave(r,confirmed,extra);
   }catch(e){r.error=e.message;r.dirty=true;persist(r);throw e;}finally{r.saving=false;r.uploading='';render(r);}
  });return r.pending;
 }
 function render(r){
  if(!r.el?.isConnected)return;
  const isBusy=locked||r.saving;
  paintStatus(r.el,r.status,r);
  r.preview.hidden=!r.editor.hidden||(!r.answer&&!r.attachments.length&&r.certainty!=='in_game');
  setText(r.previewText,r.answer||t(r.certainty==='in_game'?'Ask only when needed during play':'Answer supplied in attached files'));
  setText(r.previewCertainty,t(certaintyText(r.certainty)));
  const historyRow=historyRows.get(key(r.game,r.q));if(historyRow)paintHistory(historyRow,r,false);
  if(r.chooseSuggestion)r.chooseSuggestion.disabled=locked;
  r.toggle.textContent=t(r.confirmed?'Edit answer':'Answer now');r.toggle.disabled=locked;
  r.text.readOnly=locked;r.upload.disabled=isBusy;r.ok.disabled=isBusy;r.ok.textContent=t(r.saving?'Saving answer…':'OK');
  for(const radio of r.radios){radio.checked=radio.value===r.certainty;radio.disabled=locked;}
  const signature=JSON.stringify([r.attachments,r.files.map(f=>f.name),isBusy]);
  if(r.fileList.dataset.signature!==signature){r.fileList.dataset.signature=signature;r.fileList.replaceChildren();
   for(const ref of r.attachments){const row=node('li'),download=node('button',ref.name,'text-button'),remove=node('button','Remove','text-button');download.type=remove.type='button';download.onclick=async()=>{try{const res=await fetch('/pc/library/answer-attachment',{method:'POST',headers:{'content-type':'application/json','x-game-desktop':'1'},body:JSON.stringify({id:r.game,sha256:ref.sha256})});if(!res.ok)throw Error(t('Attachment not found.'));const url=URL.createObjectURL(await res.blob()),a=document.createElement('a');a.href=url;a.download=ref.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}catch(e){r.error=e.message;render(r);}};remove.disabled=isBusy;remove.onclick=()=>{r.confirmed=false;save(r,false,{remove:ref.sha256}).catch(()=>{});};row.append(download,remove);r.fileList.append(row);}
   for(const f of r.files){const row=node('li'),remove=node('button','Remove','text-button');remove.disabled=isBusy;remove.onclick=()=>{r.files=r.files.filter(x=>x!==f);r.error='';render(r);};row.append(node('span',f.name),remove);r.fileList.append(row);}
  }
  updateSummary();
 }
 function updateSummary(){
  acceptAll.textContent=t('Use all suggestions · I am not sure');
  acceptAll.disabled=locked||bulkSaving||![...records.values()].some(eligible);
  if(!currentGame)return;const rs=(currentGame.questionItems||[]).map(q=>records.get(key(currentGame.id,q))).filter(Boolean),saved=rs.filter(r=>r.confirmed&&!r.dirty).length;
  $('questionCount').textContent=saved+' / '+rs.length+' · '+t('Answers saved');
  $('submitRuleAnswers').disabled=locked||(signedIn&&!saved);
  $('submitRuleAnswers').textContent=t(signedIn?'Continue preparation':provider==='claude'?'Connect Claude to apply answers':'Connect ChatGPT to apply answers');
  applyNotice.textContent=t(signedIn?'Saved answers await application to the rules.':provider==='claude'?'Claude is disconnected. Connect to apply your saved answers.':'ChatGPT is disconnected. Connect to apply your saved answers.');applyNotice.dataset.connection=signedIn?'connected':'disconnected';
  browseSaved.hidden=!currentGame.answerHistory?.length;browseSaved.textContent=t('All saved answers');
 }
 function open(r){for(const item of records.values())if(item.editor?.isConnected){const active=item===r;item.editor.hidden=!active;item.toggle.setAttribute('aria-expanded',String(active));render(item);}r.text.focus({preventScroll:true});r.el.scrollIntoView({block:'start',behavior:'instant'});}
 function card(r,index){
  const li=node('li',null,'rule-question');li.dataset.questionId=r.q.id;r.el=li;
  const heading=node('div',null,'rule-question-heading'),title=node('h3');title.textContent=(index+1)+'. '+r.q.question;
  r.toggle=node('button','Answer now','button');r.toggle.type='button';r.toggle.setAttribute('aria-expanded','false');r.toggle.onclick=()=>open(r);heading.append(title,r.toggle);li.append(heading);
  if(r.q.suggestion){const proposal=node('aside',null,'question-suggestion'),choose=node('button','Use suggested ruling','button');proposal.append(node('strong','Suggested table ruling — not an official rule'),node('p',r.q.suggestion),choose);choose.type='button';r.chooseSuggestion=choose;choose.onclick=()=>{r.answer=t('Agreed table ruling — not a verified official rule')+': '+r.q.suggestion;r.certainty='sure';r.text.value=r.answer;changed(r);open(r);};li.append(proposal);}
  if(r.q.reason){const why=node('details',null,'question-reason');why.append(node('summary','What still needs clarification'),node('p',r.q.reason));li.append(why);}
  if(r.q.previousAnswer){const previous=node('details',null,'question-previous');previous.append(node('summary','Your previous answer'),node('p',r.q.previousAnswer));li.append(previous);}
  r.status=node('p',null,'answer-save-status');li.append(r.status);
  r.preview=node('div',null,'answer-current');r.previewText=node('p');r.previewCertainty=node('p',null,'hint');r.preview.append(r.previewText,r.previewCertainty);li.append(r.preview);
  r.editor=node('div',null,'question-editor');r.editor.hidden=true;
  const label=node('label','Your answer','field');r.text=node('textarea');r.text.rows=4;r.text.maxLength=20000;r.text.value=r.answer;r.text.oninput=()=>{r.answer=r.text.value;changed(r);};label.append(r.text);r.editor.append(label);
  const certainty=node('fieldset',null,'answer-certainty');certainty.append(node('legend','How certain are you?'));r.radios=[];
  for(const [value,title]of [['sure','I am sure'],['unsure','I am not sure'],['in_game',"Ask in game — I don't know"]]){const l=node('label'),radio=node('input');radio.type='radio';radio.name='certainty-'+r.q.id;radio.value=value;radio.onchange=()=>{r.certainty=value;changed(r);};l.append(radio,node('span',title));certainty.append(l);r.radios.push(radio);}r.editor.append(certainty,node('p','Ask in game: the AI asks only when a move needs this rule, before resolving that move.','hint'));
  const uploadLabel=node('label','Add files for this question','answer-file-button');r.upload=node('input');r.upload.type='file';r.upload.accept='.pdf,.jpg,.jpeg,.png,.txt,.md,.markdown,.csv,.tsv,.html,.htm,.json,.jsonl,.xml,.yaml,.yml,.log,.xls,.xlsx,.docx,.pptx,.odt,.ods,.odp';r.upload.multiple=true;r.upload.onchange=()=>{r.files.push(...r.upload.files);r.upload.value='';r.confirmed=false;r.dirty=true;persist(r);save(r).catch(()=>{});};uploadLabel.append(r.upload);const actions=node('div',null,'answer-editor-actions');actions.append(uploadLabel);r.editor.append(actions);
  r.fileList=node('ul',null,'answer-files');r.editor.append(r.fileList);r.ok=node('button','OK','button primary');r.ok.type='button';r.ok.onclick=async()=>{try{await save(r,true);r.editor.hidden=true;r.toggle.setAttribute('aria-expanded','false');await refresh();}catch{r.status.scrollIntoView({block:'nearest'});}};actions.append(r.ok);li.append(r.editor);return li;
 }
 function recoverLegacy(g){
  if(legacyKey===g.id+g.questionsKey)return;legacyKey=g.id+g.questionsKey;recovery.hidden=true;
  let old;try{old=JSON.parse(sessionStorage.getItem('tsoup-rule-answers:'+g.id)||'null');}catch{}
  if(!old?.text?.trim())return;
  const items=g.questionItems||[],starts=[...old.text.matchAll(/^[\t ]*(\d+)[.),:;\-][\t ]*/gm)];
  const chunks=items.length===1&&!starts.length?[{n:0,text:old.text.trim()}]:starts.map((m,i)=>({n:Number(m[1])-1,text:old.text.slice(m.index+m[0].length,starts[i+1]?.index??old.text.length).trim()}));
  if(old.key!==g.questionsKey||!chunks.length||chunks.some(c=>!items[c.n]||!c.text)||new Set(chunks.map(c=>c.n)).size!==chunks.length){recovery.hidden=false;recoveryText.value=old.text;return;}
  for(const c of chunks){const r=record(g,items[c.n]);if(!r.answer&&!r.attachments.length){r.answer=c.text;r.dirty=true;r.version++;persist(r);save(r).catch(()=>{});}}
  // Keep the original numbered text as a recoverable copy until the user finishes.
 }
 function drawHistory(g){
  history.hidden=!g.answerHistory?.length;historyTitle.textContent=t('Saved questions and answers');
  const sig=JSON.stringify([g.id,g.answerHistory,currentLocale()]);
  if(historyBody.dataset.signature===sig){
   for(const [id,row]of historyRows){const a=row.answer,draft=g.questionDrafts?.find(d=>d.id===a.id&&d.question===a.question),live=draft&&records.get(id);paintHistory(row,live||draft||a,!draft);row.edit.disabled=locked;}
   return;
  }
  historyBody.dataset.signature=sig;historyBody.replaceChildren();historyRows.clear();
  const latest=new Map();for(const a of g.answerHistory||[])latest.set(a.id,a);
  for(const a of latest.values()){const draft=g.questionDrafts?.find(d=>d.id===a.id&&d.question===a.question),live=draft&&records.get(key(g.id,a)),row=node('article',null,'saved-answer'),title=node('h3',a.question);row.dataset.questionId=a.id;
   const entry={el:row,answer:a,status:node('p',null,'answer-save-status'),text:node('p'),certainty:node('p',null,'hint'),files:node('p',null,'hint')};row.append(title,entry.status,entry.text,entry.certainty,entry.files);historyRows.set(key(g.id,a),entry);paintHistory(entry,live||draft||a,!draft);
   const edit=node('button','Change answer','button');entry.edit=edit;edit.type='button';edit.disabled=locked;edit.onclick=async()=>{try{await flush();await post('/pc/library/reopen-answer',{id:g.id,questionId:a.id});await refresh();const next=game();const q=next.questionItems.find(q=>q.id===a.id);if(q)open(record(next,q));}catch(e){$('ruleAnswerStatus').textContent=e.message;}};row.append(edit);
   const previous=(g.answerHistory||[]).filter(h=>h.id===a.id&&h!==a);if(previous.length){const past=node('details');past.append(node('summary','Previous answers'));for(const h of previous)past.append(node('p',h.answer||t('Answer supplied in attached files')));row.append(past);}historyBody.append(row);
  }
 }
 function draw(g,{busy=false,signedIn:connected=false,aiProvider='chatgpt'}={}){
  currentGame=g;signedIn=connected;provider=aiProvider;locked=busy||!!g.progress||!!g.pendingAnswers;recoverLegacy(g);
  const signature=JSON.stringify([g.id,g.questionsKey,g.questionItems,currentLocale()]);
  if(signature!==viewKey){const opened=[...records.values()].find(r=>r.editor?.isConnected&&!r.editor.hidden);viewKey=signature;$('questions').replaceChildren(...(g.questionItems||[]).map((q,i)=>card(record(g,q),i)));if(opened?.editor?.isConnected){opened.editor.hidden=false;opened.toggle.setAttribute('aria-expanded','true');}}
  for(const q of g.questionItems||[])render(record(g,q));drawHistory(g);help.textContent=t('Answer one question at a time. OK saves your answer and its files. Review the saved answers when you are ready.');updateSummary();
 }
 async function flush(){const g=game(),rs=[...records.values()].filter(r=>r.game===g?.id&&g.questionItems?.some(q=>q.id===r.q.id&&q.question===r.q.question));for(const r of rs){await r.pending.catch(()=>{});if(r.dirty||r.files.length)await save(r);}}
 function guard(){const g=game();if(route()!=='game'||!g||(!g.questions?.length&&!g.progress&&!g.pendingAnswers))return true;
  if([...records.values()].some(r=>r.game===g.id&&(r.files.length||r.saving))){alert(t('Wait for the answer and its files to finish saving before leaving.'));return false;}
  if(!confirm(t('Leave preparation? Your analysis and saved answers are kept in Library. You can continue there later.')))return false;
  void flush().catch(()=>{});return true;
 }
 window.addEventListener('beforeunload',e=>{const g=game();if(route()==='game'&&(g?.questions?.length||g?.progress||g?.pendingAnswers)){e.preventDefault();e.returnValue='';}});
 return{draw,flush,guard,hasUnconfirmed:()=>[...records.values()].some(r=>r.game===game()?.id&&currentGame?.questionItems.some(q=>q.id===r.q.id&&q.question===r.q.question)&&(r.dirty||r.files.length||(!r.confirmed&&(r.answer.trim()||r.attachments.length||r.certainty==='in_game'))))};
}
