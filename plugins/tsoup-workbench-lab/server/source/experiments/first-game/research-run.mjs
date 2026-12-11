import {createHash} from 'node:crypto';
import {researchProtocol,researchInstructions,researchScopeInstructions,researchFormat,researchResult,researchBatchInstructions,researchBatchFormat,researchBatchResult} from './rule-research.mjs';

// Per-question receipts survive retries; fresh questions share one source review.
export async function researchQuestions({items,digest,context,read,write,ask,progress,check=()=>{}}){
  const results=new Map(),passes=new Map();let failure=null;
  const key=q=>createHash('sha256').update(JSON.stringify([researchProtocol,digest,q.question])).digest('hex');
  const complete=(q,p)=>{
    const all=passes.get(q.id)||[p];
    const result={...p,passes:all,checkedAt:new Date().toISOString(),sources:p.resolved?p.sources:[...new Map(all.flatMap(p=>p.sources).map(s=>[s.url,s])).values()]};
    check();write(key(q)+'.research.json',result);results.set(q.id,result);
  };
  for(const q of items){const cached=read(key(q)+'.research.json');if(cached)results.set(q.id,cached);}
  const todo=items.filter(q=>!results.has(q.id));
  for(let offset=0;offset<todo.length&&!failure;offset+=6){
    const group=todo.slice(offset,offset+6);
    try{
      for(const scope of ['bgg','official','fresh']){
        const remaining=group.filter(q=>!results.has(q.id)),fresh=[];
        for(const q of remaining){
          const cached=read(key(q)+'.'+scope+'.research.json');
          if(cached&&cached.checked!==false){passes.set(q.id,[...(passes.get(q.id)||[]),cached]);if(cached.resolved||scope==='fresh')complete(q,cached);}
          else fresh.push(q);
        }
        if(!fresh.length)continue;
        progress({scope,count:fresh.length,total:items.length,first:items.findIndex(q=>q.id===fresh[0].id)+1});
        const batch=fresh.length>1,previousSearch=fresh.map(q=>({id:q.id,...passes.get(q.id)?.at(-1)})).filter(p=>p.scope);
        const requestContext=scope==='fresh'?{...context,previousSources:[...new Set(previousSearch.flatMap(p=>(p.sources||[]).map(s=>s.url)))]}:{...context,previousSearch};
        const input=batch?{...requestContext,questions:fresh}:{...requestContext,question:fresh[0].question};
        const receipt=createHash('sha256').update(JSON.stringify([researchProtocol,digest,scope,fresh.map(q=>q.id)])).digest('hex');
        const response=await ask({instructions:(batch?researchBatchInstructions:researchInstructions)+'\n'+researchScopeInstructions(scope),input,scope,format:batch?researchBatchFormat:researchFormat,stage:'Rule clarification '+(batch?fresh.length+' questions':items.findIndex(q=>q.id===fresh[0].id)+1)+' · '+scope,capture:r=>write(receipt+'.research-reply.json',{text:r.text||'',diagnostics:r.diagnostics,response:{status:r.response?.status,output:(r.response?.output||[]).filter(x=>['message','web_search_call'].includes(x.type))}})});
        const parsed=batch?researchBatchResult(response,fresh,{scope}):[{...researchResult(response,fresh[0].question,{scope}),id:fresh[0].id,checked:true}];
        for(const p of parsed){
          const q=fresh.find(q=>q.id===p.id);check();write(key(q)+'.'+scope+'.research.json',p);passes.set(q.id,[...(passes.get(q.id)||[]),p]);
          if(p.resolved||(scope==='fresh'&&p.checked))complete(q,p);
        }
        if(scope==='fresh'&&fresh.some(q=>!results.has(q.id)))failure='RESEARCH_INCOMPLETE';
      }
    }catch(e){if(e.message==='CANCELLED')throw e;check();failure=/^[A-Z0-9_.:-]{1,100}$/i.test(e.message)?e.message:'INVALID_RESEARCH_REPLY';}
  }
  return {clarifications:items.filter(q=>results.has(q.id)).map(q=>results.get(q.id)),pendingResearch:items.filter(q=>!results.has(q.id)).map(q=>({question:q.question,errorCode:failure||'NOT_CHECKED'}))};
}
