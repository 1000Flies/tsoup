import {usageLines as lines} from './help-content.js';
import {t,currentLocale} from '/i18n/client.mjs';

// Shared guidance, not a quota estimate or an automatic change of model/effort.
export function aiUsageHelp(parent,id){
  const box=document.createElement('section');box.className='ai-usage-help';box.id=id;
  const title=document.createElement('strong'),intro=document.createElement('p'),details=document.createElement('details'),summary=document.createElement('summary'),list=document.createElement('ul');
  details.append(summary,list);box.append(title,intro,details);parent.append(box);
  let stamp='';return {update(){
    if(stamp===currentLocale())return;stamp=currentLocale();
    title.textContent=t('Model and subscription usage');
    intro.textContent=t('Model choice and higher thinking levels can use your subscription allowance faster.');
    summary.textContent=t('How to choose');
    list.replaceChildren(...lines.map(text=>{const li=document.createElement('li');li.textContent=t(text);return li;}));
  }};
}
