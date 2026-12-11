import {t} from '/i18n/client.mjs';
const element=(tag,cls)=>{const e=document.createElement(tag);if(cls)e.className=cls;return e;};
async function post(path,data={}){
 const response=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-game-desktop':'1'},body:JSON.stringify(data)});
 if(!response.ok)throw Error('Contact unavailable');return response.json();
}
export function setupContact(){
 const guide=document.getElementById('userGuideShortcut');if(!guide||document.getElementById('contactShortcut'))return;
 const button=element('button','text-button');button.id='contactShortcut';button.type='button';button.textContent=t('Contact');button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls','contactPanel');
 // Keep the guide immediately beside the language code and group contact with help.
 guide.before(button);
 const css=element('link');css.rel='stylesheet';css.href='/tsoup/contact.css';document.head.append(css);
 const panel=element('section','contact-panel');panel.id='contactPanel';panel.tabIndex=-1;panel.setAttribute('popover','auto');panel.setAttribute('aria-labelledby','contactTitle');
 const heading=element('div','contact-heading'),title=element('h2'),close=element('button','contact-close');title.id='contactTitle';close.type='button';close.textContent='×';heading.append(title,close);
 const emailRow=element('div','contact-email-row'),email=element('a','contact-email'),copy=element('button','contact-copy');copy.type='button';
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','M8 8h12v13H8zM16 8V3H4v13h4');svg.append(path);copy.append(svg);emailRow.append(email,copy);
 const actions=element('div','contact-links'),links=[];
 for(const [key,label,description] of [['report','Report a problem','Send a report through our form.'],['community','Facebook community','News, conversations and game experiences.']]){
  const link=element('a','contact-link'),name=element('span','contact-link-title'),hint=element('span','contact-link-hint'),arrow=element('span','contact-arrow');arrow.textContent='↗';arrow.setAttribute('aria-hidden','true');link.target='_blank';link.rel='noopener noreferrer';link.append(name,hint,arrow);actions.append(link);links.push({key,link,name,hint,label,description});
  link.onclick=async event=>{if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.button)return;event.preventDefault();if(link.dataset.busy)return;link.dataset.busy='true';status.textContent='';
   try{await post('/pc/contact/open',{action:key});status.textContent=t('Opened in your default browser.');}
   catch{status.textContent=t('Could not open your browser. Use this link:')+' ';const fallback=element('a');fallback.href=link.href;fallback.target='_blank';fallback.rel='noopener noreferrer';fallback.textContent=t(label);status.append(fallback);}
   finally{delete link.dataset.busy;}
  };
 }
 const status=element('p','contact-status');status.setAttribute('role','status');panel.append(heading,emailRow,actions,status);document.body.append(panel);
 function position(){const rect=button.getBoundingClientRect();panel.style.left=Math.max(12,Math.min(rect.right-panel.offsetWidth,innerWidth-panel.offsetWidth-12))+'px';panel.style.top=Math.max(12,Math.min(rect.bottom+10,innerHeight-panel.offsetHeight-12))+'px';}
 function labels(){title.textContent=t('Contact');close.setAttribute('aria-label',t('Close'));copy.setAttribute('aria-label',t('Copy email'));copy.title=t('Copy email');for(const row of links){row.name.textContent=t(row.label);row.hint.textContent=t(row.description);}}
 let details;
 button.onclick=async event=>{
  if(panel.matches(':popover-open')){panel.hidePopover();return;}
  labels();emailRow.hidden=true;actions.hidden=true;status.textContent=t('Loading…');panel.showPopover();position();(event.detail===0?close:panel).focus({preventScroll:true});
  try{details=await post('/pc/contact');email.textContent=details.email;email.href='mailto:'+details.email;for(const row of links)row.link.href=details[row.key];emailRow.hidden=false;actions.hidden=false;status.textContent='';}
  catch{status.textContent=t('Contact details could not load. Close this menu and try again.');}
  if(panel.matches(':popover-open'))position();
 };
 close.onclick=()=>{panel.hidePopover();button.focus({preventScroll:true});};
 panel.addEventListener('beforetoggle',event=>button.setAttribute('aria-expanded',String(event.newState==='open')));
 copy.onclick=async()=>{try{await navigator.clipboard.writeText(details.email);status.textContent=t('Email copied.');}catch{status.textContent=t('Select the email address to copy it.');}position();};
 window.addEventListener('resize',()=>{if(panel.matches(':popover-open'))position();});
}
