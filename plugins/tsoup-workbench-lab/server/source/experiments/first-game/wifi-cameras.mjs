import {randomBytes,randomUUID} from 'node:crypto';
const fail=(message,status=409)=>Object.assign(Error(message),{status});
// Camera-only capabilities. Devices never receive match state, other images,
// player names, controller credentials, or AI messages.
export function wifiCameras({now=Date.now,timeoutMs=9000}={}){
 const devices=new Map();let closed=false;
 const live=d=>d.ready&&now()-d.seen<7000;
 const wake=d=>{for(const fn of [...d.waiters])fn();};
 function cancel(d,message){for(const job of d.jobs){clearTimeout(job.timer);job.reject(fail(message));}d.jobs=[];wake(d);}
 function byToken(token){const d=[...devices.values()].find(d=>d.token===token);if(closed||!d||!d.client&&now()>d.expires)throw fail('Camera pairing expired. Scan a new QR code.',403);return d;}
 function device(id){const d=devices.get(id);if(!d)throw fail('Wi-Fi camera not connected.');return d;}
 function claim(d,data){if(typeof data.client!=='string'||!/^[a-f0-9-]{36}$/.test(data.client))throw fail('Invalid camera session.',400);if(d.client&&d.client!==data.client&&live(d))throw fail('This camera link is already open on another device.');if(d.client!==data.client)cancel(d,'Camera connection changed.');d.client=data.client;d.seen=now();d.ready=data.ready===true;}
 return {
  pair(){
   if(closed)throw fail('Application closed.');
   for(const [id,d]of devices)if(!d.client&&!live(d)&&now()>d.expires){cancel(d,'Camera pairing expired.');devices.delete(id);}
   if(devices.size>=4)throw fail('Disconnect a Wi-Fi camera before adding another.');
   const id='wifi:'+randomUUID(),token=randomBytes(32).toString('base64url');
   devices.set(id,{id,token,label:'Smartphone / tablet '+(devices.size+1),expires:now()+600000,seen:0,ready:false,client:null,waiters:new Set(),jobs:[]});return {id,token};
  },
  list:()=>[...devices.values()].map(d=>({deviceId:d.id,label:d.label,present:live(d),paired:!!d.client,paused:!!d.suspended})),
  available:id=>devices.has(id)&&live(devices.get(id)),
  pause(id){const d=device(id);d.suspended=true;d.ready=false;cancel(d,'Wi-Fi camera stopped.');return {ok:true};},
  cancelPair(id){const d=devices.get(id);if(d&&!d.client){cancel(d,'Camera pairing cancelled.');devices.delete(id);}return {ok:true};},
  resume(token,data){const d=byToken(token);claim(d,{...data,ready:false});d.suspended=false;return {ok:true};},
  revoke(id){const d=device(id);cancel(d,'Wi-Fi camera disconnected.');devices.delete(id);return {ok:true};},
  async poll(token,data){const d=byToken(token);claim(d,{...data,ready:!d.suspended&&data.ready});if(d.suspended)return {connected:true,paused:true,job:null};if(!d.ready)cancel(d,'Wi-Fi camera paused. Open its camera page.');
   if(!d.jobs.length)await new Promise(resolve=>{const finish=()=>{clearTimeout(timer);d.waiters.delete(finish);resolve();};const timer=setTimeout(finish,4000);d.waiters.add(finish);});
   if(closed||!devices.has(d.id))throw fail('Camera pairing ended.',403);
   return {connected:true,paused:!!d.suspended,job:d.jobs.length?{id:d.jobs[0].id,preview:d.jobs[0].preview}:null};
  },
  complete(token,data){
   const d=byToken(token);if(d.client!==data.client)throw fail('Invalid camera session.',403);
   const job=d.jobs[0];if(!job||job.id!==data.id)throw fail('Camera request expired.');
   if(data.error){cancel(d,'The Wi-Fi camera could not take a photo. Check its screen and camera permission.');return {ok:false};}
   const limit=job.preview?350000:6*1024*1024;
   if(typeof data.base64!=='string'||data.base64.length>limit||!Number.isSafeInteger(data.width)||!Number.isSafeInteger(data.height)||data.width<1||data.height<1||data.width>16384||data.height>16384)throw fail('Invalid Wi-Fi camera photo.',400);
   const bytes=Buffer.from(data.base64,'base64');
   if(bytes.length<100||bytes.length>4*1024*1024||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217||bytes.toString('base64')!==data.base64)throw fail('Invalid Wi-Fi camera photo.',400);
   clearTimeout(job.timer);d.jobs.shift();d.seen=now();
   // Phone and PC clocks may differ. The fresh request/receipt bounds freshness.
   job.resolve({base64:data.base64,width:data.width,height:data.height,capturedAt:new Date(now()).toISOString()});wake(d);return {ok:true};
  },
  stop(token,data){const d=byToken(token);if(d.client!==data.client)throw fail('Invalid camera session.',403);d.ready=false;cancel(d,'Wi-Fi camera stopped.');return {ok:true};},
  capture(id,preview=false){
   const d=device(id);if(!live(d))return Promise.reject(fail('Wi-Fi camera not connected. Keep its camera page visible.'));
   if(d.jobs.length>=3)return Promise.reject(fail('Wi-Fi camera is busy.'));
   return new Promise((resolve,reject)=>{const job={id:randomUUID(),preview:preview===true,resolve,reject};job.timer=setTimeout(()=>{const index=d.jobs.indexOf(job);if(index>=0)d.jobs.splice(index,1);reject(fail('Wi-Fi camera timed out. Keep its page visible and check Wi-Fi.'));wake(d);},timeoutMs);d.jobs.push(job);wake(d);});
  },
  close(){closed=true;for(const d of devices.values())cancel(d,'Application closed.');devices.clear();}
 };
}
