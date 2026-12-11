const fold=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[_-]/g,' ');
export function soloOnlyTitle(title){const s=fold(title);return /\bsolo\b|\bsolitaire\b|\bautoma\b|\bautometta\b|\bhouse hagal\b|σολο|μοναχικ/.test(s)&&!(/multiplayer|multi player|two player|2 player|πολλων παικτων|πολυπαικ/.test(s));}
export const multiplayerScope='MULTIPLAYER ONLY: These are ordinary human-like AI seats, not a solo/automa mode. Exclude solo, solitaire, automa/bot-specific setup, decks, turns and scoring from extraction, synthesis, research and questions. Keep the normal multiplayer rules and shared mechanisms also mentioned by solo sections; never remove a shared rule merely because it applies to solo too. Do not analyse or summarize omitted solo-only material. Do not ask whether to include solo.';
// PDF bookmarks supply section boundaries without sending extra pages to AI.
// Ambiguous/mixed sections stay available; the extraction scope excludes only solo content.
export async function soloSectionPages(doc){
 const rows=[];async function walk(items,depth=0){for(const item of items||[]){try{const dest=typeof item.dest==='string'?await doc.getDestination(item.dest):item.dest;if(dest?.length){const n=Number.isInteger(dest[0])?dest[0]:await doc.getPageIndex(dest[0]);rows.push({page:n+1,depth,solo:soloOnlyTitle(item.title)});}}catch{}await walk(item.items,depth+1);}}
 try{await walk(await doc.getOutline());}catch{return new Set();}const excluded=new Set();
 // Keep boundary pages: a solo heading may start below shared multiplayer text.
 for(let i=0;i<rows.length;i++)if(rows[i].solo){const row=rows[i],end=rows.slice(i+1).find(r=>r.depth<=row.depth)?.page||doc.numPages+1;for(let n=row.page+1;n<end;n++)excluded.add(n);}
 return excluded;
}
