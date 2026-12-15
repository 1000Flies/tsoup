import {connectionHelpButton,updateConnectionHelp} from './connection-help.js';
import {setupUserGuide} from './user-guide.js';
import {t,currentLocale} from '/i18n/client.mjs';
import {guide,controllerExtra,topics,inline} from './help-content.js';
const message=pair=>currentLocale().startsWith('el')?pair[1]:t(pair[0]);
function manualLink(topic='quick-start'){
 const a=document.createElement('a');a.className='text-button user-manual-link';a.href='/tsoup/user-manual.html#'+topic;a.target='_blank';a.rel='noopener';
 return a;
}
function labelManual(a){a.textContent=t('User guide');a.title=message(['Opens inside the app. Your current screen stays open.','Ανοίγει μέσα στην εφαρμογή. Η τρέχουσα οθόνη παραμένει ανοικτή.']);}
export function contextHelp(){
 setupUserGuide();
 const blocks=[];
 document.getElementById('paired')?.after(connectionHelpButton());
 document.getElementById('phoneMicAdvanced')?.before(connectionHelpButton());
 for(const [name,lines]of Object.entries(guide)){
  const view=document.querySelector(`[data-view="${name}"]`);if(!view)continue;
  const block=document.createElement(name==='match'?'details':'section');block.className='context-help';block.dataset.helpFor=name;
  const title=document.createElement(name==='match'?'summary':'h3'),list=document.createElement('ul');block.append(title,list);
  let aside=view.querySelector(':scope > .split > aside');
  if(name==='phone'&&aside)aside.replaceChildren();
  if(aside)aside.append(block);
  else if(name==='match')view.append(block);
  else{
   const layout=document.createElement('div');layout.className='help-layout';const main=document.createElement('div');main.className='help-main';aside=document.createElement('aside');aside.className='aside-note help-aside';
   for(const child of [...view.children])if(!child.classList.contains('page-heading'))main.append(child);
   aside.append(block);layout.append(main,aside);view.append(layout);
  }
  if(name==='wifi')block.append(connectionHelpButton());
  const manual=manualLink(topics[name]);block.append(manual);
  blocks.push({block,title,list,lines,manual});
 }
 // Keep the unencrypted local link as an explicit typing-only alternative.
 const link=document.createElement('a');link.id='basicControllerLink';link.className='text-button';link.target='_blank';link.rel='noopener';document.querySelector('[data-view=phone] .context-help').append(link);
 let stamp='';return {update(s){updateConnectionHelp(s);link.href=s.phoneUrl;link.textContent=t('Open without the dictation button');const key=currentLocale();if(stamp===key)return;stamp=key;for(const [id,pair]of Object.entries(inline)){const el=document.getElementById(id);if(el)el.textContent=message(pair);}for(const {title,list,lines,manual}of blocks){labelManual(manual);title.textContent=t('Quick help');list.replaceChildren(...lines.map(pair=>{const li=document.createElement('li');li.textContent=message(pair);return li;}));}}};
}
export function controllerHelp(){
 setupUserGuide();
 const area=document.getElementById('phoneSettings');if(!area)return()=>{};
 const details=document.createElement('details');details.id='controllerHelp';const summary=document.createElement('summary'),list=document.createElement('ul'),manual=manualLink('turns');details.append(summary,list,manual);area.append(details);
 const lines=[...guide.match,...controllerExtra];
 let stamp='';return()=>{if(stamp===currentLocale())return;stamp=currentLocale();labelManual(manual);summary.textContent=t('Quick help');list.replaceChildren(...lines.map(pair=>{const li=document.createElement('li');li.textContent=message(pair);return li;}));};
}
