import {rulesModelLabel} from '/tsoup/rules-model-label.js';
import {updateNotice} from '/tsoup/app-updates.js';
import {desktopLifetime} from '/tsoup/desktop-lifetime.js';
import {preparationChoices} from '/tsoup/preparation-choices.js';
import {providerChoices} from '/tsoup/providers.js';
import {deleteButton} from '/tsoup/delete-button.js';
import {t,useLocale,currentLocale,downloadVoiceLabel,voiceDownloadSize,showVoiceInstall,voiceLabel} from '/i18n/client.mjs';
import {replyPlayer} from '/tsoup/reply-player.js';
import {desktopShell} from '/pc/desk-shell.mjs';
import {desktopCameras} from '/pc/desk-cameras.mjs';
import {computerDictation} from '/pc/desk-dictation.mjs';
import {libraryTransferUI} from '/tsoup/library-transfer.js';
import {materialEditor} from '/tsoup/material-editor.js';
import {rulesConversation} from '/tsoup/rules-chat.js';
import {drawNoteWork,drawMaterials} from '/tsoup/note-work.js';
import {tablePlayers} from '/tsoup/players.js';
import {computerPlay} from '/tsoup/computer-play.js';
import {contextHelp} from '/tsoup/context-help.js';
import {gameStrategyUI} from '/tsoup/strategy.js';
import {expansionEditor} from '/tsoup/expansions.js';
import {questionAnswers} from '/tsoup/question-answers.js';
import {setText} from '/tsoup/stable-text.js';
import {containTextSelection} from '/tsoup/text-selection.js';
const $=id=>document.getElementById(id);
containTextSelection(document.querySelector('[data-view=game]'),'#guide,.rule-question-heading h3,.answer-current>p,.question-reason>p,.question-previous>p,.saved-answer>h3,.saved-answer>p,.saved-answer details p,#ruleResearchList article,#noteWorkSummary details>p');
const providersUI=providerChoices({post,refresh:update,authorize:url=>{lifetime.suspend();shell.prepareSignIn();location.assign(url);}});
const cameras=desktopCameras({post});
const microphone=computerDictation({post});
const localPlayer=computerPlay(),help=contextHelp();
const player=replyPlayer();
let current,dirty=false,working=false,editingLibrary=false,libraryId='',stopped=false,sequence=0,preferenceBusy=false;
const lifetime=desktopLifetime();
const players=tablePlayers({post,refresh:update,edit:async data=>{++sequence;preferenceBusy=true;try{return await post('/pc/match/opponent',data);}finally{preferenceBusy=false;}},save:async settings=>{++sequence;preferenceBusy=true;draw(current);try{if(settings.count!==current.players?.count)await cameras.stop();await post('/pc/match/players',{matchId:current.matchId,players:settings});await update();}finally{preferenceBusy=false;draw(current);}}});
const transferUI=libraryTransferUI({state:()=>current,refresh:()=>update()});
const strategyUI=gameStrategyUI({post,refresh:update});
const newExpansions=expansionEditor({id:'newExpansions',before:$('create').parentElement,playerNotes:false});
$('gameName').closest('[data-view]').querySelector('.page-heading').after($('create').parentElement);
$('create').parentElement.after($('createNotice'));
const gameExpansions=expansionEditor({id:'gameExpansions',before:$('materialForm'),onChange:()=>materialDraft.notify()});
const materialDraft=materialEditor({metadata:gameExpansions,onChange:()=>{if(current)drawLibrary(current);}});
const preparationChoicesUI=preparationChoices();
const prepChat=rulesConversation({mount:$('materialsDetails'),mode:'preparation',request:data=>post('/pc/library/rules-chat',data)});
// Keep the primary action and its connection explanation above editable materials.
$('preparationHint').after($('materialsDetails'));
$('prepareActions').before($('libNotice'));
$('libNotice').setAttribute('role','alert');
const gameExport=document.createElement('button');gameExport.id='exportGame';gameExport.className='button';gameExport.type='button';gameExport.textContent=t('Export this game');$('prepareActions').append(gameExport);gameExport.onclick=()=>transferUI.exportGame(libraryId);
const editStrategy=document.createElement('button');editStrategy.id='editStrategy';editStrategy.className='button';editStrategy.type='button';editStrategy.textContent=t('Strategy');gameExport.before(editStrategy);editStrategy.onclick=()=>{$('materialsDetails').open=false;$('strategyDetails').open=true;$('strategyDetails').scrollIntoView({block:'start'});};
const editRules=document.createElement('button');editRules.id='editRules';editRules.className='button';editRules.type='button';editRules.textContent=t('Update rules / add expansion');$('prepareActions').prepend(editRules);editRules.onclick=()=>libraryTask(async()=>{if(libraryId==='santiago'){const result=await post('/pc/library/edit-rules',{id:libraryId});await update();selectLibrary(result.id);}$('materialsDetails').open=true;$('notes').focus();$('materialsDetails').scrollIntoView({block:'nearest'});});
try{libraryId=sessionStorage.getItem('tsoup-library-id')||'';}catch{}
const fmt=n=>Number.isFinite(n)?n.toLocaleString(currentLocale()):'—';
let previewContext,previewNode,previewRequest,lastVoice,installRequest=false,voiceInstallError=null;
const releaseChecks=new Map();
let savedSelection=sessionStorage.getItem('tsoup-saved-selection')||'',savedPhotoUrls=[],savedDetail=null;
let focusedRuleQuestions='';
let ruleAnswerError='';
const answersUI=questionAnswers({post,refresh:update,game:()=>current?.games.find(g=>g.id===libraryId),route:()=>shell.route});
const shell=desktopShell({openTable:()=>selectGame('/pc/new-game'),deleteSaved,deleteGame,beforeLeave:(from,to)=>from!=='game'||from===to||(answersUI.guard()&&(!materialDraft.changed()||confirm(t('Leave this page? Your draft is kept until you apply it or choose Discard changes.')))),selectLibrary,beginMatch:beginNewMatch,abandonMatch:abandonNewMatch,selectController:async surface=>{await post('/pc/match/controller',{matchId:current.matchId,surface});await update();},withoutCameras:async()=>{await cameras.stop();await update();},cameraBusy:()=>cameras.busy,cameraSelection:()=>cameras.selection,completeResume:async()=>{await post('/pc/match/resume-ready',{matchId:current.matchId,revision:current.revision});await update();},resumeRecent(){if(current?.activeMatch){if(current.busy||shell.devicesConfirmed())shell.complete();else restoreSaved('current');}else if(current?.recentMatch?.id==='current')restoreSaved('current');else if(current?.recentMatch)openSaved(current.recentMatch.id);},openSaved,playLibrary(){
  const g=current?.games.find(g=>g.id===libraryId);if(!g?.ready)return;
  $('gameSelect').value=g.id;dirty=true;shell.useGame(g.id);
},onRoute(route){if(current)draw(current);if(route==='cameras')void cameras.enter();else void cameras.leave();if(route==='voices' && current?.language.installed)void checkVersion(false);}});
function selectLibrary(id){
  if(id!==libraryId){
    ruleAnswerError='';
    
    libraryId=id;sessionStorage.setItem('tsoup-library-id',id);
  }
  $('libNotice').textContent='';if(current?.games.some(g=>g.id===id)){drawLibrary(current);shell.update(current);}
}
function stopPreview(){
  previewRequest?.abort();previewRequest=null;
  if(previewNode){try{previewNode.stop();}catch{}previewNode.disconnect();previewNode=null;}
  $('previewStatus').textContent='';
}
async function post(path,data={}) {
  const reply=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-game-desktop':'1'},body:JSON.stringify(data)});
  const result=await reply.json();
  if(!reply.ok) throw new Error(({BUSY:t("A request is in progress."),STALE:t("The match has changed. Check the latest state.")})[result.error] || t(result.error) || t("The application did not respond."));
  return result;
}
function options(id,items,value) {
  const select=$(id),sig=JSON.stringify(items);
  if(select.dataset.options!==sig){select.replaceChildren(...items.map(([v,label])=>new Option(label,v)));select.dataset.options=sig;}
  if(select.value!==value && items.some(([v])=>v===value))select.value=value;
}
function usageTotal(rows) {
  const known=rows.filter(r=>Number.isFinite(r.total));
  const value=known.length ? fmt(known.reduce((n,r)=>n+r.total,0))+' tokens'+(known.length<rows.length?t(" Partial total"):'') : t("No token usage recorded.");
  return value+(rows.some(r=>r.status==='failed'&&!Number.isFinite(r.total))?' · '+t('Usage from interrupted requests is unavailable.'):'');
}
function researchFailureText(g){
  const codes=new Set((g.pendingResearch||[]).map(p=>p.errorCode));
  if(codes.has('MODEL_TIMEOUT'))return t('Online research reached its waiting limit. Continue only the unfinished search; the rulebook and completed checks are saved.');
  if(codes.has('MODEL_IDLE_TIMEOUT')||[...codes].some(c=>c.startsWith('WEBSOCKET_')))return t('The AI connection stopped sending updates. Continue only the unfinished search; the rulebook and completed checks are saved.');
  return t('Online checking did not finish. Retry the search; the saved rule analysis will be reused.');
}
const preparationLabels={ordering: "Identifying rulebooks and reading order",planning_notes:'Understanding your instructions',following_notes:'Researching your requested material',collecting_cards:'Collecting the complete card catalogue',note_failed:'Your instruction is not complete',reading:'Reading your materials',reusing:'Reusing saved analysis',analysing:'Analysing the rules',verifying_boards:'Verifying boards against the original images',compiling:'Building the game guide',updating:'Updating the saved rules',researching:'Checking and clarifying rules online',research_failed:'Online rule check needs retry',applying:'Applying your answers to the saved rules',saving:'Saving the game guide',complete:'Ready to play',questions:'Analysis complete — your answer is needed',cancelled:'Preparation stopped',timeout:'The AI took too long to respond',signin:'Sign in to continue preparation',failed:'Preparation could not finish',interrupted:'Preparation was interrupted'};
function drawPreparation(g){
  const p=g.preparation?.status==='idle'?null:g.preparation || (g.review?{status:'complete',stage:g.questions?.length?'questions':'complete'}:null);
  const seconds=g.ready?0:Math.max(0,Math.floor((g.preparationTime?.activeMs||0)/1000));
  $('preparationTime').textContent=seconds||p?.status==='running'?t(g.preparationTime?.approximate?'Recorded AI time':'Total preparation time')+': '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+' · '+t('Your answering time is not counted.'):'';
  // Keep totals in their progress panel when it is present, and beside it for
  // imported/idle guides whose saved timing has no progress panel to display.
  const timer=$('preparationTime'),panel=$('preparationFeedback');
  if(p&&timer.parentElement!==panel)$('preparationSteps').before(timer);
  else if(!p&&timer.parentElement===panel)panel.after(timer);
  const box=$('preparationFeedback');box.hidden=!p;if(!p)return;if(g.progress&&box.dataset.running!==g.id){$('materialsDetails').open=false;box.dataset.running=g.id;box.scrollIntoView({block:'start',behavior:'instant'});}if(!g.progress)delete box.dataset.running;
  const running=p.status==='running';box.dataset.state=p.status;box.classList.toggle('compact',!running);
  $('preparationTitle').textContent=t(preparationLabels[p.stage] || 'Preparing the game…');
  const detail=['planning_notes','following_notes','collecting_cards'].includes(p.stage)?(p.noteTask||''):p.stage==='researching'?(p.batchCount>1?t('Checking related questions together')+' · '+p.batchCount:t('Checking question')+' '+p.question+' / '+p.questionCount)+' · '+t(p.searchScope==='fresh'?'Fresh review of remaining questions':p.searchScope==='bgg'?'BoardGameGeek rules discussions':'Publisher rules and FAQs'):['ordering','reading','analysing','reusing','verifying_boards'].includes(p.stage)?[p.source,p.sourceCount?t('File')+' '+p.sourceIndex+' / '+p.sourceCount:'',p.pages?t('Page')+' '+p.page+' / '+p.pages:''].filter(Boolean).join(' · '):'';
  const activity=running&&p.lastActivityAt?[p.activityPhase==='writing'?t('Preparing the researched answer'):t('AI activity received'),p.stage==='researching'?t('Online checks completed')+': '+p.searchesCompleted:'',t('Last update')+': '+Math.max(0,Math.floor((Date.now()-p.lastActivityAt)/1000))+' s'].filter(Boolean).join(' · '):'';
  $('preparationDetail').textContent=[detail,activity].filter(Boolean).join(' · ');
  $('preparationPulse').hidden=!running;$('cancelPreparation').hidden=!running;
  const stageIndex=({ordering:0,reading:0,reusing:1,analysing:1,verifying_boards:2,compiling:2,updating:2,researching:3,saving:4,complete:4,questions:4})[p.stage];
  $('preparationSteps').hidden=!running || stageIndex==null;
  for(const [i,step]of [...$('preparationSteps').children].entries()){
    step.classList.toggle('done',i<stageIndex);if(i===stageIndex)step.setAttribute('aria-current','step');else step.removeAttribute('aria-current');
  }
  $('preparationExplanation').textContent=p.stage==='research_failed'?researchFailureText(g):t(running?(p.stage==='applying'?'Only your answers are being reviewed. The rulebook is already analysed.':p.mode==='update'?'Only added material and affected rules are reviewed. Previous analysis is kept.':'Initial preparation can take several minutes. You can leave this screen; progress is saved.'):p.stage==='questions'?'Online sources did not settle these rules. Share the relevant rule, page or link if you have it.':p.status==='complete'?'The game guide is saved on this computer.':'Completed analysis is kept. Try again to continue from saved work.');
}
function drawAccount(s){
  const busy=s.accountConnecting || s.accountSigningOut || !!s.accountProgress;
  const connectionState=busy?'working':s.signedIn?'connected':'disconnected';
  $('accountBar').dataset.state=connectionState;$('account').dataset.connection=connectionState;
  $('accountBadge').textContent=busy?t('Connecting…'):s.signedIn?(s.providerLabel||'ChatGPT')+' · '+t('Connected'):t('Not connected');
  $('aiAccountsShortcut').disabled=false;$('aiAccountsShortcut').textContent=t(s.signedIn?'Sign out of AI':'AI connection');
  $('accountNotice').textContent=t(s.providerIssue||s.accountNotice||'');
}
function drawRuleQuestions(g){
  const showQuestions=!!g.questions?.length&&!g.progress&&!g.pendingAnswers;
  const key=JSON.stringify([g.id,g.questionsKey,g.clarifications,g.researchNotice,g.questionItems,currentLocale()]);
  const needsAttention=showQuestions && shell.route==='game' && focusedRuleQuestions!==key;
  if($('questions').dataset.signature!==key){
    $('questions').dataset.signature=key;
    $('ruleResearchList').replaceChildren();
    for(const c of g.clarifications||[]){const item=document.createElement('article'),q=document.createElement('h3'),answer=document.createElement('p');q.textContent=c.question;answer.textContent=c.answer||t(c.note||'No verified answer found.');item.append(q,answer);
      const status=document.createElement('p');status.className='hint';status.textContent=t(c.resolved?(c.authority==='community_consensus'?'Corroborated community explanation':'Resolved from sources'):'Still needs clarification');item.append(status);
      for(const source of c.sources||[]){const link=document.createElement('a');link.href=source.url;link.textContent=source.title;link.target='_blank';link.rel='noopener noreferrer';item.append(link);}
      $('ruleResearchList').append(item);
    }
  }
  const resolved=(g.clarifications||[]).filter(c=>c.resolved);
  $('ruleResearchSummary').hidden=!resolved.length;
  $('ruleResearchCount').textContent=t('Rule questions resolved online')+': '+resolved.length;
  const titles=JSON.stringify(resolved.map(c=>c.title||c.question));
  if($('ruleResearchTitles').dataset.signature!==titles){$('ruleResearchTitles').dataset.signature=titles;$('ruleResearchTitles').replaceChildren(...resolved.map(c=>{const li=document.createElement('li');li.textContent=c.title||c.question;return li;}));}
  $('researchNotice').textContent=g.pendingResearch?.length?researchFailureText(g):t(g.researchNotice||'');
  $('ruleResearchDetails').hidden=!g.clarifications?.length&&!g.researchNotice;
  $('ruleQuestions').hidden=!showQuestions;$('ruleQuestions').dataset.game=g.id;
  // Even moving a node to its current position detaches its focused textarea.
  if(showQuestions){if($('ruleQuestions').nextElementSibling!==$('materialsDetails'))$('materialsDetails').before($('ruleQuestions'));}
  else if($('preparationFeedback').nextElementSibling!==$('ruleQuestions'))$('preparationFeedback').after($('ruleQuestions'));
  $('ruleAnswerStatus').textContent=g.pendingAnswers?t('Your answers are saved. Continue to apply them.'):ruleAnswerError;
  $('ruleAnswerStatus').dataset.error=String(!!ruleAnswerError);$('ruleAnswerStatus').setAttribute('role',ruleAnswerError?'alert':'status');
  $('submitRuleAnswers').textContent=t(editingLibrary?'Saving your answers…':'Continue preparation');
  answersUI.draw(g,{busy:editingLibrary,signedIn:!!current?.signedIn,aiProvider:current?.aiProvider});
  if(needsAttention){
    focusedRuleQuestions=key;
    requestAnimationFrame(()=>{
      if(shell.route!=='game'||libraryId!==g.id||$('ruleQuestions').hidden)return;
      // Announce new questions once, without interrupting typing or copying.
      if(document.activeElement?.matches('textarea,input,[contenteditable=true]')||document.activeElement?.closest('#materialsDetails')||!window.getSelection()?.isCollapsed)return;
      $('materialsDetails').open=false;$('ruleQuestions').scrollIntoView({block:'start',behavior:'instant'});$('ruleQuestionsTitle').focus({preventScroll:true});
    });
  }
}
$('showRuleSources').onclick=()=>{$('ruleResearchDetails').open=true;$('ruleResearchDetails').scrollIntoView({block:'start',behavior:'smooth'});};
async function deleteSaved(id){
 if(working||!confirm(t('Delete this saved match and its unused history and photos? This cannot be undone. An active match and other saves are kept.')))return;
 try{await post('/pc/match/delete',{id});await update();shell.go('saved');}catch(e){alert(t(e.message));}
}
async function deleteGame(id){
 if(working||!confirm(id==='santiago'?(currentLocale().startsWith('el')?'Να αφαιρεθεί το Santiago de Cuba από τη βιβλιοθήκη; Οι αποθηκευμένες παρτίδες διατηρούν τους κανόνες τους.':'Remove Santiago de Cuba from the library? Saved matches keep their rules.'):t('Delete this game and all its rule files from this computer? Saved matches keep their rules. This cannot be undone.')))return;
 try{await answersUI.flush();await post('/pc/library/delete',{id});if(libraryId===id){libraryId='';sessionStorage.removeItem('tsoup-library-id');}await update();shell.go('library');}catch(e){alert(t(e.message));}
}
const savedActions=document.createElement('div');savedActions.className='actions saved-match-actions';$('loadSavedMatch').before(savedActions);savedActions.append($('loadSavedMatch'),deleteButton('Delete saved match',()=>deleteSaved(savedSelection)));
let openingFiles=false;
function filesButton(id,parent){const button=document.createElement('button');button.id=id;button.type='button';button.className='button';button.textContent=t('Open match files');parent.append(button);return button;}
const currentFiles=filesButton('currentMatchFiles',$('saveMatch').parentElement),savedFiles=filesButton('savedMatchFiles',savedActions);
$('saveMatch').after(currentFiles);$('loadSavedMatch').after(savedFiles);
async function openMatchFiles(id){if(openingFiles)return;openingFiles=true;draw(current);try{await post('/pc/match/files',{id,matchId:current.matchId});}catch(e){$('notice').textContent=t(e.message);}finally{openingFiles=false;draw(current);}}
currentFiles.onclick=()=>openMatchFiles('current');savedFiles.onclick=()=>openMatchFiles(savedSelection);
function drawSavedDetail(){
  const saved=savedDetail;if(!saved||saved.id!==savedSelection)return;
  $('savedMatchTitle').textContent=saved.label;$('savedMatchInfo').textContent=new Date(saved.savedAt).toLocaleString(currentLocale())+' · '+saved.moves+' '+t('saved moves');
  $('savedTokenUsage').textContent=Number.isFinite(saved.tokenUsage?.total)?fmt(saved.tokenUsage.total)+' tokens'+(saved.tokenUsage.unmeasured?t(' Partial total'):''):t('No token usage recorded.');
  $('savedPhotoInfo').textContent=saved.photoMove?t('Last submitted photos from move')+' '+saved.photoMove:t('No photos were submitted.');
  $('savedDeclaration').textContent=saved.lastDeclaration;$('savedAnswer').textContent=saved.lastAnswer;
  $('savedPending').textContent=saved.interrupted?t('An unfinished request needs review before continuing.'):saved.pendingMove;
  for(const image of $('savedPhotos').querySelectorAll('img'))image.alt=t('Last submitted table photo');
}
async function openSaved(id,navigate=true){
  if(working)return; savedSelection=id;sessionStorage.setItem('tsoup-saved-selection',id);
  try{
    const saved=await post('/pc/match/preview',{id});if(savedSelection!==id)return;
    for(const url of savedPhotoUrls)URL.revokeObjectURL(url);savedPhotoUrls=[];$('savedPhotos').replaceChildren();
    savedDetail=saved;drawSavedDetail();
    if(navigate)shell.go('saved-detail');$('loadSavedMatch').disabled=false;
    for(const hash of saved.photos){
      const response=await fetch('/pc/match/photo',{method:'POST',headers:{'content-type':'application/json','x-game-desktop':'1'},body:JSON.stringify({id,hash})});
      if(!response.ok)throw Error(t('A saved photo is missing or changed.'));
      const data=await response.blob();if(savedSelection!==id)return;const url=URL.createObjectURL(data);savedPhotoUrls.push(url);const img=new Image();img.src=url;img.alt=t('Last submitted table photo');$('savedPhotos').append(img);
    }
  }catch(e){$('notice').textContent=t(e.message);$('loadSavedMatch').disabled=true;}
}
async function restoreSaved(id){
  if(working)return;
  if(id!=='current'&&(current.revision||current.interrupted)&&!confirm(t('Leave this match? Unsaved progress and photos will be deleted. Saved matches are kept.')))return;
  ++sequence;working=true;
  try{await post('/pc/match/restore',{id,matchId:current.matchId,revision:current.revision});dirty=false;await update();shell.resume();}
  catch(e){$('notice').textContent=t(e.message);}finally{working=false;draw(current);}
}
$('loadSavedMatch').onclick=()=>restoreSaved(savedSelection);
$('saveMatch').onclick=async()=>{
  if(working)return;++sequence;working=true;$('saveMatch').disabled=true;
  try{const saved=await post('/pc/match/save',{matchId:current.matchId,revision:current.revision});await update();$('notice').textContent=t('Match saved with all submitted moves and photos.')+(saved.filesAvailable===false?' '+t('Match files are unavailable. Try again.'):'');}
  catch(e){$('notice').textContent=t(e.message);}finally{working=false;draw(current);}
};
function drawLibrary(s) {
  options('librarySelect',s.games.map(g=>[g.id,g.name]),libraryId);
  libraryId=$('librarySelect').value;const g=s.games.find(g=>g.id===libraryId);if(!g)return;
  gameExpansions.update(g,editingLibrary||!!g.progress);materialDraft.update(g,editingLibrary||!!g.progress);prepChat.update({id:g.id,title:g.name,enabled:!!g.review,signedIn:s.signedIn});
  $('gameBgg').hidden=!g.bggId;
  if(g.bggId){$('gameBgg').href='https://boardgamegeek.com/boardgame/'+g.bggId;$('gameBgg').textContent='BoardGameGeek · '+g.name+' (#'+g.bggId+')';}
  if(!$('gameName').value)$('bggStatus').textContent=s.bggEnabled?t('Titles from BoardGameGeek'):t('Live BGG search is not connected. You can paste a game link.');
  $('bggCredit').hidden=!s.bggEnabled;
  if(s.bggMark && !$('bggCredit').querySelector('img')){
    const mark=new Image();mark.src='/pc/bgg-mark.png';mark.alt='Powered by BGG';mark.width=150;$('bggCredit').replaceChildren(mark);
  }
  $('materialForm').hidden=g.id==='santiago';
  strategyUI.draw(g,{signedIn:s.signedIn,editingLibrary});
  gameExport.disabled=editingLibrary||!!g.progress||g.strategy?.progress?.status==='running';gameExport.textContent=t('Export this game');
  editStrategy.textContent=t('Strategy');
  editRules.hidden=g.id!=='santiago'||!g.ready;editRules.disabled=editingLibrary||g.strategy?.progress?.status==='running';editRules.textContent=t('Update rules / add expansion');
  $('libStatus').textContent=t(g.progress) || t(g.ready?'Ready to play':g.pendingAnswers?'Apply saved answers':g.questions?.length?'Continue preparation':g.updateAvailable?'Rule update available':g.pendingResearch?.length?'Online rule check needs retry':g.sources?.length?'Ready for AI preparation':'Needs materials');
  $('answerMaterialHint').hidden=!g.questions?.length;
  drawNoteWork(g);
  drawRuleQuestions(g);$('guideDetails').hidden=!g.review;setText($('guide'),g.review);
  drawPreparation(g);
  $('prepUsage').textContent=t('Preparation tokens')+' · '+usageTotal(g.usage||[]);
  $('prepUsageNote').textContent=t('Includes rule analysis and online clarifications. Updated after each AI response.');
  $('prepDetails').hidden=!g.usage?.length;
  const usageSignature=JSON.stringify(g.usage||[]);
  if($('prepMetrics').dataset.signature!==usageSignature){
    $('prepMetrics').dataset.signature=usageSignature;$('prepMetrics').replaceChildren(...(g.usage||[]).map(r=>{
      const row=document.createElement('tr'),stage=r.stage?.startsWith('Rule clarification ')?t('Rule clarification')+' '+r.stage.slice('Rule clarification '.length).replace(' · bgg',' · BGG').replace(' · official',' · '+t('Official sources')):t(r.stage);
      for(const value of [stage,r.effort,fmt(r.input),fmt(r.output),fmt(r.total)])row.insertCell().textContent=value;return row;
    }));
  }
  preparationChoicesUI.update(s,g);
  $('librarySignin').hidden=s.signedIn;$('librarySignin').disabled=editingLibrary||!!g.progress;
  if(!s.signedIn)$('preparationHint').dataset.connection='disconnected';else delete $('preparationHint').dataset.connection;
  $('preparationHint').textContent=t(g.progress?'Preparing the game…':!s.signedIn?(g.sources?.length?'Materials saved. Connect your AI account to prepare this game.':'Connect your AI account to continue.'):g.updateAvailable?'Only added material and affected rules are reviewed. Previous analysis is kept.':g.questions?.length?'Save each answer with OK, then apply the saved answers to the rules.':g.sources?.length||materialDraft.files.length||$('notes').value.trim()?'Prepare the game with AI. The analysis is saved for future matches.':'Add a rulebook, images or notes to prepare this game.');
  $('prepare').textContent=t(g.questions?.length||g.pendingResearch?.length||g.pendingAnswers||(!g.ready&&g.review)||['failed','interrupted'].includes(g.preparation?.status)?'Continue preparation':g.updateAvailable||g.ready?'Update game rules':'Prepare game with AI');
  if(!g.progress&&s.signedIn&&materialDraft.files.length){
    $('preparationHint').textContent=t('Files are saved automatically when you select {action}.').replace('{action}',$('prepare').textContent);
  }
  $('prepare').hidden=g.id==='santiago'||(g.ready&&!materialDraft.changed());
  $('prepare').disabled=editingLibrary||materialDraft.loading||!!g.progress||g.strategy?.progress?.status==='running'||!s.signedIn||(!g.sources?.length&&!materialDraft.files.length&&!$('notes').value.trim())||(g.ready&&!materialDraft.changed());
  $('create').disabled=editingLibrary;$('librarySelect').disabled=editingLibrary;
  $('preparationModel').textContent=rulesModelLabel(g);$('preparationModel').hidden=!$('preparationModel').textContent;
}
const drawUpdate=updateNotice((path,data)=>post(path,data));
function draw(s) {
  drawUpdate(s.applicationUpdate);
  cameras.update({...s.cameras,players:s.players});
  microphone.update(s.desktopDictation,s.controlSurface);
  const switched=current?.matchId!==s.matchId;if(switched)dirty=false;
  current=s;drawAccount(s);
  $('title').textContent=s.title || t("Game table");
  const lobby=['lobby','preparing'].includes(s.phase);
  const defaults=shell.route==='ai-settings'?s.thinkingDefaults||s.defaults:shell.forNextMatch || lobby || s.phase==='finished'?(s.preferredEfforts || s.defaults):s.efforts;
  const selected=dirty?{game:$('gameSelect').value,strategic:$('strategic').value,simple:$('strategic').value}:{game:s.gameId,...defaults};
  options('gameSelect',s.games.filter(g=>g.ready).map(g=>[g.id,g.name]),shell.selectedGame||selected.game);
  shell.setGame($('gameSelect').value);
  strategyUI.select(s.games.find(g=>g.id===$('gameSelect').value),s.matchId);
  for(const key of ['strategic']) options(key,s.levels.map(l=>[l,(s.aiModelLabel||'Astra')+' '+t(l[0].toUpperCase()+l.slice(1))]),defaults[key]);
  const editable=!s.busy && (lobby||s.phase==='finished'||(!s.revision && !s.interrupted));
  for(const key of ['strategic']) $(key).disabled=working || s.busy || preferenceBusy || installRequest || !!s.language.installing;
  $('gameSelect').disabled=working || s.busy;
  $('homeAction').disabled=working || s.busy;
  $('newGame').hidden=false;$('newGame').disabled=working || s.busy;
  $('restartGame').hidden=lobby||s.phase==='finished';$('restartGame').disabled=working || s.busy;
  $('finishGame').hidden=lobby;$('finishGame').disabled=working || s.busy;
  $('currentMatch').hidden=lobby;
  if(lobby)$('title').textContent=t('New match');
  $('paired').textContent=t(s.paired?'Phone connected.':s.phoneConnection==='paused'?'Smartphone / tablet paused. Wake its screen and return to tsoup!; no new pairing is needed.':'Phone disconnected. Open the phone link.');
  $('paired').dataset.connection=s.paired?'connected':s.phoneConnection==='paused'?'waiting':'disconnected';
  const phoneUrl=s.microphone?.url || s.phoneUrl;
  $('network').textContent=t(s.network);$('url').href=phoneUrl;$('url').textContent=phoneUrl;
  const qrPath=s.microphone?'/pc/microphone-qr.png':'/pc/qr.png';
  if($('phoneQr').getAttribute('src')!==qrPath)$('phoneQr').src=qrPath;
  $('micInstructions').hidden=!s.microphone;
  $('micSetupQr').hidden=!s.microphone;
  if(s.microphone&&$('micSetupQr').getAttribute('src')!=='/pc/microphone-qr.png')$('micSetupQr').src='/pc/microphone-qr.png';
  if(!s.microphone)$('micSetupQr').removeAttribute('src');
  const micStatus=s.phoneMicrophoneReady?'ready':s.phoneConnection==='paused'?'paused':s.phoneMicrophoneStatus||'unknown';
  const micMessages={paused:'Smartphone / tablet paused. Wake its screen and return to tsoup!; no new pairing is needed.',ready:'Microphone ready. You can continue.',permission:'Tap Dictate move on your phone and allow the microphone.',blocked:'Microphone permission is blocked. Allow it in your phone browser settings.',insecure:s.microphone?'Open the secure phone link using the QR below.':'Phone dictation needs activation. Open Phone microphone setup below.',unsupported:'This browser does not support dictation. Use your keyboard microphone.',disconnected:'Connect your phone to check its microphone.',unknown:'Microphone not yet verified. Try Dictate move on your phone.'};
  $('micPairStatus').textContent=t(micMessages[micStatus]||micMessages.unknown);$('micPairStatus').dataset.state=micStatus;
  $('micPairStatus').dataset.connection=micStatus==='ready'?'connected':micStatus==='paused'?'waiting':'disconnected';
  $('micSetupQr').hidden=!s.microphone||micStatus==='ready';
  $('legacyMic').hidden=s.microphone?.legacy===false;
  $('setupMic').hidden=Boolean(s.microphone);
  $('setupMic').textContent=currentLocale().startsWith('el')?'Ενεργοποίηση ασφαλούς σύνδεσης':t('Enable secure connection');
  $('certificateInstallHint').textContent=currentLocale().startsWith('el')?'Για οδηγίες Android και iPhone / iPad - Beta άνοιξε τη Βοήθεια σύνδεσης / πιστοποιητικό παραπάνω. Η λήψη του αρχείου δεν το εγκαθιστά στη συσκευή.':t('Open Connection help / certificate above for Android and iPhone / iPad - Beta instructions. Downloading the file does not install it on your device.');
  $('caFingerprint').textContent=s.microphone?.fingerprint || '';
  if(s.microphoneError)$('micSetupStatus').textContent=t('Could not open the secure microphone link.');
  providersUI.update(s);
  $('progress').textContent=(s.phase==='finished'?t("Completed "):'')+fmt(s.revision)+t(" saved moves");
  if(s.players?.count>1&&s.revision){const speaker=s.players.opponents.find(p=>p.id===s.speakerId);$('progress').textContent=s.speakerId.replace('ai-','AI ')+' · '+speaker.name+' · '+$('progress').textContent;}
  $('answer').textContent=s.last || t("Add setup photos from your phone.");
  player.update(s);
  const unknown=s.revision-new Set(s.usage.map(r=>r.number).filter(n=>n<=s.revision)).size;
  $('total').textContent=usageTotal(s.usage)+(unknown>0?' · '+unknown+t(" earlier moves without measurements."):'');
  $('matchTokenUsage').textContent=t('Match tokens')+' · '+$('total').textContent;
  const sig=JSON.stringify(s.usage);if($('metrics').dataset.signature!==sig){
    $('metrics').dataset.signature=sig;$('metrics').replaceChildren(...s.usage.map(r=>{
      const row=document.createElement('tr');for(const v of [r.number,r.effort,fmt(r.input),fmt(r.output),fmt(r.total),fmt(r.elapsedMs/1000)+' s',r.tapToVisibleMs==null?'—':fmt(r.tapToVisibleMs/1000)+' s']){const td=row.insertCell();td.textContent=v;}return row;
    }));
  }
  drawLibrary(s);
  const l=s.language;
  if(lastVoice!==l.key){stopPreview();lastVoice=l.key;$('voiceVersion').textContent='';$('updateVoice').hidden=true;}
  options('character',l.characters.map(c=>[c.id,c.name+' · '+t(c.role)]),l.character);
  const c=l.characters.find(c=>c.id===l.character);
  $('roleDescription').textContent=t(c.style);
  if($('characterName').dataset.active!==JSON.stringify([c.id,c.name,c.style])){
    $('characterName').dataset.active=JSON.stringify([c.id,c.name,c.style]);$('characterName').value=c.name;$('characterStyle').value=t(c.style);
  }
  const selectedLocale=l.locales.find(code=>code.split('-')[0]===l.locale.split('-')[0]);
  options('locale',l.locales.map(code=>[code,new Intl.DisplayNames([code],{type:'language'}).of(code.split('-')[0])]),selectedLocale);
  // A hidden legacy language must not misleadingly display the first option as selected.
  if(!selectedLocale)$('locale').selectedIndex=-1;
  options('voicePack',l.voices.map(v=>[v.key,voiceLabel(v)]),l.key);
  $('downloadVoice').hidden=l.installed && !l.failure;
  $('downloadVoice').disabled=$('checkVoice').disabled=$('updateVoice').disabled=!!l.installing || installRequest;
  for(const id of ['character','locale','voicePack','shuffleCharacter','saveCharacter'])$(id).disabled=!!l.installing || installRequest || preferenceBusy;
  if(s.busy || working)for(const id of ['character','shuffleCharacter','saveCharacter'])$(id).disabled=true;
  $('previewVoice').disabled=!l.installed || l.status!=='Voice is ready' || !!l.installing || installRequest || !!previewRequest;
  const chosen=l.voices.find(v=>v.key===l.key);
  $('downloadVoice').textContent=downloadVoiceLabel(chosen);
  $('voiceStatus').textContent=[t('Computer voice'),voiceLabel(chosen),l.locale].filter(Boolean).join(' · ');
  if(chosen && !l.installed)$('voiceStatus').textContent+=' ('+voiceDownloadSize(chosen)+')';
  showVoiceInstall(l.installResult?.key===l.key?l:voiceInstallError?.key===l.key?{...l,installResult:voiceInstallError}:l,l.key,installRequest);
  $('voiceSource').href=chosen?.source || '';
  $('voiceSource').textContent=chosen?.engine || '';
  if(shell.route==='voices' && l.installed && !l.installing && !installRequest)void checkVersion(false);
  shell.update(s);
  localPlayer.update(s,shell.route);help.update(s);
  players.update(s,working||preferenceBusy);
  if(preferenceBusy||players.busy){$('chooseGameNext').disabled=true;$('opponentNext').disabled=true;}
  if(s.players?.count>1)$('matchOpponent').textContent=s.players.opponents.map(p=>p.id.replace('ai-','AI ')+' · '+(p.id==='ai-1'?c.name:p.name)).join(' / ');
  $('loadSavedMatch').disabled=working||s.busy||!savedSelection;if(working||preferenceBusy)$('newGame').disabled=true;if(working)$('saveMatch').disabled=true;
  for(const button of [currentFiles,savedFiles])button.textContent=t('Open match files');
  currentFiles.disabled=openingFiles||working||s.busy||!(s.activeMatch||s.resumable);savedFiles.disabled=openingFiles||working||s.busy||!savedSelection;
  drawSavedDetail();
}
async function update(){
  const turn=++sequence,s=await post('/pc/state');if(turn!==sequence||stopped)return;
  await useLocale(s.language.locale);if(turn===sequence && !stopped)draw(s);
}
function poll(){if(!stopped && !preferenceBusy && !editingLibrary && !working)update().catch(()=>{
  if(!stopped){
    if(current)shell.update({...current,paired:false,phoneMicrophoneReady:false,phoneMicrophoneStatus:'disconnected'});
    $('paired').textContent=t('Connection unavailable');$('paired').dataset.connection='disconnected';
    $('micPairStatus').textContent=t('Connection unavailable');$('micPairStatus').dataset.connection='disconnected';
    $('progress').textContent=t("Waiting for the local application…");$('accountBadge').textContent=t('Connection unavailable');$('accountBar').dataset.state='disconnected';$('aiAccountsShortcut').disabled=true;
  }
});}
document.addEventListener('visibilitychange',()=>{if(!document.hidden && !stopped){$('paired').textContent='';poll();}});
$('tableTab').onclick=()=>shell.go('home');$('libTab').onclick=()=>shell.go('library');$('settingsTab').onclick=()=>shell.go('settings');
$('gameSelect').onchange=()=>{dirty=true;shell.setGame($('gameSelect').value);draw(current);};
async function preferences(source){
  if(current.players&&['character','saveCharacter'].includes(source))return players.change('ai-1',source==='character'?{character:$('character').value}:{edit:{name:$('characterName').value,style:$('characterStyle').value}});
  stopPreview();
  const data={locale:$('locale').value,matchId:current.matchId,forNextMatch:shell.forNextMatch||shell.route==='ai-settings',defaultsOnly:shell.route==='ai-settings'};
  if(source==='voicePack')data.key=$('voicePack').value;
  if(source==='character')data.character=$('character').value;
  if(source==='saveCharacter'){data.character=$('character').value;data.edit={name:$('characterName').value,style:$('characterStyle').value};}
  if(source==='strategic')data.efforts={strategic:$('strategic').value,simple:$('strategic').value};
  ++sequence;preferenceBusy=true;
  for(const id of ['character','locale','voicePack','strategic','shuffleCharacter','saveCharacter'])$(id).disabled=true;
  try {await post('/pc/preferences',data);$('settingsNotice').textContent=t('Changes saved');}
  catch(e){$('settingsNotice').textContent=t(e.message);}
  finally{preferenceBusy=false;await update();}
}
for(const id of ['locale','voicePack','character','strategic'])$(id).onchange=()=>preferences(id);
$('saveCharacter').onclick=()=>preferences('saveCharacter');
$('shuffleCharacter').onclick=async()=>{
  if(current.players)return players.change('ai-1',{random:true});
  try{await post('/pc/character/shuffle',{matchId:current.matchId,forNextMatch:shell.forNextMatch});await update();}catch(e){$('settingsNotice').textContent=t(e.message);}
};
$('previewVoice').onclick=async()=>{
  stopPreview();
  const key=$('voicePack').value,req=new AbortController();
  previewRequest=req;$('previewVoice').disabled=true;$('previewStatus').textContent=t('Preparing voice…');
  try{
    previewContext ||= new (window.AudioContext || window.webkitAudioContext)();await previewContext.resume();
    const r=await fetch('/pc/voice/preview',{method:'POST',headers:{'content-type':'application/json','x-game-desktop':'1'},signal:req.signal,
      body:JSON.stringify({key,text:t('Move my pawn and take two points. Then it is your turn.')})});
    if(!r.ok)throw Error();
    const buffer=await previewContext.decodeAudioData(await r.arrayBuffer());if(req.signal.aborted || key!==$('voicePack').value)return;
    const node=previewContext.createBufferSource();previewNode=node;node.buffer=buffer;node.connect(previewContext.destination);
    node.onended=()=>{node.disconnect();if(previewNode===node)previewNode=null;};node.start();
    $('previewStatus').textContent=t('Computer voice')+' · '+voiceLabel(current.language.voices.find(v=>v.key===key));
  }catch{if(!req.signal.aborted)$('previewStatus').textContent=t('Voice unavailable');}
  finally{if(previewRequest===req){previewRequest=null;$('previewVoice').disabled=!current.language.installed;}}
};
async function installVoice(upgrade=false){const key=$('voicePack').value;installRequest=true;voiceInstallError=null;draw(current);
  try{await post('/pc/voice/install',{key,update:upgrade});releaseChecks.delete(key);$('updateVoice').hidden=true;$('voiceVersion').textContent='';}catch(e){voiceInstallError={key,state:'error',message:e.message};$('settingsNotice').textContent=t(e.message);}
  finally{installRequest=false;try{await update();}catch{}draw(current);}
}
$('downloadVoice').onclick=()=>installVoice();
$('updateVoice').onclick=()=>installVoice(true);
async function checkVersion(force){
  const key=$('voicePack').value,prior=releaseChecks.get(key);
  if(!key || prior?.pending)return;
  const cached=!force && prior?.until>Date.now();
  if(cached && !prior.status)return;
  if(!cached){releaseChecks.set(key,{pending:true});if(force)$('voiceVersion').textContent=t('Checking voice version…');}
  try{const status=cached?prior.status:(await post('/pc/voice/version',{key})).status;
    if(!cached)releaseChecks.set(key,{status,until:Date.now()+86400000});
    if(key!==$('voicePack').value)return;
    $('updateVoice').hidden=status!=='available';
    $('voiceVersion').textContent=t(({available:'A newer voice is available from the publisher.',current:'Voice files are up to date.',review:'New voice files need compatibility review.'})[status]);
  }catch(e){releaseChecks.set(key,{until:Date.now()+300000});if(force && key===$('voicePack').value)$('voiceVersion').textContent=t(e.message);}
}
$('checkVoice').onclick=()=>checkVersion(true);
async function beginNewMatch(){
  if(!current||working||current.busy)return false;
  if((current.revision||current.interrupted)&&!confirm(t('Leave this match? Unsaved progress and photos will be deleted. Saved matches are kept.')))return false;
  ++sequence;working=true;draw(current);
  try{await post('/pc/match/begin',{matchId:current.matchId,revision:current.revision});await cameras.reset();dirty=false;await update();return true;}
  catch(e){$('notice').textContent=e.message;return false;}
  finally{working=false;draw(current);}
}
async function abandonNewMatch(){
  if(current?.phase==='preparing')await post('/pc/match/discard-setup',{matchId:current.matchId,revision:current.revision});
  await cameras.reset();dirty=false;await update();
}
async function selectGame(path){
  const data={matchId:current.matchId,revision:current.revision,gameId:$('gameSelect').value,useStrategy:strategyUI.selected,efforts:{strategic:$('strategic').value,simple:$('strategic').value}};
  if((current.revision || current.interrupted) && current.phase!=='lobby' && path!=='/pc/configure'
    && !confirm(t('Leave this match? Unsaved progress and photos will be deleted. Saved matches are kept.')))return;
  ++sequence;working=true;draw(current);
  try{const next=await post(path,data);dirty=false;await update();
    if(path==='/pc/new-game'||path==='/pc/restart-game'){sessionStorage.setItem('tsoup-started',next.matchId);if(path==='/pc/new-game'&&window.chairMotion?.toTable)await window.chairMotion.toTable(()=>shell.complete());else shell.complete();}
    else if(path==='/pc/finish-game')shell.go('home');
    }
  catch(e){$('notice').textContent=e.message;}finally{working=false;draw(current);}
}
$('newGame').onclick=()=>{if(!working&&!preferenceBusy&&shell.canStart())return selectGame('/pc/new-game');};
$('restartGame').onclick=()=>selectGame('/pc/restart-game');$('finishGame').onclick=()=>selectGame('/pc/finish-game');
$('librarySelect').onchange=()=>selectLibrary($('librarySelect').value);
async function libraryTask(work) {
  if(editingLibrary)return;delete $('libNotice').dataset.error;$('libNotice').textContent='';++sequence;editingLibrary=true;drawLibrary(current);
  try{await work();}catch(e){const notice=$(shell.route==='add'?'createNotice':'libNotice');notice.textContent=e.message;notice.dataset.error='true';notice.scrollIntoView({block:'nearest'});}
  finally{editingLibrary=false;await update().catch(()=>{});drawLibrary(current);}
}
let bggTimer,bggSequence=0,suggestedTitle='';
$('bggLink').oninput=()=>{suggestedTitle='';};
$('gameName').oninput=()=>{
  const sequence=++bggSequence,query=$('gameName').value.trim();
  clearTimeout(bggTimer);$('bggResults').replaceChildren();
  if(suggestedTitle && suggestedTitle!==query){$('bggLink').value='';suggestedTitle='';}
  $('bggWeb').href='https://boardgamegeek.com/geeksearch.php?action=search&objecttype=boardgame&q='+encodeURIComponent(query);
  if(!current?.bggEnabled || query.length<2){
    $('bggStatus').textContent=t(current?.bggEnabled?'Titles from BoardGameGeek':'Live BGG search is not connected. You can paste a game link.');return;
  }
  $('bggStatus').textContent=t('Searching BoardGameGeek…');
  bggTimer=setTimeout(async()=>{
    try{
      const {items}=await post('/pc/bgg/search',{query});if(sequence!==bggSequence)return;
      $('bggStatus').textContent=t(items.length?'Titles from BoardGameGeek':'No matching games.');
      for(const game of items){
        const li=document.createElement('li'),button=document.createElement('button');
        button.type='button';button.textContent=game.name+(game.year?' ('+game.year+')':'')+' · #'+game.id;
        button.onclick=()=>{suggestedTitle=game.name;$('gameName').value=game.name;$('bggLink').value='https://boardgamegeek.com/boardgame/'+game.id;$('bggResults').replaceChildren();};
        li.append(button);$('bggResults').append(li);
      }
    }catch(e){if(sequence===bggSequence)$('bggStatus').textContent=t(e.message);}
  },650);
};
$('create').onclick=()=>libraryTask(async()=>{
  const name=$('gameName').value.trim();if(!name)throw Error(t("Enter a game name."));
  const ref=$('bggLink').value.trim();
  const id=ref.match(/^(?:https?:\/\/(?:www\.)?boardgamegeek\.com\/boardgame\/)?([1-9]\d{0,9})(?:\/[^\s]*)?$/i);
  if(ref && !id)throw Error(t('Invalid BGG game.'));
  const result=await post('/pc/library/create',{name,bggId:id?Number(id[1]):undefined,expansions:newExpansions.read(),playerNotes:newExpansions.notes()});await update();selectLibrary(result.id);
  newExpansions.reset();++bggSequence;clearTimeout(bggTimer);suggestedTitle='';$('gameName').value='';$('bggLink').value='';$('bggResults').replaceChildren();
  if(!result.existing){$('notes').value='';$('materials').value='';}
  $('libNotice').textContent=t(result.existing?'Game library':"Add your rulebook and images.");
  $('createNotice').textContent='';$('materialsDetails').open=true;shell.created(result.id);
});
async function saveInputs(){
  return materialDraft.save(post,libraryId);
}
$('submitRuleAnswers').onclick=async()=>{if(!current?.signedIn){$('librarySignin').click();return;}const target=libraryId;ruleAnswerError='';await libraryTask(async()=>{try{await answersUI.flush();if(answersUI.hasUnconfirmed())throw Error(t('Press OK on each edited answer before continuing.'));await saveInputs();await post('/pc/library/answers',{id:target,questionsKey:current.games.find(g=>g.id===target)?.questionsKey});await post('/pc/library/prepare',{id:target,background:true,preparation:preparationChoicesUI.value()});$('materialsDetails').open=false;$('preparationFeedback').scrollIntoView({block:'start',behavior:'instant'});}catch(e){ruleAnswerError=t(e.message);throw e;}});if(ruleAnswerError&&!$('ruleQuestions').hidden)$('ruleAnswerStatus').scrollIntoView({block:'center',behavior:'instant'});};
$('prepare').onclick=()=>{const target=libraryId;return libraryTask(async()=>{await answersUI.flush();if(answersUI.hasUnconfirmed()){ruleAnswerError=t('Press OK on each edited answer before continuing.');throw Error(ruleAnswerError);}await saveInputs();$('libNotice').textContent='';await post('/pc/library/prepare',{id:target,background:true,preparation:preparationChoicesUI.value()});$('materialsDetails').open=false;$('preparationFeedback').scrollIntoView({block:'start',behavior:'instant'});});};
$('cancelPreparation').onclick=async()=>{try{await post('/pc/library/cancel',{id:libraryId});await update();}catch(e){$('libNotice').textContent=t(e.message);}};
$('aiAccountsShortcut').onclick=async()=>{if(current?.signedIn){try{await post('/pc/signout',{provider:current.aiProvider||'chatgpt'});await update();}catch(e){$('notice').textContent=t(e.message);}return;}shell.route==='game'?$('librarySignin').click():shell.go('account');};
$('wizardSignin').onclick=()=>shell.go('account');
$('librarySignin').onclick=()=>libraryTask(async()=>{await answersUI.flush();shell.librarySignIn(libraryId);});
$('wifi').onclick=async()=>{try{await post('/pc/wifi');await update();}catch(e){$('network').textContent=e.message;}};
$('setupMic').onclick=async()=>{
  $('setupMic').disabled=true;
  try{await post('/pc/microphone');$('micSetupStatus').textContent='';await update();}
  catch(e){$('micSetupStatus').textContent=t(e.message);}
  finally{$('setupMic').disabled=false;}
};
update().then(()=>{if(savedSelection)void openSaved(savedSelection,false);}).catch(()=>{});const timer=setInterval(poll,2500);
// Notify the native splash only after the actual opening artwork can be painted.
const startupId=new URL(location.href).searchParams.get('startup');
if(startupId){
  const url=new URL(location.href);url.searchParams.delete('startup');history.replaceState(null,'',url);
  const ready=async()=>{
    const until=performance.now()+30000;
    while(!document.querySelector('#stage').classList.contains('ready')&&!document.body.classList.contains('art-failed')){
      if(performance.now()>until)return;await new Promise(r=>setTimeout(r,80));
    }
    // Background/occluded tabs may suspend rAF indefinitely. Decoded artwork is
    // ready even then; allow painting a short opportunity, never a launch lock.
    await Promise.race([document.fonts.ready,new Promise(r=>setTimeout(r,2000))]);
    await Promise.race([new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))),new Promise(r=>setTimeout(r,250))]);
    await post('/pc/startup/ready',{id:startupId});
    // The native window has to disappear before the browser artwork is revealed.
    const handoffUntil=performance.now()+6000;
    while(performance.now()<handoffUntil){if((await post('/pc/startup/handoff',{id:startupId})).released)break;await new Promise(r=>setTimeout(r,40));}
    document.body.classList.remove('startup-pending');
  };
  void ready().catch(()=>{}).finally(()=>document.body.classList.remove('startup-pending'));
}

window.addEventListener('beforeunload',e=>{if(!lifetime.suspended&&(current?.activeMatch||current?.busy||working||editingLibrary||transferUI.busy||strategyUI.busy||current?.games?.some(g=>g.progress||g.strategy?.progress?.status==='running')||materialDraft.changed()||answersUI.hasUnconfirmed())){e.preventDefault();e.returnValue='';}});
