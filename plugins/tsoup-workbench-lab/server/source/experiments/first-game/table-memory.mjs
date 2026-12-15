import {imageAudience} from './players.mjs';

// Each seat owns its transcription store, including its readings of public
// components. A private observation is never copied to another seat's memory.
export function memoryAfter(previous,item,actor,answer,hand=null){
 const memory=structuredClone(previous||{components:[],orientation:null});
 const ownEvent=!item.audience||item.audience==='public'||item.audience===actor;
 if(!ownEvent)return memory;
 const visible=new Map((item.photoSources||[]).map((s,i)=>[i+1,s]).filter(([,s])=>['public',actor].includes(imageAudience(s))));
 if(answer.componentMemory!=null&&(typeof answer.componentMemory!=='object'||Array.isArray(answer.componentMemory)))throw Error('INVALID_COMPONENT_MEMORY');
 const observations=answer.componentMemory?.images||[],updates=answer.componentMemory?.updates||[];
 if(!Array.isArray(observations)||observations.length>12||!Array.isArray(updates)||updates.length>40)throw Error('INVALID_COMPONENT_MEMORY');
 const seen=new Set();
 for(const o of observations){
  if(!o||!visible.has(o.image)||seen.has(o.image)||!['read','unclear','no-text'].includes(o.status)||typeof o.text!=='string'||o.text.length>12000||o.status==='read'&&!o.text.trim()||typeof o.label!=='string'||o.label.length>180)throw Error('INVALID_COMPONENT_MEMORY');
  seen.add(o.image);
  const id=item.photoIds?.[o.image-1]||`${item.id}:${o.image}`,old=memory.components.find(c=>c.id===id);
  const entry={id,label:o.label,text:o.text,status:o.status,eventId:item.id,image:o.image};
  if(old)Object.assign(old,entry);else memory.components.push(entry);
 }
 // Preserve full hand transcriptions in the component archive even after a
 // card leaves the hand. The ordered hand remains the positional authority.
 for(const o of answer.privateHand?.images||[]){
  const text=o.text|| (o.kind==='existing-card'?hand?.cards.find(c=>c.id===o.cardId)?.text:null);
  if(!visible.has(o.image)||seen.has(o.image)||typeof text!=='string'||!text.trim())continue;
  const id=item.photoIds?.[o.image-1]||`${item.id}:${o.image}`;
  if(!memory.components.some(c=>c.id===id))memory.components.push({id,label:'',text,status:'read',eventId:item.id,image:o.image});
  seen.add(o.image);
 }
 for(const [image,source]of visible){
  if(source.trigger!=='extra'&&!source.manual)continue;
  const id=item.photoIds?.[image-1]||`${item.id}:${image}`;
  if(!memory.components.some(c=>c.id===id))memory.components.push({id,label:'',text:'',status:'unrecorded',eventId:item.id,image});
 }
 for(const u of updates){
  const old=memory.components.find(c=>c.id===u?.id);
  if(!old||typeof u.text!=='string'||!u.text.trim()||u.text.length>12000)throw Error('INVALID_COMPONENT_MEMORY');
  old.text=u.text;old.status='read';
 }
 // A corrected/resolved hand transcription must not leave a conflicting older
 // reading in the durable component archive.
 for(const c of hand?.cards||[]){
  if(!answer.privateHand?.updates?.some(u=>u.cardId===c.id)&&!answer.privateHand?.resolved?.some(r=>r.imageId===c.imageId))continue;
  const record=memory.components.find(m=>m.id===c.imageId);
  if(record){record.text=c.text;record.status='read';}
 }
 const orientation=answer.humanOrientation;
 if(orientation!==undefined){
  if(typeof orientation!=='string'||!orientation.trim()||orientation.length>1000)throw Error('INVALID_TABLE_ORIENTATION');
  memory.orientation=orientation;
 }
 // Never silently evict an earlier rule or card to fit a rolling summary.
 if(memory.components.length>600||JSON.stringify(memory).length>2000000)throw Error('COMPONENT_MEMORY_LIMIT');
 return memory;
}

export function recentMoves(events,players){
 return (players?.opponents||[{id:'ai-1'}]).flatMap(p=>{
  const e=events.findLast(e=>(e.actor||'ai-1')===p.id&&!e.setupDiscussion&&!['prepare','setup'].includes(e.kind)&&(e.kind!=='chat'||e.answer.chatEffect==='correction')&&(!e.audience||e.audience==='public'||e.kind!=='chat')&&(e.answer.steps?.length||e.answer.proposal?.trim()));
  return e?[{actor:p.id,eventId:e.id,text:e.answer.steps?.map(s=>s.text).join('\n')||e.answer.message}]:[];
 });
}

export const tableMemoryInstructions=`
DURABLE COMPONENT MEMORY AND HUMAN VIEWPOINT:
The request includes your own componentMemory (full transcriptions, never another seat's private store), your ownPrivateHand, and cameraSetup. Use these on every later decision; do not ask to reread information already recorded. Preserve complete newly readable card/tile text, costs, quantities, icons, effects, restrictions and usable identifying details, not a summary or acknowledgement. This applies to hand cards AND tiles, reference cards, face-up components, and rules shown during play. Do not invent unreadable text. For EVERY manually supplied/extra image return componentMemory:{images:[{image:1,label:"Short identifying description",status:"read",text:"Complete readable content and relevant icon meanings"}],updates:[]}. Use status=unclear with the legible portion when essential text is unreadable; status=no-text and text="" for a board/overview with no new component text. Original image numbers are authoritative. Multiple components in one image need their separate full texts and positions in the same entry. Record corrections from later conversation as updates:[{id:"existing component id",text:"full corrected content"}]. These fields are internal, never dialogue. Do not say you stored a component unless you include its complete record. Do not put unrelated hidden holdings into public replies.
For private hand images return privateHand in the existing format: the component archive DOES NOT replace the ordered hand. Do NOT duplicate a full transcription in both fields: when privateHand.images supplies full text for that image, or identifies an existing-card by its known cardId, omit that image from componentMemory.images; the application archives the hand transcription automatically. Both persist across turns, reconnects and saved games. Existing transcriptions remain usable when a card leaves the hand or its photo is no longer attached.
cameraSetup lists only currently available cameras and the owner of each private camera. When you have hidden cards/tiles but NO private camera assigned to YOUR seat, use the table closeup workflow automatically: explain briefly that the human shows each new item close to the table camera, addressed only to you, in human-left-to-right order; append newly drawn items at the human's right. Store contents and current ordering, without requiring a private camera. If no table camera exists, smartphone/tablet photos work the same way. Identify which images are hand cards, board views or other components; never add a board overview to the hand.
All physical left/right/near/far directions refer to the HUMAN'S actual viewpoint of the table, not the camera image or your imaginary seat. Establish the human's side using an unambiguous board landmark during setup, before giving any viewpoint-dependent direction. Ask one concise question if unknown, or use unambiguous printed coordinates/landmark names meanwhile. Never infer seating from image orientation. Once explicitly established, return humanOrientation:"human-confirmed side and landmark mapping" and retain it in subsequent turns. Only change it when the human reports a move/rotation. Do not confuse this board orientation with the already fixed left-to-right hand numbering convention. Never say 'left in the photo' as a physical instruction.
`;
