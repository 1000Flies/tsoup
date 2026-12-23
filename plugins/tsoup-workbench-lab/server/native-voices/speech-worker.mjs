import {checkRuntime} from './check-runtime.mjs'
checkRuntime()
// A single serial CPU worker owns all ONNX sessions for a table.
import {parentPort} from 'node:worker_threads'
import {readFileSync,createReadStream} from 'node:fs'
import {dirname,join} from 'node:path'
import {createHash} from 'node:crypto'
import {finish} from './finish.mjs'
globalThis.fetch=async()=>{throw Error('Network disabled for speech')}
const models=new Map()
async function verify(job){
 const folder=job.engine==='piper'?dirname(job.path):job.path
 for(const [name,bytes,digest,,algorithm] of job.files){
  const hash=createHash(algorithm)
  let length=0
  for await(const part of createReadStream(join(folder,name))){hash.update(part);length+=part.length}
  if(length!==bytes||hash.digest('hex')!==digest)throw Error('Invalid voice download')
 }
}
async function load(job){
 if(job.engine==='poly')return import('./local-tts.mjs')
 await verify(job)
 if(job.engine==='piper'){
  const {loadPiper}=await import('./piper.mjs')
  return loadPiper(job.path,job.lang)
 }
 if(job.engine!=='pocket')throw Error('Unknown voice engine')
 const {engine,wav}=await import('./pocket-el.mjs')
 const model=await engine(job.path,job.lang)
 return {close:model.close,async speech({text,speaker,warm,rate}){
  if(warm){await model.prepare(speaker);return null}
  return wav(await model.generate(text,speaker,undefined,rate))
 }}
}
async function dispatch(job){
 const key=job.engine==='poly'?'poly':job.lang+'/'+job.path
 let model=models.get(key)
 if(!model){
  // Keep the shared multilingual model and at most one Pocket language and two Piper packs.
  const prior=[...models.entries()].filter(([,v])=>v.type===job.engine)
  if(prior.length>=(job.engine==='piper'?2:1)){
   const [old,entry]=prior[0]
   models.delete(old)
   await entry.api.close?.()
  }
  model={type:job.engine,api:await load(job)}
  models.set(key,model)
 }
 const output=await model.api.speech(job)
 return output?finish(output).wav:null
}
parentPort.on('message',async job=>{
 try{
  const wav=await dispatch(job)
  parentPort.postMessage({wav},wav?[wav.buffer]:[])
 }catch(e){parentPort.postMessage({error:e.message.slice(0,200)})}
})
