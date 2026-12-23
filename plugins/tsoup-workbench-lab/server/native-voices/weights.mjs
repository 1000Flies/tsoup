import {readFileSync} from 'node:fs'
import {inflateRawSync} from 'node:zlib'
const layout=JSON.parse(readFileSync(new URL('./layout.json',import.meta.url)))
export function weights(file){
 const bytes=readFileSync(file)
 const base=8+Number(bytes.readBigUInt64LE())
 if(base>1048576||base%4)throw Error('Unexpected Pocket header')
 return {bytes,base,fields:JSON.parse(bytes.toString('utf8',8,base))}
}
// These seven Pocket checkpoints share the same graph. Preserve the FP32 or
// BF16 bit pattern, including signed zeros. Only linear projections need transpose.
export function hydrate({bytes,base,fields},slots,graph){
 const out=Buffer.alloc(graph.length+slots.reduce((n,x)=>n+x[1],0))
 let at=0,inGraph=0
 for(const [offset,length,key,op] of slots){
  graph.copy(out,at,inGraph,inGraph+offset-at)
  inGraph+=offset-at
  const {shape,dtype,data_offsets:[lo,hi]}=fields[key]
  const n=length/4, step=dtype==='BF16'?2:4
  if(!['F32','BF16'].includes(dtype)||hi-lo!==n*step||base+hi>bytes.length||lo<0||n!==shape.reduce((a,b)=>a*b,1))throw Error('Incompatible Pocket weights')
  if(op==='straight'&&step===4)bytes.copy(out,offset,base+lo,base+hi)
  else {
   const data=step===4?new Uint32Array(bytes.buffer,bytes.byteOffset+base+lo,n):new Uint16Array(bytes.buffer,bytes.byteOffset+base+lo,n)
   const result=new Uint32Array(n)
   if(op==='straight'){for(let i=0;i<n;i++)result[i]=data[i]<<16}
   else {
    if(shape.length!==2||op!=='T')throw Error('Unexpected Pocket projection')
    const [rows,cols]=shape
    for(let y=0;y<rows;y+=32)for(let x=0;x<cols;x+=32){
     for(let i=y;i<Math.min(y+32,rows);i++)for(let j=x;j<Math.min(x+32,cols);j++)
       result[j*rows+i]=data[i*cols+j]<<(step===4?0:16)
    }
   }
   Buffer.from(result.buffer).copy(out,offset)
  }
  at=offset+length
 }
 graph.copy(out,at,inGraph)
 return out
}
export function graph(model,name){
 const file=name+'.onnx'
 const data=inflateRawSync(readFileSync(new URL('./'+file+'.template',import.meta.url)))
 return hydrate(model,layout[file],data)
}
