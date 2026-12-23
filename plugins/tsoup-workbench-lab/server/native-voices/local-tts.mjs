// Separate worker thread. Only local, digest-checked data enters ORT.
import {workerData} from 'node:worker_threads'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash,randomFillSync} from 'node:crypto'
import {createRequire} from 'node:module'
const {root,files}=workerData
const ort=createRequire(import.meta.url)('onnxruntime-node')
const options={executionProviders:['cpu'],intraOpNumThreads:3,interOpNumThreads:1}
function data(name){
  const row=files.find(x=>x[0]===name)
  if(!row||row[4]!=='sha256')throw Error('Missing pin')
  const b=readFileSync(join(root,name))
  if(b.length!==row[1]||createHash('sha256').update(b).digest('hex')!==row[2])throw Error('Damaged '+name)
  return b
}
const index=JSON.parse(data('onnx/unicode_indexer.json'))
const sessions={},styles=new Map()
for(const name of ['duration_predictor','text_encoder','vector_estimator','vocoder']){
  sessions[name]=await ort.InferenceSession.create(data('onnx/'+name+'.onnx'),options)
}
async function run(name,args){
  const session=sessions[name]
  return (await session.run(args))[session.outputNames[0]]
}
const float=(dims,values)=>new ort.Tensor('float32',Float32Array.from(values),dims)
const ones=n=>float([1,1,n],new Float32Array(n).fill(1))
function style(id){
  if(!styles.has(id)){
    const json=JSON.parse(data('voice_styles/'+id+'.json'))
    const tensor=k=>float(json[k].dims,json[k].data.flat(Infinity))
    styles.set(id,{style_dp:tensor('style_dp'),style_ttl:tensor('style_ttl')})
  }
  return styles.get(id)
}
function normal(n){
  const u=randomFillSync(new Uint32Array(2*n))
  return Float32Array.from({length:n},(_,i)=>Math.sqrt(-2*Math.log((u[2*i]+1)/4294967297))*Math.cos(2*Math.PI*u[2*i+1]/4294967296))
}
async function part(text,{speaker,lang,rate}){
  text=text.normalize('NFKD').replace(/[–—]/g,'-').replace(/’/g,"'").replace(/[<>]/g,' ').replace(/\s+/gu,' ').trim()
  if(!/[.!?:;。！？]$/u.test(text))text+='.'
  const ids=Array.from('<'+lang+'>'+text+'</'+lang+'>',c=>{
    const v=index[c.codePointAt(0)]
    return BigInt(v>=0?v:index[32])
  })
  const inputs={text_ids:new ort.Tensor('int64',BigInt64Array.from(ids),[1,ids.length]),text_mask:ones(ids.length)}
  const {style_dp,style_ttl}=style(speaker)

  const seconds=(await run('duration_predictor',{...inputs,style_dp})).data[0]/rate
  if(!(seconds>0&&seconds<=65))throw Error('Invalid duration')
  const samples=Math.floor(seconds*44100), n=Math.ceil(samples/3072)
  const text_emb=await run('text_encoder',{...inputs,style_ttl})
  const base={text_emb,text_mask:inputs.text_mask,style_ttl,latent_mask:ones(n),total_step:float([1],[6])}
  let latent=new ort.Tensor('float32',normal(144*n),[1,144,n])
  for(let i=0;i<6;i++)latent=await run('vector_estimator',{...base,noisy_latent:latent,current_step:float([1],[i])})
  const signal=(await run('vocoder',{latent})).data
  if(signal.length<samples)throw Error('Short output')
  const pcm=Buffer.alloc(samples*2)
  let power=0
  for(let i=0;i<samples;i++){
    const x=Math.round(Math.max(-1,Math.min(1,signal[i]))*32767)
    power+=x*x
    pcm.writeInt16LE(x,2*i)
  }
  if(!(power>samples*900))throw Error('Silent or invalid synthesis')
  return pcm
}
async function speech(job){
  if(job.warm){style(job.speaker);return null}
  const limit=job.lang==='ja'?85:190
  const chunks=[]
  let rest=Array.from(job.text.trim())
  while(rest.length){
    let end=Math.min(limit,rest.length)
    if(end<rest.length)for(let i=end-1;i>limit/2;i--)if(/[\s.!?。！？]/u.test(rest[i])){end=i+1;break}
    const s=rest.splice(0,end).join('').trim()
    if(s)chunks.push(await part(s,job))
  }
  const wav=Buffer.concat([Buffer.alloc(44),...chunks])
  wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8)
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22)
  wav.writeUInt32LE(44100,24);wav.writeUInt32LE(88200,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34)
  wav.write('data',36);wav.writeUInt32LE(wav.length-44,40)
  return wav
}


export {speech}
