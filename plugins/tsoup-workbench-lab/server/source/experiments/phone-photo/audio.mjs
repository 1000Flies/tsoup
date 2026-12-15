import {t,currentLocale,downloadVoiceLabel,voiceDownloadSize,showVoiceInstall,voiceLabel} from '/i18n/client.mjs';
export function handsetAudio(secret) {
  const $=id=>document.getElementById(id);
  const synth=window.speechSynthesis, Audio=window.AudioContext || window.webkitAudioContext;
  let ctx, latest='', voices=[], prefs={}, pack={},abort,players=new Set(),signature='',pendingKey='',saving=false,installAttempt=null;
  try {prefs=JSON.parse(localStorage.getItem('board-audio')||'{}') || {};}catch{}
  const save=()=>{try{localStorage.setItem('board-audio',JSON.stringify(prefs));}catch{}};
  prefs.chime=prefs.chime!==false;
  $('say').checked=Boolean(prefs.say);$('chime').checked=prefs.chime;
  const deviceId=v=>JSON.stringify([v.voiceURI,v.lang,v.name]);
  const deviceLabel=v=>t('Voice')+' '+([...voices].map(deviceId).sort().indexOf(deviceId(v))+1);
  const details=$('voice').closest('details');
  let fetchingFor='',speechEpoch=0,nativeDone=null;
  const speaking=value=>document.dispatchEvent(new CustomEvent('tsoup-audio-state',{detail:{speaking:value}}));
  async function fetchChoices(){
    const stamp=pack.locale+'/'+pack.revision+'/'+pack.key;
    if(!details?.open || !pack.locale || pack.full || saving || fetchingFor===stamp)return;
    fetchingFor=stamp;
    try{
      const r=await fetch('/game/voices',{method:'POST',headers:{'x-phone-pair':secret,'content-type':'application/json'},body:JSON.stringify({actor:pack.actor})});if(!r.ok)throw Error();
      const catalog=await r.json();
      if(!saving && pack.locale===catalog.locale && pack.key===catalog.key && pack.revision===catalog.revision && pack.installed===catalog.installed){pack=catalog;loadVoices();}
    }catch{$('audioStatus').textContent=t('Voice unavailable');}
    finally{if(fetchingFor===stamp)fetchingFor='';}
  }
  details?.addEventListener('toggle',fetchChoices);
  function computerKey(){const value=$('voice').value;return value.startsWith('pc:')?value.slice(3):'';}
  function selectedDevice(){return voices.find(v=>'device:'+deviceId(v)===$('voice').value);}
  function controls(){
    const key=computerKey(),pc=pack.voices?.find(v=>v.key===key),device=selectedDevice();
    const ready=key ? !!(pc?.installed && key===pack.key && pack.status==='Voice is ready' && !pack.installing && Audio) : !!device;
    const offered=pack.voices?.find(v=>v.key===$('downloadChoice').value);
    $('voice').disabled=saving || !$('voice').querySelector('optgroup');
    $('voiceDownloads').hidden=!offered;
    $('getVoice').hidden=!offered;$('getVoice').disabled=$('downloadChoice').disabled=saving || !!pack.installing;
    $('getVoice').textContent=downloadVoiceLabel(offered);
    $('voiceTest').disabled=$('say').disabled=!ready || saving;
    $('again').disabled=!ready || saving || !latest;
    $('activeVoice').textContent=key ? [t('Computer voice'),voiceLabel(pc),pack.locale].filter(Boolean).join(' · ')
      : device?[t('Device voice'),deviceLabel(device),device.lang].join(' · '):t('No active voice');
    $('downloadSize').textContent=offered?voiceDownloadSize(offered):'';
    $('audioStatus').textContent='';
  }
  function loadVoices() {
    const locale=currentLocale().replace('_','-').toLowerCase();
    const greek=locale.split('-')[0]==='el';
    const remembered=prefs.deviceVoices?.[locale];
    const available=greek||pack.multiple?[]:(synth?.getVoices() || []).filter(v=>v.lang.toLowerCase().split(/[-_]/)[0]===locale.split('-')[0]);
    const rank=v=>(deviceId(v)===remembered?8:0)+(v.lang.replace('_','-').toLowerCase()===locale?4:0)+(v.default?2:0)+(v.localService?1:0);
    voices=[...new Map(available.map(v=>[deviceId(v),v])).values()].sort((a,b)=>rank(b)-rank(a)).slice(0,12);
    const select=$('voice'), pc=document.createElement('optgroup'),native=document.createElement('optgroup');
    pc.label=t('Installed on computer');native.label=t('Device voice');
    const downloads=$('downloadChoice'),lastDownload=downloads.value;downloads.replaceChildren();
    for(const v of pack.voices||[]){
      const label=voiceLabel(v);
      if(v.installed)pc.append(new Option(label,'pc:'+v.key));
      if(!v.installed || (pack.failure && v.key===pack.key))downloads.append(new Option(label,v.key));
    }
    const offered=[...downloads.options].map(o=>o.value);
    if(offered.includes(lastDownload))downloads.value=lastDownload;else if(offered.includes(pack.key))downloads.value=pack.key;
    for(const v of voices)native.append(new Option(deviceLabel(v)+' · '+v.lang,'device:'+deviceId(v)));
    select.replaceChildren();if(pc.children.length)select.append(pc);if(native.children.length)select.append(native);
    const device=voices[0];
    const follow=prefs.sources?.[locale]!=='device' || !synth;
    if(pendingKey || (pack.installed && (follow || !device) && Audio))select.value='pc:'+(pendingKey || pack.key);
    else if(device)select.value='device:'+deviceId(device);
    else {const empty=new Option(t('No active voice'),'');empty.disabled=true;select.prepend(empty);select.value='';}
    controls();
  }
  function stop(){
    ++speechEpoch;nativeDone?.({cancelled:true});nativeDone=null;speaking(false);
    // Aborting resolves pending playback and removes nodes from players.
    // Stop the actual audio sources before that cleanup empties the set.
    for(const node of players){try{node.stop();}catch{}}abort?.abort();players.clear();synth?.cancel();
  }
  async function speak(text){
    stop();if(!text||document.hidden)return {cancelled:true};const epoch=speechEpoch;speaking(true);
    try{return await renderSpeech(text);}finally{if(epoch===speechEpoch)speaking(false);}
  }
  async function renderSpeech(text) {
    const key=computerKey();
    if(key){
      if(!Audio || !pack.installed || key!==pack.key || saving){controls();return;}
      const request=new AbortController();abort=request;const ended=[];
      try{
        ctx ||= new Audio();if(ctx.state!=='running')await ctx.resume();
        const sentences=Intl.Segmenter ? [...new Intl.Segmenter(currentLocale(),{granularity:'sentence'}).segment(text)].map(s=>s.segment):text.split(/(?<=[.!?;。！？])\s+/u);
        let start=ctx.currentTime;
        for(const line of sentences.flatMap(s=>s.match(/[\s\S]{1,1700}(?:\s|$)|[\s\S]{1,1700}/gu)||[])){
          const r=await fetch('/game/speech',{method:'POST',headers:{'content-type':'application/json','x-phone-pair':secret},body:JSON.stringify({key,text:line,...(pack.multiple?{actor:pack.actor}:{})}),signal:request.signal});
          if(!r.ok)throw Error();const bytes=await r.arrayBuffer(),buffer=await ctx.decodeAudioData(bytes);
          if(request.signal.aborted || document.hidden)return {cancelled:true};
          const node=ctx.createBufferSource();node.buffer=buffer;node.connect(ctx.destination);players.add(node);
          ended.push(new Promise(resolve=>{let finished=false;const done=()=>{if(finished)return;finished=true;players.delete(node);node.disconnect();request.signal.removeEventListener('abort',done);resolve();};node.onended=done;request.signal.addEventListener('abort',done,{once:true});})); start=Math.max(start,ctx.currentTime+.01);node.start(start);start+=buffer.duration+.12;
        }
      }catch{if(!request.signal.aborted)$('audioStatus').textContent=t('Voice unavailable');}
      await Promise.all(ended);return {cancelled:request.signal.aborted||document.hidden};
    }
    const voice=selectedDevice();if(!synth || !voice)return;
    const msg=new SpeechSynthesisUtterance(text);msg.lang=voice.lang;msg.voice=voice;
    return new Promise(resolve=>{const done=result=>{if(nativeDone===done)nativeDone=null;resolve(result);};nativeDone=done;msg.onend=()=>done({cancelled:false});msg.onerror=e=>{if(!['interrupted','canceled'].includes(e.error))$('audioStatus').textContent=t("Speech could not start. Check the speech settings on your phone.");done({cancelled:true});};synth.speak(msg);});
  }
  async function unlock() {
    if(!Audio || (!prefs.chime && !pack.installed)) return;
    try {ctx ||= new Audio(); if(ctx.state==='suspended') await ctx.resume();}catch{}
  }
  function beep(frequency=740,delay=0) {
    if(!ctx || ctx.state!=='running' || document.hidden) return;
    const now=ctx.currentTime+delay,osc=ctx.createOscillator(),gain=ctx.createGain();osc.frequency.value=frequency;
    gain.gain.setValueAtTime(0.001,now);gain.gain.exponentialRampToValueAtTime(.12,now+.02);gain.gain.exponentialRampToValueAtTime(.001,now+.18);
    osc.connect(gain);gain.connect(ctx.destination);osc.start(now);osc.stop(now+.2);
    osc.onended=()=>{osc.disconnect();gain.disconnect();};
  }
  $('say').disabled=!synth;$('voiceTest').disabled=!synth;$('chime').disabled=!Audio;
  $('say').onchange=()=>{prefs.say=$('say').checked;save();if(prefs.say)speak(t("Your turn."));else stop();};
  $('chime').onchange=async()=>{prefs.chime=$('chime').checked;save();if(prefs.chime){await unlock();beep();}};
  const rememberSource=source=>{prefs.sources={...prefs.sources,[currentLocale().replace('_','-').toLowerCase()]:source};save();};
  function installFeedback(language){
    const same=installAttempt&&installAttempt.locale===language.locale&&installAttempt.actor===(language.actor||'ai-1');
    const key=same?installAttempt.key:computerKey()||language.installResult?.key||language.key;
    const result=language.installResult?.key===key?language.installResult:null;
    showVoiceInstall(result?language:same&&installAttempt.failure?{...language,installing:'',key,failure:installAttempt.failure}:language,key,saving);
  }
  async function chooseComputer(install){
    const key=install?$('downloadChoice').value:computerKey();if(!key || saving)return;
    if(install)installAttempt={key,locale:pack.locale,actor:pack.actor||'ai-1'};
    saving=true;controls();if(install)showVoiceInstall(pack,key,true);
    try {
      const r=await fetch('/game/voice',{method:'POST',headers:{'content-type':'application/json','x-phone-pair':secret},
        body:JSON.stringify({key,install,locale:pack.locale,character:pack.character,revision:pack.revision,actor:pack.actor})});
      if(!r.ok){const body=await r.json().catch(()=>({}));throw Error(body.error||'Voice download failed. Try again.');}
      pack=await r.json();pendingKey='';rememberSource('computer');saving=false;loadVoices();showVoiceInstall(pack,key);
    }catch(error){saving=false;pendingKey='';loadVoices();$('audioStatus').textContent=t(install?error.message:'Voice unavailable');
      if(install){installAttempt.failure=error.message;installFeedback(pack);}}
  }
  $('voice').onchange=()=>{
    stop();pendingKey=computerKey();
    if(pendingKey){
      if(pack.voices.some(v=>v.key===pendingKey && v.installed))void chooseComputer(false);else controls();
    }else{
      const v=selectedDevice(),loc=currentLocale().replace('_','-').toLowerCase();
      if(v)prefs.deviceVoices={...prefs.deviceVoices,[loc]:deviceId(v)};
      rememberSource('device');controls();
    }
  };
  $('getVoice').onclick=()=>chooseComputer(true);
  $('downloadChoice').onchange=controls;
  $('voiceTest').onclick=()=>speak(t("Move my pawn and take two points. Then it is your turn."));
  $('again').onclick=()=>speak(latest);
  document.addEventListener('click',unlock);document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
  synth?.addEventListener('voiceschanged',loadVoices);loadVoices();
  const announceAnswer=(text,announce,language={},options={})=>{
    const sig=JSON.stringify([currentLocale(),language.key,language.character,language.revision,language.installed,language.installing,language.status,language.failure,language.multiple]);
    if(!saving && (language.revision??0)>=(pack.revision??0) && signature!==sig){
      if(pack.key!==language.key || pack.character!==language.character || pack.locale!==language.locale){stop();pendingKey='';}
      signature=sig;
      if(!pack.full || pack.key!==language.key || pack.revision!==language.revision || pack.installed!==language.installed || pack.multiple!==language.multiple || pack.actor!==language.actor)pack=language;
      else pack={...pack,status:language.status,installing:language.installing,failure:language.failure};
      loadVoices();
    }
    if(!pack.full && !saving)void fetchChoices();
    installFeedback(language);
    latest=text;$('again').disabled=$('voiceTest').disabled || !text;
    if(!text || !announce || document.hidden) return;
    if(prefs.chime&&options.chime!==false)beep();if(prefs.say||options.force)return speak(text);
  };
  announceAnswer.stop=stop;
  announceAnswer.turn=()=>{if(prefs.chime){beep(660);beep(990,.23);}};
  return announceAnswer;
}
