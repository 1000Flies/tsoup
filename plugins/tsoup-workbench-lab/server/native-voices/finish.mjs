// Optional lab output stage for canonical PCM16 mono WAVs from the three local engines.
// No resampling, gating inside the utterance, compression, or changes to playback settings.
export function finish(wav){
 if(!Buffer.isBuffer(wav)||wav.length<=44||wav.length%2||
    wav.toString('ascii',0,4)!=='RIFF'||wav.readUInt32LE(4)!==wav.length-8||
    wav.toString('ascii',8,16)!=='WAVEfmt '||wav.readUInt32LE(16)!==16||
    wav.readUInt32LE(20)!==65537||wav.readUInt16LE(34)!==16||
    wav.toString('ascii',36,40)!=='data'||wav.readUInt32LE(40)!==wav.length-44)
   throw Error('Unsupported voice WAV')
 const hz=wav.readUInt32LE(24),n=(wav.length-44)/2
 if(![22050,24000,44100].includes(hz)||wav.readUInt32LE(28)!==2*hz||wav.readUInt16LE(32)!==2)
   throw Error('Unexpected sample format')
 const block=Math.round(hz/100)
 let lo=n,hi=0,peak=0,energy=0,active=0
 for(let a=0;a<n;a+=block){
   const b=Math.min(a+block,n)
   let square=0,local=0
   for(let j=a;j<b;j++){
     const x=wav.readInt16LE(44+2*j)
     square+=x*x
     local=Math.max(local,Math.abs(x))
   }
   const power=square/(b-a)
   if(power>30*30||local>100){lo=Math.min(lo,a);hi=b}
   if(power>200*200){energy+=square;active+=b-a}
   peak=Math.max(peak,local)
 }
 if(!active||lo>=hi)throw Error('Insufficient signal')
 // Keep quiet consonants and breaths. Only remove contiguous low-level edge blocks.
 const start=Math.max(0,lo-Math.round(.12*hz)),end=Math.min(n,hi+Math.round(.18*hz))
 // Target -20 dBFS active RMS with a fixed gain throughout, limited to +/-6 dB and peak 29k.
 const gain=Math.min(29000/peak,2,Math.max(.5,3276.8/Math.sqrt(energy/active)))
 const result=Buffer.alloc(44+2*(end-start))
 wav.copy(result,0,0,44)
 result.writeUInt32LE(result.length-8,4)
 result.writeUInt32LE(result.length-44,40)
 const fade=Math.ceil(.005*hz)
 for(let j=start;j<end;j++){
   const ramp=Math.min(1,start?(j-start)/fade:1,end<n?(end-1-j)/fade:1)
   result.writeInt16LE(Math.round(gain*ramp*wav.readInt16LE(44+2*j)),44+2*(j-start))
 }
 return {wav:result,stats:{cutHead:start,cutTail:n-end,gain}}
}
