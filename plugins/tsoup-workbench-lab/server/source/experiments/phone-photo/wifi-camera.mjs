import {t,useLocale} from '/i18n/client.mjs';
const $=id=>document.getElementById(id),token=location.hash.slice(1),video=$('cameraVideo');
const locale=new URL(location.href).searchParams.get('lang')||navigator.language;await useLocale(locale);
for(const id of ['cameraTitle','cameraLensTitle','cameraHelp','cameraStart','cameraStop','cameraSecure','cameraDeviceTitle','cameraDeviceNotice'])$(id).textContent=t($(id).textContent);
$('cameraLens').options[0].textContent=t('Back camera (automatic)');
let stream,running=false,looping=false,loopTask,epoch=0,client=sessionStorage.getItem('tsoup-wifi-camera-client');
if(!client){client=crypto.randomUUID();sessionStorage.setItem('tsoup-wifi-camera-client',client);}
const status=(text,ready=false)=>{$('cameraState').textContent=t(text);$('cameraState').dataset.ready=String(ready);};
async function post(action,data={}){const r=await fetch('/camera/'+action,{method:'POST',headers:{'content-type':'application/json','x-camera-pair':token},body:JSON.stringify({client,...data})});const result=await r.json();if(!r.ok)throw Error(result.error||'Camera connection failed.');return result;}
async function frame(preview){
 const track=stream?.getVideoTracks()[0];if(document.hidden||track?.readyState!=='live'||track.muted)throw Error('Camera paused.');
 await new Promise((resolve,reject)=>{let callback;const timer=setTimeout(()=>{if(callback)video.cancelVideoFrameCallback(callback);reject(Error('Camera frame timed out.'));},1800);const done=()=>{clearTimeout(timer);resolve();};if(video.requestVideoFrameCallback)callback=video.requestVideoFrameCallback(done);else setTimeout(done,150);});
 const scale=preview?Math.min(1,960/video.videoWidth,540/video.videoHeight):1,canvas=document.createElement('canvas');canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);
 if(!canvas.width||!canvas.height)throw Error('Camera frame missing.');canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
 for(const quality of preview?[.65,.5]:[.8]){const base64=canvas.toDataURL('image/jpeg',quality).split(',')[1];if(base64.length<=(preview?350000:4*Math.ceil(4*1024*1024/3)))return {base64,width:canvas.width,height:canvas.height};}
 throw Error('Camera photo is too large.');
}
async function loop(){
 if(looping)return;looping=true;
 try{while(running){try{const result=await post('poll',{ready:!document.hidden&&stream?.getVideoTracks()[0]?.readyState==='live'});if(!running)break;if(result.paused){running=false;stream?.getTracks().forEach(t=>{t.onended=null;t.stop();});stream=null;video.srcObject=null;$('cameraStart').disabled=false;$('cameraStop').disabled=true;status('Connection closed. Tap Enable camera to reconnect.');break;}status(document.hidden?'Camera paused. Keep this page visible.':'Camera connected',!document.hidden);if(result.job){try{await post('complete',{id:result.job.id,...await frame(result.job.preview)});}catch{await post('complete',{id:result.job.id,error:true}).catch(()=>{});status('Photo failed. Check the camera and try again.');}}}catch(e){status(e.message);await new Promise(r=>setTimeout(r,1500));}}}finally{looping=false;}
}
async function stop(){++epoch;running=false;$('cameraStart').disabled=true;$('cameraStop').disabled=true;stream?.getTracks().forEach(t=>{t.onended=null;t.stop();});stream=null;video.srcObject=null;await post('stop').catch(()=>{});await loopTask;$('cameraStart').disabled=false;status('Camera stopped');}
async function start(){
 await stop();const generation=epoch;$('cameraStart').disabled=true;status('Opening camera…');
 try{if(!isSecureContext||!navigator.mediaDevices?.getUserMedia){$('cameraSecure').hidden=false;throw Error('Camera access needs a trusted HTTPS connection.');}
  const selected=$('cameraLens').value;const opened=await navigator.mediaDevices.getUserMedia({audio:false,video:{...(selected?{deviceId:{exact:selected}}:{facingMode:{ideal:'environment'}}),width:{ideal:3840},height:{ideal:2160}}});
  if(generation!==epoch){opened.getTracks().forEach(t=>t.stop());return;}stream=opened;video.srcObject=stream;await video.play();
  const track=stream.getVideoTracks()[0],size=track.getSettings();$('resolution').textContent=(size.width||video.videoWidth)+' × '+(size.height||video.videoHeight);track.onended=()=>void stop();
  const cameras=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput');$('cameraLens').replaceChildren(...cameras.map((c,i)=>new Option(c.label||t('Camera')+' '+(i+1),c.deviceId)));$('cameraLens').value=size.deviceId||cameras[0]?.deviceId||'';
  await post('resume');running=true;$('cameraStart').disabled=true;$('cameraStop').disabled=false;loopTask=loop();
 }catch(e){await stop();status(e.name==='NotAllowedError'?'Allow camera access in the browser, then try again.':e.message);$('cameraStart').disabled=false;}
}
$('cameraStart').onclick=start;$('cameraStop').onclick=stop;$('cameraLens').onchange=()=>void start();
document.addEventListener('visibilitychange',()=>{if(document.hidden)status('Camera paused. Keep this page visible.');});
window.addEventListener('pagehide',()=>{running=false;stream?.getTracks().forEach(t=>t.stop());fetch('/camera/stop',{method:'POST',headers:{'content-type':'application/json','x-camera-pair':token},body:JSON.stringify({client}),keepalive:true}).catch(()=>{});});
if(token)status('Tap Enable camera to complete the connection.');
if(!token)status('Camera pairing expired. Scan a new QR code.');
