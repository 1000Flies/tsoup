// Translate OpenJTalk phones and accent markers into the Japanese Piper IPA alphabet.
import {readFileSync} from 'node:fs'
import {brotliDecompressSync} from 'node:zlib'
import {initSync,WasmPhonemizer} from './openjtalk.mjs'
let analyzer
const phone={u:'ɯ',g:'ɡ',j:'dʑ',y:'j',r:'ɾ',f:'ɸ','[':'↑',']':'↓',A:'a',I:'i',U:'ɯ',E:'e',O:'o',N:'ɴ'}
const privatePhones={5:'ʔ',6:'kʲ',7:'kʷ',8:'ɡʲ',9:'ɡʷ',10:'tʲ',11:'dʲ',12:'pʲ',13:'bʲ',14:'tɕ',15:'ts',16:'ɕ',17:'dʑ',18:'hʲ',19:'nʲ',20:'mʲ',21:'ɾʲ',25:'ɴ',26:'ɴ',27:'ɴ',28:'ɴ'}
for(const [n,p] of Object.entries(privatePhones))phone[String.fromCodePoint(0xe000+Number(n))]=p
const alphabet=[...new Set([...'^$_!?.,#abcdefghijklmnopqrstuvwxyz',...Object.keys(phone)])]
export function japanese(text,cfg){
 if(!analyzer){
  initSync({module:brotliDecompressSync(readFileSync(new URL('./japanese.wasm.br',import.meta.url)),{maxOutputLength:60130163})})
  analyzer=new WasmPhonemizer(JSON.stringify({...cfg,phoneme_type:'openjtalk',language_id_map:{ja:0},
    phoneme_id_map:Object.fromEntries(alphabet.map((p,i)=>[p,[i]]))}))
 }
 const data=analyzer.phonemize(text,'ja')
 try {
  const tokens=Array.from(data.phonemeIds,i=>alphabet[i]).filter(c=>c&&!'^$_'.includes(c))
  return tokens.map(c=>phone[c]??c).join('')+(/[?!？]$/u.test(text)?'?':'.')
 }finally{data.free()}
}
