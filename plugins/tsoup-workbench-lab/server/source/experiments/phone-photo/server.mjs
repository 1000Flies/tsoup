import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { createHash, randomBytes, randomUUID, timingSafeEqual, X509Certificate } from 'node:crypto';
import { phoneCredentials } from './phone-tls.mjs';
import multicastDNS from 'multicast-dns';
import { access, mkdir, readFile, writeFile, rename, rm, rmdir } from 'node:fs/promises';
import { homedir, networkInterfaces } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chairAsset } from '../../ui/chair2/files.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const maxBytes = 8 * 1024 * 1024;
const privateAddress = /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/;
const html = await readFile(new URL('./phone.html', import.meta.url));
const script = await readFile(new URL('./phone.mjs', import.meta.url));
const audioScript = await readFile(new URL('./audio.mjs', import.meta.url));
const dictationScript = await readFile(new URL('./dictation.mjs', import.meta.url));
const remoteDictationScript = await readFile(new URL('./remote-dictation.mjs', import.meta.url));
const cameraPreviewScript = await readFile(new URL('./camera-preview.mjs', import.meta.url));

function reply(res, code, value, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self' blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'" });
  res.end(value instanceof Buffer || typeof value === 'string' ? value : JSON.stringify(value));
}

function matches(secret, value) {
  const bytes = Buffer.from(typeof value === 'string' ? value : '');
  return bytes.length === secret.length && timingSafeEqual(bytes, secret);
}

// A visible controller polls every three seconds. Allow a few missed polls on Wi-Fi.
export function controllerPresence(computerAddresses, now=()=>performance.now()) {
  const local=new Set(computerAddresses);
  const phones=new Map();let order=0,lastSeen=null,verified=false;
  const current=()=>[...phones.values()].filter(p=>p.visible&&now()-p.at<12000).sort((a,b)=>b.order-a.order);
  function microphoneStatus(){
    const live=current(),phone=live[0];if(!phone)return 'disconnected';
    return live.some(p=>p.address===phone.address&&p.status==='ready')?'ready':phone.status;
  }
  return {
    observe(peer, visible, micReady=false, micStatus,client='legacy',sequence=0) {
      if (!peer) return;
      const address=peer.replace(/^::ffff:/i,'');
      if (address==='::1' || address.startsWith('127.') || local.has(address)) return;
      const key=address+':'+(/^[a-f0-9]{32}$/.test(client)?client:'legacy');
      const previous=phones.get(key),seq=Number(sequence)||0;
      if(previous&&seq<previous.seq)return;
      if(visible)verified=true;
      const status=micReady===true?'ready':['permission','blocked','insecure','unsupported','unknown'].includes(micStatus)?micStatus:'unknown';
      phones.set(key,{address,visible,status,seq,at:now(),order:++order});lastSeen={status,at:now()};
      for(const [id,p]of phones)if(now()-p.at>60000)phones.delete(id);
    },
    active() { return current().length>0; },
    verified() { return verified; },
    status(){return current().length?'connected':lastSeen?'paused':'disconnected';},
    microphoneReady() { return microphoneStatus()==='ready'; },microphoneStatus
  };
}

async function jpegBody(req) {
  const parts = []; let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error('TOO_LARGE');
    parts.push(chunk);
  }
  const bytes = Buffer.concat(parts);
  if (bytes.length < 100 || bytes[0] !== 255 || bytes[1] !== 216 || bytes[bytes.length - 2] !== 255 || bytes[bytes.length - 1] !== 217) throw new Error('JPEG_REQUIRED');
  return bytes;
}

export async function startPhoneCheck({ host, port = 8765, directory = join(root, '.p0-data', 'phone-photo'), lifetimeMs = 60 * 60 * 1000, game, securePort=0 } = {}) {
  const interfaces=Object.values(networkInterfaces()).flat().filter(Boolean);
  const presence=controllerPresence(interfaces.map(a=>a.address));
  const localAddresses = interfaces.filter(a => a.family === 'IPv4' && !a.internal && privateAddress.test(a.address)).map(a => a.address);
  host ??= localAddresses[0];
  if (!host || (host !== '127.0.0.1' && !localAddresses.includes(host))) throw new Error('LOCAL_IPV4_REQUIRED');
  const secret = Buffer.from(randomBytes(18).toString('base64url'));
  const id = randomUUID();
  let folder = join(directory, id);
  await mkdir(folder, { recursive: true });
  const receipts = new Map();
  const events = [];
  const servers = [];
  let busy = false;
  let deadline;
  const expires = lifetimeMs ? new Date(Date.now() + lifetimeMs).toISOString() : null;
  function log(type, peer, fields = {}) {
    const item = { at: new Date().toISOString(), type, peer, ...fields };
    events.push(item); if (events.length > 100) events.shift();
    console.log(JSON.stringify(item));
  }
  let writes=Promise.resolve();
  let photoMatchId=null;
  function savePhoto(uploadId,bytes,source={source:'phone',trigger:'extra'},peer='desktop'){
    const operation=writes.then(async()=>{
      if(!/^[a-f0-9]{32}$/.test(uploadId))throw Error('UPLOAD_ID');
      const hash=createHash('sha256').update(bytes).digest('hex'),old=receipts.get(uploadId);
      if(old){if(old.sha256!==hash||(old.source?.audience||'public')!==(source.audience||'public')||old.source?.owner!==source.owner)throw Object.assign(Error('DIFFERENT_IMAGE'),{status:409});return old;}
      if(receipts.size>=(game?2048:128))throw Object.assign(Error('LIMIT'),{status:429});
      const owner=game?.photoMatch?.();
      if(owner&&photoMatchId!==owner){
        await writeFile(join(folder,'session.json'),JSON.stringify({id,matchId:owner}));photoMatchId=owner;
      }
      const number=receipts.size+1,filename='photo-'+String(number).padStart(2,'0')+'.jpg';
      const receipt={number,filename,bytes:bytes.length,sha256:hash,at:new Date().toISOString(),peer,source};
      const temporary=join(folder,'.'+uploadId);await mkdir(temporary);
      try{
        await writeFile(join(temporary,filename),bytes,{flag:'wx'});
        await writeFile(join(temporary,'receipt.json'),JSON.stringify(receipt,null,2),{flag:'wx'});
        await rename(temporary,join(folder,uploadId));
      }catch(error){
        await rm(join(temporary,filename),{force:true});await rm(join(temporary,'receipt.json'),{force:true});
        await rmdir(temporary).catch(()=>{});throw error;
      }
      receipts.set(uploadId,receipt);log('saved',peer,{number,bytes:bytes.length,path:join(folder,uploadId,filename)});return receipt;
    });
    writes=operation.catch(()=>{});return operation;
  }
  // Keep the pairing session, but give each new match its own upload directory.
  // Serialize with uploads so a discarded match cannot delete a new photo.
  function rotatePhotos(){
    const operation=writes.then(async()=>{
      const previous=folder,next=join(directory,randomUUID());
      await mkdir(next,{recursive:true});
      folder=next;photoMatchId=null;receipts.clear();events.length=0;return previous;
    });
    writes=operation.catch(()=>{});return operation;
  }
  // Only the loopback listener may dispatch desktop and sign-in routes.
  function handleFor(address, secure=false, dnsName) {
    return async (req, res) => {
      const expectedHost = address + ':' + req.socket.localPort;
      const peer = req.socket.remoteAddress;
      try {
        const named=secure && dnsName && req.headers.host===dnsName+':'+req.socket.localPort;
        if (!named && req.headers.host !== expectedHost && !(address === '127.0.0.1' && req.headers.host === 'localhost:' + req.socket.localPort)) return reply(res, 403, { error: 'HOST' });
        const origin=(secure?'https://':'http://')+req.headers.host;
        const path = new URL(req.url, origin).pathname;
        if(await chairAsset(req,res,path,reply))return;
        if(game?.camera&&await game.camera(req,res,path,reply,{origin,secure:secure||address==='127.0.0.1'}))return;
        if(req.method==='GET' && /^\/i18n\/(?:client\.mjs|[a-z]{2,3}\.json)$/.test(path)){
          try{return reply(res,200,await readFile(new URL('../first-game'+path,import.meta.url)),path.endsWith('.mjs')?'text/javascript; charset=utf-8':'application/json; charset=utf-8');}
          catch{return reply(res,404,{error:'NOT_FOUND'});}
        }
        if (!secure && game && address === '127.0.0.1' && await game.desktop(req, res, path, reply)) return;
        if (req.method === 'GET' && (path === '/' || path === '/phone')) { log('page', peer); return reply(res, 200, html, 'text/html; charset=utf-8'); }
        if (req.method === 'GET' && path === '/phone.mjs') return reply(res, 200, script, 'text/javascript; charset=utf-8');
        if (req.method === 'GET' && path === '/phone-audio.mjs') return reply(res,200,audioScript,'text/javascript; charset=utf-8');
        if (req.method === 'GET' && path === '/dictation.mjs') return reply(res,200,dictationScript,'text/javascript; charset=utf-8');
        if (req.method === 'GET' && path === '/remote-dictation.mjs') return reply(res,200,remoteDictationScript,'text/javascript; charset=utf-8');
        if (req.method === 'GET' && path === '/camera-preview.mjs') return reply(res,200,cameraPreviewScript,'text/javascript; charset=utf-8');
        const gamePath = game && ['/game/rules','/game/state','/game/presence','/game/cancel','/game/event','/game/start','/game/finish','/game/displayed','/game/speech','/game/voice','/game/voices','/game/cameras/capture','/game/cameras/previewStart','/game/cameras/previewRead','/game/cameras/previewStop','/game/dictation/start','/game/dictation/read','/game/dictation/stop','/game/dictation/cancel','/game/dictation/source'].includes(path);
        if (req.method !== 'POST' || (!gamePath && !['/connect', '/photo'].includes(path))) return reply(res, 404, { error: 'NOT_FOUND' });
        if (req.headers.origin !== origin || !matches(secret, req.headers['x-phone-pair'])) return reply(res, 403, { error: 'PAIR_REQUIRED' });
        if (gamePath && (path==='/game/state' || path==='/game/presence')) {
          presence.observe(peer,req.headers['x-controller-visible']==='1',req.headers['x-controller-microphone-ready']==='1',req.headers['x-controller-microphone-status'],req.headers['x-controller-id'],req.headers['x-controller-sequence']);
          if (path==='/game/presence') return reply(res,200,{ok:true});
        }
        if (gamePath) return await game.paired(req, res, path, reply, { folder, receipts, id });
        if (path === '/connect') { log('paired', peer); game?.connected?.(peer); return reply(res, 200, { connected: true, session: id, expires, game: Boolean(game) }); }
        if (req.headers['content-type'] !== 'image/jpeg') return reply(res, 415, { error: 'JPEG_REQUIRED' });
        const uploadId = req.headers['x-upload-id'];
        if (typeof uploadId !== 'string' || !/^[a-f0-9]{32}$/.test(uploadId)) return reply(res, 400, { error: 'UPLOAD_ID' });
        if (busy) return reply(res, 409, { error: 'BUSY' });
        busy = true;
        try {
          const bytes = await jpegBody(req);
          const existed=receipts.has(uploadId);
          const audience=req.headers['x-photo-audience']||'public';
          if(!['public','ai-1','ai-2','ai-3'].includes(audience))return reply(res,400,{error:'Invalid photo audience.'});
          return reply(res,existed?200:201,await savePhoto(uploadId,bytes,{source:'phone',trigger:'extra',audience,receivedAt:new Date().toISOString()},peer));
        } finally { busy = false; }
      } catch (e) {
        const known = ['JPEG_REQUIRED', 'TOO_LARGE'].includes(e.message);
        if (!res.headersSent && !res.destroyed) reply(res,e.status || (known ? (e.message === 'TOO_LARGE' ? 413 : 415) : 500), { error: known || e.status ? e.message : 'SAVE_FAILED' });
      }
    };
  }
  let closed = false,secureInfo,startingSecure,discovery;
  async function enableSecure(create=true){
    if(closed)throw Error('Closed');
    if(secureInfo)return secureInfo;
    if(startingSecure)return startingSecure;
    startingSecure=(async()=>{
      const creds=await phoneCredentials(directory,host,create);
      if(!creds || closed)return null;
      const server=createSecureServer({key:creds.key,cert:creds.cert,minVersion:'TLSv1.2',requestTimeout:30000},handleFor(host,true,creds.dnsName));
      await new Promise((ready,fail)=>{server.once('error',fail);server.listen(securePort,host,ready);});
      servers.push(server);
      const ca=new X509Certificate(creds.ca);
      let linkHost=host;
      if(creds.dnsName && host!=='127.0.0.1'){
        discovery=multicastDNS({interface:host,bind:'0.0.0.0'});
        discovery.on('error',()=>{});
        discovery.on('query',(query,peer)=>{
          const questions=query.questions.filter(q=>q.name.toLowerCase()===creds.dnsName && ['A','ANY'].includes(q.type));
          if(questions.length){
            const legacy=peer.port!==5353;
            discovery.respond({id:legacy?query.id:0,questions:legacy?questions:[],answers:[{name:creds.dnsName,type:'A',
              ttl:legacy?10:30,flush:!legacy,data:host}]},legacy?peer:null);
          }
        });
        // Prefer direct IP when its certificate matches, including on routers that block multicast.
        if(!new X509Certificate(creds.cert).checkIP(host))linkHost=creds.dnsName;
      }
      secureInfo={url:'https://'+linkHost+':'+server.address().port+'/phone#'+secret.toString(),ca:ca.raw,fingerprint:ca.fingerprint256,legacy:!creds.dnsName};
      return secureInfo;
    })();
    try{return await startingSecure;}finally{startingSecure=null;}
  }
  async function close() {
    if (closed) return; closed = true; clearTimeout(deadline);
    await startingSecure?.catch(()=>{});
    if(discovery)await new Promise(done=>discovery.destroy(done));
    await Promise.all(servers.map(server => new Promise(done => { server.close(done); server.closeIdleConnections(); })));
    await writes;
    if(game&&!receipts.size){await rmdir(folder).catch(e=>{if(!['ENOENT','ENOTEMPTY'].includes(e.code))throw e;});return;}
    await writeFile(join(folder, 'session.json'), JSON.stringify({ id,matchId:photoMatchId, host, port, expires, ended: new Date().toISOString(), events, receipts: [...receipts.values()] }, null, 2));
  }
  try {
    for (const address of new Set([host, '127.0.0.1'])) {
      const server = createServer({ requestTimeout: 30000, headersTimeout: 10000 }, handleFor(address));
      await new Promise((ready, fail) => { server.once('error', fail); server.listen(port, address, ready); });
      servers.push(server); port = server.address().port;
    }
  } catch (error) { await close(); throw error; }
  const phoneUrl = 'http://' + host + ':' + port + '/phone#' + secret.toString();
  const localUrl = 'http://127.0.0.1:' + port + '/phone#' + secret.toString();
  if (lifetimeMs) { deadline = setTimeout(() => { close().catch(console.error); }, lifetimeMs); deadline.unref(); }
  return { id, phoneUrl, localUrl, get folder(){return folder;}, close, receipts,savePhoto,rotatePhotos,enableSecure,phoneActive:presence.active,phoneVerified:presence.verified,phoneConnection:presence.status,phoneMicrophoneReady:presence.microphoneReady,phoneMicrophoneStatus:presence.microphoneStatus };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const lab = await startPhoneCheck();
  console.log('Pixel: ' + lab.phoneUrl + '\nPC: ' + lab.localUrl + '\nPhotos: ' + lab.folder);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { lab.close().catch(console.error); });
  if (process.argv.includes('--wifi') && process.platform === 'win32') {
    await writeFile(join(lab.folder, 'pairing.json'), JSON.stringify({ url:lab.phoneUrl, pid:process.pid }));
    const helper = fileURLToPath(new URL('./wifi-setup.ps1', import.meta.url));
    try {
      const bundled = join(homedir(), '.cache', 'codex-runtimes', 'codex-primary-runtime', 'dependencies', 'native', 'powershell', 'pwsh.exe');
      const shell = await access(bundled).then(() => bundled, () => 'pwsh.exe');
      await promisify(execFile)(shell, ['-NoProfile', '-File', helper, '-SessionFolder', lab.folder], { windowsHide:true });
    } catch (error) {
      console.error('Wi-Fi setup did not finish: ' + (error.stderr || error.message));
    }
  }
}
