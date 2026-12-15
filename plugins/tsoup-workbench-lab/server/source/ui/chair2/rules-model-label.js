import {t,currentLocale} from '/i18n/client.mjs';
export function rulesModelLabel(game){
 if(!game)return '';
 const p=game.preparedWith;
 const label=entry=>[entry.model.replace('gpt-6-astra','GPT Astra').replace('gpt-6-sol','GPT Sol'),({xhigh:'Extra High',high:'High',medium:'Medium',low:'Low',max:'Max',ultra:'Ultra'}[entry.effort]||entry.effort)].filter(Boolean).join(' · ');
 if(p?.created||p?.updated)return [p.created?t('Created with')+' '+label(p.created):'',p.updated&&(!p.created||p.updated.kind!=='prepare')?t('Updated with')+' '+label(p.updated):''].filter(Boolean).join(' — ');
 return game.ready||game.review?(currentLocale().startsWith('el')?'Μοντέλο δημιουργίας: δεν έχει καταγραφεί':t('Rules model: not recorded')):'';
}
