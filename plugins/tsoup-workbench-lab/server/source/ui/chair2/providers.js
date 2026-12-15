import {matchAccountHint} from '/tsoup/match-account-hint.js';
import {t} from '/i18n/client.mjs';
import {aiUsageHelp} from '/tsoup/ai-usage-help.js';

export function providerChoices({post,refresh,authorize}){
  const host=document.createElement('div');host.className='provider-choices';host.id='providerChoices';
  const rows=new Map();
  for(const id of ['chatgpt','claude']){
    const row=document.createElement('section');row.className='provider-connection';row.dataset.connectionProvider=id;
    row.innerHTML=`<button type="button" class="button" data-provider="${id}"></button><span class="provider-status" role="status"></span><button type="button" class="text-button" data-signout="${id}" hidden></button>`;
    rows.set(id,row);host.append(row);
  }
  const cancel=document.createElement('button');cancel.type='button';cancel.className='text-button';cancel.dataset.cancel='';cancel.hidden=true;
  const error=document.createElement('p');error.className='hint';error.setAttribute('role','status');error.dataset.error='';
  const lockedHint=document.createElement('p');lockedHint.className='hint';lockedHint.dataset.lockedHint='';
  host.append(cancel,lockedHint,error);document.getElementById('account').after(host);

  // Model and effort are opponent settings, never an extra sign-in step.
  const settings=document.querySelector('#thinkingDetails .details-body');
  const modelBox=document.createElement('div');modelBox.id='aiModelSettings';
  modelBox.innerHTML='<label class="field"><span data-model-label></span><select id="aiModel"></select></label><p class="hint" data-model-help></p><p class="hint" data-model-error role="status"></p>';
  settings.prepend(modelBox);const model=modelBox.querySelector('select');
  const usage=aiUsageHelp(settings,'thinkingUsageHelp');
  const connectionHint=document.createElement('div');connectionHint.id='thinkingConnectionHint';connectionHint.innerHTML='<p role="status"></p><div class="actions"><button type="button" class="button primary" data-route="account"></button></div>';document.getElementById('defaultThinking').prepend(connectionHint);
  let state,busy=false,pending='';
  const providers=s=>s.providers||[{id:'chatgpt',label:'ChatGPT',...s,models:[{id:'gpt-6-astra',label:'GPT Astra'}]}];
  async function act(id,fn){
    if(busy)return;busy=true;pending=id;error.textContent='';modelBox.querySelector('[data-model-error]').textContent='';if(state)update(state);
    try{await fn();}catch(e){error.textContent=t(e.message);modelBox.querySelector('[data-model-error]').textContent=t(e.message);}
    finally{busy=false;pending='';try{await refresh();}catch{}if(state)update(state);}
  }
  for(const [id,row]of rows){
    row.querySelector('[data-provider]').onclick=()=>act(id,async()=>{const result=await post('/pc/signin',{provider:id});if(result.url)authorize(result.url);});
    row.querySelector('[data-signout]').onclick=()=>act(id,()=>post('/pc/signout',{provider:id}));
  }
  cancel.onclick=()=>act('claude',()=>post('/pc/claude/cancel'));
  model.onchange=()=>{const choice={provider:state.aiProvider||'chatgpt',model:model.value};return act('model',()=>post('/pc/provider',{...choice,defaultsOnly:true}));};
  function update(s){
    state=s;usage.update();
    document.getElementById('thinkingDetails').hidden=!s.signedIn;connectionHint.hidden=!!s.signedIn;connectionHint.querySelector('p').textContent=t(matchAccountHint(s)||'Not connected');connectionHint.querySelector('button').textContent=t('Connect AI account');const list=providers(s),active=s.aiProvider||'chatgpt';
    const matchLocked=!s.sessionClosed&&s.revision>0&&!['lobby','preparing','finished'].includes(s.phase);
    const working=busy||s.busy||s.games?.some(g=>g.progress)||s.accountConnecting||!!s.accountProgress||list.some(p=>p.accountProgress)||s.accountSigningOut;
    lockedHint.hidden=!matchLocked;lockedHint.textContent=t(matchAccountHint(s)||'You can sign in to another provider without changing this match. To play with that provider, create a new match.');
    for(const [id,row]of rows){
      const p=list.find(p=>p.id===id);row.hidden=!p;if(!p)continue;
      const connecting=p.accountProgress||pending===id,status=row.querySelector('.provider-status'),button=row.querySelector('[data-provider]'),out=row.querySelector('[data-signout]');
      status.textContent=t(p.accountError|| (connecting?'Connecting…':p.signedIn?'Connected':'Not connected'));status.dataset.connection=connecting?'working':p.signedIn?'connected':'disconnected';
      button.textContent=p.signedIn&&(id===active||matchLocked)?p.label+' · '+t('Connected'):t(p.signedIn?'Use '+p.label:'Sign in with '+p.label);
      button.disabled=!!working||(p.signedIn&&(id===active||matchLocked));
      out.hidden=!p.signedIn;out.textContent=t('Sign out');out.disabled=!!working;
    }
    const claude=list.find(p=>p.id==='claude');cancel.hidden=!claude?.canCancelSignIn;cancel.disabled=busy;cancel.textContent=t('Cancel sign-in');
    const current=list.find(p=>p.id===active),models=current?.models||[{id:s.aiModel||'gpt-6-astra',label:s.aiModelLabel||'GPT Astra'}];
    const signature=JSON.stringify(models);if(model.dataset.signature!==signature){model.replaceChildren(...models.map(m=>Object.assign(new Option(t(m.label),m.id),{disabled:!!m.disabled})));model.dataset.signature=signature;}
    model.value=s.thinkingAI?.model||s.selectedAI?.model||s.aiModel||models[0].id;model.disabled=!!working||models.length<2;
    modelBox.querySelector('[data-model-label]').textContent=t('AI model')+' · '+(current?.label||'ChatGPT');
    modelBox.querySelector('[data-model-help]').textContent=t('Defaults for new matches. Each opponent can use different settings in the match.');
    const notice=s.accountError||s.accountProgress||s.accountNotice||'';
    const accountMessage=document.getElementById('account');accountMessage.hidden=!notice;accountMessage.textContent=t(notice);
  }
  return {update};
}
