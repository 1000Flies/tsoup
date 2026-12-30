import {requestedSlots} from '../mcp-workbench/manual-capture.mjs';
import {readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {actorFor} from './players.mjs';
import {tableSetupActive} from './table-setup.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {cameraPreview} from './camera-preview.mjs';

const fail=(message,status=409)=>Object.assign(new Error(message),{status});
const idPattern=/^[a-f0-9]{32}$/;
export function cameraSlots(value){
  if(!Array.isArray(value)||value.length>4)throw fail('Choose up to four cameras.',400);
  const slots=value.map(s=>{
    if(!s||!/^camera-[1-4]$/.test(s.id)||typeof s.deviceId!=='string'||!s.deviceId||s.deviceId.length>512||
      !['table','ai_cards'].includes(s.role)||typeof s.label!=='string'||s.label.length>80||typeof s.enabled!=='boolean')throw fail('Check the camera settings.',400);
    if(s.owner!=null&&!['ai-1','ai-2','ai-3'].includes(s.owner))throw fail('Choose the owner of this private hand.',400);
    return {id:s.id,deviceId:s.deviceId,...(typeof s.deviceName==='string'&&s.deviceName?{deviceName:s.deviceName.slice(0,120)}:{}),role:s.role,...(s.role==='ai_cards'?{owner:s.owner||'ai-1'}:{}),label:s.label.trim(),enabled:s.enabled};
  });
  if(new Set(slots.map(s=>s.id)).size!==slots.length||new Set(slots.map(s=>s.deviceId)).size!==slots.length)throw fail('Choose each camera only once.',400);
  return slots;
}

// The desktop owns the USB devices; the paired handset only requests fresh stills.
// A short lease prevents two tabs opening or answering for the same rig.
export async function cameraRig(directory,{savePhoto,current,now=Date.now,timeoutMs=18000,leaseMs=15000,remoteAvailable=()=>false}={}){
  const file=join(directory,'cameras.json');let config={revision:0,slots:[]},preset={slots:[]};
  try{const saved=JSON.parse(await readFile(file,'utf8'));preset={slots:cameraSlots(saved.slots)};
    if(saved.reviewedTableViews!==true){
      let primary=false;
      for(const slot of preset.slots){
        if(!slot.enabled||slot.role!=='table')continue;
        if(primary)slot.enabled=false;
        primary=true;
      }
    }}
  catch(e){if(e.code!=='ENOENT')throw e;}
  let owner=null,pending=null,saving=false,closed=false,discovery=null;
  const completed=new Map();
  const waiters=new Set();
  const wake=()=>{for(const done of [...waiters])done();};
  const active=()=>config.slots.filter(s=>s.enabled);
  const alive=()=>!!owner&&now()-owner.seen<leaseMs;
  let lastAck=0;
  const preview=cameraPreview({now,current,slots:active,online:alive,wake,busy:()=>!!pending});
  const cameraScope=randomUUID();
  const describeCamera=({id,deviceId,deviceName,label,role,owner})=>({
    id,label,role,owner,deviceName,deviceKey:createHash('sha256').update(cameraScope).update(deviceId).digest('hex').slice(0,20)
  });
  function view(){
    const online=alive(),configured=active(),using=online?configured:[];
    // Remembered assignments are not a request to use cameras. Only a live
    // desktop owner opts in; stopping it or losing its lease restores phone-only play.
    return {tableOnly:true,handOnly:true,allHands:true,captureExpected:!!owner&&configured.length>0,revision:config.revision,configuredCount:configured.length,count:using.length,online,
      mode:'sequential',captureTimeoutMs:online?Math.max(timeoutMs,20000+using.length*20000):timeoutMs,
      ready:using.length>0&&using.every(s=>owner.ready.includes(s.id)&&(!s.deviceId.startsWith("wifi:")||remoteAvailable(s.deviceId))),
      missingCameras:configured.filter(s=>!online||!owner.ready.includes(s.id)||(s.deviceId.startsWith('wifi:')&&!remoteAvailable(s.deviceId))).map(describeCamera),
      cameras:using.filter(s=>owner.ready.includes(s.id)&&(!s.deviceId.startsWith("wifi:")||remoteAvailable(s.deviceId))).map(describeCamera),configuredCameras:configured.map(describeCamera)};
  }
  function checkMatch(d){const s=current();if(d.session!==s.matchId||d.revision!==s.revision)throw fail('STALE');if(s.busy)throw fail('BUSY');if(['lobby','preparing','finished'].includes(s.phase))throw fail('PHASE');}
  function checkOwner(d){if(!alive()||owner.id!==d.owner)throw fail('Camera connection expired. Enable cameras on the computer.');owner.seen=now();}
  function rejectPending(message){if(pending){clearTimeout(pending.timer);pending.reject(fail(message));pending=null;}}
  function signature(d){return JSON.stringify([d.session,d.revision,d.trigger,d.cameraId||null,d.audience||null,d.kind||null,d.tableOnly===true,d.handOnly===true,d.requestEvent||null,d.handCameraId||null,d.cameraRevision??null]);}
  function known(d){const previous=completed.get(d.id);if(previous&&previous.key!==signature(d))throw fail('CAPTURE_CHANGED');return previous?.result;}
  const pollResult=()=>({job:pending&&!pending.processing?{id:pending.id,trigger:pending.trigger,slots:pending.slots}:null,preview:preview.command(),...view()});
  return {
    view(){
      const status=view();
      if(status.count&&status.configuredCameras.some(c=>c.role==='ai_cards')){
        const game=current?.()||{};status.moveRecipient=actorFor(game,{kind:game.phase==='input'?'info':'finish'});
      }
      return status;
    },config:()=>structuredClone({...config,preset}),
    cancelCapture(d){if(pending&&pending.id===d.captureId&&pending.session===d.session)rejectPending('CANCELLED');return {ok:true};},
    previewStart(d){
      if(d?.cameraRevision!=null&&d.cameraRevision!==config.revision)throw fail('Camera settings changed. Reload this page.');
      const slot=active().find(s=>s.id===d?.cameraId);
      if(!slot)throw fail('Choose an enabled camera.');
      // Private preview must be an explicit selection of this assignment.
      // Old controllers that only knew the table cannot open a reassigned slot.
      if(slot.role==='ai_cards'&&(d.cameraRevision!==config.revision||
        d.privateOwner!==slot.owner||d.deviceKey!==describeCamera(slot).deviceKey))
        throw fail('Camera settings changed. Reload this page.');
      return preview.start(d);
    },previewRead(d){
      const state=preview.read(d);
      if(state.status==='error'&&active().some(s=>s.id===state.cameraId&&!s.deviceId.startsWith('wifi:')))state.status='stalled';
      return state;
    },previewStop:d=>preview.stop(d),
    async previewFrame(d){
      checkOwner(d);const result=preview.publish(d);
      if(result.ok&&d.paced){
        const delay=Math.min(80,80-(Date.now()-lastAck));
        if(delay>0)await new Promise(done=>setTimeout(done,delay));
        lastAck=Date.now();
        if(preview.command()?.version!==d.version||pending)return {ok:false};
      }
      return result;
    },
    previewSwitch(d){checkOwner(d);return d.cameraId?preview.switch(d.cameraId):preview.stop();},
    discovery(d={}){
      if(d.devices!==undefined){
        if(!Array.isArray(d.devices)||d.devices.length>32||d.devices.some(name=>typeof name!=='string'||name.length>300)||
          (d.error!=null&&(typeof d.error!=='string'||d.error.length>80)))throw fail('Check the camera settings.',400);
        discovery={devices:[...d.devices],error:d.error||null,at:new Date(now()).toISOString()};
      }
      return discovery||{devices:[],error:null,at:null};
    },
    async configure(d){
      if(saving||pending||alive())throw fail('Stop cameras before changing their settings.');
      if(d.revision!==config.revision)throw fail('Camera settings changed. Reload this page.');
      if(current?.()?.players?.count>1&&d.slots?.some(s=>s.enabled&&s.role==='ai_cards'&&!current().players.opponents.some(p=>p.id===s.owner)))throw fail('Choose the owner of each private camera.',400);
      const next={revision:config.revision+1,slots:cameraSlots(d.slots)};
      config=next;owner=null;return this.config();
    },
    async savePreset(d){
      if(saving)throw fail('Camera settings are being saved.');
      const next={reviewedTableViews:true,slots:cameraSlots(d.slots)};saving=true;const tmp=file+'.'+randomUUID()+'.tmp';
      try{await writeFile(tmp,JSON.stringify(next,null,2));await rename(tmp,file);preset=next;return this.config();}finally{saving=false;}
    },
    claim(d){
      if(closed||saving||!idPattern.test(d.owner))throw fail('Check the camera settings.',400);
      if(d.revision!==config.revision)throw fail('Camera settings changed. Reload this page.');
      if(alive()&&owner.id!==d.owner)throw fail('Cameras are already open in another tab.');
      rejectPending('Camera connection changed. Try sending again.');owner={id:d.owner,seen:now(),ready:[]};wake();return this.config();
    },
    poll(d){
      // A throttled or resumed tab may renew its own expired lease, but can
      // never take it away from another tab which has since claimed the rig.
      if(!closed&&owner?.id===d.owner)owner.seen=now();
      checkOwner(d);owner.ready=Array.isArray(d.ready)?d.ready.filter(id=>active().some(s=>s.id===id)):[];
      
      return pollResult();
    },
    async wait(d){
      const initial=this.poll(d);if(initial.job||initial.preview?.version!==d.previewVersion)return initial;
      await new Promise(resolve=>{const done=()=>{clearTimeout(timer);waiters.delete(done);resolve();};const timer=setTimeout(done,4000);waiters.add(done);});
      checkOwner(d);return pollResult();
    },
    stop(d){if(owner?.id===d.owner){owner=null;preview.stop();rejectPending('Cameras stopped. Send the message again.');wake();}return {ok:true};},
    async capture(d){
      if(!d||!idPattern.test(d.id)||!['automatic','extra'].includes(d.trigger))throw fail('BAD_CAPTURE',400);
      if((d.cameraRevision!=null&&d.cameraRevision!==config.revision)||(d.deviceKey!=null&&!active().some(s=>s.id===d.cameraId&&describeCamera(s).deviceKey===d.deviceKey)))throw fail('Photo source changed. Check the camera and try again.');
      if(d.tableOnly!==undefined||d.handOnly!==undefined){
        if((d.tableOnly!==undefined&&d.handOnly!==undefined)||!(d.tableOnly===true||d.handOnly===true)||d.trigger!=='automatic'||!['finish','declare','next','react','info','continue','decline'].includes(d.kind))throw fail('BAD_CAPTURE',400);
      }
      if(d.cameraId!=null&&(d.trigger!=='extra'||!active().some(s=>s.id===d.cameraId&&(s.role==='table'||d.audience===(s.owner||'ai-1')))||!['public',...(current().players?.opponents?.map(p=>p.id)||['ai-1'])].includes(d.audience)))throw fail('BAD_CAPTURE',400);
      if(d.audience!=null&&!d.cameraId&&(d.trigger!=='automatic'||!['public',...(current().players?.opponents?.map(p=>p.id)||['ai-1'])].includes(d.audience)))throw fail('BAD_CAPTURE',400);
      if(d.handCameraId!==undefined&&d.requestEvent===undefined)throw fail('BAD_CAPTURE',400);const old=known(d);if(old)return old;
      checkMatch(d);
      // Also tolerate a handset whose last poll preceded Stop cameras.
      if(!view().count){if(d.trigger==='extra'||['setup','prepare'].includes(d.kind))throw fail('No photo was taken. Check the camera connection.');return {photos:[],trigger:d.trigger};}
      if(pending){if(pending.id===d.id&&pending.key===signature(d))return pending.promise;throw fail('Another camera capture is in progress.');}
      if(d.kind!=null&&!['setup','prepare','declare','react','finish','continue','info','next','decline','correct'].includes(d.kind))throw fail('BAD_CAPTURE',400);
      const state=current(),setup=tableSetupActive(state);
      const recipient=setup?(d.audience||'public'):actorFor(state,{kind:d.kind||(state.phase==='handover'?'next':'finish')});
      if(d.requestEvent!==undefined&&!requestedSlots(state,d,setup?d.audience:actorFor(state,{kind:'info'}),active()))throw fail('STALE');
      const sharedAction=d.trigger==='automatic'&&(setup?
        recipient==='public'&&['setup','prepare'].includes(d.kind):
        ['finish','declare','next','react','info','continue','decline'].includes(d.kind))?d.kind:null;
      const seats=state.players?.opponents?.map(p=>p.id)||['ai-1'];
      const requested=active().filter(s=>{
        if(d.cameraId)return s.id===d.cameraId||s.id===d.handCameraId;
        if(s.role==='table')return !d.handOnly;
        if(d.tableOnly)return false;
        if(sharedAction)return s.role==='ai_cards'&&seats.includes(s.owner||'ai-1');
        return (!d.handOnly&&setup&&recipient==='public')||(s.owner||'ai-1')===recipient;
      });
      const available=s=>owner.ready.includes(s.id)&&(!s.deviceId.startsWith('wifi:')||remoteAvailable(s.deviceId));
      const slots=d.trigger==='automatic'?requested.filter(available):requested;
      const requireAll=!!sharedAction||d.trigger==='automatic'&&(setup||['setup','prepare'].includes(d.kind));
      if(requireAll&&(!requested.length||slots.length!==requested.length))throw fail('Check the camera connection.');
      if(!slots.length)return {photos:[],trigger:d.trigger};
      if(!slots.every(s=>owner.ready.includes(s.id)&&(!s.deviceId.startsWith('wifi:')||remoteAvailable(s.deviceId))))throw fail('Cameras are not ready. Enable them on the computer.');
      let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});
      const job={...d,sharedAction,requireAll,slots,key:signature(d),promise,resolve,reject,started:now(),processing:false};
      job.timer=setTimeout(()=>{if(pending===job)rejectPending('Camera capture timed out. Keep the desktop page open and try again.');},view().captureTimeoutMs);
      pending=job;wake();return promise;
    },
    async complete(d){
      checkOwner(d);
      if(completed.has(d.id))return {ok:true};
      const job=pending;if(!job||job.id!==d.id)throw fail('CAPTURE_EXPIRED');
      if(job.processing)throw fail('Another camera capture is in progress.');
      if(d.error){rejectPending('A camera could not take a photo. Check the cameras on the computer.');return {ok:false};}
      const failed=d.failed||[];
      if(!Array.isArray(failed)||new Set(failed).size!==failed.length||failed.some(id=>!job.slots.some(s=>s.id===id))||failed.length&&job.trigger!=='automatic')throw fail('Incomplete camera capture.',400);
      if(job.requireAll&&failed.length){rejectPending('A camera could not take a photo. Check the cameras on the computer.');return {ok:false};}
      const slots=job.slots.filter(s=>!failed.includes(s.id));
      if(!Array.isArray(d.photos)||d.photos.length!==slots.length||new Set(d.photos.map(p=>p.cameraId)).size!==slots.length)throw fail('Incomplete camera capture.',400);
      // Validate every image before persisting any of the batch.
      const images=d.photos.map(p=>{
        const slot=slots.find(s=>s.id===p.cameraId),time=Date.parse(p.capturedAt);
        if(!slot||typeof p.base64!=='string'||p.base64.length>6*1024*1024||!Number.isFinite(time)||time<job.started-3000||time>now()+3000)throw fail('Invalid camera photo.',400);
        const bytes=Buffer.from(p.base64,'base64');
        if(bytes.length<100||bytes.length>4*1024*1024||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)throw fail('Invalid camera photo.',400);
        return {slot,bytes,capturedAt:p.capturedAt};
      });
      try{checkMatch(job);}catch(e){rejectPending(e.message);throw e;}job.processing=true;
      try{
        const photos=[];
        for(const {slot,bytes,capturedAt}of images.sort((a,b)=>slots.indexOf(a.slot)-slots.indexOf(b.slot))){
          const id=createHash('sha256').update(job.id+':'+slot.id).digest('hex').slice(0,32);
          const source={source:'camera',cameraId:slot.id,label:slot.label,role:slot.role,...(slot.role==='ai_cards'?{owner:slot.owner||'ai-1'}:{}),trigger:job.trigger,captureId:job.id,capturedAt,session:job.session,revision:job.revision};
          if(job.sharedAction)source.sharedAction=job.sharedAction;
          if(job.trigger==='extra')source.manual=true;
          if(job.cameraId)Object.assign(source,{manual:true,audience:job.audience,handCandidate:!job.requestEvent&&slot.role==='table'&&job.audience!=='public',...(job.requestEvent?{requestEvent:job.requestEvent}:{})});
          const receipt=await savePhoto(id,bytes,source);photos.push({id,receipt});
        }
        checkMatch(job);if(pending!==job)throw fail('CAPTURE_EXPIRED');
        const result={photos,trigger:job.trigger,...(failed.length?{skipped:job.slots.filter(s=>failed.includes(s.id)).map(describeCamera)}:{})};completed.set(job.id,{key:job.key,result});if(completed.size>100)completed.delete(completed.keys().next().value);
        clearTimeout(job.timer);pending=null;job.resolve(result);return {ok:true};
      }catch(e){if(pending===job)rejectPending(e.status?e.message:'Photos could not be saved. Try again.');throw e;}
    },
    close(){closed=true;owner=null;preview.stop();rejectPending('Cameras stopped. Send the message again.');wake();}
  };
}
