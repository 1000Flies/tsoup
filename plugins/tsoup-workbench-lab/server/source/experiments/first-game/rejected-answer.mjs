import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';

// Local diagnostic only. Never included in match state, prompts or controller views.
// Only terminal answer text is accepted: no request, credentials or thinking events.
export async function recordRejectedAnswer(directory,{error,text,matchId,eventId,actor,model,effort,kind}) {
  if(typeof text!=='string')return;
  try {
    const folder=join(directory,'diagnostics','rejected-answers');
    await mkdir(folder,{recursive:true});
    const entry={at:new Date().toISOString(),matchId,eventId,actor,model,effort,kind,
      error:error.message,validation:error.diagnostics||{stage:'answer-validation',reason:error.message},
      validationLocation:error.stack?.split('\n').slice(1,6).join('\n'),
      finalAnswer:text};
    await writeFile(join(folder,Date.now()+'-'+randomUUID()+'.json'),JSON.stringify(entry,null,2),{flag:'wx',mode:0o600});
  } catch {
    // A disk failure must not replace the original validation error or change gameplay.
    console.warn('tsoup! Could not save rejected-answer diagnostic.');
  }
}
