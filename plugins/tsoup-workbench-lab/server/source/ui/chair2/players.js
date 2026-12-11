import {t,voiceLabel} from '/i18n/client.mjs';
const $=id=>document.getElementById(id);
export function tablePlayers({save,edit,post,refresh}){
 let state,busy=false,audio,source,previewing='';const pendingRandom=new Map();
 const block=document.createElement('section');block.id='tablePlayers';
 block.innerHTML='<label class="field">AI opponents<select id="aiCount"><option value="1">1</option><option value="2">2</option><option value="3">3</option></select></label><p class="hint" id="playerCountHint"></p><p id="playerSaveStatus" role="status"></p>';
 $('gameChoiceHint').after(block);
 const friendly=document.createElement('label');friendly.id='friendlyMatchOption';
 const friendlyCheck=document.createElement('input'),friendlyTitle=document.createElement('strong'),friendlyHelp=document.createElement('small');friendlyCheck.type='checkbox';friendlyCheck.id='friendlyMatch';friendlyHelp.id='friendlyMatchHelp';friendlyCheck.setAttribute('aria-describedby',friendlyHelp.id);friendly.append(friendlyCheck,friendlyTitle,friendlyHelp);block.append(friendly);
 let friendlyPending=null;
 friendlyCheck.onchange=async()=>{if(busy||!state)return;friendlyPending=friendlyCheck.checked;busy=true;friendlyCheck.disabled=true;try{await save({...state.players,allowTakebacks:friendlyPending});$('playerSaveStatus').textContent='';}catch(e){$('playerSaveStatus').textContent=t(e.message);}finally{friendlyPending=null;busy=false;await refresh();}};
 const nameLabel=document.createElement('label');nameLabel.className='field';const nameTitle=document.createElement('span'),humanName=document.createElement('input');humanName.id='humanName';humanName.maxLength=80;humanName.required=true;humanName.autocomplete='off';nameLabel.append(nameTitle,humanName);$('gameChoiceLabel').before(nameLabel);
 let nameTimer;
 humanName.oninput=()=>{humanName.dataset.dirty='1';$('chooseGameNext').disabled=true;clearTimeout(nameTimer);nameTimer=setTimeout(saveHumanName,450);};
 humanName.onchange=()=>void saveHumanName();
 async function saveHumanName(){
  clearTimeout(nameTimer);if(!state||!humanName.dataset.dirty)return;
  if(busy){nameTimer=setTimeout(saveHumanName,250);return;}
  const matchId=state.matchId,name=humanName.value.trim();busy=true;$('chooseGameNext').disabled=true;
  try{await post('/pc/match/players',{matchId,players:{...state.players,humanName:name}});if(state.matchId===matchId&&humanName.value.trim()===name)humanName.dataset.dirty='';$('playerSaveStatus').textContent='';}
  catch(e){if(state.matchId===matchId)$('playerSaveStatus').textContent=t(e.message);}
  finally{busy=false;await refresh();if(state.matchId===matchId&&humanName.value.trim()!==name)nameTimer=setTimeout(saveHumanName,450);}
 }
 const panel=document.querySelector('[data-view=opponent]'),first=panel.querySelector('.split>div'),aside=panel.querySelector('.aside-note');
 first.classList.add('opponent-card');first.id='firstOpponent';
 const heading=document.createElement('h2');heading.id='firstOpponentLabel';heading.textContent='AI 1';first.prepend(heading);
 const prefixes=['first','second','third'],cards=[first];
 for(const prefix of prefixes.slice(1)){
  const card=document.createElement('section');card.id=prefix+'Opponent';card.className='opponent-card';card.hidden=true;
  const ids={character:prefix+'Character',shuffleCharacter:prefix+'Shuffle',roleDescription:prefix+'Style',characterName:prefix+'Name',characterStyle:prefix+'CharacterStyle',saveCharacter:prefix+'Save'};
  for(const child of [...first.children]){
   if(child.id==='thinkingDetails')continue;
   const copy=child.cloneNode(true);
   for(const el of [copy,...copy.querySelectorAll('[id]')])if(el.id)el.id=el.id==='firstOpponentLabel'?prefix+'OpponentLabel':ids[el.id]||el.id+prefix;
   card.append(copy);
  }
  cards.at(-1).after(card);cards.push(card);
 }
 const shared=document.createElement('div');shared.className='opponent-shared';panel.append(shared);$('defaultThinking').append($('thinkingDetails'));$('thinkingDetails').open=true;
 for(const e of [...aside.children]){if(e.classList.contains('context-help')||e.id==='startHint')shared.append(e);else e.hidden=true;}
 aside.hidden=true;
 for(const [i,card]of cards.entries()){
  const prefix=prefixes[i],box=document.createElement('section');box.className='opponent-voice';
  box.innerHTML=`<label class="field"><span data-voice-label></span><select id="${prefix}Voice"></select></label><p id="${prefix}VoiceStatus" role="status"></p><div class="actions"><button class="button" type="button" id="${prefix}DownloadVoice"></button><button class="button" type="button" id="${prefix}TestVoice"></button></div><progress id="${prefix}VoiceProgress" max="100" hidden></progress><p id="${prefix}Feedback" role="status"></p>`;
  card.querySelector(i?'#'+prefix+'Style':'#roleDescription').after(box);
  box.after($(i?prefix+'Shuffle':'shuffleCharacter'));
  $(prefix+'Voice').onchange=()=>change('ai-'+(i+1),{voice:$(prefix+'Voice').value||null});
  $(prefix+'DownloadVoice').onclick=()=>install(prefix);
  $(prefix+'TestVoice').onclick=()=>preview(prefix);
  const thinking=document.createElement('section');thinking.className='opponent-models';
  for(const [key,label]of [['Model','AI model'],['Strategic','Thinking level']]){
   const field=document.createElement('label');field.className='field';const title=document.createElement('span');title.dataset.thinkingLabel=label;
   const select=document.createElement('select');select.id=prefix+key;field.append(title,select);thinking.append(field);
   select.onchange=()=>{
    const model=$(prefix+'Model').value,levels=state.providers?.find(p=>p.id===(state.aiProvider||'chatgpt'))?.models?.find(m=>m.id===model)?.levels||state.levels;
    const supported=(v,fallback)=>levels.includes(v)?v:levels.includes(fallback)?fallback:levels[0];
    return change('ai-'+(i+1),{ai:{provider:state.aiProvider||'chatgpt',model},efforts:{strategic:supported($(prefix+'Strategic').value,'medium'),simple:supported($(prefix+'Strategic').value,'medium')}});
   };
  }
  const randomLabel=document.createElement('label'),randomCheck=document.createElement('input'),randomTitle=document.createElement('span'),pool=document.createElement('div'),hint=document.createElement('p');
  randomCheck.type='checkbox';randomCheck.id=prefix+'RandomDifficulty';pool.id=prefix+'DifficultyPool';pool.className='difficulty-pool';randomLabel.className='random-difficulty';randomLabel.append(randomCheck,randomTitle);hint.className='hint';hint.dataset.randomHint='';randomTitle.dataset.randomTitle='';thinking.append(randomLabel,pool,hint);
  randomCheck.onchange=()=>{
    const models=state.providers?.find(p=>p.id===(state.aiProvider||'chatgpt'))?.models||[];
    const eligible=models.filter(m=>!m.disabled).flatMap(m=>(m.levels||state.levels||[]).map(effort=>({model:m.id,effort})));
    return change('ai-'+(i+1),{randomDifficulty:randomCheck.checked?eligible:null});
  };
  pool.onchange=()=>{const selected=[...pool.querySelectorAll('input:checked')].map(e=>({model:e.dataset.model,effort:e.dataset.effort}));if(!selected.length){pool.dataset.options='';update(state);return;}void change('ai-'+(i+1),{randomDifficulty:selected});};
  card.append(thinking);
 }
 function options(id,values,value){const el=$(id),sig=JSON.stringify(values);if(el.dataset.options!==sig){el.replaceChildren(...values.map(([v,label])=>new Option(label,v)));el.dataset.options=sig;}if(el.value!==(value||''))el.value=value||'';}
 const identity=(key,l)=>key?(l.voices.find(v=>v.key===key)?.identity||key):null;
 function update(s,locked=false){
  state=s;const l=s.language,p=s.players,two=p?.count>1;
  friendlyTitle.textContent=t('Friendly match — allow takebacks');friendlyHelp.textContent=t('We ask the AI to accept corrections and takebacks, but cannot guarantee that it will follow this instruction correctly. Uncheck for competitive play.');
  friendlyCheck.checked=friendlyPending??(p?.allowTakebacks===true);friendlyCheck.disabled=locked||busy||s.busy||!['setup','preparing'].includes(s.phase)||s.revision>0;
  nameTitle.textContent=t('What will you be called in this match?');humanName.placeholder=t('What will you be called in this match?');
  if(humanName.dataset.match!==s.matchId){clearTimeout(nameTimer);humanName.dataset.match=s.matchId;humanName.dataset.dirty='';humanName.value=p?.humanName||'';}
  if(!humanName.dataset.dirty&&document.activeElement!==humanName)humanName.value=p?.humanName||'';humanName.disabled=locked||s.busy;
  if(humanName.dataset.dirty||!p?.humanName?.trim())$('chooseGameNext').disabled=true;
  $('aiCount').value=String(p?.count||1);$('aiCount').disabled=locked||busy||s.busy||!['setup','preparing'].includes(s.phase)||s.revision>0;
  $('playerCountHint').textContent=two?t('AI opponents')+': '+p.count+'. '+t('Declare the turn order with the initial table setup from the controller.'):t('Two players: you and one AI opponent.');
  panel.dataset.players=String(p?.count||1);heading.hidden=!two;cards.forEach((c,i)=>c.hidden=i>=(p?.count||1));
  const disabled=locked||busy||s.busy||!!l.installing;
  for(const [i,prefix]of prefixes.entries()){
   const id='ai-'+(i+1),person=id==='ai-1'&&!two?l.characters.find(c=>c.id===l.character):p?.opponents.find(p=>p.id===id)?.persona||l.characters[i];
   $(prefix+'OpponentLabel').textContent='AI '+(i+1)+' · '+person.name;
   const others=two?p.opponents.filter(p=>p.id!==id):[],select=i?prefix+'Character':'character';
   options(select,l.characters.map(c=>[c.id,c.name+' · '+t(c.role)]),person.id);
   for(const option of $(select).options)option.disabled=others.some(other=>option.value===other.persona?.id||l.characters.find(c=>c.id===option.value)?.role===other.persona?.role);
   $(i?prefix+'Style':'roleDescription').textContent=t(person.style);
   const name=$(i?prefix+'Name':'characterName'),style=$(i?prefix+'CharacterStyle':'characterStyle'),stamp=JSON.stringify([person.id,person.name,person.style,document.documentElement.lang]);
   if(name.dataset.person!==stamp){name.dataset.person=stamp;name.value=person.name;style.value=t(person.style);}
   for(const el of cards[i].querySelectorAll('input,textarea,select,button'))el.disabled=disabled;
   const opponent=p?.opponents.find(p=>p.id===id),provider=s.providers?.find(v=>v.id===(s.aiProvider||'chatgpt'));
   const models=provider?.models||[{id:s.aiModel||'gpt-6-astra',label:s.aiModelLabel||'GPT Astra'}];
   options(prefix+'Model',models.map(m=>[m.id,m.label]),(opponent?.customThinking||!['preparing','lobby','finished'].includes(s.phase)?opponent?.ai?.model:s.thinkingAI?.model||s.selectedAI?.model)||s.aiModel||models[0].id);
   const efforts=opponent?.customThinking?opponent.efforts:(['preparing','lobby','finished'].includes(s.phase)?s.preferredEfforts||s.defaults:s.efforts||s.defaults);
   for(const option of $(prefix+'Model').options){const m=models.find(m=>m.id===option.value);option.disabled=!!m?.disabled;option.textContent=t(m?.label||option.textContent);}
   let modelWarning=$(prefix+'ModelWarning');if(!modelWarning){modelWarning=document.createElement('p');modelWarning.id=prefix+'ModelWarning';modelWarning.className='capture-error';modelWarning.setAttribute('role','alert');$(prefix+'Model').after(modelWarning);}
   modelWarning.hidden=!models.find(m=>m.id===$(prefix+'Model').value)?.disabled;modelWarning.textContent=t('Sonnet is disabled. Choose Opus or Fable in the opponent settings.');
   const modelLevels=models.find(m=>m.id===$(prefix+'Model').value)?.levels||s.levels;
   for(const key of ['Strategic'])options(prefix+key,modelLevels.map(v=>[v,t(v[0].toUpperCase()+v.slice(1))]),efforts?.[key.toLowerCase()]);
   cards[i].querySelectorAll('[data-thinking-label]').forEach(el=>el.textContent=t(el.dataset.thinkingLabel));
   const randomPool=pendingRandom.has(id)?pendingRandom.get(id):opponent?.randomDifficulty,randomLocked=disabled||s.revision>0||!['setup','preparing'].includes(s.phase);
   $(prefix+'RandomDifficulty').checked=!!randomPool?.length;$(prefix+'RandomDifficulty').disabled=randomLocked;
   cards[i].querySelector('[data-random-title]').textContent=t('Random opponent difficulty');cards[i].querySelector('[data-random-hint]').textContent=t('Choose the possible models and levels. One combination is drawn for this opponent when the match opens and stays the same throughout.');
   cards[i].querySelector('[data-random-hint]').hidden=!randomPool?.length;
   const pool=$(prefix+'DifficultyPool'),ps=JSON.stringify([models,randomPool,randomLocked,document.documentElement.lang]);pool.hidden=!randomPool?.length;
   if(pool.dataset.options!==ps){pool.dataset.options=ps;pool.replaceChildren();for(const m of models.filter(m=>!m.disabled))for(const effort of m.levels||s.levels||[]){const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.dataset.model=m.id;check.dataset.effort=effort;check.checked=!!randomPool?.some(v=>v.model===m.id&&v.effort===effort);check.disabled=randomLocked;label.append(check,document.createTextNode(t(m.label)+' · '+t(effort[0].toUpperCase()+effort.slice(1))));pool.append(label);}}
   $(prefix+'Model').disabled=disabled||models.length<2||!!randomPool?.length;$(prefix+'Strategic').disabled=disabled||!!randomPool?.length;
   const key=!i&&!two?l.key:p?.opponents.find(p=>p.id===id)?.voice??null;
   options(prefix+'Voice',[...(two?[['',t('Text only')]]:[]),...l.voices.map(v=>[v.key,voiceLabel(v)+(v.installed?'':' · '+t('Download required'))])],key);
   for(const option of $(prefix+'Voice').options)option.disabled=!!option.value&&others.some(other=>other.voice&&identity(option.value,l)===identity(other.voice,l));
   cards[i].querySelector('[data-voice-label]').textContent=t('Voice');
   const chosen=l.voices.find(v=>v.key===key),installing=!!key&&l.installing===key,feedback=$(prefix+'Feedback'),status=$(prefix+'VoiceStatus');
   status.textContent=t(!key?'Text only':installing?(l.installStage==='files'?'Downloading voice files…':l.installStage==='activation'?'Starting the voice…':'Preparing the download and speech software…'):chosen?.installed?'Voice installed':'Download required');
   status.dataset.connection=chosen?.installed?'connected':'disconnected';
   const download=$(prefix+'DownloadVoice'),test=$(prefix+'TestVoice'),bar=$(prefix+'VoiceProgress');
   download.textContent=t('Download voice');download.hidden=!key||chosen?.installed;download.disabled=disabled;
   test.textContent=t(previewing===prefix?'Playing…':'Test voice');test.disabled=disabled||!chosen?.installed||!!previewing;
   bar.hidden=!installing;if(installing&&l.transfer!=null)bar.value=l.transfer;else bar.removeAttribute('value');
   if(l.installResult?.key===key&&l.installResult.state==='error')feedback.textContent=t(l.installResult.message);
  }
 }
 async function change(actor,changes){
  if(busy||!state)return;busy=true;if(Object.hasOwn(changes,'randomDifficulty'))pendingRandom.set(actor,changes.randomDifficulty);const prefix=prefixes[Number(actor.slice(3))-1];$(prefix+'Feedback').textContent=t('Saving…');update(state);
  try{await edit({matchId:state.matchId,actor,...changes});$(prefix+'Feedback').textContent=t('Changes saved');}catch(e){$(prefix+'Feedback').textContent=t(e.message);}finally{busy=false;try{await refresh();}finally{pendingRandom.delete(actor);update(state);}}
 }
 $('aiCount').onchange=async()=>{if(busy)return;const count=Number($('aiCount').value);busy=true;try{await save({allowTakebacks:state.players?.allowTakebacks===true,humanName:state.players?.humanName||humanName.value.trim(),count,orderPending:true,opponents:state.players?.opponents||[]});$('playerSaveStatus').textContent='';}catch(e){$('playerSaveStatus').textContent=t(e.message);}finally{busy=false;await refresh();}};
 for(const [i,prefix]of prefixes.entries())if(i){
  $(prefix+'Character').onchange=()=>change('ai-'+(i+1),{character:$(prefix+'Character').value});
  $(prefix+'Shuffle').onclick=()=>change('ai-'+(i+1),{random:true});
  $(prefix+'Save').onclick=()=>change('ai-'+(i+1),{edit:{name:$(prefix+'Name').value,style:$(prefix+'CharacterStyle').value}});
 }
 async function install(prefix){
  const key=$(prefix+'Voice').value;if(!key||busy)return;$(prefix+'Feedback').textContent=t('Preparing the download and speech software…');$(prefix+'DownloadVoice').disabled=true;$(prefix+'VoiceProgress').hidden=false;
  try{const pending=post('/pc/voice/install',{key});setTimeout(()=>void refresh(),100);await pending;$(prefix+'Feedback').textContent=t('Installed and ready to play.');}catch(e){$(prefix+'Feedback').textContent=t(e.message);}finally{await refresh();}
 }
 async function preview(prefix){
  const key=$(prefix+'Voice').value;if(previewing||!key)return;previewing=prefix;$(prefix+'Feedback').textContent=t('Preparing voice…');update(state);
  try{audio ||=new AudioContext();await audio.resume();source?.stop();const r=await fetch('/pc/voice/preview',{method:'POST',headers:{'content-type':'application/json','x-game-desktop':'1'},body:JSON.stringify({key,text:t('Move my pawn and take two points. Then it is your turn.')})});if(!r.ok)throw Error('Voice unavailable');const data=await audio.decodeAudioData(await r.arrayBuffer());source=audio.createBufferSource();source.buffer=data;source.connect(audio.destination);await new Promise(resolve=>{source.onended=resolve;source.start();});$(prefix+'Feedback').textContent='';}catch(e){$(prefix+'Feedback').textContent=t(e.message);}finally{previewing='';update(state);}
 }
 return {update,change,get busy(){return busy;}};
}

