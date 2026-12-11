import {t} from '/i18n/client.mjs';
export function updateNotice(post){
 let button,panel,title,download,later,status,version;
 const make=(tag,cls)=>{const e=document.createElement(tag);if(cls)e.className=cls;return e;};
 function close(){panel.hidePopover();button.focus({preventScroll:true});}
 return state=>{
  if(!button){
   const guide=document.getElementById('userGuideShortcut');if(!guide)return;
   const css=make('link');css.rel='stylesheet';css.href='/tsoup/app-updates.css';document.head.append(css);
   button=make('button','text-button app-update');button.id='appUpdate';button.type='button';button.setAttribute('aria-controls','appUpdatePanel');button.setAttribute('aria-expanded','false');guide.before(button);
   panel=make('section','app-update-panel');panel.id='appUpdatePanel';panel.setAttribute('popover','auto');panel.setAttribute('aria-labelledby','appUpdateTitle');
   title=make('h2');title.id='appUpdateTitle';status=make('p');status.setAttribute('role','status');
   const actions=make('div');download=make('button');later=make('button');
   for(const e of [download,later]){e.type='button';actions.append(e);}panel.append(title,actions,status);document.body.append(panel);
   button.onclick=()=>{status.textContent='';panel.togglePopover();};
   panel.addEventListener('beforetoggle',e=>button.setAttribute('aria-expanded',String(e.newState==='open')));
   download.onclick=async()=>{download.disabled=true;try{await post('/pc/update/open',{action:'download'});close();}catch{status.textContent=t('Could not open update page.');}finally{download.disabled=false;}};
   later.onclick=close;
  }
  button.hidden=!state;
  if(!state){panel.hidePopover();return;}
  if(version!==state.version){status.textContent='';version=state.version;}
  button.textContent=t('Update available');title.textContent=t('Update available')+' · '+state.version;
  download.textContent=t('Download update');later.textContent=t('Later');
 };
}
