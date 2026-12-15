import {readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
const fail=(text,status=409)=>Object.assign(Error(text),{status});
const id=/^[a-f0-9]{32}$/;
const terminal=new Set(['done','error','cancelled']);
export async function desktopDictation(directory,{now=Date.now,current=()=>null,sessionSource,setSessionSource,controlSurface=()=> 'device'}={}){
 const file=join(directory,'desktop-microphone.json');let config={enabled:false,deviceId:'',label:'',source:'phone',revision:0},owner=null,job=null,saving=false;
 try{const stored=JSON.parse(await readFile(file,'utf8'));config={...config,...stored,source:stored.source||(stored.enabled?'computer':'phone')};}catch(e){if(e.code!=='ENOENT')throw e;}
 const source=()=>sessionSource?sessionSource():config.source;
 let sourceStamp='',sourceRevision=config.revision||0;
 function revision(){const stamp=JSON.stringify([current(),source(),config.revision]);if(stamp!==sourceStamp){sourceStamp=stamp;sourceRevision++;}return sourceRevision;}
 const online=()=>!!owner&&now()-owner.seen<8000;
 function expire(){if(job&&!terminal.has(job.state)&&(job.session!==current()||!online()||now()-job.phoneSeen>12000||now()-job.started>600000)){job.state='cancelled';job.command='cancel';job.error='Computer dictation stopped. Your draft is preserved.';}}
 const publicJob=()=>job?{id:job.id,state:job.state,text:job.text,error:job.error||'',version:job.version}:null;
 async function persist(next){
  if(saving)throw fail('Microphone settings are being saved. Try again.');saving=true;
  try{const tmp=file+'.'+randomUUID()+'.tmp';await writeFile(tmp,JSON.stringify(next,null,2));await rename(tmp,file);config=next;}
  finally{saving=false;}
 }
 function ownerCheck(d){if(!online()||owner.id!==d.owner)throw fail('Enable the computer microphone again.');owner.seen=now();}
 return {
  config:()=>({...config,source:source(),revision:revision()}),
  view(){expire();return {enabled:config.enabled,available:config.enabled&&online(),label:config.label,source:source(),revision:revision(),busy:!!job&&!terminal.has(job.state)};},
  async configure(d){
   if(typeof d.enabled!=='boolean'||typeof d.deviceId!=='string'||d.deviceId.length>512||typeof d.label!=='string'||d.label.length>300||d.enabled&&!d.deviceId)throw fail('Choose a computer microphone.',400);
   if(job&&!terminal.has(job.state)){job.state='cancelled';job.command='cancel';}
   const chosenSource=d.enabled||controlSurface()==='computer'?'computer':'phone';
   if(setSessionSource)await setSessionSource(chosenSource);
   await persist({enabled:d.enabled,deviceId:d.deviceId,label:d.label,source:chosenSource,revision:config.revision+1});owner=null;return this.config();
  },
  async source(d){
   expire();if(!['phone','computer'].includes(d.source))throw fail('Choose a dictation microphone.',400);
   if(job&&!terminal.has(job.state))throw fail('Stop dictation before changing the microphone.');
   if(d.source!==source()){if(setSessionSource)await setSessionSource(d.source);else await persist({...config,source:d.source,revision:config.revision+1});}
   return this.view();
  },
  claim(d){if(!id.test(d.owner)||!config.enabled)throw fail('Enable the computer microphone again.');if(online()&&owner.id!==d.owner)throw fail('Computer microphone is open in another tab.');owner={id:d.owner,seen:now()};return this.view();},
  poll(d){
   if(owner?.id===d.owner)owner.seen=now();ownerCheck(d);expire();
   return {job:job?{...publicJob(),command:job.command,language:job.language}:null,...this.view()};
  },
  update(d){
   ownerCheck(d);expire();if(!job||job.id!==d.id||terminal.has(job.state))return {ok:false};
   if(!Number.isSafeInteger(d.version)||d.version<=job.version)return {ok:false};
   if(typeof d.text!=='string'||d.text.length>4000||!['starting','listening','stopping','done','error'].includes(d.state)||typeof d.error!=='string'||d.error.length>300)throw fail('Invalid dictation update.',400);
   job.text=d.text;job.state=d.state;job.error=d.error;job.version=d.version;return {ok:true};
  },
  start(d){
   expire();if(!id.test(d.id)||typeof d.language!=='string'||!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/.test(d.language))throw fail('Invalid dictation request.',400);
   if(job?.id===d.id){if(job.session!==d.session)throw fail('STALE');return publicJob();}
   if(d.session!==current())throw fail('STALE');if(!config.enabled||!online())throw fail('Enable the computer microphone on the computer.');
   if(job&&!terminal.has(job.state))throw fail('The computer microphone is already in use.');
   job={id:d.id,session:d.session,language:d.language,started:now(),phoneSeen:now(),state:'starting',command:'start',text:'',version:0};return publicJob();
  },
  read(d){expire();if(job?.id!==d.id)throw fail('Dictation has ended.');job.phoneSeen=now();return publicJob();},
  stop(d){expire();if(job?.id!==d.id)throw fail('Dictation has ended.');job.phoneSeen=now();if(!terminal.has(job.state)){job.command='stop';job.state='stopping';}return publicJob();},
  cancel(d){if(job?.id===d.id){job.state='cancelled';job.command='cancel';}return {ok:true};},
  release(d){if(owner?.id===d.owner){owner=null;expire();}return {ok:true};},
  close(){owner=null;expire();}
 };
}
