import {t} from '/i18n/client.mjs';
import {renderReply} from './reply.js';
import {playerMarker} from './player-marker.js';

// Presentation progress only: these controls never send a move or capture photos.
export function replyPlayer({audio,stopAudio=()=>{},onChange=()=>{},onPresent=()=>{}}={}){
 const $=id=>document.getElementById(id),answer=$('answer'),rack=$('cardRack');
 const current=document.createElement('section');current.id='currentReply';current.className='reply-current';rack.before(current);
 const speaker=$('replySpeaker')||document.createElement('p');speaker.id='replySpeaker';speaker.className='reply-speaker';
 const conversation=document.createElement('div');conversation.id='publicConversation';conversation.hidden=true;
 const returnToMove=document.createElement('button');returnToMove.id='returnToMove';returnToMove.type='button';returnToMove.hidden=true;
 const turnNotice=document.createElement('p');turnNotice.id='localTurnNotice';turnNotice.setAttribute('role','status');turnNotice.hidden=true;
 const human=document.createElement('p');human.id='humanMarker';human.className='human-marker';
 const identities=document.createElement('div');identities.className='reply-identities';
 if($('note'))($('phoneInput')||$('note').parentElement).prepend(human);else identities.append(speaker,human);
 const issues=document.createElement('section');issues.id='moveIssues';issues.className='move-issues';issues.setAttribute('aria-live','off');issues.hidden=true;
 const wide=matchMedia('(orientation: landscape) and (min-width: 560px)');
 function placeIssues(){const target=$('note')&&!wide.matches?document.querySelector('.note-heading')||$('note'):current;target.before(issues);}
 placeIssues();wide.addEventListener('change',placeIssues);let issueSignature='';
 const title=document.createElement('p');title.id='replyStepTitle';title.className='reply-step-title';title.setAttribute('role','status');
 const controls=document.createElement('div');controls.className='reply-step-controls';controls.id='replyStepControls';
 const stopSpeech=document.createElement('button');stopSpeech.id='stopSpeech';stopSpeech.type='button';stopSpeech.className='reply-stop';stopSpeech.hidden=true;
 document.addEventListener('tsoup-audio-state',e=>{stopSpeech.hidden=!audio||!e.detail.speaking;});
 stopSpeech.onclick=()=>{++chatRun;chatPlaying=false;chatStopped=true;stopAudio();draw();};
 const copy=document.createElement('div');copy.className='reply-copy';copy.append(answer,conversation,stopSpeech);current.append($('note')?speaker:identities,title,rack,copy,controls);
 copy.append(returnToMove);current.after(turnNotice);
 const button=id=>{const b=document.createElement('button');b.type='button';b.id=id;controls.append(b);return b;};
 const previous=button('previousStep');if($('again'))controls.append($('again'));
 const next=button('nextStep');next.className='primary';
 const all=document.createElement('details');all.id='wholeMove';all.className='reply-details';
 title.hidden=controls.hidden=all.hidden=true;
 const summary=document.createElement('summary'),list=document.createElement('ol');all.append(summary,list);current.after(all);
 const recent=document.createElement('details');recent.id='recentMoves';recent.className='reply-details';const recentTitle=document.createElement('summary'),recentList=document.createElement('div');recent.append(recentTitle,recentList);all.after(recent);
 if($('sound')&&$('phoneMatch'))$('phoneMatch').append($('sound'));
 let recentSignature='';
 let state,key='',index=0,steps=null,wholeSignature='',legacySpeech='',chatSignature='',chatIndex=0,chatRun=0,chatPlaying=false,chatHeard=0,chatStopped=false;
 const chat=()=>state?.reply?.chatReplies||null;
 const language=()=>state.speakerLanguages?.[chat()?.[chatIndex]?.actor]||state.language;
 const storageKey='tsoup-reply-step';
 let completed=false,speaking=false;
 document.addEventListener('tsoup-audio-state',e=>{speaking=!!e.detail.speaking;next.classList.toggle('step-ready',!next.disabled&&!next.hidden&&!speaking);});
 let latestState,lastMove=null,restored=false,moveProgress=null;
 returnToMove.onclick=()=>{if(!lastMove)return;restored=true;api.update(latestState);onChange();onPresent(current);};
 const atEnd=()=>!steps||index===steps.length-1;
 const spoken=()=>chat()?chat()[chatIndex]?.message||'':steps?steps[index].text:legacySpeech;
 function remember(){completed=completed||atEnd();try{sessionStorage.setItem(storageKey,JSON.stringify({key,index,completed}));if(state&&!chat()&&state.reply?.kind!=='chat')sessionStorage.setItem('tsoup-last-move-step',JSON.stringify({matchId:state.matchId,eventId:state.lastEventId,index,completed}));}catch{}}
 function draw(){
   const lobby=['lobby','preparing'].includes(state.phase);
   current.hidden=lobby||!!state.reply?.quiet&&!state.last;current.classList.toggle('has-steps',!!steps);
   const replies=chat();speaker.hidden=lobby||!state.revision||!!replies;playerMarker(speaker,state,state.speakerId||'ai-1');human.hidden=lobby||!$('note')&&!!replies;playerMarker(human,state,'human');
   returnToMove.hidden=!(replies||state.reply?.kind==='chat')||!lastMove;returnToMove.textContent=t('Back to the last AI move');
   const humanTurn=!state.resumePending&&!state.busy&&!state.tableSetup?.active&&(state.tableFlow?.actor==='human'||!state.tableFlow&&state.turnFlow?.owner==='human');
   human.classList.toggle('your-turn',humanTurn);let turnLabel=human.querySelector('.your-turn-label');if(!turnLabel){turnLabel=document.createElement('strong');turnLabel.className='your-turn-label';human.append(turnLabel);}turnLabel.textContent=t('Your turn');turnLabel.hidden=!humanTurn;
   recentTitle.textContent=t('Recent AI moves');recent.hidden=!(state.recentMoves?.length)||lobby;const rs=JSON.stringify([state.recentMoves,state.players,state.playerColors,document.documentElement.lang]);
   if(rs!==recentSignature){recentSignature=rs;recentList.replaceChildren();for(const move of state.recentMoves||[]){const section=document.createElement('section'),label=document.createElement('p'),copy=document.createElement('p');playerMarker(label,state,move.actor);copy.textContent=move.text;copy.style.whiteSpace='pre-wrap';section.append(label,copy);recentList.append(section);}}
   answer.hidden=!!replies;conversation.hidden=!replies||lobby;
   const cs=JSON.stringify([key,replies,state.reply?.humanMessage,state.playerColors,state.players?.opponents.map(p=>[p.id,p.name]),document.documentElement.lang]);
   if(cs!==chatSignature){chatSignature=cs;conversation.replaceChildren();if(replies){
     const row=(id,text,replyIndex,detail)=>{const box=document.createElement('section');box.className='chat-bubble'+(id==='human'?' human-bubble':'');box.dataset.player=id;const badge=document.createElement('p');playerMarker(badge,state,id);const content=document.createElement('p');content.textContent=text;box.append(badge,content);
       if(detail){const more=document.createElement('details'),label=document.createElement('summary'),copy=document.createElement('p');label.textContent=t('Match details');copy.textContent=detail;more.append(label,copy);box.append(more);}
       if(id!=='human'&&audio){const listen=document.createElement('button');listen.type='button';listen.className='chat-listen';listen.textContent=t('Listen');listen.onclick=()=>playChatReply(replyIndex);box.append(listen);}conversation.append(box);};
     row('human',state.reply.humanMessage||'',-1);replies.forEach((r,i)=>row(r.actor,r.message,i,r.details));
   }}
   for(const box of conversation.querySelectorAll('.chat-bubble'))box.classList.toggle('speaking',chatPlaying&&box.dataset.player===replies?.[chatIndex]?.actor);
   const pending=lobby?[]:state.moveIssues||[],sig=JSON.stringify([pending,document.documentElement.lang]);
   if(sig!==issueSignature){issueSignature=sig;issues.replaceChildren();issues.hidden=!pending.length;
     for(const issue of pending){const row=document.createElement('div');row.className='move-issue';row.dataset.severity=issue.severity;
       const icon=document.createElement('b');icon.textContent='!';icon.setAttribute('aria-hidden','true');
       const body=document.createElement('div'),label=document.createElement('strong'),copy=document.createElement('p');
       label.textContent=t(issue.severity==='error'?'Correction needed':'Please check when convenient');copy.textContent=issue.message;body.append(label,copy);row.append(icon,body);issues.append(row);
     }
   }
   title.hidden=!steps||lobby;title.textContent=steps?t('Step')+' '+(index+1)+' '+t('of')+' '+steps.length:'';
   previous.hidden=next.hidden=!steps||steps.length<2||lobby;
   previous.textContent=t('Previous');next.textContent=t('Next step');
   previous.disabled=index===0||!!state.busy;next.disabled=atEnd()||!!state.busy;next.classList.toggle('step-ready',!next.disabled&&!next.hidden&&!speaking);
   if($('again'))$('again').textContent=t('Again');stopSpeech.textContent=t('Stop audio');
   controls.hidden=lobby||(!audio&&!steps);all.hidden=!steps||steps.length<2||lobby;summary.textContent=t('Whole move');
   const signature=JSON.stringify([key,steps,document.documentElement.lang]);
   if(signature!==wholeSignature){wholeSignature=signature;list.replaceChildren();all.open=false;
     for(const [i,s]of (steps||[]).entries()){const li=document.createElement('li');li.textContent=t('Step')+' '+(i+1)+' — '+s.text;list.append(li);}
   }
   for(const [i,li]of [...list.children].entries()){li.classList.toggle('current',i===index);if(i===index)li.setAttribute('aria-current','step');else li.removeAttribute('aria-current');}
   if(steps)answer.textContent=steps[index].text;
   renderReply(state,{stepIndex:steps?index:null,waitingVisible:completed||atEnd()});if(replies&&$('replyDetails'))$('replyDetails').hidden=true;
 }
 async function playChatReply(i){++chatRun;stopAudio();chatPlaying=true;chatIndex=i;draw();const run=chatRun;await audio?.(spoken(),true,language(),{chime:false,force:true});if(run===chatRun){chatPlaying=false;draw();}}
 async function playConversation(){const run=++chatRun;chatPlaying=true;for(let i=chatHeard;i<(chat()?.length||0);i++){if(run!==chatRun)return;chatIndex=i;draw();const result=await audio?.(spoken(),true,language(),{chime:i===0});if(run!==chatRun)return;chatHeard=i+1;if(result?.cancelled){chatStopped=true;break;}}if(run===chatRun){chatPlaying=false;draw();}}
 function select(value){
   if(!steps||value<0||value>=steps.length||state.busy)return;
   stopAudio();index=value;remember();draw();audio?.(spoken(),true,state.language,{chime:false});onChange();onPresent(current);
   if(restored)moveProgress={index,completed,atEnd:atEnd()};
 }
 previous.onclick=()=>select(index-1);next.onclick=()=>select(index+1);
 const api={
   get atEnd(){return (chat()||state?.reply?.kind==='chat')&&moveProgress?moveProgress.completed||moveProgress.atEnd:completed||atEnd();},
   yourTurn(visible){turnNotice.hidden=!visible;turnNotice.textContent=t('Your turn now.');},
   stop(){++chatRun;chatPlaying=false;chatStopped=true;stopAudio();draw();},
   update(s,{announce=false,follow=false,legacyText=s.last||''}={}){
     if(latestState?.matchId!==s.matchId){lastMove=null;moveProgress=null;restored=false;}
     const isChat=!!s.discussionPreview||!!s.reply?.chatReplies||s.reply?.kind==='chat';
     if(isChat&&!lastMove&&s.lastPresentedMove){lastMove=s.lastPresentedMove;moveProgress={index:0,completed:!lastMove.reply?.steps?.length,atEnd:!lastMove.reply?.steps?.length};try{const saved=JSON.parse(sessionStorage.getItem('tsoup-last-move-step')||'null');if(saved?.matchId===s.matchId&&saved.eventId===lastMove.lastEventId&&Number.isSafeInteger(saved.index)&&saved.index>=0)moveProgress={index:saved.index,completed:saved.completed===true,atEnd:saved.index===(lastMove.reply?.steps?.length||1)-1};}catch{}}
     if(isChat&&!latestState?.reply?.chatReplies&&latestState?.reply?.kind!=='chat'&&!latestState?.discussionPreview&&state?.last){
       lastMove={reply:state.reply,last:state.last,lastEventId:state.lastEventId,revision:state.revision,speakerId:state.speakerId,pendingMove:state.pendingMove};
       moveProgress={index,completed,atEnd:atEnd()};
     }
     if(!isChat){lastMove=null;moveProgress=null;restored=false;}
     else if(latestState?.lastEventId!==s.lastEventId||latestState?.discussionPreview?.eventId!==s.discussionPreview?.eventId)restored=false;
     latestState=s;
     if(restored&&lastMove){s={...s,...lastMove,discussionPreview:null};announce=false;follow=false;legacyText=s.last;}
     const preview=s.discussionPreview;
     const arriving=!!preview&&state?.matchId===s.matchId;
     if(preview)s={...s,lastEventId:preview.eventId,last:preview.chatReplies[0].message,reply:{humanMessage:preview.humanMessage,chatReplies:preview.chatReplies},pendingMove:null};
     const identity=s.reply?.chatReplies?[s.matchId,s.lastEventId].join(':'):[s.matchId,s.revision,s.lastEventId||''].join(':');
     const changed=identity!==key;state=s;steps=['lobby','preparing'].includes(s.phase)||s.reply?.chatReplies?null:s.reply?.steps?.length?s.reply.steps:null;legacySpeech=legacyText;
     if(changed){++chatRun;chatPlaying=false;chatIndex=0;chatHeard=0;chatStopped=false;stopAudio();key=identity;index=0;completed=false;
       try{const saved=JSON.parse(sessionStorage.getItem(storageKey)||'null');if(saved?.key===key&&Number.isSafeInteger(saved.index)){index=saved.index;completed=saved.completed===true;}}catch{}
       index=steps?Math.max(0,Math.min(index,steps.length-1)):0;remember();
       if(restored&&moveProgress){index=steps?Math.min(moveProgress.index,steps.length-1):0;completed=moveProgress.completed;remember();}
     }
     if(!steps&&!chat())answer.textContent=s.last||legacyText;
     draw();if(!s.reply?.quiet){if(chat()){if(!chatPlaying&&!chatStopped&&chatHeard<chat().length&&(announce||arriving))void playConversation();else if(!chatPlaying)audio?.(spoken(),false,language());}else audio?.(spoken(),announce,s.language);}
     if(changed&&(follow||arriving)&&!s.reply?.quiet&&!current.hidden&&(steps||legacyText))onPresent(current);
   }
 };return api;
}
