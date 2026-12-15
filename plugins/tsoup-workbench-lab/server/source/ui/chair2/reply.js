import {t} from '/i18n/client.mjs';

// This view accepts numbered positions only, never private card images/names.
export function renderReply(state,{stepIndex=null,waitingVisible=true}={}){
  const rack=document.getElementById('cardRack'),details=document.getElementById('replyDetails');
  if(!rack||!details)return;
  const step=stepIndex==null?null:state.reply?.steps?.[stepIndex];
  const incoming=state.phase==='lobby'?null:step?step.cards:state.reply?.cards;
  // Old fixed-slot replies retain their original text but must never be silently
  // relabelled as the new hand order.
  const cards=incoming?.numbering==='hand-left-to-right'?incoming:null;
  const speaker=state.players?.count>1?state.players.opponents.find(p=>p.id===state.speakerId):null;
  const stamp=JSON.stringify([cards,stepIndex,speaker,document.documentElement.lang]);
  rack.hidden=!cards;
  if(rack.dataset.stamp!==stamp){
    rack.dataset.stamp=stamp;rack.replaceChildren();
    if(cards){
      const title=document.createElement('p');title.className='rack-title';title.textContent=(speaker?speaker.id.replace('ai-','AI ')+' · '+speaker.name+' — ':'')+t('AI hand · Your left to right');rack.append(title);
      const rows=cards.order==='sequence'&&cards.selected.length?cards.selected.map((n,i)=>({count:cards.count-i,selected:[n],step:i+1})):[{count:cards.count,selected:cards.selected,step:step?stepIndex+1:null}];
      for(const row of rows){
      if(row.step){const label=document.createElement('p');label.className='rack-step';label.textContent=t('Step')+' '+row.step; rack.append(label);}
      const list=document.createElement('ol');list.className='card-slots';list.dir='ltr';
      if(row.step)list.dataset.step=row.step;
      for(let n=1;n<=row.count;n++){
        const slot=document.createElement('li'),number=document.createElement('span');
        const chosen=row.selected.indexOf(n);
        slot.className='card-slot occupied'+(chosen>=0?' selected':'');
        slot.dataset.slot=n;number.className='slot-number';number.textContent=n;slot.append(number);
        slot.setAttribute('aria-label',t('Card')+' '+n+' — '+t(chosen>=0?'Selected':'Hidden card'));
        if(chosen>=0){const badge=document.createElement('span');badge.className='play-badge';badge.textContent='✓';badge.setAttribute('aria-label',t('Selected'));slot.append(badge);}
        list.append(slot);
      }
      rack.append(list);}
      const hint=document.createElement('p');hint.className='rack-hint';
      hint.textContent=t(!cards.count?'The AI hand is empty.':cards.order==='sequence'&&cards.selected.length?'Renumber the remaining cards after each step.':'Count only the cards, from your left to right.');rack.append(hint);
    }
  }
  const detailText=state.phase==='lobby'?'':state.reply?.details||'';
  details.hidden=!detailText;
  const key=(state.matchId||'')+':'+state.revision;
  if(details.dataset.reply!==key){details.open=false;details.dataset.reply=key;}
  const detailNode=document.getElementById('replyDetailsText');
  if(detailNode.textContent!==detailText)detailNode.textContent=detailText;
  const pause=document.getElementById('turnPause');
  if(pause){
    const waiting=state.turnFlow?.waiting || (state.phase==='reaction'?'reaction':null);
    pause.hidden=!waiting||state.phase==='lobby'||!waitingVisible;pause.dataset.waiting=waiting||'';
    pause.textContent=t(waiting==='handover'?'Carry out this move, then continue to the next opponent':waiting==='reaction'?'AI turn · Your reaction?':'AI turn · Waiting for the table');
  }
}
