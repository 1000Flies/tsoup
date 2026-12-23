import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import {getEspeakNG} from './ipa/dist/espeak.js'
const ort=createRequire(import.meta.url)('onnxruntime-node')
const longs=ids=>new ort.Tensor('int64',BigInt64Array.from(ids,BigInt),[ids.length])
export async function loadPiper(path,lang){
 const cfg=JSON.parse(readFileSync(path+'.json','utf8'))
 const session=await ort.InferenceSession.create(path,{executionProviders:['cpu'],intraOpNumThreads:3,interOpNumThreads:1})
 const map=cfg.phoneme_id_map,hz=cfg.audio.sample_rate
 async function sentence(phones,speaker,rate){
  const ids=[...map['^']]
  for(const p of phones.normalize('NFD')){
   if(map[p])ids.push(...map[p],...map['_'])
  }
  ids.push(...map['$'])
  if(ids.length<4||ids.length>2400)throw Error('Unsupported phone sequence')
  const {noise_scale=0.667,noise_w=0.8,length_scale=1}=cfg.inference
  const args={
   input:new ort.Tensor('int64',BigInt64Array.from(ids,BigInt),[1,ids.length]),
   input_lengths:longs([ids.length]),
   scales:new ort.Tensor('float32',Float32Array.of(noise_scale,length_scale/rate,noise_w),[3])
  }
  if(session.inputNames.includes('sid')){
   if(!Number.isInteger(speaker)||speaker<0||speaker>=cfg.num_speakers)throw Error('Invalid Piper speaker')
   args.sid=longs([speaker])
  }
  const output=await session.run(args)
  const signal=output[session.outputNames[0]].data
  let peak=0
  for(const x of signal)peak=Math.max(peak,Math.abs(x))
  if(!(peak>.001)||!Number.isFinite(peak))throw Error('Silent Piper output')
  const pcm=Buffer.alloc(signal.length*2)
  for(let i=0;i<signal.length;i++)pcm.writeInt16LE(Math.round(30000*signal[i]/peak),2*i)
  return pcm
 }
 async function speech({warm,text,speaker,rate}){
  if(warm)return null
  const parts=[]
  for(const phrase of text.trim().match(/[^.!?。！？]{1,190}[.!?。！？]?/gu)||[]){
   if(!phrase.trim())continue
   let lines
   if(lang==='ja'){
    const {japanese}=await import('./ja/kana.mjs')
    lines=[japanese(phrase,cfg)]
   }else{
    const api=await getEspeakNG()
    api.setVoice(lang==='sr'?'sr':cfg.espeak.voice)
    lines=api.textToPhonemesWithTerminator(phrase).map(v=>v.phonemes+(v.punctuation||'.'))
   }
   for(const line of lines){
    if(!line.trim())continue
    if(parts.length)parts.push(Buffer.alloc(2*Math.round(hz/10)))
    parts.push(await sentence(line,speaker,rate))
   }
  }
  if(!parts.length)throw Error('Empty Piper output')
  const b=Buffer.concat([Buffer.alloc(44),...parts])
  b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8)
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22)
  b.writeUInt32LE(hz,24);b.writeUInt32LE(2*hz,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34)
  b.write('data',36);b.writeUInt32LE(b.length-44,40)
  return b
 }
 return {speech,close:()=>session.release()}
}
