import {readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {createAccount} from './auth.mjs';
import {ContinuousResponses} from '../siwc-latency/continuous-core.mjs';
import {claudeAccount} from '../../src/ai-providers/claude-account.mjs';
import {claudeConnection} from '../../src/ai-providers/claude-connection.mjs';
import {chatgptModels,claudeModels,defaultSelection,selection,modelLabel} from '../../src/ai-providers/catalog.mjs';

export async function createProviders(directory,{openai,claude,openaiFactory=(token,options)=>new ContinuousResponses({token,...options}),claudeFactory=claudeConnection}={}){
  openai||=await createAccount(directory);claude||=await claudeAccount();
  const file=join(directory,'ai-provider.json');let selected={...defaultSelection};
  try{selected=selection(JSON.parse(await readFile(file,'utf8')));}catch(e){if(e.code!=='ENOENT'&&!(e instanceof SyntaxError)&&!e.message.startsWith('Choose'))throw e;}
  const accounts={chatgpt:openai,claude};
  const current=s=>({...(s||selected)});
  const status=s=>{const c=current(s);return {...accounts[c.provider].status(c.model),aiProvider:c.provider,aiModel:c.model,aiModelLabel:modelLabel(c.model),providerLabel:c.provider==='chatgpt'?'ChatGPT':'Claude'};};
  const scoped=s=>({status:()=>status(s),model:()=>current(s).model,selection:()=>current(s),token:async()=>{const c=current(s);if(c.provider==='claude'&&claudeModels.find(m=>m.id===c.model)?.disabled)throw Error('Sonnet is disabled. Choose Opus or Fable in the opponent settings.');if(c.provider==='chatgpt'&&openai.status().availableModels?.length&&!openai.status().availableModels.some(m=>m.id===c.model))throw Error('This model is unavailable for your account.');return c.provider==='chatgpt'?openai.token():{provider:'claude',model:c.model,...await claude.ready()};}});
  const api={...scoped(),
    status:()=>({...status(),providers:[{id:'chatgpt',label:'ChatGPT',signedIn:openai.status().signedIn,accountProgress:openai.status().accountProgress,models:openai.status().signedIn&&openai.status().availableModels?.length?openai.status().availableModels:chatgptModels},{id:'claude',label:'Claude',...claude.status(),models:claudeModels}],selectedAI:current()}),
    forHelp:()=>scoped({provider:selected.provider,model:selected.provider==='claude'?'claude-opus-5-5':'gpt-6-astra'}),
    forSelection:s=>({...scoped(selection(s)),status:()=>({...api.status(),...status(selection(s))})}),
    async select(value){const next=selection(value);await writeFile(file+'.tmp',JSON.stringify(next));await rename(file+'.tmp',file);selected=next;return api.status();},
    async begin(origin){if(selected.provider==='chatgpt')return openai.begin(origin);await claude.begin();return null;},
    async beginFor(provider,origin){
      if(!Object.hasOwn(accounts,provider))throw Error('Choose an available AI provider.');
      if(provider==='chatgpt')return openai.begin(origin);
      await claude.begin();return null;
    },
    callback:params=>openai.callback(params),
    signOut:(provider=selected.provider)=>{if(!Object.hasOwn(accounts,provider))throw Error('Choose an available AI provider.');return accounts[provider].signOut();},
    installClaude:()=>claude.install(),refreshClaude:()=>claude.refresh(),cancelClaude:()=>claude.cancel(),
    close:()=>claude.close(),
    connection(token,options){return typeof token==='object'&&token?.provider==='claude'?claudeFactory(token,{...options,onAuthFailure:()=>claude.invalidate?.()}):openaiFactory(token,options);}
  };
  return api;
}
