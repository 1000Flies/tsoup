import {setupHelpChat} from './help-chat.js';
import {setupContact} from './contact.js';
import {t,currentLocale} from '/i18n/client.mjs';
const label=(en,el)=>currentLocale().startsWith('el')?el:t(en);
let dialog,frame,notice,returnFocus,timer;
export function openUserGuide(topic=''){
 returnFocus=document.activeElement;
 if(!dialog){
  dialog=document.createElement('dialog');dialog.className='user-guide-dialog';dialog.setAttribute('aria-label',t('User guide'));
  const heading=document.createElement('div'),title=document.createElement('strong'),close=document.createElement('button');heading.className='user-guide-heading';title.textContent=t('User guide');close.type='button';close.textContent='×';close.setAttribute('aria-label',label('Close guide','Κλείσιμο οδηγού'));close.onclick=()=>dialog.close();heading.append(title,close);
  notice=document.createElement('p');notice.setAttribute('role','status');
  frame=document.createElement('iframe');frame.title='tsoup! · '+t('User guide');
  dialog.append(heading,notice,frame);document.body.append(dialog);
  dialog.addEventListener('close',()=>{clearTimeout(timer);frame?.remove();frame=null;returnFocus?.focus({preventScroll:true});});
 }
 dialog.querySelector('strong').textContent=t('User guide');dialog.setAttribute('aria-label',t('User guide'));dialog.querySelector('button').setAttribute('aria-label',t('Close'));
 frame?.remove();frame=document.createElement('iframe');frame.title='tsoup! · '+t('User guide');dialog.append(frame);const loadingFrame=frame;
 notice.hidden=false;notice.textContent=label('Opening the user guide…','Άνοιγμα οδηγού χρήσης…');frame.hidden=true;
 const fail=()=>{notice.hidden=false;notice.textContent=label('The guide could not load. Close it and reopen it. Keep tsoup! running; if this persists, reinstall the complete application package.','Δεν φορτώθηκε ο οδηγός. Κλείσε τον και άνοιξέ τον ξανά. Κράτησε το tsoup! σε λειτουργία· αν συνεχιστεί, εγκατάστησε ξανά ολόκληρο το πακέτο εφαρμογής.');};
 frame.onload=()=>{if(!dialog.open||frame!==loadingFrame)return;try{const doc=frame.contentDocument;if(!doc?.getElementById('welcome'))return;clearTimeout(timer);notice.hidden=true;frame.hidden=false;
  const reveal=()=>{if(frame!==loadingFrame||!dialog.open)return;const target=topic&&doc.getElementById(topic);if(target){for(let node=target;node;node=node.parentElement){if(node.tagName==='DETAILS')node.open=true;node.hidden=false;}target.scrollIntoView({block:'start',behavior:'instant'});}else frame.contentWindow.scrollTo(0,0);};
  requestAnimationFrame(()=>requestAnimationFrame(reveal));doc.fonts?.ready.then(reveal);
 }catch{fail();}};
 frame.onerror=fail;clearTimeout(timer);timer=setTimeout(fail,10000);
 frame.src='/tsoup/user-manual.html'+(/^[a-z0-9-]+$/i.test(topic)?'#'+encodeURIComponent(topic):'');dialog.showModal();
}
export function setupUserGuide(){
 setupHelpChat();
 setupContact();
 document.addEventListener('click',event=>{const a=event.target.closest('.user-manual-link,#userGuideShortcut');if(!a)return;event.preventDefault();event.stopPropagation();const topic=a.id==='userGuideShortcut'?'':new URL(a.href,location.href).hash.slice(1);openUserGuide(topic);},true);
}

