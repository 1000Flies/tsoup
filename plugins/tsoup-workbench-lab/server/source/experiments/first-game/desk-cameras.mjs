// Match saved roles by device, never by enumeration order. A known private
// camera must not become a public camera when the table camera is unplugged.
function cameraDefaults(detected,saved,limit=4,current=[],opponents=1){
 const available=new Set(detected.filter(d=>d.present!==false&&d.deviceId).map(d=>d.deviceId));
 const slots=current.filter(s=>available.delete(s.deviceId));
 const freeId=()=>Array.from({length:limit},(_,i)=>'camera-'+(i+1)).find(id=>!slots.some(s=>s.id===id));
 // Browser device IDs can change with the origin. A hardware label is
 // usable only when unique in both inventories and no exact match is lost.
 const matches=saved.map(slot=>{
  if(!slot.deviceName||available.has(slot.deviceId)||saved.filter(s=>s.deviceName===slot.deviceName).length!==1)return slot;
  const found=detected.filter(d=>d.present!==false&&d.label===slot.deviceName);
  return found.length===1&&!saved.some(s=>s.deviceId===found[0].deviceId)?{...slot,deviceId:found[0].deviceId}:slot;
 });
 for(const slot of matches){
  if(slots.length===limit)break;
  if(!available.delete(slot.deviceId))continue;
  const id=slots.some(s=>s.id===slot.id)?freeId():slot.id;
  const absent=slot.role==='ai_cards'&&slot.owner&&!['ai-1','ai-2','ai-3'].slice(0,opponents).includes(slot.owner);
  slots.push({...slot,id,enabled:slot.enabled!==false&&!absent});
 }
 for(const deviceId of available){
  if(slots.length===limit)break;
  // A spare camera must never automatically become another public view.
  const table=slots.some(s=>s.role==='table');
  const owner=table&&['ai-1','ai-2','ai-3'].slice(0,opponents)
    .find(seat=>!slots.some(s=>s.role==='ai_cards'&&s.owner===seat));
  const ambiguous=saved.some(s=>s.role==='ai_cards'&&s.deviceName&&
    detected.some(d=>d.deviceId===deviceId&&d.label===s.deviceName));
  const role=table||ambiguous?'ai_cards':'table';
  slots.push({id:freeId(),deviceId,role,owner:owner||undefined,label:'',enabled:!ambiguous&&(!table||!!owner)});
 }
 return slots;
}

import {cameraLabel} from '/tsoup/camera-label.js';
import {t} from '/i18n/client.mjs';
import {wifiCameraSetup} from '/tsoup/wifi-camera-setup.js';

const uuid=()=>crypto.randomUUID().replaceAll('-','');
const errors={NotAllowedError:'Allow camera access in the browser, then try again.',NotFoundError:'Camera not found. Reconnect it or choose another device.',OverconstrainedError:'Camera not found. Reconnect it or choose another device.',NotReadableError:'The camera could not start. Check the USB connection and close any other preview before trying again.'};
const deadline=(promise,ms,message)=>{let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),ms);})]).finally(()=>clearTimeout(timer));};
// A UI deadline cannot cancel getUserMedia. Hold the reservation until the
// browser settles it and close any stream that arrives after cancellation.
function singleCameraInput({open,valid,releaseDelay=200}){
 let opening=false,live=null,releasedAt=-Infinity;
 function stop(stream){
  if(!stream)return;
  for(const track of stream.getTracks())track.stop();
  if(stream===live){live=null;releasedAt=performance.now();}
 }
 async function request(serial,constraints){
  if(opening||live?.getTracks().some(track=>track.readyState==='live'))
   throw new DOMException('Camera switch in progress','AbortError');
  opening=true;
  try{
   // A stopped browser track can precede release of the physical USB input.
   // Reserve the entire handover, including after a failed device open.
   const earliest=releasedAt+releaseDelay;
   while(performance.now()<earliest){
    if(!valid(serial))throw new DOMException('Camera activation cancelled','AbortError');
    await new Promise(resolve=>setTimeout(resolve,Math.max(1,Math.ceil(earliest-performance.now()))));
   }
   if(!valid(serial))throw new DOMException('Camera activation cancelled','AbortError');
   try{live=await open(constraints);}
   catch(error){releasedAt=performance.now();throw error;}
   if(!valid(serial)){stop(live);throw new DOMException('Camera activation cancelled','AbortError');}
   return live;
  }finally{opening=false;}
 }
 return {request,stop};
}


const videoPreviewTracks=new WeakSet();
async function freshVideoFrame(video,track){
  // The desktop camera panel can be hidden during a game. Some browsers
  // stop compositing that video even though the same track keeps decoding.
  await new Promise((resolve,reject)=>{
    const time=video.currentTime,count=video.getVideoPlaybackQuality?.().totalVideoFrames;
    let callback;
    const finish=ok=>{
      clearInterval(poll);clearTimeout(timeout);
      if(callback!=null)video.cancelVideoFrameCallback?.(callback);
      if(ok&&track.readyState==='live'&&!track.muted&&video.readyState>=2&&video.srcObject?.getVideoTracks().includes(track))resolve();
      else reject(Error('Waiting for a fresh camera frame…'));
    };
    const timeout=setTimeout(()=>finish(false),1600);
    const poll=setInterval(()=>{
      if(track.readyState!=='live'||!video.srcObject?.getVideoTracks().includes(track))return finish(false);
      const progress=count==null?video.currentTime>time:video.getVideoPlaybackQuality().totalVideoFrames>count;
      if(progress&&video.readyState>=2&&!track.muted)finish(true);
    },60);
    callback=video.requestVideoFrameCallback?.(()=>finish(true));
  });
}
async function previewJpeg(video,track){
  try{return await previewFrameJpeg(video,track);}
  catch(e){
    if(track?.readyState!=='live')throw e;
    await new Promise(done=>setTimeout(done,100));
    if(track.readyState!=='live'||!video.srcObject?.getVideoTracks().includes(track))throw e;
    return previewFrameJpeg(video,track);
  }
}
async function previewFrameJpeg(video,track){
  if(track?.readyState!=='live'||track.muted)throw Error('Camera preview stopped. Reconnect the camera and try again.');
  let bitmap;
  try{
    if(typeof ImageCapture==='function'&&!videoPreviewTracks.has(track)){
      try{bitmap=await deadline(new ImageCapture(track).grabFrame(),1500,'Waiting for a fresh camera frame…');}
      catch{videoPreviewTracks.add(track);}
    }
    if(!bitmap)await freshVideoFrame(video,track);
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
    if(track.readyState!=='live')throw Error('Camera disconnected. Reconnect it and enable cameras again.');
    if(track.muted){
      // A new USB stream can briefly be muted while the driver negotiates its first frame.
      await new Promise((resolve,reject)=>{
        const done=()=>{clearTimeout(timer);track.removeEventListener('unmute',done);track.removeEventListener('ended',done);
          if(track.readyState==='live'&&!track.muted)resolve();else reject(Error('Camera did not deliver a new frame.'));};
        const timer=setTimeout(done,1500);
        track.addEventListener('unmute',done);track.addEventListener('ended',done);
      });
    }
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
  let wanted=false;
  const {request:requestCamera,stop:stopStream}=singleCameraInput({releaseDelay:700,valid:serial=>serial===epoch,open:options=>navigator.mediaDevices.getUserMedia(options)});
  let previewId=null;
  let remotePreview=null,appliedPreview=null,streamingPreview=false,previewTask=null;
  const enabledSlots=()=>config.slots.filter(s=>s.enabled);
  let inSetup=false,visit=0,probe=null,checking=false;
  const attempted=new Set(),failedInputs=new Set();
  // A device list can arrive in a different order after a USB hub reset.
  // Keep the selections being edited, including unchecked devices, in memory.
  const disconnected=new Map(),interrupted=new Set(),rechecks=new Map();
  let stopped=false;
  function rememberAbsent(found){
    if(!inSetup||active||wanted)return;
    const present=new Set(found.map(d=>d.deviceId));
    for(const slot of selected()){
      if(!isWifi(slot)&&!present.has(slot.deviceId))disconnected.set(slot.deviceId,slot);
    }
  }
  function allowRecheck(id){
    // End a reset loop if trying to open a camera repeatedly drops the hub.
    // No timer reopens a device. A fresh manual check always resets this limit.
    const now=performance.now(),previous=rechecks.get(id);
    const count=previous&&now-previous.at<20000?previous.count+1:1;
    rechecks.set(id,{at:now,count});
    return count<=2;
  }
  function clearImage(row){
    if(row.previewUrl)URL.revokeObjectURL(row.previewUrl);
    row.previewUrl=null;row.still.hidden=true;row.still.removeAttribute('src');
    row.photo=null;row.frameAt=0;row.badge.hidden=true;
  }
  function invalidate(row){
    clearImage(row);row.verified=false;row.verifiedDeviceId=null;
  }
  function clearSetup(){
    for(const row of rows){clearImage(row);row.error='';}
  }
  async function setupPhotos(serial,ticket,added=null,wirelessOnly=false){
    if(serial!==epoch||ticket!==visit||!inSetup)return;
    const available=new Set(devices.filter(d=>d.present!==false).map(d=>d.deviceId));
    const slots=selected().filter(s=>available.has(s.deviceId)&&(!wirelessOnly||isWifi(s))&&(!added||added.has(s.deviceId))&&
      s.enabled&&!attempted.has(s.deviceId));
    previewId=null;appliedPreview=null;
    const first=probe?.getVideoTracks()[0]?.getSettings?.().deviceId;
    const warm=s=>s.deviceId===first||streams.has(s.id);
    slots.sort((a,b)=>Number(warm(b))-Number(warm(a))||usbOrder(a,b));
    if(probe&&!slots.some(s=>s.deviceId===first)){stopStream(probe);probe=null;}
    for(const [i,s] of slots.entries()){
      if(serial!==epoch||ticket!==visit||!inSetup)break;
      const row=rows.find(r=>r.id===s.id);
      if(!row||row.device.value!==s.deviceId||attempted.has(s.deviceId))continue;
      attempted.add(s.deviceId);invalidate(row);row.error='';
      activity=t('Checking camera')+' '+(i+1)+' / '+slots.length;render();
      try{
        await takePhoto(s,serial,'setup');
      }catch(e){
        if(serial!==epoch||ticket!==visit)break;
        if(e.name==='NotAllowedError'){accessNeeded=true;error=errors.NotAllowedError;break;}
      }
      if(serial!==epoch||ticket!==visit||row.device.value!==s.deviceId){
        invalidate(row);break;
      }
    }
    if(serial!==epoch||ticket!==visit)return;
    const failed=rows.filter(r=>r.error&&available.has(r.device.value));
    if(failed.length&&!error)error=t('Camera check failed. Use Refresh cameras to try again.')+' '+failed.map(r=>r.heading.textContent).join(' · ');
    if(active){const status=await post('/pc/cameras/poll',pollBody());if(serial===epoch)liveState=status;}
  }
  const label=(tag,text)=>{const e=document.createElement(tag);e.textContent=t(text);return e;};
  let players=null;let wifiDevices=[],wifiSignature='';const isWifi=s=>s?.deviceId?.startsWith('wifi:');
  const wifiUI=wifiCameraSetup({before:$('cameraSlots'),post,onChange:async()=>{await enumerate();render();}});
  const previewHelp=label('p','A fresh snapshot appears for each selected camera. Live view is optional.');previewHelp.className='hint';$('cameraSlots').before(previewHelp);
  for(let i=1;i<=4;i++){
    const id='camera-'+i,box=document.createElement('article');box.className='camera-slot';box.dataset.camera=id;
    const heading=document.createElement('h2'),enable=document.createElement('input');enable.type='checkbox';enable.checked=false;
    const enabledLabel=document.createElement('label');enabledLabel.className='camera-enable';enabledLabel.append(enable,heading);
    const device=document.createElement('select'),role=document.createElement('select'),name=document.createElement('input'),handOwner=document.createElement('select');name.maxLength=80;
    handOwner.dataset.field='hand-owner';handOwner.required=true;handOwner.append(new Option(t('Choose an opponent'),''),new Option('AI 1','ai-1'),new Option('AI 2','ai-2'),new Option('AI 3','ai-3'));handOwner.value='';
    const ownerLabel=label('label','Private hand belongs to *');ownerLabel.className='field';ownerLabel.append(handOwner);ownerLabel.hidden=true;
    const video=document.createElement('video');video.autoplay=true;video.muted=true;video.playsInline=true;video.setAttribute('aria-label',t('Camera preview'));
    const still=document.createElement('img');still.className='camera-still';still.hidden=true;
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
  function selected(){return rows.filter(r=>r.device.value).map(r=>({id:r.id,deviceId:r.device.value,deviceName:devices.find(d=>d.deviceId===r.device.value)?.label?.slice(0,120)||'',role:r.role.value,...(r.role.value==='ai_cards'?{owner:players?.count>1?r.handOwner.value:'ai-1'}:{}),label:r.name.value.trim(),enabled:r.enable.checked}));}
  function fillDevices(reset=false){
    const detected=devices.filter(d=>d.present!==false);
    const present=id=>detected.some(d=>d.deviceId===id);
    const preset=config.preset?.slots?.length?config.preset.slots:config.slots;
    const saved=[...disconnected.values(),...preset.filter(s=>!disconnected.has(s.deviceId))];
    // Keep edits across polling, permission refresh and step navigation.
    // Reconcile devices when a new setup starts or the inventory changes.
    const current=reset?[]:selected().filter(s=>present(s.deviceId));
    const defaults=active||wanted?null:cameraDefaults(detected,saved,rows.length,current,players?.count||1);
    const reserved=new Set(current.map(s=>s.id));
    if(defaults)for(const slot of defaults)disconnected.delete(slot.deviceId);
    for(const r of rows){
      const value=r.device.options.length?r.device.value:config.slots.find(s=>s.id===r.id)?.deviceId||'';
      const options=[new Option(t('Not assigned'),'')];for(const [i,d]of devices.entries())options.push(new Option((d.label||t('Camera')+' '+(i+1))+(d.present===false?' · '+t('Not currently detected'):''),d.deviceId));
      if(value&&!devices.some(d=>d.deviceId===value)){const missing=new Option(t('Camera not connected'),value);missing.disabled=true;options.push(missing);}
      r.device.replaceChildren(...options);r.device.value=value;
      if(defaults&&!reserved.has(r.id)){
        const slot=defaults.find(s=>s.id===r.id);
        r.device.value=slot?.deviceId||'';
        r.role.value=slot?.role||'table';
        r.handOwner.value=slot?.owner||'ai-1';
        r.name.value=slot?.label||'';
        r.enable.checked=!!slot&&slot.enabled!==false;
        r.verified=false;r.error='';r.photo=null;r.still.removeAttribute('src');
        if(r.previewUrl)URL.revokeObjectURL(r.previewUrl);r.previewUrl=null;
      }
      r.box.hidden=!present(r.device.value);
    }
  }
  function render(){
    previewHelp.textContent=(selected().some(s=>s.enabled&&liveSyncProfile(s))?t('Live! Cam Sync · USB compatibility mode for previews.')+' ':'')+t('A fresh snapshot appears for each selected camera. Live view is optional.');
    const connected=devices.filter(d=>d.present!==false&&!d.deviceId.startsWith('wifi:'));
    const caption=document.createElement('span');caption.id='connectedCameraCaption';caption.textContent=t('Connected computer cameras')+': ';
    inventoryText.replaceChildren(caption,document.createTextNode(connected.length?connected.map((d,i)=>d.label||t('Camera')+' '+(i+1)).join(' · '):t('No cameras detected')));
    refresh.textContent=t('Refresh cameras');refresh.disabled=working||processing;
    for(const r of rows){
      const present=devices.some(d=>d.deviceId===r.device.value&&d.present!==false);
      if(!present){if(r.enable.checked&&wanted)r.reconnectEnable=true;r.enable.checked=false;}
      else if(r.reconnectEnable&&wanted){r.enable.checked=true;r.reconnectEnable=false;}
    }
    const locked=working||active;
    const missingOwner=selected().some(s=>s.enabled&&s.role==='ai_cards'&&players?.count>1&&!s.owner);
    const selectedCount=selected().filter(s=>s.enabled).length,readyCount=readyIds().length;
    const expectedCount=active?enabledSlots().length:selectedCount;
    $('cameraDiscover').disabled=working||processing;$('cameraDiscover').hidden=!accessNeeded;$('cameraDiscover').textContent=t('Allow camera access');
    $('cameraSave').disabled=missingOwner||working||processing||!selectedCount;$('cameraLoad').disabled=locked||processing||!config.preset?.slots.length;
    $('cameraStart').disabled=missingOwner||working||processing||!selectedCount||!selected().filter(s=>s.enabled).every(s=>devices.some(d=>d.deviceId===s.deviceId))||(active&&readyCount===selectedCount);
    $('cameraStart').textContent=t(active?'Retry unavailable cameras':'Enable cameras');
    $('cameraStop').disabled=!active&&!working&&!previewId;
    $('cameraStatus').textContent=missingOwner?t('Choose the owner of each private camera.'):error?t(error):working||processing?t(activity||'Opening cameras…'):active?t(expectedCount>0&&readyCount===expectedCount?'Cameras ready. Photos are taken one at a time when you send.':'Some cameras are unavailable. You can continue without these photos.'):t(notice||'Cameras are optional. You can play with photos from your phone.');
    $('cameraStatus').dataset.error=String(!!error);$('cameraStatus').setAttribute('role',error?'alert':'status');
    const assigned=rows.filter(r=>devices.some(d=>d.deviceId===r.device.value));
    const spare=devices.filter(d=>!assigned.some(r=>r.device.value===d.deviceId));
    const empty=rows.filter(r=>!assigned.includes(r));
    for(const [i,r]of rows.entries()){
      const present=devices.some(d=>d.deviceId===r.device.value&&d.present!==false);
      const available=present||empty.indexOf(r)<spare.length;
      r.box.dataset.available=String(available);r.box.dataset.connected=String(present);
      r.heading.textContent=t("Camera")+" "+r.id.split("-").pop()+" · "+cameraLabel({label:r.name.value,role:r.role.value,owner:players?.count>1?r.handOwner.value:'ai-1'},id=>players?.opponents?.find(p=>p.id===id)?.name||id.replace('ai-','AI '));r.device.disabled=locked||!available;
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
      r.still.alt=t('Camera snapshot');r.preview.disabled=working||processing||!r.device.value||!present;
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
    rememberAbsent(found);wifiDevices=wireless;wifiSignature=JSON.stringify(wifiDevices);devices=[...found.map(d=>({deviceId:d.deviceId,label:d.label||'',present:true})),...wifiDevices].slice(0,32);wifiUI.update(wifiDevices);
    if(!devices.length&&!working&&!processing){notice='No cameras connected. Connect a camera or continue with phone photos.';error='';}
    for(const r of rows)if(r.device.value&&!devices.some(d=>d.deviceId===r.device.value&&d.present!==false)){
      invalidate(r);
      stopStream(streams.get(r.id));streams.delete(r.id);r.video.srcObject=null;if(previewId===r.id)previewId=null;
    }
    fillDevices();
  }
  function reportDiscovery(failure){
    // Local diagnostics contain labels, never images or persistent device IDs.
    void post('/pc/cameras/discovery',{devices:devices.filter(d=>d.present).map(d=>d.label||'Unnamed camera'),error:failure?.name||null}).catch(()=>{});
  }
  async function discover(added=null){
    if(!navigator.mediaDevices?.getUserMedia){error='Open the desktop page on this computer to use cameras.';render();return;}
    if(working||processing||!inSetup)return;
    const ticket=visit;
    if(!added){stopped=false;interrupted.clear();rechecks.clear();attempted.clear();failedInputs.clear();clearSetup();for(const r of rows){r.verified=false;r.verifiedDeviceId=null;}}
    const serial=epoch;working=true;checking=true;error='';notice='';activity='Finding cameras…';accessNeeded=false;render();
    let temporary,failure,probeExpired=false;
    try{
      // Discovery must never depend on opening the browser's default camera.
      // With permission already granted, enumeration is all that is needed.
      await previewTask;
      if(serial!==epoch||ticket!==visit)return;
      if(streams.size)releaseStreams();
      if(!added)await enumerate();
      if(serial!==epoch||ticket!==visit)return;
      const local=devices.filter(d=>!d.deviceId.startsWith('wifi:'));
      if(!added&&!active&&(!devices.length||local.length&&!local.some(d=>d.label))){
        activity='Allow camera access in the browser…';render();
        releaseStreams();const request=requestCamera(serial,{video:{width:{ideal:960},height:{ideal:540},frameRate:{ideal:12}},audio:false});request.then(s=>{if(probeExpired||serial!==epoch)stopStream(s);},()=>{});
        try{temporary=await deadline(request,30000,'Camera permission is still pending. Allow access, then try again.');}
        catch(e){failure=e;}
        finally{probeExpired=true;}
        // Permission can reveal devices even when the default camera cannot
        // produce a stream. Always refresh the list after success OR failure.
        if(serial!==epoch||ticket!==visit)return;await enumerate();
      }
      if(serial!==epoch||ticket!==visit)return;
      probe=temporary;temporary=null;
      if(devices.length){
        notice='Cameras found. Choose each device and its role below.';if(failure)error=errors[failure.name]||failure.message;
        if(failure?.name==='NotAllowedError')error=errors.NotAllowedError;
      }else error=failure?.name==='NotAllowedError'?errors.NotAllowedError:'No cameras connected. Connect a camera or continue with phone photos.';
      accessNeeded=failure?.name==='NotAllowedError'||devices.some(d=>!d.label)||!!failure&&!devices.length&&failure.name!=='NotFoundError';
      if(devices.length)await setupPhotos(serial,ticket,added,!!failure);
    }catch(e){failure=e;if(serial===epoch&&ticket===visit)error=errors[e.name]||e.message;}
    finally{
      stopStream(temporary);stopStream(probe);probe=null;checking=false;
      if(serial===epoch){working=false;activity='';reportDiscovery(failure);render();}
    }
  }
  async function save(){config=await post('/pc/cameras/configure',{revision:config.revision,slots:selected()});config=await post('/pc/cameras/savePreset',{slots:selected()});}
  function releaseStreams(){
    
    for(const stream of streams.values())stopStream(stream);streams.clear();previewId=null;
    for(const r of rows)r.video.srcObject=null;
  }
  async function stop(remember=true){
    const serial=++epoch;active=false;working=true;clearTimeout(timer);
    remotePreview=null;appliedPreview=null;
    if(liveState)liveState={...liveState,count:0,cameras:[],online:false,ready:false};
    if(remember){stopped=true;interrupted.clear();rechecks.clear();wanted=false;for(const r of rows)r.reconnectEnable=false;localStorage.removeItem('tsoup-cameras-enabled');error='';notice='Cameras are optional. You can play with photos from your phone.';}
    releaseStreams();for(const r of rows){r.error='';r.verified=false;}
    render();await post('/pc/cameras/stop',{owner}).catch(()=>{});if(serial===epoch)working=false;render();
  }
  function readyIds(){return rows.filter(r=>r.verified&&!r.error&&enabledSlots().some(s=>s.id===r.id&&s.deviceId===r.verifiedDeviceId&&devices.some(d=>d.deviceId===s.deviceId&&d.present))).map(r=>r.id);}
  const pollBody=()=>({owner,ready:readyIds(),mode:'sequential',previewVersion:remotePreview?.version});
  async function poll(){
    if(!active||polling)return;polling=true;const serial=epoch;let listenAgain=false;
    try{
      // Keep the opted-in assignments visible even if every device is unplugged.
      // Empty readiness allows text/phone-only play and reports the missing views;
      // only an explicit Stop cameras removes the rig from the controller.
      const result=await post('/pc/cameras/poll',{...pollBody(),wait:true});if(serial!==epoch)return;liveState=result;
      listenAgain=!result.job;const previousPreview=remotePreview;remotePreview=result.preview||null;
      if(previousPreview&&!remotePreview&&previewId===previousPreview.cameraId&&!working&&!processing){releaseStreams();appliedPreview=null;}
      if(result.job&&!processing&&!working){
        processing=true;
        // Keep the owner lease alive while four cameras are opened in turn.
        let renewing=false;
        const heartbeat=setInterval(async()=>{if(renewing||serial!==epoch||!active)return;renewing=true;try{await post('/pc/cameras/poll',pollBody());}catch{}finally{renewing=false;}},2000);
        try{
          await previewTask;if(serial!==epoch)return;
          previewId=null;appliedPreview=null;
          const photos=[],failed=[],batchStarted=performance.now();
          // The ready camera is photographed AFTER the request. No cached still
          // is submitted. Reorder only capture; preserve configured order below.
          const ordered=[...result.job.slots].sort(usbOrder);
          for(const [index,s]of ordered.entries()){
             activity=t('Taking camera photo')+' '+(index+1)+' / '+result.job.slots.length;render();
             const take=()=>takePhoto(s,serial,'capture');
             let started=performance.now();
             try{
               photos.push({cameraId:s.id,...await take()});
             }catch(e){
               const retryable=!isWifi(s)&&(e.name==='NotReadableError'||e.name==='NotFoundError'||
                 e.message==='Camera disconnected. Reconnect it and enable cameras again.'||
                 e.message==='Camera did not deliver a new frame.');
               if(!retryable||serial!==epoch||!active)throw e;
               releaseStreams();
               activity=t('Waiting for the cameras to reconnect…');render();
               const required=ordered.filter(slot=>!isWifi(slot)).map(slot=>slot.deviceId);
               const intact=async()=>{
                 const found=await navigator.mediaDevices.enumerateDevices();
                 return required.every(id=>found.some(d=>d.kind==='videoinput'&&d.deviceId===id));
               };
               const checkJob=async()=>{
                 if(serial!==epoch||!active)throw e;
                 const {job}=await post('/pc/cameras/poll',pollBody());
                 if(serial!==epoch||!active||job?.id!==result.job.id)throw e;
               };
               // Do not mistake stale enumeration for a fast reconnection.
               // Bound recovery to this batch, including any delayed retry.
               const limit=Math.min(batchStarted+32000,performance.now()+24000);
               let stable=0,absent=false,done=false,retries=0;
               while(performance.now()<limit&&serial===epoch&&active){
                 await new Promise(resolve=>setTimeout(resolve,300));
                 if(!await intact()){stable=0;absent=true;continue;}
                 const now=performance.now();stable||=now;
                 const sensitive=liveSyncProfile(s);
                 if(sensitive&&now-started<8500)continue;
                 if(now-stable<(absent?4500:retries?3000:1500))continue;
                 await checkJob();
                 if(performance.now()>=limit)break;
                 retries++;started=performance.now();
                 try{
                   photos.push({cameraId:s.id,...await take()});
                   done=true;break;
                 }catch(again){
                   // The first reopen can also reset the group. Start a new
                   // stability window even when the stale handle fails instantly.
                   if(!['NotReadableError','NotFoundError'].includes(again.name)||retries>=2)throw again;
                   absent=false;stable=0;
                 }
               }
               if(!done)throw e;
               interrupted.delete(s.deviceId);
             }
           }
          photos.sort((a,b)=>result.job.slots.findIndex(s=>s.id===a.cameraId)-result.job.slots.findIndex(s=>s.id===b.cameraId));
          if(serial===epoch){await post('/pc/cameras/complete',{owner,id:result.job.id,photos,failed});error='';}
        }catch(e){if(serial===epoch){releaseStreams();error=errors[e.name]||e.message;
          for(const slot of result.job.slots)if(!isWifi(slot)&&failedInputs.has(slot.deviceId))interrupted.add(slot.deviceId);
          if(interrupted.size)scheduleInventory(++inventoryTicket);
          await post('/pc/cameras/complete',{owner,id:result.job.id,error:true}).catch(()=>{});}}
        finally{clearInterval(heartbeat);processing=false;activity='';listenAgain=true;}
      }
      render();
    }catch(e){if(serial===epoch&&active){error=e.message;await stop(false);}}
    finally{
      polling=false;
      if(active){
        if(listenAgain&&serial===epoch){void poll();pumpPreview();}
        else timer=setTimeout(poll,10);
      }
    }
  }
  function liveSyncProfile(s){
    if(isWifi(s))return false;
    const name=devices.find(d=>d.deviceId===s.deviceId)?.label||s.deviceName||'';
    // This USB model reset the entire hub at 640x360 and 1280x720 on Windows.
    // Follow the physical input, never a saved slot, order, owner or user label.
    return /\b041e:409f\b/i.test(name)||/^Live! Cam Sync 1080p$/i.test(name.trim());
  }
  // Avoid starting this model immediately after a sibling device. The
  // caller still returns photos in slot order and never changes ownership.
  const usbOrder=(a,b)=>Number(liveSyncProfile(b))-Number(liveSyncProfile(a));
  const nativeSizes=new Map();
  const resolutionError='The camera could not deliver its full resolution. Check the USB connection and select Refresh cameras.';
  function rememberSize(s,track){
    nativeSizes.delete(s.deviceId);
    let caps;
    try{caps=track?.getCapabilities?.();}catch{return;}
    const width=caps?.width?.max,height=caps?.height?.max;
    if(Number.isSafeInteger(width)&&width>0&&Number.isSafeInteger(height)&&height>0)
      nativeSizes.set(s.deviceId,{width,height,native:caps.resizeMode?.includes('none')});
  }
  async function openCamera(s,serial,kind){
    if(probe){
      const stream=probe;probe=null;
      if(kind!=='capture'&&stream.getVideoTracks()[0]?.getSettings?.().deviceId===s.deviceId)return stream;
      stopStream(stream);
    }
    // Board and private hand captures have identical requirements. Use the
    // sensor limits learned during setup, never the setup frame dimensions.
    const capture=kind==='capture',size=nativeSizes.get(s.deviceId);
    const [width,height]=liveSyncProfile(s)||kind==='preview'?[960,540]:[640,360];
    const video={deviceId:{exact:s.deviceId},frameRate:{ideal:capture?30:12}};
    // The Creative 041e:409f exposes a separate full-size still-friendly
    // 1920x1080 @ 5 Hz mode. Opening its 30 Hz stream can reset the whole
    // USB hub on Windows. Do not change aiming, other models or pixel size.
    const stillMode=capture&&liveSyncProfile(s)&&size?.width===1920&&size.height===1080;
    if(capture){
      if(stillMode)video.frameRate={exact:5};
      video.width=size?{exact:size.width}:{ideal:16384};
      video.height=size?{exact:size.height}:{ideal:16384};
      video.resizeMode=size?.native?{exact:'none'}:{ideal:'none'};
    }else{
      video.width={ideal:width};video.height={ideal:height};
    }
    let expired=false;
    const request=requestCamera(serial,{video,audio:false}).catch(error=>{
      // Some driver revisions do not expose that cadence. Only relax the
      // new frame-rate constraint, keeping the very same device and size.
      if(!stillMode||expired||serial!==epoch||error.name!=='OverconstrainedError'||
          (error.constraint&&error.constraint!=='frameRate'))throw error;
      return requestCamera(serial,{video:{...video,frameRate:{ideal:30}},audio:false});
    });
    request.then(stream=>{if(expired||serial!==epoch)stopStream(stream);},()=>{});
    try{return await deadline(request,8000,'Camera did not start. Reconnect it and retry this camera.');}
    catch(e){
      expired=true;
      if(capture&&e.name==='OverconstrainedError'&&e.constraint!=='deviceId')throw Error(resolutionError);
      throw e;
    }
  }
  const openedDevice=new WeakMap();
  async function ensureStream(s,serial,kind){
    if(serial!==epoch)throw new DOMException('Camera activation cancelled','AbortError');
    const row=rows.find(r=>r.id===s.id),existing=streams.get(s.id);
    if(kind!=='capture'&&existing?.getVideoTracks().some(t=>t.readyState==='live'&&!t.muted)&&openedDevice.get(existing)===s.deviceId)return existing;
    releaseStreams();const started=performance.now(),stream=await openCamera(s,serial,kind);
    if(serial!==epoch){stopStream(stream);throw new DOMException('Camera activation cancelled','AbortError');}
    const actual=stream.getVideoTracks()[0]?.getSettings?.().deviceId;
    if(actual&&actual!==s.deviceId){stopStream(stream);throw Error('Photo source changed. Check the camera and try again.');}
    if(kind!=='capture')rememberSize(s,stream.getVideoTracks()[0]);openedDevice.set(stream,s.deviceId);streams.set(s.id,stream);row.video.srcObject=stream;row.error='';row.frameAt=0;row.videoTime=-1;
    const track=stream.getVideoTracks()[0];
    track.onended=()=>{if(streams.get(s.id)!==stream)return;invalidate(row);
      streams.delete(s.id);row.video.srcObject=null;stopStream(stream);if(previewId===s.id)previewId=null;
      row.error='Camera disconnected. Reconnect it and enable cameras again.';render();
      interrupted.add(s.deviceId);scheduleInventory(++inventoryTicket);};
    try{await deadline(row.video.play(),4000,'Camera did not deliver a new frame.');if(serial!==epoch)throw new DOMException('Camera activation cancelled','AbortError');}
    catch(e){stopStream(stream);if(streams.get(s.id)===stream){streams.delete(s.id);row.video.srcObject=null;}throw e;}
    row.openCost=performance.now()-started;return stream;
  }
  
  async function takePhoto(s,serial,kind,keepPreview=false){
    const row=rows.find(r=>r.id===s.id);let stream;
    try{
      if(isWifi(s)){
        if(streams.size)releaseStreams();
        const photo=await post('/pc/wifi-cameras/capture',{deviceId:s.deviceId,preview:kind==='preview'});
        if(serial!==epoch)throw new DOMException('Camera activation cancelled','AbortError');
        const blob=new Blob([Uint8Array.from(atob(photo.base64),c=>c.charCodeAt(0))],{type:'image/jpeg'});
        if(row.previewUrl)URL.revokeObjectURL(row.previewUrl);row.previewUrl=URL.createObjectURL(blob);row.still.src=row.previewUrl;
        if(kind!=='preview')await row.still.decode();
        if(serial!==epoch)throw new DOMException('Camera activation cancelled','AbortError');
        if(kind!=='preview'||!row.photo)row.photo={width:photo.width,height:photo.height,capturedAt:photo.capturedAt,kind};
        row.frameAt=performance.now();row.verified=true;row.verifiedDeviceId=s.deviceId;row.error='';failedInputs.delete(s.deviceId);if(keepPreview)previewId=s.id;return photo;
      }
      stream=await ensureStream(s,serial,keepPreview?'preview':kind);
      if(serial!==epoch)throw new DOMException('Camera activation cancelled','AbortError');
      row.error='';render();
      const track=stream.getVideoTracks()[0];
      const {blob,...photo}=await deadline(jpegFrom(row.video,track),5500,'Camera did not deliver a new frame.');
      // Do not silently substitute a smaller stream or enlarge a preview.
      const expected=kind==='capture'&&nativeSizes.get(s.deviceId);
      if(expected&&(photo.width!==expected.width||photo.height!==expected.height))
        throw Error(resolutionError);
      // The local JPEG is independent. Release the device before decoding the still.
      if(!keepPreview&&streams.get(s.id)===stream){
        streams.delete(s.id);row.video.pause();row.video.srcObject=null;stopStream(stream);stream=null;
      }
      if(serial!==epoch)throw new DOMException('Camera activation cancelled','AbortError');
      row.photo={width:photo.width,height:photo.height,capturedAt:photo.capturedAt,kind};
      if(row.previewUrl)URL.revokeObjectURL(row.previewUrl);
      row.previewUrl=URL.createObjectURL(blob);row.still.src=row.previewUrl;
      await row.still.decode();
      if(serial!==epoch)throw new DOMException('Camera activation cancelled','AbortError');
      row.verified=true;row.verifiedDeviceId=s.deviceId;row.error='';failedInputs.delete(s.deviceId);
      if(keepPreview)previewId=s.id;
      return photo;
    }catch(e){
      if(serial===epoch){failedInputs.add(s.deviceId);invalidate(row);row.error=errors[e.name]||e.message;}
      throw e;
    }finally{
      if(!keepPreview||serial!==epoch||row.error){stopStream(stream);if(streams.get(s.id)===stream){streams.delete(s.id);row.video.srcObject=null;}}
      render();
    }
  }
  async function showPreview(row,remote=false){
    if(working||processing||!row.device.value||!devices.some(d=>d.deviceId===row.device.value))return;
    const closing=previewId===row.id&&!remote;
    if(!remote&&active&&remotePreview){remotePreview=await post('/pc/cameras/previewSwitch',{owner,cameraId:closing?null:row.id}).catch(()=>null);appliedPreview=null;}
    if(closing){
      working=true;
      try{await takePhoto(selected().find(s=>s.id===row.id),epoch,'setup',true);}
      catch{/* takePhoto clears an unavailable image and reports the error. */}
      finally{working=false;releaseStreams();render();}return;
    }
    if(previewId===row.id&&(isWifi(selected().find(s=>s.id===row.id))||streams.get(row.id)?.getVideoTracks().some(t=>t.readyState==='live'&&!t.muted)))return;
    const serial=epoch;working=true;error='';activity='Opening camera preview…';render();
    try{
      const slot=selected().find(s=>s.id===row.id);
      if(remote&&!isWifi(slot)){
        const version=remotePreview?.version;
        try{await ensureStream(slot,serial,'preview');}
        catch(e){
          // A driver can still be releasing the previous stream. One retry
          // through the existing USB handover delay, for this viewer only.
          if(e.name!=='NotReadableError'||!active||processing||serial!==epoch||
            !remotePreview||version!==remotePreview.version||interrupted.has(slot.deviceId)||
            !readyIds().includes(slot.id))throw e;
          await ensureStream(slot,serial,'preview');
        }
        if(serial===epoch)previewId=row.id;
      }else await takePhoto(slot,serial,'setup',true);
    }
    catch(e){if(serial===epoch)error=errors[e.name]||e.message;}
    finally{if(serial===epoch){working=false;activity='';render();if(!remote&&!inSetup)releaseStreams();else if(!remote&&!row.video.hidden)row.box.scrollIntoView({block:'start'});}}
  }
  let failedPreview=null;
  function pumpPreview(){
    if(!remotePreview||!active||processing||working||streamingPreview||failedPreview===remotePreview.version)return;
    const version=remotePreview.version,task=streamPreview();previewTask=task;
    void task.then(again=>{
      if(previewTask!==task)return;
      previewTask=null;
      if(again||remotePreview?.version!==version)pumpPreview();
    });
  }
  async function streamPreview(){
    if(!remotePreview||!active||working||processing||streamingPreview)return;
    const command=remotePreview,serial=epoch;streamingPreview=true;
    try{
      const row=rows.find(r=>r.id===command.cameraId);if(!row)throw Error('Choose an enabled camera.');
      if(appliedPreview!==command.version||previewId!==row.id){await showPreview(row,true);
        if(serial!==epoch)return;
        if(!remotePreview){if(!processing)releaseStreams();return;}
        if(remotePreview.version!==command.version||processing)return;
        if(previewId!==row.id)throw Error('Camera preview stopped. Reconnect the camera and try again.');
        appliedPreview=command.version;}
      if(serial!==epoch||remotePreview?.version!==command.version||processing)return;
      const slot=selected().find(s=>s.id===row.id);const frame=isWifi(slot)?await takePhoto(slot,serial,'preview',true):await previewJpeg(row.video,streams.get(row.id)?.getVideoTracks()[0]);
      if(serial!==epoch||remotePreview?.version!==command.version||processing)return;
      row.frameAt=performance.now();
      const paced=!isWifi(slot);
      const result=await post('/pc/cameras/previewFrame',{owner,...command,...frame,paced});
      return paced&&result?.ok&&serial===epoch&&remotePreview?.version===command.version;
    }catch{
      if(serial===epoch&&remotePreview?.version===command.version&&!processing&&!working){
        failedPreview=command.version;releaseStreams();appliedPreview=null;
        await post('/pc/cameras/previewFrame',{owner,...command,error:true}).catch(()=>{});
        render();
      }
    }
    finally{streamingPreview=false;}
  }
  const previewTimer=setInterval(()=>{
    if(previewId){const row=rows.find(r=>r.id===previewId);if(row.video.currentTime!==row.videoTime&&row.video.readyState>=2){row.videoTime=row.video.currentTime;row.frameAt=performance.now();}render();}
    if(previewId&&!remotePreview&&!working&&!processing&&!streamingPreview){
      const slot=selected().find(s=>s.id===previewId);
      if(isWifi(slot)){streamingPreview=true;const task=takePhoto(slot,epoch,'preview',true).catch(e=>{error=e.message;previewId=null;}).finally(()=>{streamingPreview=false;render();});previewTask=task;return;}
    }
    pumpPreview();
  },180);
  async function start(auto=false,returned=null,confirmOnly=false){
    if(working||processing)return;
    if(!auto){stopped=false;rechecks.clear();wanted=true;}
    const serial=++epoch;working=true;error='';notice='';activity='';render();
    let openingRow;
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw Error('Open the desktop page on this computer to use cameras.');
      
      if(!active){
        
        if(!auto)await save();
        if(serial!==epoch)return;
        await post('/pc/cameras/claim',{owner,revision:config.revision});
        if(serial!==epoch){await post('/pc/cameras/stop',{owner}).catch(()=>{});return;}
        active=true;void poll();
      }
      if(!returned)await enumerate();
      if(previewTask)await previewTask;
      if(serial!==epoch)return;
      releaseStreams();
      for(const [index,s]of [...enabledSlots()].sort(usbOrder).entries()){
        if(confirmOnly||readyIds().includes(s.id)||returned&&!returned.has(s.deviceId))continue;
        const row=rows.find(r=>r.id===s.id);openingRow=row;
        activity=t('Checking camera')+' '+(index+1)+' / '+enabledSlots().length;row.error='';row.verified=false;render();
        try{
          await takePhoto(s,serial,'setup');
          if(serial!==epoch)return;
        }catch(e){
          if(serial!==epoch)return;
          
          stopStream(streams.get(s.id));streams.delete(s.id);row.video.srcObject=null;row.error=errors[e.name]||e.message;
        }
        render();
      }
      if(serial!==epoch)return;
      const failed=rows.filter(r=>r.error&&config.slots.some(s=>s.id===r.id&&s.enabled));
      if(failed.length)error=failed.map(r=>(r.name.value.trim()||devices.find(d=>d.deviceId===r.device.value)?.label||r.heading.textContent)+': '+t(r.error)).join(' · ');
      
      if(serial!==epoch)return;
      if(readyIds().length||auto&&active&&wanted){
        // Publish readiness before the UI invites the handset to send. A previous
        // activation's cached "Ready" must not survive stop/start or a retry.
        const state=await post('/pc/cameras/poll',pollBody());
        if(serial!==epoch)return;
        liveState=state;localStorage.setItem('tsoup-cameras-enabled','1');
      }
      else{active=false;clearTimeout(timer);await post('/pc/cameras/stop',{owner}).catch(()=>{});}
    }catch(e){if(serial===epoch){
      if(e.name==='NotReadableError'){wanted=false;}const detail=errors[e.name]||e.message;
      error=openingRow?(openingRow.name.value.trim()||devices.find(d=>d.deviceId===openingRow.device.value)?.label||openingRow.heading.textContent)+': '+t(detail):detail;
      await stop(false);if(openingRow)openingRow.error=detail;
    }}
    finally{if(serial===epoch){working=false;activity='';}render();}
  }
  $('cameraDiscover').onclick=()=>discover();$('cameraStart').onclick=()=>start();$('cameraStop').onclick=()=>stop();
  $('cameraSave').onclick=async()=>{working=true;error='';render();try{config=await post('/pc/cameras/savePreset',{slots:selected()});notice='Camera settings saved. Load them when setting up another match.';}catch(e){error=e.message;}finally{working=false;render();}};
  $('cameraLoad').onclick=async()=>{
    if(working||active||processing)return;working=true;error='';render();
    try{config=await post('/pc/cameras/config');await enumerate();applySlots(config.preset?.slots||[],true);const missing=(config.preset?.slots||[]).filter(s=>!devices.some(d=>d.deviceId===s.deviceId)).length;
      notice=missing?'Some saved cameras are not connected. Only connected cameras were selected.':'Saved camera settings loaded. Enable cameras to use them.';
    }catch(e){error=e.message;}finally{working=false;render();}
    if(!error&&inSetup)await discover();
  };
  function applySlots(slots,onlyPresent=false){disconnected.clear();
    for(const [index,r]of rows.entries()){
      const s=slots.find(s=>s.id===r.id);r.device.value=s&&(!onlyPresent||devices.some(d=>d.deviceId===s.deviceId))?s.deviceId:'';
      r.role.value=s?.role||(index===1?'ai_cards':'table');r.handOwner.value=s?.owner||'';r.name.value=s?.label||'';r.enable.checked=s?.enabled??true;r.error='';r.verified=false;r.photo=null;
      if(r.previewUrl)URL.revokeObjectURL(r.previewUrl);r.previewUrl=null;r.still.removeAttribute('src');
    }
  }
  async function reset(){disconnected.clear();await initialized;await stop();config=await post('/pc/cameras/config');fillDevices(true);render();}
  async function enter(){
    if(inSetup)return;
    inSetup=true;const ticket=++visit;clearSetup();
    await initialized;
    // Wait only for an already running operation.
    while(ticket===visit&&(working||processing||checking))await new Promise(r=>setTimeout(r,60));
    if(ticket===visit&&inSetup)await discover();
  }
  function leave(){
    if(inSetup){
      inSetup=false;visit++;
      if(!remotePreview&&previewId&&!processing)releaseStreams();
      clearSetup();
    }
    wifiUI.leave();
  }
  let inventoryTicket=0;
  function scheduleInventory(ticket){
    clearTimeout(deviceTimer);
    deviceTimer=setTimeout(()=>changedDevices(ticket).catch(e=>{if(ticket===inventoryTicket){error=e.message;render();}}),600);
  }
  async function changedDevices(ticket){
    if(ticket!==inventoryTicket)return;
    const occupied=()=>checking||working||processing;
    if(occupied())return scheduleInventory(ticket);
    const before=new Set(devices.filter(d=>d.present!==false).map(d=>d.deviceId));
    // A USB hub can briefly omit a camera when another stream closes.
    // Confirm an absence before invalidating checked stills or restarting a rig.
    const serial=epoch;
    if((active||inSetup)&&before.size){
      const ids=new Set((await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput').map(d=>d.deviceId));
      if([...before].some(id=>!id.startsWith('wifi:')&&!ids.has(id)))await new Promise(r=>setTimeout(r,950));
      if(ticket!==inventoryTicket||serial!==epoch)return;
      if(occupied())return scheduleInventory(ticket);
    }
    await enumerate();reportDiscovery();
    const present=new Set(devices.filter(d=>d.present!==false).map(d=>d.deviceId));
    for(const id of before)if(!present.has(id))interrupted.add(id);
    if(present.size){
      if(notice.startsWith('No cameras connected.'))notice='';
      if(error.startsWith('No cameras connected.'))error='';
    }
    render();
    if(serial!==epoch||ticket!==inventoryTicket)return;
    if(occupied())return scheduleInventory(ticket);
    if(stopped||accessNeeded||!(active&&wanted||inSetup&&!active))return;
    const returned=new Set(),blocked=[];
    for(const slot of active?enabledSlots():selected()){
      const id=slot.deviceId;
      if(!present.has(id))continue;
      const lost=interrupted.delete(id),row=rows.find(r=>r.id===slot.id);
      if(!slot.enabled||!row||row.device.value!==id)continue;
      // Ignore spurious devicechange events from the browser closing an input.
      // During a fast USB reset only a failed or invalidated input needs a new still.
      if(before.has(id)&&(!lost||row.verified&&row.verifiedDeviceId===id))continue;
      if(!lost&&(failedInputs.has(id)||attempted.has(id)))continue;
      if(!allowRecheck(id)){blocked.push(row);continue;}
      attempted.delete(id);failedInputs.delete(id);returned.add(id);
    }
    if(returned.size){
      if(active){
        await start(true,returned);
        // Resume only the explicitly selected live view after its own input passed.
        const restored=enabledSlots().find(s=>s.id===remotePreview?.cameraId&&returned.has(s.deviceId));
        if(active&&restored&&readyIds().includes(restored.id)&&failedPreview===remotePreview.version)failedPreview=null;
      }else await discover(returned);
    }
    if(blocked.length&&!stopped&&(active||inSetup)){
      error=t('Cameras keep disconnecting. Check the connection, then select Refresh cameras.')+' '+blocked.map(r=>r.heading.textContent).join(' · ');
      render();
    }
  }
  navigator.mediaDevices?.addEventListener('devicechange',()=>{
    const ticket=++inventoryTicket,serial=epoch;
    scheduleInventory(ticket);
    // The full disconnect can occur while getUserMedia is still pending. Observe
    // it now, but never start a second stream or discard a good still here.
    if(stopped||!(inSetup||active))return;
    const known=devices.filter(d=>d.present!==false&&!isWifi(d)).map(d=>d.deviceId);
    void navigator.mediaDevices.enumerateDevices().then(found=>{
      if(serial!==epoch||stopped||ticket!==inventoryTicket)return;
      const ids=new Set(found.filter(d=>d.kind==='videoinput').map(d=>d.deviceId));
      for(const id of known)if(!ids.has(id))interrupted.add(id);
    }).catch(()=>{});
  });
  function resume(){if(active)void poll();}
  
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)resume();});
  document.addEventListener('resume',resume);window.addEventListener('pageshow',resume);window.addEventListener('focus',resume);
  window.addEventListener('pagehide',()=>{++epoch;active=false;clearTimeout(timer);clearInterval(previewTimer);remotePreview=null;releaseStreams();for(const r of rows)if(r.previewUrl)URL.revokeObjectURL(r.previewUrl);fetch('/pc/cameras/stop',{method:'POST',headers:{'content-type':'application/json','x-game-desktop':'1'},body:JSON.stringify({owner}),keepalive:true}).catch(()=>{});});
  const initialized=post('/pc/cameras/config').then(async c=>{
    config=c;for(const s of c.slots){const r=rows.find(r=>r.id===s.id);r.role.value=s.role;r.handOwner.value=s.owner||'ai-1';r.name.value=s.label;r.enable.checked=s.enabled;}
    if(navigator.mediaDevices?.enumerateDevices){
      // Display already-permitted devices on arrival without opening a stream
      // or prompting for camera access. The Find button handles first permission.
      await enumerate();reportDiscovery();render();
    }
  }).catch(e=>{error=e.message;render();});
  return {update(state){const previousCount=players?.count||1;
    liveState=state;players=state?.players||players;
    if(players?.count&&players.count!==previousCount&&!active&&!wanted&&!working&&!processing)fillDevices(true);
    if(state?.wifiDevices){const signature=JSON.stringify(state.wifiDevices);if(signature!==wifiSignature){wifiSignature=signature;wifiDevices=state.wifiDevices;devices=[...devices.filter(d=>!isWifi(d)),...wifiDevices];fillDevices();wifiUI.update(wifiDevices);}}
    render();},initialized,stop,reset,enter,leave,confirmSelection:()=>start(false,null,true),get selection(){const slots=selected().filter(s=>s.enabled);const checked=slots.length>0&&slots.every(s=>rows.some(r=>r.id===s.id&&r.verified&&!r.error&&r.verifiedDeviceId===s.deviceId)&&
      devices.some(d=>d.present!==false&&d.deviceId===s.deviceId)&&(s.role!=='ai_cards'||!!s.owner));
    return {checked,count:slots.length,ready:active&&!working&&!processing&&slots.length>0&&readyIds().length===slots.length&&!!liveState?.ready};},get busy(){return working||processing;}};
}
