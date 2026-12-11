export function preparationModel(saved,usage=[]){
 if(saved?.preparedWith)return saved.preparedWith;
 const rows=usage.filter(r=>!r.status&&r.model&&r.effort&&['Game guide','Rule update','Player answers'].includes(r.stage));
 if(!rows.length)return null;
 const entry=r=>({model:r.model,effort:r.effort,at:r.at,kind:r.stage==='Game guide'?'prepare':'update'});
 return {created:rows.find(r=>r.stage==='Game guide')?entry(rows.find(r=>r.stage==='Game guide')):null,updated:entry(rows.at(-1)),history:rows.map(entry).slice(-200)};
}
export function recordPreparation(next,previous,usage,job,kind){
 if(Number.isFinite(job.elapsedBeforeMs))next.preparationTime={activeMs:job.elapsedBeforeMs+Math.max(0,Date.now()-job.startedAt),approximate:!!job.timeApproximate};
 const prior=previous?preparationModel(previous,usage.filter(r=>Date.parse(r.at)<job.startedAt)):null,entry={model:job.model,effort:job.effort,at:new Date().toISOString(),kind};
 if(!entry.model||!entry.effort)return next;
 next.preparedWith={created:prior?.created||(kind==='prepare'?entry:null),updated:entry,history:[...(prior?.history||[]),entry].slice(-200)};return next;
}
