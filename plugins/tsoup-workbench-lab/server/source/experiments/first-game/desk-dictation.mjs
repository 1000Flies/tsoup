import {t,currentLocale} from '/i18n/client.mjs';
const uuid=()=>crypto.randomUUID().replaceAll('-','');
const stopTracks=s=>s?.getTracks().forEach(t=>t.stop());
export function computerDictation({post}){
 const owner=uuid(),R=window.SpeechRecognition||window.webkitSpeechRecognition;
 const supported=!!R&&!!navigator.mediaDevices&&Number(navigator.userAgent.match(/(?:Chrome|Chromium)\/(\d+)/)?.[1])>=135;
 const area=document.querySelector('[data-view=microphone] .narrow'),panel=document.createElement('section');panel.className='computer-microphone';
 panel.innerHTML='<h2 id="computerMicHeading"></h2><label class="field"><span id="computerMicLabel"></span><select id="computerMicDevice"></select></label><div class="actions"><button type="button" class="button" id="computerMicFind"></button><button type="button" class="button primary" id="computerMicEnable"></button><button type="button" class="button" id="computerMicTest"></button></div><p id="computerMicStatus" role="status"></p><p class="hint" id="computerMicHelp"></p><p id="computerMicTranscript" role="status"></p><hr>';
 const phoneHeading=document.createElement('h2');phoneHeading.id='phoneMicHeading';document.getElementById('phoneMicOptions').prepend(phoneHeading);area.prepend(panel);const $=id=>document.getElementById(id),select=$('computerMicDevice');
 const sourceLabel=document.createElement('label'),sourceCaption=document.createElement('span'),sourceChoice=document.createElement('select');
 sourceLabel.className='field';sourceChoice.id='computerDictationSource';sourceChoice.append(new Option('','phone'),new Option('','computer'));sourceLabel.append(sourceCaption,sourceChoice);area.prepend(sourceLabel);
 let source='phone',sourceRevision=-1,choosing=false,computerOnly=false;
 let config={enabled:false,deviceId:'',label:''},devices=[],armed=false,working=false,context,active=null,pollTimer,message='',closed=false,terminalUpdate=null;
 const completed=new Set();
 function render(){
  sourceCaption.textContent=t('Dictation microphone');sourceChoice.options[0].textContent=t('Phone microphone');sourceChoice.options[1].textContent=t('Computer / webcam microphone');sourceChoice.disabled=choosing||working||!!active;
  if(!choosing)sourceChoice.value=source;
  sourceLabel.hidden=computerOnly;
  panel.hidden=source!=='computer';$('phoneMicOptions').hidden=source!=='phone';
  $('computerMicHeading').textContent=t('Computer / webcam microphone');$('computerMicLabel').textContent=t('Microphone');
  phoneHeading.textContent=t('Phone microphone');
  $('computerMicFind').textContent=t('Find microphones');$('computerMicEnable').textContent=t(armed?'Disable computer microphone':'Enable computer microphone');
  $('computerMicTest').textContent=t(active?.local?'Stop dictation':'Test microphone');
  select.disabled=working||armed;$('computerMicFind').disabled=working||armed||!supported;
  $('computerMicEnable').disabled=working||!supported||!select.value;
  $('computerMicTest').disabled=working||!armed||!!active&&!active.local;
  $('computerMicStatus').textContent=t(!supported?'Use a recent Chrome or Edge on the computer.':message|| (armed?(computerOnly?'Webcam microphone ready. Use Dictate move while playing.':'Computer microphone ready. Start dictation from your phone.'):'Enable the computer microphone for this session.'));
  $('computerMicStatus').dataset.connection=armed?'connected':'disconnected';
  $('computerMicHelp').textContent=t('The browser transcribes your voice. Internet is required; the app does not save audio. Phone dictation remains available.');
 }
 function update(next,controlSurface){if(controlSurface)computerOnly=controlSurface==='computer';if(next&&['phone','computer'].includes(next.source)&&(next.revision??0)>=sourceRevision){source=next.source;sourceRevision=next.revision??0;}render();}
 sourceChoice.onchange=async()=>{const value=sourceChoice.value;choosing=true;render();try{update(await post('/pc/dictation/source',{source:value}));}catch(e){message=e.message;}finally{choosing=false;render();}};
 async function enumerate(){
  devices=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audioinput'&&d.deviceId&&!['default','communications'].includes(d.deviceId));
  const value=select.value||config.deviceId;
  select.replaceChildren(new Option(t('Choose a computer microphone.'),''),...devices.map((d,i)=>new Option(d.label||t('Microphone')+' '+(i+1),d.deviceId)));
  select.value=devices.some(d=>d.deviceId===value)?value:devices.length===1?devices[0].deviceId:'';render();
 }
 async function streamFor(deviceId){
  let expired=false,timer;const promise=navigator.mediaDevices.getUserMedia({video:false,audio:{...(deviceId?{deviceId:{exact:deviceId}}:{}),channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
  promise.then(s=>{if(expired||closed)stopTracks(s);},()=>{});
  try{return await Promise.race([promise,new Promise((_,no)=>timer=setTimeout(()=>no(Error('Allow microphone access in browser settings.')),10000))]);}
  catch(e){expired=true;throw e;}finally{clearTimeout(timer);}
 }
 async function publish(s,state,error=''){
  if(s.local)return;
  await post('/pc/dictation/update',{owner,id:s.id,version:++s.version,state,text:s.text.slice(0,4000),error});
 }
 function finish(s,state='done',error=''){
  if(active!==s)return;active=null;completed.add(s.id);if(completed.size>40)completed.delete(completed.values().next().value);
  clearTimeout(s.timer);clearTimeout(s.limit);clearTimeout(s.startTimer);stopTracks(s.stream);stopTracks(s.destination?.stream);s.source?.disconnect();
  try{s.recognition?.abort();}catch{}
  const pending={s,state,error};if(!s.local)terminalUpdate=pending;
  void publish(s,state,error).then(()=>{if(terminalUpdate===pending)terminalUpdate=null;}).catch(()=>{});message=error||'Review the text before sending.';render();
 }
 async function begin(job,local=false){
  if(active)return;
  const s={...job,local,text:'',version:0};active=s;message='Listening…';$('computerMicTranscript').textContent='';render();
  try{
   if(!context||context.state!=='running')throw Error('Enable the computer microphone again.');
   s.stream=await streamFor(config.deviceId);
   if(active!==s){stopTracks(s.stream);return;}
   s.source=context.createMediaStreamSource(s.stream);s.destination=context.createMediaStreamDestination();s.source.connect(s.destination);
   const recognition=s.recognition=new R();recognition.lang=job.language;recognition.interimResults=true;recognition.continuous=true;
   recognition.onstart=()=>{if(active===s){clearTimeout(s.startTimer);message='Listening…';void publish(s,'listening').catch(()=>finish(s,'error','Computer dictation stopped. Your draft is preserved.'));render();}};
   recognition.onresult=e=>{if(active!==s)return;s.text=Array.from(e.results,r=>r[0]?.transcript?.trim()||'').filter(Boolean).join(' ').slice(0,4000);$('computerMicTranscript').textContent=s.text;void publish(s,s.stopping?'stopping':'listening').catch(()=>{});if(s.text.length>=4000)stop();};
   recognition.onerror=e=>{if(active!==s)return;finish(s,'error',e.error==='no-speech'?'No speech heard. Tap to try again.':['not-allowed','service-not-allowed','audio-capture'].includes(e.error)?'Check microphone permission or use keyboard dictation.':'Dictation unavailable. You can use the keyboard.');};
   recognition.onend=()=>finish(s);
   s.stream.getAudioTracks()[0].onended=()=>finish(s,'error','Computer microphone disconnected. Use phone dictation or reconnect it.');
   s.limit=setTimeout(()=>finish(s,'done'),600000);
   s.startTimer=setTimeout(()=>finish(s,'error','Dictation unavailable. You can use the keyboard.'),12000);
   recognition.start(s.destination.stream.getAudioTracks()[0]);
  }catch(e){finish(s,'error',e.name==='NotAllowedError'?'Allow microphone access in browser settings.':e.name==='NotFoundError'?'Computer microphone disconnected. Use phone dictation or reconnect it.':e.message);}
 }
 function stop(){if(!active||active.stopping)return;const s=active;s.stopping=true;if(!s.recognition){finish(s);return;}message='Finishing dictation…';render();s.timer=setTimeout(()=>finish(s),3000);try{s.recognition.stop();}catch{finish(s);}}
 async function poll(){
  if(!armed||closed)return;
  try{
   if(terminalUpdate){const pending=terminalUpdate;await publish(pending.s,pending.state,pending.error);if(terminalUpdate===pending)terminalUpdate=null;}
   const state=await post('/pc/dictation/poll',{owner}),job=state.job;
   if(active&&!active.local&&(!job||job.id!==active.id||['done','cancelled','error'].includes(job.state)))finish(active,'error',job?.error||'Computer dictation stopped. Your draft is preserved.');
   if(job?.command==='start'&&!completed.has(job.id)&&!active&&['starting','listening'].includes(job.state))void begin(job);
   if(job?.command==='stop'&&active?.id===job.id)stop();
   else if(job?.command==='stop'&&!active&&!completed.has(job.id)){completed.add(job.id);await post('/pc/dictation/update',{owner,id:job.id,version:job.version+1,state:'done',text:job.text||'',error:''});}
  }catch(e){if(active)finish(active,'error',e.message);armed=false;message=e.message;render();}
  finally{if(armed&&!closed)pollTimer=setTimeout(poll,350);}
 }
 $('computerMicFind').onclick=async()=>{working=true;message='Allow microphone access to dictate.';render();try{const stream=await streamFor();stopTracks(stream);await enumerate();message='';}catch(e){message=e.message;}finally{working=false;render();}};
 $('computerMicEnable').onclick=async()=>{
  working=true;message='';render();
  try{
   if(armed){if(active)finish(active,'error','Computer dictation stopped. Your draft is preserved.');armed=false;clearTimeout(pollTimer);await post('/pc/dictation/release',{owner});config=await post('/pc/dictation/configure',{enabled:false,deviceId:config.deviceId,label:config.label});update(config);await context?.close();context=null;}
   else{
    context ||= new AudioContext({sampleRate:16000});await context.resume();
    const stream=await streamFor(select.value);stopTracks(stream);
    config=await post('/pc/dictation/configure',{enabled:true,deviceId:select.value,label:devices.find(d=>d.deviceId===select.value)?.label||'Microphone'});
    update(config);
    await post('/pc/dictation/claim',{owner});armed=true;void poll();
   }
  }catch(e){message=e.message;armed=false;}
  finally{working=false;render();}
 };
 $('computerMicTest').onclick=()=>{if(active?.local)stop();else if(armed)void begin({id:uuid(),language:currentLocale()},true);};
 navigator.mediaDevices?.addEventListener('devicechange',()=>{void enumerate().then(()=>{if(armed&&!devices.some(d=>d.deviceId===config.deviceId)){if(active)finish(active,'error','Computer microphone disconnected. Use phone dictation or reconnect it.');armed=false;clearTimeout(pollTimer);void post('/pc/dictation/release',{owner});message='Computer microphone disconnected. Use phone dictation or reconnect it.';render();}});});
 window.addEventListener('pagehide',()=>{closed=true;clearTimeout(pollTimer);if(active)finish(active,'error','Computer dictation stopped. Your draft is preserved.');context?.close().catch(()=>{});fetch('/pc/dictation/release',{method:'POST',headers:{'content-type':'application/json','x-game-desktop':'1'},body:JSON.stringify({owner}),keepalive:true}).catch(()=>{});});
 void post('/pc/dictation/config').then(async c=>{config=c;update(c);if(supported)await enumerate();render();}).catch(e=>{message=e.message;render();});
 render();return {render,update};
}
