import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import pins from './native-pins.json' with {type:'json'}

export const nativeBins='node_modules/onnxruntime-node/bin/napi-v6/win32/x64/'
export function checkRuntime(root=fileURLToPath(new URL('.',import.meta.url))){
 const expected=new Map()
 for(const {name,sha256} of pins){
  const key=nativeBins+name
  const hash=createHash('sha256').update(readFileSync(join(root,key))).digest('hex')
  if(hash!==sha256.toLowerCase())throw Error('Voice runtime verification failed for '+name)
  expected.set(key,hash)
 }
 return expected
}
