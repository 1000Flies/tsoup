import {cameraLabel} from '/tsoup/camera-label.js';
import {t,currentLocale} from '/i18n/client.mjs';
export function phoneCameraPreview({post,refresh}){
  const button=document.createElement('button');button.id='openCameraPreview';button.type='button';button.hidden=true;
  document.getElementById('phoneSettings').append(button);
  const dialog=document.createElement('dialog');dialog.id='cameraPreviewDialog';
  dialog.innerHTML='<header><h2 id="cameraPreviewTitle"></h2><button type="button" id="closeCameraPreview"></button></header><label><span id="cameraPreviewLabel"></span><select id="previewCamera"></select><button type="button" id="retryCameraPreview"></button></label><p id="previewCameraDescription" class="hint"></p><div class="preview-image"><img id="liveCameraImage" hidden><p id="cameraPreviewStatus" role="status"></p></div><p id="cameraPreviewHelp" class="hint"></p>';
  document.body.append(dialog);const $=id=>document.getElementById(id),select=$('previewCamera'),image=$('liveCameraImage'),status=$('cameraPreviewStatus');
  let state,request=null,timer,generation=0,url=null,lastFrame=0,watchdog,opening=false;
  // The controller is visible to the human, including while dealing.
  const slots=c=>(c?.configuredCameras?.length?c.configuredCameras:c?.cameras||[]).filter(s=>s.role==='table');
  const mapping=c=>JSON.stringify([c?.revision,slots(c).map(s=>[s.id,s.role,s.owner])]);
  // Follow the selected view, including its private owner, across PC edits.
  function replacement(old,cams){
    const same=slots(cams).filter(s=>s.role===old.role&&(s.role==='table'||s.owner===old.owner));
    return same.find(s=>s.id===old.id)|| (same.length===1?same[0]:null);
  }
  const call=(action,data,keepalive=false)=>post('/game/cameras/'+action,{headers:{'content-type':'application/json'},body:JSON.stringify(data),keepalive,signal:AbortSignal.timeout(5000)});
  function clearImage(){image.hidden=true;image.removeAttribute('src');delete image.dataset.camera;delete image.dataset.sequence;if(url)URL.revokeObjectURL(url);url=null;lastFrame=0;}
  function render(){
    button.textContent=t('Cameras · live view');$('cameraPreviewTitle').textContent=t('Set up cameras');$('closeCameraPreview').textContent=t('Done');$('cameraPreviewLabel').textContent=t('Choose a camera');
    image.alt=t('Live camera view');$('cameraPreviewHelp').textContent=t('One camera at a time, on both screens. Preview stays on your Wi-Fi; it is not saved or sent to the AI.');
    const cams=state?.cameras,options=slots(cams);
    button.hidden=!options.length;select.disabled=!cams?.online||!options.length;$('retryCameraPreview').disabled=false;$('retryCameraPreview').textContent=t('Retry');
    const key=JSON.stringify([options,state?.players,currentLocale()]);if(select.dataset.options!==key){const previous=select.value;select.replaceChildren(...options.map((c,i)=>new Option(cameraLabel(c,id=>state?.players?.opponents?.find(p=>p.id===id)?.name||id.replace('ai-','AI ')),c.id)));if(options.some(c=>c.id===previous))select.value=previous;select.dataset.options=key;}
    $('previewCameraDescription').textContent=select.selectedOptions[0]?.textContent||'';
    if(dialog.open&&!cams?.online){clearImage();status.textContent=t('Enable cameras on the computer first.');}
  }
  function stop(){const old=request;request=null;++generation;clearTimeout(timer);clearInterval(watchdog);clearImage();if(old)void call('previewStop',old,true).catch(()=>{});}
  async function read(serial){
    if(serial!==generation||!request||!dialog.open)return;
    try{
      const result=await call('previewRead',request);if(serial!==generation)return;
      if(result.cameraId!==select.value||request.version!==result.version){
        clearImage();delete request.after;request.version=result.version;
        select.value=result.cameraId;$('previewCameraDescription').textContent=select.selectedOptions[0]?.textContent||'';
      }
      $('retryCameraPreview').hidden=!['error','stalled'].includes(result.status);
      if(result.status!=='live'){clearImage();status.textContent=t(result.error||({opening:'Opening live view…',paused:'Taking photos for the move…',stalled:'Waiting for a fresh camera frame…'}[result.status]||'Camera preview stopped. Reconnect the camera and try again.'));}
      if(result.status==='error'){stop();return;}
      if(result.status==='live'&&result.image){
        const bytes=Uint8Array.from(atob(result.image),c=>c.charCodeAt(0)),next=URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}));
        const probe=new Image();probe.src=next;
        try{await probe.decode();}catch(e){URL.revokeObjectURL(next);throw e;}
        if(serial!==generation){URL.revokeObjectURL(next);return;}
        const old=url;url=next;image.src=next;image.hidden=false;if(old)URL.revokeObjectURL(old);lastFrame=performance.now();request.after=result.sequence;image.dataset.sequence=String(result.sequence);image.dataset.camera=result.cameraId;status.textContent=t('Live');
      }
    }catch(e){if(serial!==generation)return;stop();status.textContent=t(e.message);$('retryCameraPreview').hidden=false;return;}
    finally{if(serial===generation&&request)timer=setTimeout(()=>read(serial),lastFrame?70:160);}
  }
  async function start(){
    if(!dialog.open||document.hidden)return;
    stop();render();$('retryCameraPreview').hidden=true;if(!state?.cameras?.online)return;
    if(!select.value){status.textContent=t('Choose a camera');return;}
    const serial=generation,id=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
    request={id,session:state.matchId,cameraId:select.value,cameraRevision:state.cameras.revision};status.textContent=t('Opening live view…');
    try{await call('previewStart',request);if(serial===generation){void read(serial);watchdog=setInterval(()=>{if(lastFrame&&performance.now()-lastFrame>2000){clearImage();status.textContent=t('Waiting for a fresh camera frame…');}},400);}}
    catch(e){if(serial===generation){stop();status.textContent=t(e.message);$('retryCameraPreview').hidden=false;}}
  }
  async function open(){
    if(opening||document.hidden)return;
    opening=true;button.disabled=true;stop();const serial=generation;
    if(!dialog.open)dialog.showModal();render();status.textContent=t('Connecting to the camera… Keep the desktop page open.');$('retryCameraPreview').hidden=true;
    try{
      // Restoring a game may precede the handset's next regular state poll.
      // Use the current session before asking the PC for a live view.
      await refresh();if(serial===generation&&dialog.open)void start();
    }catch(e){if(serial===generation&&dialog.open){render();status.textContent=t(e.message);$('retryCameraPreview').hidden=false;}}
    finally{opening=false;button.disabled=false;}
  }
  button.onclick=open;select.onchange=start;$('retryCameraPreview').onclick=open;
  $('closeCameraPreview').onclick=()=>dialog.close();dialog.addEventListener('close',stop);dialog.addEventListener('cancel',stop);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();else if(dialog.open)void open();});window.addEventListener('pagehide',stop);
  return {update(next){
    const before=state?.cameras,cams=next.cameras;
    if(state&&state.matchId!==next.matchId){stop();dialog.close();}
    const changed=mapping(before)!==mapping(cams);
    const old=slots(before).find(s=>s.id===select.value);
    const reset=changed||!!before?.online!==!!cams?.online;
    if(reset&&dialog.open&&!opening)stop();
    state=next;render();
    if(changed&&old){
      select.value=replacement(old,cams)?.id||'';
      $('previewCameraDescription').textContent=select.selectedOptions[0]?.textContent||'';
    }
    if(reset&&cams?.online&&dialog.open&&!opening&&!document.hidden)void start();
  }};
}
