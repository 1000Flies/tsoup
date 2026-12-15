// Infer a convenient batch recipient. The user's final selection controls sending.
export function defaultPhotoRecipient(state){
  if(state?.tableSetup?.active||['setup','preparing','lobby'].includes(state?.phase))return 'public';
  const flow=state.tableFlow||{};
  const opponents=state?.players?.opponents?.map(p=>p.id)||Array.from({length:Math.min(3,state?.players?.count||1)},(_,i)=>'ai-'+(i+1));
  if(state?.phase==='handover'&&opponents.includes(flow.nextActor))return flow.nextActor;
  const actor=flow.actor||(opponents.length===1?opponents[0]:null);
  if(state?.turnFlow?.owner==='ai'&&opponents.includes(actor))return actor;
  return 'public';
}
export const manualPhoto=p=>p.receipt?.source?.source!=='camera'||p.receipt?.source?.manual===true;
export const privatePhoto=p=>manualPhoto(p)&&p.audience!=='public';
