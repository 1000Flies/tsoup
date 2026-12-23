import {chmodSync,readFileSync,mkdirSync,copyFileSync,renameSync,unlinkSync,existsSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {localDataRoot} from './platform.mjs';

const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
export function ensureRuntime({source,root,version,sha256,platform=process.platform,arch=process.arch}){
 if(!/^v\d+\.\d+\.\d+$/.test(version)||!/^\w{64}$/.test(sha256))throw Error('Invalid runtime manifest.');
 if(hash(source)!==sha256)throw Error('The bundled runtime failed verification. Reinstall the plugin.');
 const directory=join(root,platform==='darwin'?version+'-darwin-'+arch:version),target=join(directory,platform==='darwin'?'node':'node.exe');
 mkdirSync(directory,{recursive:true});
 if(existsSync(target)){if(hash(target)!==sha256)throw Error('The shared runtime differs from its verified package.');return target;}
 const temporary=join(directory,'node-'+randomUUID()+'.tmp');
 try{copyFileSync(source,temporary);if(hash(temporary)!==sha256)throw Error('Runtime copy verification failed.');
  // Another host can initialise the same runtime at the same time.
  if(platform==='darwin')chmodSync(temporary,0o755);
  try{renameSync(temporary,target);}catch(e){if(!existsSync(target)||hash(target)!==sha256)throw e;}
 }finally{if(existsSync(temporary))unlinkSync(temporary);}
 if(hash(target)!==sha256)throw Error('Runtime verification failed.');return target;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
  const directory=dirname(fileURLToPath(import.meta.url)),manifests=JSON.parse(readFileSync(join(directory,'runtime-manifest.json'),'utf8')),manifest=manifests[process.arch]||manifests;
  const root=join(localDataRoot(),'tsoup-labs','workbench-runtime');
  const runtime=ensureRuntime({source:join(directory,process.platform==='darwin'?'../runtime/darwin-'+process.arch+'/node':'../runtime/node.exe'),root,...manifest});
  // Capture the original MCP host before the shared runtime and its detached worker start.
  // Its PID is only a discovery hint. The Windows verifier still checks the file and publisher.
  const env=process.platform==='win32'&&process.env.TSOUP_WORKBENCH_PROVIDER!=='claude'
   ?{...process.env,TSOUP_OPENAI_HOST_PID:String(process.ppid)}:process.env;
  const child=spawn(runtime,[join(directory,'index.mjs')],{cwd:directory,stdio:'inherit',windowsHide:true,env});
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>child.kill(signal));
  child.on('error',e=>{console.error('tsoup! could not start: '+e.message);process.exitCode=1;});
  child.on('exit',code=>{process.exitCode=code??1;});
 }catch(e){console.error('tsoup!: '+e.message);process.exitCode=1;}
}
