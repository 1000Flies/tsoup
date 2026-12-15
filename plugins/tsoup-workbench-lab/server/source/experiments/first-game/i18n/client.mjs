let locale='en-US',messages={};
const textNodes=[],attributes=[];
export function t(value){
  if(typeof value!=='string')return value;
  const key=value.trim();const translated=Object.hasOwn(messages,key)?value.replace(key,()=>messages[key]):value;
  // Display terminology only; keep existing translation keys and protocol fields stable.
  return translated.replace(/Computer \/ webcam microphone/gi,'Webcam microphone').replace(/computer microphone/gi,'webcam microphone')
    .replace(/(?:Μικρόφωνο|μικρόφωνο) υπολογιστή\s*\/\s*webcam/g,'Μικρόφωνο webcam').replace(/μικρόφωνο (?:του )?υπολογιστή/gi,'μικρόφωνο webcam')
    .replace(/\bPhones\b/g,'Smartphones / tablets').replace(/\bphones\b/g,'smartphones / tablets')
    .replace(/\bPhone\b/g,'Smartphone / tablet').replace(/\bphone\b/g,'smartphone / tablet')
    .replace(/κινητ(?:ό|ού|ά|ών)/gi,'smartphone / tablet');
}
export function currentLocale(){return locale;}
export function voiceLabel(voice){
  if(!voice)return t('No active voice');
  return [t(voice.voiceType||'Voice type not specified')+(voice.voiceNumber?' '+voice.voiceNumber:''),voice.voiceTone?t(voice.voiceTone):''].filter(Boolean).join(' · ');
}
export function showVoiceInstall(data,key,pending=false){
  const box=document.getElementById('installBox'),label=document.getElementById('installLabel'),bar=document.getElementById('installBar');
  const stage=data.installing?data.installStage:pending?'runtime':'';
  const failed=data.installResult?.state==='error'&&data.installResult.key===key?data.installResult:null;
  let state=stage,message='',percent=null;
  if(stage==='files'){
    percent=data.transfer;message=t('Downloading voice files…')+(percent==null?'':' '+percent+'%');
    if(percent===100){percent=null;state='activation';message=t('Download complete. Starting the voice…');}
  }else if(stage==='runtime')message=t('Preparing the download and speech software…');
  else if(stage==='activation')message=t('Download complete. Starting the voice…');
  else if(failed || (key===data.key && data.failure)){
    state='error';message=t(failed?.message || data.failure);
    const detail=failed?.detail;
    if(detail)message+=' ('+[detail.step,detail.code??detail.workerError??detail.httpStatus].filter(v=>v!==undefined&&v!=='').join(' / ')+')';
  }else if(key===data.key && data.installed){
    state=data.status==='Voice is ready'?'ready':'activation';
    message=t(state==='ready'?'Installed and ready to play.':'Starting the installed voice…');
  }
  box.hidden=!message;box.dataset.state=state;label.textContent=message;
  bar.hidden=['error','ready'].includes(state);
  if(percent==null)bar.removeAttribute('value');else bar.value=percent;
}
export function downloadVoiceLabel(voice){
  return voice?.engine==='Pocket TTS'?t('Download the six Greek voices'):t('Download voice');
}
export function voiceDownloadSize(voice){
  if(voice.engine==='Pocket TTS'){
    const model=Math.round(voice.bytes/1e6)+' MB '+t('for all six voices');
    return model+(voice.firstSetupGB?' · '+voice.firstSetupGB.toLocaleString(currentLocale())+' GB '+t('disk space on first installation'):' + '+t('speech software'));
  }
  return Math.round(voice.bytes/1e6)+' MB + Piper';
}
function translateLabels(){
  for(const el of document.querySelectorAll('[data-i18n]')){
    const text=t(el.dataset.i18n);if(el.textContent!==text)el.textContent=text;
  }
}
export function languageChanged(next,strings){
  if(!textNodes.length){
    const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    while(walker.nextNode()){
      const node=walker.currentNode;
      if(node.nodeValue.trim() && !node.parentElement.closest('script,style,[data-brand],#welcome'))textNodes.push([node,node.nodeValue]);
    }
    for(const el of document.querySelectorAll('[aria-label],[alt],[placeholder],[title]'))for(const attr of ['aria-label','alt','placeholder','title'])if(el.hasAttribute(attr))attributes.push([el,attr,el.getAttribute(attr)]);
  }
  locale=next;messages=strings;document.documentElement.lang=next;
  document.documentElement.dir=['ar','fa','he','ur','ku-Arab'].includes(next.split('-')[0])?'rtl':'ltr';
  for(const [node,source] of textNodes)if(node.isConnected)node.nodeValue=t(source);
  for(const [el,attr,source] of attributes)if(el.isConnected)el.setAttribute(attr,t(source));
  translateLabels();
}
let loadId=0;
export async function useLocale(next){
  const sequence=++loadId;
  if(messages && Object.keys(messages).length && next===locale){translateLabels();return;}
  const res=await fetch('/i18n/'+encodeURIComponent(next.split('-')[0])+'.json');
  if(!res.ok)throw Error('Language unavailable');
  const strings=await res.json();if(sequence===loadId)languageChanged(next,strings);
}
