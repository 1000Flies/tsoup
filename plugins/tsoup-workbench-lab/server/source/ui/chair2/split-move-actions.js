import {t} from '/i18n/client.mjs';

const symbols={
 next:'M4 5l11 7-11 7zM19 5v14',
 react:'M10 5 3 12l7 7v-4c5 0 8 1 11 5-1-8-4-11-11-11z',
 finish:'M5 21V4c5-5 9 5 15 0v10c-6 5-10-5-15 0',
 declare:'M6 8a8 8 0 1 1-1 7M6 3v6h6',
 none:'M5 2.5h11l4 4V21.5H5zM15 3v5h5M8.5 11h8M8.5 14.5h8M8.5 18h5',
 table:'M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18',
 all:'M2 3h18v18H2zM8 3v18M14 3v18M2 9h18M2 15h18M23.5 12h5M26 9.5v5M33 8h9v13h-9zM35 5l8-2 3 12M37.5 12l1.5 2.5-1.5 2.5-1.5-2.5z',
 hand:'M3 7h12v15H3zM6 4l12-2 3 15-3 .5M9 10.5l2.5 4-2.5 4-2.5-4z',
 photo:'M2 6h5l2-3h6l2 3h5v14H2zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0'
};
function icon(key,withMessage=true){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox',key==='all'?'0 0 48 24':'0 0 24 24');
 svg.setAttribute('aria-hidden','true');
 const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',symbols[key]);svg.append(path);
 if(key==='table'||key==='all'){
  const squares=document.createElementNS(svg.namespaceURI,'path');
  squares.setAttribute('d',key==='table'?'M3 3h6v6H3zM15 3h6v6h-6zM9 9h6v6H9zM3 15h6v6H3zM15 15h6v6h-6z':'M2 3h6v6H2zM14 3h6v6h-6zM8 9h6v6H8zM2 15h6v6H2zM14 15h6v6h-6z');
  squares.setAttribute('fill','currentColor');squares.setAttribute('stroke','none');squares.setAttribute('opacity','.42');svg.append(squares);
 }
 if(withMessage&&['table','hand','all','photo'].includes(key)){
  // All variants include the same written message, followed by any attachments.
  for(const shape of svg.children)shape.setAttribute('transform','translate(30 0)');
  svg.setAttribute('viewBox',key==='all'?'0 0 78 24':'0 0 54 24');
  const message=document.createElementNS(svg.namespaceURI,'path');
  message.setAttribute('d',symbols.none+'M23 12h6M26 9v6');
  message.setAttribute('class','message-symbol');svg.prepend(message);
 }
 return svg;
}
// Each action submits once. Only offer board-only capture to capable Windows hosts.
export function splitMoveActions({send}){
 const entries=['finish','declare','next','react','continue','info'].map(kind=>{
  const plain=document.querySelector(`#turnActions [data-kind=${kind}]`),group=document.createElement('div'),photo=document.createElement('button');
  group.className='split-move';group.dataset.move=kind;group.setAttribute('role','group');
  plain.before(group);group.append(photo,plain);plain.dataset.capture='none';
  photo.type='button';photo.className='move-with-photo';photo.dataset.photoKind=kind;
  photo.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 6h4l2-3h6l2 3h4v15H3z"/><circle cx="12" cy="13" r="4"/></svg><span class="photo-action-copy"><span class="photo-action-name"></span><small></small></span>';
  photo.onclick=()=>send(kind);
  const move=['finish','declare','next','react'].includes(kind);
  const board=move?photo.cloneNode(true):null;
  if(move){
   delete board.dataset.photoKind;
   board.dataset.capture='table';photo.dataset.capture='all';
   board.onclick=()=>send(kind,'table');
   photo.onclick=()=>send(kind,photo.dataset.capture);
   const title=document.createElement('div');title.className='move-title';
   title.append(icon(kind),document.createElement('span'));
   if(kind==='declare'||kind==='react'){
    const link=document.createElement('div');link.className='capture-link';link.setAttribute('aria-hidden','true');
    link.append(icon('photo',false));title.append(link);
   }
   group.append(title,plain,board,photo);
   board.querySelector('svg').replaceWith(icon('table'));
   photo.querySelector('svg').replaceWith(icon('all'));
   group.classList.add('move-options');
  }
  return {kind,plain,group,photo,board};
 });
 return {update(state,{privateBatch=false,queued=false}={}){
  for(const {plain,group,photo,kind,board} of entries){
   const nextSeat=state?.tableFlow?.nextActor;
   const nameOf=id=>state?.players?.opponents?.find(p=>p.id===id)?.name;
   const current=state?.tableFlow?.actor?.startsWith('ai-')?state.tableFlow.actor:state?.speakerId;
   // The next player and the player receiving a reaction may have different cameras.
   const recipient=kind==='next'?nextSeat:state?.cameras?.moveRecipient||(kind==='react'?current:null);
   const name=nameOf(recipient);
   const label=kind==='next'?(name?t('Next')+' · '+name:t('Done — next opponent'))
    :kind==='react'?t('React')+(name&&state?.players?.count>1?' · '+name:'')
    :kind==='info'?t('Reply to')+' '+(nameOf(current)||t('AI opponent'))
    :t({finish:'Finish turn',declare:'Declare a move',continue:'Done — continue'}[kind]);
   const canCapture=!!state?.cameras?.count;
   group.hidden=plain.hidden;group.setAttribute('aria-label',label);
   group.classList.toggle('has-photo-action',canCapture);photo.hidden=!canCapture;
   photo.disabled=plain.disabled;
   photo.querySelector('.photo-action-name').textContent=label;
   photo.querySelector('small').textContent=t('With photo');
   photo.setAttribute('aria-label',label+' · '+t('With photo'));
   photo.title=t('Send this action and take fresh photos from the active cameras.');
   plain.title=t('Send without taking new camera photos. Photos already added are included.');
   plain.setAttribute('aria-label',label+' · '+t('No new photo'));
   let note=plain.querySelector('small');if(!note){const name=document.createElement('span');note=document.createElement('small');plain.replaceChildren(name,note);}plain.querySelector('span').textContent=label;note.textContent=canCapture?t('No new photo'):'';
   if(board){
    const cameras=state?.cameras||{},available=cameras.cameras||[];
    // Keep assigned slots stable through a temporary disconnect. Never offer another seat's hand.
    const slots=canCapture?(cameras.configuredCameras||available):[];
    const hand=s=>s.role==='ai_cards'&&(!recipient||(s.owner||'ai-1')===recipient);
    const table=s=>s.role==='table';
    const hasBoard=cameras.tableOnly===true&&slots.some(table);
    const hasHand=slots.some(hand);
    const handOnly=hasHand&&!slots.some(table)&&cameras.handOnly===true;
    const legacy=canCapture&&!cameras.tableOnly;
    board.hidden=!hasBoard;board.disabled=plain.disabled||!available.some(table);
    photo.hidden=!(hasHand||legacy||(!canCapture&&queued));
    photo.disabled=plain.disabled||(hasHand&&!available.some(hand))||(hasBoard&&!available.some(table));
    photo.dataset.capture=handOnly?'hand':canCapture?'all':'queued';
    group.classList.toggle('has-photo-action',!photo.hidden||hasBoard);
    const count=1+Number(hasBoard)+Number(!photo.hidden);
    group.style.setProperty('--move-count',count);
    group.classList.toggle('paired-cameras',hasBoard&&hasHand);
    group.classList.toggle('single-camera',count===2&&canCapture);
    const noPhoto=t('No photo');
    group.querySelector('.move-title span').textContent=label;
    if(!plain.querySelector('svg'))plain.prepend(icon('none'));
    const symbol=hasBoard&&hasHand?'all':handOnly?'hand':'photo';
    if(photo.dataset.symbol!==symbol){photo.querySelector('svg').replaceWith(icon(symbol));photo.dataset.symbol=symbol;}
    note.textContent=noPhoto;
    plain.title=label+' · '+noPhoto;
    plain.setAttribute('aria-label',plain.title);
    for(const [button,copy] of [[board,t('Board only')],[photo,hasBoard&&hasHand?t('Board + hand'):handOnly?t('Private hand only'):t('With photo')]]){
     button.querySelector('.photo-action-name').textContent=label;
     button.querySelector('small').textContent=copy;
     button.title=label+' · '+copy;
     button.setAttribute('aria-label',button.title);
    }
   }
  }
 }};
}
