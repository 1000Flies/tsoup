// Speaker numbers are the publisher's stable IDs, not positions in a sorted menu.
const shortlists={
  'en-US': ['ljspeech-high','joe-medium','kristin-medium','mike-medium','sam-medium','john-medium',
    'amy-medium','norman-medium','bryce-medium','arctic-medium@2','arctic-medium@4','arctic-medium@7'],
  'en-GB': ['cori-high','alan-medium','alba-medium','jenny_dioco-medium','northern_english_male-medium',
    'southern_english_female-low','semaine-medium@0','semaine-medium@1','semaine-medium@2','semaine-medium@3'],
  'de-DE': ['thorsten-high','kerstin-medium','pavoque-low','ramona-low','karlsson-low','eva_k-x_low',
    'thorsten_emotional-medium@0','thorsten_emotional-medium@6','mls-medium@0','mls-medium@1'],
  'fr-FR': ['siwis-medium','tom-medium','gilles-low','upmc-medium@0','upmc-medium@1','mls-medium@0','mls-medium@1','mls-medium@2'],
  'nl-NL': ['pim-medium','ronnie-medium','alex-medium','mls-medium@3','mls-medium@6','mls-medium@0','mls-medium@4'],
  'vi-VN': ['vais1000-medium','25hours_single-low','vivos-x_low@0','vivos-x_low@10','vivos-x_low@20','vivos-x_low@30','vivos-x_low@40','vivos-x_low@50'],
  'ne-NP': ['chitwan-medium',...['0','2','4','6','8','10','12','14'].map(i=>'google-medium@'+i)],
  'bn-BD': ['0','2','4','6','8','10','12','15'].map(i=>'google-medium@'+i)
};
const usNames=['LJ Speech','Joe','Kristin','Mike','Sam','John','Amy','Norman','Bryce','Arctic SLT','Arctic CLB','Arctic BDL'];
export function voiceShortlists(variants){
  const byKey=new Map(variants.map(v=>[v.key,v])),groups=new Map();
  for(const v of variants){if(!groups.has(v.code))groups.set(v.code,[]);groups.get(v.code).push(v);}
  for(const [locale,keys] of Object.entries(shortlists)){
    const chosen=keys.map((suffix,i)=>{
      const key=locale.replace('-','_')+'-'+suffix,v=byKey.get(key);
      if(!v)throw Error('Missing shortlisted voice: '+key);
      return locale==='en-US'?{...v,name:usNames[i]}:v;
    });
    groups.set(locale,chosen);
  }
  return groups;
}
