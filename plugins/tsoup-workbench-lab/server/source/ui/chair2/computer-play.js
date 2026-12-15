import {t} from '/i18n/client.mjs';
export function computerPlay(){
 const section=document.querySelector('[data-view=match]'),summary=document.getElementById('currentMatch');
 const frame=document.createElement('iframe');frame.id='computerController';frame.title=t('Match controls');frame.allow='microphone; autoplay';frame.hidden=true;section.append(frame);
 let session='';
 const fit=()=>{if(document.body.classList.contains('computer-match-open'))frame.style.height=Math.max(280,innerHeight-frame.getBoundingClientRect().top-24)+'px';};
 window.addEventListener('resize',()=>requestAnimationFrame(fit));
 return {update(s,route){
  const lobby=['lobby','preparing'].includes(s.phase),local=s.controlSurface==='computer'&&!lobby;
  summary.hidden=local||lobby;
  document.body.classList.toggle('computer-match-open',local&&route==='match');
  section.classList.toggle('computer-match',local);frame.hidden=!local;
  if(local&&s.controllerUrl&&(route==='match'||session)){
   if(session!==s.matchId||frame.dataset.url!==s.controllerUrl){session=s.matchId;frame.dataset.url=s.controllerUrl;frame.src=s.controllerUrl;}
   frame.title=t('Match controls');
   requestAnimationFrame(fit);
  }else if(!local&&session){session='';frame.removeAttribute('src');delete frame.dataset.url;}
 }};
}
