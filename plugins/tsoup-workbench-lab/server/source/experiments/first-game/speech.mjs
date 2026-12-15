import {leoStyle,currentCharacter} from './character-defaults.mjs';
import { readFileSync,existsSync,mkdirSync,writeFileSync,renameSync } from 'node:fs';
import { writeFile,mkdtemp,rm,copyFile,chmod } from 'node:fs/promises';
import { createHash,randomUUID,randomInt } from 'node:crypto';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { execFile,spawn } from 'node:child_process';
import { promisify } from 'node:util';
import {voiceShortlists} from './voice-shortlist.mjs';
import {voiceDescription} from './voice-descriptions.mjs';
import {voiceInstallFailure,voiceInstallStep} from './speech-install-status.mjs';
import { greekVoices,greekDir,greekReady,installGreek,installFile,lithuanianDir,lithuanianReady,installLithuanian,latestVoice } from './voice-packs.mjs';

const run=promisify(execFile),root=fileURLToPath(new URL('../../',import.meta.url));
const catalogue=JSON.parse(readFileSync(new URL('./i18n/voices.json',import.meta.url),'utf8'));
const allLocales=[...new Set(catalogue.voices.map(v=>v.code))].sort();
const firstLocales=['en-US','de-DE','fr-FR','es-ES','it-IT','pl-PL','lt-LT','el-GR','nl-NL','cs-CZ','pt-BR','ja-JP','ko-KR','zh-CN','en-GB','pt-PT'];
const locales=[...new Set([...firstLocales,...allLocales])];
// Restrict new UI choices only. Retain the full catalogue for saved matches/voices.
const visibleLocales=['en-US','el-GR','de-DE','fr-FR','es-ES'];
const variants=catalogue.voices.filter(v=>v.language!=='el').flatMap(v=>v.speakers
  ? Object.entries(v.speakers).map(([speaker,id])=>({...v,baseKey:v.key,key:v.key+'@'+id,speakerId:id,name:v.name+' / '+speaker}))
  : [{...v,baseKey:v.key,speakerId:0}]).concat(greekVoices);
const byKey=new Map(variants.map(v=>[v.key,v]));
const shortlists=voiceShortlists(variants);
// Descriptions supplied by the Greek voice publisher; never infer from character names.
const greekTypes={eleni:['Female voice',1,'Warm and calm'],athina:['Female voice',2,'Clear'],katerina:['Female voice',3,'Expressive'],
  kostas:['Male voice',1,'Clear'],spyros:['Male voice',2,'Deep and calm'],nikos:['Male voice',3,'Deep and lively']};
const voiceLabels=new Map();
for(const list of shortlists.values())for(const [i,v]of list.entries()){
  const [voiceType,voiceNumber,voiceTone]=greekTypes[v.speakerId]||[voiceDescription(v).voiceType,i+1,''];
  voiceLabels.set(v.key,{voiceType,voiceNumber,voiceTone});
}
const oldCharacters=[
  ['ada','Ada','Precise and concise.'],['leo','Leo','Friendly and conversational.'],
  ['maya','Maya','Playful with occasional light humour.'],['oscar','Oscar','Calm and methodical.'],
  ['iris','Iris','Patient and encouraging.']
].map(([id,name,style])=>({id,name,style}));
const previousLeoStyle="Use light, playful humour about the situation. One short joke occasionally, then say the move plainly.";
const defaultCharacters=[
  ['ada','Ada','The sharp rival','Speak in short, confident sentences. Occasionally tease a bold move, never the player. Be gracious about a loss.'],
  ['leo','Leo','The table comic',leoStyle],
  ['maya','Maya','The rules enthusiast','Delight in a precise detail. When useful, name the rule or count once. Keep routine moves brief.'],
  ['oscar','Oscar','The calm veteran','Speak slowly and economically, with quiet confidence. Acknowledge a clever play without coaching unasked.'],
  ['iris','Iris','The storyteller','Give an occasional vivid line in the theme of the game, followed by the exact action. Never invent a game effect.']
].map(([id,name,role,style])=>({id,name,role,style}));
const uvVersion='0.9.24';
const builds={
 'win32-x64':['x86_64-pc-windows-msvc.zip','cf9d6fa12017199d19c6f9a8f7f55811c8c04d70681b8cb6d89ffb179f08cf1f'],
 'win32-arm64':['aarch64-pc-windows-msvc.zip','40ceb66af2667fc9b4d30a65ad8b8795d4effc39a44019b4218ad03f8f1d5a14'],
 'darwin-x64':['x86_64-apple-darwin.tar.gz','fda9b3203cce6ec3a37177440c33c4c1963c4957fff17e2820c60ab6ccd625da'],
 'darwin-arm64':['aarch64-apple-darwin.tar.gz','89661d9a16682197086df54bb43d0b03e58e23d4d9360fc8c6c0166f2828fd71'],
 'linux-x64':['x86_64-unknown-linux-gnu.tar.gz','fb13ad85106da6b21dd16613afca910994446fe94a78ee0b5bed9c75cd066078']
};
const sha=(algo,data)=>createHash(algo).update(data).digest('hex');
const win=process.platform==='win32';
async function ensurePython(dir,install,language='en'){
  const pocket=language==='el';
  const runtime=pocket?'pocket-runtime':'runtime';
  const python=join(dir,runtime,win?'Scripts/python.exe':'bin/python');
  const extraLang=['zh','ja','th'].includes(language)?language:'';
  const marker=join(dir,runtime+(extraLang?'-'+extraLang:'')+'.ready');
  if(existsSync(python)&&existsSync(marker))return {python};
  // Developer installs may have the exact runtime used for the comparison samples.
  const dev=join(root,'.p0-tools','piper-samples','runtime');
  const devPython=join(homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies','python','python.exe');
  if(!install && !pocket && !extraLang && win && existsSync(devPython)&&existsSync(join(dev,'piper','__init__.py')))return {python:devPython,extra:dev};
  if(!install)throw Error('Voice unavailable');
  const exe=win?'uv.exe':'uv',local=join(dir,exe);
  let uv=local;
  if(!existsSync(local)){
    try{await run(exe,['--version'],{windowsHide:true});uv=exe;}catch{
      const build=builds[process.platform+'-'+process.arch];if(!build)throw Error('Voice unavailable');
      const temp=await mkdtemp(join(dir,'install-'));
      try{
        const name='uv-'+build[0],r=await voiceInstallStep('download-runtime',()=>fetch('https://github.com/astral-sh/uv/releases/download/'+uvVersion+'/'+name,{signal:AbortSignal.timeout(180000)}));
        if(!r.ok)throw Error('Voice download failed. Try again.');
        const bytes=Buffer.from(await r.arrayBuffer());if(sha('sha256',bytes)!==build[1])throw Error('Invalid runtime download');
        const archive=join(temp,name);await writeFile(archive,bytes);
        await voiceInstallStep('unpack-runtime',()=>run('tar',['-xf',archive,'-C',temp],{windowsHide:true}));
        const source=win?join(temp,exe):join(temp,name.replace('.tar.gz',''),exe);
        await copyFile(source,local);if(!win)await chmod(local,0o755);
      }finally{await rm(temp,{recursive:true,force:true});}
    }
  }
  const env={...process.env,UV_PYTHON_INSTALL_DIR:join(dir,'python'),UV_NO_PROGRESS:'1'};
  if(!existsSync(python))await voiceInstallStep('create-runtime',()=>run(uv,['venv','--python','3.12',join(dir,runtime)],{env,windowsHide:true,timeout:300000}));
  const packages=pocket?['pocket-tts==4.0.1']:['piper-tts'+(extraLang?'['+extraLang+']':'')+'==1.8.0'];
  if(pocket && process.platform!=='darwin')packages.push('--torch-backend','cpu');
  await voiceInstallStep('install-packages',()=>run(uv,['pip','install','--python',python,...packages],{env,windowsHide:true,timeout:900000,maxBuffer:4*1024*1024}));
  await writeFile(join(dir,runtime+'.ready'),pocket?'4.0.1':'1.8.0');if(extraLang)await writeFile(marker,'1.8.0');return {python};
}

export function speechService(directory,{lookupRelease=latestVoice,ensureRuntime=ensurePython}={}) {
  const dir=join(directory,'speech'),file=join(directory,'preferences.json');
  mkdirSync(dir,{recursive:true});
  let prefs=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{locale:'en-US',voices:{}};
  let child,opening,activeKey='',generation=0,status='',failure='',installing='',terminated=false;
  const requests=new Map(), cache=new Map();
  let transferred=0,transferTotal=0,installStage='',installResult=null;
  const versionsFile=join(dir,'versions.json');
  let versions=existsSync(versionsFile)?JSON.parse(readFileSync(versionsFile,'utf8')):{};
  const resolveVoice=v=>versions[v.baseKey]?{...v,...versions[v.baseKey]}:v;
  const loadKey=v=>v.baseKey+'@'+(v.release||'bundled');
  const fileFor=v=>join(dir,...(v.release?['versions',v.release]:[]),v.baseKey+'.onnx');
  const installed=v=>v.language==='el'?greekReady(dir):
    existsSync(fileFor(v))&&existsSync(fileFor(v)+'.json')&&(v.language!=='lt'||lithuanianReady(dir));
  function choices(locale){
    const list=(shortlists.get(locale)||[]).map(resolveVoice);
    const person=character().id;
    const saved=byKey.get(prefs.casting?.[person]?.[locale] || (person==='ada' && prefs.voices[locale]));
    if(saved?.code===locale && !list.some(v=>v.key===saved.key) && installed(resolveVoice(saved))){
      return [...list.slice(0,11),resolveVoice(saved)];
    }
    return list;
  }
  const characters=()=>defaultCharacters.map((base,i)=>{
    const custom=prefs.characters?.find(c=>c.id===base.id);
    if(!custom)return base;
    return currentCharacter({...base,name:custom.name,style:(custom.style===oldCharacters[i].style||(base.id==='leo'&&custom.style===previousLeoStyle))?base.style:custom.style});
  });
  const character=()=>characters().find(c=>c.id===prefs.character) || characters()[0];
  function defaultVoice(locale,person='ada'){
    const list=choices(locale),names=new Map();for(const voice of list)if(!names.has(voice.name)||voice.quality==='medium')names.set(voice.name,voice);
    if(locale==='lt-LT'&&person==='ada')return names.get('reginute1');
    if(locale==='pl-PL'&&person==='ada')return names.get('gosia');
    const type=['leo','oscar'].includes(person)?'Male voice':'Female voice';
    const matching=[...names.values()].filter(v=>voiceLabels.get(v.key)?.voiceType===type);
    if(matching.length)return matching[(type==='Male voice'?['leo','oscar']:['ada','maya','iris']).indexOf(person)%matching.length]||matching[0];
    return [...names.values()][Math.max(0,characters().findIndex(c=>c.id===person))%names.size];
  }
  function selected(){
    const list=choices(prefs.locale), pick=prefs.casting?.[character().id]?.[prefs.locale] || (character().id==='ada' && prefs.voices[prefs.locale]);
    const saved=list.find(v=>v.key===pick);if(saved)return saved;
    return defaultVoice(prefs.locale,character().id);
  }
  function view(){
    const v=selected();
    const transfer=installing && transferred && transferTotal?Math.min(100,Math.floor(100*transferred/transferTotal)):null;
    return {locale:prefs.locale,key:v.key,installed:installed(v),status,failure,installing,transfer,installStage,installResult,revision:prefs.revision||0,locales:visibleLocales,characters:characters(),character:character().id,
      voices:choices(prefs.locale).map(x=>({key:x.key,name:x.name,identity:x.language+':'+x.name,...(voiceLabels.get(x.key)||voiceDescription(x)),quality:x.quality,bytes:x.bytes,installed:installed(x),
        firstSetupGB:x.language==='el' && win && process.arch==='x64'?1.3:undefined,
        engine:x.engine||'Piper',source:x.source||'https://huggingface.co/rhasspy/piper-voices/blob/'+(x.release||catalogue.revision)+'/'+x.file.replace(/[^/]+$/,'MODEL_CARD')}))};
  }
  function stop(){
    generation++;child?.kill();child=null;opening=null;activeKey='';status='';cache.clear();
    for(const p of requests.values()){clearTimeout(p.timer);p.reject(Error('Voice unavailable'));}requests.clear();
  }
  function start(v){
    if(activeKey===loadKey(v) && opening)return opening;
    stop();activeKey=loadKey(v);status='Preparing voice…';const gen=generation;
    opening=(async()=>{
      const {python,extra}=await ensureRuntime(dir,false,v.language);
      if(gen!==generation || terminated)throw Error('Voice unavailable');
      const pocket=v.language==='el';
      const worker=fileURLToPath(new URL(pocket?'./pocket-worker.py':'./speech-worker.py',import.meta.url));
      const env={...process.env,PYTHONIOENCODING:'utf-8',HF_HUB_OFFLINE:'1'};
      const workerArgs=pocket?[worker]:[worker,fileFor(v)];
      if(v.language==='lt')workerArgs.push(lithuanianDir(dir));
      const args=extra?['-c','import sys,runpy; sys.path.insert(0,sys.argv.pop(1)); sys.argv=sys.argv[1:]; runpy.run_path(sys.argv[0],run_name="__main__")',extra,...workerArgs]:workerArgs;
      child=spawn(python,args,{env,cwd:pocket?greekDir(dir):undefined,windowsHide:true,stdio:['pipe','pipe','ignore']});
      const proc=child,lines=createInterface({input:proc.stdout});
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{proc.kill();reject(Error('Voice unavailable'));},60000);
        function died(reason){clearTimeout(timer);reject(reason instanceof Error?reason:Object.assign(Error('Voice unavailable'),{code:reason}));if(gen===generation){stop();failure='Voice unavailable';}}
        proc.once('error',died);proc.once('exit',died);proc.stdin.on('error',()=>{});
        lines.on('line',line=>{
          let m;try{m=JSON.parse(line);}catch{return;}
          if(m.ready){clearTimeout(timer);status='Voice is ready';failure='';resolve();return;}
          if(m.error&&!m.id){clearTimeout(timer);reject(Object.assign(Error('Voice unavailable'),{workerError:m.error}));return;}
          const p=requests.get(m.id);
          if(p && gen===generation){requests.delete(m.id);clearTimeout(p.timer);if(m.audio)p.resolve(Buffer.from(m.audio,'base64'));else p.reject(Error('Voice unavailable'));}
        });
      });
    })();
    opening.catch(()=>{if(gen===generation){stop();failure='Voice unavailable';}});
    return opening;
  }
  function warm(){const v=selected();if(installed(v)&&!terminated)start(v).catch(()=>{});}
  function save(locale,key,efforts,characterId,edit,matchId){
    if(installing)throw Error('A request is in progress.');
    if(!locales.includes(locale) || (key && byKey.get(key)?.code!==locale))throw Error('Unsupported language or voice');
    const next={...prefs,locale,revision:(prefs.revision||0)+1,voices:{...prefs.voices},efforts:efforts || prefs.efforts};
    const target=characterId || character().id;
    if(!characters().some(c=>c.id===target))throw Error('Unknown character');
    next.character=target;
    if(edit){
      if(typeof edit.name!=='string'||!edit.name.trim()||edit.name.length>80||typeof edit.style!=='string'||edit.style.length>400)throw Error('Invalid character');
      next.characters=characters().map(c=>c.id===target?{...c,name:edit.name.trim(),style:edit.style.trim()}:c);
    }
    if(key)next.casting={...next.casting,[target]:{...next.casting?.[target],[locale]:key}};
    if(matchId && (efforts || characterId || edit)){
      const override=prefs.activeOpponent?.matchId===matchId?{...prefs.activeOpponent}:{matchId};
      if(efforts){override.efforts=efforts;override.effortRevision=next.revision;}
      if(characterId || edit)override.persona=(edit?next.characters:characters()).find(c=>c.id===target);
      next.activeOpponent=override;
    }
    const tmp=file+'.tmp';writeFileSync(tmp,JSON.stringify(next),{mode:0o600});renameSync(tmp,file);
    const old=loadKey(selected());prefs=next;if(old!==loadKey(selected()) && activeKey!==loadKey(selected())){stop();failure='';}warm();return view();
  }
  function shuffle(matchId){
    const roster=characters(),person=roster[randomInt(roster.length)];
    const pool=choices(prefs.locale),voice=pool[randomInt(pool.length)];
    return save(prefs.locale,voice.key,undefined,person.id,undefined,matchId);
  }
  async function checkVersion(key){
    const selectedVoice=selected();if(key!==selectedVoice.key)throw Error('Voice unavailable');
    return (await lookupRelease(selectedVoice)).status;
  }
  async function install(key,update=false){
    const raw=byKey.get(key);if(!raw||raw.code!==prefs.locale||installing)throw Error('Voice unavailable');
    let v=resolveVoice(raw);
    installing=key;failure='';transferred=0;installResult=null;installStage='runtime';
    const onBytes=count=>{transferred+=count;};
    try{
      if(update){
        const found=await lookupRelease(v);
        if(found.status!=='available' || !found.version)throw Error('New voice files need compatibility review.');
        v={...v,...found.version};
      }
      await ensureRuntime(dir,true,v.language);
      installStage='files';
      transferTotal=v.bytes+(v.configBytes||0);
      if(v.language==='el')await installGreek(dir,join(root,'.p0-tools','pocket-greek-model'),onBytes);
      else{
        if(v.language==='lt')await installLithuanian(dir);
        async function download(revision,file){
          for(const [suffix,digest,size] of [['',v.md5,v.bytes],['.json',v.configMd5,v.configBytes]])await installFile({
          dest:fileFor(v)+suffix,size,digest,algorithm:'md5',onBytes,
          staged:join(root,'.p0-tools','piper-samples','voices',v.baseKey+'.onnx'+suffix),
          url:'https://huggingface.co/rhasspy/piper-voices/resolve/'+revision+'/'+file+suffix
          });
        }
        try{await download(v.release||catalogue.revision,v.file);}
        catch(e){
          if(![404,410].includes(e.httpStatus))throw e;
          const found=await lookupRelease(v);
          if(found.status!=='current'||!found.version)throw e;
          transferred=0;await download(found.version.release,found.version.file);
        }
      }
      installStage='activation';
      await start(v);
      if(update){
        const sample=await render(v,'1');
        if(sample.subarray(0,4).toString()!=='RIFF'||sample.length<100)throw Error('Voice unavailable');
        const {release,file,md5,bytes,configMd5,configBytes}=v;
        const next={...versions,[v.baseKey]:{release,file,md5,bytes,configMd5,configBytes}};
        const tmp=versionsFile+'.tmp';writeFileSync(tmp,JSON.stringify(next));renameSync(tmp,versionsFile);versions=next;
      }
      installResult={key,state:'ready',engine:v.engine||'Piper',baseKey:v.baseKey};
    }catch(e){
      const problem=voiceInstallFailure(e,installStage);failure=problem.message;
      installResult={key,state:'error',message:failure,detail:problem.detail};
      try{writeFileSync(join(dir,'install-diagnostics.json'),JSON.stringify({at:new Date().toISOString(),key,...problem},null,2),{mode:0o600});}catch{}
      if(update && installed(selected()))warm();throw Object.assign(Error(failure),{status:409});
    }finally{installing='';installStage='';}
    return view();
  }
  async function synthesize(text,key,{alternate=false}={}){
    const v=alternate?choices(prefs.locale).find(v=>v.key===key):selected();if(!v||v.key!==key || !installed(v)||typeof text!=='string'||!text.trim()||text.length>2000)throw Error('Voice unavailable');
    if(installing)throw Error('Voice is busy');
    return render(v,text);
  }
  async function render(v,text){
    await start(v);
    const cacheKey=v.key+'\n'+text;if(cache.has(cacheKey))return cache.get(cacheKey);
    if(requests.size>=4)throw Error('Voice is busy');
    const id=randomUUID(),gen=generation;
    const bytes=await new Promise((resolve,reject)=>{
      const timeout=v.language==='el'?Math.max(30000,text.length*250):30000;
      const timer=setTimeout(()=>{requests.delete(id);reject(Error('Voice timed out'));},timeout);
      requests.set(id,{resolve,reject,timer});child.stdin.write(JSON.stringify({id,text,speaker:v.speakerId})+'\n','utf8');
    });
    if(gen===generation){cache.set(cacheKey,bytes);if(cache.size>12)cache.delete(cache.keys().next().value);}
    return bytes;
  }
  const matchSettings=()=>({locale:prefs.locale,voice:selected().key,persona:character(),efforts:prefs.efforts});
  function saveThinkingDefaults(provider,efforts){
    const next={...prefs,thinkingDefaults:{...prefs.thinkingDefaults,[provider]:{...efforts}}};
    writeFileSync(file+'.tmp',JSON.stringify(next),{mode:0o600});renameSync(file+'.tmp',file);prefs=next;
  }
  const thinkingDefaults=(provider,fallback)=>prefs.thinkingDefaults?.[provider]||fallback;
  function saveThinkingModel(ai){const next={...prefs,thinkingModels:{...prefs.thinkingModels,[ai.provider]:ai.model}};writeFileSync(file+'.tmp',JSON.stringify(next),{mode:0o600});renameSync(file+'.tmp',file);prefs=next;}
  const thinkingModel=ai=>ai?{...ai,model:prefs.thinkingModels?.[ai.provider]||ai.model}:null;
  const defaultMatchSettings=efforts=>({locale:prefs.locale,voice:(choices(prefs.locale).find(v=>installed(v))||defaultVoice(prefs.locale)).key,persona:{...defaultCharacters[0]},efforts});
  function applyMatchSettings(settings){
    const person=settings.persona;
    save(settings.locale,settings.voice,settings.efforts,person.id,{name:person.name,style:person.style});
  }
  warm();return {view,save,saveThinkingDefaults,thinkingDefaults,saveThinkingModel,thinkingModel,shuffle,install,checkVersion,synthesize,character,matchSettings,defaultMatchSettings,applyMatchSettings,
    castFor:person=>prefs.casting?.[person]?.[prefs.locale]||(person==='ada'?prefs.voices[prefs.locale]:undefined),
    opponentFor:id=>prefs.activeOpponent?.matchId===id?prefs.activeOpponent:null,
    efforts:()=>prefs.efforts,close(){terminated=true;stop();}};
}
