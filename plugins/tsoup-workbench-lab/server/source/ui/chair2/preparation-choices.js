import {t} from '/i18n/client.mjs';
export function preparationChoices(){
 const box=document.createElement('div');box.id='preparationChoices';box.className='preparation-choices';box.innerHTML='<label class="field"><span data-label></span><select id="preparationModelChoice"></select></label><label class="field"><span data-effort></span><select id="preparationEffortChoice"></select></label><p class="hint" data-help></p>';
 document.getElementById('preparationHint').before(box);
 const model=box.querySelector('#preparationModelChoice'),effort=box.querySelector('#preparationEffortChoice');let provider='',signature='';
 const load=()=>{try{return JSON.parse(localStorage.getItem('tsoup-preparation-'+provider)||'{}');}catch{return {};}};
 const save=()=>{try{localStorage.setItem('tsoup-preparation-'+provider,JSON.stringify(value()));}catch{}};
 let catalogue=[],fallbackLevels=[];
 function thinking(prior=effort.value){const levels=catalogue.find(m=>m.id===model.value)?.levels||fallbackLevels;effort.replaceChildren(...levels.map(l=>new Option(t(({low:'Low',medium:'Medium',high:'High',xhigh:'Extra High',ultra:'Ultra',max:'Max'})[l]||l),l)));effort.value=levels.includes(prior)?prior:levels.includes('high')?'high':levels.at(-1)||'';}
 const value=()=>({model:model.value,effort:effort.value});model.onchange=()=>{thinking();save();};effort.onchange=save;
 function update(s,g){provider=s.aiProvider||'chatgpt';const p=s.providers?.find(p=>p.id===provider),models=p?.models||[{id:s.aiModel||'gpt-6-astra',label:s.aiModelLabel||'GPT Astra'}],levels=s.levels||[];const key=JSON.stringify([provider,models,levels]);
 catalogue=models;fallbackLevels=levels;
 if(key!==signature){const prior=load();model.replaceChildren(...models.map(m=>Object.assign(new Option(t(m.label),m.id),{disabled:!!m.disabled})));model.value=models.some(m=>m.id===prior.model)?prior.model:models.some(m=>m.id===s.aiModel)?s.aiModel:models[0].id;thinking(prior.effort);signature=key;}
 box.hidden=g.id==='santiago';model.disabled=effort.disabled=!!g.progress||!s.signedIn;box.querySelector('[data-label]').textContent=t('Preparation model')+' · '+(p?.label||'ChatGPT');box.querySelector('[data-effort]').textContent=t('Thinking level');box.querySelector('[data-help]').textContent=t('Applies only to rule preparation and updates. Match settings stay separate.');
 }
 return {update,value};
}
