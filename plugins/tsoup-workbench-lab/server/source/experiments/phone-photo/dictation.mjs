import { t,currentLocale } from '/i18n/client.mjs';

export function moveDictation({button,note,status,onChange,quiet}){
  const Recognition=window.SpeechRecognition || window.webkitSpeechRecognition;
  let active=null,mode='idle',message='',prefix='',heard='',stopTimer,restarts=0;
  const badge=document.getElementById('micBadge'),help=document.getElementById('micHint');
  let permission='unknown',deniedByRecognizer=false;
  function availability(){
    if(!window.isSecureContext)return ['Setup required','Computer → Android microphone'];
    if(!Recognition)return ['Unavailable','Use keyboard dictation.'];
    if(permission==='denied' || deniedByRecognizer)return ['Permission blocked','Allow microphone access in browser settings.'];
    if(permission==='prompt')return ['Activation required','Tap Dictate and allow the microphone.'];
    return [];
  }
  function renderBadge(){
    const [label,hint]=availability();
    button.dataset.needsSetup=String(mode==='idle' && !!label && label!=='Activation required');
    badge.hidden=!label || mode!=='idle';badge.textContent=t(label||'');
    help.hidden=badge.hidden || badge.getAttribute('aria-expanded')!=='true';
    help.textContent=t(hint||'');
  }
  function toggleHelp(open){
    badge.setAttribute('aria-expanded',String(open));renderBadge();
  }
  badge.onclick=()=>toggleHelp(badge.getAttribute('aria-expanded')!=='true');
  if(window.isSecureContext && Recognition && navigator.permissions?.query){
    navigator.permissions.query({name:'microphone'}).then(result=>{
      permission=result.state;renderBadge();document.dispatchEvent(new Event('tsoup-microphone-status'));
      result.onchange=()=>{permission=result.state;deniedByRecognizer=false;renderBadge();document.dispatchEvent(new Event('tsoup-microphone-status'));};
    }).catch(()=>{});
  }

  function render(){
    button.querySelector('span').textContent=t(mode==='idle'?'Dictate':'Stop dictation');
    button.setAttribute('aria-pressed',String(mode!=='idle'));
    status.textContent=t(message);
    renderBadge();
  }
  function state(next,hint){
    mode=next;message=hint;render();onChange();
  }
  function apply(){
    const joiner=prefix && heard && !/\s$/u.test(prefix)?' ':'';
    note.value=(prefix+joiner+heard).slice(0,note.maxLength);
    note.scrollTop=note.scrollHeight;
  }
  function release(hint,abort=false){
    const old=active;active=null;clearTimeout(stopTimer);
    if(abort && old){try{old.abort();}catch{}}
    state('idle',hint);
  }
  function listen(){
    const speech=new Recognition();
    active=speech;prefix=note.value;heard='';
    speech.lang=currentLocale();speech.interimResults=true;speech.continuous=false;
    speech.onstart=()=>{if(active===speech && mode==='starting'){permission='granted';deniedByRecognizer=false;toggleHelp(false);state('listening','Listening…');}};
    speech.onresult=event=>{
      if(active!==speech)return;
      // Replace provisional text as the recognizer revises the same phrase.
      heard=Array.from(event.results,result=>result[0]?.transcript?.trim() || '').filter(Boolean).join(' ');
      apply();
      if(note.value.length>=note.maxLength)release('Text limit reached.',true);
    };
    // Request the final result at the detected end of a phrase, including a
    // single number. Keep the existing onend restart rather than waiting for
    // another word. The recognizer, not the app, decides the actual transcript.
    speech.onspeechend=()=>{if(active===speech&&mode==='listening'){try{speech.stop();}catch{}}};
    speech.onerror=event=>{
      if(active!==speech)return;
      const denied=['not-allowed','service-not-allowed','audio-capture'].includes(event.error);
      if(denied)deniedByRecognizer=event.error!=='audio-capture';
      release(mode==='stopping'?'':denied?(deniedByRecognizer?'':'Check microphone permission or use keyboard dictation.'):
        event.error==='no-speech'?'No speech heard. Tap to try again.':'Dictation unavailable. You can use the keyboard.',true);
    };
    speech.onend=()=>{
      if(active!==speech)return;
      if(mode==='stopping' || document.hidden){release('');return;}
      // Mobile recognizers often end after one phrase. Keep the same draft across phrases.
      if(heard)restarts=0;else restarts++;
      if(restarts>1){release('No speech heard. Tap to try again.');return;}
      try{listen();}catch{release('Dictation unavailable. You can use the keyboard.',true);}
    };
    speech.start();
  }
  function stop(){
    if(!active || mode==='stopping')return;
    state('stopping','Finishing dictation…');
    stopTimer=setTimeout(()=>release('',true),1800);
    try{active.stop();}catch{release('',true);}
  }
  button.onclick=()=>{
    if(active){stop();return;}
    if(!window.isSecureContext || !Recognition || permission==='denied'){toggleHelp(true);return;}
    if(note.value.length>=note.maxLength){state('idle','Text limit reached.');return;}
    quiet();restarts=0;state('starting','Allow microphone access to dictate.');
    try{listen();}catch{release('Check microphone permission or use keyboard dictation.',true);}
  };
  const cancel=()=>release('',true);
  document.addEventListener('visibilitychange',()=>{if(document.hidden && active)cancel();});
  window.addEventListener('pagehide',()=>{if(active)cancel();});
  return {render,cancel,get status(){return !window.isSecureContext?'insecure':!Recognition?'unsupported':permission==='denied'||deniedByRecognizer?'blocked':permission==='granted'?'ready':permission==='prompt'?'permission':'unknown';},get ready(){return this.status==='ready';},get busy(){return mode!=='idle';},get stopping(){return mode==='stopping';}};
}
