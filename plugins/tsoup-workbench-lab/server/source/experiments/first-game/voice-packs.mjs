import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';

const greekRepo='myned-ai/pocket-tts-greek';
const greekRevision='dec427fbd4f092faba503dff4d36771db2a54afe';
const greekFiles=[
  ['greek.yaml',3130,'74bf3669c9adbcd7a3efc5f32d73fade451e27650c89f8ba05b0b6e2c9920d8c'],
  ['model.safetensors',438033312,'58d3acbcdf8f7ec2a407010e418175afabc1c9a2684e048f27108e07da77d1ec'],
  ['tokenizer.model',73639,'33f5bc407cab4d5277fee30cd880bb637f5d59a2e699938864e166caca95a361'],
  ['voices/eleni.wav',710764,'583c41ed2503f11427ab3a747f87395d442a9ca99fe328e635cd23d2fa85cf74'],
  ['voices/kostas.wav',621676,'fe1007c6ee95c320da293c7f232a21ed9ebd56f149c9c619b07714c274b1f018'],
  ['voices/athina.wav',541804,'7af7bf09ac04934f1860c7e6d888d1e4b209eb1fc5bfd115600215da6c3404c8'],
  ['voices/spyros.wav',656492,'32a6289aa30afb77f4ad33369acf0600ba6e3e123bc2ba029a9352c1eb92ddc4'],
  ['voices/katerina.wav',487532,'a85b34c31a315e16a13e0997ad352ef0ba1499e7c96577b563d82417ef6089e5'],
  ['voices/nikos.wav',682092,'9a88054a5e4c3d92cbfa71396590489c6e57806d14008d80d4d0ee3f351abacd'],
  ['README.md',6349,'46b66cb670cb57cc4bdc44b2b4326e434dcefe7c2d34a32667b5deaf767d9ca8']
];
const ltRepo='RobertasTa/lt_LT-reginute1-medium';
const ltRevision='c07c92892aca8831b78a20fe4b8cdf7556c1a781';
async function jsonFrom(url){
  const res=await fetch(url,{signal:AbortSignal.timeout(17000)});if(!res.ok)throw Error('Could not check this voice version.');
  return res.json();
}
export async function latestVoice(v){
  if(v.language==='el'){
    const info=await jsonFrom('https://huggingface.co/api/models/'+greekRepo+'?blobs=true');
    if(info.sha===greekRevision)return {status:'current'};
    const prior=await jsonFrom('https://huggingface.co/api/models/'+greekRepo+'/revision/'+greekRevision+'?blobs=true');
    const same=greekFiles.filter(([p])=>p!=='README.md').every(([p])=>{
      const orig=prior.siblings.find(x=>x.rfilename===p);
      return orig && info.siblings.some(x=>x.rfilename===p && x.blobId===orig.blobId);
    });
    return {status:same?'current':'review'};
  }
  const repo='rhasspy/piper-voices',info=await jsonFrom('https://huggingface.co/api/models/'+repo);
  if(!/^[a-f0-9]{40}$/.test(info.sha))throw Error('Could not check this voice version.');
  const all=await jsonFrom('https://huggingface.co/'+repo+'/resolve/'+info.sha+'/voices.json');
  const entry=all[v.baseKey] || Object.values(all).find(e=>e.aliases?.includes(v.baseKey)) ||
    Object.values(all).find(e=>e.language?.code?.replace('_','-')===v.code && Object.entries(e.files||{}).some(([p,f])=>p.endsWith('.onnx') && f.md5_digest===v.md5));
  if(!entry || entry.language?.code?.replace('_','-')!==v.code)return {status:'review'};
  if(v.speakers && Object.entries(v.speakers).some(([s,id])=>entry.speaker_id_map?.[s]!==id))return {status:'review'};
  const file=Object.keys(entry.files).find(p=>p.endsWith('.onnx'));
  if(!file || !/^[\w./-]+$/.test(file) || file.includes('..') || file.startsWith('/'))return {status:'review'};
  const m=entry.files[file],c=entry.files[file+'.json'];
  if(![m,c].every(f=>f && /^[0-9a-f]{32}$/.test(f.md5_digest) && Number.isSafeInteger(f.size_bytes) && f.size_bytes>0) ||
    m.size_bytes>1024*1024*1024 || c.size_bytes>10000000)return {status:'review'};
  const version={release:info.sha,file,md5:m.md5_digest,bytes:m.size_bytes,configMd5:c.md5_digest,configBytes:c.size_bytes};
  return {status:v.md5===version.md5 && v.configMd5===version.configMd5?'current':'available',version};
}
const ltFiles=[
  ['phonemize_lithuanian.py',19472,'fe67149a297435ad7d4283bdc230efce745896eff2c1688489967b59584e413f'],
  ['lt_kirciai.tsv',3020751,'193a67c77e20c1d15a2b6c8cddd7b632ed5bce6a4985cca2008b5c48daf57f84'],
  ['lt_kreipiniai.tsv',1687,'02d87d9262596beea94f2d0ca5f6b88bb7f12ccdda6499c058dbbfbc1f13ec89'],
  ['lt_raides.tsv',1665,'e3b81bb7d64177236203e3c8304e3c92cd5e414da3c5a513b265a3258e2e4db1'],
  ['skaiciu_pletiklis.py',34197,'906e256913bb399c5fce67f9ae914f6833ce01ea4c222f908b6c340351b4a1ab'],
  ['zodziai_trumpi.txt',237818,'d31f30d1cd088953e20fee14028945ac877cccf4e939936a70070d0ea38ea4f3'],
  ['MODEL_CARD',6680,'eafd8b5aaacfee9d3710e0211295bf4aeaf7cd3bc9c4310bd139bb0503c14b7c']
];
const greekNames={eleni:'Ελένη',kostas:'Κώστας',athina:'Αθηνά',spyros:'Σπύρος',katerina:'Κατερίνα',nikos:'Νίκος'};
export const greekVoices=Object.entries(greekNames).map(([speaker,name])=>({
  key:'pocket-el-'+speaker,baseKey:'pocket-el',code:'el-GR',language:'el',name,speakerId:speaker,
  engine:'Pocket TTS',bytes:greekFiles.reduce((sum,file)=>sum+file[1],0),
  source:'https://huggingface.co/'+greekRepo
}));
export const greekDir=dir=>join(dir,'pocket-el',greekRevision);
export const lithuanianDir=dir=>join(dir,'piper-lt',ltRevision);
export const greekReady=dir=>existsSync(join(greekDir(dir),'local.yaml'));
export const lithuanianReady=dir=>existsSync(join(lithuanianDir(dir),'ready'));

async function matches(file,size,digest,algorithm){
  if(!existsSync(file)||(await stat(file)).size!==size)return false;
  const hash=createHash(algorithm);
  for await(const chunk of createReadStream(file))hash.update(chunk);
  return hash.digest('hex')===digest;
}
// Verify before publishing. An interrupted install can reuse each completed file.
export async function installFile({url,dest,size,digest,algorithm='sha256',staged,onBytes}){
  if(await matches(dest,size,digest,algorithm)){onBytes?.(size);return;}
  const part=dest+'.'+randomUUID()+'.part';
  await mkdir(dirname(dest),{recursive:true});
  try{
    let source;
    if(staged && await matches(staged,size,digest,algorithm))source=createReadStream(staged);
    else{
      const response=await fetch(url,{signal:AbortSignal.timeout(900000)});
      if(!response.ok || !response.body)throw Object.assign(Error('Voice download failed. Try again.'),{httpStatus:response.status});
      source=response.body;
    }
    const hash=createHash(algorithm);let received=0;
    const verify=new Transform({transform(chunk,encoding,callback){
      received+=chunk.length;
      if(received>size)return callback(Error('Invalid voice download'));
      hash.update(chunk);onBytes?.(chunk.length);callback(null,chunk);
    }});
    await pipeline(source,verify,createWriteStream(part,{flags:'wx'}));
    if(received!==size || hash.digest('hex')!==digest)throw Error('Invalid voice download');
    await rename(part,dest);
  }finally{await rm(part,{force:true});}
}
async function installFiles(dir,repo,revision,files,staging,onBytes){
  let head;
  for(const [name,size,digest] of files){
    const spec={dest:join(dir,name),size,digest,staged:staging && join(staging,name),onBytes};
    const base='https://huggingface.co/'+repo+'/resolve/';
    try{await installFile({...spec,url:base+revision+'/'+name});}
    catch(e){
      if(![404,410].includes(e.httpStatus))throw e;
      head??=await jsonFrom('https://huggingface.co/api/models/'+repo+'?blobs=true');
      const found=head.siblings?.find(s=>s.lfs?.sha256===digest) || head.siblings?.find(s=>s.rfilename===name);
      if(!found || !/^[a-f0-9]{40}$/.test(head.sha))throw e;
      await installFile({...spec,url:base+head.sha+'/'+found.rfilename.split('/').map(encodeURIComponent).join('/')});
    }
  }
}
export async function installGreek(dir,staging,onBytes){
  const folder=greekDir(dir);
  await installFiles(folder,greekRepo,greekRevision,greekFiles,staging,onBytes);
  const config=await readFile(join(folder,'greek.yaml'),'utf8');
  const temp=join(folder,'local-'+randomUUID()+'.yaml');
  await writeFile(temp,config.replaceAll('hf://'+greekRepo+'/','./'));
  await rename(temp,join(folder,'local.yaml'));
}
export async function installLithuanian(dir){
  const folder=lithuanianDir(dir);
  await installFiles(folder,ltRepo,ltRevision,ltFiles);
  await writeFile(join(folder,'ready'),ltRevision);
}
