import { readFileSync, appendFileSync, truncateSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';

export function measurements(result, effort, elapsed) {
  const u = result.response?.usage;
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
  return { effort, model:result.response?.model || 'gpt-6-astra',
    input:count(u?.input_tokens), output:count(u?.output_tokens), total:count(u?.total_tokens),
    cached:count(u?.input_tokens_details?.cached_tokens), reasoning:count(u?.output_tokens_details?.reasoning_tokens),
    elapsedMs:Math.round(elapsed), at:new Date().toISOString() };
}
export function tokenSummary(rows){
  const known=rows.filter(r=>Number.isFinite(r.total));
  return {total:known.length?known.reduce((n,r)=>n+r.total,0):null,requests:rows.length,unmeasured:rows.length-known.length};
}
export function usageJournal(directory) {
  const file=join(directory,'usage.jsonl');
  let entries=[];
  try {
    const raw=readFileSync(file), end=raw.lastIndexOf(10)+1;
    entries=raw.subarray(0,end).toString('utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line));
    // A power loss can leave a partial last append. Preserve all complete records.
    if(end<raw.length)truncateSync(file,end);
  }
  catch(e) { if(e.code!=='ENOENT') throw e; }
  return {
    removeMatch(id){
      const kept=entries.filter(e=>!(e.id===id&&['match','display','delivery','match-error','rules_chat'].includes(e.scope)));
      writeFileSync(file+'.delete.tmp',kept.map(e=>JSON.stringify(e)+'\n').join(''),{mode:0o600});renameSync(file+'.delete.tmp',file);entries=kept;
    },
    add(entry) { appendFileSync(file,JSON.stringify(entry)+'\n',{mode:0o600}); entries.push(entry); },
    displayed(id,eventId,elapsed) {
      if (!Number.isFinite(elapsed) || elapsed<0 || elapsed>86400000) return;
      const event=entries.findLast(e=>e.scope==='match' && e.id===id && e.eventId===eventId);
      if (!event || entries.some(e=>e.scope==='display' && e.id===id && e.eventId===eventId)) return;
      this.add({scope:'display',id,eventId,at:event.at,ms:Math.round(elapsed)});
    },
    list(scope,id) {
      const rows=entries.filter(e=>e.scope===scope && e.id===id);
      if(scope!=='match')return rows;
      const display=new Map(entries.filter(e=>e.scope==='display'&&e.id===id).map(e=>[e.eventId+e.at,e.ms]));
      return rows.map(r=>({...r,tapToVisibleMs:display.get(r.eventId+r.at)??null}));
    }
  };
}
export const levelNames = ['low','medium','high','xhigh','max','ultra'];
// Keep the legacy shape readable in existing saves; only strategic is selected.
export function defaultEfforts(levels=levelNames) {
 const value=levels.includes('medium')?'medium':levels.includes('low')?'low':levels[0];
 return {strategic:value,simple:value};
}
export function preparationEffort(levels=levelNames){return levels.includes('high')?'high':defaultEfforts(levels).strategic;}
export function effortFor(item,last,choices) { return choices.strategic; }
