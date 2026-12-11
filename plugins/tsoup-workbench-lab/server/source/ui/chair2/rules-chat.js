import {t} from '/i18n/client.mjs';
const el=(tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e;};
export function rulesConversation({mount,mode,request}){
 if(!document.querySelector('link[data-rules-ui]')){const css=el('link');css.rel='stylesheet';css.href='/tsoup/rules-workflow.css';css.dataset.rulesUi='';document.head.append(css);}
 const popup=mode!=='preparation',box=el(popup?'dialog':'details');box.className='rules-conversation';box.id=popup?'rulesDialog':'preparationChat';
 const title=el(popup?'h2':'summary',t(popup?'Rulebook':'Talk about the rules')),body=el('div'),help=el('p',t('Answers use only the saved rules. This conversation does not change the rules or the match.'));
 help.className='hint';body.className='rules-chat-body';const selectLabel=el('label',t('Ask an opponent')),select=el('select');select.id='rulesOpponent';selectLabel.append(select);
 const messages=el('div');messages.className='rules-chat-messages';messages.setAttribute('aria-live','polite');const form=el('form'),input=el('textarea'),send=el('button',t('Ask')),status=el('p');input.id=popup?'rulesQuestion':'preparationQuestion';input.rows=3;input.maxLength=6000;input.setAttribute('aria-label',t('Your rules question'));send.type='submit';send.className='button primary';status.setAttribute('role','status');
 form.append(input,send);body.append(help,selectLabel,messages,form,status);box.append(title,body);
 let context,key='',busy=false,error='';const histories=new Map(),drafts=new Map(),usage=new Map();
 const button=popup?el('button','◇ '+t('Rulebook')):null;
 if(popup){button.id='askRules';button.type='button';button.className='button';mount.before(button);document.body.append(box);const close=el('button','×');close.type='button';close.className='rules-close';close.setAttribute('aria-label',t('Close'));close.onclick=()=>box.close();title.before(close);button.onclick=()=>{render();box.showModal();input.focus();};}else mount.after(box);
 function currentKey(){return context?.id+':'+(popup?select.value:'preparation');}
 function render(){
  const next=currentKey();if(next!==key){if(key)drafts.set(key,input.value);key=next;input.value=drafts.get(key)||'';error='';}
  const signature=JSON.stringify([key,histories.get(key)]);if(messages.dataset.signature!==signature){messages.dataset.signature=signature;messages.replaceChildren();for(const m of histories.get(key)||[]){const row=el('article'),name=el('strong',m.role==='user'?t('You'):popup?select.selectedOptions[0]?.textContent:t('Rules assistant')),text=el('p',m.text);row.append(name,text);messages.append(row);}}
  input.disabled=busy||!context?.enabled;send.disabled=busy||!context?.enabled||!context?.signedIn;select.disabled=busy;
  status.textContent=busy?t('Reading the saved rules…'):!context?.enabled?t('No analysed rules are available yet.'):!context?.signedIn?t('Sign in to ask about the saved rules.'):error||(usage.has(key)?usage.get(key).toLocaleString()+' tokens':'');
 }
 select.onchange=render;form.onsubmit=async e=>{e.preventDefault();if(busy||!input.value.trim())return;const target=key,question=input.value.trim(),history=histories.get(target)||[],data=popup?{matchId:context.id,actor:select.value}:{id:context.id};busy=true;render();
  try{error='';const result=await request({...data,question,history:history.slice(-12)});if(Number.isSafeInteger(result.usage?.total_tokens))usage.set(target,(usage.get(target)||0)+result.usage.total_tokens);histories.set(target,[...history,{role:'user',text:question},{role:'assistant',text:result.answer}].slice(-12));if(target===key){input.value='';drafts.delete(target);}busy=false;render();messages.lastElementChild?.scrollIntoView({block:'nearest'});}
  catch(e){busy=false;error=t(e.message);render();}
 };
 return {update(c){const previous=context;context=c;const opponents=c.opponents||[];selectLabel.hidden=!popup||opponents.length<2;const sig=JSON.stringify(opponents.map(p=>[p.id,p.name]));if(select.dataset.signature!==sig){const old=select.value;select.replaceChildren(...opponents.map(p=>new Option(p.name||p.id,p.id)));if(opponents.some(p=>p.id===old))select.value=old;select.dataset.signature=sig;}if(button)button.hidden=!c.enabled;box.hidden=!popup&&!c.enabled;if(previous?.id!==c.id&&popup&&box.open)box.close();render();}};
}
