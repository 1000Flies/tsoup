import {matchAccountHint} from '/tsoup/match-account-hint.js';
import {cameraLabel} from '/tsoup/camera-label.js';
import {defaultPhotoRecipient,manualPhoto,privatePhoto} from '/tsoup/photo-recipient.js';
import {t,useLocale,currentLocale} from '/i18n/client.mjs';
import { handsetAudio } from './phone-audio.mjs';
import { controllerDictation } from './remote-dictation.mjs';
import {replyPlayer} from '/tsoup/reply-player.js';
import {phoneReplyFollower} from '/tsoup/phone-reply-follow.js';
import {phoneCameraPreview} from './camera-preview.mjs';
import {controllerHelp} from '/tsoup/context-help.js';
import {rulesConversation} from '/tsoup/rules-chat.js';
import {splitMoveActions} from '/tsoup/split-move-actions.js';
const $ = id => document.getElementById(id);
const secret = location.hash.slice(1) || sessionStorage.getItem('phone-pair');
if (location.hash) { sessionStorage.setItem('phone-pair', secret); history.replaceState(null, '', location.pathname+location.search); }
const uuid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2,'0')).join('');
const messages = {
  RESUME_SETUP: "Complete the connection steps on the computer, then press Continue match.",
  SIGN_IN: "Connect your AI account on the computer. Your photos are still in the list.",
  EFFORT_UNAVAILABLE: "Check the available reasoning levels on the computer.",
  STALE: "The match has advanced. Read the latest reply before sending again.",
  PHASE: "This action is unavailable now.", BUSY: "Your opponent is considering the previous move.",
  INTERRUPTED: "The AI reply did not complete. Your message is saved; retry to continue.", DECISION_UNCONFIRMED: "The AI reply did not complete. Your message is saved; retry to continue.",
  ORDER_REQUIRED: "Choose the playing order before starting.",
  PAIR_REQUIRED: "Scan the new code on the computer.", EMPTY_EVENT: "Add a photo or a short description.",
  BAD_PHOTO_TARGET:"Choose who receives the queued photos.",
  PHOTO_MISSING: "Please add the photos again.", STALE_PHOTO:"The match has changed. Remove the old camera photos and take new ones.", LIMIT: "This session has reached its photo limit."
};
const phaseNames = { setup:"Setup", human:"Your turn", execute:"Carry out the AI move and continue with yours", input:"Information needed from the table", reaction:"Your choice", handover:"Carry out this move, then continue to the next opponent", finished:"Final result" };
let live = false, state, editing = 0, sending = false, waiting = null, recovering = false;
let activeSend=null,polling=false;
let cancelling=false,queuedAction=null;
const replyAvailable=()=>!!state?.discussionPreview;
const inputBlocked=()=>!!queuedAction||capturing||!!state?.resumePending||((sending||!!waiting)&&!replyAvailable());
const queuedMessage='Move queued. It will be sent when the current reply is complete, without waiting for audio.';
function drainQueuedAction(){
  if(!queuedAction||sending||waiting||state?.busy||capturing)return;
  const action=queuedAction;queuedAction=null;
  if(state?.matchId!==action.session||state?.lastEventId!==action.afterEvent||!state?.allowed?.includes(action.kind)){
    $('receipt').textContent=t('The match changed. Your draft is kept; choose an available action.');draw();return;
  }
  $('note').value=action.text;$('photoRecipient').value=action.recipient;
  void submit(action.kind,false,action.withCamera);
}
const cancelMove=document.createElement('button');cancelMove.id='cancelMove';cancelMove.type='button';cancelMove.hidden=true;$('phoneApp').append(cancelMove);
const pendingSend=document.createElement('aside');pendingSend.id='pendingSend';const sentSummary=document.createElement('p');sentSummary.id='sentSummary';pendingSend.append(sentSummary,cancelMove);$('phoneApp').append(pendingSend);
const lifecycle=document.createElement('div');lifecycle.className='match-lifecycle';$('phoneInput').prepend(lifecycle);
const matchFooter=document.createElement('div');matchFooter.id='matchFooter';matchFooter.append($('endMatch'));$('phoneInput').append(matchFooter);
const tableSetup=document.createElement('section');tableSetup.id='tableSetupControls';tableSetup.hidden=true;
const setupCaption=document.createElement('p'),orderLabel=document.createElement('label'),playOrder=document.createElement('select'),startPlay=document.createElement('button');
playOrder.id='playOrder';startPlay.id='startPlaying';startPlay.type='button';startPlay.className='primary';orderLabel.append(playOrder);tableSetup.append(setupCaption,orderLabel,startPlay);$('turnActions').before(tableSetup);
const orderTitle=document.createElement('span'),setupNotice=document.createElement('p');orderLabel.prepend(orderTitle);setupNotice.id='setupStartNotice';setupNotice.setAttribute('role','status');setupNotice.hidden=true;startPlay.before(setupNotice);
playOrder.setAttribute('aria-describedby','setupStartNotice');
let setupNoticeKey='';
function showSetupNotice(key,{focusOrder=false,error=false}={}){setupNoticeKey=key;setupNotice.textContent=t(key);setupNotice.hidden=!key;setupNotice.classList.toggle('is-error',error||focusOrder);if(focusOrder){playOrder.setAttribute('aria-invalid','true');playOrder.focus();playOrder.scrollIntoView({block:'nearest'});}else if(key)setupNotice.scrollIntoView({block:'nearest'});}
playOrder.onchange=()=>{playOrder.dataset.dirty='1';playOrder.removeAttribute('aria-invalid');showSetupNotice('');};
const permutations=ids=>ids.length===1?[ids]:ids.flatMap((id,i)=>permutations(ids.filter((_,n)=>n!==i)).map(tail=>[id,...tail]));
const nextOpponent=document.createElement('button');nextOpponent.type='button';nextOpponent.dataset.kind='next';nextOpponent.className='primary';nextOpponent.hidden=true;$('turnActions').prepend(nextOpponent);
const audienceLabel=document.createElement('label');audienceLabel.id='chatAudienceLabel';audienceLabel.hidden=true;
const audienceTitle=document.createElement('span'),chatAudience=document.createElement('select');chatAudience.id='chatAudience';audienceLabel.append(audienceTitle,chatAudience);$('note').before(audienceLabel);
const speakerLabel=document.createElement('p');speakerLabel.id='replySpeaker';speakerLabel.className='reply-speaker';speakerLabel.hidden=true;$('cardRack').before(speakerLabel);
const playerName=id=>{const p=state?.players?.opponents?.find(p=>p.id===id),label=id?.replace('ai-','AI ');return label+(p?.name&&p.name!==label?' · '+p.name:'');};
let photoStamp='';
const controllerId=uuid();let presenceSequence=0;
let chatMode=false;
let capturing=false,cameraIssue=false,photoNotice='';
const maxExtraPhotos=8;
function chooseMode(chat){
  chatMode=chat;
  if(chat){
    for(let i=queue.length-1;i>=0;i--)if(!manualPhoto(queue[i]))queue.splice(i,1);
    if(cameraIssue||!waiting)$('receipt').textContent='';cameraIssue=false;
  }
  draw();
}
$('playMode').parentElement.remove();
let chain = Promise.resolve(), playAnswer;
const followReply=phoneReplyFollower();
const player=replyPlayer({audio:(...args)=>playAnswer?.(...args),stopAudio:()=>playAnswer?.stop(),onChange:draw,onPresent:followReply});
lifecycle.append($('humanMarker'));
const queue = [];
// Keep text controls together. Optional photos follow the conversation hints.
$('dictate').after($('clearText'));
const photosFor=kind=>kind==='chat'?queue.filter(manualPhoto):queue;
const dictation=controllerDictation({button:$('dictate'),note:$('note'),status:$('dictationStatus'),onChange:draw,quiet:()=>playAnswer?.stop(),post});
// Keep the source selector outside the two adjacent action buttons.
const microphoneChoice=document.querySelector('.dictation-source');if(microphoneChoice)$('phoneSettings').append(microphoneChoice);
const captureExtras=document.createElement('div');captureExtras.className='capture-extras';captureExtras.append($('quickPhoto'),$('clearPhotos'));
const photoTools=document.createElement('div');photoTools.id='photoTools';
$('autoCameraStatus').after(photoTools);
photoTools.append(captureExtras,$('photoChoices'),$('quickPhotoStatus'),$('photoQueueStatus'),$('photos'));
const cameraPreview=phoneCameraPreview({post,refresh:()=>refresh(false)});
const updateHelp=controllerHelp();
const rulesDialog=rulesConversation({mount:matchFooter,mode:'match',request:data=>post('/game/rules',{headers:{'content-type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(200000)})});
matchFooter.prepend($('askRules'));
const moveActions=splitMoveActions({send:(kind,mode=true)=>sendAction(kind,mode)});
$('note').addEventListener('input',()=>draw());
$('clearText').onclick=()=>{dictation.cancel();$('note').value='';$('dictationStatus').textContent='';draw();};
async function post(path, options = {}) {
  const reply = await fetch(path, {signal:AbortSignal.timeout(15000), ...options, method:'POST', headers: { 'x-phone-pair': secret || '', ...options.headers } });
  const result = await reply.json();
  if (!reply.ok) throw new Error(result.error || 'NETWORK');
  return result;
}
function draw() {
  const blocked=inputBlocked(),busyWithoutReply=state?.busy&&!replyAvailable();
  rulesDialog.update({id:state?.matchId,title:state?.title,enabled:!!state&&!['lobby','preparing'].includes(state.phase),signedIn:!!state?.signedIn,opponents:state?.players?.opponents||[]});
  cancelMove.hidden=!!state?.discussionPreview||!(sending||waiting||state?.cancellable);cancelMove.disabled=cancelling;
  cancelMove.textContent=t(cancelling?'Cancelling…':'Cancel and correct');
  pendingSend.hidden=cancelMove.hidden;sentSummary.hidden=!waiting;sentSummary.textContent=waiting?t('Submitted:')+' '+(waiting.text?.trim()?t('Text')+' · ':'')+(waiting.photos?.length||0)+' '+t(waiting.photos?.length===1?'photo':'photos'):'';
  const preparing=!!state?.tableSetup?.active,multi=state?.players?.count>1;
  const privateObservation=!chatMode&&state?.phase==='input'&&state?.turnFlow?.owner==='ai';
  audienceLabel.hidden=true;audienceTitle.textContent=t(chatMode?'Conversation':'Message visible to');
  const choices=[['public',t(chatMode?'Public chat':'Everyone')],...(state?.players?.opponents||[]).filter(p=>chatMode||p.id===state?.tableFlow?.actor).map(p=>[p.id,t(chatMode?'Private chat':'Only')+' · '+playerName(p.id)])];
  const signature=JSON.stringify(choices);if(chatAudience.dataset.options!==signature){const value=chatAudience.value;chatAudience.replaceChildren(...choices.map(([id,label])=>new Option(label,id)));chatAudience.value=choices.some(([id])=>id===value)?value:'public';chatAudience.dataset.options=signature;}
  const audienceContext=[state?.matchId,chatMode,privateObservation,state?.tableFlow?.actor].join(':');if(chatAudience.dataset.context!==audienceContext){chatAudience.dataset.context=audienceContext;chatAudience.value=privateObservation?state.tableFlow.actor:'public';}
  chatAudience.disabled=blocked;
  
  nextOpponent.textContent=t('Done — next opponent')+(state?.tableFlow?.nextActor?' · '+playerName(state.tableFlow.nextActor):'');
  const recipients=[...new Map((state?.players?.opponents||[{id:'ai-1'}]).map(p=>[p.id,p])).values()];
  const recipientOptions=JSON.stringify([recipients,currentLocale()]);
  if($('photoRecipient').dataset.options!==recipientOptions){const previous=$('photoRecipient').value;$('photoRecipient').replaceChildren(new Option(t('Public table'),'public'),...recipients.map(p=>new Option(playerName(p.id),p.id)));$('photoRecipient').value=recipients.some(p=>p.id===previous)?previous:'public';$('photoRecipient').dataset.options=recipientOptions;}
  // Switching between play and chat must not turn a selected private recipient
  // into a public recipient, even before the first photo has been captured.
  // A later public reply must also leave a new private text/dictation draft alone.
  const targetContext=[state?.matchId,state?.revision].join(':');
  if($('photoRecipient').dataset.context!==targetContext&&!queue.length&&!capturing&&!editing&&!$('note').value.trim()&&!dictation.busy){
    $('photoRecipient').dataset.context=targetContext;
    $('photoRecipient').value=chatMode&&chatAudience.value!=='public'?chatAudience.value:defaultPhotoRecipient(state);
  }
  $('photoRecipientLabel').hidden=false;$('photoRecipient').disabled=blocked;
  const tableCameras=(state?.cameras?.cameras||[]).filter(c=>c.role==='table'),privateCameras=(state?.cameras?.cameras||[]).filter(c=>c.role==='ai_cards'),cameraKey=JSON.stringify([tableCameras,privateCameras,recipients,currentLocale()]);
  if($('extraPhotoSource').dataset.options!==cameraKey){const value=$('extraPhotoSource').value;$('extraPhotoSource').replaceChildren(...tableCameras.map(c=>new Option(cameraLabel(c,playerName),c.id)),new Option(t('Controller camera'),''),new Option(t('Album'),'album'),...privateCameras.map(c=>new Option(cameraLabel(c,playerName),c.id)));if([...tableCameras,...privateCameras].some(c=>c.id===value))$('extraPhotoSource').value=value;$('extraPhotoSource').dataset.options=cameraKey;}
  const sourceContext=[state?.matchId,state?.revision,$('photoRecipient').value].join(':');
  if($('extraPhotoSource').dataset.context!==sourceContext&&!capturing){$('extraPhotoSource').dataset.context=sourceContext;const camera=$('photoRecipient').value==='public'?tableCameras[0]:privateCameras.find(c=>c.owner===$('photoRecipient').value);if(camera)$('extraPhotoSource').value=camera.id;}
  $('extraPhotoSourceLabel').hidden=false;$('extraPhotoSource').disabled=blocked;
  $('quickPhoto').disabled=blocked||editing>0||queue.length>=maxExtraPhotos||!live||!!(state?.busy&&$('extraPhotoSource').value&&$('extraPhotoSource').value!=='album');
  $('receipt').classList.toggle('capture-error',cameraIssue);$('receipt').setAttribute('role',cameraIssue?'alert':'status');
  $('quickPhotoLabel').textContent=t(capturing?'Taking photo…':'Capture');
  $('quickPhoto').setAttribute('aria-label',t('Extra photo'));$('quickPhoto').title=t('Extra photo');
  $('quickPhotoCount').textContent=String(queue.length);
  $('quickPhotoStatus').textContent=capturing?t('Taking photo…'):photoNotice||t('Photos stay queued until you send.');
  $('quickPhotoStatus').hidden=queue.length>0&&!capturing&&!photoNotice;
  $('quickPhotoStatus').dataset.error=String(!!photoNotice);
  $('photoQueueStatus').hidden=!queue.length&&!editing;
  $('clearPhotos').disabled=blocked||editing>0;
  $('clearPhotos').hidden=!queue.length;
  $('clearPhotos').title=t('Delete all queued photos');$('clearPhotos').setAttribute('aria-label',t('Delete all queued photos'));
  $('handStatus').textContent=(state?.privateHands||[]).map(h=>playerName(h.actor)+' · '+h.count+' '+t('registered cards')+(h.unresolved?' · '+h.unresolved+' '+t('photos need clarification'):'' )).join(' / ');
  $('handStatus').textContent+=(state?.memoryStatus||[]).filter(m=>m.recorded||m.unresolved).map(m=>' · '+playerName(m.actor)+': '+m.recorded+' '+t('recorded components')+(m.unresolved?' / '+m.unresolved+' '+t('photos not fully recorded'):'')).join('');
  $('handStatus').hidden=!$('handStatus').textContent.trim();
  $('handStatus').dataset.warning=String(state?.privateHands?.some(h=>h.unresolved)||state?.memoryStatus?.some(m=>m.unresolved)||false);
  const shownPhotos=photosFor(chatMode?'chat':'play');
  const nextStamp=JSON.stringify([shownPhotos.map(p=>[p.id,p.receipt?.source,p.audience,p.url]),sending,capturing,!!waiting,state?.players,currentLocale()]);
  if(photoStamp!==nextStamp){photoStamp=nextStamp;$('photos').replaceChildren();
  shownPhotos.forEach((photo, index) => {
    const figure = document.createElement('figure'), image = new Image(), caption = document.createElement('figcaption');
    if(photo.url){image.src = photo.url; image.alt = t("Photo ") + (index + 1);figure.append(image);}
    const source=photo.receipt?.source;
    if(source?.source==='camera'){
      const label=document.createElement('span');label.className='camera-photo-label';label.textContent=[t('Extra photo'),cameraLabel(source,playerName),t(source.role==='ai_cards'?'Private AI cards':'Table'),source.role==='ai_cards'&&multi?playerName(source.owner||'ai-1'):''].filter(Boolean).join(' · ');figure.append(label);
    }
    caption.textContent=t('Photo ')+String(index+1);figure.append(caption);$('photos').append(figure);
  });}
  $('count').textContent = editing ? t("Preparing images…") : shownPhotos.length ? t("Photos ready ") + shownPhotos.length : '';
  const frozen = blocked;
  const draftFrozen=!!queuedAction||capturing||!!state?.resumePending||(frozen&&!waiting?.draftCleared);

  const assigned=state?.cameras?.configuredCameras||state?.cameras?.cameras||[];
  const bothRoles=assigned.some(s=>s.role==='table')&&assigned.some(s=>s.role==='ai_cards'&&(!state.cameras.moveRecipient||s.owner===state.cameras.moveRecipient));
  $('autoCameraStatus').hidden=!chatMode&&(!state?.cameras?.count||(!queue.length&&state.cameras.ready&&!preparing));
  const missingCameras=state?.cameras?.missingCameras||[];
  $('autoCameraStatus').textContent=missingCameras.length?t('Disconnected cameras:')+' '+missingCameras.map(c=>cameraLabel(c,playerName)).join(', ')+'. '+t('You can continue without these photos.'):chatMode?t('Chat sends only the photos you add.'):state?.cameras?.count ? !state.cameras.ready?t('Cameras need activation on the computer'):preparing?t('Fresh camera photos added on setup or move:')+' '+state.cameras.count:state.cameras.tableOnly?t(bothRoles?'No photo and Board only exclude queued photos.':'Move buttons leave queued photos out. Use Chat to send them.'):t('Choose With photo to take new camera photos. Already added photos go with either option.'):'';
  $('photoLimit').textContent=t('Up to eight photos per message.');
  $('endMatch').hidden=!state || ['lobby','preparing'].includes(state.phase);
  $('endMatch').textContent=t(preparing?'Cancel match':'End match');
  tableSetup.hidden=!preparing;
  setupCaption.textContent=t('Follow the game’s playing order. If the rules leave it to the players, agree it here.');
  orderTitle.textContent=t('Playing order — next player first');setupNotice.textContent=t(setupNoticeKey);setupNotice.hidden=!setupNoticeKey;
  startPlay.textContent=t($('note').value.trim()||queue.length?'Send setup before starting':'Start playing');startPlay.disabled=frozen||dictation.busy||editing>0||!state?.signedIn||state?.busy;
  playOrder.disabled=frozen||state?.busy;playOrder.setAttribute('aria-label',t('Playing order'));
  const ids=['human',...(state?.players?.opponents||[{id:'ai-1'}]).map(p=>p.id)],orders=permutations(ids),orderKey=JSON.stringify([state?.matchId,state?.players,currentLocale()]);
  if(playOrder.dataset.match!==state?.matchId){playOrder.dataset.dirty='';playOrder.dataset.match=state?.matchId||'';showSetupNotice('');playOrder.removeAttribute('aria-invalid');}
  if(playOrder.dataset.options!==orderKey){const previous=playOrder.value;playOrder.replaceChildren(new Option(t('Playing order — tell us or choose here'),'') ,...orders.map(o=>new Option(o.map(id=>id==='human'?t('You'):playerName(id)).join(' → '),o.join(','))));playOrder.value=previous;playOrder.dataset.options=orderKey;}
  if(!playOrder.dataset.dirty)playOrder.value=state?.tableSetup?.order?.join(',')||'';
  orderLabel.hidden=!!state?.tableSetup?.order;
  startPlay.classList.toggle('ready-to-start',preparing&&!!state?.tableSetup?.order&&!state?.busy&&!frozen);
  if(preparing&&state?.tableSetup?.order&&!setupNoticeKey){setupNotice.textContent=t('If the table is ready, press Start playing.');setupNotice.hidden=false;}
  if(preparing&&startPlay.disabled&&!setupNoticeKey){
    const reason=matchAccountHint(state)|| (state?.resumePending?messages.RESUME_SETUP:!state?.signedIn?messages.SIGN_IN:state?.busy||sending||waiting?messages.BUSY:dictation.busy?'Finish dictating before starting.':'Wait for the photos to finish preparing.');
    setupNotice.textContent=t(reason);setupNotice.hidden=false;
  }
  $('endMatch').disabled=frozen || state?.busy;
  dictation.render();
  $('dictate').disabled=draftFrozen || dictation.stopping || !live;
  $('note').readOnly=dictation.busy;
  $('camera').disabled = $('gallery').disabled = frozen || queue.length >= maxExtraPhotos;
  $('note').disabled = draftFrozen; $('clearText').disabled=draftFrozen; $('send').disabled = frozen || editing > 0 || !queue.length;
  $('retry').hidden = !waiting || sending; $('retry').disabled = sending || Boolean(state?.busy);
  for (const button of document.querySelectorAll('[data-kind]')) {
    const kind = button.dataset.kind;
    const labels={chat:'Chat',decline:'No reaction — continue',correct:'Correction'};
    if(labels[kind])button.textContent=t(labels[kind]);
    if(kind==='setup')button.textContent=t('Send table setup');
    if(kind==='info')button.textContent=t('Reply to')+' '+(state?.players?.opponents.find(p=>p.id===(state?.tableFlow?.actor?.startsWith('ai-')?state.tableFlow.actor:state.speakerId))?.name||t('AI opponent'));
    button.hidden = chatMode ? kind!=='chat' : preparing ? kind!=='setup' : kind==='chat' || !state?.allowed.includes(kind);
    if(!preparing&&!chatMode && (state?.turnFlow?.owner==='ai'||state?.phase==='reaction')){
      if(['declare','finish'].includes(kind)||kind==='info'&&state?.allowed.includes('continue'))button.hidden=true;
    }
    button.disabled = frozen || dictation.busy || editing > 0 || !state?.signedIn || busyWithoutReply || !state.allowed.includes(kind) || (!player.atEnd&&kind!=='chat');
    if(kind==='chat'){button.hidden=false;button.title=t('Send queued photos and text to the selected recipient without ending your turn.');}
  }
  $('extraActions').hidden=preparing||chatMode || !state?.allowed.includes('correct');
  moveActions.update(state,{queued:queue.length>0,privateBatch:multi&&queue.some(privatePhoto)});
  updateTurnNotice();
  if(queuedAction)$('receipt').textContent=t(queuedMessage);
  requestAnimationFrame(showSelectedSources);
}
let lastTurnMatch='',turnNotified=false,lastTurnReply='';
function updateTurnNotice(){
  if(!state)return;
  if(lastTurnMatch!==state.matchId){lastTurnMatch=state.matchId;turnNotified=false;lastTurnReply='';}
  if(state.lastEventId!==lastTurnReply){lastTurnReply=state.lastEventId;if(['finish','next','continue','start'].includes(state.reply?.kind))turnNotified=false;}
  const owned=!state.tableSetup?.active&&!['lobby','preparing','finished','reaction','input'].includes(state.phase)&&(state.tableFlow?.actor==='human'||!state.tableFlow&&state.turnFlow?.owner==='human');
  if(!owned)turnNotified=false;
  const ready=owned&&!state.resumePending&&!state.busy&&player.atEnd&&state.allowed?.includes('finish');
  player.yourTurn(ready);
  if(ready&&!turnNotified){turnNotified=true;playAnswer?.turn();}
}
// Native selects cannot wrap. Show the complete selected value only when it clips.
function showSelectedSources(){
 for(const id of ['dictationSource','extraPhotoSource','photoRecipient','playOrder']){
  const select=$(id);if(!select)continue;
  let full=$(id+'Description');if(!full){full=document.createElement('small');full.id=id+'Description';full.className='selected-source';select.after(full);select.setAttribute('aria-describedby',full.id);}
  const text=select.selectedOptions[0]?.textContent||'',style=getComputedStyle(select);
  const canvas=showSelectedSources.canvas??=document.createElement('canvas'),ctx=canvas.getContext('2d');ctx.font=style.font;
  const clipped=select.clientWidth>0&&ctx.measureText(text).width>select.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)-24;
  if(full.textContent!==text)full.textContent=text;full.hidden=!clipped;
 }
}
document.addEventListener('change',e=>{if(e.target.matches('#dictationSource,#extraPhotoSource,#photoRecipient,#playOrder'))requestAnimationFrame(showSelectedSources);});
window.addEventListener('resize',()=>requestAnimationFrame(showSelectedSources));
async function showState(next,announce=true,reconcile=true) {
  if(waiting&&!waiting.draftCleared&&next.discussionPreview?.eventId===waiting.id){
    // The submitted draft is already visible in the first public reply. Preserve
    // all new typing when the remaining reply commits, rather than resetting it.
    $('note').value='';
    for(let i=queue.length-1;i>=0;i--)if(waiting.photos.includes(queue[i].id)){if(queue[i].url)URL.revokeObjectURL(queue[i].url);queue.splice(i,1);}
    remember({...waiting,draftCleared:true});
  }
  const changedLanguage=currentLocale()!==(next.language?.locale || 'en-US');
  await useLocale(next.language?.locale || 'en-US');
  updateHelp();
  if(changedLanguage && !waiting && !sending)$('receipt').textContent='';
  if (state?.matchId === next.matchId && next.revision < state.revision) return;
  if (state && state.matchId !== next.matchId) {activeSend?.abort();activeSend=null;sending=false;reset();chooseMode(false);}
  // A lost/held HTTP response must not freeze the handset after the saved
  // answer arrives through polling. Only the exact event ID acknowledges it.
  if(reconcile&&!cancelling&&waiting?.session===next.matchId&&waiting.id===next.cancelledEventId){
    restoreCancelledDraft();activeSend?.abort();activeSend=null;sending=false;recovering=false;remember(null);
    $('receipt').textContent=t('Cancelled. Edit your message and send it again.');
  }
  if(reconcile&&!cancelling&&waiting?.session===next.matchId&&waiting.id===next.lastEventId){
    activeSend?.abort();activeSend=null;sending=false;recovering=false;completeSubmission();
    $('receipt').textContent=t(next?.reply?.quiet?(next.moveIssues?.length?'Move recorded. Check the highlighted issues.':'Move recorded. Continue your turn.'):'Move and reply saved.');
  }
  const fresh=state?.matchId===next.matchId && next.revision>state.revision;
  const humanTurn=s=>s&&!s.resumePending&&!s.tableSetup?.active&&!s.busy&&(s.tableFlow?.actor==='human'||!s.tableFlow&&s.turnFlow?.owner==='human');
  const arrivingHuman=humanTurn(next)&&!humanTurn(state);
  const thinkingStarted=next.busy&&!state?.busy;
  state = next;
  setTimeout(drainQueuedAction,0);
  cameraPreview.update(next);
  dictation.update(next.desktopDictation,next.matchId);
  if(!next.cameras?.count&&cameraIssue&&!sending&&!capturing&&!waiting){$('receipt').textContent='';cameraIssue=false;}
  $('title').textContent=next.title || t("Match");
  $('stage').textContent = t(next.tableSetup?.active?'Table preparation':phaseNames[next.phase]) + ' · ' + next.revision + t(" moves");
  $('matchTokenUsage').textContent=t('Match tokens')+' · '+(Number.isFinite(next.tokenUsage?.total)?next.tokenUsage.total.toLocaleString()+(next.tokenUsage.unmeasured?t(' Partial total'):''):t('No token usage recorded.'));
  $('matchTokenUsage').hidden=!next.revision;
  $('answer').textContent = next.last || (next.reply?.quiet?'':next.players?.count>1?t('Photograph the setup and declare all players in turn order, starting with the first player.')+'\n'+next.players.opponents.map(p=>playerName(p.id)).join(' / '):next.gameId==='santiago' ? t("Set up Santiago de Cuba for two players with visible resources. Show the board, dice and supplies. Say who starts.") : t("Photograph the setup and say who is playing and who starts."));
  $('proposal').hidden = !next.pendingMove || (!!next.reply?.version && next.pendingMove.revision===next.revision) || (next.pendingMove.revision === next.revision && next.pendingMove.text === next.last);
  $('proposal').textContent = $('proposal').hidden ? '' : t("Pending AI move ") + next.pendingMove.text;
  const action=!next.reply?.version && next.pendingMove?.revision===next.revision && next.pendingMove.text!==next.last ? next.pendingMove.text : '';
  player.update(next,{announce:fresh && announce && !dictation.busy,follow:fresh&&!dictation.busy,legacyText:[next.last,action].filter(Boolean).join(' ')});
  $('status').textContent = !next.signedIn ? t(next.aiProvider==='claude'?"Phone connected. Sign in with Claude on the computer.":"Phone connected. Sign in with ChatGPT on the computer.") :
    (next.busy||sending||waiting) ? t(next.requestProgress?.phase==='repairing'?'The reply could not be accepted. The AI is correcting it once…':next.requestProgress?.phase==='writing'?'Preparing the reply…':"Your opponent is thinking…") : t("Connected to the computer.");
  if(next.interrupted&&!next.busy)$('status').textContent=t(messages.INTERRUPTED);
  if(next.resumePending)$('status').textContent=t(messages.RESUME_SETUP);
  if(matchAccountHint(next))$('status').textContent=t(matchAccountHint(next));
  $('status').dataset.connection=next.resumePending||next.interrupted||next.busy||waiting||sending?'waiting':next.signedIn?'connected':'disconnected';
  $('status').classList.toggle('thinking-active',!!next.busy);
  const thinkingActor=next.requestProgress?.actor||next.tableFlow?.nextActor||next.tableFlow?.actor||next.speakerId||'ai-1';
  const thinkingColor=next.playerColors?.[thinkingActor];
  $('status').style.setProperty('--thinking-color',/^#[a-f0-9]{6}$/i.test(thinkingColor||'')?thinkingColor:'#326b4d');
  if(thinkingStarted)followReply($('status'));
  if(next.busy&&next.requestProgress){const seconds=Math.floor(next.requestProgress.elapsedMs/1000);$('status').textContent+=' · '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');}
  if (next.interrupted && !waiting && !sending) $('receipt').textContent = t(next.providerIssue||"A move was not confirmed. Check the match and submit it again.");
  const lobby=['lobby','preparing'].includes(next.phase)||next.resumePending;
  $('controls').hidden=lobby;$('sound').hidden=lobby;
  if(lobby&&!next.resumePending){
    $('title').textContent=t('New match');$('stage').textContent=t(next.phase==='preparing'?'Preparing a new match on the computer…':'Start a new match on the computer.');
    $('answer').textContent='';$('receipt').textContent='';
  }
  draw();
  if(arrivingHuman)requestAnimationFrame(()=>{$('phoneInput').scrollTo({top:0,behavior:'smooth'});if(!matchMedia('(orientation: landscape) and (max-height: 700px)').matches)$('humanMarker').scrollIntoView({block:'start',behavior:'smooth'});});
}
async function convert(file) {
  const src = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = src; await img.decode();
    const edge = 4096;
    {
      const scale = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth*scale)); c.height = Math.max(1, Math.round(img.naturalHeight*scale));
      c.getContext('2d').drawImage(img,0,0,c.width,c.height);
      const jpeg = await new Promise(done => c.toBlob(done,'image/jpeg',0.8));
      if (jpeg && jpeg.size <= 4*1024*1024) return { id: uuid(), jpeg, url: URL.createObjectURL(jpeg) };
    }
    throw new Error('IMAGE');
  } finally { URL.revokeObjectURL(src); }
}
// Reply to the specific question without consuming the composer's draft or queue.
async function sendRequestedPhoto({session,eventId,role,actor,cameraId,file}){
 if(dictation.busy)await dictation.finish();
 const valid=()=>state?.matchId===session&&state.lastEventId===eventId&&state.reply?.photoRequest===role&&
   state.speakerId===actor&&state.phase==='input'&&state.turnFlow?.owner==='ai'&&state.allowed?.includes('info')&&
   !state.busy&&!state.resumePending&&!state.interrupted&&!waiting&&!sending&&!queuedAction&&!editing&&!dictation.busy;
 if(!valid()||capturing||!player.atEnd)return false;
 const revision=state.revision,audience=role==='hand'?actor:'public';
 capturing=true;draw();
 try{
  let id;
  if(cameraId){
   const result=await capture('extra',session,revision,{cameraId,audience,requestEvent:eventId});
   const source=result.photos?.[0]?.receipt?.source;
   if(result.photos?.length!==1||source?.cameraId!==cameraId||
      (role==='hand'?source.role!=='ai_cards'||source.owner!==actor:source.role!=='table'))return false;
   id=result.photos[0].id;
  }else if(file){
   const image=await convert(file);URL.revokeObjectURL(image.url);
   if(!valid())return false;
   id=image.id;
   await post('/photo',{headers:{'content-type':'image/jpeg','x-upload-id':id,'x-photo-audience':audience},body:image.jpeg});
  }else return false;
  if(!valid()||state.revision!==revision)return false;
  remember({id:uuid(),kind:'info',session,revision,text:'',photos:[id],photoTargets:[],audience,draftCleared:true,requestedPhoto:true});
 }finally{capturing=false;draw();}
 await submit('info',false,false);
 return state?.lastEventId!==eventId;
}
function choose(event) {
  const session=state?.matchId,audience=$('photoRecipient').value;
  const files = Array.from(event.target.files); event.target.value = '';
  if (!files.length) return;
  photoNotice='';editing++; draw();
  chain = chain.then(async () => {
    const errors = [];
    for (const file of files) {
      if (queue.length >= maxExtraPhotos) { errors.push(t("Up to eight extra photos per message.")); break; }
      try { const photo=await convert(file);if(live&&state?.matchId!==session){URL.revokeObjectURL(photo.url);break;}queue.push({...photo,audience}); } catch { errors.push(t("Could not open image") + file.name + '».'); }
    }
    if (errors.length) photoNotice=$('receipt').textContent=errors.join(' ');
  }).finally(() => { editing--; draw(); });
}
$('camera').onchange = $('gallery').onchange = choose;
function remember(event) {
  waiting = event;
  if (event) sessionStorage.setItem('board-pending', JSON.stringify(event));
  else sessionStorage.removeItem('board-pending');
}
async function pollController(path,visible=document.visibilityState==='visible',keepalive=false) {
  return post(path,{keepalive,headers:{'x-controller-id':controllerId,'x-controller-sequence':String(++presenceSequence),'x-controller-visible':visible?'1':'0','x-controller-microphone-ready':dictation.phoneReady?'1':'0','x-controller-microphone-status':dictation.phoneStatus}});
}
async function refresh(announce=true) { await showState(await pollController('/game/state'),announce); }
function pollVisible(announce=true) {
  if(document.visibilityState!=='visible'||polling)return;
  polling=true;
  const request=sending&&!waiting?pollController('/game/presence'):refresh(announce);
  request.catch(()=>{ $('status').textContent=t("Reconnecting to the computer…");$('status').dataset.connection='disconnected'; }).finally(()=>{polling=false;});
}
function completeSubmission(){
  if(waiting?.draftCleared){remember(null);return;}
  if(waiting&&['finish','declare'].includes(waiting.kind)){
    dictation.cancel();cameraIssue=false;photoNotice='';
    for(let i=queue.length-1;i>=0;i--)if(waiting.photos.includes(queue[i].id)){
      if(queue[i].url)URL.revokeObjectURL(queue[i].url);queue.splice(i,1);
    }
    $('note').value='';remember(null);return;
  }
  reset();
}
function restoreCancelledDraft(){
  if(waiting?.draftCleared){
    dictation.cancel();$('note').value=[waiting.text,$('note').value].filter(Boolean).join('\n');
    for(const p of activeSend?.submittedPhotos||[])if(!queue.some(x=>x.id===p.id)){if(p.jpeg)p.url=URL.createObjectURL(p.jpeg);queue.push(p);}
  }
}
cancelMove.onclick=async()=>{
  if(cancelling)return;
  const attempt=activeSend,event=waiting||attempt?.event||{id:state?.pendingEventId,session:state?.matchId,revision:state?.revision};
  if(!event.id)return;
  cancelling=true;draw();
  try{
    const next=await post('/game/cancel',{headers:{'content-type':'application/json'},body:JSON.stringify({id:event.id,session:event.session,revision:event.revision,captureId:attempt?.captureId})});
    if(next.cancelled){restoreCancelledDraft();attempt?.abort();activeSend=null;sending=false;capturing=false;recovering=false;remember(null);await showState(next,false,false);$('receipt').textContent=t('Cancelled. Edit your message and send it again.');}
    else{if(next.lastEventId===event.id){attempt?.abort();activeSend=null;sending=false;recovering=false;completeSubmission();}await showState(next,false,false);$('receipt').textContent=t('The reply already arrived. Use Correction to change the move.');}
  }catch{$('receipt').textContent=t('Cancellation not confirmed. Check the connection and try again.');await refresh(false).catch(()=>{});}
  finally{cancelling=false;draw();}
};
function reset() {
  dictation.cancel();
  cameraIssue=false;photoNotice='';
  for (const p of queue) if(p.url)URL.revokeObjectURL(p.url);
  queue.length = 0; $('note').value = ''; remember(null);
}
async function submit(kind, retry = false, withCamera = !['declare','react','finish','continue','info'].includes(kind)) {
  if (sending || capturing || editing || dictation.busy||state?.resumePending) return;
  player.stop();
  const tapped=performance.now(), timed=!waiting && !retry && !document.hidden;
  // The final batch selector is authoritative, even if it changed after capture.
  // Dedicated private-hand cameras retain their configured owner.
  const move=kind==='finish'||kind==='declare';
  const boardOnly=move&&withCamera==='table',handOnly=move&&withCamera==='hand';
  const singleRole=boardOnly?'table':handOnly?'ai_cards':null;
  if(!waiting&&singleRole&&(!state?.cameras?.count||!(boardOnly?state.cameras.tableOnly:state.cameras.handOnly))){$('receipt').textContent=t('Check the camera connection.');return;}
  const photos=(move&&(!withCamera||singleRole)?[]:photosFor(kind)).map(p=>manualPhoto(p)&&p.receipt?.source?.role!=='ai_cards'?{...p,audience:$('photoRecipient').value}:p),submittedText=$('note').value,automaticPhotos=withCamera&&withCamera!=='queued'&&kind!=='chat'&&Boolean(state?.cameras?.count);
  if(!waiting&&photos.some(p=>p.receipt?.source?.role==='ai_cards'&&$('photoRecipient').value!==(p.receipt.source.owner||'ai-1'))){$('receipt').textContent=t('Choose this camera’s owner as recipient.');$('photoRecipient').focus();return;}
  if(!waiting&&live&&photos.some(p=>manualPhoto(p)&&!p.audience)){$('receipt').textContent=t('Choose who receives the queued photos.');$('photoRecipient').focus();return;}
  if (live && !waiting && !$('note').value.trim() && !photos.length && !automaticPhotos && ['setup','prepare','declare','react','correct','chat','info'].includes(kind)) {
    $('receipt').textContent = t(messages.EMPTY_EVENT); return;
  }
  const revision = state?.revision, session = state?.matchId;
  const attempt=new AbortController();activeSend=attempt;attempt.event=waiting||{id:uuid(),session,revision};attempt.submittedPhotos=photos;
  if(document.activeElement===$('note'))$('note').blur();
  sending = true; draw();
  try {
    const numbers = [];
    for (const p of photos) {
      if (!p.receipt) p.receipt = await post('/photo',{ headers: { 'content-type':'image/jpeg','x-upload-id':p.id,'x-photo-audience':p.audience||'public' }, body: p.jpeg });
      if(activeSend!==attempt)return;
      numbers.push('#' + p.receipt.number);
    }
    if (live) {
      if (!waiting) {
        let automatic={photos:[]};
        if(automaticPhotos){
          $('receipt').textContent=t('Taking camera photos…');
          automatic=await capture('automatic',session,revision,{kind,...(boardOnly?{tableOnly:true}:handOnly?{handOnly:true}:{}),audience:state?.tableSetup?.active||['info','continue'].includes(kind)&&state?.turnFlow?.owner==='ai'?$('photoRecipient').value:'public'});
          if(activeSend!==attempt)return;
          if(move&&(!automatic.photos.length||(singleRole&&automatic.photos.some(p=>p.receipt?.source?.role!==singleRole)))){
            $('receipt').textContent=t('No photo was taken. Check the camera connection.');return;
          }
          if(automatic.skipped?.length)photoNotice=t('Disconnected cameras:')+' '+automatic.skipped.map(c=>cameraLabel(c,playerName)).join(', ')+'. '+t('You can continue without these photos.');
        }
        if(state.matchId!==session||state.revision!==revision)throw Error('STALE');
        remember({ id:attempt.event.id, kind, text:submittedText, photos:[...photos.map(p=>p.id),...automatic.photos.map(p=>p.id)], photoTargets:photos.filter(manualPhoto).map(p=>({id:p.id,audience:p.audience})), revision, session,...(state?.tableSetup?.active&&$('photoRecipient').value==='public'&&playOrder.value?{order:playOrder.value.split(',')}:{}),draftCleared:kind==='declare',audience:state?.tableSetup?.active||kind==='chat'||['info','continue'].includes(kind)&&state?.turnFlow?.owner==='ai'?$('photoRecipient').value:'public' });
        if(waiting.draftCleared){
          $('note').value='';for(const photo of photos){const i=queue.findIndex(p=>p.id===photo.id);if(i>=0)queue.splice(i,1);if(photo.url)URL.revokeObjectURL(photo.url);}
          draw();
        }
      }
      draw();$('receipt').textContent = t("Move sent. Waiting for the reply…");
      const eventId=waiting.id;
      // Keep the established Windows/Android request path. Older iOS/iPadOS
      // browsers need a fallback because AbortSignal.any is unavailable.
      const appleTouch=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
      const appleFallback=appleTouch&&typeof AbortSignal.any!=='function';
      const requestTimeout=appleFallback?setTimeout(()=>attempt.abort(new DOMException('Request timed out','TimeoutError')),660000):null;
      let next;
      try{
        next=await post('/game/event',{headers:{'content-type':'application/json'},body:JSON.stringify({ ...waiting, retry:retry || recovering }),signal:appleFallback?attempt.signal:AbortSignal.any([attempt.signal,AbortSignal.timeout(660000)])});
      }finally{clearTimeout(requestTimeout);}
      if(activeSend!==attempt)return;
      await showState(next,true,false);
      if(activeSend!==attempt)return;
      if(timed && !document.hidden) {
        requestAnimationFrame(()=>{if(!document.hidden)post('/game/displayed',{headers:{'content-type':'application/json'},
          body:JSON.stringify({eventId,session,elapsed:performance.now()-tapped})}).catch(()=>{});});
      }
    }
    completeSubmission(); $('receipt').textContent = live ? t(state?.reply?.quiet?(state.moveIssues?.length?'Move recorded. Check the highlighted issues.':'Move recorded. Continue your turn.'):'Move and reply saved.') : t("Photos received ") + numbers.join(', ') + '.';
  } catch (e) {
    if(activeSend!==attempt||cancelling)return;
    if (['PHOTO_MISSING','BAD_PHOTO_TARGET','STALE_PHOTO','EMPTY_EVENT','STALE','PHASE','BAD_EVENT','EVENT_CHANGED'].includes(e.message)) remember(null);
    $('receipt').textContent = (t(e.message==='SIGN_IN'&&state?.aiProvider==='claude'?"Sign in with Claude on the computer. Your photos are still in the list.":messages[e.message]) || t(e.name==='Error'&&e.message.includes(' ')?e.message:"Receipt not confirmed. Please try again.")) +
      (waiting ? t(" Tap retry when ready.") : '');
    if (live) await refresh().catch(()=>{});
  } finally { if(activeSend===attempt&&!cancelling){activeSend=null;sending=false;recovering=false;draw();setTimeout(drainQueuedAction,0);} }
}
async function capture(trigger,session=state.matchId,revision=state.revision,extra={}){
  cameraIssue=false;
  const timeout=Math.max(22000,Math.min(90000,(state?.cameras?.captureTimeoutMs||18000)+4000));
  const id=uuid();if(activeSend)activeSend.captureId=id;
  try{return await post('/game/cameras/capture',{headers:{'content-type':'application/json'},body:JSON.stringify({id,session,revision,trigger,...extra}),signal:AbortSignal.timeout(timeout)});}
  catch(e){cameraIssue=true;throw e;}
}
$('photoRecipient').onchange=()=>{for(const p of queue)if(manualPhoto(p)&&p.receipt?.source?.role!=='ai_cards')p.audience=$('photoRecipient').value;draw();};
$('clearPhotos').onclick=()=>{
  if(inputBlocked()||editing)return;
  for(const p of queue)if(p.url)URL.revokeObjectURL(p.url);
  queue.length=0;photoNotice='';$('receipt').textContent='';draw();
};
chatAudience.onchange=()=>draw();
$('extraPhotoSource').onchange=()=>{
 const camera=state?.cameras?.cameras.find(c=>c.id===$('extraPhotoSource').value);
 if(camera?.role==='ai_cards'){$('photoRecipient').value=camera.owner||'ai-1';$('extraPhotoSource').dataset.context=[state?.matchId,state?.revision,$('photoRecipient').value].join(':');$('photoRecipient').onchange();}
 if($('extraPhotoSource').value==='album')$('gallery').click();
};
$('quickPhoto').onclick=async()=>{
  if(inputBlocked()||editing||queue.length>=maxExtraPhotos)return;
  const cameraId=$('extraPhotoSource').value;let audience=$('photoRecipient').value||'public';
  if(cameraId==='album'){$('gallery').click();return;}
  if(!cameraId){$('camera').click();return;}
  const chosenCamera=state.cameras?.cameras.find(c=>c.id===cameraId);
  if(chosenCamera?.role==='ai_cards'){audience=chosenCamera.owner||'ai-1';$('photoRecipient').value=audience;}
  if(!audience){$('receipt').textContent=t('Choose who receives the queued photos.');$('photoRecipient').focus();return;}
  const session=state.matchId,revision=state.revision;photoNotice='';capturing=true;draw();$('receipt').textContent=t('Taking camera photos…');
  try{const result=await capture('extra',session,revision,{cameraId,audience});
    if(state.matchId!==session||state.revision!==revision)throw Error('STALE');
    if(!result.photos?.length)throw Error('No photo was taken. Check the camera connection.');
    queue.push(...result.photos.map(p=>({...p,audience})));$('receipt').textContent=t('Photo added. Show the next card or send the batch.');
  }catch(e){photoNotice=$('receipt').textContent=t(messages[e.message]||e.message);}
  finally{capturing=false;draw();}
};
$('send').onclick = () => submit('photos');
$('retry').onclick = () => submit(waiting?.kind,true);
$('endMatch').onclick=async()=>{
  if(sending || capturing || waiting || !state || ['lobby','preparing'].includes(state.phase))return;
  if(!confirm(t('Leave this match? Unsaved progress and photos will be deleted. Saved matches are kept.')))return;
  playAnswer?.stop();dictation.cancel();
  sending=true;draw();
  try{await showState(await post('/game/finish',{headers:{'content-type':'application/json'},
    body:JSON.stringify({matchId:state.matchId,revision:state.revision})}),false);}
  catch{$('receipt').textContent=t('The match could not be closed. Try again.');await refresh(false).catch(()=>{});}
  finally{sending=false;draw();}
};
startPlay.onclick=async()=>{
  if(sending||capturing||waiting||dictation.busy||state?.resumePending||!state?.tableSetup?.active)return;
  if($('note').value.trim()||queue.length){
    await submit('prepare');
    if(!waiting&&!sending&&!$('note').value.trim()&&!queue.length)showSetupNotice('Setup message sent. Review the reply and any board changes, then press Start playing.');
    return;
  }
  const order=playOrder.value?playOrder.value.split(','):state.tableSetup.order;
  if(!order){showSetupNotice('Choose the playing order before starting.',{focusOrder:true});return;}
  showSetupNotice('');playOrder.removeAttribute('aria-invalid');
  sending=true;playAnswer?.stop();draw();let next;
  try{next=await post('/game/start',{headers:{'content-type':'application/json'},body:JSON.stringify({matchId:state.matchId,revision:state.revision,id:uuid(),order})});await showState(next,false);chooseMode(false);}
  catch(e){showSetupNotice(messages[e.message]||e.message,{focusOrder:e.message==='ORDER_REQUIRED',error:true});await refresh(false).catch(()=>{});}
  finally{sending=false;draw();}
  if(next?.tableFlow?.nextActor)await submit('next');
};
function sendAction(kind,withCamera){
  if(queuedAction||capturing||editing||dictation.busy)return;
  kind=kind==='setup'&&state?.tableSetup?.active?'prepare':kind;
  if(replyAvailable()&&(sending||waiting||state?.busy)){
    if(!$('note').value.trim()&&!queue.length&&!withCamera&&['prepare','declare','react','correct','chat','info'].includes(kind)){$('receipt').textContent=t(messages.EMPTY_EVENT);return;}
    queuedAction={kind,withCamera,text:$('note').value,recipient:$('photoRecipient').value,session:state.matchId,afterEvent:state.discussionPreview.eventId};
    player.stop();draw();return;
  }
  if (state?.interrupted && !confirm(t("The previous reply was not saved. Reassess the position using this move?"))) return;
  recovering = Boolean(state?.interrupted); submit(kind==='setup'&&state?.tableSetup?.active?'prepare':kind,false,withCamera);
}
for (const button of document.querySelectorAll('[data-kind]')) button.onclick=()=>sendAction(button.dataset.kind);
try {
  const paired = await post('/connect'); live = paired.game;
  $('status').textContent = t("Connected."); $('game').hidden = !live; $('send').hidden = live;
  if(!live)$('game').before($('camera'),$('gallery'),$('photos'),$('count'));
  if (live) {
    $('sound').hidden=false;playAnswer=handsetAudio(secret);await refresh(false);
    document.addEventListener('visibilitychange',()=>{void pollController('/game/presence').catch(()=>{});pollVisible(false);});
    window.addEventListener('pagehide',()=>{void pollController('/game/presence',false,true).catch(()=>{});});
    window.addEventListener('pageshow',()=>pollVisible(false));
    document.addEventListener('tsoup-microphone-status',()=>{void pollController('/game/presence').catch(()=>{});});
    const saved = JSON.parse(sessionStorage.getItem('board-pending') || 'null');
    if (saved && saved.session === state.matchId && saved.revision === state.revision) remember(saved); else remember(null);
    setInterval(pollVisible,3000);
  }
  $('controls').disabled = false;draw();
} catch { $('status').textContent = t("Scan the current code from the computer. Allow local network access in Chrome if prompted."); }

