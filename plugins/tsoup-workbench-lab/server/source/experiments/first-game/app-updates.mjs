import {readFile,mkdir,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';

export const updateEndpoint='https://tsoup.pages.dev/releases/latest.json';
const day=86400000;
function version(s){return typeof s==='string'&&/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(s)?s.split('.').map(Number):null;}
export function newerVersion(a,b){const x=version(a),y=version(b);if(!x||!y)return false;for(let i=0;i<3;i++){if(x[i]!==y[i])return x[i]>y[i];}return false;}
function validManifest(m){
 if(!m||m.schema!==1||!version(m.version))return null;
 const allowed='https://github.com/1000Flies/tsoup/releases/tag/v'+m.version;
 if(m.downloadUrl!==allowed||m.notesUrl!==allowed)return null;
 return {schema:1,version:m.version,downloadUrl:allowed,notesUrl:allowed};
}
// No network or disk work is awaited by launch, state reads or gameplay.
export function appUpdates({directory,currentVersion,fetcher=fetch,now=Date.now,delayMs=15000,timeoutMs=5000}={}){
 const path=join(directory,'update-check.json');
 let record={},notice=null,closed=false,timer,controller,pending;
 let writes=Promise.resolve();
 function save(){const text=JSON.stringify(record);writes=writes.then(async()=>{await mkdir(directory,{recursive:true});await writeFile(path+'.tmp',text);await rename(path+'.tmp',path);}).catch(()=>{});return writes;}
 function refresh(){const m=validManifest(record.manifest);notice=m&&newerVersion(m.version,currentVersion)?m:null;}
 async function check(){
  if(closed)return;
  if(pending)return pending;
  pending=(async()=>{
   try{record=JSON.parse(await readFile(path,'utf8'));if(!record||typeof record!=='object'||Array.isArray(record))record={};}catch{record={};}
   if(closed)return;
   refresh();
   const age=now()-record.checkedAt;
   if(Number.isFinite(age)&&age>=0&&age<day)return;
   record.checkedAt=now();void save();
   controller=new AbortController();let timeout;
   try{
    // Race also bounds non-cooperative transports; abort stops a real fetch/body read.
    const work=(async()=>{
     const r=await fetcher(updateEndpoint,{signal:controller.signal,redirect:'error',headers:{accept:'application/json'},cache:'no-store'});
     if(!r.ok||!/^application\/json(?:;|$)/i.test(r.headers.get('content-type')||''))throw Error('Invalid update response');
     const reader=r.body.getReader();let size=0;const chunks=[];
     try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>4096)throw Error('Update response too large');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
     const m=validManifest(JSON.parse(Buffer.concat(chunks).toString('utf8')));if(!m)throw Error('Invalid update metadata');return m;
    })();
    const m=await Promise.race([work,new Promise((_,reject)=>{timeout=setTimeout(()=>{controller.abort();reject(Error('Update timeout'));},timeoutMs);timeout.unref?.();})]);
    if(!closed){record.manifest=m;refresh();void save();}
   }catch{/* Offline, invalid and unavailable updates must never interrupt the app. */}
   finally{clearTimeout(timeout);controller=null;}
  })().finally(()=>{pending=null;});
  return pending;
 }
 return {
  start(){if(!timer&&!closed){timer=setTimeout(()=>{void check();},delayMs);timer.unref?.();}},
  view(){return notice?{version:notice.version}:null;},
  target(action){if(!notice||action!=='download')throw Error('No update available');return notice.downloadUrl;},
  close(){closed=true;clearTimeout(timer);controller?.abort();},
  check,flush:()=>writes
 };
}
