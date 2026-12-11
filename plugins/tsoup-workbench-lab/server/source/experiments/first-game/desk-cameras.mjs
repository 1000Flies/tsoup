import {cameraLabel} from '/tsoup/camera-label.js';
import {t} from '/i18n/client.mjs';
import {wifiCameraSetup} from '/tsoup/wifi-camera-setup.js';

const uuid=()=>crypto.randomUUID().replaceAll('-','');
const errors={NotAllowedError:'Allow camera access in the browser, then try again.',NotFoundError:'Camera not found. Reconnect it or choose another device.',OverconstrainedError:'Camera not found. Reconnect it or choose another device.',NotReadableError:'Camera is busy or unavailable. Close other camera apps and check its USB connection.'};
const deadline=(promise,ms,message)=>{let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),ms);})]).finally(()=>clearTimeout(timer));};
const stopStream=s=>s?.getTracks().forEach(track=>track.stop());

async function previewJpeg(video,track){
  if(track?.readyState!=='live'||track.muted)throw Error('Camera preview stopped. Reconnect the camera and try again.');
  let bitmap;
  try{
    if(typeof ImageCapture==='function')bitmap=await deadline(new ImageCapture(track).grabFrame(),1500,'Waiting for a fresh camera frame…');
    else await deadline(new Promise(resolve=>video.requestVideoFrameCallback?video.requestVideoFrameCallback(resolve):setTimeout(resolve,200)),1500,'Waiting for a fresh camera frame…');
    const width=bitmap?.width||video.videoWidth,height=bitmap?.height||video.videoHeight;
    if(!width||!height)throw Error('Waiting for a fresh camera frame…');
    const scale=Math.min(1,960/width,540/height),canvas=document.createElement('canvas');canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
    canvas.getContext('2d').drawImage(bitmap||video,0,0,canvas.width,canvas.height);
    const base64=canvas.toDataURL('image/jpeg',.65).split(',')[1];return {base64,capturedAt:new Date().toISOString()};
  }finally{bitmap?.close();}
}

async function jpegFrom(video,track){
  let bitmap;
  try{
    if(track.readyState!=='live'||track.muted)throw Error('Camera disconnected. Reconnect it and enable cameras again.');
    if(typeof ImageCapture==='function'){
      try{bitmap=await deadline(new ImageCapture(track).grabFrame(),2500,'Camera did not deliver a new frame.');}catch{}
    }
    if(!bitmap){
      await deadline(new Promise((resolve,reject)=>{
        if(video.requestVideoFrameCallback){const id=video.requestVideoFrameCallback(resolve);setTimeout(()=>video.cancelVideoFrameCallback(id),2500);}
        else{const time=video.currentTime;const check=setInterval(()=>{if(video.currentTime>time&&video.readyState>=2){clearInterval(check);resolve();}},30);setTimeout(()=>{clearInterval(check);reject(Error('Camera did not deliver a new frame.'));},2500);}
      }),2600,'Camera did not deliver a new frame.');
    }
    const source=bitmap||video,width=bitmap?.width||video.videoWidth,height=bitmap?.height||video.videoHeight;
    if(!width||!height)throw Error('Camera did not deliver a new frame.');
    const capturedAt=new Date().toISOString();
    {
      const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
      canvas.getContext('2d').drawImage(source,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.8));
      if(blob&&blob.size<=4*1024*1024){
        const base64=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=reject;r.readAsDataURL(blob);});
        return {base64,capturedAt,width,height,blob};
      }
    }
    throw Error('Camera photo is too large.');
  }finally{bitmap?.close();}
}

export function desktopCameras({post}){
  const $=id=>document.getElementById(id),owner=uuid(),rows=[],streams=new Map();
  const inventory=document.createElement('section'),inventoryText=document.createElement('p'),refresh=document.createElement('button');
  inventory.id='cameraInventory';inventoryText.id='connectedCameraNames';inventoryText.setAttribute('role','status');refresh.id='cameraRefresh';refresh.type='button';
  inventory.append(inventoryText,refresh);$('cameraSlots').before(inventory);refresh.onclick=()=>discover();
  let config={revision:0,slots:[],preset:{slots:[]}},devices=[],active=false,working=false,epoch=0,timer,polling=false,processing=false,error='',notice='',activity='',liveState,enumeration=0,deviceTimer,accessNeeded=false;
  let wanted=localStorage.getItem('tsoup-cameras-enabled')==='1',recoveryTimer,permissionBlocked=false;
  let previewId=null,releasedAt=0,priming=null,warming=false,parallel=false;
  let remotePreview=null,appliedPreview=null,streamingPreview=false,previewTask=null;
  const enabledSlots=()=>config.slots.filter(s=>s.enabled);
  function recoverSoon(ms=2000){
    clearTimeout(recoveryTimer);if(!wanted||permissionBlocked)return;
    recoveryTimer=setTimeout(async()=>{
      if(!wanted||permissionBlocked)return;
      if(working||processing||warming){recoverSoon();return;}
      if(active&&readyIds().length===config.slots.filter(s=>s.enabled).length)return;
      try{
        await enumerate();
        if(config.slots.some(s=>s.enabled&&devices.some(d=>d.deviceId===s.deviceId&&d.present)))await start(true);
      }catch{}
      if(wanted&&(!active||readyIds().length<config.slots.filter(s=>s.enabled).length))recoverSoon(8000);
    },ms);
  }
  const label=(tag,text)=>{const e=document.createElement(tag);e.textContent=t(text);return e;};
  let players=null;let wifiDevices=[],wifiSignature='';const isWifi=s=>s?.deviceId?.startsWith('wifi:');
  const wifiUI=wifiCameraSetup({before:$('cameraSlots'),post,onChange:async()=>{await enumerate();render();}});
  const previewHelp=label('p','Choose Live preview on a camera to position it. Other images are still setup photos. You can also choose a live view on your phone.');previewHelp.className='hint';$('cameraSlots').before(previewHelp);
  for(let i=1;i<=4;i++){
    const id='camera-'+i,box=document.createElement('article');box.className='camera-slot';box.dataset.camera=id;
    const heading=document.createElement('h2'),enable=document.createElement('input');enable.type='checkbox';enable.checked=false;
    const enabledLabel=document.createElement('label');enabledLabel.className='camera-enable';enabledLabel.append(enable,heading);
    const device=document.createElement('select'),role=document.createElement('select'),name=document.createElement('input'),handOwner=document.createElement('select');name.maxLength=80;
    handOwner.dataset.field='hand-owner';handOwner.required=true;handOwner.append(new Option(t('Choose an opponent'),''),new Option('AI 1','ai-1'),new Option('AI 2','ai-2'),new Option('AI 3','ai-3'));handOwner.value='';
    const ownerLabel=label('label','Private hand belongs to *');ownerLabel.className='field';ownerLabel.append(handOwner);ownerLabel.hidden=true;
    const video=document.createElement('video');video.autoplay=true;video.muted=true;video.playsInline=true;video.setAttribute('aria-label',t('Camera preview'));
    const still=document.createElement('img');still.className='camera-still';still.alt=t('Last camera photo');still.hidden=true;
    const badge=document.createElement('strong');badge.className='camera-live-badge';badge.hidden=true;
    const preview=document.createElement('button');preview.type='button';preview.className='button primary camera-preview';preview.dataset.action='preview';
    const status=document.createElement('p');status.className='hint';status.setAttribute('role','status');
    const deviceLabel=label('label','Camera device *'),roleLabel=label('label','Camera looks at *'),nameLabel=label('label','Name (optional)');
    for(const item of [deviceLabel,roleLabel,nameLabel])item.className='field';deviceLabel.append(device);roleLabel.append(role);nameLabel.append(name);
    const fields=document.createElement('div');fields.className='camera-fields';fields.append(roleLabel,ownerLabel,nameLabel);
    box.append(enabledLabel,preview,badge,video,still,status,deviceLabel,fields);$('cameraSlots').append(box);
    role.append(new Option(t('Table'),'table'),new Option(t('AI cards'),'ai_cards'));role.value=i===2?'ai_cards':'table';
    const row={id,box,heading,enable,device,role,handOwner,ownerLabel,name,video,still,preview,badge,status,error:'',verified:false,photo:null,verifiedDeviceId:null,frameAt:0,videoTime:-1};rows.push(row);
    preview.onclick=()=>showPreview(row);
    device.onchange=()=>{releaseStreams();row.enable.checked=!!row.device.value;row.error='';row.verified=false;row.photo=null;if(row.previewUrl)URL.revokeObjectURL(row.previewUrl);row.previewUrl=null;row.still.removeAttribute('src');render();};enable.onchange=render;name.oninput=render;role.onchange=render;handOwner.onchange=render;
  }
  function selected(){return rows.filter(r=>r.device.value).map(r=>({id:r.id,deviceId:r.device.value,role:r.role.value,...(r.role.value==='ai_cards'?{owner:players?.count>1?r.handOwner.value:'ai-1'}:{}),label:r.name.value.trim(),enabled:r.enable.checked}));}
  function fillDevices(){
    for(const r of rows){
      const value=r.device.options.length?r.device.value:config.slots.find(s=>s.id===r.id)?.deviceId||'';
      const options=[new Option(t('Not assigned'),'')];for(const [i,d]of devices.entries())options.push(new Option((d.label||t('Camera')+' '+(i+1))+(d.present===false?' · '+t('Not currently detected'):''),d.deviceId));
      if(value&&!devices.some(d=>d.deviceId===value)){const missing=new Option(t('Camera not connected'),value);missing.disabled=true;options.push(missing);}
      r.device.replaceChildren(...options);r.device.value=value;
    }
  }
  function render(){
    const connected=devices.filter(d=>d.present!==false&&!d.deviceId.startsWith('wifi:'));
    const caption=document.createElement('span');caption.id='connectedCameraCaption';caption.textContent=t('Connected computer cameras')+': ';
    inventoryText.replaceChildren(caption,document.createTextNode(connected.length?connected.map((d,i)=>d.label||t('Camera')+' '+(i+1)).join(' · '):t('No cameras detected')));
    refresh.textContent=t('Refresh cameras');refresh.disabled=working||processing||warming;
    for(const r of rows){
      const present=devices.some(d=>d.deviceId===r.device.value&&d.present!==false);
      if(!present){if(r.enable.checked&&wanted)r.reconnectEnable=true;r.enable.checked=false;}
      else if(r.reconnectEnable&&wanted){r.enable.checked=true;r.reconnectEnable=false;}
    }
    const locked=working||active;
    const missingOwner=selected().some(s=>s.enabled&&s.role==='ai_cards'&&players?.count>1&&!s.owner);
    const selectedCount=selected().filter(s=>s.enabled).length,readyCount=readyIds().length;
    const expectedCount=active?enabledSlots().length:selectedCount;
    $('cameraDiscover').disabled=working||processing||warming;$('cameraDiscover').hidden=!accessNeeded;$('cameraDiscover').textContent=t('Allow camera access');
    $('cameraSave').disabled=missingOwner||working||processing||warming||!selectedCount;$('cameraLoad').disabled=locked||processing||warming||!config.preset?.slots.length;
    $('cameraStart').disabled=missingOwner||working||processing||warming||!selectedCount||!selected().filter(s=>s.enabled).every(s=>devices.some(d=>d.deviceId===s.deviceId))||(active&&readyCount===selectedCount);
    $('cameraStart').textContent=t(active?'Retry unavailable cameras':'Enable cameras');
    $('cameraStop').disabled=!active&&!working&&!previewId;
    $('cameraStatus').textContent=missingOwner?t('Choose the owner of each private camera.'):error?t(error):working||processing?t(activity||'Opening cameras…'):active?t(expectedCount>0&&readyCount===expectedCount?(parallel?'Cameras ready. Photos are taken together when you send.':'Cameras ready. Photos are taken one at a time when you send.'):'Some cameras are unavailable. You can continue without these photos.'):t(notice||'Cameras are optional. You can play with photos from your phone.');
    $('cameraStatus').dataset.error=String(!!error);
    const assigned=rows.filter(r=>devices.some(d=>d.deviceId===r.device.value));
    const spare=devices.filter(d=>!assigned.some(r=>r.device.value===d.deviceId));
    const empty=rows.filter(r=>!assigned.includes(r));
    for(const [i,r]of rows.entries()){
      const present=devices.some(d=>d.deviceId===r.device.value&&d.present!==false);
      const available=present||empty.indexOf(r)<spare.length;
      r.box.dataset.available=String(available);r.box.dataset.connected=String(present);
      r.heading.textContent=cameraLabel({label:r.name.value,role:r.role.value,owner:players?.count>1?r.handOwner.value:'ai-1'},id=>players?.opponents?.find(p=>p.id===id)?.name||id.replace('ai-','AI '));r.device.disabled=locked||!available;
      r.role.disabled=r.name.disabled=r.enable.disabled=r.handOwner.disabled=locked||!present;
      if(players?.opponents?.length&&!players.opponents.some(p=>p.id===r.handOwner.value))r.handOwner.value='';
      r.ownerLabel.hidden=r.role.value!=='ai_cards'||!(players?.count>1);
      for(const option of r.handOwner.options){if(!option.value){option.textContent=t('Choose an opponent');continue;}const p=players?.opponents.find(p=>p.id===option.value);option.disabled=!p;option.hidden=!p;option.textContent=option.value.replace('ai-','AI ')+(p?.name?' · '+p.name:'');}
      for(const o of r.role.options)o.textContent=t(o.value==='table'?'Table':'AI cards');
      r.name.placeholder=t(r.role.value==='table'?'e.g. Left side of table':'e.g. Opponent hand');
      const stream=streams.get(r.id),track=stream?.getVideoTracks()[0],settings=track?.getSettings();
      const wireless=r.device.value.startsWith('wifi:'),showing=(!!stream||wireless)&&previewId===r.id,live=showing&&(wireless||track?.readyState==='live'&&!track.muted)&&performance.now()-r.frameAt<1800;
      r.video.hidden=wireless||!showing||!present;r.still.hidden=!present||(!wireless&&previewId===r.id)||!r.photo;r.box.dataset.role=r.role.value;
      r.badge.hidden=!showing&&!r.photo;r.badge.dataset.live=String(live);r.badge.textContent=t(showing?(live?'Live':'Waiting for a fresh camera frame…'):'Still image · not live');
      r.preview.disabled=working||processing||warming||!r.device.value||!present;
      r.preview.textContent=t(previewId===r.id?'Stop preview':'Open live view');
      const dimensions=track?.readyState==='live'?settings:r.photo;
      r.name.placeholder=cameraLabel({role:r.role.value,owner:players?.count>1?r.handOwner.value:'ai-1'},id=>players?.opponents?.find(p=>p.id===id)?.name||id.replace('ai-','AI '));
      r.status.textContent=!available||r.device.value&&!present?t('Camera not connected'):r.error?t(r.error):dimensions?(r.role.value==='ai_cards'?t('Private AI cards'):t('Table'))+' · '+(dimensions.width||r.video.videoWidth)+' × '+(dimensions.height||r.video.videoHeight)+' · '+t(showing?(live?'Live preview':'Waiting for a fresh camera frame…'):r.photo?.kind==='capture'?'Last captured photo':'Setup photo'):t(r.device.value?(r.enable.checked?'Ready to enable':'Disabled'):'Not assigned');
    }
    const ready=active||working?active&&!working&&selectedCount>0&&readyCount===selectedCount&&liveState?.ready:liveState?.ready;
    if(liveState)$('cameraSummary').textContent=liveState.count?liveState.count+' · '+t(ready?'Ready':'Needs activation'):t('Optional');
    document.dispatchEvent(new Event('camera-settings-change'));
  }
  async function enumerate(){
    const serial=++enumeration,found=(await navigator.mediaDevices?.enumerateDevices()||[]).filter(d=>d.kind==='videoinput'&&d.deviceId);
    if(serial!==enumeration)return;
    const wireless=await post('/pc/wifi-cameras/list').then(r=>r.devices).catch(()=>wifiDevices);if(serial!==enumeration)return;
    wifiDevices=wireless;wifiSignature=JSON.stringify(wifiDevices);devices=[...found.map(d=>({deviceId:d.deviceId,label:d.label||'',present:true})),...wifiDevices].slice(0,32);wifiUI.update(wifiDevices);
    if(!devices.length&&!working&&!processing){notice='No cameras connected. Connect a camera or continue with phone photos.';error='';}
    for(const r of rows)if(r.device.value&&!devices.some(d=>d.deviceId===r.device.value)){
      r.verified=false;r.photo=null;if(r.previewUrl)URL.revokeObjectURL(r.previewUrl);r.previewUrl=null;r.still.removeAttribute('src');
      stopStream(streams.get(r.id));streams.delete(r.id);r.video.srcObject=null;if(previewId===r.id)previewId=null;
    }
    fillDevices();
  }
  function reportDiscovery(failure){
    // Local diagnostics contain labels, never images or persistent device IDs.
    void post('/pc/cameras/discovery',{devices:devices.filter(d=>d.present).map(d=>d.label||'Unnamed camera'),error:failure?.name||null}).catch(()=>{});
  }
  async function discover(){
    if(!navigator.mediaDevices?.getUserMedia){error='Open the desktop page on this computer to use cameras.';render();return;}
    if(working||processing||warming)return;
    const serial=epoch;working=true;error='';notice='';activity='Finding cameras…';accessNeeded=false;render();
    let temporary,failure,probeExpired=false;
    try{
      // Discovery must never depend on opening the browser's default camera.
      // With permission already granted, enumeration is all that is needed.
      await enumerate();if(serial!==epoch)return;
      const local=devices.filter(d=>!d.deviceId.startsWith('wifi:'));
      if(!active&&(!local.length||!local.some(d=>d.label))){
        activity='Allow camera access in the browser…';render();
        const request=navigator.mediaDevices.getUserMedia({video:true,audio:false});request.then(s=>{if(probeExpired||serial!==epoch)stopStream(s);},()=>{});
        try{temporary=await deadline(request,30000,'Camera permission is still pending. Allow access, then try again.');}
        catch(e){failure=e;}
        finally{probeExpired=true;stopStream(temporary);}
        // Permission can reveal devices even when the default camera cannot
        // produce a stream. Always refresh the list after success OR failure.
        if(serial!==epoch)return;await enumerate();
      }
      if(serial!==epoch)return;
      if(devices.length){
        notice=failure?'Cameras are listed below. Choose the devices to use; they will be checked when enabled.':'Cameras found. Choose each device and its role below.';
        if(failure?.name==='NotAllowedError')error=errors.NotAllowedError;
      }else error=failure?.name==='NotAllowedError'?errors.NotAllowedError:'No cameras connected. Connect a camera or continue with phone photos.';
      accessNeeded=failure?.name==='NotAllowedError'||devices.some(d=>!d.label)||!!failure&&!devices.length&&failure.name!=='NotFoundError';
    }catch(e){failure=e;if(serial===epoch)error=errors[e.name]||e.message;}
    finally{stopStream(temporary);if(serial===epoch){working=false;activity='';reportDiscovery(failure);render();}}
  }
  async function save(){config=await post('/pc/cameras/configure',{revision:config.revision,slots:selected()});}
  function releaseStreams(){
    if(streams.size)releasedAt=performance.now();
    for(const stream of streams.values())stopStream(stream);streams.clear();previewId=null;
    for(const r of rows)r.video.srcObject=null;
  }
  async function stop(remember=true){
    const serial=++epoch;active=false;parallel=false;working=true;clearTimeout(timer);
    remotePreview=null;appliedPreview=null;
    if(liveState)liveState={...liveState,count:0,cameras:[],online:false,ready:false};
    if(remember){wanted=false;for(const r of rows)r.reconnectEnable=false;clearTimeout(recoveryTimer);localStorage.removeItem('tsoup-cameras-enabled');error='';notice='Cameras are optional. You can play with photos from your phone.';}
    releaseStreams();for(const r of rows){r.error='';r.verified=false;}
    render();await post('/pc/cameras/stop',{owner}).catch(()=>{});if(serial===epoch)working=false;render();
  }
  function readyIds(){return rows.filter(r=>r.verified&&!r.error&&enabledSlots().some(s=>s.id===r.id&&s.deviceId===r.verifiedDeviceId&&devices.some(d=>d.deviceId===s.deviceId&&d.present))).map(r=>r.id);}
  const pollBody=()=>({owner,ready:readyIds(),mode:parallel?'parallel':'sequential',previewVersion:remotePreview?.version});
  async function poll(){
    if(!active||polling)return;polling=true;const serial=epoch;
    try{
      // Keep the opted-in assignments visible even if every device is unplugged.
      // Empty readiness allows text/phone-only play and reports the missing views;
      // only an explicit Stop cameras removes the rig from the controller.
      const result=await post('/pc/cameras/poll',{...pollBody(),wait:true});if(serial!==epoch)return;liveState=result;
      const previousPreview=remotePreview;remotePreview=result.preview||null;
      if(previousPreview&&!remotePreview&&previewId===previousPreview.cameraId&&!working&&!processing){if(parallel)previewId=null;else releaseStreams();appliedPreview=null;void primeWarm();}
      if(result.job&&!processing&&!working){
        processing=true;
        // Keep the owner lease alive while four cameras are opened in turn.
        let renewing=false;
        const heartbeat=setInterval(async()=>{if(renewing||serial!==epoch||!active)return;renewing=true;try{await post('/pc/cameras/poll',pollBody());}catch{}finally{renewing=false;}},2000);
        try{
          await previewTask;await priming;if(serial!==epoch)return;
          previewId=null;appliedPreview=null;
          const photos=[],failed=[];
          if(parallel&&!result.job.slots.every(s=>isWifi(s)||streams.get(s.id)?.getVideoTracks().some(t=>t.readyState==='live'&&!t.muted))){parallel=false;releaseStreams();}
          // The ready camera is photographed AFTER the request. No cached still
          // is submitted. Reorder only capture; preserve configured order below.
          const ordered=[...result.job.slots].sort((a,b)=>Number(streams.has(b.id))-Number(streams.has(a.id)));
          if(parallel){
            activity='Taking camera photos…';render();
            const batch=await Promise.allSettled(ordered.map(async s=>({cameraId:s.id,...await takePhoto(s,serial,'capture',false,true)})));
            for(const [index,r]of batch.entries()){if(r.status==='fulfilled')photos.push(r.value);else if(result.job.trigger==='automatic')failed.push(ordered[index].id);else throw r.reason;}
          }
          else for(const [index,s]of ordered.entries()){
             activity=t('Taking camera photo')+' '+(index+1)+' / '+result.job.slots.length;render();
             try{photos.push({cameraId:s.id,...await takePhoto(s,serial,'capture',false,ordered.length===1)});}catch(e){if(result.job.trigger!=='automatic')throw e;failed.push(s.id);}
           }
          photos.sort((a,b)=>result.job.slots.findIndex(s=>s.id===a.cameraId)-result.job.slots.findIndex(s=>s.id===b.cameraId));
          if(serial===epoch)await post('/pc/cameras/complete',{owner,id:result.job.id,photos,failed});
        }catch(e){if(serial===epoch){parallel=false;releaseStreams();error=e.message;await post('/pc/cameras/complete',{owner,id:result.job.id,error:true}).catch(()=>{});}}
        finally{clearInterval(heartbeat);processing=false;activity='';if(serial===epoch){if(readyIds().length<enabledSlots().length)recoverSoon();else void primeWarm();}}
      }
      render();
    }catch(e){if(serial===epoch&&active){error=e.message;await stop(false);recoverSoon();}}
    finally{polling=false;if(active)timer=setTimeout(poll,10);}
  }
  async function openCamera(s,serial){
    // MediaStreamTrack.stop() returns before some Windows USB drivers release
    // their reservation. A short handover avoids opening the next device early.
    const handover=200-(performance.now()-releasedAt);if(handover>0)await new Promise(resolve=>setTimeout(resolve,handover));
    // Do not lower resolution to fit simultaneous USB streams. Retain at least
    // the individually verified dimensions when probing or reopening a device.
    const row=rows.find(r=>r.id===s.id),baseline=row?.verifiedDeviceId===s.deviceId?row.photo:null;
    const width={ideal:3840,...(baseline?{min:baseline.width}:{})},height={ideal:2160,...(baseline?{min:baseline.height}:{})};
    const modes=[{width,height,frameRate:{ideal:30}},{width,height,frameRate:{ideal:15}}];
    for(const [index,mode]of modes.entries()){
      if(serial!==epoch)throw new DOMException('Camera activation cancelled','AbortError');
      let expired=false;
      const request=navigator.mediaDevices.getUserMedia({video:{deviceId:{exact:s.deviceId},...mode},audio:false});
      request.then(stream=>{if(expired||serial!==epoch)stopStream(stream);},()=>{});
      try{return await deadline(request,8000,'Camera did not start. Reconnect it and retry this camera.');}
      catch(e){
        expired=true;
        if(serial!==epoch||index===modes.length-1||!['NotReadableError','OverconstrainedError','AbortError'].includes(e.name))throw e;
        await new Promise(resolve=>setTimeout(resolve,400));
      }
    }
  }
  async function ensureStream(s,serial,coexist=false){
    if(serial!==epoch)throw new DOMException('Camera activation cancelled','AbortError');
    const row=rows.find(r=>r.id===s.id),existing=streams.get(s.id);
    if(existing?.getVideoTracks().some(t=>t.readyState==='live'&&!t.muted))return existing;
    if(!coexist)releaseStreams();const started=performance.now(),stream=await openCamera(s,serial);
    if(serial!==epoch){stopStream(stream);throw new DOMException('Camera activation cancelled','AbortError');}
    streams.set(s.id,stream);row.video.srcObject=stream;row.error='';row.frameAt=0;row.videoTime=-1;
    const track=stream.getVideoTracks()[0];
    track.onended=()=>{if(streams.get(s.id)!==stream)return;row.error='Camera interrupted. Reconnecting automatically…';row.verified=false;render();recoverSoon();};
    try{await deadline(row.video.play(),4000,'Camera did not deliver a new frame.');if(serial!==epoch)throw new DOMException('Camera activation cancelled','AbortError');}
    catch(e){stopStream(stream);if(streams.get(s.id)===stream){streams.delete(s.id);row.video.srcObject=null;}throw e;}
    row.openCost=performance.now()-started;return stream;
  }
  function primeWarm(){
    if(priming||parallel||!active||!wanted||working||processing||previewId||remotePreview)return priming;
    const candidates=enabledSlots().filter(s=>!isWifi(s)&&readyIds().includes(s.id)).sort((a,b)=>(rows.find(r=>r.id===b.id)?.openCost||0)-(rows.find(r=>r.id===a.id)?.openCost||0));
    const target=candidates[0];if(!target||streams.get(target.id)?.getVideoTracks().some(t=>t.readyState==='live'&&!t.muted))return null;
    const serial=epoch;warming=true;render();
    const task=(async()=>{try{await ensureStream(target,serial);}catch(e){if(serial===epoch){const r=rows.find(r=>r.id===target.id);r.error=errors[e.name]||e.message;r.verified=false;recoverSoon();}}finally{warming=false;priming=null;render();}})();
    priming=task;return task;
  }
  async function checkParallel(serial){
    activity='Checking whether cameras can work together…';render();
    try{
      for(const s of enabledSlots().filter(s=>!isWifi(s)))await ensureStream(s,serial,true);
      // Successful opening alone is not enough: all selected sources must
      // deliver fresh, full-resolution frames while the others remain open.
      for(let pass=0;pass<2;pass++){
        for(const s of enabledSlots().filter(s=>!isWifi(s))){
          const r=rows.find(r=>r.id===s.id),track=streams.get(s.id).getVideoTracks()[0];
          const p=await jpegFrom(r.video,track);
          if(p.width<r.photo.width||p.height<r.photo.height)throw Error('Parallel capture changed resolution');
        }
      }
      if(serial!==epoch)return false;parallel=true;return true;
    }catch{if(serial===epoch){parallel=false;releaseStreams();}return false;}
  }
  async function takePhoto(s,serial,kind,keepPreview=false,keepWarm=false){
    const row=rows.find(r=>r.id===s.id);let stream;
    try{
      if(isWifi(s)){
        const photo=await post('/pc/wifi-cameras/capture',{deviceId:s.deviceId,preview:kind==='preview'});
        if(serial!==epoch)throw new DOMException('Camera activation cancelled','AbortError');
        const blob=new Blob([Uint8Array.from(atob(photo.base64),c=>c.charCodeAt(0))],{type:'image/jpeg'});
        if(row.previewUrl)URL.revokeObjectURL(row.previewUrl);row.previewUrl=URL.createObjectURL(blob);row.still.src=row.previewUrl;
        if(kind!=='preview'||!row.photo)row.photo={width:photo.width,height:photo.height,capturedAt:photo.capturedAt,kind};
        row.frameAt=performance.now();row.verified=true;row.verifiedDeviceId=s.deviceId;row.error='';if(keepPreview)previewId=s.id;return photo;
      }
      stream=await ensureStream(s,serial);
      if(serial!==epoch)throw new DOMException('Camera activation cancelled','AbortError');
      row.error='';render();
      const track=stream.getVideoTracks()[0];
      const {blob,...photo}=await deadline(jpegFrom(row.video,track),5500,'Camera did not deliver a new frame.');
      if(serial!==epoch)throw new DOMException('Camera activation cancelled','AbortError');
      row.photo={width:photo.width,height:photo.height,capturedAt:photo.capturedAt,kind};
      if(row.previewUrl)URL.revokeObjectURL(row.previewUrl);
      row.previewUrl=URL.createObjectURL(blob);row.still.src=row.previewUrl;
      await row.still.decode().catch(()=>{});
      if(serial!==epoch)throw new DOMException('Camera activation cancelled','AbortError');
      row.verified=true;row.verifiedDeviceId=s.deviceId;row.error='';
      if(keepPreview)previewId=s.id;
      return photo;
    }catch(e){
      if(serial===epoch){row.error=errors[e.name]||e.message;row.verified=false;if(e.name==='NotAllowedError')permissionBlocked=true;}
      throw e;
    }finally{
      if((!keepWarm&&!keepPreview)||serial!==epoch||row.error){if(stream?.getTracks().some(t=>t.readyState==='live'))releasedAt=performance.now();stopStream(stream);if(streams.get(s.id)===stream){streams.delete(s.id);row.video.srcObject=null;}}
      render();
    }
  }
  async function showPreview(row,remote=false){
    if(working||processing||warming||!row.device.value||!devices.some(d=>d.deviceId===row.device.value))return;
    const closing=previewId===row.id&&!remote;
    if(!remote&&active&&remotePreview){remotePreview=await post('/pc/cameras/previewSwitch',{owner,cameraId:closing?null:row.id}).catch(()=>null);appliedPreview=null;}
    if(closing){if(parallel)previewId=null;else releaseStreams();render();void primeWarm();return;}
    if(previewId===row.id&&(isWifi(selected().find(s=>s.id===row.id))||streams.get(row.id)?.getVideoTracks().some(t=>t.readyState==='live'&&!t.muted)))return;
    const serial=epoch;working=true;error='';activity='Opening camera preview…';render();
    try{await takePhoto(selected().find(s=>s.id===row.id),serial,'setup',true);}
    catch(e){if(serial===epoch)error=errors[e.name]||e.message;}
    finally{if(serial===epoch){working=false;activity='';render();if(!remote&&!row.video.hidden)row.box.scrollIntoView({block:'start'});}}
  }
  async function streamPreview(){
    if(!remotePreview||!active||working||processing||warming||streamingPreview)return;
    const command=remotePreview,serial=epoch;streamingPreview=true;
    try{
      const row=rows.find(r=>r.id===command.cameraId);if(!row)throw Error('Choose an enabled camera.');
      if(appliedPreview!==command.version||previewId!==row.id){await showPreview(row,true);appliedPreview=command.version;}
      if(serial!==epoch||remotePreview?.version!==command.version||processing)return;
      const slot=selected().find(s=>s.id===row.id);const frame=isWifi(slot)?await takePhoto(slot,serial,'preview',true):await previewJpeg(row.video,streams.get(row.id)?.getVideoTracks()[0]);
      if(serial!==epoch||remotePreview?.version!==command.version||processing)return;
      row.frameAt=performance.now();await post('/pc/cameras/previewFrame',{owner,...command,...frame});
    }catch{if(serial===epoch&&remotePreview?.version===command.version)await post('/pc/cameras/previewFrame',{owner,...command,error:true}).catch(()=>{});}
    finally{streamingPreview=false;}
  }
  const previewTimer=setInterval(()=>{
    if(previewId){const row=rows.find(r=>r.id===previewId);if(row.video.currentTime!==row.videoTime&&row.video.readyState>=2){row.videoTime=row.video.currentTime;row.frameAt=performance.now();}render();}
    if(previewId&&!remotePreview&&!working&&!processing&&!warming&&!streamingPreview){
      const slot=selected().find(s=>s.id===previewId);
      if(isWifi(slot)){streamingPreview=true;const task=takePhoto(slot,epoch,'preview',true).catch(e=>{error=e.message;previewId=null;}).finally(()=>{streamingPreview=false;render();});previewTask=task;return;}
    }
    if(!streamingPreview){const task=streamPreview();previewTask=task;void task.finally(()=>{if(previewTask===task)previewTask=null;});}
  },180);
  async function start(auto=false){
    if(working||processing||warming)return;
    if(!auto){wanted=true;permissionBlocked=false;}clearTimeout(recoveryTimer);
    const serial=++epoch;working=true;error='';notice='';activity='';render();
    let openingRow;
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw Error('Open the desktop page on this computer to use cameras.');
      const testTogether=!active||readyIds().length<enabledSlots().length;
      if(!active){
        parallel=false;
        if(!auto)await save();
        if(serial!==epoch)return;
        await post('/pc/cameras/claim',{owner,revision:config.revision});
        if(serial!==epoch){await post('/pc/cameras/stop',{owner}).catch(()=>{});return;}
        active=true;void poll();
      }
      await enumerate();
      if(serial!==epoch)return;
      releaseStreams();
      for(const [index,s]of enabledSlots().entries()){
        if(readyIds().includes(s.id))continue;
        const row=rows.find(r=>r.id===s.id);openingRow=row;
        activity=t('Checking camera')+' '+(index+1)+' / '+enabledSlots().length;row.error='';row.verified=false;render();
        try{
          await takePhoto(s,serial,'setup',false,true);
          if(serial!==epoch)return;
        }catch(e){
          if(serial!==epoch)return;
          if(e.name==='NotAllowedError')permissionBlocked=true;
          stopStream(streams.get(s.id));streams.delete(s.id);row.video.srcObject=null;row.error=errors[e.name]||e.message;
        }
        render();
      }
      if(serial!==epoch)return;
      const failed=rows.filter(r=>r.error&&config.slots.some(s=>s.id===r.id&&s.enabled));
      if(failed.length)error=failed.map(r=>(r.name.value.trim()||devices.find(d=>d.deviceId===r.device.value)?.label||r.heading.textContent)+': '+t(r.error)).join(' · ');
      if(!failed.length&&testTogether)await checkParallel(serial);
      if(serial!==epoch)return;
      if(readyIds().length){
        // Publish readiness before the UI invites the handset to send. A previous
        // activation's cached "Ready" must not survive stop/start or a retry.
        const state=await post('/pc/cameras/poll',pollBody());
        if(serial!==epoch)return;
        liveState=state;localStorage.setItem('tsoup-cameras-enabled','1');
      }
      else{active=false;clearTimeout(timer);await post('/pc/cameras/stop',{owner}).catch(()=>{});}
    }catch(e){if(serial===epoch){
      const detail=errors[e.name]||e.message;
      error=openingRow?(openingRow.name.value.trim()||devices.find(d=>d.deviceId===openingRow.device.value)?.label||openingRow.heading.textContent)+': '+t(detail):detail;
      await stop(false);if(openingRow)openingRow.error=detail;
    }}
    finally{if(serial===epoch){working=false;activity='';}render();if(wanted&&readyIds().length<config.slots.filter(s=>s.enabled).length)recoverSoon(8000);else void primeWarm();}
  }
  $('cameraDiscover').onclick=discover;$('cameraStart').onclick=()=>start();$('cameraStop').onclick=()=>stop();
  $('cameraSave').onclick=async()=>{working=true;error='';render();try{config=await post('/pc/cameras/savePreset',{slots:selected()});notice='Camera settings saved. Load them when setting up another match.';}catch(e){error=e.message;}finally{working=false;render();}};
  $('cameraLoad').onclick=async()=>{
    if(working||active||processing||warming)return;working=true;error='';render();
    try{config=await post('/pc/cameras/config');await enumerate();applySlots(config.preset?.slots||[],true);const missing=(config.preset?.slots||[]).filter(s=>!devices.some(d=>d.deviceId===s.deviceId)).length;
      notice=missing?'Some saved cameras are not connected. Only connected cameras were selected.':'Saved camera settings loaded. Enable cameras to use them.';
    }catch(e){error=e.message;}finally{working=false;render();}
  };
  function applySlots(slots,onlyPresent=false){
    for(const [index,r]of rows.entries()){
      const s=slots.find(s=>s.id===r.id);r.device.value=s&&(!onlyPresent||devices.some(d=>d.deviceId===s.deviceId))?s.deviceId:'';
      r.role.value=s?.role||(index===1?'ai_cards':'table');r.handOwner.value=s?.owner||'';r.name.value=s?.label||'';r.enable.checked=s?.enabled??true;r.error='';r.verified=false;r.photo=null;
      if(r.previewUrl)URL.revokeObjectURL(r.previewUrl);r.previewUrl=null;r.still.removeAttribute('src');
    }
  }
  async function reset(){await initialized;await stop();config=await post('/pc/cameras/config');config=await post('/pc/cameras/configure',{revision:config.revision,slots:[]});applySlots([]);fillDevices();render();}
  async function enter(){await initialized;await discover();}
  navigator.mediaDevices?.addEventListener('devicechange',()=>{clearTimeout(deviceTimer);deviceTimer=setTimeout(()=>enumerate().then(()=>{for(const r of rows)if(!devices.some(d=>d.deviceId===r.verifiedDeviceId&&d.present))r.verified=false;reportDiscovery();render();recoverSoon();}).catch(()=>{}),600);});
  function resume(){if(!wanted)return;if(active)void poll();recoverSoon(100);}
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)resume();});
  document.addEventListener('resume',resume);window.addEventListener('pageshow',resume);window.addEventListener('focus',resume);
  window.addEventListener('pagehide',()=>{++epoch;active=false;clearTimeout(timer);clearTimeout(recoveryTimer);clearInterval(previewTimer);remotePreview=null;releaseStreams();for(const r of rows)if(r.previewUrl)URL.revokeObjectURL(r.previewUrl);fetch('/pc/cameras/stop',{method:'POST',headers:{'content-type':'application/json','x-game-desktop':'1'},body:JSON.stringify({owner}),keepalive:true}).catch(()=>{});});
  const initialized=post('/pc/cameras/config').then(async c=>{
    config=c;for(const s of c.slots){const r=rows.find(r=>r.id===s.id);r.role.value=s.role;r.handOwner.value=s.owner||'ai-1';r.name.value=s.label;r.enable.checked=s.enabled;}
    fillDevices();render();
    if(localStorage.getItem('tsoup-cameras-enabled')==='1'&&c.slots.some(s=>s.enabled))await start(true);
    else if(navigator.mediaDevices?.enumerateDevices){
      // Display already-permitted devices on arrival without opening a stream
      // or prompting for camera access. The Find button handles first permission.
      await enumerate();reportDiscovery();render();
    }
  }).catch(e=>{error=e.message;render();});
  return {update(state){liveState=state;players=state?.players||players;
    if(state?.wifiDevices){const signature=JSON.stringify(state.wifiDevices);if(signature!==wifiSignature){wifiSignature=signature;wifiDevices=state.wifiDevices;devices=[...devices.filter(d=>!isWifi(d)),...wifiDevices];fillDevices();wifiUI.update(wifiDevices);}}
    render();},initialized,stop,reset,enter,leave:()=>wifiUI.leave(),get selection(){const slots=selected().filter(s=>s.enabled);return {count:slots.length,ready:active&&!working&&!processing&&!warming&&slots.length>0&&readyIds().length===slots.length&&!!liveState?.ready};},get busy(){return working||processing||warming;}};
}
