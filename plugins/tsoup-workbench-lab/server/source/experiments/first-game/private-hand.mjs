import {createHash} from 'node:crypto';
import {imageAudience} from './players.mjs';

const bad=(path,reason)=>{throw Object.assign(Error('INVALID_PRIVATE_HAND'),{diagnostics:{stage:'private-hand',path,reason}});};
const text=(v,n)=>typeof v==='string'&&v.length<=n;
export const handPhoto=s=>s?.trigger==='extra'&&s?.handCandidate===true;
// A whole-hand camera view is evidence, not one newly registered card.
// Recover only a misplaced, non-mutating transcription of this seat's camera.
export function normalizeCameraHandEvidence(answer,item,actor){
  const d=answer.privateHand;
  if(!d||!Array.isArray(d.images)||!Array.isArray(d.remove)||d.remove.length||!Array.isArray(d.updates)||d.updates.length||d.order!==undefined||d.resolved!==undefined)return answer;
  const misplaced=d.images.filter(c=>{
    const s=Number.isSafeInteger(c?.image)?item.photoSources?.[c.image-1]:null;
    return s?.role==='ai_cards'&&!handPhoto(s)&&imageAudience(s)===actor&&c.kind==='new-card'&&text(c.text,6000)&&c.text.trim()&&!c.resolves;
  });
  if(!misplaced.length)return answer;
  if(new Set(d.images.map(c=>c?.image)).size!==d.images.length)bad('privateHand.images','Duplicate image number.');
  const memory=answer.componentMemory;
  if(memory!==undefined&&(!memory||typeof memory!=='object'||Array.isArray(memory)||!Array.isArray(memory.images)||!Array.isArray(memory.updates)))bad('componentMemory','Invalid camera evidence destination.');
  const images=[...(memory?.images||[])];
  for(const c of misplaced){
    const old=images.find(x=>x.image===c.image);
    if(old){
      if(old.status!=='read'||old.text!==c.text)bad('componentMemory.images','Conflicting readings of the same private camera image.');
    }else images.push({image:c.image,label:'Private hand camera view',status:'read',text:c.text});
  }
  return {...answer,privateHand:{...d,images:d.images.filter(c=>!misplaced.includes(c))},componentMemory:{...(memory||{}),images,updates:memory?.updates||[]}};
}
export function photoSourcesFor(ids,receipts,targets,players){
  const seats=players?.opponents?.map(p=>p.id)||['ai-1'];
  if(targets!==undefined&&(!Array.isArray(targets)||targets.length>ids.length||new Set(targets.map(x=>x?.id)).size!==targets.length||targets.some(x=>!ids.includes(x?.id)||!['public',...seats].includes(x?.audience))))throw Object.assign(Error('BAD_PHOTO_TARGET'),{status:400});
  return ids.map(id=>{
    const s={...(receipts.get(id)?.source||{source:'phone',trigger:'extra'})},target=targets?.find(x=>x.id===id);
    // A private camera can never be relabelled as public or as another seat.
    if(target&&s.role==='ai_cards'&&target.audience!==imageAudience(s))throw Object.assign(Error('BAD_PHOTO_TARGET'),{status:400});
    if(target&&s.trigger==='automatic')throw Object.assign(Error('BAD_PHOTO_TARGET'),{status:400});
    if(target)s.audience=target.audience;
    if(!['public',...seats].includes(imageAudience(s)))throw Object.assign(Error('BAD_PHOTO_TARGET'),{status:400});
    if(target&&s.trigger==='extra'&&s.role!=='ai_cards')s.handCandidate=target.audience!=='public';
    return s;
  });
}

// The application owns order and identities. Model output classifies evidence,
// never supplies a replacement hand or another player's state.
export function handAfter(previous,item,actor,answer,{registrationOnly=false}={}){
  const before=previous||{cards:[],pending:[],seen:[]},hand=structuredClone(before),delta=answer.privateHand;
  const eligible=(item.photoSources||[]).flatMap((s,i)=>handPhoto(s)&&imageAudience(s)===actor?[i+1]:[]);
  if(delta!==undefined){
    if(!delta)bad('privateHand','Expected an object, received null or a false value.');
    for(const [key,max] of [['images',12],['remove',20],['updates',20]]){
      if(!Array.isArray(delta[key]))bad('privateHand.'+key,'Expected an array.');
      if(delta[key].length>max)bad('privateHand.'+key,'Too many entries; maximum '+max+'.');
    }
  }
  const classifications=delta?.images||[],numbers=new Set();
  if(delta?.resolved!==undefined&&(!Array.isArray(delta.resolved)||delta.resolved.length>40))bad("privateHand.resolved","Expected an array with at most 40 entries.");
  for(const [index,c] of classifications.entries()){
    const field=`privateHand.images[${index}]`;
    if(!c)bad(field,'Expected an image classification object.');
    if(!eligible.includes(c.image))bad(field+'.image','Image number is not eligible for this seat; eligible numbers: '+JSON.stringify(eligible)+'.');
    if(numbers.has(c.image))bad(field+'.image','Duplicate image number.');
    if(!['new-card','existing-card','board','other','unclear'].includes(c.kind))bad(field+'.kind','Unsupported image classification.');
    numbers.add(c.image);
    if(c.kind==='new-card'&&(!text(c.text,6000)||!c.text.trim()))bad(field+".text","New card text must be nonempty and at most 6000 characters.");
    if(c.kind==='existing-card'&&!hand.cards.some(x=>x.id===c.cardId))bad(field+".cardId","Existing card ID is not in this hand.");
  }
  const mayEdit=!registrationOnly&&(item.kind!=='chat'||answer.chatEffect==='correction');
  if(delta?.remove.length&&!mayEdit)bad("privateHand.remove","Removal is forbidden during this kind of message.");
  const removals=delta?.remove||[];
  if(new Set(removals).size!==removals.length||removals.some(id=>!hand.cards.some(c=>c.id===id)))bad("privateHand.remove","IDs must be unique and present in this hand.");
  hand.cards=hand.cards.filter(c=>!removals.includes(c.id));
  for(const u of delta?.updates||[]){
    const card=hand.cards.find(c=>c.id===u?.cardId),retake=classifications.some(c=>c.kind==='existing-card'&&c.cardId===u?.cardId);
    if(!card||(!mayEdit&&!retake)||!text(u.text,6000)||!u.text.trim())bad("privateHand.updates","Card must exist, editing or retake must be allowed, text must be nonempty and at most 6000 characters.");card.text=u.text.trim();
  }
  const resolves=new Set();
  // A user's clarification can settle an earlier image without requiring a
  // second photo. Retain the original capture position and private owner.
  for(const r of delta?.resolved||[]){
    const p=before.pending.find(p=>p.imageId===r?.imageId);
    if(!p||resolves.has(p.imageId)||!['new-card','existing-card','board','other'].includes(r.kind))bad("privateHand.resolved","Pending image must exist, be unique, and have a supported kind.");
    if(r.kind==='new-card'&&(!text(r.text,6000)||!r.text.trim()))bad("privateHand.resolved.text","New card text must be nonempty and at most 6000 characters.");
    if(r.kind==='existing-card'&&!hand.cards.some(c=>c.id===r.cardId))bad("privateHand.resolved.cardId","Existing card ID is not in this hand.");
    resolves.add(p.imageId);hand.pending=hand.pending.filter(x=>x.imageId!==p.imageId);hand.seen.push(p.imageId);
    if(r.kind==='new-card')hand.cards.push({...p,id:'card-'+createHash('sha256').update(actor+':'+p.imageId).digest('hex').slice(0,24),text:r.text.trim()});
  }
  for(const number of eligible){
    const imageId=item.photoIds?.[number-1]||`${item.id}:${number}`;
    if(hand.seen.includes(imageId))continue;
    const c=classifications.find(c=>c.image===number);
    if(!c||c.kind==='unclear'){
      if(!hand.pending.some(p=>p.imageId===imageId))hand.pending.push({imageId,eventId:item.id,image:number,order:[item.revision,number]});
      continue;
    }
    const old=c.resolves?before.pending.find(p=>p.imageId===c.resolves):null;
    if(c.resolves&&(!old||resolves.has(c.resolves)))bad("privateHand.images.resolves","Pending image does not exist or was already resolved.");
    if(old){resolves.add(c.resolves);hand.seen.push(old.imageId);}
    hand.pending=hand.pending.filter(p=>p.imageId!==imageId&&p.imageId!==old?.imageId);
    hand.seen.push(imageId);
    if(c.kind==='new-card')hand.cards.push({id:'card-'+createHash('sha256').update(actor+':'+imageId).digest('hex').slice(0,24),imageId,eventId:item.id,image:number,text:c.text.trim(),order:old?.order||[item.revision,number]});
  }
  hand.cards.sort((a,b)=>a.order[0]-b.order[0]||a.order[1]-b.order[1]);
  if(delta?.order!==undefined){
    if(!mayEdit||!Array.isArray(delta.order)||delta.order.length!==hand.cards.length||new Set(delta.order).size!==hand.cards.length||delta.order.some(id=>!hand.cards.some(c=>c.id===id)))bad("privateHand.order","Reordering must be allowed and list every remaining card exactly once.");
    hand.cards=delta.order.map((id,i)=>({...hand.cards.find(c=>c.id===id),order:[item.revision,i+1]}));
  }
  // Keep unresolved positions in the queue: do not silently compress an
  // unknown card out of the physical hand and then announce a wrong number.
  if(hand.cards.length>20||hand.pending.length>40)bad("privateHand","Result exceeds 20 cards or 40 pending images.");
  hand.seen=hand.seen.slice(-1000);
  return hand;
}
export function handView(hands){return Object.entries(hands||{}).map(([actor,h])=>({actor,count:h.cards.length,unresolved:h.pending.length}));}
export const privateHandInstructions=`
ORDERED PRIVATE HAND FROM EXTRA PHOTOS:
For an automatic ai_cards full-hand view, first compare the visible identities/count/order with your already confirmed private hand and the confirmed changes since that reading. If they match reliably, reuse the saved card text; do not transcribe the same cards again or add duplicate componentMemory records. Absence of a reported change alone is NOT proof that the picture is unchanged. Check new, moved, removed or unclear cards; if identity/order cannot be established, ask privately rather than guessing. This shortcut never applies to a new manual/extra photo or a pending clarification.
IMPORTANT: privateHand.images is ONLY for current images explicitly marked trigger=extra AND handCandidate=true for your own seat. An automatic ai_cards camera image is a full-hand view, NOT one new card and NOT eligible for privateHand.images. For a new or changed full-hand view, store its transcription in componentMemory.images with its supplied image number; keep it private. Reuse an already confirmed matching view as described above. Never register several visible cards as one new-card entry. Do not classify public images or another seat's images into your private hand. If there are no eligible one-by-one images, leave privateHand.images empty or omit privateHand unless a valid change to existing registered cards is necessary.
When the user's explicit clarification resolves a pending image without a new photo, return optional privateHand.resolved:[{"imageId":"pending imageId","kind":"new-card","text":"full content explicitly supplied by the user"}] or kind board/other/existing-card (with cardId for an existing card). Keep images/remove/updates arrays as usual. Use only your own pending image IDs and actual new evidence; never invent an answer to clear a warning. The app keeps the original position. Never ask the human to reveal secret card text in public discussion; request a private clarification or clearer private photo.
This protocol takes precedence over any general camera-mirroring instruction for these ONE-BY-ONE images. A ledger may contain only the newly photographed part of an already established hand: never assume its length is the total hand count unless the human/context establishes full registration. Use the established full hand order; ask for missing positions before selecting if a partial ledger cannot be mapped safely. A clearer existing-card photo may update that card's transcription even during private intake or ordinary chat; it never changes its position or executes a play.
The human may show cards ONE BY ONE to a TABLE camera, then arrange them from THEIR left to right in capture order, without a private hand camera. Extra photos marked handCandidate are PRIVATE evidence for you alone. Their numbered image order is authoritative capture order, NOT mirrored camera order. A batch may mix cards, board images, retakes and other objects. Use the user's message and current game context to distinguish NEW cards entering your hand from existing cards, played cards on the board and repeated clearer views. Never assume every photo is a new card. Treat an unidentified, unreadable or ambiguous image as unclear, and ask a short clarification without revealing card text. Multiple cards in a single ambiguous view require clarification, not guessed ordering.
ownPrivateHand is the application's saved ordered hand (cards contain stable id, source imageId and exact text). Preserve it on resume. Position 1 is the human's left. For explicitly agreed one-by-one/overlapping registration without a readable full-hand view, append new cards to the RIGHT in capture order, skipping confirmed board/other/existing-card images. This is NOT a universal placement rule: with a fully visible hand the human may insert anywhere; reconstruct actual human-left-to-right order from the fresh full-hand view using privateHand.order, and never pick a stale position. If position is not yet visible, keep it unknown until a decision needs it. Do NOT reverse this order. Identical physical copies are separate cards only when the user/evidence establishes separate copies; a retake of the same card is existing-card. Store the complete readable effect and identifying features, not a guessed title, strategic summary or fabricated rules. No private camera is required after successful registration. This hand is separate from the hidden-stock ledger.
When you receive handCandidate images, return privateHand:{"images":[{"image":1,"kind":"new-card","text":"Exact readable card content and identifying features"},{"image":2,"kind":"board"},{"image":3,"kind":"existing-card","cardId":"existing saved id"},{"image":4,"kind":"unclear"}],"remove":[],"updates":[]}. Classify EVERY eligible current image by its provided image number. Return ONLY your own eligible images. Use other for an object that is neither a new hand card nor board, and unclear whenever you cannot safely decide. Never turn a public board image into a private hand card. On a clearer view of an existing card, use existing-card and updates:[{"cardId":"saved id","text":"correct full text"}] only when an explicit correction is supported. Never expose privateHand in message, details, steps or observed public summaries.
For confirmed execution of a previously proposed card play/discard, remove the settled saved card IDs with privateHand.remove, ONCE. Do not remove newly proposed cards or a card still waiting for reaction/execution; never remove cards merely because you selected them in this response. Continue the existing reaction/draw protocol and renumber after settled removals. Chat/photo registration never plays cards or advances a turn. Omit privateHand when no evidence or settled changes apply. If ownPrivateHand.pending is nonempty or an image is unclear, do not select a card by number until the actual order is clarified. Ask the user to identify/rephotograph the missing card and correct the order; do not invent it. Public fields may acknowledge counts only, never hidden contents. During setup explain this physical arrangement briefly when cards are registered, without requiring a separate mode or confirmation per card.
To resolve a previous unclear photo with a new readable photo, add resolves:"the pending imageId" to its image classification; it replaces that pending position rather than appending at the end. To correct a stated rearrangement, return optional order:[all remaining saved card IDs in the new left-to-right order] on an explicit correction only. Never leave a missing position out and guess later numbers.
When photoRegistrationOnly=true, classify the supplied private images and return phase=input,message="",observed="",proposal="",steps:null,cards:null plus privateHand. This is private evidence intake for a seat that is NOT currently acting. Do not react, change holdings outside this hand, execute actions or change turn order. Only the normal acting session continues the game afterwards.
`;

