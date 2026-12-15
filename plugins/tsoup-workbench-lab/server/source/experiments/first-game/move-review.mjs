// A partial human turn is a state update, not an invitation to speak or play.
export const intermediateMove = item => item.kind==='declare' && item.turn?.intent==='declare';
const text=(v,max=900)=>typeof v==='string'?v.trim().slice(0,max):'';
export function reviewMove(state,item,answer){
  const issues=new Map((state.moveIssues||[]).map(x=>[x.id,x]));
  // Discussion cannot silently dismiss a rule violation. An explicit correction can.
  if(item.kind!=='chat'||answer.chatEffect==='correction'){
    for(const r of (Array.isArray(answer.moveReview?.resolved)?answer.moveReview.resolved:[]))
      if(text(r?.reason)&&typeof r.id==='string')issues.delete(r.id);
    for(const r of (Array.isArray(answer.moveReview?.issues)?answer.moveReview.issues:[]).slice(0,8)){
      if(!text(r?.message))continue;
      const id=text(r.id,80)||item.id,rule=text(r.rule),evidence=text(r.evidence);
      // A model claim without both rule and observed evidence is uncertainty.
      const severity=r.severity==='error'&&rule&&evidence?'error':'warning';
      issues.set(id,{id,severity,message:text(r.message),rule,evidence,revision:item.revision+1});
    }
  }
  const partial=intermediateMove(item);
  const intermediateAnswer=partial?text(answer.intermediateAnswer,4000):'';
  const reaction=partial&&text(answer.intermediateReaction?.rule)&&text(answer.intermediateReaction?.trigger)&&text(answer.proposal);
  if(partial&&!reaction&&answer.phase==='input'&&text(answer.message)&&!answer.moveReview)
    issues.set('question-'+item.id,{id:'question-'+item.id,severity:'warning',message:text(answer.message),rule:'',evidence:'',revision:item.revision+1});
  const blocked=[...issues.values()].some(x=>x.severity==='error');
  // Never let a stray acknowledgement/clarification end the human's partial turn.
  // Genuine rules-triggered reactions keep their action boundary but remain silent.
  const quiet=partial&&!intermediateAnswer||blocked&&(item.turn?.intent==='handoff'||item.turn?.intent==='pass');
  const suppress=(partial&&!reaction)||quiet&&blocked;
  const clean={...answer,quiet,moveReview:undefined,intermediateReaction:undefined,intermediateAnswer:undefined};
  if(suppress)Object.assign(clean,{phase:'human',turnOwner:'human',message:intermediateAnswer,proposal:'',steps:null,cards:null,details:'',nextNeedsDecision:true});
  const all=[...issues.values()];
  return {answer:clean,moveIssues:[...all.filter(x=>x.severity==='error'),...all.filter(x=>x.severity!=='error').slice(-8)]};
}
export const moveReviewInstructions=`
HUMAN INTERMEDIATE DECLARATIONS (takes priority over normal spoken reply rules):
If the SAME declaration also asks a question, record its completed actions once AND answer the question in intermediateAnswer (a concise public string, in the player's language). This field is only for the answer to their actual question, not your next move or a routine acknowledgement. Use intermediateAnswer="" when no question was asked. Keep phase=human, turnOwner=human and proposal/steps/cards empty. If the answer needs missing information, ask only that focused question in intermediateAnswer; do not end their turn. Never expose private cards or strategy. The app supplies its own brief receipt for a routine declaration. The silent-message rule below does not suppress intermediateAnswer.
kind=declare with intent=declare is only one installment of the HUMAN turn. Record confirmed actions once, update observed, and leave phase=human, turnOwner=human. Never play your ordinary turn, confirm/approve the move, ask a spoken clarification, or supply steps. Return message="", proposal="", details="", cards=null, steps=null. The player may already be dictating the next installment. Explicit handoff/pass and AI-turn continue/react are different events and keep their normal rules.
Every reply must include moveReview:{issues:[],resolved:[]}. issues contains only PUBLIC unresolved observations: {id:"stable-short-id",severity:"error|warning",message:"concise issue",rule:"specific applicable rule",evidence:"confirmed public action contradicting it"}. Mark error ONLY when a known rule and reliably observed action prove an illegal move. Unclear photos, missing context, suspected errors or questions are warning, never error. Do not invent certainty. Do not disclose hidden cards or private strategy in any field of an issue. Routine valid installments need no issue and no acknowledgement. Warnings must not stop the human turn.
The request supplies outstanding moveIssues. Keep each until addressed; to remove one explicitly return resolved:[{id:"same-id",reason:"what correction or new evidence resolved it"}]. Re-evaluate a player correction in the next installment; do not merely repeat the old warning. Do not resolve an issue solely because another action arrived. Before handoff, resolve confirmed errors first; never propose your turn while a known illegal state remains. Essential unanswered warnings may be clarified at handoff, not during installments.
Exception: if the GAME RULES require an actual AI reaction now to the human's action, return intermediateReaction:{rule:"applicable reaction rule",trigger:"confirmed human action"}, the legal reaction proposal and its physical steps with the usual turn boundaries. This is not permission to start a normal AI turn or ask an incidental question. The app displays this silently; never invent a reaction just to acknowledge an installment.
`;
