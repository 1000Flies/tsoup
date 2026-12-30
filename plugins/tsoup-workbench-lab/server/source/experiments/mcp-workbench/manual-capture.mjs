// Setup has no input phase. Authorize only seats that spoke in the last
// completed discussion, never a partial response, silent pass or older tab.
export function setupSpeakers(event){
 if(!event?.setupDiscussion||event.snapshotOnly)return [];
 return (event.chatReplies||[event]).filter(r=>r.actor&&r.answer?.message?.trim()&&
   (!event.audience||event.audience==='public'||event.audience===r.actor)).map(r=>r.actor);
}

export function requestedSlots(state,d,seat,slots){
 const setup=state.tableSetup?.active;
 if(!state.lastEventId||d.requestEvent!==state.lastEventId||d.audience!==seat||
    d.trigger!=='extra'||state.phase!==(setup?'setup':'input')||!state.allowed?.includes(setup?'prepare':'info')||
    (setup&&!state.reply?.setupActors?.includes(seat)))return false;
 const first=slots.find(s=>s.id===d.cameraId);
 const own=s=>s?.role==='ai_cards'&&(s.owner||'ai-1')===seat;
 return d.handCameraId===undefined?first?.role==='table'||own(first)
    :first?.role==='table'&&own(slots.find(s=>s.id===d.handCameraId));
}

function check(ok){
 if(!ok)throw Object.assign(Error('STALE_PHOTO'),{status:409});
}
export function validateRequestedBatch(state,item,data){
 const shots=item.photoSources;
 if(data.privateDeal){
  const shot=shots[0];
  check(!item.text&&['prepare','chat','info'].includes(item.kind)&&item.actor&&item.actor===item.audience&&
     shots.length===1&&item.photoIds.length===1&&shot.source==='phone'&&shot.trigger==='extra'&&shot.handCandidate&&shot.audience===item.actor&&
     !shot.requestEvent&&!data.privateRequest&&!data.requestedPhoto);
  return;
 }
 if(!data.requestedPhoto&&!data.privateRequest&&!shots.some(s=>s.requestEvent))return;
 const event=state.events.at(-1),role=data.privateRequest||'table';
 const roles={table:['table'],hand:['ai_cards'],both:['table','ai_cards']};
 const setup=item.setupDiscussion&&state.phase==='setup'&&item.kind==='prepare'&&
    data.requestId===event?.id&&setupSpeakers(event).includes(item.actor);
 check(event&&(setup||!item.setupDiscussion&&state.phase==='input'&&item.kind==='info')&&item.actor&&item.actor===item.audience&&
    (!data.privateRequest||['hand','both'].includes(data.privateRequest))&&Object.hasOwn(roles,role)&&shots.length===roles[role].length&&shots.length===item.photoIds.length&&
    new Set(item.photoIds).size===shots.length&&(!data.privateRequest||data.requestId===event.id));
 let batch;
 for(const [i,s] of shots.entries()){
  const required=roles[role][i];
  check(s.trigger==='extra'&&s.audience===item.actor);
  if(s.source==='phone'){
   check(!s.requestEvent&&(required==='ai_cards'||!s.handCandidate));
   s.handCandidate=required==='ai_cards';
  }else{
   check(s.source==='camera'&&s.captureId&&s.requestEvent===event.id&&s.session===state.id&&
    s.revision===item.revision&&s.role===required&&(!batch||batch===s.captureId)&&
    (required!=='ai_cards'||s.owner===item.actor));
   batch=s.captureId;
  }
 }
}
