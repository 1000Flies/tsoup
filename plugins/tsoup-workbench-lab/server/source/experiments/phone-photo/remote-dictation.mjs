import {t,currentLocale} from '/i18n/client.mjs';
import {moveDictation} from './dictation.mjs';
const uuid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
export function controllerDictation(options){
 const {button,note,status,onChange,quiet,post}=options;
 const embedded=parent!==window&&new URLSearchParams(location.search).get('desktop')==='1';
 const local=moveDictation(options),localClick=button.onclick;
 const label=document.createElement('label'),select=document.createElement('select'),caption=document.createElement('span');
 label.className='field dictation-source';select.id='dictationSource';label.append(caption,select);button.before(label);
 select.append(new Option('', 'phone'),new Option('', 'computer'));
 const badge=document.getElementById('micBadge'),help=document.getElementById('micHint'),localHelp=badge.onclick;
 let available=false,session,active=null,message='',source='phone',revision=-1,choosing=false;
 const request=(action,data,keepalive=false)=>post('/game/dictation/'+action,{headers:{'content-type':'application/json'},body:JSON.stringify(data),keepalive,signal:AbortSignal.timeout(4500)});
 function render(){
  local.render();caption.textContent=t('Dictation microphone');
  select.options[0].textContent=t('Phone microphone');select.options[1].textContent=t('Computer / webcam microphone');
  label.hidden=embedded;
  select.disabled=local.busy||!!active||choosing;
  if(select.value!=='computer')return;
  button.querySelector('span').textContent=t(active?'Stop dictation':'Dictate');button.setAttribute('aria-pressed',String(!!active));
  button.dataset.needsSetup=String(!available&&!active);
  badge.hidden=available||!!active;badge.textContent=t('Activation required');
  help.hidden=badge.hidden||badge.getAttribute('aria-expanded')!=='true';help.textContent=t('Computer → Settings → Microphone → Enable computer microphone.');
  status.textContent=t(message||(!available?'Enable the computer microphone on the computer.':''));
 }
 function change(){render();onChange();}
 function finish(s,error=''){
  if(active!==s)return;active=null;clearTimeout(s.timer);message=error||'Review the text before sending.';change();
 }
 function apply(s,j){
  if(active!==s||j.id!==s.id||j.version<s.version)return;
  s.version=j.version;
  const heard=j.text||'';note.value=(s.prefix+(s.prefix&&heard&&!/\s$/u.test(s.prefix)?' ':'')+heard).slice(0,note.maxLength);
  note.scrollTop=note.scrollHeight;
  if(['done','error','cancelled'].includes(j.state)){finish(s,j.error);return;}
  message=s.stopping?'Finishing dictation…':j.state==='listening'?'Listening…':'Starting computer microphone…';change();
 }
 async function poll(s){
  if(active!==s)return;
  try{apply(s,await request('read',{id:s.id}));}
  catch{void request('cancel',{id:s.id}).catch(()=>{});finish(s,'Computer dictation stopped. Your draft is preserved.');}
  finally{if(active===s)s.timer=setTimeout(()=>poll(s),300);}
 }
 function cancel(){
  local.cancel();const s=active;if(s){void request('cancel',{id:s.id},true).catch(()=>{});finish(s,'');}
 }
 function updateChoice(next){
  if(!next||!['phone','computer'].includes(next.source)||(next.revision??0)<revision)return;
  revision=next.revision??0;source=next.source;if(!local.busy&&!active&&!choosing)select.value=source;
 }
 select.onchange=async()=>{
  const value=select.value;choosing=true;message='';change();
  try{updateChoice(await request('source',{source:value}));}
  catch(e){message=e.message;}
  finally{choosing=false;select.value=source;change();}
 };
 badge.onclick=()=>{if(select.value==='phone')localHelp();else{badge.setAttribute('aria-expanded',String(badge.getAttribute('aria-expanded')!=='true'));render();}};
 button.onclick=async()=>{
  if(select.value==='phone'){localClick();return;}
  if(active){
   const s=active;if(s.stopping)return;s.stopping=true;message='Finishing dictation…';change();
   try{apply(s,await request('stop',{id:s.id}));}catch{void request('cancel',{id:s.id}).catch(()=>{});finish(s,'Computer dictation stopped. Your draft is preserved.');}return;
  }
  if(!available){badge.setAttribute('aria-expanded','true');render();return;}
  if(note.value.length>=note.maxLength){message='Text limit reached.';change();return;}
  quiet();const s={id:uuid(),prefix:note.value,version:0,session};active=s;message='Starting computer microphone…';change();
  try{
   const result=await request('start',{id:s.id,session:s.session,language:currentLocale()});
   if(active!==s){void request('cancel',{id:s.id}).catch(()=>{});return;}
   apply(s,result);void poll(s);
  }catch(e){finish(s,e.message.includes(' ')?e.message:'Computer dictation stopped. Your draft is preserved.');}
 };
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&active)cancel();});
 window.addEventListener('pagehide',()=>{if(active)cancel();});
 return {render,cancel,update(next,matchId){if(session&&session!==matchId&&active)cancel();session=matchId;available=!!next?.available;updateChoice(next);},get phoneReady(){return local.ready;},get phoneStatus(){return local.status;},get busy(){return local.busy||!!active||choosing;},get stopping(){return local.stopping||!!active?.stopping;}};
}
