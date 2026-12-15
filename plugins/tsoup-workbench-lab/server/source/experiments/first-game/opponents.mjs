import {randomInt} from 'node:crypto';
const fail=message=>Object.assign(Error(message),{status:400});
const normalized=s=>(s||'').normalize('NFKC').trim().toLocaleLowerCase();
export const voiceIdentity=(key,voices)=>key?(voices.find(v=>v.key===key)?.identity||key):null;
export function distinctOpponents(opponents,voices){
 if(opponents.length<2)return;
 for(let i=0;i<opponents.length;i++)for(const b of opponents.slice(i+1)){const a=opponents[i];
 if(a.persona?.id===b.persona?.id||normalized(a.name)===normalized(b.name))throw fail('Choose a different character and name for each opponent.');
 if(a.persona?.role===b.persona?.role||normalized(a.persona?.style)===normalized(b.persona?.style))throw fail('Choose a different speaking style for each opponent.');
 if(a.voice&&b.voice&&voiceIdentity(a.voice,voices)===voiceIdentity(b.voice,voices))throw fail('Choose a different voice for each opponent.');
 }
}
export function differentVoice(voices,other,preferred){
 const used=(Array.isArray(other)?other:[other]).filter(Boolean).map(key=>voiceIdentity(key,voices));
 const pool=voices.filter(v=>!used.includes(voiceIdentity(v.key,voices)));
 return pool.find(v=>v.key===preferred)?.key||pool.find(v=>v.installed)?.key||pool[0]?.key||null;
}
export function editOpponent(players,id,change,language){
 const index=players.opponents.findIndex(p=>p.id===id);if(index<0)throw fail('Unknown opponent.');
 const previous=players.opponents[index],others=players.opponents.filter(p=>p.id!==id);
 let person=previous.persona,voice=previous.voice;
 if(change.random){
  const roster=language.characters.filter(c=>others.every(other=>c.id!==other.persona?.id&&normalized(c.name)!==normalized(other.name)&&c.role!==other.persona?.role&&normalized(c.style)!==normalized(other.persona?.style)));
  if(!roster.length)throw fail('Choose a different character and name for each opponent.');
  person=roster[randomInt(roster.length)];
  const available=language.voices.filter(v=>others.every(other=>!other.voice||voiceIdentity(v.key,language.voices)!==voiceIdentity(other.voice,language.voices)));
  const installed=available.filter(v=>v.installed),pool=installed.length?installed:available;
  voice=pool.length?pool[randomInt(pool.length)].key:null;
 }else{
  if(change.character){
   person=language.characters.find(c=>c.id===change.character);if(!person)throw fail('Unknown character');
   // A character change suggests a suitable voice; a voice-only change never changes identity.
   const type=['leo','oscar'].includes(person.id)?'Male voice':'Female voice';
   if(language.voices.find(v=>v.key===voice)?.voiceType!==type){
    const pool=language.voices.filter(v=>v.voiceType===type&&others.every(o=>!o.voice||voiceIdentity(o.voice,language.voices)!==voiceIdentity(v.key,language.voices)));
    voice=(pool.find(v=>v.installed)||pool[0])?.key||voice;
   }
  }
  if(change.edit){const {name,style}=change.edit;if(typeof name!=='string'||!name.trim()||name.length>80||typeof style!=='string'||!style.trim()||style.length>400)throw fail('Invalid character');person={...person,name:name.trim(),style:style.trim()};}
  if(Object.hasOwn(change,'voice')){voice=change.voice||null;if(voice&&!language.voices.some(v=>v.key===voice))throw fail('Choose a voice for this language.');}
 }
 const next={...players,opponents:players.opponents.map((p,i)=>i===index?{...p,name:person.name,persona:person,voice}:p)};
 distinctOpponents(next.opponents,language.voices);return next;
}
