import {readFileSync} from 'node:fs';
const dictionaries=new Map();
// Translate application-owned messages only. AI replies and user material are not keys.
export function serverText(text,locale='en-US'){
 const code=String(locale).split('-')[0];if(!/^[a-z]{2,3}$/.test(code))return text;
 if(!dictionaries.has(code)){
  try{dictionaries.set(code,JSON.parse(readFileSync(new URL('./i18n/'+code+'.json',import.meta.url),'utf8')));}catch{dictionaries.set(code,{});}
 }
 return dictionaries.get(code)[text]||text;
}
