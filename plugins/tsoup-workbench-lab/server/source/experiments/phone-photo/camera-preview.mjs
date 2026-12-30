import {cameraLabel} from '/tsoup/camera-label.js';
import {t,currentLocale} from '/i18n/client.mjs';
export function phoneCameraPreview({post,refresh}){
  const button=document.createElement('button');button.id='openCameraPreview';button.type='button';button.hidden=true;
  document.getElementById('phoneSettings').append(button);
  const dialog=document.createElement('dialog');dialog.id='cameraPreviewDialog';
  dialog.innerHTML='<header><h2 id="cameraPreviewTitle"></h2><button type="button" id="closeCameraPreview"></button></header><label><span id="cameraPreviewLabel"></span><select id="previewCamera"></select><button type="button" id="retryCameraPreview"></button></label><p id="previewCameraDescription" class="hint"></p><div class="preview-image"><img id="liveCameraImage" hidden><p id="cameraPreviewStatus" role="status"></p></div><p id="cameraPreviewHelp" class="hint"></p>';
  document.body.append(dialog);const $=id=>document.getElementById(id),select=$('previewCamera'),image=$('liveCameraImage'),status=$('cameraPreviewStatus');
  let state,request=null,timer,generation=0,url=null,lastFrame=0,waitingSince=0,watchdog,opening=false;
  const slots=c=>(c?.configuredCameras?.length?c.configuredCameras:c?.cameras||[])
    .filter(s=>s.enabled!==false&&(s.role==='table'||s.role==='ai_cards'));
  const mapping=c=>JSON.stringify([c?.revision,slots(c).map(s=>[s.id,s.role,s.owner,s.deviceKey])]);
  const selectedCamera=()=>slots(state?.cameras).find(s=>s.id===select.value);
  function optionLabel(camera){
    const player=id=>state?.players?.opponents?.find(p=>p.id===id)?.name||id.replace('ai-','AI ');
    const role=cameraLabel({...camera,label:''},player),name=cameraLabel(camera,player);
    return t('Camera')+' '+camera.id.split('-').pop()+' · '+role+(name===role?'':' · '+name);
  }
  // Only an explicit selection in the open dialog can show a private hand.
  function chooseTable(previous){
    const tables=slots(state?.cameras).filter(s=>s.role==='table');
    select.value=(tables.find(s=>s.id===previous)||tables[0])?.id||'';
    $('previewCameraDescription').textContent=select.selectedOptions[0]?.textContent||'';
  }
  const olderPlugin=()=>t('An older plugin is running on the computer. Update it and scan the new QR code to view private cameras here.');
  let tableFallback=false,resumePending=false,pendingStart=Promise.resolve();
  const call=(action,data,keepalive=false)=>post('/game/cameras/'+action,{headers:{'content-type':'application/json'},body:JSON.stringify(data),keepalive,signal:AbortSignal.timeout(5000)});
  function clearImage(){image.hidden=true;image.removeAttribute('src');delete image.dataset.camera;delete image.dataset.sequence;if(url)URL.revokeObjectURL(url);url=null;lastFrame=0;}
  function render(){
    button.textContent=t('Cameras · live view');$('cameraPreviewTitle').textContent=t('Set up cameras');$('closeCameraPreview').textContent=t('Done');$('cameraPreviewLabel').textContent=t('Choose a camera');
    image.alt=t('Live camera view');$('cameraPreviewHelp').textContent=tableFallback?olderPlugin():t('One camera at a time, on both screens. Preview stays on your Wi-Fi; it is not saved or sent to the AI.');
    const cams=state?.cameras,options=slots(cams);
    button.hidden=!options.length;select.disabled=!cams?.online||!options.length;$('retryCameraPreview').disabled=false;$('retryCameraPreview').textContent=t('Retry');
    const key=JSON.stringify([options,state?.players,currentLocale()]);
    if(select.dataset.options!==key){
      const previous=select.value,items=options.map(c=>new Option(optionLabel(c),c.id));
      if(!options.some(c=>c.role==='table'))items.unshift(new Option(t('Choose a camera'),''));
      select.replaceChildren(...items);
      if(options.some(c=>c.id===previous))select.value=previous;
      else chooseTable();
      select.dataset.options=key;
    }
    $('previewCameraDescription').textContent=select.selectedOptions[0]?.textContent||'';
    if(dialog.open&&!cams?.online){clearImage();status.textContent=t('Enable cameras on the computer first.');}
  }
  function stop(){tableFallback=false;const old=request;request=null;++generation;clearTimeout(timer);clearInterval(watchdog);clearImage();if(old)void call('previewStop',old,true).catch(()=>{});}
  async function read(serial,failures=0){
    if(serial!==generation||!request||!dialog.open)return;
    let retry=0;
    try{
      const result=await call('previewRead',request);if(serial!==generation)return;
      // The desktop's Open live view button also selects the active stream.
      // Only accept a switch to an enabled camera from the same configuration.
      if(result.cameraId!==select.value){
        clearImage();
        if(!slots(state.cameras).some(s=>s.id===result.cameraId)||state.cameras.revision!==request.cameraRevision){
          stop();status.textContent=t('Choose a camera');return;
        }
        tableFallback=false;select.value=result.cameraId;render();
      }
      if(request.version!==result.version){
        clearImage();delete request.after;request.version=result.version;
      }
      $('retryCameraPreview').hidden=!['error','stalled'].includes(result.status)&&
        !(result.status==='opening'&&performance.now()-waitingSince>6500);
      if(result.status!=='live'){clearImage();status.textContent=t(result.error||({opening:'Opening live view…',paused:'Taking photos for the move…',stalled:'Waiting for a fresh camera frame…'}[result.status]||'Camera preview stopped. Reconnect the camera and try again.'));}
      if(result.status==='error'){stop();return;}
      if(result.status==='live'&&result.image){
        const bytes=Uint8Array.from(atob(result.image),c=>c.charCodeAt(0)),next=URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}));
        const probe=new Image();probe.src=next;
        try{await probe.decode();}catch(e){URL.revokeObjectURL(next);throw e;}
        if(serial!==generation){URL.revokeObjectURL(next);return;}
        const old=url;url=next;image.src=next;image.hidden=false;if(old)URL.revokeObjectURL(old);lastFrame=performance.now();request.after=result.sequence;image.dataset.sequence=String(result.sequence);image.dataset.camera=result.cameraId;status.textContent=t('Live');
      }
    }catch(e){
      if(serial!==generation)return;
      // Only reread the same viewer. Never reclaim a stream that the PC
      // stopped, repeat a capture, or reveal a different assignment.
      if(failures<2&&dialog.open&&!document.hidden&&
        (e instanceof TypeError||['TimeoutError','AbortError','EncodingError'].includes(e.name)||
         ['NETWORK','Direct connection interrupted.','Network request timed out'].includes(e.message))){
        retry=failures+1;clearImage();delete request.after;
        status.textContent=t('Waiting for a fresh camera frame…');
        return;
      }
      stop();status.textContent=t(e.message);$('retryCameraPreview').hidden=false;
    }
    finally{if(serial===generation&&request)timer=setTimeout(()=>read(serial,retry),retry?250*retry:lastFrame?70:160);}
  }
  async function start(){
    if(!dialog.open||document.hidden)return;
    stop();render();$('retryCameraPreview').hidden=true;if(!state?.cameras?.online)return;
    if(!select.value){status.textContent=t('Choose a camera');return;}
    const serial=generation,id=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
    const camera=selectedCamera();if(!camera)return;
    request={id,session:state.matchId,cameraId:camera.id,cameraRevision:state.cameras.revision,
      ...(camera.role==='ai_cards'?{privateOwner:camera.owner,deviceKey:camera.deviceKey}:{})};status.textContent=t('Opening live view…');
    // The host has one viewer. A delayed request must not replace a later
    // selection, even when the user changes cameras several times in a row.
    const begin=async()=>{
      if(serial!==generation)return;
      try{await call('previewStart',request);}
      catch(error){
        if(serial!==generation)return;
        if(camera.role!=='ai_cards'||error.message!=='Choose an enabled table camera.')throw error;
        // A table-only host cannot open this hand. Restore a correctly
        // labelled table feed instead of hiding frames while waiting for a PC.
        chooseTable();const table=selectedCamera();
        if(!table){stop();status.textContent=olderPlugin();return;}
        tableFallback=true;render();
        request={id,session:state.matchId,cameraId:table.id,cameraRevision:state.cameras.revision};
        await call('previewStart',request);
      }
    };
    try{
      const task=pendingStart.then(begin);
      pendingStart=task.catch(()=>{});
      await task;
      if(serial!==generation){void call('previewStop',{id},true).catch(()=>{});return;}
      waitingSince=performance.now();void read(serial);
      watchdog=setInterval(()=>{
        if(lastFrame){
          waitingSince=lastFrame;
          if(performance.now()-lastFrame>2000){clearImage();status.textContent=t('Waiting for a fresh camera frame…');}
        }
      },400);
    }
    catch(e){if(serial===generation){stop();status.textContent=t(e.message);$('retryCameraPreview').hidden=false;}}
  }
  async function open(retry=false){
    if(document.hidden)return;
    if(opening){resumePending=true;return;}
    opening=true;button.disabled=true;stop();const serial=generation;
    if(!dialog.open)dialog.showModal();render();status.textContent=t('Connecting to the camera… Keep the desktop page open.');$('retryCameraPreview').hidden=true;
    try{
      // Restoring a game may precede the handset's next regular state poll.
      // Use the current session before asking the PC for a live view.
      await refresh();if(serial===generation&&dialog.open){if(!retry)chooseTable(select.value);void start();}
    }catch(e){if(serial===generation&&dialog.open){render();status.textContent=t(e.message);$('retryCameraPreview').hidden=false;}}
    finally{
      opening=false;button.disabled=false;
      const resume=resumePending&&serial!==generation;
      resumePending=false;
      if(resume&&dialog.open&&!document.hidden&&!request)void open();
    }
  }
  button.onclick=()=>open();select.onchange=start;$('retryCameraPreview').onclick=()=>open(true);
  $('closeCameraPreview').onclick=()=>dialog.close();dialog.addEventListener('close',stop);dialog.addEventListener('cancel',stop);
  function resume(){if(dialog.open&&!document.hidden&&!request)void open();}
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();else resume();});
  window.addEventListener('pagehide',stop);
  window.addEventListener('pageshow',e=>{if(e.persisted)resume();});
  return {update(next){
    const before=state?.cameras,cams=next.cameras;
    if(state&&state.matchId!==next.matchId){stop();dialog.close();}
    const changed=mapping(before)!==mapping(cams);
    const old=slots(before).find(s=>s.id===select.value);
    const reset=changed||!!before?.online!==!!cams?.online;
    if(reset&&dialog.open&&!opening)stop();
    state=next;render();
    if(reset)chooseTable(old?.role==='table'?old.id:null);
    if(reset&&cams?.online&&dialog.open&&!opening&&!document.hidden)void start();
  }};
}
