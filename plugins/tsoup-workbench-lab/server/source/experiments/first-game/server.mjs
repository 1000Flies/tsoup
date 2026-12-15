import {appVersion as displayedVersion} from '../../ui/chair2/app-version.js';
import {appUpdates} from './app-updates.mjs';
import {difficultyPool,drawDifficulty} from './random-difficulty.mjs';
import { readFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { execFile,spawn } from 'node:child_process';
import { promisify } from 'node:util';
import QRCode from 'qrcode';
import { startPhoneCheck } from '../phone-photo/server.mjs';
import {createProviders} from './providers.mjs';
import { createMatch, problem } from './match.mjs';
import { gameLibrary } from './library.mjs';
import {helpChat} from './help-chat.mjs';
import {rulesChat} from './rules-chat.mjs';
import {contactDetails,contactTarget} from './contact.mjs';
import { bggCatalogue } from './bgg.mjs';
import { defaultEfforts, levelNames, usageJournal } from './usage.mjs';
import { speechService } from './speech.mjs';
import { startupFeedback } from './startup-feedback.mjs';
import {desktopLifetime} from './desktop-lifetime.mjs';
import {selection} from '../../src/ai-providers/catalog.mjs';
import { runtimeUserTag } from './runtime-context.mjs';
import {cameraRig} from './cameras.mjs';
import {wifiCameras} from './wifi-cameras.mjs';
import {desktopDictation} from './desktop-dictation.mjs';
import {packageLimit} from './library-transfer.mjs';
import {applicationData} from './data-location.mjs';
import {playerSettings} from './players.mjs';
import {distinctOpponents,differentVoice,editOpponent,voiceIdentity} from './opponents.mjs';

const run = promisify(execFile);
const desktopPage = await readFile(new URL('./desktop.html',import.meta.url));
const desktopScript = await readFile(new URL('./desk.mjs',import.meta.url));
const desktopShell = await readFile(new URL('./desk-shell.mjs',import.meta.url));
const cameraScript = await readFile(new URL('./desk-cameras.mjs',import.meta.url));
const computerDictationScript = await readFile(new URL('./desk-dictation.mjs',import.meta.url));
const wifiCameraPage=await readFile(new URL('../phone-photo/wifi-camera.html',import.meta.url));
const wifiCameraScript=await readFile(new URL('../phone-photo/wifi-camera.mjs',import.meta.url));
const port = 8766;
const powershellOptions = { windowsHide:true, timeout:20000 };
const helper = fileURLToPath(new URL('./wifi-allow.ps1',import.meta.url));
async function shell() {
  try { await run('pwsh.exe',['-NoProfile','-Command','exit 0'],powershellOptions); return 'pwsh.exe'; }
  catch { return 'powershell.exe'; }
}
async function primaryHost() {
  if (process.platform !== 'win32') return;
  const script = "$n=Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetProfile.NetworkCategory -eq 'Private' } | Sort-Object { $_.NetIPv4Interface.InterfaceMetric } | Select-Object -First 1; if ($n) { ($n.IPv4Address | Select-Object -First 1).IPAddress }";
  try { return (await run(await shell(),['-NoProfile','-Command',script],powershellOptions)).stdout.trim() || undefined; }
  catch { return undefined; }
}
async function jsonBody(req,limit=24000) {
  if (req.headers['content-type'] !== 'application/json') throw problem('CONTENT_TYPE',415);
  const chunks = []; let length = 0;
  for await (const chunk of req) { length += chunk.length; if (length > limit) throw problem('TOO_LARGE',413); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw problem('BAD_EVENT'); }
}
async function packageBody(req){
  if(req.headers['content-type']!=='application/octet-stream')throw problem('Choose a tsoup! game package.',415);
  const chunks=[];let length=0;for await(const chunk of req){length+=chunk.length;if(length>packageLimit)throw problem('Choose a game package up to 256 MB.',413);chunks.push(chunk);}return Buffer.concat(chunks);
}
function showMatchFolder(folder){
  return new Promise((resolve,reject)=>{const child=spawn(process.platform==='darwin'?'/usr/bin/open':'explorer.exe',[folder],{windowsHide:false,stdio:'ignore'});child.once('error',reject);child.once('spawn',()=>{child.unref();resolve();});});
}
export async function launch({ includeReferenceGame=false,directory, host, listenPort = port, account: supplied, socketFactory, preparationSocket, autoWifi = false, phoneAddress, bgg=bggCatalogue(),desktopCloseGraceMs=2500,openExternal=openDesk,openMatchFolder=showMatchFolder,updateOptions={} } = {}) {
  directory ||= await applicationData();
  const startup=startupFeedback();
  const updates=appUpdates({directory,currentVersion:displayedVersion,...updateOptions});
  let shutdownPromise;
  const lifetime=desktopLifetime({graceMs:desktopCloseGraceMs,shutdown:()=>shutdown()});
  async function shutdown(){
    if(shutdownPromise)return shutdownPromise;
    lifetime.dispose();
    updates.close();
    shutdownPromise=(async()=>{library.close();ruleChat.close();supportChat.close();await match.stopForExit();while(library.busy())await new Promise(r=>setTimeout(r,25));account.close?.();wifi.close();dictation.close();cameras.close();speech.close();match.close();await lab.close();})();
    return shutdownPromise;
  }
  await mkdir(directory,{recursive:true});
  const account = supplied || await createProviders(directory);
  let accountChanging=false;
  const accountProgress=()=>{const s=account.status();return s.accountProgress||s.providers?.some(p=>p.accountProgress);};
  socketFactory ||= account.connection?.bind(account);
  preparationSocket ||= account.connection?((token,options)=>account.connection(token,{...options,requireJson:false})):undefined;
  const wifi=wifiCameras();
  const speech=speechService(directory);
  const bggMark=await readFile(join(directory,'powered-by-bgg.png')).catch(()=>null);
  const journal=usageJournal(directory), library=gameLibrary(directory,{account,journal,includeReferenceGame,locale:()=>speech.view().locale,socketFactory:preparationSocket});
  const ruleChat=rulesChat({account,journal,locale:()=>speech.view().locale,socketFactory:preparationSocket});
  const supportChat=helpChat({account,journal,locale:()=>speech.view().locale,socketFactory:preparationSocket});
  function levels() { const values=account.status().levels; return values?.length ? values : levelNames; }
  function randomModels(provider){return (account.status().providers?.find(v=>v.id===provider)?.models||[]).map(m=>({...m,levels:m.levels||account.forSelection?.({provider,model:m.id}).status().levels||levels()}));}
  function configuration(data) {
    const game=library.snapshot(data.gameId || 'santiago',data.useStrategy===true), efforts=data.efforts || speech.efforts() || defaultEfforts(levels());
    if (!levels().includes(efforts.strategic) || !levels().includes(efforts.simple)) throw new Error("Choose a reasoning level available to your account.");
    return {game,...(account.selection?{ai:speech.thinkingModel(account.selection())}:{}),setupFlow:{status:'discussion',order:null},efforts:{strategic:efforts.strategic,simple:efforts.simple},players:drawDifficulty(playersConfiguration(data.players||match.view().players,efforts))};
  }
  function playersConfiguration(value,efforts=speech.efforts()||defaultEfforts(levels())){
    const l=speech.view(),old=match.view().players;
    const settings=playerSettings({...value,allowTakebacks:value?.allowTakebacks??(match.view().revision===0)},{efforts}),chosen=[];
    for(const [i,p] of settings.opponents.entries()){
      const source=value?.opponents?.[i]||{};
      if(p.randomDifficulty)p.randomDifficulty=difficultyPool(p.randomDifficulty,account.status().aiProvider||'chatgpt',randomModels(account.status().aiProvider||'chatgpt'));
      if(p.customThinking){
        const ai=selection(p.ai||account.selection?.());
        if(ai.provider!==(account.status().aiProvider||'chatgpt'))throw problem('Choose a model from the connected provider.',400);
        const available=account.forSelection?.(ai).status().levels||levels();
        if(![p.efforts?.strategic,p.efforts?.simple].every(v=>available.includes(v)))throw problem('Invalid effort',400);
        p.ai=ai;
      }
      let persona=i?(source.persona||l.characters.find(c=>c.id===source.character)||l.characters[i]):speech.character();
      const compatible=c=>chosen.every(other=>c.id!==other.persona.id&&c.role!==other.persona.role&&c.style.trim()!==other.persona.style.trim()&&c.name.trim().toLowerCase()!==other.name.trim().toLowerCase());
      if(!compatible(persona))persona=l.characters.find(compatible);
      if(!persona)throw problem('Choose a different character and name for each opponent.');
      const voice=source.voice===null?null:i?differentVoice(l.voices,chosen.map(p=>p.voice),source.voice):l.key;
      chosen.push({...p,name:persona.name,persona:{...persona},voice,ai:p.customThinking?p.ai:speech.thinkingModel(account.selection?.()),efforts:{...(p.customThinking?p.efforts:efforts)},sessionId:old?.opponents?.[i]?.sessionId||p.sessionId});
    }
    settings.opponents=chosen;
    settings.orderPending=settings.count>1;
    distinctOpponents(settings.opponents,l.voices);
    return settings;
  }
  async function changeOpponent(d){
    const s=match.view();if(s.busy||s.interrupted)throw problem('BUSY',409);if(s.matchId!==d.matchId)throw problem('STALE',409);
    if(speech.view().installing)throw problem('BUSY',409);
    let roster=s.players.opponents[0]?.persona?s.players:playersConfiguration(s.players);
    // Older single-opponent edits lived only in speech preferences. Use the
    // identity actually displayed before applying a voice-only change.
    if(roster.count===1){const person=speech.character();roster={...roster,opponents:[{...roster.opponents[0],persona:person,name:person.name,voice:speech.view().key}]};}
    const remembered=d.character?speech.castFor(d.character):null;
    const canRemember=remembered&&speech.view().voices.some(v=>v.key===remembered)&&roster.opponents.every(p=>p.id===d.actor||p.voice!==remembered);
    const next=editOpponent(roster,d.actor,canRemember&&!Object.hasOwn(d,'voice')?{...d,voice:remembered}:d,speech.view());
    if(d.ai||d.efforts){
      const person=next.opponents.find(p=>p.id===d.actor);
      const ai=selection(d.ai||person.ai||{provider:s.aiProvider||'chatgpt',model:s.aiModel||'gpt-6-astra'});
      if(ai.provider!==(s.aiProvider||'chatgpt'))throw problem('Choose a model from the connected provider.',400);
      const available=account.forSelection?.(ai).status().levels||levels();
      const efforts=d.efforts||person.efforts||s.efforts;
      if(!efforts||![efforts.strategic,efforts.simple].every(v=>available.includes(v)))throw problem('Invalid effort',400);
      Object.assign(person,{randomDifficulty:null,ai,efforts:{strategic:efforts.strategic,simple:efforts.simple},customThinking:true});
    }
    if(Object.hasOwn(d,'randomDifficulty')){
      if(s.revision>0||!['setup','preparing'].includes(s.phase))throw problem('Choose random difficulty before starting the match.',409);
      const person=next.opponents.find(p=>p.id===d.actor),provider=s.aiProvider||'chatgpt';
      person.randomDifficulty=d.randomDifficulty===null?null:difficultyPool(d.randomDifficulty,provider,randomModels(provider));
    }
    await match.setOpponents({matchId:d.matchId,players:next});
    if(d.actor==='ai-1'){const p=next.opponents[0];speech.save(speech.view().locale,p.voice,undefined,p.persona.id,{name:p.name,style:p.persona.style},d.matchId);}
    return match.view();
  }
  let lab, match, qr, cameras, dictation, network = "Local address ready.";
  let wifiStatus, secureLink,secureQr,secureOpening,secureFailure=false;
  const firewallTasks=new Set();
  async function prepareWifi(listenerPort=8766) {
    if (firewallTasks.has(listenerPort) || process.platform !== 'win32' || !autoWifi) return;
    firewallTasks.add(listenerPort);
    try {
      const exe = await shell(), ip = new URL(lab.phoneUrl).hostname;
      // The elevated helper validates the address, port, process, executable and network profile again.
      const parts = ['-NoProfile','-NonInteractive','-File','"' + helper + '"','-LocalAddress',ip,'-ListenerPid',String(process.pid),'-ListenerPort',String(listenerPort),'-DataDirectory','"'+directory+'"'];
      if(listenerPort===8766 && secureLink)parts.push('-IncludeMicrophone');
      if (phoneAddress) parts.push('-PhoneAddress',phoneAddress);
      const quote = value => "'" + value.replaceAll("'","''") + "'";
      const cmd = 'Start-Process -Verb RunAs -WindowStyle Hidden -FilePath ' + quote(exe) + ' -ArgumentList ' + quote(parts.join(' '));
      network = "Waiting for Windows to allow the temporary Wi-Fi connection.";
      await run(exe,['-NoProfile','-NonInteractive','-Command',cmd],{windowsHide:true,timeout:120000});
      network = "Checking access to your private network.";
    } catch { network = "Windows could not finish setup. Try setting up Wi-Fi again."; }
    finally { firewallTasks.delete(listenerPort); }
  }
  async function setupDictation(create){
    if(secureOpening)return secureOpening;
    secureOpening=(async()=>{
      const info=await lab.enableSecure(create);
      if(info){
        secureQr=await QRCode.toBuffer(info.url,{margin:4,width:350,errorCorrectionLevel:'M'});
        secureLink=info;secureFailure=false;
        if(create)await prepareWifi(8768);
      }
    })();
    try{await secureOpening;}catch(e){secureFailure=true;throw e;}finally{secureOpening=null;}
  }
  function phoneVoice(full=false,actor=null){
    let {locale,key,installed,status,failure,installStage,installResult,installing,transfer,voices,character,revision}=speech.view();
    const s=match?.view();if(actor&&!s?.players.opponents.some(p=>p.id===actor))throw problem('Voice unavailable',409);
    const other=s?.players.count>1?s.players.opponents.find(p=>p.id===(actor||s.speakerId)):null;
    const v=other&&voices.find(v=>v.key===other.voice);
    if(v){key=v.key;installed=v.installed;status=installed?'Voice is ready':'Voice unavailable';character=other.persona?.id||character;}
    else if(other){key=null;installed=false;status='Text only';character=other.persona?.id||character;}
    const otherVoices=(s?.players.opponents||[]).filter(p=>p.id!==(actor||s.speakerId)&&p.voice).map(p=>voiceIdentity(p.voice,voices));
    const available=voices.filter(v=>!otherVoices.includes(voiceIdentity(v.key,voices)));
    return {locale,key,installed,status,failure,installStage,installResult,installing,transfer,voices:full?available:available.filter(v=>v.key===key),full,character,multiple:s?.players.count>1,revision:revision+(s?.voiceRevision||0),actor:actor||s?.speakerId||'ai-1'};
  }
  const speakerLanguages=()=>Object.fromEntries((match?.view().players.opponents||[]).map(p=>[p.id,phoneVoice(false,p.id)]));
  const game = {
    photoMatch:()=>match?.view().matchId,
    async camera(req,res,path,reply,{origin,secure}){
      if(req.method==='GET'&&path==='/wifi-camera'){reply(res,200,wifiCameraPage,'text/html; charset=utf-8');return true;}
      if(req.method==='GET'&&path==='/wifi-camera.mjs'){reply(res,200,wifiCameraScript,'text/javascript; charset=utf-8');return true;}
      if(!path.startsWith('/camera/'))return false;
      if(!secure||req.method!=='POST'||req.headers.origin!==origin){reply(res,403,{error:'Secure camera connection required.'});return true;}
      const action=path.slice('/camera/'.length);if(!['poll','complete','stop','resume'].includes(action)){reply(res,404,{error:'NOT_FOUND'});return true;}
      try{reply(res,200,await wifi[action](req.headers['x-camera-pair'],await jsonBody(req,action==='complete'?6*1024*1024:4000)));}
      catch(e){reply(res,e.status||400,{error:e.message});}return true;
    },
    async desktop(req,res,path,reply) {
      const origin = 'http://' + req.headers.host;
      if (req.method === 'GET' && path === '/pc/identity') { reply(res,200,{ app:'santiago-physical-v1', startupFeedback:2,runAs:runtimeUserTag(),starting:!match||!qr }); return true; }
      if (!match || !qr) { reply(res,503,{error:'STARTING'}); return true; }
      if (req.method === 'GET' && path === '/') {const startupId=new URL(req.url,origin).searchParams.get('startup');reply(res,200,startupId?desktopPage.toString().replace('<body>','<body class="startup-pending">'):desktopPage,'text/html; charset=utf-8'); return true; }
      if (req.method === 'GET' && path === '/pc/desk.mjs') { reply(res,200,desktopScript,'text/javascript; charset=utf-8'); return true; }
      if (req.method === 'GET' && path === '/pc/desk-shell.mjs') { reply(res,200,desktopShell,'text/javascript; charset=utf-8'); return true; }
      if (req.method === 'GET' && path === '/pc/desk-cameras.mjs') { reply(res,200,cameraScript,'text/javascript; charset=utf-8'); return true; }
      if (req.method === 'GET' && path === '/pc/desk-dictation.mjs') { reply(res,200,computerDictationScript,'text/javascript; charset=utf-8'); return true; }
      if(req.method==='GET' && path==='/pc/bgg-mark.png' && bggMark){reply(res,200,bggMark,'image/png');return true;}
      if (req.method === 'GET' && path === '/pc/qr.png') { reply(res,200,qr,'image/png'); return true; }
      if(req.method==='GET' && path==='/pc/microphone-qr.png' && secureQr){reply(res,200,secureQr,'image/png');return true;}
      if(req.method==='GET' && path==='/pc/table-ca.crt' && secureLink){
        res.setHeader('Content-Disposition','attachment; filename="tsoup-Table-CA.crt"');
        reply(res,200,secureLink.ca,'application/x-x509-ca-cert');return true;
      }
      if (req.method === 'GET' && path === '/auth/callback') {
        void account.callback(new URL(req.url,origin).searchParams); res.writeHead(303,{Location:'/', 'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}); res.end(); return true;
      }
      if (!path.startsWith('/pc/')) return false;
      if(path==='/pc/desktop/depart'){
        if(req.method!=='POST'||req.headers.origin!==origin){reply(res,403,{error:'DESKTOP_ONLY'});return true;}
        try{const d=await jsonBody(req,1024);reply(res,200,{ok:lifetime.depart(d.id,d.reason)});}catch{reply(res,400,{error:'BAD_EVENT'});}return true;
      }
      if (req.method !== 'POST' || req.headers.origin !== origin || req.headers['x-game-desktop'] !== '1') { reply(res,403,{error:'DESKTOP_ONLY'}); return true; }
      if(shutdownPromise){reply(res,503,{error:'APPLICATION_CLOSING'});return true;}
      if(path==='/pc/desktop/register'){const d=await jsonBody(req,1024);reply(res,200,lifetime.register(d.previous));return true;}
      if(path==='/pc/library/materials'){
        try{reply(res,200,library.materials(await jsonBody(req,200*1024*1024)));}catch(e){reply(res,400,{error:e.message});}return true;
      }
      if(path==='/pc/help/context'){reply(res,200,{signedIn:account.status().signedIn,games:library.games().map(g=>({id:g.id,name:g.name}))});return true;}
      if(path==='/pc/contact'){reply(res,200,contactDetails(displayedVersion));return true;}
      if(path==='/pc/update/open'){
        try{const d=await jsonBody(req,1024);await openExternal(updates.target(d.action));reply(res,200,{ok:true});}
        catch{reply(res,400,{error:'Could not open update page.'});}return true;
      }
      if(path==='/pc/contact/open'){
        try{const d=await jsonBody(req,1024);await openExternal(contactTarget(d.action,displayedVersion));reply(res,200,{ok:true});}
        catch{reply(res,400,{error:'Could not open contact destination.'});}return true;
      }
      if(path==='/pc/help/ask'){
        try{const d=await jsonBody(req,180000);if(accountChanging)throw Error('Wait for the current AI task to finish.');const game=d.gameId?library.rulesContext(d.gameId):null;reply(res,200,await supportChat.ask(d,game));}catch(e){reply(res,400,{error:e.message});}return true;
      }
      if(path==='/pc/library/rules-chat'){
        try{const d=await jsonBody(req,180000),c=library.rulesContext(d.id);reply(res,200,await ruleChat.ask({session:d.id,game:c.name,rules:c.rules},d));}catch(e){reply(res,400,{error:e.message});}return true;
      }
      if(path==='/pc/library/edit-rules'){
        try{reply(res,200,{id:library.editRules((await jsonBody(req)).id)});}catch(e){reply(res,400,{error:e.message});}return true;
      }
      if(path.startsWith('/pc/library/strategy/')){
        try{const action=path.split('/').at(-1),d=await jsonBody(req,action==='file'?56*1024*1024:80000);
          if(action==='save')library.strategy.save(d.id,{notes:d.notes,online:d.online});
          else if(action==='file')library.strategy.add(d.id,d.name,d.base64);
          else if(action==='remove')library.strategy.remove(d.id,d.sha256);
          else if(action==='prepare')library.strategy.start(d.id);
          else if(action==='cancel')library.strategy.cancel(d.id);
          else throw problem('NOT_FOUND',404);
          reply(res,200,{ok:true});
        }catch(e){reply(res,e.status||400,{error:e.message});}return true;
      }
      if(['/pc/library/export-package','/pc/library/preview-package','/pc/library/import-package'].includes(path)){
        try{
          if(path==='/pc/library/export-package'){
            const bytes=library.transfer.export((await jsonBody(req)).ids);
            res.setHeader('Content-Disposition','attachment; filename="tsoup-games-'+new Date().toISOString().slice(0,10)+'.tsoup"');reply(res,200,bytes,'application/octet-stream');
          }else{const bytes=await packageBody(req);reply(res,200,path==='/pc/library/preview-package'?library.transfer.preview(bytes):library.transfer.import(bytes,req.headers['x-tsoup-games']===undefined?undefined:JSON.parse(req.headers['x-tsoup-games'])));}
        }catch(e){reply(res,e.status||400,{error:e.message});}return true;
      }
      if(path.startsWith('/pc/dictation/')){
        try{
          const action=path.slice('/pc/dictation/'.length),data=await jsonBody(req);
          if(!['config','configure','claim','poll','update','release','source'].includes(action))return reply(res,404,{error:'NOT_FOUND'}),true;
          reply(res,200,await dictation[action](data));
        }catch(e){reply(res,e.status||500,{error:e.status?e.message:'Computer dictation unavailable.'});}return true;
      }
      if(path.startsWith('/pc/wifi-cameras/')){
        try{
          const action=path.slice('/pc/wifi-cameras/'.length),d=await jsonBody(req);
          if(action==='pair'){
            await setupDictation(true);const pair=wifi.pair(),url=new URL('/wifi-camera',secureLink.url);url.searchParams.set('lang',speech.view().locale);url.hash=pair.token;
            reply(res,200,{deviceId:pair.id,url:url.href,qr:await QRCode.toDataURL(url.href,{margin:3,width:300}),fingerprint:secureLink.fingerprint});
          }else if(action==='list')reply(res,200,{devices:wifi.list()});
          else if(action==='pause')reply(res,200,wifi.pause(d.deviceId));
          else if(action==='cancelPair')reply(res,200,wifi.cancelPair(d.deviceId));
          else if(action==='revoke')reply(res,200,wifi.revoke(d.deviceId));
          else if(action==='capture')reply(res,200,await wifi.capture(d.deviceId,d.preview===true));
          else reply(res,404,{error:'NOT_FOUND'});
        }catch(e){reply(res,e.status||400,{error:e.message});}return true;
      }
      if(path.startsWith('/pc/cameras/')){
        try{
          const action=path.slice('/pc/cameras/'.length),data=await jsonBody(req,action==='complete'?24*1024*1024:action==='previewFrame'?400000:24000);
          if(!['config','configure','savePreset','claim','poll','complete','stop','discovery','previewFrame','previewSwitch'].includes(action))return reply(res,404,{error:'NOT_FOUND'}),true;
          reply(res,200,await cameras[action==='poll'&&data.wait===true?'wait':action](data));
        }catch(e){reply(res,e.status||500,{error:e.status?e.message:'Camera settings could not be saved.'});}return true;
      }
      if(/^\/pc\/startup\/(?:register|status|ready|handoff|release)$/.test(path)){
        try{reply(res,200,startup(path.split('/').at(-1),(await jsonBody(req)).id));}
        catch(error){reply(res,400,{error:error.message});}return true;
      }
      if(path==='/pc/library/delete'){
        try{const d=await jsonBody(req);if(match.view().busy)throw problem('BUSY',409);reply(res,200,library.remove(d.id));}catch(e){reply(res,e.status||400,{error:e.message});}return true;
      }
      if (path === '/pc/state') {
        if (wifiStatus) try {
          const report = JSON.parse((await readFile(wifiStatus,'utf8')).replace(/^\uFEFF/,''));
          if (report.phase === 'active') network = "Windows allows this match on your private network.";
          if (report.phase === 'error') network = "Check Wi-Fi in Windows " + report.detail;
        } catch {}
        const current=await match.current();
        const controllerUrl=new URL(lab.localUrl);controllerUrl.searchParams.set('desktop','1');
        reply(res,200,{ ...current,...(current.sessionClosed?account.status():{}), accountConnecting:accountChanging,controllerUrl:current.controlSurface==='computer'?controllerUrl.href:null,phoneUrl:lab.phoneUrl, paired:lab.phoneActive(),phoneVerified:lab.phoneVerified(),phoneConnection:lab.phoneConnection(), phoneMicrophoneReady:lab.phoneMicrophoneReady(),phoneMicrophoneStatus:lab.phoneMicrophoneStatus(),network,levels:levels(),defaults:defaultEfforts(levels()),
          games:library.games(),bggEnabled:bgg.enabled,bggMark:!!bggMark,usage:match.usage(),language:speech.view(),preferredEfforts:speech.efforts(),thinkingAI:speech.thinkingModel(account.selection?.()),thinkingDefaults:speech.thinkingDefaults(account.status().aiProvider||'chatgpt',defaultEfforts(levels())),cameras:{...cameras.view(),wifiDevices:wifi.list()},
          applicationUpdate:updates.view(),desktopDictation:dictation.view(),microphone:secureLink?{url:secureLink.url,fingerprint:secureLink.fingerprint,legacy:secureLink.legacy}:null,microphoneError:secureFailure });
      } else if(path==='/pc/match/begin'){
        try{const data=await jsonBody(req);if(!Number.isSafeInteger(data.revision))throw problem('STALE',409);reply(res,200,await match.beginSetup(data));}
        catch(e){reply(res,e.status||400,{error:e.message});}
      } else if(path==='/pc/match/discard-setup'){
        try{reply(res,200,await match.discardSetup(await jsonBody(req)));}catch(e){reply(res,e.status||500,{error:e.message});}
      } else if(path==='/pc/match/controller'){
        try{reply(res,200,await match.setControlSurface(await jsonBody(req)));}catch(e){reply(res,e.status||400,{error:e.message});}
      } else if(path==='/pc/match/cancel'){
        try{reply(res,200,await match.cancel(await jsonBody(req)));}catch(e){reply(res,e.status||500,{error:e.message});}
      } else if(path==='/pc/microphone'){
        try{await setupDictation(true);reply(res,200,{ok:true});}
        catch{reply(res,503,{error:'Could not open the secure microphone link.'});}
      } else if(path==='/pc/match/files'){
        try{const folder=await match.readableFiles(await jsonBody(req));await openMatchFolder(folder);reply(res,200,{ok:true});}
        catch(e){reply(res,e.status||400,{error:['STALE','BUSY'].includes(e.message)?e.message:'Match files are unavailable. Try again.'});}
      } else if(['/pc/match/delete','/pc/match/resume-ready','/pc/match/save','/pc/match/restore','/pc/match/preview','/pc/match/photo'].includes(path)){
        try{
          const data=await jsonBody(req);
          if(path==='/pc/match/resume-ready'){const s=match.view();if(!s.signedIn)throw problem('SIGN_IN',409);if(cameras.view().count&&!cameras.view().ready)throw problem('Return to the camera step to check the connection.',409);reply(res,200,await match.resumeReady(data));}
          else if(path==='/pc/match/delete')reply(res,200,await match.deleteSaved(data.id,{protectedPhotoFolders:[lab.folder]}));
          else if(path==='/pc/match/save')reply(res,200,await match.saveNamed(data));
          else if(path==='/pc/match/restore')reply(res,200,await match.restore(data));
          else if(path==='/pc/match/preview')reply(res,200,match.savedPreview(data.id));
          else reply(res,200,await match.savedPhoto(data.id,data.hash),'image/jpeg');
        }catch(e){reply(res,e.status||400,{error:e.message});}
      } else if(path==='/pc/match/opponent'){
        try{reply(res,200,await changeOpponent(await jsonBody(req)));}catch(e){reply(res,e.status||400,{error:e.message});}
      } else if(path==='/pc/character/shuffle'){
        const d=await jsonBody(req),s=match.view();
        if(s.busy || (d.matchId && s.matchId!==d.matchId))reply(res,409,{error:s.busy?'BUSY':'STALE'});
        else try{if(s.players.count>1)await changeOpponent({matchId:s.matchId,actor:'ai-1',random:true});else speech.shuffle(d.forNextMatch===true?undefined:s.matchId);reply(res,200,speech.view());}catch(e){reply(res,409,{error:e.message});}
      } else if(path==='/pc/provider'){
        let owned=false;
        try{const d=await jsonBody(req),s=match.view();
          if(accountChanging||s.busy||library.busy()||ruleChat.busy()||supportChat.busy()||accountProgress())throw Error('Wait for the current AI task to finish.');
          if(!s.sessionClosed&&s.revision&& !['lobby','preparing','finished'].includes(s.phase)&&!(d.defaultsOnly===true&&d.provider===s.aiProvider))throw Error('The AI provider is saved with this match. Choose a provider when creating a new match.');
          if(!account.select)throw Error('Provider selection unavailable.');
          accountChanging=true;owned=true;
          if(!d.defaultsOnly)match.close();const selected=await account.select(d);if(d.defaultsOnly)speech.saveThinkingModel(account.selection());reply(res,200,selected);
        }catch(e){reply(res,409,{error:e.message});}finally{if(owned)accountChanging=false;}
      } else if(path==='/pc/claude/install'||path==='/pc/claude/cancel'||path==='/pc/claude/refresh'){
        try{if(path.endsWith('/install'))await account.installClaude();else if(path.endsWith('/cancel'))account.cancelClaude();else await account.refreshClaude();reply(res,200,{ok:true});}
        catch(e){reply(res,400,{error:e.message});}
      } else if (path === '/pc/signin') {
        let owned=false;
        try{
          const d=req.headers['content-type']==='application/json'?await jsonBody(req):{},s=match.view();
          if(accountChanging||s.busy||library.busy()||ruleChat.busy()||supportChat.busy()||accountProgress())throw problem('Wait for the current AI task to finish.',409);
          const pinned=!s.sessionClosed&&s.revision>0&&!['lobby','preparing','finished'].includes(s.phase);
          const previous=account.selection?.()||{provider:'chatgpt',model:'gpt-6-astra'};
          const provider=d.provider||(pinned?s.aiProvider:previous.provider)||'chatgpt';
          if(!['chatgpt','claude'].includes(provider)||(!account.select&&provider!=='chatgpt'))throw problem('Choose an available AI provider.',400);
          const connectOnly=pinned&&provider!==s.aiProvider;
          if(connectOnly&&!account.beginFor)throw problem('Provider selection unavailable.',409);
          accountChanging=true;owned=true;
          if(account.select&&!connectOnly){
            const model=pinned?s.aiModel:previous.provider===provider?previous.model:provider==='claude'?'claude-opus-5-5':'gpt-6-astra';
            if(previous.provider!==provider)match.close();
            await account.select({provider,model});
          }
          if(provider==='claude'&&!account.status().providers?.find(p=>p.id==='claude')?.installed)await account.installClaude();
          const providerState=account.status().providers?.find(p=>p.id===provider)||account.status();
          reply(res,200,{url:providerState.signedIn?null:account.beginFor?await account.beginFor(provider,origin):await account.begin(origin)});
        }catch(e){reply(res,e.status||400,{error:e.message});}
        finally{if(owned)accountChanging=false;}
      }
      else if(path==='/pc/signout'){
        let owned=false;
        try{
          if(accountChanging||match.view().busy||library.busy()||ruleChat.busy()||supportChat.busy()||accountProgress())throw Error('Wait for the current AI task to finish, or stop preparation first.');
          const d=req.headers['content-type']==='application/json'?await jsonBody(req):{};
          const provider=d.provider||account.selection?.().provider||'chatgpt';
          if(!['chatgpt','claude'].includes(provider)||(!account.select&&provider!=='chatgpt'))throw Error('Choose an available AI provider.');
          accountChanging=true;owned=true;
          if(provider===(match.view().aiProvider||'chatgpt'))match.close();
          reply(res,200,await account.signOut(provider));
        }catch(e){reply(res,409,{error:e.message});}
        finally{if(owned)accountChanging=false;}
      }
      else if(path==='/pc/library/cancel'){
        library.cancel((await jsonBody(req)).id);reply(res,200,{ok:true});
      }
      else if(path==='/pc/library/answers'){
        try{const d=await jsonBody(req);library.answers(d.id,d.answers,d.questionsKey);reply(res,200,{ok:true});}
        catch(e){reply(res,400,{error:e.message});}
      }
      else if(path==='/pc/library/answer-draft'){
        try{const d=await jsonBody(req,56*1024*1024);reply(res,200,library.answerDraft(d.id,d));}catch(e){reply(res,400,{error:e.message});}
      }
      else if(path==='/pc/library/reopen-answer'){
        try{const d=await jsonBody(req);reply(res,200,library.reopenAnswer(d.id,d.questionId));}catch(e){reply(res,400,{error:e.message});}
      }
      else if(path==='/pc/library/answer-attachment'){
        try{const d=await jsonBody(req),file=library.answerAttachment(d.id,d.sha256);reply(res,200,file.data,file.mime);}catch(e){reply(res,400,{error:e.message});}
      }
      else if(path==='/pc/voice/preview'){
        try {const d=await jsonBody(req);reply(res,200,await speech.synthesize(d.text,d.key,{alternate:true}),'audio/wav');}
        catch {reply(res,409,{error:'Voice unavailable'});}
      }
      else if(path==='/pc/preferences'||path==='/pc/voice/install'){
        try{
          const d=await jsonBody(req);
          if(path==='/pc/voice/install')await speech.install(d.key,d.update===true);
          else {
            if(d.efforts && ![d.efforts.strategic,d.efforts.simple].every(v=>levels().includes(v)))throw Error('Invalid effort');
            const state=match.view();
            if((d.character||d.edit||d.efforts) && (state.busy || (d.matchId && state.matchId!==d.matchId)))throw problem(state.busy?'BUSY':'STALE',409);
            if(d.defaultsOnly===true&&d.efforts){speech.saveThinkingDefaults(account.status().aiProvider||'chatgpt',d.efforts);}
            else if(!d.forNextMatch&&(d.character||d.edit||d.key)&&(!d.locale||d.locale===speech.view().locale)){
              await changeOpponent({matchId:state.matchId,actor:'ai-1',...(d.character?{character:d.character}:{}),...(d.edit?{edit:d.edit}:{}),...(d.key?{voice:d.key}:{})});
              if(d.efforts)speech.save(d.locale||speech.view().locale,undefined,d.efforts,undefined,undefined,d.forNextMatch===true?undefined:state.matchId);
            }else{
              speech.save(d.locale,d.key,d.efforts,d.character,d.edit,d.forNextMatch===true?undefined:state.matchId);
              if(state.players.count>1){const l=speech.view(),opponents=[];for(const [i,p] of state.players.opponents.entries())opponents.push({...p,voice:i?differentVoice(l.voices,opponents.map(p=>p.voice),p.voice):l.key});await match.setOpponents({matchId:state.matchId,players:{...state.players,opponents}});}
            }
          }
          reply(res,200,speech.view());
        }catch(e){reply(res,e.status||400,{error:e.status?e.message:path==='/pc/voice/install'?'Voice download failed. Try again.':'Changes could not be saved.'});}
      }
      else if(path==='/pc/voice/version'){
        try{reply(res,200,{status:await speech.checkVersion((await jsonBody(req)).key)});}
        catch{reply(res,503,{error:'Could not check this voice version.'});}
      }
      else if(path==='/pc/bgg/search'){
        try{reply(res,200,{items:await bgg.search((await jsonBody(req)).query)});}
        catch(e){reply(res,503,{error:e.message.startsWith('BGG ')?e.message:'BGG search is unavailable.'});}
      }
      else if (['/pc/match/players','/pc/new-game','/pc/restart-game','/pc/finish-game','/pc/configure','/pc/library/create','/pc/library/expansions','/pc/library/import','/pc/library/prepare'].includes(path)) {
        try {
          const data=await jsonBody(req,path==='/pc/library/import'?56*1024*1024:24000);
          if(path==='/pc/library/create'){
            if(data.bggId!=null && (!Number.isSafeInteger(data.bggId)||data.bggId<1||data.bggId>9999999999))throw problem('Invalid BGG game.');
            const entry=data.bggId && bgg.enabled?await bgg.canonical(data.bggId):null;
            const ids=new Set(library.games().map(g=>g.id));
            const id=library.create(entry?.name || data.name,data.bggId || undefined,data.expansions,data.playerNotes);
            reply(res,ids.has(id)?200:201,{id,existing:ids.has(id)});
          }
          else if(path==='/pc/library/expansions'){library.expansions(data.id,data.expansions,data.playerNotes);reply(res,200,{ok:true});}
          else if(path==='/pc/library/import') reply(res,200,{duplicate:data.playerNote===true?library.note(data.id,data.base64):library.import(data.id,data.name,data.base64)});
          else if(path==='/pc/library/prepare') {
            if(data.background===true){library.start(data.id,data.preparation);reply(res,202,{ok:true});}
            else{await library.prepare(data.id,data.preparation);reply(res,200,{ok:true});}
          }
          else if(path==='/pc/match/players')reply(res,200,await match.setPlayers({matchId:data.matchId,players:playersConfiguration(data.players)}));
          else if(path==='/pc/configure') reply(res,200,await match.configure(data.matchId,configuration(data)));
          else {
            if(path==='/pc/new-game'&&!(data.players||match.view().players)?.humanName?.trim())throw problem('Enter your name for this match.');
            if(!Number.isSafeInteger(data.revision) && !['finished','lobby'].includes(match.view().phase))throw problem('STALE',409);
            reply(res,200,await match.newGame(data.matchId,path==='/pc/new-game'?configuration(data):{},
              {revision:data.revision,finish:path==='/pc/finish-game',restart:path==='/pc/restart-game'}));
          }
        } catch(e) {
          const message=e.status || /[Α-ω]/u.test(e.message) || /^BGG /.test(e.message)?e.message:"Check the files and try again.";
          reply(res,e.status || 400,{error:message});
        }
      }
      else if (path === '/pc/wifi') { void prepareWifi(); reply(res,200,{ok:true}); }
      else if (path === '/pc/close') {
        if (match.view().busy || speech.view().installing || library.busy()) reply(res,409,{error:'BUSY'});
        else { reply(res,200,{ok:true}); setImmediate(()=>{ shutdown().catch(console.error); }); }
      }
      else reply(res,404,{error:'NOT_FOUND'});
      return true;
    },
    async paired(req,res,path,reply,photos) {
      if(shutdownPromise)return reply(res,503,{error:'APPLICATION_CLOSING'});
      try {
        if(path==='/game/rules'){
          try{const d=await jsonBody(req,180000),answer=await ruleChat.ask(match.rulesContext(d),d);await match.recordRulesDiscussion({matchId:d.matchId,actor:answer.actor,question:d.question,answer:answer.answer});return reply(res,200,answer);}catch(e){return reply(res,e.status||400,{error:e.message});}
        }
        if(path==='/game/cancel'){
          const d=await jsonBody(req),next=await match.cancel(d);if(next.cancelled)cameras.cancelCapture(d);
          return reply(res,200,{...next,language:phoneVoice(),speakerLanguages:speakerLanguages(),cameras:cameras.view(),desktopDictation:dictation.view()});
        }
        if(path.startsWith('/game/dictation/')){
          const action=path.slice('/game/dictation/'.length);
          if(!['start','read','stop','cancel','source'].includes(action))return reply(res,404,{error:'NOT_FOUND'});
          return reply(res,200,await dictation[action](await jsonBody(req)));
        }
        if(path==='/game/cameras/capture')return reply(res,200,await cameras.capture(await jsonBody(req)));
        if(['/game/cameras/previewStart','/game/cameras/previewRead','/game/cameras/previewStop'].includes(path))return reply(res,200,cameras[path.split('/').at(-1)](await jsonBody(req)));
        if(path==='/game/start'){const next=await match.startPlay(await jsonBody(req));return reply(res,200,{...next,language:phoneVoice(),speakerLanguages:speakerLanguages(),cameras:cameras.view(),desktopDictation:dictation.view()});}
        if(path==='/game/finish'){
          const d=await jsonBody(req);
          if(['lobby','preparing'].includes(match.view().phase)||!Number.isSafeInteger(d.revision))throw problem('PHASE',409);
          const next=await match.newGame(d.matchId,{},{finish:true,revision:d.revision});
          return reply(res,200,{...next,language:phoneVoice(),speakerLanguages:speakerLanguages()});
        }
        if(path==='/game/voices'){const d=req.headers['content-type']==='application/json'?await jsonBody(req):{};return reply(res,200,phoneVoice(true,d.actor));}
        if(path==='/game/voice'){
          const d=await jsonBody(req),before=phoneVoice(true,d.actor);
          if(!d || d.locale!==before.locale || d.character!==before.character || d.revision!==before.revision)throw problem('STALE',409);
          const choice=before.voices.find(v=>v.key===d.key);
          if(!choice || (!choice.installed && d.install!==true))throw problem('Voice unavailable',409);
          const others=match.view().players.opponents.filter(p=>p.id!==before.actor);
          if(others.some(other=>other.voice&&voiceIdentity(choice.key,speech.view().voices)===voiceIdentity(other.voice,speech.view().voices)))throw problem('Choose a different voice for each opponent.');
          if(!choice.installed || (d.install===true && before.failure))await speech.install(choice.key);
          if(phoneVoice().revision!==before.revision)throw problem('STALE',409);
          if(match.view().players.count>1)await changeOpponent({matchId:match.view().matchId,actor:before.actor,voice:choice.key});
          else speech.save(before.locale,choice.key);return reply(res,200,phoneVoice(true,d.actor));
        }
        if(path==='/game/speech'){const d=await jsonBody(req);if(!d.key||d.key!==phoneVoice(false,d.actor).key)throw problem('Voice unavailable',409);return reply(res,200,await speech.synthesize(d.text,d.key,{alternate:match.view().players.count>1}),'audio/wav');}
        if(path==='/game/displayed'){
          const d=await jsonBody(req);journal.displayed(d.session,d.eventId,d.elapsed);return reply(res,200,{ok:true});
        }
        const state = path === '/game/state' ? await match.current() : await match.submit(await jsonBody(req),photos);
        reply(res,200,{...state,language:phoneVoice(),speakerLanguages:speakerLanguages(),cameras:cameras.view(),desktopDictation:dictation.view()});
      } catch(e) { reply(res,e.status || 500,{error:e.status ? e.message : 'LOCAL_ERROR'}); }
    }
  };
  lab = await startPhoneCheck({ host, port: listenPort, securePort:listenPort===port?8768:0,directory:join(directory,'photos'), lifetimeMs:0, game });
  try {
    match = await createMatch({ directory, account, socketFactory, journal, retirePhotos:async()=>[await lab.rotatePhotos()], locale:()=>speech.view().locale, preferredEfforts:()=>speech.efforts(),character:speech.character,opponentFor:speech.opponentFor,
      cameraSetup:()=>cameras?.view().cameras?.map(({id,role,owner,label})=>({id,role,owner,label}))||[],captureSettings:speech.matchSettings,defaultSettings:()=>speech.defaultMatchSettings(speech.thinkingDefaults(account.status().aiProvider||'chatgpt',defaultEfforts(levels()))),applySettings:speech.applyMatchSettings });
    if(account.select&&match.view().revision)await account.select({provider:match.view().aiProvider,model:match.view().aiModel});
    cameras=await cameraRig(directory,{savePhoto:lab.savePhoto,current:match.view,remoteAvailable:wifi.available});
    dictation=await desktopDictation(directory,{current:()=>match.view().matchId,sessionSource:match.microphoneSource,setSessionSource:match.setMicrophoneSource,controlSurface:()=>match.view().controlSurface});
    qr = await QRCode.toBuffer(lab.phoneUrl,{margin:4,width:350,errorCorrectionLevel:'M'});
    wifiStatus = join(directory,'wifi-' + process.pid + '.json');
    await setupDictation(false).catch(()=>{});
    if (autoWifi) void prepareWifi();
  } catch (e) { await lab.close(); throw e; }
  updates.start();
  return { ...lab, get folder(){return lab.folder;}, desk:'http://127.0.0.1:' + new URL(lab.phoneUrl).port + '/', match,
    close:shutdown };
}

async function openDesk(url) {
  if (process.platform === 'win32') await run('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true});
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const origin = 'http://127.0.0.1:' + port;
  const existing = await fetch(origin + '/pc/identity',{signal:AbortSignal.timeout(1200)}).then(r=>r.json()).catch(()=>null);
  if (existing?.app === 'santiago-physical-v1') {
    if(existing.runAs && existing.runAs!==runtimeUserTag())throw Error('tsoup! is already running under another Windows account.');
    if (!process.argv.includes('--no-open')) await openDesk(origin);
  }
  else {
    const onlyPhone = process.argv.find(arg => arg.startsWith('--phone='))?.slice(8);
    if (onlyPhone && !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(onlyPhone)) throw new Error('Bad phone address');
    const lab = await launch({ host:await primaryHost(), autoWifi:!process.argv.includes('--no-wifi'), phoneAddress:onlyPhone });
    console.log('Santiago de Cuba · ' + lab.desk);
    if (!process.argv.includes('--no-open')) await openDesk(lab.desk).catch(()=>console.log(lab.desk));
    for (const sig of ['SIGINT','SIGTERM']) process.once(sig,()=>{lab.close().catch(console.error);});
  }
}
