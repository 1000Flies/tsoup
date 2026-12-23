import {spokenGreek} from './spoken-el.mjs'
import { readFileSync } from 'node:fs'
import {weights,graph} from './weights.mjs'
import {speechChunks,tempo} from './tempo.mjs'
import {fileURLToPath} from 'node:url'
import { join } from 'node:path'
import { createRequire } from 'node:module'
const ort = createRequire(import.meta.url)('onnxruntime-node')
const float = (data, dims) => new ort.Tensor('float32', data, dims)
const int64 = (data, dims) => new ort.Tensor('int64', BigInt64Array.from(data, BigInt), dims)
const readJSON = p => JSON.parse(readFileSync(p, 'utf8'))
export const speakers = { 'el-male-1':'kostas', 'el-male-2':'spyros', 'el-male-3':'nikos', 'el-male-4':'giorgos',
  'el-female-2':'eleni', 'el-female-3':'athina', 'el-female-4':'katerina', 'el-female-5':'sophia' }

// Viterbi segmentation for the 4,000-piece Pocket vocabularies.
// Validate against independently generated SentencePiece sequences on each cold start.
export function tokenizer(dir,greek=true) {
  const vocab = greek?readJSON(join(dir,'vocab.json')):readJSON(join(dir,'tokenizer.json')).model.vocab
  const pieces = new Map(vocab.slice(260).map(([text,score],i)=>[text,[i+260,score]]))
  const max = Math.max(...[...pieces.keys()].map(x=>[...x].length))
  const penalty = Math.min(...vocab.map(v=>v[1]))-10
  function encode(text) {
    text = text.normalize('NFKC').trim().replace(/\s+/gu,' ').replace(/^./u,c=>c.toUpperCase())
    if (!text || text.length>22000) throw Error('Invalid speech text')
    const chars = [...('▁'+text.replaceAll(' ','▁'))]
    const path = [{score:0}]
    for(let i=0;i<chars.length;i++) {
      let piece=''
      for(let j=i;j<Math.min(chars.length,i+max);j++) {
        piece+=chars[j]
        const match = pieces.get(piece)
        if (!match && j>i) continue
        const score=path[i].score+(match?.[1]??penalty)
        if(!path[j+1] || score>path[j+1].score) path[j+1]={score,prev:i,ids:match?[match[0]]:[...Buffer.from(piece)].map(b=>b+4)}
      }
    }
    const ids=[]
    for(let i=chars.length;i>0;i=path[i].prev) ids.push(path[i].ids)
    return ids.reverse().flat()
  }
  if(greek) for(const [text,expected] of Object.entries(readJSON(join(dir,'tokens.json')))) {
    const actual=encode(text)
    if(actual.join()!==expected.join()) throw Error('Greek tokenizer check failed: '+text+' '+actual.join())
  }
  return encode
}

export async function voice(dir,speaker,greek,session) {
  if(!/^[a-z0-9_-]+$/i.test(speaker)||(greek&&!Object.values(speakers).includes(speaker))) throw Error('Unknown speaker')
  const b=readFileSync(join(dir,greek?'states':'embeddings',speaker+'.safetensors'))
  const base=8+Number(b.readBigUInt64LE(0))
  const h=JSON.parse(b.toString('utf8',8,base))
  const past={}
  if(greek){
    // Prefill once from the original FP32 conditioning, including BOS. Keeping
    // 12 times as many precomputed key/value floats in the installer is unnecessary.
    const p=h.prompt, n=p?.shape?.[1]
    if(!Number.isInteger(n)||n<1||n>512||p.dtype!=='F32'||p.shape.join()!==[1,n,1024].join()||
       p.data_offsets.join()!==[0,n*4096].join()||base+n*4096!==b.length)throw Error('Invalid speaker prompt')
    for(let i=0;i<6;i++)past['past_'+i]=float(new Float32Array(0),[2,1,0,16,64])
    const x=float(new Float32Array(b.buffer,b.byteOffset+base,n*1024),p.shape)
    const output=await session.run({x,...past})
    for(let i=0;i<6;i++)past['past_'+i]=output['present_'+i]
    return past
  }
  for(let i=0;i<6;i++) {
    const key='transformer.layers.'+i+'.self_attn/'
    const n=Number(b.readBigInt64LE(base+h[key+'offset'].data_offsets[0]))
    const cache=h[key+'cache'], [a,z]=cache.data_offsets
    if(cache.dtype!=='F32' || n<1 || n>512 || cache.shape.join()!==[2,1,n,16,64].join() ||
       z-a!==2*n*1024*4 || base+z>b.length || b.readBigInt64LE(base+h[key+'pad'].data_offsets[0])!==0n) throw Error('Unexpected Greek state')
    past['past_'+i]=float(new Float32Array(b.buffer,b.byteOffset+base+a,2*n*1024),cache.shape)
  }
  return past
}

export async function engine(dir,lang) {
  const greek=lang==='el', model=weights(join(dir,'model.safetensors'))
  const voiceDir=greek?fileURLToPath(new URL('./greek/',import.meta.url)):dir
  const m=readJSON(new URL('./manifest.json',import.meta.url))
  const encode=tokenizer(voiceDir,greek)
  const g={}
  const ready=new Map()
  const close=async()=>{ready.clear();for(const session of Object.values(g)) await session.release()}
  try {
    for(const key of ['text_conditioner','latent_input','flow_lm_main','flow_net','mimi_decoder']) {
      g[key]=await ort.InferenceSession.create(graph(model,key),
        {executionProviders:['cpu'],intraOpNumThreads:3,interOpNumThreads:1,executionMode:'sequential',logSeverityLevel:3})
    }
  } catch(e){await close();throw e}
  async function prepare(speaker){
    if(!ready.has(speaker)){
      const state=await voice(voiceDir,speaker,greek,g.flow_lm_main)
      // At most three active opponents. Release old previews on a cast change.
      if(ready.size>=3)ready.delete(ready.keys().next().value)
      ready.set(speaker,state)
    }
    return ready.get(speaker)
  }
  async function phrase(ids,speaker,temp) {
    // Each phrase replaces its own tensor references, never the saved prompt.
    const past={...await prepare(speaker)}
    async function lm(x) {
      const out=await g.flow_lm_main.run({x,...past})
      for(let i=0;i<m.layers;i++) past['past_'+i]=out['present_'+i]
      return out
    }
    const {embeddings}=await g.text_conditioner.run({tokens:int64(ids,[1,ids.length])})
    await lm(embeddings)
    const frames=[]
    let lat=new Float32Array(32).fill(NaN), stop=Infinity
    const s=float([0],[1,1]), t=float([1],[1,1])
    for(let i=0;i<Math.min(500,ids.length*10+50);i++){
      const {x}=await g.latent_input.run({latent:float(lat,[1,1,32])})
      const {cond,eos_logit}=await lm(x)
      if(!Number.isFinite(eos_logit.data[0])) throw Error('Non-finite EOS')
      if(i>=m.min_frames_before_eos && eos_logit.data[0]>m.eos_threshold) stop=Math.min(stop,i+(greek?6:4))
      if(i>=stop) break
      const noise=new Float32Array(32)
      if(temp>0) for(let j=0;j<32;j+=2){
        const r=Math.sqrt(-2*temp*Math.log(1-Math.random())), theta=2*Math.PI*Math.random()
        noise[j]=r*Math.cos(theta);noise[j+1]=r*Math.sin(theta)
      }
      const {velocity}=await g.flow_net.run({cond,s,t,x:float(noise,[1,32])})
      lat=velocity.data.map((v,j)=>v+noise[j])
      frames.push(lat)
    }
    if(frames.length!==stop) throw Error('Greek speech exceeded frame limit')
    const audio=[], states={}
    for(const [i,state] of m.mimi_decoder.state.entries()) {
      const dims=state.shape.map(d=>d??0)
      states['state_'+i]=float(new Float32Array(dims.reduce((a,b)=>a*b,1)),dims)
    }
    for(let i=0;i<frames.length;i++){
      const out=await g.mimi_decoder.run({latent:float(frames[i],[1,1,32]),pos:int64([i*m.mimi_decoder.steps_per_frame],[]),...states})
      for(let j=0;j<m.mimi_decoder.state.length;j++) states['state_'+j]=out['new_state_'+j]
      if(out.audio.data.length!==1920 || !out.audio.data.every(Number.isFinite)) throw Error('Invalid PCM')
      audio.push(out.audio.data)
    }
    const pcm=new Float32Array(audio.length*1920)
    audio.forEach((v,i)=>pcm.set(v,i*1920))
    return pcm
  }
  async function generate(text,speaker,temp=greek?0.3:0.7,rate=1) {
    const chunks=speechChunks(greek?spokenGreek(text):text,encode)
    const parts=[]
    for(const ids of chunks){
      const samples=await phrase(ids,speaker,temp)
      if(parts.length)parts.push(new Float32Array(2400))
      parts.push(tempo(samples,rate))
    }
    const joined=new Float32Array(parts.reduce((n,x)=>n+x.length,0))
    let start=0
    for(const samples of parts){joined.set(samples,start);start+=samples.length}
    return joined
    
  }
  return {generate,prepare,close}
}

export function wav(pcm) {
  const b=Buffer.alloc(44+pcm.length*2)
  b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8)
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22)
  b.writeUInt32LE(24000,24);b.writeUInt32LE(48000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34)
  b.write('data',36);b.writeUInt32LE(b.length-44,40)
  pcm.forEach((x,i)=>b.writeInt16LE(Math.round(32767*Math.max(-1,Math.min(1,x))),44+i*2))
  return b
}
