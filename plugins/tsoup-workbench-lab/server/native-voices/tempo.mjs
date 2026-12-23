// Waveform-similarity overlap/add, at 24 kHz. Keep the original pitch and sample rate.
export function tempo(input,rate){
 if(rate===1||input.length<2400)return input
 if(rate!==0.85&&rate!==1.15)throw Error('Unsupported speech rate')
 const hop=480,search=240,size=Math.round(input.length/rate)
 const out=new Float32Array(size)
 out.set(input.subarray(0,hop*2))
 for(let i=hop;i<size;i+=hop){
  const n=Math.min(hop,size-i),center=Math.min(input.length-n,Math.round(i*rate))
  const low=Math.max(0,center-search),high=Math.min(input.length-n,center+search)
  let best=center,max=-Infinity
  for(let k=low;k<=high;k++){
   let dot=0,power=1e-10
   for(let j=0;j<n;j+=3){const v=input[k+j];dot+=v*out[i+j];power+=v*v}
   const score=dot/Math.sqrt(power)
   if(score>max){best=k;max=score}
  }
  for(let j=0;j<n;j++)out[i+j]+=(input[best+j]-out[i+j])*(j/n)
  if(i+hop<size)out.set(input.subarray(best+hop,best+hop+Math.min(hop,size-i-hop)),i+hop)
 }
 return out
}

// Split on sentence/word boundaries, and only fall back to code points for a single long word.
export function speechChunks(text,encode,limit=50){
 let rest=text.trim()
 const result=[]
 while(rest){
  const ids=encode(rest)
  if(ids.length<=limit){result.push(ids);break}
  const chars=Array.from(rest)
  let lo=1,hi=chars.length
  while(lo<hi){
   const mid=Math.ceil((lo+hi)/2)
   if(encode(chars.slice(0,mid).join('')).length<=limit)lo=mid
   else hi=mid-1
  }
  const prefix=chars.slice(0,lo).join('')
  let end=0
  for(const re of [/[.!?;…](?:\s+|$)/gu,/[,:\s]/gu]){
   for(const m of prefix.matchAll(re))if(m.index>=prefix.length/3)end=m.index+m[0].length
   if(end)break
  }
  let take=end?prefix.slice(0,end):prefix
  while(encode(take).length>limit)take=Array.from(take).slice(0,-1).join('')
  result.push(encode(take))
  rest=rest.slice(take.length).trimStart()
 }
 return result
}
