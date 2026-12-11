import {t} from '/i18n/client.mjs';

// Two real buttons, not a toggle: each click sends exactly one kind of move.
export function splitMoveActions({send}){
 const entries=['finish','declare','react','continue','info'].map(kind=>{
  const plain=document.querySelector(`#turnActions [data-kind=${kind}]`),group=document.createElement('div'),photo=document.createElement('button');
  group.className='split-move';group.dataset.move=kind;group.setAttribute('role','group');
  plain.before(group);group.append(photo,plain);plain.dataset.capture='none';
  photo.type='button';photo.className='move-with-photo';photo.dataset.photoKind=kind;
  photo.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 6h4l2-3h6l2 3h4v15H3z"/><circle cx="12" cy="13" r="4"/></svg><span class="photo-action-copy"><span class="photo-action-name"></span><small></small></span>';
  photo.onclick=()=>send(kind);
  return {kind,plain,group,photo};
 });
 return {update(state,{privateBatch=false}={}){
  for(const {plain,group,photo,kind} of entries){
   const label=kind==='info'?t('Reply to')+' '+(state?.players?.opponents.find(p=>p.id===(state?.tableFlow?.actor?.startsWith('ai-')?state.tableFlow.actor:state.speakerId))?.name||t('AI opponent')):t({finish:'Finish turn',declare:'Declare a move',react:'React',continue:'Done — continue'}[kind]),canCapture=!!state?.cameras?.count;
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
  }
 }};
}
